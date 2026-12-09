import { isPortablePath } from '../contract/safety.js';
import { BUNDLE_LIMITS, copyJson, record, rejectDuplicateJsonKeys, requireBundle } from './safety.js';

export const sketchView = 'sketch';
export const sketchNameError = 'Enter a drawing name (or group/name) of up to 149 UTF-8 bytes without a leading dot or reserved folder name.';
export const isSketchPath = value => isPortablePath(value) && value.endsWith('.excalidraw')
  && value.split('/').every(part => !part.startsWith('.'));

const RESERVED_SKETCH_SEGMENTS = new Set([
  'archive', 'artifacts', 'builds', 'materials', 'source', 'helpers', 'data',
  'preflight', 'viewer-check',
]);
const isReservedSketchDir = segment => RESERVED_SKETCH_SEGMENTS.has(segment.toLowerCase()) || /^build-\d+$/iu.test(segment);

export function sketchFilename(name) {
  const title = typeof name === 'string' ? name.trim().normalize('NFC').replace(/\.excalidraw$/iu, '') : '';
  const file = title + '.excalidraw';
  return title && isSketchPath(file) && !file.includes('/') && new TextEncoder().encode(file).length <= 160 ? file : null;
}

export function sketchTopicPath(name) {
  if (typeof name !== 'string') return null;
  const trimmed = name.trim().normalize('NFC');
  if (!trimmed || trimmed.startsWith('/') || trimmed.endsWith('/') || trimmed.includes('\\') || trimmed.includes('\0')) return null;
  const rawParts = trimmed.split('/');
  if (rawParts.length > 7) return null;
  const segments = rawParts.map((part, index) => (
    index === rawParts.length - 1 ? part.trim().replace(/\.excalidraw$/iu, '') : part.trim()
  ));
  if (segments.some(seg => !seg || seg === '.' || seg === '..' || seg.startsWith('.') || isReservedSketchDir(seg))) return null;
  const leaf = segments.at(-1);
  if (leaf.toLowerCase() === 'drafts') return null;
  const file = `${leaf}.excalidraw`;
  if (new TextEncoder().encode(file).length > 160) return null;
  const full = `${segments.join('/')}/${file}`;
  return isSketchPath(full) ? full : null;
}

// The pinned native renderer restores these drawing tools. Executable frames stay outside the local format.
const types = new Set(['rectangle', 'ellipse', 'diamond', 'text', 'line', 'draw', 'arrow', 'freedraw', 'image', 'frame', 'magicframe', 'embeddable']);
const pointTypes = new Set(['line', 'draw', 'arrow', 'freedraw']);
const nativeSettings = ['gridSize', 'gridStep', 'gridModeEnabled', 'viewBackgroundColor'];
const point = value => Array.isArray(value) && value.length === 2 && value.every(Number.isFinite);
const key = value => typeof value === 'string' && value.length > 0 && !Object.hasOwn(Object.prototype, value);
const valid = (condition, message) => requireBundle(condition, 'INVALID_DOCUMENT', message);
const optional = (value, predicate) => value == null || predicate(value);
const numberFields = (item, names) => names.every(name => Number.isFinite(item[name]));

export function sketchSettings(appState) {
  return Object.fromEntries(nativeSettings.filter(name => Object.hasOwn(appState, name)).map(name => [name, appState[name]]));
}

export function hasSketchImage(element, files) {
  return key(element.fileId) && files != null && Object.hasOwn(files, element.fileId)
    && files[element.fileId]?.id === element.fileId && typeof files[element.fileId]?.dataURL === 'string';
}

