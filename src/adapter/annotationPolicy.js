import { mappingVersionForView } from '../contract/documentVersions.js';
import { matchesPresentationFont } from '@locus-forge/locus-draw/scene';
import {pageGeometry} from '@locus-forge/locus-draw/geometry';
import { ARCHIMATE_PROFILE } from '../contract/archimateNotation.js';
import { isDiagramPresentationProfile } from '../contract/diagramPresentation.js';
import {
  SCENARIO_PROFILE,
  STRUCTURE_PROFILE,
} from '../contract/presentationProfile.js';
import {
  contextualCardTemplate,
  sceneCardTemplate,
} from './cards/template.js';
import { sameGlyphPart, sameKeyLabelAnchor } from './glyphDrift.js';
import { layoutModel, legacyCe6cadaGuideWidth, nodeSize } from './layout.js';
import { matchesNativeText } from './nativePresentation.js';
import {
  createGuideSkeleton,
  guideTextSource,
  isGuideElement,
  legacyCe6cadaOriginalText,
} from './presentation.js';

export const PORTABLE_ANNOTATION_TYPES = new Set([
  'text',
  'line',
  'freedraw',
]);
const ICON_ROLES = ['icon-body', 'icon-detail', 'icon-tab', 'icon-badge', 'card-outline', 'card-cap'];

const active = (element) => element && !element.isDeleted;
const validBoundElement = (value) =>
  value &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  typeof value.id === 'string' &&
  (value.type === 'arrow' || value.type === 'text');
const hasBindings = (element) =>
  element.containerId != null ||
  element.startBinding != null ||
  element.endBinding != null ||
  (Array.isArray(element.boundElements) && element.boundElements.length > 0);
const sameFields = (actual, expected, keys) =>
  keys.every((key) => (actual[key] ?? null) === (expected[key] ?? null));
const denseFinitePoint = (points, index) => Object.hasOwn(points, index)
  && Array.isArray(points[index]) && points[index].length === 2
  && [0, 1].every(axis => Object.hasOwn(points[index], axis) && Number.isFinite(points[index][axis]));
const hasFiniteRoute = (element) => Array.isArray(element?.points) && element.points.length >= 2
  && element.points.every((point) => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite));
const sameGuideArrowRoute = (actual, expected) => {
  if (!hasFiniteRoute(actual) || !hasFiniteRoute(expected) || actual.points.length !== expected.points.length) return false;
  const width = (element) => element.width
    ?? Math.max(...element.points.map((point) => point[0])) - Math.min(...element.points.map((point) => point[0]));
  const actualWidth = width(actual), expectedWidth = width(expected);
  if (!Number.isFinite(actualWidth) || !Number.isFinite(expectedWidth) || actualWidth <= 0 || expectedWidth <= 0) return false;
  const scale = actualWidth / expectedWidth;
  return actual.points.every((point, index) => point.every((value, axis) =>
    Math.abs(value - expected.points[index][axis] * scale) <= 0.75));
};

function guideLayout(model, template) {
  const family = model.layout?.family;
  if (['semantic', 'decision'].includes(family)) {
    const boxes = new Map(
      model.nodes.map((node, index) => [
        node.id,
        {
          x: index * 160,
          y: 0,
          ...nodeSize(node, family, template.id === undefined, template),
        },
      ]),
    );
    return { boxes, width: legacyCe6cadaGuideWidth(model) };
  }
  const layout = layoutModel(model, undefined, {
    legacy: template.id === undefined,
    template,
  });
  const values = [...layout.boxes.values()];
  return {
    boxes: layout.boxes,
    width: Math.max(
      380,
      Math.min(
        1100,
        Math.max(...values.map((box) => box.x + box.width)) -
          Math.min(...values.map((box) => box.x)),
      ),
    ),
  };
}

