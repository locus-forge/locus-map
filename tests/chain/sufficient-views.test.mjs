import test from 'node:test';
import assert from 'node:assert/strict';
import { syntheticModel } from './fixtures.js';
import { minimalScenarioModel } from '../fixtures/authoring/sufficient.mjs';
const scenarioModel = minimalScenarioModel();
import { validateModel } from '../../src/contract/index.js';
import { validateChain } from '../../src/chain/index.js';
import { projectView } from '../../src/adapter/index.js';
import { saveChainBundle, loadChainBundle } from '../../src/bundle/index.js';
import { composeDslChain } from '../../src/authoring/viewTree.js';
import { sceneFor } from '../adapter/helpers.js';

const oneView = model => ({ schemaVersion: 2, question: 'How does the request flow?', rootViewId: 'overview', links: [], views: [{
  id: 'overview', title: 'Overview', question: 'How does the request flow?', family: 'semantic',
  nodeIds: model.nodes.map(node => node.id), edgeIds: model.edges.map(edge => edge.id), maxNodes: model.nodes.length,
}] });
const has = (result, code) => result.diagnostics.some(row => row.code === code);

test('single-view v1, v2 and v3 bundles save and reopen with empty navigation', async () => {
  const scenario = oneView(scenarioModel); scenario.schemaVersion = 3;
  scenario.views[0].presentationProfile = scenarioModel.presentationProfile;
  for (const [model, chain] of [[syntheticModel(), oneView(syntheticModel())], [scenarioModel, scenario]]) {
    assert.equal(validateChain(chain, model).valid, true);
    const scenes = { [chain.rootViewId]: sceneFor(projectView(model, chain, chain.rootViewId)) };
    const saved = await saveChainBundle({ model, chain, scenes });
    const reopened = await loadChainBundle(saved);
    assert.equal(reopened.chain.views.length, 1);
    assert.equal(Object.keys(reopened.scenes).length, 1);
    assert.deepEqual(reopened.chain.links, []);
    assert.deepEqual(reopened.model.nodes.map(node => node.id), model.nodes.map(node => node.id));
  }
  const legacy = oneView(syntheticModel()); legacy.schemaVersion = 1; delete legacy.views[0].maxNodes;
  assert.equal(validateChain(legacy, syntheticModel()).valid, true);
  const scenes = { [legacy.rootViewId]: sceneFor(projectView(syntheticModel(), legacy, legacy.rootViewId)) };
  const reopened = await loadChainBundle(await saveChainBundle({ model: syntheticModel(), chain: legacy, scenes }));
  assert.equal(reopened.chain.schemaVersion, 1);
  assert.equal(reopened.chain.views.length, 1);
  assert.deepEqual(reopened.chain.links, []);
});

test('the 500/2000 limit leaves the model and individual view budgets unchanged', () => {
  const model = syntheticModel(); model.layout = { family: 'semantic', direction: 'LR' };
  while (model.nodes.length < 500) model.nodes.push({ ...structuredClone(model.nodes[0]), id: `node-${model.nodes.length}` });
  const relation = { from: 'actor', to: 'api', label: 'Call', kind: 'call', status: 'current', evidence: [] };
  while (model.edges.length < 2000) model.edges.push({ ...structuredClone(relation), id: `edge-${model.edges.length}` });
  assert.equal(validateModel(model).valid, true);
  const chain = oneView(model);
  assert.equal(validateChain(chain, model).valid, true, 'This checks the format only. Readability and geometry require separate checks.');
  chain.views[0].maxNodes = 499;
  assert.ok(has(validateChain(chain, model), 'VIEW_BUDGET_EXCEEDED'));
  chain.views[0].maxNodes = 501;
  assert.ok(has(validateChain(chain, model), 'VIEW_BUDGET'));
  const tooManyNodes = structuredClone(model); tooManyNodes.nodes.push({ ...structuredClone(model.nodes[0]), id: 'extra-node' });
  const tooManyEdges = structuredClone(model); tooManyEdges.edges.push({ ...relation, id: 'extra-edge' });
  assert.equal(validateModel(tooManyNodes).valid, false);
  assert.equal(validateModel(tooManyEdges).valid, false);
  const tooManyViews = oneView(syntheticModel());
  tooManyViews.views = Array.from({ length: 33 }, (_, index) => ({ ...structuredClone(tooManyViews.views[0]), id: `view-${index}` }));
  tooManyViews.rootViewId = 'view-0';
  tooManyViews.links = tooManyViews.views.slice(1).map((view, index) => ({ fromViewId: `view-${index}`, trigger: 'api', toViewId: view.id }));
  assert.ok(has(validateChain(tooManyViews, syntheticModel()), 'OUT_OF_RANGE'));
});

test('the authoring tree selects the model version, profile and budget for the actual contents', () => {
  for (const model of [syntheticModel(), scenarioModel]) {
    const chain = composeDslChain(model, { question: 'What does the system do?', root: {
      id: 'overview', title: 'Overview', question: 'What does the system do?', family: 'semantic',
      nodeIds: model.nodes.map(node => node.id), arrange: ({ nodes, layout }) => layout.column(nodes),
    } });
    assert.equal(chain.schemaVersion, model.schemaVersion === 2 ? 3 : 2);
    assert.equal(chain.views[0].maxNodes, model.nodes.length);
    assert.equal(chain.views[0].presentationProfile, model.presentationProfile);
  }
  let invoked = false;
  for (const [fields, code, field] of [
    [{ nodeIds: null }, 'DSL_VIEW_NODES', 'nodeIds'],
    [{ nodeIds: [] }, 'DSL_VIEW_NODES', 'nodeIds'],
    [{ nodeIds: ['actor', 'api'], maxNodes: 1 }, 'VIEW_BUDGET_EXCEEDED', 'nodeIds'],
    [{ nodeIds: ['actor'], maxNodes: 501 }, 'VIEW_BUDGET', 'maxNodes'],
    [{ nodeIds: ['actor'], maxNodes: 0 }, 'VIEW_BUDGET', 'maxNodes'],
    [{ nodeIds: ['actor'], maxNodes: 1.5 }, 'VIEW_BUDGET', 'maxNodes'],
  ]) {
    assert.throws(() => composeDslChain(syntheticModel(), { question: 'Limit', root: {
      id: 'overview', title: 'Overview', question: 'Limit', ...fields, arrange() { invoked = true; },
    } }), error => error.diagnostics.some(row => row.code === code && row.path === `/views/overview/${field}`));
  }
  assert.equal(invoked, false, 'Invalid input must not start layout');
});
