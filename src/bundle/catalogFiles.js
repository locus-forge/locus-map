import { catalogIconForFile, loadIconFile } from '@locus-forge/locus-draw/assets/browser';
import { record, requireBundle } from './safety.js';

// Only packaged artwork populates this bounded cache. Editor files can be copies.
const trusted = new Map();
const pending = new Map();
const editorDataURLs = new Map();

async function catalogFile(fileId) {
  const icon = catalogIconForFile(fileId);
  requireBundle(icon, 'INVALID_SCENE', 'Unknown catalog image reference.');
  if (trusted.has(fileId)) return trusted.get(fileId);
  if (!pending.has(fileId)) {
    pending.set(fileId, loadIconFile(icon.id, icon.ink).then(file => {
      trusted.set(fileId, Object.freeze(file));
      return file;
    }).finally(() => pending.delete(fileId)));
  }
  return pending.get(fileId);
}

/** Called after the whole document (or a newly generated scene) passes admission. */
export async function hydrateScene(scene) {
  const ids = new Set(scene.elements.filter(element => element?.type === 'image').map(element => element.fileId));
  if (!ids.size) return scene;
  const files = await Promise.all([...ids].map(catalogFile));
  return { ...scene, files: Object.fromEntries(files.map(file => [file.id, { ...file }])) };
}

// Excalidraw normalizes SVGs in the file objects passed to addFiles. Capture only
// the renderer's synchronous conversion of copies made from packaged artwork.
export function installCatalogFiles(api, scene) {
  checkEditorFiles(scene.files, scene.elements);
  const copies = Object.keys(scene.files).map(id => ({ ...trusted.get(id) }));
  api.addFiles(copies);
  for (const file of copies) {
    if (file.dataURL !== trusted.get(file.id).dataURL) editorDataURLs.set(file.id, file.dataURL);
  }
}

/** Drop live files only when every supplied payload matches its installed catalog entry. */
export function checkEditorFiles(files, elements) {
  const entries = Object.entries(record(files, 'Scene files'));
  if (!entries.length) return;
  const referenced = new Set(elements.filter(element => element?.type === 'image').map(element => element.fileId));
  for (const [id, value] of entries) {
    const expected = trusted.get(id);
    requireBundle(referenced.has(id) && expected && value?.id === id
      && value.mimeType === expected.mimeType && typeof value.dataURL === 'string'
      && (value.dataURL === expected.dataURL || value.dataURL === editorDataURLs.get(id)),
    'UNSUPPORTED_SCENE_ASSETS', 'The editor file must match its referenced packaged icon.');
  }
}
