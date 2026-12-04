import { inspectSavedSemanticScene, resolveSavedSemanticSelection } from './semanticAdmission.js';

/** The standard view gate is the saved-scene admission contract. The optional
 * engines argument remains accepted for caller compatibility, but admission
 * itself never regenerates layout or loads placement/routing engines. */
export function inspectSemanticDrift(model, sceneOrElements, _engines) {
  return inspectSavedSemanticScene(model, sceneOrElements);
}

/** No stale card can be resolved from a scene refused by the shared gate. */
export function resolveSemanticSelection(model, sceneOrElements, selectedIds, _engines) {
  return resolveSavedSemanticSelection(model, sceneOrElements, selectedIds);
}
