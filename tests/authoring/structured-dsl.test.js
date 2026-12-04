import assert from 'node:assert/strict';
import test from 'node:test';
import { composeDslModel } from '../../src/authoring/excalidrawDsl.js';
import { composeDslChain } from '../../src/authoring/viewTree.js';
import { parseAndValidate } from '../../src/contract/index.js';
import { validateChain } from '../../src/chain/index.js';
import { projectView } from '../../src/adapter/chain.js';
import { areaElementId, inspectAreaLayout } from '../../src/adapter/areas.js';
import { inspectSavedSemanticScene } from '../../src/adapter/semanticAdmission.js';
import { createChainBundle, loadChainBundle } from '../../src/bundle/chain.js';
import { syntheticModel } from '../chain/fixtures.js';
import { sceneFor } from '../adapter/helpers.js';

const arrange = ({ nodes, layout }) => layout.area({ id: 'whole', title: 'Processing boundary' },
  layout.row({
    actor: layout.area({ id: 'outside', title: 'Input' }, nodes.actor),
    inside: layout.area({ id: 'inside', title: 'Processing' }, layout.column({ system: nodes.system, api: nodes.api, store: nodes.store }, { gap: 180 })),
  }, { gap: 300 }));
const composition = () => composeDslModel(syntheticModel(), arrange);
const hasCode = code => error => error.diagnostics?.some(item => item.code === code);
function chainFor(model = syntheticModel()) {
  return composeDslChain(model, { question: 'How is input processed?', root: {
    id: 'overview', title: 'Overview', question: 'Who handles the input?', nodeIds: model.nodes.map(node => node.id), maxNodes: 4, arrange,
    children: [{ trigger: 'api', view: {
      id: 'detail', title: 'Detail', question: 'How is it stored?', nodeIds: ['api', 'store'], maxNodes: 2,
      arrange: ({ nodes, layout }) => layout.row(nodes, { gap: 300 }),
    } }],
  } });
}

test('nested DSL areas survive the contract without inventing semantic nodes or contains edges', () => {
  const model = composition();
  assert.deepEqual(model.nodes, parseAndValidate(syntheticModel()).nodes);
  assert.deepEqual(model.edges, syntheticModel().edges);
  assert.deepEqual(model.layout.areas.find(area => area.id === 'whole').nodeIds, []);
  assert.equal(model.layout.areas.find(area => area.id === 'inside').parentId, 'whole');
  assert.deepEqual(model.layout.areas.find(area => area.id === 'inside').nodeIds, ['system', 'api', 'store']);
  assert.throws(() => composeDslModel(syntheticModel(), ({ nodes, layout }) => {
    layout.area({ id: 'lost', title: 'Lost' }, nodes.actor);
    return layout.row(nodes);
  }), hasCode('DSL_AREA_COVERAGE'));
});

test('areas allow partial coverage and refuse empty, duplicate, unknown, cyclic or extended declarations', () => {
  const partial = structuredClone(composition());
  partial.layout.areas = partial.layout.areas.filter(area => area.id !== 'outside');
  partial.layout.areas.find(area => area.id === 'whole').nodeIds = [];
  assert.doesNotThrow(() => parseAndValidate(partial));
  for (const [code, mutate] of [
    ['EMPTY_AREA', m => { m.layout.areas.find(area => area.id === 'outside').nodeIds = []; }],
    ['DUPLICATE_AREA_MEMBER', m => { m.layout.areas[1].nodeIds.push('actor'); }],
    ['UNKNOWN_AREA_NODE', m => { m.layout.areas[0].nodeIds.push('foreign'); }],
    ['AREA_CYCLE', m => { m.layout.areas.find(area => area.id === 'whole').parentId = 'inside'; }],
    ['UNKNOWN_FIELD', m => { m.layout.areas[0].runtimeOwner = 'service'; }],
  ]) {
    const model = structuredClone(composition()); mutate(model);
    assert.throws(() => parseAndValidate(model), hasCode(code), code);
  }
});

