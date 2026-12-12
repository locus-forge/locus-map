import {
  edgeGroupId,
  reconcilePresentation,
  inspectRepairDirection,
} from '@locus-forge/locus-draw/geometry';
import {
  toDrawInput,
  decodeDrawSnapshot,
  applyDrawGeometry,
} from './drawProjection.js';
import { areaSceneParts, areaStyle } from './areas.js';
import {
  canonicalGuidePolicy,
  inspectPortableUnmappedElement,
} from './annotationPolicy.js';
import { usesSequenceCards } from '../contract/diagramPresentation.js';
import { isDrawSceneProfile } from '../contract/presentationProfile.js';
import { isPageLegendElement, modelWithoutPageLegend, protectedSceneParts, sceneCardHatches } from './page.js';
import { nodeGroupId } from './presentation.js';

const hasPageLegend = (model, previous, elements) => previous.some(element => isPageLegendElement(model, element))
  || elements.some(element => isPageLegendElement(model, element));

// Route provenance and label placement can be restored by native Undo. Text,
// semantic identity and all other custom data remain strict gesture boundaries.
function identityCustomData(element) {
  const mapping = element.customData?.locusMap;
  if (element.type !== 'arrow' || mapping?.kind !== 'edge' || mapping.role !== 'arrow') return element.customData;
  const {locusMapAutoRoute, locusMapLabelAnchor, ...identity} = element.customData;
  return identity;
}

/** Map admits identity/content before allowing Draw to repair a geometric gesture. */
export function admitDiagramRepairGeometry(model, previous, elements, options = {}) {
  // Card routing would snap sequence messages to the headers instead of their
  // lifelines. Preserve the native edit and let semantic admission check it.
  if (isDrawSceneProfile(model?.presentationProfile) || usesSequenceCards(model)) return false;
  if (!Array.isArray(previous) || !Array.isArray(elements)) return false;
  const includePageLegend = hasPageLegend(model, previous, elements);
  const pageModel = includePageLegend ? model : modelWithoutPageLegend(model);
  const protectedParts = protectedSceneParts(pageModel, sceneCardHatches(previous, model.presentationProfile)),
    areaParts = areaSceneParts(model),
    guidePolicy = canonicalGuidePolicy(model, elements),
    currentById = new Map(elements.map((element) => [element.id, element]));
  if (!guidePolicy) return false;
  const annotationPolicy = {
      guideElements: guidePolicy.elements,
      guideGroupIds: guidePolicy.groupIds,
      guideWidth: guidePolicy.guideWidth,
      template: guidePolicy.template,
      actualElements: currentById,
      areaParts,
      protectedParts,
      partStyles: new Map(
        [...areaParts]
          .filter(([, part]) => part.mapped && part.role === 'area-shape')
          .map(([id, part]) => [id, areaStyle(model, part.area)]),
      ),
      nodeGroups: new Map(
        model.nodes.map((node) => [nodeGroupId(node), node.id]),
      ),
      edgeGroups: new Map(
        model.edges.map((edge) => [edgeGroupId(edge), edge.id]),
      ),
    },
    old = new Map(previous.map((element) => [element.id, element]));
  for (const id of new Set([
    ...guidePolicy.elementIds,
    ...areaParts.keys(),
    ...protectedParts.keys(),
  ])) {
    if (!currentById.has(id) || currentById.get(id).isDeleted) return false;
  }
  for (const element of elements) {
    const before = old.get(element.id),
      mapping = element.customData?.locusMap,
      beforeMapping = before?.customData?.locusMap,
      policy = inspectPortableUnmappedElement(
        model,
        element,
        annotationPolicy,
      );
    if (!policy.commonAccepted || policy.handled && !policy.accepted)
      return false;
    if (!mapping && !beforeMapping) continue;
    if (!before || element.isDeleted || before.isDeleted) return false;
    for (const key of [
      'type',
      'text',
      'originalText',
      'fontSize',
      'fontFamily',
      'lineHeight',
      'groupIds',
      'customData',
      'angle',
    ]) {
      if (JSON.stringify(key === 'customData' ? identityCustomData(element) : element[key])
        !== JSON.stringify(key === 'customData' ? identityCustomData(before) : before[key]))
        return false;
    }
  }
  const prior = decodeDrawSnapshot(model, previous, protectedParts),
    current = decodeDrawSnapshot(model, elements, protectedParts);
  if (prior.diagnostics.length || current.diagnostics.length) return false;
  return inspectRepairDirection(
    toDrawInput(model, { includePageLegend }),
    prior.snapshot,
    current.snapshot,
    options,
  );
}

export function reconcileMapPresentation(model, previous, elements, update, options = {}) {
  if (!admitDiagramRepairGeometry(model, previous, elements, options)) return elements;
  const includePageLegend = hasPageLegend(model, previous, elements);
  const pageModel = includePageLegend ? model : modelWithoutPageLegend(model);
  const parts = protectedSceneParts(pageModel, sceneCardHatches(previous, model.presentationProfile)),
    prior = decodeDrawSnapshot(model, previous, parts),
    current = decodeDrawSnapshot(model, elements, parts);
  const result = reconcilePresentation(
    toDrawInput(model, { includePageLegend }),
    prior.snapshot,
    current.snapshot,
    options,
  );
  return applyDrawGeometry(elements, result, update);
}
