// The one calculation of the traceability metrics (plan §2 A1, definitions §4.3).
// Input is geometry only: card boxes and native measured paths; legacy shape metrics are polyline-only. The CLI,
// the tests and the saved-scene mode all call measureGeometry.
import {
  EPSILON, SAME_POINT, cardToCardShortest, centreOf, drawnRoute, isHorizontal, isVertical, nearestSide, normalizePolyline,
  pointSegmentDistance, polylineLength, properCross, rect, reversalsOf, segmentsOf,
} from './geometry.mjs';

/** Fixed before any comparison (plan §2 A1, §4.3). */
export const DEFINITIONS = Object.freeze({
  crossingSiteRadius: 160,
  forkRadius: 16,
  parallelGap: 16,
  parallelMinOverlap: 30,
  hugGap: 24,
  hugMinOverlap: 40,
  portSeparation: 18,
  alignMargin: 36,
  samePoint: SAME_POINT,
});

const round = (value, digits = 0) => (Number.isFinite(value) ? Number(value.toFixed(digits)) : value);
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

function axisRange([a, b], horizontal) {
  return horizontal ? [Math.min(a[0], b[0]), Math.max(a[0], b[0])] : [Math.min(a[1], b[1]), Math.max(a[1], b[1])];
}

/** Interval overlap of the two cards' projections on one axis (negative = gap). */
function projectionOverlap(a, b, axis) {
  return axis === 'x' ? Math.min(a.right, b.right) - Math.max(a.left, b.left) : Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
}

function crossingsOf(routes) {
  const crossings = [];
  for (let i = 0; i < routes.length; i += 1) for (let j = i + 1; j < routes.length; j += 1) {
    for (const a of routes[i].segments) for (const b of routes[j].segments) {
      const point = properCross(a, b);
      if (point) crossings.push({ a: routes[i].id, b: routes[j].id, point });
    }
  }
  return crossings;
}

/** Crossings that share a route and lie within the radius merge into one visible site. */
function crossingSites(crossings, radius) {
  const parent = crossings.map((_, i) => i);
  const find = i => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < crossings.length; i += 1) for (let j = i + 1; j < crossings.length; j += 1) {
    const ci = crossings[i], cj = crossings[j];
    const share = [ci.a, ci.b].some(id => id === cj.a || id === cj.b);
    if (share && distance(ci.point, cj.point) <= radius) parent[find(i)] = find(j);
  }
  crossings.forEach((crossing, i) => { crossing.site = find(i); });
  return new Set(crossings.map((_, i) => find(i))).size;
}

/** Parallel same-axis segments of different routes: close runs (≤ gap, > min overlap) and shared runs (gap 0). */
function parallelRuns(routes, { parallelGap, parallelMinOverlap }) {
  const close = [], shared = [];
  for (let i = 0; i < routes.length; i += 1) for (let j = i + 1; j < routes.length; j += 1) {
    for (const a of routes[i].segments) for (const b of routes[j].segments) {
      const horizontal = isHorizontal(a);
      if (!(horizontal ? isHorizontal(b) : isVertical(a) && isVertical(b))) continue;
      const gap = horizontal ? Math.abs(a[0][1] - b[0][1]) : Math.abs(a[0][0] - b[0][0]);
      if (gap >= parallelGap) continue; // §4.3: strictly closer than 16
      const [lo1, hi1] = axisRange(a, horizontal), [lo2, hi2] = axisRange(b, horizontal);
      const overlap = Math.min(hi1, hi2) - Math.max(lo1, lo2);
      const run = { a: routes[i].id, b: routes[j].id, gap: round(gap, 2), overlap: round(overlap, 1), horizontal,
        coordinate: horizontal ? a[0][1] : a[0][0], from: Math.max(lo1, lo2), to: Math.min(hi1, hi2) };
      if (overlap > parallelMinOverlap) close.push(run);
      if (gap < SAME_POINT && overlap > SAME_POINT) shared.push(run);
    }
  }
  return { close, shared };
}

/**
 * Contacts between two routes that are neither a proper crossing nor part of a shared run:
 * a vertex (bend or end) of one route lying on the other route.
 */