function checkElement(element) {
  record(element, 'Drawing element');
  valid(key(element.id), 'Invalid drawing element ID.');
  valid(types.has(element.type), 'The drawing contains an unsupported element type.');
  valid(numberFields(element, ['x', 'y', 'width', 'height']) && optional(element.angle, Number.isFinite)
    && (element.width !== 0 || element.height !== 0 || pointTypes.has(element.type)), 'Invalid drawing geometry.');
  valid(['strokeWidth', 'roughness', 'opacity', 'seed', 'version', 'versionNonce'].every(name => optional(element[name], Number.isFinite))
    && ['strokeColor', 'backgroundColor', 'strokeStyle', 'fillStyle', 'index'].every(name => optional(element[name], value => typeof value === 'string')),
  'Invalid drawing style.');
  valid(optional(element.isDeleted, value => typeof value === 'boolean')
    && optional(element.link, value => typeof value === 'string')
    && optional(element.frameId, key)
    && optional(element.groupIds, value => Array.isArray(value) && value.every(key))
    && optional(element.boundElementIds, value => Array.isArray(value) && value.every(key))
    && optional(element.boundElements, value => Array.isArray(value)
      && value.every(binding => key(binding?.id) && ['arrow', 'text'].includes(binding.type))), 'Invalid drawing references.');
  if (pointTypes.has(element.type)) {
    const { points, startBinding, endBinding, fixedSegments } = element;
    valid(Array.isArray(points) && points.length >= 2 && points.length <= BUNDLE_LIMITS.points && points.every(point), 'Invalid drawing points.');
    const binding = value => key(value?.elementId) && optional(value.focus, Number.isFinite)
      && optional(value.gap, Number.isFinite) && optional(value.fixedPoint, point);
    valid(optional(startBinding, binding) && optional(endBinding, binding)
      && optional(fixedSegments, value => Array.isArray(value) && value.every(segment =>
        point(segment?.start) && point(segment?.end) && Number.isInteger(segment?.index))), 'Invalid arrow bindings or segments.');
    if (element.type === 'freedraw') {
      valid(Array.isArray(element.pressures) && element.pressures.every(Number.isFinite), 'Invalid freehand pressure data.');
    }
  }
  if (element.type === 'text') {
    valid((typeof element.text === 'string' && (element.text.length > 0 || element.isDeleted))
      && optional(element.font, value => typeof value === 'string')
      && optional(element.fontSize, value => Number.isFinite(value) && value > 0)
      && optional(element.lineHeight, value => Number.isFinite(value) && value > 0)
      && optional(element.originalText, value => typeof value === 'string')
      && optional(element.containerId, key), 'Invalid drawing text.');
  }
  if (element.type === 'image') {
    valid(optional(element.scale, point) && optional(element.crop, crop =>
      numberFields(crop, ['x', 'y', 'width', 'height', 'naturalWidth', 'naturalHeight'])
      && ['width', 'height', 'naturalWidth', 'naturalHeight'].every(name => crop[name] > 0)), 'Invalid image scale or crop.');
  }
}

export function loadSketch(text) {
  try {
    const drawing = copyJson(JSON.parse(text));
    rejectDuplicateJsonKeys(text);
    record(drawing, 'Drawing');
    requireBundle(drawing.type === 'excalidraw' && drawing.version === 2, 'UNSUPPORTED_VERSION', 'Expected a version 2 Excalidraw drawing.');
    const { elements, appState, files = {} } = drawing;
    valid(Array.isArray(elements) && elements.length <= BUNDLE_LIMITS.elements, 'Invalid drawing elements.');
    record(appState, 'Drawing settings');
    const positive = value => Number.isInteger(value) && value > 0;
    valid(optional(appState.gridSize, positive) && (appState.gridStep === undefined || positive(appState.gridStep))
      && (appState.gridModeEnabled === undefined || typeof appState.gridModeEnabled === 'boolean')
      && (appState.viewBackgroundColor === undefined || typeof appState.viewBackgroundColor === 'string'), 'Invalid drawing grid or background.');
    record(files, 'Drawing files');
    for (const [id, file] of Object.entries(files)) {
      record(file, 'Drawing file');
      const image = typeof file.dataURL === 'string' && /^data:(image\/(?:png|jpeg|jfif|gif|webp|svg\+xml|bmp|x-icon|avif));base64,/i.exec(file.dataURL);
      const content = image && file.dataURL.slice(image[0].length);
      valid(key(id) && file.id === id && image && file.mimeType === image[1].toLowerCase()
        && content.length % 4 === 0 && /^[a-z\d+/]+={0,2}$/i.test(content), 'Invalid embedded image record.');
    }
    const ids = new Set();
    for (const element of elements) {
      checkElement(element);
      valid(!ids.has(element.id), 'Duplicate drawing element ID.');
      ids.add(element.id);
      valid(element.isDeleted || element.type !== 'image' || hasSketchImage(element, files), 'The drawing is missing an embedded image.');
    }
    return drawing;
  } catch (error) {
    const message = ['UNSUPPORTED_VERSION', 'INVALID_DOCUMENT'].includes(error.code)
      ? error.message : 'The file must contain a valid native Excalidraw drawing.';
    throw Object.assign(new Error(message), { code: error.code === 'UNSUPPORTED_VERSION' ? error.code : 'INVALID_DOCUMENT' });
  }
}
