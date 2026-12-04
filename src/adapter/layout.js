import { presentation } from '@locus-forge/locus-draw/scene';
import { requireCueAdmission, resolveEdgeDisplay } from './edgeCues.js';
import { compareIds } from './identity.js';
import { toDrawInput } from './drawProjection.js';
import { mapDiagnostic } from './autoLayout/shared.js';
export const { EDGE_FONT_SIZE, nodeSize, needsLayoutEngines } = presentation;
export function layoutModel(model, runtime, options = {}) {
  requireCueAdmission(model);
  const input = toDrawInput(model, { ...options, includeGuide: false });
  const result = presentation.layoutModel(
    { ...input, presentationProfile: model.presentationProfile },
    runtime,
    options,
  );
  const edges = new Map(model.edges.map((edge) => [edge.id, edge]));
  return {
    ...result,
    orderedEdges: result.orderedEdges.map((edge) => edges.get(edge.id)),
    ...(result.edgeRoutes
      ? {
          edgeRoutes: new Map(
            [...result.edgeRoutes].map(([id, route]) => [
              id,
              { ...route, edge: edges.get(id) },
            ]),
          ),
        }
      : {}),
    ...(result.constraints
      ? {
          constraints: {
            ...result.constraints,
            diagnostics: result.constraints.diagnostics.map(mapDiagnostic),
          },
        }
      : {}),
    diagnostics: result.diagnostics.map(mapDiagnostic),
  };
}

/** Historical saved-guide wrapping depends on the former ce6cada layout span. */
export function legacyCe6cadaGuideWidth(model) {
  const family = model.layout?.family || 'semantic', hints = model.layout?.nodeHints || {};
  const nodes = [...model.nodes].sort((a, b) => (hints[a.id]?.lane ?? 0) - (hints[b.id]?.lane ?? 0)
    || (hints[a.id]?.order ?? 0) - (hints[b.id]?.order ?? 0) || compareIds(a, b));
  const indegree = new Map(nodes.map(node => [node.id, 0]));
  const outgoing = new Map(nodes.map(node => [node.id, []]));
  const rank = new Map(nodes.map(node => [node.id, 0]));
  for (const edge of model.edges) {
    if (edge.from === edge.to || edge.kind === 'contains') continue;
    outgoing.get(edge.from).push(edge.to);
    indegree.set(edge.to, indegree.get(edge.to) + 1);
  }
  const ready = nodes.filter(node => indegree.get(node.id) === 0).map(node => node.id);
  for (let cursor = 0; cursor < ready.length; cursor += 1) {
    const id = ready[cursor];
    for (const next of outgoing.get(id).sort()) {
      rank.set(next, Math.max(rank.get(next), rank.get(id) + 1));
      indegree.set(next, indegree.get(next) - 1);
      if (indegree.get(next) === 0) ready.push(next);
    }
  }
  const groups = new Map();
  for (const node of nodes) {
    const level = model.layout?.nodeHints?.[node.id]?.rank ?? rank.get(node.id);
    if (!groups.has(level)) groups.set(level, []);
    groups.get(level).push(node);
  }
  const direction = model.layout?.direction || (family === 'decision' ? 'TB' : 'LR');
  const longest = Math.max(0, ...model.edges.flatMap(edge => resolveEdgeDisplay(model, edge)
    .split('\n').map(line => [...line].length)));
  const corridor = Math.max(220, longest * 8 + 60), boxes = new Map();
  let major = 80;
  for (const level of [...groups.keys()].sort((a, b) => a - b)) {
    const group = groups.get(level), sameRankIds = new Set(group.map(node => node.id));
    const minorGap = model.edges.some(edge => edge.from !== edge.to
      && sameRankIds.has(edge.from) && sameRankIds.has(edge.to)) ? 120 : 48;
    let minor = 80, extent = 0;
    for (const node of group) {
      const size = nodeSize(node, family, true);
      boxes.set(node.id, { ...size, x: direction === 'TB' ? minor : major, y: direction === 'TB' ? major : minor });
      minor += (direction === 'TB' ? size.width : size.height) + (direction === 'LR' ? minorGap : corridor);
      extent = Math.max(extent, direction === 'TB' ? size.height : size.width);
    }
    major += extent + (direction === 'TB' ? 180 : corridor);
  }
  for (const [id, position] of Object.entries(model.layout?.positions || {})) Object.assign(boxes.get(id), position);
  const left = Math.min(...[...boxes.values()].map(box => box.x));
  const right = Math.max(...[...boxes.values()].map(box => box.x + box.width));
  return Math.max(380, Math.min(1100, right - left));
}
