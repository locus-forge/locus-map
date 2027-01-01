import { useEditor } from './EditorPreference.jsx';
import { citationFilePath } from '../contract/index.js';
import { hasHtmlOriginal, isLinkedMarkdown } from '../contract/readingMaterials.js';
import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { SourceEvidence } from './details/SourceEvidence.jsx';
import { AdrDecisions, hasNodeGovernance } from './details/AdrDecisions.jsx';
import { htmlMetaFor, htmlUrlFor, MaterialProvenance, ReadingFiles } from './details/ReadingFiles.jsx';
import { MaterialPathPicker } from './details/MaterialPathPicker.jsx';
import { ControlIcon } from './ControlIcon.jsx';
import { useHeaderMenu } from './useHeaderMenu.js';
import { PathActionButtons } from './PathActions.jsx';
import { TaskDocument, useTaskDocument } from './details/TaskDocument.jsx';
import { NodeNoteBody } from './details/MeaningFirst.jsx';
import { relationshipParts } from './details/PhraseAndCondition.jsx';
import { InspectorReadingSettings, useInspectorReadingSettings } from './details/InspectorReadingSettings.jsx';
import { RelationshipBody } from './details/RelationshipBody.jsx';
import { MarkdownReader } from './details/MarkdownDocument.jsx';
import { useMarkdownOutline } from './details/MarkdownOutline.jsx';
import './details/details.css';
import { canReadLinkedMarkdownBinding, hasRedundantCardFaceNote, isCardFaceFallbackNote, itemMaterials, itemSources, primaryMaterialId } from './itemReading.js';
import { ResizeHandles } from './ResizeHandles.jsx';
import { inspectorSizeLimits } from './inspectorPosition.js';
import { clearPointerFocus, markKeyboardFocus, markPointerFocus } from './pointerFocus.js';
import { useInspectorPosition } from './useInspectorPosition.js';

const computeDockMaxWidth = stage => Math.max(
  1,
  Math.min(inspectorSizeLimits.width.max, Math.floor(stage.getBoundingClientRect().width - 16)),
);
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
      ?? (!isShared && binding?.sourceFiles ? (binding.sourceActions ?? { editor: 'available', reveal: 'available' }) : undefined))
    : undefined;
  const hasHost = !isShared && Boolean(filePath && info);
  const { editor } = useEditor(binding);
  const editorAvailable = hasHost && info?.editor === 'available' && typeof binding?.client?.openSourceFile === 'function';
  const revealAvailable = hasHost && info?.reveal === 'available' && typeof binding?.client?.revealSourceFile === 'function';
  const isHtml = Boolean(filePath && isHtmlPath(filePath));
  const reportHref = isHtml ? htmlUrlFor(binding?.originalHtmlUrls, 'source', filePath) : undefined;
  const htmlMeta = isHtml ? htmlMetaFor(binding?.originalHtmlMeta, 'source', filePath) : undefined;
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
        editor={editor}
        onOpenEditor={hasHost && editorAvailable ? id => binding.client.openSourceFile(filePath, id) : undefined}
        editorDisabled={hasHost && !editorAvailable}
        editorReason={hasHost && !editorAvailable ? (info?.editor || 'Editor or file unavailable under source root.') : undefined}
        showBrowser={showBrowser}
        browserHref={reportHref}
        browserLabel={`Open ${source} in browser`}
        browserTooltip="Open in browser"
        browserReason={showBrowser && !reportHref ? (htmlMeta?.reason || 'Original HTML unavailable under source root.') : undefined}
        onStatus={setMessage}
      />
    </div>
    {message && <span className="lm-source-action-status" role="status">{message}</span>}
  </li>;
}

function CitedSources({ sources, binding }) {
  if (!Array.isArray(sources) || sources.length === 0) return null;
  return <ul className="lm-cited-sources">
    {sources.map(source => <CitedSourceRow key={source} source={source} binding={binding} />)}
  </ul>;
}
const NOTES_HIDDEN_KEY = 'locus-map.inspector.notesHidden';
const FILES_HIDDEN_KEY = 'locus-map.inspector.filesHidden';
const INSPECTOR_DOCKED_KEY = 'locus-map.inspector.docked';

function materialKindTag(file) {
  if (!file) return 'FILE';
  if (file.kind === 'canvas') return 'MAP';
  if (hasHtmlOriginal(file) || file.kind === 'report') return 'HTML';
  if (file.kind === 'markdown' || isLinkedMarkdown(file)) return 'MD';
  return 'FILE';
}

function readStorageFlag(storageKey) {
  try {
    return globalThis.localStorage?.getItem(storageKey) === '1';
  } catch {
    return false;
  }
}

