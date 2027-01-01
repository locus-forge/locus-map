import { mappingVersionForView } from '../contract/documentVersions.js';
import { pageGeometry } from '@locus-forge/locus-draw/geometry';
import { isDiagramPresentationProfile } from '../contract/diagramPresentation.js';
import { taskStatusColor } from './cards/taskStatus.js';
import { modelCardTemplate } from './cards/template.js';
import { diagramGuide } from './presentation.js';
import { resolveEdgeDisplay, resolveEdgeAuthoredText } from './edgeCues.js';
import { c4RoleConflict } from '../contract/c4Presentation.js';
import { isCollinearHorizontalPoints, isSequenceMarkerRole } from './sequenceNotation.js';

const nodeInput = (node, includeOutcome = false) => ({
  id: node.id,
  label: node.label,
  kind: node.kind,
  status: node.status,
  technical: Object.fromEntries(
    Object.entries(node.technical ?? {}).filter(([key]) =>
      [
        'type',
        'responsibility',
        'technology',
        'language',
        'tag',
        'external',
      ].concat(includeOutcome ? ['outcome'] : []).includes(key),
    ),
  ),
  ...(node.notation ? { notation: { type: node.notation.type } } : {}),
  ...(c4RoleConflict(node) ? { invalidRole: true } : {}),
});
const edgeInput = (edge) => ({
  id: edge.id,
  from: edge.from,
  to: edge.to,
  label: edge.label,
  kind: edge.kind,
  status: edge.status,
  ...Object.fromEntries(
    ['technology', 'condition', 'order', 'notation']
      .filter((key) => Object.hasOwn(edge, key))
      .map((key) => [key, edge[key]]),
  ),
});

function normalizedVisualPresentation(model, visual) {
  if (model?.layout?.family !== 'sequence' || !isDiagramPresentationProfile(model.presentationProfile) || !visual?.relations) {
    return visual;
  }
  const returnIds = new Set(
    (model.edges ?? [])
      .filter((edge) => edge?.kind === 'sequence' && edge.messageKind === 'return')
      .map((edge) => edge.id),
  );
  const selfIds = new Set(
    (model.edges ?? [])
      .filter((edge) => edge?.kind === 'sequence' && edge.from === edge.to)
      .map((edge) => edge.id),
  );
  if (!returnIds.size && !selfIds.size) return visual;
  const routing = visual.routing ?? 'orthogonal';
  let changed = false;
  const relations = Object.fromEntries(
    Object.entries(visual.relations).map(([id, choice]) => {
      if (!choice || typeof choice !== 'object') return [id, choice];
      const next = { ...choice };
      if (returnIds.has(id) && next.line !== 'dashed') {
        next.line = 'dashed';
        changed = true;
      }
      if (selfIds.has(id) && (next.shape ?? routing) !== 'orthogonal') {
        next.shape = 'orthogonal';
        changed = true;
      }
      return [id, next];
    }),
  );
  return changed ? { ...visual, relations } : visual;
}

/** Project admitted semantic content; no document, evidence or cue authority crosses the seam. */
export function toDrawInput(
  model,
  {
    sourceDescription,
    template = modelCardTemplate(model),
    includeGuide = true,
    includePageLegend = true,
  } = {},
) {
  const { edgeCues, presentation, ...layout } = model.layout;
  const { version: presentationVersion, boundaryCorners: _boundaryCorners, ...rawVisual } = presentation ?? {};
  const visual = normalizedVisualPresentation(model, rawVisual);
  const { version: pageVersion, geometry, ...page } = model.page ?? {};
  const drawPage = model.page ? (includePageLegend ? page : { ...page, legend: false }) : undefined;
  return {
    id: model.id,
    title: model.title,
    description: model.description ?? '',
    profile: model.presentationProfile ?? template.id ?? 'legacy',
    template: template.id ?? 'legacy',
    nodes: model.nodes.map(node => nodeInput(node, model.presentationProfile === 'task-card-v1')),
    edges: model.edges.map((edge) => ({
      ...edgeInput(edge),
      displayText: resolveEdgeDisplay(model, edge),
      authoredText: resolveEdgeAuthoredText(model, edge),
    })),
    layout: { ...layout, ...(presentation ? { presentation: visual } : {}) },
    ...(drawPage ? { page: drawPage } : {}),
    ...(includeGuide
      ? { guide: diagramGuide(model, { template, sourceDescription }) }
      : {}),
  };
}

