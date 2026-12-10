import { areaGeometry as geometry } from '@locus-forge/locus-draw/geometry';
import { isDrawSceneProfile } from '../contract/presentationProfile.js';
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
export const areaStyle = (model, ...args) =>
  geometry.areaStyle(presentationInput(model), ...args);
export const areaGeometries = (model, ...args) =>
  geometry.areaGeometries(presentationInput(model), ...args);
export function createAreaSkeleton(model, ...args) {
  const result = geometry.createAreaSkeleton(presentationInput(model), ...args);
  {
    const neutral = splitElements(result.elements, partsFor(model));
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
export const inspectAreaScene = (model, elements, report) =>
  mapParts(
    geometry.inspectAreaScene(
      presentationInput(model),
      neutral(model, elements),
      report,
    ),
  );
export const inspectAreaLayout = (model, elements, options) =>
  isDrawSceneProfile(model?.presentationProfile)
    ? []
    : geometry.inspectAreaLayout(
      presentationInput(model),
      neutral(model, elements),
      options,
    );
