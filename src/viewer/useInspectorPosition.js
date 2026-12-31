import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { clampInspectorPosition, inspectorKeyOffset, releasedInspectorPosition, resizeInspector, resolveInspectorOpenPosition } from './inspectorPosition.js';
import { clearPointerFocus, markKeyboardFocus, markPointerFocus } from './pointerFocus.js';

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

function readSavedPosition(positions, diagramKey, mode) {
  const raw = positions?.get(diagramKey);
  if (!raw) return undefined;
  return raw.modes ? raw.modes[mode] : raw;
}

function writeSavedPosition(positions, diagramKey, mode, entry) {
  if (!positions) return;
  const prevModes = positions.get(diagramKey)?.modes;
  positions.set(diagramKey, { ...entry, modes: { ...prevModes, [mode]: entry } });
}

function clearSavedPosition(positions, diagramKey, mode) {
  if (!positions) return;
  const prev = positions.get(diagramKey);
  if (!prev?.modes) {
    positions.delete(diagramKey);
    return;
  }
  const nextModes = { ...prev.modes };
  delete nextModes[mode];
  const remaining = Object.values(nextModes);
  if (remaining.length === 0) {
    positions.delete(diagramKey);
    return;
  }
  positions.set(diagramKey, { ...remaining[remaining.length - 1], modes: nextModes });
}

function measureStageAndBounds(card, reachViewerBottom) {
  const stageEl = card.parentElement;
  const stage = stageEl.getBoundingClientRect();
  const clipEl = reachViewerBottom ? stageEl.closest('.lm-viewer-body') : null;
  // The body and stage share their top and sides. Only the body includes the version strip.
  return { stage, bounds: clipEl?.getBoundingClientRect() ?? stage, clipEl };
}

function measure(card, reachViewerBottom = false) {
  const box = card.getBoundingClientRect();
  const { stage, bounds } = measureStageAndBounds(card, reachViewerBottom);
  const clipped = box.left < bounds.left - 0.5
    || box.top < bounds.top - 0.5
    || box.right > bounds.right + 0.5
    || box.bottom > bounds.bottom + 0.5;
  return { box, bounds, clipped, x: box.left - stage.left, y: box.top - stage.top };
}

function resizeAt(drag, event, reachViewerBottom) {
  // A grip straddles the edge. Even a grab below the card must be able to
  // reach the bottom without the pointer leaving the viewer.
  const atBottom = reachViewerBottom && drag.edge.includes('s')
    && event.clientY > drag.clientY && event.clientY >= drag.bounds.bottom - 1;
  const dy = atBottom ? drag.bounds.height - drag.y - drag.height : event.clientY - drag.clientY;
  return resizeInspector(drag, drag.edge, event.clientX - drag.clientX, dy, drag.bounds, { reachViewerBottom });
}