/** Build exact guide descriptors without trusting a guide-shaped document ID. */
export function canonicalGuidePolicy(model, elements) {
  if (!Array.isArray(model?.nodes) || model.nodes.length === 0) return null;
  const hasGuide = elements.some(
    (element) =>
      typeof element?.id === 'string' && isGuideElement(model, element),
  );
  let template;
  try {
    template = contextualCardTemplate(model, sceneCardTemplate(elements));
  } catch {
    return null;
  }
  if (
    !hasGuide &&
    ([
      'c4-2b',
      STRUCTURE_PROFILE,
      SCENARIO_PROFILE,
    ].includes(template.id) || isDiagramPresentationProfile(template.id))
  ) {
    return {
      elements: new Map(),
      elementIds: new Set(),
      groupIds: new Set(),
      template,
      guideWidth: 0,
    };
  }
  try {
    const { boxes, width } = guideLayout(model, template);
    const guide = createGuideSkeleton(model, boxes, [], {
      legacy: template.id === undefined,
      template,
    });
    return {
      elements: new Map(guide.map((element) => [element.id, element])),
      elementIds: new Set(guide.map((element) => element.id)),
      groupIds: new Set(guide.flatMap((element) => element.groupIds ?? [])),
      template,
      guideWidth: width,
    };
  } catch {
    return null;
  }
}

export function matchesCanonicalGuideText(
  model,
  actual,
  expected,
  { template, guideWidth, sourceDescription, guideLanguage } = {},
) {
  const source = guideTextSource(model, expected.id, {
    template,
    sourceDescription,
    guideLanguage,
  });
  const label = expected.id.endsWith(':label');
  const limit = label
    ? Math.max(8, Math.floor((guideWidth - 44) / 8))
    : Math.floor(guideWidth / (expected.fontSize * 0.65));
  const legacyOriginalText = legacyCe6cadaOriginalText(source, limit, label);
  return (
    (actual.originalText === source ||
      actual.originalText === legacyOriginalText) &&
    matchesNativeText(actual.text, source)
  );
}

export function inspectCanonicalGuide(model, element, expected, context) {
  const groupChanged = (expected.groupIds ?? []).some(
    (groupId) => !element.groupIds?.includes(groupId),
  );
  const textChanged =
    expected.type === 'text' &&
    !matchesCanonicalGuideText(model, element, expected, context);
  const archimatePaintChanged = context.template?.id === ARCHIMATE_PROFILE
    && !sameFields(element, expected, [
      'opacity',
      'strokeColor',
      'strokeWidth',
      'strokeStyle',
      'backgroundColor',
    ]);
  const archimateRoundnessChanged = context.template?.id === ARCHIMATE_PROFILE
    && expected.type === 'rectangle'
    && element.roundness?.type !== expected.roundness?.type;
  const arrowSymbolChanged =
    expected.type === 'arrow' &&
    (element.startArrowhead !== expected.startArrowhead ||
      element.endArrowhead !== expected.endArrowhead ||
      (context.template?.id === ARCHIMATE_PROFILE &&
        element.strokeStyle !== expected.strokeStyle));
  const routeChanged = expected.type === 'arrow'
    && (!hasFiniteRoute(element) || !sameGuideArrowRoute(element, expected));
  let associationChanged = false, glyphChanged = false;
  if (expected.type === 'text' && expected.id.endsWith(':label')) {
    const sampleId = `${expected.id.slice(0, -':label'.length)}:sample`;
    associationChanged = !sameKeyLabelAnchor(
      element,
      expected,
      context.actualElements?.get(sampleId),
      context.guideElements?.get(sampleId),
    );
  }
  if (ICON_ROLES.includes(expected.id.split(':').at(-1))) {
    const ownerId = `${expected.id.slice(0, expected.id.lastIndexOf(':'))}:sample`;
    glyphChanged = !sameGlyphPart(
      element,
      expected,
      context.actualElements?.get(ownerId),
      context.guideElements?.get(ownerId),
    );
  }
  const mappingChanged = element.customData?.locusMap !== undefined;
  const typeChanged = element.type !== expected.type;
  const bound = hasBindings(element);
  return {
    accepted:
      active(element) &&
      !mappingChanged &&
      !typeChanged &&
      !groupChanged &&
      !bound &&
      !textChanged &&
      !archimatePaintChanged &&
      !archimateRoundnessChanged &&
      !arrowSymbolChanged &&
      !routeChanged &&
      !associationChanged &&
      !glyphChanged,
    mappingChanged,
    typeChanged,
    groupChanged,
    bound,
    textChanged,
    archimatePaintChanged,
    archimateRoundnessChanged,
    arrowSymbolChanged,
    routeChanged,
    associationChanged,
    glyphChanged,
  };
}

