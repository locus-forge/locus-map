import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildDiagram, routeDetours } from '../../src/authoring/buildDiagram.mjs';
import { DIAGRAM_READABILITY, evaluateDiagramChecks } from '../../src/authoring/diagramChecks.js';
import { textExceedsSlot } from '../../src/authoring/diagramText.js';

const sourcePath = new URL('../fixtures/authoring/diagram-source-a.map.json', import.meta.url).pathname;
const shape = (id, semanticId, x = 0, y = 0) => ({
  id, type: 'rectangle', x, y, width: 200, height: 100, angle: 0, isDeleted: false,
  customData: { locusMap: { kind: 'node', role: 'shape', semanticId } },
});
const arrow = (id, semanticId, x, y, points) => ({
  id, type: 'arrow', x, y, width: 100, height: 100, angle: 0, points, roundness: null, elbowed: false, isDeleted: false,
  customData: { locusMap: { kind: 'edge', role: 'arrow', semanticId } },
});
const model = { nodes: [{ id: 'n' }], edges: [] };

function passingMeasurement(overrides = {}) {
  return {
    viewport: DIAGRAM_READABILITY.viewport,
    deviceScaleFactor: 1,
    png: DIAGRAM_READABILITY.viewport,
    fitZoom: 0.8,
    fontsAvailable: true,
    text: { name: { count: 1, minSceneUnits: 18, minRenderedPx: 14.4 } },
    overflows: [],
    ...overrides,
  };
}

test('fixed reader checks enforce Fit, role text, overflow, overlap and complete measurement', () => {
  const scene = { elements: [shape('shape', 'n')] };
  assert.equal(evaluateDiagramChecks({ model, scene, browserMeasurement: passingMeasurement(), officialBrowser: true }).passed, true);
  for (const browserMeasurement of [
    passingMeasurement({ fitZoom: 0.4 }),
    passingMeasurement({ text: { name: { count: 1, minSceneUnits: 12, minRenderedPx: 9.6 } } }),
    passingMeasurement({ overflows: [{ id: 'name', role: 'name', measuredWidth: 101, measuredHeight: 20, allocatedWidth: 99, allocatedHeight: 20 }] }),
    passingMeasurement({ fontsAvailable: false }),
  ]) assert.equal(evaluateDiagramChecks({ model, scene, browserMeasurement, officialBrowser: true }).passed, false);

  const overlapping = { elements: [shape('a', 'a'), shape('b', 'b', 100, 0)] };
  assert.equal(evaluateDiagramChecks({ model: { nodes: [{ id: 'a' }, { id: 'b' }], edges: [] }, scene: overlapping,
    browserMeasurement: passingMeasurement(), officialBrowser: true }).passed, false);
});

test('multi-screen keeps Fit evidence and enforces role sizes at 100% and ordinary geometry checks', () => {
  const scene = { elements: [shape('shape', 'n')] };
  const evaluate = (size, overflows = []) => evaluateDiagramChecks({ model, scene, officialBrowser: true, multiScreen: true,
    browserMeasurement: passingMeasurement({ fitZoom: 0.4, text: { name: { count: 1, minSceneUnits: size, minRenderedPx: size * 0.4 } }, overflows }) });
  const result = evaluate(18);
  assert.equal(result.passed, true);
  for (const code of ['FIT_ZOOM_MIN', 'RENDERED_TEXT_MIN']) {
    const row = result.checks.find(check => check.code === code);
    assert.equal(row.severity, 'warning');
    assert.equal(row.passed, false);
  }
  assert.equal(evaluate(12).passed, false);
  assert.equal(evaluate(18, [{ id: 'name' }]).passed, false);
});