export function useInspectorPosition(cardRef, getPlacement, diagramKey, focusKey, positions, preferredSize, commitSize, options = {}) {
  const fitHeight = Boolean(options?.fitHeight);
  const reachViewerBottom = Boolean(options?.reachViewerBottom);
  const docked = Boolean(options?.docked);
  const sizeMode = options?.sizeMode || 'default';
  const fitHeightRef = useRef(fitHeight);
  fitHeightRef.current = fitHeight;
  const dockedRef = useRef(docked);
  dockedRef.current = docked;
  const sizeModeRef = useRef(sizeMode);
  sizeModeRef.current = sizeMode;
  const headerRef = useRef(null), returnRef = useRef(null), dragRef = useRef(null);
  const manuallyMoved = useRef(false), focusAfterReturn = useRef(false), returnByPointerRef = useRef(false);
  const autoAnchorKeyRef = useRef(null), lastStageSizeRef = useRef(null);
  const prevFocusKeyRef = useRef(focusKey), prevSizeModeRef = useRef(sizeMode), unparkingRef = useRef(false);
  const focusKeyRef = useRef(focusKey);
  focusKeyRef.current = focusKey;
  const placementRef = useRef(getPlacement), preferredSizeRef = useRef(preferredSize);
  placementRef.current = getPlacement;
  preferredSizeRef.current = preferredSize;
  const [position, setPosition] = useState(null), [dragging, setDragging] = useState(false);
  const extendedHeight = Boolean(position?.fullHeight) && !fitHeight;
  const [resize, setResize] = useState(null);
  const [measuredHeight, setMeasuredHeight] = useState(null);
  const [boundsHeight, setBoundsHeight] = useState(null);
  const [exposure, setExposure] = useState('inside');
  const exposureRef = useRef('inside');
  exposureRef.current = exposure;
  const parked = position?.parkedFor === focusKey;
  const parkedRef = useRef(false);
  parkedRef.current = parked;

  const updateBoundsHeight = useCallback(height => {
    if (!reachViewerBottom || !(height > 0)) return;
    setBoundsHeight(previous => (previous !== null && Math.abs(previous - height) < 0.5 ? previous : height));
  }, [reachViewerBottom]);

  const updateMeasuredHeight = useCallback(() => {
    const card = cardRef.current;
    if (!card || !fitHeightRef.current || dockedRef.current) return;
    const height = card.getBoundingClientRect().height;
    if (height > 0) {
      setMeasuredHeight(previous => (previous !== null && Math.abs(previous - height) < 0.5 ? previous : height));
    }
  }, [cardRef]);

  const targetSize = useCallback((stage, fullHeight = false) => {
    const preferred = preferredSizeRef.current;
    const width = Math.max(0, Math.min(preferred.width, stage.width - 24));
    const maxHeight = Math.max(0, fullHeight ? stage.height : stage.height - 24);
    const measured = fitHeightRef.current ? cardRef.current?.getBoundingClientRect().height : 0;
    const height = fitHeightRef.current && measured > 0
      ? Math.min(measured, maxHeight)
      : Math.max(0, Math.min(preferred.height, maxHeight));
    return { width, height };
  }, [cardRef]);

  const placeOnOpen = useCallback((saved, remember = true) => {
    const { stage, bounds } = measureStageAndBounds(cardRef.current, reachViewerBottom);
    lastStageSizeRef.current = { width: stage.width, height: stage.height, boundsHeight: bounds.height };
    updateBoundsHeight(bounds.height);
    const stageSize = targetSize(stage);
    const reuseFullHeight = saved?.manual && saved.fullHeight && reachViewerBottom && !fitHeightRef.current;
    const manualBox = reuseFullHeight
      ? { card: targetSize(bounds, true), stage: bounds }
      : null;
    const { anchor, obstacles, centered } = placementRef.current?.() ?? {};
    const next = centered
      ? { x: (stage.width - stageSize.width) / 2, y: (stage.height - stageSize.height) / 2, manual: false }
      : resolveInspectorOpenPosition(saved, anchor, stageSize, stage, obstacles, manualBox);
    const fullHeight = Boolean(next.manual && next.reused && reuseFullHeight);
    manuallyMoved.current = next.manual;
    autoAnchorKeyRef.current = !next.manual && !next.reused ? focusKeyRef.current : null;
    if (remember) writeSavedPosition(positions, diagramKey, sizeModeRef.current, { x: next.x, y: next.y, manual: next.manual, fullHeight });
    setPosition({ x: next.x, y: next.y, key: diagramKey, fullHeight });
  }, [cardRef, diagramKey, positions, reachViewerBottom, targetSize, updateBoundsHeight]);

  useBrowserLayoutEffect(() => {
    prevFocusKeyRef.current = focusKeyRef.current;
    prevSizeModeRef.current = sizeModeRef.current;
    unparkingRef.current = false;
    if (docked) return;
    if (cardRef.current) {
      updateMeasuredHeight();
      placeOnOpen(readSavedPosition(positions, diagramKey, sizeModeRef.current));
    }
  }, [cardRef, diagramKey, docked, placeOnOpen, positions, updateMeasuredHeight]);

  useBrowserLayoutEffect(() => {
    if (!docked && fitHeight && resize?.size.height === undefined) updateMeasuredHeight();
  }, [docked, fitHeight, dragging, resize?.size.height, focusKey, updateMeasuredHeight]);

  // Keep an open, visible inspector stationary when switching items within the
  // same size mode. Recover placement when switching between standalone notes
  // and documents, or when selecting another item while parked or offscreen.
  useBrowserLayoutEffect(() => {
    const focusChanged = prevFocusKeyRef.current !== focusKey;
    const modeChanged = prevSizeModeRef.current !== sizeMode;
    if (!focusChanged && !modeChanged) return;
    prevFocusKeyRef.current = focusKey;
    prevSizeModeRef.current = sizeMode;
    if (docked) return;
    const hidden = Boolean(position?.parkedFor && position.parkedFor !== focusKey) || exposureRef.current === 'outside';
    if (cardRef.current && (modeChanged || hidden)) {
      unparkingRef.current = true;
      if (modeChanged) updateMeasuredHeight();
      placeOnOpen(readSavedPosition(positions, diagramKey, sizeMode));
    }
  }, [cardRef, diagramKey, docked, focusKey, position?.parkedFor, placeOnOpen, positions, sizeMode, updateMeasuredHeight]);

  const syncBounds = useCallback(() => {
    const card = cardRef.current;
    if (!card) return;
    if (dockedRef.current) {
      if (exposureRef.current !== 'inside') {
        exposureRef.current = 'inside';
        setExposure('inside');
      }
      return;
    }
    const { box, bounds, clipped } = measure(card, reachViewerBottom);
    const header = headerRef.current.getBoundingClientRect();
    const outside = rect => rect.right <= bounds.left || rect.left >= bounds.right || rect.bottom <= bounds.top || rect.top >= bounds.bottom;
    let visible = 'inside';
    if (clipped) visible = outside(box) ? 'outside' : outside(header) ? 'body-only' : 'partial';
    if (exposureRef.current !== visible) {
      exposureRef.current = visible;
      setExposure(visible);
    }
  }, [cardRef, reachViewerBottom]);

  const stopDrag = useCallback(() => {
    const drag = dragRef.current;
    dragRef.current = null;
    setDragging(false);
    setResize(null);
    if (drag?.handle.hasPointerCapture(drag.pointerId)) drag.handle.releasePointerCapture(drag.pointerId);
  }, []);
  useBrowserLayoutEffect(() => {
    if (docked) stopDrag();
    syncBounds();
  }, [docked, position, stopDrag, syncBounds]);
  useBrowserLayoutEffect(() => {
    const card = cardRef.current;
    if (!card || docked) return;
    const { stage: initialStage, bounds: initialBounds, clipEl } = measureStageAndBounds(card, reachViewerBottom);
    if (!lastStageSizeRef.current) {
      lastStageSizeRef.current = { width: initialStage.width, height: initialStage.height, boundsHeight: initialBounds.height };
    }
    updateBoundsHeight(initialBounds.height);
    const observer = new ResizeObserver(entries => {
      if (entries.some(entry => entry.target === card.parentElement || (clipEl && entry.target === clipEl))) {
        const { stage, bounds } = measureStageAndBounds(card, reachViewerBottom);
        updateBoundsHeight(bounds.height);
        const prev = lastStageSizeRef.current;
        const stageResized = !prev
          || Math.abs(stage.width - prev.width) >= 0.5
          || Math.abs(stage.height - prev.height) >= 0.5
          || Math.abs(bounds.height - prev.boundsHeight) >= 0.5;
        lastStageSizeRef.current = { width: stage.width, height: stage.height, boundsHeight: bounds.height };
        if (stageResized) {
          if (dragRef.current?.edge) stopDrag();
          if (!manuallyMoved.current && autoAnchorKeyRef.current === focusKeyRef.current) {
            placeOnOpen();
          } else if (!parkedRef.current && exposureRef.current === 'inside') {
            const padding = manuallyMoved.current ? 0 : 12;
            setPosition(current => {
              if (!current) return current;
              const fullManual = Boolean(current.fullHeight && !fitHeightRef.current);
              const clampBox = fullManual ? bounds : stage;
              const size = targetSize(clampBox, fullManual);
              const clamped = clampInspectorPosition(current, size, clampBox, padding);
              if (clamped.x === current.x && clamped.y === current.y) return current;
              writeSavedPosition(positions, diagramKey, sizeModeRef.current, { x: clamped.x, y: clamped.y, manual: manuallyMoved.current, fullHeight: fullManual });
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
            writeSavedPosition(positions, diagramKey, sizeModeRef.current, { x: current.x, y: nextY, manual: manuallyMoved.current });
            return { ...current, y: nextY };
          });
        }
      }
      syncBounds();
    });
    observer.observe(card.parentElement);
    if (clipEl) observer.observe(clipEl);
    observer.observe(card);
    return () => observer.disconnect();
  }, [cardRef, diagramKey, docked, placeOnOpen, positions, reachViewerBottom, stopDrag, syncBounds, targetSize, updateBoundsHeight, updateMeasuredHeight]);

  useEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    const onBlur = () => clearPointerFocus(header);
    header.addEventListener('blur', onBlur);
    return () => header.removeEventListener('blur', onBlur);
  }, []);

  useBrowserLayoutEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    if (docked) {
      card.inert = false;
      headerRef.current.inert = false;
      return;
    }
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
      const byPointer = returnByPointerRef.current;
      returnByPointerRef.current = false;
      if (byPointer) markPointerFocus(headerRef.current);
      else markKeyboardFocus(headerRef.current);
      headerRef.current.focus({ preventScroll: true });
    }
  }, [cardRef, docked, dragging, exposure, parked, position, diagramKey]);

  function recover(event) {
    stopDrag();
    returnByPointerRef.current = Boolean(event?.detail);
    focusAfterReturn.current = true;
    unparkingRef.current = false;
    clearSavedPosition(positions, diagramKey, sizeModeRef.current);
    placeOnOpen(undefined, false);
  }

  const moveTo = useCallback((x, y, nextParked, extended = extendedHeight) => {
    autoAnchorKeyRef.current = null;
    if (!nextParked) writeSavedPosition(positions, diagramKey, sizeModeRef.current, { x, y, manual: true, fullHeight: extended });
    setPosition({ x, y, key: diagramKey, fullHeight: extended, parkedFor: nextParked ? focusKey : undefined });
  }, [positions, diagramKey, focusKey, extendedHeight]);
  const applyResize = useCallback(({ x, y, size }) => {
    if (size.width === undefined && size.height === undefined) return;
    manuallyMoved.current = true;
    moveTo(x, y, false, size.height === undefined ? extendedHeight : reachViewerBottom);
    commitSize(size);
  }, [commitSize, moveTo, reachViewerBottom, extendedHeight]);
  function changeSettings(changes) {
    if (changes.width === undefined && changes.height === undefined) { commitSize(changes); return; }
    const { x, y, bounds, box, clipped } = measure(cardRef.current, reachViewerBottom);
    // Keep the requested size for larger screens. Move a visible card only
    // as far as needed to keep its grips within the current viewer.
    const size = { width: changes.width ?? box.width, height: changes.height ?? box.height };
    const next = clipped ? { x, y } : clampInspectorPosition({ x, y }, size, bounds, 0);
    applyResize({ ...next, size: changes });
  }
  const finishDrag = useCallback(event => {
    const drag = dragRef.current;
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (drag.edge) {
      if (event.type === 'pointerup') applyResize(resizeAt(drag, event, reachViewerBottom));
    } else if (event.type === 'pointerup' && (event.clientX !== drag.clientX || event.clientY !== drag.clientY)) {
      const { box, bounds } = measure(cardRef.current, reachViewerBottom);
      manuallyMoved.current = true;
      const { x, y, parked: nextParked } = releasedInspectorPosition(drag, event, box, bounds);
      moveTo(x, y, nextParked);
    }
    stopDrag();
  }, [applyResize, cardRef, moveTo, reachViewerBottom, stopDrag]);
  useEffect(() => {
    const move = event => {
      const drag = dragRef.current;
      if (!drag || event.pointerId !== drag.pointerId) return;
      if (drag.edge) {
        setResize(resizeAt(drag, event, reachViewerBottom));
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
  }, [finishDrag, reachViewerBottom, stopDrag]);

  function startDrag(event) {
    if (event.target.closest('button, a, summary, [data-no-drag]')) return;
    if (event.button !== 0 || event.isPrimary === false || event.ctrlKey || event.metaKey || event.altKey || dragRef.current) return;
    const { x, y, box, bounds } = measure(cardRef.current, reachViewerBottom), handle = event.currentTarget;
    const edge = handle.dataset.resizeEdge;
    event.preventDefault();
    updateBoundsHeight(bounds.height);
    // Preserve focus inside the reader when an edge is grabbed.
    const header = headerRef.current;
    if (!edge || document.activeElement === header || !cardRef.current.contains(document.activeElement)) {
      markPointerFocus(header);
      header.focus({ preventScroll: true });
    }
    dragRef.current = { x, y, width: box.width, height: box.height, bounds, edge,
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
    if (event.currentTarget === headerRef.current) markKeyboardFocus(headerRef.current);
    if (!offset) { recover(); return; }
    stopDrag();
    manuallyMoved.current = true;
    const { x, y, box, bounds } = measure(cardRef.current, reachViewerBottom);
    const next = { x: x + offset.x, y: y + offset.y };
    const outside = next.x >= bounds.width || next.x + box.width <= 0 || next.y >= bounds.height || next.y + box.height <= 0;
    moveTo(next.x, next.y, outside);
  }
  const fitHeightActive = fitHeight && resize?.size.height === undefined;
  const current = resize ?? position;
  const size = { ...preferredSize, ...resize?.size };
  const allowFullHeight = reachViewerBottom && !fitHeightActive && boundsHeight !== null
    && (resize?.size.height !== undefined || extendedHeight);
  const geometry = {
    '--lm-inspector-width': size.width + 'px',
    '--lm-inspector-height': size.height + 'px',
    ...(allowFullHeight && { '--lm-inspector-height-limit': boundsHeight + 'px' }),
    ...(current && { left: current.x, top: current.y, transform: 'none' }),
  };
  const handleGeometry = fitHeightActive && measuredHeight
    ? { ...geometry, '--lm-inspector-height': measuredHeight + 'px' }
    : geometry;
  return { headerRef, returnRef, geometry, handleGeometry, fitHeight: fitHeightActive, size,
    dragging, parked, showReturn: parked || exposure !== 'inside',
    startDrag, finishDrag, moveByKeyboard, recover, changeSettings };
}
