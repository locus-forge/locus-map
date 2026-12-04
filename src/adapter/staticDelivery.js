import { hasHandwrittenText, handwrittenElement } from '@locus-forge/locus-draw/scene';
import { STRUCTURE_PROFILE, SCENARIO_PROFILE } from '../contract/presentationProfile.js';
import { sceneCardTemplate } from './cards/template.js';
import { normalizeConvertedElements } from './conversion.js';
import { createGuideSkeleton, guideElementId, isGuideElement } from './presentation.js';
import { inspectSavedSemanticScene } from './semanticAdmission.js';

export const STATIC_DELIVERY_PROFILES = Object.freeze(['c4-2b', STRUCTURE_PROFILE, SCENARIO_PROFILE]);
export const STATIC_EXPORT = Object.freeze({ scale: 1, padding: 10, guideLanguage: 'en' });

export class StaticDeliveryError extends Error {
  constructor(message, diagnostics) {
    super(message);
    this.name = 'StaticDeliveryError';
    this.diagnostics = diagnostics;
  }
}

const active = element => element && !element.isDeleted;
const exact = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const mapping = element => element?.customData?.locusMap;
const GUIDE_APPEARANCE = Object.freeze(['opacity', 'fillStyle', 'strokeWidth', 'strokeStyle', 'roughness', 'strokeColor', 'backgroundColor']);
const GUIDE_TEXT_APPEARANCE = Object.freeze(['fontSize', 'fontFamily', 'textAlign', 'verticalAlign']);
const boundsOf = element => {
  if (Array.isArray(element.points) && element.points.length) {
    const xs = element.points.map(point => element.x + point[0]);
    const ys = element.points.map(point => element.y + point[1]);
    return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
  }
  return { left: element.x, top: element.y, right: element.x + element.width, bottom: element.y + element.height };
};
const finiteBounds = elements => elements.map(boundsOf).filter(bounds => Object.values(bounds).every(Number.isFinite));
const combinedBounds = elements => {
  const bounds = finiteBounds(elements);
  return bounds.length ? {
    left: Math.min(...bounds.map(value => value.left)),
    top: Math.min(...bounds.map(value => value.top)),
    right: Math.max(...bounds.map(value => value.right)),
    bottom: Math.max(...bounds.map(value => value.bottom)),
  } : null;
};
const overlaps = (left, right) => left.left < right.right && right.left < left.right
  && left.top < right.bottom && right.top < left.bottom;

function fail(code, path, message, diagnostics = []) {
  throw new StaticDeliveryError(message, [{ code, path, message }, ...diagnostics]);
}

function installedProfile(scene) {
  try { return sceneCardTemplate(scene).id; }
  catch (error) { fail('STATIC_PRESENTATION_CHANGED', '/elements', error.message); }
}

function admitted(model, scene, options, path) {
  const result = inspectSavedSemanticScene(model, scene, options);
  if (!result.valid) fail('STATIC_SCENE_INVALID', path, 'Static delivery requires admitted source and export scenes.', result.diagnostics);
}