for (const { name, condition = 'only after approval', label, display = true, hidden, ...extra } of [
  { name: 'exact condition', label: 'only after approval', hidden: false },
  { name: 'condition within an action', label: 'Send only after approval: continue', hidden: false },
  { name: 'case and wrapped whitespace', label: 'SEND ONLY\n AFTER\tAPPROVAL', hidden: false },
  { name: 'Cyrillic and nonbreaking spaces', condition: 'только для исследования', label: 'Запустить ТОЛЬКО\u00a0для\nисследования', hidden: false },
  { name: 'canonical Unicode', condition: 'après vérification', label: 'Envoyer apre\u0300s ve\u0301rification', hidden: false },
  { name: 'literal operators and punctuation', condition: 'count >= 2 && ready()', label: 'Send (count >= 2 && ready())', hidden: false },
  { name: 'word after a partial match', condition: 'ready', label: 'already; ready', hidden: false },
  { name: 'absent from label', label: 'Send', hidden: true },
  { name: 'partial condition', label: 'Send only after', hidden: true },
  { name: 'different guard', label: 'Send only after rejection', hidden: true },
  { name: 'different operator', condition: 'count >= 2', label: 'Send count > 2', hidden: true },
  { name: 'word suffix', condition: 'ready', label: 'already', hidden: true },
  { name: 'identifier prefix', condition: 'ready', label: 'ready_state', hidden: true },
  { name: 'Cyrillic word suffix', condition: 'готов', label: 'не готовый', hidden: true },
  { name: 'hidden matching label', label: 'Send only after approval', display: false, hidden: true },
  { name: 'details only', label: 'Send', body: 'only after approval', hidden: true },
  { name: 'technology only', label: '', technology: 'only after approval', hidden: true },
  { name: 'missing label', hidden: true },
  { name: 'empty condition', condition: '', label: 'Send', hidden: false },
  { name: 'blank condition', condition: ' \n\t', label: 'Send', hidden: false },
]) test(`condition visibility: ${name}`, () => {
  const candidate = {
    nodes: [],
    edges: [{ id: 'guarded', from: 'sender', to: 'receiver', label, condition, ...extra }],
    presentationProfile: 'c4-reference-v1',
    layout: { presentation: { relations: { guarded: { display } } } },
  };
  const scene = { elements: [] }, before = structuredClone({ candidate, scene });
  const result = evaluateDiagramChecks({ model: candidate, scene });
  const warning = result.checks.find(row => row.code === 'CONDITION_NOT_VISIBLE');
  assert.deepEqual(warning, { code: 'CONDITION_NOT_VISIBLE', severity: 'warning', passed: !hidden,
    ids: hidden ? ['guarded'] : [], value: hidden ? 1 : 0, limit: 0 });
  assert.deepEqual({ candidate, scene }, before, 'readability checks preserve the condition and presentation');
});

test('packaged reading files satisfy the details check for nodes and labeled relations', () => {
  const model = {
    presentationProfile: 'c4-reference-v1',
    nodes: [{ id: 'intake', body: '' }, { id: 'publish', body: '' }],
    edges: [{ id: 'accept', from: 'intake', to: 'publish', label: 'Accept' }],
    reading: {
      items: { intake: ['note'], publish: ['full'], accept: ['note', 'full'] },
      files: { note: { kind: 'markdown', name: 'note.md', text: 'Explanation', images: {} },
        full: { kind: 'original', sourcePath: 'reports/complete.html' } },
    },
  };
  const { checks } = evaluateDiagramChecks({ model, scene: { elements: [] } });
  assert.deepEqual(checks.find(row => row.code === 'DETAILS_MISSING').ids, ['publish']);
});

test('condition visibility applies to all diagram profiles and ignores absent conditions', () => {
  for (const presentationProfile of ['c4-reference-v1', 'editorial-v1', 'editorial-v2', 'editorial-v4', 'c4-modern-v2']) {
    const candidate = { nodes: [], presentationProfile, edges: [
      { id: 'visible', label: 'Send only after approval', condition: 'only after approval' },
      { id: 'hidden', label: 'Send', condition: 'only after approval' },
      { id: 'unconditional', label: 'Send' },
    ] };
    const result = evaluateDiagramChecks({ model: candidate, scene: { elements: [] } });
    assert.deepEqual(result.checks.find(row => row.code === 'CONDITION_NOT_VISIBLE').ids, ['hidden']);
  }
});

test('painted glyph-over-text is a failing reader check', () => {
  const glyph = { id: 'glyph', type: 'ellipse', x: 20, y: 20, width: 24, height: 24, angle: 0, isDeleted: false,
    customData: { locusMap: { kind: 'node', role: 'icon-body', semanticId: 'n' } } };
  const label = { id: 'label', type: 'text', x: 20, y: 20, width: 80, height: 24, angle: 0, isDeleted: false,
    text: 'Name', fontSize: 19, textAlign: 'left', customData: { locusMap: { kind: 'node', role: 'name', semanticId: 'n' } } };
  const result = evaluateDiagramChecks({ model, scene: { elements: [shape('shape', 'n'), glyph, label] },
    browserMeasurement: passingMeasurement(), officialBrowser: true });
  const overlap = result.checks.find(row => row.code === 'GLYPH_TEXT_OVERLAP');
  assert.equal(overlap.passed, false);
  assert.deepEqual(overlap.ids, ['glyph', 'label']);
});

test('browser-measured text is judged against the presentation-owned slot and line budget', () => {
  const slot = { width: 100, height: 40, maxLines: 2 };
  assert.equal(textExceedsSlot({ width: 100.5, height: 40.5, lines: 2 }, slot), false);
  assert.equal(textExceedsSlot({ width: 101.1, height: 40, lines: 2 }, slot), true);
  assert.equal(textExceedsSlot({ width: 100, height: 41.1, lines: 2 }, slot), true);
  assert.equal(textExceedsSlot({ width: 100, height: 40, lines: 3 }, slot), true);
  assert.equal(textExceedsSlot({ width: 10, height: 10, lines: 1 }, null), true);
});

