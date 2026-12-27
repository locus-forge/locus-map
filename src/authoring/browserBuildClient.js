import { hydrateScene } from '../bundle/catalogFiles.js';
import { rasterDimensions } from '@locus-forge/locus-draw/scene';
import { loadSceneFonts } from '@locus-forge/locus-draw/scene/browser';
import { createScene, inspectSavedSemanticScene } from '../adapter/index.js';
import { normalizeSavedAuthoredText } from '../adapter/semanticAdmission.js';
import { applyEditorBindings, createPortableBindingMapper } from '../adapter/nativeArrowBindings.js';
import { projectedModel } from '../chain/projection.js';
import { loadChainBundle, saveChainBundle } from '../bundle/chain.js';
import { sanitizeChainScene } from '../bundle/scene.js';
import { exportToBlob, exportToCanvas, getCommonBounds, restore } from '@excalidraw/excalidraw';
import { createStaticDeliveryScene, STATIC_EXPORT } from '../adapter/staticDelivery.js';
import { captionFrame, selectDeliveryScene, staticExportGeometry } from './staticExport.js';
import { buildCaption } from '../contract/provenance.js';
import { fitZoomForBounds } from '../viewer/fit.js';
import { textExceedsSlot } from './diagramText.js';
import { settledViewport } from './viewportSettle.js';

const output = document.querySelector('#result');

async function base64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 32768) binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
  return btoa(binary);
}

function encodeResult(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 32768) binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
  return btoa(binary);
}

function stripUndefinedElementFields(elements) {
  return elements.map(element => {
    if (!element || typeof element !== 'object') return element;
    const cleaned = {};
    for (const [key, value] of Object.entries(element)) {
      if (value !== undefined) cleaned[key] = value;
    }
    return cleaned;
  });
}

async function restoredScene(projection, scene, viewId, sourceDescription) {
  await loadSceneFonts(scene.elements);
  const input = structuredClone(await hydrateScene(scene));
  applyEditorBindings(input.elements);
  const restored = restore(input, null, null, { repairBindings: true, refreshDimensions: true });
  const toPortable = createPortableBindingMapper(scene.elements);
  const reopened = sanitizeChainScene({
    ...scene,
    elements: toPortable(stripUndefinedElementFields(restored.elements)),
    appState: restored.appState,
    files: restored.files,
  }, projection);
  const admission = inspectSavedSemanticScene(projection, reopened, { baselineScene: scene, sourceDescription });
  if (!admission.valid) throw Object.assign(new Error(`Official restore changed ${viewId}.`), { diagnostics: admission.diagnostics });
  return reopened;
}

const fontNames = new Map([
  [1, 'Virgil'], [2, 'Helvetica'], [3, 'Cascadia'], [5, 'Excalifont'],
  [6, 'Nunito'], [7, 'Lilita One'], [8, 'Comic Shanns'], [9, 'Liberation Sans'],
]);

function measurementRole(element) {
  const mapping = element.customData?.locusMap;
  if (mapping?.kind === 'node') {
    if (['name', 'label'].includes(mapping.role)) return 'name';
    if (['responsibility', 'outcome', 'body', 'description'].includes(mapping.role)) return 'body';
    if (['technology', 'type'].includes(mapping.role)) return 'technology';
    if (['tag', 'tag-text'].includes(mapping.role)) return 'tag';
  }
  if (mapping?.kind === 'edge' && mapping.role === 'label') return 'relation';
  if (mapping?.kind === 'page') {
    if (mapping.role === 'title') return 'title';
    if (mapping.role === 'footer') return 'footer';
    if (mapping.role?.startsWith('legend')) return 'legend';
    if (['question', 'eyebrow', 'note', 'area-note', 'area-title', 'area-subtitle'].includes(mapping.role)) return 'note';
  }
  return null;
}

