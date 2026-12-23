import { boundTextBox } from '../adapter/layoutDiagnostics.js';
import { fitZoomForBounds, MAX_ZOOM, MIN_ZOOM } from './fit.js';

export { fitZoomForBounds, MAX_ZOOM, MIN_ZOOM, REFERENCE_CANVAS, VIEWPORT_ZOOM_FACTOR } from './fit.js';

// Official zoom bounds; the reader toolbar uses its own finer step.
export const ZOOM_STEP = 0.05;
export const OPEN_ZOOM_MARGIN = 0.06;
export const WHEEL_ZOOM_STEP = ZOOM_STEP;
// Matches Excalidraw's resetShouldCacheIgnoreZoomDebounced delay.
export const WHEEL_ZOOM_SETTLE_MS = 300;
const ANCHOR_PADDING = 24;

/** Camera-only public app state, anchored on a viewport point (client coordinates). */
export function zoomAtViewportPoint(appState, requestedZoom, clientX, clientY) {
  const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(requestedZoom * 1e6) / 1e6));
  const previous = appState.zoom.value;
  const offsetLeft = Number.isFinite(appState.offsetLeft) ? appState.offsetLeft : 0;
  const offsetTop = Number.isFinite(appState.offsetTop) ? appState.offsetTop : 0;
  const vx = Number.isFinite(clientX) ? clientX - offsetLeft : appState.width / 2;
  const vy = Number.isFinite(clientY) ? clientY - offsetTop : appState.height / 2;
  return {
    zoom: { value: zoom },
    scrollX: appState.scrollX + vx * (1 / zoom - 1 / previous),
    scrollY: appState.scrollY + vy * (1 / zoom - 1 / previous),
  };
}

/** Map a Ctrl/Cmd + wheel delta to a smooth, bounded zoom target (~5% per scroll tick). */
export function wheelZoomTarget(currentZoom, deltaY, { deltaMode = 0, step = WHEEL_ZOOM_STEP } = {}) {
  if (!Number.isFinite(currentZoom) || currentZoom <= 0 || !Number.isFinite(deltaY) || deltaY === 0) {
    return null;
  }
  const px = deltaMode === 1 ? deltaY * 32 : deltaMode === 2 ? deltaY * 100 : deltaY;
  const normalized = Math.max(-1, Math.min(1, px / 100));
  const factor = 1 - normalized * step;
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(currentZoom * factor * 1e6) / 1e6));
}

/** Intercept Ctrl/Cmd + wheel on the editor canvas before Excalidraw's coarse wheel zoom.
 * Coalesces wheel events per animation frame while preserving each event's bounded zoom
 * and cursor anchor, and keeps Excalidraw's element canvas cache active during scrolling. */
export function attachWheelZoom(container, {
  getApi,
  applyCamera,
  isEnabled = () => true,
  scheduleFrame,
  cancelFrame,
  settleMs = WHEEL_ZOOM_SETTLE_MS,
} = {}) {
  if (!container || typeof container.addEventListener !== 'function') {
    const noop = () => {};
    noop.cancel = () => {};
    return noop;
  }
  const requestFrame = scheduleFrame ?? (typeof requestAnimationFrame === 'function'
    ? requestAnimationFrame
    : callback => { callback(); return null; });
  const clearFrame = cancelFrame ?? (typeof cancelAnimationFrame === 'function'
    ? cancelAnimationFrame
    : () => {});
  let frameId = null;
  let settleTimer = null;
  let pending = null;
  let baseCamera = null;
  let ignoringZoomCache = false;

  const cancelPending = () => {
    if (frameId !== null) {
      clearFrame(frameId);
      frameId = null;
    }
    pending = null;
    baseCamera = null;
  };

  const resetZoomCache = () => {
    settleTimer = null;
    if (!ignoringZoomCache) return;
    ignoringZoomCache = false;
    const api = getApi?.();
    if (api?.getAppState?.()?.shouldCacheIgnoreZoom) {
      applyCamera(api, { shouldCacheIgnoreZoom: false });
    }
  };

  const scheduleSettle = () => {
    if (settleTimer !== null) clearTimeout(settleTimer);
    settleTimer = setTimeout(resetZoomCache, settleMs);
  };

  const flush = () => {
    frameId = null;
    const queued = pending;
    const expectedBase = baseCamera;
    pending = null;
    baseCamera = null;
    if (!queued || !isEnabled()) return;
    const api = getApi?.();
    const state = api?.getAppState?.();
    if (!state || !matchesCamera(state, expectedBase)) return;
    if (queued.zoom.value === state.zoom.value && queued.scrollX === state.scrollX && queued.scrollY === state.scrollY) return;
    ignoringZoomCache = true;
    applyCamera(api, { ...queued, shouldCacheIgnoreZoom: true });
    scheduleSettle();
  };

  const onWheel = event => {
    if (!(event.metaKey || event.ctrlKey) || !isEnabled()) return;
    if (typeof HTMLCanvasElement === 'undefined' || !(event.target instanceof HTMLCanvasElement)) return;
    if (event.target.closest?.('.lm-inspector, .lm-map-controls-anchor, .lm-canvas-preview-stage')) return;
    const api = getApi?.();
    if (!api) return;
    const state = api.getAppState?.();
    if (!Number.isFinite(state?.zoom?.value) || state.zoom.value <= 0) return;
    if (pending && !matchesCamera(state, baseCamera)) {
      pending = null;
      baseCamera = null;
    }
    const baseState = pending ? { ...state, ...pending } : state;
    const nextZoom = wheelZoomTarget(baseState.zoom.value, event.deltaY, { deltaMode: event.deltaMode });
    if (nextZoom === null) return;
    event.preventDefault();
    event.stopPropagation();
    if (nextZoom === baseState.zoom.value) return;
    if (!pending) {
      baseCamera = { zoom: { value: state.zoom.value }, scrollX: state.scrollX, scrollY: state.scrollY };
    }
    pending = zoomAtViewportPoint(baseState, nextZoom, event.clientX, event.clientY);
    if (frameId === null) frameId = requestFrame(flush);
  };

  container.addEventListener('wheel', onWheel, { passive: false, capture: true });
  const detach = () => {
    container.removeEventListener('wheel', onWheel, { capture: true });
    cancelPending();
    if (settleTimer !== null) {
      clearTimeout(settleTimer);
      settleTimer = null;
    }
    resetZoomCache();
  };
  detach.cancel = cancelPending;
  return detach;
}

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

