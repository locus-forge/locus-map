import test from 'node:test';
import assert from 'node:assert/strict';
import { scenarioModel, scenarioChain, candidateModel, compactFixture } from '../fixtures/profiles.mjs';
import { parseAndValidate, validateModel } from '../../src/contract/index.js';
import { validateChain, STRUCTURED_CHAIN_LIMITS } from '../../src/chain/index.js';
import { projectView, inspectSavedSemanticScene } from '../../src/adapter/index.js';
import { presentationDiagnostics } from '../../src/adapter/presentation.js';
import { SCENARIO_PROFILE, PRESENTATION_PROFILES } from '../../src/contract/presentationProfile.js';
import { saveChainBundle, loadChainBundle } from '../../src/bundle/index.js';
import { sceneFor } from '../adapter/helpers.js';
import { syntheticChain, syntheticModel } from './fixtures.js';

const copy = value => structuredClone(value);
const mapping = element => element.customData?.locusMap;
const elementFor = (scene, id, role) => scene.elements.find(element => mapping(element)?.semanticId === id && mapping(element)?.role === role);
const input = () => ({ model: copy(scenarioModel), chain: copy(scenarioChain) });
const scenesFor = (model, chain) => Object.fromEntries(chain.views.map(view => [view.id, sceneFor(projectView(model, chain, view.id))]));
const has = (result, code) => assert(result.diagnostics.some(d => d.code === code), JSON.stringify(result));

test('малый сценарий сохраняет обе условные альтернативы в проекции', () => {
  const { model, chain } = input();
  assert.deepEqual(model, candidateModel());
  assert.deepEqual(validateChain(chain, model), { valid: true, diagnostics: [] });
  const root = projectView(model, chain, chain.rootViewId);
  assert.deepEqual(root.nodes, model.nodes);
  assert.deepEqual(root.edges, model.edges);
  const detail = projectView(model, chain, chain.views[1].id);
  assert.equal(detail.nodes.length, 3); assert.equal(detail.edges.length, 2);
  assert.deepEqual(detail.edges.map(edge => [edge.id,edge.from,edge.to,edge.condition]), [
    ['gate-yes','gate','yes','условие выполнено'], ['gate-no','gate','no','условие не выполнено'],
  ]);
});

test('единый технический предел не отменяет меньший бюджет корня или детализации', () => {
  assert.equal(STRUCTURED_CHAIN_LIMITS.nodes, 500);
  for (const budget of [0, -1, 1.5, 501, '18', null]) {
    const { model, chain } = input(); chain.views[0].maxNodes = budget;
    has(validateChain(chain, model), 'VIEW_BUDGET');
  }
  const smaller = input(); smaller.chain.views[0].maxNodes = 3;
  has(validateChain(smaller.chain, smaller.model), 'VIEW_BUDGET_EXCEEDED');
  const over = input();
  over.model.nodes.push({ ...copy(over.model.nodes[0]), id: 'fifth' });
  over.chain.views[0].nodeIds.push('fifth');
  has(validateChain(over.chain, over.model), 'VIEW_BUDGET_EXCEEDED');
  over.chain.views[0].maxNodes = 5;
  assert.equal(validateChain(over.chain, over.model).valid, true);
  const detail = input();
  detail.chain.views[1].nodeIds.push(...detail.model.nodes.map(node => node.id).filter(id => !detail.chain.views[1].nodeIds.includes(id)).slice(0, 3));
  detail.chain.views[1].edgeIds = []; delete detail.chain.views[1].layout;
  detail.chain.views[1].maxNodes = 4;
  assert.equal(validateChain(detail.chain, detail.model).valid, true);
  detail.chain.views[1].maxNodes = 3;
  has(validateChain(detail.chain, detail.model), 'VIEW_BUDGET_EXCEEDED');
  for (const profile of ['c4-2b', 'compact-b-structure-v1']) {
    const model = compactFixture('model');
    const chain = compactFixture('chain');
    model.presentationProfile = profile; chain.views[0].presentationProfile = profile;
    chain.views[0].maxNodes = 9;
    assert.equal(validateChain(chain, model).valid, true);
    // Новый технический максимум не отменяет явно выбранный меньший бюджет.
    for (let index = model.nodes.length; index < 9; index++) model.nodes.push({ ...copy(model.nodes[0]), id: `extra-${index}` });
    chain.views[0].nodeIds = model.nodes.map(node => node.id);
    chain.views[0].maxNodes = 8;
    has(validateChain(chain, model), 'VIEW_BUDGET_EXCEEDED');
  }
  assert(validateChain(syntheticChain(), syntheticModel()).valid);
});

