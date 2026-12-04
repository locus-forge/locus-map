import React from 'react';
import { createRoot } from 'react-dom/client';
import { getCommonBounds, newElementWith, CaptureUpdateAction, restore } from '@excalidraw/excalidraw';
import { createScene, inspectSemanticDrift, resolveSemanticSelection, inspectLayout, isGuideElement } from '../../src/adapter/index.js';
import { DiagramViewer } from '../../src/viewer/DiagramViewer.jsx';
import { saveBundle, loadBundle } from '../../src/bundle/index.js';
import { exportSceneBlob, exportImageBlob } from '../../src/bundle/browser.js';
import { personFixture } from '../adapter/person-fixture.js';
import { parseAndValidate } from '../../src/contract/index.js';
import { canonicalJson } from '../../src/bundle/safety.js';
import { inspectCanvasPaint } from './canvas-paint.js';

// Synthetic contract vocabulary, not source evidence for a real system. This
// page runs the ordinary createScene/DiagramViewer/bundle/export consumers.
const root = createRoot(document.querySelector('#root')), output = document.querySelector('#result');
const results = [], exports = [];
let api, model, inputScene, latestScene, error, beforeMove, restoreProbe, busy = false;
const assert = (value, message) => { if (!value) throw new Error(message); };
const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
async function until(predicate, message) {
  const end = Date.now() + 10000;
  while (Date.now() < end) { if (predicate()) return; await new Promise(resolve => setTimeout(resolve, 30)); }
  throw new Error(message);
}
const picker = () => document.querySelector('.lm-picker select');
function canvasPaintProbe() {
  return inspectCanvasPaint(document.querySelector('.lm-editor .excalidraw'), api.getAppState().theme);
}
function snapshot() {
  const elements = api.getSceneElementsIncludingDeleted(), state = api.getAppState();
  const graph = elements.filter(item => !isGuideElement(model, item) && !item.isDeleted);
  const texts = graph.filter(item => item.type === 'text'), names = texts.filter(item => item.customData?.locusMap?.role === 'name');
  const canvasPaint = canvasPaintProbe();
  return { schema: 'lm46.integrated-native-proof.v1', evidence: 'synthetic vocabulary; generic product path',
    viewport: { width: innerWidth, height: innerHeight }, canvasViewport: { width: state.width, height: state.height },
    dpr: devicePixelRatio, theme: state.theme, zoom: state.zoom.value, bounds: getCommonBounds(graph),
    minimumNameCssPx: Math.min(...names.map(item => item.fontSize * state.zoom.value)),
    minimumCoreCssPx: Math.min(...texts.map(item => item.fontSize * state.zoom.value)),
    semanticValidation: inspectSemanticDrift(model, elements), layout: inspectLayout(elements),
    sourceChannels: texts.filter(item => item.customData?.locusMap?.kind === 'node').map(item => ({ id: item.id, text: item.text, originalText: item.originalText })),
    results, restoreProbe, canvasPaint, exports: exports.map(({ format, bytes, dimensions }) => ({ format, bytes, dimensions })),
    ready: !busy && !error && picker()?.disabled === false && canvasPaint.valid && inspectSemanticDrift(model, elements).valid,
    visualGateRequired: true, unverified: ['viewport/camera pixels', 'trusted native group drag/resize/undo', 'SVG/PNG visual inspection', 'full architecture map'] };
}
function publish() {
  if (!api || !model) return;
  window.lm46IntegratedProof = snapshot();
  if (error) window.lm46IntegratedProof.error = error.message;
  output.textContent = JSON.stringify(window.lm46IntegratedProof, null, 2);
}
function render() {
  latestScene = undefined;
  root.render(React.createElement(DiagramViewer, { model, scene: inputScene,
    onReady: value => { api = value; }, onSceneChange: value => { latestScene = value; } }));
}
async function settled() {
  await until(() => api && latestScene && picker()?.disabled === false && !document.querySelector('.lm-drift'), 'Generic viewer installation did not settle.');
  await frame(); await frame();
  assert(inspectSemanticDrift(model, api.getSceneElements()).valid, 'Installed generic scene drifted.');
  await until(() => canvasPaintProbe().valid, 'Native static canvas bitmap/theme filter did not paint; scene metadata alone is not ready.');
  publish();
}
async function saveReopen() {
  await settled();
  const scene = structuredClone(latestScene), canonical = canonicalJson(parseAndValidate(model)), first = await saveBundle({ model, scene });
  const loaded = await loadBundle(first);
  assert(canonicalJson(parseAndValidate(loaded.model)) === canonical, 'Portable reopen changed canonical model.');
  assert(await saveBundle(loaded) === first, 'Portable resave changed retained scene.');
  for (const key of ['theme', 'cardProfile', 'selectedElementIds', 'selectedGroupIds']) assert(!(key in loaded.scene.appState), `Portable scene retained ${key}.`);
  model = loaded.model; inputScene = loaded.scene; render(); await settled();
  results.push({ route: 'save/load/resave + raw validated viewer install', semanticCoherence: true, themeAndSelectionAbsent: true });
  publish(); return loaded;
}
async function checkPicker() {
  await settled();
  for (const node of model.nodes) {
    const parts = api.getSceneElements().filter(item => item.customData?.locusMap?.kind === 'node' && item.customData.locusMap.semanticId === node.id);
    for (const part of parts) assert(resolveSemanticSelection(model, api.getSceneElements(), [part.id]).nodeIds.join() === node.id, `Part cannot resolve ${part.id}.`);
    picker().value = `node:${node.id}`; picker().dispatchEvent(new Event('change', { bubbles: true }));
    await until(() => document.querySelector('.lm-inspector')?.dataset.semanticId === node.id, `Picker failed for ${node.id}.`);
    document.querySelector('[aria-label="Close details"]').click();
    await until(() => !document.querySelector('.lm-inspector'), 'Picker inspector did not close.');
  }
  results.push({ route: 'real DOM picker + every primitive semantic resolution', allCanonicalNodes: true }); publish();
}
async function moveGroup(nodeId = 'operator') {
  await settled();
  const before = structuredClone(api.getSceneElementsIncludingDeleted());
  const moved = before.map(item => item.customData?.locusMap?.kind === 'node' && item.customData.locusMap.semanticId === nodeId
    ? newElementWith(item, { x: item.x + 20, y: item.y + 18 }) : item);
  api.updateScene({ elements: moved, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
  await frame(); await frame();
  assert(inspectSemanticDrift(model, api.getSceneElements()).valid, 'Native API group move changed semantics.');
  await saveBundle({ model, scene: latestScene });
  results.push({ route: 'native API grouped movement + callback/save', coherent: true, trustedUserGesture: false });
  publish(); return before;
}
async function exportArtifacts() {
  await settled();
  const input = { model, scene: latestScene }, native = await exportSceneBlob(input);
  const nativeJson = JSON.parse(await native.text());
  assert(inspectSemanticDrift(model, nativeJson).valid, 'Native serialization lost original semantic channels.');
  const restored = restore(structuredClone(nativeJson), null, null, { repairBindings: true, refreshDimensions: true });
  const standaloneDrift = inspectSemanticDrift(model, restored.elements);
  const tab = nativeJson.elements.find(item => isGuideElement(model, item) && item.id.endsWith(':icon-tab') && item.type === 'line');
  const sampleId = tab?.id.replace(/:icon-tab$/u, ':sample');
  const geometry = item => item && Object.fromEntries(['id', 'type', 'x', 'y', 'width', 'height', 'angle', 'points', 'groupIds', 'customData'].filter(key => key in item).map(key => [key, item[key]]));
  restoreProbe = { nativeVersion: nativeJson.version, validation: standaloneDrift,
    before: [tab, nativeJson.elements.find(item => item.id === sampleId)].map(geometry),
    after: [tab?.id, sampleId].map(id => geometry(restored.elements.find(item => item.id === id))) };
  publish();
  const changedChannels = restored.elements.filter(item => item.type === 'text' &&
    ['text', 'originalText'].some(key => item[key] !== nativeJson.elements.find(source => source.id === item.id)?.[key])).map(item => item.id);
  assert(standaloneDrift.valid || changedChannels.length > 0 && standaloneDrift.diagnostics.every(item => item.code === 'LABEL_CHANGED'),
    `Standalone restore failed beyond disclosed text channels: ${JSON.stringify(standaloneDrift.diagnostics)}`);
  exports.push({ format: 'excalidraw', blob: native, bytes: native.size, standaloneRestoreCoherent: standaloneDrift.valid });
  for (const format of ['svg', 'png']) {
    const blob = await exportImageBlob(input, { format }), url = URL.createObjectURL(blob), image = new Image();
    image.alt = `Official selected B ${format.toUpperCase()} export`; image.src = url; await image.decode();
    assert(image.naturalWidth > 0 && image.naturalHeight > 0, `${format} did not decode.`);
    exports.push({ format, blob, url, bytes: blob.size, dimensions: { width: image.naturalWidth, height: image.naturalHeight } });
    document.querySelector('#exports').append(image);
  }
  for (const entry of exports.slice(-3)) {
    const link = document.createElement('a'); link.href = entry.url ?? URL.createObjectURL(entry.blob);
    link.download = `lm46-integrated-b.${entry.format}`; link.textContent = entry.format; document.querySelector('#exports').append(link);
  }
  results.push({ route: 'official native serialization + SVG/PNG decode', semanticNativeJson: true,
    standaloneRestoreCoherent: standaloneDrift.valid, standaloneRestoreValidation: standaloneDrift, changedChannels,
    editableNativePrimitives: nativeJson.elements.every(item => item.type !== 'image'), visualInspectionPending: true });
  publish(); return exports;
}
const run = action => async () => {
  if (busy) return;
  busy = true; error = undefined; publish();
  try { await action(); } catch (failure) { error = failure; output.hidden = false; }
  finally { busy = false; publish(); }
};
document.querySelector('#reopen').onclick = run(saveReopen);
document.querySelector('#picker').onclick = run(checkPicker);
document.querySelector('#move').onclick = run(async () => {
  beforeMove = await moveGroup(); document.querySelector('#restore-group').disabled = false;
});
document.querySelector('#restore-group').onclick = run(async () => {
  assert(beforeMove, 'No API group move to restore.');
  api.updateScene({ elements: beforeMove, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
  await frame(); await frame(); await saveBundle({ model, scene: latestScene });
  results.push({ route: 'native API restore + callback/save', coherent: true, trustedUserGesture: false });
});
document.querySelector('#export').onclick = run(exportArtifacts);
document.querySelector('#diagnostics').onclick = () => { output.hidden = !output.hidden; publish(); };
try {
  await document.fonts.ready;
  model = personFixture();
  model.layout.positions.artifact.y = 380; model.layout.positions.external.y = 380;
  inputScene = await createScene(model); render(); await settled();
  const requested = new URLSearchParams(location.search).get('theme') ?? 'light';
  assert(['light', 'dark'].includes(requested), 'Theme must be light or dark.');
  if (api.getAppState().theme !== requested) {
    document.querySelector('[aria-label="Dark theme"]').click();
    await until(() => api.getAppState().theme === requested, 'Product theme toggle did not apply.');
  }
  await settled();
  for (const id of ['reopen', 'picker', 'move', 'export']) document.querySelector(`#${id}`).disabled = false;
  window.lm46IntegratedRuntime = { get api() { return api; }, get model() { return model; }, get scene() { return latestScene; },
    saveReopen, checkPicker, moveGroup, exportArtifacts, publish, exports };
  new ResizeObserver(() => requestAnimationFrame(publish)).observe(document.querySelector('#root'));
  document.querySelector('#root').addEventListener('click', () => requestAnimationFrame(publish));
  await frame(); publish();
} catch (failure) {
  error = failure; output.hidden = false;
  window.lm46IntegratedProof = { ready: false, error: failure.message, diagnostics: failure.diagnostics ?? [] };
  output.textContent = JSON.stringify(window.lm46IntegratedProof, null, 2);
}