const READABLE_NAME_PX = 14;
const READABLE_BODY_PX = 12.5;
const READABLE_NAME_ROLES = new Set(['name', 'label']);
const READABLE_BODY_ROLES = new Set(['responsibility', 'outcome', 'body', 'description']);

/** Keep primary node names at least 14 CSS pixels and card body text at least 12.5 CSS pixels in the reading frame. */
export function readableZoomFloor(elements) {
  let floor = 0.6;
  let hasCardRoleText = false;
  const drawCardSizes = [];
  let hasDrawSceneMapping = false;
  for (const element of elements ?? []) {
    if (!element || element.isDeleted) continue;
    const mapping = element.customData?.locusMap;
    if (mapping?.kind === 'node' && (mapping.role === 'part' || (mapping.role === 'shape' && !element.id?.startsWith('lm:')))) {
      hasDrawSceneMapping = true;
    }
    if (element.type !== 'text' || !Number.isFinite(element.fontSize) || element.fontSize <= 0) continue;
    if (mapping?.kind === 'node' && READABLE_NAME_ROLES.has(mapping.role)) {
      hasCardRoleText = true;
      floor = Math.max(floor, READABLE_NAME_PX / element.fontSize);
    } else if (mapping?.kind === 'node' && READABLE_BODY_ROLES.has(mapping.role)) {
      hasCardRoleText = true;
      floor = Math.max(floor, READABLE_BODY_PX / element.fontSize);
    } else if (mapping?.kind === 'node' && element.fontSize >= 10.5) {
      drawCardSizes.push(element.fontSize);
    }
  }
  if (!hasCardRoleText && hasDrawSceneMapping && drawCardSizes.length) {
    // Custom scenes lack tier roles. A small badge or caption should not
    // determine the zoom of every card. Use the upper median of card text.
    drawCardSizes.sort((a, b) => a - b);
    const typical = drawCardSizes[Math.floor(drawCardSizes.length / 2)];
    floor = Math.max(floor, Math.min(1.25, READABLE_NAME_PX / typical));
  }
  return Math.min(MAX_ZOOM, floor);
}

const rotate = (point, centre, angle) => {
  if (!angle) return point;
  const cosine = Math.cos(angle), sine = Math.sin(angle);
  const x = point[0] - centre[0], y = point[1] - centre[1];
  return [centre[0] + x * cosine - y * sine, centre[1] + x * sine + y * cosine];
};

