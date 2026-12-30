import { CanvasTextSelection } from '../CanvasTextSelection.jsx';
import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import * as ExcalidrawPackage from '@excalidraw/excalidraw';
import { loadSceneFonts } from '@locus-forge/locus-draw/scene/browser';
import { installCatalogFiles } from '../../bundle/catalogFiles.js';
import { sketchSettings } from '../../bundle/sketch.js';
import { isGuideElement } from '../../adapter/index.js';
import { filterCanvasLegendElements } from '../canvasLegend.js';
import { fitCamera, MAX_ZOOM, MIN_ZOOM, ZOOM_STEP, zoomAtCenter } from '../camera.js';
import { useInspectorPosition } from '../useInspectorPosition.js';
import { canReadLinkedMarkdownBinding, hasRedundantCardFaceNote, itemMaterials } from '../itemReading.js';
import { ResizeHandles } from '../ResizeHandles.jsx';
import { NodeNoteBody } from './MeaningFirst.jsx';
import { RelationshipBody } from './RelationshipBody.jsx';

const { CaptureUpdateAction, Excalidraw, restore } = ExcalidrawPackage;
const PREVIEW_UI_OPTIONS = {
  canvasActions: {
    loadScene: false,
    saveToActiveFile: false,
    export: false,
    saveAsImage: false,
    toggleTheme: false,
  },
  tools: { image: false },
};

function resolveLocusMapInput(canvas) {
  const viewId = canvas.viewId ?? canvas.chain?.rootViewId;
  const scene = canvas.scene
    ?? (canvas.scenes instanceof Map ? canvas.scenes.get(viewId) : canvas.scenes?.[viewId])
    ?? null;
  const model = (canvas.projected instanceof Map && viewId ? canvas.projected.get(viewId) : null)
    ?? canvas.model
    ?? null;
  return { model, scene };
}

function normalizeDrawing(value) {
  if (typeof value === 'string') {
    try { return JSON.parse(value); } catch { return null; }
  }
  return value && typeof value === 'object' ? value : null;
}

function sameCamera(a, b) {
  return Boolean(a && b
    && Math.abs(a.scrollX - b.scrollX) <= 0.5
    && Math.abs(a.scrollY - b.scrollY) <= 0.5
    && Math.abs((a.zoom?.value ?? 1) - (b.zoom?.value ?? 1)) <= 1e-4);
}

