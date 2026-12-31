import { resolveSemanticSelection } from '../adapter/index.js';
import { rotationCenter } from './geometry.js';

const finite = value => typeof value === 'number' && Number.isFinite(value);

/** Rotate a scene point into an element's unrotated local coordinate system. */
export function localPoint(element, point) {
  const center = rotationCenter(element);
  const angle = -(element.angle || 0);
  const dx = point.x - center.x, dy = point.y - center.y;
  return {
    x: dx * Math.cos(angle) - dy * Math.sin(angle) + center.localX,
    y: dx * Math.sin(angle) + dy * Math.cos(angle) + center.localY,
  };
}

function segmentDistance(point, from, to) {
  const dx = to[0] - from[0], dy = to[1] - from[1];
  const length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((point.x - from[0]) * dx + (point.y - from[1]) * dy) / length)) : 0;
  return Math.hypot(point.x - from[0] - t * dx, point.y - from[1] - t * dy);
}

export function containsPoint(element, point, tolerance = 6) {
  if (element.isDeleted || ![element.x, element.y, element.width, element.height, point.x, point.y].every(finite)) return false;
  const local = localPoint(element, point);
  if (['arrow', 'line', 'freedraw'].includes(element.type)) {
    return element.points?.some((next, index, points) => index > 0 && segmentDistance(local, points[index - 1], next) <= tolerance) || false;
  }
  const width = Math.max(element.width, tolerance * 2);
  const height = Math.max(element.height, tolerance * 2);
  const x = Math.abs(local.x - element.width / 2), y = Math.abs(local.y - element.height / 2);
  if (element.type === 'diamond') return x / (width / 2) + y / (height / 2) <= 1;
  if (element.type === 'ellipse') return (x / (width / 2)) ** 2 + (y / (height / 2)) ** 2 <= 1;
  return x <= width / 2 && y <= height / 2;
}

/** Small child shapes win over surrounding component boundaries. Labels/images
 * win their exact painted bounds. The adapter alone resolves semantic identity. */
export function hitCandidates(elements, point, zoom = 1, model) {
  const tolerance = 6 / Math.max(0.1, zoom);
  const native = model?.plantuml;
  const hits = [];
  for (const [index, element] of elements.entries()) {
    // Expanding native boxes at low zoom can put the next row's caption on
    // top of a message. Only thin sequence strokes need a larger target.
    const stroke = native?.kind === 'sequence' && ['line', 'arrow'].includes(element.type);
    let rank = ['text', 'image'].includes(element.type) ? 0 : 2;
    let distance = 0;
    if (stroke) {
      if (element.isDeleted || !element.points?.length) continue;
      const ink = (element.strokeWidth ?? 1) / 2;
      const local = localPoint(element, point);
      distance = Infinity;
      for (let i = 1; i < element.points.length; i++) {
        distance = Math.min(distance, segmentDistance(local, element.points[i - 1], element.points[i]));
      }
      if (!finite(distance) || distance > Math.max(ink, Math.min(6, tolerance))) continue;
      // A painted message wins at a lifeline crossing. Nearby strokes come
      // after direct hits, with the closest message first.
      if (element.type === 'arrow') rank = distance <= ink ? 1 : 3;
      else if (distance > ink) rank = 4;
    } else if (!containsPoint(element, point, native ? 0 : tolerance)) continue;
    hits.push({ element, index, rank, distance });
  }
  hits.sort((a, b) => a.rank - b.rank || a.distance - b.distance
    || Math.max(1, a.element.width) * Math.max(1, a.element.height) - Math.max(1, b.element.width) * Math.max(1, b.element.height)
    || b.index - a.index);
  const ids = [];
  for (const { element } of hits) {
    ids.push(element.id);
    // An unbound label or call must not open an unrelated item behind it.
    if (native && (element.type === 'text' || native.kind === 'sequence' && element.type === 'arrow')) break;
  }
  return ids;
}

export function singleSelection(result) {
  if (!result.valid || result.nodeIds.length + result.edgeIds.length !== 1) return null;
  return result.nodeIds.length ? { kind: 'node', id: result.nodeIds[0] } : { kind: 'edge', id: result.edgeIds[0] };
}

export function resolveHit(model, elements, point, zoom = 1, resolveSelection = resolveSemanticSelection) {
  for (const id of hitCandidates(elements, point, zoom, model)) {
    const result = resolveSelection(model, elements, [id]);
    if (!result.valid) return { ...result, focus: null };
    const focus = singleSelection(result);
    if (focus) return { ...result, focus };
  }
  const result = resolveSelection(model, elements, []);
  return { ...result, focus: null };
}

/** Build painted hit boxes for bound text and lazily cache whether each
 * element ID resolves to a single clickable semantic item for one scene snapshot. */
export function createClickableHitCache(model, elements, resolveSelection = resolveSemanticSelection, paintedBox = null) {
  const byId = paintedBox ? new Map(elements.map(element => [element.id, element])) : null;
  const hitElements = paintedBox ? elements.map(element => {
    const box = element.containerId ? paintedBox(element, byId.get(element.containerId)) : null;
    return box ? { ...element, ...box } : element;
  }) : elements;
  const clickableById = new Map();
  return (point, zoom = 1) => {
    for (const id of hitCandidates(hitElements, point, zoom, model)) {
      let state = clickableById.get(id);
      if (state === undefined) {
        const result = resolveSelection(model, elements, [id]);
        state = !result.valid ? 'invalid' : Boolean(singleSelection(result));
        clickableById.set(id, state);
      }
      if (state === 'invalid') return false;
      if (state) return true;
    }
    return false;
  };
}

/** Mutable gesture state lives outside React render state. No pointer capture,
 * cancellation, or event prevention: Excalidraw keeps native pan/zoom/edit input. */
export function createGestureTracker(threshold = 5) {
  const pointers = new Set();
  let gesture = null;
  return {
    down(event, eligible = true) {
      pointers.add(event.pointerId);
      if (pointers.size > 1) { if (gesture) gesture.cancelled = true; return; }
      if (!eligible || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) { gesture = null; return; }
      gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, distance: 0, cancelled: false };
    },
    move(event) {
      if (gesture?.id === event.pointerId) gesture.distance = Math.max(gesture.distance, Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y));
    },
    up(event) {
      this.move(event);
      const clicked = gesture?.id === event.pointerId && !gesture.cancelled && gesture.distance <= threshold;
      pointers.delete(event.pointerId);
      if (!pointers.size || gesture?.id === event.pointerId) gesture = null;
      return Boolean(clicked);
    },
    cancel(event) { if (gesture) gesture.cancelled = true; pointers.delete(event.pointerId); if (!pointers.size) gesture = null; },
    isActive() { return pointers.size > 0; },
    reset() { pointers.clear(); gesture = null; },
  };
}
