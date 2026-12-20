import { inspectStaticDeliveryScene, STATIC_EXPORT } from '../../src/adapter/staticDelivery.js';
import { guideElementId, isGuideElement } from '../../src/adapter/presentation.js';
import { captionFrame, staticExportGeometry } from '../../src/authoring/staticExport.js';

const PNG_SIGNATURE = Object.freeze([137, 80, 78, 71, 13, 10, 26, 10]);
const mapping = element => element?.customData?.locusMap;
const rounded = value => Number(value.toFixed(3));

export function pngDimensions(bytes) {
  const value = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (value.length < 24 || PNG_SIGNATURE.some((byte, index) => value[index] !== byte)
      || new DataView(value.buffer, value.byteOffset, value.byteLength).getUint32(8) !== 13
      || String.fromCharCode(...value.subarray(12, 16)) !== 'IHDR') {
    throw Object.assign(new Error('Static delivery requires a complete PNG header.'), { code: 'STATIC_PNG_INVALID' });
  }
  const view = new DataView(value.buffer, value.byteOffset, value.byteLength);
  const width = view.getUint32(16), height = view.getUint32(20);
  if (!width || !height) throw Object.assign(new Error('Static delivery PNG dimensions must be positive.'), { code: 'STATIC_PNG_DIMENSIONS' });
  return { width, height };
}

function textMeasure(elements, predicate, imageScale) {
  const sizes = elements.filter(element => !element.isDeleted && element.type === 'text' && predicate(element))
    .map(element => element.fontSize).filter(value => Number.isFinite(value) && value > 0);
  return sizes.length ? { count: sizes.length, sceneUnits: Math.min(...sizes), cssPx: rounded(Math.min(...sizes) * STATIC_EXPORT.scale * imageScale) }
    : { count: 0, sceneUnits: null, cssPx: null };
}

/** Metrics of the actual delivered raster and its verifiable export snapshot P. */
export function measureStaticDelivery(model, sourceScene, exportScene, png, viewport, { sourceDescription, captioned = false } = {}) {
  const inspected = inspectStaticDeliveryScene(model, sourceScene, exportScene, { sourceDescription });
  const image = pngDimensions(png);
  const drawing = staticExportGeometry(exportScene.elements, STATIC_EXPORT);
  const geometry = captioned ? captionFrame(drawing.widthPx, drawing.heightPx) : drawing;
  if (image.width !== geometry.widthPx || image.height !== geometry.heightPx) {
    throw Object.assign(new Error('Static delivery PNG dimensions differ from the official export geometry of P.'), {
      code: 'STATIC_PNG_EXPORT_GEOMETRY',
      diagnostics: [{ code: 'STATIC_PNG_EXPORT_GEOMETRY', path: '/staticDelivery/images', message: `Expected ${geometry.widthPx}×${geometry.heightPx}, received ${image.width}×${image.height}.` }],
    });
  }
  const imageScale = Math.min(viewport.width / image.width, viewport.height / image.height);
  const elements = exportScene.elements;
  const titleId = guideElementId(model, 'title'), questionId = guideElementId(model, 'scope');
  return {
    basis: 'export-scene-and-png',
    profile: inspected.profile ?? null,
    guideAdded: inspected.guideAdded,
    image: { widthPx: image.width, heightPx: image.height },
    export: { scale: STATIC_EXPORT.scale, padding: STATIC_EXPORT.padding, widthPx: geometry.widthPx, heightPx: geometry.heightPx },
    ...(captioned ? { caption: { heightPx: geometry.footerHeight, fontSizePx: geometry.fontSize } } : {}),
    window: { widthCssPx: viewport.width, heightCssPx: viewport.height },
    wholeImagePlacement: { mode: 'fit', upscale: true, scale: rounded(imageScale) },
    text: {
      title: textMeasure(elements, element => element.id === titleId, imageScale),
      question: textMeasure(elements, element => element.id === questionId, imageScale),
      legend: textMeasure(elements, element => isGuideElement(model, element) && ![titleId, questionId].includes(element.id), imageScale),
      nodeNames: textMeasure(elements, element => mapping(element)?.kind === 'node' && mapping(element).role === 'name', imageScale),
      edgeLabels: textMeasure(elements, element => mapping(element)?.kind === 'edge' && mapping(element).role === 'label', imageScale),
    },
  };
}
