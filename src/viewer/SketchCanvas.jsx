import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { CaptureUpdateAction, Excalidraw, restore, restoreLibraryItems, serializeAsJSON } from '@excalidraw/excalidraw';
import { ControlIcon } from './ControlIcon.jsx';
import { ViewerHeader } from './ViewerHeader.jsx';
import { SaveStatus, UnsavedChanges } from './SaveStatus.jsx';
import { SavedDiagramLink } from './SavedDiagramLink.jsx';
import { sketchSettings, sketchView } from '../bundle/sketch.js';
import { cameraFromAppState } from './viewChainState.js';
import { attachWheelZoom, observeDrawingFit, OPEN_ZOOM_MARGIN, ZOOM_STEP, zoomAtCenter } from './camera.js';
import { ZoomButtons } from './ZoomButtons.jsx';
import { captureSceneIdentity, samePersistedScene } from './sceneState.js';
import { decodeDrawingImage, drawingSettled, imageToolBusy, trackImageInsertions } from './sketchSettling.js';
import { sketchLibraryBinding } from './sketchLibrary.js';
import { EditHandoffButton } from './SceneEditPrompt.jsx';
import { snapshotEditScene } from './editHandoff.js';

const options = { canvasActions: { loadScene: false, saveToActiveFile: false, export: false, saveAsImage: false } };
const preventLinkOpen = (_element, event) => event.preventDefault();
const copy = (text, name) => {
  const href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = href;
  anchor.download = name;
  try { anchor.click(); }
  finally { URL.revokeObjectURL(href); }
};

async function restoreDrawing(drawing) {
  const fileIds = new Set(drawing.elements.filter(el => !el.isDeleted && el.type === 'image').map(el => el.fileId));
  await Promise.all([...fileIds].map(id => decodeDrawingImage(drawing.files[id])));
  const restored = restore({ ...drawing, appState: sketchSettings(drawing.appState) }, null, null, { repairBindings: true });
  const retained = new Map(restored.elements.filter(element => !element.isDeleted).map(element => [element.id, element.type]));
  if (drawing.elements.some(element => !element.isDeleted && retained.get(element.id) !== (element.type === 'draw' ? 'line' : element.type))) {
    throw new Error('Excalidraw could not restore all drawing elements.');
  }
  return {
    ...restored,
    appState: {
      ...restored.appState,
      viewModeEnabled: true,
      zenModeEnabled: true,
      exportEmbedScene: false,
      selectedElementIds: {},
      selectedGroupIds: {},
    },
  };
}

class SketchInstallBoundary extends React.Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error) { this.props.onError(error); }
  render() { return this.state.failed ? null : this.props.children; }
}

