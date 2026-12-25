import { ControlIcon, RailToggle } from './ControlIcon.jsx';
import { SaveStatus, UnsavedChanges } from './SaveStatus.jsx';
import { snapshotEditScene } from './editHandoff.js';
import { SavedDiagramLink, savedDiagramAddress } from './SavedDiagramLink.jsx';
import { ViewerSettings } from './ViewerSettings.jsx';
import { ViewerHeader } from './ViewerHeader.jsx';
import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, useId } from 'react';
import { inspectSavedSemanticScene, resolveSavedSemanticSelection } from '../adapter/index.js';
import { loadChainBundleForRebuild } from '../bundle/chain.js';
import { generateInstallation, openChainBundle } from './chainInstallation.js';
import { createChainEditorSession } from './chainEditorSession.js';
import { ProjectLocation } from './ProjectLocation.jsx';
import { PathActionButtons } from './PathActions.jsx';
import { ProjectRail } from './ProjectRail.jsx';
import { chainDetailTargets, destinationTitle, qualifiedDetailTargets } from './projectNavigation.js';
import * as DiagramViewerModule from './DiagramViewer.jsx';
import { RegenerationComparison } from './RegenerationComparison.jsx';
import { cameraFromAppState, createViewChainState } from './viewChainState.js';
import { attachFileErrorContext, errorHint, targetFilePath } from './fileError.js';
import { LOCUS_MAP_VERSION } from './version.js';
import './theme.css';
import './viewChain.css';

const { DiagramViewer, EmbeddedExcalidrawEditor } = DiagramViewerModule;
const EMPTY_ASSETS = Object.freeze({});

function writeLockMessage({ readOnlyReason, readOnlyLock }) {
  const { pid, role, createdAt, stale } = readOnlyLock ?? {};
  const safePid = Number.isInteger(pid) && pid > 0 ? pid : null;
  const safeRole = typeof role === 'string' && role.trim() ? role : null;
  const date = typeof createdAt === 'string' ? new Date(createdAt) : null;
  const since = date && Number.isFinite(date.getTime()) ? `since ${date.toLocaleString()}` : null;
  const details = [safePid && `PID ${safePid}`, safeRole, since].filter(Boolean).join(' · ');
  const owner = details ? ` (${details})` : '';
  return stale === true
    ? `The recorded process${owner} is no longer running. Remove the stale lock file, then retry.`
    : `${typeof readOnlyReason === 'string' ? readOnlyReason : 'The document is open for writing in another viewer.'}${details ? ` Owner${owner}.` : ''}`;
}

export function FileMessage({ error, onOpenLatest, rebuildAvailable, busy, onRebuild, onDismiss }) {
  const [copyState, setCopyState] = useState('');
  const copyRequestRef = useRef(0);
  const filePath = error?.filePath;
  useEffect(() => {
    copyRequestRef.current++;
    setCopyState('');
    return () => { copyRequestRef.current++; };
  }, [error]);
  useEffect(() => {
    if (copyState !== 'Copied') return;
    const timer = setTimeout(() => setCopyState(''), 1600);
    return () => clearTimeout(timer);
  }, [copyState]);
  if (!error) return null;
  const cause = error.diagnostics?.[0] ?? error;
  const message = cause.message || error.message;
  const hint = errorHint(error, cause) ?? '';
  const copyPath = async () => {
    if (!filePath) return;
    const requestId = ++copyRequestRef.current;
    try {
      if (typeof navigator === 'undefined' || typeof navigator.clipboard?.writeText !== 'function') {
        throw new Error('Clipboard unavailable');
      }
      await navigator.clipboard.writeText(filePath);
      if (copyRequestRef.current === requestId) setCopyState('Copied');
    } catch {
      if (copyRequestRef.current === requestId) setCopyState('Select path to copy');
    }
  };
  const hintText = hint && !message?.includes(hint) ? `${/[.!?]$/u.test(String(message ?? '').trim()) ? ' ' : '. '}${hint}` : '';
  return <div className="lm-chain-file-message" role="alert">
    <div className="lm-chain-file-message-body">
      <span className="lm-chain-file-message-text">
        <strong>Chain file action failed.</strong> {error.code ? `${error.code}: ` : ''}{message}{hintText}
      </span>
      {filePath && <div className="lm-chain-file-path">
        <code title={filePath}>{filePath}</code>
        <button type="button" className="lm-chain-copy-path" aria-label="Copy file path" onClick={copyPath}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="13" rx="2" /><path d="M15 8V4H4v12h4" /></svg>
          <span>{copyState === 'Copied' ? 'Copied' : 'Copy'}</span>
        </button>
        {copyState && copyState !== 'Copied' && <span className="lm-chain-copy-status" role="status">{copyState}</span>}
      </div>}
    </div>
    <div className="lm-chain-file-message-actions">
      {onOpenLatest && <button type="button" disabled={busy} onClick={onOpenLatest}>Open latest version</button>}
      {rebuildAvailable && <button type="button" disabled={busy} onClick={onRebuild}>Rebuild from model</button>}
      <button type="button" onClick={onDismiss}>Dismiss</button>
    </div>
  </div>;
}

function detachDocumentAddress() {
  const address = new URL(window.location.href);
  address.searchParams.delete('document');
  address.searchParams.delete('view');
  address.searchParams.delete('example');
  address.hash = '';
  window.history.replaceState(window.history.state, '', address);
}

async function openBoundDocument(documentClient, saved) {
  const installation = await openChainBundle(saved.bundle);
  if (documentClient.viewId && !installation.chain.views.some(view => view.id === documentClient.viewId)) {
    installation.dispose();
    throw new Error('This saved document has no view with the requested ID.');
  }
  return { ...installation, binding: {
    client: documentClient, revision: saved.revision, path: saved.path, documentPath: saved.documentPath,
    originals: saved.originals, originalReveals: saved.originalReveals,
    colocatedMaterialIds: saved.colocatedMaterialIds,
    sourceFiles: saved.sourceFiles, sourceActions: saved.sourceActions, fileManagerName: saved.fileManagerName,
    originalHtmlUrls: saved.originalHtmlUrls, originalHtmlFrameUrls: saved.originalHtmlFrameUrls,
    originalHtmlMeta: saved.originalHtmlMeta, shared: saved.shared === true,
    linkedMarkdownAvailable: saved.linkedMarkdownAvailable,
    writable: documentClient.canWrite && !saved.readOnly, comparison: saved.comparison,
  } };
}

