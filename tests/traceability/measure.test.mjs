import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { projectView } from '../../src/adapter/index.js';
import { layoutModel } from '../../src/adapter/layout.js';
import { saveChainBundle } from '../../src/bundle/index.js';
import { sceneFor } from '../adapter/helpers.js';
import { layoutEngines } from '../setup.mjs';
import { normalizePolyline } from '../../scripts/traceability/geometry.mjs';
import { cardOverlapsOf, measureGeometry, measureTrace } from '../../scripts/traceability/metrics.mjs';
import { checkPlacements } from '../../scripts/traceability/view.mjs';
import { METRIC_NAMES, evaluateThresholds, parseReaderTasks, parseThresholds, tracesByView } from '../../scripts/traceability/authoring.mjs';
import { measureMatrix, runMeasure } from '../../scripts/traceability/run.mjs';

const root = new URL('../../', import.meta.url);
const readJson = async path => JSON.parse(await readFile(new URL(path, root), 'utf8'));
const box = (x, y, width = 40, height = 40) => ({ box: { x, y, width, height } });
const rejectsWith = code => error => error?.name === 'MeasureInputError' && error.diagnostics.some(item => item.code === code);
const SEMANTIC_FIXTURE = 'tests/fixtures/layouts/semantic.json';
const cli = args => new Promise(resolve => execFile(process.execPath, ['scripts/measure-traceability.mjs', ...args],
  { cwd: new URL('.', root).pathname }, (error, stdout, stderr) => resolve({ code: error?.code ?? 0, stdout, stderr })));

test('a turn back on the same line keeps its length and counts as one reversal', () => {
  const points = [[0, 0], [100, 0], [50, 0], [50, 100]];
  assert.deepEqual(normalizePolyline(points), points);
  // Coincident and same-direction collinear points are the only ones merged.
  assert.deepEqual(normalizePolyline([[0, 0], [0.2, 0], [40, 0], [100, 0], [100, 50], [100, 100]]), [[0, 0], [100, 0], [100, 100]]);
  const nodes = new Map([['a', box(-40, -20)], ['b', box(30, 100)]]);
  const [edge] = measureGeometry(nodes, [{ id: 'spur', from: 'a', to: 'b', points }]).perEdge;
  assert.equal(edge.length, 250);
  assert.equal(edge.reversals, 1);
  assert.equal(edge.spurs, 1);
  assert.equal(edge.bends, 2);
});

test('a vertex of one edge lying on another edge is a touch, not a crossing', () => {
  const nodes = new Map([['a', box(-100, 30)], ['b', box(300, 30)], ['c', box(80, -100)], ['d', box(80, 300)]]);
  // The second edge ends exactly on the first line.
  const measured = measureGeometry(nodes, [
    { id: 'through', from: 'a', to: 'b', points: [[-60, 50], [300, 50]] },
    { id: 'tee', from: 'c', to: 'd', points: [[100, -60], [100, 50]] },
  ]);
  // The second edge runs down to the first line, bends on it and turns away.
  const tee = measureGeometry(nodes, [
    { id: 'through', from: 'a', to: 'b', points: [[-60, 50], [300, 50]] },
    { id: 'tee', from: 'c', to: 'd', points: [[100, -60], [100, 50], [160, -20], [160, 300]] },
  ]);
  assert.equal(tee.metrics.touches, 1);
  assert.equal(tee.metrics.crossingPairs, 1, 'the later vertical crossing is still counted');
  assert.equal(tee.metrics.sharedRuns, 0);
  assert.deepEqual(tee.detail.touches.map(item => item.point), [[100, 50]]);
  assert.equal(measured.metrics.crossingPairs, 0, 'ending exactly on another line is not a proper crossing');
  assert.equal(measured.metrics.touches, 1);
});

test('two edges drawn along the same segment form a shared run', () => {
  const nodes = new Map([['a', box(-40, -20)], ['b', box(200, -20)], ['c', box(30, -140)], ['d', box(130, -140)]]);
  const measured = measureGeometry(nodes, [
    { id: 'base', from: 'a', to: 'b', points: [[0, 0], [200, 0]] },
    { id: 'over', from: 'c', to: 'd', points: [[50, -100], [50, 0], [150, 0], [150, -100]] },
  ]);
  assert.equal(measured.metrics.sharedRuns, 1);
  assert.equal(measured.metrics.closeParallelRuns, 1);
  assert.equal(measured.metrics.crossingPairs, 0);
  assert.equal(measured.metrics.touches, 0, 'contacts inside the shared run are not counted twice');
  assert.deepEqual(measured.detail.sharedRuns, [{ a: 'base', b: 'over', overlap: 100 }]);
});

test('a crossing near a bend is a fork; trace counters separate foreign, internal and parallel', () => {
  const nodes = new Map([['a', box(-40, -20)], ['b', box(190, 100)], ['c', box(80, -140)], ['d', box(80, 300)]]);
  const measured = measureGeometry(nodes, [
    { id: 'bent', from: 'a', to: 'b', points: [[0, 0], [110, 0], [110, 100]] },
    { id: 'cut', from: 'c', to: 'd', points: [[100, -100], [100, 300]] },
  ]);
  assert.equal(measured.metrics.crossingPairs, 1);
  assert.equal(measured.metrics.forks, 1);
  const trace = measureTrace(measured, ['bent']);
  assert.deepEqual([trace.crossings, trace.internalCrossings, trace.forks, trace.crossedBy], [1, 0, 1, ['cut']]);
});

