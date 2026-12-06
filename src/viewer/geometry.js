import { semanticElementId } from '../adapter/identity.js';
import { boundTextBox } from '../adapter/layoutDiagnostics.js';

/** Excalidraw's point-based elements rotate around their local point-bounds
 * midpoint, not x + width / 2. Negative points are common for return arrows.
 * This matches the official 0.18.1 uncached LinearElementEditor and free-draw
 * bounds path. Native curves still use their polyline here for hit/highlight. */
export function rotationCenter(element) {
  let localX = element.width / 2, localY = element.height / 2;
  if (['arrow', 'line', 'freedraw'].includes(element.type) && element.points?.length) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [x, y] of element.points) {
      minX = Math.min(minX, x); maxX = Math.max(maxX, x);
      minY = Math.min(minY, y); maxY = Math.max(maxY, y);
    }
    localX = (minX + maxX) / 2; localY = (minY + maxY) / 2;
  }
  return { x: element.x + localX, y: element.y + localY, localX, localY };
}

/** Fixed-size drilldown controls use scene anchors from the actual installed
 * element. Edge targets sit beside their label instead of covering the action. */
export function drilldownAnchor(elementsById, id, zoom, { side = 'right' } = {}) {
  const node = elementsById.get(semanticElementId('node', id));
  const label = elementsById.get(semanticElementId('edge', id, 'label'));
  const arrow = elementsById.get(semanticElementId('edge', id));
  const bound = arrow && !arrow.isDeleted && label && !label.isDeleted
    ? label.containerId === null ? label : boundTextBox(label, arrow) : null;
  const element = node && !node.isDeleted ? node : bound;
  if (!element) return null;
  // A node action straddles its actual corner at every zoom. A fixed screen
  // offset detached it from miniature cards and changed the apparent owner.
  const dx = element === node ? element.width / 2 * (side === 'left' ? -1 : 1)
    : element.width / 2 + 18 / zoom;
  const dy = element === node ? -element.height / 2 : 0;
  const angle = element.angle || 0, center = rotationCenter(element);
  return { sceneX: center.x + dx * Math.cos(angle) - dy * Math.sin(angle),
    sceneY: center.y + dx * Math.sin(angle) + dy * Math.cos(angle) };
}


export function placeTargetTooltip(point, buttonSize, tooltip, stage) {
  const left=Math.max(8,Math.min(point.x+buttonSize-tooltip.width,stage.width-tooltip.width-8));
  const below=point.y+buttonSize+8;
  const top=below+tooltip.height<=stage.height-8?below:Math.max(8,point.y-tooltip.height-8);
  return {left:left-point.x,top:top-point.y};
}

/** Compute clickable hit-area (>= 22px) and zoom-scaled visual badge size (12-24px) for a drilldown control. */
export function drilldownSizing(shape, zoom) {
  const safeZoom = Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
  const screenMin = shape && Number.isFinite(shape.width) && Number.isFinite(shape.height)
    ? Math.min(shape.width, shape.height) * safeZoom
    : 120 * safeZoom;
  const scale = Math.max(0, Math.min(1, (Math.min(safeZoom, screenMin / 120) - 0.25) / 0.75));
  const visual = Math.round(12 + 12 * scale);
  const hit = visual <= 16 ? 22 : visual <= 20 ? 24 : 28;
  return { hit, visual };
}

/** Prefer a fully visible card-corner anchor, including after node rotation. */
export function placeDrilldownButton(points, size, stage) {
  const candidates = points.map(point => ({ x: point.x - size / 2, y: point.y - size / 2 }));
  const visible = point => point.x >= 0 && point.y >= 0
    && point.x + size <= stage.width && point.y + size <= stage.height;
  const whole = candidates.find(visible);
  if (whole) return whole;
  const area = point => Math.max(0, Math.min(point.x + size, stage.width) - Math.max(0, point.x))
    * Math.max(0, Math.min(point.y + size, stage.height) - Math.max(0, point.y));
  const partial = candidates.sort((a, b) => area(b) - area(a))[0];
  if (!partial || area(partial) === 0) return null;
  return { x: Math.max(0, Math.min(partial.x, stage.width - size)),
    y: Math.max(0, Math.min(partial.y, stage.height - size)) };
}
