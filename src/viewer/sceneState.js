import { sanitizeAppState } from '../bundle/scene.js';

/** Detach editor-owned objects, keep all edits (including semantic drift), and
 * apply exactly the bundle's presentation-state allowlist. */
export function currentScene(elements, appState, files = {}) {
  const usedFileIds = new Set(elements.filter(element => !element.isDeleted && element.type === 'image').map(element => element.fileId));
  const sceneFiles = Object.fromEntries(Object.entries(files).filter(([id]) => usedFileIds.has(id)));
  return {
    type: 'excalidraw', version: 2, source: 'locus-map',
    elements: structuredClone(elements), appState: sanitizeAppState(appState), files: structuredClone(sceneFiles),
  };
}

export function sameInstallation(installed, model, scene) {
  return Boolean(installed && installed.model === model && installed.scene === scene);
}

export function selectionKey(selectedIds = {}) {
  return Object.keys(selectedIds).filter(id => selectedIds[id]).sort().join('\n');
}

// Native Undo retains deleted copies for Redo. They were never part of the
// opened document. Deletions of its actual elements still go through admission.
export function documentDraftElements(elements, openedIds) {
  const transient = element => element.isDeleted && !openedIds.has(element.id);
  return elements.some(transient) ? elements.filter(element => !transient(element)) : elements;
}
