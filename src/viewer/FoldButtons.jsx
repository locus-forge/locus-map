import React, { useLayoutEffect, useState } from 'react';
import { sceneCoordsToViewportCoords } from '@excalidraw/excalidraw';

const DEFAULT_HANDLE = { side: 'right', accent: null, boxed: true, descendantCount: 0 };

// Mirrors the tree port contract of Locus Draw (its TREE_PORT_OFFSET): a fold
// port sits this many scene units beyond the card edge, centred on that side.
export const TREE_PORT_OFFSET = 18;
const MIN_MARKER = 14, MAX_MARKER = 24, MIN_HIT = 28;

/** The port is outside the card, so the marker never covers card content. */
export function foldPortPoint(box, side) {
  if (side === 'left') return { sceneX: box.x - TREE_PORT_OFFSET, sceneY: box.y + box.height / 2 };
  if (side === 'bottom') return { sceneX: box.x + box.width / 2, sceneY: box.y + box.height + TREE_PORT_OFFSET };
  return { sceneX: box.x + box.width + TREE_PORT_OFFSET, sceneY: box.y + box.height / 2 };
}

/** Visible marker diameter in CSS pixels. The click target stays at least MIN_HIT. */
export const foldMarkerSize = zoom => Math.round(Math.min(MAX_MARKER, Math.max(MIN_MARKER, 20 * zoom)));

// An expanded branch points back at its card, a collapsed one toward its hidden children.
function foldDirection(side, expanded) {
  if (side === 'bottom') return expanded ? 'up' : 'down';
  return (side === 'right') === expanded ? 'left' : 'right';
}

function FoldIcon() {
  return (
    <svg className="lm-tree-fold-icon" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M7.4 2.6 4 6l3.4 3.4" />
    </svg>
  );
}

export function FoldButtons({ api, stageRef, tree, boxesRef, refreshRef, indexes, detailTargets, onToggle }) {
  const [points, setPoints] = useState([]);
  useLayoutEffect(() => {
    const stage = stageRef.current;
    let frame;
    function refresh() {
      frame = undefined;
      if (!stage.isConnected) return;
      const bounds = stage.getBoundingClientRect(), camera = api.getAppState();
      const zoom = camera.zoom.value;
      if (zoom < 0.5) { setPoints(previous => previous.length ? [] : previous); return; }
      const size = foldMarkerSize(zoom);
      const activeBoxes = boxesRef?.current ?? tree.state.boxes;
      const result = [];
      for (const id of tree.prepared.owners) {
        const box = activeBoxes.get(id);
        if (!box) continue;
        const handle = tree.prepared.handles?.get(id) ?? DEFAULT_HANDLE;
        // A linked card also has a drilldown target at its top corner; the port is
        // outside the card, so only the shared vertical room can make them collide.
        const minHeight = detailTargets?.has(id) ? 52 : (handle.boxed ? 16 : 10);
        if (box.height * zoom < minHeight) continue;
        const point = sceneCoordsToViewportCoords(foldPortPoint(box, handle.side), camera);
        const x = point.x - bounds.left, y = point.y - bounds.top;
        if (x < 0 || y < 0 || x > bounds.width || y > bounds.height) continue;
        result.push({ id, x, y, size, zoom, handle });
      }
      setPoints(result);
    }
    const schedule = () => { if (frame === undefined) frame = requestAnimationFrame(refresh); };
    refresh();
    if (refreshRef) refreshRef.current = refresh;
    const stop = api.onScrollChange(schedule), observer = new ResizeObserver(schedule);
    observer.observe(stage);
    window.addEventListener('scroll', schedule, true);
    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      if (refreshRef?.current === refresh) refreshRef.current = null;
      stop();
      observer.disconnect();
      window.removeEventListener('scroll', schedule, true);
    };
  }, [api, stageRef, tree, boxesRef, refreshRef, detailTargets]);

  return <div className="lm-drilldowns">{points.map(({ id, x, y, size, zoom, handle }) => {
    const expanded = !tree.state.collapsed.has(id);
    const nodeLabel = indexes.nodesById.get(id).label;
    const label = (expanded ? 'Collapse ' : 'Expand ') + nodeLabel;
    const count = handle.descendantCount ?? 0;
    const showCount = !expanded && count > 0 && zoom >= 0.65;
    const title = !expanded && count > 0
      ? `${label} (${count} hidden ${count === 1 ? 'item' : 'items'})`
      : label;
    const style = {
      left: x,
      top: y,
      '--fold-size': `${size}px`,
      '--fold-hit': `${Math.max(MIN_HIT, size)}px`,
      ...(handle.accent ? { '--fold-accent-raw': handle.accent } : {}),
    };
    return (
      <button
        key={id}
        type="button"
        className="lm-tree-fold"
        data-side={handle.side}
        data-direction={foldDirection(handle.side, expanded)}
        data-counted={showCount ? 'true' : undefined}
        style={style}
        aria-expanded={expanded}
        aria-label={label}
        title={title}
        onClick={() => onToggle(id)}
      >
        <span className="lm-tree-fold-chip" aria-hidden="true">
          <FoldIcon />
          {showCount && <span className="lm-tree-fold-count">{count}</span>}
        </span>
      </button>
    );
  })}</div>;
}
