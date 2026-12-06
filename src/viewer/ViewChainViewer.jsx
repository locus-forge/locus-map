import { ControlIcon, RailToggle } from './ControlIcon.jsx';
import { SavedDiagramLink, savedDiagramAddress } from './SavedDiagramLink.jsx';
import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, useId } from 'react';
import { inspectSavedSemanticScene, resolveSavedSemanticSelection } from '../adapter/index.js';
import { loadChainBundleForRebuild } from '../bundle/chain.js';
import { generateInstallation, openChainBundle } from './chainInstallation.js';
import { createChainEditorSession } from './chainEditorSession.js';
import { ProjectLocation } from './ProjectLocation.jsx';
import { ProjectRail } from './ProjectRail.jsx';
import { chainDetailTargets, destinationTitle, qualifiedDetailTargets } from './projectNavigation.js';
import { DiagramViewer } from './DiagramViewer.jsx';
import { RegenerationComparison } from './RegenerationComparison.jsx';
import { cameraFromAppState, createViewChainState } from './viewChainState.js';
import './theme.css';
import './viewChain.css';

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

export function FileMessage({ error, rebuildAvailable, busy, onRebuild, onDismiss }) {
  if (!error) return null;
  const message = error.diagnostics?.[0]?.message || error.message;
  return <div className="lm-chain-file-message" role="alert">
    <span><strong>Chain file action failed.</strong> {error.code ? `${error.code}: ` : ''}{message}</span>
    {rebuildAvailable && <button type="button" disabled={busy} onClick={onRebuild}>Rebuild from model</button>}
    <button type="button" onClick={onDismiss}>Dismiss</button>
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
    if (previous && previous !== installed) previous.dispose?.();
  }, [installed]);
  useEffect(() => () => {
    requestRef.current++;
    retainedRef.current?.dispose?.();
  }, []);

  useEffect(() => {
    if (!documentClient && (!model || !chain)) return;
    const request = ++requestRef.current;
    setBusy(true);
    const prepare = documentClient ? (async () => {
      const saved = await documentClient.read();
      const installation = await openChainBundle(saved.bundle);
      if (documentClient.viewId && !installation.chain.views.some(view => view.id === documentClient.viewId)) {
        installation.dispose();
        throw new Error('This saved document has no view with the requested ID.');
      }
      return { ...installation, binding: {
        client: documentClient, revision: saved.revision, path: saved.path, originals: saved.originals, originalReports: saved.originalReports,
        writable: documentClient.canWrite && !saved.readOnly, comparison: saved.comparison,
      } };
    })() : generateInstallation(model, chain, assets);
    prepare.then(next => {
      if (request !== requestRef.current) next.dispose();
      else install(next);
    }).catch(failure => {
      if (request === requestRef.current) setError(failure);
    }).finally(() => {
      if (request === requestRef.current) setBusy(false);
    });
    return () => { if (request === requestRef.current) requestRef.current++; };
  }, [model, chain, assets, documentClient, install]);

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
        setError(failure);
        setRebuildInput(bytes && failure?.code === 'UNSUPPORTED_MAPPING_VERSION' && failure.rebuildAvailable ? bytes : null);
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
      const source = await loadChainBundleForRebuild(rebuildInput);
      const next = await generateInstallation(source.model, source.chain, source.assets);
      if (request !== requestRef.current) next.dispose();
      else { detachDocumentAddress(); install(next); }
    } catch (failure) {
      if (request === requestRef.current) setError(failure);
    } finally {
      if (request === requestRef.current) setBusy(false);
    }
  }, [rebuildInput, install]);

  const dismissError = () => { setError(null); setRebuildInput(null); };
  return <div className="lm-chain-host">
    <input ref={inputRef} className="lm-chain-file-input" type="file" accept=".json,.locus-map.json,application/json" aria-label="Choose a chain file"
      onChange={event => { const [file] = event.target.files || []; event.target.value = ''; openFile(file); }} />
    {installed
      ? <InstalledViewChain key={installed.installationId} installation={installed} onReady={onReady}
        busy={busy} fileError={error} rebuildAvailable={Boolean(rebuildInput)} onOpen={() => inputRef.current?.click()}
        onRebuild={rebuild} onDismissError={dismissError} onFileError={failure => {
          if (installed.installationId === installationIdRef.current) { setError(failure); setRebuildInput(null); }
        }} />
      : <div className="lm-chain-startup">
        <FileMessage error={error} rebuildAvailable={Boolean(rebuildInput)} busy={busy} onRebuild={rebuild} onDismiss={dismissError} />
        {!error && <div className="lm-empty" role="status">{busy ? 'Открытие карты…' : 'Откройте сохранённую карту проекта.'}</div>}
        <button type="button" disabled={busy} onClick={() => inputRef.current?.click()}>Open chain file</button>
      </div>}
  </div>;
}