test('declared containment excludes nesting from card overlap but siblings still fail', () => {
  const scene = { elements: [shape('parent', 'parent', 0, 0), { ...shape('child', 'child', 20, 20), width: 60, height: 40 }] };
  const nested = { nodes: [{ id: 'parent' }, { id: 'child' }], edges: [{ id: 'owns', from: 'parent', to: 'child', kind: 'contains' }] };
  const siblings = { nodes: nested.nodes, edges: [] };
  assert.equal(evaluateDiagramChecks({ model: nested, scene, browserMeasurement: passingMeasurement(), officialBrowser: true }).passed, true);
  assert.equal(evaluateDiagramChecks({ model: siblings, scene, browserMeasurement: passingMeasurement(), officialBrowser: true }).passed, false);

  const escaped = { elements: [shape('parent', 'parent', 0, 0), { ...shape('child', 'child', 90, 90), width: 30, height: 30 }] };
  assert.equal(evaluateDiagramChecks({ model: nested, scene: escaped, browserMeasurement: passingMeasurement(), officialBrowser: true }).passed, false);
});

test('crossing share uses only relation pairs eligible for crossing checks', () => {
  const crossingModel = {
    nodes: ['a', 'b', 'c', 'd'].map(id => ({ id })),
    edges: [
      { id: 'one', from: 'a', to: 'b' }, { id: 'two', from: 'c', to: 'd' },
      { id: 'three', from: 'a', to: 'c' }, { id: 'four', from: 'a', to: 'd' },
    ],
  };
  const scene = { elements: [
    ...crossingModel.nodes.map((node, index) => shape(`shape-${node.id}`, node.id, -1000 - index * 300, -1000)),
    arrow('one', 'one', 0, 0, [[0, 0], [100, 100]]),
    arrow('two', 'two', 0, 100, [[0, 0], [100, -100]]),
    arrow('three', 'three', 200, 0, [[0, 0], [100, 0]]),
    arrow('four', 'four', 200, 100, [[0, 0], [100, 0]]),
  ] };
  const result = evaluateDiagramChecks({ model: crossingModel, scene, browserMeasurement: passingMeasurement(), officialBrowser: true });
  const limit = result.checks.find(row => row.code === 'EDGE_CROSSING_LIMIT');
  assert.deepEqual(limit.value, { pairs: 1, share: 1 });
  assert.equal(limit.passed, false);
});

for (const curved of [false, true]) test(`shared-card crossings warn without failing the build (${curved ? 'curved' : 'orthogonal'})`, () => {
  const crossingModel = { nodes: ['hub', 'a', 'b'].map(id => ({ id })), edges: [
    { id: 'one', from: 'hub', to: 'a' }, { id: 'two', from: 'hub', to: 'b' },
  ] };
  const one = arrow('one', 'one', 0, 0, [[100, 0], [100, 100], [50, 100], [50, 200]]);
  if (curved) { one.roundness = { type: 2 }; one.roughness = 0; }
  const hub = { ...shape('hub', 'hub', 40, -100), width: 100, height: 90,
    customData: { locusMap: { kind: 'node', role: 'shape', semanticId: 'hub' }, locusMapPresentation: 'c4-reference-v1' } };
  const scene = { elements: [hub,
    { ...shape('a', 'a', -50, 160), width: 90, height: 80 },
    { ...shape('b', 'b', 40, 260), width: 100, height: 90 },
    one, arrow('two', 'two', 0, 0, [[77, 0], [77, 250]])] };
  const before = structuredClone(scene);
  const result = evaluateDiagramChecks({ model: crossingModel, scene, browserMeasurement: passingMeasurement(), officialBrowser: true });
  const warning = result.checks.find(row => row.code === 'EDGE_CROSSING_WARNING');
  assert.equal(warning.passed, false);
  assert.equal(warning.value, 1);
  assert.deepEqual(warning.ids, ['one', 'two']);
  assert.equal(result.layout.counts.edgeCrossings, 0);
  assert.equal(result.layout.readerCounts.sharedEndpointCrossings, 1);
  const limit = result.checks.find(row => row.code === 'EDGE_CROSSING_LIMIT');
  assert.equal(limit.passed, true);
  assert.deepEqual(limit.value, { pairs: 0, share: 0 });
  assert.deepEqual(limit.ids, []);
  assert.equal(result.passed, true);
  assert.deepEqual(scene, before);
});

