import React, { useEffect, useState } from 'react';
import { hasHtmlOriginal, reportTags } from '../../contract/readingMaterials.js';
import { PathActionButtons } from '../PathActions.jsx';
import { ReadingMarkdown } from './ReadingMarkdown.jsx';

export function StaticCanvasPreview({ title, onOpenFull, compact = false }) {
  const displayTitle = title || 'Diagram preview';
  return <section className="lm-canvas-preview" data-compact={compact || undefined} aria-label={`Canvas preview: ${displayTitle}`}>
    <header className="lm-canvas-preview-bar">
      <span className="lm-canvas-preview-title" title={displayTitle}>{displayTitle}</span>
      {onOpenFull && <div className="lm-canvas-preview-actions">
        <button type="button" className="lm-canvas-open-full" aria-label={`Open full canvas: ${displayTitle}`}
          title={`Open full canvas: ${displayTitle}`} onClick={onOpenFull}>↗</button>
      </div>}
    </header>
    <p className="lm-canvas-preview-fallback" role="status">Canvas preview is unavailable.</p>
  </section>;
}

function reportElement(node, key, assetUrls) {
  if (typeof node === 'string') return node;
  if (node.tag === 'img') {
    const src = assetUrls?.get(node.asset);
    return typeof src === 'string' && src.startsWith('blob:')
      ? <img key={key} src={src} alt={node.alt} loading="lazy" />
      : <span key={key}>Image unavailable. {node.alt}</span>;
  }
  if (!reportTags.has(node.tag)) return null;
  if (node.tag === 'br' || node.tag === 'hr') return React.createElement(node.tag, { key });
  const props = { key };
  if (node.tag === 'ol') {
    props.start = node.start;
    props.reversed = node.reversed;
  }
  if (node.tag === 'li') props.value = node.value;
  if (node.tag === 'td' || node.tag === 'th') {
    props.rowSpan = node.rowSpan;
    props.colSpan = node.colSpan;
  }
  return React.createElement(node.tag, props, node.children.map((child, i) => reportElement(child, i, assetUrls)));
}

