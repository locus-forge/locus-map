import React, { useEffect, useState } from 'react';
import { hasHtmlOriginal, isLinkedMarkdown, reportTags } from '../../contract/readingMaterials.js';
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

export function MaterialSource({ file, id, binding, className, moreMaterialsCount = 0, onJumpToMoreMaterials, language = 'en' }) {
  const [message, setMessage] = useState('');
  const isShared = Boolean(binding?.shared);
  const ru = language === 'ru';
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
  const jumpButton = moreMaterialsCount > 0 && typeof onJumpToMoreMaterials === 'function'
    ? <button
      type="button"
      className="lm-more-materials-jump"
      title={ru ? `Перейти к дополнительным материалам (${moreMaterialsCount})` : `Jump to additional materials (${moreMaterialsCount})`}
      aria-label={ru ? `Перейти к дополнительным материалам (${moreMaterialsCount})` : `Jump to additional materials (${moreMaterialsCount})`}
      onClick={onJumpToMoreMaterials}
    >{ru ? `+${moreMaterialsCount} ещё ↓` : `+${moreMaterialsCount} more ↓`}</button>
    : null;

  if (!file?.sourcePath && (file?.kind === 'original' || !file?.name) && !jumpButton) return null;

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
        {jumpButton}
      </div>
      {!isShared && !zedAvailable && !revealAvailable && !href && <small>{zedReason}</small>}
    </>}
    {file.kind !== 'original' && file.name && <div className="lm-material-packaged">
      <span>Packaged file <code>{file.name}</code></span>
      {!file.sourcePath && jumpButton}
    </div>}
    {!file.sourcePath && (file.kind === 'original' || !file.name) && jumpButton}
    {message && <span role="status">{message}</span>}
  </header>;
}

function MarkdownMaterial({ file, assetUrls, source, linkedId, openRaw }) {
  return <article aria-label={file.name ?? file.sourcePath} data-linked-markdown={linkedId}>
    {source}
    <ReadingMarkdown file={file} assetUrls={assetUrls} />
    <details className="lm-markdown-source" open={openRaw || undefined}><summary>View original Markdown</summary><pre tabIndex={0}>{file.text}</pre></details>
  </article>;
}

function LinkedMarkdown({ file, id, read, noSourceRoot = false, openRaw }) {
  const { sourcePath } = file;
  const [loaded, setLoaded] = useState(null);
  useEffect(() => {
    if (!read) return;
    const request = new AbortController();
    const publish = result => {
      if (!request.signal.aborted) setLoaded({ read, id, sourcePath, ...result });
    };
    read(id, sourcePath, request.signal).then(text => publish({ text }), error => publish({ error }));
    return () => request.abort();
  }, [read, id, sourcePath]);

  if (!read) {
    return <p className="lm-material-notice">
      {noSourceRoot
        ? 'Configure source_root for this library (or start with --source-root) to read linked Markdown.'
        : 'Open this map from its local workspace to read the linked Markdown.'}
    </p>;
  }
  if (!loaded || loaded.read !== read || loaded.id !== id || loaded.sourcePath !== sourcePath) {
    return <p className="lm-material-notice" role="status" data-markdown-pending="">Loading linked Markdown…</p>;
  }
  if (loaded.error) return <p className="lm-material-notice" role="status">{loaded.error.message || 'Could not read the original Markdown.'}</p>;
  return <MarkdownMaterial file={{ ...file, text: loaded.text }} linkedId={id} openRaw={openRaw} />;
}

function Material({ file, id, assetUrls, binding, canvasAttachments, onOpenCanvas, PreviewComponent = StaticCanvasPreview, hideSource = false, openRaw }) {
  const source = !hideSource && <MaterialSource file={file} id={id} binding={binding} />;
  if (isLinkedMarkdown(file)) {
    const noSourceRoot = binding?.linkedMarkdownAvailable === false;
    return <>
      {source}
      <LinkedMarkdown file={file} id={id} read={noSourceRoot ? undefined : binding?.client?.readOriginalMarkdown} noSourceRoot={noSourceRoot} openRaw={openRaw} />
    </>;
  }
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
  if (file.kind === 'markdown') return <MarkdownMaterial file={file} assetUrls={assetUrls} source={source} />;
  return <article aria-label={file.name}>
    {source}
    <p className="lm-material-notice">Static HTML view. Interactive content and the original layout are omitted.{unavailable}</p>
    <div className="lm-reading-report" tabIndex={0}>{file.content.map((node, i) => reportElement(node, i, assetUrls))}</div>
  </article>;
}

function SupportingMaterial({ material, title, initiallyOpen, openRaw }) {
  const [state, setState] = useState({ open: initiallyOpen, openRaw: initiallyOpen && openRaw });
  return <details className="lm-supporting-material" data-material-id={material.id} open={state.open} onToggle={event => {
    const open = event.currentTarget.open;
    setState(previous => open === previous.open ? previous : { open, openRaw: false });
  }}>
    <summary>{title}</summary>
    {state.open && <div className="lm-supporting-material-body"><Material {...material} openRaw={state.openRaw} /></div>}
  </details>;
}

export function ReadingFiles({ reading, elementId, assetUrls, originalBinding, openMaterials = [], openLinkedMarkdown = [], canvasAttachments, onOpenCanvas, PreviewComponent = StaticCanvasPreview, primarySourceHoisted = false, language = 'en', supportingRef }) {
  const ids = ownProp(reading?.items, elementId);
  if (!ids?.length) return null;
  const ru = language === 'ru';
  const [primaryId, ...supportingIds] = ids;
  const primaryFile = ownProp(reading?.files, primaryId);
  const primaryMaterial = {
    file: primaryFile, id: primaryId, assetUrls, binding: originalBinding, canvasAttachments, onOpenCanvas,
    PreviewComponent, hideSource: primarySourceHoisted,
  };
  return <section className="lm-card-section lm-reading-files" aria-label="Reading materials">
    <section key={primaryId} aria-label="Primary document">
      <Material {...primaryMaterial} openRaw={openLinkedMarkdown.includes(primaryId)} />
    </section>
    {supportingIds.length > 0 && <section ref={supportingRef} className="lm-supporting-materials" aria-label={ru ? 'Дополнительные материалы' : 'Additional materials'}>
      <h3 className="lm-supporting-materials-heading">
        {ru ? `Дополнительные материалы · ${supportingIds.length}` : `Additional materials · ${supportingIds.length}`}
      </h3>
      <div className="lm-supporting-materials-list">
        {supportingIds.map(id => {
          const file = ownProp(reading?.files, id);
          const material = {
            file, id, assetUrls, binding: originalBinding, canvasAttachments, onOpenCanvas,
            PreviewComponent, hideSource: false,
          };
          const openRaw = openLinkedMarkdown.includes(id);
          const summaryTitle = file.kind === 'canvas' ? (file.title || file.sourcePath || file.name) : (file.sourcePath || file.name);
          return <SupportingMaterial key={id} material={material} title={summaryTitle} initiallyOpen={openMaterials.includes(id)} openRaw={openRaw} />;
        })}
      </div>
    </section>}
  </section>;
}