test('reader traces are refused when an edge is missing or the path is broken', async () => {
  const model = await readJson('tests/fixtures/chain/model.json');
  const chain = await readJson('tests/fixtures/chain/measure-chain.json');
  const views = new Map(chain.views.map(view => [view.id, projectView(model, chain, view.id)]));
  const tasks = edges => parseReaderTasks({ schemaVersion: 1, tasks: [{ id: 't', kind: 'trace', question: 'q', views: ['measure-detail'], edges }] });
  assert.deepEqual(tracesByView(tasks(['message-api', 'message-store']), views).get('measure-detail'),
    [{ id: 't', edges: ['message-api', 'message-store'] }]);
  assert.throws(() => tracesByView(tasks(['message-api', 'no-such-edge']), views), rejectsWith('TRACE_EDGE_MISSING'));
  assert.throws(() => tracesByView(tasks(['contains-api']), views), rejectsWith('TRACE_EDGE_MISSING'), 'an edge of another view');
  assert.throws(() => tracesByView(tasks(['message-store', 'message-api']), views), rejectsWith('TRACE_BROKEN'));
  assert.throws(() => parseReaderTasks({ schemaVersion: 1, tasks: [{ id: 't', kind: 'trace', question: 'q', views: ['measure-detail'], edges: ['x'], note: 'extra' }] }), rejectsWith('UNKNOWN_FIELD'));
});

function thresholdCase() {
  const nodes = new Map([['a', box(0, 0)], ['b', box(200, 0)], ['c', box(0, 200)], ['d', box(200, 200)]]);
  const measured = measureGeometry(nodes, [
    { id: 'u-turn', from: 'a', to: 'b', points: [[20, 0], [20, -60], [220, -60], [220, 0]] },
    { id: 'also-u', from: 'c', to: 'd', points: [[20, 240], [20, 300], [220, 300], [220, 240]] },
    { id: 'straight', from: 'a', to: 'c', points: [[20, 40], [20, 200]] },
  ]);
  const record = { view: 'v', metrics: measured.metrics, edges: measured.perEdge, traces: {}, c4: { complete: true } };
  const views = new Map([['v', { nodes: [...nodes.keys()].map(id => ({ id })), edges: measured.perEdge.map(edge => ({ id: edge.id })) }]]);
  return { record, views };
}

test('thresholds pass only through the closed exception list', () => {
  const { record, views } = thresholdCase();
  assert.equal(record.metrics.uTurns, 2);
  const file = exceptions => parseThresholds({ schemaVersion: 1, views: { v: { uTurns: 0, crossingPairs: 0 } }, exceptions }, views);
  const one = { view: 'v', edge: 'u-turn', metric: 'uTurns', limit: 1, reason: 'accepted' };

  const unlisted = evaluateThresholds(file([one]), [record]);
  assert.equal(unlisted.passed, false, 'an edge outside the closed list still fails');
  const check = unlisted.checks.find(item => item.metric === 'uTurns');
  assert.deepEqual(check.edges, [{ id: 'also-u', value: 1 }]);
  assert.deepEqual(check.exceptions.map(item => [item.edge, item.pass]), [['u-turn', true]]);

  assert.equal(evaluateThresholds(file([one, { ...one, edge: 'also-u' }]), [record]).passed, true);
  assert.equal(evaluateThresholds(file([{ ...one, limit: 0 }, { ...one, edge: 'also-u' }]), [record]).passed, false, 'the exception limit holds');

  assert.throws(() => file([{ ...one, metric: 'crossingPairs' }]), rejectsWith('EXCEPTION_METRIC_NOT_PER_EDGE'));
  assert.throws(() => file([{ ...one, edge: 'ghost' }]), rejectsWith('EXCEPTION_EDGE_UNKNOWN'));
  assert.throws(() => file([{ ...one, metric: 'reversals' }]), rejectsWith('EXCEPTION_WITHOUT_THRESHOLD'));
  assert.throws(() => file([{ ...one, reason: '' }]), rejectsWith('INVALID_EXCEPTION'));
  assert.throws(() => evaluateThresholds(parseThresholds({ schemaVersion: 1, views: { v: { notAMetric: 1 } }, exceptions: [] }, views), [record]),
    rejectsWith('THRESHOLD_UNKNOWN_METRIC'));
});