const RAW_HTML_URL = /^http:\/\/127\.0\.0\.1:([1-9][0-9]{0,4})(\/[^\s?#\\]+)\?t=([A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43})$/u;

// A bound viewer can advertise only its separate loopback original-HTML listener.
export function htmlUrl(value) {
  if (typeof value !== 'string') return;
  const match = RAW_HTML_URL.exec(value);
  if (!match) return;
  const [, rawPort, rawPath, rawToken] = match;
  const portNumber = Number(rawPort);
  if (!Number.isInteger(portNumber) || portNumber < 1 || portNumber > 65535) return;
  if (/%(?:2f|5c|2e|25)/i.test(rawPath) || rawPath.includes('//')) return;
  const segments = rawPath.slice(1).split('/');
  if (segments.length < 2 || !/^[a-z0-9][a-z0-9_-]*$/u.test(segments[0])
    || segments.some(segment => !segment || segment === '.' || segment === '..')) return;
  let url;
  try { url = new URL(value); } catch { return; }
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.port !== rawPort
    || url.origin === globalThis.location?.origin
    || url.username || url.password || url.hash
    || url.pathname !== rawPath || url.search !== `?t=${rawToken}`
    || url.searchParams.size !== 1 || url.searchParams.get('t') !== rawToken
    || url.href !== value) return;
  return url.href;
}

export function htmlUrlFor(originalHtmlUrls, kind, id) {
  if (!originalHtmlUrls || typeof originalHtmlUrls !== 'object' || typeof id !== 'string' || !id) return;
  const key = `${kind}:${id}`;
  return Object.hasOwn(originalHtmlUrls, key) ? htmlUrl(originalHtmlUrls[key]) : undefined;
}

const ownProp = (record, key) => (record && Object.hasOwn(record, key) ? record[key] : undefined);

export function MaterialSource({ file, id, binding, className }) {
  const [message, setMessage] = useState('');
  const isShared = Boolean(binding?.shared);
  const zedAvailability = ownProp(binding?.originals, id);
  const revealAvailability = ownProp(binding?.originalReveals, id)
    ?? (zedAvailability === 'available' && typeof binding?.client?.revealOriginal === 'function' ? 'available' : zedAvailability);
  const isHtml = hasHtmlOriginal(file);
  const href = isHtml ? htmlUrlFor(binding?.originalHtmlUrls, 'file', id) : undefined;

  useEffect(() => {
    if (message !== 'Path copied.') return;
    const timer = setTimeout(() => setMessage(''), 1600);
    return () => clearTimeout(timer);
  }, [message]);

  const zedAvailable = !isShared && zedAvailability === 'available' && typeof binding?.client?.openOriginal === 'function';
  const revealAvailable = !isShared && revealAvailability === 'available' && typeof binding?.client?.revealOriginal === 'function';
  const zedReason = isShared || zedAvailable ? undefined : (zedAvailability || 'Open this saved document with --source-root to use Zed.');
  const revealReason = isShared || revealAvailable ? undefined : (revealAvailability || 'Open this saved document with --source-root to open the folder.');
  const browserReason = isHtml && !href ? 'Open the bound viewer with the original available under its source root.' : undefined;

  if (!file?.sourcePath && (file?.kind === 'original' || !file?.name)) return null;

  return <header className={className ? `lm-material-source ${className}` : 'lm-material-source'}>
    {file.sourcePath && <>
      <div className="lm-source-path">
        <code title={file.sourcePath}>{file.sourcePath}</code>
        <PathActionButtons
          copyValue={file.sourcePath}
          fileManagerName={binding?.fileManagerName}
          onReveal={revealAvailable ? () => binding.client.revealOriginal(id, file.sourcePath) : undefined}
          revealDisabled={!isShared && !revealAvailable}
          revealReason={revealReason}
          onOpenZed={zedAvailable ? () => binding.client.openOriginal(id, file.sourcePath) : undefined}
          zedDisabled={!isShared && !zedAvailable}
          zedReason={zedReason}
          showBrowser={isHtml}
          browserHref={href}
          browserLabel="Open full original HTML in browser"
          browserTooltip="Open in browser"
          browserReason={browserReason}
          onStatus={setMessage}
        />
      </div>
      {!isShared && !zedAvailable && !revealAvailable && !href && <small>{zedReason}</small>}
    </>}
    {file.kind !== 'original' && file.name && <div className="lm-material-packaged">Packaged file <code>{file.name}</code></div>}
    {message && <span role="status">{message}</span>}
  </header>;
}

function Material({ file, id, assetUrls, binding, canvasAttachments, onOpenCanvas, PreviewComponent = StaticCanvasPreview, hideSource = false }) {
  const source = !hideSource && <MaterialSource file={file} id={id} binding={binding} />;
  const href = hasHtmlOriginal(file) && htmlUrlFor(binding?.originalHtmlUrls, 'file', id);
  const unavailable = hasHtmlOriginal(file) && !href && ' Open the bound viewer with the original available under its source root.';
  if (file.kind === 'original') return <>
    {source}
    <p className="lm-material-notice">This document is available as a separate original.{unavailable}</p>
  </>;
  if (file.kind === 'canvas') {
    const canvas = canvasAttachments?.get?.(file.canvasId) ?? null;
    const canvasTitle = file.title || file.name;
    return <article className="lm-reading-canvas" aria-label={canvasTitle}>
      {source}
      <PreviewComponent
        canvas={canvas}
        title={canvasTitle}
        onOpenFull={onOpenCanvas ? () => onOpenCanvas(file.canvasId, file) : undefined}
      />
    </article>;
  }
  return <article aria-label={file.name}>
    {source}
    {file.kind === 'report' && <p className="lm-material-notice">Static HTML view. Interactive content and the original layout are omitted.{unavailable}</p>}
    {file.kind === 'markdown'
      ? <ReadingMarkdown file={file} assetUrls={assetUrls} />
      : <div className="lm-reading-report" tabIndex={0}>{file.content.map((node, i) => reportElement(node, i, assetUrls))}</div>}
    {file.kind === 'markdown' && <details className="lm-markdown-source"><summary>View original Markdown</summary><pre tabIndex={0}>{file.text}</pre></details>}
  </article>;
}

function SupportingMaterial({ id, title, initiallyOpen, children }) {
  const [open, setOpen] = useState(initiallyOpen);
  return <details data-material-id={id} open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{title}</summary>{open && children}
  </details>;
}

export function ReadingFiles({ reading, elementId, assetUrls, originalBinding, openMaterials = [], canvasAttachments, onOpenCanvas, PreviewComponent = StaticCanvasPreview, primarySourceHoisted = false }) {
  const ids = reading?.items[elementId];
  if (!ids?.length) return null;
  return <section className="lm-card-section lm-reading-files" aria-label="Reading materials">
    {ids.map((id, index) => {
      const file = reading.files[id];
      const material = <Material file={file} id={id} assetUrls={assetUrls} binding={originalBinding}
        canvasAttachments={canvasAttachments} onOpenCanvas={onOpenCanvas} PreviewComponent={PreviewComponent}
        hideSource={primarySourceHoisted && index === 0} />;
      const summaryTitle = file.kind === 'canvas' ? (file.title || file.sourcePath || file.name) : (file.sourcePath || file.name);
      return index === 0 ? <section key={id} aria-label="Primary document">{material}</section>
        : <SupportingMaterial key={id} id={id} title={summaryTitle} initiallyOpen={openMaterials.includes(id)}>{material}</SupportingMaterial>;
    })}
  </section>;
}