function exactPageMapping(model, mapping, part) {
  return (
    mapping &&
    typeof mapping === 'object' &&
    !Array.isArray(mapping) &&
    Object.keys(mapping).sort().join(',') ===
      'kind,modelId,role,semanticId,version' &&
    mapping.version === mappingVersionForView(model) &&
    mapping.modelId === model.id &&
    mapping.kind === 'page' &&
    mapping.semanticId === part.semanticId &&
    mapping.role === part.role
  );
}

function inspectPart(model, element, part, expectedStyle) {
  const mapping = element.customData?.locusMap;
  const mappingChanged = part.mapped
    ? !exactPageMapping(model, mapping, part)
    : mapping !== undefined;
  const groupChanged = part.mapped
    ? !Array.isArray(element.groupIds) ||
      element.groupIds.length !== 1 ||
      element.groupIds[0] !== part.groupId
    : !Array.isArray(element.groupIds) ||
      !element.groupIds.includes(part.groupId);
  const textChanged =
    part.text !== undefined &&
    (element.originalText !== part.text ||
      !matchesNativeText(element.text, part.text));
  const textStyleChanged =
    part.mapped &&
    part.type === 'text' &&
    (!sameFields(element, part, ['fontSize', 'lineHeight']) || !matchesPresentationFont(element.fontFamily, part.fontFamily));
  const geometryChanged =
    !['x', 'y', 'width', 'height', 'angle'].every(key => Number.isFinite(element[key]))
    || (part.area ? element.width <= 0 || element.height <= 0
      : element.width < 0 || element.height < 0);
  const sampleExtentTolerance = part.sample?.type === 'arrow' ? 0.01 : 0.25;
  const sampleChanged = part.sample && (
    !sameFields(element, part.sample, [
      'strokeColor',
      'backgroundColor',
      'strokeStyle',
      'strokeWidth',
      'opacity',
      'startArrowhead',
      'endArrowhead',
    ])
    || Math.abs(element.width - part.sample.width) > sampleExtentTolerance
    || Math.abs(element.height - (part.sample.height || 0)) > sampleExtentTolerance
    || part.sample.type === 'arrow' && !pageGeometry.matchesRelationSample(element, part.sample)
  );
  const styleChanged =
    expectedStyle &&
    (!sameFields(element, expectedStyle, [
      'strokeStyle',
      'strokeColor',
      'backgroundColor',
    ]) ||
      element.opacity !== 100 ||
      (expectedStyle.roundness?.type ?? null) !==
        (element.roundness?.type ?? null));
  const typeChanged = element.type !== part.type;
  const bound = hasBindings(element);
  const angleChanged = part.mapped && element.angle !== 0;
  return {
    accepted:
      active(element) &&
      !mappingChanged &&
      !typeChanged &&
      !groupChanged &&
      !bound &&
      !textChanged &&
      !textStyleChanged &&
      !geometryChanged &&
      !sampleChanged &&
      !styleChanged &&
      !angleChanged,
    mappingChanged,
    typeChanged,
    groupChanged,
    bound,
    textChanged,
    textStyleChanged,
    geometryChanged,
    sampleChanged,
    styleChanged,
    angleChanged,
  };
}