test('threshold schema v2 supports min/max while numeric c4.fit remains a warned legacy maximum', () => {
  const { record, views } = thresholdCase();
  record.c4.fit = 0.6;
  const v2 = parseThresholds({ schemaVersion: 2, views: { v: { 'c4.fit': { min: 0.55, max: 0.8 } } }, exceptions: [] }, views);
  assert.equal(evaluateThresholds(v2, [record]).passed, true);
  record.c4.fit = 0.4;
  assert.equal(evaluateThresholds(v2, [record]).passed, false);
  assert.throws(() => parseThresholds({ schemaVersion: 2, views: { v: { 'c4.fit': { min: 0.8, max: 0.6 } } }, exceptions: [] }, views), rejectsWith('INVALID_LIMIT'));

  record.c4.fit = 0.4;
  const legacy = evaluateThresholds(parseThresholds({ schemaVersion: 1, views: { v: { 'c4.fit': 0.5 } }, exceptions: [] }, views), [record]);
  assert.equal(legacy.passed, true, 'numeric c4.fit keeps the historical upper-bound comparison');
  assert.deepEqual(legacy.warnings.map(row => row.code), ['LEGACY_FIT_UPPER_BOUND']);
  record.c4.fit = 0.8;
  assert.equal(evaluateThresholds(parseThresholds({ schemaVersion: 1, views: { v: { 'c4.fit': 0.5 } }, exceptions: [] }, views), [record]).passed, false);
});

test('declared transitive ancestors are excluded from card overlaps but sibling intersections remain', () => {
  const nodes = new Map([['parent', box(0, 0, 300, 300)], ['child', box(20, 20)], ['sibling', box(50, 20)]]);
  assert.equal(cardOverlapsOf(nodes).length, 3);
  const ancestors = new Set(['parent\u0000child', 'parent\u0000sibling']);
  assert.deepEqual(cardOverlapsOf(nodes, ancestors), [['child', 'sibling']]);
  const escaped = new Map([['parent', box(0, 0, 100, 100)], ['child', box(90, 90, 30, 30)]]);
  assert.deepEqual(cardOverlapsOf(escaped, new Set(['parent\u0000child'])), [['parent', 'child']]);
});

test('placement assertions are checked on final coordinates for all four sides', () => {
  const nodes = new Map([['left', box(0, 100)], ['top', box(100, 0)], ['middle', box(100, 100)], ['bottom', box(100, 200)], ['right', box(200, 100)]]);
  const results = checkPlacements(nodes, [
    { node: 'left', place: 'left' }, { node: 'top', place: 'top' }, { node: 'bottom', place: 'bottom' }, { node: 'right', place: 'right' },
    { node: 'middle', place: 'left' }, { node: 'middle', place: 'bottom' },
  ]);
  assert.deepEqual(results.map(item => item.met), [true, true, true, true, false, false]);
  assert.deepEqual(results[4].offenders, ['bottom', 'top'], 'a left node must clear every card not itself asserted left');
  assert.deepEqual(results[5].offenders, ['bottom']);
});