test('profile diagnostics describe the actual vocabulary and incompatible projections remain refused', () => {
  const unknown = input(); unknown.chain.views[0].presentationProfile = `${SCENARIO_PROFILE}-unknown`;
  const result = validateChain(unknown.chain, unknown.model);
  const diagnostic = result.diagnostics.find(d => d.code === 'PRESENTATION_PROFILE');
  for (const profile of PRESENTATION_PROFILES) assert(diagnostic.message.includes(profile));
  for (const profile of ['c4-2b', 'compact-b-structure-v1']) {
    const wrong = input(); wrong.chain.views[1].presentationProfile = profile;
    has(validateChain(wrong.chain, wrong.model), 'INVALID_VIEW_MODEL');
  }
  const wrongRoot = input(); wrongRoot.chain.views[0].presentationProfile = 'c4-2b';
  const refused = validateChain(wrongRoot.chain, wrongRoot.model);
  has(refused, 'ROOT_PROFILE_MISMATCH'); has(refused, 'INVALID_VIEW_MODEL');
  for (const mutate of [
    model => model.nodes[0].kind = 'component',
    model => model.nodes[0].technical.presentation = 'explained-v4',
    model => model.nodes[0].technical.type = 'Component',
    model => model.nodes[0].technical.external = false,
  ]) {
    const bad = input(); mutate(bad.model);
    assert.equal(validateModel(bad.model).valid, false);
    has(validateChain(bad.chain, bad.model), 'INVALID_MODEL');
  }
  const metadata = copy(scenarioModel); metadata.nodes[0].technical.responsibility = '';
  metadata.nodes[0].technical.language = 'invalid';
  const diagnostics = presentationDiagnostics(metadata);
  has({ diagnostics }, 'PRESENTATION_METADATA'); has({ diagnostics }, 'PRESENTATION_LANGUAGE');
  assert(diagnostics.every(d => !d.message.includes('explained-v4')));
});

test('расширение размера сохраняет покрытие, навигацию, корень, семейства и условия', () => {
  const cases = [
    ['UNREACHABLE_VIEW', chain => chain.links = []],
    ['LINK_CYCLE', chain => chain.links.push({ fromViewId: chain.views[1].id, trigger: 'gate', toViewId: chain.rootViewId })],
    ['UNKNOWN_TRIGGER', chain => chain.links[0].trigger = 'absent'],
    ['DUPLICATE_ID', chain => chain.views[0].nodeIds.push('input')],
    ['MISSING_ROOT', chain => chain.rootViewId = 'absent'],
    ['UNREACHABLE_NODE', chain => chain.views[0].nodeIds = chain.views[0].nodeIds.filter(id => id !== 'input')],
    ['UNREACHABLE_EDGE', chain => chain.views[0].edgeIds = chain.views[0].edgeIds.filter(id => id !== 'input-gate')],
    ['UNREACHABLE_CONDITION', chain => chain.views.forEach(view => view.edgeIds = view.edgeIds.filter(id => id !== 'gate-no'))],
    ['EDGE_OUTSIDE_VIEW', chain => chain.views[1].nodeIds = chain.views[1].nodeIds.filter(id => id !== 'no')],
    ['INVALID_VIEW_MODEL', chain => chain.views[1].family = 'sequence'],
    ['OUT_OF_RANGE', chain => { chain.views = []; chain.links = []; }],
  ];
  for (const [code, mutate] of cases) { const { model, chain } = input(); mutate(chain); has(validateChain(chain, model), code); }
});

test('chain save/open retains manual presentation, clears UI state and refuses semantic drift', async () => {
  const { model, chain } = input();
  const scenes = scenesFor(model, chain), root = scenes[chain.rootViewId];
  const originalX = elementFor(root, 'yes', 'shape').x;
  for (const element of root.elements.filter(element => mapping(element)?.semanticId === 'yes')) { element.x += 25; element.y += 15; }
  elementFor(root, 'yes', 'shape').roughness = 1;
  root.appState.selectedElementIds = { transient: true }; root.appState.highlight = 'transient';
  const reopened = await loadChainBundle(await saveChainBundle({ model, chain, scenes }));
  assert.deepEqual(reopened.model, parseAndValidate(model));
  assert.equal(elementFor(reopened.scenes[chain.rootViewId], 'yes', 'shape').x, originalX + 25);
  assert.equal(elementFor(reopened.scenes[chain.rootViewId], 'yes', 'shape').roughness, 1);
  assert(!Object.keys(reopened.scenes[chain.rootViewId].appState).some(key => /selected|highlight|focus/i.test(key)));
  for (const mutate of [
    scene => elementFor(scene, 'input', 'name').text = 'Changed name',
    scene => elementFor(scene, 'input', 'type').text = 'Service',
    scene => elementFor(scene, 'input', 'shape').customData.locusMap.semanticId = 'missing-node',
    scene => elementFor(scene, 'input', 'shape').customData.locusMapPresentation = 'c4-2b',
    scene => { const arrow = elementFor(scene, 'gate-yes', 'arrow'); [arrow.startBinding, arrow.endBinding] = [arrow.endBinding, arrow.startBinding]; },
    scene => { const label = elementFor(scene, 'gate-no', 'label'); label.text = label.originalText = 'pass: promote'; },
  ]) {
    const changed = copy(reopened.scenes); mutate(changed[chain.rootViewId]);
    await assert.rejects(saveChainBundle({ model, chain, scenes: changed }), error => error.code === 'SEMANTIC_DRIFT');
  }
});

test('semantic edits require new scenes; explicit regeneration retains identities without merging manual geometry', () => {
  const { model, chain } = input(), old = scenesFor(model, chain);
  const shape = elementFor(old[chain.rootViewId], 'input', 'shape'); const originalX = shape.x; shape.x += 50;
  model.nodes.find(node => node.id === 'input').label = 'Renamed input';
  model.nodes.reverse(); model.edges.reverse();
  const projected = projectView(model, chain, chain.rootViewId);
  assert.equal(inspectSavedSemanticScene(projected, old[chain.rootViewId]).valid, false);
  const regenerated = sceneFor(projected);
  assert(inspectSavedSemanticScene(projected, regenerated).valid);
  assert.deepEqual(regenerated.elements.map(element => element.id).sort(), old[chain.rootViewId].elements.map(element => element.id).sort());
  assert.equal(elementFor(regenerated, 'input', 'shape').x, originalX);
});