/** Verify P against S without treating the added guide as an interactive edit. */
export function inspectStaticDeliveryScene(model, sourceScene, exportScene, { sourceDescription, guideLanguage = STATIC_EXPORT.guideLanguage } = {}) {
  const source = structuredClone(sourceScene), delivered = structuredClone(exportScene);
  admitted(model, source, { sourceDescription }, '/sourceScene');
  const sourceGuide = source.elements.filter(element => active(element) && isGuideElement(model, element));
  const profile = installedProfile(source);
  const target = STATIC_DELIVERY_PROFILES.includes(profile);
  const sourceGraph = source.elements.filter(element => !isGuideElement(model, element));
  const nodeNameSizes = sourceGraph.filter(element => active(element) && element.type === 'text'
    && mapping(element)?.kind === 'node' && mapping(element).role === 'name').map(element => element.fontSize);
  const guideBoxes = new Map(sourceGraph.filter(element => active(element) && mapping(element)?.kind === 'node'
    && mapping(element).role === 'shape').map(element => [mapping(element).semanticId, {
    x: element.x, y: element.y, width: element.width, height: element.height,
  }]));
  admitted(model, delivered, { sourceDescription, ...(sourceGuide.length || !target ? {} : {
    guideLanguage,
    guidePlacement: 'above',
    minimumFontSize: nodeNameSizes.length ? Math.max(...nodeNameSizes) : 0,
    guideBoxes,
    guideGraphElements: sourceGraph,
  }) }, '/exportScene');

  if (!exact(source.appState, delivered.appState) || !exact(source.files, delivered.files)) {
    fail('STATIC_SCENE_CHANNEL_CHANGED', '/exportScene', 'Static composition may add guide elements only; app state and files must remain unchanged.');
  }
  const deliveredGraph = delivered.elements.filter(element => !isGuideElement(model, element));
  if (!exact(sourceGraph, deliveredGraph)) {
    fail('STATIC_GRAPH_CHANGED', '/exportScene/elements', 'Static composition changed graph elements, order, bindings, or presentation.');
  }

  const deliveredGuide = delivered.elements.filter(element => active(element) && isGuideElement(model, element));
  if (!target || sourceGuide.length) {
    if (!exact(source.elements, delivered.elements)) fail('STATIC_GUIDE_DUPLICATED', '/exportScene/elements', 'A non-target or already guided scene must be exported unchanged.');
    return { valid: true, profile, guideAdded: false };
  }
  if (!deliveredGuide.length) fail('STATIC_GUIDE_MISSING', '/exportScene/elements', 'The target static export requires one complete native guide.');

  const minimumName = nodeNameSizes.length ? Math.max(...nodeNameSizes) : 0;
  const canonicalGuide = createGuideSkeleton(model, guideBoxes, sourceGraph, {
    template: sceneCardTemplate(source), sourceDescription, guideLanguage,
    guidePlacement: 'above', minimumFontSize: minimumName,
  });
  const deliveredGuideById = new Map(deliveredGuide.map(element => [element.id, element]));
  if (deliveredGuide.some(element => element.angle !== 0)) {
    fail('STATIC_GUIDE_ANGLE', '/exportScene/elements', 'Every element in a newly composed static guide must retain its canonical zero angle.');
  }
  const handwritten = hasHandwrittenText(sourceGraph);
  for (const part of canonicalGuide) {
    const expected = handwritten ? handwrittenElement(part) : part;
    const actual = deliveredGuideById.get(expected.id);
    const keys = expected.type === 'text' ? [...GUIDE_APPEARANCE, ...GUIDE_TEXT_APPEARANCE] : GUIDE_APPEARANCE;
    if (!actual || keys.some(key => !exact(actual[key], expected[key]))
        || Object.hasOwn(expected, 'roundness') && !exact(actual.roundness, expected.roundness)) {
      fail('STATIC_GUIDE_APPEARANCE', `/exportScene/elements/${JSON.stringify(expected.id)}`, 'The static guide must retain its visible canonical appearance.');
    }
  }

  const graphBounds = finiteBounds(deliveredGraph.filter(active));
  const guideBounds = finiteBounds(deliveredGuide);
  if (!graphBounds.length || !guideBounds.length
      || Math.max(...guideBounds.map(bounds => bounds.bottom)) >= Math.min(...graphBounds.map(bounds => bounds.top))) {
    fail('STATIC_GUIDE_PLACEMENT', '/exportScene/elements', 'The static guide must be a separate block above the complete graph.');
  }
  const deliveredNodeNameSizes = deliveredGraph.filter(element => active(element) && element.type === 'text'
    && mapping(element)?.kind === 'node' && mapping(element).role === 'name').map(element => element.fontSize);
  const guideText = deliveredGuide.filter(element => element.type === 'text');
  const titleId = guideElementId(model, 'title');
  const questionId = guideElementId(model, 'scope');
  const title = guideText.find(element => element.id === titleId);
  const question = guideText.find(element => element.id === questionId);
  const legend = deliveredGuide.filter(element => ![titleId, questionId].includes(element.id));
  const remaining = guideText.filter(element => element.id !== titleId);
  const deliveredMinimumName = deliveredNodeNameSizes.length ? Math.max(...deliveredNodeNameSizes) : 0;
  if (!title || title.fontSize <= deliveredMinimumName || remaining.some(element => element.fontSize < deliveredMinimumName)) {
    fail('STATIC_GUIDE_TEXT_SIZE', '/exportScene/elements', 'Guide text must not be smaller than node names, and its title must be larger.');
  }
  const titleBounds = title && boundsOf(title), questionBounds = question && boundsOf(question);
  const legendBounds = finiteBounds(legend);
  const legendTop = legendBounds.length ? Math.min(...legendBounds.map(bounds => bounds.top)) : null;
  if (!titleBounds || legendTop == null
      || questionBounds && (titleBounds.bottom >= questionBounds.top || questionBounds.bottom >= legendTop)
      || !questionBounds && titleBounds.bottom >= legendTop) {
    fail('STATIC_GUIDE_ORDER', '/exportScene/elements', 'The static guide must place its title, optional question, and legend in separate top-to-bottom sections.');
  }

  const groupPrefix = `${guideElementId(model, 'key')}:`;
  const legendGroups = new Map();
  for (const element of deliveredGuide) {
    const groupId = element.groupIds?.find(id => id.startsWith(groupPrefix) && id.endsWith(':group'));
    if (groupId) legendGroups.set(groupId, [...(legendGroups.get(groupId) ?? []), element]);
  }
  const groupBounds = [];
  for (const [groupId, elements] of legendGroups) {
    const prefix = groupId.slice(0, -':group'.length);
    const sampleBounds = combinedBounds(elements.filter(element => element.id !== `${prefix}:label`));
    const labelBounds = combinedBounds(elements.filter(element => element.id === `${prefix}:label`));
    const verticalAssociation = sampleBounds && labelBounds
      && sampleBounds.top <= labelBounds.bottom && labelBounds.top <= sampleBounds.bottom;
    const gap = sampleBounds && labelBounds ? labelBounds.left - sampleBounds.right : Infinity;
    if (!verticalAssociation || gap < 0 || gap > 24) {
      fail('STATIC_GUIDE_ASSOCIATION', `/exportScene/elements/${JSON.stringify(groupId)}`, 'Each legend sample must remain beside its own label.');
    }
    groupBounds.push([groupId, combinedBounds(elements)]);
  }
  for (let left = 0; left < groupBounds.length; left += 1) {
    for (let right = left + 1; right < groupBounds.length; right += 1) {
      if (overlaps(groupBounds[left][1], groupBounds[right][1])) {
        fail('STATIC_GUIDE_OVERLAP', '/exportScene/elements', 'Legend groups in a newly composed static guide must not overlap.');
      }
    }
  }
  return { valid: true, profile, guideAdded: true };
}

