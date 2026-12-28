import React from 'react';
import { createRoot } from 'react-dom/client';
import { CaptureUpdateAction, getCommonBounds, sceneCoordsToViewportCoords, viewportCoordsToSceneCoords } from '@excalidraw/excalidraw';
import { createScene, inspectSemanticDrift, inspectSavedSemanticScene, resolveSavedSemanticSelection, isGuideElement, isGuideKeyElement } from '../../src/adapter/index.js';
import { parseAndValidate } from '../../src/contract/index.js';
import { DiagramViewer } from '../../src/viewer/DiagramViewer.jsx';
import { createSketchSession } from '../../src/viewer/SketchCanvas.jsx';
import { fitZoomForBounds, sceneBounds } from '../../src/viewer/camera.js';
import { saveBundle, loadBundle } from '../../src/bundle/index.js';
import { exportSceneBlob } from '../../src/bundle/browser.js';

// Exercise the actual official editor. Camera state is observed through its
// public API; no renderer, camera, or persistence implementation is mocked.
const root = createRoot(document.querySelector('#root')), output = document.querySelector('#result');
const results = [], callbacks = [];
let api;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const assert = (value, message) => { if (!value) throw new Error(message); };
async function until(predicate, message, timeout = 8000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) { if (predicate()) return; await sleep(25); }
  throw new Error(message);
}
const button = label => document.querySelector(`.lm-camera [aria-label="${label}"]`);
const action = label => [...document.querySelectorAll('.lm-camera button')].find(item => item.textContent === label);
const camera = () => { const state = api.getAppState(); return { zoom: state.zoom.value, scrollX: state.scrollX, scrollY: state.scrollY }; };
const centre = () => {
  const state = api.getAppState();
  return viewportCoordsToSceneCoords({ clientX: state.width / 2 + state.offsetLeft, clientY: state.height / 2 + state.offsetTop }, state);
};
async function synchronized() {
  await until(() => document.querySelector('.lm-camera output').textContent === `${Math.round(api.getAppState().zoom.value * 100)}%`, 'Zoom output did not synchronize with official camera');
}

