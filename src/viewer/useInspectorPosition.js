import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { clampInspectorPosition, inspectorKeyOffset, placeInspectorBeside, releasedInspectorPosition } from './inspectorPosition.js';

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

function measure(card) {
  const box = card.getBoundingClientRect(), stage = card.parentElement.getBoundingClientRect();
  const clipped = box.left < stage.left || box.top < stage.top || box.right > stage.right || box.bottom > stage.bottom;
  return { box, stage, clipped, x: box.left - stage.left, y: box.top - stage.top };
}

export function useInspectorPosition(getAnchor, placementKey, keepPosition) {
  const cardRef = useRef(null), headerRef = useRef(null), returnRef = useRef(null), dragRef = useRef(null);
  const manuallyMoved = useRef(false), focusAfterReturn = useRef(false);
  const [position, setPosition] = useState(null), [dragging, setDragging] = useState(false);
  const [exposure, setExposure] = useState('inside');
  const parked = position?.parkedFor === placementKey;

  function placeBeside() {
    const { box, stage } = measure(cardRef.current);
    manuallyMoved.current = false;
    cardRef.current.inert = false;
    headerRef.current.inert = false;
    setPosition(placeInspectorBeside(getAnchor?.(), box, stage));
  }

  useBrowserLayoutEffect(() => {
    if (!cardRef.current) return;
    const { box, stage, clipped: wasClipped } = measure(cardRef.current);
    if (position?.parkedFor || (manuallyMoved.current && wasClipped)) {
      placeBeside();
      return;
    }
    if (manuallyMoved.current || (position && keepPosition)) return;
    const anchor = getAnchor?.();
    const overlaps = position && anchor && position.x < anchor.x + anchor.width && position.x + box.width > anchor.x
      && position.y < anchor.y + anchor.height && position.y + box.height > anchor.y;
    if (!position || overlaps) setPosition(placeInspectorBeside(anchor, box, stage));
  }, [placementKey]);

  const syncBounds = useCallback(() => {
    const card = cardRef.current;
    if (!card) return;
    const { box, stage, clipped, x, y } = measure(card);
    const header = headerRef.current.getBoundingClientRect();
    const outside = rect => rect.right <= stage.left || rect.left >= stage.right || rect.bottom <= stage.top || rect.top >= stage.bottom;
    let visible = 'inside';
    if (clipped) visible = outside(box) ? 'outside' : outside(header) ? 'body-only' : 'partial';
    setExposure(visible);
    if (manuallyMoved.current) return;
    const next = clampInspectorPosition({ x, y }, box, stage);
    if (Math.abs(next.x - x) > 0.02 || Math.abs(next.y - y) > 0.02) setPosition(next);
  }, []);

  useBrowserLayoutEffect(() => { syncBounds(); }, [position, syncBounds]);
  useBrowserLayoutEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const observer = new ResizeObserver(syncBounds);
    observer.observe(card.parentElement); observer.observe(card);
    return () => observer.disconnect();
  }, [syncBounds]);

  useBrowserLayoutEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const settled = manuallyMoved.current && !dragging;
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
  }, [dragging, exposure, parked, position, placementKey]);

  function recover() {
    stopDrag();
    focusAfterReturn.current = true;
    placeBeside();
  }

  const stopDrag = useCallback(() => {
    const drag = dragRef.current;
    dragRef.current = null;
    setDragging(false);
    if (drag?.handle.hasPointerCapture(drag.pointerId)) drag.handle.releasePointerCapture(drag.pointerId);
  }, []);
  const finishDrag = useCallback(event => {
    const drag = dragRef.current;
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (event.type === 'pointerup' && (event.clientX !== drag.clientX || event.clientY !== drag.clientY)) {
      const { box, stage } = measure(cardRef.current);
      manuallyMoved.current = true;
      const { x, y, parked } = releasedInspectorPosition(drag, event, box, stage);
      setPosition({ x, y, parkedFor: parked ? placementKey : undefined });
    }
    stopDrag();
  }, [placementKey, stopDrag]);
  useEffect(() => {
    const move = event => {
      const drag = dragRef.current;
      if (!drag || event.pointerId !== drag.pointerId) return;
      manuallyMoved.current = true;
      setPosition({ x: drag.x + event.clientX - drag.clientX, y: drag.y + event.clientY - drag.clientY });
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
    dragRef.current = { x, y, clientX: event.clientX, clientY: event.clientY, pointerId: event.pointerId, handle };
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
    setPosition({ ...next, parkedFor: outside ? placementKey : undefined });
  }
  return { cardRef, headerRef, returnRef, position, dragging, parked, showReturn: parked || exposure !== 'inside',
    startDrag, finishDrag, moveByKeyboard, recover };
}
