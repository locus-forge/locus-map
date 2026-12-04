/** Plain code-unit order (not locale order) makes the chosen path reproducible. */
const byEdgeId = (left, right) => left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
const orderedEdges = edges => [...edges].sort(byEdgeId);

/** One reproducible shortest directed path through indexModel's current view.
 * Parent edges are fixed on discovery; counts saturate at two over BFS layers. */
export function directedPath(indexes, startId, endId) {
  for (const [endpoint, id] of [['start', startId], ['end', endId]]) {
    if (typeof id !== 'string' || !indexes.nodesById.has(id)) {
      return Object.freeze({ status: 'invalid', endpoint, code: 'NODE_NOT_IN_VIEW' });
    }
  }
  const distance = new Map([[startId, 0]]), counts = new Map([[startId, 1]]), parents = new Map();
  const queue = [startId];
  for (let head = 0; head < queue.length; head++) {
    const from = queue[head], depth = distance.get(from);
    // All incoming shortest sequences have been counted before this layer expands.
    if (distance.has(endId) && depth >= distance.get(endId)) break;
    for (const edge of orderedEdges(indexes.outgoingByNodeId.get(from))) {
      if (!distance.has(edge.to)) {
        distance.set(edge.to, depth + 1); parents.set(edge.to, edge);
        counts.set(edge.to, counts.get(from)); queue.push(edge.to);
      } else if (distance.get(edge.to) === depth + 1) {
        counts.set(edge.to, Math.min(2, counts.get(edge.to) + counts.get(from)));
      }
    }
  }
  if (!distance.has(endId)) return Object.freeze({ status: 'none' });
  const nodeIds = [endId], edgeIds = [];
  for (let id = endId; id !== startId;) {
    const edge = parents.get(id);
    edgeIds.push(edge.id); nodeIds.push(edge.from); id = edge.from;
  }
  return Object.freeze({ status: 'found', nodeIds: Object.freeze(nodeIds.reverse()),
    edgeIds: Object.freeze(edgeIds.reverse()), alternatives: counts.get(endId) > 1 });
}
