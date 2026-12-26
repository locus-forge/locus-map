import { ControlIcon } from './ControlIcon.jsx';
import React, { useEffect, useId, useRef, useState } from 'react';
import { CaptureUpdateAction, exportToCanvas, getCommonBounds, hashElementsVersion } from '@excalidraw/excalidraw';

import { minimapFrame, minimapRect } from './minimapGeometry.js';
import { clearPointerFocus, markKeyboardFocus, markPointerFocus } from './pointerFocus.js';
const clamp = value => Math.max(0, Math.min(1, value));

function viewWindow(state) {
  const width = state.width / state.zoom.value, height = state.height / state.zoom.value;
  return { x: -state.scrollX, y: -state.scrollY, width, height };
}

function OverviewSurface({ api, scene, helpId, stageRef }) {
  const image = useRef(null), raster = useRef(null), drag = useRef(null);
  const [bounds, setBounds] = useState(null), [failed, setFailed] = useState(false);
  const [viewport, setViewport] = useState(() => viewWindow(api.getAppState()));
  const world = bounds && minimapFrame(bounds, viewport);
  useEffect(() => {
    let frame, timer, generation = 0, lastVersion, lastBackground, lastFiles, stopped = false;
    const bitmap = raster.current;
    const update = () => {
      frame = undefined;
      const state = api.getAppState(), view = viewWindow(state);
      setViewport(old => old.x === view.x && old.y === view.y && old.width === view.width && old.height === view.height ? old : view);
      const elements = api.getSceneElements();
      const version = hashElementsVersion(elements), files = api.getFiles();
      if (version === lastVersion && state.viewBackgroundColor === lastBackground && files === lastFiles) return;
      lastVersion = version; lastBackground = state.viewBackgroundColor; lastFiles = files;
      const ticket = ++generation;
      clearTimeout(timer);
      if (!elements.length) {
        bitmap.replaceChildren(); setBounds(null); setFailed(false); return;
      }
      // Coalesce native editing events. Camera changes reposition the cached raster and viewport together.
      timer = setTimeout(async () => {
        try {
          // 0.18.1 exports the bounds of roots, clipping children to their
          // frames. Disable export-only frame titles to keep the same origin.
          const frames = new Set(elements.filter(e => e.type === 'frame' || e.type === 'magicframe').map(e => e.id));
          const roots = frames.size ? elements.filter(e => frames.has(e.id) || !frames.has(e.frameId)) : elements;
          const bounds = getCommonBounds(roots);
          const canvas = await exportToCanvas({ elements, files, exportPadding: 0,
            getDimensions: (width, height) => {
              const scale = Math.min(1, 420 / Math.max(1, width, height));
              return { width: Math.max(1, Math.ceil(width * scale)), height: Math.max(1, Math.ceil(height * scale)), scale };
            },
            appState: { exportBackground: true, viewBackgroundColor: state.viewBackgroundColor,
              frameRendering: { enabled: true, outline: true, name: false, clip: true } } });
          if (stopped || ticket !== generation) return;
          canvas.setAttribute('aria-hidden', 'true');
          bitmap.replaceChildren(canvas);
          setFailed(false); setBounds(bounds);
        } catch {
          if (!stopped && ticket === generation) { bitmap.replaceChildren(); setFailed(true); setBounds(null); }
        }
      }, 75);
    };
    const schedule = () => { if (frame === undefined) frame = requestAnimationFrame(update); };
    const change = api.onChange(schedule), scroll = api.onScrollChange(schedule);
    const observer = new ResizeObserver(schedule);
    if (stageRef.current) observer.observe(stageRef.current);
    schedule();
    return () => {
      stopped = true; clearTimeout(timer); cancelAnimationFrame(frame); change(); scroll(); observer.disconnect();
    };
  }, [api, scene, stageRef]);

  const centerAt = (x, y) => {
    const view = viewWindow(api.getAppState());
    api.updateScene({ appState: { scrollX: view.width / 2 - x, scrollY: view.height / 2 - y }, captureUpdate: CaptureUpdateAction.NEVER });
  };
  const point = (event, frame) => {
    const rect = image.current.getBoundingClientRect();
    return { x: frame.left + clamp((event.clientX - rect.left) / rect.width) * frame.width,
      y: frame.top + clamp((event.clientY - rect.top) / rect.height) * frame.height };
  };
  const start = event => {
    if (event.button !== 0 || !event.isPrimary) return;
    markPointerFocus(event.currentTarget);
    if (!world) return;
    const p = point(event, world), view = viewWindow(api.getAppState());
    const inside = p.x >= view.x && p.x <= view.x + view.width && p.y >= view.y && p.y <= view.y + view.height;
    // Pointer deltas keep their original scale while the displayed overview
    // continues to include the whole moving camera.
    drag.current = { frame: world, id: event.pointerId, startX: event.clientX, startY: event.clientY, moved: false,
      dx: inside ? view.x + view.width / 2 - p.x : 0, dy: inside ? view.y + view.height / 2 - p.y : 0 };
    event.currentTarget.setPointerCapture(event.pointerId);
    if (!inside) centerAt(p.x, p.y);
  };
  const move = event => {
    const d = drag.current;
    if (!world || d?.id !== event.pointerId) return;
    if (!d.moved && Math.hypot(event.clientX - d.startX, event.clientY - d.startY) < 2) return;
    d.moved = true;
    const p = point(event, d.frame); centerAt(p.x + d.dx, p.y + d.dy);
  };
  const finish = event => {
    const d = drag.current;
    if (d?.id !== event.pointerId) return;
    if (world && !d.moved) {
      const p = point(event, d.frame);
      centerAt(p.x, p.y);
    }
    endDrag();
  };
  function endDrag() { drag.current = null; }
  const middle = () => { if (bounds) centerAt((bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2); };
  const keyDown = event => {
    if (!world || event.metaKey || event.ctrlKey || event.altKey) return;
    const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!direction && event.key !== 'Home') return;
    event.preventDefault(); event.stopPropagation();
    markKeyboardFocus(event.currentTarget);
    if (!direction) { middle(); return; }
    const view = viewWindow(api.getAppState()), step = event.shiftKey ? 1 : .5;
    centerAt(view.x + view.width / 2 + direction[0] * view.width * step,
      view.y + view.height / 2 + direction[1] * view.height * step);
  };
  const outline = world && minimapRect([viewport.x, viewport.y, viewport.x + viewport.width, viewport.y + viewport.height], world);
  return <button type="button" className="lm-minimap-surface" aria-label="Pan diagram using minimap" aria-describedby={helpId}
    aria-disabled={!world || undefined} onPointerDown={start} onPointerMove={move} onPointerUp={finish}
    onPointerCancel={endDrag} onLostPointerCapture={endDrag} onBlur={event => clearPointerFocus(event.currentTarget)}
    onKeyDown={keyDown} onClick={event => { if (!event.detail) { markKeyboardFocus(event.currentTarget); middle(); } }}>
    <span ref={image} className="lm-minimap-image" aria-hidden="true">
      <span ref={raster} className="lm-minimap-raster" style={world ? minimapRect(bounds, world) : undefined} />
      {outline && <span className="lm-minimap-viewport" style={outline} />}
    </span>
    {failed && <span>Preview unavailable</span>}
  </button>;
}

export function Minimap({ api, scene, stageRef, initiallyOpen }) {
  const [open, setOpen] = useState(initiallyOpen), id = useId(), help = useId();
  if (!api) return null;
  return <div className="lm-minimap" role="group" aria-label="Diagram minimap">
    <button className="lm-minimap-toggle" type="button" aria-expanded={open} aria-controls={id}
      aria-label={open ? 'Collapse minimap' : 'Expand minimap'} title={open ? 'Collapse minimap' : 'Expand minimap'} onClick={() => setOpen(value => !value)}>
      <ControlIcon name={open ? 'collapse' : 'expand'} />
    </button>
    <div id={id} hidden={!open}>{open && <OverviewSurface api={api} scene={scene} stageRef={stageRef} helpId={help} />}</div>
    <span className="lm-sr-only" id={help}>Click to center, drag to pan, or use the arrow keys. Shift moves a full screen. Home centers the diagram.</span>
  </div>;
}