/** Admit the whole document before replacing the current interface installation. */
export function ViewChainViewer({ model, chain, assets = EMPTY_ASSETS, documentClient, initialError, onReady }) {
  const [installed, setInstalled] = useState(null);
  const [error, setError] = useState(initialError ?? null);
  const [rebuildInput, setRebuildInput] = useState(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef(null);
  const requestRef = useRef(0);
  const installationIdRef = useRef(0);
  const retainedRef = useRef(null);

  const install = useCallback(next => {
    setInstalled({ ...next, installationId: ++installationIdRef.current });
    setError(null);
    setRebuildInput(null);
  }, []);

  useEffect(() => {
    const previous = retainedRef.current;
    retainedRef.current = installed;
    // Resetting a manual import reuses its asset URLs in a fresh editor.
    if (previous && previous.dispose !== installed?.dispose) previous.dispose?.();
  }, [installed]);
  useEffect(() => () => {
    requestRef.current++;
    retainedRef.current?.dispose?.();
  }, []);

  useEffect(() => {
    if (!documentClient && (!model || !chain)) return;
    const request = ++requestRef.current;
    setBusy(true);
    let saved;
    const prepare = documentClient ? (async () => {
      saved = await documentClient.read();
      return openBoundDocument(documentClient, saved);
    })() : generateInstallation(model, chain, assets);
    prepare.then(next => {
      if (request !== requestRef.current) next.dispose();
      else install(next);
    }).catch(failure => {
      if (request === requestRef.current) {
        setError(attachFileErrorContext(failure, saved?.documentPath ?? saved?.path ?? documentClient?.path));
      }
    }).finally(() => {
      if (request === requestRef.current) setBusy(false);
    });
    return () => { if (request === requestRef.current) requestRef.current++; };
  }, [model, chain, assets, documentClient, install]);

  const discard = async (session, viewId, editor) => {
    if (busy || session.pendingSave) return;
    if (!editor?.capture()) {
      setError(new Error('Finish the current edit before discarding changes.'));
      return;
    }
    const client = installed.binding?.client;
    if (!client) {
      // Imports have no writer. Remount from the immutable installation.
      install({ ...installed, startView: viewId });
      return;
    }
    const request = ++requestRef.current;
    const version = session.version, write = session.latestWrite;
    setBusy(true);
    try {
      const next = await openBoundDocument(client, await client.read());
      if (request !== requestRef.current) { next.dispose(); return; }
      if (!editor.capture() || version !== session.version || session.latestWrite !== write || session.pendingSave || !next.scenes.has(viewId)) {
        next.dispose();
        throw new Error('The draft or view changed while reopening. Review your changes and try again.');
      }
      install({ ...next, startView: viewId });
    } catch (failure) {
      if (request === requestRef.current) setError(attachFileErrorContext(failure, installed.binding.path));
    } finally {
      if (request === requestRef.current) setBusy(false);
    }
  };

  const openFile = useCallback(async file => {
    if (!file) return;
    const request = ++requestRef.current;
    let bytes;
    setBusy(true);
    try {
      bytes = new Uint8Array(await file.arrayBuffer());
      const next = { ...await openChainBundle(bytes), fileName: file.name };
      if (request !== requestRef.current) next.dispose();
      else { detachDocumentAddress(); install(next); }
    } catch (failure) {
      if (request === requestRef.current) {
        setError(attachFileErrorContext(failure, file.name));
        setRebuildInput(bytes && failure?.code === 'UNSUPPORTED_MAPPING_VERSION' && failure.rebuildAvailable
          ? { bytes, fileName: file.name }
          : null);
      }
    } finally {
      if (request === requestRef.current) setBusy(false);
    }
  }, [install]);

  const rebuild = useCallback(async () => {
    if (!rebuildInput) return;
    const request = ++requestRef.current;
    setBusy(true);
    try {
      const source = await loadChainBundleForRebuild(rebuildInput.bytes);
      const next = { ...await generateInstallation(source.model, source.chain, source.assets, source.canvases), fileName: rebuildInput.fileName };
      if (request !== requestRef.current) next.dispose();
      else { detachDocumentAddress(); install(next); }
    } catch (failure) {
      if (request === requestRef.current) setError(attachFileErrorContext(failure, rebuildInput.fileName));
    } finally {
      if (request === requestRef.current) setBusy(false);
    }
  }, [rebuildInput, install]);

  const dismissError = () => { setError(null); setRebuildInput(null); };
  return <div className="lm-chain-host">
    <input ref={inputRef} className="lm-chain-file-input" type="file" accept=".json,.locus-map.json,application/json" aria-label="Choose a chain file"
      onChange={event => { const [file] = event.target.files || []; event.target.value = ''; openFile(file); }} />
    {installed
      ? <InstalledViewChain key={installed.installationId} installation={installed} onReady={onReady} onDiscard={discard}
        busy={busy} fileError={error} rebuildAvailable={Boolean(rebuildInput)} onOpen={() => inputRef.current?.click()}
        onRebuild={rebuild} onDismissError={dismissError} onFileError={failure => {
          if (installed.installationId === installationIdRef.current) { setError(failure); setRebuildInput(null); }
        }} />
      : <div className="lm-chain-startup-shell">
        <ViewerHeader>
          <div className="lm-chain-brand">Locus Map</div>
        </ViewerHeader>
        <div className="lm-chain-startup">
          <FileMessage error={error} rebuildAvailable={Boolean(rebuildInput)} busy={busy} onRebuild={rebuild} onDismiss={dismissError} />
          {!error && <div className="lm-empty" role="status">{busy ? 'Opening map…' : 'Open a saved project map.'}</div>}
          <button type="button" disabled={busy} onClick={() => inputRef.current?.click()}>Open chain file</button>
        </div>
      </div>}
  </div>;
}

export function InstalledViewChain({ installation, busy, fileError, rebuildAvailable, onOpen, onRebuild, onDismissError, onFileError, onReady,
  editorSession, stage, project, onDiscard }) {
  const startView = stage?.viewId ?? installation.startView ?? installation.binding?.client?.viewId ?? installation.chain.rootViewId;
  const controller = useMemo(() => createViewChainState(installation.chain, startView), [installation, startView]);
  const session = useMemo(() => editorSession ?? createChainEditorSession(installation), [installation, editorSession]);
  const { saving, saveStatus, writeBlocked, comparison, dirty } = useSyncExternalStore(session.subscribe, session.snapshot, session.snapshot);
  const api = useRef(null);
  const editor = useRef(null);
  const canvasApiRef = useRef(null);
  const canvasEditorRef = useRef(null);
  const canvasStatusRef = useRef('idle');
  const canvasTransitionRef = useRef(0);
  const [openCanvas, setOpenCanvas] = useState(null);
  const openCanvasRef = useRef(null);
  openCanvasRef.current = openCanvas;
  const [viewId, setViewId] = useState(startView);
  const [scene, setScene] = useState(() => session.scenes.get(startView));
  const [initialCamera, setInitialCamera] = useState(stage?.camera ?? null);
  const [statusTarget, setStatusTarget] = useState(null);
  const [inspectActionTarget, setInspectActionTarget] = useState(null);
  const [promptTarget, setPromptTarget] = useState(null);
  const [inspectedNode, setInspectedNode] = useState();
  const [localRailOpen, setLocalRailOpen] = useState(() => installation.chain.views.length > 1 && window.innerWidth > 1024);
  const railOpen = project?.route ? project.railOpen : localRailOpen;
  const navigationId = useId(), toolbarId = useId();
  const [toolbarTarget, setToolbarTarget] = useState(null);
  const viewById = useMemo(() => new Map(installation.chain.views.map(view => [view.id, view])), [installation]);
  const view = viewById.get(viewId);
  const activeMember = project?.route && project.catalog?.documents?.find(doc => doc.id === project.route.map);
  const sourcePath = activeMember?.sourcePath ?? installation.binding?.sourcePath;
  const editSource = useMemo(() => ({
    scene: installation.scenes.get(viewId),
    readDraft: () => session.scenes.get(viewId),
    library: Boolean(project?.catalog?.library),
    revision: { opened: installation.binding?.revision, known: () => session.savedRevision },
    target: { document: installation.binding?.path ?? installation.fileName, sourcePath, modelId: installation.model.id,
      projectId: project?.catalog?.project, mapId: project?.route?.map, viewId, title: view.title },
  }), [installation, session, sourcePath, viewId, view.title, project?.catalog?.library, project?.catalog?.project, project?.route?.map]);
  useEffect(() => {
    if (stage || !dirty) return; // Project navigation already owns its unload guard.
    const warn = event => { event.preventDefault(); event.returnValue = true; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [Boolean(stage), dirty]);
  const layoutDiagnostics = installation.layoutDiagnostics?.get(viewId) || [];
  const inspectInstalledScene = useCallback((viewModel, candidate) => inspectSavedSemanticScene(viewModel, candidate, {
    baselineScene: installation.scenes.get(viewId),
    sourceDescription: installation.model.description,
  }), [viewId, installation]);
  const resolveInstalledSelection = useCallback((viewModel, candidate, selectedIds) => resolveSavedSemanticSelection(viewModel, candidate, selectedIds, {
    baselineScene: installation.scenes.get(viewId),
    sourceDescription: installation.model.description,
  }), [viewId, installation]);
  const navigation = useMemo(() => controller.navigationRows.map(({ viewId, depth }) => ({
    view: viewById.get(viewId), depth,
  })), [controller, viewById]);
  const detailTargets = useMemo(() => project?.route
    ? qualifiedDetailTargets(project.catalog, project.route, installation, project.returnTo?.route)
    : chainDetailTargets(installation.chain, viewId), [installation, viewId, project?.catalog, project?.route, project?.returnTo?.route]);
  const currentCamera = useCallback(() => cameraFromAppState(api.current?.getAppState()), []);
  const activeCanvas = openCanvas ? installation.canvases?.get?.(openCanvas.canvasId) ?? null : null;
  const canvasOpen = Boolean(openCanvas && activeCanvas);
  const canvasLocked = Boolean(canvasOpen && openCanvas.status !== 'ready');
  const markCanvasStatus = (transitionId, nextStatus) => {
    setOpenCanvas(prev => prev && prev.transitionId === transitionId && prev.status !== nextStatus
      ? { ...prev, status: nextStatus }
      : prev);
  };
  const activeCanvasView = activeCanvas?.format === 'locus-map' && openCanvas?.viewId
    ? activeCanvas.chain.views.find(item => item.id === openCanvas.viewId) ?? null
    : null;
  const canvasAttachments = useMemo(() => {
    if (!installation.canvases?.size) return null;
    const merged = new Map();
    for (const [id, entry] of installation.canvases.entries()) {
      if (entry.format === 'locus-map') {
        const rootViewId = entry.chain?.rootViewId;
        const draftScene = rootViewId ? session.getCanvasScene?.(id, rootViewId) : undefined;
        const scenes = new Map(entry.scenes);
        if (rootViewId && draftScene) scenes.set(rootViewId, draftScene);
        merged.set(id, {
          ...entry,
          viewId: rootViewId,
          model: entry.projected?.get?.(rootViewId) ?? entry.model,
          scene: draftScene ?? entry.scenes?.get?.(rootViewId),
          scenes,
        });
      } else if (entry.format === 'excalidraw') {
        const draftDrawing = session.getCanvasDrawing?.(id);
        merged.set(id, {
          ...entry,
          drawing: draftDrawing ?? entry.drawing,
        });
      } else {
        merged.set(id, entry);
      }
    }
    return merged;
  }, [installation, session, openCanvas]);
  const projectResolveDetailPreview = project?.resolveDetailPreview;
  const projectRouteMap = project?.route?.map;
  const resolveDetailPreview = useCallback(async target => {
    if (!target || target.disabled) return null;
    const destination = target.destination;
    if (destination?.to && projectRouteMap && destination.to.map !== projectRouteMap) {
      return projectResolveDetailPreview ? projectResolveDetailPreview(target) : null;
    }
    const targetViewId = destination?.to?.view ?? target.viewId;
    if (!targetViewId) return null;
    const targetModel = installation.projected.get(targetViewId);
    const targetScene = session.scenes.get(targetViewId) ?? installation.scenes.get(targetViewId);
    if (!targetModel || !targetScene) return null;
    return {
      format: 'locus-map',
      model: targetModel,
      scene: targetScene,
      assetUrls: installation.assetUrls,
      title: target.title,
    };
  }, [installation, session, projectResolveDetailPreview, projectRouteMap]);
  const openCanvasAttachment = useCallback(async (canvasId, context) => {
    const target = installation.canvases?.get?.(canvasId);
    if (!target) return;
    if (editor.current && !await editor.current.flush()) {
      onFileError?.(editor.current.lastError?.() ?? new Error('Finish the current edit before opening the canvas.'));
      return;
    }
    const parentCamera = currentCamera();
    const targetViewId = target.format === 'locus-map' ? target.chain.rootViewId : null;
    const file = context?.file
      ?? Object.values(installation.model.reading?.files ?? {}).find(item => item.kind === 'canvas' && item.canvasId === canvasId)
      ?? null;
    const targetController = target.format === 'locus-map' ? createViewChainState(target.chain, targetViewId) : null;
    const title = file?.title || file?.name
      || (target.format === 'locus-map' ? target.model?.title : null) || canvasId;
    const returnLabelTitle = view?.title || installation.model.title;
    canvasEditorRef.current = null;
    canvasApiRef.current = null;
    canvasStatusRef.current = 'loading';
    setOpenCanvas({
      transitionId: ++canvasTransitionRef.current,
      status: 'loading',
      canvasId,
      title,
      file,
      controller: targetController,
      viewId: targetViewId,
      initialCamera: null,
      scene: target.format === 'locus-map'
        ? (session.getCanvasScene?.(canvasId, targetViewId) ?? target.scenes.get(targetViewId))
        : null,
      restoreDraft: target.format === 'locus-map'
        ? Boolean(session.hasCanvasChanged?.(canvasId, targetViewId))
        : false,
      drawing: target.format === 'excalidraw'
        ? (session.getCanvasDrawing?.(canvasId) ?? target.drawing)
        : null,
      returnTo: { viewId, title: returnLabelTitle },
      parentCamera,
    });
  }, [installation, session, currentCamera, view, viewId, onFileError]);
  const closeOpenCanvas = useCallback(async () => {
    if (canvasEditorRef.current && !await canvasEditorRef.current.flush()) {
      onFileError?.(canvasEditorRef.current.lastError?.() ?? new Error('Finish the current edit before returning to the parent diagram.'));
      return;
    }
    canvasTransitionRef.current++;
    canvasEditorRef.current = null;
    canvasApiRef.current = null;
    canvasStatusRef.current = 'idle';
    openCanvasRef.current = null;
    setOpenCanvas(null);
    requestAnimationFrame(() => {
      api.current?.refresh?.();
      editor.current?.focus?.();
    });
  }, [onFileError]);
  const backInOpenCanvas = useCallback(async () => {
    const currentOpen = openCanvasRef.current;
    if (!currentOpen?.controller || !activeCanvas || activeCanvas.format !== 'locus-map') return;
    if (canvasEditorRef.current && !await canvasEditorRef.current.flush()) {
      onFileError?.(canvasEditorRef.current.lastError?.() ?? new Error('Finish the current edit before changing views.'));
      return;
    }
    const camera = canvasStatusRef.current === 'ready'
      ? cameraFromAppState(canvasApiRef.current?.getAppState())
      : null;
    if (!currentOpen.controller.back(camera)) return;
    const nextViewId = currentOpen.controller.currentViewId;
    canvasEditorRef.current = null;
    canvasStatusRef.current = 'loading';
    const transitionId = ++canvasTransitionRef.current;
    setOpenCanvas(prev => prev ? {
      ...prev,
      transitionId,
      status: 'loading',
      viewId: nextViewId,
      initialCamera: prev.controller?.cameraFor(nextViewId) ?? null,
      scene: session.getCanvasScene?.(prev.canvasId, nextViewId) ?? activeCanvas.scenes.get(nextViewId),
      restoreDraft: Boolean(session.hasCanvasChanged?.(prev.canvasId, nextViewId)),
    } : prev);
  }, [activeCanvas, session, onFileError]);
  const inspectCanvasScene = useCallback((viewModel, candidate) => {
    if (!activeCanvas || activeCanvas.format !== 'locus-map' || !openCanvas?.viewId) {
      return inspectSavedSemanticScene(viewModel, candidate);
    }
    return inspectSavedSemanticScene(viewModel, candidate, {
      baselineScene: activeCanvas.scenes.get(openCanvas.viewId),
      sourceDescription: activeCanvas.model.description,
    });
  }, [activeCanvas, openCanvas?.viewId]);
  const resolveCanvasSelection = useCallback((viewModel, candidate, selectedIds) => {
    if (!activeCanvas || activeCanvas.format !== 'locus-map' || !openCanvas?.viewId) {
      return resolveSavedSemanticSelection(viewModel, candidate, selectedIds);
    }
    return resolveSavedSemanticSelection(viewModel, candidate, selectedIds, {
      baselineScene: activeCanvas.scenes.get(openCanvas.viewId),
      sourceDescription: activeCanvas.model.description,
    });
  }, [activeCanvas, openCanvas?.viewId]);
  const resolveCanvasDetailPreview = useCallback(async target => {
    if (!activeCanvas || activeCanvas.format !== 'locus-map' || !openCanvas?.canvasId || !target || target.disabled) return null;
    const targetViewId = target.destination?.to?.view ?? target.viewId;
    const targetModel = activeCanvas.projected.get(targetViewId);
    const targetScene = session.getCanvasScene?.(openCanvas.canvasId, targetViewId) ?? activeCanvas.scenes.get(targetViewId);
    if (!targetModel || !targetScene) return null;
    return {
      format: 'locus-map',
      model: targetModel,
      scene: targetScene,
      assetUrls: activeCanvas.assetUrls,
      title: target.title,
    };
  }, [activeCanvas, openCanvas?.canvasId, session]);
  const canvasDetailTargets = useMemo(() => (
    activeCanvas?.format === 'locus-map' && openCanvas?.viewId
      ? chainDetailTargets(activeCanvas.chain, openCanvas.viewId)
      : undefined
  ), [activeCanvas, openCanvas?.viewId]);
  const canvasEditSource = useMemo(() => {
    if (!activeCanvas || activeCanvas.format !== 'locus-map' || !openCanvas?.viewId) return undefined;
    return {
      scene: activeCanvas.scenes.get(openCanvas.viewId),
      readDraft: () => session.getCanvasScene(openCanvas.canvasId, openCanvas.viewId),
      library: Boolean(project?.catalog?.library),
      revision: { opened: installation.binding?.revision, known: () => session.savedRevision },
      target: {
        document: installation.binding?.path ?? installation.fileName,
        ...(project?.catalog?.project ? { projectId: project.catalog.project } : {}),
        ...(project?.route?.map ? { mapId: project.route.map } : {}),
        canvasId: openCanvas.canvasId,
        ...(openCanvas.file?.name ? { attachment: openCanvas.file.name } : {}),
        ...(openCanvas.file?.sourcePath ? { sourcePath: openCanvas.file.sourcePath } : {}),
        modelId: activeCanvas.model.id,
        viewId: openCanvas.viewId,
        title: activeCanvasView?.title || openCanvas.title,
      },
    };
  }, [
    activeCanvas,
    session,
    activeCanvasView?.title,
    openCanvas?.canvasId,
    openCanvas?.file?.name,
    openCanvas?.file?.sourcePath,
    openCanvas?.viewId,
    openCanvas?.title,
    installation.binding?.path,
    installation.binding?.revision,
    installation.fileName,
    project?.catalog?.project,
    project?.catalog?.library,
    project?.route?.map,
  ]);
  const installView = useCallback(targetViewId => {
    canvasTransitionRef.current++;
    canvasEditorRef.current = null;
    canvasApiRef.current = null;
    canvasStatusRef.current = 'idle';
    openCanvasRef.current = null;
    setOpenCanvas(null);
    editor.current = null;
    setViewId(targetViewId);
    setScene(session.scenes.get(targetViewId));
    setInitialCamera(controller.cameraFor(targetViewId));
  }, [controller, session]);
  const navigateLocal = async change => {
    if (openCanvasRef.current && canvasStatusRef.current === 'loading') {
      onFileError?.(new Error('Wait for the canvas to finish loading before changing views.'));
      return;
    }
    const activeEditor = openCanvasRef.current ? canvasEditorRef.current : editor.current;
    if (activeEditor && !await activeEditor.flush()) {
      onFileError?.(activeEditor.lastError?.() ?? new Error('Finish the current edit before changing views.'));
      return;
    }
    const origin = openCanvasRef.current ? canvasEditorRef.current : editor.current;
    if (origin === activeEditor && change(openCanvasRef.current ? openCanvasRef.current.parentCamera : currentCamera())) installView(controller.currentViewId);
  };
  const navigate = target => navigateLocal(camera => controller.navigate(target, camera));
  const selectView = target => {
    if (project?.route) project.navigate({ map: project.route.map, view: target });
    else navigateLocal(camera => controller.selectView(target, camera));
  };
  const back = () => {
    if (!project?.route && previous) navigateLocal(camera => controller.back(camera));
    else project?.back();
  };
  const save = async ({ copy = false } = {}) => {
    onDismissError();
    if (openCanvasRef.current && (canvasStatusRef.current !== 'ready' || !canvasEditorRef.current)) {
      onFileError?.(new Error(canvasStatusRef.current === 'failed'
        ? 'Return to a loaded view before saving.'
        : 'Wait for the canvas to finish loading before saving.'));
      return;
    }
    const activeEditor = openCanvasRef.current ? canvasEditorRef.current : editor.current;
    if (activeEditor && !await activeEditor.flush()) {
      onFileError?.(activeEditor.lastError?.() ?? new Error('Finish the current edit before saving.'));
      return;
    }
    const { error } = await session.save({ copy });
    if (error) {
      const filePath = openCanvasRef.current ? null : targetFilePath(project?.catalog, project?.route, {
        saved: binding,
        file: installation.fileName ? { name: installation.fileName } : undefined,
      });
      onFileError(attachFileErrorContext(error, filePath));
    }
  };
  const breadcrumb = controller.breadcrumbViewIds;
  const documentTitle = installation.model.title;
  const savedDocument = Boolean(project?.route || installation.binding || installation.fileName);
  const viewTrail = breadcrumb.map((id, index) => <React.Fragment key={id}>
    {index > 0 && <span aria-hidden="true">›</span>}
    {index < breadcrumb.length - 1
      ? <button type="button" title={viewById.get(id).title} onClick={() => selectView(id)}>{viewById.get(id).title}</button>
      : <span aria-current="page" title={view.title}>{view.title}</span>}
  </React.Fragment>);
  const showViewTrail = savedDocument && (breadcrumb.length > 1 || view.title !== documentTitle);
  const locatedNode = project?.route?.node && installation.model.nodes.find(node => node.id === project.route.node);
  const sharedCard = inspectedNode === undefined ? locatedNode : installation.model.nodes.find(node => node.id === inspectedNode);
  const returnTarget = project?.returnTo;
  const returnTitle = returnTarget && destinationTitle(project.catalog.documents.find(doc => doc.id === returnTarget.route.map),
    returnTarget.route.view, returnTarget.title);
  const folder = project?.route && project.contents?.locations.get(project.route.map);
  const isDraft = Boolean(project?.route && project.contents?.isDraft?.has(project.route.map));
  const previous = controller.previousViewId ? viewById.get(controller.previousViewId) : null;

  const workspace = project?.route && project.catalog.workspace;
  const binding = installation.binding;
  const locked = binding && !binding.writable && binding.readOnlyCode === 'DOCUMENT_LOCKED';
  const retryWrite = locked && project?.route && project.canWrite;
  const compactHeader = project?.compactHeader;
  const showLocation = Boolean(binding || project?.libraryActions || compactHeader);
  const fileStatus = saveStatus || (binding?.writable ? 'Saved file' : 'Read-only');
  const childPreviousId = activeCanvas?.format === 'locus-map' ? openCanvas?.controller?.previousViewId : null;
  const childPreviousView = childPreviousId ? activeCanvas.chain.views.find(item => item.id === childPreviousId) ?? null : null;
  const activeCanvasTitle = activeCanvasView?.title || openCanvas?.title;
  const effectiveReturnTarget = canvasOpen
    ? (childPreviousView
      ? { title: childPreviousView.title, onReturn: backInOpenCanvas }
      : { title: openCanvas.returnTo.title, onReturn: closeOpenCanvas })
    : returnTarget
      ? { title: returnTitle, onReturn: () => project.navigate(returnTarget.route) }
      : null;
  const returnLabel = effectiveReturnTarget && `Return to ${effectiveReturnTarget.title}`;
  const sourceBack = effectiveReturnTarget && <button type="button" className="lm-return-source lm-return-pill" title={returnLabel} aria-label={returnLabel}
    onClick={effectiveReturnTarget.onReturn}><ControlIcon name="back" /><span className="lm-return-label">{effectiveReturnTarget.title}</span></button>;
  const downloadLabel = 'Download a copy';

  const changedViews = dirty ? session.dirtyViews() : [];
  const otherViews = changedViews.filter(item => item.canvasId !== openCanvas?.canvasId
    || item.viewId !== (canvasOpen ? activeCanvasView?.id : viewId));
  const currentChanged = otherViews.length < changedViews.length;
  const editedViewTitle = ({ canvasId, viewId }) => {
    if (!canvasId) return viewById.get(viewId)?.title ?? viewId;
    const canvas = installation.canvases.get(canvasId);
    const attachment = Object.values(installation.model.reading?.files ?? {}).find(file => file.canvasId === canvasId);
    const title = attachment?.title || attachment?.name || canvas.model?.title || canvasId;
    const view = canvas.chain?.views.find(item => item.id === viewId);
    return view && view.title !== title ? title + ' / ' + view.title : title;
  };
  const readCanvasHandoff = async () => {
    const editor = canvasEditorRef.current;
    if (!editor || !await editor.flush() || editor !== canvasEditorRef.current) return null;
    return {
      target: { kind: 'sketch', document: binding?.path ?? installation.fileName, canvasId: openCanvas.canvasId,
        title: openCanvas.title, attachment: openCanvas.file?.name, sourcePath: openCanvas.file?.sourcePath },
      before: snapshotEditScene(activeCanvas.drawing),
      after: snapshotEditScene(session.getCanvasDrawing(openCanvas.canvasId)),
    };
  };
  const documentControls = <>
    <nav className="lm-chain-breadcrumb" aria-label={canvasOpen ? 'Canvas title' : savedDocument ? 'Document title' : 'View breadcrumb'}>
      {!showLocation && sourceBack}
      {canvasOpen
        ? <span aria-current="page" title={activeCanvasTitle}>{activeCanvasTitle}</span>
        : savedDocument ? <span aria-current="page" title={documentTitle}>{documentTitle}</span> : viewTrail}
    </nav>
    {project?.libraryWarnings}
    {dirty ? <UnsavedChanges message={saveStatus} count={changedViews.length}
      disabled={saving || busy || canvasLocked || project?.opening}
      onDiscard={onDiscard && (() => onDiscard(session, viewId, canvasOpen ? canvasEditorRef.current : editor.current))}>
      {otherViews.length > 0 && <p>Discard applies to the whole document. Other edited views: {otherViews.map(editedViewTitle).join(', ')}. Open each view to export its edits.</p>}
      {currentChanged && <div className="lm-prompt-target" ref={setPromptTarget} />}
    </UnsavedChanges> : binding && <SaveStatus message={saveStatus} />}
    <div className="lm-shell-controls" id={toolbarId} ref={setToolbarTarget} inert={canvasLocked ? '' : undefined} />
    <div className="lm-chain-actions" role="group" aria-label="Chain file actions">
      {(previous || project?.canBack) && <button className="lm-chain-back lm-icon-button" type="button" title={previous ? `Back to ${previous.title}` : 'Back to previous diagram'} aria-label="Back to previous diagram" onClick={back}><ControlIcon name="back" /></button>}
      <button className="lm-icon-button" type="button" disabled={busy} aria-label="Open chain file" title="Open chain file" onClick={onOpen}><ControlIcon name="open" /></button>
      <button className="lm-icon-button" type="button" disabled={saving || canvasLocked || (!stage && busy) || writeBlocked || (binding && !binding.writable)} aria-label={binding ? 'Save chain file' : downloadLabel}
        title={binding ? (binding.writable ? 'Save chain file' : binding.readOnlyReason || 'Read-only file') : downloadLabel} onClick={save}><ControlIcon name={binding ? 'save' : 'download'} /></button>
      {binding && <button className="lm-icon-button" type="button" disabled={saving || canvasLocked || (!stage && busy)} title={downloadLabel} aria-label={downloadLabel} onClick={() => save({ copy: true })}><ControlIcon name="download" /></button>}
      <SavedDiagramLink key={viewId} group={toolbarId} cardLabel={sharedCard?.label} address={typeof window !== 'undefined' && savedDiagramAddress(window.location, binding, project, viewId, inspectedNode)} dirty={dirty}
        status={binding && fileStatus} readOnlyReason={!binding?.writable && binding?.readOnlyReason} />
    </div>
  </>;

  const documentNotices = <>
  {binding && (binding.readOnlyReason || (writeBlocked && project?.route) || locked) && <div className="lm-save-alert" role="status">
    {locked ? <span>{writeLockMessage(binding)}</span> : binding.readOnlyReason}
    {project?.route && writeBlocked && <button type="button" onClick={() => project.navigate(project.route)}>Reopen file</button>}
    {retryWrite && <button type="button" disabled={project.opening} onClick={project.retryWrite}>Retry write access</button>}
  </div>}
  <div className="lm-scene-warning-target" ref={setStatusTarget} />
  <RegenerationComparison comparison={comparison} candidatePath={installation.binding?.path} />
  <FileMessage error={fileError} onOpenLatest={project?.openLatest} rebuildAvailable={rebuildAvailable} busy={busy} onRebuild={onRebuild} onDismiss={onDismissError} />
  {layoutDiagnostics.length > 0 && <details className="lm-layout-warnings" role="status">
    <summary>Layout warnings ({layoutDiagnostics.length})</summary>
    <ul>{layoutDiagnostics.map((item, index) => <li key={`${item.code}:${item.path}:${index}`}>
      <strong>{item.code}</strong>: {item.message} <code>{item.path}</code>
      {item.baselineDiagnostics?.length > 0 && <ul>{item.baselineDiagnostics.map((cause, causeIndex) =>
        <li key={causeIndex}>{cause.code}: {cause.message} <code>{cause.path}</code></li>)}</ul>}
    </li>)}</ul>
  </details>}
  </>;

  const [locationCopyStatus, setLocationCopyStatus] = useState('');
  useEffect(() => {
    if (!locationCopyStatus) return;
    const timer = setTimeout(() => setLocationCopyStatus(''), 2400);
    return () => clearTimeout(timer);
  }, [locationCopyStatus]);
  const versionBadge = LOCUS_MAP_VERSION
    ? <span className="lm-viewer-version" title={`Locus Map v${LOCUS_MAP_VERSION}`}>v{LOCUS_MAP_VERSION}</span>
    : null;
  const standaloneSettings = !project ? <>{binding && <ViewerSettings
    canWrite={Boolean(binding.writable)}
    workspace={binding.client?.workspaceCredential ? { credential: binding.client.workspaceCredential } : undefined}
  />}{versionBadge}</> : null;

  return <article className="lm-view-chain" data-view-id={viewId} data-map-id={project?.route?.map} data-open-canvas={openCanvas && activeCanvas ? openCanvas.canvasId : undefined}>
    <ViewerHeader>
      {project?.projectTabs ?? <div className="lm-chain-brand">Locus Map</div>}
      {!compactHeader && documentControls}
      {project?.viewerSettings ?? standaloneSettings}
    </ViewerHeader>
    {!showLocation && documentNotices}
    <div className={showLocation ? 'lm-chain-current lm-current-with-location' : 'lm-chain-current'}>
      {showLocation && <div className="lm-document-location">
        {sourceBack}
        {binding && (workspace ? <ProjectLocation workspace={workspace} library={project.catalog.library} folder={folder} isDraft={isDraft}
          documentPath={binding.documentPath} relativePath={binding.path} sourcePath={sourcePath}
          onOpenProject={project.openProjectInZed} onRevealProject={project.revealProjectInFileManager}
          onOpenDocument={project.openMapInZed} onRevealDocument={project.revealMapInFileManager}
          onOpenSource={project.openSourceInZed} onRevealSource={project.revealSourceInFileManager} />
          : <span className="lm-location-item"><code className="lm-location-name lm-location-path" title={binding.path}>{binding.path || folder}</code>
            {binding.path && <PathActionButtons copyValue={binding.path} showTooltips={false} onStatus={setLocationCopyStatus} />}
            {locationCopyStatus && <span className="lm-sr-only" role="status">{locationCopyStatus}</span>}
          </span>)}
        {project?.libraryActions}
      </div>}
      <RailToggle open={railOpen} controls={navigationId} onClick={(project?.route && project.toggleRail) || (() => setLocalRailOpen(value => !value))} />
      {showLocation && <div className="lm-document-chrome">
        {compactHeader && <div className="lm-chain-header lm-document-controls">{documentControls}</div>}
        {documentNotices}
      </div>}
      {railOpen && (project?.route ? <ProjectRail id={navigationId} catalog={project.catalog} route={project.route} active={stage?.active} onNavigate={project.navigate} {...project.libraryRail} />
        : <aside id={navigationId} className="lm-chain-navigation" aria-label="Diagram navigation">
        <div className="lm-rail-heading"><h2>Diagrams</h2><span>{navigation.length} {navigation.length === 1 ? 'diagram' : 'diagrams'}</span></div>
        <nav aria-label="All diagrams">{navigation.map(({ view: candidate, depth }, index) => <button
          key={candidate.id} type="button" data-target-view-id={candidate.id} aria-current={candidate.id === viewId ? 'page' : undefined}
          style={{ '--view-depth': depth }} title={candidate.question} onClick={() => selectView(candidate.id)}>
          <span className="lm-view-number">{String(index + 1).padStart(2, '0')}</span><span><strong>{candidate.title}</strong><small>{candidate.family}</small></span>
        </button>)}</nav>
        <p className="lm-rail-note">Select a diagram to explore it. Use the link in a card’s corner to open its details.</p>
      </aside>)}
      <div className="lm-chain-layout">
        {!canvasOpen && (locatedNode || (showViewTrail && !effectiveReturnTarget)) && <div className="lm-route-context">
          {showViewTrail && !effectiveReturnTarget && <nav className="lm-view-trail" aria-label="View breadcrumb">View: {viewTrail}</nav>}
          {locatedNode && <span role="status" className="lm-located-node" data-node-id={locatedNode.id}>{inspectedNode && inspectedNode !== locatedNode.id ? 'Linked card' : 'Selected card'}: <strong>{locatedNode.label}</strong></span>}
          {locatedNode && <span ref={setInspectActionTarget} />}
        </div>}
        <div className="lm-canvas-stack">
          <div className={canvasOpen ? 'lm-canvas-layer lm-canvas-suspended' : 'lm-canvas-layer'}
            aria-hidden={canvasOpen || undefined} inert={canvasOpen ? '' : undefined}>
            <section className="lm-chain-canvas" aria-label={`${view.title} diagram`}>
              <DiagramViewer editSource={editSource} originalBinding={installation.binding} sourceDescription={installation.model.description} buildProvenance={installation.provenance} model={installation.projected.get(viewId)} scene={scene} readingTree={view.readingTree} initialCamera={initialCamera}
                suspended={canvasOpen} onInspectedNode={project?.route ? setInspectedNode : undefined}
                toolbarTarget={toolbarTarget} statusTarget={statusTarget} inspectActionTarget={inspectActionTarget} promptTarget={promptTarget} assetUrls={installation.assetUrls} detailTargets={detailTargets} inspectorPositions={session.inspectorPositions} onOpenDetails={project?.route ? project.openDetail : navigate}
                canvasAttachments={canvasAttachments} onOpenCanvas={openCanvasAttachment} resolveDetailPreview={resolveDetailPreview}
                inspectScene={inspectInstalledScene} resolveSelection={resolveInstalledSelection} restoreDraft={stage?.restoreDraft ?? scene !== installation.scenes.get(viewId)}
                onReady={value => {
                  api.current = value;
                  if (!stage || stage.active) session.rememberGridDefaults(viewId, value);
                  onReady?.(value);
                }}
                onInstalled={value => {
                  editor.current = value;
                  stage?.onInstalled({
                    ...value,
                    hasOpenCanvas: () => Boolean(openCanvasRef.current),
                    capture: () => {
                      if (!openCanvasRef.current) return value.capture();
                      if (canvasStatusRef.current === 'failed') return true;
                      if (canvasStatusRef.current === 'ready') return canvasEditorRef.current?.capture() ?? false;
                      return false;
                    },
                    flush: async () => {
                      if (!openCanvasRef.current) return value.flush();
                      if (canvasStatusRef.current === 'failed') return true;
                      if (canvasStatusRef.current === 'ready') return canvasEditorRef.current ? canvasEditorRef.current.flush() : false;
                      return false;
                    },
                    lastError: () => {
                      if (!openCanvasRef.current) return value.lastError?.() ?? null;
                      return canvasEditorRef.current?.lastError?.()
                        ?? (canvasStatusRef.current === 'loading' ? new Error('Wait for the canvas to finish loading before changing views.') : null);
                    },
                    prepareLocation: (id, camera) => {
                      const applyParent = value.prepareLocation?.(id, camera);
                      return () => {
                        const wasCanvasOpen = Boolean(openCanvasRef.current);
                        if (wasCanvasOpen) {
                          canvasTransitionRef.current++;
                          canvasEditorRef.current = null;
                          canvasApiRef.current = null;
                          canvasStatusRef.current = 'idle';
                          openCanvasRef.current = null;
                          setOpenCanvas(null);
                        }
                        applyParent?.();
                        requestAnimationFrame(() => {
                          value.api?.refresh?.();
                          if (wasCanvasOpen) value.focus?.();
                        });
                      };
                    },
                    focus: () => (openCanvasRef.current ? canvasEditorRef.current?.focus?.() : value.focus?.()),
                    resizeVisit: () => (openCanvasRef.current ? canvasEditorRef.current?.resizeVisit?.() : value.resizeVisit?.()),
                    cameraForVisit: () => (openCanvasRef.current ? openCanvasRef.current.parentCamera : value.cameraForVisit?.()),
                  });
                }}
                onInstallError={stage?.onInstallError}
                onSceneChange={next => {
                  if (!stage || stage.active) session.change(viewId, next, api.current);
                }} />
            </section>
          </div>
          {canvasOpen && (
            <div className="lm-canvas-layer" inert={canvasLocked ? '' : undefined}>
              <section className="lm-chain-canvas" aria-label={`${activeCanvasTitle} canvas`}>
                {activeCanvas.format === 'locus-map' ? (
                  <DiagramViewer
                    key={`canvas:${openCanvas.canvasId}`}
                    transitioning={canvasLocked}
                    editSource={canvasEditSource}
                    promptTarget={promptTarget}
                    sourceDescription={activeCanvas.model.description}
                    buildProvenance={activeCanvas.provenance}
                    model={activeCanvas.projected.get(openCanvas.viewId)}
                    scene={openCanvas.scene}
                    readingTree={activeCanvasView?.readingTree}
                    initialCamera={openCanvas.initialCamera ?? null}
                    toolbarTarget={toolbarTarget}
                    statusTarget={statusTarget}
                    assetUrls={activeCanvas.assetUrls}
                    detailTargets={canvasDetailTargets}
                    resolveDetailPreview={resolveCanvasDetailPreview}
                    inspectorPositions={session.inspectorPositions}
                    onOpenDetails={async targetView => {
                      if (canvasStatusRef.current !== 'ready') return;
                      const nextViewId = typeof targetView === 'string' ? targetView : targetView?.to?.view;
                      if (!nextViewId || !activeCanvas.scenes.has(nextViewId)) return;
                      if (canvasEditorRef.current && !await canvasEditorRef.current.flush()) {
                        onFileError?.(canvasEditorRef.current.lastError?.() ?? new Error('Finish the current edit before changing views.'));
                        return;
                      }
                      if (canvasStatusRef.current !== 'ready') return;
                      const currentOpen = openCanvasRef.current;
                      if (!currentOpen?.controller) return;
                      const camera = cameraFromAppState(canvasApiRef.current?.getAppState());
                      if (!currentOpen.controller.navigate(nextViewId, camera)) return;
                      canvasEditorRef.current = null;
                      canvasStatusRef.current = 'loading';
                      const transitionId = ++canvasTransitionRef.current;
                      setOpenCanvas(prev => prev ? {
                        ...prev,
                        transitionId,
                        status: 'loading',
                        viewId: nextViewId,
                        initialCamera: prev.controller?.cameraFor(nextViewId) ?? null,
                        scene: session.getCanvasScene?.(prev.canvasId, nextViewId) ?? activeCanvas.scenes.get(nextViewId),
                        restoreDraft: Boolean(session.hasCanvasChanged?.(prev.canvasId, nextViewId)),
                      } : prev);
                    }}
                    inspectScene={inspectCanvasScene}
                    resolveSelection={resolveCanvasSelection}
                    restoreDraft={Boolean(openCanvas.restoreDraft)}
                    onReady={value => {
                      if (openCanvasRef.current?.transitionId !== openCanvas.transitionId || canvasTransitionRef.current !== openCanvas.transitionId) return;
                      canvasApiRef.current = value;
                    }}
                    onInstalled={value => {
                      if (openCanvasRef.current?.transitionId !== openCanvas.transitionId || canvasTransitionRef.current !== openCanvas.transitionId) return;
                      canvasEditorRef.current = value;
                      canvasApiRef.current = value.api;
                      canvasStatusRef.current = 'ready';
                      markCanvasStatus(openCanvas.transitionId, 'ready');
                    }}
                    onInstallError={failure => {
                      if (openCanvasRef.current?.transitionId !== openCanvas.transitionId || canvasTransitionRef.current !== openCanvas.transitionId) return;
                      canvasEditorRef.current = null;
                      canvasApiRef.current = null;
                      canvasStatusRef.current = 'failed';
                      markCanvasStatus(openCanvas.transitionId, 'failed');
                      onFileError?.(failure);
                    }}
                    onSceneChange={next => {
                      if (openCanvasRef.current?.transitionId !== openCanvas.transitionId || canvasTransitionRef.current !== openCanvas.transitionId || canvasStatusRef.current === 'failed') return;
                      session.changeCanvasScene?.(openCanvas.canvasId, openCanvas.viewId, next, canvasApiRef.current);
                    }}
                  />
                ) : (
                  <EmbeddedExcalidrawEditor
                    key={`canvas:${openCanvas.canvasId}`}
                    drawing={openCanvas.drawing}
                    promptTarget={promptTarget} readHandoff={readCanvasHandoff}
                    title={openCanvas.title}
                    toolbarTarget={toolbarTarget}
                    onHydrated={hydratedJson => {
                      if (openCanvasRef.current?.transitionId !== openCanvas.transitionId || canvasTransitionRef.current !== openCanvas.transitionId) return;
                      session.rememberCanvasDrawingBaseline?.(openCanvas.canvasId, hydratedJson);
                    }}
                    onChangeDrawing={nextJson => {
                      if (openCanvasRef.current?.transitionId !== openCanvas.transitionId || canvasTransitionRef.current !== openCanvas.transitionId || canvasStatusRef.current === 'failed') return;
                      session.changeCanvasDrawing?.(openCanvas.canvasId, nextJson);
                    }}
                    onEditor={value => {
                      if (openCanvasRef.current?.transitionId !== openCanvas.transitionId || canvasTransitionRef.current !== openCanvas.transitionId) return;
                      canvasEditorRef.current = value;
                      canvasApiRef.current = value?.api ?? null;
                      if (value) {
                        canvasStatusRef.current = 'ready';
                        markCanvasStatus(openCanvas.transitionId, 'ready');
                      } else if (canvasStatusRef.current === 'ready') {
                        canvasStatusRef.current = 'loading';
                        markCanvasStatus(openCanvas.transitionId, 'loading');
                      }
                    }}
                    onError={failure => {
                      if (openCanvasRef.current?.transitionId !== openCanvas.transitionId || canvasTransitionRef.current !== openCanvas.transitionId) return;
                      if (!canvasEditorRef.current) {
                        canvasStatusRef.current = 'failed';
                        markCanvasStatus(openCanvas.transitionId, 'failed');
                      }
                      onFileError?.(failure);
                    }}
                  />
                )}
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  </article>;
}

export default ViewChainViewer;