/** Map alone writes its stable saved-document metadata. */
export function attachDrawMetadata(model, elements, geometry) {
  const parts = new Map(geometry.parts.map((part) => [part.elementId, part]));
  // Task cards have the same status treatment in a built map and in the project viewer.
  const statusFills = new Map();
  if (model.presentationProfile === 'task-card-v1') {
    const legendNodes = pageGeometry.legendReferencedNodeIds(presentationInput(model));
    for (const node of model.nodes) {
      if (node.id.startsWith('task:') && !legendNodes.has(node.id)) {
        const status = node.technical?.technology?.replace(/^Archived · /u, '');
        if (status) statusFills.set(node.id, taskStatusColor(status));
      }
    }
  }
  const mappingVersion = mappingVersionForView(model);
  const attach = (element) => {
    const part = parts.get(element.id),
      { label, ...rest } = element;
    const customData = { ...element.customData };
    if (part && ['node', 'edge', 'page'].includes(part.kind))
      customData.locusMap = {
        version: mappingVersion,
        modelId: model.id,
        kind: part.kind,
        semanticId: part.subjectId,
        role: part.role,
      };
    if (part?.kind === 'node' && part.role === 'shape')
      customData.locusMapPresentation = part.presentation;
    if (Object.hasOwn(geometry.autoRoutes ?? {}, element.id))
      customData.locusMapAutoRoute = geometry.autoRoutes[element.id];
    if (Object.hasOwn(geometry.labelAnchors, element.id))
      customData.locusMapLabelAnchor = geometry.labelAnchors[element.id];
    if (Object.hasOwn(geometry.groupGeometry, element.id))
      customData.locusMapGroupGeometry = {
        version: 1,
        ...geometry.groupGeometry[element.id],
      };
    return {
      ...rest,
      ...(part?.kind === 'node' && part.role === 'shape' && statusFills.has(part.subjectId)
        && { backgroundColor: statusFills.get(part.subjectId) }),
      ...(Object.keys(customData).length ? { customData } : {}),
      ...(label ? { label: attach(label) } : {}),
    };
  };
  return elements.map(attach);
}

/** Visual-only compatibility request for Map's retained inspectors. */
export function presentationInput(model, options = {}) {
  const template = options.template ?? modelCardTemplate(model);
  const { edgeCues, presentation, ...layout } = model.layout ?? {};
  const { version, boundaryCorners: _boundaryCorners, ...rawVisual } = presentation ?? {};
  const visual = normalizedVisualPresentation(model, rawVisual);
  const { version: pageVersion, geometry, ...page } = model.page ?? {};
  return {
    id: model.id,
    title: model.title,
    description: model.description,
    presentationProfile: model.presentationProfile,
    template: template.id ?? 'legacy',
    nodes: (model.nodes ?? []).map(node => nodeInput(node, model.presentationProfile === 'task-card-v1')),
    edges: (model.edges ?? []).map(edgeInput),
    layout: { ...layout, ...(presentation ? { presentation: visual } : {}) },
    ...(model.page ? { page } : {}),
    ...(geometry?.version === 1 ? { persistedGroups: geometry.parts } : {}),
  };
}

