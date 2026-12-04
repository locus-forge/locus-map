import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { collectMapAuthoring, compileMapSemantics, applyMapLayouts, authoringSnapshot, assertSameAuthoringSnapshot } from '../../src/authoring/mapAuthoring.js';
import { composeDslModel } from '../../src/authoring/excalidrawDsl.js';
import { composeDslChain } from '../../src/authoring/viewTree.js';
import { runAuthorModule } from '../../src/authoring/moduleRunner.mjs';
import { execFileBounded } from '../../src/authoring/boundedProcess.mjs';
import { materializeSourceEvidence } from '../../src/authoring/sourceEvidence.mjs';
import { projectedModel } from '../../src/chain/projection.js';
import { parseAndValidateChain } from '../../src/chain/index.js';
import { layoutModel } from '../../src/adapter/layout.js';
import { inspectSavedSemanticScene } from '../../src/adapter/semanticAdmission.js';
import { createSceneSkeleton } from '../../src/adapter/skeleton.js';
import { containsBox } from '../../src/adapter/layoutDiagnostics.js';
import { saveChainBundle, loadChainBundle } from '../../src/bundle/chain.js';
import { sceneFor } from '../adapter/helpers.js';
import { familyContract as contract, familyPacket, declareFamily } from '../fixtures/authoring/families.mjs';
import { syntheticModel } from '../chain/fixtures.js';

const root = new URL('../../', import.meta.url).pathname;
const fixture = name => new URL(`../fixtures/authoring/${name}`, import.meta.url).pathname;
const has = (code, path) => error => error.diagnostics?.some(item => item.code === code && (!path || item.path === path));
async function inputs(family) {
  const packet = familyPacket(family);
  const evidence = await materializeSourceEvidence(packet.sources, { repositories: { 'https://github.com/locus-forge/locus-map': { root } } });
  return { packet, contract, evidence };
}
function assertFamily(model, view) {
  const projection = projectedModel(model, view), before = structuredClone(projection);
  const geometry = layoutModel(projection);
  assert.equal(geometry.boxes.size, projection.nodes.length);
  assert.equal(geometry.edgeGeometry.size, projection.edges.length);
  assert.deepEqual(geometry.orderedEdges.map(edge => edge.id).sort(), projection.edges.map(edge => edge.id).sort());
  for (const edge of geometry.orderedEdges) assert.equal(edge, projection.edges.find(item => item.id === edge.id));
  const skeleton = createSceneSkeleton(projection);
  assert.equal(skeleton.filter(item => item.customData?.locusMap?.kind === 'edge' && item.type === 'arrow').length, projection.edges.length);
  if (view.family === 'component') {
    for (const edge of projection.edges.filter(edge => edge.kind === 'contains')) {
      assert.ok(containsBox(geometry.boxes.get(edge.from), geometry.boxes.get(edge.to)));
    }
    if (geometry.boxes.has('bundle')) {
      assert.ok(!geometry.containers.has('bundle'));
      assert.ok(geometry.boxes.get('bundle').y < geometry.boxes.get('reader').y, 'independent roots follow lane/order');
    }
  } else {
    assert.equal(geometry.lifelines.size, projection.nodes.length);
    assert.deepEqual(geometry.orderedEdges.map(edge => edge.order), projection.edges.map(edge => edge.order).sort((a, b) => a - b));
    const byHints = [...projection.nodes].sort((a, b) => {
      const l = projection.layout.nodeHints[a.id], r = projection.layout.nodeHints[b.id];
      return l.lane - r.lane || l.order - r.order || a.id.localeCompare(b.id);
    });
    for (let i = 1; i < byHints.length; i++) assert.ok(geometry.boxes.get(byHints[i - 1].id).x < geometry.boxes.get(byHints[i].id).x);
    const arrows = geometry.orderedEdges.map(edge => skeleton.find(item => item.type === 'arrow' && item.customData?.locusMap?.semanticId === edge.id));
    for (let i = 1; i < arrows.length; i++) assert.ok(arrows[i - 1].y + arrows[i - 1].points[0][1] < arrows[i].y + arrows[i].points[0][1]);
  }
  assert.deepEqual(projection, before);
}

