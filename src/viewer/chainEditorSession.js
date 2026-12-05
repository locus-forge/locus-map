import { exportChainBundleBlob } from '../bundle/chainBrowser.js';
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


/** One document owns its draft scenes, acknowledged revision, and pending Save across view changes. */
export function createChainEditorSession(installation) {
  const { binding } = installation;
  const scenes = new Map(installation.scenes);
  const sceneContent = (id, scene) => canonicalJson(sanitizeChainScene(scene, installation.projected.get(id)));
  const originalScenes = new Map([...scenes].map(([id, scene]) => [id, sceneContent(id, scene)]));
  const lastScenes = new Map(originalScenes);
  const gridDefaults = new Map();
  const listeners = new Set();
  let revision = binding?.revision;
  let editVersion = 0;
  let savedVersion = 0;
  let status = { saving: false, saveStatus: '', writeBlocked: false, comparison: binding?.comparison, dirty: false };
  let pendingSave;
  let latestWrite = null;
  const publish = update => {
    status = { ...status, ...update, dirty: editVersion !== savedVersion };
    for (const listener of listeners) listener();
  };
  const session = {
    scenes,
    inspectorPositions: new Map(),
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    snapshot: () => status,
    get version() { return editVersion; },
    hasChanged: id => lastScenes.get(id) !== originalScenes.get(id),
    get pendingSave() { return pendingSave; },
    get latestWrite() { return latestWrite; },
    get savedRevision() { return revision; },
    get canSave() { return Boolean(binding?.writable && !status.writeBlocked); },
    rememberGridDefaults(id, editor) {
      if (!editor || gridDefaults.has(id)) return;
      const saved = installation.scenes.get(id).appState ?? {};
      const runtime = editor.getAppState();
      gridDefaults.set(id, Object.fromEntries(['gridSize', 'gridStep', 'gridModeEnabled']
        .filter(key => !Object.hasOwn(saved, key)).map(key => [key,
          key === 'gridSize' ? null : key === 'gridModeEnabled' ? false : runtime[key]])));
    },
    change(id, next, editor) {
      session.rememberGridDefaults(id, editor);
      const retained = { ...next, appState: { ...next.appState } };
      for (const [key, value] of Object.entries(gridDefaults.get(id) ?? {})) {
        if (retained.appState[key] === value) delete retained.appState[key];
      }
      scenes.set(id, retained);
      let content;
      try { content = sceneContent(id, retained); }
      catch { content = JSON.stringify(retained); }
      if (content === lastScenes.get(id)) return;
      lastScenes.set(id, content);
      editVersion++;
      publish({ saveStatus: 'Есть несохранённые правки' });
    },
    save({ copy = false } = {}) {
      if (pendingSave) return pendingSave;
      if (!copy && binding && !session.canSave) return Promise.resolve({ error: new Error('The file is read-only.') });
      const snapshotVersion = editVersion;
      const snapshotScenes = new Map(scenes);
      const write = Boolean(binding && !copy);
      const operation = { promise: null, result: null };
      pendingSave = operation.promise = (async () => {
        try {
          const blob = await exportChainBundleBlob({
            model: installation.model, chain: installation.chain, scenes: snapshotScenes,
            baselineScenes: installation.scenes, assets: installation.assets,
          });
          if (write) {
            const confirmed = await binding.client.save({ revision, text: await blob.text() });
            revision = confirmed.revision;
            savedVersion = snapshotVersion;
            const previous = status.comparison;
            const comparison = confirmed.comparison ?? (previous ? { status: 'unavailable', scope: 'saved-documents',
              previous: previous.previous ? { path: previous.previous.path, url: null } : undefined,
              message: 'Файл сохранён; сравнение недоступно.' } : undefined);
            const savedStatus = editVersion === snapshotVersion ? 'Сохранено в файл' : 'Снимок сохранён; есть новые правки';
            publish({ comparison, saveStatus: savedStatus + (comparison?.status === 'unavailable' ? '; сравнение недоступно' : '') });
          } else downloadBlob(blob);
          operation.result = { confirmed: write };
          return operation.result;
        } catch (error) {
          publish({ saveStatus: 'Правки остаются в окне', writeBlocked: status.writeBlocked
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
