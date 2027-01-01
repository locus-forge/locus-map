import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { link, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { layoutGraph, layoutComponent, layoutSequence } from '@locus-forge/locus-draw/graph-layout';
import { layoutModel, nodeSize } from '../../src/adapter/layout.js';
import { toLayoutRequest } from '../../src/adapter/autoLayout/shared.js';
import { initLayoutEngines } from '../../src/adapter/autoLayout/engines.js';
import { resolveEdgeDisplay, resolveEdgeAuthoredText } from '../../src/adapter/edgeCues.js';
import { createSceneSkeleton } from '../../src/adapter/skeleton.js';
import { semanticElementId } from '../../src/adapter/identity.js';
import { EDGE_FONT_SIZE } from '../../src/adapter/nativePresentation.js';
import { savedCardTemplate } from '../../src/adapter/cards/template.js';
import { resolve as blockEngineImport } from '../bundle/fixtures/block-layout-engines-loader.mjs';
import { refreshLayoutAssets } from '../../scripts/prepare-assets.mjs';

const read = name => JSON.parse(readFileSync(new URL(`../fixtures/layouts/${name}.json`, import.meta.url)));
const sizesFor = model => new Map(model.nodes.map(node => [node.id, nodeSize(node, model.layout.family)]));
const freeze = value => {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
};

test('Map compiles measured geometry and exact decision labels while retaining its full semantic document', () => {
  const model = read('decision');
  const sourceBacked = JSON.parse(readFileSync(new URL('../fixtures/contract/component.json', import.meta.url)));
  const [evidenceId, evidence] = Object.entries(sourceBacked.evidence).find(([, value]) => value.source?.type === 'repository');
  model.evidence[evidenceId] = evidence;
  model.nodes[1].evidence.push(evidenceId);
  model.edges[0].evidence.push(evidenceId);
  const before = structuredClone(model);
  freeze(model);
  const sizes = sizesFor(model), request = toLayoutRequest(model, sizes);
  assert.deepEqual(request.nodes, model.nodes.map(node => ({ id: node.id, ...sizes.get(node.id),
    shape: node.kind === 'decision' ? 'diamond' : 'rectangle' })));
  assert.deepEqual(request.edges, model.edges.map(edge => ({ id: edge.id, from: edge.from, to: edge.to,
    label: resolveEdgeDisplay(model, edge) })));
  assert.match(request.edges.find(edge => edge.id === 'yes').label, /valid payload/u);
  assert.deepEqual(request.defaultTopIds, ['request']);
  assert.deepEqual(request.profile, { baseNodeGap: 96, wideLabelCorridors: false, alignAdjacentRows: false,
    preferContentLabels: false, routeNudge: 140 });
  assert.deepEqual(request.fit, { viewport: { width: 1898, height: 909 }, minZoom: 0.1, maxZoom: 30,
    paddingFraction: 0.94, maxSideDrop: 0.2 });
  assert.equal(model.evidence[evidenceId].source.repository, evidence.source.repository);
  assert.deepEqual(model.nodes[1].evidence, before.nodes[1].evidence);
  assert.deepEqual(model, before);
});

test('Map selects external initiators and presentation membership before shared geometry', () => {
  const model = read('semantic');
  model.nodes[1].technical = { ...model.nodes[1].technical, type: 'Software System', external: true };
  model.nodes[2].technical = { ...model.nodes[2].technical, type: 'Software System', external: true };
  model.edges = [{ ...model.edges[0], id: 'self', from: 'api', to: 'api' },
    { ...model.edges[1], from: 'api', to: 'worker' }];
  model.layout.areas = [{ id: 'whole', title: 'Presented systems', nodeIds: ['api'] },
    { id: 'inside', parentId: 'whole', title: 'Nested area', nodeIds: ['worker'] }];
  model.layout.hints = [{ node: 'client', below: 'api' }];
  const request = toLayoutRequest(model, sizesFor(model));
  assert.deepEqual(request.defaultTopIds, ['client', 'api']);
  assert.deepEqual(request.constraints, [{ type: 'below', node: 'client', other: 'api', index: 0 }]);
  assert.deepEqual(request.areas, model.layout.areas.map(area => ({ ...area,
    typography: { fontSize: 24, lineHeight: 1.25 } })));
  assert.deepEqual(request.profile, { baseNodeGap: null, wideLabelCorridors: true, alignAdjacentRows: true,
    preferContentLabels: true, routeNudge: 64 });
});

test('the real Map consumer returns shared geometry and rejoins every original edge by stable ID', async () => {
  const model = read('decision');
  model.edges.reverse();
  const before = structuredClone(model);
  freeze(model);
  const runtime = await initLayoutEngines();
  const shared = layoutGraph(toLayoutRequest(model, sizesFor(model)), { runtime });
  const actual = layoutModel(model, runtime);
  assert.deepEqual(actual.boxes, shared.boxes);
  assert.deepEqual(actual.fitComparison, shared.fitComparison);
  assert.deepEqual(actual.orderedEdges.map(edge => edge.id), shared.orderedEdges.map(edge => edge.id));
  for (const edge of actual.orderedEdges) assert.equal(edge, model.edges.find(original => original.id === edge.id));
  for (const [id, route] of actual.edgeRoutes) {
    assert.equal(route.edge, model.edges.find(edge => edge.id === id));
    const { edge, ...geometry } = route, { edge: sharedEdge, ...expected } = shared.edgeRoutes.get(id);
    assert.deepEqual(geometry, expected);
  }
  assert.deepEqual(model, before);
});

test('complete explicit geometry reaches the shared consumer without acquiring engines or changing pins', () => {
  const model = read('semantic');
  model.layout.positions = Object.fromEntries(model.nodes.map((node, index) => [node.id, { x: 80 + index * 900, y: 80 }]));
  model.layout.routes = Object.fromEntries(model.edges.map(edge => [edge.id, { sourceSide: 'right', targetSide: 'left' }]));
  const before = structuredClone(model);
  freeze(model);
  const result = layoutModel(model);
  for (const [id, pin] of Object.entries(model.layout.positions)) {
    assert.equal(result.boxes.get(id).x, pin.x);
    assert.equal(result.boxes.get(id).y, pin.y);
  }
  assert.ok([...result.edgeRoutes.values()].every(route => route.manual));
  assert.deepEqual(model, before);
});

test('complete routes skip routing while automatic placement preserves an exact partial pin', async () => {
  const model = read('semantic');
  model.layout.positions = { client: { x: 80, y: 45 } };
  model.layout.routes = Object.fromEntries(model.edges.map(edge => [edge.id, { sourceSide: 'bottom', targetSide: 'top' }]));
  const runtime = await initLayoutEngines();
  const Avoid = new Proxy({}, { get() { throw new Error('Complete routes must not acquire the router.'); } });
  const result = layoutModel(model, { graphviz: runtime.graphviz, Avoid });
  assert.equal(result.boxes.get('client').x, 80);
  assert.equal(result.boxes.get('client').y, 45);
  assert.ok([...result.edgeRoutes.values()].every(route => route.manual));
});

test('saved-scene import blockers cover the installed engine entry and its internal engine modules', async () => {
  const context = { parentURL: 'file:///consumer/node_modules/@locus-forge/locus-draw/dist/graph-layout/index.js' };
  const next = () => Promise.resolve({ url: 'allowed' });
  for (const specifier of ['@locus-forge/locus-draw/graph-layout/engines',
    './engines.js', './engines-node.js', 'libavoid-js', '@hpcc-js/wasm-graphviz']) {
    await assert.rejects(blockEngineImport(specifier, context, next), { code: 'ENGINE_IMPORT_BLOCKED' });
  }
  assert.deepEqual(await blockEngineImport('@locus-forge/locus-draw/graph-layout', context, next), { url: 'allowed' });
});

for (const direction of ['LR', 'TB']) test(`Map owns component hierarchy and order while shared geometry supplies ${direction} boxes and paths`, () => {
  const model = read('component');
  model.nodes.reverse();
  model.edges.reverse();
  model.layout.direction = direction;
  model.layout.nodeHints = { worker: { lane: 0, order: 0 }, api: { lane: 0, order: 1 } };
  const before = structuredClone(model);
  freeze(model);
  const nodes = new Map(model.nodes.map(node => [node.id, node]));
  const orderedEdges = ['owns-api', 'owns-worker', 'queue'].map(id => model.edges.find(edge => edge.id === id));
  const shared = layoutComponent({
    nodes: ['worker', 'system', 'api'].map(id => ({ id, ...nodeSize(nodes.get(id), 'component'),
      children: id === 'system' ? ['worker', 'api'] : [] })),
    roots: ['system'], direction, labelFontSize: EDGE_FONT_SIZE,
    relations: orderedEdges.map(edge => ({ id: edge.id, from: edge.from, to: edge.to,
      label: resolveEdgeDisplay(model, edge), headerRail: edge.kind === 'contains' })),
  });
  const actual = layoutModel(model);
  assert.deepEqual(actual.boxes, shared.boxes);
  assert.deepEqual(actual.edgeGeometry, shared.edgeGeometry);
  assert.deepEqual(actual.containers, new Set(['system']));
  assert.deepEqual(actual.orderedEdges, orderedEdges);
  for (const edge of actual.orderedEdges) assert.equal(edge, model.edges.find(source => source.id === edge.id));
  const skeleton = createSceneSkeleton(model);
  for (const edge of orderedEdges) {
    const arrow = skeleton.find(element => element.id === semanticElementId('edge', edge.id));
    const geometry = shared.edgeGeometry.get(edge.id);
    assert.deepEqual({ x: arrow.x, y: arrow.y, points: arrow.points }, geometry);
    assert.equal(arrow.start.id, semanticElementId('node', edge.from));
    assert.equal(arrow.end.id, semanticElementId('node', edge.to));
  }
  assert.deepEqual(model, before);
});

for (const marker of [undefined, 'e2', 'c4-2b']) test(`Map retains sequence execution order and presentation choice for ${marker ?? 'pre-E2'}`, () => {
  const model = read('sequence');
  model.nodes.reverse();
  model.edges.reverse();
  model.edges.find(edge => edge.id === 'persist').condition = 'accepted';
  const before = structuredClone(model);
  freeze(model);
  const template = savedCardTemplate(marker), legacy = marker === undefined;
  const orderedEdges = ['request', 'persist', 'ack', 'response'].map(id => model.edges.find(edge => edge.id === id));
  const shared = layoutSequence({
    participants: ['client', 'api', 'store'].map(id => ({ id,
      ...nodeSize(model.nodes.find(node => node.id === id), 'sequence', legacy, template) })),
    messages: orderedEdges.map(edge => ({ id: edge.id, from: edge.from, to: edge.to,
      label: resolveEdgeAuthoredText(model, edge) })),
    wrapLabels: marker === 'c4-2b', labelFontSize: EDGE_FONT_SIZE,
  });
  const actual = layoutModel(model, undefined, { legacy, template });
  assert.deepEqual(actual.boxes, shared.boxes);
  assert.deepEqual(actual.edgeGeometry, shared.edgeGeometry);
  assert.deepEqual(actual.lifelines, shared.lifelines);
  assert.deepEqual(actual.messageLabels, shared.messageLabels);
  assert.deepEqual(actual.orderedEdges, orderedEdges);
  for (const edge of actual.orderedEdges) assert.equal(edge, model.edges.find(source => source.id === edge.id));
  if (marker === 'c4-2b') {
    assert.match(actual.messageLabels.get('persist').text, /^2\. persist \[accepted\]$/u);
    const skeleton = createSceneSkeleton(model);
    for (const edge of orderedEdges) {
      const arrow = skeleton.find(element => element.id === semanticElementId('edge', edge.id));
      const expected = shared.edgeGeometry.get(edge.id);
      assert.equal(arrow.x, expected.x);
      assert.equal(arrow.y, expected.y);
      assert.deepEqual(arrow.points[0], expected.points[0]);
      assert.deepEqual(arrow.points.at(-1), expected.points.at(-1));
      assert.ok(arrow.points.every(point => point[1] === 0));
      const lastSeg = Math.hypot(
        arrow.points.at(-1)[0] - arrow.points.at(-2)[0],
        arrow.points.at(-1)[1] - arrow.points.at(-2)[1],
      );
      assert.ok(lastSeg <= 32, `compact open arrowhead inset <= 32 for ${edge.id}`);
      assert.equal(arrow.start.id, semanticElementId('node', edge.from, 'lifeline'));
      assert.equal(arrow.end.id, semanticElementId('node', edge.to, 'lifeline'));
    }
    for (const [id, geometry] of shared.lifelines) {
      const line = skeleton.find(element => element.id === semanticElementId('node', id, 'lifeline'));
      assert.deepEqual({ x: line.x, y: line.y, width: line.width, height: line.height }, geometry);
    }
  } else assert.equal(actual.messageLabels.size, 0);
  assert.deepEqual(model, before);
});

for (const boundary of ['linked public directory', 'linked runtime directory', 'linked asset', 'hard-linked asset']) {
  test(`asset refresh refuses a ${boundary} without changing external or existing files`, async t => {
    const directory = await realpath(await mkdtemp(join(tmpdir(), 'locus-map-asset-boundary-')));
    t.after(() => rm(directory, { recursive: true, force: true }));
    const external = join(directory, 'external'), publicDirectory = join(directory, 'public');
    await mkdir(external);
    const sentinel = join(external, 'wasm-graphviz-LICENSE.txt'), original = 'External sentinel must remain unchanged.\n';
    await writeFile(sentinel, original);
    const runtime = join(publicDirectory, 'layout-runtime');
    let retained;
    if (boundary === 'linked public directory') {
      await symlink(external, publicDirectory);
    } else {
      await mkdir(publicDirectory);
      if (boundary === 'linked runtime directory') {
        await symlink(external, runtime);
      } else {
        await mkdir(runtime);
        retained = new Map([['libavoid.wasm', 'Retained WASM placeholder.'], ['libavoid-js-LICENSE.txt', 'Retained notice.']]);
        for (const [name, content] of retained) await writeFile(join(runtime, name), content);
        const target = join(runtime, 'wasm-graphviz-LICENSE.txt');
        if (boundary === 'linked asset') await symlink(sentinel, target);
        else await link(sentinel, target);
      }
    }
    await assert.rejects(refreshLayoutAssets(publicDirectory), /without symbolic links|Refusing a linked/u);
    assert.equal(await readFile(sentinel, 'utf8'), original);
    assert.deepEqual(await readdir(external), ['wasm-graphviz-LICENSE.txt']);
    if (retained) for (const [name, content] of retained) assert.equal(await readFile(join(runtime, name), 'utf8'), content);
  });
}

test('asset refresh creates and repeatedly restores all three complete installed peer assets', async t => {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'locus-map-asset-refresh-')));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const publicDirectory = join(directory, 'public'), runtime = join(publicDirectory, 'layout-runtime');
  await mkdir(publicDirectory);
  const avoid = import.meta.resolve('libavoid-js'), graphviz = import.meta.resolve('@hpcc-js/wasm-graphviz');
  const expected = new Map(await Promise.all([
    ['libavoid.wasm', new URL('./libavoid.wasm', avoid)],
    ['libavoid-js-LICENSE.txt', new URL('../LICENSE', avoid)],
    ['wasm-graphviz-LICENSE.txt', new URL('../LICENSE', graphviz)],
  ].map(async ([name, source]) => [name, await readFile(source)])));
  for (let pass = 0; pass < 2; pass += 1) {
    if (pass) for (const name of expected.keys()) await writeFile(join(runtime, name), 'Stale generated bytes.');
    await refreshLayoutAssets(publicDirectory);
    assert.deepEqual((await readdir(runtime)).sort(), [...expected.keys()].sort());
    for (const [name, content] of expected) {
      const state = await lstat(join(runtime, name));
      assert.ok(state.isFile() && !state.isSymbolicLink() && state.nlink === 1, name);
      assert.equal(state.size, content.length, name);
      assert.deepEqual(await readFile(join(runtime, name)), content, name);
    }
  }
});
