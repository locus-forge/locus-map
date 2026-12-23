import React, { useLayoutEffect, useState } from 'react';
import { sceneCoordsToViewportCoords } from '@excalidraw/excalidraw';

const DEFAULT_HANDLE = { side: 'right', offset: 0, accent: null, boxed: true, descendantCount: 0 };

function handleScenePoint(box, handle) {
  if (handle.side === 'left') {
    return { sceneX: box.x - handle.offset, sceneY: box.y + box.height / 2 };
  }
  if (handle.side === 'bottom') {
    return { sceneX: box.x + box.width / 2, sceneY: box.y + box.height + handle.offset };
  }
  return { sceneX: box.x + box.width + handle.offset, sceneY: box.y + box.height / 2 };
}

function FoldIcon({ expanded, compact }) {
  if (expanded) {
    return (
      <svg className="lm-tree-fold-icon" viewBox="0 0 10 10" aria-hidden="true">
        <path d="M2.6 5h4.8" />
      </svg>
    );
  }
  return compact ? (
    <svg className="lm-tree-fold-icon" viewBox="0 0 8 8" aria-hidden="true">
      <path d="M4 1.3v5.4M1.3 4h5.4" />
    </svg>
  ) : (
    <svg className="lm-tree-fold-icon" viewBox="0 0 10 10" aria-hidden="true">
      <path d="M5 2.4v5.2M2.4 5h5.2" />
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
      const size = Math.min(16, Math.round(8 + 8 * zoom));
      const activeBoxes = boxesRef?.current ?? tree.state.boxes;
      const result = [];
      for (const id of tree.prepared.owners) {
        const box = activeBoxes.get(id);
        if (!box) continue;
        const handle = tree.prepared.handles?.get(id) ?? DEFAULT_HANDLE;
        // A linked card also has a separate drilldown target at its top corner.
        const minDimension = detailTargets?.has(id) ? 52 : (handle.boxed ? 16 : 10);
        if (Math.min(box.width, box.height) * zoom < minDimension) continue;
        const point = sceneCoordsToViewportCoords(handleScenePoint(box, handle), camera);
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
      ...(handle.accent ? { '--fold-accent-raw': handle.accent } : {}),
    };
    return (
      <button
        key={id}
        type="button"
        className="lm-tree-fold"
        data-side={handle.side}
        data-boxed={handle.boxed ? 'true' : 'false'}
        data-counted={showCount ? 'true' : undefined}
        style={style}
        aria-expanded={expanded}
        aria-label={label}
        title={title}
        onClick={() => onToggle(id)}
      >
        <span className="lm-tree-fold-chip" aria-hidden="true">
          <FoldIcon expanded={expanded} compact={showCount} />
          {showCount && <span className="lm-tree-fold-count">{count}</span>}
        </span>
      </button>
    );
  })}</div>;
}
