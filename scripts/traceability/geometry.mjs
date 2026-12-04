// Pure geometry for the traceability measure. Everything here reads drawn
// polylines and card boxes only; no routing or placement decision is taken.
import { measureRoute } from '@locus-forge/locus-draw/geometry';
import { segmentEntersOpenBox } from '@locus-forge/locus-draw/graph-layout';

/** Absolute scene routes retain native shape; never normalize curve editing points. */
export const drawnRoute = edge => edge.route ?? measureRoute({
  x: 0, y: 0, points: edge.points, roundness: edge.roundness,
  roughness: edge.roughness, angle: edge.angle, elbowed: edge.elbowed,
});

export const EPSILON = 1e-6;
/** Points closer than this are one drawn point. */
export const SAME_POINT = 0.5;

export const segmentsOf = points => points.slice(1).map((point, index) => [points[index], point]);
export const segmentLength = ([a, b]) => Math.hypot(b[0] - a[0], b[1] - a[1]);
export const polylineLength = points => segmentsOf(points).reduce((sum, segment) => sum + segmentLength(segment), 0);
export const rect = box => ({ left: box.x, top: box.y, right: box.x + box.width, bottom: box.y + box.height });
export const centreOf = box => [box.x + box.width / 2, box.y + box.height / 2];
// A merged sub-SAME_POINT jog leaves a segment that is off-axis by less than SAME_POINT; it is
// still drawn as a horizontal or vertical line and is classified as one.
export const isHorizontal = ([a, b]) => Math.abs(a[1] - b[1]) < SAME_POINT && Math.abs(a[0] - b[0]) >= SAME_POINT;
export const isVertical = ([a, b]) => Math.abs(a[0] - b[0]) < SAME_POINT && Math.abs(a[1] - b[1]) >= SAME_POINT;

/**
 * Normalize a drawn polyline without changing what the reader sees.
 * Only two kinds of points are removed:
 * - a point within SAME_POINT of the previous kept point;
 * - a middle point of three collinear points that keep the same direction of travel.
 * A turn-back point (collinear, opposite direction) is kept, so a spur stays visible to
 * length and reversal counts. Example: (0,0) → (100,0) → (50,0) → (50,100) stays four points.
 */
export function normalizePolyline(points) {
  const result = [];
  for (const point of points) {
    if (result.length && Math.hypot(point[0] - result.at(-1)[0], point[1] - result.at(-1)[1]) < SAME_POINT) continue;
    result.push([point[0], point[1]]);
    while (result.length >= 3) {
      const [a, b, c] = result.slice(-3);
      const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      const dot = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]);
      if (Math.abs(cross) > EPSILON || dot <= 0) break;
      result.splice(result.length - 2, 1);
    }
  }
  return result;
}

/** Proper interior crossing of two segments (the earlier measure test); returns the point or null. */
export function properCross([[ax, ay], [bx, by]], [[cx, cy], [dx, dy]]) {
  const side = (px, py, qx, qy, rx, ry) => (qx - px) * (ry - py) - (qy - py) * (rx - px);
  const d1 = side(cx, cy, dx, dy, ax, ay), d2 = side(cx, cy, dx, dy, bx, by);
  const d3 = side(ax, ay, bx, by, cx, cy), d4 = side(ax, ay, bx, by, dx, dy);
  if (!(((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0)))) return null;
  const t = d1 / (d1 - d2);
  return [ax + t * (bx - ax), ay + t * (by - ay)];
}

export function pointSegmentDistance(point, [a, b]) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const squared = dx * dx + dy * dy;
  const t = squared < EPSILON ? 0 : Math.max(0, Math.min(1, ((point[0] - a[0]) * dx + (point[1] - a[1]) * dy) / squared));
  return Math.hypot(point[0] - (a[0] + t * dx), point[1] - (a[1] + t * dy));
}

/**
 * Same-axis direction changes along one polyline. `count` is every change; a change between
 * adjacent segments is a `spur` (turn back on the same line), one segment apart is a `uTurn`.
 */
export function reversalsOf(points) {
  const runs = segmentsOf(points).map(segment => {
    if (isHorizontal(segment)) return { axis: 'x', sign: Math.sign(segment[1][0] - segment[0][0]) };
    if (isVertical(segment)) return { axis: 'y', sign: Math.sign(segment[1][1] - segment[0][1]) };
    return { axis: null, sign: 0 };
  });
  let count = 0, spurs = 0, uTurns = 0;
  for (const axis of ['x', 'y']) {
    const along = runs.map((run, index) => ({ ...run, index })).filter(run => run.axis === axis);
    for (let k = 1; k < along.length; k += 1) {
      if (along[k].sign === along[k - 1].sign) continue;
      count += 1;
      const gap = along[k].index - along[k - 1].index;
      if (gap === 1) spurs += 1;
      if (gap === 2) uTurns += 1;
    }
  }
  return { count, spurs, uTurns };
}

