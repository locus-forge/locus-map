import React from 'react';
import { createRoot } from 'react-dom/client';
import { sceneCoordsToViewportCoords, CaptureUpdateAction } from '@excalidraw/excalidraw';
import { createScene, inspectSemanticDrift, semanticElementId } from '../../src/adapter/index.js';
import { parseAndValidate } from '../../src/contract/index.js';
import { DiagramViewer } from '../../src/viewer/DiagramViewer.jsx';
import { inspectCanvasPaint } from './canvas-paint.js';

// Run this page in a supported actual browser. It does not replace production
// main, run Chromium from shell, or claim that a skipped browser test passed.
const root = createRoot(document.querySelector('#root'));
const output = document.querySelector('#result');
const results = [], callbacks = [];
let api, readyCalls = 0, currentModel, currentInput, expectedTheme = 'light';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const assert = (condition, message) => { if (!condition) throw new Error(message); };
async function until(predicate, message, timeout = 8000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) { if (predicate()) return; await sleep(30); }
  throw new Error(message);
}
const geometry = elements => JSON.stringify(elements.map(element => Object.fromEntries(['id', 'x', 'y', 'width', 'height', 'angle', 'points'].map(key => [key, element[key]]))));
const nodeTextId = node => semanticElementId('node', node.id, 'name');
const choose = value => {
  const select = document.querySelector('[aria-label="Inspect a diagram item"]');
  select.value = value; select.dispatchEvent(new Event('change', { bubbles: true }));
};
const dialog = () => document.querySelector('.lm-inspector');
const canvas = () => document.querySelector('.lm-editor canvas.interactive') || [...document.querySelectorAll('.lm-editor canvas')].at(-1);
function pointer(type, x, y, pointerId = 1) {
  canvas().dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId, pointerType: 'mouse', button: 0, buttons: type === 'pointerup' ? 0 : 1, clientX: x, clientY: y, isPrimary: true }));
}
function clickScenePoint(x, y) {
  const point = sceneCoordsToViewportCoords({ sceneX: x, sceneY: y }, api.getAppState());
  pointer('pointerdown', point.x, point.y); pointer('pointerup', point.x, point.y);
}
async function closeCard(method = 'button') {
  if (method === 'escape') window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
  else document.querySelector('[aria-label="Close details"]').click();
  await until(() => !dialog(), `${method} did not close details`);
}
async function toggleNativeTheme(expected) {
  // The product's theme control calls the supported native API; avoid the
  // official editor's private/menu-specific test IDs in this consumer check.
  const control = document.querySelector('.lm-appearance [aria-label="Dark theme"]');
  assert(control && !control.disabled, 'Viewer theme control is missing or disabled');
  control.click();
  await until(() => api.getAppState().theme === expected, `Viewer native theme action did not switch to ${expected}`);
  await until(() => inspectCanvasPaint(document.querySelector('.lm-editor .excalidraw'), expected).valid,
    `Viewer ${expected} bitmap/filter did not paint; native theme metadata is insufficient`);
  expectedTheme = expected;
}
function assertReadableOpaqueCard(label) {
  const style = getComputedStyle(dialog()), rect = dialog().getBoundingClientRect();
  assert(style.backgroundColor === 'rgb(255, 255, 255)' && style.opacity === '1', `${label}: card is not opaque`);
  assert(style.color === 'rgb(23, 48, 68)', `${label}: card lost its explicit dark text`);
  assert(dialog().contains(document.elementFromPoint(rect.x + 20, rect.y + 20)), `${label}: another layer paints above popup`);
}
function render(model, scene, assetUrls = new Map()) {
  currentModel = model; currentInput = scene;
  root.render(<DiagramViewer model={model} scene={scene} assetUrls={assetUrls}
    onReady={value => { api = value; readyCalls += 1; }}
    onSceneChange={value => callbacks.push({ modelId: model.id, scene: value })} />);
}

