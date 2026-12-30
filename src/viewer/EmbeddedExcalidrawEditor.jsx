import { CanvasTextSelection } from './CanvasTextSelection.jsx';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import * as ExcalidrawPackage from '@excalidraw/excalidraw';
import { loadSceneFonts } from '@locus-forge/locus-draw/scene/browser';
import { EditHandoffButton } from './SceneEditPrompt.jsx';
import { sketchSettings } from '../bundle/sketch.js';
import { attachWheelZoom, observeDrawingFit, OPEN_ZOOM_MARGIN } from './camera.js';
import { captureSceneIdentity, samePersistedScene } from './sceneState.js';
import { decodeDrawingImage, drawingSettled, imageToolBusy, trackImageInsertions } from './sketchSettling.js';

const { CaptureUpdateAction, Excalidraw, restore, serializeAsJSON } = ExcalidrawPackage;

const EMBEDDED_SKETCH_UI_OPTIONS = {
  canvasActions: {
    loadScene: false,
    saveToActiveFile: false,
    export: false,
    saveAsImage: false,
    toggleTheme: true,
  },
};

const preventLinkOpen = (_element, event) => event.preventDefault();

function normalizeDrawing(value) {
  if (typeof value === 'string') {
    try { return JSON.parse(value); } catch { return null; }
  }
  return value && typeof value === 'object' ? value : null;
}