/** Nearest side of a rectangle box to a point. */
export function nearestSide(point, box) {
  const r = rect(box);
  const distances = { top: Math.abs(point[1] - r.top), bottom: Math.abs(point[1] - r.bottom), left: Math.abs(point[0] - r.left), right: Math.abs(point[0] - r.right) };
  return Object.entries(distances).sort((a, b) => a[1] - b[1])[0][0];
}

class MinHeap {
  constructor() { this.items = []; }
  get size() { return this.items.length; }
  push(item) {
    const items = this.items;
    items.push(item);
    for (let i = items.length - 1; i > 0;) {
      const parent = (i - 1) >> 1;
      if (items[parent][0] <= items[i][0]) break;
      [items[parent], items[i]] = [items[i], items[parent]];
      i = parent;
    }
  }
  pop() {
    const items = this.items, top = items[0], last = items.pop();
    if (items.length) {
      items[0] = last;
      for (let i = 0; ;) {
        const left = 2 * i + 1, right = left + 1;
        let smallest = i;
        if (left < items.length && items[left][0] < items[smallest][0]) smallest = left;
        if (right < items.length && items[right][0] < items[smallest][0]) smallest = right;
        if (smallest === i) break;
        [items[smallest], items[i]] = [items[i], items[smallest]];
        i = smallest;
      }
    }
    return top;
  }
}

/**
 * Exact L1 shortest obstacle-avoiding distance from one card boundary to another
 * (Hanan grid over all card edges, multi-source Dijkstra). Same grid as the
 * routing research `cardToCardShortest`; only the priority queue differs.
 */
export function cardToCardShortest(source, target, obstacles) {
  const s = rect(source), t = rect(target), blocks = obstacles.map(rect);
  const xs = [...new Set([s.left, s.right, t.left, t.right, ...blocks.flatMap(b => [b.left, b.right]),
    ...[s, t].flatMap(b => [Math.max(b.left, Math.min(b.right, (t.left + t.right) / 2)), Math.max(b.left, Math.min(b.right, (s.left + s.right) / 2))]),
    Math.max(s.left, t.left), Math.min(s.right, t.right)])].sort((a, b) => a - b);
  const ys = [...new Set([s.top, s.bottom, t.top, t.bottom, ...blocks.flatMap(b => [b.top, b.bottom]),
    Math.max(s.top, t.top), Math.min(s.bottom, t.bottom)])].sort((a, b) => a - b);
  const inside = (x, y, b) => x > b.left + EPSILON && x < b.right - EPSILON && y > b.top + EPSILON && y < b.bottom - EPSILON;
  const onBoundary = (x, y, b) => x >= b.left - EPSILON && x <= b.right + EPSILON && y >= b.top - EPSILON && y <= b.bottom + EPSILON && !inside(x, y, b);
  const points = [], index = new Map();
  for (const x of xs) for (const y of ys) {
    if (blocks.some(b => inside(x, y, b)) || inside(x, y, s) || inside(x, y, t)) continue;
    index.set(`${x}|${y}`, points.length);
    points.push([x, y]);
  }
  const blocked = segment => blocks.some(b => segmentEntersOpenBox(segment, b)) || segmentEntersOpenBox(segment, s) || segmentEntersOpenBox(segment, t);
  const adjacent = points.map(() => []);
  const link = (a, b) => {
    const segment = [points[a], points[b]];
    if (blocked(segment)) return;
    const weight = Math.abs(points[a][0] - points[b][0]) + Math.abs(points[a][1] - points[b][1]);
    adjacent[a].push([b, weight]);
    adjacent[b].push([a, weight]);
  };
  const scan = (outer, inner, key) => {
    for (const o of outer) {
      let previous = -1;
      for (const i of inner) {
        const current = index.get(key(o, i));
        if (current === undefined) { previous = -1; continue; }
        if (previous >= 0) link(previous, current);
        previous = current;
      }
    }
  };
  scan(xs, ys, (x, y) => `${x}|${y}`);
  scan(ys, xs, (y, x) => `${x}|${y}`);
  const distance = points.map(p => (onBoundary(p[0], p[1], s) ? 0 : Infinity));
  const heap = new MinHeap();
  distance.forEach((value, i) => { if (value === 0) heap.push([0, i]); });
  const done = new Uint8Array(points.length);
  while (heap.size) {
    const [value, current] = heap.pop();
    if (done[current] || value > distance[current]) continue;
    if (onBoundary(points[current][0], points[current][1], t)) return value;
    done[current] = 1;
    for (const [next, weight] of adjacent[current]) {
      if (value + weight < distance[next]) { distance[next] = value + weight; heap.push([distance[next], next]); }
    }
  }
  return Infinity;
}
