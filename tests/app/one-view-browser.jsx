// The runner supplies the real buildMap output through window.oneViewBundleText.
// Exercise Open and Save without claiming to verify the facts in the map.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { newElementWith, CaptureUpdateAction } from '@excalidraw/excalidraw';
import { ViewChainViewer } from '../../src/viewer/ViewChainViewer.jsx';
import { loadChainBundle } from '../../src/bundle/index.js';
import { canonicalJson } from '../../src/bundle/safety.js';
import '../../src/app.css';

const output = document.querySelector('#result');
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const same = (a, b) => canonicalJson(a) === canonicalJson(b);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(predicate, message) {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) { if (predicate()) return; await sleep(40); }
  throw new Error(message);
}
const mapping = element => element.customData?.locusMap;
const find = (scene, id, role) => scene.elements.find(element => mapping(element)?.semanticId === id && mapping(element)?.role === role);
const button = text => [...document.querySelectorAll('button')].find(element => element.textContent === text);
let api, readyCount = 0, rootId;
const current = () => ({ type: 'excalidraw', version: 2, elements: api.getSceneElements(), appState: api.getAppState(), files: api.getFiles() });
const ready = () => document.querySelector('.lm-view-chain')?.dataset.viewId === rootId
  && api?.getSceneElements().some(element => mapping(element)?.modelId === rootId)
  && document.querySelector('.lm-mode button')?.disabled === false;
const createUrl = URL.createObjectURL.bind(URL), anchorClick = HTMLAnchorElement.prototype.click;
const blobs = new Map(), downloads = [];
URL.createObjectURL = blob => { const url = createUrl(blob); blobs.set(url, blob); return url; };
HTMLAnchorElement.prototype.click = function () {
  if (this.download && blobs.has(this.href)) downloads.push(blobs.get(this.href));
  else anchorClick.call(this);
};
async function save() {
  const count = downloads.length;
  document.querySelector('[aria-label="Download a copy"]').click();
  await until(() => downloads.length > count, 'Save did not produce a file');
  return downloads.at(-1).text();
}
async function open(serialized) {
  const before = readyCount;
  const input = document.querySelector('[aria-label="Choose a chain file"]');
  Object.defineProperty(input, 'files', { configurable: true, value: [new File([serialized], 'one-view.locus-map.json', { type: 'application/json' })] });
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await until(() => readyCount > before && ready(), 'Open did not install the saved file');
}