test('left and right mean an outer column, not "nothing wholly beyond"', () => {
  // A narrow card under a wide card: nothing lies wholly left of it, but it is not an outer column.
  const nodes = new Map([['wide', box(0, 0, 400, 80)], ['narrow', box(20, 200)], ['other', box(300, 200)]]);
  const [under] = checkPlacements(nodes, [{ node: 'narrow', place: 'left' }]);
  assert.equal(under.met, false);
  assert.deepEqual(under.offenders, ['wide']);
  // Several side nodes form one column: they need not clear each other.
  const column = new Map([['a', box(0, 0)], ['b', box(10, 100)], ['main', box(200, 0, 300, 200)], ['c', box(600, 50)]]);
  assert.deepEqual(checkPlacements(column, [{ node: 'a', place: 'left' }, { node: 'b', place: 'left' }, { node: 'c', place: 'right' }]).map(item => item.met), [true, true, true]);
});
test('journal mode refuses without author files and flags thresholds edited after the first build', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'locus-map-trace-journal-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const semantic = await readJson(SEMANTIC_FIXTURE);
  const tasks = join(directory, 'reader-tasks.json'), thresholds = join(directory, 'thresholds.json'), journal = join(directory, 'handoff.jsonl');
  const edge = semantic.edges[0];
  await writeFile(tasks, JSON.stringify({ schemaVersion: 1, tasks: [{ id: 'one', kind: 'trace', question: 'q', views: [semantic.id], edges: [edge.id] }] }));
  await writeFile(thresholds, JSON.stringify({ schemaVersion: 1, views: { [semantic.id]: { cardOverlaps: 0 } }, exceptions: [] }));
  const model = new URL(SEMANTIC_FIXTURE, root).pathname;

  await assert.rejects(runMeasure({ model, tasks, journal }), rejectsWith('JOURNAL_REQUIRES_AUTHOR_FILES'));
  await assert.rejects(readFile(journal), { code: 'ENOENT' }, 'nothing is written when the run is refused');

  const first = await runMeasure({ model, tasks, thresholds, journal, shortestPaths: false, now: new Date('2030-01-01T00:00:00.000Z') });
  assert.equal(first.passed, true);
  assert.deepEqual(first.journal.appended, ['build', 'measure']);
  const lines = (await readFile(journal, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual(lines.map(line => [line.event, line.at]), [['build', '2030-01-01T00:00:00.000Z'], ['measure', '2030-01-01T00:00:00.000Z']]);
  assert.equal(lines[0].first, true);

  const edited = new Date('2030-01-01T00:05:00.000Z');
  await utimes(thresholds, edited, edited);
  const second = await runMeasure({ model, tasks, thresholds, journal, shortestPaths: false, now: new Date('2030-01-01T00:10:00.000Z') });
  assert.equal(second.passed, false, 'an order violation fails the run');
  assert.deepEqual(second.journal.orderViolations.map(item => [item.file, item.modifiedAt, item.firstBuildAt]),
    [['thresholds', edited.toISOString(), '2030-01-01T00:00:00.000Z']]);
  assert.deepEqual(second.journal.appended, ['order-violation', 'measure'], 'no second first-build event');

  const third = await runMeasure({ model, tasks, thresholds, journal, shortestPaths: false, now: new Date('2030-01-01T00:20:00.000Z') });
  assert.deepEqual(third.journal.appended, ['measure'], 'the same edit is recorded once');
  const events = (await readFile(journal, 'utf8')).trim().split('\n').map(line => JSON.parse(line).event);
  assert.deepEqual(events, ['build', 'measure', 'order-violation', 'measure', 'measure'], 'the journal only grows');

  await writeFile(journal, '{"event":"skip"}\n', { flag: 'a' });
  await assert.rejects(runMeasure({ model, tasks, thresholds, journal, shortestPaths: false }), rejectsWith('JOURNAL_INVALID_LINE'));
});

/** Test double of a saved scene, NOT a renderer: sceneFor plus each edge label text placed on the
 * router's label box, as the official conversion places bound arrow text. W10 checks the real one. */
function savedSceneFor(projected) {
  const scene = sceneFor(projected);
  const routes = layoutModel(projected, layoutEngines).edgeRoutes ?? new Map();
  for (const element of scene.elements) {
    const mapping = element.customData?.locusMap;
    const labelBox = mapping?.kind === 'edge' && element.type === 'text' && routes.get(mapping.semanticId)?.labelBox;
    if (labelBox) Object.assign(element, { x: labelBox.left, y: labelBox.top, width: labelBox.right - labelBox.left, height: labelBox.bottom - labelBox.top });
  }
  return scene;
}

const CONTRACT_MAP = { model: new URL('tests/fixtures/chain/model.json', root).pathname, chain: new URL('tests/fixtures/chain/measure-chain.json', root).pathname };
const OVERVIEW_TRACE = ['message-api', 'message-store'];

/** A reader tasks file with one trace in the contract overview. */
async function contractTasks(directory) {
  const path = join(directory, 'reader-tasks.json');
  await writeFile(path, JSON.stringify({ schemaVersion: 1, tasks: [{ id: 'authoring-to-adapter', kind: 'trace', question: 'q', views: ['measure-overview'], edges: OVERVIEW_TRACE }] }));
  return path;
}

test('a saved and reopened chain file measures the same as the fresh build: metrics, labels, bindings, Fit', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'locus-map-trace-scene-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const model = await readJson('tests/fixtures/chain/model.json');
  const chain = await readJson('tests/fixtures/chain/measure-chain.json');
  const scenes = Object.fromEntries(chain.views.map(view => [view.id, savedSceneFor(projectView(model, chain, view.id))]));
  const saved = join(directory, 'contract.locus-map.json');
  await writeFile(saved, await saveChainBundle({ model, chain, scenes }));

  const result = await runMeasure({ scene: saved, compareFresh: true, tasks: await contractTasks(directory) });
  assert.deepEqual(result.comparison.tracesCompared['measure-overview'], ['authoring-to-adapter']);
  assert.equal(result.input.format, 'chain-bundle-v3');
  assert.equal(result.comparison.matches, true, JSON.stringify(result.comparison.views.map(view => view.different)));
  assert.equal(result.passed, true);
  for (const view of result.comparison.views) {
    assert.deepEqual(view.incomparable.map(row => [row.field, row.fresh, row.saved]), [['metrics.labelNoSlot', 0, null]], 'LABEL_NO_SLOT is never a silent pass');
  }
  const fresh = await runMeasure(CONTRACT_MAP);
  for (const [index, view] of result.views.entries()) {
    const other = fresh.views[index];
    assert.deepEqual(view.fit, other.fit, `${view.view} Fit`);
    assert.deepEqual(view.edges.map(edge => [edge.id, edge.bindings, edge.arrowheads, edge.labelPlaced, edge.labelOnCard, edge.labelOnForeignEdge]),
      other.edges.map(edge => [edge.id, edge.bindings, edge.arrowheads, edge.labelPlaced, edge.labelOnCard, edge.labelOnForeignEdge]), `${view.view} labels and bindings`);
    assert.ok(view.edges.every(edge => edge.labelPlaced && edge.bindings.every(Boolean) && edge.arrowheads[0] === null && Boolean(edge.arrowheads[1])));
    assert.deepEqual(view.edges.map(edge => edge.points), other.edges.map(edge => edge.points));
  }
});

