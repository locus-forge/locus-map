import { sanitizeAppState } from '../bundle/scene.js';

function cleanElement(element) {
  const copy = structuredClone(element);
  if (!copy || typeof copy !== 'object') return copy;
  for (const key of Object.keys(copy)) {
    if (copy[key] === undefined) delete copy[key];
  }
  return copy;
}

/** Detach editor-owned objects, keep all edits (including semantic drift), and
 * apply exactly the bundle's presentation-state allowlist. */
export function currentScene(elements, appState, files = {}) {
  const usedFileIds = new Set(elements.filter(element => !element.isDeleted && element.type === 'image').map(element => element.fileId));
  const sceneFiles = Object.fromEntries(Object.entries(files).filter(([id]) => usedFileIds.has(id)));
  return {
    type: 'excalidraw', version: 2, source: 'locus-map',
    elements: elements.map(cleanElement), appState: sanitizeAppState(appState), files: structuredClone(sceneFiles),
  };
}

export function sameInstallation(installed, model, scene) {
  return Boolean(installed && installed.model === model && installed.scene === scene);
}

// Native Undo retains deleted copies for Redo. They were never part of the
// opened document. Deletions of its actual elements still go through admission.
export function documentDraftElements(elements, openedIds) {
  const transient = element => element.isDeleted && !openedIds.has(element.id);
  return elements.some(transient) ? elements.filter(element => !transient(element)) : elements;
}

/** Snapshot exact identity and version metadata of persisted Excalidraw inputs
 * so passive camera-only onChange events can skip redundant serialization and
 * reconciliation without hashing or sampling persisted content. */
export function captureSceneIdentity(elements, appState, files) {
  const list = Array.isArray(elements) ? elements : [];
  const fileEntries = files && typeof files === 'object'
    ? Object.keys(files).map(id => {
      const file = files[id];
      return [id, file, file?.version, file?.mimeType, file?.dataURL];
    })
    : [];
  return {
    elementsRef: elements,
    elementRefs: list.slice(),
    versions: list.map(el => el?.version),
    nonces: list.map(el => el?.versionNonce),
    deleted: list.map(el => Boolean(el?.isDeleted)),
    updated: list.map(el => el?.updated),
    filesRef: files,
    fileEntries,
    viewBackgroundColor: appState?.viewBackgroundColor,
    gridSize: appState?.gridSize,
    gridStep: appState?.gridStep,
    gridModeEnabled: Boolean(appState?.gridModeEnabled),
  };
}

export function samePersistedScene(previous, elements, appState, files) {
  if (!previous) return false;
  if (appState?.viewBackgroundColor !== previous.viewBackgroundColor
    || appState?.gridSize !== previous.gridSize
    || appState?.gridStep !== previous.gridStep
    || Boolean(appState?.gridModeEnabled) !== previous.gridModeEnabled) {
    return false;
  }
  if (elements !== previous.elementsRef || files !== previous.filesRef) return false;
  const list = Array.isArray(elements) ? elements : [];
  if (list.length !== previous.elementRefs.length) return false;
  for (let i = 0; i < list.length; i++) {
    const el = list[i];
    if (el !== previous.elementRefs[i]
      || el?.version !== previous.versions[i]
      || el?.versionNonce !== previous.nonces[i]
      || Boolean(el?.isDeleted) !== previous.deleted[i]
      || el?.updated !== previous.updated[i]) {
      return false;
    }
  }
  if (files && typeof files === 'object') {
    const keys = Object.keys(files);
    if (keys.length !== previous.fileEntries.length) return false;
    for (let i = 0; i < previous.fileEntries.length; i++) {
      const [id, ref, version, mimeType, dataURL] = previous.fileEntries[i];
      const file = files[id];
      if (file !== ref || file?.version !== version || file?.mimeType !== mimeType || file?.dataURL !== dataURL) {
        return false;
      }
    }
  } else if (previous.fileEntries.length !== 0) {
    return false;
  }
  return true;
}
