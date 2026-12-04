import { mappingVersionForView } from '../contract/documentVersions.js';
export { semanticElementId,stableSeed,compareIds } from '@locus-forge/locus-draw/scene';
export function semanticMetadata(model, kind, id, role) {
  return { locusMap: { version: mappingVersionForView(model), modelId: model.id, kind, semanticId: id, role } };
}

export function edgeLabel(edge, family) {
  const guard = edge.condition ? ` [${edge.condition}]` : '';
  return `${family === 'sequence' ? `${edge.order}. ` : ''}${edge.label}${guard}${edge.notation && edge.status !== 'current' ? ` [status: ${edge.status}]` : ''}`;
}
