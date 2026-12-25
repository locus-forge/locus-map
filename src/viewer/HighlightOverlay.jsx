import { exportToCanvas, getCommonBounds, sceneCoordsToViewportCoords } from '@excalidraw/excalidraw';
import { drilldownAnchor, drilldownSizing, placeDrilldownButton, placePageCorner, placeTargetTooltip } from './geometry.js';
import { findSemanticElement } from '../adapter/identity.js';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { clearStandaloneText, focusStrokes, pathPrimitives, paintHighlights } from './highlight.js';

const strokePadding = width => width * 2 + 12;

async function renderStroke(source, strokeWidth, theme, resolution, pixelBudget) {
  // The official renderer draws a detached, fill-free copy. Native scene
  // geometry, bindings and undo history are never changed by inspection.
  const element = { ...structuredClone(source), strokeWidth, backgroundColor: 'transparent', boundElements: [] };
  const padding = strokePadding(strokeWidth);
  const [minX, minY] = getCommonBounds([element]);
  let scale;
  const bitmap = await exportToCanvas({
    elements: [element], exportPadding: padding,
    appState: { exportBackground: false, exportWithDarkMode: theme === 'dark' },
    getDimensions(width, height) {
      scale = Math.min(resolution, 2048 / Math.max(width, height), Math.sqrt(pixelBudget / (width * height)));
      return { width: Math.ceil(width * scale), height: Math.ceil(height * scale), scale };
    },
  });
  return { bitmap, x: minX - padding, y: minY - padding, scale };
}

function strokeInViewport(source, strokeWidth, state, bounds) {
  const [minX, minY, maxX, maxY] = getCommonBounds([source]);
  const padding = strokePadding(strokeWidth);
  const start = sceneCoordsToViewportCoords({ sceneX: minX - padding, sceneY: minY - padding }, state);
  const end = sceneCoordsToViewportCoords({ sceneX: maxX + padding, sceneY: maxY + padding }, state);
  return start.x < bounds.right && start.y < bounds.bottom && end.x > bounds.left && end.y > bounds.top;
}

function paintFocusStroke(context, raster, clip, state, bounds) {
  const { bitmap, x, y, scale } = raster;
  const origin = sceneCoordsToViewportCoords({ sceneX: x, sceneY: y }, state);
  const zoom = state.zoom.value;
  context.save();
  if (clip) {
    const clipOrigin = sceneCoordsToViewportCoords({ sceneX: clip.x, sceneY: clip.y }, state);
    const x = clipOrigin.x - bounds.left, y = clipOrigin.y - bounds.top;
    const width = clip.width * zoom, height = clip.height * zoom;
    context.beginPath();
    context.rect(0, 0, bounds.width, bounds.height);
    if (clip.type === 'ellipse') {
      const cx = x + width / 2, cy = y + height / 2, angle = clip.angle || 0;
      context.moveTo(cx + width / 2 * Math.cos(angle), cy + width / 2 * Math.sin(angle));
      context.ellipse(cx, cy, width / 2, height / 2, angle, 0, Math.PI * 2);
      context.closePath();
    } else context.rect(x, y, width, height);
    context.clip('evenodd');
  }
  context.drawImage(bitmap, origin.x - bounds.left, origin.y - bounds.top, bitmap.width * zoom / scale, bitmap.height * zoom / scale);
  context.restore();
}