for (const family of ['component', 'sequence']) test(`${family}: real .mjs phases preserve semantics and reach family scene geometry`, async () => {
  const input = await inputs(family), before = structuredClone(input);
  const semantic = await runAuthorModule(fixture(`${family}.mjs`), 'semantic', input);
  const result = await runAuthorModule(fixture(`${family}.mjs`), 'layout', { ...input, expectedDefinition: semantic.definition });
  assert.deepEqual(result.model, semantic.model);
  assert.deepEqual(result.model.nodes, input.packet.projection.components.map(({ sourceIds, ...node }) => ({ ...node, evidence: sourceIds })));
  assert.deepEqual(result.model.edges, input.packet.projection.relations.map(({ action, sourceIds, ...edge }) => ({ ...edge, label: action, evidence: sourceIds })));
  assert.deepEqual(result.chain, semantic.chain, 'family layout must remain declarative, without flattened positions');
  for (const view of result.chain.views) assertFamily(result.model, view);
  assert.deepEqual(input, before);

  const [first, second] = result.chain.views;
  const tree = composeDslChain(result.model, { question: result.chain.question, root: {
    ...first, children: [{ trigger: 'research', view: second }],
  } });
  assert.deepEqual(tree, result.chain);

  const scenes = Object.fromEntries(tree.views.map(view => [view.id, sceneFor(projectedModel(result.model, view))]));
  const reopened = await loadChainBundle(await saveChainBundle({ model: result.model, chain: tree, scenes }));
  assert.deepEqual(reopened.model, result.model);
  assert.deepEqual(reopened.chain, tree);
  for (const view of tree.views) assertFamily(reopened.model, view);
});

for (const family of ['component', 'sequence']) test(`${family}: author-worker runs cold with engines, fetch and WASM blocked`, async () => {
  const input = await inputs(family);
  const args = ['--experimental-loader', join(root, 'tests/bundle/fixtures/block-layout-engines-loader.mjs'),
    '--import', fixture('block-family-runtime.mjs'), join(root, 'src/authoring/author-worker.mjs')];
  const invoke = async (phase, body) => JSON.parse((await execFileBounded(process.execPath, [...args, phase, fixture(`${family}.mjs`)],
    { input: JSON.stringify(body), cwd: root, timeoutMs: 20000 })).stdout);
  const semantic = await invoke('semantic', input);
  const result = await invoke('layout', { ...input, expectedDefinition: semantic.definition });
  assert.deepEqual(result.model, semantic.model);
  assert.deepEqual(result.chain, semantic.chain);
});

test('family callbacks are refused without execution; general graph callbacks remain required', () => {
  for (const family of ['component', 'sequence']) for (const arrange of [null, 42, () => { throw new Error('must not run'); }]) {
    assert.throws(() => collectMapAuthoring(map => declareFamily({ ...map, view: value => map.view({ ...value, arrange }) }, family)), has('DSL_ARRANGE_UNSUPPORTED', '/views/0/arrange'));
  }
  for (const family of ['semantic', 'decision']) assert.throws(() => collectMapAuthoring(map => map.view({ family })), has('ARRANGE_REQUIRED'));
});

test('author layout cannot alter R6 meaning, admit unknown fields or bypass the phase snapshot', async () => {
  const input = await inputs('component');
  const original = collectMapAuthoring(map => declareFamily(map, 'component'));
  for (const change of [d => { d.views[0].family = 'semantic'; }, d => { d.views[0].nodeIds.reverse(); }, d => { d.views[0].maxNodes++; },
    d => { d.nodes[0].label = 'Different'; }, d => { d.edges[0].kind = 'data'; }]) {
    const value = collectMapAuthoring(map => declareFamily(map, 'component')); change(value);
    assert.throws(() => compileMapSemantics(value, input.packet, contract, input.evidence), error => error.diagnostics?.some(item => item.code.endsWith('_PACKET_DRIFT')));
  }
  for (const layout of [{ family: 'semantic' }, { unknown: true }, { nodeHints: { foreign: { lane: 0 } } }, { positions: {} }, { routes: {} }, null]) {
    const value = collectMapAuthoring(map => declareFamily(map, 'component', layout));
    assert.throws(() => compileMapSemantics(value, input.packet, contract, input.evidence));
    const { model, chain } = compileMapSemantics(original, input.packet, contract, input.evidence);
    assert.throws(() => composeDslChain(model, { question: chain.question, root: { ...chain.views[0], layout,
      children: [{ trigger: 'research', view: chain.views[1] }] } }));
  }
  const snapshot = authoringSnapshot(original);
  for (const change of [d => { d.views[0].layout.nodeHints.reader.order++; }, d => { d.views[0].arrange = () => {}; }]) {
    const value = collectMapAuthoring(map => declareFamily(map, 'component')); change(value);
    assert.throws(() => assertSameAuthoringSnapshot(authoringSnapshot(value), snapshot), has('AUTHOR_CHANGED_BETWEEN_PHASES'));
  }
});

