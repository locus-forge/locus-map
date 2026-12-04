import { boundTextBox } from '../adapter/layoutDiagnostics.js';
import { fitZoomForBounds, MAX_ZOOM, MIN_ZOOM } from './fit.js';

export { fitZoomForBounds, MAX_ZOOM, MIN_ZOOM, REFERENCE_CANVAS, VIEWPORT_ZOOM_FACTOR } from './fit.js';

// Official zoom bounds; the reader toolbar uses its own finer step.
export const ZOOM_STEP = 0.05;
const ANCHOR_PADDING = 24;

/** Camera-only public app state, anchored on the editor viewport centre. */
export function zoomAtCenter(appState, requestedZoom) {
  const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(requestedZoom * 1e6) / 1e6));
  const previous = appState.zoom.value;
  return {
    zoom: { value: zoom },
    scrollX: appState.scrollX + appState.width / 2 * (1 / zoom - 1 / previous),
    scrollY: appState.scrollY + appState.height / 2 * (1 / zoom - 1 / previous),
  };
}

/** Keep primary node names at least 14 CSS pixels in the reading frame. */
export function readableZoomFloor(elements) {
  const names = elements.filter(element => element.type === 'text' && !element.isDeleted
    && element.customData?.locusMap?.kind === 'node'
    && ['name', 'label'].includes(element.customData.locusMap.role));
  return Math.min(MAX_ZOOM, Math.max(0.6, ...names.map(element => 14 / element.fontSize)));
}

const rotate = (point, centre, angle) => {
  if (!angle) return point;
  const cosine = Math.cos(angle), sine = Math.sin(angle);
  const x = point[0] - centre[0], y = point[1] - centre[1];
  return [centre[0] + x * cosine - y * sine, centre[1] + x * sine + y * cosine];
};

/** Axis-aligned graph bounds for deterministic framing and fit measurements. */
export function sceneBounds(elements) {
  const points = [];
  const byId = new Map(elements.filter(Boolean).map(element => [element.id, element]));
  for (const source of elements) {
    const bound = source?.type === 'text' && source.containerId
      ? boundTextBox(source, byId.get(source.containerId)) : null;
    const element = bound ? { ...source, ...bound } : source;
    if (!element || element.isDeleted || ![element.x, element.y].every(Number.isFinite)) continue;
    const angle = Number.isFinite(element.angle) ? element.angle : 0;
    if (Array.isArray(element.points) && element.points.length && element.points.every(point => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite))) {
      const localX = element.points.map(point => point[0]), localY = element.points.map(point => point[1]);
      const centre = [element.x + (Math.min(...localX) + Math.max(...localX)) / 2, element.y + (Math.min(...localY) + Math.max(...localY)) / 2];
      points.push(...element.points.map(point => rotate([element.x + point[0], element.y + point[1]], centre, angle)));
      continue;
    }
    if (![element.width, element.height].every(Number.isFinite)) continue;
    const centre = [element.x + element.width / 2, element.y + element.height / 2];
    points.push(...[
      [element.x, element.y],
      [element.x + element.width, element.y],
      [element.x + element.width, element.y + element.height],
      [element.x, element.y + element.height],
    ].map(point => rotate(point, centre, angle)));
  }
  if (!points.length) return null;
  const xs = points.map(point => point[0]), ys = points.map(point => point[1]);
  return { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
}

/** Choose whole-view fit when it remains readable; otherwise anchor the
 * readable floor at the content start instead of centring an oversized bbox. */
export function readableFrame(elements, appState, firstCard) {
  const bounds = sceneBounds(elements);
  const floor = readableZoomFloor(elements);
  const fitZoom = fitZoomForBounds(bounds, appState);
  if (!bounds || fitZoom >= floor) return { mode: 'fit', bounds, floor, fitZoom };
  let scrollX = ANCHOR_PADDING / floor - bounds.minX;
  if (firstCard && (bounds.maxX - bounds.minX) * floor + 2 * ANCHOR_PADDING > appState.width) {
    // Leave a little room for hierarchy arrows without letting a wide routing
    // gutter push the first task title to the far right of a narrow canvas.
    const inset = Math.max(12, Math.min(72, appState.width - firstCard.width * floor - 12));
    scrollX = Math.min(scrollX, inset / floor - firstCard.x);
  }
  return {
    mode: 'anchor', bounds, floor, fitZoom,
    camera: {
      zoom: { value: floor },
      scrollX,
      scrollY: ANCHOR_PADDING / floor - bounds.minY,
    },
  };
}


/** Exact camera fit; the native convenience command quantizes zoom to tenths. */
export function fitCamera(elements, appState, {minZoom=MIN_ZOOM,maxZoom=MAX_ZOOM}={}) {
  const bounds=sceneBounds(elements);
  if(!bounds)return zoomAtCenter(appState,minZoom);
  const zoom=Math.min(maxZoom,Math.max(minZoom,fitZoomForBounds(bounds,appState)));
  return {zoom:{value:zoom},scrollX:appState.width/(2*zoom)-(bounds.minX+bounds.maxX)/2,
    scrollY:appState.height/(2*zoom)-(bounds.minY+bounds.maxY)/2};
}

/** Pan only by the overflow. An oversized target can already cover the available viewport. */
export function revealCamera(bounds, camera, viewport) {
  if (!bounds) return camera;
  const zoom = camera.zoom.value;
  function reveal(start, end, scroll, size) {
    const inset = Math.min(12, size / 4);
    const leading = (start + scroll) * zoom, trailing = (end + scroll) * zoom;
    if (trailing - leading > size - 2 * inset) {
      if (leading > inset) return inset / zoom - start;
      if (trailing < inset) return inset / zoom - start;
      if (trailing < size - inset) return (size - inset) / zoom - end;
      return scroll;
    }
    if (leading < inset) return inset / zoom - start;
    if (trailing > size - inset) return (size - inset) / zoom - end;
    return scroll;
  }
  return { zoom: camera.zoom, scrollX: reveal(bounds.minX, bounds.maxX, camera.scrollX, viewport.width),
    scrollY: reveal(bounds.minY, bounds.maxY, camera.scrollY, viewport.height) };
}
