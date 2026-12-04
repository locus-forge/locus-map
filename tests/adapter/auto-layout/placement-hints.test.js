import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createSceneSkeleton, inspectC4Layout } from '../../../src/adapter/index.js';
import { layoutModel } from '../../../src/adapter/layout.js';
import { initLayoutEngines } from '../../../src/adapter/autoLayout/engines.js';
import { checkPlacements, measureElements, modelPlacementAssertions } from '../../../scripts/traceability/view.mjs';
import { validateModel } from '../../../src/contract/index.js';
import { validateChain } from '../../../src/chain/index.js';
import { compileLayoutHints } from '../../../src/contract/layoutHints.js';
import { checkPlacementHints } from '@locus-forge/locus-draw/graph-layout';

const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const synthetic = read('../../fixtures/layouts/semantic.json');
const engines = await initLayoutEngines();
const positions = layout => Object.fromEntries([...layout.boxes].map(([id, box]) => [id, { x: box.x, y: box.y }]));
const authorChecks = (model, layout) => checkPlacements(new Map([...layout.boxes]
  .map(([id, box]) => [id, { box }])), modelPlacementAssertions(model));

test('side and bottom hints hold in final coordinates', () => {
  for (const [base, left, right, bottom] of [
    [synthetic, 'client', 'worker', 'store'],
  ]) for (const family of ['semantic', 'decision']) {
    const model = structuredClone(base);
    model.layout = { family, hints: [{ node: left, place: 'left' }, { node: right, place: 'right' },
      { node: bottom, place: 'bottom' }] };
    assert.equal(validateModel(model).valid, true);
    for (const mode of ['automatic', 'partial', 'complete']) {
      const automatic = layoutModel(model, engines);
      const pinned = structuredClone(model);
      if (mode === 'partial') pinned.layout.positions = { [left]: positions(automatic)[left] };
      if (mode === 'complete') pinned.layout.positions = positions(automatic);
      const layout = layoutModel(pinned, engines);
      assert.ok(authorChecks(pinned, layout).every(item => item.met), `${base.id}/${family}/${mode}`);
      assert.ok(!layout.diagnostics.some(item => item.code === 'PLACEMENT_HINT_UNMET'));
    }
  }
});

test('multiple side cards are separated, ordered by partner median and exempt from initiator top', () => {
  const model = structuredClone(synthetic);
  model.layout = { family: 'semantic', hints: [{ node: 'client', place: 'left' },
    { node: 'worker', place: 'left' }, { node: 'store', place: 'bottom' }] };
  const layout = layoutModel(model, engines);
  assert.ok(authorChecks(model, layout).every(item => item.met));
  const side = ['client', 'worker'].map(id => layout.boxes.get(id)).sort((a, b) => a.y - b.y);
  assert.ok(side[1].y >= side[0].y + side[0].height);
  assert.equal(inspectC4Layout(model, createSceneSkeleton(model, engines)).metrics.initiatorsOnTop, true);
});

test('unmet pinned hints warn at exact paths while complete positions bypass Graphviz', () => {
  const model = structuredClone(synthetic);
  model.layout = { family: 'semantic', direction: 'LR', nodeHints: { client: { order: 0 } },
    hints: [{ node: 'client', place: 'left' }] };
  const automatic = layoutModel(model, engines);
  for (const mode of ['partial', 'complete']) {
    const pinned = structuredClone(model);
    const pins = positions(automatic);
    pins.client = { x: 5000, y: 80 };
    pinned.layout.positions = mode === 'partial' ? { client: pins.client } : pins;
    const layout = layoutModel(pinned, { ...engines, graphviz: mode === 'complete'
      ? { layout() { throw new Error('Graphviz must not run'); } } : engines.graphviz });
    assert.equal(layout.boxes.get('client').x, 5000);
    assert.ok(layout.diagnostics.some(item => item.code === 'PLACEMENT_HINT_UNMET'
      && item.path === '/layout/hints/0' && item.severity === 'warning'));
    assert.equal(authorChecks(pinned, layout)[0].met, false);
    assert.equal(layout.diagnostics.some(item => item.code === 'LAYOUT_DIRECTION_IGNORED'), mode !== 'complete');
    assert.equal(layout.diagnostics.some(item => item.code === 'NODE_HINTS_IGNORED'), mode !== 'complete');
  }
});