async function bareContractScene(directory, mutate) {
  const model = await readJson('tests/fixtures/chain/model.json');
  const chain = await readJson('tests/fixtures/chain/measure-chain.json');
  const view = 'measure-overview';
  const scene = savedSceneFor(projectView(model, chain, view));
  mutate(scene.elements);
  const path = join(directory, `${view}.excalidraw`);
  await writeFile(path, JSON.stringify(scene));
  return { scene: path, ...CONTRACT_MAP, view };
}

const firstEdge = (elements, role) => elements.find(element => element.customData?.locusMap?.kind === 'edge' && element.customData.locusMap.role === role);

test('a bare scene with a broken binding, arrowhead or label link is refused', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'locus-map-trace-bare-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  assert.equal((await runMeasure(await bareContractScene(directory, () => {}))).views.length, 1);
  const cases = [
    ['EDGE_BINDING_CHANGED', elements => { firstEdge(elements, 'arrow').startBinding = null; }],
    ['EDGE_BINDING_CHANGED', elements => { const arrow = firstEdge(elements, 'arrow'); [arrow.startBinding, arrow.endBinding] = [arrow.endBinding, arrow.startBinding]; }],
    ['EDGE_DIRECTION_CHANGED', elements => { firstEdge(elements, 'arrow').endArrowhead = null; }],
    ['EDGE_LABEL_BINDING_CHANGED', elements => { firstEdge(elements, 'label').containerId = null; }],
  ];
  for (const [code, mutate] of cases) await assert.rejects(runMeasure(await bareContractScene(directory, mutate)), rejectsWith(code), code);
});

test('a saved label moved onto a card is counted from the real text element', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'locus-map-trace-label-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  let moved;
  const input = await bareContractScene(directory, elements => {
    const label = firstEdge(elements, 'label');
    const card = elements.find(element => element.customData?.locusMap?.role === 'shape');
    moved = label.customData.locusMap.semanticId;
    Object.assign(label, { x: card.x + 10, y: card.y + 10 });
  });
  const result = await runMeasure({ ...input, compareFresh: true, tasks: await contractTasks(directory) });
  const [view] = result.views;
  assert.ok(view.metrics.labelOnCard >= 1);
  assert.ok(view.edges.find(edge => edge.id === moved).labelOnCard >= 1);
  assert.ok(view.c4.labelCardOverlaps >= 1, 'the product check measures the saved bound-text box rather than estimating the arrow middle');
  assert.equal(result.comparison.matches, false);
  assert.equal(result.passed, false);
  assert.ok(result.comparison.views[0].different.some(row => row.field === 'metrics.labelOnCard'));
});

test('retained saved files from tests/fixtures open in scene mode', async () => {
  const chainFile = await runMeasure({ scene: new URL('tests/fixtures/legacy-ce6cada/chain-v3-self-map-unchanged.json', root).pathname });
  assert.deepEqual(chainFile.views.map(view => view.view), ['locus-map-overview', 'authoring-workflow', 'choosing-a-view']);
  assert.ok(chainFile.views.every(view => view.source === 'scene' && view.c4.complete));
  // The ce6cada hand-drawn routes share segments; the measure must see them.
  assert.ok(chainFile.views.some(view => view.metrics.sharedRuns > 0));
  const bundle = await runMeasure({ scene: new URL('tests/fixtures/legacy-ce6cada/bundle-v1-semantic-unchanged.json', root).pathname });
  assert.equal(bundle.input.format, 'bundle-v1');
  assert.equal(bundle.views.length, 1);
});

test('the robustness matrix reports both pass flags per variant and view; no tasks means no full pass', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'locus-map-trace-matrix-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const variants = join(directory, 'variants');
  await mkdir(variants);
  await copyFile(CONTRACT_MAP.chain, join(variants, 'a.json'));
  await copyFile(CONTRACT_MAP.chain, join(variants, 'b.json'));
  const without = await measureMatrix({ model: CONTRACT_MAP.model, variants: [variants] });
  assert.deepEqual(without.variants.map(row => row.variant), ['a', 'b']);
  assert.deepEqual(Object.keys(without.summary), ['measure-overview', 'measure-detail']);
  for (const summary of Object.values(without.summary)) {
    assert.equal(summary.variants, 2);
    assert.equal(summary.fullPass, null);
    assert.equal(summary.fullPassLabelSlotsOnly, null);
    assert.ok([0, 2].includes(summary.labelsPassed));
  }
  assert.equal(without.variants[0].views['measure-overview'].fullPass, null);
  assert.ok(without.hardZeroMetrics.includes('c4.detourNoCorridor') && without.hardZeroMetrics.includes('nonFacingEnds') && without.hardZeroMetrics.includes('c4.incomplete'));

  const model = await readJson('tests/fixtures/chain/model.json');
  const chain = await readJson('tests/fixtures/chain/measure-chain.json');
  const edge = chain.views.find(view => view.id === 'measure-overview').edgeIds[0];
  const tasks = join(directory, 'tasks.json');
  await writeFile(tasks, JSON.stringify({ schemaVersion: 1, tasks: [{ id: 'one', kind: 'trace', question: 'q', views: ['measure-overview'], edges: [edge] }] }));
  assert.ok(model.edges.some(item => item.id === edge));
  const withTasks = await measureMatrix({ model: CONTRACT_MAP.model, variants: [variants], tasks });
  const cell = withTasks.variants[0].views['measure-overview'];
  assert.equal(cell.traceCount, 1);
  assert.equal(cell.labelsPassed, cell.hardZeroFailures.length === 0);
  assert.equal(cell.fullPass, cell.labelsPassed && cell.traceClean);
  assert.equal(typeof withTasks.summary['measure-overview'].fullPass, 'number');
  // Tasks exist, but this view has no trace: no full pass is claimed.
  const untraced = withTasks.variants[0].views['measure-detail'];
  assert.deepEqual([untraced.fullPass, untraced.fullPassLabelSlotsOnly, untraced.fullPassReason, untraced.traceClean], [null, null, 'no traces in this view', null]);
  assert.deepEqual([withTasks.summary['measure-detail'].fullPass, withTasks.summary['measure-detail'].fullPassReason], [null, 'no traces in this view']);
  assert.equal(without.summary['measure-overview'].fullPassReason, 'no reader tasks file');
});

