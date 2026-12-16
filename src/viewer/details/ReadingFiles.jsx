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

function zedAccess(id, binding) {
  const availability = ownProp(binding?.originals, id);
  const enabled = !binding?.shared && availability === 'available' && typeof binding?.client?.openOriginal === 'function';
  const reason = binding?.shared || enabled ? undefined : availability === 'available'
    ? 'Zed is unavailable in this viewer.' : (availability || 'Open this saved document with --source-root to use Zed.');
  return { availability, enabled, reason };
}

export function MaterialProvenance({ file, id, binding }) {
  const reason = file.sourcePath && zedAccess(id, binding).reason;
  const packaged = file.kind !== 'original' && file.name;
  const distinctName = file.name !== (file.sourcePath || file.title || file.name);
  if (!packaged && !reason) return null;
  return <div className="lm-material-provenance">
    {packaged && <div className="lm-material-packaged">
      <span>Packaged file{distinctName && <> <code>{file.name}</code></>}</span>
    </div>}
    {reason && <small className="lm-material-unavailable">{reason}</small>}
  </div>;
}

export function MaterialActions({ file, id, binding, selectedLine }) {
  const [message, setMessage] = useState('');
  const isShared = Boolean(binding?.shared);
  const zed = zedAccess(id, binding);
  const revealAvailability = ownProp(binding?.originalReveals, id) ?? zed.availability;
  const revealAvailable = !isShared && revealAvailability === 'available' && typeof binding?.client?.revealOriginal === 'function';
  const revealReason = isShared || revealAvailable ? undefined : revealAvailability === 'available'
    ? 'Folder access is unavailable in this viewer.' : (revealAvailability || 'Open this saved document with --source-root to open the folder.');
  const isHtml = hasHtmlOriginal(file);
  const href = isHtml ? htmlUrlFor(binding?.originalHtmlUrls, 'file', id) : undefined;

  useEffect(() => {
    if (message !== 'Path copied.') return;
    const timer = setTimeout(() => setMessage(''), 1600);
    return () => clearTimeout(timer);
  }, [message]);

  function openOriginal() {
    if (selectedLine !== undefined && (file.kind === 'markdown' || isLinkedMarkdown(file))) {
      return binding.client.openOriginal(id, file.sourcePath, selectedLine);
    }
    return binding.client.openOriginal(id, file.sourcePath);
  }

  return <>
    <PathActionButtons
      className="lm-material-header-actions"
      copyValue={file.sourcePath}
      fileManagerName={binding?.fileManagerName}
      onReveal={revealAvailable ? () => binding.client.revealOriginal(id, file.sourcePath) : undefined}
      revealDisabled={!isShared && !revealAvailable}
      revealReason={revealReason}
      zedAfterCopy
      onOpenZed={zed.enabled ? openOriginal : undefined}
      zedDisabled={!isShared && !zed.enabled}
      zedReason={zed.reason}
      showBrowser={isHtml}
      browserHref={href}
      browserLabel="Open full original HTML in browser"
      browserTooltip="Open in browser"
      browserReason={isHtml && !href ? 'Open the bound viewer with the original available under its source root.' : undefined}
      onStatus={setMessage}
    />
    {message && <span className={message === 'Path copied.' ? 'lm-sr-only' : 'lm-source-action-status lm-material-header-status'} role="status">{message}</span>}
  </>;
}

function MarkdownMaterial({ file, assetUrls, linkedId, openRaw }) {
  return <article aria-label={file.name ?? file.sourcePath} data-linked-markdown={linkedId}>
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
  if (loaded.error) return <p className="lm-material-notice" role="status">{describeLinkedMarkdownError(loaded.error)}</p>;
  return <MarkdownMaterial file={{ ...file, text: loaded.text }} linkedId={id} openRaw={openRaw} />;
}

function Material({ file, id, assetUrls, binding, onOpenCanvas, onPreview, openRaw }) {
  if (isLinkedMarkdown(file)) {
    const noSourceRoot = binding?.linkedMarkdownAvailable === false;
    return <LinkedMarkdown file={file} id={id} read={noSourceRoot ? undefined : binding?.client?.readOriginalMarkdown} noSourceRoot={noSourceRoot} openRaw={openRaw} />;
  }
  const href = hasHtmlOriginal(file) && htmlUrlFor(binding?.originalHtmlUrls, 'file', id);
  const unavailable = hasHtmlOriginal(file) && !href && ' Open the bound viewer with the original available under its source root.';
  if (file.kind === 'original') return <p className="lm-material-notice">This document is available as a separate original.{unavailable}</p>;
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
    <p className="lm-material-notice">Static HTML view. Interactive content and the original layout are omitted.{unavailable}</p>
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

export function ReadingFiles({ file, id, assetUrls, binding, openLinkedMarkdown = [], onOpenCanvas, onPreview }) {
  if (!file) return null;
  return <section className="lm-card-section lm-reading-files" aria-label="Reading materials">
    <section key={id} aria-label="Primary document" data-material-id={id}>
      <Material {...{ file, id, assetUrls, binding, onOpenCanvas, onPreview }} openRaw={openLinkedMarkdown.includes(id)} />
    </section>
  </section>;
}