/** Interactive full-stage Excalidraw host for embedded `.excalidraw` attachments. */
export function EmbeddedExcalidrawEditor({ drawing, title, toolbarTarget, promptTarget, readHandoff, onChangeDrawing, onHydrated, onEditor, onError }) {
  const [api, setApi] = useState(null);
  const [sketchMode, setSketchMode] = useState('view');
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const stageRef = useRef(null);
  const nativeEditorRef = useRef(null);
  const wheelZoomRef = useRef(null);
  const installedRef = useRef(false);
  const lastSerializedRef = useRef('');
  const lastCapturedSceneRef = useRef(null);
  const lastRejectedSerializedRef = useRef('');
  const captureErrorRef = useRef(null);
  const insertingRef = useRef(new Map());
  const imagesSettledRef = useRef(null);
  const cursorObserverRef = useRef(null);
  const recaptureRef = useRef(null);
  const callbacksRef = useRef({ onChangeDrawing, onHydrated, onEditor, onError });
  callbacksRef.current = { onChangeDrawing, onHydrated, onEditor, onError };

  const commitSnapshot = useCallback((elements, appState, files, { retryRejected = false, passive = false } = {}) => {
    if (!installedRef.current || !stageRef.current || !api) return false;
    const busy = imageToolBusy(stageRef.current);
    if (passive && !retryRejected && !captureErrorRef.current && insertingRef.current.size === 0 && !busy
      && drawingSettled(appState) && samePersistedScene(lastCapturedSceneRef.current, elements, appState, files)) {
      return true;
    }
    if (!imagesSettledRef.current
      || !imagesSettledRef.current(elements, appState, files, busy, () => recaptureRef.current?.())
      || !drawingSettled(appState)) {
      return false;
    }
    const json = serializeAsJSON(elements, appState, files, 'local');
    if (json === lastSerializedRef.current) {
      lastCapturedSceneRef.current = captureSceneIdentity(elements, appState, files);
      captureErrorRef.current = null;
      lastRejectedSerializedRef.current = '';
      return true;
    }
    if (!retryRejected && captureErrorRef.current && json === lastRejectedSerializedRef.current) {
      return false;
    }
    try {
      callbacksRef.current.onChangeDrawing?.(json);
      lastSerializedRef.current = json;
      lastCapturedSceneRef.current = captureSceneIdentity(elements, appState, files);
      captureErrorRef.current = null;
      lastRejectedSerializedRef.current = '';
      return true;
    } catch (failure) {
      captureErrorRef.current = failure;
      lastRejectedSerializedRef.current = json;
      callbacksRef.current.onError?.(failure);
      return false;
    }
  }, [api]);

  const recapture = useCallback(() => {
    if (!installedRef.current || !stageRef.current || !api) return false;
    return commitSnapshot(api.getSceneElements(), api.getAppState(), api.getFiles(), { retryRejected: false });
  }, [api, commitSnapshot]);
  recaptureRef.current = recapture;

  const capture = useCallback(() => {
    if (!installedRef.current || !stageRef.current || !api) return false;
    return commitSnapshot(api.getSceneElements(), api.getAppState(), api.getFiles(), { retryRejected: true });
  }, [api, commitSnapshot]);

  const flush = useCallback(async () => {
    const input = stageRef.current?.querySelector('.excalidraw-wysiwyg');
    if (input && document.activeElement === input) {
      input.blur();
      await new Promise(resolve => requestAnimationFrame(resolve));
    }
    return capture();
  }, [capture]);

  const ensureCursorObserver = useCallback(() => {
    if (cursorObserverRef.current || !stageRef.current || !api) return;
    const canvas = stageRef.current.querySelector('canvas.interactive');
    if (!canvas) return;
    // The native editor sets wait for automatic image insertion and resets it
    // after applying image dimensions. Keep hover, keyboard tools and another
    // drop from turning that same cursor into a selection or resize cursor.
    const updateInsertion = () => {
      if (!nativeEditorRef.current || !api) return;
      const busy = imageToolBusy(stageRef.current);
      nativeEditorRef.current.inert = busy && !api.getAppState().pendingImageElementId;
      if (!busy) recaptureRef.current?.();
    };
    cursorObserverRef.current = new MutationObserver(updateInsertion);
    updateInsertion();
    cursorObserverRef.current.observe(canvas, { attributes: true, attributeFilter: ['style'] });
  }, [api]);

  useEffect(() => () => {
    cursorObserverRef.current?.disconnect();
    cursorObserverRef.current = null;
  }, []);

  useEffect(() => {
    if (!api || !stageRef.current || !drawing) return;
    let cancelled = false;
    let frame = null;
    let framing;
    installedRef.current = false;
    lastCapturedSceneRef.current = null;
    captureErrorRef.current = null;
    lastRejectedSerializedRef.current = '';
    insertingRef.current = new Map();
    imagesSettledRef.current = null;
    cursorObserverRef.current?.disconnect();
    cursorObserverRef.current = null;
    if (nativeEditorRef.current) nativeEditorRef.current.inert = false;
    setLoading(true);
    setFailed(false);
    setSketchMode('view');

    async function loadAndInstall() {
      const failInstall = failure => {
        if (cancelled) return;
        framing?.disconnect();
        installedRef.current = false;
        setLoading(false);
        setFailed(true);
        callbacksRef.current.onError?.(failure);
      };
      try {
        const parsedDrawing = normalizeDrawing(drawing);
        if (!parsedDrawing || !Array.isArray(parsedDrawing.elements)) {
          throw new Error('Embedded drawing data is unavailable.');
        }
        const fileIds = new Set(
          parsedDrawing.elements.filter(el => !el.isDeleted && el.type === 'image' && el.fileId).map(el => el.fileId)
        );
        if (fileIds.size > 0) {
          await Promise.all([...fileIds].map(id => {
            const file = parsedDrawing.files?.[id];
            if (!file?.dataURL) throw new Error('The drawing is missing an embedded image.');
            return decodeDrawingImage(file);
          }));
        }
        const restored = restore(
          { ...parsedDrawing, appState: sketchSettings(parsedDrawing.appState ?? {}) },
          null,
          null,
          { repairBindings: true }
        );
        await loadSceneFonts(restored.elements);

        const installWhenReady = () => {
          if (cancelled) return;
          try {
            if (api.getAppState().isLoading) {
              frame = requestAnimationFrame(installWhenReady);
              return;
            }
            api.resetScene();
            api.updateScene({
              elements: restored.elements,
              appState: {
                ...restored.appState,
                viewModeEnabled: true,
                zenModeEnabled: true,
                exportEmbedScene: false,
                selectedElementIds: {},
                selectedGroupIds: {},
              },
              captureUpdate: CaptureUpdateAction.NEVER,
            });
            const files = restored.files ? Object.values(restored.files) : [];
            if (files.length > 0) api.addFiles(files);
            api.history.clear();
            frame = requestAnimationFrame(() => {
              if (cancelled || !stageRef.current) return;
              try {
                framing = observeDrawingFit(api, stageRef.current, camera => {
                  wheelZoomRef.current?.cancel();
                  flushSync(() => api.updateScene({ appState: camera, captureUpdate: CaptureUpdateAction.NEVER }));
                });
                framing.fit(OPEN_ZOOM_MARGIN);
                insertingRef.current = new Map();
                imagesSettledRef.current = trackImageInsertions(restored.elements, insertingRef.current);
                captureErrorRef.current = null;
                lastRejectedSerializedRef.current = '';
                const initialElements = api.getSceneElements();
                const initialAppState = api.getAppState();
                const initialFiles = api.getFiles();
                lastSerializedRef.current = serializeAsJSON(initialElements, initialAppState, initialFiles, 'local');
                lastCapturedSceneRef.current = captureSceneIdentity(initialElements, initialAppState, initialFiles);
                installedRef.current = true;
                ensureCursorObserver();
                setLoading(false);
                setFailed(false);
                callbacksRef.current.onHydrated?.(lastSerializedRef.current);
                callbacksRef.current.onEditor?.({
                  api,
                  capture,
                  flush,
                  lastError: () => captureErrorRef.current,
                  focus: () => stageRef.current?.focus({ preventScroll: true }),
                  resizeVisit: framing.resizeVisit,
                });
              } catch (failure) {
                failInstall(failure);
              }
            });
          } catch (failure) {
            failInstall(failure);
          }
        };
        frame = requestAnimationFrame(installWhenReady);
      } catch (failure) {
        failInstall(failure);
      }
    }

    loadAndInstall();
    return () => {
      cancelled = true;
      framing?.disconnect();
      installedRef.current = false;
      cursorObserverRef.current?.disconnect();
      cursorObserverRef.current = null;
      if (nativeEditorRef.current) nativeEditorRef.current.inert = false;
      if (frame !== null) cancelAnimationFrame(frame);
      callbacksRef.current.onEditor?.(null);
    };
  }, [api, drawing, capture, flush, ensureCursorObserver]);

  useEffect(() => {
    const wheel = attachWheelZoom(stageRef.current, {
      getApi: () => api,
      isEnabled: () => !loading && installedRef.current,
      applyCamera: (editorApi, next) => {
        editorApi.updateScene({ appState: next, captureUpdate: CaptureUpdateAction.NEVER });
      },
    });
    wheelZoomRef.current = wheel;
    return () => {
      wheelZoomRef.current = null;
      wheel();
    };
  }, [api, loading]);

  const changeSketchMode = async next => {
    if (next === sketchMode) return;
    if (next === 'view' && !await flush()) return;
    setSketchMode(next);
    api?.updateScene({
      appState: {
        selectedElementIds: {},
        selectedGroupIds: {},
        viewModeEnabled: next === 'view',
        zenModeEnabled: next === 'view',
      },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
  };

  const onChange = useCallback((elements, appState, files) => {
    ensureCursorObserver();
    commitSnapshot(elements, appState, files, { passive: true });
  }, [ensureCursorObserver, commitSnapshot]);

  const toolbar = <div className="lm-viewer-toolbar" role="toolbar" aria-label="Drawing interaction">
    <div className="lm-mode" role="group" aria-label="Mode">
      <button type="button" aria-pressed={sketchMode === 'view'} disabled={loading || failed} onClick={() => changeSketchMode('view')}>View</button>
      <button type="button" aria-pressed={sketchMode === 'edit'} disabled={loading || failed} onClick={() => changeSketchMode('edit')}>Edit</button>
    </div>
  </div>;

  return <div className="lm-viewer" data-mode={sketchMode}>
    {toolbarTarget ? createPortal(toolbar, toolbarTarget) : toolbar}
    {promptTarget && createPortal(<div className="lm-handoff-actions">
      <EditHandoffButton readHandoff={readHandoff} disabled={loading || failed} />
    </div>, promptTarget)}
    <div className="lm-viewer-stage" ref={stageRef} tabIndex={-1} role="region" aria-label={`${title} canvas`}
      onDropCapture={event => {
        if (!nativeEditorRef.current?.inert) return;
        event.preventDefault();
        event.stopPropagation();
        callbacksRef.current.onError?.(new Error('Finish inserting the current image before dropping another file.'));
      }}
      onPointerDownCapture={event => {
        const placingImage = [...insertingRef.current.values()].some(item => !item.userPlaced);
        if (!placingImage || !event.target.matches('canvas.interactive')) return;
        event.preventDefault();
        event.stopPropagation();
      }}>
      <div ref={nativeEditorRef} className="lm-editor">
        <Excalidraw
          excalidrawAPI={setApi}
          onChange={onChange}
          viewModeEnabled={sketchMode === 'view'}
          zenModeEnabled={sketchMode === 'view'}
          aiEnabled={false}
          validateEmbeddable={false}
          onLinkOpen={preventLinkOpen}
          langCode="en"
          UIOptions={EMBEDDED_SKETCH_UI_OPTIONS}
        />
        {sketchMode === 'view' && !loading && !failed && <CanvasTextSelection api={api} />}
      </div>
    </div>
  </div>;
}
