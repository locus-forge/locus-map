import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Excalidraw, restore, serializeAsJSON } from '@excalidraw/excalidraw';
import { ControlIcon } from './ControlIcon.jsx';
import { sketchSettings } from '../bundle/sketch.js';
import { decodeDrawingImage, drawingSettled, imageToolBusy, trackImageInsertions } from './sketchSettling.js';

const options = { canvasActions: { loadScene: false, saveToActiveFile: false, export: false, saveAsImage: false } };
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
  return { ...restored, scrollToContent: true };
}

class SketchInstallBoundary extends React.Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error) { this.props.onError(error); }
  render() { return this.state.failed ? null : this.props.children; }
}

export async function createSketchSession({ saved, client, folder, onCreate }) {
  let binding = saved;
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
    capture(elements, appState, files, editorBusy, recapture) {
      if (!imagesSettled(elements, appState, files, editorBusy, recapture) || !drawingSettled(appState)) return false;
      const snapshot = serializeAsJSON(elements, appState, files, 'local');
      baseline ??= snapshot;
      if (text === snapshot) return true;
      if (text !== undefined) version++;
      text = snapshot;
      publish({});
      return true;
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

export function SketchCanvas({ session, active, onInstalled, onInstallError, controls, side, error, fileMessage, openFile, onFileError, route, location, compactHeader, returnTo }) {
  const host = useRef(null);
  const api = useRef(null);
  const editor = useRef(null);
  const cursorObserver = useRef(null);
  const nativeEditor = useRef(null);
  const [unfinished, setUnfinished] = useState(false);
  const { dirty, saving, error: saveError } = useSyncExternalStore(session.subscribe, session.snapshot);
  useEffect(() => {
    const deadline = setTimeout(() => {
      if (!editor.current) onInstallError(new Error('The drawing editor did not finish loading. Try opening it again.'));
    }, 15000);
    return () => clearTimeout(deadline);
  }, [onInstallError]);

  useEffect(() => () => cursorObserver.current?.disconnect(), []);
  function captureScene(elements, state, files) {
    const complete = session.capture(elements, state, files, imageToolBusy(host.current), capture);
    if (complete) setUnfinished(false);
    return complete;
  }
  function capture() {
    if (!host.current || !api.current) return false;
    return captureScene(api.current.getSceneElements(), api.current.getAppState(), api.current.getFiles());
  }
  async function flush() {
    const input = host.current?.querySelector('.excalidraw-wysiwyg');
    if (input && document.activeElement === input) {
      input.blur();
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
    if (!captureScene(elements, appState, files) || editor.current || !api.current) return;
    editor.current = {
      api: api.current, capture, flush,
      focus: () => host.current?.focus({ preventScroll: true }),
      resizeVisit: () => api.current.refresh(),
    };
    onInstalled(editor.current);
  }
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
  const documentControls = <>
    <div className="lm-chain-breadcrumb" title={documentName}>{documentName}</div>
    <div className="lm-chain-actions" role="group" aria-label="Drawing actions">
      <button className="lm-icon-button" type="button" aria-label="Open chain file" title="Open chain file" onClick={openFile}><ControlIcon name="open" /></button>
      {session.canSave && <button type="button" disabled={saving || (!session.binding && !dirty)} onClick={() => save(false)}>Save drawing</button>}
      {session.canRecover && <button type="button" disabled={saving} onClick={() => save(false, true)}>Check saved drawing</button>}
      <button className="lm-icon-button" type="button" aria-label="Download a copy" title="Download a copy"
        disabled={saving} onClick={() => save(true)}><ControlIcon name="download" /></button>
    </div>
  </>;

  const returnLabel = returnTo && `Return to ${returnTo.title}`;
  const sourceBack = returnTo && <button type="button" className="lm-return-source lm-return-pill" title={returnLabel} aria-label={returnLabel}
    onClick={returnTo.onReturn}><ControlIcon name="back" /><span className="lm-return-label">{returnTo.title}</span></button>;

  return <article className="lm-view-chain" data-view-id="sketch" data-map-id={route?.map}>
    <header className="lm-chain-header">
      {controls}
      {!compactHeader && documentControls}
    </header>
    <div className="lm-chain-current lm-current-with-location">
      <div className="lm-document-location">{sourceBack}{location}</div>
      <div className="lm-document-chrome">
        {compactHeader && <div className="lm-chain-header lm-document-controls">{documentControls}</div>}
        {(saveError || (!fileMessage && error) || unfinished || dirty || saving || session.binding) && <p className="lm-save-status" role="status">
          {(!fileMessage && error?.message) || saveError?.message || (unfinished ? 'Finish the current drawing edit and try again.' : saving ? 'Saving drawing…' : dirty ? 'Unsaved changes'
            : session.binding?.readOnly ? session.binding.readOnlyReason?.message ?? 'Download a copy to keep edits.' : 'Saved')}
        </p>}
        {fileMessage}
      </div>
      {side}
      <div className="lm-chain-layout">
        <section className="lm-chain-canvas lm-sketch-canvas" aria-label={documentName} ref={host} tabIndex={-1}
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
          <div ref={nativeEditor} className="lm-editor"><SketchInstallBoundary onError={active ? onFileError : onInstallError}><Excalidraw excalidrawAPI={value => { api.current = value; }} initialData={session.initialData}
            onChange={onChange} UIOptions={options} aiEnabled={false} validateEmbeddable={false}
            onLinkOpen={(_element, event) => event.preventDefault()} langCode="en" /></SketchInstallBoundary></div>
        </section>
      </div>
    </div>
  </article>;
}