try {
  await document.fonts.ready;
  const input = await loadChainBundle(window.oneViewBundleText);
  const { model, chain } = input;
  assert(chain.views.length === 1 && chain.links.length === 0, 'Expected a single view without links');
  rootId = chain.rootViewId;
  createRoot(document.querySelector('#root')).render(<ViewChainViewer model={model} chain={chain}
    onReady={value => { api = value; readyCount++; }} />);
  await until(ready, 'Single-view UI is not ready');
  await open(window.oneViewBundleText);
  const navigation = [...document.querySelectorAll('[data-target-view-id]')];
  assert(navigation.length === 1 && navigation[0].dataset.targetViewId === rootId, 'Unexpected navigation entry');
  assert(!document.querySelector('.lm-chain-back') || document.querySelector('.lm-chain-back').disabled, 'Back is available without a navigation history');
  button('Readable').click(); await sleep(100);
  const readableZoom = api.getAppState().zoom.value;
  button('Fit').click(); await sleep(100);
  const fitZoom = api.getAppState().zoom.value;
  assert(Number.isFinite(readableZoom) && readableZoom > 0 && Number.isFinite(fitZoom) && fitZoom > 0, 'Camera modes were not applied');
  const original = find(current(), model.nodes[0].id, 'shape');
  const canvas = document.querySelector('.lm-editor canvas'), bounds = canvas.getBoundingClientRect();
  const state = api.getAppState(), zoom = state.zoom.value;
  const x = bounds.left + (original.x + original.width / 2 + state.scrollX) * zoom;
  const y = bounds.top + (original.y + original.height / 2 + state.scrollY) * zoom;
  for (const type of ['pointerdown', 'pointerup']) canvas.dispatchEvent(new PointerEvent(type, {
    bubbles: true, cancelable: true, pointerId: 777, pointerType: 'mouse', isPrimary: true, button: 0, clientX: x, clientY: y,
  }));
  await until(() => document.querySelector('.lm-inspector')?.dataset.semanticId === model.nodes[0].id, 'The card did not open');
  const sourceToggle = document.querySelector('.lm-source-toggle');
  if (sourceToggle?.getAttribute('aria-expanded') === 'false') sourceToggle.click();
  await until(() => document.querySelector('[data-card-section="sources"] a[href]'), 'The card does not expose its source');
  const sourceLinks = [...document.querySelectorAll('[data-card-section="sources"] a[href]')].map(link => link.href);
  assert(!document.querySelector('.lm-details-action'), 'A single-view card offered a spurious link');
  document.querySelector('[aria-label="Close details"]').click();

  const nodeId = model.nodes[0].id;
  api.updateScene({ elements: api.getSceneElementsIncludingDeleted().map(element => mapping(element)?.semanticId === nodeId
    ? newElementWith(element, { x: element.x + 25, y: element.y + 15, ...(mapping(element)?.role === 'shape' ? { roughness: 1, strokeColor: '#334455' } : {}) }) : element),
    appState: { selectedElementIds: { [original.id]: true } }, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
  await until(() => find(current(), nodeId, 'shape').x === original.x + 25, 'The official editor did not apply the move');
  await sleep(100);
  const serialized = await save(), saved = await loadChainBundle(serialized), savedScene = saved.scenes[rootId];
  assert(same(saved.model, model) && same(saved.chain, chain), 'Save changed the model or the view count');
  assert(find(savedScene, nodeId, 'shape').x === original.x + 25 && find(savedScene, nodeId, 'shape').y === original.y + 15, 'Save lost the move');
  assert(find(savedScene, nodeId, 'shape').roughness === 1 && find(savedScene, nodeId, 'shape').strokeColor === '#334455', 'Save lost the style');
  assert(!Object.keys(savedScene.appState).some(key => /selected|highlight|focus/i.test(key)), 'The file contains transient state');
  await open(serialized);
  assert(find(current(), nodeId, 'shape').x === original.x + 25 && find(current(), nodeId, 'shape').strokeColor === '#334455', 'Open rebuilt or lost the scene');
  const reopened = await loadChainBundle(await save());
  assert(same(reopened.scenes[rootId], savedScene), 'Save/Open/Save changed the saved scene');

  const label = find(current(), nodeId, 'name');
  api.updateScene({ elements: api.getSceneElements().map(element => element.id === label.id
    ? newElementWith(element, { text: 'Changed meaning', originalText: 'Changed meaning' }) : element), captureUpdate: CaptureUpdateAction.IMMEDIATELY });
  await until(() => document.querySelector('.lm-drift'), 'The changed label went undetected');
  const beforeDownloads = downloads.length;
  document.querySelector('[aria-label="Download a copy"]').click();
  await until(() => document.querySelector('.lm-chain-file-message')?.textContent.includes('SEMANTIC_DRIFT'), 'Save did not reject a change in meaning');
  assert(downloads.length === beforeDownloads, 'Save exported a scene with semantic drift');
  await open(serialized);
  const result = { ok: true, modelId: model.id, views: 1, links: 0, fitZoom, readableZoom, sourceLinks,
    productionInputOpened: true, noFakeNavigation: true, cardAndSource: true, movementSaved: true, styleSaved: true,
    exactSceneReopened: true, semanticDriftRefused: true, uiStateExcluded: true };
  window.oneViewVerification = { result, serialized, api };
  output.textContent = JSON.stringify(result, null, 2);
} catch (error) { output.textContent = JSON.stringify({ ok: false, error: error.stack }, null, 2); }
finally { URL.createObjectURL = createUrl; HTMLAnchorElement.prototype.click = anchorClick; }
