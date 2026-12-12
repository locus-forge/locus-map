import { diagramLanguage } from '../adapter/cards/labels.js';
import { citationFilePath } from '../contract/index.js';
import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { SourceEvidence, SourceLink } from './details/SourceEvidence.jsx';
import { htmlUrlFor, MaterialSource, materialTabLabels, ReadingFiles, StaticCanvasPreview } from './details/ReadingFiles.jsx';
import { PathActionButtons } from './PathActions.jsx';
import { TaskDocument, useTaskDocument } from './details/TaskDocument.jsx';
import { MeaningFirst, NodeNoteBody } from './details/MeaningFirst.jsx';
import { PhraseAndCondition, relationshipParts } from './details/PhraseAndCondition.jsx';
import { InspectorReadingSettings, useInspectorReadingSettings } from './details/InspectorReadingSettings.jsx';
import { RelationshipBody } from './details/RelationshipBody.jsx';
import { MarkdownReader } from './details/MarkdownDocument.jsx';
import { useMarkdownOutline } from './details/MarkdownOutline.jsx';
import './details/details.css';
import { useInspectorPosition } from './useInspectorPosition.js';

const textField = value => typeof value === 'string' ? value.trim() : '';
function inspectorTitle(focus, item, indexes, taskPreview, taskDocument) {
  const relation = focus.kind === 'edge' ? relationshipParts(item, indexes) : null;
  return relation
    ? textField(item.label) || `${relation.source} → ${relation.target}`
    : taskDocument?.record?.title ?? taskPreview?.title ?? item.label;
}
const isHtmlPath = value => typeof value === 'string' && /\.html?$/iu.test(value);
const ownProp = (record, key) => (record && Object.hasOwn(record, key) ? record[key] : undefined);

function CitedSourceRow({ source, binding }) {
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (message !== 'Path copied.') return;
    const timer = setTimeout(() => setMessage(''), 1600);
    return () => clearTimeout(timer);
  }, [message]);

  const isShared = Boolean(binding?.shared);
  const filePath = citationFilePath(source);
  const info = filePath
    ? (ownProp(binding?.sourceFiles, filePath)
      ?? (!isShared && binding?.sourceFiles ? (binding.sourceActions ?? { zed: 'available', reveal: 'available' }) : undefined))
    : undefined;
  const hasHost = !isShared && Boolean(filePath && info);
  const zedAvailable = hasHost && info?.zed === 'available' && typeof binding?.client?.openSourceFile === 'function';
  const revealAvailable = hasHost && info?.reveal === 'available' && typeof binding?.client?.revealSourceFile === 'function';
  const isHtml = Boolean(filePath && isHtmlPath(filePath));
  const reportHref = isHtml ? htmlUrlFor(binding?.originalHtmlUrls, 'source', filePath) : undefined;
  const showBrowser = Boolean(reportHref || (!isShared && isHtml));

  return <li>
    <div className="lm-source-path">
      <code title={source}>{source}</code>
      <PathActionButtons
        copyValue={source}
        copyLabel={`Copy path — ${source}`}
        fileManagerName={binding?.fileManagerName}
        onReveal={hasHost && revealAvailable ? () => binding.client.revealSourceFile(filePath) : undefined}
        revealDisabled={hasHost && !revealAvailable}
        revealReason={hasHost && !revealAvailable ? (info?.reveal || 'File unavailable under source root.') : undefined}
        onOpenZed={hasHost && zedAvailable ? () => binding.client.openSourceFile(filePath) : undefined}
        zedDisabled={hasHost && !zedAvailable}
        zedReason={hasHost && !zedAvailable ? (info?.zed || 'Zed or file unavailable under source root.') : undefined}
        showBrowser={showBrowser}
        browserHref={reportHref}
        browserLabel={`Open ${source} in browser`}
        browserTooltip="Open in browser"
        browserReason={showBrowser && !reportHref ? 'Original HTML unavailable under source root.' : undefined}
        onStatus={setMessage}
      />
    </div>
    {message && <span className="lm-source-action-status" role="status">{message}</span>}
  </li>;
}

