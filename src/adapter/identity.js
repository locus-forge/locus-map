import { mappingVersionForView } from '../contract/documentVersions.js';
import { semanticElementId, stableSeed, compareIds } from '@locus-forge/locus-draw/scene';
export { semanticElementId, stableSeed, compareIds };

export function semanticMetadata(model, kind, id, role) {
  return { locusMap: { version: mappingVersionForView(model), modelId: model.id, kind, semanticId: id, role } };
}

/**
 * Find the active primary scene element representing a semantic node or edge.
 * Checks the canonical deterministic element ID first (fast O(1) path for
 * generated card profiles), then falls back to `customData.locusMap` matching
 * for Draw Scene views that keep their native Excalidraw element IDs.
 */
export function findSemanticElement(elementsOrMap, kind, id, role) {
  const anchorRole = role ?? (kind === 'edge' ? 'arrow' : 'shape');
  const canonicalId = semanticElementId(kind, id, role);
  const matchesTarget = element => {
    const mapping = element?.customData?.locusMap;
    return mapping?.kind === kind && mapping.semanticId === id;
  };
  if (elementsOrMap instanceof Map) {
    const direct = elementsOrMap.get(canonicalId);
    if (direct && !direct.isDeleted && matchesTarget(direct) && (!role || direct.customData.locusMap.role === role)) {
      return direct;
    }
    let fallback = null;
    for (const element of elementsOrMap.values()) {
      if (!element || element.isDeleted || !matchesTarget(element)) continue;
      if (element.customData.locusMap.role === anchorRole) return element;
      if (!role && !fallback) fallback = element;
    }
    if (fallback) return fallback;
    if (direct && !direct.isDeleted && !direct.customData?.locusMap) return direct;
    return null;
  }
  if (!Array.isArray(elementsOrMap)) return null;
  let anchor = null;
  let fallback = null;
  let unmappedDirect = null;
  for (const element of elementsOrMap) {
    if (!element || element.isDeleted) continue;
    if (matchesTarget(element)) {
      if (element.id === canonicalId && (!role || element.customData.locusMap.role === role)) return element;
      if (!anchor && element.customData.locusMap.role === anchorRole) anchor = element;
      else if (!role && !fallback) fallback = element;
    } else if (!unmappedDirect && element.id === canonicalId && !element.customData?.locusMap) {
      unmappedDirect = element;
    }
  }
  return anchor ?? fallback ?? unmappedDirect;
}

export function edgeLabel(edge, family) {
  const guard = edge.condition ? ` [${edge.condition}]` : '';
  return `${family === 'sequence' ? `${edge.order}. ` : ''}${edge.label}${guard}${edge.notation && edge.status !== 'current' ? ` [status: ${edge.status}]` : ''}`;
}
