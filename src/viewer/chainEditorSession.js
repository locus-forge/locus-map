import { exportChainBundleBlob } from '../bundle/chainBrowser.js';
import { loadSketch, sketchSettings } from '../bundle/sketch.js';
import { canonicalJson } from '../bundle/safety.js';
import { sanitizeChainScene } from '../bundle/scene.js';

function downloadBlob(blob) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'locus-map-chain.locus-map.json';
  try { anchor.click(); }
  finally { URL.revokeObjectURL(url); }
}

function differs(current, saved) {
  if (current.size !== saved.size) return true;
  for (const [id, content] of current) if (content !== saved.get(id)) return true;
  return false;
}

function stripBookkeeping(element) {
  if (!element || typeof element !== 'object') return element;
  const { version: _version, versionNonce: _versionNonce, updated: _updated, ...authored } = element;
  return authored;
}

function comparableContent(document) {
  return canonicalJson({
    ...document,
    elements: Array.isArray(document?.elements) ? document.elements.map(stripBookkeeping) : document?.elements,
  });
}

function drawingComparable(document) {
  if (!document || typeof document !== 'object') return comparableContent(document);
  const { source: _source, ...authored } = document;
  return comparableContent(authored);
}

// Each view keeps its own initial editor defaults so hydration alone cannot dirty the document.
function sceneDrafts(document, changed) {
  const scenes = new Map(document.scenes);
  const contentOf = (id, scene) => comparableContent(sanitizeChainScene(scene, document.projected.get(id)));
  const original = new Map([...scenes].map(([id, scene]) => [id, contentOf(id, scene)]));
  const last = new Map(original);
  let saved = new Map(original);
  const defaults = new Map();
  function rememberGridDefaults(id, editor) {
    if (!editor || defaults.has(id)) return;
    const saved = document.scenes.get(id).appState ?? {};
    const runtime = editor.getAppState();
    defaults.set(id, Object.fromEntries(['gridSize', 'gridStep', 'gridModeEnabled']
      .filter(key => !Object.hasOwn(saved, key)).map(key => [key,
        key === 'gridSize' ? null : key === 'gridModeEnabled' ? false : runtime[key]])));
  }
  function change(id, next, editor) {
    rememberGridDefaults(id, editor);
    const retained = { ...next, appState: { ...next.appState } };
    for (const [key, value] of Object.entries(defaults.get(id) ?? {})) {
      if (retained.appState[key] === value) delete retained.appState[key];
    }
    scenes.set(id, retained);
    let content;
    try { content = contentOf(id, retained); }
    catch { content = JSON.stringify(retained); }
    if (content === last.get(id)) return;
    last.set(id, content);
    changed();
  }
  return {
    snapshotContent: () => new Map(last),
    acknowledge: snapshot => { saved = snapshot; },
    isDirty: () => differs(last, saved),
    dirtyViews: () => [...last.keys()].filter(id => last.get(id) !== saved.get(id)),
    scenes, hasChanged: id => last.get(id) !== original.get(id), rememberGridDefaults, change,
  };
}

