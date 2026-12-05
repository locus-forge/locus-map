import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { clampInspectorPosition, inspectorKeyOffset, placeInspectorBeside, releasedInspectorPosition } from './inspectorPosition.js';

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

function measure(card) {
  const box = card.getBoundingClientRect(), stage = card.parentElement.getBoundingClientRect();
  const clipped = box.left < stage.left || box.top < stage.top || box.right > stage.right || box.bottom > stage.bottom;
  return { box, stage, clipped, x: box.left - stage.left, y: box.top - stage.top };
}

export function useInspectorPosition(cardRef, getPlacement, placementKey, positions, preferredSize) {
  const headerRef = useRef(null), returnRef = useRef(null), dragRef = useRef(null);
  const manuallyMoved = useRef(false), focusAfterReturn = useRef(false);
  const placementRef = useRef(getPlacement), preferredSizeRef = useRef(preferredSize);
  placementRef.current = getPlacement;
  preferredSizeRef.current = preferredSize;
  const [position, setPosition] = useState(null), [dragging, setDragging] = useState(false);
  const [exposure, setExposure] = useState('inside');
  const parked = position?.parkedFor === placementKey;

  const placeBeside = useCallback(saved => {
    const stage = cardRef.current.parentElement.getBoundingClientRect();
    const preferred = preferredSizeRef.current;
    const size = {
      width: Math.max(0, Math.min(preferred.width, stage.width - 24, saved?.maxWidth ?? Infinity)),
      height: Math.max(0, Math.min(preferred.height, stage.height - 24, saved?.maxHeight ?? Infinity)),
    };
    manuallyMoved.current = Boolean(saved);
    if (saved) {
      setPosition({ ...saved, ...clampInspectorPosition(saved, size, stage, 0), key: placementKey });
    } else {
      const { anchor, obstacles } = placementRef.current?.() ?? {};
      setPosition({ ...placeInspectorBeside(anchor, size, stage, obstacles), key: placementKey });
    }
  }, [cardRef, placementKey]);

  const unlockResize = useCallback(() => {
    const card = cardRef.current;
    manuallyMoved.current = true;
    setPosition(previous => {
      const current = previous ?? (card ? (() => { const { x, y } = measure(card); return { x, y }; })() : null);
      if (!current) return previous;
      const unlocked = { x: current.x, y: current.y };
      positions?.set(placementKey, unlocked);
      return { ...unlocked, key: placementKey };
    });
  }, [cardRef, positions, placementKey]);

  useBrowserLayoutEffect(() => {
    if (cardRef.current) placeBeside(positions?.get(placementKey));
  }, [cardRef, placementKey, placeBeside, positions]);

  const syncBounds = useCallback(() => {
    const card = cardRef.current;
    if (!card) return;
    const { box, stage, clipped } = measure(card);
    const header = headerRef.current.getBoundingClientRect();
    const outside = rect => rect.right <= stage.left || rect.left >= stage.right || rect.bottom <= stage.top || rect.top >= stage.bottom;
    let visible = 'inside';
    if (clipped) visible = outside(box) ? 'outside' : outside(header) ? 'body-only' : 'partial';
    setExposure(visible);
  }, [cardRef]);

  useBrowserLayoutEffect(() => { syncBounds(); }, [position, syncBounds]);
  useBrowserLayoutEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const observer = new ResizeObserver(entries => {
      if (!manuallyMoved.current && entries.some(entry => entry.target === card.parentElement)) placeBeside();
      syncBounds();
    });
    observer.observe(card.parentElement); observer.observe(card);
    return () => observer.disconnect();
  }, [cardRef, placeBeside, syncBounds]);

  useBrowserLayoutEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const settled = manuallyMoved.current && !dragging && position?.key === placementKey;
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
  }, [cardRef, dragging, exposure, parked, position, placementKey]);

  function recover() {
    stopDrag();
    focusAfterReturn.current = true;
    positions?.delete(placementKey);
    placeBeside();
  }

  const stopDrag = useCallback(() => {
    const drag = dragRef.current;
    dragRef.current = null;
    setDragging(false);
    if (drag?.handle.hasPointerCapture(drag.pointerId)) drag.handle.releasePointerCapture(drag.pointerId);
  }, []);
  const moveTo = useCallback((x, y, parked, limits) => {
    const { maxWidth, maxHeight } = limits ?? {};
    const moved = { x, y, maxWidth, maxHeight };
    if (!parked) positions?.set(placementKey, moved);
    setPosition({ ...moved, key: placementKey, parkedFor: parked ? placementKey : undefined });
  }, [positions, placementKey]);
  const finishDrag = useCallback(event => {
    const drag = dragRef.current;
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (event.type === 'pointerup' && (event.clientX !== drag.clientX || event.clientY !== drag.clientY)) {
      const { box, stage } = measure(cardRef.current);
      manuallyMoved.current = true;
      const { x, y, parked } = releasedInspectorPosition(drag, event, box, stage);
      moveTo(x, y, parked, drag.position);
    }
    stopDrag();
  }, [cardRef, moveTo, stopDrag]);
  useEffect(() => {
    const move = event => {
      const drag = dragRef.current;
      if (!drag || event.pointerId !== drag.pointerId) return;
      manuallyMoved.current = true;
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
    if (event.target.closest('button, a, summary')) return;
    if (event.button !== 0 || event.isPrimary === false || event.ctrlKey || event.metaKey || event.altKey || dragRef.current) return;
    const { x, y } = measure(cardRef.current), handle = event.currentTarget;
    event.preventDefault();
    handle.focus({ preventScroll: true });
    dragRef.current = { x, y, clientX: event.clientX, clientY: event.clientY, pointerId: event.pointerId, handle, position };
    try { handle.setPointerCapture(event.pointerId); } catch { /* Window listeners remain available without capture. */ }
    setDragging(true);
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
    moveTo(next.x, next.y, outside, position);
  }
  return { headerRef, returnRef, position, dragging, parked, showReturn: parked || exposure !== 'inside',
    startDrag, finishDrag, moveByKeyboard, recover, unlockResize };
}