/** Own the read-only installation only for the lifetime of this popup. */
export function CanvasPreview({ attachment, target, resolveDetailPreview, title, item, kind, model, originalBinding, onClose }) {
  const [linked, setLinked] = useState(undefined);
  const [expanded, setExpanded] = useState(false);
  const noteId = useId();
  const closeRef = useRef(null);
  const windowRef = useRef(null);
  const keepScale = useRef(false);
  const [windowSize, setWindowSize] = useState({ width: 900, height: 620 });
  const commitSize = useCallback(size => setWindowSize(previous => ({ ...previous, ...size })), []);
  const { geometry, headerRef, returnRef, dragging, parked, showReturn, startDrag, finishDrag, moveByKeyboard, recover } =
    useInspectorPosition(windowRef, () => ({ centered: true }), model.id, item.id, null, windowSize, commitSize);
  const readingIds = itemMaterials(model.reading, item.id);
  const canReadLinkedMarkdown = canReadLinkedMarkdownBinding(originalBinding);
  const note = typeof item.body === 'string' && item.body.trim() && !hasRedundantCardFaceNote({
    model,
    focusKind: kind,
    item,
    readingIds,
    canReadLinkedMarkdown,
  });
  const noteLabel = 'Note';
  useLayoutEffect(() => { closeRef.current.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    if (!target) return;
    setLinked(undefined);
    let cancelled = false;
    let owned;
    async function load() {
      try {
        const result = await resolveDetailPreview(target);
        if (cancelled) result?.dispose?.();
        else {
          owned = result;
          setLinked(result ?? null);
        }
      } catch {
        if (!cancelled) setLinked(null);
      }
    }
    load();
    return () => {
      cancelled = true;
      owned?.dispose?.();
    };
  }, [target, resolveDetailPreview]);

  const dismiss = event => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    onClose();
  };

  return <>
    <button type="button" ref={returnRef} className="lm-inspector-return" data-preview="true"
      data-needed={showReturn || undefined} onClick={recover}
      onKeyDown={event => event.key === 'Escape' ? dismiss(event) : moveByKeyboard(event)}>Return diagram</button>
    <section ref={windowRef} className="lm-canvas-preview" style={geometry} data-parked={parked || undefined}
      role="dialog" aria-modal="false" aria-label={`Canvas preview: ${title}`}
      data-semantic-id={item.id} onKeyDown={dismiss}>
      <div ref={headerRef} className="lm-preview-handle" role="group" tabIndex={0} aria-label="Move diagram window"
        aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight Home" title="Drag to move · Home to center"
        data-dragging={dragging || undefined} onPointerDown={startDrag} onLostPointerCapture={finishDrag}
        onKeyDown={moveByKeyboard} />
      {(!target || linked !== undefined) && <PreviewStage canvas={target ? linked : attachment} keepScale={keepScale} />}
      <div className="lm-preview-controls">
        {note && <button type="button" className="lm-preview-note-toggle" aria-expanded={expanded}
          aria-controls={expanded ? noteId : undefined} onClick={() => setExpanded(value => !value)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 3H20V15L14 21H4ZM14 21V15H20M8 8H16M8 12H13" /></svg>
          {noteLabel}
        </button>}
        <button ref={closeRef} type="button" className="lm-preview-close" aria-label="Close diagram" onClick={onClose}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5L19 19M19 5L5 19" /></svg>
        </button>
      </div>
      {note && expanded && <aside className="lm-preview-note" id={noteId} aria-label={noteLabel} tabIndex={0}>
        {kind === 'edge' ? <RelationshipBody body={item.body} bodyFormat={item.bodyFormat} /> : <NodeNoteBody item={item} model={model} />}
      </aside>}
    </section>
    {!parked && <ResizeHandles preview geometry={geometry} finishDrag={finishDrag} startDrag={event => {
      // The user is resizing the viewport, not requesting a new camera fit.
      if (startDrag(event)) keepScale.current = true;
    }} />}
  </>;
}