test('rank and sequence direction remain readable, warn through scene callback and survive old bundles', async () => {
  for (const family of ['component', 'sequence']) {
    const input = await inputs(family), definition = collectMapAuthoring(map => declareFamily(map, family));
    const { model, chain } = compileMapSemantics(definition, input.packet, contract, input.evidence);
    for (const direction of family === 'sequence' ? ['LR', 'TB'] : [undefined]) {
      const legacy = structuredClone(chain);
      legacy.views[0].layout.nodeHints.reader.rank = 7;
      if (direction) legacy.views[0].layout.direction = direction;
      const admitted = parseAndValidateChain(legacy, model), projected = projectedModel(model, admitted.views[0]);
      let diagnostics;
      const actual = createSceneSkeleton(projected, undefined, { onLayoutDiagnostics: value => { diagnostics = value; } });
      assert.ok(diagnostics.some(item => item.code === 'NODE_RANK_IGNORED' && item.path === '/layout/nodeHints/reader/rank' && item.severity === 'warning'));
      if (direction) assert.ok(diagnostics.some(item => item.code === 'SEQUENCE_DIRECTION_IGNORED' && item.path === '/layout/direction' && item.severity === 'warning'));
      assert.deepEqual(actual, createSceneSkeleton(projectedModel(model, chain.views[0])), 'warnings must not alter old geometry or scene records');
      assert.throws(() => composeDslModel(projected), has('NODE_RANK_IGNORED', '/layout/nodeHints/reader/rank'));
      const scenes = Object.fromEntries(admitted.views.map(view => [view.id, sceneFor(projectedModel(model, view))]));
      const reopened = await loadChainBundle(await saveChainBundle({ model, chain: admitted, scenes }));
      assert.deepEqual(reopened.chain, admitted);
      assert.deepEqual(reopened.model, model);
      for (const view of admitted.views) {
        const scene = reopened.scenes[view.id];
        assert.equal(inspectSavedSemanticScene(projectedModel(model, view), scene).valid, true);
        const geometryAndMeaning = value => value.elements.map(({ id, x, y, width, height, points, text, originalText, customData }) =>
          ({ id, x, y, width, height, points, text, originalText, customData }));
        assert.deepEqual(geometryAndMeaning(scene), geometryAndMeaning(scenes[view.id]));
      }
    }
  }
});

test('general graph composition preserves routes and overrides valid input positions', () => {
  for (const family of ['semantic', 'decision']) {
    const model = syntheticModel(); model.layout = { family, positions: Object.fromEntries(model.nodes.map(node => [node.id, { x: 999, y: 999 }])),
      routes: Object.fromEntries(model.edges.map(edge => [edge.id, { sourceSide: 'right', targetSide: 'left' }])) };
    const before = structuredClone(model);
    const result = composeDslModel(model, ({ nodes, layout }) => layout.row(nodes, { x: 40, y: 60 }));
    assert.equal(result.layout.positions.actor.x, 40);
    assert.deepEqual(result.layout.routes, model.layout.routes);
    assert.deepEqual(model, before);
    model.layout.nodeHints = { actor: { rank: 1 } };
    assert.ok(layoutModel(model).diagnostics.some(item => item.code === 'NODE_RANK_IGNORED' && item.path === '/layout/nodeHints/actor/rank' && item.severity === 'warning'));
    assert.throws(() => composeDslModel(model, () => { throw new Error('must not run'); }), has('NODE_RANK_IGNORED', '/layout/nodeHints/actor/rank'));
  }
});