function touchesOf(routes, sharedRuns) {
  const touches = [], seen = new Set();
  const onSharedRun = (a, b, point) => sharedRuns.some(run => pairKey(run.a, run.b) === pairKey(a, b)
    && Math.abs((run.horizontal ? point[1] : point[0]) - run.coordinate) < SAME_POINT
    && (run.horizontal ? point[0] : point[1]) >= run.from - SAME_POINT && (run.horizontal ? point[0] : point[1]) <= run.to + SAME_POINT);
  for (let i = 0; i < routes.length; i += 1) for (let j = i + 1; j < routes.length; j += 1) {
    for (const [own, other] of [[routes[i], routes[j]], [routes[j], routes[i]]]) {
      for (const point of own.points) {
        if (!other.segments.some(segment => pointSegmentDistance(point, segment) < SAME_POINT)) continue;
        const key = `${pairKey(own.id, other.id)}|${Math.round(point[0])}|${Math.round(point[1])}`;
        if (seen.has(key) || onSharedRun(own.id, other.id, point)) continue;
        seen.add(key);
        touches.push({ a: routes[i].id, b: routes[j].id, point: point.map(value => round(value, 1)) });
      }
    }
  }
  return touches;
}

/** Pairs of ends on one card side whose port order is the reverse of their partners' clockwise order. */
function portInversionsOf(nodes, routes) {
  const inversions = [];
  const start = { top: -180, right: -90, bottom: 0, left: 90 };
  for (const [nodeId, node] of nodes) {
    const ends = [];
    for (const route of routes) {
      if (route.from === nodeId) ends.push({ id: route.id, point: route.points[0], partner: route.to });
      if (route.to === nodeId) ends.push({ id: route.id, point: route.points.at(-1), partner: route.from });
    }
    const bySide = new Map();
    for (const end of ends) {
      const side = nearestSide(end.point, node.box);
      if (!bySide.has(side)) bySide.set(side, []);
      bySide.get(side).push(end);
    }
    const [cx, cy] = centreOf(node.box);
    for (const [side, items] of bySide) {
      const along = p => (side === 'top' ? p[0] : side === 'right' ? p[1] : side === 'bottom' ? -p[0] : -p[1]);
      const angle = end => {
        const [px, py] = centreOf(nodes.get(end.partner).box);
        return (((Math.atan2(py - cy, px - cx) * 180) / Math.PI - start[side]) % 360 + 360) % 360;
      };
      for (let i = 0; i < items.length; i += 1) for (let j = i + 1; j < items.length; j += 1) {
        const a = items[i], b = items[j];
        if (a.partner === b.partner) continue;
        const portOrder = Math.sign(along(a.point) - along(b.point)), partnerOrder = Math.sign(angle(a) - angle(b));
        if (portOrder && partnerOrder && portOrder !== partnerOrder) inversions.push({ node: nodeId, side, a: a.id, b: b.id });
      }
    }
  }
  return inversions;
}

/** A segment running along a foreign card side closer than hugGap over more than hugMinOverlap. */
function hugsOf(nodes, routes, { hugGap, hugMinOverlap }) {
  const hugs = [];
  for (const route of routes) for (const segment of route.segments) for (const [id, node] of nodes) {
    if (id === route.from || id === route.to) continue;
    const horizontal = isHorizontal(segment);
    if (!horizontal && !isVertical(segment)) continue;
    const r = rect(node.box), [a] = segment;
    const [lo, hi] = axisRange(segment, horizontal);
    const overlap = Math.min(hi, horizontal ? r.right : r.bottom) - Math.max(lo, horizontal ? r.left : r.top);
    const gap = horizontal ? Math.min(Math.abs(a[1] - r.top), Math.abs(a[1] - r.bottom)) : Math.min(Math.abs(a[0] - r.left), Math.abs(a[0] - r.right));
    if (overlap > hugMinOverlap && gap < hugGap) hugs.push({ edge: route.id, card: id, gap: round(gap, 1), overlap: round(overlap) });
  }
  return hugs;
}

export function cardOverlapsOf(nodes, ancestorPairs = new Set()) {
  const list = [...nodes].map(([id, node]) => ({ id, r: rect(node.box) }));
  const overlaps = [];
  for (let i = 0; i < list.length; i += 1) for (let j = i + 1; j < list.length; j += 1) {
    const a = list[i].r, b = list[j].r;
    const enclosed = (parent, child) => child.left >= parent.left - 1 && child.right <= parent.right + 1
      && child.top >= parent.top - 1 && child.bottom <= parent.bottom + 1;
    if (ancestorPairs.has(`${list[i].id}\u0000${list[j].id}`) && enclosed(a, b)
        || ancestorPairs.has(`${list[j].id}\u0000${list[i].id}`) && enclosed(b, a)) continue;
    if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1
        && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) overlaps.push([list[i].id, list[j].id]);
  }
  return overlaps;
}

