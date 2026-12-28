import { installCatalogFiles } from '../bundle/catalogFiles.js';
import { ControlIcon } from './ControlIcon.jsx';
import { cameraFromAppState } from './viewChainState.js';
import { DRAW_SCENE_PROFILE } from '../contract/presentationProfile.js';
import { buildCaption } from '../contract/provenance.js';
import { loadSceneFonts } from '@locus-forge/locus-draw/scene/browser';
import { sceneCardTemplate } from '../adapter/cards/template.js';
import { createPortal, flushSync } from 'react-dom';
import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CaptureUpdateAction, Excalidraw, newElementWith, viewportCoordsToSceneCoords, sceneCoordsToViewportCoords } from '@excalidraw/excalidraw';
import '@excalidraw/excalidraw/index.css';
import { indexModel } from '../contract/index.js';
import { inspectSemanticDrift, resolveSemanticSelection, semanticElementId, findSemanticElement, isGuideElement, admitCueModel, boundTextBox } from '../adapter/index.js';
import { createClickableHitCache, createGestureTracker, resolveHit, singleSelection } from './interaction.js';
import { captureSceneIdentity, currentScene, documentDraftElements, sameInstallation, samePersistedScene } from './sceneState.js';
import { OPEN_ZOOM_MARGIN, ZOOM_STEP, attachWheelZoom, fitCamera, matchesCamera, observeCanvasResize, revealCamera, readableFrame, sceneBounds, zoomAtCenter } from './camera.js';
import { ZoomButtons } from './ZoomButtons.jsx';
import { hasHtmlOriginal } from '../contract/readingMaterials.js';
import { HighlightOverlay, DrilldownOverlay } from './HighlightOverlay.jsx';
import { Inspector } from './Inspector.jsx';
import { ItemMenu } from './ItemMenu.jsx';
import { useLinkedDiagramPreviews } from './linkedDiagramPreviews.js';
import { itemMaterials, primaryPreview } from './itemReading.js';
import { addCardTemplate } from './sketchLibrary.js';
import { CanvasPreview } from './details/CanvasPreview.jsx';
import { HtmlPreview } from './details/HtmlPreview.jsx';
import { htmlFrameUrlFor } from './details/ReadingFiles.jsx';
export { EmbeddedExcalidrawEditor } from './EmbeddedExcalidrawEditor.jsx';
import { DiagramGuide, diagramGuideTriggerLabel } from './DiagramGuide.jsx';
import { extractRetainedLegend, filterCanvasLegendElements, mergeRetainedLegend } from './canvasLegend.js';
import { sketchState, setSketch } from '../adapter/drawingStyle.js';
import { legendReferencedNodeIds } from '../adapter/page.js';
import { personPickerLabel } from '../adapter/nativePresentation.js';
import { inspectAreaLayout } from '../adapter/areas.js';
import { followDrawPorts, reconcileMapPresentation } from '../adapter/editGeometry.js';
import { applyEditorBindings, createPortableBindingMapper } from '../adapter/nativeArrowBindings.js';
import { sceneWarningMessages } from './sceneWarnings.js';
import { directedPath } from './directedPath.js';
import { pathBadgeCircle, pathPanelCorner, pathPrimitives } from './highlight.js';
import './theme.css';
import './viewer.css';
import { SceneEditPrompt } from './SceneEditPrompt.jsx';
import { Minimap } from './Minimap.jsx';
import { FoldButtons } from './FoldButtons.jsx';
import { prepareReadingTree } from './readingTree.js';
import './diagramControls.css';

const READER_SURFACE = '.lm-inspector, .lm-inspector-dock-resize, .lm-canvas-preview, .lm-html-preview, .lm-item-menu';
// Nested controls handle Escape before the viewer closes the surrounding Inspector.
const LOCAL_ESCAPE = '.lm-canvas-preview, .lm-html-preview, .lm-inspector-return[data-preview], .lm-material-picker[data-menu-open]';
const FOCUSED_READER = '.lm-inspector:focus-within, .lm-inspector-dock-resize:focus, .lm-inspector-return:focus, .lm-canvas-preview:focus-within, .lm-html-preview:focus-within, .lm-item-menu:focus-within';
const EMPTY_URLS = new Map();
const preventLinkOpen = (_element, event) => event.preventDefault();
const UI_OPTIONS = { canvasActions: { loadScene: false, saveToActiveFile: false, export: false, saveAsImage: false, toggleTheme: true }, tools: { image: false } };

function frameReadableGraph(api, graph, firstNodeId) {
  const viewport = api.getAppState();
  const first = firstNodeId && findSemanticElement(graph, 'node', firstNodeId);
  const frame = readableFrame(graph, viewport, first);
  const camera = frame.mode === 'fit'
    ? fitCamera(graph, viewport, { minZoom: frame.floor, maxZoom: Math.max(1, frame.floor) })
    : frame.camera;
  api.updateScene({ appState: camera, captureUpdate: CaptureUpdateAction.NEVER });
  return camera;
}

function PathResultPanel({ api, path, message, indexes, onClear }) {
  const panelRef = useRef(null), stepsId = useId();
  const [corner, setCorner] = useState('top-left'), [expanded, setExpanded] = useState(true);
  const hasSteps = path?.status === 'found' && path.edgeIds.length > 0;
  useLayoutEffect(() => {
    if (path?.status !== 'found' || !api) { setCorner('top-left'); return; }
    const panel = panelRef.current, state = api.getAppState();
    const rect = box => ({ x: box.left, y: box.top, width: box.width, height: box.height });
    const candidates = {};
    for (const value of ['top-left', 'top-right', 'bottom-right']) {
      panel.dataset.corner = value;
      candidates[value] = rect(panel.getBoundingClientRect());
    }
    const nodeRects = pathPrimitives(api.getSceneElements(), path).filter(item => item.badge !== undefined).flatMap(item => {
      const box = sceneBounds([item]), circle = pathBadgeCircle(item, state.zoom.value);
      const start = sceneCoordsToViewportCoords({ sceneX: box.minX, sceneY: box.minY }, state);
      const end = sceneCoordsToViewportCoords({ sceneX: box.maxX, sceneY: box.maxY }, state);
      const badge = sceneCoordsToViewportCoords({ sceneX: circle.x, sceneY: circle.y }, state);
      const radius = circle.radius * state.zoom.value + 1;
      return [{ x: start.x, y: start.y, width: end.x - start.x, height: end.y - start.y },
        { x: badge.x - radius, y: badge.y - radius, width: radius * 2, height: radius * 2 }];
    });
    const chosen = pathPanelCorner(candidates, nodeRects);
    panel.dataset.corner = chosen;
    setCorner(chosen);
    // Reconsider only a changed result, never camera movement or step toggling.
  }, [api, path]);
  return <section ref={panelRef} className="lm-path-result" data-corner={corner} role="region" aria-label="Directed path">
    <p>{message}</p>
    {hasSteps && <button type="button" aria-expanded={expanded} aria-controls={stepsId} onClick={() => setExpanded(value => !value)}>{expanded ? 'Hide steps' : 'Show steps'}</button>}
    <div id={stepsId} hidden={!expanded}>
      {path?.status === 'found' && <ol>{path.nodeIds.flatMap((id, index) => {
        const edge = indexes.edgesById.get(path.edgeIds[index]);
        return [<li key={`node:${id}`}><strong>{index + 1}. {indexes.nodesById.get(id).label}</strong></li>,
          ...(edge ? [<li key={`edge:${edge.id}`}><span>{edge.label}{edge.kind.trim().toLowerCase() !== edge.label.trim().toLowerCase() ? ` · ${edge.kind}` : ''}{edge.kind === 'sequence' ? ` · Message ${edge.order}` : ''}</span>
            {edge.condition && <p className="lm-path-condition">Condition: <span>{edge.condition}</span></p>}</li>] : [])];
      })}</ol>}
      <p className="lm-path-caveat">Follows relation direction only; conditions and message order are not checked.</p>
    </div>
    <button type="button" onClick={onClear}>Clear</button>
  </section>;
}

/** Generic official editor host. Scene is an installation input, NOT a controlled
 * onChange value. Keep its reference stable until deliberately installing again. */