export function InstalledViewChain({ installation, busy, fileError, rebuildAvailable, onOpen, onRebuild, onDismissError, onFileError, onReady,
  editorSession, stage, project }) {
  const startView = stage?.viewId ?? installation.binding?.client?.viewId ?? installation.chain.rootViewId;
  const controller = useMemo(() => createViewChainState(installation.chain, startView), [installation, startView]);
  const session = useMemo(() => editorSession ?? createChainEditorSession(installation), [installation, editorSession]);
  const { saving, saveStatus, writeBlocked, comparison, dirty } = useSyncExternalStore(session.subscribe, session.snapshot, session.snapshot);
  const api = useRef(null);
  const editor = useRef(null);
  const [viewId, setViewId] = useState(startView);
  const [scene, setScene] = useState(() => session.scenes.get(startView));
  const [initialCamera, setInitialCamera] = useState(stage?.camera ?? null);
  const [statusTarget, setStatusTarget] = useState(null);
  const [inspectActionTarget, setInspectActionTarget] = useState(null);
  const [localRailOpen, setLocalRailOpen] = useState(() => installation.chain.views.length > 1 && window.innerWidth > 1024);
  const railOpen = project?.route ? project.railOpen : localRailOpen;
  const navigationId = useId(), toolbarId = useId();
  const [toolbarTarget, setToolbarTarget] = useState(null);
  const viewById = useMemo(() => new Map(installation.chain.views.map(view => [view.id, view])), [installation]);
  const view = viewById.get(viewId);
  const editSource = useMemo(() => ({
    elements: installation.scenes.get(viewId).elements,
    target: { document: installation.binding?.path ?? installation.fileName, modelId: installation.model.id,
      projectId: project?.catalog?.project, mapId: project?.route?.map, viewId, title: view.title },
  }), [installation, viewId, view.title, project?.catalog?.project, project?.route?.map]);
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
    ? qualifiedDetailTargets(project.catalog, project.route, installation)
    : chainDetailTargets(installation.chain, viewId), [installation, viewId, project?.catalog, project?.route]);
  const currentCamera = useCallback(() => cameraFromAppState(api.current?.getAppState()), []);
  const installView = useCallback(targetViewId => {
    editor.current = null;
    setViewId(targetViewId);
    setScene(session.scenes.get(targetViewId));
    setInitialCamera(controller.cameraFor(targetViewId));
  }, [controller, session]);
  const navigateLocal = async change => {
    const origin = editor.current;
    if (origin && !await origin.flush()) { onFileError(new Error('Finish the current edit before changing views.')); return; }
    if (editor.current === origin && change(currentCamera())) installView(controller.currentViewId);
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
    if (editor.current && !await editor.current.flush()) {
      onFileError(new Error('Finish the current edit before saving.'));
      return;
    }
    const { error } = await session.save({ copy });
    if (error) onFileError(error);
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
  const returnTarget = project?.returnTo;
  const returnTitle = returnTarget && destinationTitle(project.catalog.documents.find(doc => doc.id === returnTarget.route.map),
    returnTarget.route.view, returnTarget.title);
  const folder = project?.route && project.contents?.locations.get(project.route.map);
  const previous = controller.previousViewId ? viewById.get(controller.previousViewId) : null;

  const workspace = project?.route && project.catalog.workspace;
  const binding = installation.binding;
  const locked = binding && !binding.writable && binding.readOnlyCode === 'DOCUMENT_LOCKED';
  const retryWrite = locked && project?.route && project.canWrite;
  const compactHeader = project?.compactHeader;
  const showLocation = Boolean(binding || project?.libraryActions || compactHeader);
  const fileStatus = saveStatus || (binding?.writable ? 'Файл результата' : 'Только чтение');
  const returnLabel = returnTarget && `Return to ${returnTitle}`;
  const sourceBack = returnTarget && <button type="button" className="lm-return-source lm-icon-button" title={returnLabel} aria-label={returnLabel}
    onClick={() => project.navigate(returnTarget.route)}><ControlIcon name="back" /></button>;
  const downloadLabel = 'Download a copy';

  const documentControls = <>
    <nav className="lm-chain-breadcrumb" aria-label={savedDocument ? 'Document title' : 'View breadcrumb'}>
      {savedDocument ? <span aria-current="page" title={documentTitle}>{documentTitle}</span> : viewTrail}
    </nav>
    <div className="lm-shell-controls" id={toolbarId} ref={setToolbarTarget} />
    <div className="lm-chain-actions" role="group" aria-label="Chain file actions">
      {(previous || project?.canBack) && <button className="lm-chain-back lm-icon-button" type="button" title={previous ? `Back to ${previous.title}` : 'Back to previous diagram'} aria-label="Back to previous diagram" onClick={back}><ControlIcon name="back" /></button>}
      <button className="lm-icon-button" type="button" disabled={busy} aria-label="Open chain file" title="Open chain file" onClick={onOpen}><ControlIcon name="open" /></button>
      <button className="lm-icon-button" type="button" disabled={saving || (!stage && busy) || writeBlocked || (binding && !binding.writable)} aria-label={binding ? 'Save chain file' : downloadLabel}
        title={binding ? (binding.writable ? 'Save chain file' : binding.readOnlyReason || 'Read-only file') : downloadLabel} onClick={save}><ControlIcon name={binding ? 'save' : 'download'} /></button>
      {binding && <button className="lm-icon-button" type="button" disabled={saving || (!stage && busy)} title={downloadLabel} aria-label={downloadLabel} onClick={() => save({ copy: true })}><ControlIcon name="download" /></button>}
      <SavedDiagramLink key={viewId} group={toolbarId} address={typeof window !== 'undefined' && savedDiagramAddress(window.location, binding, project, viewId)} dirty={dirty}
        status={binding && fileStatus} readOnlyReason={!binding?.writable && binding?.readOnlyReason} />
    </div>
  </>;

  const documentNotices = <>
  {(saveStatus || binding?.readOnlyReason || writeBlocked || locked) && binding && <div className="lm-save-status" role="status">
    {locked ? <span>{writeLockMessage(binding)}{saveStatus && ` ${saveStatus}`}</span> : saveStatus || binding.readOnlyReason}
    {project?.route && writeBlocked && <button type="button" onClick={() => project.navigate(project.route)}>Reopen file</button>}
    {retryWrite && <button type="button" disabled={project.opening} onClick={project.retryWrite}>Retry write access</button>}
  </div>}
  <div className="lm-scene-warning-target" ref={setStatusTarget} />
  <RegenerationComparison comparison={comparison} dirty={dirty} candidatePath={installation.binding?.path} />
  <FileMessage error={fileError} rebuildAvailable={rebuildAvailable} busy={busy} onRebuild={onRebuild} onDismiss={onDismissError} />
  {layoutDiagnostics.length > 0 && <details className="lm-layout-warnings" role="status">
    <summary>Layout warnings ({layoutDiagnostics.length})</summary>
    <ul>{layoutDiagnostics.map((item, index) => <li key={`${item.code}:${item.path}:${index}`}>
      <strong>{item.code}</strong>: {item.message} <code>{item.path}</code>
      {item.baselineDiagnostics?.length > 0 && <ul>{item.baselineDiagnostics.map((cause, causeIndex) =>
        <li key={causeIndex}>{cause.code}: {cause.message} <code>{cause.path}</code></li>)}</ul>}
    </li>)}</ul>
  </details>}
  </>;

  return <article className="lm-view-chain" data-view-id={viewId} data-map-id={project?.route?.map}>
    <header className="lm-chain-header">
      {project?.projectTabs ?? <div className="lm-chain-brand">Locus Map</div>}
      {!compactHeader && documentControls}
    </header>
    {!showLocation && documentNotices}
    <div className={showLocation ? 'lm-chain-current lm-current-with-location' : 'lm-chain-current'}>
      {showLocation && <div className="lm-document-location">
        {binding && sourceBack}
        {binding && (workspace ? <ProjectLocation workspace={workspace} folder={folder} documentPath={binding.documentPath}
          onOpenProject={project.openProjectInZed} onOpenDocument={project.openMapInZed} />
          : <span title={binding.path}>{folder || binding.path}</span>)}{project?.libraryActions}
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
        <p className="lm-rail-note">Select a diagram to explore it. Use ↘ on a card to follow its detailed process.</p>
      </aside>)}
      <div className="lm-chain-layout">
        {(locatedNode || (!binding && returnTarget) || showViewTrail) && <div className="lm-route-context">
          {!binding && sourceBack}
          {showViewTrail && <nav className="lm-view-trail" aria-label="View breadcrumb">View: {viewTrail}</nav>}
          {locatedNode && <span role="status" className="lm-located-node" data-node-id={locatedNode.id}>Selected card: <strong>{locatedNode.label}</strong></span>}
          {locatedNode && <span ref={setInspectActionTarget} />}
        </div>}
        {!view.page && <div className="lm-chain-heading"><h1>{view.title}</h1>{view.question && <p>{view.question}</p>}</div>}
        <section className="lm-chain-canvas" aria-label={`${view.title} diagram`}>
          <DiagramViewer editSource={editSource} originalBinding={installation.binding} sourceDescription={installation.model.description} model={installation.projected.get(viewId)} scene={scene} readingTree={view.readingTree} initialCamera={initialCamera}
            toolbarTarget={toolbarTarget} statusTarget={statusTarget} inspectActionTarget={inspectActionTarget} assetUrls={installation.assetUrls} detailTargets={detailTargets} inspectorPositions={session.inspectorPositions} onOpenDetails={project?.route ? project.openDetail : navigate}
            inspectScene={inspectInstalledScene} resolveSelection={resolveInstalledSelection} restoreDraft={stage?.restoreDraft ?? scene !== installation.scenes.get(viewId)}
            onReady={value => {
              api.current = value;
              if (!stage || stage.active) session.rememberGridDefaults(viewId, value);
              onReady?.(value);
            }}
            onInstalled={stage || view.readingTree ? value => {
              editor.current = value;
              stage?.onInstalled(value);
            } : undefined}
            onInstallError={stage?.onInstallError}
            onSceneChange={next => {
              if (!stage || stage.active) session.change(viewId, next, api.current);
            }} />
        </section>
      </div>
    </div>
  </article>;
}

export default ViewChainViewer;