/**
 * Shape of one edge against its two cards:
 * - alignable: the facing sides overlap by more than alignMargin, so a straight line fits (M7 when bent);
 * - zigzag (M8): two bends where an L-shape would do (cards separated, no straight line fits).
 * Obstacles are ignored on purpose: these are author heuristics, not routing claims.
 */
function shapeOf(source, target, bends, alignMargin) {
  const a = rect(source), b = rect(target);
  const xOverlap = projectionOverlap(a, b, 'x'), yOverlap = projectionOverlap(a, b, 'y');
  const separatedX = xOverlap <= 0, separatedY = yOverlap <= 0;
  if (!separatedX && !separatedY) return { alignable: false, alignedButBent: false, zigzag: false };
  const alignable = (separatedX && yOverlap > alignMargin) || (separatedY && xOverlap > alignMargin);
  return { alignable, alignedButBent: alignable && bends > 0, zigzag: !alignable && bends === 2 };
}

/**
 * @param {Map<string, {box: {x:number,y:number,width:number,height:number}}>} nodes card boxes by node id
 * @param {{id:string, from:string, to:string, points:number[][], route?:object, roundness?:object}[]} edges absolute routes
 * @param {{shortestPaths?: boolean}} options shortestPaths=false skips the card-to-card search (excessPath = null)
 */