export async function createSketchSession({ saved, client, folder, onCreate }) {
  let binding = saved;
  const openedRevision = saved?.revision ?? null;
  let openedText;
  let text, baseline, revision = saved?.revision;
  let version = 0;
  let latestWrite = null;
  let pendingSave;
  let uncertain;
  let status = { dirty: false, saving: false, writeBlocked: false, error: null };
  const listeners = new Set();
  const publish = changes => {
    status = { ...status, ...changes, dirty: text !== baseline };
    for (const listener of listeners) listener();
  };
  const inserting = new Map();
  const imagesSettled = trackImageInsertions(saved?.bundle.elements ?? [], inserting);
  let lastCapturedScene = null;
  const session = {
    initialData: saved ? await restoreDrawing(saved.bundle) : null,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    snapshot: () => status,
    get version() { return version; },
    get savedRevision() { return revision; },
    get pendingSave() { return pendingSave; },
    get latestWrite() { return latestWrite; },
    get binding() { return binding; },
    get placingImage() { return [...inserting.values()].some(item => !item.userPlaced); },
    get canRecover() { return !binding && Boolean(uncertain); },
    get canSave() { return client.canWrite && !binding?.readOnly && !status.writeBlocked; },
    capture(elements, appState, files, editorBusy, recapture, { passive = false } = {}) {
      if (passive && text !== undefined && inserting.size === 0 && !editorBusy && drawingSettled(appState)
        && samePersistedScene(lastCapturedScene, elements, appState, files)) {
        return true;
      }
      if (!imagesSettled(elements, appState, files, editorBusy, recapture) || !drawingSettled(appState)) return false;
      const snapshot = serializeAsJSON(elements, appState, files, 'local');
      lastCapturedScene = captureSceneIdentity(elements, appState, files);
      openedText ??= snapshot;
      baseline ??= snapshot;
      if (text === snapshot) return true;
      if (text !== undefined) version++;
      text = snapshot;
      publish({});
      return true;
    },
    readEditHandoff(title) {
      return {
        target: { kind: 'sketch', document: binding?.documentPath ?? binding?.path ?? null,
          projectId: client.id, mapId: binding?.map, viewId: sketchView, title, openedRevision, knownRevision: revision ?? null },
        before: snapshotEditScene(JSON.parse(openedText)),
        after: snapshotEditScene(JSON.parse(text)),
      };
    },
    async save({ copy: download = false, recover = false } = {}) {
      if (pendingSave) return pendingSave;
      if (download) {
        copy(text, binding?.map.split('/').at(-1) ?? 'Drawing.excalidraw');
        return { confirmed: false };
      }
      if (!session.canSave) return { error: new Error('This drawing is read-only. Download a copy to keep your changes.') };
      const name = recover ? uncertain?.name : binding ? undefined : window.prompt(`Save drawing in ${folder}. Enter a name.`, '');
      if ((!binding && name === null) || (recover && !uncertain)) return { confirmed: false };
      const sent = recover ? uncertain.text : text;
      const firstSave = !binding;
      const operation = { result: null };
      pendingSave = operation.promise = (async () => {
        try {
          binding = recover ? await client.recoverSketch(name, sent) : firstSave ? await client.createSketch(name, sent)
            : await client.sketch(binding.map).save({ revision, text: sent });
          revision = binding.revision;
          baseline = sent;
          uncertain = undefined;
          if (firstSave) onCreate(binding);
          return operation.result = { confirmed: true };
        } catch (error) {
          if (firstSave && error.outcome === 'unknown') uncertain = { name, text: sent };
          publish({ error, writeBlocked: !firstSave && (error.outcome === 'unknown' || ['DOCUMENT_CHANGED', 'DOCUMENT_MISSING', 'PROJECT_ADDRESS_NOT_FOUND', 'READ_ONLY', 'SAVE_CONFLICT'].includes(error.code)) });
          return operation.result = { error };
        } finally {
          pendingSave = undefined;
          publish({ saving: false });
        }
      })();
      latestWrite = operation;
      publish({ saving: true, error: null });
      return pendingSave;
    },
  };
  return session;
}