function writeStorageFlag(storageKey, enabled) {
  try {
    if (enabled) globalThis.localStorage?.setItem(storageKey, '1');
    else globalThis.localStorage?.removeItem(storageKey);
  } catch { /* Storage is optional. */ }
}

const useBrowserLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;
const navigationControls = card => card.querySelectorAll(':is(button, a[href], summary, [tabindex]):not([data-linked-markdown] *, [data-adr-reader] *, .lm-outline *, .lm-outline-toggle, .lm-material-menu, .lm-material-menu *, [data-heading-id], .lm-commonmark-body)');

const SAVE_TEMPLATE_MESSAGES = {
  added: 'Card layout saved. Open Library in a new drawing to use it.',
  duplicate: 'This card layout is already in your Library.',
  unsupported: 'Only cards made of shapes, lines and text can be saved.',
  failed: 'Could not save the card layout. Check browser storage.',
};

function InspectorActions({ children }) {
  const { id, menu, trigger, open, close, toggle } = useHeaderMenu({ responsive: true });
  return <div className="lm-inspector-actions" ref={menu} data-menu-open={open || undefined}>
    <button type="button" ref={trigger} className="lm-inspector-more" title="More Inspector actions"
      aria-label="More Inspector actions" aria-expanded={open} aria-controls={id} onClick={toggle}>
      <ControlIcon name="more" />
    </button>
    <div className="lm-inspector-controls" id={id} onClick={event => {
      if (!open || !event.target.closest('button')) return;
      close();
      trigger.current.focus({ preventScroll: true });
    }}>{children}</div>
  </div>;
}

function SaveCardTemplateButton({ onSave, saved }) {
  return <button
    type="button"
    className="lm-save-template"
    data-saved={saved || undefined}
    title="Save layout to library"
    aria-label="Save layout to library"
    onClick={onSave}
  >
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M3 2.5h7.8l2.7 2.7v8.3a.8.8 0 0 1-.8.8H3.3a.8.8 0 0 1-.8-.8V3.3a.8.8 0 0 1 .5-.8Z" />
      <path d="M5.2 2.5v3.4h4.8V2.5" />
      <path d="M5.2 14.3V9.5h5.6v4.8" />
    </svg>
  </button>;
}

/** This is a nonmodal floating inspector. It never edits native selection or
 * semantic facts. Escape/X restore the caller's prior keyboard focus. */