test('crossing warning combines both pair types while the error share excludes shared-card pairs', () => {
  const crossingModel = { nodes: [], edges: [
    { id: 'one', from: 'hub', to: 'a' }, { id: 'two', from: 'hub', to: 'b' },
    { id: 'three', from: 'c', to: 'd' },
  ] };
  const scene = { elements: [
    arrow('one', 'one', 0, 0, [[100, 0], [100, 100], [50, 100], [50, 200]]),
    arrow('two', 'two', 0, 0, [[77, 0], [77, 250]]),
    arrow('three', 'three', 0, 0, [[25, 150], [60, 150]]),
  ] };
  const result = evaluateDiagramChecks({ model: crossingModel, scene, browserMeasurement: passingMeasurement(), officialBrowser: true });
  const warning = result.checks.find(row => row.code === 'EDGE_CROSSING_WARNING');
  assert.equal(warning.value, 2);
  assert.deepEqual(warning.ids, ['one', 'two', 'one', 'three']);
  const limit = result.checks.find(row => row.code === 'EDGE_CROSSING_LIMIT');
  assert.equal(limit.passed, false);
  assert.deepEqual(limit.value, { pairs: 1, share: 0.5 });
  assert.deepEqual(limit.ids, ['one', 'three']);
});

for (const [name, one, two] of [
  ['fan', [[0, 0], [100, 50]], [[0, 0], [100, -50]]],
  ['same port', [[0, 0], [100, 0]], [[0, 0], [0, 100]]],
  ['shared run', [[0, 0], [50, 0], [50, 100]], [[0, 0], [100, 0], [100, -100]]],
  ['touch', [[0, 0], [100, 0]], [[0, 50], [50, 0], [100, 50]]],
  ['opposite directions', [[0, 0], [100, 0]], [[100, 0], [0, 0]]],
]) test(`shared-card ${name} does not warn about crossings`, () => {
  const crossingModel = { nodes: [], edges: [
    { id: 'one', from: 'hub', to: 'a' },
    { id: 'two', from: name === 'opposite directions' ? 'a' : 'hub', to: name === 'opposite directions' ? 'hub' : 'b' },
  ] };
  const result = evaluateDiagramChecks({ model: crossingModel,
    scene: { elements: [arrow('one', 'one', 0, 0, one), arrow('two', 'two', 0, 0, two)] },
    browserMeasurement: passingMeasurement(), officialBrowser: true });
  const warning = result.checks.find(row => row.code === 'EDGE_CROSSING_WARNING');
  assert.equal(warning.passed, true);
  assert.equal(warning.value, 0);
  assert.deepEqual(warning.ids, []);
  assert.equal(result.passed, true);
});

test('a browser double cannot pass rendering and publishes failed check plus diagnostic PNG without a bundle', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'diagram-build-failure-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const outputDir = join(directory, 'output');
  const browserBuilder = async ({ chain }) => {
    const viewId = chain.rootViewId;
    return {
      ok: true, mode: 'build', viewport: DIAGRAM_READABILITY.viewport, staticDelivery: false,
      scenes: { [viewId]: { elements: [shape('shape', 'entry')], appState: {}, files: {} } },
      images: { [viewId]: Buffer.from('diagnostic-png').toString('base64') },
      checks: [{ viewId, testDouble: true }],
      layoutDiagnostics: [{ viewId, diagnostics: [] }],
      diagramMeasurements: { [viewId]: passingMeasurement() },
    };
  };
  await assert.rejects(buildDiagram({ sourcePath, outputDir, chromiumPath: '/unused' }, {
    browserBuilder, browserRestorer: async () => null,
  }));
  assert.deepEqual((await readdir(outputDir)).sort(), ['check.json', 'slice-a-draft.png']);
  const check = JSON.parse(await readFile(join(outputDir, 'check.json'), 'utf8'));
  assert.deepEqual([check.status, check.claims, check.render], ['failed', 'unverified', 'failed']);
  assert.equal(check.checks.find(row => row.code === 'OFFICIAL_RENDER').passed, false);
});

test('invalid source exits before browser work and does not publish an output directory', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'diagram-build-invalid-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const invalidSource = JSON.parse(await readFile(sourcePath, 'utf8'));
  invalidSource.page = { footer: 'Footer', unsupported: true };
  const invalid = join(directory, 'invalid.map.json');
  await writeFile(invalid, JSON.stringify(invalidSource));
  let called = false;
  await assert.rejects(buildDiagram({ sourcePath: invalid, outputDir: join(directory, 'output'), chromiumPath: '/unused' }, {
    browserBuilder: async () => { called = true; },
  }), error => error.diagnostics.some(row => row.code === 'UNKNOWN_FIELD'));
  assert.equal(called, false);
  assert.deepEqual(await readdir(directory), ['invalid.map.json']);
});