test('the CLI refuses thresholds or a journal with --matrix', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'locus-map-trace-matrix-cli-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const { code, stdout, stderr } = await cli(['--matrix', CONTRACT_MAP.chain, '--model', CONTRACT_MAP.model, '--thresholds', join(directory, 'missing.json'), '--journal', join(directory, 'handoff.jsonl')]);
  assert.equal(code, 2);
  assert.equal(stdout, '');
  assert.match(stderr, /MATRIX_OPTION_UNSUPPORTED --thresholds/);
  assert.match(stderr, /MATRIX_OPTION_UNSUPPORTED --journal/);
  await assert.rejects(readFile(join(directory, 'handoff.jsonl')), { code: 'ENOENT' });
});

test('the CLI exits 2 on a broken trace and names the break', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'locus-map-trace-cli-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const semantic = await readJson(SEMANTIC_FIXTURE);
  const [first] = semantic.edges;
  const unrelated = semantic.edges.find(edge => edge.from !== first.to);
  const tasks = join(directory, 'tasks.json');
  await writeFile(tasks, JSON.stringify({ schemaVersion: 1, tasks: [{ id: 'broken', kind: 'trace', question: 'q', views: [semantic.id], edges: [first.id, unrelated.id] }] }));
  const { code, stdout, stderr } = await cli(['--model', SEMANTIC_FIXTURE, '--tasks', tasks]);
  assert.equal(code, 2);
  assert.equal(stdout, '');
  assert.match(stderr, /TRACE_BROKEN/);
});

test('§4.3 distances are strict: close parallel and fork at 15.9 / 16 / 16.1, hug at 23.9 / 24 / 24.1', () => {
  const far = new Map([['a', box(-100, -300)], ['b', box(400, -300)], ['c', box(-100, 300)], ['d', box(400, 300)]]);
  const parallel = gap => measureGeometry(far, [
    { id: 'one', from: 'a', to: 'b', points: [[0, 0], [200, 0]] },
    { id: 'two', from: 'c', to: 'd', points: [[50, gap], [150, gap]] },
  ]).metrics.closeParallelRuns;
  assert.deepEqual([15.9, 16, 16.1].map(parallel), [1, 0, 0]);

  const fork = distance => measureGeometry(far, [
    { id: 'bent', from: 'a', to: 'b', points: [[0, 0], [110, 0], [110, 100]] },
    { id: 'cut', from: 'c', to: 'd', points: [[110 - distance, -100], [110 - distance, 300]] },
  ]).metrics;
  assert.deepEqual([15.9, 16, 16.1].map(distance => [fork(distance).crossingPairs, fork(distance).forks]), [[1, 1], [1, 0], [1, 0]]);

  const hug = gap => measureGeometry(new Map([...far, ['card', box(0, 100, 200, 50)]]), [
    { id: 'along', from: 'a', to: 'b', points: [[-50, 100 - gap], [250, 100 - gap]] },
  ]).metrics.cardHugs;
  assert.deepEqual([23.9, 24, 24.1].map(hug), [1, 0, 0]);
});

test('a trace whose own edges cross reports an internal crossing, and a threshold can forbid it', () => {
  const nodes = new Map([['a', box(-40, 30)], ['b', box(200, 40, 20, 40)], ['c', box(80, 100)]]);
  const measured = measureGeometry(nodes, [
    { id: 'first', from: 'a', to: 'b', points: [[0, 50], [200, 50]] },
    { id: 'second', from: 'b', to: 'c', points: [[220, 60], [260, 60], [260, 0], [100, 0], [100, 100]] },
  ]);
  const trace = measureTrace(measured, ['first', 'second']);
  assert.deepEqual([trace.crossings, trace.internalCrossings], [0, 1]);
  const record = { view: 'v', metrics: measured.metrics, edges: measured.perEdge, traces: { path: trace }, c4: { complete: true } };
  const views = new Map([['v', { nodes: [...nodes.keys()].map(id => ({ id })), edges: [{ id: 'first' }, { id: 'second' }] }]]);
  const evaluation = evaluateThresholds(parseThresholds({ schemaVersion: 1, views: { v: { 'trace.path.crossings': 0, 'trace.path.internalCrossings': 0 } }, exceptions: [] }, views,
    new Map([['v', [{ id: 'path', edges: ['first', 'second'] }]]])), [record]);
  assert.deepEqual(evaluation.checks.map(check => [check.metric, check.pass]), [['trace.path.crossings', true], ['trace.path.internalCrossings', false]]);
});