/** Axis-aligned graph bounds for deterministic framing and fit measurements. */
export function sceneBounds(elements) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  let hasPoint = false;
  const include = (x, y) => {
    hasPoint = true;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };
  const byId = new Map();
  for (const element of elements) {
    if (element) byId.set(element.id, element);
  }
  for (const source of elements) {
    const bound = source?.type === 'text' && source.containerId
      ? boundTextBox(source, byId.get(source.containerId)) : null;
    const element = bound ? { ...source, ...bound } : source;
    if (!element || element.isDeleted || !Number.isFinite(element.x) || !Number.isFinite(element.y)) continue;
    const angle = Number.isFinite(element.angle) ? element.angle : 0;
    if (Array.isArray(element.points) && element.points.length
      && element.points.every(pt => Array.isArray(pt) && pt.length === 2 && Number.isFinite(pt[0]) && Number.isFinite(pt[1]))) {
      let localMinX = Infinity, localMinY = Infinity, localMaxX = -Infinity, localMaxY = -Infinity;
      for (const [px, py] of element.points) {
        if (px < localMinX) localMinX = px;
        if (py < localMinY) localMinY = py;
        if (px > localMaxX) localMaxX = px;
        if (py > localMaxY) localMaxY = py;
      }
      const centre = [element.x + (localMinX + localMaxX) / 2, element.y + (localMinY + localMaxY) / 2];
      for (const [px, py] of element.points) {
        const [rx, ry] = rotate([element.x + px, element.y + py], centre, angle);
        include(rx, ry);
      }
      continue;
    }
    if (!Number.isFinite(element.width) || !Number.isFinite(element.height)) continue;
    const centre = [element.x + element.width / 2, element.y + element.height / 2];
    for (const corner of [
      [element.x, element.y],
      [element.x + element.width, element.y],
      [element.x + element.width, element.y + element.height],
      [element.x, element.y + element.height],
    ]) {
      const [rx, ry] = rotate(corner, centre, angle);
      include(rx, ry);
    }
  }
  return hasPoint ? { minX, minY, maxX, maxY } : null;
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


/** Apply any viewer margin in percentage points to a fresh fit, before centering. */
export function fitCamera(elements, appState, { minZoom = MIN_ZOOM, maxZoom = MAX_ZOOM, zoomMargin = 0 } = {}) {
  const bounds = sceneBounds(elements);
  if (!bounds) return zoomAtCenter(appState, minZoom);
  const full = Math.min(maxZoom, fitZoomForBounds(bounds, appState));
  const zoom = Math.max(minZoom, full - zoomMargin);
  return {
    zoom: { value: zoom },
    scrollX: appState.width / (2 * zoom) - (bounds.minX + bounds.maxX) / 2,
    scrollY: appState.height / (2 * zoom) - (bounds.minY + bounds.maxY) / 2,
  };
}

export function matchesCamera(state, camera) {
  return Boolean(camera && state.scrollX === camera.scrollX && state.scrollY === camera.scrollY
    && state.zoom.value === camera.zoom.value);
}

/** Contents clips the left side of the scene. Its controls still use the visible stage. */
export function observeCanvasResize(api, stage, resize) {
  const workspace = stage.closest('.lm-chain-current');
  function measure() {
    const box = stage.getBoundingClientRect();
    const frame = workspace?.getBoundingClientRect() ?? box;
    return {
      width: box.width, height: box.height, workspaceWidth: frame.width,
      left: box.left - frame.left, top: box.top - frame.top,
    };
  }
  let previous = measure();
  const observer = new ResizeObserver(() => {
    const before = previous, after = measure();
    previous = after;
    if (before.width === after.width && before.height === after.height) return;
    if (before.workspaceWidth === after.workspaceWidth && before.left !== after.left) {
      // Screen X = stage left + (scene X + scrollX) * zoom. A wrapping
      // breadcrumb can move the top edge during the same sidebar change.
      const { scrollX, scrollY, zoom } = api.getAppState();
      api.refresh();
      resize({
        scrollX: scrollX + (before.left - after.left) / zoom.value,
        scrollY: scrollY + (before.top - after.top) / zoom.value,
        zoom,
      });
    } else resize();
  });
  observer.observe(stage);
  return {
    // A phone closes Contents after navigating. Frame the destination once
    // at its final size and consume the pending resize notification.
    resizeVisit() { previous = measure(); resize(); },
    disconnect: () => observer.disconnect(),
  };
}

/** Follow the available drawing area only while the reader has left the fit intact. */
export function observeDrawingFit(api, stage, apply) {
  let fitted = null;
  function fit(zoomMargin) {
    api.refresh();
    const { width, height } = stage.getBoundingClientRect();
    if (width <= 0 || height <= 0) return;
    const elements = api.getSceneElements();
    if (!elements.length) return;
    const camera = fitCamera(elements, { ...api.getAppState(), width, height }, { zoomMargin });
    fitted = { camera, zoomMargin };
    // The first observer notification must see the committed camera, not the editor default.
    apply(camera);
  }
  const observer = observeCanvasResize(api, stage, shifted => {
    const state = api.getAppState();
    const followsFit = matchesCamera(state, fitted?.camera) && state.viewModeEnabled;
    if (shifted) {
      fitted = followsFit ? { ...fitted, camera: shifted } : null;
      apply(shifted);
    } else if (followsFit) {
      fit(fitted.zoomMargin);
    } else {
      fitted = null;
      api.refresh();
    }
  });
  return {
    fit,
    ...observer,
    isFitted: state => matchesCamera(state, fitted?.camera),
  };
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
