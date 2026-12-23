import React, { useLayoutEffect, useState } from 'react';
import { sceneCoordsToViewportCoords } from '@excalidraw/excalidraw';

export function FoldButtons({ api, stageRef, tree, indexes, detailTargets, onToggle }) {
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
      const result = [];
      for (const id of tree.prepared.owners) {
        const box = tree.state.boxes.get(id);
        if (!box) continue;
        // A linked card also has a separate drilldown target at its top corner.
        if (Math.min(box.width, box.height) * zoom < (detailTargets?.has(id) ? 52 : 24)) continue;
        const point = sceneCoordsToViewportCoords({ sceneX: box.x + box.width, sceneY: box.y + box.height / 2 }, camera);
        const x = point.x - bounds.left, y = point.y - bounds.top;
        if (x < 0 || y < 0 || x > bounds.width || y > bounds.height) continue;
        result.push({ id, x, y, size });
      }
      setPoints(result);
    }
    const schedule = () => { if (frame === undefined) frame = requestAnimationFrame(refresh); };
    refresh();
    const stop = api.onScrollChange(schedule), observer = new ResizeObserver(schedule);
    observer.observe(stage);
    window.addEventListener('scroll', schedule, true);
    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      stop(); observer.disconnect(); window.removeEventListener('scroll', schedule, true);
    };
  }, [api, stageRef, tree, detailTargets]);
  return <div className="lm-drilldowns">{points.map(({ id, x, y, size }) => {
    const expanded = !tree.state.collapsed.has(id);
    const label = (expanded ? 'Collapse ' : 'Expand ') + indexes.nodesById.get(id).label;
    return <button key={id} type="button" className="lm-tree-fold" style={{ left: x, top: y, '--fold-size': size + 'px' }}
      aria-expanded={expanded} aria-label={label} title={label} onClick={() => onToggle(id)}><span aria-hidden="true">{expanded ? '−' : '+'}</span></button>;
  })}</div>;
}
