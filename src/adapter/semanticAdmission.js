import { reversedDrawArrow } from './drawArrow.js';
import { boxContainsBox, routeEntersBoxInterior } from './orthogonalRoute.js';
import { isModernProfile, isTitleFirstProfile } from '@locus-forge/locus-draw/source';
import { mappingVersionForView } from '../contract/documentVersions.js';
import { handwrittenElement, hasHandwrittenText, presentation as drawPresentation } from '@locus-forge/locus-draw/scene';
import { inspectPresentation } from '@locus-forge/locus-draw/geometry';
import { toDrawInput, decodeDrawSnapshot } from './drawProjection.js';
import { ARCHIMATE_PROFILE, archimateModelDiagnostics } from '../contract/archimateNotation.js';
import { C4_REFERENCE_PROFILE, STRUCTURE_PROFILE, SCENARIO_PROFILE, isDrawSceneProfile, structureRoleDiagnostics, scenarioRoleDiagnostics } from '../contract/presentationProfile.js';
import { inspectPlantuml } from './plantuml.js';
import { colorAlpha, visibleStroke } from './drawingStyle.js';
import { isDiagramPresentationProfile, relationPresentation, usesSequenceCards } from '../contract/diagramPresentation.js';
import { sceneCardTemplate, contextualCardTemplate } from './cards/template.js';
import { edgeLabel, semanticElementId } from './identity.js';
import { hasEdgeCues, matchesCueReflow, requireCueAdmission, resolveEdgeAuthoredText, resolveEdgeDisplay } from './edgeCues.js';
import { sameCardGlyphPart, sameGlyphPart, sameKeyLabelAnchor } from './glyphDrift.js';
import {
  matchesNativeText,
  nativeCardGlyphs,
  nativeCardBody,
  nativeCardDecorations,
  nativeCardLayout,
  nativeEdgeStyle,
  nativeNodeStyle,
} from './nativePresentation.js';
import { layoutModel, legacyCe6cadaGuideWidth, nodeSize } from './layout.js';
import { containsBox, firstPointY, inspectCueLayout } from './layoutDiagnostics.js';
import { createGuideSkeleton, guideTextSource, isGuideElement, legacyCe6cadaOriginalText, nodeGroupId, nodeShape, presentationStyle } from './presentation.js';
import { parseAndValidate } from '../contract/index.js';
import { areaElementId, areaSceneParts, areaStyle } from './areas.js';
import { isPageLegendElement, legendReferencedNodeIds, legendReferencedRelationIds, modelWithoutPageLegend, protectedSceneParts, sceneCardHatches, verifiedNodeGroupTranslation } from './page.js';
import { edgeGroupId, relationLabelText } from './relationLabels.js';
import { routeEntersBox } from './routeGeometry.js';
import {
  inspectCanonicalGuide,
  inspectPortableUnmappedElement,
  PORTABLE_ANNOTATION_TYPES,
} from './annotationPolicy.js';
import {
  SEQUENCE_CONTACT_DOT_ROLES,
  isActivitySpanRole,
  isContactDotRole,
  isSequenceMarkerRole,
  isValidHorizontalSequencePoints,
  isValidSelfSequencePoints,
} from './sequenceNotation.js';

export { SEMANTIC_MAPPING_VERSION } from '../contract/documentVersions.js';

const MAPPING_KEYS = ['kind', 'modelId', 'role', 'semanticId', 'version'];
const NODE_ROLES = new Set(['shape', 'lifeline', 'name', 'type', 'tag', 'technology', 'responsibility', 'badge', 'outcome', 'outcome-rule', 'claim', 'icon-body', 'icon-detail', 'icon-tab', 'card-fold', 'badge-shape', 'icon-image', 'icon-badge', 'card-outline', 'card-cap', 'tag-shape', 'external']);
const EDGE_ROLES = new Set(['arrow', 'label', 'label-mask']);
const AREA_HEADER_ROLES = new Set(['area-title', 'area-subtitle', 'area-note']);
const MAX_GRID_GAP = 240;
const TIER_ROLES = ['type', 'tag', 'name', 'technology', 'responsibility', 'badge', 'outcome', 'claim', 'external'];
const ICON_ROLES = ['icon-body', 'icon-detail', 'icon-tab', 'card-fold', 'badge-shape', 'icon-image', 'icon-badge', 'card-outline', 'card-cap', 'tag-shape', 'outcome-rule'];
const active = element => element && !element.isDeleted;
const elementsOf = scene => Array.isArray(scene) ? scene : scene?.elements;
const mappingKey = mapping => `${mapping.kind}\u0000${mapping.semanticId}\u0000${mapping.role}`;
const compact = value => typeof value === 'string' ? value.replace(/\s/gu, '') : '';
const validBoundElement = value => value && typeof value === 'object' && !Array.isArray(value)
  && typeof value.id === 'string' && (value.type === 'arrow' || value.type === 'text');

function colorRgb(value) {
  if (typeof value !== 'string') return null;
  const match = value.match(/^#([\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})$/iu);
  if (!match) return null;
  const hex = match[1].length <= 4 ? [...match[1].slice(0, 3)].map(value => value.repeat(2)).join('') : match[1].slice(0, 6);
  return [0, 2, 4].map(index => parseInt(hex.slice(index, index + 2), 16) / 255);
}

const luminance = value => {
  const rgb = colorRgb(value);
  if (!rgb) return null;
  const channels = rgb.map(channel => channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4);
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
};

function textContrasts(element, background) {
  if (element?.opacity !== 100 || colorAlpha(element.strokeColor) !== 1 || colorAlpha(background) !== 1) return false;
  const foregroundLuminance = luminance(element.strokeColor), backgroundLuminance = luminance(background);
  if (foregroundLuminance == null || backgroundLuminance == null) return false;
  return (Math.max(foregroundLuminance, backgroundLuminance) + 0.05)
    / (Math.min(foregroundLuminance, backgroundLuminance) + 0.05) >= 2;
}

const visibleFill = element => element?.opacity > 0 && colorAlpha(element.backgroundColor) > 0;
const opaqueFill = element => element?.opacity === 100 && element.fillStyle === 'solid' && colorAlpha(element.backgroundColor) === 1;
const effectiveAlpha = (color, opacity) => colorAlpha(color) * (Number.isFinite(opacity) ? opacity / 100 : 0);
const pathIsLoop = element => {
  if (!Array.isArray(element?.points) || element.points.length < 3) return false;
  const first = element.points[0], last = element.points.at(-1);
  return Array.isArray(first) && first.length === 2 && first.every(Number.isFinite)
    && Array.isArray(last) && last.length === 2 && last.every(Number.isFinite)
    && Math.hypot(last[0] - first[0], last[1] - first[1]) <= 8;
};
const paintedOpaqueFill = element => opaqueFill(element)
  && (!['line', 'freedraw'].includes(element.type) || pathIsLoop(element));
const paintedObscuringFill = element => element?.fillStyle === 'solid' && effectiveAlpha(element.backgroundColor, element.opacity) >= 0.9
  && (!['line', 'freedraw'].includes(element.type) || pathIsLoop(element));
const pointSegmentDistance = (point, start, end) => {
  const dx = end[0] - start[0], dy = end[1] - start[1], lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return Math.hypot(point[0] - start[0], point[1] - start[1]);
  const ratio = Math.max(0, Math.min(1, ((point[0] - start[0]) * dx + (point[1] - start[1]) * dy) / lengthSquared));
  return Math.hypot(point[0] - start[0] - ratio * dx, point[1] - start[1] - ratio * dy);
};
const strokeCoversLinearSample = (element, target, points) => {
  if (!['line', 'arrow'].includes(target.type) || !Array.isArray(target.points) || target.points.length < 2
    || element.strokeWidth < Math.max(1, target.strokeWidth ?? 1)) return false;
  const targetPoints = target.points.map(point => [target.x + point[0], target.y + point[1]]);
  if (targetPoints.some(point => !point.every(Number.isFinite))) return false;
  const samples = [];
  for (let index = 1; index < targetPoints.length; index += 1) {
    const start = targetPoints[index - 1], end = targetPoints[index];
    for (const ratio of [0, 0.25, 0.5, 0.75, 1]) samples.push([
      start[0] + (end[0] - start[0]) * ratio,
      start[1] + (end[1] - start[1]) * ratio,
    ]);
  }
  const radius = element.strokeWidth / 2;
  return samples.filter(sample => points.slice(1).some((end, index) =>
    pointSegmentDistance(sample, points[index], end) <= radius)).length >= Math.min(2, samples.length);
};
const strokeCoversBox = (element, target) => {
  if (!['line', 'freedraw', 'arrow'].includes(element?.type) || effectiveAlpha(element.strokeColor, element.opacity) < 0.9
    || !Number.isFinite(element.strokeWidth) || element.strokeWidth <= 0
    || !Array.isArray(element.points) || element.points.length < 2) return false;
  const points = element.points.map(point => [element.x + point[0], element.y + point[1]]);
  if (points.some(point => !point.every(Number.isFinite))) return false;
  if (strokeCoversLinearSample(element, target, points)) return true;
  const targetBox = { left: target.x, top: target.y, right: target.x + target.width, bottom: target.y + target.height };
  return element.strokeWidth >= Math.min(target.width, target.height) / 2
    && points.slice(1).some((end, index) => routeEntersBox([points[index], end], targetBox));
};
const visibleTextBox = element => {
  const lines = String(element.text ?? '').split('\n'), width = Math.min(element.width,
    Math.max(1, ...lines.map(line => [...line].length)) * element.fontSize * 0.62);
  const x = element.textAlign === 'center' ? element.x + (element.width - width) / 2
    : element.textAlign === 'right' ? element.x + element.width - width : element.x;
  return { left: x, top: element.y, right: x + width, bottom: element.y + element.height };
};
const strokeObscuresText = (element, text) => {
  if (!['line', 'freedraw', 'arrow'].includes(element?.type) || effectiveAlpha(element.strokeColor, element.opacity) < 0.9
    || !Number.isFinite(element.strokeWidth) || element.strokeWidth < text.fontSize
    || !Array.isArray(element.points) || element.points.length < 2) return false;
  const points = element.points.map(point => [element.x + point[0], element.y + point[1]]), box = visibleTextBox(text);
  return points.every(point => point.every(Number.isFinite)) && points.slice(1).some((end, index) => {
    const expanded = { left: box.left - element.strokeWidth / 2, top: box.top - element.strokeWidth / 2,
      right: box.right + element.strokeWidth / 2, bottom: box.bottom + element.strokeWidth / 2 };
    return routeEntersBox([points[index], end], expanded);
  });
};
const effectivelyVisible = element => element?.type === 'text' || element?.type === 'arrow'
  ? visibleStroke(element) : visibleStroke(element) || visibleFill(element);

function hasExactBindings(element, expected) {
  const actual = element?.boundElements ?? [];
  if (!Array.isArray(actual) || actual.length !== expected.length) return false;
  const wanted = new Set(expected.map(value => `${value.type}\u0000${value.id}`));
  return wanted.size === expected.length
    && actual.every(value => validBoundElement(value) && wanted.delete(`${value.type}\u0000${value.id}`))
    && wanted.size === 0;
}

function expectedNodeParts(node, family, template) {
  const parts = new Map([['shape', nodeShape(node, family, { template })]]);
  for (const tier of nativeCardLayout(node, {}, undefined, { template }).tiers) parts.set(tier.role, 'text');
  const box = { x: 0, y: 0, ...nodeSize(node, family, false, template) };
  for (const part of [...nativeCardGlyphs(node, box, false, { template }), ...nativeCardBody(node, box, { template }), ...nativeCardDecorations(node, box, { template })]) parts.set(part.role, part.type);
  if (['c4-2b', STRUCTURE_PROFILE, SCENARIO_PROFILE].includes(template.id) && node.technical?.external) parts.set('external', 'text');
  if (family === 'sequence') parts.set('lifeline', 'rectangle');
  return parts;
}

function validGeometry(element) {
  return ['x', 'y', 'width', 'height', 'angle'].every(key => Number.isFinite(element?.[key]))
    && element.width >= 0 && element.height >= 0;
}

function mappingIndex(elements) {
  const result = new Map();
  for (const element of elements || []) {
    const mapping = element?.customData?.locusMap;
    if (mapping && !result.has(mappingKey(mapping))) result.set(mappingKey(mapping), element);
  }
  return result;
}

function localTierY(owner, tier) {
  const dx = tier.x + tier.width / 2 - owner.x - owner.width / 2;
  const dy = tier.y + tier.height / 2 - owner.y - owner.height / 2;
  return -dx * Math.sin(owner.angle || 0) + dy * Math.cos(owner.angle || 0);
}

function localTierBounds(owner, tier) {
  const center = localTierY(owner, tier);
  const angle = tier.angle - owner.angle;
  const radius = (Math.abs(Math.cos(angle)) * tier.height + Math.abs(Math.sin(angle)) * tier.width) / 2;
  return { top: center - radius, bottom: center + radius };
}

function textMatches(element, expected, { uppercase = false, bracket = false, cueModel, edge, legacyOriginalText } = {}) {
  if (typeof expected !== 'string' || element?.type !== 'text') return false;
  const authored = element.originalText === expected
    || typeof legacyOriginalText === 'string' && element.originalText === legacyOriginalText;
  if (cueModel) return authored && matchesCueReflow(cueModel, edge, element.text);
  const visible = bracket ? `[${expected}]` : uppercase ? expected.toUpperCase() : expected;
  return authored && matchesNativeText(element.text, visible);
}

function hasFiniteRoute(element) {
  return Array.isArray(element?.points) && element.points.length >= 2
    && element.points.every(point => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite));
}