export function measureGeometry(nodes, edges, { shortestPaths = true, ancestorPairs = new Set() } = {}) {
  const d = DEFINITIONS;
  const routes = edges.map(edge => {
    const measured = drawnRoute(edge);
    const points = measured.kind === 'native-curve' ? measured.points : normalizePolyline(edge.points);
    return { measured, id: edge.id, from: edge.from, to: edge.to, points, segments: segmentsOf(points), bends: points.slice(1, -1) };
  });
  const curved = routes.filter(route => route.measured.kind === 'native-curve');
  // Legacy bend/run/crossing definitions have no certified curve interpretation.
  const polylines = routes.filter(route => route.measured.kind === 'polyline');
  const crossings = crossingsOf(polylines);
  for (const crossing of crossings) {
    const pair = routes.filter(route => route.id === crossing.a || route.id === crossing.b);
    crossing.fork = pair.some(route => route.bends.some(bend => distance(bend, crossing.point) < d.forkRadius));
  }
  const sites = crossingSites(crossings, d.crossingSiteRadius);
  const { close, shared } = parallelRuns(polylines, d);
  const touches = touchesOf(polylines, shared);
  const inversions = portInversionsOf(nodes, routes);
  const hugs = hugsOf(nodes, polylines, d);
  const perEdge = routes.map(route => {
    const source = nodes.get(route.from).box, target = nodes.get(route.to).box;
    const nativeCurve = route.measured.kind === 'native-curve';
    const length = nativeCurve ? route.measured.length : polylineLength(route.points);
    const rawShortest = shortestPaths && !nativeCurve && route.from !== route.to
      ? cardToCardShortest(source, target, [...nodes].filter(([id]) => id !== route.from && id !== route.to).map(([, node]) => node.box))
      : null;
    const shortest = rawShortest !== null && Number.isFinite(rawShortest) ? rawShortest : null;
    const bends = nativeCurve ? null : route.points.length - 2;
    const reversals = reversalsOf(route.points);
    return {
      id: route.id, from: route.from, to: route.to,
      routeKind: route.measured.kind, lengthError: nativeCurve ? route.measured.lengthError : 0,
      length, shortest,
      excessPath: shortest === null || !Number.isFinite(shortest) ? null : length - shortest,
      detourCard: shortest === null || !Number.isFinite(shortest) ? null : (shortest > EPSILON ? length / shortest : 1),
      bends, reversals: reversals.count, spurs: reversals.spurs, uTurns: reversals.uTurns,
      crossings: crossings.filter(c => c.a === route.id || c.b === route.id).length,
      hugs: hugs.filter(hug => hug.edge === route.id).length,
      leftward: centreOf(target)[0] < centreOf(source)[0] - 1,
      ...shapeOf(source, target, bends, d.alignMargin),
      points: route.points.map(point => point.map(value => round(value, 2))),
    };
  });
  const count = predicate => perEdge.filter(predicate).length;
  const sum = key => perEdge.reduce((total, edge) => total + (edge[key] ?? 0), 0);
  const maximum = key => perEdge.reduce((best, edge) => (edge[key] === null ? best : Math.max(best, edge[key])), 0);
  const edgeCount = perEdge.length;
  const metrics = {
    nodeCount: nodes.size, edgeCount,
    crossingPairs: crossings.length,
    crossingSites: sites,
    edgesWithCrossing: count(edge => edge.crossings > 0),
    forks: crossings.filter(c => c.fork).length,
    closeParallelRuns: close.length,
    sharedRuns: shared.length,
    touches: touches.length,
    portInversions: inversions.length,
    cardHugs: hugs.length,
    cardOverlaps: cardOverlapsOf(nodes, ancestorPairs).length,
    reversals: sum('reversals'), spurs: sum('spurs'), uTurns: sum('uTurns'),
    excessPathMax: shortestPaths ? round(maximum('excessPath'), 1) : null,
    excessPathTotal: shortestPaths ? round(sum('excessPath')) : null,
    detourCardMax: shortestPaths ? round(Math.max(1, maximum('detourCard')), 3) : null,
    lengthTotal: round(sum('length')),
    bendsMax: maximum('bends'), bendsTotal: sum('bends'),
    bentEdges: count(edge => edge.bends > 0),
    edgesOverOneBend: count(edge => edge.bends > 1),
    straightShare: edgeCount ? round(count(edge => edge.bends === 0) / edgeCount, 2) : null,
    atMostOneBendShare: edgeCount ? round(count(edge => edge.bends <= 1) / edgeCount, 2) : null,
    alignedButBent: count(edge => edge.alignedButBent),
    zigzags: count(edge => edge.zigzag),
    leftwardEdges: count(edge => edge.leftward),
  };
  const notApplicable = curved.length ? [
    'crossingPairs', 'crossingSites', 'edgesWithCrossing', 'forks', 'closeParallelRuns',
    'sharedRuns', 'touches', 'cardHugs', 'reversals', 'spurs', 'uTurns',
    'excessPathMax', 'excessPathTotal', 'detourCardMax', 'bendsMax', 'bendsTotal',
    'bentEdges', 'edgesOverOneBend', 'straightShare', 'atMostOneBendShare', 'alignedButBent', 'zigzags',
  ] : [];
  for (const key of notApplicable) metrics[key] = null;
  for (const edge of perEdge) {
    if (curved.length) edge.crossings = null;
    if (edge.routeKind === 'native-curve') for (const key of [
      'bends', 'reversals', 'spurs', 'uTurns', 'hugs', 'alignable', 'alignedButBent', 'zigzag',
    ]) edge[key] = null;
  }
  return {
    metrics, perEdge,
    applicability: { nativeCurveEdges: curved.map(route => route.id), notApplicable,
      reason: curved.length ? 'Legacy polyline definitions are not calibrated for native curves; null is not a zero or a threshold pass.' : null },
    detail: {
      crossings: crossings.map(c => ({ a: c.a, b: c.b, point: c.point.map(v => round(v, 1)), site: c.site, fork: c.fork })),
      closeParallelRuns: close.map(({ a, b, gap, overlap }) => ({ a, b, gap, overlap })),
      sharedRuns: shared.map(({ a, b, overlap }) => ({ a, b, overlap })),
      touches, portInversions: inversions, cardHugs: hugs,
      ...(curved.length ? { crossings: null, closeParallelRuns: null, sharedRuns: null, touches: null, cardHugs: null } : {}),
    },
  };
}

/**
 * Overlaps of the edge labels as actually placed: the router's label boxes for a fresh build,
 * the bound text elements for a saved scene. Boxes are { left, top, right, bottom }.
 * @param {Map<string, {box: object}>} nodes card boxes
 * @param {{id:string, points:number[][], route?:object, roundness?:object}[]} edges absolute routes
 * @param {Map<string, {left:number, top:number, right:number, bottom:number}>} labels label box per edge id
 */