function CitedSources({ sources, binding }) {
  if (!Array.isArray(sources) || sources.length === 0) return null;
  return <div className="lm-cited-sources">
    <p className="lm-citation-state"><strong>Cited, not verified</strong> · {sources.length}</p>
    <ul>{sources.map(source => <CitedSourceRow key={source} source={source} binding={binding} />)}</ul>
  </div>;
}
const NOTES_HIDDEN_KEY = 'locus-map.inspector.notesHidden';

function readNotesHidden() {
  try {
    return globalThis.localStorage?.getItem(NOTES_HIDDEN_KEY) === '1';
  } catch {
    return false;
  }
}

function writeNotesHidden(hidden) {
  try {
    if (hidden) globalThis.localStorage?.setItem(NOTES_HIDDEN_KEY, '1');
    else globalThis.localStorage?.removeItem(NOTES_HIDDEN_KEY);
  } catch { /* Storage is optional. */ }
}

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;
const stableDisclosures = card => card.querySelectorAll('details:not([data-linked-markdown] details)');
const navigationControls = card => card.querySelectorAll(':is(button, a[href], summary, [tabindex]):not([data-linked-markdown] *, .lm-outline *, .lm-outline-toggle, [data-heading-id], .lm-commonmark-body)');

function useDetailPreview(focus, detailTarget, resolveDetailPreview) {
  const [detailPreview, setDetailPreview] = useState(null);
  const detailTargetRef = useRef(detailTarget);
  detailTargetRef.current = detailTarget;
  const resolveDetailPreviewRef = useRef(resolveDetailPreview);
  resolveDetailPreviewRef.current = resolveDetailPreview;
  const detailPreviewKey = detailTarget && !detailTarget.disabled && typeof resolveDetailPreview === 'function'
    ? JSON.stringify([focus.kind, focus.id, detailTarget.viewId ?? null, detailTarget.destination?.to?.map ?? null, detailTarget.destination?.to?.view ?? null, detailTarget.destination?.to?.node ?? null])
    : null;
  useEffect(() => {
    if (!detailPreviewKey) { setDetailPreview(null); return; }
    let cancelled = false;
    let owned = null;
    setDetailPreview(null);
    Promise.resolve(resolveDetailPreviewRef.current?.(detailTargetRef.current)).then(result => {
      if (cancelled) {
        result?.dispose?.();
        return;
      }
      owned = result ?? null;
      setDetailPreview(owned);
    }).catch(() => {
      if (!cancelled) setDetailPreview(null);
    });
    return () => {
      cancelled = true;
      owned?.dispose?.();
    };
  }, [detailPreviewKey]);
  return detailPreview;
}
function SaveCardTemplate({ onSave }) {
  const [result, setResult] = useState(null);
  const messages = {
    added: 'Template saved. Open Library in a new drawing.',
    duplicate: 'This template is already in your library.',
    unsupported: 'Only cards made of shapes, lines and text can be saved as templates.',
    failed: 'Could not save the template. Check browser storage.',
  };
  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(() => setResult(null), 5000);
    return () => clearTimeout(timer);
  }, [result]);
  return <>
    <button type="button" className="lm-save-template" title="Save a blank card template to Personal Library" aria-label="Save card template"
      onClick={async () => setResult(await onSave())}>
      <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 2v12M5 2v12M8 3l2 7M12 9v6M9 12h6" /></svg>
    </button>
    {result && <span className="lm-template-result" role="status">{messages[result]}</span>}
  </>;
}

/** This is a nonmodal floating inspector. It never edits native selection or
 * semantic facts. Escape/X restore the caller's prior keyboard focus. */
