import {presentation} from '@locus-forge/locus-draw/scene';
export const {archimateTypeLabel,archimateRelationStyle}=presentation;
export function archimateRelationMeaning(edge, name = id => id) {
  if (edge.notation?.type === 'flow') return 'Flow transfers information or value; it does not assert execution order.';
  if (edge.notation?.type === 'association') return 'Directed Association links the source component to the target. The reviewed action label supplies call meaning; Association alone does not assert a call or execution order.';
  if (edge.notation?.type !== 'access') return '';
  const owner = edge.notation.owner, object = edge.from === owner ? edge.to : edge.from;
  return `${name(owner)} ${edge.notation.mode === 'read' ? 'reads' : 'writes'} ${name(object)}. Metamodel source: ${name(owner)}; target: ${name(object)}. From/To retain data-flow direction.`;
}