/** One document owns its draft scenes, acknowledged revision, and pending Save across view changes. */
export function createChainEditorSession(installation) {
  const { binding } = installation;
  const listeners = new Set();
  let revision = binding?.revision;
  let editVersion = 0;
  let hasConfirmedSave = false;
  let status = { saving: false, saveStatus: '', writeBlocked: false, comparison: binding?.comparison, dirty: false };
  let pendingSave;
  let latestWrite = null;
  const publish = update => {
    status = { ...status, ...update, dirty: isDirty() };
    for (const listener of listeners) listener();
  };
  const changed = () => {
    editVersion++;
    const cleanStatus = hasConfirmedSave ? 'Saved to file' : '';
    publish({ saveStatus: isDirty() ? 'Unsaved changes' : cleanStatus });
  };
  const outer = sceneDrafts(installation, changed);
  const canvasScenes = new Map(), canvasDrawings = new Map();
  const originalCanvasDrawings = new Map(), lastCanvasDrawings = new Map();
  for (const [id, entry] of installation.canvases ?? []) {
    if (entry.format === 'locus-map') canvasScenes.set(id, sceneDrafts(entry, changed));
    else {
      canvasDrawings.set(id, entry.drawing);
      const content = drawingComparable(entry.drawing);
      originalCanvasDrawings.set(id, content);
      lastCanvasDrawings.set(id, content);
    }
  }
  let savedCanvasDrawings = new Map(originalCanvasDrawings);
  let savedDrawingObjects = new Map(canvasDrawings);
  const hydratedByDrawing = new WeakMap();
  function isDirty() {
    if (outer.isDirty() || differs(lastCanvasDrawings, savedCanvasDrawings)) return true;
    for (const draft of canvasScenes.values()) if (draft.isDirty()) return true;
    return false;
  }
  function snapshotCanvases() {
    if (!installation.canvases?.size) return {};
    const canvases = new Map(), baselineCanvases = new Map();
    for (const [id, entry] of installation.canvases) {
      if (entry.format === 'locus-map') {
        canvases.set(id, {
          model: entry.model, chain: entry.chain, scenes: new Map(canvasScenes.get(id).scenes), assets: entry.assets,
          ...(entry.provenance !== undefined ? { provenance: entry.provenance } : {}),
        });
        baselineCanvases.set(id, entry.scenes);
      } else canvases.set(id, { drawing: canvasDrawings.get(id) });
    }
    return { canvases, baselineCanvases };
  }
  const session = {
    scenes: outer.scenes, change: outer.change, rememberGridDefaults: outer.rememberGridDefaults, hasChanged: outer.hasChanged,
    inspectorPositions: new Map(),
    dirtyViews() {
      const views = outer.dirtyViews().map(viewId => ({ viewId }));
      for (const [canvasId, draft] of canvasScenes) {
        for (const viewId of draft.dirtyViews()) views.push({ canvasId, viewId });
      }
      for (const [canvasId, content] of lastCanvasDrawings) {
        if (content !== savedCanvasDrawings.get(canvasId)) views.push({ canvasId });
      }
      return views;
    },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    snapshot: () => status,
    get version() { return editVersion; },
    get pendingSave() { return pendingSave; },
    get latestWrite() { return latestWrite; },
    get savedRevision() { return revision; },
    get canSave() { return Boolean(binding?.writable && !status.writeBlocked); },
    getCanvasScene: (id, viewId) => canvasScenes.get(id)?.scenes.get(viewId),
    getCanvasDrawing: id => canvasDrawings.get(id),
    hasCanvasChanged: (id, viewId) => canvasScenes.get(id)?.hasChanged(viewId)
      ?? (lastCanvasDrawings.get(id) !== originalCanvasDrawings.get(id)),
    changeCanvasScene: (id, viewId, scene, editor) => canvasScenes.get(id).change(viewId, scene, editor),
    rememberCanvasDrawingBaseline(id, hydratedInput) {
      if (!canvasDrawings.has(id)) return;
      let hydrated;
      try {
        hydrated = loadSketch(typeof hydratedInput === 'string' ? hydratedInput : canonicalJson(hydratedInput));
      } catch {
        return;
      }
      hydrated.appState = sketchSettings(hydrated.appState);
      const hydratedContent = drawingComparable(hydrated);
      const currentDrawing = canvasDrawings.get(id);
      if (currentDrawing && typeof currentDrawing === 'object') {
        hydratedByDrawing.set(currentDrawing, hydratedContent);
      }
      const currentContent = lastCanvasDrawings.get(id);
      if (currentContent !== savedCanvasDrawings.get(id)) return;
      if (hydratedContent === currentContent) return;
      if (originalCanvasDrawings.get(id) === currentContent) {
        originalCanvasDrawings.set(id, hydratedContent);
      }
      savedCanvasDrawings.set(id, hydratedContent);
      lastCanvasDrawings.set(id, hydratedContent);
    },
    changeCanvasDrawing(id, next) {
      if (!canvasDrawings.has(id)) throw new Error('Unknown canvas drawing.');
      const drawing = loadSketch(typeof next === 'string' ? next : canonicalJson(next));
      drawing.appState = sketchSettings(drawing.appState);
      const content = drawingComparable(drawing);
      if (content === lastCanvasDrawings.get(id)) return;
      canvasDrawings.set(id, content === savedCanvasDrawings.get(id) ? savedDrawingObjects.get(id) : drawing);
      lastCanvasDrawings.set(id, content);
      changed();
    },
    save({ copy = false } = {}) {
      if (pendingSave) return pendingSave;
      if (!copy && binding && !session.canSave) return Promise.resolve({ error: new Error('The file is read-only.') });
      const outerContent = outer.snapshotContent();
      const canvasSceneContent = new Map([...canvasScenes].map(([id, draft]) => [id, draft.snapshotContent()]));
      const canvasDrawingContent = new Map(lastCanvasDrawings);
      const snapshotDrawingObjects = new Map(canvasDrawings);
      const canvases = snapshotCanvases();
      const snapshotScenes = new Map(outer.scenes);
      const write = Boolean(binding && !copy);
      const operation = { promise: null, result: null };
      pendingSave = operation.promise = (async () => {
        try {
          const blob = await exportChainBundleBlob({
            model: installation.model, chain: installation.chain, scenes: snapshotScenes,
            baselineScenes: installation.scenes, assets: installation.assets,
            ...(installation.provenance !== undefined ? { provenance: installation.provenance } : {}),
            ...canvases,
          });
          if (write) {
            const confirmed = await binding.client.save({ revision, text: await blob.text() });
            revision = confirmed.revision;
            outer.acknowledge(outerContent);
            for (const [id, content] of canvasSceneContent) canvasScenes.get(id).acknowledge(content);
            const acknowledgedDrawings = new Map();
            for (const [id, content] of canvasDrawingContent) {
              const acknowledgedObject = snapshotDrawingObjects.get(id);
              const aligned = (acknowledgedObject && hydratedByDrawing.get(acknowledgedObject)) ?? content;
              acknowledgedDrawings.set(id, aligned);
              if (canvasDrawings.get(id) === acknowledgedObject) {
                lastCanvasDrawings.set(id, aligned);
              }
            }
            savedCanvasDrawings = acknowledgedDrawings;
            savedDrawingObjects = snapshotDrawingObjects;
            hasConfirmedSave = true;
            const previous = status.comparison;
            const comparison = confirmed.comparison ?? (previous ? { status: 'unavailable', scope: 'saved-documents',
              previous: previous.previous ? { path: previous.previous.path, url: null } : undefined,
              message: 'File saved. Comparison unavailable.' } : undefined);
            const savedStatus = !isDirty() ? 'Saved to file' : 'Snapshot saved. New changes are unsaved';
            publish({ comparison, saveStatus: savedStatus + (comparison?.status === 'unavailable' ? '. Comparison unavailable' : '') });
          } else downloadBlob(blob);
          operation.result = { confirmed: write };
          return operation.result;
        } catch (error) {
          publish({ saveStatus: 'Changes kept in this tab', writeBlocked: status.writeBlocked
            || error.outcome === 'unknown' || ['DOCUMENT_CHANGED', 'SAVE_CONFLICT'].includes(error.code) });
          operation.result = { error };
          return operation.result;
        } finally {
          pendingSave = undefined;
          publish({ saving: false });
        }
      })();
      if (write) latestWrite = operation;
      publish({ saving: true });
      return pendingSave;
    },
  };
  return session;
}