test('source CLI invalid input writes stderr only and never creates output', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'diagram-cli-invalid-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const invalidSource = JSON.parse(await readFile(sourcePath, 'utf8'));
  invalidSource.layout = { mode: 'grid', cells: Object.fromEntries(invalidSource.nodes.map(node => [node.id, [0, 0]])) };
  const invalid = join(directory, 'invalid.map.json');
  await writeFile(invalid, JSON.stringify(invalidSource));
  await assert.rejects(promisify(execFile)(process.execPath, ['scripts/build-map.mjs', '--source', invalid, '--out-dir', join(directory, 'output')], {
    cwd: new URL('../../', import.meta.url).pathname,
  }), error => {
    assert.equal(error.code, 2);
    assert.equal(error.stdout, '');
    assert.match(error.stderr, /GRID_CELL_CONFLICT/);
    return true;
  });
  assert.deepEqual(await readdir(directory), ['invalid.map.json']);
});

test('public source CLI rejects oversized relational hints within a bounded deadline', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'diagram-cli-hostile-hints-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const hostile = JSON.parse(await readFile(sourcePath, 'utf8'));
  hostile.layout = { mode: 'auto', hints: [{ row: Array(90_000).fill('entry') }] };
  const input = join(directory, 'hostile.map.json'), output = join(directory, 'output');
  await writeFile(input, JSON.stringify(hostile));
  const started = performance.now();
  await assert.rejects(promisify(execFile)(process.execPath, ['scripts/build-map.mjs', '--source', input, '--out-dir', output], {
    cwd: new URL('../../', import.meta.url).pathname, timeout: 2_000, maxBuffer: 2 * 1024 * 1024,
  }), error => {
    assert.equal(error.code, 2);
    assert.notEqual(error.code, 'ETIMEDOUT');
    assert.equal(error.stdout, '');
    assert.match(error.stderr, /OUT_OF_RANGE \/layout\/hints\/0\/row/);
    assert.ok(performance.now() - started < 2_000);
    return true;
  });
  await assert.rejects(readFile(output), { code: 'ENOENT' });
});

test('public source CLI gives structured refusals for inherited layout mode names', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'diagram-cli-mode-names-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const base = JSON.parse(await readFile(sourcePath, 'utf8'));
  for (const mode of ['toString', 'valueOf', 'hasOwnProperty']) {
    const input = join(directory, `${mode}.map.json`), output = join(directory, `${mode}-output`);
    await writeFile(input, JSON.stringify({ ...base, layout: { mode } }));
    await assert.rejects(promisify(execFile)(process.execPath, ['scripts/build-map.mjs', '--source', input, '--out-dir', output], {
      cwd: new URL('../../', import.meta.url).pathname,
    }), error => error.code === 2 && error.stdout === '' && /INVALID_VALUE \/layout\/mode/.test(error.stderr) && !/BUILD_FAILED: allowed\.includes/u.test(error.stderr));
    await assert.rejects(readFile(output), { code: 'ENOENT' });
  }
});

test('public source CLI compiles direction and page before requiring the browser', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'diagram-cli-later-slices-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const base = JSON.parse(await readFile(sourcePath, 'utf8'));
  const cases = [
    ['direction', { ...base, layout: { mode: 'auto', direction: 'LR' } }, /BROWSER_REQUIRED \/browser/],
    ['page', { ...base, page: { footer: 'Native page footer.' } }, /BROWSER_REQUIRED \/browser/],
  ];
  for (const [name, source, pattern] of cases) {
    const input = join(directory, `${name}.map.json`), output = join(directory, `${name}-output`);
    await writeFile(input, JSON.stringify(source));
    await assert.rejects(promisify(execFile)(process.execPath, ['scripts/build-map.mjs', '--source', input, '--out-dir', output, '--chromium', join(directory, 'missing-chromium')], {
      cwd: new URL('../../', import.meta.url).pathname,
    }), error => error.code === 2 && error.stdout === '' && pattern.test(error.stderr));
    assert.deepEqual(await readdir(output), ['check.json']);
  }
});

test('public source CLI admits the profile before requiring a real browser', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'diagram-cli-profile-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await assert.rejects(promisify(execFile)(process.execPath, ['scripts/build-map.mjs', '--source', sourcePath, '--out-dir', join(directory, 'output'), '--chromium', join(directory, 'missing-chromium')], {
    cwd: new URL('../../', import.meta.url).pathname,
  }), error => {
    assert.equal(error.code, 2);
    assert.equal(error.stdout, '');
    assert.match(error.stderr, /BROWSER_REQUIRED \/browser/);
    return true;
  });
  assert.deepEqual(await readdir(directory), ['output']);
  assert.deepEqual(await readdir(join(directory, 'output')), ['check.json']);
});

