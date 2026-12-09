import React, { useState } from 'react';
import { isSafeUrl } from '../../contract/index.js';
import { htmlUrlFor } from './ReadingFiles.jsx';

const SOURCE_PREVIEW_LIMIT = 4;

export function SourceLink({ href, children, externalIndicator = false }) {
  return isSafeUrl(href) ? <a href={href} target="_blank" rel="noopener noreferrer">{children}{externalIndicator && <span aria-hidden="true"> ↗</span>}</a> : <span>{children}</span>;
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

function SourceReference({ id, item, originalHtmlUrls }) {
  if (!item) return <li className="lm-source-reference" role="alert"><strong>Evidence record unavailable.</strong></li>;
  if (item.state === 'missing') return <li className="lm-source-reference"><p>{item.reason}</p>{item.note && <p>{item.note}</p>}</li>;
  const { source } = item;
  const location = `${source.path}${source.lineRange ? `:${source.lineRange.start}–${source.lineRange.end}` : ''}`;
  const story = item.note?.trim();
  const localHtmlHref = !isSafeUrl(item.url) ? htmlUrlFor(originalHtmlUrls, 'evidence', id) : undefined;
  return <li className="lm-source-reference">
    {story && <p className="lm-source-story">{story}</p>}
    {localHtmlHref
      ? <a href={localHtmlHref} target="_blank" rel="noopener noreferrer">{location}<span aria-hidden="true"> ↗</span></a>
      : <SourceLink href={item.url} externalIndicator>{location}</SourceLink>}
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

function SourceReferences({ groups, originalHtmlUrls }) {
  return <div className="lm-source-reference-groups">{groups.map(group => <section
    className="lm-source-reference-group"
    data-source-type={group.type}
    key={group.key}
  >
    <h4 className="lm-source-group-heading"><SourceGroupHeading group={group} /></h4>
    {group.revision && <details className="lm-source-details lm-source-provenance"><summary>Pinned revision</summary><code>{group.revision}</code></details>}
    <ul className="lm-evidence">{group.records.map(record => <SourceReference key={record.id} id={record.id} item={record.item} originalHtmlUrls={originalHtmlUrls} />)}</ul>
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

export function SourceEvidence({ ids, indexes, originalHtmlUrls, initiallyExpanded = false, showEmpty = true }) {
  const [expanded, setExpanded] = useState(initiallyExpanded);
  if (!ids.length) return showEmpty ? <p className="lm-muted">No source evidence was supplied.</p> : null;
  const groups = sourceGroups(ids, indexes);
  const many = ids.length > SOURCE_PREVIEW_LIMIT;
  const visibleGroups = expanded || !many ? groups : visibleSourceGroups(groups, SOURCE_PREVIEW_LIMIT);
  return <>
    <SourceReferences groups={visibleGroups} originalHtmlUrls={originalHtmlUrls} />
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
