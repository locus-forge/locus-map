import { hydrateScene } from './catalogFiles.js';
// Browser-only integrations. Core bundle validation deliberately has no Excalidraw,
// DOM, filesystem, Node crypto, or network imports.
import { inspectSavedSemanticScene } from '../adapter/semanticAdmission.js';
import { admitCueModel } from '../adapter/edgeCues.js';
import { parseAndValidate } from '../contract/index.js';
import { validateAssets } from './assets.js';
import { createAssetUrls } from './chainBrowser.js';
import { imageExportData, sanitizeChainScene } from './scene.js';
import { BundleError } from './safety.js';

export { createAssetUrls };

/** Full browser staging. Install only after this resolves; dispose the prior lease
 * after replacing its UI, or this lease if installation is canceled/superseded.
 * @returns {Promise<{bundle:object,model:object,scene:object,assets:Map,assetUrls:Map<string,string>,dispose:()=>void}>}
 */
export async function prepareBundle(input) {
  const { loadBundle } = await import('./index.js');
  const loaded = await loadBundle(input);
  const lease = await createAssetUrls(loaded.assets);
  return { ...loaded, assetUrls: lease.urls, dispose: lease.dispose };
}

/** No download side effect; the caller chooses filename/destination. */
export async function exportBundleBlob(input) {
  const { saveBundle } = await import('./index.js');
  return new Blob([await saveBundle(input)], { type: 'application/json' });
}

async function prepareSceneExport({ model: modelInput, scene: sceneInput, assets = {} }) {
  let parsed;
  try { parsed = parseAndValidate(modelInput); }
  catch (error) { throw new BundleError('INVALID_MODEL', 'The export semantic model is invalid.', error.diagnostics ?? []); }
  const scene = sanitizeChainScene(sceneInput, parsed);
  const [model] = await Promise.all([admitCueModel(parsed), validateAssets(parsed, assets)]);
  const result = inspectSavedSemanticScene(model, scene);
  if (!result.valid) throw new BundleError('SEMANTIC_DRIFT', 'The scene changes semantic labels, identities, or connections. Reconcile it with the model before exporting.', result.diagnostics);
  return { scene: await hydrateScene(scene), model };
}

/** Official Excalidraw serialization. Does not include the canonical model or
 * inspector assets; the portable bundle is required to reopen those together. */
export async function exportSceneBlob(input) {
  const { scene } = await prepareSceneExport(input);
  const { serializeAsJSON } = await import('@excalidraw/excalidraw');
  return new Blob([serializeAsJSON(scene.elements, scene.appState, scene.files, 'local')], { type: 'application/json' });
}

/** Official SVG/PNG exporters. Embedding is disabled unless explicitly true.
 * Basic image exports strip semantic metadata and all native navigation links.
 * @returns {Promise<Blob>}
 */
export async function exportImageBlob(input, { format = 'svg', embedScene = false } = {}) {
  if (!['svg', 'png'].includes(format)) throw new BundleError('INVALID_EXPORT', 'Choose SVG or PNG output.');
  const { scene, model } = await prepareSceneExport(input);
  const data = imageExportData(scene, { embedScene, view: model });
  const { exportToSvg, exportToBlob } = await import('@excalidraw/excalidraw');
  if (format === 'png') return exportToBlob({ ...data, files: scene.files, mimeType: 'image/png', maxWidthOrHeight: 4096 });
  const { svgExportFiles } = await import('@locus-forge/locus-draw/scene/browser');
  const files = svgExportFiles(scene.files);
  if (embedScene) {
    // The official exporter serializes the same file objects into SVG metadata.
    // Symbol aliases are renderer-only; embedded JSON keeps the editable file ID.
    for (const [id, file] of Object.entries(files)) {
      if (file.id !== id) file.toJSON = () => scene.files[id];
    }
  }
  const svg = await exportToSvg({ ...data, files, renderEmbeddables: false });
  // Defense in depth if an upstream version unexpectedly emits navigation.
  if (svg.querySelector('a,script,foreignObject,iframe')) throw new BundleError('UNSAFE_EXPORT', 'The exported SVG contains active content.');
  return new Blob([svg.outerHTML], { type: 'image/svg+xml' });
}