test('journal mode writes the first build event before any layout runs, and nothing on a refused run', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'locus-map-trace-order-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const semantic = await readJson(SEMANTIC_FIXTURE);
  const model = new URL(SEMANTIC_FIXTURE, root).pathname;
  const tasks = join(directory, 'reader-tasks.json'), thresholds = join(directory, 'thresholds.json'), journal = join(directory, 'handoff.jsonl');
  await writeFile(thresholds, JSON.stringify({ schemaVersion: 1, views: { [semantic.id]: { cardOverlaps: 0 } }, exceptions: [] }));
  const broken = semantic.edges.find(edge => edge.from !== semantic.edges[0].to);
  await writeFile(tasks, JSON.stringify({ schemaVersion: 1, tasks: [{ id: 'broken', kind: 'trace', question: 'q', views: [semantic.id], edges: [semantic.edges[0].id, broken.id] }] }));
  await assert.rejects(runMeasure({ model, tasks, thresholds, journal }), rejectsWith('TRACE_BROKEN'));
  await assert.rejects(readFile(journal), { code: 'ENOENT' }, 'a refused run leaves no build event');

  await writeFile(tasks, JSON.stringify({ schemaVersion: 1, tasks: [{ id: 'one', kind: 'trace', question: 'q', views: [semantic.id], edges: [semantic.edges[0].id] }] }));
  // A just-written mtime can round up past the current millisecond on some filesystems.
  const ready = new Date('2025-01-01T00:00:00Z');
  for (const file of [tasks, thresholds]) await utimes(file, ready, ready);
  const seen = [];
  const result = await runMeasure({ model, tasks, thresholds, journal, shortestPaths: false, now: new Date('2025-01-01T00:01:00Z') }, {
    measureViews: async () => {
      // The build step: by now the journal must already hold the first build event.
      seen.push(...(await readFile(journal, 'utf8')).trim().split('\n').map(line => JSON.parse(line).event));
      return [];
    },
  });
  assert.deepEqual(seen, ['build']);
  assert.deepEqual(result.journal.appended, ['build', 'measure']);
});

test('S8: thresholds judge the fresh build; a matching saved scene passes, a diverging one fails', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'locus-map-trace-s8-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const tasks = await contractTasks(directory);
  const thresholds = join(directory, 'thresholds.json');
  await writeFile(thresholds, JSON.stringify({ schemaVersion: 1, exceptions: [], views: { 'measure-overview': {
    labelNoSlot: 0, labelOnCard: 0, crossingPairs: 0, 'trace.authoring-to-adapter.internalCrossings': 0, 'c4.incomplete': 0 } } }));
  const matching = await runMeasure({ ...(await bareContractScene(directory, () => {})), tasks, thresholds, compareFresh: true });
  assert.equal(matching.comparison.matches, true);
  assert.equal(matching.thresholds.appliedTo, 'fresh build');
  assert.equal(matching.thresholds.passed, true, 'labelNoSlot is judged on the fresh build, not as null on the saved scene');
  assert.equal(matching.passed, true);

  const diverging = await runMeasure({ ...(await bareContractScene(directory, elements => {
    const card = elements.find(element => element.customData?.locusMap?.role === 'shape');
    Object.assign(firstEdge(elements, 'label'), { x: card.x + 10, y: card.y + 10 });
  })), tasks, thresholds, compareFresh: true });
  assert.equal(diverging.thresholds.passed, true, 'the fresh build still passes');
  assert.equal(diverging.comparison.matches, false);
  assert.equal(diverging.passed, false);

  await assert.rejects(runMeasure({ ...(await bareContractScene(directory, () => {})), compareFresh: true }), rejectsWith('COMPARE_NEEDS_TASKS'));
});

test('unknown threshold metric names are refused before the journal records a build', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'locus-map-trace-names-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const tasks = await contractTasks(directory);
  const thresholds = join(directory, 'thresholds.json'), journal = join(directory, 'handoff.jsonl');
  for (const metric of ['notAMetric', 'trace.no-such-task.crossings', 'trace.authoring-to-adapter.notATraceMetric', 'c4.notACheck']) {
    await writeFile(thresholds, JSON.stringify({ schemaVersion: 1, exceptions: [], views: { 'measure-overview': { [metric]: 0 } } }));
    let built = false;
    await assert.rejects(runMeasure({ ...CONTRACT_MAP, tasks, thresholds, journal }, { measureViews: async () => { built = true; return []; } }),
      rejectsWith('THRESHOLD_UNKNOWN_METRIC'), metric);
    assert.equal(built, false);
    await assert.rejects(readFile(journal), { code: 'ENOENT' }, `${metric}: nothing journaled`);
  }
  // A trace metric is valid only in a view where that trace is measured.
  await writeFile(thresholds, JSON.stringify({ schemaVersion: 1, exceptions: [], views: { 'measure-detail': { 'trace.authoring-to-adapter.crossings': 0 } } }));
  await assert.rejects(runMeasure({ ...CONTRACT_MAP, tasks, thresholds, journal }), rejectsWith('THRESHOLD_UNKNOWN_METRIC'));
});

