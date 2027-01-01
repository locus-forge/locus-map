import { measureRoute } from '@locus-forge/locus-draw/geometry';
import { inspectLayout } from '../adapter/layoutDiagnostics.js';

function filterContainmentDiagnostics(result, elements, { ancestorPairs, edgeEndpoints, containsEdgeIds } = {}) {
  if (!ancestorPairs?.size || !edgeEndpoints?.size) return result;
  const byId = new Map(elements.map(el => [el.id, el]));
  const isAncestorOfEndpoint = (edgeId, containerNodeId) => {
    const endpoints = edgeEndpoints.get(edgeId);
    if (!endpoints) return false;
    return endpoints.some(endpointId => ancestorPairs.has(`${containerNodeId}\u0000${endpointId}`));
  };
  const shouldExempt = row => {
    if (!['edgeNodeIntersections', 'labelNodeOverlaps', 'textNodeOverlaps'].includes(row.kind)) return false;
    const [firstId, secondId] = row.ids ?? [];
    const first = byId.get(firstId);
    const second = byId.get(secondId);
    const edgeMapping = first?.customData?.locusMap;
    const nodeMapping = second?.customData?.locusMap;
    if (edgeMapping?.kind !== 'edge' || nodeMapping?.kind !== 'node' || nodeMapping.role !== 'shape') return false;
    if (containsEdgeIds?.has(edgeMapping.semanticId)) return true;
    return isAncestorOfEndpoint(edgeMapping.semanticId, nodeMapping.semanticId);
  };

  let removedEdgeNode = 0;
  let removedLabelNode = 0;
  let removedTextNode = 0;
  const filteredDiagnostics = result.diagnostics.filter(row => {
    if (!shouldExempt(row)) return true;
    if (row.kind === 'edgeNodeIntersections') removedEdgeNode += 1;
    else if (row.kind === 'labelNodeOverlaps') removedLabelNode += 1;
    else if (row.kind === 'textNodeOverlaps') removedTextNode += 1;
    return false;
  });

  if (!removedEdgeNode && !removedLabelNode && !removedTextNode) return result;
  return {
    ...result,
    counts: {
      ...result.counts,
      edgeNodeIntersections: Math.max(0, (result.counts.edgeNodeIntersections ?? 0) - removedEdgeNode),
      textNodeOverlaps: Math.max(0, (result.counts.textNodeOverlaps ?? 0) - removedTextNode),
    },
    readerCounts: {
      ...result.readerCounts,
      labelNodeOverlaps: Math.max(0, (result.readerCounts.labelNodeOverlaps ?? 0) - removedLabelNode),
    },
    diagnostics: filteredDiagnostics,
  };
}

/** Run Draw's clearance checks on an admitted scene. Disjoint rows of axis-aligned cards
 * cannot collide, so the same checks can be completed without comparing distant rows. */
export function inspectDiagramLayout(scene, options = {}) {
  const rawElements = Array.isArray(scene) ? scene : scene?.elements;
  const containsEdgeIds = options?.containsEdgeIds;
  const preparedScene = (containsEdgeIds?.size && Array.isArray(rawElements))
    ? (Array.isArray(scene)
        ? rawElements.filter(el => !(el?.customData?.locusMap?.kind === 'edge' && containsEdgeIds.has(el.customData.locusMap.semanticId)))
        : {
            ...scene,
            elements: rawElements.filter(el => !(el?.customData?.locusMap?.kind === 'edge' && containsEdgeIds.has(el.customData.locusMap.semanticId))),
          })
    : scene;
  const effectiveElements = Array.isArray(preparedScene) ? preparedScene : (preparedScene?.elements ?? []);
  const result = filterContainmentDiagnostics(inspectLayout(preparedScene, options), effectiveElements, options);
  if (!result.limited || result.unsupported.length) return result;
  const active = effectiveElements.filter(element => !element.isDeleted);
  if (active.some(el => el.angle !== 0 || !Number.isFinite(el.y) || !Number.isFinite(el.height) || el.height < 0)) return result;

  // Keep every route and its bound text in one band. Draw's label and foreign-card
  // clearance checks use up to four scene units beyond the painted bounds.
  const arrows = active.filter(el => el.type === 'arrow');
  if (arrows.some(el => el.customData?.locusMap?.kind !== 'edge')) return result;
  const arrowIds = new Set(arrows.map(el => el.id));
  const edgeParts = active.filter(el => arrowIds.has(el.id) || arrowIds.has(el.containerId) || el.customData?.locusMap?.kind === 'edge');
  const routes = arrows.map(el => measureRoute(el).bounds);
  const labelHeight = Math.max(0, ...edgeParts.filter(el => el.type === 'text').map(el => el.height));
  const edgeTop = Math.min(...routes.map(box => box.top - labelHeight), ...edgeParts.map(el => el.y)) - 4;
  const edgeBottom = Math.max(...routes.map(box => box.bottom + labelHeight), ...edgeParts.map(el => el.y + el.height)) + 4;
  const edgeSet = new Set(edgeParts);
  const top = el => edgeSet.has(el) ? edgeTop : el.y;
  const end = el => edgeSet.has(el) ? edgeBottom : el.y + el.height;

  const bands = [];
  let bottom = -Infinity;
  for (const element of active.sort((a, b) => top(a) - top(b))) {
    if (top(element) > bottom) bands.push([]);
    bands.at(-1).push(element);
    bottom = Math.max(bottom, end(element));
  }
  // Bound the work of all retries together, including text/glyph comparisons.
  if (bands.length < 2 || bands.reduce((sum, band) => sum + band.length ** 2, 0) > 250_000) return result;

  const reports = bands.map(band => filterContainmentDiagnostics(inspectLayout(band, options), band, options));
  if (reports.some(report => !report.complete)) return result;
  const totals = key => Object.fromEntries(Object.keys(result[key]).map(name =>
    [name, reports.reduce((sum, report) => sum + report[key][name], 0)]));
  const diagnostics = reports.flatMap(report => report.diagnostics);
  return {
    complete: true, limited: false, unsupported: [],
    counts: totals('counts'), readerCounts: totals('readerCounts'),
    diagnostics: diagnostics.slice(0, 100),
    omittedDiagnostics: Math.max(0, diagnostics.length - 100) + reports.reduce((sum, report) => sum + report.omittedDiagnostics, 0),
  };
}
