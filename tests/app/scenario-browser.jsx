import React from 'react';
import { createRoot } from 'react-dom/client';
import { newElementWith, CaptureUpdateAction } from '@excalidraw/excalidraw';
import { scenarioModel as model, scenarioChain as chain } from '../fixtures/profiles.mjs';
import { ViewChainViewer } from '../../src/viewer/ViewChainViewer.jsx';
import { createScene, projectView, inspectSavedSemanticScene, inspectLayout } from '../../src/adapter/index.js';
import { saveChainBundle, loadChainBundle } from '../../src/bundle/index.js';
import { canonicalJson } from '../../src/bundle/safety.js';
import '../../src/app.css';

const output = document.querySelector('#result');
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const same = (a, b) => canonicalJson(a) === canonicalJson(b);
const copy = value => structuredClone(value);
const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
async function until(predicate, message) {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) { if (predicate()) return; await sleep(40); }
  throw new Error(message);
}
const mapping = element => element.customData?.locusMap;
const find = (scene, id, role) => scene.elements.find(element => mapping(element)?.semanticId === id && mapping(element)?.role === role);
let api, readyCount = 0;
const current = () => ({ type: 'excalidraw', version: 2, elements: api.getSceneElements(), appState: api.getAppState(), files: api.getFiles() });
const ready = viewId => document.querySelector('.lm-view-chain')?.dataset.viewId === viewId
  && api?.getSceneElements().some(element => mapping(element)?.modelId === viewId)
  && document.querySelector('.lm-mode button')?.disabled === false;
const downloads = [];
const createUrl = URL.createObjectURL.bind(URL);
const anchorClick = HTMLAnchorElement.prototype.click;
const blobs = new Map();
URL.createObjectURL = blob => { const url = createUrl(blob); blobs.set(url, blob); return url; };
HTMLAnchorElement.prototype.click = function () {
  if (this.download && blobs.has(this.href)) downloads.push(blobs.get(this.href));
  else anchorClick.call(this);
};
async function save() {
  const count = downloads.length;
  document.querySelector('[aria-label="Download a copy"]').click();
  await until(() => downloads.length > count, 'Save did not produce a chain file');
  return downloads.at(-1).text();
}
async function open(serialized) {
  const before = readyCount;
  const input = document.querySelector('[aria-label="Choose a chain file"]');
  Object.defineProperty(input, 'files', { configurable: true, value: [new File([serialized], 'scenario.locus-map.json', { type: 'application/json' })] });
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await until(() => readyCount > before && ready(chain.rootViewId), 'Open did not install the saved chain');
}

