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

function mixString(hash, value) {
  for (let i = 0; i < value.length; i++) {
    hash = Math.imul(hash ^ value.charCodeAt(i), 0x01000193);
  }
  return hash;
}

function mixDataUrlSample(hash, dataUrl) {
  const len = dataUrl.length;
  hash = Math.imul(hash ^ len, 0x01000193);
  if (len <= 96) return mixString(hash, dataUrl);
  hash = mixString(hash, dataUrl.slice(0, 32));
  const mid = (len >> 1) - 16;
  hash = mixString(hash, dataUrl.slice(mid, mid + 32));
  return mixString(hash, dataUrl.slice(len - 32));
}

/** Fast change key for persisted Excalidraw scene content (elements, attached files,
 * and the four persisted canvas settings), ignoring transient camera and UI state. */
export function sceneVersionKey(elements, appState, files) {
  const list = Array.isArray(elements) ? elements : [];
  let h1 = 0x811c9dc5;
  let h2 = 0x84222325;
  for (let i = 0; i < list.length; i++) {
    const el = list[i];
    if (!el) continue;
    const version = el.version | 0;
    const nonce = el.versionNonce | 0;
    const deleted = el.isDeleted ? 1 : 0;
    const status = el.status === 'saved' ? 2 : el.status === 'error' ? 3 : el.status === 'pending' ? 1 : 0;
    const updated = Number.isFinite(el.updated) ? el.updated : 0;
    const updatedLo = updated | 0;
    const updatedHi = Math.floor(updated / 4294967296) | 0;
    h1 = Math.imul(h1 ^ version, 0x01000193);
    h1 = Math.imul(h1 ^ nonce, 0x01000193);
    h1 = Math.imul(h1 ^ ((deleted << 2) | status), 0x01000193);
    h1 = Math.imul(h1 ^ updatedLo, 0x01000193);
    h2 = Math.imul(h2 ^ ((i + 1) * 2654435761), 0x01000193);
    h2 = Math.imul(h2 ^ nonce ^ updatedHi, 0x01000193);
    if (typeof el.id === 'string') h2 = mixString(h2, el.id);
    if (Number.isFinite(el.x)) h1 = Math.imul(h1 ^ Math.round(el.x * 100), 0x01000193);
    if (Number.isFinite(el.y)) h2 = Math.imul(h2 ^ Math.round(el.y * 100), 0x01000193);
    if (Number.isFinite(el.width)) h1 = Math.imul(h1 ^ Math.round(el.width * 100), 0x01000193);
    if (Number.isFinite(el.height)) h2 = Math.imul(h2 ^ Math.round(el.height * 100), 0x01000193);
  }
  let fileHash = 0x811c9dc5;
  let fileCount = 0;
  if (files && typeof files === 'object') {
    for (const id of Object.keys(files)) {
      fileCount++;
      fileHash = mixString(fileHash, id);
      const file = files[id];
      if (file) {
        fileHash = Math.imul(fileHash ^ (file.version | 0), 0x01000193);
        if (typeof file.mimeType === 'string') fileHash = mixString(fileHash, file.mimeType);
        if (typeof file.dataURL === 'string') fileHash = mixDataUrlSample(fileHash, file.dataURL);
      }
    }
  }
  const bg = appState?.viewBackgroundColor ?? '';
  const gridSize = appState?.gridSize ?? '';
  const gridStep = appState?.gridStep ?? '';
  const gridMode = appState?.gridModeEnabled ? 1 : 0;
  return `${list.length}:${h1 >>> 0}:${h2 >>> 0}:${fileCount}:${fileHash >>> 0}:${bg}:${gridSize}:${gridStep}:${gridMode}`;
}