test('build-map CLI exposes exact author-view rank and direction refusals', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'family-authoring-cli-'));
  try {
    for (const [family, layout, code, path] of [
      ['component', { nodeHints: { reader: { rank: 1 } } }, 'NODE_RANK_IGNORED', '/views/0/layout/nodeHints/reader/rank'],
      ['sequence', { direction: 'LR' }, 'SEQUENCE_DIRECTION_IGNORED', '/views/0/layout/direction'],
      ['sequence', { direction: 'TB' }, 'SEQUENCE_DIRECTION_IGNORED', '/views/0/layout/direction'],
    ]) {
      const author = join(directory, 'author.mjs'), packet = join(directory, 'packet.json'), bindings = join(directory, 'bindings.json');
      await writeFile(author, `import { declareFamily } from ${JSON.stringify(new URL('../fixtures/authoring/families.mjs', import.meta.url).href)};\nexport default map => declareFamily(map, ${JSON.stringify(family)}, ${JSON.stringify(layout)});\n`);
      await writeFile(packet, JSON.stringify(familyPacket(family)));
      await writeFile(bindings, JSON.stringify({ repositories: { 'https://github.com/locus-forge/locus-map': { root } } }));
      await assert.rejects(() => execFileBounded(process.execPath, [join(root, 'scripts/build-map.mjs'), '--author', author, '--research', packet,
        '--source-bindings', bindings, '--out-dir', join(directory, 'output')], { cwd: root, timeoutMs: 20000 }), error => {
        assert.equal(error.code, 2); assert.ok(error.stderr.includes(`${code} ${path}:`), error.stderr); return true;
      });
    }
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('non-JSON author layout fields fail before they can disappear or execute accessors', () => {
  for (const value of [() => 42, undefined]) {
    assert.throws(() => collectMapAuthoring(map => declareFamily(map, 'component', { unknown: value })),
      has('NON_JSON_DECLARATION', '/views/0/layout/unknown'));
  }
  let reads = 0;
  const layout = { get direction() { reads++; return 'LR'; } };
  assert.throws(() => collectMapAuthoring(map => declareFamily(map, 'component', layout)),
    has('NON_JSON_DECLARATION', '/views/0/layout/direction'));
  assert.equal(reads, 0);
  for (const field of ['layout', 'arrange']) {
    assert.throws(() => collectMapAuthoring(map => declareFamily({ ...map, view(value) {
      Object.defineProperty(value, field, { enumerable: true, get() { reads++; return undefined; } });
      map.view(value);
    } }, 'component')), has('NON_JSON_DECLARATION', `/views/0/${field}`));
    assert.equal(reads, 0);
  }
});

test('real .mjs semantic child refuses a function hidden inside author-only layout', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'non-json-author-layout-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const author = join(directory, 'author.mjs');
  await writeFile(author, `import { declareFamily } from ${JSON.stringify(new URL('../fixtures/authoring/families.mjs', import.meta.url).href)};\nexport default map => declareFamily(map, 'component', { unknown: () => 42 });\n`);
  await assert.rejects(runAuthorModule(author, 'semantic', await inputs('component')),
    has('NON_JSON_DECLARATION', '/views/0/layout/unknown'));
});


test('packet projection retains component and sequence family placement without arrange', async () => {
  for (const family of ['component', 'sequence']) {
    const input = await inputs(family);
    const definition = collectMapAuthoring(map => map.fromPacket({ diagram: { id: `${family}-packet`, title: 'Family packet' } }), input);
    const compiled = compileMapSemantics(definition, input.packet, contract, input.evidence);
    const chain = applyMapLayouts(definition, compiled.model, compiled.chain);
    assert.deepEqual(compiled.model.nodes.map(node => node.id), input.packet.projection.components.map(node => node.id));
    assert.deepEqual(compiled.model.edges.map(edge => edge.condition), input.packet.projection.relations.map(edge => edge.condition));
    const projected = projectedModel(compiled.model, chain.views[0]);
    const geometry = layoutModel(projected);
    assert.equal(geometry.boxes.size, projected.nodes.length);
    assert.equal(geometry.edgeGeometry.size, projected.edges.length);
    assert.equal(inspectSavedSemanticScene(projected, sceneFor(projected)).valid, true);
  }
});