function edgeTextDiagnostic(edge, element) {
  const authored = `${element?.originalText ?? ''}\n${element?.text ?? ''}`;
  const labelPrefix = edgeLabel({ ...edge, condition: undefined }, edge.order === undefined ? 'semantic' : 'sequence');
  return edge.condition && compact(authored).includes(compact(labelPrefix))
    ? 'CONDITION_CHANGED'
    : 'EDGE_LABEL_CHANGED';
}

const DRAW_SCENE_NODE_ROLES = new Set(['shape', 'part']);
const DRAW_SCENE_EDGE_ROLES = new Set(['arrow', 'label', 'part']);
const DRAW_SCENE_PAGE_ROLES = new Set(['area-shape', 'area-part']);
const DRAW_SCENE_ALLOWED_TYPES = new Set(['rectangle', 'diamond', 'ellipse', 'arrow', 'text', 'line', 'freedraw']);
const DRAW_SCENE_FORBIDDEN_CUSTOM_KEYS = ['locusMapPresentation', 'locusMapAutoRoute', 'locusMapLabelAnchor', 'locusMapGroupGeometry'];

/**
 * Semantic admission for Draw `Scene`-authored views (`draw-scene-v1`).
 * Unmapped decorative/structural elements and cosmetic edits to placement/style
 * remain portable, while semantic identity, mapped text, and mapped relation
 * direction are strictly protected across Edit, Save, and Reopen.
 */
function inspectDrawScene(model, elements, { baselineScene } = {}) {
  const diagnostics = [];
  const report = (code, element, message) => diagnostics.push({
    code,
    path: element?.id ? `$.elements[${JSON.stringify(element.id)}]` : '$.elements',
    message,
  });
  const mappingVersion = mappingVersionForView(model);
  const nodes = new Map(model.nodes.map(node => [node.id, node]));
  const edges = new Map(model.edges.map(edge => [edge.id, edge]));
  const areas = new Map((model.layout?.areas ?? []).map(area => [`area:${area.id}`, area]));
  const byId = new Map();
  const anchors = new Map();
  const edgeLabels = new Map();

  for (const element of elements) {
    if (!element || typeof element !== 'object' || typeof element.id !== 'string') {
      report('INVALID_ELEMENT', null, 'Every scene element must have an ID.');
      continue;
    }
    if (byId.has(element.id)) {
      report('DUPLICATE_ELEMENT_ID', element, 'Scene element IDs must be unique, including deleted elements.');
    }
    byId.set(element.id, element);
    if (element.type === 'frame' || (element.frameId !== undefined && element.frameId !== null)) {
      report('FRAME_CHANGED', element, 'Saved semantic scenes cannot contain frames or frame membership.');
    }
    if (element.link !== undefined && element.link !== null) {
      report('UNSAFE_NAVIGATION', element, 'Scene links are unsupported; use validated evidence links in the inspector.');
    }
    if (element.boundElements !== undefined && element.boundElements !== null
      && (!Array.isArray(element.boundElements) || !element.boundElements.every(validBoundElement))) {
      report('MALFORMED_BINDING', element, 'Bound elements must contain only valid text or arrow references.');
    }
    if (element.type === 'image') {
      report('UNKNOWN_MAPPING', element, 'Embedded scene images are not supported in portable Draw Scene documents.');
    } else if (element.type !== 'frame' && !DRAW_SCENE_ALLOWED_TYPES.has(element.type)) {
      report('UNSUPPORTED_SEMANTIC_ELEMENT', element, `Element type "${String(element.type)}" is not supported in portable semantic scenes.`);
    }
    if (element.customData && typeof element.customData === 'object'
      && DRAW_SCENE_FORBIDDEN_CUSTOM_KEYS.some(key => Object.hasOwn(element.customData, key))) {
      report('SCENE_PRESENTATION_CHANGED', element, 'Draw Scene elements cannot carry card-template presentation metadata.');
    }
    if (active(element)) {
      if (!validGeometry(element)
        || (element.type === 'text' && (!Number.isFinite(element.fontSize) || element.fontSize <= 0))
        || (['arrow', 'line', 'freedraw'].includes(element.type) && !hasFiniteRoute(element))) {
        report('INVALID_GEOMETRY', element, 'Active scene elements require finite geometry.');
      }
    }
    const mapping = element.customData?.locusMap;
    if (!mapping) continue;
    const exact = mapping && typeof mapping === 'object' && !Array.isArray(mapping)
      && Object.keys(mapping).sort().join(',') === MAPPING_KEYS.join(',')
      && mapping.version === mappingVersion && mapping.modelId === model.id;
    const allowedRoles = mapping.kind === 'node' ? DRAW_SCENE_NODE_ROLES
      : mapping.kind === 'edge' ? DRAW_SCENE_EDGE_ROLES
        : mapping.kind === 'page' ? DRAW_SCENE_PAGE_ROLES : null;
    const target = mapping.kind === 'node' ? nodes.get(mapping.semanticId)
      : mapping.kind === 'edge' ? edges.get(mapping.semanticId)
        : mapping.kind === 'page' ? areas.get(mapping.semanticId) : null;
    if (!exact || !target || !allowedRoles?.has(mapping.role)) {
      report('UNKNOWN_MAPPING', element, 'The element has an unknown, incomplete, or cross-view semantic mapping.');
      continue;
    }
    if (!active(element)) {
      report('DELETED_MAPPING', element, 'Mapped semantic elements must remain active.');
      continue;
    }
    const isAnchor = (mapping.kind === 'node' && mapping.role === 'shape')
      || (mapping.kind === 'edge' && mapping.role === 'arrow')
      || (mapping.kind === 'page' && mapping.role === 'area-shape');
    if (isAnchor) {
      if (mapping.kind === 'page' && !['rectangle', 'diamond', 'ellipse'].includes(element.type)) {
        report('AREA_TYPE_CHANGED', element, 'Area boundaries require a container shape (rectangle, diamond, or ellipse).');
      }
      const anchorKey = `${mapping.kind}\u0000${mapping.semanticId}`;
      if (anchors.has(anchorKey)) {
        report('DUPLICATE_MAPPING', element, `Semantic anchor ${mapping.kind}:${mapping.semanticId} occurs more than once.`);
      } else {
        anchors.set(anchorKey, element);
      }
    } else if (mapping.kind === 'edge' && mapping.role === 'label') {
      if (edgeLabels.has(mapping.semanticId)) {
        report('DUPLICATE_MAPPING', element, `Semantic edge label edge:${mapping.semanticId} occurs more than once.`);
      } else {
        edgeLabels.set(mapping.semanticId, element);
      }
    }
  }

  for (const node of model.nodes) {
    if (!anchors.has(`node\u0000${node.id}`)) {
      report('MISSING_NODE_OCCURRENCE', null, `Node ${node.id} needs one active canonical anchor mapping.`);
    }
  }
  for (const area of model.layout?.areas ?? []) {
    const areaShape = anchors.get(`page\u0000area:${area.id}`);
    if (!areaShape) {
      report('MISSING_AREA_OCCURRENCE', null, `Area ${area.id} needs one active canonical boundary anchor mapping.`);
      continue;
    }
    for (const memberId of area.nodeIds ?? []) {
      const child = anchors.get(`node\u0000${memberId}`);
      if (active(areaShape) && active(child) && !containsBox(areaShape, child)) {
        report('CONTAINMENT_CHANGED', child, `Node ${memberId} is outside its declared area boundary ${area.id}.`);
      }
    }
    if (area.parentId) {
      const parentAreaShape = anchors.get(`page\u0000area:${area.parentId}`);
      if (active(parentAreaShape) && active(areaShape) && !containsBox(parentAreaShape, areaShape)) {
        report('CONTAINMENT_CHANGED', areaShape, `Area ${area.id} is outside its declared parent area boundary ${area.parentId}.`);
      }
    }
  }
  for (const edge of model.edges) {
    if (edge.kind === 'contains') {
      const parent = anchors.get(`node\u0000${edge.from}`);
      const child = anchors.get(`node\u0000${edge.to}`);
      if (active(parent) && active(child) && !containsBox(parent, child)) {
        report('CONTAINMENT_CHANGED', child, 'The component is outside its model-defined owner boundary.');
      }
    }
    const arrow = anchors.get(`edge\u0000${edge.id}`);
    if (!arrow) {
      if (edge.kind !== 'contains') {
        report('MISSING_EDGE_OCCURRENCE', null, `Edge ${edge.id} needs one active canonical anchor mapping.`);
      }
      continue;
    }
    if (arrow.type !== 'arrow') continue;
    // Older Draw scenes can be entirely unbound. A native link, when
    // present, must agree with the model and point back from the card.
    for (const [binding, id] of [[arrow.startBinding, edge.from], [arrow.endBinding, edge.to]]) {
      if (!binding) continue;
      const card = anchors.get(`node\u0000${id}`);
      if (!card || binding.elementId !== card.id || !Array.isArray(card.boundElements)
        || card.boundElements.filter(ref => ref?.type === 'arrow' && ref.id === arrow.id).length !== 1) {
        report('EDGE_BINDING_CHANGED', arrow, 'The arrow must stay attached to its declared cards in model order.');
      }
    }
    if (arrow.startBinding && arrow.endBinding && reversedDrawArrow(arrow,
      byId.get(arrow.startBinding.elementId), byId.get(arrow.endBinding.elementId))) {
      report('EDGE_DIRECTION_CHANGED', arrow, 'The drawn arrow points against the declared relation.');
    }
    const label = edgeLabels.get(edge.id);
    if (label?.containerId != null && (label.containerId !== arrow.id
      || !hasExactBindings(arrow, [{ type: 'text', id: label.id }]))) {
      report('EDGE_LABEL_BINDING_CHANGED', label, 'The bound caption must belong to its declared arrow.');
    }
  }

  // Check the inverse references too. A third card or a second caption
  // must not acquire an existing arrow during a native edit or cold load.
  for (const element of byId.values()) {
    if (!active(element)) continue;
    if (element.type === 'text' && element.containerId) {
      const owner = byId.get(element.containerId);
      const mapping = owner?.customData?.locusMap;
      if (mapping?.kind === 'edge' && mapping.role === 'arrow') {
        const label = edgeLabels.get(mapping.semanticId);
        if (label && label !== element) report('EDGE_LABEL_BINDING_CHANGED', element, 'A mapped arrow has an extra caption.');
      }
    }
    if (!Array.isArray(element.boundElements)) continue;
    for (const ref of element.boundElements) {
      if (ref?.type === 'text') {
        const label = byId.get(ref.id);
        const mapping = label?.customData?.locusMap;
        if (mapping?.kind === 'edge' && mapping.role === 'label' && label.containerId !== element.id) {
          report('EDGE_LABEL_BINDING_CHANGED', element, 'The caption belongs to a different element.');
        }
      }
      if (ref?.type !== 'arrow') continue;
      const arrow = byId.get(ref.id);
      const mapping = arrow?.customData?.locusMap;
      if (mapping?.kind === 'edge' && mapping.role === 'arrow'
        && arrow.startBinding?.elementId !== element.id && arrow.endBinding?.elementId !== element.id) {
        report('EDGE_BINDING_CHANGED', element, 'A card refers to an arrow that does not connect to it.');
      }
    }
  }

  if (model.plantuml && !diagnostics.length) inspectPlantuml(model, byId, report);

  const baselineElements = baselineScene === undefined ? null : elementsOf(baselineScene);
  if (baselineScene !== undefined && !Array.isArray(baselineElements)) {
    report('INVALID_BASELINE_SCENE', null, 'The admitted live-edit baseline is not an Excalidraw scene.');
  } else if (baselineElements) {
    const baselineMappedById = new Map();
    for (const previous of baselineElements) {
      const prevMapping = previous?.customData?.locusMap;
      if (!active(previous) || !prevMapping) continue;
      baselineMappedById.set(previous.id, previous);
      const actual = byId.get(previous.id);
      if (!active(actual)) {
        if (!actual || !actual.customData?.locusMap) {
          report('DELETED_MAPPING', actual ?? previous, 'Mapped semantic elements must remain active.');
        }
        continue;
      }
      const nextMapping = actual.customData?.locusMap;
      if (!nextMapping || MAPPING_KEYS.some(key => nextMapping[key] !== prevMapping[key])) {
        report('UNKNOWN_MAPPING', actual, 'Live edits cannot reassign or remove a semantic mapping.');
        continue;
      }
      if (actual.type !== previous.type) {
        report(
          prevMapping.kind === 'edge'
            ? 'EDGE_TYPE_CHANGED'
            : prevMapping.kind === 'page'
              ? 'AREA_TYPE_CHANGED'
              : 'NODE_TYPE_CHANGED',
          actual,
          'Live edits cannot change the primitive type of a mapped semantic element.',
        );
      }
      if (previous.type === 'text' && actual.type === 'text'
        && (actual.originalText !== previous.originalText || compact(actual.text) !== compact(previous.text))) {
        report(
          prevMapping.kind === 'edge'
            ? 'EDGE_LABEL_CHANGED'
            : prevMapping.kind === 'page'
              ? 'PAGE_TEXT_CHANGED'
              : 'NODE_LABEL_CHANGED',
          actual,
          'Live edits cannot change text on a mapped semantic element; reconcile the authoring source instead.',
        );
      }
      if (prevMapping.kind === 'edge' && prevMapping.role === 'arrow'
        && (actual.startArrowhead !== previous.startArrowhead || actual.endArrowhead !== previous.endArrowhead)) {
        report('EDGE_DIRECTION_CHANGED', actual, 'Live edits cannot reverse or change arrowheads on a mapped semantic relation.');
      }
      if (prevMapping.kind === 'edge' && prevMapping.role === 'arrow'
        && ((previous.startBinding && !actual.startBinding) || (previous.endBinding && !actual.endBinding))) {
        report('EDGE_BINDING_CHANGED', actual, 'Live edits cannot disconnect a mapped arrow.');
      }
      if (prevMapping.kind === 'edge' && prevMapping.role === 'label' && previous.containerId && !actual.containerId) {
        report('EDGE_LABEL_BINDING_CHANGED', actual, 'Live edits cannot detach the caption from its arrow.');
      }
    }
    for (const element of elements) {
      if (!active(element) || !element.customData?.locusMap) continue;
      if (!baselineMappedById.has(element.id)) {
        report('DUPLICATE_MAPPING', element, 'Live edits cannot duplicate or forge mapped semantic elements.');
      }
    }
  }

  const valid = diagnostics.every(diagnostic => diagnostic.severity === 'warning');
  return { valid, diagnostics };
}