function measureDiagramText(elements, fitZoom, textSlots) {
  if (textSlots === null) {
    let fontsAvailable = true;
    for (const element of elements) {
      if (element.type !== 'text' || element.isDeleted || !Number.isFinite(element.fontSize) || element.fontSize <= 0 || typeof element.text !== 'string' || !element.text.length) continue;
      if (element.fontFamily === 2) continue; // System Helvetica is not registered in document.fonts.
      const family = fontNames.get(element.fontFamily);
      if (!family || !document.fonts.check(`${element.fontSize}px "${family}"`, element.text)) {
        fontsAvailable = false;
      }
    }
    return { fontsAvailable, text: {}, overflows: [] };
  }
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  const byRole = new Map(), overflows = [], slots = new Map((textSlots ?? []).map(slot => [slot.id, slot]));
  let fontsAvailable = Boolean(context);
  for (const element of elements) {
    const role = element.type === 'text' && !element.isDeleted ? measurementRole(element) : null;
    if (!role || !Number.isFinite(element.fontSize) || element.fontSize <= 0 || typeof element.text !== 'string' || !element.text.length) continue;
    const family = fontNames.get(element.fontFamily);
    if (!family || !context) { fontsAvailable = false; continue; }
    const font = `${element.fontSize}px "${family}"`;
    if (!document.fonts.check(font, element.text)) fontsAvailable = false;
    context.font = font;
    const lines = element.text.replace(/\r\n?/gu, '\n').split('\n');
    const lineMetrics = lines.map(line => context.measureText(line));
    const measuredWidth = Math.max(0, ...lineMetrics.map(metric => metric.width));
    const measuredLineHeight = Math.max(0, ...lineMetrics.map(metric =>
      (metric.actualBoundingBoxAscent ?? 0) + (metric.actualBoundingBoxDescent ?? 0)));
    const lineHeight = Number.isFinite(element.lineHeight) && element.lineHeight > 0 ? element.lineHeight : 1.25;
    const measuredHeight = lines.length > 1
      ? (lines.length - 1) * element.fontSize * lineHeight + measuredLineHeight
      : measuredLineHeight;
    const nodeRole = element.customData?.locusMap?.kind === 'node';
    const slot = nodeRole ? slots.get(element.id) : { width: element.width, height: element.height, maxLines: lines.length };
    const allocatedWidth = Number.isFinite(slot?.width) ? slot.width : 0;
    const allocatedHeight = Number.isFinite(slot?.height) ? slot.height : 0;
    if (!slot || ![allocatedWidth, allocatedHeight, slot.maxLines].every(Number.isFinite)) fontsAvailable = false;
    if (textExceedsSlot({ width: measuredWidth, height: measuredHeight, lines: lines.length }, slot)) overflows.push({
      id: element.id, role,
      measuredWidth: Number(measuredWidth.toFixed(3)), measuredHeight: Number(measuredHeight.toFixed(3)),
      allocatedWidth: Number(allocatedWidth.toFixed(3)), allocatedHeight: Number(allocatedHeight.toFixed(3)),
    });
    const row = byRole.get(role) ?? { count: 0, minSceneUnits: Infinity, minRenderedPx: Infinity };
    row.count += 1;
    row.minSceneUnits = Math.min(row.minSceneUnits, element.fontSize);
    row.minRenderedPx = Math.min(row.minRenderedPx, element.fontSize * fitZoom);
    byRole.set(role, row);
  }
  return {
    fontsAvailable,
    text: Object.fromEntries([...byRole].map(([role, row]) => [role, {
      count: row.count,
      minSceneUnits: Number(row.minSceneUnits.toFixed(3)),
      minRenderedPx: Number(row.minRenderedPx.toFixed(3)),
    }])),
    overflows,
  };
}

function pngBlob(canvas) {
  return new Promise((resolve, reject) => canvas.toBlob(value =>
    value ? resolve(value) : reject(new Error('PNG encoding failed.')), 'image/png'));
}

// Only the delivery frame carries the caption. It is never a selectable element in the graph.
function paintCaption(canvas, caption, footerHeight, fontSize) {
  const context = canvas.getContext('2d');
  const top = canvas.height - footerHeight, available = canvas.width - 24;
  context.fillStyle = '#f5f7fa';
  context.fillRect(0, top, canvas.width, footerHeight);
  context.fillStyle = '#46566b';
  context.textAlign = 'right';
  context.textBaseline = 'middle';
  context.font = `500 ${fontSize}px Arial, sans-serif`;
  const lines = context.measureText(caption).width > available && footerHeight > 2 * fontSize
    ? caption.split(' · ') : [caption];
  lines.forEach((line, i) => context.fillText(line, canvas.width - 12, top + (i + 0.5) * footerHeight / lines.length, available));
}

async function unframedPng(options, caption) {
  if (!caption) return exportToBlob(options);
  const raster = await exportToCanvas(options);
  const { widthPx, heightPx, footerHeight, fontSize } = captionFrame(raster.width, raster.height);
  rasterDimensions(widthPx, heightPx);
  const page = document.createElement('canvas');
  page.width = widthPx;
  page.height = heightPx;
  const context = page.getContext('2d');
  context.fillStyle = options.appState?.viewBackgroundColor ?? '#ffffff';
  context.fillRect(0, 0, page.width, page.height);
  context.drawImage(raster, Math.floor((widthPx - raster.width) / 2), 0);
  paintCaption(page, caption, footerHeight, fontSize);
  return pngBlob(page);
}