test('final-coordinate validation marks unmet automatic hints as errors', () => {
  const model = structuredClone(synthetic);
  model.layout = { family: 'semantic', hints: [{ node: 'api', place: 'top' }] };
  const boxes = layoutModel(model, engines).boxes;
  boxes.get('api').y = 5000;
  const diagnostics = checkPlacementHints(boxes, compileLayoutHints(model), 'error');
  assert.ok(diagnostics.some(item => item.code === 'PLACEMENT_HINT_UNMET'
    && item.path === '/layout/hints/0' && item.severity === 'error'));
});

test('multiple side cards preserve a bottom band even when it is the only main card', () => {
  const model = structuredClone(synthetic);
  model.layout = { family: 'semantic', hints: [{ node: 'client', place: 'left' },
    { node: 'worker', place: 'left' }, { node: 'api', place: 'right' }, { node: 'store', place: 'bottom' }] };
  const layout = layoutModel(model, engines);
  assert.ok(authorChecks(model, layout).every(item => item.met));
});

test('LR and nodeHints remain admitted and yield nonblocking placement warnings', () => {
  const model = structuredClone(synthetic);
  model.layout = { family: 'semantic', direction: 'LR', hints: [{ row: ['api', 'worker'] }],
    nodeHints: { client: { order: 0 } } };
  assert.equal(validateModel(model).valid, true);
  const diagnostics = layoutModel(model, engines).diagnostics;
  for (const [code, path] of [['LAYOUT_DIRECTION_IGNORED', '/layout/direction'], ['NODE_HINTS_IGNORED', '/layout/nodeHints']]) {
    assert.ok(diagnostics.some(item => item.code === code && item.path === path && item.severity === 'warning'));
  }
});

test('side-column conflicts retain the exact view hint path in chain admission', () => {
  const model = structuredClone(synthetic);
  const view = id => ({id,title:id,question:'Размещение',family:'semantic',nodeIds:model.nodes.map(n=>n.id),edgeIds:model.edges.map(e=>e.id)});
  const chain = {schemaVersion:1,rootViewId:'root',question:'Конфликт подсказок',views:[view('root'),view('detail')],links:[{fromViewId:'root',trigger:'api',toViewId:'detail'}]};
  chain.views[0].layout={hints:[{row:['client','api']},{node:'client',place:'left'}]};
  const result=validateChain(chain,model);
  assert.equal(result.valid,false);
  assert(result.diagnostics.some(d=>d.code==='HINT_CONFLICT' && d.path==='/views/0/layout/hints/0'));
});

test('all-side and disconnected views keep finite separated geometry', () => {
  const model = structuredClone(synthetic);
  model.edges = [];
  model.layout = { family: 'semantic', hints: model.nodes.map((node, index) => ({ node: node.id,
    place: index % 2 ? 'right' : 'left' })) };
  const layout = layoutModel(model, engines);
  assert.ok([...layout.boxes.values()].every(box => [box.x, box.y].every(Number.isFinite)));
  assert.ok(authorChecks(model, layout).every(item => item.met));
});

test('four cards per side respect extreme bands with unequal card heights', () => {
  const model = structuredClone(synthetic);
  const sides = ['left', 'right'].flatMap(side => Array.from({ length: 4 }, (_, index) => ({
    ...structuredClone(synthetic.nodes[1]), id: `${side}-${index}`, label: `Side ${index} ` + 'detail '.repeat(index * 6),
  })));
  model.nodes = [model.nodes[0], model.nodes[3], ...sides];
  model.edges = sides.map((node, index) => ({ ...structuredClone(synthetic.edges[0]), id: `side-edge-${index}`,
    from: node.id, to: index % 2 ? 'store' : 'client', label: 'calls' }));
  model.layout = { family: 'semantic', hints: [{ node: 'client', place: 'top' }, { node: 'store', place: 'bottom' },
    ...sides.map(node => ({ node: node.id, place: node.id.startsWith('left') ? 'left' : 'right' }))] };
  assert.equal(validateModel(model).valid, true);
  const layout = layoutModel(model, engines);
  assert.ok(authorChecks(model, layout).every(item => item.met));
  for (const side of ['left', 'right']) {
    const column = sides.filter(node => node.id.startsWith(side)).map(node => layout.boxes.get(node.id)).sort((a, b) => a.y - b.y);
    assert.ok(column.slice(1).every((box, index) => box.y >= column[index].y + column[index].height));
  }
});