/** Compose P from the already-built S; only the guide goes through official conversion. */
export async function createStaticDeliveryScene(model, scene, {
  sourceDescription,
  guideLanguage = STATIC_EXPORT.guideLanguage,
  convertElements,
} = {}) {
  const source = structuredClone(scene);
  admitted(model, source, { sourceDescription }, '/sourceScene');
  const profile = installedProfile(source);
  const existingGuide = source.elements.some(element => active(element) && isGuideElement(model, element));
  if (!STATIC_DELIVERY_PROFILES.includes(profile) || existingGuide) {
    const result = structuredClone(source);
    inspectStaticDeliveryScene(model, source, result, { sourceDescription, guideLanguage });
    return result;
  }

  const boxes = new Map();
  const nodeNameSizes = [];
  for (const element of source.elements.filter(active)) {
    const owner = mapping(element);
    if (owner?.kind === 'node' && owner.role === 'shape') boxes.set(owner.semanticId, {
      x: element.x, y: element.y, width: element.width, height: element.height,
    });
    if (element.type === 'text' && owner?.kind === 'node' && owner.role === 'name') nodeNameSizes.push(element.fontSize);
  }
  if (boxes.size !== model.nodes.length || nodeNameSizes.length !== model.nodes.length) {
    fail('STATIC_GRAPH_INCOMPLETE', '/sourceScene/elements', 'Static composition requires every admitted node shape and name from the built scene.');
  }
  const skeleton = createGuideSkeleton(model, boxes, source.elements, {
    template: sceneCardTemplate(source), sourceDescription, guideLanguage,
    guidePlacement: 'above', minimumFontSize: Math.max(...nodeNameSizes),
  });
  const convert = convertElements ?? (await import('@excalidraw/excalidraw')).convertToExcalidrawElements;
  const styled = hasHandwrittenText(source.elements) ? skeleton.map(element => handwrittenElement(element)) : skeleton;
  const guide = normalizeConvertedElements(convert(styled, { regenerateIds: false }), styled);
  const result = { ...source, elements: [...guide, ...source.elements] };
  inspectStaticDeliveryScene(model, source, result, { sourceDescription, guideLanguage });
  return result;
}