try {
  await document.fonts.ready;
  for (const family of ['semantic', 'component', 'sequence', 'decision']) {
    const model = parseAndValidate(await (await fetch(`/tests/fixtures/contract/${family}.json`)).json());
    const scene = await createScene(model), originalInput = JSON.stringify(scene);
    render(model, scene);
    await until(() => api && callbacks.at(-1)?.modelId === model.id && document.querySelector('.lm-mode button')?.disabled === false, `${family}: installation did not finish`);
    await sleep(120);
    await until(() => inspectCanvasPaint(document.querySelector('.lm-editor .excalidraw'), expectedTheme).valid,
      `${family}: installed native bitmap/theme filter did not paint`);
    const initialGeometry = geometry(api.getSceneElements());
    assert(initialGeometry === geometry(scene.elements), `${family}: install changed scene geometry`);
    assert(inspectSemanticDrift(model, api.getSceneElements()).valid, `${family}: install drift`);
    const editorCanvas = canvas();
    assert(api.getAppState().theme === expectedTheme, `${family}: scene installation reset the active theme`);
    if (expectedTheme === 'dark') await toggleNativeTheme('light');
    choose(`node:${model.nodes[0].id}`);
    await until(dialog, `${family}: keyboard picker did not open details`);
    assertReadableOpaqueCard(`${family}: light`);
    const rect = dialog().getBoundingClientRect();
    assert(getComputedStyle(dialog()).backgroundColor === 'rgb(255, 255, 255)', `${family}: popup is not opaque`);
    assert(dialog().contains(document.elementFromPoint(rect.x + 20, rect.y + 20)), `${family}: another layer paints above popup`);
    assert(getComputedStyle(document.querySelector('.lm-highlights')).pointerEvents === 'none', `${family}: overlay intercepts clicks`);
    assert(dialog().contains(document.activeElement), `${family}: inspector did not receive keyboard focus`);
    await closeCard('escape');
    choose(`node:${model.nodes[0].id}`); await until(dialog, `${family}: repeated open failed`); await closeCard();
    choose(`node:${model.nodes[0].id}`); await until(dialog, `${family}: third open failed`); await closeCard();
    for (const label of ['Edit', 'View']) {
      [...document.querySelectorAll('.lm-mode button')].find(button => button.textContent === label).click();
      await sleep(50);
      assert(canvas() === editorCanvas, `${family}: mode switch remounted editor`);
      assert(geometry(api.getSceneElements()) === initialGeometry, `${family}: mode switch changed geometry`);
    }
    const target = api.getSceneElements().find(element => element.id === nodeTextId(model.nodes[0]));
    clickScenePoint(target.x + target.width / 2, target.y + target.height / 2);
    await until(dialog, `${family}: bound label click did not resolve`);
    assert(dialog().dataset.semanticId === model.nodes[0].id, `${family}: label resolved wrong node`);
    await closeCard();
    const origin = sceneCoordsToViewportCoords({ sceneX: target.x, sceneY: target.y }, api.getAppState());
    pointer('pointerdown', origin.x, origin.y); pointer('pointermove', origin.x + 50, origin.y); pointer('pointermove', origin.x, origin.y); pointer('pointerup', origin.x, origin.y);
    await sleep(60); assert(!dialog(), `${family}: drag opened a card`);
    assert(JSON.stringify(scene) === originalInput, `${family}: input scene mutated`);
    assert(geometry(api.getSceneElements()) === initialGeometry, `${family}: view interaction changed geometry`);
    assert(callbacks.filter(item => item.modelId === model.id).every(item => !('selectedElementIds' in item.scene.appState) && !('viewModeEnabled' in item.scene.appState) && item.scene.appState.exportEmbedScene === false), `${family}: transient state leaked into callback`);
    if (family === 'component') {
      const child = api.getSceneElements().find(element => element.id === semanticElementId('node', 'api'));
      clickScenePoint(child.x + child.width - 15, child.y + child.height - 15);
      await until(dialog, 'component: child click did not open');
      assert(dialog().dataset.semanticId === 'api', 'component: parent boundary swallowed child');
      assert(dialog().querySelector('.lm-image-error'), 'component: missing image not explicit');
      const blob = await (await fetch('/tests/fixtures/contract/assets/request-flow.png')).blob(), url = URL.createObjectURL(blob);
      render(model, scene, new Map([['request-flow', url]]));
      await until(() => dialog()?.querySelector('img'), 'component: asset URL change did not refresh image');
      await dialog().querySelector('img').decode();
      assert(dialog().querySelector('img').naturalWidth > 0, 'component: image did not decode');
      await closeCard(); URL.revokeObjectURL(url);
    }
    if (family === 'sequence') {
      const lifeline = api.getSceneElements().find(element => element.id.endsWith(':lifeline'));
      clickScenePoint(lifeline.x + 1, lifeline.y + 18);
      await until(dialog, 'sequence: lifeline click failed');
      assert(dialog().dataset.semanticId === lifeline.customData.locusMap.semanticId, 'sequence: wrong lifeline mapping');
      await closeCard();
    }
    const beforeTheme = callbacks.length;
    await toggleNativeTheme('dark');
    await until(() => document.querySelector('.lm-editor .excalidraw.theme--dark'), `${family}: native dark class was not applied`);
    choose(`node:${model.nodes[0].id}`); await until(dialog, `${family}: dark inspector did not open`);
    assertReadableOpaqueCard(`${family}: dark`);
    await closeCard('escape');
    choose(`node:${model.nodes[0].id}`); await until(dialog, `${family}: dark repeat-open failed`); await closeCard();
    for (const label of ['Edit', 'View']) {
      [...document.querySelectorAll('.lm-mode button')].find(button => button.textContent === label).click();
      await sleep(50);
      assert(api.getAppState().theme === 'dark', `${family}: ${label} reset dark theme`);
      assert(canvas() === editorCanvas, `${family}: theme/mode switch remounted editor`);
      assert(geometry(api.getSceneElements()) === initialGeometry, `${family}: theme/mode switch changed geometry`);
    }
    assert(callbacks.length === beforeTheme, `${family}: theme-only change emitted persistent scene data`);
    assert(JSON.stringify(scene) === originalInput, `${family}: theme switch mutated input scene`);
    choose(`node:${model.nodes[0].id}`); await until(dialog, `${family}: cannot inspect before next install`);
    assertReadableOpaqueCard(`${family}: dark after mode cycle`);
    results.push({ family, sameMountedEditor: true, inputUnchanged: true, geometryPreserved: true, repeatCloseReopen: true, clickAndDrag: true, opaqueOverlay: true, nativeLightDarkTheme: true, themeSurvivesModeAndInstall: true });
  }
  assert(readyCalls === 1, `The editor API changed ${readyCalls} times across four installations`);
  assert(callbacks.every(item => item.scene.elements.filter(element => element.customData?.locusMap).every(element => element.customData.locusMap.modelId === item.modelId)), 'Old elements were emitted with a new model');
  const saved = structuredClone(api.getSceneElements());
  document.querySelectorAll('.lm-mode button')[1].click(); await sleep(50);
  const edited = structuredClone(saved), shape = edited.find(element => element.id.endsWith(':shape'));
  shape.x += 14; shape.version += 1;
  api.updateScene({ elements: edited, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
  await until(() => callbacks.at(-1)?.scene.elements.find(element => element.id === shape.id)?.x === shape.x, 'Native presentation edit not emitted');
  document.querySelectorAll('.lm-mode button')[0].click(); await sleep(50);
  assert(api.getSceneElements().find(element => element.id === shape.id).x === shape.x, 'Mode switch lost native presentation edit');
  const changed = structuredClone(api.getSceneElements()), label = changed.find(element => element.id === nodeTextId(currentModel.nodes[0]));
  label.originalText = 'Changed meaning'; label.text = 'Changed meaning'; label.version += 1;
  api.updateScene({ elements: changed, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
  await until(() => document.querySelector('.lm-drift'), 'Semantic drift did not show a warning');
  assert(!dialog() && !document.querySelector('.lm-highlights'), 'Drift left stale card/highlights visible');
  assert(!inspectSemanticDrift(currentModel, callbacks.at(-1).scene).valid, 'Callback silently kept old valid scene after drift');
  api.updateScene({ elements: saved, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
  await until(() => !document.querySelector('.lm-drift'), 'Repair did not clear drift');
  choose(`node:${currentModel.nodes[0].id}`); await until(dialog, 'Repair did not restore inspector');
  document.querySelector('#root').style.width = '360px'; window.dispatchEvent(new Event('resize')); await sleep(100);
  const narrow = dialog().getBoundingClientRect(), stage = document.querySelector('.lm-viewer-stage').getBoundingClientRect();
  assert(narrow.left >= stage.left && narrow.right <= stage.right + 1, 'Inspector escapes narrow viewport');
  results.push({ nativeEditPreserved: true, driftEmittedAndBlocked: true, repairRecovers: true, narrowViewport: true, staleInstallCallbacks: false });
  output.textContent = JSON.stringify({ ok: true, results }, null, 2);
} catch (error) {
  const labelId = currentModel && nodeTextId(currentModel.nodes[0]);
  const label = api?.getSceneElements().find(element => element.id === labelId);
  output.textContent = JSON.stringify({ ok: false, error: error.stack, diagnostics: { drift: currentModel && api ? inspectSemanticDrift(currentModel, api.getSceneElements()) : null, label: label && { id: label.id, text: label.text, originalText: label.originalText, version: label.version }, mode: document.querySelector('.lm-viewer')?.dataset.mode }, results }, null, 2);
}