// Test the padded canvas and the version strip before allocating either one.
// Draw owns both resource limits. Only the default preview may scale down.
function sceneRaster(width, height, caption, exact) {
  const atScale = scale => {
    const size = rasterDimensions(width, height, scale);
    if (caption) {
      const frame = captionFrame(size.width, size.height);
      rasterDimensions(frame.widthPx, frame.heightPx);
    }
    return size;
  };
  try {
    return atScale(1);
  } catch (error) {
    if (exact || error.code !== 'RASTER_LIMIT') throw error;
    let lower = 0, upper = 1, best;
    for (let i = 0; i < 32; i++) {
      const scale = (lower + upper) / 2;
      try {
        best = atScale(scale);
        lower = scale;
      } catch (failure) {
        if (failure.code !== 'RASTER_LIMIT') throw failure;
        upper = scale;
      }
    }
    if (!best) throw error;
    return best;
  }
}

async function sourcePng(scene, viewport, textSlots, caption, pngFrame) {
  const active = scene.elements.filter(element => !element.isDeleted);
  const [minX, minY, maxX, maxY] = getCommonBounds(active);
  const bounds = { minX, minY, maxX, maxY };
  // A PNG can show the whole scene even below the interactive camera's minimum zoom.
  const footer = caption ? 28 : 0;
  const fitZoom = Math.min(fitZoomForBounds(bounds, viewport, 0),
    (viewport.height - 2 * footer) / Math.max(1, maxY - minY));
  const measurement = measureDiagramText(active, fitZoom, textSlots);
  if (pngFrame !== 'slide') {
    let png;
    const blob = await unframedPng({
      elements: active,
      appState: { ...scene.appState, exportScale: 1, exportBackground: true },
      files: scene.files,
      exportPadding: 16,
      getDimensions(width, height) {
        const dimensions = sceneRaster(width, height, Boolean(caption), pngFrame === 'exact');
        const frame = caption ? captionFrame(dimensions.width, dimensions.height) : null;
        png = { width: frame?.widthPx ?? dimensions.width, height: frame?.heightPx ?? dimensions.height, scale: dimensions.scale };
        return dimensions;
      },
    }, caption);
    return { blob, fitZoom, measurement, png };
  }
  const rasterScale = Math.min(1, fitZoom);
  const raster = await exportToCanvas({
    elements: active,
    appState: { ...scene.appState, exportScale: 1, exportBackground: true },
    files: scene.files,
    exportPadding: 0,
    getDimensions: (width, height) => rasterDimensions(width, height, rasterScale),
  });
  const framed = document.createElement('canvas');
  framed.width = viewport.width;
  framed.height = viewport.height;
  const context = framed.getContext('2d');
  if (!context) throw Object.assign(new Error('The browser could not create a 2D canvas for viewport framing.'), { code: 'BROWSER_CANVAS_UNAVAILABLE' });
  context.fillStyle = scene.appState?.viewBackgroundColor ?? '#ffffff';
  context.fillRect(0, 0, framed.width, framed.height);
  const width = raster.width * fitZoom / rasterScale, height = raster.height * fitZoom / rasterScale;
  context.drawImage(raster, (framed.width - width) / 2, (framed.height - height) / 2, width, height);
  if (caption) paintCaption(framed, caption, footer, 16);
  const blob = await pngBlob(framed);
  return { blob, fitZoom, measurement, png: { ...viewport, scale: fitZoom } };
}

