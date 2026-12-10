import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as ExcalidrawPackage from '@excalidraw/excalidraw';
import { loadSceneFonts } from '@locus-forge/locus-draw/scene/browser';

const { CaptureUpdateAction, Excalidraw, restore } = ExcalidrawPackage;
import { installCatalogFiles } from '../../bundle/catalogFiles.js';
import { sketchSettings } from '../../bundle/sketch.js';
import { isGuideElement } from '../../adapter/index.js';
import { filterCanvasLegendElements } from '../canvasLegend.js';
import { fitCamera } from '../camera.js';
import { ControlIcon } from '../ControlIcon.jsx';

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

/** Interactive official Excalidraw preview embedded inside the floating Inspector. */
export function CanvasPreview({ canvas, title, onOpenFull, compact = false }) {
  const [api, setApi] = useState(null);
  const [loading, setLoading] = useState(Boolean(canvas));
  const [error, setError] = useState(null);
  const stageRef = useRef(null);
  const entryCameraRef = useRef(null);
  const modelRef = useRef(null);

  const displayTitle = title || canvas?.title || 'Diagram preview';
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
    return fitCamera(graph.length ? graph : elements, { ...state, width, height });
  }, [api]);

  const fit = useCallback(() => {
    if (!api) return;
    try {
      const next = computeFitCamera();
      if (!next) return;
      entryCameraRef.current = next;
      api.updateScene({ appState: next, captureUpdate: CaptureUpdateAction.NEVER });
    } catch (failure) {
      setError(failure);
    }
  }, [api, computeFitCamera]);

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
        if (!entry) return;
        const state = api.getAppState();
        if (!sameCamera(state, entry)) {
          entryCameraRef.current = null;
          return;
        }
        const next = computeFitCamera();
        if (!next || sameCamera(next, entry)) return;
        entryCameraRef.current = next;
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
  }, [api, available, canvas, computeFitCamera]);

  const handleStageKeyDown = event => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    const state = api?.getAppState?.();
    if (state?.openDialog || state?.openMenu || state?.openPopup
      || stageRef.current?.querySelector('.dropdown-menu, .Modal, .Dialog, .context-menu, [role="dialog"], [role="menu"]')) {
      return;
    }
    const preview = event.currentTarget.closest('.lm-canvas-preview');
    const barControl = preview?.querySelector('.lm-canvas-preview-bar .lm-canvas-fit:not(:disabled), .lm-canvas-preview-bar .lm-canvas-open-full:not(:disabled)')
      ?? preview?.querySelector('.lm-canvas-preview-bar button:not(:disabled)');
    if (barControl instanceof HTMLElement) {
      barControl.focus({ preventScroll: true });
    } else {
      const inspector = event.currentTarget.closest('.lm-inspector');
      inspector?.querySelector('.lm-close')?.focus({ preventScroll: true });
    }
    event.preventDefault();
    event.stopPropagation();
  };

  return <section className="lm-canvas-preview" data-compact={compact || undefined} aria-label={`Canvas preview: ${displayTitle}`}>
    <header className="lm-canvas-preview-bar">
      <span className="lm-canvas-preview-title" title={displayTitle}>{displayTitle}</span>
      <div className="lm-canvas-preview-actions">
        {available && <button type="button" className="lm-canvas-fit" aria-label="Fit preview" title="Fit preview"
          disabled={loading || Boolean(error)} onClick={fit}>Fit</button>}
        {onOpenFull && <button type="button" className="lm-canvas-open-full" aria-label={`Open full canvas: ${displayTitle}`}
          title={`Open full canvas: ${displayTitle}`} onClick={onOpenFull}><ControlIcon name="popout" /></button>}
      </div>
    </header>
    {!available || error
      ? <p className="lm-canvas-preview-fallback" role="status">{error?.message || 'Canvas preview is unavailable.'}</p>
      : <div ref={stageRef} tabIndex={-1} className="lm-canvas-preview-stage" onPointerEnter={refreshOffsets} onKeyDown={handleStageKeyDown} onWheel={event => event.stopPropagation()}>
        <Excalidraw
          excalidrawAPI={setApi}
          viewModeEnabled={true}
          zenModeEnabled={true}
          aiEnabled={false}
          validateEmbeddable={false}
          onLinkOpen={(_element, event) => event.preventDefault()}
          langCode="en"
          UIOptions={PREVIEW_UI_OPTIONS}
        />
      </div>}
  </section>;
}
