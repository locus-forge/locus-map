import { catalogIconForFile } from '@locus-forge/locus-draw/assets/browser';
import { checkEditorFiles } from './catalogFiles.js';
import { mappingVersionForView } from '../contract/documentVersions.js';
import { BUNDLE_LIMITS, BundleError, copyJson, record, requireBundle } from './safety.js';
import { normalizePortRatio } from '../adapter/drawArrow.js';
import { supportedCardPresentation } from '../adapter/cards/template.js';

const safeId = value => typeof value === 'string' && value.length > 0 && value.length <= 512
  && !/[\s\u0000-\u001f\u007f<>"'\\]/u.test(value) && !['__proto__', 'constructor', 'prototype'].includes(value);
const color = value => typeof value === 'string' && /^(?:#[\da-f]{3}|#[\da-f]{4}|#[\da-f]{6}|#[\da-f]{8}|transparent)$/i.test(value);
const number = (value, min = -BUNDLE_LIMITS.coordinate, max = BUNDLE_LIMITS.coordinate) => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
const integer = (value, min = 0, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(value) && value >= min && value <= max;
const text = value => typeof value === 'string' && value.length <= 100000 && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value);
const nullableId = value => value === null || safeId(value);
const bool = value => typeof value === 'boolean';
const choice = values => value => values.includes(value);
const point = value => Array.isArray(value) && value.length === 2 && value.every(coordinate => number(coordinate));
const points = value => Array.isArray(value) && value.length <= BUNDLE_LIMITS.points && value.every(point);
const arrowhead = choice([null, 'arrow', 'bar', 'dot', 'circle', 'circle_outline', 'triangle', 'triangle_outline', 'diamond', 'diamond_outline', 'crowfoot_one', 'crowfoot_many', 'crowfoot_one_or_many']);
const bindingMode = choice(['inside', 'orbit', 'skip']);
const normalizedFixedPoint = value => point(value)
  && value.every(coordinate => number(coordinate, -10, 10) && coordinate === normalizePortRatio(coordinate));

function fields(source, validators, label) {
  record(source, label);
  const output = {};
  for (const [key, validate] of Object.entries(validators)) {
    if (!Object.hasOwn(source, key)) continue;
    requireBundle(validate(source[key]), 'INVALID_SCENE', `${label}.${key} is invalid.`);
    output[key] = source[key];
  }
  return output;
}

function binding(value) {
  if (value === null) return null;
  record(value, 'Binding');
  const hasMode = Object.hasOwn(value, 'mode');
  const hasLegacy = Object.hasOwn(value, 'focus') || Object.hasOwn(value, 'gap');
  requireBundle(!(hasMode && hasLegacy), 'INVALID_SCENE', 'A scene binding cannot mix legacy focus/gap fields with modern mode.');
  if (hasMode) {
    const result = fields(value, { elementId: safeId, fixedPoint: normalizedFixedPoint, mode: bindingMode }, 'Binding');
    requireBundle(['elementId', 'fixedPoint', 'mode'].every(key => Object.hasOwn(result, key)), 'INVALID_SCENE', 'A modern scene binding requires elementId, fixedPoint, and mode.');
    return result;
  }
  // Excalidraw 0.18.1 stores an unclamped signed-distance ratio (binding.ts),
  // and restore.ts preserves it. Keep exact finite values under our numeric
  // safety ceiling; official conversion can produce 1.0000000000000007.
  const result = fields(value, { elementId: safeId, focus: number, gap: v => number(v, 0), fixedPoint: v => v === null || point(v) }, 'Binding');
  requireBundle(['elementId', 'focus', 'gap'].every(key => Object.hasOwn(result, key)), 'INVALID_SCENE', 'A scene binding is incomplete.');
  return result;
}

const baseFields = {
  id: safeId, type: choice(['rectangle', 'diamond', 'ellipse', 'arrow', 'text', 'line', 'freedraw', 'frame', 'image']),
  x: number, y: number, width: v => number(v, 0), height: v => number(v, 0), angle: v => number(v, -100, 100),
  strokeColor: color, backgroundColor: color,
  fillStyle: choice(['hachure', 'cross-hatch', 'solid', 'zigzag']),
  strokeWidth: v => number(v, 0, 100), strokeStyle: choice(['solid', 'dashed', 'dotted']),
  roughness: v => number(v, 0, 10), opacity: v => number(v, 0, 100),
  seed: v => integer(v, -2147483648, 2147483647), version: v => integer(v),
  versionNonce: v => integer(v, -2147483648, 2147483647),
  index: value => value === null || typeof value === 'string' && /^[A-Za-z0-9]{1,256}$/.test(value),
  isDeleted: bool, groupIds: value => Array.isArray(value) && value.length <= 100 && value.every(safeId),
  frameId: nullableId, updated: v => integer(v), locked: bool,
};

function sanitizeElement(raw, mappingVersion) {
  const element = fields(raw, baseFields, 'Element');
  requireBundle(['id', 'type', 'x', 'y', 'width', 'height'].every(key => Object.hasOwn(element, key)), 'INVALID_SCENE', 'Scene elements require identity, type, and finite geometry.');
  requireBundle(raw.link === undefined || raw.link === null, 'UNSAFE_NAVIGATION', 'Scene links are unsupported; use validated evidence links in the inspector.');
  element.link = null;
  if (Object.hasOwn(raw, 'roundness')) {
    element.roundness = raw.roundness === null ? null : fields(raw.roundness, {
      type: v => integer(v, 1, 3), value: v => number(v, 0, 10000),
    }, 'Roundness');
    requireBundle(element.roundness === null || Object.hasOwn(element.roundness, 'type'), 'INVALID_SCENE', 'Roundness type is missing.');
  }
  if (Object.hasOwn(raw, 'boundElements')) {
    requireBundle(raw.boundElements === null || Array.isArray(raw.boundElements) && raw.boundElements.length <= BUNDLE_LIMITS.elements,
      'INVALID_SCENE', 'Element bindings are invalid.');
    element.boundElements = raw.boundElements?.map(item => {
      const value = fields(item, { id: safeId, type: choice(['arrow', 'text']) }, 'Bound element');
      requireBundle(Object.keys(value).length === 2, 'INVALID_SCENE', 'Bound element identity is missing.');
      return value;
    }) ?? null;
  }
  if (element.type === 'image') {
    requireBundle(mappingVersion === 2 && raw.customData?.locusMap?.kind === 'node' && raw.customData.locusMap.role === 'icon-image'
      && !raw.containerId && !raw.startBinding && !raw.endBinding && !raw.boundElements?.length
      && !raw.startArrowhead && !raw.endArrowhead && catalogIconForFile(raw.fileId) && raw.status === 'saved' && raw.crop == null
      && Array.isArray(raw.scale) && raw.scale.length === 2 && raw.scale.every(value => value === 1),
    'INVALID_SCENE', 'An image requires a mapped, uncropped catalog icon slot.');
    Object.assign(element, { fileId: raw.fileId, scale: [1, 1], status: 'saved', crop: null });
  }
  if (element.type === 'text') {
    Object.assign(element, fields(raw, {
    text, originalText: text, fontSize: v => number(v, 1, 512), fontFamily: v => integer(v, 1, 9),
    textAlign: choice(['left', 'center', 'right']), verticalAlign: choice(['top', 'middle', 'bottom']),
    containerId: nullableId, autoResize: bool, lineHeight: v => number(v, 0.1, 10),
    }, 'Text element'));
    requireBundle(typeof element.text === 'string' && typeof element.originalText === 'string', 'INVALID_SCENE', 'Text elements require visible and authored text.');
  }
  if (['arrow', 'line', 'freedraw'].includes(element.type)) {
    Object.assign(element, fields(raw, { points, lastCommittedPoint: value => value === null || point(value) }, 'Linear element'));
    // Mapped semantic arrows are diagnosed by their owning admission layer.
    // Unmapped arrows include the canonical reading guide and remain ordinary
    // Excalidraw linear elements at this portable boundary.
    if (element.type !== 'arrow' || !raw.customData?.locusMap) {
      requireBundle(element.points?.length >= 2, 'INVALID_SCENE', 'Linear elements require at least two bounded points.');
    }
  }
  if (['arrow', 'line'].includes(element.type)) {
    Object.assign(element, fields(raw, { startArrowhead: arrowhead, endArrowhead: arrowhead, elbowed: bool,
      startIsSpecial: value => value === null || bool(value), endIsSpecial: value => value === null || bool(value) }, 'Arrow'));
    for (const side of ['startBinding', 'endBinding']) if (Object.hasOwn(raw, side)) element[side] = binding(raw[side]);
    if (Object.hasOwn(raw, 'fixedSegments')) {
      requireBundle(raw.fixedSegments === null || Array.isArray(raw.fixedSegments) && raw.fixedSegments.length <= BUNDLE_LIMITS.points,
        'INVALID_SCENE', 'Fixed arrow segments are invalid.');
      element.fixedSegments = raw.fixedSegments?.map(segment => {
        const result = fields(segment, { start: point, end: point, index: v => integer(v, 0, BUNDLE_LIMITS.points) }, 'Arrow segment');
        requireBundle(Object.keys(result).length === 3, 'INVALID_SCENE', 'Arrow segment is incomplete.');
        return result;
      }) ?? null;
    }
  }
  if (element.type === 'freedraw') Object.assign(element, fields(raw, {
    pressures: value => Array.isArray(value) && value.length <= BUNDLE_LIMITS.points && value.every(v => number(v, 0, 1)), simulatePressure: bool,
  }, 'Free draw'));
  if (raw.customData && Object.hasOwn(raw.customData, 'locusMapAutoRoute')) {
    const value = raw.customData.locusMapAutoRoute, mapping = raw.customData.locusMap;
    requireBundle(element.type === 'arrow' && mapping?.kind === 'edge' && mapping.role === 'arrow'
      && Array.isArray(value) && value.length <= 254
      && Array.from(value).every(p => Array.isArray(p) && p.length === 2
        && [0, 1].every(axis => Object.hasOwn(p, axis) && number(p[axis]))),
      'INVALID_SCENE', 'Auto-route metadata requires bounded interior points on a mapped relation arrow.');
  }
  if (raw.customData !== undefined) {
    record(raw.customData, 'Element metadata');
    if (Object.hasOwn(raw.customData, 'locusMap')) {
      const metadata = fields(raw.customData.locusMap, {
        version: value => integer(value, 1, 10_000),
        modelId: safeId, semanticId: safeId, kind: choice(['node', 'edge', 'page']),
        role: safeId,
      }, 'Locus metadata');
      requireBundle(Object.keys(metadata).length === 5, 'INVALID_SCENE', 'Locus metadata is incomplete.');
      element.customData = { locusMap: metadata };
      if (Object.hasOwn(raw.customData, 'locusMapPresentation')) {
        // Role and ownership are checked by semantic admission, including when
        // the mapping itself is forged. This boundary only admits the value.
        requireBundle(supportedCardPresentation(raw.customData.locusMapPresentation),
        'INVALID_SCENE', 'The saved native presentation marker must identify a supported card template.');
        element.customData.locusMapPresentation = raw.customData.locusMapPresentation;
      }
      if (Object.hasOwn(raw.customData, 'locusMapAutoRoute'))
        element.customData.locusMapAutoRoute = raw.customData.locusMapAutoRoute;
      if (Object.hasOwn(raw.customData, 'locusMapLabelAnchor')) {
        const anchor = fields(raw.customData.locusMapLabelAnchor, {
          at: value => number(value, 0.1, 0.9),
          side: choice(['above', 'below', 'left', 'right']),
          gap: value => number(value, 8, 24),
        }, 'Relation label anchor');
        requireBundle(Object.keys(anchor).length === 3, 'INVALID_SCENE', 'Relation label anchor is incomplete.');
        element.customData.locusMapLabelAnchor = anchor;
      }
      if (Object.hasOwn(raw.customData, 'locusMapGroupGeometry')) {
        const geometry = fields(raw.customData.locusMapGroupGeometry, {
          version: value => value === 1,
          dx: number, dy: number, width: value => number(value, 0), height: value => number(value, 0),
        }, 'Protected group geometry');
        requireBundle(Object.keys(geometry).length === 5, 'INVALID_SCENE', 'Protected group geometry is incomplete.');
        element.customData.locusMapGroupGeometry = geometry;
      }
    }
  }
  return element;
}

/** Persist only drawing presentation state. Selection, highlights, popups, tools,
 * collaborators, URL-bearing settings, and arbitrary editor state never cross this boundary. */
export function sanitizeAppState(input = {}) {
  const state = fields(input, {
    viewBackgroundColor: color, gridSize: value => value === null || number(value, 1, 1000),
    gridStep: value => number(value, 1, 1000), gridModeEnabled: bool,
  }, 'App state');
  return { ...state, viewBackgroundColor: state.viewBackgroundColor ?? '#ffffff',
    exportBackground: true, exportWithDarkMode: false, exportEmbedScene: false };
}

function sanitizeSceneWith(input, mappingVersion) {
  record(input, 'Scene');
  requireBundle(input.type === 'excalidraw' && input.version === 2, 'UNSUPPORTED_SCENE', 'Expected an official Excalidraw version 2 scene.');
  requireBundle(Array.isArray(input.elements) && input.elements.length <= BUNDLE_LIMITS.elements, 'LIMIT_EXCEEDED', 'Scene element count exceeds the limit.');
  if (input.files !== undefined) checkEditorFiles(input.files, input.elements);
  // Copy only JSON element data. Runtime app state may hold Maps, which are ignored
  // by the narrow allowlist rather than serialized or executed.
  const elements = copyJson(input.elements).map(element => sanitizeElement(element, mappingVersion));
  return { type: 'excalidraw', version: 2, source: 'locus-map', elements,
    appState: sanitizeAppState(input.appState), files: {} };
}

export function sanitizeScene(input) {
  return sanitizeSceneWith(input, 1);
}

/** Chain admission keeps unknown safe mapping roles long enough to reject them
 * with a semantic diagnostic instead of silently removing their meaning. */
export function sanitizeChainScene(input, view) {
  return sanitizeSceneWith(input, mappingVersionForView(view));
}

/** Internal projection. Only browser.js may feed this to official exporters,
 * after model admission and scene coherence; scene-only input cannot certify cues. */
export function imageExportData(scene, { embedScene = false, view } = {}) {
  if (typeof embedScene !== 'boolean') throw new BundleError('INVALID_EXPORT', 'embedScene must be an explicit boolean.');
  const safe = sanitizeChainScene(scene, view);
  return {
    elements: safe.elements.filter(element => !element.isDeleted).map(element => {
      const exported = { ...element, link: null };
      if (!embedScene) delete exported.customData;
      return exported;
    }),
    appState: { ...safe.appState, exportEmbedScene: embedScene }, files: {},
    exportPadding: 34,
  };
}