/** Admit a saved scene against one projected model while retaining its layout
 * and comparing family glyph topology independently of scene position. */
export function inspectSavedSemanticScene(model, sceneOrElements, {
  baselineScene,
  includeGeometry = false,
  sourceDescription,
  guideLanguage,
  guidePlacement,
  minimumFontSize,
  guideBoxes,
  guideGraphElements,
} = {}) {
  if (typeof model === 'string') {
    try { model = parseAndValidate(model); }
    catch (error) { return { valid: false, diagnostics: error.diagnostics ?? [{ code: 'INVALID_MODEL', path: '$.model', message: error.message }] }; }
  }
  requireCueAdmission(model);
  if (!Array.isArray(model?.nodes) || !Array.isArray(model?.edges)) {
    return { valid: false, diagnostics: [{ code: 'INVALID_MODEL', path: '$.model', message: 'Expected a canonical semantic model.' }] };
  }
  const profileDiagnostics = [...structureRoleDiagnostics(model), ...scenarioRoleDiagnostics(model), ...archimateModelDiagnostics(model)];
  if (profileDiagnostics.length) return { valid: false, diagnostics: profileDiagnostics };
  const elements = elementsOf(sceneOrElements);
  if (!Array.isArray(elements)) return { valid: false, diagnostics: [{ code: 'INVALID_SCENE', path: '$.elements', message: 'Expected an Excalidraw elements array or scene.' }] };
  if (isDrawSceneProfile(model.presentationProfile)) {
    return inspectDrawScene(model, elements, { baselineScene });
  }
  const sceneBackground = colorAlpha(sceneOrElements?.appState?.viewBackgroundColor) === 1
    ? sceneOrElements.appState.viewBackgroundColor : '#ffffff';
  // Presentation belongs to the saved scene, never to semantic facts. Absence
  // identifies pre-E2 v4 documents; opening them must not regenerate their cards.
  const mappingVersion = mappingVersionForView(model);
  let template;
  try {
    const savedTemplate = sceneCardTemplate(elements);
    // Wrapped handwritten body text changes the canonical C4 cylinder height.
    const handwritten = (savedTemplate.id === 'c4-reference-v1' || mappingVersion === 2) &&
      hasHandwrittenText(elements.filter(element => element.customData?.locusMap));
    template = contextualCardTemplate(handwritten ? { ...model, handwritten } : model, savedTemplate);
    if (model.schemaVersion === 2 && template.id !== model.presentationProfile) throw new Error('The saved marker differs from the model presentationProfile.');
    if (model.schemaVersion !== 2 && [STRUCTURE_PROFILE, SCENARIO_PROFILE, ARCHIMATE_PROFILE].includes(template.id)) throw new Error('The compact profile requires model schemaVersion 2.');
  }
  catch (error) { return { valid: false, diagnostics: [{ code: 'SCENE_PRESENTATION_CHANGED', path: '$.elements', message: error.message }] }; }
  const legacy = template.id === undefined;
  const diagnostics = [];
  const report = (code, element, message) => diagnostics.push({
    code,
    path: element?.id ? `$.elements[${JSON.stringify(element.id)}]` : '$.elements',
    message,
  });
  const nodes = new Map(model.nodes.map(node => [node.id, node]));
  const edges = new Map(model.edges.map(edge => [edge.id, edge]));
  const nodeParts = new Map(model.nodes.map(node => [node.id, expectedNodeParts(node, model.layout?.family, template)]));
  const family = model.layout?.family;
  // Component/sequence presets are pure family geometry; no engines are used.
  const layout = ['semantic', 'decision'].includes(family)
    ? { boxes: new Map(model.nodes.map(node => [node.id, { ...nodeSize(node, family, legacy, template), x: 0, y: 0 }])), containers: new Set() }
    : layoutModel(model, undefined, { legacy, template });
  const glyphReferences = new Map(model.nodes.map(node => {
    const owner = layout.boxes.get(node.id);
    const parts = new Map([...nativeCardGlyphs(node, template.id === 'c4-2b' && layout.containers.has(node.id) ? { ...owner, width: nativeCardLayout(node, {}, undefined, { template }).width } : owner, layout.containers.has(node.id), { template }), ...nativeCardBody(node, owner, { template }), ...nativeCardDecorations(node, owner, { template })].map(part => [part.role, part]));
    return [node.id, { owner, parts }];
  }));
  // Fresh 2B scenes keep reading context in the HTML guide. Older saved 2B
  // scenes may still carry the complete native key. Any presence, including
  // deleted elements, keeps the entire original guide contract mandatory.
  const hasGuide = elements.some(element => typeof element?.id === 'string' && isGuideElement(model, element));
  const guideReferences = (['c4-2b', STRUCTURE_PROFILE, SCENARIO_PROFILE].includes(template.id) || isDiagramPresentationProfile(template.id)) && !hasGuide ? []
    : createGuideSkeleton(model, guideBoxes ?? layout.boxes, guideGraphElements ?? [], {
      legacy, template, sourceDescription, guideLanguage, guidePlacement, minimumFontSize,
    });
  const guideById = new Map(guideReferences.map(element => [element.id, element]));
  const guideGroups = new Set(guideReferences.flatMap(element => element.groupIds || []));
  const guideWidth = ['semantic', 'decision'].includes(family)
    ? legacyCe6cadaGuideWidth(model)
    : Math.max(380, Math.min(1100,
      Math.max(...[...layout.boxes.values()].map(box => box.x + box.width))
        - Math.min(...[...layout.boxes.values()].map(box => box.x))));
  const canonicalGroups = new Map(model.nodes.map(node => [nodeGroupId(node), node.id]));
  const canonicalEdgeGroups = new Map(model.edges.map(edge => [edgeGroupId(edge), edge.id]));
  const cardHatches = sceneCardHatches(elementsOf(baselineScene) ?? elements, template.id);
  const expectedCardPaint = (node, paint) => cardHatches.has(node.id) && template.id !== ARCHIMATE_PROFILE
    ? handwrittenElement({ type: 'rectangle', ...paint }, cardHatches.get(node.id)) : paint;
  const baselineElements = baselineScene === undefined ? null : elementsOf(baselineScene);
  const hasPageLegend = elements.some(element => isPageLegendElement(model, element))
    || Boolean(Array.isArray(baselineElements) && baselineElements.some(element => isPageLegendElement(model, element)));
  const pageModel = hasPageLegend ? model : modelWithoutPageLegend(model);
  const areaParts = areaSceneParts(model), protectedParts = protectedSceneParts(pageModel, cardHatches);
  const annotationPolicy = {
    guideElements: guideById,
    guideGroupIds: guideGroups,
    guideWidth,
    template,
    sourceDescription,
    guideLanguage,
    areaParts,
    protectedParts,
    partStyles: new Map([...areaParts]
      .filter(([, part]) => part.mapped && part.role === 'area-shape')
      .map(([id, part]) => [id, areaStyle(model, part.area)])),
    nodeGroups: canonicalGroups,
    edgeGroups: canonicalEdgeGroups,
  };
  const decoded = decodeDrawSnapshot(model,elements,protectedParts);
  const baseline = baselineScene ? decodeDrawSnapshot(model,elementsOf(baselineScene),protectedParts) : null;
  const roundedC4Boundaries = model.presentationProfile === C4_REFERENCE_PROFILE
    && model.layout?.presentation?.boundaryCorners === 'rounded';
  const normalizeRoundedBoundaries = (snapshot, check) => {
    if (!roundedC4Boundaries || !snapshot) return snapshot;
    const areaShapeIds = new Set([...areaParts].filter(([, part]) => part.mapped && part.role === 'area-shape').map(([id]) => id));
    const normalized = snapshot.elements.map(element => {
      if (!areaShapeIds.has(element.id) || element.isDeleted) return element;
      if (check && (element.roundness?.type !== 3 || !Number.isFinite(element.roundness?.value) || element.roundness.value <= 0)) {
        diagnostics.push({ code: 'AREA_STYLE_CHANGED', path: `$.elements[${JSON.stringify(element.id)}]`, message: 'Rounded C4 boundaries must retain rounded corners.' });
      }
      return { ...element, roundness: null };
    });
    return { ...snapshot, elements: normalized };
  };
  const geometryInspection = inspectPresentation(
    toDrawInput(model,{template,sourceDescription,includePageLegend:hasPageLegend}),
    normalizeRoundedBoundaries(decoded.snapshot, true),
    {
      ...(baseline ? {baseline:normalizeRoundedBoundaries(baseline.snapshot, false)} : {}),
      ...(model.page?.geometry?.version === 1 ? {persistedGroups:model.page.geometry.parts} : {}),
    },
  );
  const sequenceCards = usesSequenceCards(model);
  const componentDiagramCards = model.layout?.family === 'component' && isDiagramPresentationProfile(model.presentationProfile);
  const activeShapesByNode = componentDiagramCards
    ? new Map(
      elements
        .filter(element => active(element) && element.customData?.locusMap?.kind === 'node' && element.customData.locusMap.role === 'shape')
        .map(element => [element.customData.locusMap.semanticId, element]),
    )
    : null;
  const componentContains = componentDiagramCards
    ? new Set(model.edges.filter(edge => edge.kind === 'contains').map(edge => edge.id))
    : null;
  const componentContainsPaths = componentContains && componentContains.size > 0
    ? new Set([
      ...[...componentContains].map(id => `$.elements[${JSON.stringify(semanticElementId('edge', id))}]`),
      ...[...componentContains].map(id => `$.elements[${JSON.stringify(semanticElementId('edge', id, 'label'))}]`),
    ])
    : null;
  const componentAncestors = (() => {
    if (!componentDiagramCards) return null;
    const children = new Map(model.nodes.map(node => [node.id, []]));
    for (const edge of model.edges) {
      if (edge.kind === 'contains') children.get(edge.from)?.push(edge.to);
    }
    const pairs = new Set();
    for (const parent of children.keys()) {
      const stack = [...(children.get(parent) ?? [])];
      const seen = new Set();
      while (stack.length) {
        const child = stack.pop();
        if (seen.has(child)) continue;
        seen.add(child);
        pairs.add(`${parent}\u0000${child}`);
        stack.push(...(children.get(child) ?? []));
      }
    }
    return pairs;
  })();
  const componentEdgeByArrowPath = componentDiagramCards
    ? new Map(model.edges.map(edge => [`$.elements[${JSON.stringify(semanticElementId('edge', edge.id))}]`, edge]))
    : null;
  const componentEdgeByLabelPath = componentDiagramCards
    ? new Map(model.edges.map(edge => [`$.elements[${JSON.stringify(semanticElementId('edge', edge.id, 'label'))}]`, edge]))
    : null;
  const componentTextsByNode = (() => {
    if (!componentDiagramCards) return null;
    const map = new Map();
    for (const el of elements) {
      if (!active(el) || el.type !== 'text' || el.customData?.locusMap?.kind !== 'node') continue;
      const list = map.get(el.customData.locusMap.semanticId) ?? [];
      list.push(el);
      map.set(el.customData.locusMap.semanticId, list);
    }
    return map;
  })();
  const componentMaskByEdge = componentDiagramCards
    ? new Map(
      elements
        .filter(el => active(el) && el.customData?.locusMap?.kind === 'edge' && el.customData.locusMap.role === 'label-mask')
        .map(el => [el.customData.locusMap.semanticId, el]),
    )
    : null;
  const componentArrowByEdge = componentDiagramCards
    ? new Map(
      elements
        .filter(el => active(el) && el.customData?.locusMap?.kind === 'edge' && el.customData.locusMap.role === 'arrow')
        .map(el => [el.customData.locusMap.semanticId, el]),
    )
    : null;
  const parseQuotedCardTarget = (message, prefix) => {
    if (typeof message !== 'string' || !message.startsWith(prefix) || !message.endsWith('.')) return null;
    try {
      const parsed = JSON.parse(message.slice(prefix.length, -1));
      return typeof parsed === 'string' ? parsed : null;
    } catch {
      return null;
    }
  };
  const boxesIntersect = (left, right) =>
    left.x < right.x + right.width && right.x < left.x + left.width
    && left.y < right.y + right.height && right.y < left.y + left.height;
  const arrowCrossesBox = (arrow, box) => {
    if (!arrow || !Array.isArray(arrow.points) || arrow.points.length < 2) return false;
    const pts = arrow.points.map(([px, py]) => [arrow.x + px, arrow.y + py]);
    for (let i = 0; i < pts.length - 1; i += 1) {
      let t0 = 0, t1 = 1;
      const [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
      const dx = x2 - x1, dy = y2 - y1;
      let hit = true;
      for (const [p, q] of [[-dx, x1 - box.x], [dx, box.x + box.width - x1], [-dy, y1 - box.y], [dy, box.y + box.height - y1]]) {
        if (p === 0) {
          if (q < 0) { hit = false; break; }
        } else {
          const r = q / p;
          if (p < 0) { if (r > t1) { hit = false; break; } if (r > t0) t0 = r; }
          else { if (r < t0) { hit = false; break; } if (r < t1) t1 = r; }
        }
      }
      if (hit && t0 <= t1) return true;
    }
    return false;
  };
  const nestedComponentEdges = componentDiagramCards
    ? new Set(model.edges.filter(edge => {
      if (edge.kind === 'contains') return false;
      const sourceShape = activeShapesByNode.get(edge.from);
      const targetShape = activeShapesByNode.get(edge.to);
      return sourceShape && targetShape && validGeometry(sourceShape) && validGeometry(targetShape)
        && (boxContainsBox(sourceShape, targetShape) || boxContainsBox(targetShape, sourceShape));
    }).map(edge => edge.id))
    : null;
  const nestedComponentPaths = nestedComponentEdges && nestedComponentEdges.size > 0
    ? new Set([...nestedComponentEdges].map(id => `$.elements[${JSON.stringify(semanticElementId('edge', id))}]`))
    : null;
  // Draw's diagram-card direction test targets the header rectangles. Sequence
  // messages have different endpoints, and component containment/nested edges
  // share container space. Validate all three explicitly below.
  const messagePaths = sequenceCards && new Set(model.edges.map(edge =>
    `$.elements[${JSON.stringify(semanticElementId('edge', edge.id))}]`));
  diagnostics.push(...decoded.diagnostics);
  for (const issue of geometryInspection.diagnostics) {
    if (messagePaths && issue.code === 'EDGE_DIRECTION_CHANGED' && messagePaths.has(issue.path)) continue;
    if (componentContainsPaths && ['EDGE_DIRECTION_CHANGED', 'ENDPOINT_CARD_CROSSING', 'EDGE_CARD_CLEARANCE', 'EDGE_LABEL_CARD_COLLISION'].includes(issue.code) && componentContainsPaths.has(issue.path)) continue;
    if (nestedComponentPaths && issue.code === 'ENDPOINT_CARD_CROSSING' && nestedComponentPaths.has(issue.path)) continue;
    if (componentDiagramCards && issue.code === 'EDGE_CARD_CLEARANCE') {
      const edge = componentEdgeByArrowPath.get(issue.path);
      const cardId = parseQuotedCardTarget(issue.message, 'The painted relation must clear card ');
      if (edge && cardId && (componentAncestors.has(`${cardId}\u0000${edge.from}`) || componentAncestors.has(`${cardId}\u0000${edge.to}`))) {
        const arrow = componentArrowByEdge.get(edge.id);
        const crossesHeader = (componentTextsByNode.get(cardId) ?? []).some(textEl => validGeometry(textEl) && arrowCrossesBox(arrow, textEl));
        if (!crossesHeader) continue;
      }
    }
    if (componentDiagramCards && issue.code === 'EDGE_LABEL_CARD_COLLISION') {
      const edge = componentEdgeByLabelPath.get(issue.path);
      const cardId = parseQuotedCardTarget(issue.message, 'The label mask must clear card ');
      const enclosesEndpoint = edge && cardId && (
        componentAncestors.has(`${cardId}\u0000${edge.from}`)
        || componentAncestors.has(`${cardId}\u0000${edge.to}`)
      );
      if (enclosesEndpoint) {
        const mask = componentMaskByEdge.get(edge.id);
        const hitsHeader = mask && validGeometry(mask)
          && (componentTextsByNode.get(cardId) ?? []).some(textEl => validGeometry(textEl) && boxesIntersect(mask, textEl));
        if (!hitsHeader) continue;
      }
    }
    diagnostics.push(issue);
  }
  if (baselineScene) {
    const baselineById = new Map((elementsOf(baselineScene) ?? []).map(element => [element.id, element]));
    for (const [id, part] of protectedParts) if (part.mapped) {
      const actual = elements.find(element => element.id === id), baseline = baselineById.get(id);
      const graphNote = model.layout?.mode === 'auto' && part.role === 'note'
        ? (model.page?.notes ?? []).find(note => note.below && part.semanticId === `note:${note.id}`) : null;
      const graphAnchoredNote = graphNote && verifiedNodeGroupTranslation(elementsOf(baselineScene) ?? [], elements, graphNote.below)
        && actual?.originalText === graphNote.text && matchesNativeText(actual?.text, graphNote.text);
      const keys = ['version', 'dx', 'dy', 'width', 'height'];
      if (!graphAnchoredNote && active(actual) && active(baseline) && keys.some(key =>
        actual.customData?.locusMapGroupGeometry?.[key] !== baseline.customData?.locusMapGroupGeometry?.[key])) {
        report('PAGE_PART_POSITION_CHANGED', actual, 'Protected group-relative geometry metadata cannot change during save.');
      }
    }
  }
  const legendNodes = legendReferencedNodeIds(model);
  const byId = new Map();
  const mappedByKey = new Map();
  const mappingByElementId = new Map();

  for (const element of elements) {
    if (!element || typeof element !== 'object' || typeof element.id !== 'string') {
      report('INVALID_ELEMENT', null, 'Every scene element must have an ID.');
      continue;
    }
    if (byId.has(element.id)) report('DUPLICATE_ELEMENT_ID', element, 'Scene element IDs must be unique, including deleted elements.');
    byId.set(element.id, element);
    const mapping = element.customData?.locusMap;
    const policy = inspectPortableUnmappedElement(model, element, annotationPolicy);
    if (policy.frameChanged) report('FRAME_CHANGED', element,
      'Saved semantic scenes cannot contain frames or frame membership.');
    if (element.type === 'image' && (mapping?.kind !== 'node' || mapping.role !== 'icon-image' || !active(element))) {
      report('UNKNOWN_MAPPING', element, 'An image must occupy an active canonical node icon slot.');
    }
    if (mapping?.kind === 'page' && !active(element) && !protectedParts.has(element.id)) continue;
    if (policy.presentationChanged) {
      report('SCENE_PRESENTATION_CHANGED', element, 'The native presentation marker belongs only to a node shape.');
    }
    for (const groupId of Array.isArray(element.groupIds) ? element.groupIds : []) {
      if (guideGroups.has(groupId) && !guideById.get(element.id)?.groupIds?.includes(groupId)) {
        report('GUIDE_GROUP_CHANGED', element, 'A canonical reading-guide group contains an unrelated element.');
      }
      const ownerId = canonicalGroups.get(groupId);
      if (ownerId !== undefined && (!mapping || mapping.kind !== 'node' || mapping.semanticId !== ownerId)) {
        report('NODE_GROUP_CHANGED', element, 'A canonical node group contains an element that does not belong to that node.');
      }
      const edgeId = canonicalEdgeGroups.get(groupId);
      if (edgeId !== undefined && (!mapping || mapping.kind !== 'edge' || mapping.semanticId !== edgeId)) {
        report('EDGE_GROUP_CHANGED', element, 'A canonical relation group contains an element that does not belong to that relation.');
      }
    }
    if (policy.malformedBinding) {
      report('MALFORMED_BINDING', element, 'Bound elements must contain only valid text or arrow references.');
    }
    if (!mapping) {
      if (!active(element)) continue;
      const guide = policy.canonicalGuide;
      const protectedPart = protectedParts.get(element.id);
      if (protectedPart?.mapped) report('PAGE_MAPPING_CHANGED', element, `Protected ${protectedPart.role} must retain its exact canonical mapping.`);
      if (policy.canonicalPart) continue;
      if (policy.unknownGuide) {
        report('UNKNOWN_GUIDE_ELEMENT', element, 'The saved scene contains an element outside the canonical reading guide.');
      }
      if (policy.bound) {
        report(guide ? 'GUIDE_BINDING_CHANGED' : 'UNSUPPORTED_SEMANTIC_ELEMENT', element,
          guide ? 'Decorative reading-guide elements must remain unbound.' : 'An unmapped annotation cannot bind to canonical semantic elements.');
      }
      if (!guide && !policy.portableType) {
        report('UNSUPPORTED_SEMANTIC_ELEMENT', element, 'Unmapped shapes and arrows are not portable annotations; add canonical mapping or use unbound text, line, or free draw.');
      }
      continue;
    }
    const pagePart = mapping.kind === 'page' ? protectedParts.get(element.id) : null;
    const sequenceActivitySpan = family === 'sequence' && mapping.kind === 'node' && isActivitySpanRole(mapping.role);
    const sequenceContactDot = family === 'sequence' && mapping.kind === 'edge' && isContactDotRole(mapping.role);
    const allowedRoles = mapping.kind === 'node' ? NODE_ROLES : mapping.kind === 'edge' ? EDGE_ROLES
      : mapping.kind === 'page' && pagePart ? new Set([pagePart.role]) : null;
    const target = mapping.kind === 'node' ? nodes.get(mapping.semanticId) : mapping.kind === 'edge' ? edges.get(mapping.semanticId) : pagePart;
    const expectedRole = sequenceActivitySpan || sequenceContactDot
      || (mapping.kind === 'node' ? nodeParts.get(mapping.semanticId)?.has(mapping.role)
        : mapping.kind === 'page' ? pagePart?.semanticId === mapping.semanticId && pagePart.role === mapping.role : allowedRoles?.has(mapping.role));
    const exact = mapping && typeof mapping === 'object' && !Array.isArray(mapping)
      && Object.keys(mapping).sort().join(',') === MAPPING_KEYS.join(',')
      && mapping.version === mappingVersion && mapping.modelId === model.id;
    if (!exact || !target || (!allowedRoles?.has(mapping.role) && !sequenceActivitySpan && !sequenceContactDot) || !expectedRole) {
      report('UNKNOWN_MAPPING', element, 'The element has an unknown, incomplete, or cross-view semantic mapping. Evidence and semantic roles must come from the canonical model.');
      continue;
    }
    if (mapping.kind !== 'page' && element.id !== semanticElementId(mapping.kind, mapping.semanticId, mapping.role)) {
      report('IDENTITY_CHANGED', element, 'A mapped primitive must retain the canonical ID for its semantic object and role.');
    }
    const key = mappingKey(mapping);
    if (mappedByKey.has(key)) report('DUPLICATE_MAPPING', element, `Semantic mapping ${mapping.kind}:${mapping.semanticId}:${mapping.role} occurs more than once.`);
    else mappedByKey.set(key, element);
    mappingByElementId.set(element.id, mapping);
    if (!active(element)) report('DELETED_MAPPING', element, 'Mapped semantic elements must remain active.');
  }

  for (const expected of guideReferences) {
    const actual = byId.get(expected.id);
    if (!active(actual)) {
      report('MISSING_GUIDE_ELEMENT', actual, 'A canonical reading-guide element was removed.');
      continue;
    }
    const guideAdmission = inspectCanonicalGuide(model, actual, expected, {
      template,
      guideWidth,
      sourceDescription,
      guideLanguage,
      actualElements: byId,
      guideElements: guideById,
    });
    if (guideAdmission.mappingChanged || guideAdmission.typeChanged) {
      report('GUIDE_TYPE_CHANGED', actual, 'A canonical reading-guide element changed type or acquired semantic mapping.');
      continue;
    }
    if (!validGeometry(actual)) {
      report('INVALID_GEOMETRY', actual, 'Reading-guide geometry must include finite coordinates, dimensions, and angle.');
    }
    if (guideAdmission.groupChanged) report('GUIDE_GROUP_CHANGED', actual, 'A canonical reading-guide element left its group.');
    if (guideAdmission.bound) {
      report('GUIDE_BINDING_CHANGED', actual, 'Reading-guide elements must remain unbound from the semantic graph.');
    }
    if (guideAdmission.archimatePaintChanged) report('GUIDE_SYMBOL_CHANGED', actual, 'The notation key must retain its visible native styling.');
    if (guideAdmission.archimateRoundnessChanged) report('GUIDE_SYMBOL_CHANGED', actual, 'The notation key must retain its square or rounded corner mode.');
    if (guideAdmission.textChanged) report('GUIDE_TEXT_CHANGED', actual, 'The canonical reading-guide text differs from the model.');
    if (expected.type === 'arrow') {
      if (!hasFiniteRoute(actual)) {
        report('INVALID_SCENE', actual, 'Reading-guide arrows require at least two finite two-dimensional route points.');
      } else if (guideAdmission.arrowSymbolChanged || guideAdmission.routeChanged) {
        report('GUIDE_SYMBOL_CHANGED', actual, 'The reading guide must retain its declared relation symbol and route.');
      }
    }
    if (guideAdmission.associationChanged) report('GUIDE_ASSOCIATION_CHANGED', actual, 'A reading-guide label must stay beside its own sample.');
    if (guideAdmission.glyphChanged) report('GUIDE_SYMBOL_CHANGED', actual, 'A reading-guide glyph must retain its grouped topology.');
  }

  const mapped = (kind, id, role) => mappedByKey.get(`${kind}\u0000${id}\u0000${role}`);
  const paintOrder = new Map(elements.map((element, index) => [element.id, index]));
  const boxesOverlap = (left, right, minimum = 1) => Math.min(left.x + left.width, right.x + right.width) - Math.max(left.x, right.x) > minimum
    && Math.min(left.y + left.height, right.y + right.height) - Math.max(left.y, right.y) > minimum;
  // Draw routes relation labels around the painted text, while centered area
  // headings use a full-width alignment box. Keep other covers conservative.
  const headingBounds = new Map();
  function coversPageText(cover, text, minimum) {
    if (!boxesOverlap(cover, text, minimum)) return false;
    const part = cover.customData?.locusMap;
    const role = protectedParts.get(text.id)?.role;
    if (part?.kind !== 'edge' || part.role !== 'label-mask' || text.textAlign !== 'center'
      || (role !== 'area-title' && role !== 'area-subtitle') || text.fontFamily !== 2
      || !Number.isFinite(text.fontSize) || text.fontSize <= 0 || typeof text.text !== 'string') return true;
    if (!headingBounds.has(text.id)) {
      const widest = text.text.split('\n').reduce((width, line) =>
        Math.max(width, drawPresentation.renderedTextWidth(line, text.fontSize, text.fontFamily)), 0);
      const width = Math.min(text.width, widest);
      headingBounds.set(text.id, { x: text.x + (text.width - width) / 2, y: text.y, width, height: text.height });
    }
    return boxesOverlap(cover, headingBounds.get(text.id), minimum);
  }
  const nodeTextBackground = text => elements.filter(element => {
    return active(element) && ['rectangle', 'diamond', 'ellipse', 'line', 'freedraw'].includes(element.type)
      && paintOrder.get(element.id) < paintOrder.get(text.id) && paintedOpaqueFill(element) && containsBox(element, text);
  }).at(-1)?.backgroundColor ?? sceneBackground;
  const collectAreaRowBounds = (areas, rootArea, cells) => {
    const areaIds = new Set([rootArea?.id]);
    const members = new Set(rootArea?.nodeIds ?? []);
    const queue = [rootArea?.id];
    while (queue.length) {
      const currentId = queue.shift();
      for (const candidate of areas) {
        if (candidate?.parentId !== currentId || areaIds.has(candidate.id)) continue;
        areaIds.add(candidate.id);
        queue.push(candidate.id);
        for (const nodeId of candidate.nodeIds ?? []) members.add(nodeId);
      }
    }
    let minRow = Infinity;
    let maxRow = -Infinity;
    for (const nodeId of members) {
      const cell = cells?.[nodeId];
      if (Array.isArray(cell) && Number.isFinite(cell[0])) {
        minRow = Math.min(minRow, cell[0]);
        maxRow = Math.max(maxRow, cell[0]);
      }
    }
    for (const note of model.page?.notes ?? []) {
      if (areaIds.has(note?.area) && Array.isArray(note.cell) && Number.isFinite(note.cell[0])) {
        minRow = Math.min(minRow, note.cell[0]);
        maxRow = Math.max(maxRow, note.cell[0]);
      }
    }
    return { minRow, maxRow };
  };
  let cachedEffectiveVerticalGap;
  const effectiveVerticalGap = () => {
    if (cachedEffectiveVerticalGap !== undefined) return cachedEffectiveVerticalGap;
    if (Number.isFinite(model.layout?.grid?.gap?.[1])) {
      cachedEffectiveVerticalGap = model.layout.grid.gap[1];
      return cachedEffectiveVerticalGap;
    }
    try {
      const sizes = new Map(model.nodes.map(node => [node.id, nodeSize(node, family, false, template)]));
      const drawModel = { ...toDrawInput(model, { template, includeGuide: false }), presentationProfile: model.presentationProfile };
      const resolved = drawPresentation.resolveGridLayout(drawModel, sizes);
      if (Number.isFinite(resolved?.gap?.[1])) {
        cachedEffectiveVerticalGap = resolved.gap[1];
        return cachedEffectiveVerticalGap;
      }
    } catch { /* Fall back to profile default when grid layout cannot be resolved. */ }
    cachedEffectiveVerticalGap = template.id === 'c4-reference-v1' ? 80 : 64;
    return cachedEffectiveVerticalGap;
  };
  const gridAreaCollisionHint = (element, role, cover) => {
    if (!AREA_HEADER_ROLES.has(role) || model.layout?.mode !== 'grid') return '';
    const coverMapping = cover?.customData?.locusMap;
    const isNodeCover = coverMapping?.kind === 'node' && coverMapping.role === 'shape';
    const isAreaCover = coverMapping?.kind === 'page' && coverMapping.role === 'area-shape';
    if (!isNodeCover && !isAreaCover) return '';
    const cells = model.layout?.grid?.cells;
    const area = protectedParts.get(element.id)?.area;
    if (!area) return '';
    const areas = Array.isArray(model.layout?.areas) ? model.layout.areas : [];
    const areasById = new Map(areas.map(item => [item.id, item]));
    const areaAncestors = new Set();
    for (let cursor = area; cursor && !areaAncestors.has(cursor.id); cursor = areasById.get(cursor.parentId)) {
      areaAncestors.add(cursor.id);
    }
    const { minRow: areaMinRow } = collectAreaRowBounds(areas, area, cells);
    if (!Number.isFinite(areaMinRow)) return '';
    let coverRow = -Infinity;
    let coverArea;
    if (isNodeCover) {
      const coverCell = cells?.[coverMapping.semanticId];
      if (!Array.isArray(coverCell) || !Number.isFinite(coverCell[0])) return '';
      coverRow = coverCell[0];
      coverArea = areas.find(candidate => candidate.nodeIds?.includes(coverMapping.semanticId));
    } else {
      coverArea = protectedParts.get(cover.id)?.area;
      if (!coverArea || areaAncestors.has(coverArea.id)) return '';
      coverRow = collectAreaRowBounds(areas, coverArea, cells).maxRow;
    }
    if (!(coverRow < areaMinRow)) return '';
    const coverBottom = cover.y + cover.height;
    if (!Number.isFinite(coverBottom)) return '';
    const areaShape = byId.get(areaElementId(model, area.id, 'shape'));
    if (!active(areaShape) || !Number.isFinite(areaShape.y)) {
      return ` (grid row collision above area "${area.id}": separate the areas across rows)`;
    }
    const areaTop = areaShape.y;
    let requiredIncrease = (coverBottom - areaTop) / (areaMinRow - coverRow);
    for (let cursor = coverArea; cursor; cursor = areasById.get(cursor.parentId)) {
      if (areaAncestors.has(cursor.id)) break;
      const { maxRow: upperMaxRow } = collectAreaRowBounds(areas, cursor, cells);
      if (!(upperMaxRow < areaMinRow)) continue;
      const upperShape = byId.get(areaElementId(model, cursor.id, 'shape'));
      if (active(upperShape) && Number.isFinite(upperShape.y) && Number.isFinite(upperShape.height)) {
        requiredIncrease = Math.max(requiredIncrease, (upperShape.y + upperShape.height - areaTop) / (areaMinRow - upperMaxRow));
      }
    }
    if (!(requiredIncrease > 0)) return '';
    const minGap = Math.ceil(effectiveVerticalGap() + requiredIncrease);
    if (minGap > MAX_GRID_GAP) {
      return ` (grid row collision above area "${area.id}": separate the areas across rows; required vertical gap exceeds the ${MAX_GRID_GAP} px grid limit)`;
    }
    return ` (grid row collision above area "${area.id}": increase layout.grid.gap[1] to at least ${minGap} px, or separate the areas across rows)`;
  };
  if (isDiagramPresentationProfile(template.id)) {
    const opaqueCovers = elements.filter(element => active(element) && paintedOpaqueFill(element)
      && ['rectangle', 'diamond', 'ellipse', 'line', 'freedraw'].includes(element.type)
      && !isSequenceMarkerRole(element.customData?.locusMap?.role));
    const hintedPageElements = new Set();
    for (const element of elements) {
      const owner = element?.customData?.locusMap;
      if (!active(element) || !owner || owner.kind === 'page' && !protectedParts.has(element.id)
        || owner.kind !== 'page' && ![...NODE_ROLES, ...EDGE_ROLES].includes(owner.role)) continue;
      const cover = opaqueCovers.find(candidate => candidate.id !== element.id
        && !(owner.kind === 'node' && owner.role === 'shape' && candidate.customData?.locusMap?.role === 'card-outline'
          && candidate.customData.locusMap.semanticId === owner.semanticId)
        && paintOrder.get(candidate.id) > paintOrder.get(element.id)
        && (owner.kind === 'page' && element.type === 'text'
          ? coversPageText(candidate, { ...element, width: Math.max(1, element.width), height: Math.max(1, element.height) }, 0)
          : containsBox(candidate, element)));
      if (!cover) continue;
      const hint = owner.kind === 'page' ? gridAreaCollisionHint(element, owner.role, cover) : '';
      if (hint) hintedPageElements.add(element.id);
      report(owner.kind === 'node' ? 'NODE_PART_HIDDEN' : owner.kind === 'page' ? 'PAGE_PART_HIDDEN'
        : owner.role === 'arrow' ? 'EDGE_HIDDEN' : 'EDGE_LABEL_HIDDEN', element,
      `Protected ${owner.kind} role ${owner.role} is fully painted behind opaque shape ${cover.id}.${hint}`);
    }
    for (const [id, part] of protectedParts) {
      if (!part.mapped) continue;
      const element = elements.find(candidate => candidate.id === id);
      if (!active(element)) continue;
      if (element.opacity !== 100 || !effectivelyVisible(element)) report('PAGE_PART_HIDDEN', element, `Protected page role ${part.role} must remain effectively visible.`);
      if (element.type === 'text' && !textContrasts(element, nodeTextBackground(element))) report('PAGE_PART_HIDDEN', element, `Protected page role ${part.role} must visibly contrast with its painted background.`);
      const cover = elements.find(candidate => active(candidate) && candidate.id !== element.id
        && paintOrder.get(candidate.id) > paintOrder.get(element.id)
        && ((paintedObscuringFill(candidate) && (element.type === 'text' ? coversPageText(candidate, element) : containsBox(candidate, element)))
          || (element.type === 'text' ? strokeObscuresText(candidate, element) : strokeCoversBox(candidate, element))));
      if (cover) {
        const hint = !hintedPageElements.has(element.id) && paintedObscuringFill(cover)
          ? gridAreaCollisionHint(element, part.role, cover)
          : '';
        report('PAGE_PART_HIDDEN', element, `Protected page role ${part.role} is painted behind opaque shape or stroke ${cover.id}.${hint}`);
      }
    }
  }
  for (const node of model.nodes) {
    const expectedParts = nodeParts.get(node.id);
    const expectedTiers = nativeCardLayout(node, {}, undefined, { template }).tiers;
    const shape = mapped('node', node.id, 'shape');
    const expectedBox = { x: 0, y: 0, ...nodeSize(node, family, false, template) };
    const expectedPaintParts = new Map([...nativeCardGlyphs(node, expectedBox, false, { template }),
      ...nativeCardBody(node, expectedBox, { template }), ...nativeCardDecorations(node, expectedBox, { template })]
      .map(part => [part.role, part]));
    if (template.id === ARCHIMATE_PROFILE && active(shape) && shape.roundness?.type !== nativeNodeStyle(node, { template }).roundness?.type) report('NODE_SYMBOL_CHANGED', shape, 'Application notation must retain its square or rounded corner mode.');
    if (!active(shape)) report('MISSING_NODE_OCCURRENCE', shape, `Node ${node.id} needs exactly one active canonical shape occurrence.`);
    if (active(shape) && isDiagramPresentationProfile(template.id) && legendNodes.has(node.id)) {
      const expectedStyle = expectedCardPaint(node, { ...presentationStyle(node.status), ...nativeNodeStyle(node, { template }) });
      if (['strokeColor', 'backgroundColor', 'strokeStyle', 'strokeWidth', 'fillStyle'].some(key => shape[key] !== expectedStyle[key])
        || shape.opacity !== 100) report('LEGEND_OWNER_STYLE_CHANGED', shape, 'A node referenced by the legend must retain the painted treatment represented by its sample.');
    }
    for (const [role, type] of expectedParts) {
      const element = mapped('node', node.id, role);
      if (!active(element)) {
        if (role !== 'shape') report('MISSING_NODE_PART', element, `Node ${node.id} needs one canonical ${role} mapping.`);
        continue;
      }
      if (template.id === ARCHIMATE_PROFILE && type === 'text') {
        const expectedTier = expectedTiers.find(tier => tier.role === role);
        if (element.opacity !== 100 || element.strokeColor !== expectedTier?.color) report('NODE_TEXT_VISIBILITY_CHANGED', element, 'Notation text and claim status must retain visible canonical styling.');
      }
      if (element.type !== type) report('NODE_TYPE_CHANGED', element, `Node ${node.id} ${role} must remain an Excalidraw ${type}.`);
      if (isDiagramPresentationProfile(template.id)) {
        const expectedPaintPart = legendNodes.has(node.id) && ['card-outline', 'card-cap', 'card-fold'].includes(role)
          ? expectedPaintParts.get(role) : null;
        const expectedPaint = expectedPaintPart ? expectedCardPaint(node, { ...presentationStyle(node.status), ...expectedPaintPart }) : null;
        if (expectedPaint && (['strokeColor', 'backgroundColor', 'strokeStyle', 'strokeWidth', 'fillStyle']
          .some(key => (element[key] ?? null) !== (expectedPaint[key] ?? null)) || element.opacity !== 100)) {
          report('LEGEND_OWNER_STYLE_CHANGED', element, 'Every painted native part of a node referenced by the legend must retain the represented treatment.');
        }
        const expectedInvisibleShape = role === 'shape' && (() => {
          const style = nativeNodeStyle(node, { template });
          return colorAlpha(style.strokeColor) === 0 && colorAlpha(style.backgroundColor) === 0;
        })();
        if (mappingVersion === 2 && expectedInvisibleShape && (colorAlpha(element.strokeColor) !== 0 || colorAlpha(element.backgroundColor) !== 0)) {
          report('NODE_SYMBOL_CHANGED', element, 'A composite card must keep its rectangular binding owner transparent.');
        }
        if (element.opacity !== 100 || !expectedInvisibleShape && type !== 'image' && !effectivelyVisible(element)) report('NODE_PART_HIDDEN', element, `Node ${node.id} ${role} must remain effectively visible.`);
        if (type === 'text' && !textContrasts(element, nodeTextBackground(element))) report('NODE_PART_HIDDEN', element, `Node ${node.id} ${role} must remain opaque and visibly contrast with its painted background.`);
        if (role !== 'shape' && active(shape) && opaqueFill(shape) && paintOrder.get(element.id) < paintOrder.get(shape.id) && containsBox(shape, element)) {
          report('NODE_PART_HIDDEN', element, `Node ${node.id} ${role} is painted behind its opaque card shape.`);
        }
      }
      if (!validGeometry(element) || type === 'text' && (!Number.isFinite(element.fontSize) || element.fontSize <= 0)) {
        report('INVALID_GEOMETRY', element, 'Mapped node geometry and text size must be finite and nonnegative.');
      }
    }
    const labelRole = 'name';
    const label = mapped('node', node.id, labelRole);
    if (!active(label)) report('MISSING_NODE_LABEL', label, `Node ${node.id} needs one canonical ${labelRole} mapping.`);
    else if (!textMatches(label, node.label)) report('NODE_LABEL_CHANGED', label, 'The saved node label differs from the canonical model.');
    for (const role of TIER_ROLES.filter(role => role !== 'name')) {
      const element = mapped('node', node.id, role);
      const expected = role === 'external' && !['c4-2b', STRUCTURE_PROFILE, SCENARIO_PROFILE].includes(template.id) ? undefined : expectedTiers.find(tier => tier.role === role)?.originalText;
      if (expected !== undefined && !active(element)) report('MISSING_NODE_TEXT', element, `Node ${node.id} is missing its canonical ${role} text.`);
      else if (active(element) && !textMatches(element, expected, { uppercase: legacy && role === 'type', bracket: ((template.id === 'c4-2b' || isTitleFirstProfile(template.id)) && role === 'type') || (template.id === 'c4-reference-v1' && role === 'technology') })) {
        report(role === 'claim' ? 'CLAIM_TEXT_CHANGED' : `NODE_${role.toUpperCase()}_CHANGED`, element, `The saved node ${role} differs from the canonical model.`);
      }
    }
    const groupId = nodeGroupId(node);
    for (const role of expectedParts.keys()) {
      const element = mapped('node', node.id, role);
      if (!active(element)) continue;
      if (!Array.isArray(element.groupIds) || !element.groupIds.includes(groupId)
        || (node.kind !== 'decision' && (element.groupIds.length !== 1 || element.groupIds[0] !== groupId))) {
        report('NODE_GROUP_CHANGED', element, 'Native node parts must retain their canonical semantic node group.');
      }
    }
    for (const role of TIER_ROLES) {
      const tier = mapped('node', node.id, role);
      if (!active(tier)) continue;
      if (tier.containerId || tier.startBinding || tier.endBinding || tier.boundElements?.length) {
        report('NODE_TEXT_BINDING_CHANGED', tier, 'Native node text must remain unbound inside its canonical node group.');
      }
      if (active(shape) && !containsBox(shape, tier)) {
        report('TEXT_OWNERSHIP_CHANGED', tier, 'A native text tier is outside its canonical node owner.');
      }
    }
    if (isTitleFirstProfile(template.id) && active(shape)) {
      // A short badge can share the title line. All metadata rows follow the title.
      const rows = expectedTiers.filter(tier => tier.role !== 'badge')
        .map(tier => mapped('node', node.id, tier.role)).filter(active).map(tier => localTierBounds(shape, tier));
      if (rows.some((row, index) => index > 0 && rows[index - 1].bottom > row.top + 0.01)) {
        report('NATIVE_ANATOMY_CHANGED', shape, 'The title and metadata rows must remain separate and retain their profile order.');
      }
    }
    if ([STRUCTURE_PROFILE, SCENARIO_PROFILE].includes(template.id) && active(shape)) {
      const tiers = expectedTiers.map(tier => mapped('node', node.id, tier.role));
      if (tiers.every(active) && (tiers.some((tier, index) => index > 0 && localTierY(shape, tiers[index - 1]) >= localTierY(shape, tier))
        || tiers.slice(1).some(tier => tier.fontSize >= tiers[0].fontSize))) {
        report('NATIVE_ANATOMY_CHANGED', shape, 'The compact card requires a stronger name above responsibility and optional type/status rows.');
      }
    }
    const anatomy = (legacy ? ['type', 'name', 'responsibility'] : template.id === 'c4-2b' ? ['name', 'type', 'responsibility'] : ['name', 'responsibility', 'type']).map(role => mapped('node', node.id, role));
    if (![STRUCTURE_PROFILE, SCENARIO_PROFILE].includes(template.id) && !isDiagramPresentationProfile(template.id) && active(shape) && anatomy.every(active)
      && (!(localTierY(shape, anatomy[0]) < localTierY(shape, anatomy[1])
        && localTierY(shape, anatomy[1]) < localTierY(shape, anatomy[2]))
        || mapped('node', node.id, 'name').fontSize <= mapped('node', node.id, 'type').fontSize)) {
      report('NATIVE_ANATOMY_CHANGED', shape, legacy
        ? 'The saved pre-E2 card must retain type eyebrow → stronger name → responsibility.'
        : 'The saved card must retain its template-specific name, type and responsibility order.');
    }
    for (const role of ICON_ROLES) {
      const icon = mapped('node', node.id, role);
      if (active(icon)) {
        if (icon.containerId || icon.startBinding || icon.endBinding || icon.boundElements?.length
          || icon.startArrowhead || icon.endArrowhead) {
          report('ICON_BINDING_CHANGED', icon, 'Native role glyph parts must remain unbound node-group primitives.');
        }
        const reference = glyphReferences.get(node.id);
        const wanted = reference?.parts.get(role);
        if (template.id === ARCHIMATE_PROFILE && (icon.opacity !== 100 || icon.strokeStyle !== 'solid' || icon.strokeColor !== wanted?.strokeColor || icon.backgroundColor !== wanted?.backgroundColor || icon.strokeWidth !== wanted?.strokeWidth || icon.roundness?.type !== wanted?.roundness?.type)) report('ICON_SYMBOL_CHANGED', icon, 'Notation glyph parts must retain visible native styling.');
        if (role === 'icon-image' && (icon.fileId !== wanted?.fileId || icon.groupIds?.length !== 1
          || icon.status !== 'saved' || icon.crop != null || icon.scale?.[0] !== 1 || icon.scale?.[1] !== 1)) {
          report('ICON_CHANGED', icon, 'The image must preserve its canonical catalog reference and orientation.');
        }
        if (!sameCardGlyphPart(icon, wanted, shape, reference?.owner)) {
          report('ICON_GEOMETRY_CHANGED', icon, 'Native role glyph parts must retain their family topology and position inside the card icon slot. Move or proportionally resize the whole node group.');
        }
      }
    }
    if (active(shape) && shape.boundElements?.some(item => validBoundElement(item) && item.type === 'text')) {
      report('NODE_TEXT_BINDING_CHANGED', shape, 'Tiered native nodes do not use a bound node label.');
    }
    const endpointRole = model.layout?.family === 'sequence' ? 'lifeline' : 'shape';
    const endpoint = mapped('node', node.id, endpointRole);
    const expectedArrows = [...new Set(model.edges.filter(edge => edge.from === node.id || edge.to === node.id)
      .map(edge => mapped('edge', edge.id, 'arrow')).filter(active).map(arrow => arrow.id))]
      .map(id => ({ id, type: 'arrow' }));
    if (active(endpoint)) {
      if (!hasExactBindings(endpoint, expectedArrows) || endpoint.containerId || endpoint.startBinding || endpoint.endBinding) {
        report('NODE_BINDING_CHANGED', endpoint, 'A canonical node endpoint must contain exactly its model-defined label and relation bindings.');
      }
    }
    if (endpointRole === 'lifeline' && active(shape)) {
      if (!hasExactBindings(shape, []) || shape.containerId || shape.startBinding || shape.endBinding) {
        report('NODE_BINDING_CHANGED', shape, 'A sequence participant shape must remain separate from its lifeline relation bindings.');
      }
    }
    if (family === 'sequence') {
      for (const element of elements) {
        const mapping = element?.customData?.locusMap;
        if (!active(element) || mapping?.kind !== 'node' || mapping.semanticId !== node.id || !isActivitySpanRole(mapping.role)) continue;
        if (element.type !== 'rectangle') report('NODE_TYPE_CHANGED', element, 'A sequence activity span must remain an Excalidraw rectangle.');
        if (element.containerId || element.startBinding || element.endBinding || element.boundElements?.length) {
          report('NODE_BINDING_CHANGED', element, 'A sequence activity span must remain unbound.');
        }
        if (!validGeometry(element) || element.angle !== 0 || element.width <= 0 || element.height <= 0) {
          report('INVALID_GEOMETRY', element, 'A sequence activity span must retain positive unrotated geometry.');
        }
      }
    }
  }

  for (const edge of model.edges) {
    const arrow = mapped('edge', edge.id, 'arrow');
    const label = mapped('edge', edge.id, 'label');
    const labelMask = mapped('edge', edge.id, 'label-mask');
    const diagramProfile = isDiagramPresentationProfile(model.presentationProfile);
    if (!active(arrow)) {
      report('MISSING_EDGE_OCCURRENCE', arrow, `Edge ${edge.id} needs exactly one active canonical arrow occurrence.`);
      continue;
    }
    if (arrow.type !== 'arrow') report('EDGE_TYPE_CHANGED', arrow, 'A canonical relation occurrence must remain an arrow.');
    if (!validGeometry(arrow) || !Array.isArray(arrow.points) || arrow.points.length < 2
      || diagramProfile && arrow.points.length > 256
      || arrow.points.some(point => !Array.isArray(point) || point.length !== 2 || !point.every(Number.isFinite))) {
      report('INVALID_GEOMETRY', arrow, 'Mapped arrows need finite Excalidraw geometry and at least two route points.');
    }
    const start = mappingByElementId.get(arrow.startBinding?.elementId);
    const end = mappingByElementId.get(arrow.endBinding?.elementId);
    const endpointRole = model.layout?.family === 'sequence' ? 'lifeline' : 'shape';
    if (start?.kind !== 'node' || start.semanticId !== edge.from || start.role !== endpointRole
      || end?.kind !== 'node' || end.semanticId !== edge.to || end.role !== endpointRole) {
      report('EDGE_BINDING_CHANGED', arrow, 'The saved arrow bindings no longer run from the canonical source to the canonical target.');
    } else {
      for (const endpointId of [arrow.startBinding.elementId, arrow.endBinding.elementId]) {
        const endpoint = byId.get(endpointId);
        if (!active(endpoint) || !endpoint.boundElements?.some(item => validBoundElement(item) && item.type === 'arrow' && item.id === arrow.id)) {
          report('EDGE_BINDING_CHANGED', arrow, 'A canonical endpoint no longer contains the reciprocal arrow binding.');
          break;
        }
      }
    }
    const expectedStyle = nativeEdgeStyle(edge, model);
    const expectedArrowhead = expectedStyle.endArrowhead;
    if (model.presentationProfile === ARCHIMATE_PROFILE && (arrow.strokeStyle !== expectedStyle.strokeStyle || arrow.opacity !== 100 || arrow.strokeWidth !== expectedStyle.strokeWidth || arrow.strokeColor !== expectedStyle.strokeColor)) report('RELATION_SYMBOL_CHANGED', arrow, 'The relationship stroke pattern differs from its explicit notation.');
    if (family === 'sequence' && edge.messageKind === 'return' && arrow.strokeStyle !== 'dashed') {
      report('RELATION_SYMBOL_CHANGED', arrow, 'A sequence return message must retain a dashed stroke.');
    }
    if (family === 'sequence') {
      for (const dotRole of SEQUENCE_CONTACT_DOT_ROLES) {
        const dot = mapped('edge', edge.id, dotRole);
        if (!active(dot)) continue;
        if (dot.type !== 'ellipse') report('EDGE_TYPE_CHANGED', dot, 'A sequence contact dot must remain an Excalidraw ellipse.');
        if (dot.containerId || dot.startBinding || dot.endBinding || dot.boundElements?.length) {
          report('EDGE_BINDING_CHANGED', dot, 'A sequence contact dot must remain unbound.');
        }
        if (!validGeometry(dot) || dot.angle !== 0 || dot.width <= 0 || dot.height <= 0) {
          report('INVALID_GEOMETRY', dot, 'A sequence contact dot must retain positive unrotated geometry.');
        }
      }
    }
    if (arrow.startArrowhead != null || arrow.endArrowhead !== expectedArrowhead) {
      report(arrow.startArrowhead == null && arrow.endArrowhead != null ? 'RELATION_SYMBOL_CHANGED' : 'EDGE_DIRECTION_CHANGED', arrow,
        `A relation must retain exactly one ${expectedArrowhead} arrowhead at its canonical target.`);
    }
    if (diagramProfile) {
      if ((isModernProfile(model.presentationProfile) || legendReferencedRelationIds(model).has(edge.id))
        && (['strokeStyle', 'strokeColor', 'strokeWidth'].some(key => arrow[key] !== expectedStyle[key]) || arrow.opacity !== 100)) {
        report('LEGEND_OWNER_STYLE_CHANGED', arrow, 'The relation must retain its authored stroke treatment.');
      }
      if (arrow.opacity !== 100 || !visibleStroke(arrow)) report('EDGE_HIDDEN', arrow, 'A diagram relation arrow must remain effectively visible.');
      if (arrow.angle !== 0) report('EDGE_DIRECTION_CHANGED', arrow, 'Diagram relation arrows must remain unrotated so painted direction matches semantic direction.');
      if (sequenceCards && hasFiniteRoute(arrow)) {
        const onLifeline = (id, [x, y]) => {
          const line = mapped('node', id, 'lifeline');
          const header = mapped('node', id, 'shape');
          return active(header) && active(line) && validGeometry(line) && !line.angle && line.width > 0 && line.width <= 4
            && Math.abs(header.x + header.width / 2 - (line.x + line.width / 2)) <= 1
            && Math.abs(header.y + header.height - line.y) <= 1
            && Math.abs(arrow.x + x - (line.x + line.width / 2)) <= 1
            && arrow.y + y >= line.y && arrow.y + y <= line.y + line.height;
        };
        const validSequenceRoute = edge.from === edge.to
          ? isValidSelfSequencePoints(arrow.points)
          : isValidHorizontalSequencePoints(arrow.points);
        if (!validSequenceRoute
          || !onLifeline(edge.from, arrow.points[0]) || !onLifeline(edge.to, arrow.points.at(-1))) {
          report('EDGE_DIRECTION_CHANGED', arrow, 'The message must start and end on its declared participant lifelines.');
        }
      }
      if ((componentContains?.has(edge.id) || nestedComponentEdges?.has(edge.id)) && hasFiniteRoute(arrow)) {
        const sourceShape = mapped('node', edge.from, 'shape');
        const targetShape = mapped('node', edge.to, 'shape');
        const absPoints = arrow.points.map(([px, py]) => [arrow.x + px, arrow.y + py]);
        const [startX, startY] = absPoints[0];
        const [endX, endY] = absPoints.at(-1);
        const inBox = (x, y, box) => active(box) && validGeometry(box)
          && x >= box.x - 1 && x <= box.x + box.width + 1
          && y >= box.y - 1 && y <= box.y + box.height + 1;
        const onBoxBoundary = (x, y, box) => active(box) && validGeometry(box) && (
          ((Math.abs(x - box.x) <= 1 || Math.abs(x - (box.x + box.width)) <= 1) && y >= box.y - 1 && y <= box.y + box.height + 1)
          || ((Math.abs(y - box.y) <= 1 || Math.abs(y - (box.y + box.height)) <= 1) && x >= box.x - 1 && x <= box.x + box.width + 1)
        );
        if (componentContains?.has(edge.id)) {
          if (!inBox(startX, startY, sourceShape) || inBox(startX, startY, targetShape) || !onBoxBoundary(endX, endY, targetShape) || Math.hypot(endX - startX, endY - startY) < 1) {
            report('EDGE_DIRECTION_CHANGED', arrow, 'A containment relation must start inside its owner container outside the child and end on its child boundary.');
          }
          if (active(targetShape) && routeEntersBoxInterior(absPoints, targetShape, 1)) {
            report('ENDPOINT_CARD_CROSSING', arrow, 'A containment relation cannot enter the interior of its child card.');
          }
        } else {
          if (!onBoxBoundary(startX, startY, sourceShape) || !onBoxBoundary(endX, endY, targetShape)) {
            report('EDGE_DIRECTION_CHANGED', arrow, 'The painted ends must remain on the canonical source and target boundaries.');
          }
          const innerShape = boxContainsBox(targetShape, sourceShape) ? sourceShape : targetShape;
          if (active(innerShape) && routeEntersBoxInterior(absPoints, innerShape, 1)) {
            report('ENDPOINT_CARD_CROSSING', arrow, 'A nested component relation cannot enter the interior of its inner card.');
          }
        }
      }
      const groupId = edgeGroupId(edge), expected = relationLabelText(model, edge), visible = Boolean(expected);
      if (!Array.isArray(arrow.groupIds) || arrow.groupIds.length !== 1 || arrow.groupIds[0] !== groupId) report('EDGE_GROUP_CHANGED', arrow, 'The relation arrow must retain its canonical relation group.');
      if (hasFiniteRoute(arrow) && arrow.points.length <= 256 && arrow.angle === 0) {
        const sourceShape = mapped('node', edge.from, endpointRole), targetShape = mapped('node', edge.to, endpointRole);
        if (active(sourceShape) && active(targetShape) && sourceShape.angle === 0 && targetShape.angle === 0) {
        } else report('EDGE_DIRECTION_CHANGED', arrow, 'Diagram relation endpoint association requires active unrotated endpoint cards.');
      }
      const anchor = arrow.customData?.locusMapLabelAnchor;
      const validAnchor = anchor && Number.isFinite(anchor.at) && anchor.at >= 0.1 && anchor.at <= 0.9
        && ['above', 'below', 'left', 'right'].includes(anchor.side) && Number.isFinite(anchor.gap) && anchor.gap >= 8 && anchor.gap <= 24;
      if (visible && !validAnchor) {
        report('EDGE_LABEL_ANCHOR_CHANGED', arrow, 'A visible diagram relation needs a valid persisted label anchor.');
      }
      if (!visible) {
        if (active(label) || active(labelMask)) report('UNEXPECTED_EDGE_LABEL', active(label) ? label : labelMask, 'A hidden-label relation must not contain label or label-mask mappings.');
      } else if (!active(label) || !active(labelMask)) {
        report('MISSING_EDGE_LABEL', active(label) ? labelMask : label, `Edge ${edge.id} needs canonical label and label-mask mappings.`);
      } else {
        if (label.type !== 'text' || labelMask.type !== 'rectangle') report('EDGE_LABEL_TYPE_CHANGED', label, 'A diagram relation label needs text over its rectangle mask.');
        if (!validGeometry(label) || !validGeometry(labelMask) || !Number.isFinite(label.fontSize) || label.fontSize <= 0) report('INVALID_GEOMETRY', label, 'Mapped relation-label geometry and text size must be finite.');
        const wrappedCopy = typeof label.text === 'string' && !expected.includes('\n')
          && label.text.split('\n').length <= 3 && label.text.replaceAll('\n', ' ') === expected;
        if (!textMatches(label, expected) && !(wrappedCopy && label.originalText === label.text)) report('EDGE_LABEL_CHANGED', label, 'The saved relation label differs from the canonical canvas copy.');
        if (!textContrasts(label, labelMask.backgroundColor)) report('EDGE_LABEL_HIDDEN', label, 'Visible relation label text must remain opaque and visibly contrast with its mask.');
        if (labelMask.opacity !== 100 || labelMask.angle !== 0 || !opaqueFill(labelMask)) report('EDGE_LABEL_MASK_CHANGED', labelMask, 'The relation label mask must remain unrotated with an opaque solid fill.');
        for (const part of [arrow, labelMask, label]) if (!Array.isArray(part.groupIds) || part.groupIds.length !== 1 || part.groupIds[0] !== groupId) report('EDGE_GROUP_CHANGED', part, 'Relation arrow, mask and label must retain one canonical group.');
        if (label.containerId || label.startBinding || label.endBinding || label.boundElements?.length
          || labelMask.containerId || labelMask.startBinding || labelMask.endBinding || labelMask.boundElements?.length
          || arrow.boundElements?.some(item => item.type === 'text')) report('EDGE_LABEL_BINDING_CHANGED', label, 'Diagram relation labels are grouped and unbound.');
        if (label.angle !== 0 || !(labelMask.x <= label.x - 3 && labelMask.y <= label.y - 3
          && labelMask.x + labelMask.width >= label.x + label.width + 3
          && labelMask.y + labelMask.height >= label.y + label.height + 3)) report('EDGE_LABEL_MASK_CHANGED', labelMask, 'The relation label mask must cover its label with the required clearance.');
        if (paintOrder.get(labelMask.id) >= paintOrder.get(label.id)) report('EDGE_LABEL_HIDDEN', label, 'The opaque relation label mask must be painted before its label text.');
        for (const node of model.nodes) {
          const cover = mapped('node', node.id, 'shape');
          if (active(cover) && opaqueFill(cover) && paintOrder.get(cover.id) > paintOrder.get(label.id) && containsBox(cover, label)) report('EDGE_LABEL_HIDDEN', label, `The relation label is painted behind opaque node ${node.id}.`);
        }

      }
    } else if (!active(label)) report('MISSING_EDGE_LABEL', label, `Edge ${edge.id} needs one canonical label mapping.`);
    else {
      if (template.id === ARCHIMATE_PROFILE && (label.opacity !== 100 || label.strokeColor !== expectedStyle.strokeColor)) report('EDGE_TEXT_VISIBILITY_CHANGED', label, 'The action, guard and status label must retain visible canonical styling.');
      if (label.type !== 'text') report('EDGE_LABEL_TYPE_CHANGED', label, 'A canonical relation label must remain Excalidraw text.');
      if (!validGeometry(label) || !Number.isFinite(label.fontSize) || label.fontSize <= 0) {
        report('INVALID_GEOMETRY', label, 'Mapped relation-label geometry and text size must be finite.');
      }
      const expected = resolveEdgeAuthoredText(model, edge);
      const legacyEdge = hasEdgeCues(model)
        ? { ...edge, condition: model.layout.edgeCues.entries[edge.id]?.cue ?? edge.condition }
        : edge;
      const legacyOriginalText = legacyCe6cadaOriginalText(
        edgeLabel(legacyEdge, family), family === 'sequence' ? 42 : 28,
      );
      const matches = textMatches(label, expected, {
        legacyOriginalText,
        ...(hasEdgeCues(model) ? { cueModel: model, edge } : {}),
      });
      if (!matches) report(edgeTextDiagnostic(edge, label), label, 'The saved relation label, condition, or sequence number differs from the canonical model.');
      if (label.containerId !== arrow.id || !hasExactBindings(arrow, [{ id: label.id, type: 'text' }])
        || label.boundElements?.length || label.startBinding || label.endBinding) {
        report('EDGE_LABEL_BINDING_CHANGED', label, 'The canonical relation label is no longer bound to its arrow.');
      }
    }
  }

  if (model.layout?.family === 'component') {
    for (const edge of model.edges.filter(candidate => candidate.kind === 'contains')) {
      const parent = mapped('node', edge.from, 'shape');
      const child = mapped('node', edge.to, 'shape');
      if (active(parent) && active(child) && !containsBox(parent, child)) report('CONTAINMENT_CHANGED', child, 'The component is outside its model-defined owner boundary.');
    }
  }
  if (model.layout?.family === 'sequence') {
    let previous = -Infinity;
    for (const edge of [...model.edges].sort((left, right) => left.order - right.order)) {
      const arrow = mapped('edge', edge.id, 'arrow');
      if (!active(arrow)) continue;
      if (arrow.angle !== 0) {
        report('SEQUENCE_ROTATION_UNSUPPORTED', arrow, 'Sequence messages must remain unrotated so execution order is unambiguous.');
        continue;
      }
      const y = firstPointY(arrow);
      if (!Number.isFinite(y) || y <= previous) report('SEQUENCE_ORDER_CHANGED', arrow, 'Message rows must preserve canonical execution order.');
      previous = y;
    }
  }

  if (baselineScene !== undefined && !Array.isArray(baselineElements)) {
    report('INVALID_BASELINE_SCENE', null, 'The admitted live-edit baseline is not an Excalidraw scene.');
  } else if (baselineElements) {
    const baseline = mappingIndex(baselineElements);
    const baselineById = new Map(baselineElements.map(element => [element.id, element]));
    const baselineGuides = baselineElements.filter(element => active(element) && isGuideElement(model, element));
    const guideGroups = new Set(baselineGuides.flatMap(element => element.groupIds || []));
    for (const element of elements.filter(active)) {
      for (const groupId of Array.isArray(element.groupIds) ? element.groupIds : []) {
        if (guideGroups.has(groupId) && !baselineById.get(element.id)?.groupIds?.includes(groupId)) {
          report('GUIDE_GROUP_CHANGED', element, 'An admitted reading-guide group contains an unrelated element.');
        }
      }
      if (isGuideElement(model, element) && !baselineById.has(element.id) && !PORTABLE_ANNOTATION_TYPES.has(element.type)) {
        report('UNSUPPORTED_SEMANTIC_ELEMENT', element, 'Live edits cannot add structural reading-guide shapes outside the admitted guide.');
      }
    }
    for (const previous of baselineGuides) {
      const actual = byId.get(previous.id);
      if (!active(actual)) {
        report('MISSING_GUIDE_ELEMENT', actual, 'An admitted reading-guide element was removed.');
        continue;
      }
      if (actual.customData?.locusMap || actual.type !== previous.type) {
        report('GUIDE_TYPE_CHANGED', actual, 'An admitted reading-guide element changed type or acquired semantic mapping.');
      }
      for (const groupId of previous.groupIds || []) {
        if (!actual.groupIds?.includes(groupId)) report('GUIDE_GROUP_CHANGED', actual, 'An admitted reading-guide element left its guide group.');
      }
      if (actual.containerId || actual.startBinding || actual.endBinding || actual.boundElements?.length) {
        report('GUIDE_BINDING_CHANGED', actual, 'Reading-guide elements must remain unbound from the semantic graph.');
      }
      if (previous.type === 'text'
        && (actual.originalText !== previous.originalText || compact(actual.text) !== compact(previous.text))) {
        report('GUIDE_TEXT_CHANGED', actual, 'Live edits must preserve the admitted reading-guide text; native line reflow may vary.');
      }
      if (previous.type === 'arrow'
        && (actual.startArrowhead !== previous.startArrowhead || actual.endArrowhead !== previous.endArrowhead)) {
        report('GUIDE_SYMBOL_CHANGED', actual, 'Live edits must preserve the admitted reading-guide relation symbol.');
      }
      if (previous.type === 'text' && previous.id.endsWith(':label')) {
        const sampleId = `${previous.id.slice(0, -':label'.length)}:sample`;
        if (!sameKeyLabelAnchor(actual, previous, byId.get(sampleId), baselineById.get(sampleId))) {
          report('GUIDE_ASSOCIATION_CHANGED', actual, 'A reading-guide label must stay with its admitted sample.');
        }
      }
      if (ICON_ROLES.includes(previous.id.split(':').at(-1))) {
        const ownerId = `${previous.id.slice(0, previous.id.lastIndexOf(':'))}:sample`;
        if (!sameGlyphPart(actual, previous, byId.get(ownerId), baselineById.get(ownerId))) {
          report('GUIDE_SYMBOL_CHANGED', actual, 'An admitted reading-guide glyph must preserve its grouped topology.');
        }
      }
    }
    for (const node of model.nodes) {
      const owner = mapped('node', node.id, 'shape');
      const previousOwner = baseline.get(`node\u0000${node.id}\u0000shape`);
      for (const role of ICON_ROLES) {
        const actual = mapped('node', node.id, role);
        const previous = baseline.get(`node\u0000${node.id}\u0000${role}`);
        if (!active(actual) || !active(previous) || !active(owner) || !active(previousOwner)) continue;
        if (!sameCardGlyphPart(actual, previous, owner, previousOwner)) {
          report('ICON_GEOMETRY_CHANGED', actual, 'Live edits must preserve the admitted role glyph topology and its position under whole-node movement or proportional scaling.');
        }
      }
      const tiers = TIER_ROLES.map(role => [role, mapped('node', node.id, role), baseline.get(`node\u0000${node.id}\u0000${role}`)])
        .filter(([, actual, previous]) => active(actual) && active(previous) && active(owner) && active(previousOwner));
      for (let left = 0; left < tiers.length; left++) {
        for (let right = left + 1; right < tiers.length; right++) {
          const [, actualLeft, previousLeft] = tiers[left];
          const [, actualRight, previousRight] = tiers[right];
          const before = Math.sign(localTierY(previousOwner, previousLeft) - localTierY(previousOwner, previousRight));
          const after = Math.sign(localTierY(owner, actualLeft) - localTierY(owner, actualRight));
          if (before !== after) report('NATIVE_ANATOMY_CHANGED', owner, 'Live edits must preserve the admitted order of native text tiers.');
        }
      }
      const actualType = mapped('node', node.id, 'type'), actualName = mapped('node', node.id, 'name');
      const previousType = baseline.get(`node\u0000${node.id}\u0000type`), previousName = baseline.get(`node\u0000${node.id}\u0000name`);
      if ([actualType, actualName, previousType, previousName].every(active)
        && Math.sign(actualName.fontSize - actualType.fontSize) !== Math.sign(previousName.fontSize - previousType.fontSize)) {
        report('NATIVE_ANATOMY_CHANGED', owner, 'Live edits must preserve the admitted native text-size hierarchy.');
      }
    }
    if (family === 'sequence') {
      for (const previous of baselineElements) {
        const prevMapping = previous?.customData?.locusMap;
        if (!active(previous) || !prevMapping || !isSequenceMarkerRole(prevMapping.role)) continue;
        const actual = mapped(prevMapping.kind, prevMapping.semanticId, prevMapping.role);
        if (!active(actual)) {
          report(
            prevMapping.kind === 'node' ? 'MISSING_NODE_PART' : 'MISSING_EDGE_PART',
            actual ?? previous,
            `Sequence marker ${prevMapping.kind}:${prevMapping.semanticId}:${prevMapping.role} cannot be deleted during edit/save.`,
          );
        }
      }
    }
  }
  if (hasEdgeCues(model)) diagnostics.push(...inspectCueLayout(model, sceneOrElements).diagnostics);
  const valid = diagnostics.every(diagnostic => diagnostic.severity === 'warning');
  return { valid, diagnostics, ...(includeGeometry && valid ? {presentationGeometry:geometryInspection.verifiedGeometry,saveGeometry:geometryInspection.saveGeometry} : {}) };
}

/** Rewrite only already-admitted authored text to the current canonical form.
 * The caller owns a detached save snapshot; element geometry is untouched. */
export function normalizeSavedAuthoredText(model, scene, { sourceDescription } = {}) {
  requireCueAdmission(model);
  if (isDrawSceneProfile(model.presentationProfile)) return scene;
  const template = sceneCardTemplate(scene);
  const edges = new Map(model.edges.map(edge => [edge.id, edge]));
  const list = elementsOf(scene) || [];
  const pageParts = protectedSceneParts(list.some(element => isPageLegendElement(model, element)) ? model : modelWithoutPageLegend(model));
  for (const element of list) {
    const mapping = element?.customData?.locusMap;
    if (element?.type === 'text' && mapping?.kind === 'edge' && mapping.role === 'label') {
      const edge = edges.get(mapping.semanticId);
      // Native reflow reads originalText. Preserve admitted diagram line breaks in the scene.
      if (edge) element.originalText = isDiagramPresentationProfile(model.presentationProfile)
        ? element.text : resolveEdgeDisplay(model, edge);
    } else if (element?.type === 'text' && mapping?.kind === 'page') {
      const part = pageParts.get(element.id);
      if (part?.text !== undefined) element.originalText = part.text;
    } else if (element?.type === 'text' && !mapping && isGuideElement(model, element)) {
      const source = guideTextSource(model, element.id, { template, sourceDescription });
      if (source !== undefined) element.originalText = source;
    }
  }
  return scene;
}

/** Resolve cards only after the saved-scene semantic gate succeeds. */
export function resolveSavedSemanticSelection(model, sceneOrElements, selectedIds, options) {
  const result = inspectSavedSemanticScene(model, sceneOrElements, options);
  if (!result.valid) return { ...result, nodeIds: [], edgeIds: [] };
  const ids = new Set(Array.isArray(selectedIds) || selectedIds instanceof Set
    ? selectedIds
    : Object.keys(selectedIds || {}).filter(id => selectedIds[id]));
  const elements = elementsOf(sceneOrElements);
  const drawScene = isDrawSceneProfile(model?.presentationProfile);
  const groupMappings = drawScene ? new Map() : null;
  if (drawScene) {
    for (const element of elements) {
      if (!active(element)) continue;
      const mapping = element.customData?.locusMap;
      if (!mapping || (mapping.kind !== 'node' && mapping.kind !== 'edge')) continue;
      const targetKey = `${mapping.kind}\u0000${mapping.semanticId}`;
      for (const groupId of Array.isArray(element.groupIds) ? element.groupIds : []) {
        let targets = groupMappings.get(groupId);
        if (!targets) {
          targets = new Set();
          groupMappings.set(groupId, targets);
        }
        targets.add(targetKey);
      }
    }
  }
  const nodeIds = new Set(), edgeIds = new Set();
  for (const element of elements) {
    if (!active(element) || !ids.has(element.id)) continue;
    const mapping = element.customData?.locusMap;
    if (mapping?.kind === 'node') { nodeIds.add(mapping.semanticId); continue; }
    if (mapping?.kind === 'edge') { edgeIds.add(mapping.semanticId); continue; }
    if (drawScene && Array.isArray(element.groupIds) && element.groupIds.length) {
      for (const groupId of element.groupIds) {
        const targets = groupMappings.get(groupId);
        if (targets?.size === 1) {
          const [kind, semanticId] = [...targets][0].split('\u0000');
          if (kind === 'node') nodeIds.add(semanticId);
          else if (kind === 'edge') edgeIds.add(semanticId);
          break;
        }
      }
    }
  }
  return { ...result, nodeIds: [...nodeIds].sort(), edgeIds: [...edgeIds].sort() };
}