test('a Fit loss above twenty percent warns with numbers matching the author measure', () => {
  const model = structuredClone(synthetic);
  model.layout = { family: 'semantic', hints: [{ row: ['api', 'worker', 'store'] }, { node: 'client', place: 'left' }] };
  const layout = layoutModel(model, engines);
  const diagnostic = layout.diagnostics.find(item => item.code === 'PLACEMENT_FIT_DROP');
  assert.ok(diagnostic && diagnostic.severity === 'warning' && diagnostic.path === '/layout/hints');
  const baseline = structuredClone(model);
  baseline.layout.hints.pop();
  const measured = candidate => measureElements(candidate, createSceneSkeleton(candidate, engines),
    { source: 'fresh', layout: layoutModel(candidate, engines), shortestPaths: false }).fit.fitApplication;
  assert.ok(Math.abs(diagnostic.baselineFit - measured(baseline)) < 0.00051);
  assert.ok(Math.abs(diagnostic.actualFit - measured(model)) < 0.00051);
  assert.ok(diagnostic.drop > 0.2);
});

test('a failed Fit reference reports its cause without refusing the side layout', () => {
  const model = structuredClone(synthetic);
  model.layout = { family: 'semantic', hints: [{ node: 'client', place: 'left' }] };
  // Fail only the reference engine request, independently of card dimensions
  // and incidental routing failures in a large architecture fixture.
  let requests = 0;
  const referenceFailure = { ...engines, graphviz: { layout(...args) {
    if (++requests === 2) throw new Error('reference engine unavailable');
    return engines.graphviz.layout(...args);
  } } };
  const layout = layoutModel(model, referenceFailure);
  assert.ok(authorChecks(model, layout).every(item => item.met));
  const diagnostic = layout.diagnostics.find(item => item.code === 'PLACEMENT_FIT_UNAVAILABLE');
  assert.equal(diagnostic?.severity, 'warning');
  assert.ok(diagnostic.baselineDiagnostics.some(item => item.code === 'PLACEMENT_FAILED'
    && item.message.includes('reference engine unavailable')));
  assert.equal(layout.fitComparison.status, 'unavailable');
});

test('pinning all coordinates cannot turn a failed side Fit comparison into a pass', () => {
  const model = structuredClone(synthetic);
  model.layout = { family: 'semantic', hints: [{ row: ['api', 'worker', 'store'] }, { node: 'client', place: 'left' }] };
  const automatic = layoutModel(model, engines);
  assert.equal(automatic.fitComparison.status, 'measured');
  assert.equal(automatic.fitComparison.passed, false);
  model.layout.positions = positions(automatic);
  const pinned = layoutModel(model, engines);
  assert.equal(pinned.fitComparison.status, 'unverified');
  assert.equal(pinned.fitComparison.passed, undefined);
  assert.equal(pinned.fitComparison.actualFit, automatic.fitComparison.actualFit);
  assert.ok(pinned.diagnostics.some(item => item.code === 'PLACEMENT_FIT_UNVERIFIED' && item.path === '/layout/hints'));
});

test('scene generation reports full layout diagnostics separately from scene elements', () => {
  const model = structuredClone(synthetic);
  model.layout = { family: 'semantic', hints: [{ row: ['api', 'worker', 'store'] }, { node: 'client', place: 'left' }] };
  let diagnostics;
  const scene = createSceneSkeleton(model, engines, { onLayoutDiagnostics: value => { diagnostics = value; } });
  const fit = diagnostics.find(item => item.code === 'PLACEMENT_FIT_DROP');
  assert.equal(fit?.path, '/layout/hints');
  assert.ok(fit.baselineFit > fit.actualFit && fit.drop > 0.2);
  assert.ok(!JSON.stringify(scene).includes('PLACEMENT_FIT_DROP'));
  diagnostics.length = 0;
  assert.deepEqual(createSceneSkeleton(model, engines), scene);
});