export function Inspector({ onSaveTemplate, model, diagramKey = model.id, originalBinding, indexes, focus, assetUrls, detailTarget, branchExpanded, onToggleBranch, historyLength = 0, restoreState, getPlacement, positions, onChoose, onSetPathEndpoint, onOpenDetails, onBack, onClose, canvasAttachments, onOpenCanvas, resolveDetailPreview, PreviewComponent = StaticCanvasPreview }) {
  const titleId = useId(), moveHelpId = useId(), closeRef = useRef(null);
  const cardRef = useRef(null);
  const reading = useInspectorReadingSettings();
  const { headerRef, returnRef, position, size, dragging, parked, showReturn, startDrag, finishDrag, moveByKeyboard, recover, changeSettings } =
    useInspectorPosition(cardRef, getPlacement, diagramKey, JSON.stringify([diagramKey, focus.kind, focus.id]), positions, reading.values, reading.change);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [notesHidden, setNotesHidden] = useState(readNotesHidden);
  const toggleNotes = () => {
    setNotesHidden(previous => {
      const next = !previous;
      writeNotesHidden(next);
      return next;
    });
  };
  const settingsId = useId();
  const detailPreview = useDetailPreview(focus, detailTarget, resolveDetailPreview);
  const taskPreview = originalBinding?.previews?.get(focus.id);
  const taskDocument = useTaskDocument(taskPreview, originalBinding?.readOriginal);
  const waitingToRestore = Boolean(restoreState && taskPreview && !taskDocument);
  const canRestore = Boolean(restoreState && (!taskPreview || taskDocument?.record));
  useBrowserLayoutEffect(() => {
    const card = cardRef.current;
    if (!card || waitingToRestore) return;
    if (!canRestore) {
      card.scrollTop = 0;
      closeRef.current?.focus({ preventScroll: true });
      return;
    }
    stableDisclosures(card).forEach((details, index) => { details.open = restoreState.disclosures[index] || false; });
    (navigationControls(card)[restoreState.focusIndex] || closeRef.current)?.focus({ preventScroll: true });
    card.scrollTop = restoreState.scrollTop;

    // Retry scroll after the originals establish the card's height. A reader
    // who starts interacting with the card takes over its scroll position.
    const readingPending = () => card.querySelector('[data-markdown-pending]');
    if (!readingPending()) return;
    const input = new AbortController();
    const stop = () => { observer.disconnect(); input.abort(); };
    const observer = new MutationObserver(() => {
      if (readingPending()) return;
      stop();
      card.scrollTop = restoreState.scrollTop;
    });
    observer.observe(card, { subtree: true, childList: true, attributeFilter: ['data-markdown-pending'] });
    for (const type of ['focusin', 'keydown', 'pointerdown', 'click', 'wheel', 'touchmove']) {
      card.addEventListener(type, stop, { capture: true, signal: input.signal });
    }
    return stop;
  }, [focus.kind, focus.id, restoreState, waitingToRestore, canRestore]);
  const outline = useMarkdownOutline(cardRef, headerRef, restoreState);
  const navigate = (next, control) => {
    const card = cardRef.current;
    // Linked originals can change while away. Their controls cannot shift the
    // indices of the graph controls, and raw disclosures follow material IDs.
    const activeTab = card.querySelector('[data-material-tab][aria-selected="true"]')?.dataset.materialTab;
    onChoose(next, { scrollTop: card.scrollTop,
      outlineOpen: outline.open, outlineTarget: outline.active?.key,
      ...(activeTab ? { activeMaterialId: activeTab } : {}),
      disclosures: [...stableDisclosures(card)].map(details => details.open),
      openLinkedMarkdown: [...card.querySelectorAll('[data-linked-markdown] details[open]')]
        .map(details => details.closest('[data-linked-markdown]').dataset.linkedMarkdown),
      sourceExpanded: card.querySelector('.lm-source-toggle')?.getAttribute('aria-expanded') === 'true',
      focusIndex: [...navigationControls(card)].indexOf(control || document.activeElement),
    });
  };
  const item = focus.kind === 'node' ? indexes.nodesById.get(focus.id) : indexes.edgesById.get(focus.id);
  if (!item) return null;
  const title = inspectorTitle(focus, item, indexes, taskPreview, taskDocument);
  const geometry = {
    '--lm-inspector-width': size.width + 'px',
    '--lm-inspector-height': size.height + 'px',
    ...(position && { left: position.x, top: position.y, transform: 'none' }),
  };
  return <>
    <button data-needed={showReturn || undefined} ref={returnRef} type="button" className="lm-inspector-return" onClick={recover} onKeyDown={moveByKeyboard}>Return Inspector</button>
    <section ref={cardRef} data-parked={parked || undefined} className="lm-inspector" role="dialog" aria-modal="false" aria-labelledby={titleId} data-semantic-kind={focus.kind} data-semantic-id={item.id} data-dragging={dragging || undefined} style={{
      ...geometry,
      '--lm-inspector-zoom': reading.values.zoom / 100,
    }}>
    <div ref={headerRef} className="lm-inspector-top" tabIndex={0} role="group" aria-label="Move details" aria-describedby={moveHelpId} aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight Home" title="Drag to move · release at an edge to hide · Home to return" onPointerDown={startDrag} onLostPointerCapture={finishDrag} onKeyDown={moveByKeyboard}>
      <div className="lm-inspector-navigation">
        <button type="button" className="lm-back" disabled={!historyLength} title="Back to previous details" aria-label="Back to previous details" onClick={onBack}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3.5 5.5 8 10 12.5" /></svg>
        </button>
        {outline.toggle}
      </div>
      <h2 id={titleId} className="lm-inspector-title" data-card-section="header">{title}</h2>
      <div className="lm-inspector-controls">
        {focus.kind === 'node' && onSetPathEndpoint && <div className="lm-path-actions" role="group" aria-label="Path endpoints">
          <span className="lm-path-label">Path</span>
          <button type="button" aria-label="Path from here" title="Path from here" onClick={() => onSetPathEndpoint('startId', item.id)}>From</button>
          <button type="button" aria-label="Path to here" title="Path to here" onClick={() => onSetPathEndpoint('endId', item.id)}>To</button>
        </div>}
        {onToggleBranch && <button type="button" className="lm-details-action" aria-expanded={branchExpanded} onClick={() => onToggleBranch(item.id)}>{branchExpanded ? 'Collapse branch' : 'Expand branch'}</button>}
        {focus.kind === 'node' && onSaveTemplate && <SaveCardTemplate key={item.id} onSave={() => onSaveTemplate(item.id)} />}
        <button type="button" className="lm-settings-toggle" title="Reading settings" aria-label="Reading settings" aria-controls={settingsId} aria-expanded={settingsOpen} onClick={() => setSettingsOpen(open => !open)}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="2.2" /><path d="M8 2.2v1.4M8 12.4v1.4M2.2 8h1.4M12.4 8h1.4M3.9 3.9l1 1M11.1 11.1l1 1M12.1 3.9l-1 1M4.9 11.1l-1 1" /></svg>
        </button>
      </div>
      <button ref={closeRef} type="button" className="lm-close" title="Close details" aria-label="Close details" onClick={onClose}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7" /></svg>
      </button>
    </div>
    <div id={settingsId} hidden={!settingsOpen}>{settingsOpen && <InspectorReadingSettings values={size} change={changeSettings} />}</div>
    <span id={moveHelpId} className="lm-sr-only">Drag to move. Release at a canvas edge to hide the card. Use Return Inspector to bring it back. Arrow keys move the card, Shift takes larger steps, and Home resets its position.</span>
    <div className="lm-inspector-reader" data-outlined={Boolean(outline.panel) || undefined}>
      {outline.panel}
      <InspectorContent outline={outline} cardRef={cardRef} key={`${focus.kind}:${item.id}`} {...{ model, originalBinding, indexes, focus, item, assetUrls, detailTarget, detailPreview, restoreState,
        taskPreview, taskDocument, onOpenDetails, canvasAttachments, onOpenCanvas, PreviewComponent, notesHidden, onToggleNotes: toggleNotes }} onChoose={navigate} />
    </div>
    </section>
    {!parked && <div className="lm-inspector-resize" style={geometry} aria-hidden="true">
      {['n', 'e', 's', 'w', 'ne', 'se', 'sw', 'nw'].map(edge =>
        <span key={edge} data-resize-edge={edge} style={{ cursor: edge + '-resize' }}
          onPointerDown={startDrag} onLostPointerCapture={finishDrag} />)}
    </div>}
  </>;
}

