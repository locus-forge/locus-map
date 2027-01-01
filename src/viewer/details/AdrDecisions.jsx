import React, { useCallback, useEffect, useId, useState } from 'react';
import { isLinkedMarkdown } from '../../contract/readingMaterials.js';
import { useEditor } from '../EditorPreference.jsx';
import { PathActionButtons } from '../PathActions.jsx';
import { MarkdownReader } from './MarkdownDocument.jsx';
import { LinkedMarkdown } from './ReadingFiles.jsx';
import { ReadingMarkdown } from './ReadingMarkdown.jsx';

const ownProp = (record, key) => (record && Object.hasOwn(record, key) ? record[key] : undefined);

const ADR_STATUS_LABELS = {
  proposed: 'Proposed',
  accepted: 'Accepted',
  superseded: 'Superseded',
  deprecated: 'Deprecated',
};

export function hasCoverage(value) {
  if (typeof value === 'string') return Boolean(value.trim());
  return Array.isArray(value) && value.some(entry => typeof entry === 'string' && Boolean(entry.trim()));
}

export function hasNodeGovernance(focusKind, item) {
  return focusKind === 'node'
    && Boolean(item && ((Array.isArray(item.adrs) && item.adrs.length > 0) || hasCoverage(item.coverage)));
}

function AdrRow({
  adr,
  adrFile,
  assetUrls,
  binding,
  isExpanded,
  onToggleAdr,
  ownsOutline,
  outline,
  adrPanelId,
  restore,
}) {
  const readerId = useId();
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (message !== 'Path copied.') return;
    const timer = setTimeout(() => setMessage(''), 1600);
    return () => clearTimeout(timer);
  }, [message]);

  const canReadAdr = Boolean(adrFile && (adrFile.kind === 'markdown' || isLinkedMarkdown(adrFile)));
  const displayPath = adrFile?.sourcePath || adr.sourcePath || '';
  const isShared = Boolean(binding?.shared);
  const { editor } = useEditor(binding);

  const register = outline?.register;
  const registerAdrDocument = useCallback(document => register?.(document && {
    ...document,
    documentTitle: adr.title || adrFile?.name || adr.id,
    materialPanelId: adrPanelId,
    materialId: adr.fileId,
    fragment: adr.fragment,
    restore,
  }), [register, adr.title, adr.id, adr.fileId, adr.fragment, adrFile?.name, adrPanelId, restore]);

  const currentOutline = ownsOutline && isExpanded
    && outline?.reader?.materialPanelId === adrPanelId
    && outline?.reader?.materialId === adr.fileId;
  const selectedLine = currentOutline ? outline.active?.line : undefined;
  const missingFragment = Boolean(currentOutline && adr.fragment && !outline.reader.target);

  let hasHost = false;
  let editorAvailable = false;
  let revealAvailable = false;
  let editorReason;
  let revealReason;
  let onOpenEditor;
  let onReveal;

  if (displayPath && !isShared) {
    if (adrFile && adr.fileId && adrFile.sourcePath) {
      const availability = ownProp(binding?.originals, adr.fileId);
      const revealAvailability = ownProp(binding?.originalReveals, adr.fileId) ?? availability;
      hasHost = Boolean(binding?.originals || binding?.originalReveals || binding?.client?.openOriginal);
      editorAvailable = availability === 'available' && typeof binding?.client?.openOriginal === 'function';
      revealAvailable = revealAvailability === 'available' && typeof binding?.client?.revealOriginal === 'function';
      editorReason = editorAvailable
        ? undefined
        : availability === 'available'
          ? 'The editor is unavailable in this viewer.'
          : (availability || 'Open this saved document with --source-root to use your editor.');
      revealReason = revealAvailable
        ? undefined
        : revealAvailability === 'available'
          ? 'Folder access is unavailable in this viewer.'
          : (revealAvailability || 'Open this saved document with --source-root to open the folder.');
      if (editorAvailable) {
        onOpenEditor = editorId => binding.client.openOriginal(adr.fileId, adrFile.sourcePath, selectedLine, editorId);
      }
      if (revealAvailable) {
        onReveal = () => binding.client.revealOriginal(adr.fileId, adrFile.sourcePath);
      }
    } else if (adr.sourcePath) {
      const info = ownProp(binding?.sourceFiles, adr.sourcePath)
        ?? (binding?.sourceFiles ? (binding.sourceActions ?? { editor: 'available', reveal: 'available' }) : undefined);
      hasHost = Boolean(info);
      editorAvailable = hasHost && info?.editor === 'available' && typeof binding?.client?.openSourceFile === 'function';
      revealAvailable = hasHost && info?.reveal === 'available' && typeof binding?.client?.revealSourceFile === 'function';
      editorReason = hasHost && !editorAvailable ? (info?.editor || 'Editor or file unavailable under source root.') : undefined;
      revealReason = hasHost && !revealAvailable ? (info?.reveal || 'File unavailable under source root.') : undefined;
      if (editorAvailable) {
        onOpenEditor = editorId => binding.client.openSourceFile(adr.sourcePath, editorId);
      }
      if (revealAvailable) {
        onReveal = () => binding.client.revealSourceFile(adr.sourcePath);
      }
    }
  }

  const coversItems = Array.isArray(adr.covers) ? adr.covers : null;
  const coversText = typeof adr.covers === 'string' ? adr.covers : null;

  return <li className="lm-adr-item" data-adr-id={adr.id}>
    <div className="lm-adr-header">
      <code className="lm-adr-id">{adr.id}</code>
      <strong className="lm-adr-title">{adr.title}</strong>
      <span className="lm-adr-status" data-status={adr.status}>
        {ADR_STATUS_LABELS[adr.status] ?? adr.status}
      </span>
    </div>
    {adr.supersededBy && <p className="lm-adr-lineage">
      Superseded by <code>{adr.supersededBy}</code>
    </p>}
    {adr.summary && <p className="lm-adr-summary">{adr.summary}</p>}
    {(coversText || coversItems) && <div className="lm-adr-covers">
      <span className="lm-adr-covers-label">Covers</span>
      {coversText
        ? <span className="lm-adr-covers-text">{coversText}</span>
        : <ul className="lm-adr-covers-list">
          {coversItems.map((entry, index) => <li key={index}>{entry}</li>)}
        </ul>}
    </div>}
    {(canReadAdr || displayPath) && <div className="lm-adr-actions">
      {canReadAdr && <button
        type="button"
        className="lm-adr-read-toggle"
        aria-expanded={isExpanded}
        aria-controls={isExpanded ? readerId : undefined}
        onClick={() => onToggleAdr(adr.id)}
      >
        {isExpanded ? 'Hide ADR' : 'Read ADR'}
      </button>}
      {displayPath && <div className="lm-source-path lm-adr-path-row">
        <code className="lm-adr-path" title={displayPath}>{displayPath}</code>
        <PathActionButtons
          copyValue={displayPath}
          copyLabel={`Copy path — ${displayPath}`}
          fileManagerName={binding?.fileManagerName}
          onReveal={hasHost && revealAvailable ? onReveal : undefined}
          revealDisabled={hasHost && !revealAvailable}
          revealReason={hasHost ? revealReason : undefined}
          editor={editor}
          onOpenEditor={hasHost && editorAvailable ? onOpenEditor : undefined}
          editorDisabled={hasHost && !editorAvailable}
          editorReason={hasHost ? editorReason : undefined}
          onStatus={setMessage}
        />
      </div>}
    </div>}
    {message && <span className="lm-source-action-status" role="status">{message}</span>}
    {canReadAdr && isExpanded && <div id={readerId} className="lm-adr-reader" data-adr-reader={adr.id}>
      {missingFragment && <p className="lm-material-notice" role="status">Section “{adr.fragment}” was not found in this ADR.</p>}
      <MarkdownReader.Provider value={ownsOutline ? registerAdrDocument : null}>
        {isLinkedMarkdown(adrFile)
          ? <LinkedMarkdown
            file={adrFile}
            id={adr.fileId}
            read={binding?.linkedMarkdownAvailable === false ? undefined : binding?.client?.readOriginalMarkdown}
            noSourceRoot={binding?.linkedMarkdownAvailable === false}
          />
          : <article aria-label={adr.title} data-adr-markdown={adr.id}>
            <ReadingMarkdown file={adrFile} assetUrls={assetUrls} />
          </article>}
      </MarkdownReader.Provider>
    </div>}
  </li>;
}