export function HighlightOverlay({ api, indexes, focus, path, stageRef }) {
  const canvasRef = useRef(null);
  useEffect(() => {
    const canvas = canvasRef.current, stage = stageRef.current;
    if (!canvas || !stage || !api) return;
    let frame, stopped = false;
    const rasters = new Map();
    const draw = () => {
      frame = undefined;
      const bounds = stage.getBoundingClientRect(), ratio = window.devicePixelRatio || 1;
      canvas.width = Math.round(bounds.width * ratio); canvas.height = Math.round(bounds.height * ratio);
      const context = canvas.getContext('2d');
      if (!context) return;
      const elements = api.getSceneElements(), state = api.getAppState();
      if (path) {
        paintHighlights(context, pathPrimitives(elements, path, getCommonBounds), state, bounds, ratio, elements);
        return;
      }
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      const visible = focusStrokes(elements, indexes, focus, getCommonBounds)
        .filter(({ source, strokeWidth }) => strokeInViewport(source, strokeWidth, state, bounds));
      const visibleIds = new Set(visible.map(({ source }) => source.id));
      for (const id of rasters.keys()) if (!visibleIds.has(id)) rasters.delete(id);
      // Share a raster budget across the visible outlines. Powers of two keep
      // small zoom or visibility changes from replacing every bitmap at once.
      const resolution = Math.min(2, 2 ** Math.ceil(Math.log2(state.zoom.value * ratio)));
      const pixelBudget = 12_000_000 / 2 ** Math.ceil(Math.log2(Math.max(1, visible.length)));
      for (const { source, strokeWidth, clip } of visible) {
        const { id, versionNonce } = source, { theme } = state;
        const cached = rasters.get(id);
        if (cached?.source === source && cached.versionNonce === versionNonce && cached.theme === theme
          && cached.resolution === resolution && cached.pixelBudget === pixelBudget) {
          if (cached.raster) paintFocusStroke(context, cached.raster, clip, state, bounds);
          continue;
        }
        const entry = { source, versionNonce, theme, resolution, pixelBudget };
        rasters.set(id, entry);
        renderStroke(source, strokeWidth, theme, resolution, pixelBudget).then(raster => {
          if (stopped || rasters.get(id) !== entry) return;
          entry.raster = raster;
          schedule();
        }).catch(() => { /* A failed overlay cannot affect the native scene. */ });
      }
      const origin = sceneCoordsToViewportCoords({ sceneX: 0, sceneY: 0 }, state);
      context.translate(origin.x - bounds.left, origin.y - bounds.top);
      context.scale(state.zoom.value, state.zoom.value);
      clearStandaloneText(context, elements);
    };
    const schedule = () => { if (frame === undefined) frame = requestAnimationFrame(draw); };
    const unsubscribe = api.onChange(schedule), unsubscribeScroll = api.onScrollChange(schedule);
    const resize = new ResizeObserver(schedule); resize.observe(stage);
    window.addEventListener('resize', schedule); window.addEventListener('scroll', schedule, true);
    schedule();
    return () => {
      stopped = true;
      canvas.width = 0;
      unsubscribe(); unsubscribeScroll(); resize.disconnect(); cancelAnimationFrame(frame);
      window.removeEventListener('resize', schedule); window.removeEventListener('scroll', schedule, true);
    };
  }, [api, indexes, focus, path, stageRef]);
  return <canvas ref={canvasRef} className={`lm-highlights${path ? ' lm-path-highlights' : ''}`} aria-hidden="true" />;
}

const returnArrow = 'M6 3 2 7l4 4M2 7h6a5 5 0 0 1 5 5v1';

function DrilldownIcon({ page, isReturn }) {
  const path = page ? 'M3 2h6l4 4v8H3z M9 2v4h4' : 'M3 3 13 13M13 6V13H6';
  return <svg className="lm-drilldown-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d={isReturn ? returnArrow : path} />
  </svg>;
}

function PageCorner({ corner, isReturn }) {
  const { leg, edge, width, canvas, side, lift, inset } = corner;
  const style = { '--leg': leg + 'px', '--edge': edge, '--lift': lift, '--inset': inset + 'px' };
  // The left fold is mirrored. Keep its return symbol pointing left.
  const arrowTransform = side === 'left' ? 'translate(19 13) scale(-0.9 0.9)' : 'translate(6 11) scale(0.95)';
  return <svg className="lm-page-corner" viewBox="0 0 32 32" style={style} fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d="M4 0H32V28H28L4 4Z" fill={canvas} />
    <path d="M4 4C6.5 4 7.6 4.5 9 5.9L26.1 23C27.5 24.4 28 25.6 28 28C22 27.8 14.7 28.2 9.6 28Q4 27.9 4.1 22.5Z" fill="var(--flap)" stroke={edge} strokeWidth={width * 24 / leg} />
    <path d={isReturn ? returnArrow : 'M10.4 14.4Q14.1 17.9 17.8 21.8M9.6 19.7L12.5 22.7'}
      transform={isReturn ? arrowTransform : undefined} stroke="var(--ink)" strokeWidth="1.9" />
  </svg>;
}

function TargetTooltip({ id, target, point, size, stage }) {
  const ref = useRef(null), [height, setHeight] = useState(0);
  const width = Math.max(0, Math.min(280, stage.width - 16));
  useLayoutEffect(() => { setHeight(ref.current.getBoundingClientRect().height); }, [width, target]);
  const offset = placeTargetTooltip(point, size, { width, height }, stage);
  return <div ref={ref} className="lm-drilldown-tooltip" role="tooltip" id={id}
    style={{ left: point.x + offset.left, top: point.y + offset.top, width, maxHeight: stage.height - 16 }}>
    <small>{target.isReturn ? 'Return to' : 'Destination diagram'}</small>
    <strong>{target.title}</strong>
    {target.question && <span>{target.question}</span>}
    {target.diagnostic && <span>{target.diagnostic}</span>}
  </div>;
}