export function DiagramViewer({ model, scene, viewOnly = false, suspended = false, transitioning = false, initialFraming = 'fit', editSource, originalBinding, readingTree, sourceDescription, buildProvenance, initialCamera = null, assetUrls = EMPTY_URLS, toolbarTarget, toolsTarget, statusTarget, promptTarget, inspectActionTarget, detailTargets, inspectorPositions, onOpenDetails,
  canvasAttachments, onOpenCanvas, resolveDetailPreview, onInspectedNode,
  inspectScene = inspectSemanticDrift, resolveSelection = resolveSemanticSelection, onSceneChange, onReady, onInstalled, onInstallError, restoreDraft = false }) {
  const [installed, setInstalled] = useState(null), [error, setError] = useState(null);
  const retained = useRef(null);
  const callbacks = useRef(null);
  callbacks.current = { suspended, transitioning, onSceneChange, onReady, onInstalled, onInstallError, detailTargets, inspectorPositions, onOpenDetails, toolbarTarget, toolsTarget, statusTarget, promptTarget, inspectActionTarget, canvasAttachments, onOpenCanvas, resolveDetailPreview, onInspectedNode };
  useEffect(() => {
    let cancelled = false;
    async function stage() {
      try {
        const stagedScene = structuredClone(scene); // Snapshot before async approval hashing.
        const admitted = await admitCueModel(model);
        const result = inspectScene(admitted, stagedScene);
        if (!result.valid && !restoreDraft) throw Object.assign(new Error('The incoming scene differs from its model.'), { diagnostics: result.diagnostics });
        await loadSceneFonts(stagedScene.elements);
        if (!cancelled) { setInstalled({ inputModel: model, inputScene: scene, inputCamera: initialCamera, readingTree, sourceDescription, buildProvenance, inspectScene, resolveSelection, restoreDraft, draftDrift: !result.valid, model: admitted, scene: stagedScene, initialCamera, callbacks: callbacks.current }); setError(null); }
      } catch (failure) {
        if (!cancelled) {
          setError(failure);
          callbacks.current.onInstallError?.(failure);
        }
      }
    }
    stage();
    return () => { cancelled = true; };
  }, [model, scene, readingTree, initialCamera, sourceDescription, inspectScene, resolveSelection, restoreDraft]);
  // A pending/failed replacement keeps every installed input and callback. URL
  // and callback-only changes on the same document do not reinstall the editor.
  const sameInput = installed?.inputModel === model && installed?.inputScene === scene && installed?.readingTree === readingTree && installed?.inputCamera === initialCamera && installed?.sourceDescription === sourceDescription
    && installed?.inspectScene === inspectScene && installed?.resolveSelection === resolveSelection && installed?.restoreDraft === restoreDraft;
  if (sameInput) retained.current = { ...installed, editSource, originalBinding, assetUrls, buildProvenance, callbacks: callbacks.current };
  const current = sameInput ? retained.current : retained.current ?? installed;
  return <div style={{ height: '100%', width: '100%', position: 'relative' }}>
    {error && !current && <div className="lm-open-error" role="alert" style={{ position: 'absolute', top: 0, right: 0, zIndex: 6, maxWidth: '30rem', padding: 8, background: '#fff', border: '1px solid #b42318' }}>Open failed. {error.code || error.diagnostics?.[0]?.code}: {error.message} <button type="button" onClick={() => setError(null)}>Dismiss</button></div>}
    {current ? <InstalledViewer viewOnly={viewOnly} initialFraming={initialFraming} editSource={current.editSource} originalBinding={current.originalBinding} sourceDescription={current.sourceDescription} buildProvenance={current.buildProvenance} model={current.model} scene={current.scene} readingTree={current.readingTree} initialCamera={current.initialCamera} assetUrls={current.assetUrls ?? EMPTY_URLS}
      inspectScene={current.inspectScene} draftDrift={current.draftDrift} resolveSelection={current.resolveSelection} replacementError={!sameInput ? error : null} onDismissReplacementError={() => setError(null)} {...current.callbacks} suspended={suspended} transitioning={transitioning} /> : <div className="lm-empty">Preparing diagram…</div>}
  </div>;
}