test('v2 enforces node budgets and complete coverage while v1 keeps its contract', () => {
  const model = syntheticModel(), chain = chainFor(model);
  assert.equal(chain.schemaVersion, 2);
  assert.equal(validateChain(chain, model).valid, true);
  const excess = structuredClone(chain); excess.views[0].maxNodes = 3;
  assert.ok(validateChain(excess, model).diagnostics.some(item => item.code === 'VIEW_BUDGET_EXCEEDED'));
  const missing = structuredClone(chain); missing.views[0].edgeIds = missing.views[0].edgeIds.filter(id => id !== 'message-api');
  assert.ok(validateChain(missing, model).diagnostics.some(item => item.code === 'UNREACHABLE_EDGE'));
  const legacy = structuredClone(chain); legacy.schemaVersion = 1; legacy.views.forEach(view => delete view.maxNodes);
  assert.ok(validateChain(legacy, model).diagnostics.some(item => item.code === 'UNKNOWN_FIELD'));
});

test('v2 admits a bounded deep chain and links to declared views, refusing cycles and absent budgets', () => {
  const model = syntheticModel(), first = chainFor(model);
  const views = Array.from({ length: 32 }, (_, index) => ({ ...structuredClone(first.views[0]), id: `v${index}` }));
  const chain = { schemaVersion: 2, question: 'Bounded depth', rootViewId: 'v0', views,
    links: views.slice(1).map((view, index) => ({ fromViewId: `v${index}`, trigger: 'api', toViewId: view.id })) };
  assert.equal(validateChain(chain, model).valid, true);
  chain.links.push({ fromViewId: 'v31', trigger: 'api', toViewId: 'v0' });
  assert.ok(validateChain(chain, model).diagnostics.some(item => item.code === 'LINK_CYCLE'));
  chain.links.pop(); delete chain.views[7].maxNodes;
  assert.ok(validateChain(chain, model).diagnostics.some(item => item.code === 'REQUIRED_FIELD'));
});

test('saved areas retain identity and title; moving cards outside is only a layout warning', async () => {
  const model = parseAndValidate(syntheticModel()), chain = chainFor(model);
  const projection = projectView(model, chain, 'overview');
  const scenes = Object.fromEntries(chain.views.map(view => [view.id, sceneFor(projectView(model, chain, view.id))]));
  assert.equal(inspectSavedSemanticScene(projection, scenes.overview).valid, true);
  // Native editing retains tombstones: duplicating then deleting an area part
  // must behave like the duplicate never existed, including export/reopen.
  const deletedCopy = structuredClone(scenes.overview.elements.find(element => element.id === areaElementId(projection, 'inside', 'shape')));
  deletedCopy.id += '-deleted-copy'; deletedCopy.isDeleted = true;
  scenes.overview.elements.push(deletedCopy);
  assert.equal(inspectSavedSemanticScene(projection, scenes.overview).valid, true);
  for (const element of scenes.overview.elements.filter(e => e.customData?.locusMap?.semanticId === 'actor')) element.x -= 2000;
  assert.equal(inspectSavedSemanticScene(projection, scenes.overview).valid, true);
  assert.ok(inspectAreaLayout(projection, scenes.overview.elements).some(item => item.code === 'AREA_MEMBER_OUTSIDE'));
  const loaded = await loadChainBundle(JSON.stringify(await createChainBundle({ model, chain, scenes })));
  for (const area of projection.layout.areas) for (const role of ['shape', 'title']) {
    const id = areaElementId(projection, area.id, role);
    assert.ok(loaded.scenes.overview.elements.some(element => element.id === id));
  }
  for (const mutate of [
    elements => { elements.find(e => e.id === areaElementId(projection, 'whole', 'title')).text = 'Different boundary'; },
    elements => { elements.find(e => e.id === areaElementId(projection, 'inside', 'shape')).isDeleted = true; },
    elements => { const copy = structuredClone(elements.find(e => e.id === areaElementId(projection, 'inside', 'shape'))); copy.id += '-copy'; elements.push(copy); },
    elements => { elements.find(e => e.id === areaElementId(projection, 'inside', 'shape')).startBinding = { elementId: 'lm:node:actor:shape' }; },
  ]) {
    const scene = structuredClone(scenes.overview); mutate(scene.elements);
    assert.equal(inspectSavedSemanticScene(projection, scene).valid, false);
  }
});