export function Inspector({ onSaveTemplate, model, diagramKey = model.id, originalBinding, indexes, focus, assetUrls, detailTarget, branchExpanded, onToggleBranch, historyLength = 0, restoreState, getPlacement, positions, captureStateRef, previewLinks, onBack, onClose, onOpenCanvas, onPreview, onPreviewHtml, initialMaterialId, showSources }) {
  const titleId = useId(), moveHelpId = useId(), materialPanelId = useId(), adrPanelId = useId(), closeRef = useRef(null);
  const cardRef = useRef(null);
  const reading = useInspectorReadingSettings();
  const changeReading = reading.change;
  const focusKey = `${focus.kind}:${focus.id}`;
  const item = focus.kind === 'node' ? indexes.nodesById.get(focus.id) : indexes.edgesById.get(focus.id);
  const taskPreview = originalBinding?.previews?.get(focus.id);
  const readingIds = item && !taskPreview ? itemMaterials(model.reading, item.id) : [];
  const hasGovernance = !taskPreview && hasNodeGovernance(focus.kind, item);
  const adrCount = hasGovernance && Array.isArray(item?.adrs) ? item.adrs.length : 0;
  const standaloneNote = Boolean(item && !taskPreview && !readingIds.length && !hasGovernance && textField(item.body));
  const preferredSize = useMemo(
    () => (standaloneNote ? { ...reading.values, width: reading.noteWidth } : reading.values),
    [standaloneNote, reading.values, reading.noteWidth],
  );
  const commitFloatingSize = useCallback(changes => {
    if (standaloneNote && changes.width !== undefined) {
      const { width, ...rest } = changes;
      changeReading({ ...rest, noteWidth: width });
      return;
    }
    changeReading(changes);
  }, [changeReading, standaloneNote]);
  const [docked, setDocked] = useState(() => readStorageFlag(INSPECTOR_DOCKED_KEY));
  const [dockDragWidth, setDockDragWidth] = useState(null);
  const [dockMaxWidth, setDockMaxWidth] = useState(inspectorSizeLimits.width.max);
  const dockDragRef = useRef(null);
  const dockDragWidthRef = useRef(null);
  const { headerRef, returnRef, geometry, handleGeometry, fitHeight, size, dragging, parked, showReturn, startDrag, finishDrag, moveByKeyboard, recover, changeSettings } =
    useInspectorPosition(cardRef, getPlacement, diagramKey, JSON.stringify([diagramKey, focus.kind, focus.id]), positions, preferredSize, commitFloatingSize, { fitHeight: !reading.fixedHeight, reachViewerBottom: true, docked, sizeMode: standaloneNote ? 'note' : 'document' });
  const stopDockDrag = useCallback((commit = false) => {
    const drag = dockDragRef.current;
    dockDragRef.current = null;
    const finalWidth = dockDragWidthRef.current;
    dockDragWidthRef.current = null;
    setDockDragWidth(null);
    if (drag?.handle?.hasPointerCapture?.(drag.pointerId)) {
      try { drag.handle.releasePointerCapture(drag.pointerId); } catch { /* Capture already released. */ }
    }
    if (commit && finalWidth !== null && finalWidth !== drag?.startWidth) {
      changeReading({ dockWidth: finalWidth });
    }
  }, [changeReading]);
  useBrowserLayoutEffect(() => {
    if (!docked) {
      stopDockDrag(false);
      return;
    }
    const stage = cardRef.current?.parentElement;
    if (!stage) return;
    const measureMax = () => setDockMaxWidth(computeDockMaxWidth(stage));
    measureMax();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measureMax);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [docked, stopDockDrag]);
  useEffect(() => {
    if (!docked) return;
    const onMove = event => {
      const drag = dockDragRef.current;
      if (!drag || event.pointerId !== drag.pointerId) return;
      const requested = Math.round(drag.startWidth + (drag.startX - event.clientX));
      const minWidth = Math.min(inspectorSizeLimits.width.min, drag.maxWidth);
      const next = Math.max(minWidth, Math.min(drag.maxWidth, requested));
      dockDragWidthRef.current = next;
      setDockDragWidth(next);
    };
    const onUp = event => {
      const drag = dockDragRef.current;
      if (!drag || event.pointerId !== drag.pointerId) return;
      stopDockDrag(event.type === 'pointerup');
    };
    const onBlur = () => stopDockDrag(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      window.removeEventListener('blur', onBlur);
      stopDockDrag(false);
    };
  }, [docked, stopDockDrag]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [notesHidden, setNotesHidden] = useState(() => readStorageFlag(NOTES_HIDDEN_KEY));
  const [filesHidden, setFilesHidden] = useState(() => readStorageFlag(FILES_HIDDEN_KEY));
  const [materialSelection, setMaterialSelection] = useState(null);
  const [decisionsSelection, setDecisionsSelection] = useState(null);
  const [saveFeedback, setSaveFeedback] = useState(null);
  const saveSeqRef = useRef(0);
  const mountedRef = useRef(true);
  const lastFocusedControlRef = useRef(null);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  useEffect(() => {
    lastFocusedControlRef.current = null;
  }, [focusKey]);
  const saveResult = saveFeedback?.focusKey === focusKey ? saveFeedback.result : null;
  const saveMessage = saveResult ? SAVE_TEMPLATE_MESSAGES[saveResult] : '';
  useEffect(() => {
    if (!saveFeedback) return;
    const timer = setTimeout(() => setSaveFeedback(null), 5000);
    return () => clearTimeout(timer);
  }, [saveFeedback]);
  const toggleDocked = () => {
    setDocked(previous => {
      const next = !previous;
      writeStorageFlag(INSPECTOR_DOCKED_KEY, next);
      return next;
    });
  };
  const settingsId = useId();
  const taskDocument = useTaskDocument(taskPreview, originalBinding?.readOriginal);
  const waitingToRestore = Boolean(restoreState && taskPreview && !taskDocument);
  const canRestore = Boolean(restoreState && (!taskPreview || taskDocument?.record));
  useBrowserLayoutEffect(() => {
    const card = cardRef.current;
    if (!card || waitingToRestore) return;
    if (!canRestore) {
      card.querySelectorAll('details').forEach(details => { details.open = false; });
      card.scrollTop = 0;
      const sources = showSources && card.querySelector('.lm-evidence-section');
      if (sources) {
        sources.open = true;
        sources.querySelector('summary').focus();
      } else {
        closeRef.current?.focus({ preventScroll: true });
      }
      return;
    }
    card.querySelectorAll('details').forEach((details, index) => { details.open = restoreState.disclosures[index] || false; });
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
  }, [focus.kind, focus.id, restoreState, waitingToRestore, canRestore, showSources]);
  const outline = useMarkdownOutline(cardRef, headerRef, restoreState);
  const toggleNotes = () => {
    setNotesHidden(previous => {
      const next = !previous;
      writeStorageFlag(NOTES_HIDDEN_KEY, next);
      return next;
    });
  };
  const toggleFiles = () => {
    setFilesHidden(previous => {
      const next = !previous;
      writeStorageFlag(FILES_HIDDEN_KEY, next);
      return next;
    });
  };
  const primaryId = primaryMaterialId(model.reading, item?.id, detailTarget);
  const restoredMaterialId = (restoreState?.activeMaterialId && readingIds.includes(restoreState.activeMaterialId))
    ? restoreState.activeMaterialId
    : (restoreState?.openMaterials?.find(id => readingIds.includes(id)) ?? primaryId);
  // A new visit starts from its explicit file or history, even when it revisits the same card.
  const userSelectedMaterialId = (materialSelection
    && materialSelection.focusKey === focusKey
    && materialSelection.restoreState === restoreState
    && materialSelection.initialMaterialId === initialMaterialId)
    ? materialSelection.id
    : null;
  if (materialSelection && !userSelectedMaterialId) setMaterialSelection(null);
  const selectedMaterialId = userSelectedMaterialId ?? initialMaterialId ?? restoredMaterialId;
  const activeReadingId = (selectedMaterialId && readingIds.includes(selectedMaterialId)) ? selectedMaterialId : primaryId;
  const activeReadingFile = activeReadingId ? ownProp(model.reading?.files, activeReadingId) : undefined;
  const currentDecisionsSelection = (decisionsSelection
    && decisionsSelection.focusKey === focusKey
    && decisionsSelection.restoreState === restoreState)
    ? decisionsSelection
    : null;
  if (decisionsSelection && !currentDecisionsSelection) setDecisionsSelection(null);
  const decisionsHidden = currentDecisionsSelection?.decisionsHidden ?? Boolean(restoreState?.decisionsHidden);
  const restoredAdrId = restoreState?.expandedAdrId
    && Array.isArray(item?.adrs)
    && item.adrs.some(adr => adr.id === restoreState.expandedAdrId)
    ? restoreState.expandedAdrId
    : null;
  const expandedAdrId = currentDecisionsSelection && Object.hasOwn(currentDecisionsSelection, 'expandedAdrId')
    ? currentDecisionsSelection.expandedAdrId
    : restoredAdrId;
  const userToggledAdr = Boolean(currentDecisionsSelection && Object.hasOwn(currentDecisionsSelection, 'expandedAdrId'));
  const toggleDecisions = () => {
    setDecisionsSelection(previous => {
      const base = (previous && previous.focusKey === focusKey && previous.restoreState === restoreState)
        ? previous
        : { focusKey, restoreState };
      const currentHidden = base.decisionsHidden ?? Boolean(restoreState?.decisionsHidden);
      return { ...base, decisionsHidden: !currentHidden };
    });
  };
  const toggleAdr = adrId => {
    setDecisionsSelection(previous => {
      const base = (previous && previous.focusKey === focusKey && previous.restoreState === restoreState)
        ? previous
        : { focusKey, restoreState };
      const currentExpanded = Object.hasOwn(base, 'expandedAdrId') ? base.expandedAdrId : restoredAdrId;
      return { ...base, expandedAdrId: currentExpanded === adrId ? null : adrId };
    });
  };
  const materialEntries = readingIds
    .map(id => {
      const file = ownProp(model.reading?.files, id);
      if (!file) return null;
      const displayPath = file.sourcePath || file.title || file.name || id;
      const isPath = Boolean(file.sourcePath);
      const split = isPath ? displayPath.lastIndexOf('/') + 1 : 0;
      return {
        id,
        displayPath,
        isPath,
        dirPath: split > 0 ? displayPath.slice(0, split) : '',
        fileName: displayPath.slice(split),
        kindTag: materialKindTag(file),
      };
    })
    .filter(Boolean);
  function selectMaterial(id) {
    if (id === activeReadingId) return;
    if (cardRef.current) cardRef.current.scrollTop = 0;
    setMaterialSelection({ focusKey, restoreState, initialMaterialId, id });
  }
  const currentOutline = outline.reader?.materialPanelId === materialPanelId && outline.reader.materialId === activeReadingId;
  const selectedLine = currentOutline ? outline.active?.line : undefined;
  const captureState = () => {
    const card = cardRef.current;
    if (!card) return null;
    // Linked originals can change while away. Their controls cannot shift the
    // indices of the card controls.
    const active = document.activeElement;
    const targetControl = active && card.contains(active) ? active : lastFocusedControlRef.current;
    return {
      scrollTop: card.scrollTop,
      outlineOpen: outline.open,
      outlineTarget: outline.active?.key,
      ...(activeReadingId ? { activeMaterialId: activeReadingId } : {}),
      ...(hasGovernance ? { decisionsHidden, ...(expandedAdrId ? { expandedAdrId } : {}) } : {}),
      disclosures: [...card.querySelectorAll('details')].map(details => details.open),
      sourceExpanded: card.querySelector('.lm-source-toggle')?.getAttribute('aria-expanded') === 'true',
      focusIndex: targetControl && card.contains(targetControl) ? [...navigationControls(card)].indexOf(targetControl) : -1,
    };
  };
  useBrowserLayoutEffect(() => {
    if (!captureStateRef) return;
    captureStateRef.current = captureState;
    return () => {
      if (captureStateRef.current === captureState) captureStateRef.current = null;
    };
  });
  if (!item) return null;
  const title = inspectorTitle(focus, item, indexes, taskPreview, taskDocument);
  const branchAction = branchExpanded ? 'Collapse branch' : 'Expand branch';
  const activeDockWidth = dockDragWidth ?? reading.dockWidth;
  const dockMinWidth = Math.min(inspectorSizeLimits.width.min, dockMaxWidth);
  const effectiveDockWidth = Math.max(dockMinWidth, Math.min(dockMaxWidth, activeDockWidth));
  const dockStyle = { '--lm-inspector-dock-width': `${activeDockWidth}px` };
  function startDockDrag(event) {
    if (event.button !== 0 || event.isPrimary === false || event.ctrlKey || event.metaKey || event.altKey || dockDragRef.current) return;
    const card = cardRef.current;
    const stage = card?.parentElement;
    if (!card || !stage) return;
    event.preventDefault();
    event.stopPropagation();
    const handle = event.currentTarget;
    markPointerFocus(handle);
    handle.focus({ preventScroll: true });
    const startWidth = Math.round(card.getBoundingClientRect().width);
    const maxWidth = computeDockMaxWidth(stage);
    setDockMaxWidth(maxWidth);
    dockDragRef.current = { pointerId: event.pointerId, startX: event.clientX, startWidth, maxWidth, handle };
    dockDragWidthRef.current = startWidth;
    setDockDragWidth(startWidth);
    try { handle.setPointerCapture(event.pointerId); } catch { /* Window listeners remain available. */ }
  }
  function resizeDockByKeyboard(event) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const step = event.shiftKey ? 64 : 24;
    const targets = {
      ArrowLeft: effectiveDockWidth + step,
      ArrowRight: effectiveDockWidth - step,
      Home: dockMinWidth,
      End: dockMaxWidth,
    };
    if (!Object.hasOwn(targets, event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    markKeyboardFocus(event.currentTarget);
    const next = Math.max(dockMinWidth, Math.min(dockMaxWidth, targets[event.key]));
    changeReading({ dockWidth: next });
  }
  return <>
    <button data-needed={(!docked && showReturn) || undefined} ref={returnRef} type="button" className="lm-inspector-return" onClick={recover} onKeyDown={moveByKeyboard}>Return Inspector</button>
    <section ref={cardRef} data-parked={(!docked && parked) || undefined} data-fit-height={(!docked && fitHeight) || undefined} data-docked={docked ? 'right' : undefined} className="lm-inspector" role="dialog" aria-modal="false" aria-labelledby={titleId} data-semantic-kind={focus.kind} data-semantic-id={item.id} data-dragging={((!docked && dragging) || (docked && dockDragWidth !== null)) || undefined} onFocus={event => {
      const card = cardRef.current;
      if (card && [...navigationControls(card)].includes(event.target)) lastFocusedControlRef.current = event.target;
    }} style={{
      ...(docked ? dockStyle : geometry),
      '--lm-inspector-zoom': reading.values.zoom / 100,
    }}>
    <div ref={headerRef} className="lm-inspector-top" data-has-material={Boolean(activeReadingFile) || undefined} tabIndex={docked ? undefined : 0} role={docked ? undefined : 'group'} aria-label={docked ? undefined : 'Move details'} aria-describedby={docked ? undefined : moveHelpId} aria-keyshortcuts={docked ? undefined : 'ArrowUp ArrowDown ArrowLeft ArrowRight Home'} title={docked ? 'Docked on right · click Float to move freely' : 'Drag to move · release at an edge to hide · Home to return'} onPointerDown={docked ? undefined : startDrag} onLostPointerCapture={docked ? undefined : finishDrag} onKeyDown={docked ? undefined : moveByKeyboard}>
      <div className="lm-inspector-navigation">
        {outline.toggle}
        <button type="button" className="lm-back" disabled={!historyLength} title="Back to previous details" aria-label="Back to previous details" onClick={onBack}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3.5 5.5 8 10 12.5" /></svg>
        </button>
      </div>
      {adrCount > 0
        ? <div className="lm-inspector-title-group">
          <h2 id={titleId} className="lm-inspector-title" data-card-section="header" title={title}>{title}</h2>
          <span className="lm-adr-badge" title={`${adrCount} governing ${adrCount === 1 ? 'ADR' : 'ADRs'}`}>ADR · {adrCount}</span>
        </div>
        : <h2 id={titleId} className="lm-inspector-title" data-card-section="header" title={standaloneNote ? undefined : title}
          aria-label={standaloneNote ? `Note — ${title}` : undefined}>
          {standaloneNote ? <span className="lm-note-badge" title={title}>Note</span> : title}
        </h2>}
      {activeReadingFile && <MaterialPathPicker
        key={focusKey}
        entries={materialEntries}
        activeId={activeReadingId}
        activeFile={activeReadingFile}
        binding={originalBinding}
        selectedLine={selectedLine}
        cardRef={cardRef}
        headerRef={headerRef}
        onSelect={selectMaterial}
      />}
      <InspectorActions key={`actions:${focusKey}`}>
        {onToggleBranch && <button type="button" className="lm-details-action" aria-expanded={branchExpanded}
          title={branchAction} aria-label={branchAction} onClick={() => onToggleBranch(item.id)}>
          <span>{branchAction}</span>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10" />{!branchExpanded && <path d="M8 3v10" />}</svg>
        </button>}
        {focus.kind === 'node' && onSaveTemplate && <SaveCardTemplateButton
          saved={saveResult === 'added'}
          onSave={async () => {
            const seq = ++saveSeqRef.current;
            const currentFocus = focusKey;
            const result = await onSaveTemplate(item.id);
            if (mountedRef.current && saveSeqRef.current === seq) {
              setSaveFeedback({ focusKey: currentFocus, result, seq });
            }
          }}
        />}
        <button type="button" className="lm-dock-toggle" aria-pressed={docked} title={docked ? 'Float Inspector' : 'Dock Inspector to right'} aria-label={docked ? 'Float Inspector' : 'Dock Inspector to right'} onClick={toggleDocked}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><rect x="2" y="2.5" width="12" height="11" rx="1.5" /><path d="M9.75 2.5v11" /></svg>
        </button>
        <button type="button" className="lm-settings-toggle" title="Reading settings" aria-label="Reading settings" aria-controls={settingsId} aria-expanded={settingsOpen} onClick={() => setSettingsOpen(open => !open)}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="2.2" /><path d="M8 2.2v1.4M8 12.4v1.4M2.2 8h1.4M12.4 8h1.4M3.9 3.9l1 1M11.1 11.1l1 1M12.1 3.9l-1 1M4.9 11.1l-1 1" /></svg>
        </button>
      </InspectorActions>
      <button ref={closeRef} type="button" className="lm-close" title="Close details" aria-label="Close details" onClick={onClose}>
        <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7" /></svg>
      </button>
    </div>
    <div id={settingsId} hidden={!settingsOpen}>{settingsOpen && <InspectorReadingSettings values={size} fixedHeight={reading.fixedHeight} docked={docked} dockWidth={effectiveDockWidth} dockMaxWidth={dockMaxWidth} change={changeSettings} />}</div>
    {!docked && <span id={moveHelpId} className="lm-sr-only">Drag to move. Release at a canvas edge to hide the card. Use Return Inspector to bring it back. Arrow keys move the card, Shift takes larger steps, and Home resets its position.</span>}
    <div className="lm-inspector-reader" data-outlined={Boolean(outline.panel) || undefined}>
      {outline.panel}
      <InspectorContent outline={outline} key={focusKey} {...{ model, originalBinding, indexes, focus, item, assetUrls, detailTarget, restoreState,
        taskPreview, taskDocument, previewLinks, onOpenCanvas, onPreview, onPreviewHtml, notesHidden, onToggleNotes: toggleNotes,
        filesHidden, onToggleFiles: toggleFiles, materialEntries, onSelectMaterial: selectMaterial,
        readingIds, primaryId, activeReadingId, activeReadingFile, materialPanelId, userSelectedMaterial: userSelectedMaterialId !== null,
        hasGovernance, decisionsHidden, onToggleDecisions: toggleDecisions, expandedAdrId, onToggleAdr: toggleAdr, adrPanelId, userToggledAdr }} />
    </div>
    </section>
    {!parked && saveMessage && <div className="lm-save-template-layer" data-docked={docked ? 'right' : undefined} style={docked ? dockStyle : handleGeometry}>
      <span className="lm-source-action-status lm-save-template-status" role="status">{saveMessage}</span>
    </div>}
    {!parked && docked && <div
      className="lm-inspector-dock-resize"
      role="separator"
      tabIndex={0}
      aria-label="Docked inspector width"
      aria-orientation="vertical"
      aria-valuemin={dockMinWidth}
      aria-valuemax={dockMaxWidth}
      aria-valuenow={effectiveDockWidth}
      data-resizing={dockDragWidth !== null ? 'true' : undefined}
      style={dockStyle}
      onPointerDown={startDockDrag}
      onLostPointerCapture={() => stopDockDrag(false)}
      onKeyDown={resizeDockByKeyboard}
      onBlur={event => clearPointerFocus(event.currentTarget)}
    />}
    {!parked && !docked && <ResizeHandles geometry={handleGeometry} fitHeight={fitHeight} startDrag={startDrag} finishDrag={finishDrag} />}
  </>;
}

function attachedSourcesNote(count) {
  return count === 1
    ? '1 other cited file is attached in materials above.'
    : `${count} other cited files are attached in materials above.`;
}
function InspectorContent({ outline, model, originalBinding, indexes, focus, item, assetUrls, detailTarget, restoreState,
  taskPreview, taskDocument, previewLinks, onOpenCanvas, onPreview, onPreviewHtml, notesHidden = false, onToggleNotes,
  filesHidden = false, onToggleFiles, materialEntries = [], onSelectMaterial,
  readingIds, primaryId, activeReadingId, activeReadingFile, materialPanelId, userSelectedMaterial,
  hasGovernance = false, decisionsHidden = false, onToggleDecisions, expandedAdrId = null, onToggleAdr, adrPanelId, userToggledAdr = false }) {
  const sourceRef = useRef(null);
  const noteBodyId = useId();
  const filesListId = useId();
  const canPreview = previewLinks && detailTarget && !detailTarget.disabled && onPreview;
  const detailsAction = (detailTarget?.diagnostic || canPreview)
    && <section className="lm-card-section lm-details-section" data-card-section="details">
      {detailTarget.diagnostic && <p className="lm-detail-question">{detailTarget.diagnostic}</p>}
      {canPreview && <button type="button" className="lm-preview-action"
        onClick={event => onPreview(null, event.currentTarget)}>Preview diagram: {detailTarget.title}</button>}
    </section>;
  const initialFragment = ownProp(ownProp(model.reading?.fragments, item.id), activeReadingId);
  const restore = !userSelectedMaterial ? restoreState : null;
  const { register, reader } = outline;
  const documentTitle = taskDocument?.record?.title ?? materialEntries.find(entry => entry.id === activeReadingId)?.fileName;
  const registerDocument = useCallback(document => register(document && {
    ...document, documentTitle, materialPanelId, materialId: activeReadingId, fragment: initialFragment, restore,
  }), [register, documentTitle, materialPanelId, activeReadingId, initialFragment, restore]);
  const current = reader?.materialPanelId === materialPanelId && reader.materialId === activeReadingId;
  const missing = current && initialFragment && !reader.target;
  const canReadLinkedMarkdown = canReadLinkedMarkdownBinding(originalBinding);
  const [failedState, setFailedState] = useState(() => ({ binding: originalBinding, ids: new Set() }));
  const failedLinkedMarkdownIds = failedState.binding === originalBinding ? failedState.ids : null;
  const handleLinkedMarkdownStatus = useCallback((materialId, status) => {
    setFailedState(prev => {
      const currentFailed = prev.binding === originalBinding ? prev.ids : new Set();
      if (status === 'error') {
        if (currentFailed.has(materialId)) return prev.binding === originalBinding ? prev : { binding: originalBinding, ids: currentFailed };
        const next = new Set(currentFailed);
        next.add(materialId);
        return { binding: originalBinding, ids: next };
      }
      if (!currentFailed.has(materialId)) return prev.binding === originalBinding ? prev : { binding: originalBinding, ids: currentFailed };
      const next = new Set(currentFailed);
      next.delete(materialId);
      return { binding: originalBinding, ids: next };
    });
  }, [originalBinding]);
  const hasMaterials = readingIds.length > 0;
  const secondaryFallbackNeeded = isCardFaceFallbackNote({ model, focusKind: focus.kind, item }) && Boolean(
    activeReadingFile
    && isLinkedMarkdown(activeReadingFile)
    && (!canReadLinkedMarkdown || failedLinkedMarkdownIds?.has(activeReadingId)),
  );
  const onPrimaryOrFallback = !hasMaterials
    || activeReadingId === primaryId
    || secondaryFallbackNeeded;
  const showNote = !taskPreview && Boolean(textField(item.body)) && onPrimaryOrFallback && !hasRedundantCardFaceNote({
    model,
    focusKind: focus.kind,
    item,
    readingIds,
    canReadLinkedMarkdown,
    failedLinkedMarkdownIds,
  });
  const noteContent = focus.kind === 'edge'
    ? <RelationshipBody body={item.body} bodyFormat={item.bodyFormat} />
    : <NodeNoteBody item={item} model={model} />;
  const { citedSources, attachedCitedCount, sourceCount } = itemSources(model.reading, readingIds, item);
  const activeMaterialIndex = Math.max(0, materialEntries.findIndex(entry => entry.id === activeReadingId));
  return <div className="lm-inspector-content">
    {activeReadingFile && <MaterialProvenance
      key={activeReadingId}
      file={activeReadingFile}
      id={activeReadingId}
      binding={originalBinding}
    />}
    {!taskPreview && materialEntries.length > 1 && <section className="lm-attached-files" data-card-section="files" data-collapsed={filesHidden ? 'true' : undefined} aria-label="Attached files">
      <button
        type="button"
        className="lm-attached-files-toggle"
        aria-expanded={!filesHidden}
        aria-controls={filesHidden ? undefined : filesListId}
        onClick={onToggleFiles}
      >
        <span className="lm-attached-files-caret" aria-hidden="true">{filesHidden ? '▸' : '▾'}</span>
        <strong>Attached files · {materialEntries.length}</strong>
        <span className="lm-attached-files-pos">{activeMaterialIndex + 1} / {materialEntries.length}</span>
      </button>
      {!filesHidden && <ul id={filesListId} className="lm-attached-files-list">
        {materialEntries.map(entry => {
          const active = entry.id === activeReadingId;
          return <li key={entry.id}>
            <button
              type="button"
              className="lm-attached-file"
              data-attached-file={entry.id}
              aria-current={active ? 'true' : undefined}
              title={entry.displayPath}
              onClick={() => onSelectMaterial?.(entry.id)}
            >
              <span className="lm-attached-file-label">
                <span className="lm-attached-file-name">{entry.fileName}</span>
                {entry.dirPath && <span className="lm-attached-file-dir">{entry.dirPath}</span>}
              </span>
              <span className="lm-attached-file-kind">{entry.kindTag}</span>
            </button>
          </li>;
        })}
      </ul>}
    </section>}
    {missing && <p className="lm-material-notice" role="status">Section “{initialFragment}” was not found in this document.</p>}
    {showNote && (hasMaterials
      ? <blockquote className="lm-author-note" data-card-section="note" data-has-materials="true" data-collapsed={notesHidden ? 'true' : undefined}>
        <button
          type="button"
          className="lm-author-note-toggle"
          aria-expanded={!notesHidden}
          aria-controls={notesHidden ? undefined : noteBodyId}
          onClick={onToggleNotes}
        >
          <span className="lm-author-note-caret" aria-hidden="true">{notesHidden ? '▸' : '▾'}</span>
          <strong>Note</strong>
        </button>
        {!notesHidden && <div id={noteBodyId} className="lm-author-note-body">
          {noteContent}
        </div>}
      </blockquote>
      : <div className="lm-note-primary" data-card-section="note">
        {noteContent}
      </div>)}
    <MarkdownReader.Provider value={registerDocument}>
      {taskPreview ? <section className="lm-card-section lm-reading-files" aria-label="Reading materials">
        <TaskDocument task={taskPreview} document={taskDocument} />
      </section> : <ReadingFiles file={activeReadingFile} id={activeReadingId}
        binding={originalBinding} assetUrls={assetUrls}
        onLinkedMarkdownStatus={handleLinkedMarkdownStatus}
        onOpenCanvas={onOpenCanvas ? (canvasId, file) => onOpenCanvas(canvasId, { file, focus }) : undefined}
        onPreview={onPreview} onPreviewHtml={onPreviewHtml}
      />}
    </MarkdownReader.Provider>
    {hasGovernance && <AdrDecisions
      item={item}
      model={model}
      assetUrls={assetUrls}
      binding={originalBinding}
      decisionsHidden={decisionsHidden}
      onToggleDecisions={onToggleDecisions}
      expandedAdrId={expandedAdrId}
      onToggleAdr={onToggleAdr}
      ownsOutline={!activeReadingFile && !taskPreview}
      outline={outline}
      adrPanelId={adrPanelId}
      restore={!userToggledAdr ? restoreState : null}
    />}
    {item.status === 'proposed' && <p className="lm-proposal-note">Proposed: a proposal whose implementation is not established by the cited sources. Its task and author are not recorded in this model. {sourceCount > 0 && <button type="button" className="lm-proposal-source" onClick={() => {
      const sources = sourceRef.current;
      if (sources) { sources.open = true; sources.querySelector('summary').focus(); }
    }}>Sources ↓</button>}</p>}
    {detailsAction}
    {sourceCount > 0 && <details ref={sourceRef} className="lm-card-section lm-evidence-section" data-card-section="sources" key={`${focus.kind}:${item.id}`}>
      <summary>Sources · {sourceCount}</summary>
      <CitedSources sources={citedSources} binding={originalBinding} />
      <SourceEvidence key={`${focus.kind}:${item.id}`} ids={item.evidence} indexes={indexes} originalBinding={originalBinding} initiallyExpanded={restoreState?.sourceExpanded} showEmpty={citedSources.length === 0} />
      {attachedCitedCount > 0 && <p className="lm-cited-attached-note">{attachedSourcesNote(attachedCitedCount)}</p>}
    </details>}
    </div>;
}
