import { ARCHIMATE_PROFILE } from './archimateNotation.js';
/** Persisted appearance selection; ArchiMate semantics require explicit notation. */
export const STRUCTURE_PROFILE = 'compact-b-structure-v1';
// Accepted scenario profile. Keep the persisted candidate IDs for S2 documents.
export const SCENARIO_PROFILE = 'compact-b-scenario-candidate-v1';
export const DRAW_SCENE_PROFILE = 'draw-scene-v1';
export const SCENARIO_PRESENTATION = 'scenario-candidate-v1';
export const SCENARIO_ROLES = Object.freeze(['action', 'artifact', 'store', 'service', 'decision', 'outcome']);
// Keep this research/workflow registry stable. Packet-free diagram profiles
// extend model and chain admission without changing the existing research route.
export const PRESENTATION_PROFILES = Object.freeze(['c4-2b', STRUCTURE_PROFILE, SCENARIO_PROFILE, ARCHIMATE_PROFILE]);
export const ALL_PRESENTATION_PROFILES = Object.freeze([...PRESENTATION_PROFILES, 'c4-reference-v1', 'editorial-v1', 'editorial-v2', 'editorial-v3', 'editorial-v4', 'editorial-v5', 'c4-modern-v1', 'c4-modern-v2', 'task-card-v1', DRAW_SCENE_PROFILE]);
export const isPresentationProfile = value => ALL_PRESENTATION_PROFILES.includes(value);
export const isDrawSceneProfile = value => value === DRAW_SCENE_PROFILE;
export const PROCESS_KINDS = Object.freeze(['action', 'process', 'workflow', 'activity', 'decision', 'outcome']);

export function structureRoleDiagnostics(model) {
  return model.presentationProfile === STRUCTURE_PROFILE ? model.nodes.filter(node => PROCESS_KINDS.includes(node.kind)).map(node => ({
    code: 'STRUCTURE_ROLE_CONFLICT', path: `$.nodes[${JSON.stringify(node.id)}].kind`,
    message: 'The component profile requires structural roles; process actions, decisions and outcomes need a separate profile.',
  })) : [];
}

/** Scenario semantic admission, shared by model, fresh and saved scenes. */
export function scenarioRoleDiagnostics(model) {
  if (model.presentationProfile !== SCENARIO_PROFILE) return [];
  const diagnostics = [];
  const report = (code, path, message) => diagnostics.push({ code, path, message });
  if (model.schemaVersion !== 2) report('SCENARIO_VERSION', '/schemaVersion', 'The scenario profile requires model version 2.');
  if (!['semantic', 'decision'].includes(model.layout?.family)) report('SCENARIO_FAMILY', '/layout/family', 'The scenario profile supports semantic or decision geometry.');
  for (const [index, node] of (Array.isArray(model.nodes) ? model.nodes : []).entries()) {
    const path = `/nodes/${index}`;
    if (!SCENARIO_ROLES.includes(node?.kind)) report('SCENARIO_ROLE', `${path}/kind`, 'Choose an explicit scenario role: action, artifact, store, service, decision or outcome.');
    if (node?.technical?.presentation !== SCENARIO_PRESENTATION) report('SCENARIO_MARKER', `${path}/technical/presentation`, 'Every scenario node requires the scenario marker.');
    for (const key of ['type', 'external']) if (Object.hasOwn(node?.technical ?? {}, key)) report('SCENARIO_C4_CONFLICT', `${path}/technical/${key}`, 'C4 type and external are not scenario roles.');
  }
  return diagnostics;
}
