import { useEditor } from '../EditorPreference.jsx';
import React, { useEffect, useState } from 'react';
import { hasHtmlOriginal, isLinkedMarkdown, reportTags } from '../../contract/readingMaterials.js';
import { PathActionButtons } from '../PathActions.jsx';
import { describeLinkedMarkdownError } from '../fileError.js';
import { ReadingMarkdown } from './ReadingMarkdown.jsx';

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

const RAW_HTML_URL = /^\/html\/([a-z0-9][a-z0-9_-]*)\/([^\s?#\\]+)\?t=([A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43})$/u;
const RAW_HTML_FRAME_URL = /^\/html-frame\/([a-z0-9][a-z0-9_-]*)\/([^\s?#\\]+)\?t=([A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43})$/u;

function validateHtmlRouteUrl(value, prefix) {
  if (typeof value !== 'string') return;
  const pattern = prefix === '/html-frame' ? RAW_HTML_FRAME_URL : RAW_HTML_URL;
  const match = pattern.exec(value);
  if (!match) return;
  const [, slug, relPath, rawToken] = match;
  const rawPath = `${prefix}/${slug}/${relPath}`;
  const rawQuery = `t=${rawToken}`;
  if (/%(?:2f|5c|2e|25)/i.test(rawPath) || rawPath.includes('//')) return;
  const segments = relPath.split('/');
  if (segments.some(segment => {
    if (!segment || segment === '.' || segment === '..') return true;
    let decoded;
    try { decoded = decodeURIComponent(segment); } catch { return true; }
    return !decoded || decoded === '.' || decoded === '..'
      || /[\u0000-\u001f\u007f/\\]/u.test(decoded)
      || encodeURIComponent(decoded) !== segment;
  })) return;
  let url;
  try { url = new URL(value, 'http://127.0.0.1'); } catch { return; }
  if (url.origin !== 'http://127.0.0.1' || url.username || url.password || url.hash
    || url.pathname !== rawPath || url.search !== `?${rawQuery}`
    || url.searchParams.size !== 1 || url.searchParams.get('t') !== rawToken
    || url.pathname + url.search !== value) return;
  return value;
}

// A bound viewer advertises canonical same-origin /html/<slug>/<path>?t=... standalone tab URLs
// and /html-frame/<slug>/<path>?t=... iframe-only payload URLs.
export function htmlUrl(value) {
  return validateHtmlRouteUrl(value, '/html');
}

export function htmlFrameUrl(value) {
  return validateHtmlRouteUrl(value, '/html-frame');
}

export function htmlUrlFor(originalHtmlUrls, kind, id) {
  if (!originalHtmlUrls || typeof originalHtmlUrls !== 'object' || typeof id !== 'string' || !id) return;
  const key = `${kind}:${id}`;
  return Object.hasOwn(originalHtmlUrls, key) ? htmlUrl(originalHtmlUrls[key]) : undefined;
}

export function htmlFrameUrlFor(originalHtmlFrameUrls, kind, id) {
  if (!originalHtmlFrameUrls || typeof originalHtmlFrameUrls !== 'object' || typeof id !== 'string' || !id) return;
  const key = `${kind}:${id}`;
  return Object.hasOwn(originalHtmlFrameUrls, key) ? htmlFrameUrl(originalHtmlFrameUrls[key]) : undefined;
}

export function htmlMetaFor(originalHtmlMeta, kind, id) {
  if (!originalHtmlMeta || typeof originalHtmlMeta !== 'object' || typeof id !== 'string' || !id) return;
  const key = `${kind}:${id}`;
  if (!Object.hasOwn(originalHtmlMeta, key)) return;
  const entry = originalHtmlMeta[key];
  if (!entry || typeof entry !== 'object') return;
  const size = typeof entry.size === 'number' && Number.isFinite(entry.size) && entry.size >= 0 ? entry.size : undefined;
  const reason = typeof entry.reason === 'string' && entry.reason.trim() ? entry.reason.trim() : undefined;
  if (size === undefined && reason === undefined) return;
  return { ...(size !== undefined && { size }), ...(reason !== undefined && { reason }) };
}

export function formatByteSize(bytes) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) {
    const kb = bytes / 1024;
    return `${kb < 10 ? kb.toFixed(1).replace(/\.0$/u, '') : Math.round(kb)} KB`;
  }
  const mb = bytes / (1024 * 1024);
  return `${mb < 100 ? mb.toFixed(1).replace(/\.0$/u, '') : Math.round(mb)} MB`;
}

const ownProp = (record, key) => (record && Object.hasOwn(record, key) ? record[key] : undefined);

function editorAccess(id, binding) {
  const availability = ownProp(binding?.originals, id);
  const enabled = !binding?.shared && availability === 'available' && typeof binding?.client?.openOriginal === 'function';
  const reason = binding?.shared || enabled ? undefined : availability === 'available'
    ? 'The editor is unavailable in this viewer.' : (availability || 'Open this saved document with --source-root to use your editor.');
  return { availability, enabled, reason };
}

export function MaterialProvenance({ file, id, binding }) {
  const reason = file.sourcePath && editorAccess(id, binding).reason;
  const packaged = file.kind !== 'original' && file.name;
  const sameOriginPath = binding?.colocatedMaterialIds?.includes(id) ?? file.sourcePath === file.name;
  const showPackaged = packaged && !sameOriginPath;
  const distinctName = file.name !== (file.sourcePath || file.title || file.name);
  if (!showPackaged && !reason) return null;
  return <div className="lm-material-provenance">
    {showPackaged && <div className="lm-material-packaged">
      <span>Packaged file{distinctName && <> <code>{file.name}</code></>}</span>
    </div>}
    {reason && <small className="lm-material-unavailable">{reason}</small>}
  </div>;
}

export function MaterialActions({ file, id, binding, selectedLine }) {
  const [message, setMessage] = useState('');
  const isShared = Boolean(binding?.shared);
  const { editor } = useEditor(binding);
  const access = editorAccess(id, binding);
  const revealAvailability = ownProp(binding?.originalReveals, id) ?? access.availability;
  const revealAvailable = !isShared && revealAvailability === 'available' && typeof binding?.client?.revealOriginal === 'function';
  const revealReason = isShared || revealAvailable ? undefined : revealAvailability === 'available'
    ? 'Folder access is unavailable in this viewer.' : (revealAvailability || 'Open this saved document with --source-root to open the folder.');
  const isHtml = hasHtmlOriginal(file);
  const href = isHtml ? htmlUrlFor(binding?.originalHtmlUrls, 'file', id) : undefined;
  const meta = isHtml ? htmlMetaFor(binding?.originalHtmlMeta, 'file', id) : undefined;

  useEffect(() => {
    if (message !== 'Path copied.') return;
    const timer = setTimeout(() => setMessage(''), 1600);
    return () => clearTimeout(timer);
  }, [message]);

  function openOriginal(editorId) {
    const line = file.kind === 'markdown' || isLinkedMarkdown(file) ? selectedLine : undefined;
    return binding.client.openOriginal(id, file.sourcePath, line, editorId);
  }

  return <>
    <PathActionButtons
      className="lm-material-header-actions"
      copyValue={file.sourcePath}
      fileManagerName={binding?.fileManagerName}
      onReveal={revealAvailable ? () => binding.client.revealOriginal(id, file.sourcePath) : undefined}
      revealDisabled={!isShared && !revealAvailable}
      revealReason={revealReason}
      editor={editor}
      editorAfterCopy
      onOpenEditor={access.enabled ? openOriginal : undefined}
      editorDisabled={!isShared && !access.enabled}
      editorReason={access.reason}
      showBrowser={isHtml}
      browserHref={href}
      browserLabel="Open full original HTML in browser"
      browserTooltip="Open in browser"
      browserReason={isHtml && !href ? (meta?.reason || 'Open the bound viewer with the original available under its source root.') : undefined}
      onStatus={setMessage}
    />
    {message && <span className={message === 'Path copied.' ? 'lm-sr-only' : 'lm-source-action-status lm-material-header-status'} role="status">{message}</span>}
  </>;
}

function MarkdownMaterial({ file, assetUrls, linkedId }) {
  return <article aria-label={file.name ?? file.sourcePath} data-linked-markdown={linkedId}>
    <ReadingMarkdown file={file} assetUrls={assetUrls} />
  </article>;
}

export function LinkedMarkdown({ file, id, read, noSourceRoot = false, onStatus }) {
  const { sourcePath } = file;
  const [loaded, setLoaded] = useState(null);
  useEffect(() => {
    if (!read) return;
    const request = new AbortController();
    const publish = result => {
      if (!request.signal.aborted) {
        setLoaded({ read, id, sourcePath, ...result });
        onStatus?.(id, result.error ? 'error' : 'loaded');
      }
    };
    read(id, sourcePath, request.signal).then(text => publish({ text }), error => publish({ error }));
    return () => request.abort();
  }, [read, id, sourcePath, onStatus]);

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
  if (loaded.error) return <p className="lm-material-notice" role="status">{describeLinkedMarkdownError(loaded.error)}</p>;
  return <MarkdownMaterial file={{ ...file, text: loaded.text }} linkedId={id} />;
}

function Material({ file, id, assetUrls, binding, onOpenCanvas, onPreview, onPreviewHtml, onLinkedMarkdownStatus }) {
  if (isLinkedMarkdown(file)) {
    const noSourceRoot = binding?.linkedMarkdownAvailable === false;
    return <LinkedMarkdown file={file} id={id} read={noSourceRoot ? undefined : binding?.client?.readOriginalMarkdown} noSourceRoot={noSourceRoot} onStatus={onLinkedMarkdownStatus} />;
  }
  const isHtml = hasHtmlOriginal(file);
  const href = isHtml ? htmlUrlFor(binding?.originalHtmlUrls, 'file', id) : undefined;
  const frameHref = isHtml ? htmlFrameUrlFor(binding?.originalHtmlFrameUrls, 'file', id) : undefined;
  const meta = isHtml ? htmlMetaFor(binding?.originalHtmlMeta, 'file', id) : undefined;
  const unavailableReason = isHtml && !href
    ? (meta?.reason || 'Open the bound viewer with the original available under its source root.')
    : undefined;
  const previewLabel = Number.isFinite(meta?.size) ? `Preview HTML · ${formatByteSize(meta.size)}` : 'Preview HTML';
  const htmlActions = isHtml && (href || frameHref) && <div className="lm-reading-html-actions">
    {frameHref && <button
      type="button"
      className="lm-preview-action"
      data-html-preview-action=""
      onClick={event => onPreviewHtml?.(file, frameHref, href, event.currentTarget)}
    >
      {previewLabel}
    </button>}
    {href && <a
      className="lm-html-open-browser"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
    >
      Open in browser ↗
    </a>}
  </div>;
  if (file.kind === 'original') {
    return <>
      <p className="lm-material-notice">
        This document is available as a separate original.{unavailableReason ? ` ${unavailableReason}` : ''}
      </p>
      {htmlActions}
    </>;
  }
  if (file.kind === 'canvas') {
    const canvasTitle = file.title || file.name;
    return <article className="lm-reading-canvas" aria-label={canvasTitle}>
      {onPreview && <button type="button" className="lm-preview-action"
        onClick={event => onPreview(file, event.currentTarget)}>Preview diagram</button>}
      {onOpenCanvas && <button type="button" className="lm-canvas-open-full"
        aria-label={`Open full canvas: ${canvasTitle}`} onClick={() => onOpenCanvas(file.canvasId, file)}>Open full canvas ↗</button>}
    </article>;
  }
  if (file.kind === 'markdown') return <MarkdownMaterial file={file} assetUrls={assetUrls} />;
  return <article aria-label={file.name}>
    <p className="lm-material-notice">
      Static HTML view. Interactive content and the original layout are omitted.{unavailableReason ? ` ${unavailableReason}` : ''}
    </p>
    {htmlActions}
    <div className="lm-reading-report" tabIndex={0}>{file.content.map((node, i) => reportElement(node, i, assetUrls))}</div>
  </article>;
}

export function materialTabLabels(ids, files) {
  const entries = ids.map(id => {
    const file = ownProp(files, id);
    const full = file?.kind === 'canvas'
      ? (file.title || file.sourcePath || file.name || id)
      : (file?.sourcePath || file?.name || id);
    const isPath = typeof full === 'string' && full.includes('/') && file?.kind !== 'canvas';
    const parts = isPath ? full.split('/').filter(Boolean) : [String(full)];
    return { id, full: String(full), parts, depth: 1 };
  });
  const labelOf = entry => entry.parts.slice(-entry.depth).join('/');
  for (let pass = 0; pass < 8; pass++) {
    const counts = new Map();
    for (const entry of entries) {
      const text = labelOf(entry);
      counts.set(text, (counts.get(text) ?? 0) + 1);
    }
    let changed = false;
    for (const entry of entries) {
      if ((counts.get(labelOf(entry)) ?? 0) > 1 && entry.depth < entry.parts.length) {
        entry.depth++;
        changed = true;
      }
    }
    if (!changed) break;
  }
  return entries.map(entry => ({ id: entry.id, label: labelOf(entry), title: entry.full }));
}

export function ReadingFiles({ file, id, assetUrls, binding, onOpenCanvas, onPreview, onPreviewHtml, onLinkedMarkdownStatus }) {
  if (!file) return null;
  return <section className="lm-card-section lm-reading-files" aria-label="Reading materials">
    <section key={id} aria-label="Primary document" data-material-id={id}>
      <Material {...{ file, id, assetUrls, binding, onOpenCanvas, onPreview, onPreviewHtml, onLinkedMarkdownStatus }} />
    </section>
  </section>;
}
