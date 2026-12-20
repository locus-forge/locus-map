import { areaGeometry as geometry } from '@locus-forge/locus-draw/geometry';
import { C4_REFERENCE_PROFILE, isDrawSceneProfile } from '../contract/presentationProfile.js';
import {
  presentationInput,
  decodeDrawSnapshot,
  attachDrawMetadata,
} from './drawProjection.js';
import { hydrateSnapshot, splitElements } from '@locus-forge/locus-draw/scene';
const partsFor = (model) => geometry.areaSceneParts(presentationInput(model));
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
export const areaElementId = geometry.areaElementId;
export const areaGroupId = geometry.areaGroupId;
export const ROUTE_DETOUR_WARN_RATIO = geometry.ROUTE_DETOUR_WARN_RATIO;
export const ADJACENT_DETOUR_WARN_RATIO = geometry.ADJACENT_DETOUR_WARN_RATIO ?? 2.5;
export const areaGeometry = geometry.areaGeometry;
export const canonicalAutoAreaGeometries = (model, ...args) =>
  geometry.canonicalAutoAreaGeometries(presentationInput(model), ...args);
const usesRoundedC4Boundaries = model => model?.presentationProfile === C4_REFERENCE_PROFILE
  && model?.layout?.presentation?.boundaryCorners === 'rounded';
export const areaStyle = (model, ...args) => {
  const style = geometry.areaStyle(presentationInput(model), ...args);
  return usesRoundedC4Boundaries(model) ? { ...style, roundness: { type: 3, value: 8 } } : style;
};
export const areaGeometries = (model, ...args) =>
  geometry.areaGeometries(presentationInput(model), ...args);
export function createAreaSkeleton(model, ...args) {
  const result = geometry.createAreaSkeleton(presentationInput(model), ...args);
  const parts = partsFor(model);
  if (usesRoundedC4Boundaries(model)) {
    result.elements = result.elements.map(element => {
      const part = parts.get(element?.id);
      return part?.mapped && part.role === 'area-shape' && !element.isDeleted
        ? { ...element, roundness: { type: 3, value: 8 } }
        : element;
    });
  }
  {
    const neutral = splitElements(result.elements, parts);
    result.elements = attachDrawMetadata(
      model,
      neutral.elements,
      neutral.geometry,
    );
  }
  return result;
}
export const areaSceneParts = (model) =>
  mapParts(geometry.areaSceneParts(presentationInput(model)));
export function inspectProtectedGroupGeometry(
  model,
  parts,
  elements,
  report,
  options,
) {
  const neutralParts = new Map(
    [...parts].map(([id, { semanticId, ...part }]) => [
      id,
      { ...part, subjectId: semanticId },
    ]),
  );
  const input = presentationInput(model);
  return geometry.inspectProtectedGroupGeometry(
    input,
    neutralParts,
    neutral(model, elements),
    report,
    options,
  );
}
export const inspectAreaScene = (model, elements, report) => {
  const rounded = usesRoundedC4Boundaries(model);
  const parts = partsFor(model);
  const prepared = rounded
    ? elements.map(element => {
      const part = parts.get(element?.id);
      if (part?.mapped && part.role === 'area-shape' && !element.isDeleted) {
        if (element.roundness?.type !== 3 || !Number.isFinite(element.roundness?.value) || element.roundness.value <= 0) {
          report('AREA_STYLE_CHANGED', element, 'Rounded C4 boundaries must retain rounded corners.');
        }
        return { ...element, roundness: null };
      }
      return element;
    })
    : elements;
  return mapParts(
    geometry.inspectAreaScene(
      presentationInput(model),
      neutral(model, prepared),
      report,
    ),
  );
};
export const inspectAreaLayout = (model, elements, options) =>
  isDrawSceneProfile(model?.presentationProfile)
    ? []
    : geometry.inspectAreaLayout(
      presentationInput(model),
      neutral(model, elements),
      options,
    );