function PreviewStage({ canvas, keepScale }) {
  const [api, setApi] = useState(null);
  const [zoom, setZoom] = useState(1);
  const onScrollChange = useCallback((_x, _y, next) => setZoom(next.value), []);
  const [loading, setLoading] = useState(Boolean(canvas));
  const [error, setError] = useState(null);
  const stageRef = useRef(null);
  const entryCameraRef = useRef(null);
  const modelRef = useRef(null);

  const normalizedDrawing = canvas?.format === 'excalidraw' ? normalizeDrawing(canvas.drawing) : null;
  const available = Boolean(
    canvas && (
      (canvas.format === 'locus-map' && resolveLocusMapInput(canvas).scene)
      || (canvas.format === 'excalidraw' && Array.isArray(normalizedDrawing?.elements))
    )
  );

  const refreshOffsets = useCallback(() => {
    if (!api || !stageRef.current) return;
    const bounds = stageRef.current.getBoundingClientRect();
    const state = api.getAppState();
    if (state.offsetLeft !== bounds.left || state.offsetTop !== bounds.top) api.refresh();
  }, [api]);

  const computeFitCamera = useCallback(() => {
    if (!api || !stageRef.current) return null;
    api.refresh();
    const rect = stageRef.current.getBoundingClientRect();
    const state = api.getAppState();
    const width = rect.width || state.width;
    const height = rect.height || state.height;
    if (width <= 0 || height <= 0) return null;
    const elements = api.getSceneElements();
    const model = modelRef.current;
    const graph = model ? elements.filter(el => !isGuideElement(model, el)) : elements;
    // Keep the first fit clear of the floating Note and Close controls.
    const top = Math.min(48, height / 4);
    const camera = fitCamera(graph.length ? graph : elements, { ...state, width, height: height - top });
    return { ...camera, scrollY: camera.scrollY + top / camera.zoom.value };
  }, [api]);

  // Dragging changes the editor offset without necessarily changing its dimensions.
  useLayoutEffect(refreshOffsets);

  function changeZoom(direction) {
    if (!api || loading) return;
    const state = api.getAppState();
    const next = direction === 0
      ? computeFitCamera()
      : zoomAtCenter(state, state.zoom.value + direction * ZOOM_STEP);
    if (!next) return;
    keepScale.current = direction !== 0;
    entryCameraRef.current = direction === 0 ? next : null;
    api.updateScene({ appState: next, captureUpdate: CaptureUpdateAction.NEVER });
    setZoom(next.zoom.value);
  }

  useEffect(() => {
    window.addEventListener('scroll', refreshOffsets, true);
    return () => window.removeEventListener('scroll', refreshOffsets, true);
  }, [refreshOffsets]);

  useEffect(() => {
    if (!available) {
      setLoading(false);
      setError(null);
      entryCameraRef.current = null;
      modelRef.current = null;
      return;
    }
    if (!api || !stageRef.current) return;

    let cancelled = false;
    let frame = null;
    entryCameraRef.current = null;
    setLoading(true);
    setError(null);

    const resizeObserver = new ResizeObserver(() => {
      if (cancelled || !api || !stageRef.current) return;
      try {
        api.refresh();
        const entry = entryCameraRef.current;
        if (!entry || keepScale.current) return;
        const state = api.getAppState();
        if (!sameCamera(state, entry)) {
          entryCameraRef.current = null;
          return;
        }
        const next = computeFitCamera();
        if (!next || sameCamera(next, entry)) return;
        entryCameraRef.current = next;
        setZoom(next.zoom.value);
        api.updateScene({ appState: next, captureUpdate: CaptureUpdateAction.NEVER });
      } catch (failure) {
        if (!cancelled) {
          setError(failure);
          setLoading(false);
        }
      }
    });
    resizeObserver.observe(stageRef.current);

    async function prepareAndInstall() {
      try {
        let prepared;
        if (canvas.format === 'locus-map') {
          const { model, scene } = resolveLocusMapInput(canvas);
          if (!scene || !Array.isArray(scene.elements)) throw new Error('Diagram scene is unavailable.');
          const input = structuredClone(scene);
          await loadSceneFonts(input.elements);
          prepared = { format: 'locus-map', model, input };
        } else if (canvas.format === 'excalidraw') {
          const drawing = normalizedDrawing;
          if (!drawing || !Array.isArray(drawing.elements)) throw new Error('Drawing data is unavailable.');
          const restored = restore(
            { ...drawing, appState: sketchSettings(drawing.appState ?? {}) },
            null,
            null,
            { repairBindings: true }
          );
          await loadSceneFonts(restored.elements);
          prepared = { format: 'excalidraw', restored };
        } else {
          throw new Error('Unsupported canvas preview format.');
        }

        const installWhenReady = () => {
          if (cancelled) return;
          try {
            if (api.getAppState().isLoading) {
              frame = requestAnimationFrame(installWhenReady);
              return;
            }
            api.resetScene();
            if (prepared.format === 'locus-map') {
              modelRef.current = prepared.model;
              const { input } = prepared;
              const displayElements = prepared.model ? filterCanvasLegendElements(prepared.model, input.elements) : input.elements;
              api.updateScene({
                elements: displayElements,
                appState: {
                  ...input.appState,
                  theme: 'light',
                  viewModeEnabled: true,
                  zenModeEnabled: true,
                  exportEmbedScene: false,
                  selectedElementIds: {},
                  selectedGroupIds: {},
                  activeTool: { type: 'selection', customType: null, locked: false, lastActiveTool: null },
                },
                captureUpdate: CaptureUpdateAction.NEVER,
              });
              if (Object.keys(input.files || {}).length > 0) {
                installCatalogFiles(api, input);
              }
            } else {
              modelRef.current = null;
              const { restored } = prepared;
              api.updateScene({
                elements: restored.elements,
                appState: {
                  ...restored.appState,
                  theme: 'light',
                  viewModeEnabled: true,
                  zenModeEnabled: true,
                  exportEmbedScene: false,
                  selectedElementIds: {},
                  selectedGroupIds: {},
                  activeTool: { type: 'selection', customType: null, locked: false, lastActiveTool: null },
                },
                captureUpdate: CaptureUpdateAction.NEVER,
              });
              const files = restored.files ? Object.values(restored.files) : [];
              if (files.length > 0) api.addFiles(files);
            }
            api.history.clear();
            frame = requestAnimationFrame(() => {
              if (cancelled) return;
              try {
                const next = computeFitCamera();
                if (next) {
                  entryCameraRef.current = next;
                  setZoom(next.zoom.value);
                  api.updateScene({ appState: next, captureUpdate: CaptureUpdateAction.NEVER });
                }
                setLoading(false);
              } catch (failure) {
                if (!cancelled) {
                  setError(failure);
                  setLoading(false);
                }
              }
            });
          } catch (failure) {
            if (!cancelled) {
              setError(failure);
              setLoading(false);
            }
          }
        };

        frame = requestAnimationFrame(installWhenReady);
      } catch (failure) {
        if (!cancelled) {
          setError(failure);
          setLoading(false);
        }
      }
    }

    prepareAndInstall();
    return () => {
      cancelled = true;
      resizeObserver.disconnect();
      if (frame !== null) cancelAnimationFrame(frame);
    };
  }, [api, available, canvas, computeFitCamera, keepScale]);

  const handleStageKeyDown = event => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    const state = api?.getAppState?.();
    if (state?.openDialog || state?.openMenu || state?.openPopup
      || stageRef.current?.querySelector('.dropdown-menu, .Modal, .Dialog, .context-menu, [role="dialog"], [role="menu"]')) {
      event.stopPropagation();
    }
  };

  if (!available || error) return <p className="lm-canvas-preview-fallback" role="status">
    {error?.message || 'Canvas preview is unavailable.'}
  </p>;
  return <>
    <div ref={stageRef} tabIndex={-1} className="lm-canvas-preview-stage" aria-busy={loading}
      onPointerEnter={refreshOffsets} onKeyDown={handleStageKeyDown} onWheel={event => event.stopPropagation()}
      onContextMenuCapture={event => {
        // A read-only drawing has no item actions of its own. Keep the reader underneath intact.
        if (event.target.tagName === 'CANVAS') {
          event.preventDefault();
          event.stopPropagation();
        }
      }}>
      <Excalidraw
        excalidrawAPI={setApi}
        onScrollChange={onScrollChange}
        viewModeEnabled={true}
        zenModeEnabled={true}
        aiEnabled={false}
        validateEmbeddable={false}
        onLinkOpen={(_element, event) => event.preventDefault()}
        langCode="en"
        UIOptions={PREVIEW_UI_OPTIONS}
      />
      {!loading && <CanvasTextSelection api={api} />}
    </div>
    <div className="lm-preview-zoom" role="group" aria-label="Diagram preview zoom">
      <button type="button" disabled={loading || zoom <= MIN_ZOOM} aria-label="Zoom out preview"
        title="Zoom out" onClick={() => changeZoom(-1)}>−</button>
      <button type="button" disabled={loading} aria-label="Fit preview" title="Fit preview"
        aria-description={`Current zoom: ${Math.round(zoom * 100)}%`}
        onClick={() => changeZoom(0)}>{Math.round(zoom * 100)}%</button>
      <button type="button" disabled={loading || zoom >= MAX_ZOOM} aria-label="Zoom in preview"
        title="Zoom in" onClick={() => changeZoom(1)}>+</button>
    </div>
  </>;
}