function InstalledViewer({ model, scene, viewOnly, suspended = false, transitioning = false, initialFraming, editSource, originalBinding, readingTree, sourceDescription, buildProvenance, initialCamera, assetUrls = EMPTY_URLS, toolbarTarget, toolsTarget, statusTarget, promptTarget, inspectActionTarget, detailTargets, inspectorPositions, replacementError, onOpenDetails,
  canvasAttachments, onOpenCanvas, resolveDetailPreview, onInspectedNode,
  inspectScene, resolveSelection, draftDrift, onDismissReplacementError, onSceneChange, onReady, onInstalled, onInstallError }) {
  const editTarget = useMemo(() => editSource?.target ?? { modelId: model.id, viewId: model.id, title: model.title }, [editSource, model]);
  const legendNodes = useMemo(() => legendReferencedNodeIds(model), [model]);
  const [drawingStyle, setDrawingStyle] = useState(() => sketchState(scene?.elements, legendNodes));
  const [theme, setTheme] = useState('light');
  const stageRef = useRef(null), returnFocusRef = useRef(null), legendAnchorRef = useRef(null), legendToggleRef = useRef(null), wheelZoomRef = useRef(null);
  const installedRef = useRef(null), latestRef = useRef(null), lastEmissionRef = useRef(''), lastSceneRef = useRef(null), nativeElementsRef = useRef(structuredClone(scene?.elements ?? []));
  const retainedLegendRef = useRef(null), retainedFilesRef = useRef({});
  const spaceRef = useRef(false), gestureRef = useRef(createGestureTracker()), hoverCacheRef = useRef(null);
  const clearHoverCursor = useCallback(() => {
    if (stageRef.current?.dataset.clickable) delete stageRef.current.dataset.clickable;
  }, []);
  const setHoverCursor = useCallback(clickable => {
    const stage = stageRef.current;
    if (!stage) return;
    if (clickable) stage.dataset.clickable = 'true';
    else delete stage.dataset.clickable;
  }, []);
  // Keep the memoized editor independent of Inspector renders. A fresh callback
  // can trigger another native onChange while React is replaying a selection.
  const onScrollChange = useCallback(() => {
    clearHoverCursor();
  }, [clearHoverCursor]);
  const [api, setApi] = useState(null), [mode, setMode] = useState('view');
  const [inspection, setInspectionState] = useState({ focus: null, history: [], restore: null });
  const [pathEndpoints, setPathEndpoints] = useState({ startId: '', endId: '' });
  const { focus, preview, htmlPreview, menu } = inspection;
  const previewLinks = useLinkedDiagramPreviews() && Boolean(resolveDetailPreview);
  const [locatedNode, setLocatedNode] = useState(null);
  const [drift, setDrift] = useState(null), [loading, setLoading] = useState(true);
  const [areaWarnings, setAreaWarnings] = useState([]);
  const [sceneWarnings, setSceneWarnings] = useState([]);
  const [legendOpen, setLegendOpen] = useState(false);
  const [legendMaxHeight, setLegendMaxHeight] = useState(null);
  const legendPanelId = useId();
  const suspendedRef = useRef(suspended);
  suspendedRef.current = suspended;
  const transitioningRef = useRef(transitioning);
  transitioningRef.current = transitioning;
  const readyApiRef = useRef(null), driftKeyRef = useRef('');
  const routeHistoryRef = useRef(new Map());
  const localInspectorPositions = useMemo(() => new Map(), [model.id]);
  const treeRef = useRef(null), [tree, setTree] = useState(null);
  const foldAnimRef = useRef(null), animatedBoxesRef = useRef(null), foldRefreshRef = useRef(null);
  const cancelTreeAnimation = useCallback(() => {
    if (foldAnimRef.current !== null) {
      cancelAnimationFrame(foldAnimRef.current);
      foldAnimRef.current = null;
    }
    animatedBoxesRef.current = null;
    hoverCacheRef.current = null;
  }, []);
  const openedScene = useMemo(() => editSource?.scene ?? (editSource?.elements
    ? { ...scene, elements: editSource.elements } : scene), [editSource, scene]);
  const openedElements = openedScene.elements;
  const openedIds = useMemo(() => new Set(openedElements.map(element => element.id)), [openedElements]);
  const toPortable = useMemo(() => createPortableBindingMapper(scene.elements), [scene]);
  const draftElements = useCallback(elements => toPortable(documentDraftElements(elements, openedIds)), [openedIds, toPortable]);
  const fullSceneElements = useCallback(elements => mergeRetainedLegend(latestRef.current?.model ?? model, elements, retainedLegendRef.current), [model]);
  const readDraft = useCallback(() => {
    if (!sameInstallation(installedRef.current, model, scene) || !api) return null;
    if (editSource?.readDraft) return editSource.readDraft();
    if (treeRef.current) return null;
    return currentScene(draftElements(fullSceneElements(api.getSceneElementsIncludingDeleted())), api.getAppState(), api.getFiles());
  }, [model, scene, api, editSource, draftElements, fullSceneElements]);
  const showTree = useCallback((prepared, state) => {
    cancelTreeAnimation();
    const current = { prepared, state };
    treeRef.current = current;
    setTree(current);
    api.updateScene({ elements: state.elements.map(el => newElementWith(el, {}, true)), captureUpdate: CaptureUpdateAction.NEVER });
    hoverCacheRef.current = null;
  }, [api, cancelTreeAnimation]);
  const animateTree = useCallback((prepared, fromState, toState, anchorId) => {
    cancelTreeAnimation();
    const current = { prepared, state: toState };
    treeRef.current = current;
    hoverCacheRef.current = null;
    const reducedMotion = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion || typeof prepared.interpolate !== 'function') {
      setTree(current);
      api.updateScene({ elements: toState.elements.map(el => newElementWith(el, {}, true)), captureUpdate: CaptureUpdateAction.NEVER });
      return;
    }
    // Seed surviving sibling coordinates before React commits setTree so FoldButtons
    // stay anchored at fromState on frame 0 instead of flashing to toState for 1 frame.
    const initialBoxes = new Map();
    for (const id of toState.boxes.keys()) {
      const box = fromState.boxes.get(id);
      if (box) initialBoxes.set(id, box);
    }
    animatedBoxesRef.current = initialBoxes;
    setTree(current);
    clearHoverCursor();
    const duration = 175;
    let start = null;
    const step = now => {
      if (treeRef.current !== current) return;
      if (start === null) start = now;
      const linear = Math.max(0, Math.min(1, (now - start) / duration));
      if (linear >= 1) {
        foldAnimRef.current = null;
        animatedBoxesRef.current = null;
        hoverCacheRef.current = null;
        api.updateScene({ elements: toState.elements.map(el => newElementWith(el, {}, true)), captureUpdate: CaptureUpdateAction.NEVER });
        foldRefreshRef.current?.();
        return;
      }
      const eased = 1 - Math.pow(1 - linear, 3);
      const frame = prepared.interpolate(fromState, toState, anchorId, eased);
      animatedBoxesRef.current = frame.boxes;
      api.updateScene({ elements: frame.elements.map(el => newElementWith(el, {}, true)), captureUpdate: CaptureUpdateAction.NEVER });
      foldRefreshRef.current?.();
      foldAnimRef.current = requestAnimationFrame(step);
    };
    foldAnimRef.current = requestAnimationFrame(step);
  }, [api, cancelTreeAnimation, clearHoverCursor]);
  const startTree = useCallback((elements) => {
    const prepared = prepareReadingTree(model, readingTree, elements);
    if (prepared) showTree(prepared, prepared.project());
  }, [model, readingTree, showTree]);
  latestRef.current = { model, scene, mode, focus, draftElements, inspectScene, resolveSelection, onSceneChange, onReady, onInstalled, onInstallError, replacementError };
  const indexed = useMemo(() => {
    try { return { indexes: indexModel(model), error: null }; }
    catch (error) { return { indexes: null, error }; }
  }, [model]);

  const refreshCanvasOffsets = useCallback(() => {
    if (!api || !stageRef.current) return;
    const bounds = stageRef.current.getBoundingClientRect(), state = api.getAppState();
    if (state.offsetLeft !== bounds.left || state.offsetTop !== bounds.top) api.refresh();
  }, [api]);
  // Linked-view chrome can move the canvas without resizing it. Keep the
  // official coordinate owner current for native editing, hits and overlays.
  useLayoutEffect(refreshCanvasOffsets);
  useEffect(() => {
    window.addEventListener('scroll', refreshCanvasOffsets, true);
    return () => window.removeEventListener('scroll', refreshCanvasOffsets, true);
  }, [refreshCanvasOffsets]);

  const captureInspectorRef = useRef(null);
  const clearInspection = useCallback(() => {
    captureInspectorRef.current = null;
    setInspectionState(previous => previous.focus || previous.history.length || previous.restore || previous.preview || previous.htmlPreview || previous.menu
      ? { focus: null, history: [], restore: null } : previous);
  }, []);
  const clearPathState = useCallback(() => setPathEndpoints(previous => previous.startId || previous.endId
    ? { startId: '', endId: '' } : previous), []);
  const clearPath = () => {
    clearPathState();
    stageRef.current?.focus({ preventScroll: true });
  };
  const restoreOpener = useCallback(() => {
    const target = returnFocusRef.current;
    if (target instanceof HTMLElement && target.isConnected && target !== document.body && !target.matches(':disabled')) {
      target.focus({ preventScroll: true });
      if (document.activeElement === target) return;
    }
    stageRef.current?.focus({ preventScroll: true });
  }, []);
  const close = useCallback(() => { clearInspection(); restoreOpener(); }, [clearInspection, restoreOpener]);
  const closeLegend = useCallback((restoreFocus = false) => {
    setLegendOpen(false);
    if (restoreFocus) legendToggleRef.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => { if (suspended || transitioning) { clearInspection(); setLegendOpen(false); } }, [suspended, transitioning, clearInspection]);
  useLayoutEffect(() => {
    if (!legendOpen || !stageRef.current) { setLegendMaxHeight(null); return; }
    const measure = () => {
      const stageHeight = stageRef.current?.clientHeight ?? 0;
      const controlsHeight = mode === 'view'
        ? (legendAnchorRef.current?.querySelector('.lm-map-controls')?.getBoundingClientRect().height ?? 0)
        : 0;
      if (stageHeight > 0) setLegendMaxHeight(Math.max(120, Math.min(460, Math.floor(stageHeight - controlsHeight - 18))));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stageRef.current);
    const controls = legendAnchorRef.current?.querySelector('.lm-map-controls');
    if (controls) observer.observe(controls);
    return () => observer.disconnect();
  }, [legendOpen, mode]);
  const refusalFocusRef = useRef(false);
  if (replacementError && stageRef.current?.querySelector(FOCUSED_READER)) refusalFocusRef.current = true;
  useLayoutEffect(() => {
    if (!replacementError) { refusalFocusRef.current = false; return; }
    const shouldRestore = refusalFocusRef.current || (latestRef.current.focus && document.activeElement === document.body);
    refusalFocusRef.current = false;
    clearInspection();
    clearPathState();
    if (shouldRestore && document.activeElement === document.body) restoreOpener();
  }, [replacementError, clearInspection, clearPathState, restoreOpener]);

  const setInspection = useCallback(result => {
    const key = JSON.stringify([result.valid, result.diagnostics]);
    if (key !== driftKeyRef.current) {
      driftKeyRef.current = key;
      setDrift(result.valid ? null : result);
      setSceneWarnings(sceneWarningMessages(result));
    }
    if (!result.valid) { clearInspection(); clearPathState(); }
  }, [clearInspection, clearPathState]);

  const emitScene = useCallback((elements, appState, files) => {
    const latest = latestRef.current;
    if (!sameInstallation(installedRef.current, latest.model, latest.scene)) return;
    const snapshot = currentScene(latest.draftElements(elements), appState, { ...retainedFilesRef.current, ...(files || {}) });
    const fingerprint = JSON.stringify(snapshot);
    if (fingerprint !== lastEmissionRef.current) {
      lastEmissionRef.current = fingerprint;
      latest.onSceneChange?.(snapshot);
    }
  }, []);

  const choose = useCallback((next, inspectorState, opener = document.activeElement, opening = {}) => {
    const latest = latestRef.current;
    if (!api || latest.replacementError || !sameInstallation(installedRef.current, latest.model, latest.scene)) return;
    const candidateElements = treeRef.current
      ? nativeElementsRef.current
      : mergeRetainedLegend(latest.model, api.getSceneElementsIncludingDeleted(), retainedLegendRef.current);
    const id = findSemanticElement(candidateElements, next.kind, next.id)?.id ?? semanticElementId(next.kind, next.id);
    const result = latest.resolveSelection(latest.model, candidateElements, [id]);
    setInspection(result);
    const resolved = singleSelection(result);
    if (resolved) {
      const captured = inspectorState ?? captureInspectorRef.current?.();
      if (!captured) returnFocusRef.current = opener;
      const hasOpening = Object.values(opening).some(value => value !== undefined && value !== null);
      setInspectionState(previous => {
        if (!previous.focus) returnFocusRef.current = opener;
        const sameItem = previous.focus?.kind === resolved.kind && previous.focus.id === resolved.id;
        if (sameItem && !hasOpening && captured) return previous;
        if (sameItem && hasOpening) return { focus: resolved, history: previous.history, restore: null, ...opening };
        return {
          focus: resolved,
          history: captured && previous.focus ? [...previous.history, { focus: previous.focus, state: captured }] : [],
          restore: null,
          ...opening,
        };
      });
      return true;
    }
    return false;
  }, [api, setInspection]);

  const back = useCallback(() => setInspectionState(previous => {
    const entry = previous.history.at(-1);
    return entry ? { focus: entry.focus, history: previous.history.slice(0, -1), restore: entry.state } : previous;
  }), []);

  const onChange = useCallback((visibleElements, appState, files) => {
    const latest = latestRef.current;
    if (!sameInstallation(installedRef.current, latest.model, latest.scene)) return;
    const nextTheme = appState.theme === 'dark' ? 'dark' : 'light';
    setTheme(previous => previous === nextTheme ? previous : nextTheme);
    if (treeRef.current) return;
    if (appState.openDialog || appState.openMenu || (latest.mode === 'edit' && appState.activeTool?.type !== 'selection')) clearInspection();
    let hasSelectedIds = false;
    if (appState.selectedElementIds) {
      for (const id in appState.selectedElementIds) {
        if (appState.selectedElementIds[id]) { hasSelectedIds = true; break; }
      }
    }
    const restoreBoundEndpoints = !appState.selectedLinearElement && !appState.editingLinearElement
      && (!hasSelectedIds || !visibleElements.some(element => element.type === 'arrow' && appState.selectedElementIds[element.id]));
    const gestureActive = Boolean(appState.selectedElementsAreBeingDragged || appState.resizingElement);
    const previous = lastSceneRef.current;
    if (previous && previous.restoreBoundEndpoints === restoreBoundEndpoints && previous.gestureActive === gestureActive
      && samePersistedScene(previous.scene, visibleElements, appState, files)) {
      return;
    }
    let elements = mergeRetainedLegend(latest.model, visibleElements, retainedLegendRef.current);
    const incoming = latest.inspectScene(latest.model, latest.draftElements(elements));
    const pageNotes = latest.model.presentationProfile === DRAW_SCENE_PROFILE && restoreBoundEndpoints && appState.selectedElementsAreBeingDragged
      ? followDrawPorts(latest.scene.elements, nativeElementsRef.current, elements, newElementWith)
      : reconcileMapPresentation(latest.model, nativeElementsRef.current, elements, newElementWith, {
        restoreBoundEndpoints, routeHistory: routeHistoryRef.current,
        gestureActive,
      });
    const repaired = pageNotes !== elements;
    if (repaired) {
      nativeElementsRef.current = structuredClone(pageNotes);
      api?.updateScene({ elements: filterCanvasLegendElements(latest.model, pageNotes), captureUpdate: CaptureUpdateAction.NEVER });
      elements = pageNotes;
    } else nativeElementsRef.current = structuredClone(elements);
    lastSceneRef.current = repaired ? null : {
      scene: captureSceneIdentity(visibleElements, appState, files),
      restoreBoundEndpoints,
      gestureActive,
    };
    hoverCacheRef.current = null;
    setDrawingStyle(sketchState(elements, legendNodes));
    const result = repaired ? latest.inspectScene(latest.model, latest.draftElements(elements)) : incoming;
    const warnings = inspectAreaLayout(latest.model, elements);
    setAreaWarnings(previous => JSON.stringify(previous) === JSON.stringify(warnings) ? previous : warnings);
    setInspection(result);
    emitScene(elements, appState, files); // Drifted edits must reach the parent's export gate.
  }, [api, emitScene, setInspection, clearInspection, legendNodes]);

  useEffect(() => {
    installedRef.current = null;
    hoverCacheRef.current = null;
    clearHoverCursor();
    lastEmissionRef.current = ''; lastSceneRef.current = null; driftKeyRef.current = '';
    // A replacement hides the old inspector during render, before this effect.
    // A focused removed control leaves body active; return to its opener then.
    const shouldRestoreFocus = stageRef.current?.querySelector(FOCUSED_READER)
      || (latestRef.current.focus && document.activeElement === document.body);
    cancelTreeAnimation();
    treeRef.current = null; setTree(null);
    clearInspection(); setLegendOpen(false); setLocatedNode(null); clearPathState(); setDrift(null); setSceneWarnings([]); setLoading(true); setMode('view'); gestureRef.current.reset();
    if (!api) return;
    let cancelled = false, frame;
    const restoreFocusAfterRender = () => {
      if (!shouldRestoreFocus) return;
      frame = requestAnimationFrame(() => {
        const latest = latestRef.current;
        if (!cancelled && latest.model === model && latest.scene === scene && document.activeElement === document.body) restoreOpener();
      });
    };
    const fail = failure => {
      installedRef.current = null;
      setLoading(false);
      setDrift({ valid: false, diagnostics: failure.diagnostics?.length ? failure.diagnostics
        : [{ code: 'INSTALL_FAILED', message: failure.message }] });
      latestRef.current.onInstallError?.(failure);
      restoreFocusAfterRender();
    };
    const hasUnfinishedEdit = () => {
      const state = api.getAppState();
      return Boolean(state.editingTextElement || state.editingFrame || state.newElement || state.multiElement
        || state.isResizing || state.isRotating || state.selectedElementsAreBeingDragged);
    };
    const capture = () => {
      if (cancelled || hasUnfinishedEdit()) return false;
      if (treeRef.current) return true; // The full draft was captured before projection.
      emitScene(mergeRetainedLegend(model, api.getSceneElementsIncludingDeleted(), retainedLegendRef.current), api.getAppState(), api.getFiles());
      return true;
    };
    const flush = async () => {
      const input = stageRef.current?.querySelector('.excalidraw-wysiwyg');
      if (input || api.getAppState().editingTextElement) {
        if (input && document.activeElement === input) input.blur();
        await new Promise(resolve => requestAnimationFrame(resolve));
      }
      return capture();
    };
    let entryCamera;
    const currentViewport = () => {
      const { width, height } = stageRef.current.getBoundingClientRect();
      const { zoom, scrollX, scrollY } = api.getAppState();
      return { width, height, zoom, scrollX, scrollY };
    };
    let entryNode, fitMargin = null;
    const frameVisit = camera => {
      const viewport = currentViewport(), elements = api.getSceneElements();
      const graph = elements.filter(element => !isGuideElement(model, element));
      const base = fitMargin === null ? camera : fitCamera(graph, viewport, { zoomMargin: fitMargin });
      const shape = entryNode && findSemanticElement(elements, 'node', entryNode);
      return shape ? revealCamera(sceneBounds([shape]), base, viewport) : base;
    };
    // Fit is a viewport-relative preference. Only manual cameras have fixed coordinates.
    const cameraForVisit = () => {
      const state = api.getAppState();
      return fitMargin !== null && matchesCamera(state, entryCamera) ? null : cameraFromAppState(state);
    };
    const fitVisit = () => {
      wheelZoomRef.current?.cancel();
      entryNode = null;
      fitMargin = ZOOM_STEP;
      entryCamera = frameVisit();
      flushSync(() => api.updateScene({ appState: entryCamera, captureUpdate: CaptureUpdateAction.NEVER }));
    };
    const resizePage = observeCanvasResize(api, stageRef.current, shifted => {
      if (cancelled) return;
      wheelZoomRef.current?.cancel();
      const state = api.getAppState();
      if (!matchesCamera(state, entryCamera)) entryCamera = null;
      const next = shifted ?? (entryCamera && frameVisit(entryCamera));
      if (!next || matchesCamera(state, next)) return;
      if (entryCamera) entryCamera = next;
      flushSync(() => api.updateScene({ appState: next, captureUpdate: CaptureUpdateAction.NEVER }));
    });
    const prepareLocation = (id, camera = cameraForVisit()) => {
      const tree = treeRef.current;
      if (id) {
        const elements = tree ? nativeElementsRef.current : mergeRetainedLegend(model, api.getSceneElementsIncludingDeleted(), retainedLegendRef.current);
        const targetId = findSemanticElement(elements, 'node', id)?.id ?? semanticElementId('node', id);
        const result = latestRef.current.resolveSelection(model, draftElements(elements), [targetId]);
        if (singleSelection(result)?.id !== id) throw new Error('The selected card is unavailable in this diagram.');
      }
      const revealed = id && tree && !tree.state.boxes.has(id) ? tree.prepared.reveal(tree.state, id) : null;
      const elements = revealed?.elements ?? api.getSceneElements();
      if (id && !findSemanticElement(elements, 'node', id)) {
        throw new Error('The selected card is unavailable in this diagram.');
      }
      // The history owner can refuse a visit. Keep all editor changes behind its commit.
      return () => {
        wheelZoomRef.current?.cancel();
        if (revealed) showTree(tree.prepared, revealed);
        clearInspection();
        setLocatedNode(id || null);
        entryNode = id;
        fitMargin = camera ? null : OPEN_ZOOM_MARGIN;
        entryCamera = frameVisit(camera);
        // ResizeObserver can run as soon as the rail or route caption moves.
        // Commit this camera before comparing the native state to it on resize.
        flushSync(() => api.updateScene({ appState: { ...entryCamera, selectedElementIds: {}, selectedGroupIds: {} }, captureUpdate: CaptureUpdateAction.NEVER }));
      };
    };
    const install = () => {
      if (cancelled) return;
      // The official editor restores initialData asynchronously.
      if (api.getAppState().isLoading) { frame = requestAnimationFrame(install); return; }
      try {
        if (indexed.error || scene?.type !== 'excalidraw' || scene?.version !== 2 || !Array.isArray(scene?.elements)) {
          throw indexed.error ?? new Error('Expected a validated Excalidraw version 2 scene.');
        }
        const input = structuredClone(scene);
        applyEditorBindings(input.elements);
        // The admitted scene is renderer-ready. Re-conversion can alter IDs and geometry.
        // Retained generated canvas legends stay out of display while round-tripping intact.
        const retainedLegend = extractRetainedLegend(model, input.elements);
        retainedLegendRef.current = retainedLegend;
        retainedFilesRef.current = structuredClone(input.files || {});
        const displayElements = filterCanvasLegendElements(model, input.elements);
        const theme = api.getAppState().theme;
        api.resetScene();
        api.updateScene({ elements: displayElements, appState: {
          ...input.appState, theme, ...(initialCamera || {}), selectedElementIds: {}, selectedGroupIds: {},
          activeTool: { type: 'selection', customType: null, locked: false, lastActiveTool: null },
          viewModeEnabled: true, zenModeEnabled: true, exportEmbedScene: false,
          gridModeEnabled: input.appState?.gridModeEnabled ?? false, gridSize: input.appState?.gridSize ?? null,
        }, captureUpdate: CaptureUpdateAction.NEVER });
        if (Object.keys(input.files || {}).length) installCatalogFiles(api, input);
        hoverCacheRef.current = null;
        api.history.clear();
        const inspectLocated = id => {
          if (treeRef.current && !treeRef.current.state.boxes.has(id)) prepareLocation(id)();
          if (api.getAppState().activeTool?.type !== 'selection') {
            flushSync(() => api.updateScene({
              appState: { activeTool: { type: 'selection', customType: null, locked: false, lastActiveTool: null } },
              captureUpdate: CaptureUpdateAction.NEVER,
            }));
          }
          return choose({ kind: 'node', id });
        };
        installedRef.current = { model, scene, flush, inspectLocated, fitVisit };
        const elements = mergeRetainedLegend(model, api.getSceneElementsIncludingDeleted(), retainedLegend);
        const result = inspectScene(model, draftElements(elements));
        if (!result.valid && !draftDrift && latestRef.current.onInstalled) {
          throw Object.assign(new Error('The editor could not install the admitted scene.'), { diagnostics: result.diagnostics });
        }
        nativeElementsRef.current = structuredClone(elements);
        routeHistoryRef.current = new Map();
        setDrawingStyle(sketchState(elements, legendNodes));
        setTheme(theme === 'dark' ? 'dark' : 'light');
        setInspection(result);
        // The previous scene's appState can still be queued by React.
        emitScene(elements, input.appState || {}, input.files || {});
        if (result.valid) startTree(elements);
        if (readyApiRef.current !== api) { readyApiRef.current = api; latestRef.current.onReady?.(api); }
        frame = requestAnimationFrame(() => {
          if (cancelled || !sameInstallation(installedRef.current, model, scene)) return;
          try {
            if (!initialCamera) {
              if (initialFraming === 'readable') {
                const graph = api.getSceneElements().filter(element => !isGuideElement(model, element));
                frameReadableGraph(api, graph, model.nodes[0]?.id);
              } else {
                fitMargin = OPEN_ZOOM_MARGIN;
                entryCamera = frameVisit();
                flushSync(() => api.updateScene({ appState: entryCamera, captureUpdate: CaptureUpdateAction.NEVER }));
              }
            }
            setLoading(false);
            if (latestRef.current.onInstalled) {
              frame = requestAnimationFrame(() => {
                if (!cancelled) latestRef.current.onInstalled?.({
                  api, capture, flush, prepareLocation, resizeVisit: resizePage.resizeVisit, cameraForVisit,
                  inspectNode: inspectLocated,
                  focus: () => stageRef.current?.focus({ preventScroll: true }),
                });
              });
            } else restoreFocusAfterRender();
          } catch (failure) { fail(failure); }
        });
      } catch (failure) { fail(failure); }
    };
    frame = requestAnimationFrame(install);
    return () => { cancelled = true; cancelTreeAnimation(); resizePage.disconnect(); cancelAnimationFrame(frame); installedRef.current = null; hoverCacheRef.current = null; clearHoverCursor(); };
  }, [api, model, scene, initialCamera, initialFraming, inspectScene, draftDrift, indexed, emitScene, setInspection, clearInspection, clearPathState, clearHoverCursor, restoreOpener, startTree, choose, showTree, cancelTreeAnimation]);

  useEffect(() => {
    const tracker = gestureRef.current;
    const move = event => tracker.move(event);
    const finish = event => tracker.cancel(event);
    const keyboard = event => {
      if (suspendedRef.current || transitioningRef.current) return;
      if (event.code === 'Space') {
        spaceRef.current = event.type === 'keydown';
        if (event.type === 'keydown') clearHoverCursor();
      }
      if (event.type === 'keydown' && event.key === 'Escape') {
        if (event.defaultPrevented || event.target?.closest?.(LOCAL_ESCAPE) || document.activeElement?.closest?.(LOCAL_ESCAPE)) return;
        const inLegend = Boolean(legendAnchorRef.current?.contains(document.activeElement)
          || (event.target instanceof Node && legendAnchorRef.current?.contains(event.target)));
        if (legendOpen && (inLegend || (!focus && stageRef.current?.contains(document.activeElement)))) {
          event.preventDefault(); event.stopPropagation(); closeLegend(true); return;
        }
        if (focus && stageRef.current?.contains(document.activeElement)) {
          event.preventDefault(); event.stopPropagation(); close();
        }
      }
    };
    const blur = () => { tracker.reset(); spaceRef.current = false; clearHoverCursor(); };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', finish); window.addEventListener('pointercancel', finish);
    window.addEventListener('keydown', keyboard, true); window.addEventListener('keyup', keyboard, true); window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', finish); window.removeEventListener('pointercancel', finish);
      window.removeEventListener('keydown', keyboard, true); window.removeEventListener('keyup', keyboard, true); window.removeEventListener('blur', blur);
    };
  }, [focus, close, legendOpen, closeLegend, clearHoverCursor]);

  useEffect(() => {
    const wheel = attachWheelZoom(stageRef.current, {
      getApi: () => api,
      isEnabled: () => !suspendedRef.current && !transitioningRef.current && !loading,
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

  const toggleSketch = () => {
    if (!api || loading || !sameInstallation(installedRef.current, model, scene)) return;
    const current = treeRef.current;
    if (current) {
      const full = nativeElementsRef.current;
      const styled = setSketch(full, sketchState(full, legendNodes) !== 'on', newElementWith, legendNodes);
      const prepared = current.prepared.restyle(styled);
      if (!prepared) return;
      api.updateScene({ elements: filterCanvasLegendElements(model, full), captureUpdate: CaptureUpdateAction.NEVER });
      api.updateScene({ elements: filterCanvasLegendElements(model, styled), captureUpdate: CaptureUpdateAction.IMMEDIATELY });
      nativeElementsRef.current = styled;
      emitScene(styled, api.getAppState(), api.getFiles());
      setDrawingStyle(sketchState(styled, legendNodes));
      showTree(prepared, prepared.project(current.state.collapsed, new Map(), {
        boxes: current.state.boxes, routes: current.state.routes,
      }));
      return;
    }
    const elements = api.getSceneElementsIncludingDeleted();
    api.updateScene({ elements: setSketch(elements, sketchState(elements, legendNodes) !== 'on', newElementWith, legendNodes), captureUpdate: CaptureUpdateAction.IMMEDIATELY });
  };
  const toggleTheme = () => {
    if (!api || loading) return;
    api.updateScene({ appState: { theme: api.getAppState().theme === 'dark' ? 'light' : 'dark' }, captureUpdate: CaptureUpdateAction.NEVER });
  };
  const changeMode = async next => {
    if (next === mode) return;
    if (treeRef.current) {
      cancelTreeAnimation();
      treeRef.current = null; setTree(null);
      lastSceneRef.current = null;
      api.updateScene({ elements: filterCanvasLegendElements(model, structuredClone(nativeElementsRef.current)), captureUpdate: CaptureUpdateAction.NEVER });
    } else if (next === 'view' && readingTree && !replacementError) {
      const installation = installedRef.current;
      if (!installation || !await installation.flush() || installation !== installedRef.current) return;
      const full = mergeRetainedLegend(model, api.getSceneElementsIncludingDeleted(), retainedLegendRef.current);
      const admission = inspectScene(model, draftElements(full));
      setInspection(admission);
      if (admission.valid) {
        nativeElementsRef.current = structuredClone(full);
        startTree(nativeElementsRef.current);
      }
    }
    if (stageRef.current?.querySelector(FOCUSED_READER)) restoreOpener();
    hoverCacheRef.current = null; clearHoverCursor();
    clearInspection(); clearPathState(); setMode(next); gestureRef.current.reset();
    api?.updateScene({ appState: { selectedElementIds: {}, selectedGroupIds: {}, viewModeEnabled: next === 'view', zenModeEnabled: next === 'view' }, captureUpdate: CaptureUpdateAction.NEVER });
  };
  const frameDiagram = readable => {
    if (!api || loading) return;
    wheelZoomRef.current?.cancel();
    const graph = api.getSceneElements().filter(element => !isGuideElement(model, element));
    if (readable) frameReadableGraph(api, graph, initialFraming === 'readable' ? model.nodes[0]?.id : undefined);
    else installedRef.current?.fitVisit();
  };
  const stepZoom = direction => {
    if (!api || loading) return;
    wheelZoomRef.current?.cancel();
    const state = api.getAppState();
    api.updateScene({ appState: zoomAtCenter(state, state.zoom.value + direction * ZOOM_STEP), captureUpdate: CaptureUpdateAction.NEVER });
  };
  const pointerDown = event => {
    if (transitioning) return;
    if (event.target?.closest?.(READER_SURFACE)) return;
    if (event.target.tagName !== 'CANVAS') return;
    clearHoverCursor();
    if (mode === 'edit') {
      if (focus) clearInspection();
      return;
    }
    gestureRef.current.down(event, !loading && !replacementError && !spaceRef.current);
  };
  const hitAt = event => {
    const appState = api.getAppState();
    const elements = api.getSceneElements(), byId = new Map(elements.map(element => [element.id, element]));
    // Hit the painted bound cue box, not stale stored text x/y after a reshape.
    const hitElements = elements.map(element => {
      const box = element.containerId ? boundTextBox(element, byId.get(element.containerId)) : null;
      return box ? { ...element, ...box } : element;
    });
    const resolver = (m, _els, ids) => latestRef.current.resolveSelection(
      m,
      treeRef.current ? nativeElementsRef.current : mergeRetainedLegend(m, api.getSceneElementsIncludingDeleted(), retainedLegendRef.current),
      ids,
    );
    return resolveHit(model, hitElements, viewportCoordsToSceneCoords({ clientX: event.clientX, clientY: event.clientY }, appState), appState.zoom?.value, resolver);
  };
  const updateHoverCursor = (event, { allowButtons = false } = {}) => {
    if (mode !== 'view' || !inspectionEnabled || !api || spaceRef.current || foldAnimRef.current !== null
      || event.pointerType === 'touch' || (!allowButtons && event.buttons !== 0)
      || event.target?.closest?.(READER_SURFACE)
      || event.target?.tagName !== 'CANVAS') {
      clearHoverCursor();
      return;
    }
    let cache = hoverCacheRef.current;
    if (!cache || cache.model !== model || cache.resolveSelection !== resolveSelection || cache.tree !== treeRef.current) {
      const resolver = (m, _els, ids) => latestRef.current.resolveSelection(
        m,
        treeRef.current ? nativeElementsRef.current : mergeRetainedLegend(m, api.getSceneElementsIncludingDeleted(), retainedLegendRef.current),
        ids,
      );
      cache = {
        model,
        resolveSelection,
        tree: treeRef.current,
        isClickable: createClickableHitCache(model, api.getSceneElements(), resolver, boundTextBox),
      };
      hoverCacheRef.current = cache;
    }
    const appState = api.getAppState();
    const point = viewportCoordsToSceneCoords({ clientX: event.clientX, clientY: event.clientY }, appState);
    setHoverCursor(cache.isClickable(point, appState.zoom?.value));
  };
  const pointerUp = event => {
    if (transitioning) return;
    if (event.target?.closest?.(READER_SURFACE)) return;
    if (mode === 'edit') return;
    const clicked = gestureRef.current.up(event);
    if (!clicked) {
      if (mode === 'view' && inspectionEnabled && !spaceRef.current && event.pointerType !== 'touch' && event.target?.tagName === 'CANVAS') {
        updateHoverCursor(event, { allowButtons: true });
      } else clearHoverCursor();
      return;
    }
    if (event.target.tagName !== 'CANVAS' || !api || loading || replacementError || spaceRef.current) return;
    const result = hitAt(event);
    setInspection(result);
    if (!result.focus) return clearInspection();
    const id = result.focus.id;
    const primary = originalBinding?.previews?.has(id) ? null
      : primaryPreview(model.reading, id, detailTargets?.get(id), previewLinks);
    choose(result.focus, undefined, stageRef.current, { preview: primary });
  };
  const openItemMenu = event => {
    if (mode !== 'view' || !inspectionEnabled || event.target.tagName !== 'CANVAS') return;
    const selected = hitAt(event).focus;
    if (!selected || originalBinding?.previews?.has(selected.id)) return;
    const ids = itemMaterials(model.reading, selected.id);
    const hasPreviewableHtml = id => {
      const file = model.reading?.files?.[id];
      return hasHtmlOriginal(file) && Boolean(htmlFrameUrlFor(originalBinding?.originalHtmlFrameUrls, 'file', id));
    };
    if (!detailTargets?.has(selected.id) && !ids.some(id => model.reading.files[id].kind === 'canvas' || hasPreviewableHtml(id))) return;
    event.preventDefault();
    event.stopPropagation();
    const bounds = stageRef.current.getBoundingClientRect();
    choose(selected, undefined, stageRef.current, {
      menu: { x: event.clientX - bounds.left, y: event.clientY - bounds.top },
    });
  };
  const closePreview = () => {
    if (!preview.opener) return close();
    // A secondary preview leaves the mounted reader at its previous scroll position.
    flushSync(() => setInspectionState(previous => ({ ...previous, preview: null })));
    preview.opener.focus({ preventScroll: true });
  };
  const closeHtmlPreview = () => {
    if (!htmlPreview?.opener) return close();
    const opener = htmlPreview.opener;
    flushSync(() => setInspectionState(previous => ({ ...previous, htmlPreview: null })));
    if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
  };
  const controlsDisabled = loading || transitioning;
  const inspectionEnabled = !controlsDisabled && !drift && !replacementError && !indexed.error && sameInstallation(installedRef.current, model, scene);
  useEffect(() => {
    if (mode !== 'view' || !inspectionEnabled) clearHoverCursor();
  }, [mode, inspectionEnabled, clearHoverCursor]);
  const validFocus = inspectionEnabled ? focus : null;
  const selectedItem = validFocus && (validFocus.kind === 'node' ? indexed.indexes.nodesById : indexed.indexes.edgesById).get(validFocus.id);
  const showInspector = validFocus && !menu && (!preview || Boolean(preview.opener)) && (!htmlPreview || Boolean(htmlPreview.opener));
  const selectedTarget = validFocus && detailTargets?.get(validFocus.id);
  const previewFromInspector = (file, opener) => {
    const next = file ? { file, opener } : { target: selectedTarget, opener };
    setInspectionState(previous => ({ ...previous, htmlPreview: null, preview: next }));
  };
  const htmlPreviewFromInspector = (file, frameHref, href, opener) => {
    setInspectionState(previous => ({ ...previous, preview: null, htmlPreview: { file, frameHref, href, opener } }));
  };
  useLayoutEffect(() => {
    // With no inspector, the route's highlighted card remains the share target.
    onInspectedNode?.(validFocus ? (validFocus.kind === 'node' ? validFocus.id : null) : undefined);
  }, [validFocus, onInspectedNode]);
  // Both single-branch and whole-tree folds clean up focus, history and path endpoints alike.
  const applyFold = (current, next, anchorId) => {
    if (next === current.state) return;
    if (focus && !(focus.kind === 'node' ? next.boxes : next.routes).has(focus.id)) clearInspection();
    else setInspectionState(previous => ({ ...previous, history: previous.history.filter(entry =>
      (entry.focus.kind === 'node' ? next.boxes : next.routes).has(entry.focus.id)) }));
    if ([pathEndpoints.startId, pathEndpoints.endId].some(endpoint => endpoint && !next.boxes.has(endpoint))) clearPathState();
    animateTree(current.prepared, current.state, next, anchorId);
  };
  const toggleBranch = id => {
    const current = treeRef.current;
    if (current && inspectionEnabled) applyFold(current, current.prepared.toggle(current.state, id), id);
  };
  // Any folded branch makes the button expand everything; otherwise it folds to the first level.
  const expandsAll = Boolean(tree && tree.state.collapsed.size > 0);
  const foldAllBranches = () => {
    const current = treeRef.current;
    if (!current || !inspectionEnabled) return;
    applyFold(current, current.prepared.foldAll(current.state, current.state.collapsed.size === 0), readingTree.rootId);
  };
  const visibleModel = useMemo(() => tree ? { ...model,
    nodes: model.nodes.filter(n => tree.state.boxes.has(n.id)),
    edges: model.edges.filter(e => tree.state.routes.has(e.id)),
  } : model, [model, tree]);
  const path = useMemo(() => indexed.indexes && pathEndpoints.startId && pathEndpoints.endId
    ? directedPath(indexed.indexes, pathEndpoints.startId, pathEndpoints.endId) : null, [indexed, pathEndpoints]);
  const hasPathChoice = Boolean(pathEndpoints.startId || pathEndpoints.endId);
  const setPathEndpoint = (endpoint, id) => {
    if (inspectionEnabled) setPathEndpoints(previous => ({ ...previous, [endpoint]: id }));
  };
  const endpointLabel = id => indexed.indexes?.nodesById.get(id)?.label || id;
  let pathMessage;
  if (!pathEndpoints.startId) pathMessage = 'Choose a start node.';
  else if (!pathEndpoints.endId) pathMessage = 'Choose an end node.';
  else if (path?.status === 'invalid') pathMessage = `Cannot find a path: ${path.endpoint} is not a node of this view.`;
  else if (path?.status === 'none') pathMessage = `No directed path from ${endpointLabel(pathEndpoints.startId)} to ${endpointLabel(pathEndpoints.endId)} in this view.`;
  else if (path?.status === 'found') pathMessage = path.edgeIds.length === 0
    ? 'Start and end are the same node; the path has no relations.'
    : `Path from ${endpointLabel(pathEndpoints.startId)} to ${endpointLabel(pathEndpoints.endId)}: ${path.edgeIds.length} relation${path.edgeIds.length === 1 ? '' : 's'}.`;
  if (path?.alternatives) pathMessage += ' Another path of the same length exists; one is shown.';
  const inspectorPlacement = () => {
    if (!api || !validFocus || !stageRef.current) return null;
    const elements = api.getSceneElements(), state = api.getAppState();
    const byId = new Map(elements.map(element => [element.id, element]));
    const element = (validFocus.kind === 'edge' && findSemanticElement(byId, 'edge', validFocus.id, 'label'))
      || findSemanticElement(byId, validFocus.kind, validFocus.id);
    if (!element) return null;
    const stage = stageRef.current.getBoundingClientRect();
    const offsetLeft = Number.isFinite(state.offsetLeft) ? state.offsetLeft : stage.left;
    const offsetTop = Number.isFinite(state.offsetTop) ? state.offsetTop : stage.top;
    const normalizedState = offsetLeft === state.offsetLeft && offsetTop === state.offsetTop
      ? state : { ...state, offsetLeft, offsetTop };
    const viewportBox = shape => {
      const painted = shape.containerId ? boundTextBox(shape, byId.get(shape.containerId)) : null;
      const box = sceneBounds([painted ? { ...shape, ...painted } : shape]);
      if (!box) return null;
      const start = sceneCoordsToViewportCoords({ sceneX: box.minX, sceneY: box.minY }, normalizedState);
      const end = sceneCoordsToViewportCoords({ sceneX: box.maxX, sceneY: box.maxY }, normalizedState);
      return { x: start.x - offsetLeft, y: start.y - offsetTop, width: end.x - start.x, height: end.y - start.y };
    };
    const obstacles = visibleModel.nodes.flatMap(node => {
      const shape = findSemanticElement(byId, 'node', node.id);
      const box = shape && shape !== element ? viewportBox(shape) : null;
      return box ? [box] : [];
    });
    return { anchor: viewportBox(element), obstacles };
  };
  const localToolbarId = useId();
  const panelGroup = toolbarTarget?.id || localToolbarId;
  useLayoutEffect(() => {
    if (!preview && !htmlPreview) return;
    // The named group can span the viewer toolbar and its host's action bar.
    for (const panel of document.getElementsByName(panelGroup)) {
      if (panel.tagName === 'DETAILS' && panel.open) panel.open = false;
    }
  }, [panelGroup, preview, htmlPreview]);
  const optionsBuildTools = !toolsTarget && (viewOnly || !toolbarTarget) ? buildProvenance?.tools : null;
  const optionsBuildCaption = buildCaption(optionsBuildTools);
  const tools = <>
      <details name={panelGroup} className="lm-settings"><summary className="lm-icon-button" title="Options" aria-label="Options"><ControlIcon name="options" /></summary><div className="lm-settings-panel">
      <label className="lm-picker">Inspect<select aria-label="Inspect a diagram item" disabled={controlsDisabled || Boolean(drift) || Boolean(replacementError) || Boolean(indexed.error)} value={showInspector ? `${validFocus.kind}:${validFocus.id}` : ''} onChange={event => {
        if (!event.target.value) { close(); return; }
        const [kind, ...id] = event.target.value.split(':'); choose({ kind, id: id.join(':') });
      }}><option value="">Choose an item…</option><optgroup label="Nodes">{visibleModel.nodes.map(node => <option key={node.id} value={`node:${node.id}`}>{personPickerLabel(node)}</option>)}</optgroup><optgroup label="Relations">{visibleModel.edges.map(edge => <option key={edge.id} value={`edge:${edge.id}`}>{edge.label}</option>)}</optgroup></select></label>      <div className="lm-appearance" role="group" aria-label="Drawing appearance">
        {model.presentationProfile !== DRAW_SCENE_PROFILE && <button type="button" disabled={controlsDisabled} aria-pressed={drawingStyle === 'mixed' ? 'mixed' : drawingStyle === 'on'} title="Change native block and straight-arrow roughness. Curved routes, text and role glyphs keep their appearance. Mixed means saved styles differ or use another roughness." onClick={toggleSketch}>Sketch: {drawingStyle === 'mixed' ? 'Mixed' : drawingStyle === 'on' ? 'On' : 'Off'}</button>}
        <button className="lm-theme-toggle" type="button" disabled={controlsDisabled} aria-pressed={theme === 'dark'} aria-label="Dark theme" title="Switch the official editor between light and dark for this session" onClick={toggleTheme}>Theme: {theme === 'dark' ? 'Dark' : 'Light'}</button>
      </div>
      {optionsBuildCaption && <section className="lm-build-provenance" aria-label="Document build versions">
        <h4>Document build versions</h4>
        <dl>
          <dt>Locus Map</dt>
          <dd><code>{optionsBuildTools.locusMap}</code></dd>
          <dt>Locus Draw</dt>
          <dd><code>{optionsBuildTools.locusDraw}</code></dd>
        </dl>
      </section>}
      </div></details>
      {!originalBinding?.compactLinks && <details name={panelGroup} className="lm-path-finder"><summary className="lm-icon-button" title="Path" aria-label="Path"><ControlIcon name="path" /></summary><div className="lm-path-controls">
        <label className="lm-picker">From<select aria-label="From" disabled={!inspectionEnabled} value={pathEndpoints.startId} onChange={event => setPathEndpoint('startId', event.target.value)}>
          <option value="">Choose a start node…</option>{visibleModel.nodes.map(node => <option key={node.id} value={node.id}>{personPickerLabel(node)}</option>)}
        </select></label>
        <label className="lm-picker">To<select aria-label="To" disabled={!inspectionEnabled} value={pathEndpoints.endId} onChange={event => setPathEndpoint('endId', event.target.value)}>
          <option value="">Choose an end node…</option>{visibleModel.nodes.map(node => <option key={node.id} value={node.id}>{personPickerLabel(node)}</option>)}
        </select></label>
        <button type="button" disabled={!hasPathChoice} onClick={clearPath}>Clear path</button>
      </div></details>}
  </>;
  const toolbar = <div className="lm-viewer-toolbar" role="toolbar" aria-label="Diagram interaction">
    {!viewOnly && <div className="lm-mode" role="group" aria-label="Mode"><button type="button" aria-pressed={mode === 'view'} disabled={controlsDisabled} onClick={() => changeMode('view')}>View</button><button type="button" aria-pressed={mode === 'edit'} disabled={controlsDisabled} onClick={() => changeMode('edit')}>Edit</button></div>}

    {toolsTarget ? createPortal(tools, toolsTarget) : tools}
    <span className="lm-hint"><span className="lm-hint-measure" aria-hidden="true">Official editor · changes stay in this scene</span><span>{drift && !installedRef.current ? 'Scene could not be installed' : controlsDisabled ? 'Loading diagram…' : mode !== 'view' ? 'Official editor · changes stay in this scene' : tree ? 'Click to inspect or fold · drag to pan' : readingTree && !drift ? 'Original layout · positioned drawing elements' : 'Click to inspect · drag to pan'}</span></span>
  </div>;
  const warnings = sceneWarnings.length > 0 && !loading && !drift && <span className="lm-scene-warning" role="status">
    {sceneWarnings.map((item, index) => <span key={`${item.code}:${item.path}:${index}`} title={`${item.code} ${item.path ?? ''}`}>{item.message}</span>)}
  </span>;
  const legendTriggerLabel = useMemo(
    () => (model.presentationProfile === DRAW_SCENE_PROFILE ? null : diagramGuideTriggerLabel(model)),
    [model],
  );
  const guideElements = tree
    ? nativeElementsRef.current
    : (api ? fullSceneElements(api.getSceneElementsIncludingDeleted()) : scene.elements);
  // View mode stacks the camera in a column at the top left; Edit keeps it in the bottom dock.
  const cameraControls = <div className="lm-camera" data-layout={mode === 'view' ? 'column' : 'row'} role="group" aria-label="Diagram framing">
    {mode === 'view' && tree?.prepared.hasNestedBranches && <button type="button" className="lm-fold-all" disabled={controlsDisabled}
      aria-label={expandsAll ? 'Expand all branches' : 'Collapse all branches'} title={expandsAll ? 'Expand all branches' : 'Collapse all branches'}
      onClick={foldAllBranches}><ControlIcon name={expandsAll ? 'expandAll' : 'collapseAll'} /></button>}
    <div className="lm-zoom" role="group" aria-label="Zoom"><ZoomButtons api={api} disabled={controlsDisabled} onStep={stepZoom} vertical={mode === 'view'} /></div>
    <button type="button" disabled={controlsDisabled} title="Readable · zoom to read card text" onClick={() => frameDiagram(true)}><ControlIcon name="readable" /><span className="lm-sr-only">Readable</span></button>
    <button type="button" disabled={controlsDisabled} title={initialFraming === 'readable' ? 'Fit to available zoom' : 'Fit the whole graph'} onClick={() => frameDiagram(false)}><ControlIcon name="fit" /><span className="lm-sr-only">Fit</span></button>
  </div>;
  const navigationControls = <div ref={legendAnchorRef} className="lm-map-controls-anchor">
    {!suspended && legendOpen && legendTriggerLabel && <div className="lm-diagram-guide-popover" style={legendMaxHeight ? { '--lm-legend-max-height': `${legendMaxHeight}px` } : undefined}>
      <DiagramGuide
        id={legendPanelId}
        relationKeys={originalBinding?.relationKeys}
        model={model}
        elements={guideElements}
        sourceDescription={sourceDescription}
        template={sceneCardTemplate(scene)}
        onClose={() => closeLegend(true)}
      />
    </div>}
    <div className="lm-map-controls">
      {!loading && <Minimap api={api} scene={scene} stageRef={stageRef} initiallyOpen={mode === 'view'} />}
      {mode === 'edit' && cameraControls}
      {legendTriggerLabel && <button ref={legendToggleRef} type="button" className="lm-legend-toggle" disabled={controlsDisabled} aria-label={legendTriggerLabel} title={legendTriggerLabel} aria-expanded={legendOpen} aria-controls={legendPanelId} onClick={() => setLegendOpen(value => !value)}><ControlIcon name="info" /></button>}
    </div>
  </div>;
  return <div className="lm-viewer" data-mode={mode} data-theme={theme}>
    {!suspended && (statusTarget ? createPortal(warnings, statusTarget) : warnings)}
    {!suspended && (toolbarTarget ? createPortal(toolbar, toolbarTarget) : toolbar)}
    <div className="lm-viewer-body">
    <div className="lm-viewer-stage" ref={stageRef} tabIndex={0} role="region" aria-label={`${model?.title || 'Diagram'} canvas`} onPointerDownCapture={pointerDown} onPointerMove={updateHoverCursor} onPointerLeave={clearHoverCursor} onPointerUpCapture={pointerUp} onPointerCancelCapture={event => { if (!event.target?.closest?.(READER_SURFACE)) { gestureRef.current.cancel(event); clearHoverCursor(); } }}>
      <div className="lm-path-status lm-sr-only" role="status" aria-live="polite">{inspectionEnabled && hasPathChoice ? pathMessage : ''}</div>
      {mode === 'view' && cameraControls}
      {mode === 'view' && navigationControls}

      <div className="lm-editor" onContextMenuCapture={openItemMenu}><Excalidraw excalidrawAPI={setApi} onChange={onChange} onScrollChange={onScrollChange} viewModeEnabled={mode === 'view'} zenModeEnabled={mode === 'view'} langCode="en" UIOptions={UI_OPTIONS} onLinkOpen={preventLinkOpen} /></div>
      {replacementError && <div className="lm-drift" role="alert"><strong>Replacement could not be opened.</strong><p>The current diagram is unchanged. Details are paused until the refused input is dismissed or replaced.</p><details><summary>{replacementError.diagnostics?.length || 1} issue{replacementError.diagnostics?.length === 1 ? '' : 's'}</summary><ul>{(replacementError.diagnostics || [{ code: replacementError.code || 'OPEN_FAILED', message: replacementError.message }]).map((item, index) => <li key={`${item.code}:${item.path || ''}:${index}`}>{item.code}: {item.message}</li>)}</ul></details><button type="button" onClick={onDismissReplacementError}>Dismiss</button></div>}
      {drift && !installedRef.current && <div className="lm-drift" role="alert"><strong>Scene could not be installed.</strong><details><summary>Show diagnostics ({drift.diagnostics.length})</summary>
        <ul>{drift.diagnostics.map((item, index) => <li key={index}><code>{item.code}</code> {item.path} {item.message}</li>)}</ul></details></div>}
      {mode === 'edit' && areaWarnings.length > 0 && <details className="lm-area-warning"><summary>Area layout · {areaWarnings.length}</summary>{areaWarnings.map(warning => <p key={warning.path}>{warning.message}</p>)}</details>}
      {!loading && !transitioning && !drift && !replacementError && <DrilldownOverlay api={api} stageRef={stageRef} targets={detailTargets}
        treeOwners={tree?.prepared.owners} onOpenDetails={onOpenDetails} />}
      {inspectionEnabled && tree && <FoldButtons api={api} stageRef={stageRef} tree={tree} boxesRef={animatedBoxesRef} refreshRef={foldRefreshRef} indexes={indexed.indexes} detailTargets={detailTargets} onToggle={toggleBranch} />}
      {inspectionEnabled && hasPathChoice && <PathResultPanel key={JSON.stringify([pathEndpoints, path])} api={api} path={path} message={pathMessage} indexes={indexed.indexes} onClear={clearPath} />}
      {inspectionEnabled && path?.status === 'found' && <HighlightOverlay api={api} path={path} stageRef={stageRef} />}
      {!suspended && inspectActionTarget && createPortal(<button type="button" disabled={!inspectionEnabled || !locatedNode}
        aria-label="Inspect card" onClick={() => installedRef.current?.inspectLocated?.(locatedNode)}>
          <ControlIcon name="inspect" /><span>Inspect card</span></button>, inspectActionTarget)}
      {inspectionEnabled && locatedNode && (!tree || tree.state.boxes.has(locatedNode)) && !validFocus && <HighlightOverlay api={api} indexes={indexed.indexes}
        focus={{ kind: 'node', id: locatedNode }} stageRef={stageRef} />}
      {!suspended && validFocus && <><HighlightOverlay api={api} indexes={indexed.indexes} focus={validFocus} stageRef={stageRef} />
      {menu && <ItemMenu point={menu} reading={visibleModel.reading} focus={validFocus} item={selectedItem}
        target={previewLinks && selectedTarget} originalBinding={originalBinding} onOpenCanvas={onOpenCanvas}
        onDismiss={clearInspection} onSelect={opening => choose(validFocus, undefined, stageRef.current, opening)} />}
      {preview && <CanvasPreview key={JSON.stringify([validFocus.kind, validFocus.id, preview.file?.canvasId, preview.target?.viewId, preview.target?.destination?.to])}
        title={preview.file?.title || preview.file?.name || preview.target?.title} item={selectedItem} kind={validFocus.kind}
        model={visibleModel} originalBinding={originalBinding} attachment={canvasAttachments?.get(preview.file?.canvasId)} target={preview.target}
        resolveDetailPreview={resolveDetailPreview} onClose={closePreview} />}
      {htmlPreview && <HtmlPreview key={JSON.stringify([validFocus.kind, validFocus.id, htmlPreview.frameHref])}
        file={htmlPreview.file} frameHref={htmlPreview.frameHref} href={htmlPreview.href}
        title={htmlPreview.file?.title || htmlPreview.file?.name || htmlPreview.file?.sourcePath?.split('/').pop() || selectedItem.label}
        item={selectedItem} kind={validFocus.kind}
        model={visibleModel} originalBinding={originalBinding} onClose={closeHtmlPreview} />}
      {showInspector && <Inspector initialMaterialId={inspection.initialMaterialId} showSources={inspection.showSources}
        onPreview={previewFromInspector} onPreviewHtml={htmlPreviewFromInspector}
        onSaveTemplate={mode === 'view' ? id => addCardTemplate(api.getSceneElements(), id) : undefined}
        originalBinding={originalBinding} model={visibleModel} diagramKey={JSON.stringify([editTarget.canvasId ?? null, editTarget.modelId ?? model.id, editTarget.viewId ?? model.id])} branchExpanded={tree ? !tree.state.collapsed.has(validFocus.id) : undefined} onToggleBranch={tree?.prepared.owners.has(validFocus.id) && validFocus.kind === 'node' ? toggleBranch : undefined} indexes={indexed.indexes} focus={validFocus} assetUrls={assetUrls} getPlacement={inspectorPlacement} positions={inspectorPositions ?? localInspectorPositions} detailTarget={selectedTarget} historyLength={inspection.history.length} restoreState={inspection.restore} captureStateRef={captureInspectorRef} onSetPathEndpoint={originalBinding?.compactLinks ? undefined : setPathEndpoint} previewLinks={previewLinks} onBack={back} onClose={close} onOpenCanvas={onOpenCanvas} />}</>}
    </div>
    </div>
    {mode === 'edit' && <div className="lm-edit-navigation">{navigationControls}</div>}
    {!suspended && !loading && !transitioning && !replacementError && api && sameInstallation(installedRef.current, model, scene) &&
      (promptTarget === undefined ? mode === 'edit' || drift : promptTarget) &&
      <SceneEditPrompt key={editTarget.viewId} promptTarget={promptTarget} api={api} model={model} baseline={openedScene} target={editTarget} revision={editSource?.revision}
        drift={drift} readDraft={readDraft} inspectScene={inspectScene} flush={installedRef.current.flush} bound={editSource?.library} />}
  </div>;
}

export default DiagramViewer;