export function AdrDecisions({
  item,
  model,
  assetUrls,
  binding,
  decisionsHidden,
  onToggleDecisions,
  expandedAdrId,
  onToggleAdr,
  ownsOutline,
  outline,
  adrPanelId,
  restore,
}) {
  const bodyId = useId();
  const adrs = Array.isArray(item?.adrs) ? item.adrs : [];
  const showCoverage = hasCoverage(item?.coverage);
  if (!adrs.length && !showCoverage) return null;

  const heading = adrs.length > 0 ? `Decisions · ${adrs.length}` : 'Architectural coverage';
  return <section
    className="lm-card-section lm-decisions-section"
    data-card-section="decisions"
    data-collapsed={decisionsHidden ? 'true' : undefined}
    aria-label="Architecture decisions"
  >
    <button
      type="button"
      className="lm-decisions-toggle"
      aria-expanded={!decisionsHidden}
      aria-controls={decisionsHidden ? undefined : bodyId}
      onClick={onToggleDecisions}
    >
      <span className="lm-decisions-caret" aria-hidden="true">{decisionsHidden ? '▸' : '▾'}</span>
      <strong>{heading}</strong>
    </button>
    {!decisionsHidden && <div id={bodyId} className="lm-decisions-body">
      {showCoverage && <div className="lm-adr-coverage" data-adr-coverage="">
        <span className="lm-adr-section-label">Architectural coverage</span>
        {typeof item.coverage === 'string'
          ? <p className="lm-adr-coverage-text">{item.coverage}</p>
          : <ul className="lm-adr-coverage-list">
            {item.coverage.map((entry, index) => <li key={index}>{entry}</li>)}
          </ul>}
      </div>}
      {adrs.length > 0 && <ul className="lm-adr-list">
        {adrs.map(adr => (
          <AdrRow
            key={adr.id}
            adr={adr}
            adrFile={adr.fileId ? ownProp(model.reading?.files, adr.fileId) : undefined}
            assetUrls={assetUrls}
            binding={binding}
            isExpanded={expandedAdrId === adr.id}
            onToggleAdr={onToggleAdr}
            ownsOutline={ownsOutline}
            outline={outline}
            adrPanelId={adrPanelId}
            restore={restore}
          />
        ))}
      </ul>}
    </div>}
  </section>;
}
