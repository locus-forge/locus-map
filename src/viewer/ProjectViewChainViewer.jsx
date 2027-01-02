import { ControlIcon, RailToggle } from './ControlIcon.jsx';
import { DEFAULT_CONTENTS_RAIL_WIDTH } from './fit.js';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { loadChainBundleForRebuild } from '../bundle/chain.js';
import { createChainEditorSession } from './chainEditorSession.js';
import { generateInstallation, openChainBundle } from './chainInstallation.js';
import { activeTabEntry, createProjectHistory, destinationTitle, originModelMismatch, qualifiedDetailTargets, projectReturnTarget, refreshedSlotEntry, sectionEntry, readProjectRoute, sameProjectRoute, unbuiltView } from './projectNavigation.js';
import { createViewChainState } from './viewChainState.js';
import { FileMessage, InstalledViewChain } from './ViewChainViewer.jsx';
import { projectContents } from './projectContents.js';
import { ProjectLocation } from './ProjectLocation.jsx';
import { MapInputNotice } from './MapInputNotice.jsx';
import { ProjectTasks } from './ProjectTasks.jsx';
import { ProjectTabs } from './ProjectTabs.jsx';
import { ViewerHeader } from './ViewerHeader.jsx';
import { ProjectRail } from './ProjectRail.jsx';
import { SketchCanvas, createSketchSession } from './SketchCanvas.jsx';
import { UnbuiltTopicScreen } from './UnbuiltTopicScreen.jsx';
import { MissingMapScreen } from './MissingMapScreen.jsx';
import { LibraryWarnings } from './LibraryWarnings.jsx';
import { ViewerSettings } from './ViewerSettings.jsx';
import { savedDiagramAddress } from './SavedDiagramLink.jsx';
import { sketchView } from '../bundle/sketch.js';
import { attachFileErrorContext, errorHint, targetFilePath } from './fileError.js';

const EXPLICIT_FILE_PATH = Symbol('explicitFilePath');
const offersTasks = project => Boolean(project?.legacy || project?.taskSources?.length);
const unfinishedEdit = () => new Error('Finish the current edit and try opening the diagram again.');
const editFailure = editor => editor?.lastError?.() ?? unfinishedEdit();

function tagFailure(error, filePath) {
  const next = error instanceof Error ? Object.assign(new Error(error.message), error) : new Error(String(error));
  if (error instanceof Error) {
    next.name = error.name;
    if (error.cause !== undefined) next.cause = error.cause;
  }
  next[EXPLICIT_FILE_PATH] = filePath ?? null;
  return next;
}

function slotFilePath(slot, catalog) {
  if (!slot) return null;
  if (slot.sketch) return targetFilePath(catalog, slot.entry?.route, { saved: slot.session?.binding });
  const file = slot.installation?.fileName ? { name: slot.installation.fileName } : undefined;
  return targetFilePath(catalog, slot.entry?.route, { saved: slot.installation?.binding, file });
}

function isBrowserReload() {
  try {
    return globalThis.performance?.getEntriesByType?.('navigation')?.[0]?.type === 'reload';
  } catch {
    return false;
  }
}

function shouldRefreshForRoute(catalog, route) {
  if (!catalog?.library || !route?.map) return false;
  const member = catalog.documents?.find(item => item.id === route.map);
  if (!member) return true;
  if (member.status === 'unavailable' && ['DOCUMENT_CHANGED', 'DOCUMENT_MISSING'].includes(member.diagnostic?.code)) return true;
  if (member.status === 'unbuilt' && (route.node || (route.view && route.view !== unbuiltView))) return true;
  if (member.status === 'available' && route.view && !member.views?.some(view => view.id === route.view)) return true;
  return false;
}

function resolveMissingRouteState(catalog, route) {
  if (!catalog || !route?.map) return null;
  const member = catalog.documents?.find(item => item.id === route.map);
  if (!member) return { reason: 'not-found', member: null, diagnostic: null };
  if (member.status === 'unavailable') {
    return { reason: 'unavailable', member, diagnostic: member.diagnostic ?? null };
  }
  if (member.status === 'unbuilt') {
    if (route.node || (route.view && route.view !== unbuiltView)) {
      return { reason: 'unbuilt-mismatch', member, diagnostic: member.diagnostic ?? null };
    }
    return null;
  }
  const views = member.views ?? [];
  if (!views.length) {
    return { reason: 'unavailable', member, diagnostic: member.diagnostic ?? null };
  }
  if (route.view && route.view !== unbuiltView && !views.some(view => view.id === route.view)) {
    return { reason: 'view-not-found', member, diagnostic: null };
  }
  if (route.view === unbuiltView && route.node && !views.some(view => view.id === unbuiltView)) {
    return { reason: 'view-not-found', member, diagnostic: null };
  }
  return null;
}

function isCleanActiveSlot(slot) {
  if (!slot || slot.unbuilt || slot.missing || !slot.entry?.route) return false;
  if (slot.session?.snapshot?.().dirty || slot.session?.pendingSave) return false;
  if (slot.editor?.capture) {
    try {
      if (!slot.editor.capture()) return false;
    } catch {
      return false;
    }
  }
  return !slot.session?.snapshot?.().dirty && !slot.session?.pendingSave;
}

function labelFor(catalog, route) {
  const address = route.view ? `${route.map}/${route.view}` : route.map;
  const member = catalog?.documents.find(item => item.id === route.map);
  const title = member?.status === 'unbuilt'
    ? member.title
    : route.view
      ? member?.views.find(view => view.id === route.view)?.title
      : member?.title;
  return title ? `${title} (${address})` : address;
}

function describeFailure(label, error, filePath, { explicitPath = false } = {}) {
  const cause = error.diagnostics?.[0] ?? error;
  const resolvedPath = explicitPath ? (filePath || undefined) : (error.filePath || filePath || undefined);
  const hint = errorHint(error, cause);
  return Object.assign(new Error(`Could not open ${label}. ${cause.message}`), {
    code: cause.code ?? error.code,
    ...(resolvedPath && { filePath: resolvedPath }),
    ...(hint && { hint }),
  });
}

function catalogWithAdmittedMember(catalog, route, installation) {
  const chain = installation.chain;
  const byId = new Map(chain.views.map(view => [view.id, view]));
  const views = createViewChainState(chain).navigationRows.map(({ viewId, depth }) => {
    const { id, title, family } = byId.get(viewId);
    return { id, title, family, depth };
  });
  const documents = catalog.documents.map(member => member.id === route.map
    ? { ...member, modelId: installation.model.id, title: installation.model.title, status: 'available', views } : member);
  const labels = new Map(installation.model.nodes.map(node => [node.id, node.label]));
  const links = catalog.links.map(link => {
    if (link.from.map === route.map) return { ...link, sourceNodeLabel: byId.get(link.from.view)?.nodeIds.includes(link.from.trigger)
      ? labels.get(link.from.trigger) : undefined };
    if (link.to.map === route.map && link.to.node) return { ...link, targetNodeLabel: byId.get(link.to.view)?.nodeIds.includes(link.to.node)
      ? labels.get(link.to.node) : undefined };
    return link;
  });
  return { ...catalog, documents, links };
}

function readerPreferences(projectId) {
  try {
    const saved = JSON.parse(window.sessionStorage.getItem('locus-map:contents:' + projectId));
    if (Array.isArray(saved?.groups) && saved.groups.every(key => typeof key === 'string')) {
      return { groups: new Set(saved.groups), scroll: Number.isFinite(saved.scroll) ? Math.max(0, saved.scroll) : 0,
        route: typeof saved.route?.map === 'string' && typeof saved.route?.view === 'string' ? saved.route : null };
    }
  } catch { /* A tab may have no storage. */ }
  return { groups: null, scroll: 0, route: null };
}

function DepartureChoice({ prompt }) {
  const stay = useRef(null);
  useLayoutEffect(() => { stay.current?.focus({ preventScroll: true }); }, [prompt]);
  return <section className="lm-project-departure" role="dialog" aria-modal="false" aria-label="Unsaved changes"
    onKeyDown={event => {
      if (event.key === 'Escape') { event.stopPropagation(); prompt.choose('stay'); }
    }}>
    <p>Unsaved changes. Open {prompt.label}?</p>
    {prompt.canSave && <button type="button" onClick={() => prompt.choose('save')}>Save and open</button>}
    {!prompt.canSave && <button type="button" onClick={prompt.download}>Download a copy</button>}
    <button type="button" onClick={() => prompt.choose('discard')}>Discard and open</button>
    <button ref={stay} type="button" onClick={() => prompt.choose('stay')}>Stay</button>
  </section>;
}