export function SketchCanvas({
  session, initialCamera, active, onDiscard, opening, onInstalled, onInstallError, controls, railToggle, side, error, fileMessage,
  openFile, onFileError, route, location, compactHeader, returnTo, canBack, onBack, savedAddress, libraryWarnings, viewerSettings,
}) {
  const host = useRef(null);
  const api = useRef(null);
  const editor = useRef(null);
  const cursorObserver = useRef(null);
  const nativeEditor = useRef(null);
  const [library] = useState(() => sketchLibraryBinding(session.initialData, {
    restoreItem: item => restoreLibraryItems([item], 'unpublished'),
    onWriteError: () => api.current?.setToast({ message: 'Could not save the library in this browser. Export the library to keep your changes.' }),
  }));
  const [mode, setMode] = useState(() => (session.binding ? 'view' : 'edit'));
  const [ready, setReady] = useState(false);
  const [unfinished, setUnfinished] = useState(false);
  const fitFrame = useRef(null);
  const drawingFit = useRef(null);
  const wheelZoom = useRef(null);
  const switching = useRef(false);
  const { dirty, saving, error: saveError } = useSyncExternalStore(session.subscribe, session.snapshot);
  useEffect(() => {
    const deadline = setTimeout(() => {
      if (!editor.current) onInstallError(new Error('The drawing editor did not finish loading. Try opening it again.'));
    }, 15000);
    return () => clearTimeout(deadline);
  }, [onInstallError]);

  useEffect(() => () => {
    drawingFit.current?.disconnect();
    cursorObserver.current?.disconnect();
    if (fitFrame.current !== null) cancelAnimationFrame(fitFrame.current);
  }, []);
  function cancelScheduledFit() {
    if (fitFrame.current !== null) {
      cancelAnimationFrame(fitFrame.current);
      fitFrame.current = null;
    }
  }
  function stepZoom(direction) {
    wheelZoom.current?.cancel();
    cancelScheduledFit();
    if (!api.current) return;
    const state = api.current.getAppState();
    const next = zoomAtCenter(state, state.zoom.value + direction * ZOOM_STEP);
    api.current.updateScene({ appState: next, captureUpdate: CaptureUpdateAction.NEVER });
  }
  useEffect(() => {
    const wheel = attachWheelZoom(host.current, {
      getApi: () => api.current,
      isEnabled: () => ready && active,
      applyCamera: (editorApi, next) => {
        if (next.zoom) cancelScheduledFit();
        editorApi.updateScene({ appState: next, captureUpdate: CaptureUpdateAction.NEVER });
      },
    });
    wheelZoom.current = wheel;
    return () => {
      wheelZoom.current = null;
      wheel();
    };
  }, [ready, active]);
  async function changeMode(next) {
    if (!ready || next === mode || switching.current) return;
    cancelScheduledFit();
    switching.current = true;
    try {
      if (next === 'view' && !await flush()) {
        setUnfinished(true);
        return;
      }
      setMode(next);
      api.current?.updateScene({
        appState: {
          selectedElementIds: {},
          selectedGroupIds: {},
          viewModeEnabled: next === 'view',
          zenModeEnabled: next === 'view',
        },
        captureUpdate: CaptureUpdateAction.NEVER,
      });
    } finally {
      switching.current = false;
    }
  }
  function captureScene(elements, state, files, options) {
    const complete = session.capture(elements, state, files, imageToolBusy(host.current), capture, options);
    if (complete) setUnfinished(false);
    return complete;
  }
  function capture() {
    if (!host.current || !api.current) return false;
    return captureScene(api.current.getSceneElements(), api.current.getAppState(), api.current.getFiles());
  }
  async function flush() {
    const input = host.current?.querySelector('.excalidraw-wysiwyg');
    if (input || api.current?.getAppState().editingTextElement) {
      if (input && document.activeElement === input) input.blur();
      await new Promise(resolve => requestAnimationFrame(resolve));
    }
    return capture();
  }
  function onChange(elements, appState, files) {
    if (!editor.current && appState.errorMessage) {
      onInstallError(new Error(appState.errorMessage));
      return;
    }
    const canvas = host.current?.querySelector('canvas.interactive');
    if (!cursorObserver.current && canvas) {
      // The native editor sets wait for automatic image insertion and resets it
      // after applying image dimensions. Keep hover, keyboard tools and another
      // drop from turning that same cursor into a selection or resize cursor.
      const updateInsertion = () => {
        if (!nativeEditor.current || !api.current) return;
        const busy = imageToolBusy(host.current);
        nativeEditor.current.inert = busy && !api.current.getAppState().pendingImageElementId;
        if (!busy) capture();
      };
      cursorObserver.current = new MutationObserver(updateInsertion);
      updateInsertion();
      cursorObserver.current.observe(canvas, { attributes: true, attributeFilter: ['style'] });
    }
    if (!captureScene(elements, appState, files, { passive: true }) || editor.current || !api.current) return;
    const framing = observeDrawingFit(api.current, host.current, camera => {
      wheelZoom.current?.cancel();
      flushSync(() => api.current.updateScene({ appState: camera, captureUpdate: CaptureUpdateAction.NEVER }));
    });
    drawingFit.current = framing;
    editor.current = {
      api: api.current, capture, flush,
      focus: () => host.current?.focus({ preventScroll: true }),
      resizeVisit: framing.resizeVisit,
      cameraForVisit: () => {
        const state = api.current.getAppState();
        return framing.isFitted(state) ? null : cameraFromAppState(state);
      },
    };
    if (session.binding) {
      fitFrame.current = requestAnimationFrame(() => {
        fitFrame.current = null;
        if (initialCamera) {
          api.current.updateScene({ appState: initialCamera, captureUpdate: CaptureUpdateAction.NEVER });
        } else framing.fit(OPEN_ZOOM_MARGIN);
      });
    }
    setReady(true);
    onInstalled(editor.current);
  }
  const onChangeRef = useRef(null);
  onChangeRef.current = onChange;
  const stableOnChange = useCallback((elements, appState, files) => onChangeRef.current(elements, appState, files), []);
  const setApiRef = useCallback(value => { api.current = value; }, []);
  async function save(download, recover = false) {
    if (!active) return;
    onFileError(null);
    if (!await flush()) {
      setUnfinished(true);
      return;
    }
    if (!download && !recover && !session.binding && !session.snapshot().dirty) return;
    const result = await session.save({ copy: download, recover });
    if (result.error && !session.snapshot().error) onFileError(result.error);
  }
  const documentName = session.binding?.map.split('/').at(-1).slice(0, -'.excalidraw'.length) ?? 'New drawing';
  const readHandoff = async () => active && await flush() ? session.readEditHandoff(documentName) : null;
  const saveDisabled = saving || !session.canSave || (!session.binding && !dirty);
  const saveTitle = session.canSave ? 'Save drawing' : (session.binding?.readOnlyReason?.message ?? 'Read-only drawing');
  const alertStatus = (!fileMessage && error?.message) || saveError?.message
    || (unfinished ? 'Finish the current drawing edit and try again.' : session.binding?.readOnlyReason?.message || null);
  const cleanStatus = session.binding?.readOnly ? 'Read-only drawing' : 'Saved';
  const inlineStatus = saving ? 'Saving drawing…' : dirty ? 'Unsaved changes'
    : session.binding && !alertStatus ? cleanStatus : null;

  const documentControls = <>
    <nav className="lm-chain-breadcrumb" aria-label="Drawing title">
      <span aria-current="page" title={documentName}>{documentName}</span>
    </nav>
    {libraryWarnings}
    {dirty && onDiscard ? <UnsavedChanges message={inlineStatus} onDiscard={onDiscard} disabled={!active || !ready || saving || opening}>
      <p>Download an image of this draft or export the exact edits for your agent.</p>
      <div className="lm-handoff-actions"><EditHandoffButton disabled={!active || !ready} readHandoff={readHandoff} /></div>
    </UnsavedChanges> : <SaveStatus message={inlineStatus} dirty={dirty} />}
    <div className="lm-viewer-toolbar" role="toolbar" aria-label="Drawing interaction">
      <div className="lm-mode" role="group" aria-label="Mode">
        <button type="button" aria-pressed={mode === 'view'} disabled={!ready} onClick={() => changeMode('view')}>View</button>
        <button type="button" aria-pressed={mode === 'edit'} disabled={!ready} onClick={() => changeMode('edit')}>Edit</button>
      </div>
    </div>
    <div className="lm-chain-actions" role="group" aria-label="Drawing actions">
      {canBack && onBack && <button className="lm-chain-back lm-icon-button" type="button" title="Back to previous diagram" aria-label="Back to previous diagram" onClick={onBack}><ControlIcon name="back" /></button>}
      <button className="lm-icon-button" type="button" aria-label="Open chain file" title="Open chain file" onClick={openFile}><ControlIcon name="open" /></button>
      <button className="lm-icon-button" type="button" aria-label="Save drawing" title={saveTitle} disabled={saveDisabled} onClick={() => save(false)}><ControlIcon name="save" /></button>
      {session.canRecover && <button type="button" disabled={saving} onClick={() => save(false, true)}>Check saved drawing</button>}
      <button className="lm-icon-button" type="button" aria-label="Download a copy" title="Download a copy"
        disabled={saving} onClick={() => save(true)}><ControlIcon name="download" /></button>
      <SavedDiagramLink key={route?.map ?? 'sketch'} group="lm-sketch-actions" address={savedAddress} dirty={dirty}
        status={session.binding ? (session.binding.readOnly ? 'Read-only' : 'Saved drawing') : null}
        readOnlyReason={session.binding?.readOnly ? session.binding.readOnlyReason?.message : null} />
    </div>
  </>;

  const returnLabel = returnTo && `Return to ${returnTo.title}`;
  const sourceBack = returnTo && <button type="button" className="lm-return-source lm-return-pill" title={returnLabel} aria-label={returnLabel}
    onClick={returnTo.onReturn}><ControlIcon name="back" /><span className="lm-return-label">{returnTo.title}</span></button>;
  return <article className="lm-view-chain" data-view-id={sketchView} data-map-id={route?.map}>
    <ViewerHeader>
      {controls}
      {!compactHeader && documentControls}
      {viewerSettings}
    </ViewerHeader>
    <div className="lm-chain-current lm-current-with-location">
      <div className="lm-document-location">{sourceBack}{location}</div>
      {railToggle}
      <div className="lm-document-chrome">
        {compactHeader && <div className="lm-chain-header lm-document-controls">{documentControls}</div>}
        {alertStatus && <p className="lm-save-alert" role="status">{alertStatus}</p>}
        {fileMessage}
      </div>
      {side}
      <div className="lm-chain-layout">
        <section className="lm-chain-canvas lm-sketch-canvas" data-mode={mode} aria-label={documentName} ref={host} tabIndex={-1}
          onDropCapture={event => {
            if (!nativeEditor.current?.inert) return;
            event.preventDefault();
            event.stopPropagation();
            onFileError(new Error('Finish inserting the current image before dropping another file.'));
          }}
          onPointerDownCapture={event => {
            if (!session.placingImage || !event.target.matches('canvas.interactive')) return;
            event.preventDefault();
            event.stopPropagation();
          }}
          onKeyDownCapture={event => {
            if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
              event.preventDefault();
              event.stopPropagation();
              save(!session.canSave);
            }
          }}>
          {mode === 'view' && <div className="lm-map-controls">
            <div className="lm-camera" role="group" aria-label="Drawing framing">
              <ZoomButtons api={ready ? api.current : null} disabled={!ready} onStep={stepZoom} />
              <button type="button" title="Fit · show the whole drawing" onClick={() => { wheelZoom.current?.cancel(); cancelScheduledFit(); drawingFit.current?.fit(ZOOM_STEP); }}><ControlIcon name="fit" /><span className="lm-sr-only">Fit</span></button>
            </div>
          </div>}
          <div ref={nativeEditor} className="lm-editor"><SketchInstallBoundary onError={active ? onFileError : onInstallError}><Excalidraw excalidrawAPI={setApiRef} {...library}
            onChange={stableOnChange} viewModeEnabled={mode === 'view'} zenModeEnabled={mode === 'view'}
            UIOptions={options} aiEnabled={false} validateEmbeddable={false}
            onLinkOpen={preventLinkOpen} langCode="en" /></SketchInstallBoundary></div>
        </section>
      </div>
    </div>
    {!onDiscard && mode === 'edit' && <div className="lm-edit-prompt"><div className="lm-edit-prompt-body">
      <EditHandoffButton disabled={!active || !ready} readHandoff={readHandoff} />
    </div></div>}
  </article>;
}