function attachedSourcesNote(count, ru) {
  if (!ru) {
    return count === 1
      ? '1 other cited file is attached in materials above.'
      : `${count} other cited files are attached in materials above.`;
  }
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `Ещё ${count} указанный файл открыт выше в материалах.`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `Ещё ${count} указанных файла открыты выше в материалах.`;
  return `Ещё ${count} указанных файлов открыты выше в материалах.`;
}
function InspectorContent({ outline, cardRef, model, originalBinding, indexes, focus, item, assetUrls, detailTarget, detailPreview, restoreState,
  taskPreview, taskDocument, onChoose, onOpenDetails, canvasAttachments, onOpenCanvas, PreviewComponent = StaticCanvasPreview, notesHidden = false, onToggleNotes }) {
  const sourceRef = useRef(null);
  const noteBodyId = useId();
  const materialPanelId = useId();
  const ru = diagramLanguage(model) === 'ru';
  const openDetail = () => {
    if (!detailTarget.disabled) onOpenDetails(detailTarget.destination ?? detailTarget.viewId);
  };
  const detailsAction = detailTarget && typeof onOpenDetails === 'function'
    && <section className="lm-card-section lm-details-section" data-card-section="details">
      {detailTarget.destination
        ? <div className="lm-details-destination">
          <button type="button" className="lm-details-action" aria-disabled={detailTarget.disabled || undefined} onClick={openDetail}>{detailTarget.title}</button>
          <button type="button" aria-label={`Open diagram: ${detailTarget.title}`} aria-disabled={detailTarget.disabled || undefined} onClick={openDetail}>↘</button>
        </div>
        : <button type="button" className="lm-details-action" title={detailTarget.question || detailTarget.title} onClick={openDetail}>↘ {detailTarget.title}</button>}
      {detailTarget.question && <p className="lm-detail-question">{detailTarget.question}</p>}
      {detailTarget.diagnostic && <p className="lm-detail-question">{detailTarget.diagnostic}</p>}
      {detailPreview && <PreviewComponent compact canvas={detailPreview} title={detailPreview.title || detailTarget.title} onOpenFull={openDetail} />}
    </section>;
  const readingIds = !taskPreview ? (ownProp(model.reading?.items, item.id) ?? []) : [];
  const initialMaterialId = (restoreState?.activeMaterialId && readingIds.includes(restoreState.activeMaterialId))
    ? restoreState.activeMaterialId
    : (restoreState?.openMaterials?.find(id => readingIds.includes(id)) ?? readingIds[0]);
  const [selectedTab, setSelectedTab] = useState(null);
  const selectedMaterialId = selectedTab ?? initialMaterialId;
  const activeReadingId = (selectedMaterialId && readingIds.includes(selectedMaterialId)) ? selectedMaterialId : readingIds[0];
  const activeReadingFile = activeReadingId ? ownProp(model.reading?.files, activeReadingId) : undefined;
  const initialFragment = ownProp(ownProp(model.reading?.fragments, item.id), activeReadingId);
  const restore = selectedTab === null ? restoreState : null;
  const { register, reader, active } = outline;
  const registerDocument = useCallback(document => register(document && {
    ...document, materialPanelId, materialId: activeReadingId, fragment: initialFragment, restore,
  }), [register, materialPanelId, activeReadingId, initialFragment, restore]);
  const current = reader?.materialPanelId === materialPanelId && reader.materialId === activeReadingId;
  const missing = current && initialFragment && !reader.target;
  const tabs = readingIds.length > 1 ? materialTabLabels(readingIds, model.reading?.files) : [];
  const assignedMaterialPaths = new Set(
    readingIds
      .map(id => ownProp(model.reading?.files, id)?.sourcePath)
      .filter(value => typeof value === 'string')
      .map(value => value.trim())
      .filter(Boolean),
  );
  const allCitedSources = Array.isArray(item.sources) ? item.sources : [];
  const citedSources = assignedMaterialPaths.size > 0
    ? allCitedSources.filter(source => typeof source !== 'string' || !assignedMaterialPaths.has(source.trim()))
    : allCitedSources;
  const attachedCitedCount = allCitedSources.length - citedSources.length;
  const sourceCount = citedSources.length + item.evidence.length;
  return <div className="lm-inspector-content">
    {tabs.length > 1 && <div className="lm-material-tabs" role="tablist" aria-label={ru ? 'Материалы' : 'Materials'}>
      {tabs.map((tab, index) => {
        const selected = tab.id === activeReadingId;
        return <button
          key={tab.id}
          id={`${materialPanelId}-tab-${index}`}
          type="button"
          role="tab"
          aria-selected={selected}
          aria-controls={materialPanelId}
          data-material-tab={tab.id}
          title={tab.title}
          onClick={() => {
            if (selected) return;
            cardRef.current.scrollTop = 0;
            setSelectedTab(tab.id);
          }}
        >{tab.label}</button>;
      })}
    </div>}
    {activeReadingFile && <MaterialSource
      key={activeReadingId}
      className="lm-material-source-top"
      file={activeReadingFile}
      id={activeReadingId}
      binding={originalBinding}
      selectedLine={current ? active?.line : undefined}
    />}
    {missing && <p className="lm-material-notice" role="status">Section “{initialFragment}” was not found in this document.</p>}
    {!taskPreview && textField(item.body) && <blockquote className="lm-author-note" data-card-section="note" data-collapsed={notesHidden ? 'true' : undefined}>
      <button
        type="button"
        className="lm-author-note-toggle"
        aria-expanded={!notesHidden}
        aria-controls={notesHidden ? undefined : noteBodyId}
        onClick={onToggleNotes}
      >
        <span className="lm-author-note-caret" aria-hidden="true">{notesHidden ? '▸' : '▾'}</span>
        <strong>{ru ? 'Заметка' : 'Note'}</strong>
      </button>
      {!notesHidden && <div id={noteBodyId} className="lm-author-note-body">
        {focus.kind === 'edge' ? <RelationshipBody body={item.body} bodyFormat={item.bodyFormat} /> : <NodeNoteBody item={item} model={model} />}
      </div>}
    </blockquote>}
    <MarkdownReader.Provider value={registerDocument}>
      {taskPreview ? <section className="lm-card-section lm-reading-files" aria-label="Reading materials">
        <TaskDocument task={taskPreview} document={taskDocument} />
      </section> : <ReadingFiles activeMaterialId={activeReadingId} panelId={tabs.length > 1 ? materialPanelId : undefined}
        openLinkedMarkdown={restoreState?.openLinkedMarkdown}
        originalBinding={originalBinding} reading={model.reading} elementId={item.id} assetUrls={assetUrls}
        canvasAttachments={canvasAttachments} onOpenCanvas={onOpenCanvas ? (canvasId, file) => onOpenCanvas(canvasId, { file, focus }) : undefined} PreviewComponent={PreviewComponent}
        primarySourceHoisted={Boolean(activeReadingFile)} />}
    </MarkdownReader.Provider>
    {item.status === 'proposed' && <p className="lm-proposal-note">Proposed: a proposal whose implementation is not established by the cited sources. Its task and author are not recorded in this model. {sourceCount > 0 && <button type="button" className="lm-proposal-source" onClick={() => {
      const sources = sourceRef.current;
      if (sources) { sources.open = true; sources.querySelector('summary').focus(); }
    }}>Sources ↓</button>}</p>}
    {!originalBinding?.compactLinks && (focus.kind === 'node'
      ? <MeaningFirst item={item} model={model} indexes={indexes} assetUrls={assetUrls} onChoose={onChoose} detailsAction={detailsAction} />
      : <PhraseAndCondition item={item} model={model} indexes={indexes} onChoose={onChoose} detailsAction={detailsAction} />)}
    {originalBinding?.compactLinks && detailsAction}
    {focus.kind === 'node' && item.links?.length > 0 && <section className="lm-card-section lm-related-links" data-card-section="links"><h3>Related links</h3><ul className="lm-links">{item.links.map(link => <li key={link.href}><SourceLink href={link.href} showCopy>{link.label}</SourceLink></li>)}</ul></section>}
    {sourceCount > 0 && <details ref={sourceRef} className="lm-card-section lm-evidence-section" data-card-section="sources" key={`${focus.kind}:${item.id}`}>
      <summary>Sources · {sourceCount}</summary>
      <CitedSources sources={citedSources} binding={originalBinding} />
      <SourceEvidence key={`${focus.kind}:${item.id}`} ids={item.evidence} indexes={indexes} originalBinding={originalBinding} initiallyExpanded={restoreState?.sourceExpanded} showEmpty={citedSources.length === 0} />
      {attachedCitedCount > 0 && <p className="lm-cited-attached-note">{attachedSourcesNote(attachedCitedCount, ru)}</p>}
    </details>}
    </div>;
}