test('side columns and partial pins preserve labels and report actual final diagnostics', () => {
  for(const family of ['semantic','decision'])for(const sides of [[['client','left'],['worker','right']],[['client','left'],['worker','left']],[['client','right'],['worker','right']]]) {
    const model=structuredClone(synthetic);
    model.layout={family,hints:[...sides.map(([node,place])=>({node,place})),{node:'store',place:'bottom'}]};
    const automatic=layoutModel(model,engines);
    const pin={...positions(automatic).client};
    model.layout.positions={client:pin};
    const layout=layoutModel(model,engines);
    assert.deepEqual(positions(layout).client,pin);
    assert(authorChecks(model,layout).every(item=>item.met));
    for (const result of [automatic, layout]) {
      assert.equal(result.fitComparison.status, 'measured');
      assert.equal(result.fitComparison.passed, true);
      assert.ok(result.fitComparison.drop <= 0.2);
      assert.ok(!result.diagnostics.some(item => item.code === 'PLACEMENT_FIT_DROP'));
    }
    const baseline=structuredClone(model);delete baseline.layout.positions;baseline.layout.hints=baseline.layout.hints.filter(h=>!['left','right'].includes(h.place));
    const missing=l=>l.diagnostics.filter(d=>d.code==='LABEL_NO_SLOT').map(d=>d.path);
    const oldMissing=new Set(missing(layoutModel(baseline,engines)));
    assert(missing(layout).every(p=>oldMissing.has(p)));
    let diagnostics;createSceneSkeleton(model,engines,{onLayoutDiagnostics:value=>{diagnostics=value;}});
    assert.deepEqual(diagnostics,layout.diagnostics);
  }
});

test('explicit pins diagnose unmet rows, relative constraints and extreme bands after placement', () => {
  for (const [hint, pin] of [
    [{ row: ['api', 'worker'] }, { worker: { x: 5000, y: 5000 } }],
    [{ node: 'worker', rightOf: 'api' }, { worker: { x: -5000, y: 5000 } }],
    [{ node: 'worker', below: 'api' }, { worker: { x: 5000, y: -5000 } }],
    [{ node: 'store', place: 'bottom' }, { store: { x: 5000, y: -5000 } }],
  ]) {
    const model = structuredClone(synthetic);
    model.layout = { family: 'semantic', hints: [hint], positions: pin };
    const layout = layoutModel(model, engines);
    assert.ok(layout.diagnostics.some(item => item.code === 'PLACEMENT_HINT_UNMET'
      && item.path === '/layout/hints/0' && item.severity === 'warning'), JSON.stringify(hint));
    for (const [id, position] of Object.entries(pin)) assert.deepEqual(positions(layout)[id], position);
  }
});

test('Map model and chain admission agree with final diagram screen orders', async () => {
  const { compileDiagramSource } = await import('../../../src/authoring/diagramSource.js');
  const { projectedModel } = await import('../../../src/chain/projection.js');
  for (const profile of ['c4-reference-v1', 'editorial-v1']) for (const direction of ['TB', 'LR']) {
    const source = read('../../fixtures/authoring/diagram-source-auto-lr.map.json');
    source.profile = profile;
    if (profile === 'editorial-v1') source.accent = 'api';
    source.layout = { mode: 'auto', direction, hints: [{ node: 'api', rightOf: 'entry' },
      { node: 'worker', rightOf: 'api' }, { node: 'store', rightOf: 'api' }, { node: 'store', below: 'worker' }] };
    const { model, chain } = compileDiagramSource(source);
    assert.equal(validateModel(model).valid, true);
    assert.equal(validateChain(chain, model).valid, true);
    const projection = projectedModel(model, chain.views[0]), built = layoutModel(projection, engines);
    const api = built.boxes.get('api'), worker = built.boxes.get('worker'), store = built.boxes.get('store');
    assert(worker.x >= api.x + api.width && store.x >= api.x + api.width);
    assert(store.y >= worker.y + worker.height);
    assert.equal(built.diagnostics.some(row => row.code === 'LAYOUT_DIRECTION_IGNORED' || row.code === 'PLACEMENT_HINT_UNMET'), false);
  }
});
