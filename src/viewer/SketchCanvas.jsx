import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Excalidraw, restore, serializeAsJSON } from '@excalidraw/excalidraw';
import { ControlIcon } from './ControlIcon.jsx';
import { hasSketchImage, sketchSettings } from '../bundle/sketch.js';

const options = { canvasActions: { loadScene: false, saveToActiveFile: false, export: false, saveAsImage: false } };
const copy = (text, name) => {
  const href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = href;
  anchor.download = name;
  try { anchor.click(); }
  finally { URL.revokeObjectURL(href); }
};

function decodeDrawingImage(file) {
  const image = new Image();
  image.src = file.dataURL;
  return image.decode().then(() => image, () => {
    throw new Error('An embedded image could not be opened. The drawing was left unchanged.');
  });
}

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

function drawingSettled(state) {
  return !(state.isLoading || state.editingTextElement || state.editingFrame || state.newElement || state.multiElement
    || state.isResizing || state.isRotating || state.selectedElementsAreBeingDragged || state.pendingImageElementId);
}

function trackImageInsertions(initial, inserting) {
  // Excalidraw attaches image bytes before replacing the temporary square with
  // the decoded image dimensions. Keep each new insertion pending independently.
  let seen = new Set(initial.filter(el => el.type === 'image' && !el.isDeleted).map(el => el.id));
  return (elements, state, files, editorBusy, recapture) => {
    const present = new Set();
    let ready = true;
    for (const el of elements) {
      if (el.isDeleted || el.type !== 'image') continue;
      present.add(el.id);
      if (el.status === 'error') { inserting.delete(el.id); ready = false; continue; }
      const attached = hasSketchImage(el, files);
      if (attached && seen.has(el.id) && !inserting.has(el.id)) continue;
      let item = inserting.get(el.id);
      const placeholder = 100 / state.zoom.value;
      if (!item && (!attached || (editorBusy && el.width === placeholder && el.height === placeholder))) {
        item = {};
        inserting.set(el.id, item);
      }
      if (item && (state.pendingImageElementId === el.id || state.newElement?.id === el.id)) item.userPlaced = true;
      if (!attached || (!el.width && !el.height)) { ready = false; continue; }
      if (item && !item.userPlaced) {
        if (item.file !== files[el.fileId].dataURL) {
          item.file = files[el.fileId].dataURL;
          item.image = null;
          const source = item.file;
          decodeDrawingImage(files[el.fileId]).then(image => {
            if (item.file === source) {
              item.image = image;
              recapture();
            }
          }).catch(() => { /* The native editor also reports an unreadable live image. */ });
        }
        // Native automatic placement fits the decoded image to half the viewport
        // (Excalidraw 0.18.1 initializeImageDimensions). A hover or resize can
        // already have changed both the cursor and placeholder before this point.
        const image = item.image;
        const displayedHeight = image && Math.min(image.naturalHeight, Math.max(state.height - 120, 160),
          Math.floor(state.height * 0.5) / state.zoom.value);
        if (editorBusy || !image || el.height !== displayedHeight
          || el.width !== displayedHeight * (image.naturalWidth / image.naturalHeight)) {
          ready = false;
          continue;
        }
      }
      inserting.delete(el.id);
    }
    for (const id of inserting.keys()) if (!present.has(id)) inserting.delete(id);
    seen = present;
    return ready && !editorBusy;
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

export function SketchCanvas({ session, active, onInstalled, onInstallError, controls, side, error, openFile, onFileError, route, location, compactHeader }) {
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
  const imageToolBusy = () => host.current?.querySelector('canvas.interactive')?.style.cursor === 'wait';
  function captureScene(elements, state, files) {
    const complete = session.capture(elements, state, files, imageToolBusy(), capture);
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
        nativeEditor.current.inert = imageToolBusy() && !api.current.getAppState().pendingImageElementId;
        if (!imageToolBusy()) capture();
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

  return <article className="lm-view-chain" data-view-id="sketch" data-map-id={route?.map}>
    <header className="lm-chain-header">
      {controls}
      {!compactHeader && documentControls}
    </header>
    <div className="lm-chain-current lm-current-with-location">
      <div className="lm-document-location">{location}</div>
      <div className="lm-document-chrome">
        {compactHeader && <div className="lm-chain-header lm-document-controls">{documentControls}</div>}
        {(saveError || error || unfinished || dirty || saving || session.binding) && <p className="lm-save-status" role="status">
          {error?.message || saveError?.message || (unfinished ? 'Finish the current drawing edit and try again.' : saving ? 'Saving drawing…' : dirty ? 'Unsaved changes'
            : session.binding?.readOnly ? session.binding.readOnlyReason?.message ?? 'Download a copy to keep edits.' : 'Saved')}
        </p>}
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
