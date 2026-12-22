import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useInspectorPosition } from '../useInspectorPosition.js';
import { canReadLinkedMarkdownBinding, hasRedundantCardFaceNote, itemMaterials } from '../itemReading.js';
import { ResizeHandles } from '../ResizeHandles.jsx';
import { NodeNoteBody } from './MeaningFirst.jsx';
import { RelationshipBody } from './RelationshipBody.jsx';
import { htmlFrameUrl, htmlUrl } from './ReadingFiles.jsx';

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/** Floating sandboxed preview window for an interactive HTML material. */
export function HtmlPreview({ file, frameHref, href, title, item, kind, model, originalBinding, onClose }) {
  const safeFrameHref = htmlFrameUrl(frameHref);
  const safeOpenHref = htmlUrl(href);
  const displayTitle = title || file?.title || file?.name || file?.sourcePath?.split('/').pop() || item?.label || 'HTML document';
  const [loading, setLoading] = useState(Boolean(safeFrameHref));
  const [expanded, setExpanded] = useState(false);
  const noteId = useId();
  const closeRef = useRef(null);
  const windowRef = useRef(null);
  const iframeRef = useRef(null);
  const [windowSize, setWindowSize] = useState({ width: 1080, height: 720 });
  const commitSize = useCallback(size => setWindowSize(previous => ({ ...previous, ...size })), []);
  const { geometry, headerRef, returnRef, dragging, parked, showReturn, startDrag, finishDrag, moveByKeyboard, recover } =
    useInspectorPosition(windowRef, () => ({ centered: true }), model.id, `${item.id}:${safeFrameHref ?? ''}`, null, windowSize, commitSize);

  const readingIds = itemMaterials(model.reading, item.id);
  const canReadLinkedMarkdown = canReadLinkedMarkdownBinding(originalBinding);
  const note = typeof item.body === 'string' && item.body.trim() && !hasRedundantCardFaceNote({
    model,
    focusKind: kind,
    item,
    readingIds,
    canReadLinkedMarkdown,
  });
  const noteLabel = 'Note';

  useBrowserLayoutEffect(() => {
    closeRef.current?.focus({ preventScroll: true });
  }, []);

  useBrowserLayoutEffect(() => {
    setLoading(Boolean(safeFrameHref));
    const frame = iframeRef.current;
    return () => {
      // Navigate to about:blank before detach to encourage prompt WebGL and JS heap teardown.
      if (frame) frame.src = 'about:blank';
    };
  }, [safeFrameHref]);

  const dismiss = event => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    onClose();
  };

  return <>
    <button type="button" ref={returnRef} className="lm-inspector-return" data-preview="true"
      data-needed={showReturn || undefined} onClick={recover}
      onKeyDown={event => event.key === 'Escape' ? dismiss(event) : moveByKeyboard(event)}>Return HTML</button>
    <section ref={windowRef} className="lm-html-preview" style={geometry} data-parked={parked || undefined}
      data-dragging={dragging || undefined}
      role="dialog" aria-modal="false" aria-label={`HTML preview: ${displayTitle}`}
      data-semantic-id={item.id} onKeyDown={dismiss} onWheel={event => event.stopPropagation()}>
      <header className="lm-html-preview-bar">
        <div ref={headerRef} className="lm-html-preview-handle" role="group" tabIndex={0}
          aria-label="Move HTML preview window"
          aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight Home"
          title={file?.sourcePath || displayTitle}
          data-dragging={dragging || undefined}
          onPointerDown={startDrag} onLostPointerCapture={finishDrag} onKeyDown={moveByKeyboard}>
          <span className="lm-html-preview-title">{displayTitle}</span>
        </div>
        <div className="lm-html-preview-controls">
          {safeOpenHref && <a className="lm-html-preview-open" href={safeOpenHref} target="_blank" rel="noopener noreferrer">
            Open in browser ↗
          </a>}
          {note && <button type="button" className="lm-preview-note-toggle" aria-expanded={expanded}
            aria-controls={expanded ? noteId : undefined} onClick={() => setExpanded(value => !value)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 3H20V15L14 21H4ZM14 21V15H20M8 8H16M8 12H13" /></svg>
            {noteLabel}
          </button>}
          <button ref={closeRef} type="button" className="lm-preview-close" aria-label="Close HTML preview" onClick={onClose}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5L19 19M19 5L5 19" /></svg>
          </button>
        </div>
      </header>
      <div className="lm-html-preview-stage" aria-busy={loading}>
        {!safeFrameHref ? (
          <p className="lm-html-preview-fallback" role="status">HTML preview is unavailable.</p>
        ) : <>
          {loading && <div className="lm-html-preview-loading" role="status">Loading interactive HTML…</div>}
          <iframe
            ref={iframeRef}
            className="lm-html-preview-frame"
            title={displayTitle}
            src={safeFrameHref}
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
            onLoad={() => setLoading(false)}
          />
        </>}
      </div>
      {note && expanded && <aside className="lm-preview-note" id={noteId} aria-label={noteLabel} tabIndex={0}>
        {kind === 'edge' ? <RelationshipBody body={item.body} bodyFormat={item.bodyFormat} /> : <NodeNoteBody item={item} model={model} />}
      </aside>}
    </section>
    {!parked && <ResizeHandles preview geometry={geometry} startDrag={startDrag} finishDrag={finishDrag} />}
  </>;
}