export function DrilldownOverlay({ api, stageRef, targets, treeOwners, onOpenDetails }) {
  const [positions, setPositions] = useState([]);
  const [active, setActive] = useState(null);
  useEffect(() => { setActive(null); }, [api, targets, onOpenDetails]);
  useEffect(() => {
    if (!active) return;
    const dismiss = event => { if (event.key === 'Escape') setActive(null); };
    window.addEventListener('keydown', dismiss);
    return () => window.removeEventListener('keydown', dismiss);
  }, [active]);
  useEffect(() => {
    if (!api || !stageRef.current || !targets?.size || typeof onOpenDetails !== 'function') { setPositions([]); setActive(null); return; }
    let frame;
    const draw = () => {
      frame = undefined;
      if (!stageRef.current) return;
      const stage = stageRef.current.getBoundingClientRect(), state = api.getAppState();
      const byId = new Map(api.getSceneElements().map(element => [element.id, element]));
      const next = [...targets].flatMap(([id, target]) => {
        const anchor = drilldownAnchor(byId, id, state.zoom.value);
        if (!anchor) return [];
        const shape = findSemanticElement(byId, 'node', id);
        const { hit, visual } = drilldownSizing(shape, state.zoom.value);
        const anchors = shape ? [anchor, drilldownAnchor(byId, id, state.zoom.value, { side: 'left' })] : [anchor];
        const points = anchors.map(value => { const point = sceneCoordsToViewportCoords(value, state); return { x: point.x - stage.left, y: point.y - stage.top }; });
        const bounds = { width: stage.width, height: stage.height };
        const fold = placePageCorner(points, shape, state, bounds, treeOwners?.has(id));
        if (fold) return [{ id, target, ...fold, stage: bounds }];
        const position = placeDrilldownButton(points, hit, stage);
        return position ? [{ id, target, ...position, size: hit, visual, page: shape?.type === 'rectangle', stage: bounds }] : [];
      });
      setPositions(next);
      setActive(current => (current && next.some(item => item.id === current) ? current : null));
    };
    const schedule = () => { if (frame === undefined) frame = requestAnimationFrame(draw); };
    const stop = api.onChange(schedule), stopScroll = api.onScrollChange?.(schedule), resize = new ResizeObserver(schedule);
    resize.observe(stageRef.current); window.addEventListener('scroll', schedule, true); schedule();
    return () => { stop(); stopScroll?.(); resize.disconnect(); cancelAnimationFrame(frame); window.removeEventListener('scroll', schedule, true); };
  }, [api, stageRef, targets, treeOwners, onOpenDetails]);
  const activeItem = active ? positions.find(item => item.id === active) : null;
  return <>
    <div className="lm-drilldowns">{positions.map(({ id, target, x, y, size, visual, corner, page }) => <div key={id} className="lm-drilldown" style={{ left: x, top: y }}
      onPointerEnter={() => setActive(id)} onPointerLeave={() => setActive(current => current === id ? null : current)}
      onFocusCapture={() => setActive(id)} onBlurCapture={() => setActive(current => current === id ? null : current)}>
      <button data-corner={corner?.side} style={{ width: size, height: size, '--drilldown-size': corner ? undefined : `${visual}px` }} type="button"
        aria-label={target.isReturn ? `Return to ${target.title}` : `Open diagram: ${target.title}`}
        aria-describedby={activeItem?.id === id ? `lm-target-${id}` : undefined}
        aria-disabled={target.disabled || undefined}
        onClick={() => { if (!target.disabled) onOpenDetails(target.destination ?? target.viewId); }}>
        {corner ? <PageCorner corner={corner} isReturn={target.isReturn} />
          : <span className="lm-drilldown-badge" aria-hidden="true"><DrilldownIcon page={page} isReturn={target.isReturn} /></span>}
      </button>
    </div>)}</div>
    {activeItem && <div className="lm-drilldown-tooltips">
      <TargetTooltip id={`lm-target-${activeItem.id}`} target={activeItem.target} point={{ x: activeItem.x, y: activeItem.y }} size={activeItem.size} stage={activeItem.stage} />
    </div>}
  </>;
}
