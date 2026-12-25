import React, { useEffect, useState } from 'react';
import { MAX_ZOOM, MIN_ZOOM } from './camera.js';

function zoomDisplay(value) {
  const safe = Number.isFinite(value) && value > 0 ? value : 1;
  return {
    percent: Math.round(safe * 100),
    atMin: safe <= MIN_ZOOM,
    atMax: safe >= MAX_ZOOM,
  };
}

function sameDisplay(a, b) {
  return a.percent === b.percent && a.atMin === b.atMin && a.atMax === b.atMax;
}

/** Isolated zoom readout and +/- controls subscribed directly to Excalidraw's
 * scroll emitter so camera changes never re-render the surrounding viewer. */
export function ZoomButtons({ api, disabled = false, onStep, vertical = false }) {
  const [display, setDisplay] = useState(() => zoomDisplay(api?.getAppState?.()?.zoom?.value));
  useEffect(() => {
    const sync = value => {
      const next = zoomDisplay(value);
      setDisplay(previous => sameDisplay(previous, next) ? previous : next);
    };
    sync(api?.getAppState?.()?.zoom?.value);
    if (!api?.onScrollChange) return undefined;
    return api.onScrollChange((_x, _y, zoom) => sync(zoom?.value));
  }, [api, disabled]);

  const zoomOut = <button type="button" disabled={disabled || display.atMin} aria-label="Zoom out" onClick={() => onStep(-1)}>−</button>;
  const zoomIn = <button type="button" disabled={disabled || display.atMax} aria-label="Zoom in" onClick={() => onStep(1)}>+</button>;
  const readout = <output aria-label="Current zoom">{display.percent}%</output>;
  // A vertical stack reads like a slider: larger above, smaller below.
  return vertical ? <>{zoomIn}{readout}{zoomOut}</> : <>{zoomOut}{readout}{zoomIn}</>;
}