export function ProjectViewChainViewer({ projectClient, workspace, initialUrl, onReady }) {
  const [history] = useState(() => createProjectHistory(window, projectClient.id, workspace?.credential, workspace?.initialTasks));
  const [launchUrl] = useState(() => initialUrl ?? window.location.href);
  const [catalog, setCatalog] = useState(null);
  const [taskToolbar, setTaskToolbar] = useState(null);
  const [tasksOpen, setTasksOpen] = useState(Boolean(workspace?.initialTasks));
  const host = useRef(null), priorSection = useRef(tasksOpen);
  useLayoutEffect(() => {
    if (tasksOpen === priorSection.current) return;
    priorSection.current = tasksOpen;
    const buttons = host.current.querySelectorAll('.lm-project-sections [aria-pressed="true"]');
    [...buttons].find(button => !button.closest('[inert]'))?.focus({ preventScroll: true });
  }, [tasksOpen]);
  const [projects, setProjects] = useState(null);
  const projectsRef = useRef(null);
  const selected = useRef(projectClient.id);
  const lastVisit = useRef(new Map());
  const [active, setActive] = useState(null);
  const [staged, setStaged] = useState(null);
  const [prompt, setPrompt] = useState(null);
  const [error, setError] = useState(null);
  const [workspaceError, setWorkspaceError] = useState(null);
  const [projectProblem, setProjectProblem] = useState(null);
  const [pending, setPending] = useState(null);
  const rebuildInput = error?.rebuildFile;
  const selectedId = selected.current;
  const storageKey = 'locus-map:contents:' + selectedId;
  const [groupPreference, setCollapsedGroups] = useState(null);
  const contents = useMemo(() => catalog && projectContents(catalog), [catalog]);
  const collapsedGroups = groupPreference ?? contents?.initiallyCollapsed;
  const [width, onResize] = useState(DEFAULT_CONTENTS_RAIL_WIDTH);
  const [railOpen, setRailOpen] = useState(() => window.innerWidth > 1024);
  const railScroll = useMemo(() => ({ current: readerPreferences(selectedId).scroll }), [selectedId]);
  const input = useRef(null);
  const activeRef = useRef(null);
  const catalogRef = useRef(null);
  const attemptRef = useRef(null);
  const nextSlot = useRef(0);
  const refreshRef = useRef(null);
  const [refreshing, setRefreshing] = useState(false);
  const mounted = useRef(true);
  const toggleRail = () => setRailOpen(value => !value);
  const rememberCamera = slot => {
    const camera = slot.editor.cameraForVisit?.();
    // On phones, the destination and Back open with Contents closed. Do not
    // store the temporary scroll offset that kept the source still under it.
    const rail = camera && window.innerWidth <= 600
      && host.current?.querySelector('.lm-project-active .lm-project-navigation');
    history.rememberCamera(slot.entry.route, rail ? {
      ...camera, scrollX: camera.scrollX + rail.getBoundingClientRect().width / camera.zoom.value,
    } : camera, selected.current);
  };
  const dismissError = () => setError(null);
  const message = error ?? workspaceError;
  const replacement = message?.retryEntry;
  const reportDocumentError = failure => {
    if (failure?.code === 'DOCUMENT_CHANGED' && !failure.nestedCanvas) {
      setError(Object.assign(new Error(failure.message), failure, { retryEntry: activeRef.current?.entry }));
    } else setError(failure);
  };
  const openLatest = replacement?.route?.map && !pending && !refreshing
    ? () => transition(
      { project: replacement.project, route: replacement.route, returnTo: replacement.returnTo },
      undefined,
      {
        refreshCatalog: true,
        forceReopen: true,
        ...(replacement.expectedModelId && { expectedModelId: replacement.expectedModelId }),
        ...(replacement.fromReturn && { fromReturn: true }),
      },
    )
    : undefined;
  const dismissMessage = () => error ? dismissError() : setWorkspaceError(null);

  useEffect(() => {
    if (!catalog?.library) return;
    const save = () => {
      try {
        window.sessionStorage.setItem(storageKey, JSON.stringify({ groups: [...collapsedGroups], scroll: railScroll.current, route: active?.missing ? null : active?.entry.route }));
      } catch { /* Storage is optional. */ }
    };
    window.addEventListener('pagehide', save);
    return () => { window.removeEventListener('pagehide', save); save(); };
  }, [catalog?.library, collapsedGroups, storageKey, railScroll, active?.entry.route, active?.missing]);

  const activeRoute = active?.entry.route;
  useLayoutEffect(() => {
    if (!activeRoute || !contents) return;
    const ancestors = contents.destination(activeRoute)?.ancestors || [];
    if (!ancestors.length) return;
    setCollapsedGroups(previous => {
      const groups = previous ?? contents.initiallyCollapsed;
      const next = new Set(groups);
      for (const key of ancestors) next.delete(key);
      return next.size === groups.size ? previous : next;
    });
  }, [activeRoute, contents]);

  useLayoutEffect(() => {
    if (!active) return;
    active.editor.focus();
    if (active.editor.api) onReady?.(active.editor.api);
  }, [active]);
  useEffect(() => {
    const installation = active?.installation;
    return () => { installation?.dispose(); };
  }, [active?.installation]);

  async function transition(entry, position, { builtVersion, discardDraft, refresh = false, retryWrite = false, refreshCatalog = false, forceReopen = false, replaceCurrent = false, allowMissing = false, fallbackToEntry = false, preserveViewIfUnchanged = false, expectedModelId = null, fromReturn = false } = {}) {
    refreshRef.current?.abort();
    refreshRef.current = null;
    setRefreshing(false);
    attemptRef.current?.abort();
    const attempt = new AbortController();
    attemptRef.current = attempt;
    const { signal } = attempt;
    const aborted = new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
    const source = activeRef.current;
    const sourceCatalog = catalogRef.current;
    const projectId = entry?.project ?? selected.current;
    const switching = projectId !== selected.current;
    const targetClient = workspace?.client(projectId) ?? projectClient;
    let index = switching ? null : catalogRef.current;
    let route = entry?.route;
    const label = entry?.sketchDraft ? 'a new drawing' : switching ? (projectsRef.current?.find(item => item.id === projectId)?.name ?? 'the project')
      : route ? labelFor(index, route) : entry?.file?.name ?? 'the chain file';
    const opener = document.activeElement;
    let owned;
    let slot;
    let saved;
    let sameRoute = false;
    let inFile = false;
    let prompted = false;
    const sourceFilePath = () => (!source || source.editor?.hasOpenCanvas?.() ? null : slotFilePath(source, sourceCatalog));
    const runAttributed = async (operation, filePath) => {
      try { return await operation(); }
      catch (failure) {
        if (signal.aborted) throw failure;
        throw tagFailure(failure, filePath);
      }
    };
    const flushSource = async () => {
      const ok = await runAttributed(() => wait(source.editor.flush()), sourceFilePath());
      if (!ok) throw tagFailure(editFailure(source.editor), sourceFilePath());
    };
    const captureSource = () => {
      let ok;
      try { ok = source.editor.capture(); }
      catch (failure) { throw tagFailure(failure, sourceFilePath()); }
      if (!ok) throw tagFailure(editFailure(source.editor), sourceFilePath());
    };
    const commitHistory = (nextEntry, visitIndex, message) => {
      let committed;
      try { committed = history.commit(nextEntry, visitIndex); }
      catch (failure) { throw tagFailure(failure, null); }
      if (!committed) throw tagFailure(new Error(message), null);
    };
    const startingWrite = source?.session.latestWrite;
    let observedWrite = startingWrite?.result ? startingWrite : null;
    const wait = async promise => {
      const result = await Promise.race([promise, aborted]);
      signal.throwIfAborted();
      return result;
    };
    const releaseStage = () => {
      const released = slot;
      if (mounted.current && released) setStaged(current => current === released ? null : current);
      owned?.dispose();
      owned = undefined;
    };

    setPrompt(null);
    setPending(label);
    try {
      if (position === undefined) await runAttributed(() => wait(history.restore()), null);
      if (!entry) throw tagFailure(new Error('This history entry is no longer available.'), null);
      if (
        source
        && entry === source.entry
        && !switching
        && position === undefined
        && !forceReopen
        && !refresh
        && !retryWrite
        && !refreshCatalog
        && !discardDraft
      ) {
        flushSync(() => {
          setStaged(null);
          setPending(null);
          setPrompt(null);
          dismissError();
        });
        return true;
      }
      let unavailable;
      if (switching || refreshCatalog || (!index && entry.project)) {
        const shouldRefreshInitial = Boolean(refreshCatalog || route?.view === unbuiltView);
        try {
          index = await wait(targetClient.readCatalog(shouldRefreshInitial ? { refresh: true, signal } : { signal }));
          if (!shouldRefreshInitial && route && shouldRefreshForRoute(index, route)) {
            index = await wait(targetClient.readCatalog({ refresh: true, signal }));
          }
        } catch (failure) {
          if (failure.code !== 'PROJECT_UNAVAILABLE' || (source && route && !switching)) {
            throw tagFailure(failure, switching ? null : (catalogRef.current?.library?.path ?? null));
          }
          entry = { ...entry, unavailableRoute: route };
          route = null;
          unavailable = failure;
          index = null;
        }
      }
      if (fallbackToEntry && route && index && resolveMissingRouteState(index, route)) {
        route = null;
      }
      if (entry.project && !route && !entry.file && !entry.sketchDraft) {
        route = index?.entry ?? null;
        if (!route && index?.library?.sketches && !index?.library?.standalone) entry = { ...entry, sketchDraft: true };
      }
      entry = { ...entry, project: projectId, route, empty: !route && !entry.file && !entry.sketchDraft };
      const originMismatchError = () => Object.assign(
        new Error('This file now contains a different model. Check that you opened the intended map, then reopen the project.'),
        { code: 'MODEL_ID_MISMATCH' },
      );
      const member = route && index?.documents.find(item => item.id === route.map);
      if (fromReturn && member && originModelMismatch(member, { modelId: expectedModelId })) {
        throw originMismatchError();
      }
      let canonicalizedRoute = false;
      let missingState = route && index ? resolveMissingRouteState(index, route) : null;
      if (
        fromReturn
        && missingState?.reason === 'view-not-found'
        && member?.status === 'available'
        && member.views?.length
      ) {
        const fallbackRoute = { map: member.id, view: member.views[0].id };
        if (!sameProjectRoute(fallbackRoute, source?.entry?.route)) {
          route = fallbackRoute;
          entry = { ...entry, route };
          canonicalizedRoute = true;
          missingState = null;
        }
      }
      const canShowMissingScreen = Boolean(allowMissing || !source || source.missing || position !== undefined);
      let missing = false;
      if (missingState) {
        if (canShowMissingScreen) {
          missing = true;
        } else if (!member) {
          throw new Error('This document is not registered in the project.');
        } else if (missingState.reason === 'view-not-found') {
          throw new Error('The document has no such diagram.');
        } else if (missingState.reason === 'unbuilt-mismatch') {
          throw new Error('The address must identify an unbuilt topic source.');
        }
      }
      let missingNode;
      if (!missing && route && member?.status === 'available' && member.views?.length) {
        if (!route.view) {
          route = { map: route.map, view: member.views[0].id, ...(route.node && { node: route.node }) };
          entry = { ...entry, route };
          canonicalizedRoute = true;
        } else if (
          route.view === unbuiltView
          && !route.node
          && !member.views.some(view => view.id === unbuiltView)
        ) {
          route = { map: route.map, view: member.views[0].id };
          entry = { ...entry, route };
          canonicalizedRoute = true;
        }
      } else if (!missing && route && member?.status === 'unbuilt' && !route.view && !route.node) {
        route = { map: route.map, view: unbuiltView };
        entry = { ...entry, route };
        canonicalizedRoute = true;
      }
      const unbuilt = !missing && member?.status === 'unbuilt';
      if (unbuilt && (route.view !== unbuiltView || route.node)) {
        throw new Error('The address must identify an unbuilt topic source.');
      }
      const sketch = !missing && (entry.sketchDraft || member?.kind === 'sketch');
      if (sketch && (!index?.library?.sketches || (route && (route.view !== sketchView || route.node)))) {
        throw new Error('The address must identify a drawing in the selected library.');
      }
      const replaceUnbuilt = !switching && Boolean(source?.unbuilt) && !unbuilt && !missing && Boolean(route) && source.entry.route?.map === route.map && position === undefined;
      const replaceMissing = !switching && Boolean(source?.missing) && !missing && Boolean(route) && source.entry.route?.map === route.map && position === undefined;
      sameRoute = !switching && Boolean(source?.missing) === missing && Boolean(source?.unbuilt) === unbuilt && sameProjectRoute(source?.entry.route, route);
      const sameVisit = sameRoute && source.entry.route.node === route.node;
      let reopen = Boolean(forceReopen) || (sameRoute && !unbuilt && !missing && source.session.snapshot().writeBlocked);
      let refreshed;
      if (sameRoute && !unbuilt && !missing && (refresh || retryWrite) && !reopen) {
        refreshed = await wait((sketch ? targetClient.sketch(route.map) : targetClient.document(route.map)).read());
        reopen = refreshed.revision !== source.session.savedRevision ||
          (targetClient.canWrite && !refreshed.readOnly) !== (sketch ? source.session.canSave : source.installation.binding.writable);
      }
      if (sameRoute && !reopen) {
        const changedNode = source.entry.route.node !== route.node;
        await flushSource();
        const skipRelocate = Boolean(preserveViewIfUnchanged && !changedNode);
        const applyLocation = skipRelocate ? null : source.editor.prepareLocation?.(route.node);
        const visitIndex = changedNode ? position : position ?? history.currentIndex;
        commitHistory(entry, visitIndex, 'The browser address changed during navigation.');
        let lockChanged = false;
        if (refreshed && !sketch && !unbuilt && !missing) {
          source.installation.binding.originals = refreshed.originals;
          source.installation.binding.originalReveals = refreshed.originalReveals;
          source.installation.binding.colocatedMaterialIds = refreshed.colocatedMaterialIds;
          source.installation.binding.sourceFiles = refreshed.sourceFiles;
          source.installation.binding.sourceActions = refreshed.sourceActions;
          source.installation.binding.editors = refreshed.editors;
          source.installation.binding.fileManagerName = refreshed.fileManagerName;
          source.installation.binding.originalHtmlUrls = refreshed.originalHtmlUrls;
          source.installation.binding.originalHtmlFrameUrls = refreshed.originalHtmlFrameUrls;
          source.installation.binding.originalHtmlMeta = refreshed.originalHtmlMeta;
          source.installation.binding.shared = refreshed.shared === true;
          source.installation.binding.linkedMarkdownAvailable = refreshed.linkedMarkdownAvailable;
          const nextReason = typeof refreshed.readOnlyReason === 'string'
            ? refreshed.readOnlyReason
            : typeof refreshed.readOnlyReason?.message === 'string'
              ? refreshed.readOnlyReason.message
              : undefined;
          const nextCode = typeof refreshed.readOnlyReason?.code === 'string' ? refreshed.readOnlyReason.code : undefined;
          const nextLock = refreshed.readOnlyReason?.lock;
          lockChanged = source.installation.binding.readOnlyReason !== nextReason
            || source.installation.binding.readOnlyCode !== nextCode
            || JSON.stringify(source.installation.binding.readOnlyLock) !== JSON.stringify(nextLock);
          source.installation.binding.readOnlyReason = nextReason;
          source.installation.binding.readOnlyCode = nextCode;
          source.installation.binding.readOnlyLock = nextLock;
        }
        if (changedNode || lockChanged || position !== undefined || source.entry.returnTo !== entry.returnTo) {
          const updated = { ...source, entry };
          activeRef.current = updated;
          flushSync(() => setActive(updated));
        }
        applyLocation?.();
        dismissError();
        return true;
      }

      inFile = !switching && !reopen && !unbuilt && !missing && !source?.unbuilt && !source?.missing && !source?.sketch && route && source?.entry.route?.map === route.map;
      const client = route && !unbuilt && !missing && (!inFile || sketch) ? (sketch ? targetClient.sketch(route.map) : targetClient.document(route.map)) : null;
      if (source) await flushSource();

      async function stage(editorInfo) {
        const ready = new Promise((resolve, reject) => {
          slot = {
            ...editorInfo, key: ++nextSlot.current, entry, catalog: index, contents: index && projectContents(index),
            onInstalled(editor) { this.editor = editor; resolve(editor); },
            onInstallError: reject,
          };
        });
        setStaged(slot);
        await wait(ready);
        if (route) slot.editor.prepareLocation?.(route.node, slot.camera)?.();
      }

      const visitCamera = () => sameRoute ? source.editor.cameraForVisit?.() : history.cameraFor(route, projectId);
      const prepare = async saved => {
        if (missing) {
          const session = {
            snapshot: () => ({ dirty: false, saving: false, writeBlocked: false, error: null }),
            version: 0,
            pendingSave: null,
            latestWrite: null,
            canSave: false,
          };
          await stage({
            missing: true,
            missingState,
            session,
            canBack: position === undefined ? Boolean(source) || history.canBack : position > 0,
          });
          return;
        }
        if (unbuilt) {
          const session = {
            snapshot: () => ({ dirty: false, saving: false, writeBlocked: false, error: null }),
            version: 0,
            pendingSave: null,
            latestWrite: null,
            canSave: false,
          };
          await stage({
            unbuilt: true,
            doc: member,
            session,
            canBack: position === undefined ? Boolean(source) || history.canBack : position > 0,
          });
          return;
        }
        if (sketch) {
          const session = await wait(createSketchSession({ saved, client: targetClient, folder: index.library.path, onCreate: confirmed => {
            if (activeRef.current !== slot) return;
            const route = { map: confirmed.map, view: sketchView };
            slot.entry = { project: projectId, route };
            history.replaceCurrent(slot.entry);
            refreshLibrary();
          } }));
          await stage({ session, sketch, camera: visitCamera() });
          return;
        }
        let installation = source?.installation;
        if (!inFile) {
          if (entry.rebuild) {
            const bundle = await loadChainBundleForRebuild(entry.file);
            installation = await generateInstallation(bundle.model, bundle.chain, bundle.assets, bundle.canvases);
          } else {
            installation = await openChainBundle(route ? saved.bundle : entry.file);
          }
          if (entry.file) installation.fileName = entry.file.name;
          owned = installation;
          signal.throwIfAborted();
          if (route) {
            if (member.modelId && installation.model.id !== member.modelId) throw new Error('The document model does not match the project catalog.');
            if (expectedModelId && installation.model.id !== expectedModelId) throw originMismatchError();
            installation.binding = {
              client, revision: saved.revision, path: saved.path, documentPath: saved.documentPath,
              originals: saved.originals, originalReveals: saved.originalReveals,
              colocatedMaterialIds: saved.colocatedMaterialIds,
              editors: saved.editors, sourceFiles: saved.sourceFiles, sourceActions: saved.sourceActions, fileManagerName: saved.fileManagerName,
              originalHtmlUrls: saved.originalHtmlUrls, originalHtmlFrameUrls: saved.originalHtmlFrameUrls,
              originalHtmlMeta: saved.originalHtmlMeta, shared: saved.shared === true,
              linkedMarkdownAvailable: saved.linkedMarkdownAvailable,
              writable: targetClient.canWrite && !saved.readOnly,
              readOnlyReason: typeof saved.readOnlyReason === 'string'
                ? saved.readOnlyReason
                : typeof saved.readOnlyReason?.message === 'string'
                  ? saved.readOnlyReason.message
                  : undefined,
              readOnlyCode: typeof saved.readOnlyReason?.code === 'string' ? saved.readOnlyReason.code : undefined,
              readOnlyLock: saved.readOnlyReason?.lock,
            };
          }
        }
        let viewId = route?.view ?? discardDraft?.viewId ?? installation.chain.rootViewId;
        if (
          fromReturn
          && route
          && !installation.scenes.has(viewId)
          && installation.scenes.has(installation.chain.rootViewId)
        ) {
          const fallbackRoute = { map: route.map, view: installation.chain.rootViewId };
          if (!sameProjectRoute(fallbackRoute, source?.entry?.route)) {
            viewId = installation.chain.rootViewId;
            route = fallbackRoute;
            entry = { ...entry, route };
            canonicalizedRoute = true;
          }
        }
        if (!installation.scenes.has(viewId)) throw new Error('The document has no such diagram.');
        if (route?.node && !installation.projected.get(viewId)?.nodes?.some(node => node.id === route.node)) {
          missingNode = route.node;
          const { node: _droppedNode, ...withoutNode } = route;
          route = withoutNode;
          entry = { ...entry, route: withoutNode };
          canonicalizedRoute = true;
        }
        const session = inFile ? source.session : createChainEditorSession(installation);
        await stage({
          installation, session, viewId, canWrite: targetClient.canWrite,
          camera: visitCamera(),
          canBack: position === undefined ? ((replaceUnbuilt || replaceMissing) ? history.canBack : Boolean(source) || history.canBack) : position > 0,
          restoreDraft: Boolean(inFile && session.hasChanged(viewId)),
        });
      };

      saved = refreshed ?? (client ? await wait(client.read({ builtVersion })) : null);
      if (!entry.empty) await prepare(saved);
      while (true) {
        let departureVersion;
        if (source && !inFile) {
          await flushSource();
          const pendingSave = source.session.pendingSave;
          if (pendingSave) {
            const result = await runAttributed(() => wait(pendingSave), sourceFilePath());
            if (result.error) throw tagFailure(result.error, sourceFilePath());
            await flushSource();
          }
          const write = source.session.latestWrite;
          if (write && write !== observedWrite) {
            const result = await runAttributed(() => wait(write.promise), sourceFilePath());
            if (result.error) throw tagFailure(result.error, sourceFilePath());
            observedWrite = write;
          }
          departureVersion = source.session.version;
          // Discard applies only to the draft present at the click. A later
          // edit or save must never inherit permission to replace that draft.
          if (discardDraft && (departureVersion !== discardDraft.version || observedWrite !== startingWrite)) {
            throw new Error('The draft changed while reopening. Review your changes and try again.');
          }
          if (source.session.snapshot().dirty && !discardDraft) {
            prompted = true;
            const { action, version } = await wait(new Promise((resolve, reject) => {
              setPrompt({
                label, canSave: source.session.canSave && !(forceReopen && refreshCatalog && sameRoute),
                choose: action => {
                  if (action !== 'stay') {
                    try { source.editor.capture(); }
                    catch (failure) { reject(tagFailure(failure, sourceFilePath())); return; }
                  }
                  resolve({ action, version: source.session.version });
                },
                download: async () => {
                  try {
                    const ok = await source.editor.flush();
                    if (signal.aborted) return;
                    if (!ok) {
                      reject(tagFailure(editFailure(source.editor), sourceFilePath()));
                      return;
                    }
                    const { error: failure } = await source.session.save({ copy: true });
                    if (!signal.aborted && failure) reject(tagFailure(failure, sourceFilePath()));
                  } catch (failure) {
                    if (!signal.aborted) reject(tagFailure(failure, sourceFilePath()));
                  }
                },
              });
            }));
            setPrompt(null);
            if (action === 'stay') return;
            await flushSource();
            if (source.session.version !== version) continue;
            departureVersion = version;
            if (action === 'save') {
              const result = await runAttributed(() => wait(source.session.save()), sourceFilePath());
              if (result.error) throw tagFailure(result.error, sourceFilePath());
              if (!result.confirmed) {
                if (source.sketch) return;
                continue;
              }
              observedWrite = source.session.latestWrite;
            }
          }
        }

        let restaged = false;
        while (client) {
          // Every staged editor must match a read made after its installation.
          const latest = await wait(client.read({ builtVersion }));
          if (latest.revision === saved.revision && latest.readOnly === saved.readOnly && latest.path === saved.path
            && JSON.stringify(latest.readOnlyReason) === JSON.stringify(saved.readOnlyReason)) break;
          if (restaged) throw new Error('The document keeps changing. Try opening it again.');
          releaseStage();
          saved = latest;
          await prepare(saved);
          restaged = true;
        }
        if (source) captureSource();
        if (source && !inFile && (source.session.version !== departureVersion || source.session.pendingSave
          || source.session.latestWrite !== observedWrite)) continue;

        const currentIndex = !refreshCatalog && !switching && catalogRef.current?.project === index?.project ? catalogRef.current : index;
        const nextCatalog = route && !inFile && !sketch && !unbuilt && !missing ? catalogWithAdmittedMember(currentIndex, route, slot.installation) : currentIndex;
        const replaceCurrentEntry = Boolean(replaceCurrent) || (reopen && sameVisit) || replaceUnbuilt || replaceMissing;
        commitHistory(entry, replaceCurrentEntry ? (position ?? history.currentIndex) : position,
          'The browser address changed during navigation. Choose the diagram again.');
        if (replaceCurrentEntry || canonicalizedRoute) history.replaceCurrent(entry);
        if (source) rememberCamera(source);
        // Publish the admitted editor, Save binding and selected URL in the same turn.
        owned = undefined;
        if (source?.entry.route && !source.missing) lastVisit.current.set(selected.current, source.entry.route);
        selected.current = projectId;
        if (switching) {
          refreshRef.current?.abort();
          refreshRef.current = null;
        }
        const hasTasks = offersTasks(projectsRef.current?.find(item => item.id === projectId));
        if (switching && !hasTasks) history.selectSection(false);
        flushSync(() => {
          if (switching) setRefreshing(false);
          if (switching && !hasTasks) setTasksOpen(false);
          if (nextCatalog?.library && (switching || !catalogRef.current)) {
            setCollapsedGroups(readerPreferences(projectId).groups);
          } else if (switching) setCollapsedGroups(null);
          activeRef.current = slot ?? null;
          catalogRef.current = nextCatalog;
          setActive(slot);
          setProjectProblem(unavailable ?? null);
          if (missingNode) setError(new Error(`Card "${missingNode}" is missing from this view. Choose another card or page in Contents.`));
          else dismissError();
          setStaged(null);
          setPending(null);
          setCatalog(nextCatalog);
        });
        return true;
      }
    } catch (failure) {
      if (!signal.aborted) {
        const explicitPath = Boolean(failure && typeof failure === 'object' && (EXPLICIT_FILE_PATH in failure || failure.nestedCanvas));
        const filePath = failure?.nestedCanvas
          ? null
          : explicitPath
            ? failure[EXPLICIT_FILE_PATH]
            : targetFilePath(index, route ?? entry?.unavailableRoute, {
              saved: saved ?? ((sameRoute || inFile) ? (source?.sketch ? source.session?.binding : source?.installation?.binding) : undefined),
              file: entry?.file,
            });
        const nextError = describeFailure(label, builtVersion
          ? new Error('The built map could not be confirmed. Refresh the library and check the saved file.')
          : failure, filePath, { explicitPath });
        if (!explicitPath && entry?.file && !entry.rebuild && failure.code === 'UNSUPPORTED_MAPPING_VERSION' && failure.rebuildAvailable) {
          nextError.rebuildFile = entry.file;
        }
        if (nextError.code === 'DOCUMENT_CHANGED' && !failure?.nestedCanvas) {
          if (!explicitPath && route?.map) {
            nextError.retryEntry = {
              project: projectId,
              route,
              returnTo: entry.returnTo,
              ...(expectedModelId && { expectedModelId }),
              ...(fromReturn && { fromReturn: true }),
            };
          } else if (filePath && filePath === sourceFilePath()) nextError.retryEntry = source.entry;
        }
        setError(nextError);
      }
    } finally {
      releaseStage();
      if (!signal.aborted) {
        await wait(history.restore()).catch(() => {});
        if (!signal.aborted) {
          setPending(null);
          setPrompt(null);
          if (prompted && source === activeRef.current) requestAnimationFrame(() => {
            if (activeRef.current !== source || attemptRef.current !== attempt || document.activeElement !== document.body) return;
            if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
            if (document.activeElement === document.body) source.editor.focus();
          });
        }
      }
    }
  }

  useEffect(() => {
    mounted.current = true;
    let disposed = false;
    let pendingVisit;
    history.start();
    workspace?.list().then(list => {
      if (disposed) return;
      projectsRef.current = list;
      const canShowTasks = offersTasks(list.find(item => item.id === selected.current));
      if (!canShowTasks) {
        history.selectSection(false);
        setTasksOpen(false);
      }
      setProjects(list);
    })
      .catch(failure => {
        if (disposed) return;
        history.selectSection(false);
        setTasksOpen(false);
        setWorkspaceError(attachFileErrorContext(failure));
      });
    const visit = (entry, position, url) => {
      if (position === null && activeRef.current) {
        attemptRef.current?.abort();
        setStaged(null);
        setPending(null);
        setPrompt(null);
      } else {
        if (!entry) {
          // A clean reload restores positions from history and routes from public URLs.
          try {
            const id = new URL(url).searchParams.get('project');
            if (id && (workspace || id === projectClient.id)) {
              entry = { project: id, route: readProjectRoute(url, id, null, { allowMissingView: true }) };
            }
          }
          catch { /* A detached import has no saved bytes after reload. */ }
        }
        // Returning to the launch position still needs an editor during cold startup.
        transition(entry, position ?? history.currentIndex);
      }
    };
    const stopHistory = history.listen((entry, position, url) => {
      if (!catalogRef.current && !workspace) pendingVisit = { entry, position, url };
      else visit(entry, position, url);
    });
    const beforeUnload = event => {
      const current = activeRef.current;
      if (current && (!current.editor.capture() || current.session.snapshot().dirty)) {
        event.preventDefault();
        event.returnValue = true;
      }
    };
    const saveCamera = () => {
      const current = activeRef.current;
      if (current) rememberCamera(current);
    };
    window.addEventListener('pagehide', saveCamera);
    window.addEventListener('beforeunload', beforeUnload);
    const reload = isBrowserReload();
    const hasProjectParam = new URL(launchUrl).searchParams.has('project');
    let initialRoute = null;
    let initialRouteError;
    try {
      if (hasProjectParam) initialRoute = readProjectRoute(launchUrl, projectClient.id, null, { allowMissingView: true });
    } catch (failure) { initialRouteError = failure; }
    if (workspace && !initialRouteError) {
      transition({ project: projectClient.id, route: initialRoute }, undefined, { refreshCatalog: reload });
    } else {
      // Even a malformed address needs its library so the reader can choose a valid page.
      const startup = new AbortController();
      attemptRef.current = startup;
      const { signal } = startup;
      const refreshInitial = reload || initialRoute?.view === unbuiltView;
      projectClient.readCatalog({ refresh: refreshInitial, signal }).then(async loaded => {
        if (signal.aborted) return;
        let currentCatalog = loaded;
        if (!refreshInitial && initialRoute && shouldRefreshForRoute(currentCatalog, initialRoute)) {
          currentCatalog = await projectClient.readCatalog({ refresh: true, signal });
          if (signal.aborted) return;
        }
        // Library launch IDs are unique. An explicit catalog may reuse an ID
        // with a different tree, so its disclosure choices stay in memory.
        if (currentCatalog.library) setCollapsedGroups(readerPreferences(projectClient.id).groups);
        catalogRef.current = currentCatalog;
        setCatalog(currentCatalog);
        if (pendingVisit && pendingVisit.position !== null) {
          return visit(pendingVisit.entry, pendingVisit.position, pendingVisit.url);
        }
        if (initialRouteError) {
          setError(attachFileErrorContext(initialRouteError));
          return;
        }
        if (!hasProjectParam) return;
        const route = initialRoute ?? currentCatalog.entry;
        if (route) return transition({ route });
      }).catch(failure => { if (!signal.aborted) setError(attachFileErrorContext(failure)); });
    }
    return () => {
      disposed = true;
      mounted.current = false;
      refreshRef.current?.abort();
      attemptRef.current?.abort();
      stopHistory();
      window.removeEventListener('pagehide', saveCamera);
      window.removeEventListener('beforeunload', beforeUnload);
    };
  }, [projectClient, workspace, history, launchUrl]);

  const discard = (slot, viewId) => {
    if (slot !== activeRef.current || slot.session.pendingSave || pending) return;
    if (!slot.editor.capture()) {
      reportDocumentError(editFailure(slot.editor));
      return;
    }
    return transition(slot.entry, undefined, {
      discardDraft: { version: slot.session.version, viewId }, forceReopen: true, replaceCurrent: true,
      refreshCatalog: Boolean(slot.entry.route && catalogRef.current?.library),
    });
  };

  const navigate = async (route, origin, options) => {
    const source = activeRef.current?.entry;
    const insideSubpage = sameProjectRoute(source?.route, route) && !sameProjectRoute(source.returnTo?.route, route) && !sameProjectRoute(sectionEntry(catalogRef.current, route, contents), route);
    const returnTo = origin ?? (insideSubpage ? source.returnTo : null);
    const committed = await transition({ route, returnTo }, undefined, { refresh: true, ...options });
    const current = activeRef.current;
    if (committed && railOpen && window.innerWidth <= 600 && sameProjectRoute(current?.entry.route, route)
      && current.entry.route.node === route.node) {
      flushSync(() => setRailOpen(false));
      current.editor.api?.refresh?.();
      // A newer revision of the same page inherits the manual camera with
      // Contents open. Let the observer compensate for closing it as usual.
      const keepPosition = sameProjectRoute(source?.route, route) && !route.node && current.editor.cameraForVisit?.();
      if (!keepPosition) current.editor.resizeVisit?.();
      if (!route.node) current.editor.focus();
    }
  };
  const actionErrorFilePath = (owner, map, target) => {
    const ownerSaved = owner?.entry?.route?.map === map
      ? (owner.sketch ? owner.session?.binding : owner.installation?.binding)
      : undefined;
    const member = map ? catalogRef.current?.documents?.find(item => item.id === map) : null;
    const sourceBase = catalogRef.current?.library?.path
      || (catalogRef.current?.library ? (catalogRef.current.library.folder ?? '.locus-map') : catalogRef.current?.folder);
    const sourceFile = member?.sourcePath
      ? (sourceBase ? `${sourceBase.replace(/\/+$/u, '')}/${member.sourcePath}` : member.sourcePath)
      : null;
    return map
      ? (target === 'source' && sourceFile ? sourceFile : targetFilePath(catalogRef.current, { map }, { saved: ownerSaved }))
      : catalogRef.current?.workspace?.projectPath;
  };
  const openInEditor = (editor, map, target) => {
    dismissError();
    const owner = activeRef.current;
    const projectId = selected.current;
    return (workspace?.client(projectId) ?? projectClient).openInEditor(map, target, editor).catch(failure => {
      if (mounted.current && projectId === selected.current && owner === activeRef.current) {
        setError(attachFileErrorContext(failure, actionErrorFilePath(owner, map, target)));
      }
    });
  };
  const revealInFileManager = (map, target) => {
    dismissError();
    const owner = activeRef.current;
    const projectId = selected.current;
    const targetClient = workspace?.client(projectId) ?? projectClient;
    if (typeof targetClient.revealInFileManager !== 'function') return Promise.resolve();
    return targetClient.revealInFileManager(map, target).catch(failure => {
      if (mounted.current && projectId === selected.current && owner === activeRef.current) {
        setError(attachFileErrorContext(failure, actionErrorFilePath(owner, map, target)));
      }
    });
  };
  const toggleGroup = folder => setCollapsedGroups(previous => {
    const next = new Set(previous ?? contents.initiallyCollapsed);
    if (next.has(folder)) next.delete(folder);
    else next.add(folder);
    return next;
  });
  async function buildTopic(slot, doc) {
    const attempt = attemptRef.current;
    const client = workspace?.client(selected.current) ?? projectClient;
    const result = await client.buildTopic(doc.id, doc.buildVersion);
    if (!mounted.current || activeRef.current !== slot || attemptRef.current !== attempt || priorSection.current) return;
    if (result.kind === 'script') {
      await refreshLibrary();
      return result;
    }
    await refreshLibrary({ built: result });
  }
  async function refreshLibrary({ built } = {}) {
    refreshRef.current?.abort();
    const request = new AbortController();
    refreshRef.current = request;
    const id = selected.current;
    const startingSlot = activeRef.current;
    const startingAttempt = attemptRef.current;
    const isCurrent = () => refreshRef.current === request && !request.signal.aborted && selected.current === id && mounted.current;
    const isSameVisit = () => isCurrent() && activeRef.current === startingSlot && attemptRef.current === startingAttempt;
    const targetClient = workspace?.client(id) ?? projectClient;
    setRefreshing(true);
    try {
      const refreshed = await targetClient.readCatalog({ refresh: true, signal: request.signal });
      if (!isCurrent()) return;
      catalogRef.current = refreshed;
      setCatalog(refreshed);
      if (!isSameVisit()) return;
      const current = startingSlot;
      if (built && current?.unbuilt && !priorSection.current) {
        const row = refreshed.documents.find(doc => doc.id === built.map);
        if (row?.status !== 'available' || row.pinUnavailable || row.views[0]?.id !== built.view) {
          throw new Error('The built map changed or is unavailable. Check the library and refresh.');
        }
        const opened = await transition({ ...current.entry, route: { map: built.map, view: built.view } }, undefined,
          { replaceCurrent: true, builtVersion: built.version });
        if (opened && built.warning) {
          setError(new Error('The map opened, but build records or cleanup may be incomplete. Check the topic before rebuilding.'));
        }
        return;
      }
      if (current?.missing && current.entry?.route?.map) {
        if (!resolveMissingRouteState(refreshed, current.entry.route)) {
          await transition(refreshedSlotEntry(current.entry, id, current.entry.route), undefined, { replaceCurrent: true });
        } else {
          dismissError();
        }
        return;
      }
      if (!current || current.unbuilt || !current.entry?.route?.map) {
        dismissError();
        return;
      }
      const route = current.entry.route;
      const member = refreshed.documents.find(doc => doc.id === route.map);
      if (isCleanActiveSlot(current)) {
        if (!member || member.status === 'unavailable' || member.status === 'unbuilt') {
          await transition(
            refreshedSlotEntry(current.entry, id, route),
            undefined,
            { allowMissing: true, replaceCurrent: true },
          );
          return;
        }
        const hasView = Boolean(route.view && member.views?.some(view => view.id === route.view));
        const nextRoute = hasView
          ? route
          : { map: route.map, view: member.views[0].id };
        await transition(
          refreshedSlotEntry(current.entry, id, nextRoute),
          undefined,
          { refresh: true, forceReopen: !hasView, replaceCurrent: true, preserveViewIfUnchanged: true },
        );
        return;
      }
      // Dirty or busy editor: preserve unsaved edits and any held write lock.
      if (!member) {
        setError(attachFileErrorContext(
          Object.assign(
            new Error('This map is no longer in the library. Your unsaved edits remain open; download a copy to keep them.'),
            { code: 'DOCUMENT_MISSING' },
          ),
          slotFilePath(current, refreshed),
        ));
        return;
      }
      if (member.status === 'unavailable') {
        setError(attachFileErrorContext(
          Object.assign(
            new Error(`${member.diagnostic?.message || 'This map became unavailable on disk.'} Your unsaved edits remain open.`),
            { code: member.diagnostic?.code ?? 'DOCUMENT_CHANGED', retryEntry: current.entry },
          ),
          slotFilePath(current, refreshed),
        ));
        return;
      }
      if (member.status === 'unbuilt') {
        setError(attachFileErrorContext(
          Object.assign(
            new Error('The built map file is no longer in the library. Your unsaved edits remain open; download a copy to keep them.'),
            { code: 'DOCUMENT_MISSING' },
          ),
          slotFilePath(current, refreshed),
        ));
        return;
      }
      if (typeof targetClient.previewDocument === 'function' && current.session?.savedRevision) {
        try {
          const preview = await targetClient.previewDocument(route.map, { signal: request.signal });
          if (!isSameVisit()) return;
          if (preview?.revision && preview.revision !== current.session.savedRevision) {
            setError(attachFileErrorContext(
              Object.assign(
                new Error('The saved file changed on disk while you have unsaved edits. Keep editing, download a copy or discard your edits to open the latest version.'),
                { code: 'DOCUMENT_CHANGED', retryEntry: current.entry },
              ),
              slotFilePath(current, refreshed),
            ));
            return;
          }
        } catch {
          if (!isSameVisit()) return;
          // Ignore preview errors here; Save still enforces revision checks on the server.
        }
      }
      if (!isSameVisit()) return;
      dismissError();
    } catch (failure) {
      if (isSameVisit()) setError(attachFileErrorContext(built
        ? new Error('The map was created, but the library could not confirm it. Refresh the library and check the file.')
        : failure, catalogRef.current?.library?.path));
    } finally {
      if (refreshRef.current === request && mounted.current) {
        refreshRef.current = null;
        setRefreshing(false);
      }
    }
  }
  const libraryButtons = catalog?.library && <div className="lm-library-actions">
    {catalog.library.sketches && <button type="button" aria-label="New drawing" title="New drawing"
      onClick={() => transition({ project: selected.current, sketchDraft: true })}><ControlIcon name="new" /><span>New drawing</span></button>}
    <button type="button" aria-label="Refresh library" title="Refresh library" disabled={refreshing || Boolean(pending)}
      onClick={refreshLibrary}><ControlIcon name="refresh" /><span>Refresh library</span></button>
  </div>;
  const libraryActions = !railOpen && libraryButtons;
  const libraryRail = {
    actions: libraryButtons,
    projectFolder: catalog?.workspace && <ProjectLocation workspace={catalog.workspace} library={catalog.library}
      onOpenProject={openInEditor} onRevealProject={() => revealInFileManager()} />,
    contents, width, onResize, railScroll, collapsedGroups, onToggleGroup: toggleGroup,
    onExpandAll: () => setCollapsedGroups(new Set()) };
  function libraryRailToggle(id, index) {
    return index ? <RailToggle open={railOpen} controls={id} onClick={toggleRail} /> : null;
  }
  function libraryRailPanel(id, index, route, tree, visible, location) {
    return index && railOpen ? <ProjectRail id={id} catalog={index} route={route} active={visible} onNavigate={navigate} location={location}
      {...libraryRail} contents={tree} collapsedGroups={visible ? collapsedGroups : tree.initiallyCollapsed} /> : null;
  }
  const openDetail = (slot, destination) => {
    if (slot !== activeRef.current || !sameProjectRoute(slot.entry.route, destination?.from)) return;
    const targets = qualifiedDetailTargets(catalogRef.current, slot.entry.route, slot.installation);
    const target = targets.get(destination.from.trigger);
    if (!target || target.disabled || !sameProjectRoute(target.destination.to, destination.to) || target.destination.to.node !== destination.to.node) return;
    const node = slot.installation.model.nodes.find(item => item.id === destination.from.trigger);
    navigate(target.destination.to, {
      route: { map: slot.entry.route.map, view: slot.entry.route.view, ...(node && { node: node.id }) },
      title: node?.label || slot.installation.model.title,
      modelId: slot.installation.model.id,
    });
  };
  const resolveDetailPreview = useCallback(async target => {
    const destination = target?.destination;
    if (!destination?.to?.map || target.disabled) return null;
    const targetClient = workspace?.client(selected.current) ?? projectClient;
    if (typeof targetClient?.previewDocument !== 'function') return null;
    let previewInstallation = null;
    try {
      const saved = await targetClient.previewDocument(destination.to.map);
      if (!saved?.bundle) return null;
      if (saved.kind === 'sketch') {
        return { format: 'excalidraw', drawing: saved.bundle, title: target.title };
      }
      previewInstallation = await openChainBundle(saved.bundle);
      const targetViewId = destination.to.view ?? previewInstallation.chain.rootViewId;
      const targetModel = previewInstallation.projected.get(targetViewId);
      const targetScene = previewInstallation.scenes.get(targetViewId);
      if (!targetModel || !targetScene) {
        previewInstallation.dispose();
        return null;
      }
      const owned = previewInstallation;
      previewInstallation = null;
      return {
        format: 'locus-map',
        model: targetModel,
        scene: targetScene,
        assetUrls: owned.assetUrls,
        title: target.title,
        dispose: () => owned.dispose(),
      };
    } catch {
      previewInstallation?.dispose?.();
      return null;
    }
  }, [workspace, projectClient]);
  const openFile = () => input.current?.click();
  const rebuild = () => transition({ file: rebuildInput, rebuild: true });
  const showTasks = open => {
    history.selectSection(open);
    setTasksOpen(open);
  };
  const selectProjectTab = id => {
    if (id !== selected.current || pending) {
      const switchingTab = id !== selected.current;
      transition(
        switchingTab
          ? { project: id, route: lastVisit.current.get(id) ?? readerPreferences(id).route }
          : activeTabEntry(activeRef.current?.entry, id),
        undefined,
        { fallbackToEntry: switchingTab },
      );
    }
  };
  const effectiveWorkspace = useMemo(() => workspace ?? (
    (catalog?.library?.taskSources?.length || catalog?.library?.inputMaps?.length)
      ? {
        async readMapInputs(project, map, signal) {
          const response = await fetch('/api/project/map-inputs?' + new URLSearchParams({ project, map }),
            { cache: 'no-store', redirect: 'error', signal });
          if (!response.ok) throw new Error('The configured map inputs are unavailable.');
          return response.json();
        },
        async readTasks(project, selection, signal) {
          const query = new URLSearchParams({ project, ...selection });
          const reply = await fetch('/api/project/tasks?' + query, { cache: 'no-store', redirect: 'error', signal });
          const result = await reply.json();
          if (!reply.ok) throw new Error(result.message || 'Cannot read project tasks.');
          return result;
        },
      }
      : null
  ), [workspace, catalog?.library?.taskSources, catalog?.library?.inputMaps]);
  const currentProject = projects?.find(item => item.id === selectedId)
    ?? (catalog?.library ? {
      id: selectedId,
      name: catalog.library.name,
      taskSources: catalog.library.taskSources,
      inputMaps: catalog.library.inputMaps,
    } : null);
  const projectTabs = Boolean(projects?.length || (effectiveWorkspace && offersTasks(currentProject))) && <><ProjectTabs projects={projects} selected={selected.current} onSelect={selectProjectTab} />{effectiveWorkspace && offersTasks(currentProject) && <nav className="lm-project-sections" aria-label="Project sections">
    <button type="button" aria-pressed={!tasksOpen} onClick={() => showTasks(false)}>Maps</button>
    <button type="button" aria-pressed={tasksOpen} disabled={Boolean(prompt || pending)} onClick={() => showTasks(true)}>Tasks</button>
  </nav>}</>;
  const renderSettings = settingsProps => {
    const isContext = settingsProps && typeof settingsProps === 'object'
      && ('buildProvenance' in settingsProps || 'buildTools' in settingsProps || 'activeViewId' in settingsProps);
    const buildTools = isContext ? settingsProps.buildTools : settingsProps;
    const buildProvenance = isContext ? settingsProps.buildProvenance : undefined;
    const activeViewId = isContext ? settingsProps.activeViewId : undefined;
    return <ViewerSettings workspace={workspace} selectedProjectId={selectedId}
      canWrite={Boolean((workspace?.client(selectedId) ?? projectClient).canWrite)}
      onSelectProject={workspace ? selectProjectTab : undefined}
      buildTools={buildTools} buildProvenance={buildProvenance} activeViewId={activeViewId} />;
  };
  const viewerSettings = renderSettings();
  const libraryWarnings = contents?.diagnostics.length
    ? <LibraryWarnings key={selectedId} diagnostics={contents.diagnostics} />
    : null;
  const renderSlot = (slot, visible) => {
    const slotCatalog = visible ? catalog : slot.catalog;
    const slotContents = visible ? contents : slot.contents;
    const slotReturnTo = projectReturnTarget(slotCatalog, slot.entry.route, slot.entry.returnTo, slotContents, slot.installation);
    const destination = visible && railOpen && slotReturnTo && slotContents?.destination(slot.entry.route);
    const parent = destination && slotContents.rowByKey.get(destination.ancestors.at(-1));
    const returnInTree = Boolean(parent && !slotReturnTo.route.node && !slotReturnTo.modelMismatch
      && sameProjectRoute(parent, slotReturnTo.route)
      && !destination.ancestors.some(key => collapsedGroups.has(key)));
    const sketchReturn = slotReturnTo ? {
      inTree: returnInTree,
      title: destinationTitle(
        slotReturnTo.modelMismatch ? undefined : slotCatalog?.documents?.find(doc => doc.id === slotReturnTo.route.map),
        slotReturnTo.route.view,
        slotReturnTo.title,
      ),
      onReturn: () => navigate(slotReturnTo.route, undefined, {
        fromReturn: true,
        ...(slotReturnTo.modelId && { expectedModelId: slotReturnTo.modelId }),
      }),
    } : null;
    const sketchMapId = slot.entry.route?.map;
    const sketchFolder = sketchMapId && slotContents?.locations?.get(sketchMapId);
    const sketchSavedAddress = typeof window !== 'undefined' && slot.session?.binding && slotCatalog && slot.entry.route
      ? savedDiagramAddress(window.location, slot.session.binding, { catalog: slotCatalog, route: slot.entry.route }, sketchView)
      : null;
    const unbuiltDoc = slot.unbuilt
      ? (slotCatalog?.documents?.find(doc => doc.id === slot.entry.route?.map) ?? slot.doc)
      : null;
    const unbuiltMapId = unbuiltDoc?.id ?? slot.entry.route?.map;
    const unbuiltFolder = unbuiltMapId && slotContents?.locations?.get(unbuiltMapId);
    const unbuiltIsDraft = Boolean(unbuiltMapId && slotContents?.isDraft?.has(unbuiltMapId));
    const missingRoute = slot.missing ? slot.entry.route : null;
    const liveMissingState = slot.missing
      ? (resolveMissingRouteState(slotCatalog, missingRoute) ?? slot.missingState)
      : null;
    return <div key={slot.key} className={visible ? 'lm-project-active' : 'lm-project-staged'}
      aria-hidden={!visible || undefined} inert={!visible ? '' : undefined}>
      {slot.missing ? <MissingMapScreen route={missingRoute}
        reason={liveMissingState?.reason ?? 'not-found'}
        member={liveMissingState?.member ?? null}
        diagnostic={liveMissingState?.diagnostic ?? null}
        catalog={slotCatalog} contents={slotContents} active={visible}
        onInstalled={editor => slot.onInstalled(editor)} controls={projectTabs} openFile={openFile}
        fileMessage={visible ? <FileMessage error={message} onOpenLatest={openLatest} rebuildAvailable={Boolean(rebuildInput)} onRebuild={rebuild} onDismiss={dismissMessage} /> : null}
        canBack={visible ? history.canBack : slot.canBack} onBack={history.back}
        libraryWarnings={visible && !tasksOpen ? libraryWarnings : null}
        viewerSettings={visible && !tasksOpen ? viewerSettings : null}
        railToggle={libraryRailToggle('lm-missing-contents-' + slot.key, slotCatalog)}
        side={libraryRailPanel('lm-missing-contents-' + slot.key, slotCatalog, null, slotContents, visible)}
        refreshing={refreshing} busy={Boolean(pending)}
        onRefresh={slotCatalog?.library ? refreshLibrary : undefined}
        onNavigate={navigate}
        libraryActions={visible && libraryActions} />
      : slot.unbuilt ? <UnbuiltTopicScreen doc={unbuiltDoc} catalog={slotCatalog} active={visible}
        onInstalled={editor => slot.onInstalled(editor)} controls={projectTabs} openFile={openFile}
        fileMessage={visible ? <FileMessage error={message} onOpenLatest={openLatest} rebuildAvailable={Boolean(rebuildInput)} onRebuild={rebuild} onDismiss={dismissMessage} /> : null}
        returnTo={visible ? sketchReturn : null}
        canBack={visible ? history.canBack : slot.canBack} onBack={history.back}
        libraryWarnings={visible && !tasksOpen ? libraryWarnings : null}
        viewerSettings={visible && !tasksOpen ? viewerSettings : null}
        railToggle={libraryRailToggle('lm-unbuilt-contents-' + slot.key, slotCatalog)}
        side={libraryRailPanel('lm-unbuilt-contents-' + slot.key, slotCatalog, slot.entry.route, slotContents, visible,
          visible && catalog?.workspace && <ProjectLocation showProject={false} workspace={catalog.workspace} library={catalog.library}
            folder={unbuiltFolder}
            sourcePath={unbuiltDoc?.sourcePath} documentLabel="Built map not created yet"
            onOpenSource={editor => openInEditor(editor, unbuiltMapId, 'source')} onRevealSource={() => revealInFileManager(unbuiltMapId, 'source')} />)}
        isDraft={unbuiltIsDraft}
        onOpenSource={editor => openInEditor(editor, unbuiltMapId, 'source')}
        onBuild={visible && !tasksOpen && unbuiltDoc?.buildVersion && slotCatalog?.workspace?.buildAvailable
          ? () => buildTopic(slot, unbuiltDoc) : undefined}
        busy={refreshing || Boolean(pending)}
        onOpenBuilt={viewId => navigate({ map: unbuiltMapId, view: viewId })}
        libraryActions={visible && libraryActions} />
      : slot.sketch ? <SketchCanvas session={slot.session} onDiscard={() => discard(slot)} opening={Boolean(pending)} initialCamera={slot.camera} active={visible} onInstalled={editor => slot.onInstalled(editor)}
        onInstallError={slot.onInstallError} controls={projectTabs} route={slot.entry.route} openFile={openFile} error={visible ? message : null} onFileError={reportDocumentError}
        fileMessage={visible ? <FileMessage error={message} onOpenLatest={openLatest} rebuildAvailable={Boolean(rebuildInput)} onRebuild={rebuild} onDismiss={dismissMessage} /> : null}
        returnTo={visible ? sketchReturn : null}
        canBack={visible ? history.canBack : slot.canBack} onBack={history.back} savedAddress={sketchSavedAddress}
        libraryWarnings={visible && !tasksOpen ? libraryWarnings : null}
        viewerSettings={visible && !tasksOpen ? viewerSettings : null}
        railToggle={libraryRailToggle('lm-sketch-contents-' + slot.key, slotCatalog)}
        side={libraryRailPanel('lm-sketch-contents-' + slot.key, slotCatalog, slot.entry.route, slotContents, visible,
          visible && catalog?.workspace && <ProjectLocation showProject={false} workspace={catalog.workspace} library={catalog.library}
            documentPath={slot.session.binding?.documentPath} relativePath={slot.session.binding?.path ?? slot.entry.route?.map}
            folder={sketchFolder || slot.session.binding?.path}
            documentLabel="Open drawing"
            onOpenDocument={editor => openInEditor(editor, slot.entry.route?.map)} onRevealDocument={() => revealInFileManager(slot.entry.route?.map)} />)}
        libraryActions={visible && libraryActions} /> : <InstalledViewChain installation={slot.installation} editorSession={slot.session} onDiscard={(_session, viewId) => discard(slot, viewId)}
        stage={{ viewId: slot.viewId, camera: slot.camera, active: visible, restoreDraft: slot.restoreDraft,
          onInstalled: editor => slot.onInstalled(editor), onInstallError: slot.onInstallError }}
        project={{ projectTabs, openLatest: visible ? openLatest : undefined, libraryWarnings: visible && !tasksOpen ? libraryWarnings : null, renderSettings: visible && !tasksOpen ? renderSettings : null, libraryActions: visible && (!railOpen || !slot.entry.route) ? libraryButtons : null, returnTo: slotReturnTo && { ...slotReturnTo, inTree: returnInTree }, route: slot.entry.route, contents: slotContents, catalog: slotCatalog, railOpen, toggleRail, navigate, back: history.back,
          libraryRail: visible ? libraryRail : { ...libraryRail, contents: slot.contents, collapsedGroups: slot.contents?.initiallyCollapsed },
          openMapInEditor: editor => openInEditor(editor, slot.entry.route?.map), revealMapInFileManager: () => revealInFileManager(slot.entry.route?.map),
          openSourceInEditor: editor => openInEditor(editor, slot.entry.route?.map, 'source'), revealSourceInFileManager: () => revealInFileManager(slot.entry.route?.map, 'source'),
          canBack: visible ? history.canBack : slot.canBack, openDetail: destination => openDetail(slot, destination),
          resolveDetailPreview, canWrite: slot.canWrite, opening: Boolean(pending),
          retryWrite: () => transition(slot.entry, undefined, { retryWrite: true }) }}
        fileError={visible ? message : null} rebuildAvailable={Boolean(rebuildInput)}
        onOpen={openFile} onRebuild={rebuild} onDismissError={dismissMessage}
        onFileError={failure => { if (slot.session === activeRef.current?.session) reportDocumentError(failure); }} />}
    </div>;
  };

  const startupFileMessage = <FileMessage error={message} onOpenLatest={openLatest} rebuildAvailable={Boolean(rebuildInput)}
    onRebuild={rebuild} onDismiss={dismissMessage} />;
  const monitoredMap = !tasksOpen && !active?.unbuilt && !active?.missing && active?.entry.route?.map;
  const activeDoc = monitoredMap && catalog?.documents?.find(doc => doc.id === monitoredMap);
  const isMapSourceInput = Boolean(monitoredMap && effectiveWorkspace && currentProject?.inputMaps?.includes(monitoredMap));
  const isMainWithMjs = Boolean(
    monitoredMap === 'main/main.locus-map.json'
    && activeDoc?.sourcePath === 'main/main.mjs'
    && !catalog?.library?.scoped
    && (workspace?.credential || catalog?.mainFreshness),
  );
  const configuredInputs = isMapSourceInput || isMainWithMjs;
  return <div ref={host} className="lm-chain-host lm-project-host">
    {configuredInputs && <MapInputNotice key={selectedId + ':' + monitoredMap} workspace={effectiveWorkspace} project={selectedId} documentId={monitoredMap}
      session={active.session} refreshDocument={() => transition(active.entry, undefined, { refresh: true })}
      refreshLibrary={catalog?.library ? refreshLibrary : undefined}
      catalogFreshness={isMainWithMjs ? catalog?.mainFreshness ?? null : null}
      monitorWorkspace={Boolean(effectiveWorkspace && (isMapSourceInput || isMainWithMjs))} />}
    <input ref={input} className="lm-chain-file-input" type="file" accept=".json,.locus-map.json,application/json" aria-label="Choose a chain file"
      onChange={event => {
        const [file] = event.target.files ?? [];
        event.target.value = '';
        if (file && catalogRef.current) transition({ file });
      }} />
    <div className={tasksOpen ? 'lm-project-staged' : 'lm-project-active'} inert={tasksOpen ? '' : undefined}>
    {!active && <article className="lm-view-chain">
      <ViewerHeader projects={projectTabs} railToggle={catalog && <RailToggle open={railOpen} controls="lm-startup-contents" onClick={toggleRail} />}
        libraryActions={libraryActions}>
        {!tasksOpen && libraryWarnings}
        <div className="lm-chain-actions"><button type="button" disabled={!catalog} onClick={openFile}>Open chain file</button></div>
        {!tasksOpen && viewerSettings}
      </ViewerHeader>
      {startupFileMessage}
      <div className="lm-chain-current">
        {catalog && railOpen && <ProjectRail id="lm-startup-contents" catalog={catalog} onNavigate={navigate} {...libraryRail} />}
        <div className="lm-chain-layout">
          {!message && <div className="lm-empty" role="status">{pending ? `Opening ${pending}…` : projectProblem ? projectProblem.message : catalog?.library && !catalog.entry ? 'No saved maps found in this library.' : catalog ? 'Open a saved project map.' : 'Loading project…'}</div>}
        </div>
      </div>
    </article>}
    {[active && renderSlot(active, true), staged && staged !== active && renderSlot(staged, false)]}
    </div>
    {tasksOpen && <article className="lm-view-chain">
      <ViewerHeader projects={projectTabs}>
        {libraryWarnings}
        <div className="lm-shell-controls" ref={setTaskToolbar} />
        {viewerSettings}
      </ViewerHeader>
      <FileMessage error={message} onOpenLatest={openLatest} onDismiss={dismissMessage} />
      {(projects || currentProject) ? <ProjectTasks key={selectedId} project={currentProject} workspace={effectiveWorkspace} toolbarTarget={taskToolbar} />
        : !error && <p className="lm-task-message" role="status">Loading projects…</p>}
    </article>}
    {active && pending && !prompt && <p className="lm-project-pending" role="status">Opening {pending}…</p>}
    {prompt && <DepartureChoice prompt={prompt} />}
  </div>;
}
