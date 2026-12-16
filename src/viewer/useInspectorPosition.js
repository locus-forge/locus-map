import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { clampInspectorPosition, inspectorKeyOffset, releasedInspectorPosition, resizeInspector, resolveInspectorOpenPosition } from './inspectorPosition.js';

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

function measure(card) {
  const box = card.getBoundingClientRect(), stage = card.parentElement.getBoundingClientRect();
  const clipped = box.left < stage.left || box.top < stage.top || box.right > stage.right || box.bottom > stage.bottom;
  return { box, stage, clipped, x: box.left - stage.left, y: box.top - stage.top };
}

function resizeAt(drag, event) {
  return resizeInspector(drag, drag.edge, event.clientX - drag.clientX, event.clientY - drag.clientY, drag.stage);
}

export function useInspectorPosition(cardRef, getPlacement, diagramKey, focusKey, positions, preferredSize, commitSize, options = {}) {
  const fitHeight = Boolean(options?.fitHeight);
  const fitHeightRef = useRef(fitHeight);
  fitHeightRef.current = fitHeight;
  const headerRef = useRef(null), returnRef = useRef(null), dragRef = useRef(null);
  const manuallyMoved = useRef(false), focusAfterReturn = useRef(false);
  const autoAnchorKeyRef = useRef(null), lastStageSizeRef = useRef(null);
  const prevFocusKeyRef = useRef(focusKey), unparkingRef = useRef(false);
  const focusKeyRef = useRef(focusKey);
  focusKeyRef.current = focusKey;
  const placementRef = useRef(getPlacement), preferredSizeRef = useRef(preferredSize);
  placementRef.current = getPlacement;
  preferredSizeRef.current = preferredSize;
  const [position, setPosition] = useState(null), [dragging, setDragging] = useState(false);
  const [resize, setResize] = useState(null);
  const [measuredHeight, setMeasuredHeight] = useState(null);
  const [exposure, setExposure] = useState('inside');
  const exposureRef = useRef('inside');
  exposureRef.current = exposure;
  const parked = position?.parkedFor === focusKey;
  const parkedRef = useRef(false);
  parkedRef.current = parked;

  const updateMeasuredHeight = useCallback(() => {
    const card = cardRef.current;
    if (!card || !fitHeightRef.current) return;
    const height = card.getBoundingClientRect().height;
    if (height > 0) {
      setMeasuredHeight(previous => (previous !== null && Math.abs(previous - height) < 0.5 ? previous : height));
    }
  }, [cardRef]);

  const targetSize = useCallback(stage => {
    const preferred = preferredSizeRef.current;
    const width = Math.max(0, Math.min(preferred.width, stage.width - 24));
    const maxHeight = Math.max(0, stage.height - 24);
    const measured = fitHeightRef.current ? cardRef.current?.getBoundingClientRect().height : 0;
    const height = fitHeightRef.current && measured > 0
      ? Math.min(measured, maxHeight)
      : Math.max(0, Math.min(preferred.height, maxHeight));
    return { width, height };
  }, [cardRef]);

  const placeOnOpen = useCallback((saved, remember = true) => {
    const stage = cardRef.current.parentElement.getBoundingClientRect();
    lastStageSizeRef.current = { width: stage.width, height: stage.height };
    const size = targetSize(stage);
    const { anchor, obstacles, centered } = placementRef.current?.() ?? {};
    const next = centered
      ? { x: (stage.width - size.width) / 2, y: (stage.height - size.height) / 2, manual: false }
      : resolveInspectorOpenPosition(saved, anchor, size, stage, obstacles);
    manuallyMoved.current = next.manual;
    autoAnchorKeyRef.current = !next.manual && !next.reused ? focusKeyRef.current : null;
    if (remember) positions?.set(diagramKey, { x: next.x, y: next.y, manual: next.manual });
    setPosition({ x: next.x, y: next.y, key: diagramKey });
  }, [cardRef, diagramKey, positions, targetSize]);

  useBrowserLayoutEffect(() => {
    prevFocusKeyRef.current = focusKeyRef.current;
    unparkingRef.current = false;
    if (cardRef.current) {
      updateMeasuredHeight();
      placeOnOpen(positions?.get(diagramKey));
    }
  }, [cardRef, diagramKey, placeOnOpen, positions, updateMeasuredHeight]);

  useBrowserLayoutEffect(() => {
    if (fitHeight && resize?.size.height === undefined) updateMeasuredHeight();
  }, [fitHeight, dragging, resize?.size.height, focusKey, updateMeasuredHeight]);

  // Keep an open, visible inspector stationary when switching items. Only
  // recover placement when the reader selects another item while the card is
  // explicitly parked or completely offscreen.
  useBrowserLayoutEffect(() => {
    if (prevFocusKeyRef.current === focusKey) return;
    prevFocusKeyRef.current = focusKey;
    const hidden = Boolean(position?.parkedFor && position.parkedFor !== focusKey) || exposureRef.current === 'outside';
    if (cardRef.current && hidden) {
      unparkingRef.current = true;
      placeOnOpen(positions?.get(diagramKey));
    }
  }, [cardRef, diagramKey, focusKey, position?.parkedFor, placeOnOpen, positions]);

  const syncBounds = useCallback(() => {
    const card = cardRef.current;
    if (!card) return;
    const { box, stage, clipped } = measure(card);
    const header = headerRef.current.getBoundingClientRect();
    const outside = rect => rect.right <= stage.left || rect.left >= stage.right || rect.bottom <= stage.top || rect.top >= stage.bottom;
    let visible = 'inside';
    if (clipped) visible = outside(box) ? 'outside' : outside(header) ? 'body-only' : 'partial';
    exposureRef.current = visible;
    setExposure(visible);
  }, [cardRef]);

  const stopDrag = useCallback(() => {
    const drag = dragRef.current;
    dragRef.current = null;
    setDragging(false);
    setResize(null);
    if (drag?.handle.hasPointerCapture(drag.pointerId)) drag.handle.releasePointerCapture(drag.pointerId);
  }, []);
  useBrowserLayoutEffect(() => { syncBounds(); }, [position, syncBounds]);
  useBrowserLayoutEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const initialStage = card.parentElement.getBoundingClientRect();
    if (!lastStageSizeRef.current) lastStageSizeRef.current = { width: initialStage.width, height: initialStage.height };
    const observer = new ResizeObserver(entries => {
      if (entries.some(entry => entry.target === card.parentElement)) {
        const stage = card.parentElement.getBoundingClientRect();
        const prev = lastStageSizeRef.current;
        const stageResized = !prev
          || Math.abs(stage.width - prev.width) >= 0.5
          || Math.abs(stage.height - prev.height) >= 0.5;
        lastStageSizeRef.current = { width: stage.width, height: stage.height };
        if (stageResized) {
          if (dragRef.current?.edge) stopDrag();
          if (!manuallyMoved.current && autoAnchorKeyRef.current === focusKeyRef.current) {
            placeOnOpen();
          } else if (!parkedRef.current && exposureRef.current === 'inside') {
            const size = targetSize(stage);
            const padding = manuallyMoved.current ? 0 : 12;
            setPosition(current => {
              if (!current) return current;
              const clamped = clampInspectorPosition(current, size, stage, padding);
              if (clamped.x === current.x && clamped.y === current.y) return current;
              positions?.set(diagramKey, { x: clamped.x, y: clamped.y, manual: manuallyMoved.current });
              return { ...current, x: clamped.x, y: clamped.y };
            });
          }
        }
      }
      if (entries.some(entry => entry.target === card)) {
        const edge = dragRef.current?.edge;
        const verticalDrag = Boolean(edge && (edge.includes('n') || edge.includes('s')));
        if (!verticalDrag) updateMeasuredHeight();
        if (fitHeightRef.current && !dragRef.current && !parkedRef.current && exposureRef.current === 'inside') {
          const box = card.getBoundingClientRect();
          const stage = card.parentElement.getBoundingClientRect();
          const padding = manuallyMoved.current ? 0 : 12;
          setPosition(current => {
            if (!current) return current;
            const maxTop = Math.max(padding, stage.height - box.height - padding);
            if (current.y <= maxTop + 0.5) return current;
            const nextY = Math.max(padding, maxTop);
            if (Math.abs(nextY - current.y) < 0.5) return current;
            positions?.set(diagramKey, { x: current.x, y: nextY, manual: manuallyMoved.current });
            return { ...current, y: nextY };
          });
        }
      }
      syncBounds();
    });
    observer.observe(card.parentElement); observer.observe(card);
    return () => observer.disconnect();
  }, [cardRef, diagramKey, placeOnOpen, positions, stopDrag, syncBounds, targetSize, updateMeasuredHeight]);

  useBrowserLayoutEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    if (!parked && exposure !== 'outside') unparkingRef.current = false;
    const settled = manuallyMoved.current && !dragging && !unparkingRef.current && position?.key === diagramKey;
    const cardUnavailable = parked || (settled && exposure === 'outside');
    const headerUnavailable = settled && exposure === 'body-only';
    const unavailable = cardUnavailable ? card : headerUnavailable ? headerRef.current : null;
    if (unavailable?.contains(document.activeElement) || (parked && document.activeElement === document.body)) {
      returnRef.current?.focus({ preventScroll: true });
    }
    card.inert = cardUnavailable;
    headerRef.current.inert = headerUnavailable;
    const returnNoLongerNeeded = !parked && exposure === 'inside' && document.activeElement === returnRef.current;
    if (!parked && (focusAfterReturn.current || returnNoLongerNeeded)) {
      focusAfterReturn.current = false;
      headerRef.current.focus({ preventScroll: true });
    }
  }, [cardRef, dragging, exposure, parked, position, diagramKey]);

  function recover() {
    stopDrag();
    focusAfterReturn.current = true;
    unparkingRef.current = false;
    positions?.delete(diagramKey);
    placeOnOpen(undefined, false);
  }

  const moveTo = useCallback((x, y, nextParked) => {
    autoAnchorKeyRef.current = null;
    if (!nextParked) positions?.set(diagramKey, { x, y, manual: true });
    setPosition({ x, y, key: diagramKey, parkedFor: nextParked ? focusKey : undefined });
  }, [positions, diagramKey, focusKey]);
  const applyResize = useCallback(({ x, y, size }) => {
    if (size.width === undefined && size.height === undefined) return;
    manuallyMoved.current = true;
    moveTo(x, y, false);
    commitSize(size);
  }, [commitSize, moveTo]);
  function changeSettings(changes) {
    if (changes.width === undefined && changes.height === undefined) { commitSize(changes); return; }
    const { x, y } = measure(cardRef.current);
    applyResize({ x, y, size: changes });
  }
  const finishDrag = useCallback(event => {
    const drag = dragRef.current;
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (drag.edge) {
      if (event.type === 'pointerup') applyResize(resizeAt(drag, event));
    } else if (event.type === 'pointerup' && (event.clientX !== drag.clientX || event.clientY !== drag.clientY)) {
      const { box, stage } = measure(cardRef.current);
      manuallyMoved.current = true;
      const { x, y, parked: nextParked } = releasedInspectorPosition(drag, event, box, stage);
      moveTo(x, y, nextParked);
    }
    stopDrag();
  }, [applyResize, cardRef, moveTo, stopDrag]);
  useEffect(() => {
    const move = event => {
      const drag = dragRef.current;
      if (!drag || event.pointerId !== drag.pointerId) return;
      if (drag.edge) {
        setResize(resizeAt(drag, event));
        return;
      }
      manuallyMoved.current = true;
      autoAnchorKeyRef.current = null;
      setPosition({ ...drag.position, x: drag.x + event.clientX - drag.clientX, y: drag.y + event.clientY - drag.clientY });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', finishDrag); window.addEventListener('pointercancel', finishDrag);
    window.addEventListener('blur', stopDrag);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', finishDrag); window.removeEventListener('pointercancel', finishDrag);
      window.removeEventListener('blur', stopDrag);
      stopDrag();
    };
  }, [finishDrag, stopDrag]);

  function startDrag(event) {
    if (event.target.closest('button, a, summary, [data-no-drag]')) return;
    if (event.button !== 0 || event.isPrimary === false || event.ctrlKey || event.metaKey || event.altKey || dragRef.current) return;
    const { x, y, box, stage } = measure(cardRef.current), handle = event.currentTarget;
    const edge = handle.dataset.resizeEdge;
    event.preventDefault();
    if (!edge) handle.focus({ preventScroll: true });
    dragRef.current = { x, y, width: box.width, height: box.height, stage, edge,
      clientX: event.clientX, clientY: event.clientY, pointerId: event.pointerId, handle, position };
    try { handle.setPointerCapture(event.pointerId); } catch { /* Window listeners remain available without capture. */ }
    setDragging(true);
    return true;
  }
  function moveByKeyboard(event) {
    if (event.target !== event.currentTarget || event.altKey || event.ctrlKey || event.metaKey) return;
    const offset = inspectorKeyOffset(event.key, event.shiftKey);
    if (!offset && event.key !== 'Home') return;
    event.preventDefault(); event.stopPropagation();
    if (!offset) { recover(); return; }
    stopDrag();
    manuallyMoved.current = true;
    const { x, y, box, stage } = measure(cardRef.current);
    const next = { x: x + offset.x, y: y + offset.y };
    const outside = next.x >= stage.width || next.x + box.width <= 0 || next.y >= stage.height || next.y + box.height <= 0;
    moveTo(next.x, next.y, outside);
  }
  const fitHeightActive = fitHeight && resize?.size.height === undefined;
  const current = resize ?? position;
  const size = { ...preferredSize, ...resize?.size };
  const geometry = {
    '--lm-inspector-width': size.width + 'px',
    '--lm-inspector-height': size.height + 'px',
    ...(current && { left: current.x, top: current.y, transform: 'none' }),
  };
  const handleGeometry = fitHeightActive && measuredHeight
    ? { ...geometry, '--lm-inspector-height': measuredHeight + 'px' }
    : geometry;
  return { headerRef, returnRef, geometry, handleGeometry, fitHeight: fitHeightActive, size,
    dragging, parked, showReturn: parked || exposure !== 'inside',
    startDrag, finishDrag, moveByKeyboard, recover, changeSettings };
}
