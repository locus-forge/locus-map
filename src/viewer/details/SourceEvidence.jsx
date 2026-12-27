import { useEditor } from '../EditorPreference.jsx';
import React, { useEffect, useState } from 'react';
import { citationFilePath, isSafeUrl } from '../../contract/index.js';
import { ActionIcon, PathActionButtons } from '../PathActions.jsx';
import { htmlMetaFor, htmlUrlFor } from './ReadingFiles.jsx';

const SOURCE_PREVIEW_LIMIT = 4;
const isHtmlPath = value => typeof value === 'string' && /\.html?$/iu.test(value);
const ownProp = (record, key) => (record && Object.hasOwn(record, key) ? record[key] : undefined);

export function SourceLink({ href, children, externalIndicator = false, showCopy = false }) {
  const [status, setStatus] = useState('');
  useEffect(() => {
    if (status !== 'Path copied.') return;
    const timer = setTimeout(() => setStatus(''), 1600);
    return () => clearTimeout(timer);
  }, [status]);

  if (!isSafeUrl(href)) return <span>{children}</span>;
  const labelText = typeof children === 'string' && children.trim() ? children.trim() : href;
  return <span className="lm-link-with-actions">
    <a className="lm-link-label" href={href} target="_blank" rel="noopener noreferrer">
      <span>{children}</span>
      <ActionIcon name="browser" />
    </a>
    {showCopy && <PathActionButtons
      className="lm-link-actions"
      copyValue={href}
      copyLabel={`Copy link — ${labelText}`}
      onStatus={setStatus}
    />}
    {status && status !== 'Path copied.' && <span className="lm-source-action-status" role="status">{status} <code>{href}</code></span>}
  </span>;
}

// Presentation groups retain the original records. Repository identity includes
// the exact revision; document snapshots never acquire a repository identity.
function sourceGroups(ids, indexes) {
  const groups = new Map();
  for (const id of ids) {
    const item = indexes.evidenceById.get(id), source = item?.state === 'available' ? item.source : null;
    const key = source?.type === 'repository' ? JSON.stringify([source.type, source.repository, source.revision]) : source?.type || 'missing';
    if (!groups.has(key)) groups.set(key, { key, type: source?.type || 'missing', repository: source?.repository, revision: source?.revision, records: [] });
    groups.get(key).records.push({ id, item });
  }
  return [...groups.values()];
}

function SourceReference({ id, item, originalBinding }) {
  const { editor } = useEditor(originalBinding);
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (message !== 'Path copied.') return;
    const timer = setTimeout(() => setMessage(''), 1600);
    return () => clearTimeout(timer);
  }, [message]);

  if (!item) return <li className="lm-source-reference" role="alert"><strong>Evidence record unavailable.</strong></li>;
  if (item.state === 'missing') return <li className="lm-source-reference"><p>{item.reason}</p>{item.note && <p>{item.note}</p>}</li>;
  const { source } = item;
  const location = `${source.path}${source.lineRange ? `:${source.lineRange.start}–${source.lineRange.end}` : ''}`;
  const story = item.note?.trim();
  const isShared = Boolean(originalBinding?.shared);
  const filePath = citationFilePath(source.path);
  const sourceInfo = filePath
    ? (ownProp(originalBinding?.sourceFiles, filePath)
      ?? (!isShared && originalBinding?.sourceFiles
        ? (originalBinding.sourceActions ?? { editor: 'available', reveal: 'available' })
        : undefined))
    : undefined;
  const hasSourceActions = !isShared && Boolean(filePath && sourceInfo);
  const editorAvailable = hasSourceActions && sourceInfo?.editor === 'available' && typeof originalBinding?.client?.openSourceFile === 'function';
  const revealAvailable = hasSourceActions && sourceInfo?.reveal === 'available' && typeof originalBinding?.client?.revealSourceFile === 'function';
  const externalHref = isSafeUrl(item.url) ? item.url : undefined;
  const isHtml = Boolean(!externalHref && filePath && isHtmlPath(filePath));
  const reportHref = isHtml ? htmlUrlFor(originalBinding?.originalHtmlUrls, 'evidence', id) : undefined;
  const htmlMeta = isHtml ? htmlMetaFor(originalBinding?.originalHtmlMeta, 'evidence', id) : undefined;
  const browserHref = externalHref || reportHref;
  const showBrowser = Boolean(browserHref || (hasSourceActions && filePath && isHtmlPath(filePath)));

  return <li className="lm-source-reference">
    {story && <p className="lm-source-story">{story}</p>}
    <div className="lm-source-path">
      <span>{location}</span>
      <PathActionButtons
        copyValue={source.path}
        copyLabel={`Copy path — ${source.path}`}
        fileManagerName={originalBinding?.fileManagerName}
        onReveal={hasSourceActions && revealAvailable ? () => originalBinding.client.revealSourceFile(filePath) : undefined}
        revealDisabled={hasSourceActions && !revealAvailable}
        revealReason={hasSourceActions && !revealAvailable ? (sourceInfo?.reveal || 'File unavailable under source root.') : undefined}
        editor={editor}
        onOpenEditor={hasSourceActions && editorAvailable ? id => originalBinding.client.openSourceFile(filePath, id) : undefined}
        editorDisabled={hasSourceActions && !editorAvailable}
        editorReason={hasSourceActions && !editorAvailable ? (sourceInfo?.editor || 'Editor or file unavailable under source root.') : undefined}
        showBrowser={showBrowser}
        browserHref={browserHref}
        browserLabel={`Open ${location} in browser`}
        browserTooltip="Open in browser"
        browserReason={showBrowser && !browserHref ? (htmlMeta?.reason || 'Original HTML unavailable under source root.') : undefined}
        onStatus={setMessage}
      />
    </div>
    {message && <span className="lm-source-action-status" role="status">{message}</span>}
    <SourceObservation freshness={item.freshness} />
  </li>;
}