/** Classify Map's non-positional policy before semantic repair effects. */
export function inspectPortableUnmappedElement(
  model,
  element,
  {
    guideElements = new Map(),
    guideGroupIds = new Set(),
    guideWidth = 0,
    template,
    actualElements = new Map(),
    sourceDescription,
    guideLanguage,
    areaParts = new Map(),
    protectedParts = new Map(),
    partStyles = new Map(),
    nodeGroups = new Map(),
    edgeGroups = new Map(),
  } = {},
) {
  const validElement =
    element && typeof element === 'object' && typeof element.id === 'string';
  if (!validElement)
    return { accepted: false, commonAccepted: false, handled: true };
  const mapping = element.customData?.locusMap;
  const expectedGuide = guideElements.get(element.id);
  const part = protectedParts.get(element.id) ?? areaParts.get(element.id);
  const staleDeletedPage =
    mapping?.kind === 'page' &&
    !active(element) &&
    !protectedParts.has(element.id);
  const frameChanged = element.type === 'frame' || element.frameId != null;
  const presentationChanged =
    !staleDeletedPage &&
    element.customData?.locusMapPresentation !== undefined &&
    (mapping?.kind !== 'node' || mapping.role !== 'shape');
  const labelAnchorChanged =
    element.customData?.locusMapLabelAnchor !== undefined &&
    (mapping?.kind !== 'edge' || mapping.role !== 'arrow');
  const autoRouteChanged =
    element.customData && Object.hasOwn(element.customData, 'locusMapAutoRoute') &&
    (element.type !== 'arrow' || mapping?.kind !== 'edge' || mapping.role !== 'arrow');
  const groupGeometryChanged =
    element.customData?.locusMapGroupGeometry !== undefined &&
    !(part?.mapped && mapping?.kind === 'page');
  const malformedGroups =
    !staleDeletedPage &&
    element.groupIds != null &&
    !Array.isArray(element.groupIds);
  const malformedBinding =
    !staleDeletedPage &&
    element.boundElements != null &&
    (!Array.isArray(element.boundElements) ||
      element.boundElements.some((value) => !validBoundElement(value)));
  let reservedGroupChanged = false;
  if (!staleDeletedPage && Array.isArray(element.groupIds)) {
    const protectedGroups = new Map(
      [...protectedParts.values(), ...areaParts.values()].map((candidate) => [
        candidate.groupId,
        candidate,
      ]),
    );
    for (const groupId of element.groupIds) {
      if (
        guideGroupIds.has(groupId) &&
        !expectedGuide?.groupIds?.includes(groupId)
      )
        reservedGroupChanged = true;
      const nodeId = nodeGroups.get(groupId);
      if (
        nodeId !== undefined &&
        (!mapping || mapping.kind !== 'node' || mapping.semanticId !== nodeId)
      )
        reservedGroupChanged = true;
      const edgeId = edgeGroups.get(groupId);
      if (
        edgeId !== undefined &&
        (!mapping || mapping.kind !== 'edge' || mapping.semanticId !== edgeId)
      )
        reservedGroupChanged = true;
      if (protectedGroups.has(groupId) && part?.groupId !== groupId)
        reservedGroupChanged = true;
    }
  }
  const commonAccepted =
    !frameChanged &&
    !presentationChanged &&
    !labelAnchorChanged &&
    !autoRouteChanged &&
    !groupGeometryChanged &&
    !malformedGroups &&
    !malformedBinding &&
    !reservedGroupChanged;
  const common = {
    commonAccepted,
    frameChanged,
    presentationChanged,
    malformedBinding,
  };
  if (expectedGuide) {
    const guide = inspectCanonicalGuide(model, element, expectedGuide, {
      template,
      guideWidth,
      sourceDescription,
      guideLanguage,
      actualElements,
      guideElements,
    });
    return {
      accepted: commonAccepted && guide.accepted,
      ...common,
      handled: true,
      canonicalGuide: true,
    };
  }
  if (part) {
    const descriptor = inspectPart(
      model,
      element,
      part,
      partStyles.get(element.id),
    );
    return {
      accepted: commonAccepted && descriptor.accepted,
      ...common,
      handled: true,
      canonicalPart: true,
    };
  }
  const unknownGuide = isGuideElement(model, element);
  const unknownArea = element.id.startsWith('lm:area:');
  if (mapping || staleDeletedPage) {
    return {
      accepted: commonAccepted,
      ...common,
      handled: false,
    };
  }
  if (!active(element)) {
    return {
      accepted: commonAccepted,
      ...common,
      handled: true,
      inactive: true,
    };
  }
  const bound = hasBindings(element);
  const portableType = PORTABLE_ANNOTATION_TYPES.has(element.type);
  return {
    accepted:
      commonAccepted &&
      !unknownGuide &&
      !unknownArea &&
      !bound &&
      portableType,
    ...common,
    handled: true,
    unknownGuide,
    unknownArea,
    bound,
    portableType,
  };
}
