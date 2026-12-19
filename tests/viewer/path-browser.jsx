import React from 'react';
import { createRoot } from 'react-dom/client';
import { exportToSvg, sceneCoordsToViewportCoords } from '@excalidraw/excalidraw';
import { boundTextBox, createScene, findSemanticElement, semanticElementId } from '../../src/adapter/index.js';
import { parseAndValidate } from '../../src/contract/index.js';
import { DiagramViewer } from '../../src/viewer/DiagramViewer.jsx';
import { pathBadgeCircle } from '../../src/viewer/highlight.js';

const rootElement = document.querySelector('#root'), root = createRoot(rootElement), output = document.querySelector('#result');
const callbacks = [], flags = {};
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const assert = (value, message) => { if (!value) throw new Error(message); };
const pass = (flag, value) => { assert(value, flag); flags[flag] = true; };
async function until(predicate, message, timeout = 10000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) { if (predicate()) return; await sleep(25); }
  throw new Error(message);
}
const panel = () => document.querySelector('.lm-path-result');
const status = () => stage()?.querySelector('.lm-path-status[role="status"]');
const from = () => document.querySelector('.lm-path-finder select[aria-label="From"]');
const to = () => document.querySelector('.lm-path-finder select[aria-label="To"]');
const stage = () => document.querySelector('.lm-viewer-stage');
const pathCanvas = () => document.querySelector('.lm-path-highlights');
const button = (container, text) => [...container.querySelectorAll('button')].find(item => item.getAttribute('aria-label') === text || item.textContent === text);
function key(control, value, type = 'keydown') {
  control.dispatchEvent(new KeyboardEvent(type, { key: value, code: value === ' ' ? 'Space' : value, bubbles: true, cancelable: true }));
}
// Untrusted DOM key events do not perform UA defaults. Emulate only the native
// value/activation step; trusted keyboard operation is verified manually by the coordinator.
function keyboardSelect(control, value) {
  control.focus(); key(control, 'ArrowDown');
  control.value = value; control.dispatchEvent(new Event('input', { bubbles: true }));
  control.dispatchEvent(new Event('change', { bubbles: true })); key(control, 'ArrowDown', 'keyup');
}
function keyboardActivate(control, value = 'Enter') {
  control.focus(); key(control, value); key(control, value, 'keyup'); control.click();
}
function pointer(control, type, x, y) {
  control.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 31, pointerType: 'mouse', isPrimary: true, button: 0, clientX: x, clientY: y }));
}
function outlined(control) {
  control.focus(); key(control, 'Tab');
  const style = getComputedStyle(control);
  return document.activeElement === control && style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) >= 2;
}
function painted(canvas) {
  if (!canvas?.width || !canvas.height) return false;
  const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
  for (let index = 3; index < pixels.length; index += 4) if (pixels[index]) return true;
  return false;
}
function overlayAlpha(canvas, sceneX, sceneY) {
  const point = sceneCoordsToViewportCoords({ sceneX, sceneY }, api.getAppState());
  const bounds = canvas.getBoundingClientRect();
  const x = Math.floor((point.x - bounds.left) * canvas.width / bounds.width);
  const y = Math.floor((point.y - bounds.top) * canvas.height / bounds.height);
  assert(x >= 0 && x < canvas.width && y >= 0 && y < canvas.height, 'Sample outside the test camera');
  return canvas.getContext('2d').getImageData(x, y, 1, 1).data[3];
}
const intersects = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
const cameraState = () => {
  const { scrollX, scrollY, zoom } = api.getAppState();
  return { scrollX, scrollY, zoom };
};
function assertPanelInside() {
  const bounds = panel().getBoundingClientRect(), canvas = stage().getBoundingClientRect();
  return bounds.left >= canvas.left && bounds.right <= canvas.right + 1 && bounds.top >= canvas.top && bounds.bottom <= canvas.bottom + 1
    && panel().scrollWidth <= panel().clientWidth + 1 && !intersects(bounds, document.querySelector('.lm-camera').getBoundingClientRect());
}
let api, installed;
async function install(model, scene) {
  installed = null;
  const shape = findSemanticElement(scene.elements, 'node', model.nodes[0].id);
  const initialCamera = { zoom: { value: 0.6 }, scrollX: 100 / 0.6 - shape.x, scrollY: 100 / 0.6 - shape.y };
  root.render(<DiagramViewer model={model} scene={scene} initialCamera={initialCamera} onReady={value => { api = value; }} onSceneChange={value => { callbacks.push(value); installed = scene; }} />);
  await until(() => installed === scene && api && from() && !from().disabled, 'Viewer did not install');
  await sleep(100);
}
async function selectPath(start, end) {
  document.querySelector('.lm-path-finder').open = true;
  keyboardSelect(from(), start); await sleep(30);
  keyboardSelect(to(), end); await sleep(30);
}
async function clear() {
  keyboardActivate(button(panel(), 'Clear'), ' ');
  await until(() => !panel() && !pathCanvas(), 'Clear did not remove the path');
  assert(document.activeElement === stage(), 'Clear lost meaningful focus');
}
try {
  if (document.hidden) await new Promise(resolve => {
    const visible = () => { if (!document.hidden) { document.removeEventListener('visibilitychange', visible); resolve(); } };
    document.addEventListener('visibilitychange', visible);
  });
  const input = await (await fetch('/tests/fixtures/viewer-directed-path.json')).json();
  input.edges[0].condition = '  Input has been accepted.\n' + 'The participant must be available and the input must remain valid. '.repeat(20);
  const model = parseAndValidate(input), scene = await createScene(model);
  const originalModel = JSON.stringify(model), originalScene = JSON.stringify(scene);
  await install(model, scene);
  const elements = () => JSON.stringify(api.getSceneElementsIncludingDeleted());
  const baselineElements = elements(), baselineSnapshot = JSON.stringify(callbacks.at(-1)), callbackCount = callbacks.length;
  const svg = async () => (await exportToSvg({ elements: api.getSceneElements(), appState: { ...api.getAppState(), exportEmbedScene: false }, files: api.getFiles() })).outerHTML;
  const baselineSvg = await svg();
  const initialLiveRegion = status(), initialCamera = cameraState();
  assert(initialLiveRegion && initialLiveRegion.textContent === '' && !panel(), 'Live region must be mounted before any choice');
  document.querySelector('.lm-path-finder').open = true;
  pass('emptyClearDisabled', button(document.querySelector('.lm-path-finder'), 'Clear path').disabled);
  pass('focusVisible', outlined(document.querySelector('.lm-path-finder > summary')) && outlined(from()) && outlined(to()));
  keyboardSelect(from(), 'alpha'); await until(() => status()?.textContent === 'Choose an end node.', 'Missing partial endpoint status');
  pass('liveRegionPersistent', status() === initialLiveRegion && stage().querySelectorAll('.lm-path-status[role="status"]').length === 1);
  const liveRegion = status(), updates = [];
  const observer = new MutationObserver(() => updates.push(liveRegion.textContent));
  observer.observe(liveRegion, { subtree: true, childList: true, characterData: true });
  keyboardSelect(to(), 'delta');
  await until(() => status()?.textContent.includes('Path from Alpha to Delta: 2 relations.'), 'Path not found via selects');
  await until(() => painted(pathCanvas()), 'Found path canvas is empty');
  pass('foundViaSelects', [...panel().querySelectorAll('ol > li')].length === 5 && panel().textContent.includes('Beta') && !panel().querySelector('ol').textContent.includes('Gamma'));
  pass('alternativesMessage', status().textContent.includes('Another path of the same length exists; one is shown.'));
  pass('fullCondition', panel().querySelector('.lm-path-condition span')?.textContent === input.edges[0].condition);
  pass('relationDetails', panel().querySelector('ol').textContent.includes('hands over · sequence · Message 3'));
  pass('liveRegionUpdated', updates.some(text => text.includes('Path from Alpha to Delta')) && status() === liveRegion && liveRegion.getAttribute('aria-live') === 'polite');
  assert(panel().querySelector('p').textContent === liveRegion.textContent && !panel().querySelector('[aria-live], [role="status"]'), 'Visible status must share one announcement');
  observer.disconnect();
  pass('highlightPainted', painted(pathCanvas()) && pathCanvas().getAttribute('aria-hidden') === 'true' && getComputedStyle(pathCanvas()).pointerEvents === 'none');
  pass('sceneUnchangedAfterSelection', elements() === baselineElements && JSON.stringify(callbacks.at(-1)) === baselineSnapshot && JSON.stringify(model) === originalModel && JSON.stringify(scene) === originalScene);
  pass('svgUnchanged', await svg() === baselineSvg);
  pass('focusVisible', flags.focusVisible && outlined(button(panel(), 'Clear')) && outlined(button(document.querySelector('.lm-path-finder'), 'Clear path')));
  const firstShape = api.getSceneElements().find(element => element.id === semanticElementId('node', 'alpha'));
  const circle = pathBadgeCircle({ ...firstShape, badge: 1 }, api.getAppState().zoom.value);
  const centre = sceneCoordsToViewportCoords({ sceneX: circle.x, sceneY: circle.y }, api.getAppState()), radius = circle.radius * api.getAppState().zoom.value + 1;
  const badgeRect = { left: centre.x - radius, top: centre.y - radius, right: centre.x + radius, bottom: centre.y + radius };
  assert(!intersects(panel().getBoundingClientRect(), badgeRect) && panel().dataset.corner !== 'top-left', 'Panel covers the first path badge');
  assert(JSON.stringify(cameraState()) === JSON.stringify(initialCamera), 'Choosing a path changed the camera');
  const chosenCorner = panel().dataset.corner;
  api.updateScene({ appState: { scrollX: initialCamera.scrollX + 100, scrollY: initialCamera.scrollY + 80, zoom: { value: 0.8 } } });
  await sleep(100);
  assert(panel().dataset.corner === chosenCorner, 'Panning or zooming moved the panel');
  api.updateScene({ appState: initialCamera }); await sleep(100);
  pass('panelAvoidsStart', !intersects(panel().getBoundingClientRect(), badgeRect) && panel().dataset.corner === chosenCorner);
  const arrow = api.getSceneElements().find(element => element.id === semanticElementId('edge', 'a-alpha-beta'));
  const label = api.getSceneElements().find(element => element.id === semanticElementId('edge', 'a-alpha-beta', 'label'));
  const labelBox = boundTextBox(label, arrow);
  // The full condition makes this message lower than the participant headers.
  api.updateScene({ appState: { scrollX: stage().clientWidth / (2 * initialCamera.zoom.value) - (labelBox.x + labelBox.width / 2),
    scrollY: stage().clientHeight / (2 * initialCamera.zoom.value) - (labelBox.y + labelBox.height / 2) } });
  await sleep(100);
  assert(panel().dataset.corner === chosenCorner, 'Inspecting the label moved the panel');
  pass('labelNotStruck', painted(pathCanvas()) && overlayAlpha(pathCanvas(),
    labelBox.x + labelBox.width / 2, labelBox.y + labelBox.height / 2) === 0);
  api.updateScene({ appState: initialCamera }); await sleep(100);
  pass('desktopPanelBounded', assertPanelInside());
  const toggle = button(panel(), 'Hide steps'), stepsId = toggle.getAttribute('aria-controls');
  const stepsVisible = () => !document.getElementById(stepsId).hidden && getComputedStyle(document.getElementById(stepsId)).display !== 'none';
  assert(toggle.getAttribute('aria-expanded') === 'true' && stepsVisible(), 'Steps must start expanded');
  assert(document.getElementById(stepsId).contains(panel().querySelector('ol')) && document.getElementById(stepsId).contains(panel().querySelector('.lm-path-caveat')), 'Toggle must control list and caveat');
  keyboardActivate(toggle); await sleep(30);
  assert(toggle.textContent === 'Show steps' && toggle.getAttribute('aria-expanded') === 'false' && !stepsVisible(), 'Hide steps did not collapse the content');
  assert(panel().dataset.corner === chosenCorner, 'Collapsing moved the panel');
  keyboardActivate(toggle); await sleep(30);
  assert(toggle.textContent === 'Hide steps' && toggle.getAttribute('aria-expanded') === 'true' && stepsVisible(), 'Show steps did not expand the content');
  rootElement.style.width = '560px'; await sleep(150);
  pass('narrowPanelBounded', stage().clientWidth <= 600 && assertPanelInside() && getComputedStyle(panel()).overflowY === 'auto' && panel().scrollHeight > panel().clientHeight);
  rootElement.style.width = '1500px'; await sleep(100);
  keyboardActivate(toggle); await sleep(30);
  await clear();
  pass('highlightCleared', !pathCanvas());
  pass('clearFocus', document.activeElement === stage());
  pass('sceneUnchangedAfterClear', elements() === baselineElements && JSON.stringify(callbacks.at(-1)) === baselineSnapshot);
  pass('keyboardOnly', !from().value && !to().value && document.activeElement === stage());
  assert(status() === initialLiveRegion && status().textContent === '', 'Clear replaced or removed the live region');
  await selectPath('alpha', 'delta');
  assert(button(panel(), 'Hide steps')?.getAttribute('aria-expanded') === 'true' && !panel().querySelector('ol').parentElement.hidden, 'Clear did not reset expanded steps');
  keyboardActivate(button(panel(), 'Hide steps')); await sleep(30);
  await selectPath('alpha', 'beta');
  pass('stepsCollapsible', button(panel(), 'Hide steps')?.getAttribute('aria-expanded') === 'true' && !panel().querySelector('ol').parentElement.hidden);
  await clear();

  await selectPath('delta', 'alpha');
  pass('noneMessage', status().textContent.includes('No directed path from Delta to Alpha in this view.') && !pathCanvas() && !panel().querySelector('ol'));
  assert(panel().dataset.corner === 'top-left' && !button(panel(), 'Hide steps'), 'No-path state must use top-left without a toggle');
  await selectPath('alpha', 'alpha');
  pass('sameMessage', status().textContent.includes('Start and end are the same node; the path has no relations.') && panel().querySelectorAll('ol > li').length === 1);
  assert(!button(panel(), 'Hide steps'), 'Zero-relation path must not offer a step toggle');
  keyboardActivate(button(document.querySelector('.lm-path-finder'), 'Clear path'));
  await until(() => !panel(), 'Toolbar Clear path did not clear the panel');
  pass('toolbarClearFocus', document.activeElement === stage());
  keyboardSelect(to(), 'delta'); await sleep(30);
  pass('partialStartMessage', status()?.textContent === 'Choose a start node.');
  await clear();

  // Canvas clicks open the real node Inspector, whose endpoint buttons do not
  // change native selection. The selects above provide the no-pointer route.
  document.querySelector('.lm-path-finder').open = false;
  async function inspectNode(id) {
    const shape = api.getSceneElements().find(element => element.id === semanticElementId('node', id));
    const point = sceneCoordsToViewportCoords({ sceneX: shape.x + shape.width / 2, sceneY: shape.y + shape.height / 2 }, api.getAppState());
    const canvas = document.querySelector('.lm-editor canvas.interactive');
    pointer(canvas, 'pointerdown', point.x, point.y); pointer(canvas, 'pointerup', point.x, point.y);
    await until(() => document.querySelector('.lm-inspector')?.dataset.semanticId === id, `Inspector did not open ${id}`);
  }
  await inspectNode('alpha');
  const pathFrom = button(document.querySelector('.lm-inspector'), 'Path from here');
  pass('inspectorFocusVisible', outlined(pathFrom) && outlined(button(document.querySelector('.lm-inspector'), 'Path to here')));
  pathFrom.click(); await until(() => from().value === 'alpha', 'Inspector did not set start');
  document.querySelector('.lm-close').click(); await sleep(30);
  await inspectNode('delta'); button(document.querySelector('.lm-inspector'), 'Path to here').click();
  await until(() => status()?.textContent.includes('Path from Alpha to Delta'), 'Inspector did not set end');
  pass('setViaInspector', from().value === 'alpha' && to().value === 'delta');
  await until(() => document.querySelectorAll('.lm-highlights').length === 2, 'Path and focus do not coexist');
  pass('focusAndPathCoexist', document.querySelectorAll('.lm-highlights').length === 2);
  document.querySelector('.lm-close').click(); await sleep(50);
  const inspect = document.querySelector('[aria-label="Inspect a diagram item"]');
  document.querySelector('.lm-settings').open = true; inspect.value = 'edge:a-alpha-beta'; inspect.dispatchEvent(new Event('change', { bubbles: true }));
  await until(() => document.querySelector('.lm-inspector')?.dataset.semanticKind === 'edge', 'Relation Inspector did not open');
  pass('noRelationEndpointButtons', !document.querySelector('.lm-inspector .lm-path-actions'));
  document.querySelector('.lm-close').click(); await sleep(30);
  pass('noPathSceneEmissions', callbacks.length === callbackCount && elements() === baselineElements && JSON.stringify(callbacks.at(-1)) === baselineSnapshot);

  button(document.querySelector('.lm-mode'), 'Edit').click(); await until(() => !panel() && !from().value && !to().value, 'Mode switch retained a path');
  pass('modeClearsPath', !pathCanvas());
  button(document.querySelector('.lm-mode'), 'View').click(); await sleep(30);
  await selectPath('alpha', 'delta');
  const replacementModel = parseAndValidate({ ...input, title: 'Replacement directed path example' });
  const replacementScene = await createScene(replacementModel);
  const oldCount = callbacks.length;
  await install(replacementModel, replacementScene);
  pass('replacementClearsPath', callbacks.length > oldCount && !panel() && !pathCanvas() && !from().value && !to().value);
  await selectPath('alpha', 'delta');
  const beforeSceneOnly = callbacks.length;
  await install(replacementModel, structuredClone(replacementScene));
  pass('sceneReplacementClearsPath', callbacks.length > beforeSceneOnly && !panel() && !pathCanvas() && !from().value && !to().value);

  await selectPath('alpha', 'delta');
  const invalidScene = structuredClone(replacementScene); invalidScene.elements = [];
  root.render(<DiagramViewer model={replacementModel} scene={invalidScene} onSceneChange={value => callbacks.push(value)} />);
  await until(() => document.querySelector('.lm-drift')?.textContent.includes('Replacement could not be opened.'), 'Replacement refusal missing');
  pass('replacementErrorClearsPath', !panel() && !pathCanvas() && !from().value && !to().value);
  await install(replacementModel, replacementScene);
  await selectPath('alpha', 'delta');
  const changed = structuredClone(api.getSceneElements());
  const name = changed.find(element => element.id === semanticElementId('node', 'alpha', 'name'));
  name.text = 'Changed Alpha'; name.originalText = 'Changed Alpha';
  api.updateScene({ elements: changed });
  await until(() => document.querySelector('details.lm-edit-prompt.lm-drift > summary')?.textContent.includes('Reconciliation needed'), 'Semantic drift missing');
  pass('driftClearsPath', !panel() && !pathCanvas() && !from().value && !to().value);
  const componentInput = await (await fetch('/tests/fixtures/layouts/component.json')).json();
  componentInput.edges.find(edge => edge.id === 'owns-worker').label = '  CoNtAiNs  ';
  const componentModel = parseAndValidate(componentInput), componentScene = await createScene(componentModel);
  await install(componentModel, componentScene);
  await selectPath('system', 'worker');
  assert(panel().querySelector('ol > li:nth-child(2) > span')?.textContent === componentModel.edges.find(edge => edge.id === 'owns-worker').label,
    'Relation kind must not duplicate a label after trimming and ignoring case');

  // Reproduce a rounded two-point arrow from earlier editions alongside the new compact messages.
  const example = await (await fetch('/.locus-map/architecture/build-and-edit-sequence/build-and-edit-sequence.locus-map.json')).json();
  const sequence = example.scenes[example.model.id];
  const originalBuild = findSemanticElement(sequence.elements, 'edge', 'build');
  originalBuild.points = [originalBuild.points[0], originalBuild.points.at(-1)];
  originalBuild.roundness = { type: 2 };
  const caption = findSemanticElement(sequence.elements, 'edge', 'build', 'label');
  const captionCenter = caption.x + caption.width / 2;
  caption.x = -9999; // Native bound text follows the arrow even when its stored position is stale.
  await install(example.model, sequence);
  await selectPath('you', 'cli');
  keyboardSelect(document.querySelector('[aria-label="Inspect a diagram item"]'), 'edge:build');
  await until(() => document.querySelector('.lm-inspector')?.dataset.semanticId === 'build', 'Build Inspector did not open');
  const focusCanvas = () => document.querySelector('.lm-highlights:not(.lm-path-highlights)');
  const build = findSemanticElement(api.getSceneElements(), 'edge', 'build');
  const line = findSemanticElement(api.getSceneElements(), 'node', 'cli');
  const sender = findSemanticElement(api.getSceneElements(), 'node', 'you');
  const heading = api.getSceneElements().find(item => item.text?.includes('Build the map'));
  const headingY = heading.y + heading.height / 2;
  for (const layer of [focusCanvas, pathCanvas]) {
    await until(() => layer()?.width && overlayAlpha(layer(), build.x - 16, build.y)
      && overlayAlpha(layer(), line.x, caption.y - 7), 'Missing highlighted arrow or lifeline');
    assert(!overlayAlpha(layer(), captionCenter, build.y), 'Highlight crosses the command');
    assert(!overlayAlpha(layer(), line.x, headingY), 'Highlight crosses the phase heading');
    assert(!overlayAlpha(layer(), sender.x, headingY), 'Highlight crosses the phase summary');
  }
  const badge = pathBadgeCircle({ ...line, badge: 2 }, api.getAppState().zoom.value);
  assert(overlayAlpha(pathCanvas(), badge.x, badge.y + badge.radius * 0.85), 'Text gap clipped the path badge');
  const file = findSemanticElement(api.getSceneElements(), 'node', 'file');
  await selectPath('cli', 'file');
  keyboardSelect(document.querySelector('[aria-label="Inspect a diagram item"]'), 'edge:publish');
  for (const layer of [focusCanvas, pathCanvas]) {
    await until(() => layer()?.width && overlayAlpha(layer(), file.x, caption.y - 7), 'Missing file lifeline');
    assert(overlayAlpha(layer(), file.x, headingY), 'Blank summary margin interrupted the file lifeline');
  }
  // Leave a valid diagram available for coordinator inspection after the run.
  await install(model, scene);
  output.textContent = JSON.stringify({ ok: true, ...flags }, null, 2);
} catch (error) {
  output.textContent = JSON.stringify({ ok: false, ...flags, error: error.stack, diagnostics: error.diagnostics }, null, 2);
}