/** Decode Map's existing formats; the label anchor intentionally has no version. */
export function decodeDrawSnapshot(
  model,
  sceneOrElements,
  expectedParts = new Map(),
) {
  const elements = Array.isArray(sceneOrElements)
    ? sceneOrElements
    : (sceneOrElements?.elements ?? []);
  const parts = [],
    labelAnchors = {},
    autoRoutes = {},
    groupGeometry = {},
    diagnostics = [];
  const fail = (code, id, message) =>
    diagnostics.push({
      code,
      path: `$.elements[${JSON.stringify(id)}]`,
      message,
    });
  const groupAnchors = new Map(
    [...expectedParts]
      .filter(
        ([, part]) =>
          part.mapped && ['title', 'area-shape'].includes(part.role),
      )
      .map(([id, part]) => [part.groupId, id]),
  );
  const mappingVersion = mappingVersionForView(model);
  const isSequenceModel = model?.layout?.family === 'sequence';
  const normalizeSequenceArrows = isSequenceModel && isDiagramPresentationProfile(model.presentationProfile);
  const stripped = [];
  for (const { customData, ...element } of elements) {
    const mapping = customData?.locusMap,
      expected = expectedParts.get(element.id);
    if (mapping?.kind === 'page' && element.isDeleted && !expectedParts.has(element.id)) {
      stripped.push(element);
      continue;
    }
    if (mapping) {
      const exact =
        typeof mapping === 'object' &&
        !Array.isArray(mapping) &&
        Object.keys(mapping).sort().join(',') ===
          'kind,modelId,role,semanticId,version' &&
        mapping.version === mappingVersion &&
        (!model || mapping.modelId === model.id);
      if (isSequenceModel && exact && isSequenceMarkerRole(mapping.role)) {
        continue;
      }
      if (!exact)
        fail(
          'UNKNOWN_MAPPING',
          element.id,
          'The element has an unknown, incomplete, or cross-view semantic mapping.',
        );
      parts.push({
        elementId: element.id,
        kind: mapping.kind,
        subjectId: mapping.semanticId,
        role: mapping.role,
        ...(mapping.kind === 'node' &&
        mapping.role === 'shape' &&
        customData.locusMapPresentation !== undefined
          ? { presentation: customData.locusMapPresentation }
          : {}),
        ...(element.groupIds?.length ? { groupId: element.groupIds[0] } : {}),
        ...(expected?.mapped && groupAnchors.has(expected.groupId)
          ? { protectedAnchorId: groupAnchors.get(expected.groupId) }
          : {}),
      });
    }
    if (customData && Object.hasOwn(customData, 'locusMapAutoRoute'))
      autoRoutes[element.id] = customData.locusMapAutoRoute;
    if (customData && Object.hasOwn(customData, 'locusMapLabelAnchor'))
      labelAnchors[element.id] = customData.locusMapLabelAnchor;
    if (customData && Object.hasOwn(customData, 'locusMapGroupGeometry')) {
      const value = customData.locusMapGroupGeometry;
      if (
        !value ||
        typeof value !== 'object' ||
        Array.isArray(value) ||
        Object.keys(value).sort().join(',') !== 'dx,dy,height,version,width' ||
        value.version !== 1 ||
        !['dx', 'dy', 'width', 'height'].every((key) =>
          Number.isFinite(value[key]),
        )
      )
        fail(
          'PAGE_PART_POSITION_CHANGED',
          element.id,
          'Protected group-relative geometry must retain version 1 and finite dimensions.',
        );
      if (value && typeof value === 'object') {
        const { version, ...box } = value;
        groupGeometry[element.id] = box;
      }
    }
    if (normalizeSequenceArrows
      && !element.isDeleted
      && element.type === 'arrow'
      && mapping?.kind === 'edge'
      && mapping.role === 'arrow'
      && Array.isArray(element.points)
      && element.points.length > 2
      && isCollinearHorizontalPoints(element.points)) {
      stripped.push({
        ...element,
        points: [
          [element.points[0][0], element.points[0][1]],
          [element.points.at(-1)[0], element.points.at(-1)[1]],
        ],
      });
    } else {
      stripped.push(element);
    }
  }
  return {
    snapshot: {
      elements: stripped,
      geometry: { parts, labelAnchors, groupGeometry, ...(Object.keys(autoRoutes).length ? {autoRoutes} : {}) },
    },
    diagnostics,
  };
}

/** Apply to the same snapshot once per changed element, preserving unrelated custom data. */
export function applyDrawGeometry(
  elements,
  result,
  update = (element, changes) => ({ ...element, ...changes }),
) {
  if (result.status !== 'repaired' && !result.retainedAutoRoutes) return elements;
  const patches = new Map(
    (result.status === 'repaired' ? result.patches : []).map((patch) => [patch.elementId, patch.changes]),
  );
  let changed = false;
  const next = elements.map((element) => {
    const changes = { ...patches.get(element.id) },
      customData = { ...element.customData };
    let metadata = false;
    const catalogs = result.status !== 'repaired' ? [[result.retainedAutoRoutes, 'locusMapAutoRoute', false]] : [
      [result.geometry.labelAnchors, 'locusMapLabelAnchor', false],
      [result.geometry.autoRoutes ?? {}, 'locusMapAutoRoute', false],
      [result.geometry.groupGeometry, 'locusMapGroupGeometry', true],
    ];
    for (const [catalog, key, versioned] of catalogs) {
      if (!Object.hasOwn(catalog, element.id)) continue;
      const value = versioned
        ? { version: 1, ...catalog[element.id] }
        : catalog[element.id];
      if (JSON.stringify(value) !== JSON.stringify(customData[key])) {
        customData[key] = value;
        metadata = true;
      }
    }
    if (metadata) changes.customData = customData;
    if (!Object.keys(changes).length) return element;
    changed = true;
    return update(element, changes);
  });
  return changed ? next : elements;
}