export function measureLabels(nodes, edges, labels) {
  const overlaps = (a, b) => a.left < b.right - EPSILON && b.left < a.right - EPSILON && a.top < b.bottom - EPSILON && b.top < a.bottom - EPSILON;
  const cards = [...nodes].map(([id, node]) => [id, rect(node.box)]);
  const perEdge = new Map(edges.map(edge => [edge.id, { labelOnCard: 0, labelOnForeignEdge: 0 }]));
  const detail = { labelOnCard: [], labelOnLabel: [], labelOnForeignEdge: [] };
  const routes = new Map(edges.map(edge => [edge.id, drawnRoute(edge)]));
  const placed = [...labels].filter(([id]) => perEdge.has(id));
  for (const [id, label] of placed) {
    for (const [cardId, card] of cards) if (overlaps(label, card)) { perEdge.get(id).labelOnCard += 1; detail.labelOnCard.push([id, cardId]); }
    for (const other of edges) {
      if (other.id === id || !routes.get(other.id).intersectsBox(label)) continue;
      perEdge.get(id).labelOnForeignEdge += 1;
      detail.labelOnForeignEdge.push([id, other.id]);
    }
  }
  for (let i = 0; i < placed.length; i += 1) for (let j = i + 1; j < placed.length; j += 1) {
    if (overlaps(placed[i][1], placed[j][1])) detail.labelOnLabel.push([placed[i][0], placed[j][0]]);
  }
  return {
    metrics: { labelOnCard: detail.labelOnCard.length, labelOnLabel: detail.labelOnLabel.length, labelOnForeignEdge: detail.labelOnForeignEdge.length },
    perEdge, detail,
  };
}

/** Output form of a per-edge record: lengths to 0.1, ratios to 0.001 (aggregates use raw values). */
export function roundedEdge(edge) {
  return { ...edge, length: round(edge.length, 1), shortest: edge.shortest === null || !Number.isFinite(edge.shortest) ? null : round(edge.shortest, 1),
    excessPath: edge.excessPath === null ? null : round(edge.excessPath, 1), detourCard: edge.detourCard === null ? null : round(edge.detourCard, 3) };
}

/**
 * Metrics along one reader trace (an ordered list of edge ids already checked to be a connected
 * directed path). Uses the same crossings, forks and runs as the whole view.
 */
export function measureTrace(measured, edgeIds) {
  const set = new Set(edgeIds);
  const { crossings, closeParallelRuns, sharedRuns, touches } = measured.detail;
  if (crossings === null) {
    const edges = edgeIds.map(id => measured.perEdge.find(edge => edge.id === id));
    return { edges: edgeIds, crossings: null, crossingSites: null, internalCrossings: null,
      forks: null, closeParallelRuns: null, sharedRuns: null, touches: null,
      reversals: edges.some(edge => edge.reversals === null) ? null : edges.reduce((sum, edge) => sum + edge.reversals, 0),
      excessPath: edges.some(edge => edge.excessPath === null) ? null : round(edges.reduce((sum, edge) => sum + edge.excessPath, 0)),
      bends: edges.some(edge => edge.bends === null) ? null : edges.reduce((sum, edge) => sum + edge.bends, 0),
      researchAmbiguousForks: null, crossedBy: null };
  }
  const involves = item => set.has(item.a) || set.has(item.b);
  const foreign = crossings.filter(c => set.has(c.a) !== set.has(c.b));
  const internal = crossings.filter(c => set.has(c.a) && set.has(c.b));
  const close = closeParallelRuns.filter(involves);
  const edges = edgeIds.map(id => measured.perEdge.find(edge => edge.id === id));
  const total = key => edges.reduce((sum, edge) => sum + (edge[key] ?? 0), 0);
  return {
    edges: edgeIds,
    crossings: foreign.length,
    crossingSites: new Set(foreign.map(c => c.site)).size,
    internalCrossings: internal.length,
    forks: crossings.filter(c => c.fork && involves(c)).length,
    closeParallelRuns: close.length,
    sharedRuns: sharedRuns.filter(involves).length,
    touches: touches.filter(involves).length,
    reversals: total('reversals'),
    excessPath: edges.some(edge => edge.excessPath === null) ? null : round(total('excessPath')),
    bends: total('bends'),
    // The routing research counted foreign forks, close runs and internal crossings as one number.
    researchAmbiguousForks: foreign.filter(c => c.fork).length + close.length + internal.length,
    crossedBy: [...new Set(foreign.map(c => (set.has(c.a) ? c.b : c.a)))].sort(),
  };
}
