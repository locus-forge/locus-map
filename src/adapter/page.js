import { pageGeometry as geometry } from '@locus-forge/locus-draw/geometry';
import { isDrawSceneProfile } from '../contract/presentationProfile.js';
import {
  presentationInput,
  decodeDrawSnapshot,
  attachDrawMetadata,
} from './drawProjection.js';
import { cardHatchStyles, hydrateSnapshot, splitElements } from '@locus-forge/locus-draw/scene';
const partsFor = (model) =>
  geometry.protectedSceneParts(presentationInput(model));
const neutral = (model, elements) =>
  hydrateSnapshot(
    decodeDrawSnapshot(model, elements, partsFor(model)).snapshot,
  );
const mapParts = (parts) =>
  new Map(
    [...parts].map(([id, { subjectId, ...part }]) => [
      id,
      {
        ...part,
        ...(subjectId === undefined ? {} : { semanticId: subjectId }),
      },
    ]),
  );
export const pageGroupId = geometry.pageGroupId;
export const pageRoleElementId = geometry.pageRoleElementId;
export const pageNoteElementId = geometry.pageNoteElementId;
export const pageLegendElementId = geometry.pageLegendElementId;
export function isPageLegendElement(model, element) {
  const mark = element?.customData?.locusMap;
  if (mark?.kind === 'page' && typeof mark.role === 'string' && mark.role.startsWith('legend-')) return true;
  return Boolean(model?.id && typeof element?.id === 'string'
    && element.id.startsWith(`lm:page:${encodeURIComponent(model.id)}:legend:`));
}
export function modelWithoutPageLegend(model) {
  return model?.page ? { ...model, page: { ...model.page, legend: false } } : model;
}
export const resolvedLegend = (model, ...args) =>
  geometry.resolvedLegend(presentationInput(model), ...args);
export const legendStyleDiagnostics = (model, ...args) =>
  isDrawSceneProfile(model?.presentationProfile) ? [] : geometry.legendStyleDiagnostics(presentationInput(model), ...args);
export function createPageLayer(model, ...args) {
  const result = geometry.createPageLayer(presentationInput(model), ...args);
  {
    const neutral = splitElements(result.areaElements, partsFor(model));
    result.areaElements = attachDrawMetadata(
      model,
      neutral.elements,
      neutral.geometry,
    );
  }
  {
    const neutral = splitElements(result.pageElements, partsFor(model));
    result.pageElements = attachDrawMetadata(
      model,
      neutral.elements,
      neutral.geometry,
    );
  }
  return result;
}
export const pageSceneParts = (model) =>
  mapParts(geometry.pageSceneParts(presentationInput(model)));
export function sceneCardHatches(elements, profile) {
  return cardHatchStyles(elements, element => {
    const mark = element.customData?.locusMap;
    return mark && {kind: mark.kind, role: mark.role, subjectId: mark.semanticId};
  }, profile);
}
export const protectedSceneParts = (model, cardHatches) =>
  mapParts(geometry.protectedSceneParts({...presentationInput(model), cardHatches}));
export function protectedGroupGeometryCatalog(model, elements) {
  const sceneElements = Array.isArray(elements) ? elements : elements?.elements ?? [];
  const pageModel = sceneElements.some(element => isPageLegendElement(model, element))
    ? model : modelWithoutPageLegend(model);
  const parts = geometry.protectedGroupGeometryCatalog(
    presentationInput(pageModel),
    neutral(pageModel, elements),
  );
  return parts ? { version: 1, parts } : null;
}
export const legendReferencedRelationIds = (model, ...args) =>
  isDrawSceneProfile(model?.presentationProfile) ? new Set() : geometry.legendReferencedRelationIds(presentationInput(model), ...args);
export const legendReferencedNodeIds = (model, ...args) =>
  isDrawSceneProfile(model?.presentationProfile) ? new Set() : geometry.legendReferencedNodeIds(presentationInput(model), ...args);
export const verifiedNodeGroupTranslation = (previous, elements, nodeId) =>
  geometry.verifiedNodeGroupTranslation(
    hydrateSnapshot(decodeDrawSnapshot(null, previous).snapshot),
    hydrateSnapshot(decodeDrawSnapshot(null, elements).snapshot),
    nodeId,
  );
export { reconcileMapPresentation as reconcileAutoPageNotes } from './editGeometry.js';
export const retainedAutoPageNoteOffsets = (model, elements, baseline) =>
  geometry.retainedAutoPageNoteOffsets(
    presentationInput(model),
    neutral(model, elements),
    baseline ? neutral(model, baseline) : undefined,
  );
export const inspectPageScene = (
  model,
  elements,
  report,
  { baselineElements } = {},
) =>
  mapParts(
    geometry.inspectPageScene(
      presentationInput(model),
      neutral(model, elements),
      report,
      {
        baselineElements: baselineElements
          ? neutral(model, baselineElements)
          : undefined,
      },
    ),
  );
export const inspectPageLayout = (model, elements) => {
  const sceneElements = Array.isArray(elements) ? elements : elements?.elements ?? [];
  const pageModel = sceneElements.some(element => isPageLegendElement(model, element))
    ? model : modelWithoutPageLegend(model);
  return geometry.inspectPageLayout(
    presentationInput(pageModel),
    neutral(pageModel, elements),
  );
};