function compactRepositoryName(repository) {
  const tail = repository?.replace(/\/+$/u, '').split('/').pop()?.replace(/\.git$/u, '');
  return tail || repository || 'Repository';
}

function SourceGroupHeading({ group }) {
  if (group.type === 'repository') return <><SourceLink href={group.repository}>{compactRepositoryName(group.repository)}</SourceLink>{group.revision && <> @ <code title={group.revision}>{group.revision.slice(0, 7)}</code></>}</>;
  if (group.type === 'document') return 'Document snapshots';
  return 'Unavailable evidence';
}

function SourceReferences({ groups, originalBinding }) {
  return <div className="lm-source-reference-groups">{groups.map(group => <section
    className="lm-source-reference-group"
    data-source-type={group.type}
    key={group.key}
  >
    <h4 className="lm-source-group-heading"><SourceGroupHeading group={group} /></h4>
    {group.revision && <details className="lm-source-details lm-source-provenance"><summary>Pinned revision</summary><code>{group.revision}</code></details>}
    <ul className="lm-evidence">{group.records.map(record => <SourceReference key={record.id} id={record.id} item={record.item} originalBinding={originalBinding} />)}</ul>
  </section>)}</div>;
}

function visibleSourceGroups(groups, limit) {
  let remaining = limit;
  return groups.flatMap(group => {
    if (remaining <= 0) return [];
    const records = group.records.slice(0, remaining);
    remaining -= records.length;
    return records.length ? [{ ...group, records }] : [];
  });
}

function SourceObservation({ freshness }) {
  const label = freshnessLabel(freshness.status);
  if (!freshness.reason && !freshness.checkedRevision) return <p className="lm-source-observation-label">{label}</p>;
  return <details className="lm-source-observation"><summary>{label}</summary>
    {freshness.reason && <p>{freshness.reason}</p>}
    {freshness.checkedRevision && <p>Compared with <code>{freshness.checkedRevision}</code></p>}
  </details>;
}

export function SourceEvidence({ ids, indexes, originalBinding, initiallyExpanded = false, showEmpty = true }) {
  const [expanded, setExpanded] = useState(initiallyExpanded);
  if (!ids.length) return showEmpty ? <p className="lm-muted">No source evidence was supplied.</p> : null;
  const groups = sourceGroups(ids, indexes);
  const many = ids.length > SOURCE_PREVIEW_LIMIT;
  const visibleGroups = expanded || !many ? groups : visibleSourceGroups(groups, SOURCE_PREVIEW_LIMIT);
  return <>
    <SourceReferences groups={visibleGroups} originalBinding={originalBinding} />
    {many && <button type="button" className="lm-source-toggle" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>{expanded ? `Show first ${SOURCE_PREVIEW_LIMIT} sources` : `Show all ${ids.length} sources`}</button>}
    <EvidenceSummary ids={ids} indexes={indexes} />

  </>;
}

const freshnessLabel = status => ({ unchanged: 'File unchanged in recorded comparison', changed: 'Source changed', unavailable: 'Comparison unavailable', unknown: 'Freshness not established' }[status] || 'Freshness not established');

function EvidenceSummary({ ids, indexes }) {
  const counts = { missing: 0, changed: 0, unavailable: 0, unknown: 0, unchanged: 0 };
  for (const id of ids) {
    const evidence = indexes.evidenceById.get(id);
    if (!evidence || evidence.state === 'missing') counts.missing += 1;
    else counts[evidence.freshness.status] += 1;
  }
  const notices = [counts.missing && `Unavailable sources: ${counts.missing}`, counts.changed && `Changed sources: ${counts.changed}`, counts.unavailable && `Unavailable comparisons: ${counts.unavailable}`, counts.unknown && `Freshness not established for ${counts.unknown} sources`].filter(Boolean);
  const summary = notices.length ? notices.join(' · ') : !ids.length ? 'No source evidence supplied' : 'Recorded source bytes were unchanged; this does not prove the claim.';
  return <p className={counts.missing || counts.changed || counts.unavailable || counts.unknown || !ids.length ? 'lm-source-warning' : 'lm-source-summary'}>{summary}</p>;
}