try {
  if (document.hidden) await new Promise(resolve => { const visible = () => { if (!document.hidden) { document.removeEventListener('visibilitychange', visible); resolve(); } }; document.addEventListener('visibilitychange', visible); });
  await document.fonts.ready;
  const input = await (await fetch('/tests/fixtures/contract/semantic.json')).json();
  const model = parseAndValidate(input), scene = await createScene(model), original = JSON.stringify(scene);
  root.render(<DiagramViewer model={model} scene={scene} onReady={value => { api = value; }} onSceneChange={value => callbacks.push(value)} />);
  await until(() => api && !button('Zoom in')?.disabled, 'Viewer did not install');
  await sleep(150); await synchronized();
  const minimap = document.querySelector('.lm-minimap-surface');
  await until(() => minimap?.querySelector('canvas') && minimap.querySelector('.lm-minimap-viewport'), 'Minimap did not render the installed scene');
  const graph = () => api.getSceneElements().filter(element => !isGuideElement(model, element));
  const fullZoom = fitZoomForBounds(sceneBounds(graph()), api.getAppState());
  const initialCamera = camera(), originalCallbacks = callbacks.length;
  assert(Math.abs(initialCamera.zoom - (fullZoom - .06)) < .00001, 'Initial graph did not leave six zoom points');
  const raster = minimap.querySelector('canvas'), beforeOutline = minimap.querySelector('.lm-minimap-viewport').style.cssText;
  minimap.focus();
  minimap.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
  await until(() => camera().scrollY < initialCamera.scrollY && minimap.querySelector('.lm-minimap-viewport').style.cssText !== beforeOutline,
    'Minimap keyboard navigation did not pan and synchronize the outline');
  assert(camera().zoom === initialCamera.zoom && callbacks.length === originalCallbacks, 'Minimap changed zoom or the saved scene');
  assert(minimap.querySelector('canvas') === raster, 'Camera navigation rebuilt the thumbnail');
  action('Fit').click(); await synchronized();
  await sleep(50);
  const relativeWidth = () => raster.getBoundingClientRect().width / minimap.querySelector('.lm-minimap-viewport').getBoundingClientRect().width;
  const fittedRatio = relativeWidth();
  assert(Math.abs(camera().zoom - (fullZoom - .05)) < .00001, 'Fit did not leave one zoom step');
  button('Zoom in').click();
  await until(() => Math.abs(camera().zoom - fullZoom) < .00001, 'One plus did not restore full fit');
  action('Fit').click();
  await until(() => Math.abs(relativeWidth() - fittedRatio) < .001, 'Repeated Fit changed the framing');
  for (let step = 0; step < 2; step++) {
    const previous = relativeWidth();
    button('Zoom out').click();
    await until(() => relativeWidth() < previous - 0.001, 'The minimap did not zoom out beyond Fit');
  }
  action('Fit').click();
  await until(() => Math.abs(relativeWidth() - fittedRatio) < 0.001, 'Fit did not restore the minimap scale');
  assert(minimap.querySelector('canvas') === raster && callbacks.length === originalCallbacks, 'Zoom rebuilt the raster or changed the scene');
  results.push({ minimapPan: true, minimapOutline: true, minimapBelowFit: true, minimapPreservesZoomAndScene: true });
  const legendToggle = () => document.querySelector('.lm-legend-toggle');
  const stage = document.querySelector('.lm-viewer-stage');
  assert(legendToggle() && legendToggle().getAttribute('aria-expanded') === 'false', 'Legend toggle is not closed by default');
  assert(!document.querySelector('.lm-diagram-guide-popover') && !document.querySelector('details.lm-diagram-guide'), 'Standalone guide or open popover appeared by default');
  const stageHeightBeforeLegend = stage.getBoundingClientRect().height;
  assert(stageHeightBeforeLegend >= window.innerHeight * 0.6, 'Canvas is less than 60% of viewport height');
  assert(!scene.elements.some(element => isGuideElement(model, element)), 'Fresh scene duplicates the HTML guide on the canvas');
  const cameraBeforeLegend = camera(), callbacksBeforeLegend = callbacks.length;
  legendToggle().click();
  await until(() => document.querySelector('.lm-diagram-guide-popover'), 'Legend popover did not open');
  const popover = document.querySelector('.lm-diagram-guide-popover');
  const controlsRect = document.querySelector('.lm-map-controls').getBoundingClientRect();
  assert(popover.getBoundingClientRect().bottom <= controlsRect.top + 1, 'Legend popover did not open above camera controls');
  assert(popover.textContent.includes(model.title) && popover.querySelector('.lm-diagram-key'), 'Reading context is missing in the legend popover');
  const roleRows = [...popover.querySelectorAll('.lm-diagram-role')];
  assert(roleRows.length >= 2 && roleRows[1].getBoundingClientRect().top >= roleRows[0].getBoundingClientRect().bottom - 1, 'Legend rows are not stacked vertically');
  assert(JSON.stringify(camera()) === JSON.stringify(cameraBeforeLegend), 'Opening legend changed camera');
  assert(stage.getBoundingClientRect().height === stageHeightBeforeLegend, 'Opening legend changed stage height');
  assert(callbacks.length === callbacksBeforeLegend, 'Opening legend emitted scene change');
  // Escape closes popover and returns focus to the toggle button.
  popover.querySelector('.lm-diagram-guide-close').focus();
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  await until(() => !document.querySelector('.lm-diagram-guide-popover'), 'Escape did not close legend popover');
  assert(document.activeElement === legendToggle(), 'Escape did not return focus to legend toggle');
  // Toggle stays usable when the minimap is collapsed.
  document.querySelector('.lm-minimap-toggle').click();
  await until(() => document.querySelector('.lm-minimap-toggle').getAttribute('aria-expanded') === 'false', 'Minimap did not collapse');
  legendToggle().click();
  await until(() => document.querySelector('.lm-diagram-guide-popover'), 'Legend popover did not open with collapsed minimap');
  legendToggle().click();
  await until(() => !document.querySelector('.lm-diagram-guide-popover'), 'Legend toggle did not close popover');
  document.querySelector('.lm-minimap-toggle').click();
  await until(() => document.querySelector('.lm-minimap-toggle').getAttribute('aria-expanded') === 'true', 'Minimap did not re-expand');
  const callbackCount = callbacks.length, initialElements = JSON.stringify(api.getSceneElements());
  const firstCentre = centre(), firstZoom = camera().zoom;
  button('Zoom in').click(); await until(() => camera().zoom > firstZoom, 'Zoom in did not enlarge canvas'); await synchronized();
  assert(Math.abs(centre().x - firstCentre.x) < 1e-6 && Math.abs(centre().y - firstCentre.y) < 1e-6, 'Zoom in moved viewport centre');
  button('Zoom out').click(); await until(() => Math.abs(camera().zoom - firstZoom) < 1e-6, 'Zoom out did not recover scale'); await synchronized();
  results.push({ legendPopoverAboveControls: true, verticalLegendRows: true, escapeClosesAndRestoresFocus: true, collapsedMinimapLegendAvailable: true, stageHeight: stage.getBoundingClientRect().height, viewportHeight: window.innerHeight, noDuplicateCanvasGuide: true, centreAnchoredSteps: true });

  const canvas = document.querySelector('.lm-editor canvas.interactive') || [...document.querySelectorAll('.lm-editor canvas')].at(-1);
  const rect = canvas.getBoundingClientRect(), beforeWheel = camera().zoom;
  for (let i = 0; i < 3; i++) {
    canvas.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY: -120, clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 }));
  }
  await until(() => camera().zoom > beforeWheel * 1.1 && api.getAppState().shouldCacheIgnoreZoom === true, 'Coalesced ctrl-wheel did not zoom with element cache reuse'); await synchronized();
  await until(() => api.getAppState().shouldCacheIgnoreZoom === false, 'Wheel zoom did not restore crisp rendering after settling');
  assert(callbacks.length === callbackCount, 'Ctrl-wheel burst emitted persistent scene');
  const body = graph().find(element => element.type === 'text' && element.customData?.locusMap?.role === 'responsibility');
  assert(body, 'The camera fixture needs a card description');
  const atReadingSize = () => Math.abs(body.fontSize * camera().zoom - 13) < 1e-5;
  // Queued wheel input must not override immediately following Fit, Readable, or step commands.
  canvas.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY: -120, clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 }));
  action('Fit').click();
  await sleep(60);
  await synchronized();
  assert(Math.abs(camera().zoom - (fullZoom - .05)) < .00001, 'Queued wheel event overrode subsequent Fit command');
  canvas.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY: 120, clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 }));
  action('Readable').click();
  await sleep(60);
  await synchronized();
  assert(atReadingSize(), 'Queued wheel event overrode subsequent Readable command');
  const beforeStep = camera().zoom;
  canvas.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY: 120, clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 }));
  button('Zoom in').click();
  await sleep(60);
  await synchronized();
  assert(Math.abs(camera().zoom - (beforeStep + .05)) < .00001, 'Queued wheel event overrode subsequent step zoom');

  // Sketch capture/save must never drop unversioned text edits or same-length SVG file replacements.
  const svg = color => 'data:image/svg+xml;base64,' + btoa(`<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><!--${'x'.repeat(120)}--><rect fill="${color}" width="4" height="4"/></svg>`);
  const svgA = svg('#112233'), svgB = svg('#445566');
  assert(svgA.length === svgB.length && svgA.length > 200, 'Expected long same-length SVG fixtures');
  const savedWrites = [];
  const sketchClient = {
    id: 'test-sketch',
    canWrite: true,
    sketch: () => ({
      async save({ text }) {
        savedWrites.push(text);
        return { map: 'probe/probe.excalidraw', revision: `rev-${savedWrites.length}` };
      },
    }),
  };
  const sketchElements = [
    { id: 't1', type: 'text', x: 0, y: 0, width: 80, height: 20, angle: 0, strokeColor: '#1e1e1e', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 1, strokeStyle: 'solid', roughness: 0, opacity: 100, groupIds: [], frameId: null, index: 'a0', roundness: null, seed: 1, version: 1, versionNonce: 10, isDeleted: false, boundElements: null, updated: 1000, link: null, locked: false, text: 'Initial', originalText: 'Initial', fontSize: 16, fontFamily: 1, textAlign: 'left', verticalAlign: 'top', containerId: null, autoResize: true, lineHeight: 1.25 },
    { id: 'img1', type: 'image', x: 100, y: 0, width: 40, height: 40, angle: 0, strokeColor: 'transparent', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 1, strokeStyle: 'solid', roughness: 0, opacity: 100, groupIds: [], frameId: null, index: 'a1', roundness: null, seed: 2, version: 1, versionNonce: 11, isDeleted: false, boundElements: null, updated: 1000, link: null, locked: false, status: 'saved', fileId: 'f1', scale: [1, 1], crop: null },
  ];
  const sketchFiles = { f1: { id: 'f1', mimeType: 'image/svg+xml', dataURL: svgA, created: 1000, lastRetrieved: 1000 } };
  const sketchAppState = { viewBackgroundColor: '#ffffff', gridSize: null, gridStep: 5, gridModeEnabled: false, zoom: { value: 1 }, scrollX: 0, scrollY: 0 };
  const sketchSession = await createSketchSession({
    saved: { map: 'probe/probe.excalidraw', revision: 'rev-0', bundle: { type: 'excalidraw', version: 2, elements: structuredClone(sketchElements), appState: { ...sketchAppState }, files: structuredClone(sketchFiles) } },
    client: sketchClient,
    folder: 'probe',
    onCreate: () => {},
  });
  assert(sketchSession.capture(sketchElements, sketchAppState, sketchFiles, false, () => {}, { passive: true }), 'Initial passive sketch capture failed');
  assert(!sketchSession.snapshot().dirty, 'Initial sketch snapshot should be clean');
  // Camera-only passive capture stays clean.
  assert(sketchSession.capture(sketchElements, { ...sketchAppState, zoom: { value: 0.5 }, scrollX: -40 }, sketchFiles, false, () => {}, { passive: true }), 'Camera-only passive capture failed');
  assert(!sketchSession.snapshot().dirty, 'Camera-only update should not mark sketch dirty');
  // Unversioned in-place text edit captured explicitly before save must mark dirty and persist.
  sketchElements[0].text = 'Unversioned edit';
  sketchElements[0].originalText = 'Unversioned edit';
  assert(sketchSession.capture(sketchElements, sketchAppState, sketchFiles, false, () => {}), 'Explicit capture after unversioned text edit failed');
  assert(sketchSession.snapshot().dirty, 'Unversioned text edit did not mark sketch dirty');
  await sketchSession.save();
  assert(savedWrites.length === 1 && savedWrites[0].includes('Unversioned edit'), 'Save lost unversioned text edit');
  assert(!sketchSession.snapshot().dirty, 'Sketch stayed dirty after save');
  // Same-length SVG content replacement (even on passive capture) must mark dirty and persist.
  sketchFiles.f1.dataURL = svgB;
  assert(sketchSession.capture(sketchElements, sketchAppState, sketchFiles, false, () => {}, { passive: true }), 'Passive capture after same-length SVG replacement failed');
  assert(sketchSession.snapshot().dirty, 'Same-length SVG replacement did not mark sketch dirty');
  await sketchSession.save();
  assert(savedWrites.length === 2 && savedWrites[1].includes(svgB), 'Save lost same-length SVG replacement');
  // Safari's trackpad pinch route is a document gesture event. Synthetic touch
  // pointers cannot establish native setPointerCapture ownership in a browser.
  const pinch = (type, scale) => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'scale', { value: scale });
    document.dispatchEvent(event);
  };
  const beforePinch = camera().zoom;
  pinch('gesturestart', 1); pinch('gesturechange', 1.5);
  await until(() => camera().zoom !== beforePinch, 'Native Safari trackpad gesture did not change scale'); await synchronized();
  pinch('gestureend', 1.5); await sleep(30);
  // Public camera updates also model changes from native gestures/actions.
  api.updateScene({ appState: { zoom: { value: 1.2345 } }, captureUpdate: CaptureUpdateAction.NEVER });
  await until(() => camera().zoom === 1.2345, 'Fractional public camera update did not settle');
  await synchronized();
  assert(document.querySelector('.lm-camera output').textContent === '123%', 'Fractional native zoom lost displayed value');
  for (const [value, disabledLabel] of [[0.1, 'Zoom out'], [30, 'Zoom in']]) {
    api.updateScene({ appState: { zoom: { value } }, captureUpdate: CaptureUpdateAction.NEVER });
    await until(() => camera().zoom === value, 'Public bound update did not settle');
    await synchronized(); await until(() => button(disabledLabel).disabled, `${disabledLabel}: bound did not disable action`);
    button(disabledLabel).click(); await sleep(30); assert(camera().zoom === value, 'Disabled bound changed camera');
  }
  action('Fit').click(); await until(() => camera().zoom < 30, 'Fit did not recover from maximum zoom'); await synchronized(); await sleep(30);
  const state = api.getAppState(), bounds = getCommonBounds(graph());
  const tl = sceneCoordsToViewportCoords({ sceneX: bounds[0], sceneY: bounds[1] }, state), br = sceneCoordsToViewportCoords({ sceneX: bounds[2], sceneY: bounds[3] }, state);
  assert(tl.x >= state.offsetLeft && tl.y >= state.offsetTop && br.x <= state.offsetLeft + state.width && br.y <= state.offsetTop + state.height, 'Fit cropped graph elements');
  action('Readable').click();
  await until(atReadingSize, 'Readable did not match the 13px Contents text');
  await synchronized();
  const reading = camera();
  action('Readable').click();
  await sleep(30);
  assert(JSON.stringify(camera()) === JSON.stringify(reading), 'Repeated Readable changed the camera');
  assert(JSON.stringify(api.getSceneElements()) === initialElements && JSON.stringify(scene) === original, 'Camera changed scene elements/input');
  assert(callbacks.length === callbackCount, 'Camera-only action emitted persistent scene');
  results.push({ nativeWheelSync: true, nativeTrackpadGestureSync: true, nativeFractionalSync: true, boundsGuarded: true, fitContainsGraph: true, readableBody: true, cameraSessionOnly: true });

  const beforeCard = camera(), select = document.querySelector('[aria-label="Inspect a diagram item"]');
  select.value = `node:${model.nodes[0].id}`; select.dispatchEvent(new Event('change', { bubbles: true }));
  await until(() => document.querySelector('.lm-inspector'), 'Card did not open');
  document.querySelector('[aria-label="Close details"]').click();
  await until(() => !document.querySelector('.lm-inspector'), 'Card did not close');
  assert(JSON.stringify(camera()) === JSON.stringify(beforeCard), 'Closing card changed camera');
  legendToggle().click();
  await until(() => document.querySelector('.lm-diagram-guide-popover .lm-diagram-key'), 'Legend popover lost model-backed key');
  legendToggle().click();
  await until(() => !document.querySelector('.lm-diagram-guide-popover'), 'Legend popover did not dismiss');
  const loaded = await loadBundle(await saveBundle({ model, scene }));
  assert(inspectSemanticDrift(model, loaded.scene).valid, 'Legend popover introduced drift');
  const exportedGuides = JSON.parse(await (await exportSceneBlob(loaded)).text()).elements.filter(element => isGuideElement(model, element));
  assert(exportedGuides.length === 0, 'Bundle/export reintroduced the duplicate native guide');
  results.push({ cardClosePreservesCamera: true, expandedGuideReachable: true, guideFreeBundleExport: true });
  for (const name of ['e2','pre-e2']) {
    const retained=await (await fetch(`/tests/fixtures/native-v4/${name}.json`)).json();
    const reopened=await loadBundle(await saveBundle(retained));
    api=null;
    let emitted = null;
    root.render(<DiagramViewer key={name} initialFraming="readable" model={reopened.model} scene={reopened.scene} onReady={value=>{api=value;}} onSceneChange={value=>{emitted=value;}} />);
    await until(()=>api && emitted && !button('Zoom in')?.disabled, `Retained ${name} viewer did not install`);
    const description = api.getSceneElements().find(element => element.customData?.locusMap?.role === 'responsibility');
    await until(() => Math.abs(description.fontSize * camera().zoom - 13) < 1e-5, `Initial Readable scale did not apply to ${name}`);
    assert(!api.getSceneElements().some(e => isGuideKeyElement(reopened.model, e)), `Retained ${name} still painted native guide key on canvas`);
    assert(inspectSemanticDrift(reopened.model, emitted).valid, `Retained ${name} drifted in official editor`);
    assert(emitted.elements.some(e => isGuideKeyElement(reopened.model, e)), `Retained ${name} lost hidden native guide key in emitted scene`);
    assert(api.getSceneElements().filter(e=>e.customData?.locusMap?.role==='shape').every(e=>e.customData.locusMapPresentation===(name==='e2'?'e2':undefined)), `Retained ${name} silently migrated`);
    results.push({retainedScene:name,saveReopenOfficialInstall:true,templatePreserved:true,nativeKeySuppressedOnCanvas:true});
  }
  // CQ-F-001 / PR-002: one installed consumer, no key reset between attempts.
  const contextModel = question => parseAndValidate({ schemaVersion: 2, id: 'context-view', title: 'Context view', description: question, presentationProfile: 'archimate-application-v1',
    nodes: [{ id: 'app', label: 'Application', body: 'Synthetic application', kind: 'component', status: 'current', evidence: [], technical: { presentation: 'explained-v4', type: 'Component', responsibility: 'Serves synthetic requests' }, notation: { type: 'application-component' } }],
    edges: [], assets: {}, evidence: {}, layout: { family: 'semantic', positions: { app: { x: 0, y: 0 } } } });
  const oldModel = contextModel('Old question'), nextModel = contextModel('New question');
  const oldScene = await createScene(oldModel, { sourceDescription: 'Old source context' });
  const nextScene = await createScene(nextModel, { sourceDescription: 'New source context' });
  const installContext = (model, scene, sourceDescription) => {
    root.render(<DiagramViewer key="context-lifecycle" model={model} scene={scene} sourceDescription={sourceDescription}
      inspectScene={(value, candidate) => inspectSavedSemanticScene(value, candidate, { sourceDescription })}
      resolveSelection={(value, candidate, ids) => resolveSavedSemanticSelection(value, candidate, ids, { sourceDescription })}
      onReady={value => { api = value; }} />);
  };
  api = null;
  installContext(oldModel, oldScene, 'Old source context');
  await until(() => api && !button('Zoom in')?.disabled, 'Old context did not install');
  const singleBody = api.getSceneElements().find(element => element.customData?.locusMap?.role === 'responsibility');
  assert(singleBody && singleBody.fontSize * camera().zoom > 13, 'The single card must start above the reading size');
  action('Readable').click();
  await until(() => Math.abs(singleBody.fontSize * camera().zoom - 13) < 1e-5, 'Readable enlarged a single card to fill spare space');
  await synchronized();
  legendToggle().click();
  await until(() => document.querySelector('.lm-diagram-scope'), 'Initial HTML context did not open');
  const scopeText = () => document.querySelector('.lm-diagram-scope')?.textContent;
  const nativeScope = () => api.getSceneElements().find(e => e.id.endsWith(':scope'))?.originalText;
  assert(scopeText() === 'Old question\nOld source context', 'Initial HTML context missing');
  assert(nativeScope() === 'Old question\nOld source context', 'Initial native context missing');
  assert(!api.getSceneElements().some(e => isGuideKeyElement(oldModel, e)), 'ArchiMate native key still painted on interactive canvas');
  const oldElements = JSON.stringify(api.getSceneElements());
  const invalidScene = structuredClone(nextScene);
  const invalidScope = invalidScene.elements.find(e => e.id.endsWith(':scope'));
  invalidScope.text = invalidScope.originalText = 'Tampered incoming context';
  installContext(nextModel, invalidScene, 'New source context');
  await until(() => document.querySelector('[role="alert"]'), 'Invalid replacement did not report refusal');
  assert(scopeText() === 'Old question\nOld source context', 'Incoming context leaked into retained HTML');
  assert(nativeScope() === 'Old question\nOld source context', 'Incoming context leaked into retained native scene');
  assert(JSON.stringify(api.getSceneElements()) === oldElements, 'Refused replacement changed old scene');
  assert(!document.querySelector('.lm-diagram-guide').textContent.includes('New source context'), 'Refused context became visible');
  installContext(nextModel, nextScene, 'New source context');
  await until(() => nativeScope() === 'New question\nNew source context' && !button('Zoom in')?.disabled, 'Successful replacement did not install scene and context together');
  assert(!document.querySelector('.lm-diagram-guide-popover'), 'Switching diagram did not close open legend popover');
  legendToggle().click();
  await until(() => scopeText() === 'New question\nNew source context', 'New HTML context did not appear after reopening legend');
  assert(!document.querySelector('.lm-diagram-guide').textContent.includes('Old source context'), 'Old context survived successful installation');
  results.push({ installedContextLifecycle: true, refusedReplacementRetainsSceneAndBothTexts: true, successfulReplacementChangesBothTexts: true });
  output.textContent = JSON.stringify({ ok: true, results }, null, 2);
} catch (error) {
  output.textContent = JSON.stringify({ ok: false, error: error.stack, results }, null, 2);
}

// Opt-in loopback receipt for native-browser verification; never product data.
if (new URLSearchParams(location.search).has('receipt')) fetch('http://127.0.0.1:4190/camera', { method:'POST', headers:{'Content-Type':'application/json'}, body:output.textContent }).catch(() => {});
