import React, { useLayoutEffect, useRef } from 'react';
import { selectedCanvasText, startTextDrag, textAtPointer } from './canvasText.js';

const HOVER_MS = 300;

// Mounted alongside one View canvas. Leave the canvas as the event target
// even while selecting, so native wheel, trackpad and touch handling survives.
export function CanvasTextSelection({ api }) {
  const layer = useRef(null);
  useLayoutEffect(() => {
    const host = layer.current;
    const canvas = host.parentElement.querySelector('canvas.interactive');
    if (!api || !canvas) return;
    // Hover can move away while the last completed range remains copyable.
    let timer, pending, armed, drag;
    let space = false;
    let elements = api.getSceneElements();

    function disarm() {
      clearTimeout(timer);
      pending = armed = null;
      delete canvas.dataset.selectText;
    }
    function reset() {
      disarm();
      if (drag && canvas.hasPointerCapture(drag.id)) canvas.releasePointerCapture(drag.id);
      drag = null;
      host.replaceChildren();
    }
    function hover(event) {
      if (drag) {
        if (drag.id !== event.pointerId) return;
        drag.extend(event);
        event.stopPropagation();
        return;
      }
      if (space || event.pointerType !== 'mouse' || event.buttons || !event.isPrimary) return disarm();
      if (armed?.position(event)) return;
      if (pending && Math.hypot(pending.x - event.clientX, pending.y - event.clientY) <= 2) {
        pending.latest = event;
        return;
      }
      disarm();
      pending = { x: event.clientX, y: event.clientY, latest: event };
      timer = setTimeout(() => {
        const { latest } = pending;
        pending = null;
        if (document.elementFromPoint(latest.clientX, latest.clientY) !== canvas) return;
        armed = textAtPointer(host, api, latest);
        if (armed) canvas.dataset.selectText = 'true';
      }, HOVER_MS);
    }
    function down(event) {
      const hit = event.target === canvas && event.pointerType === 'mouse' && event.isPrimary
        && event.button === 0 && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey
        && armed?.position(event);
      if (!hit) return reset();
      // Choose once, before React dispatches the stage gesture and Excalidraw
      // starts panning. A press begun before the timeout remains a normal press.
      event.preventDefault();
      event.stopPropagation();
      canvas.setPointerCapture(event.pointerId);
      host.focus({ preventScroll: true });
      drag = { id: event.pointerId, extend: startTextDrag(host, api, armed, hit) };
    }
    function up(event) {
      if (drag?.id !== event.pointerId) return;
      drag.extend(event, true);
      drag = null;
      if (!armed.position(event)) disarm();
      event.stopPropagation();
    }
    function leave() {
      if (!drag) disarm();
    }
    function key(event) {
      if (event.code === 'Space') {
        space = event.type === 'keydown';
        if (space) reset();
      }
      if (event.type === 'keydown' && event.key === 'Escape' && host.hasChildNodes() && document.activeElement === host) {
        event.preventDefault();
        event.stopPropagation();
        reset();
      }
    }
    function blur() { space = false; reset(); }
    function copy(event) {
      const text = selectedCanvasText(host);
      if (!text) return;
      event.clipboardData.setData('text/plain', text);
      event.preventDefault();
      event.stopPropagation();
    }

    const controller = new AbortController();
    const { signal } = controller;
    canvas.addEventListener('pointermove', hover, { signal });
    canvas.addEventListener('pointerleave', leave, { signal });
    canvas.addEventListener('pointercancel', reset, { signal });
    canvas.addEventListener('lostpointercapture', event => {
      if (drag?.id === event.pointerId) reset();
    }, { signal });
    window.addEventListener('pointerdown', down, { capture: true, signal });
    window.addEventListener('pointerup', up, { capture: true, signal });
    window.addEventListener('keydown', key, { capture: true, signal });
    window.addEventListener('keyup', key, { capture: true, signal });
    window.addEventListener('blur', blur, { signal });
    host.addEventListener('copy', copy, { signal });
    host.addEventListener('blur', reset, { signal });
    const offScroll = api.onScrollChange(reset);
    const offChange = api.onChange(() => {
      const next = api.getSceneElements();
      if (next !== elements) { elements = next; reset(); }
    });
    return () => { controller.abort(); offChange(); offScroll(); reset(); };
  }, [api]);

  return <div className="lm-text-selection" ref={layer} tabIndex={-1} />;
}