try {
  const input = await (await fetch('/__locus-map-build-input.json')).json();
  const { mode, viewport, style, handwrittenCardFill, staticDelivery = false, pngFrame } = input;
  const settleStarted = performance.now();
  const observedViewport = await settledViewport(viewport);
  if (observedViewport.width !== viewport.width || observedViewport.height !== viewport.height) throw Object.assign(new Error(`The actual browser viewport ${observedViewport.width}x${observedViewport.height} differs from the requested ${viewport.width}x${viewport.height} after waiting ${Math.round(performance.now() - settleStarted)} ms.`), { code: 'BROWSER_VIEWPORT_MISMATCH' });
  const scenes = {}, checks = [];
  await document.fonts.ready;
  if (mode === 'restore') {
    // The file has already been read by the build owner. There is no createScene/layout here.
    const loaded = await loadChainBundle(input.bundle);
    for (const view of loaded.chain.views) {
      scenes[view.id] = await restoredScene(projectedModel(loaded.model, view), loaded.scenes[view.id], view.id, loaded.model.description);
      checks.push({ viewId: view.id, officialRestore: true });
    }
    output.textContent = encodeResult({ ok: true, mode, viewport: observedViewport, scenes, checks });
  } else {
    const { model, chain, scenes: suppliedScenes, provenance } = input;
    const caption = provenance === undefined ? undefined : buildCaption(provenance?.tools);
    if (caption === null) throw new Error('Invalid build versions for PNG export.');
    const images = {}, exportScenes = {}, layoutDiagnostics = [], diagramMeasurements = {};
    for (const view of chain?.views ?? [{ id: model.id }]) {
      const projection = chain ? projectedModel(model, view) : model;
      const sourceDescription = chain ? model.description : undefined;
      let diagnostics, textSlots, created;
      if (suppliedScenes && Object.hasOwn(suppliedScenes, view.id)) {
        created = suppliedScenes[view.id];
        diagnostics = [];
        textSlots = null;
      } else {
        created = await createScene(projection, {
          style, handwrittenCardFill,
          sourceDescription,
          onLayoutDiagnostics: rows => { diagnostics = rows; },
          onTextSlots: rows => { textSlots = rows; },
        });
        if (!Array.isArray(diagnostics)) throw Object.assign(new Error(`No layout diagnostics for ${view.id}.`), { code: 'BUILD_DIAGNOSTIC_SET' });
        if (pngFrame && !Array.isArray(textSlots)) throw Object.assign(new Error(`No card text slots for ${view.id}.`), { code: 'BUILD_TEXT_SLOT_SET' });
      }
      let restored = await restoredScene(projection, created, view.id, sourceDescription);
      // Native caption placement depends on the font measurements from the
      // first restore. Resolve it at the final width before export and readback.
      if (suppliedScenes?.[view.id] && restored.elements.some(e => e.containerId && e.customData?.locusMap?.role === 'label')) {
        restored = await restoredScene(projection, restored, view.id, sourceDescription);
      }
      const scene = normalizeSavedAuthoredText(projection, restored, { sourceDescription });
      const staticScene = staticDelivery
        ? await createStaticDeliveryScene(projection, scene, { sourceDescription, guideLanguage: STATIC_EXPORT.guideLanguage })
        : null;
      const exportScene = await hydrateScene(selectDeliveryScene(scene, staticScene, staticDelivery));
      if (staticDelivery) {
        const activeElements = exportScene.elements.filter(element => !element.isDeleted);
        staticExportGeometry(activeElements, STATIC_EXPORT, getCommonBounds(activeElements));
      }
      const framed = pngFrame ? await sourcePng(exportScene, viewport, textSlots, caption, pngFrame) : null;
      const png = framed?.blob ?? await unframedPng({
          elements: exportScene.elements,
          appState: staticDelivery ? { ...exportScene.appState, exportScale: STATIC_EXPORT.scale } : exportScene.appState,
          files: exportScene.files,
          mimeType: 'image/png',
          getDimensions: (width, height) => rasterDimensions(Math.trunc(width), Math.trunc(height), 1),
          ...(staticDelivery ? { exportPadding: STATIC_EXPORT.padding } : {}),
        }, caption);
      scenes[view.id] = scene;
      if (staticDelivery) exportScenes[view.id] = staticScene;
      images[view.id] = await base64(png);
      if (framed) diagramMeasurements[view.id] = {
        viewport: observedViewport,
        deviceScaleFactor: devicePixelRatio,
        fitZoom: Number(framed.fitZoom.toFixed(6)),
        png: framed.png,
        ...framed.measurement,
      };
      layoutDiagnostics.push({ viewId: view.id, diagnostics });
      checks.push({ viewId: view.id, officialScene: true, officialRestore: true, pngBytes: png.size,
        ...(staticDelivery ? { officialStaticDelivery: true } : {}),
        ...(framed ? { pngFrame } : {}) });
    }
    const bundle = chain ? await saveChainBundle({ model, chain, scenes, provenance }) : undefined;
    output.textContent = encodeResult({ ok: true, mode, viewport: observedViewport, staticDelivery,
      ...(chain ? { bundle } : {}), scenes, images, ...(staticDelivery ? { exportScenes } : {}),
      ...(pngFrame ? { diagramMeasurements } : {}), checks, layoutDiagnostics });
  }
} catch (error) {
  output.textContent = encodeResult({ ok: false, code: error.code, message: error.message,
    diagnostics: (error.diagnostics ?? []).map(row => ({ code: row.code, path: row.path, message: row.message })) });
}

// The same record is available in the DOM for diagnostics; the owner waits for an explicit complete transfer.
const buildToken = new URL(location.href).searchParams.get('build');
if (buildToken) {
  await fetch(`/__locus-map-build-result/${encodeURIComponent(buildToken)}`, {
    method: 'POST', headers: { 'Content-Type': 'text/plain; charset=utf-8' }, body: output.textContent,
  });
}
