export const PRESENTATION_VERSION = 'explained-v4';
export const RETIRED_PRESENTATION_VERSION = 'explained-v3';
export const C4_TYPES = Object.freeze([
  'Person',
  'Software System',
  'Container',
  'Component',
  'Data Store',
  'Artifact',
]);

const TYPE_BY_KIND = new Map([
  ['actor', Object.freeze(['Person'])],
  ['external-system', Object.freeze(['Software System'])],
  ['system', Object.freeze(['Software System'])],
  ['application', Object.freeze(['Container'])],
  ['database', Object.freeze(['Data Store'])],
  ['artifact', Object.freeze(['Artifact', 'Data Store'])],
  ['outcome', Object.freeze(['Artifact'])],
  ['module', Object.freeze(['Component'])],
  ['component', Object.freeze(['Component'])],
  ['library', Object.freeze(['Component'])],
  ['validator', Object.freeze(['Component'])],
  ['workflow', Object.freeze(['Component'])],
  ['process', Object.freeze(['Component'])],
  ['action', Object.freeze(['Component'])],
  ['activity', Object.freeze(['Component'])],
  ['service', Object.freeze(['Component', 'Container'])],
  ['worker', Object.freeze(['Component', 'Container'])],
]);

export const isDecisionNode = node => node?.kind === 'decision';
export const nodeC4Type = node => isDecisionNode(node) ? null : node?.technical?.type;

function hasDeploymentEvidence(node) {
  return typeof node?.technical?.deployment === 'string' && Boolean(node.technical.deployment.trim());
}

/** The model authors C4 type and deployment evidence; this check only refuses
 * combinations that contradict the closed v4 kind/type contract. */
export function c4RoleConflict(node, { independentExternal = false } = {}) {
  const type = nodeC4Type(node);
  if (isDecisionNode(node)) return Object.hasOwn(node?.technical || {}, 'type');
  const allowed = TYPE_BY_KIND.get(node?.kind);
  if (!allowed?.includes(type)) return true;
  if ((node.kind === 'service' || node.kind === 'worker') && type === 'Container' && !hasDeploymentEvidence(node)) return true;
  if (node.kind === 'external-system' && node.technical?.external !== true) return true;
  if (!independentExternal && node.kind !== 'external-system' && type === 'Software System' && node.technical?.external === true) return true;
  return false;
}