try {
  await document.fonts.ready;
  const beforeModel = JSON.stringify(model);
  const scenes = {}, geometries = {};
  for (const view of chain.views) {
    const projected = projectView(model, chain, view.id);
    const scene = await createScene(projected);
    assert(inspectSavedSemanticScene(projected, scene).valid, `${view.id}: official scene admission failed`);
    scenes[view.id] = scene;
    geometries[view.id] = inspectLayout(scene);
    assert(geometries[view.id].complete && Object.values(geometries[view.id].counts).every(value => value === 0), `${view.id}: geometry conflict`);
  }
  const rootScene = scenes[chain.rootViewId];
  const rootModel = projectView(model,chain,chain.rootViewId);
  const refusals = {};
  for (const [name, mutate] of Object.entries({
    label: scene => { const element = find(scene, 'input', 'name'); element.text = element.originalText = 'Changed name'; },
    role: scene => { const element = find(scene, 'input', 'type'); element.text = element.originalText = 'Service'; },
    identity: scene => find(scene, 'input', 'shape').customData.locusMap.semanticId = 'missing-node',
    marker: scene => find(scene, 'input', 'shape').customData.locusMapPresentation = 'c4-2b',
    direction: scene => { const arrow = find(scene, 'gate-yes', 'arrow'); [arrow.startBinding, arrow.endBinding] = [arrow.endBinding, arrow.startBinding]; },
    negation: scene => { const element = find(scene, 'gate-no', 'label'); element.text = element.originalText = 'pass: promote'; },
  })) {
    const changed = copy(rootScene); mutate(changed);
    const result = inspectSavedSemanticScene(rootModel, changed);
    assert(!result.valid, `${name}: semantic change admitted`);
    let code;
    try { await saveChainBundle({ model, chain, scenes: { ...scenes, [chain.rootViewId]: changed } }); }
    catch (error) { code = error.code; }
    assert(code === 'SEMANTIC_DRIFT', `${name}: portable save did not refuse drift`);
    refusals[name] = result.diagnostics.map(d => d.code);
  }

  // Canonical semantic edits are explicit; they are not inferred from a drawing.
  const renamed = copy(model); renamed.nodes[0].label = 'Renamed input';
  assert(!inspectSavedSemanticScene(projectView(renamed,chain,chain.rootViewId), rootScene).valid, 'old scene silently accepted new meaning');
  const generated = await createScene(projectView(renamed,chain,chain.rootViewId));
  assert(inspectSavedSemanticScene(projectView(renamed,chain,chain.rootViewId), generated).valid, 'explicit regeneration failed');
  assert(same(generated.elements.map(e => e.id).sort(), rootScene.elements.map(e => e.id).sort()), 'regeneration changed stable identities');
  const qualified = copy(model);
  qualified.nodes[0].status = 'proposed'; qualified.nodes[1].status = 'unknown';
  qualified.nodes[0].technical.responsibility = 'Every attempt preserves all inputs AND does not publish OR retry without review; attempt 2 stays separate.';
  qualified.nodes[0].body += ' Full source detail remains available.';
  const qualifiedScene = await createScene(projectView(qualified,chain,chain.rootViewId));
  assert(inspectSavedSemanticScene(projectView(qualified,chain,chain.rootViewId), qualifiedScene).valid, 'qualifiers/status admission failed');
  assert(find(qualifiedScene, 'input', 'responsibility').originalText === qualified.nodes[0].technical.responsibility, 'qualifier text was shortened');
  assert(qualifiedScene.elements.filter(e => mapping(e)?.role === 'claim').length === 2, 'claim rows lost');

  createRoot(document.querySelector('#root')).render(<ViewChainViewer model={model} chain={chain}
    onReady={value => { api = value; readyCount++; }} />);
  await until(() => ready(chain.rootViewId), 'main viewer root did not initialize');
  document.querySelector('[data-target-view-id="branch"]').click();
  await until(() => ready('branch'), 'detail navigation failed');
  assert(find(current(), 'gate-yes', 'label') && find(current(), 'gate-no', 'label'), 'detail lost a branch');
  document.querySelector('.lm-chain-back').click();
  await until(() => ready(chain.rootViewId), 'Back navigation failed');

  const nodeId = 'yes', original = find(current(), nodeId, 'shape');
  const changedElements = api.getSceneElementsIncludingDeleted().map(element => mapping(element)?.semanticId === nodeId
    ? newElementWith(element, { x: element.x + 25, y: element.y + 15, ...(mapping(element)?.role === 'shape' ? { roughness: 1, strokeColor: '#334455' } : {}) }) : element);
  api.updateScene({ elements: changedElements, appState: { selectedElementIds: { [original.id]: true } }, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
  await until(() => find(current(), nodeId, 'shape').x === original.x + 25, 'official edit did not apply');
  await sleep(100);
  const serialized = await save();
  const loaded = await loadChainBundle(serialized);
  const saved = loaded.scenes[chain.rootViewId];
  assert(same(loaded.model, JSON.parse(beforeModel)), 'Save altered canonical model');
  assert(find(saved, nodeId, 'shape').x === original.x + 25 && find(saved, nodeId, 'shape').y === original.y + 15, 'Save lost movement');
  assert(find(saved, nodeId, 'shape').roughness === 1 && find(saved, nodeId, 'shape').strokeColor === '#334455', 'Save lost style');
  assert(!Object.keys(saved.appState).some(key => /selected|highlight|focus/i.test(key)), 'transient UI state saved');
  await open(serialized);
  assert(find(current(), nodeId, 'shape').x === original.x + 25, 'Open regenerated instead of restoring');
  assert(find(current(), nodeId, 'shape').strokeColor === '#334455', 'Open lost style');
  assert(!document.querySelector('.lm-inspector'), 'Open retained inspector');
  const reopened = await save();
  const loadedAgain = await loadChainBundle(reopened);
  assert(find(loadedAgain.scenes[chain.rootViewId], nodeId, 'shape').x === original.x + 25, 'reopened Save lost geometry');

  const negative = find(current(), 'gate-no', 'label');
  api.updateScene({ elements: api.getSceneElements().map(element => element.id === negative.id
    ? newElementWith(element, { text: 'pass: promote', originalText: 'pass: promote' }) : element), captureUpdate: CaptureUpdateAction.IMMEDIATELY });
  await until(() => document.querySelector('.lm-drift'), 'editor did not expose semantic drift');
  const beforeDownloads = downloads.length;
  document.querySelector('[aria-label="Download a copy"]').click();
  await until(() => document.querySelector('.lm-chain-file-message')?.textContent.includes('SEMANTIC_DRIFT'), 'UI save did not refuse semantic drift');
  assert(downloads.length === beforeDownloads, 'drifted document downloaded');
  await open(serialized);
  assert(JSON.stringify(model) === beforeModel, 'UI mutated example input');
  const result = { ok: true, officialScene: true, geometries, refusals, explicitRegeneration: true, qualifiersAndStatuses: true,
    navigation: true, movementSaved: true, styleSaved: true, openedWithoutRegeneration: true, uiStateExcluded: true, uiDriftRefused: true, modelUnchanged: true };
  window.scenarioVerification = { result, scenes, serialized, api };
  output.textContent = JSON.stringify(result, null, 2);
} catch (error) { output.textContent = JSON.stringify({ ok: false, error: error.stack }, null, 2); }
finally { URL.createObjectURL = createUrl; HTMLAnchorElement.prototype.click = anchorClick; }