test('existing source output is refused before browser work and preserved', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'diagram-build-existing-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const outputDir = join(directory, 'output');
  await mkdir(outputDir);
  let called = false;
  await assert.rejects(buildDiagram({ sourcePath, outputDir, chromiumPath: '/unused' }, {
    browserBuilder: async () => { called = true; },
  }), error => error.diagnostics.some(row => row.code === 'OUTPUT_EXISTS'));
  assert.equal(called, false);
  assert.deepEqual(await readdir(directory), ['output']);
});

for (const shared of [false, true]) {
 for (const [name, one, two, expected, curved = false] of [
  ['split first', [[100,0],[100,100],[77,100],[50,100],[50,200]], [[77,0],[77,250]], 1],
  ['split both', [[100,0],[100,50],[100,100],[77,100],[50,100],[50,200]], [[77,0],[77,100],[77,150],[77,250]], 1],
  ['bend crossing', [[0,0],[50,50],[100,30]], [[50,0],[50,50],[50,100]], 1],
  ['bend touching', [[0,0],[50,50],[0,100]], [[50,0],[50,50],[50,100]], 0],
  ['curve vertex', [[0,0],[50,80],[100,0]], [[50,-20],[50,80],[50,120]], 1, true],
 ]) test(`whole-path crossing warning: ${name} (${shared ? 'shared' : 'unrelated'})`, () => {
  const model = {nodes: [], edges: [{id:'one', from:'a', to:'b'}, {id:'two', from:shared ? 'a' : 'c', to:'d'}]};
  const first = arrow('one', 'one', 0, 0, one);
  if (curved) {first.roundness = {type:2}; first.roughness = 0;}
  const profile = {...shape('profile', 'profile', -1000, -1000),
   customData: {locusMap: {kind:'node',role:'shape',semanticId:'profile'}, locusMapPresentation:'c4-reference-v1'}};
  const scene = {elements:[profile, first, arrow('two', 'two', 0, 0, two)]}, before = structuredClone(scene);
  const result = evaluateDiagramChecks({model, scene, browserMeasurement:passingMeasurement(), officialBrowser:true});
  const warning = result.checks.find(row => row.code === 'EDGE_CROSSING_WARNING');
  assert.equal(warning.value, expected);
  assert.deepEqual(warning.ids, expected ? ['one','two'] : []);
  assert.equal(result.layout.counts.edgeCrossings, shared ? 0 : expected);
  assert.equal(result.layout.readerCounts.sharedEndpointCrossings, shared ? expected : 0);
  const limit = result.checks.find(row => row.code === 'EDGE_CROSSING_LIMIT');
  assert.deepEqual(limit.value, {pairs:shared ? 0 : expected, share:shared ? 0 : expected});
  assert.equal(limit.passed, shared || expected === 0);
  assert.deepEqual(scene, before);
 });
}