test('--begin-build records the first build without layout; later runs reuse it and flag later edits', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'locus-map-trace-begin-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  // After S4 the chain has views but no coordinates yet; traces are still checkable.
  const chain = await readJson('tests/fixtures/chain/measure-chain.json');
  for (const view of chain.views) { if (view.layout) { delete view.layout.positions; delete view.layout.areas; } }
  const chainPath = join(directory, 'chain.json');
  await writeFile(chainPath, JSON.stringify(chain));
  const model = new URL('tests/fixtures/chain/model.json', root).pathname;
  const ownTasks = join(directory, 'reader-tasks.json');
  await writeFile(ownTasks, JSON.stringify({ schemaVersion: 1, tasks: [{ id: 'input-to-store', kind: 'trace', question: 'q', views: ['measure-detail'], edges: ['message-api', 'message-store'] }] }));
  const thresholds = join(directory, 'thresholds.json'), journal = join(directory, 'handoff.jsonl');
  await writeFile(thresholds, JSON.stringify({ schemaVersion: 1, exceptions: [], views: { 'measure-detail': { 'trace.input-to-store.forks': 5 } } }));
  const noLayout = { measureViews: async () => { throw new Error('begin-build must not build'); } };

  await assert.rejects(runMeasure({ model, chain: chainPath, tasks: ownTasks, beginBuild: true }), rejectsWith('BEGIN_BUILD_NEEDS_JOURNAL'));
  const begun = await runMeasure({ model, chain: chainPath, tasks: ownTasks, thresholds, journal, beginBuild: true, now: new Date('2030-02-01T00:00:00.000Z') }, noLayout);
  assert.equal(begun.mode, 'begin-build');
  assert.equal(begun.passed, true);
  assert.deepEqual(begun.journal.appended, ['build']);
  assert.deepEqual(begun.checked.traces['measure-detail'], ['input-to-store']);
  const [event] = (await readFile(journal, 'utf8')).trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual([event.event, event.first, event.via, event.at], ['build', true, 'begin-build', '2030-02-01T00:00:00.000Z']);

  // Positions arrive later (S5/S6 recipe); the measure sees the existing first build.
  const measured = await runMeasure({ model, chain: new URL('tests/fixtures/chain/measure-chain.json', root).pathname, tasks: ownTasks, thresholds, journal, views: ['measure-detail'], shortestPaths: false,
    now: new Date('2030-02-01T00:10:00.000Z') });
  assert.deepEqual(measured.journal.appended, ['measure']);
  assert.equal(measured.journal.firstBuildAt, '2030-02-01T00:00:00.000Z');

  const edited = new Date('2030-02-01T00:20:00.000Z');
  await utimes(ownTasks, edited, edited);
  const again = await runMeasure({ model, chain: chainPath, tasks: ownTasks, thresholds, journal, beginBuild: true, now: new Date('2030-02-01T00:30:00.000Z') }, noLayout);
  assert.equal(again.passed, false);
  assert.deepEqual(again.journal.appended, ['order-violation']);
  assert.deepEqual(again.journal.orderViolations.map(item => item.file), ['tasks']);

  // A fresh copy: ownTasks now carries a future modification time.
  const cliTasks = join(directory, 'cli-tasks.json');
  await writeFile(cliTasks, await readFile(ownTasks, 'utf8'));
  const { code } = await cli(['--begin-build', '--model', model, '--chain', chainPath, '--tasks', cliTasks, '--thresholds', thresholds, '--journal', join(directory, 'second.jsonl'), '--out', join(directory, 'out.json')]);
  assert.equal(code, 0);
  assert.deepEqual((await readFile(join(directory, 'second.jsonl'), 'utf8')).trim().split('\n').map(line => JSON.parse(line).event), ['build']);
});

test('the threshold metric name lists match what a measured view reports', async () => {
  const result = await runMeasure({ model: new URL(SEMANTIC_FIXTURE, root).pathname, shortestPaths: false });
  const [view] = result.views;
  assert.deepEqual(Object.keys(view.metrics).sort(), [...METRIC_NAMES.view].sort());
  const trace = measureTrace({ detail: { crossings: [], closeParallelRuns: [], sharedRuns: [], touches: [] }, perEdge: view.edges }, [view.edges[0].id]);
  assert.deepEqual(Object.entries(trace).filter(([, value]) => typeof value === 'number' || value === null).map(([key]) => key).sort(), [...METRIC_NAMES.trace].sort());
  const c4 = Object.entries(view.c4).filter(([, value]) => typeof value === 'number').map(([key]) => key);
  assert.deepEqual([...c4, 'incomplete', 'initiatorsNotOnTop'].sort(), [...METRIC_NAMES.c4].sort());
});
