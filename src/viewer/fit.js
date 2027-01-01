// Official zoom bounds shared by the reader camera and viewport-framed delivery.
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 30;
export const VIEWPORT_ZOOM_FACTOR = 0.94;
export const REFERENCE_CANVAS = Object.freeze({ width: 1400, height: 650 });
export const DESKTOP_VIEWER_WINDOW = Object.freeze({ width: 1280, height: 800 });
export const DEFAULT_CONTENTS_RAIL_WIDTH = 284;
export const DESKTOP_VIEWER_CHROME_HEIGHT = 82;
export const DESKTOP_VIEWER_CANVAS = Object.freeze({
  width: DESKTOP_VIEWER_WINDOW.width - DEFAULT_CONTENTS_RAIL_WIDTH,
  height: DESKTOP_VIEWER_WINDOW.height - DESKTOP_VIEWER_CHROME_HEIGHT,
});

export function fitZoomForBounds(bounds, viewport = REFERENCE_CANVAS, minimum = MIN_ZOOM) {
  if (!bounds || ![viewport?.width, viewport?.height].every(value => Number.isFinite(value) && value > 0)) return MIN_ZOOM;
  const width = Math.max(1, bounds.maxX - bounds.minX), height = Math.max(1, bounds.maxY - bounds.minY);
  return Math.max(minimum, Math.min(MAX_ZOOM, VIEWPORT_ZOOM_FACTOR * Math.min(viewport.width / width, viewport.height / height)));
}