test('buildDiagram surfaces EDGE_ROUTE_DETOUR warnings when a relation detours >4x direct distance and stays silent on a clean direct route', async t => {
  const c4Source = {
    schemaVersion: 1,
    id: 'detour-check',
    title: 'Detour surfacing check',
    question: 'Does a large route detour surface in diagnostics?',
    profile: 'c4-reference-v1',
    mainPath: ['a', 'b'],
    nodes: [
      { id: 'a', kind: 'component', label: 'A', body: 'Source component.' },
      { id: 'b', kind: 'component', label: 'B', body: 'Target component.' },
    ],
    relations: [
      { id: 'r-ab', from: 'a', to: 'b', label: 'calls' },
    ],
    layout: { mode: 'explicit', positions: { a: { x: 80, y: 80 }, b: { x: 520, y: 80 } } },
    page: { legend: false },
  };
  const directory = await mkdtemp(join(tmpdir(), 'diagram-build-detour-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const inputPath = join(directory, 'detour.map.json');
  await writeFile(inputPath, JSON.stringify(c4Source));

  for (const [name, points, expectWarning, fitZoom] of [
    ['detoured-restore-fail', [[0, 0], [0, -900], [440, -900], [440, 0]], true, 0.8],
    ['detoured-reader-fail', [[0, 0], [0, -900], [440, -900], [440, 0]], true, 0.3],
    ['direct', [[0, 0], [176, 0]], false, 0.8],
  ]) {
    const outDir = join(directory, name);
    let capturedViewId;
    const browserBuilder = async ({ chain }) => {
      const viewId = chain.rootViewId;
      capturedViewId = viewId;
      return {
        ok: true, mode: 'build', viewport: DIAGRAM_READABILITY.viewport, staticDelivery: false,
        scenes: {
          [viewId]: {
            elements: [
              { ...shape('lm:node:a:shape', 'a', 80, 80), width: 264, height: 112, customData: { locusMap: { kind: 'node', role: 'shape', semanticId: 'a' }, locusMapPresentation: 'c4-reference-v1' } },
              { ...shape('lm:node:b:shape', 'b', 520, 80), width: 264, height: 112, customData: { locusMap: { kind: 'node', role: 'shape', semanticId: 'b' }, locusMapPresentation: 'c4-reference-v1' } },
              arrow('lm:edge:r-ab:arrow', 'r-ab', 344, 136, points),
            ],
            appState: {}, files: {},
          },
        },
        images: { [viewId]: Buffer.from('diagnostic-png').toString('base64') },
        checks: [{ viewId, testDouble: true }],
        layoutDiagnostics: [{ viewId, diagnostics: [] }],
        diagramMeasurements: { [viewId]: passingMeasurement({ fitZoom }) },
      };
    };
    const emitted = [];
    let caught;
    await assert.rejects(
      buildDiagram({ sourcePath: inputPath, outputDir: outDir, chromiumPath: '/unused' }, {
        browserBuilder,
        browserRestorer: async () => ({
          ok: false, mode: 'restore', viewport: { width: 1600, height: 1000 },
          scenes: { [capturedViewId]: { elements: [], appState: {}, files: {} } }, checks: [],
        }),
        onDiagnostic: item => emitted.push(item),
      }),
      error => { caught = error; return true; },
    );
    const report = JSON.parse(await readFile(join(outDir, 'check.json'), 'utf8'));
    const checkRow = report.checks.find(row => row.code === 'EDGE_ROUTE_DETOUR');
    const adjacentRow = report.checks.find(row => row.code === 'ADJACENT_EDGE_DETOUR');
    assert.equal(checkRow.passed, !expectWarning);
    assert.deepEqual(adjacentRow.limit, { maxRatio: 2.5 });
    const expectedCount = expectWarning ? 1 : 0;
    assert.equal(caught.diagnostics.filter(row => row.code === 'EDGE_ROUTE_DETOUR' && row.severity === 'warning').length, expectedCount);
    assert.equal(report.diagnostics.filter(row => row.code === 'EDGE_ROUTE_DETOUR' && row.severity === 'warning').length, expectedCount);
    assert.equal(emitted.filter(row => row.code === 'EDGE_ROUTE_DETOUR').length, 0);
    if (fitZoom < 0.55) {
      assert.ok(caught.diagnostics.some(row => row.code === 'DIAGRAM_CHECK_FAILED'));
      assert.ok(caught.diagnostics.some(row => row.code === 'FIT_ZOOM_MIN'));
    } else {
      assert.ok(caught.diagnostics.some(row => row.code === 'OFFICIAL_RENDER'));
    }
    if (expectWarning) {
      const diag = report.diagnostics.find(row => row.code === 'EDGE_ROUTE_DETOUR');
      assert.equal(diag.path, '/relations/r-ab');
      assert.deepEqual(diag.ids, ['r-ab']);
    }
  }
});

test('routeDetours formats ADJACENT_EDGE_DETOUR warnings alongside EDGE_ROUTE_DETOUR', () => {
  const diagnostics = routeDetours([
    { code: 'EDGE_ROUTE_DETOUR', severity: 'warning', passed: true, ids: [], value: { count: 0, maxRatio: 0 }, limit: { maxRatio: 4 } },
    { code: 'ADJACENT_EDGE_DETOUR', severity: 'warning', passed: false, ids: ['r-engine-server'], value: { count: 1, maxRatio: 3.12 }, limit: { maxRatio: 2.5 } },
  ]);
  assert.deepEqual(diagnostics.map(d => ({ code: d.code, severity: d.severity, path: d.path, ids: d.ids })), [
    { code: 'ADJACENT_EDGE_DETOUR', severity: 'warning', path: '/relations/r-engine-server', ids: ['r-engine-server'] },
  ]);
  assert.match(diagnostics[0].message, /2\.5× card gap.*3\.12×.*r-engine-server/);
});

test('passing source CLI build calls onDiagnostic for EDGE_ROUTE_DETOUR and omits it for direct routes', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'diagram-cli-detour-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const exec = promisify(execFile);
  const base = {
    schemaVersion: 1,
    id: 'detour-cli',
    title: 'Detour CLI surfacing',
    question: 'Does a passing build report EDGE_ROUTE_DETOUR?',
    profile: 'c4-reference-v1',
    mainPath: ['a', 'b'],
    nodes: [
      { id: 'a', kind: 'component', label: 'A', body: 'Source component.' },
      { id: 'b', kind: 'component', label: 'B', body: 'Target component.' },
    ],
    layout: { mode: 'explicit', routing: 'orthogonal', positions: { a: { x: 80, y: 80 }, b: { x: 520, y: 80 } } },
    page: { legend: false },
  };
  for (const [name, relations, expectWarning] of [
    ['detoured', [{ id: 'r-ab', from: 'a', to: 'b', label: 'calls', ports: { from: { side: 'bottom', at: 0.5 }, to: { side: 'bottom', at: 0.5 } }, route: { waypoints: [{ x: 212, y: 1200 }, { x: 652, y: 1200 }] } }], true],
    ['direct', [{ id: 'r-ab', from: 'a', to: 'b', label: 'calls', ports: { from: { side: 'right', at: 0.5 }, to: { side: 'left', at: 0.5 } } }], false],
  ]) {
    const input = join(directory, `${name}.map.json`), output = join(directory, `${name}-out`);
    await writeFile(input, JSON.stringify({ ...base, relations }));
    const { stderr } = await exec(process.execPath, [
      '--loader', new URL('../helpers/default-routing-loader.mjs', import.meta.url).pathname,
      'scripts/build-map.mjs', '--source', input, '--out-dir', output,
    ], { cwd: new URL('../../', import.meta.url).pathname, timeout: 30000, maxBuffer: 2 * 1024 * 1024 });
    const report = JSON.parse(await readFile(join(output, 'check.json'), 'utf8'));
    assert.equal(report.render, 'passed');
    const expectedCount = expectWarning ? 1 : 0;
    assert.equal(report.diagnostics.filter(row => row.code === 'EDGE_ROUTE_DETOUR' && row.severity === 'warning').length, expectedCount);
    assert.equal(stderr.match(/EDGE_ROUTE_DETOUR/g)?.length ?? 0, expectedCount);
  }
});

test('late restore failure after passing reader checks emits EDGE_ROUTE_DETOUR and MAIN_PATH_MISSING once without duplicates', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'diagram-cli-late-fail-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const exec = promisify(execFile);
  const { pathToFileURL } = await import('node:url');
  const helperBrowserUrl = new URL('../helpers/default-routing-browser.mjs', import.meta.url).href;
  const browserDoublePath = join(directory, 'restore-fail-browser.mjs');
  const loaderPath = join(directory, 'restore-fail-loader.mjs');
  await writeFile(browserDoublePath, [
    `export { runBrowserBuild } from ${JSON.stringify(helperBrowserUrl)};`,
    'export async function runBrowserRestore({ viewport }) {',
    '  return { ok: false, mode: "restore", viewport, scenes: {}, checks: [] };',
    '}',
  ].join('\n'));
  await writeFile(loaderPath, [
    'export async function resolve(specifier, context, nextResolve) {',
    '  if (specifier === "./browserBuild.mjs" && /\\/buildDiagram\\.mjs$/.test(context.parentURL ?? ""))',
    `    return { url: ${JSON.stringify(pathToFileURL(browserDoublePath).href)}, shortCircuit: true };`,
    '  return nextResolve(specifier, context);',
    '}',
  ].join('\n'));
  const input = join(directory, 'late-fail.map.json'), output = join(directory, 'out');
  await writeFile(input, JSON.stringify({
    schemaVersion: 1,
    id: 'detour-late-fail',
    title: 'Late restore failure check',
    question: 'Does a late restore error duplicate warnings?',
    profile: 'c4-reference-v1',
    nodes: [
      { id: 'a', kind: 'component', label: 'A', body: 'Source component.' },
      { id: 'b', kind: 'component', label: 'B', body: 'Target component.' },
    ],
    relations: [
      { id: 'r-ab', from: 'a', to: 'b', label: 'calls', ports: { from: { side: 'bottom', at: 0.5 }, to: { side: 'bottom', at: 0.5 } }, route: { waypoints: [{ x: 212, y: 1200 }, { x: 652, y: 1200 }] } },
    ],
    layout: { mode: 'explicit', routing: 'orthogonal', positions: { a: { x: 80, y: 80 }, b: { x: 520, y: 80 } } },
    page: { legend: false },
  }));
  let failed;
  try {
    await exec(process.execPath, [
      '--loader', loaderPath, 'scripts/build-map.mjs', '--source', input, '--out-dir', output,
    ], { cwd: new URL('../../', import.meta.url).pathname, timeout: 30000, maxBuffer: 2 * 1024 * 1024 });
  } catch (error) { failed = error; }
  assert.ok(failed && failed.code !== 0);
  const report = JSON.parse(await readFile(join(output, 'check.json'), 'utf8'));
  assert.equal(report.status, 'failed');
  assert.equal(report.diagnostics.filter(row => row.code === 'EDGE_ROUTE_DETOUR').length, 1);
  assert.equal(report.diagnostics.filter(row => row.code === 'MAIN_PATH_MISSING').length, 1);
  assert.equal((failed.stderr.match(/EDGE_ROUTE_DETOUR/g) ?? []).length, 1);
  assert.equal((failed.stderr.match(/MAIN_PATH_MISSING/g) ?? []).length, 1);
  assert.ok(failed.stderr.includes('BUILD_FAILURE') || failed.stderr.includes('VIEW') || failed.stderr.includes('BROWSER_RESTORE'));
});
