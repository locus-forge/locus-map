import { mappingVersionForView } from '../contract/documentVersions.js';
import { parseAndValidate } from '../contract/index.js';
import { inspectSavedSemanticScene, normalizeSavedAuthoredText } from '../adapter/semanticAdmission.js';
import { admitCueModel } from '../adapter/edgeCues.js';
import { validateAssets } from './assets.js';
import { sanitizeScene } from './scene.js';
import { BUNDLE_LIMITS, BundleError, canonicalJson, checkSerializedSize, copyJson, decodeBase64, encodeBase64, exactKeys, freezeJson, jsonHash, readBundleInput, rejectDuplicateJsonKeys, requireBundle } from './safety.js';

export { BUNDLE_LIMITS, BundleError } from './safety.js';
export { sanitizeScene, sanitizeAppState } from './scene.js';
export { inspectImage } from './assets.js';
export {
  CHAIN_BUNDLE_FORMAT,
  CHAIN_BUNDLE_VERSION,
  createChainBundle,
  saveChainBundle,
  loadChainBundle,
  loadChainBundleForRebuild,
} from './chain.js';

function validatedModel(input) {
  let model;
  try { model = parseAndValidate(input); }
  catch (error) { throw new BundleError('INVALID_MODEL', 'The bundle semantic model is invalid.', error.diagnostics ?? []); }
  requireBundle(mappingVersionForView(model) === 1, 'UNSUPPORTED_VERSION', 'This model requires a version 4 chain file.');
  return model;
}

function enforceCoherence(model, scene) {
  const result = inspectSavedSemanticScene(model, scene);
  requireBundle(result && Array.isArray(result.diagnostics), 'INVALID_SCENE', 'Scene coherence validation did not return a valid result.');
  if (!result.valid) throw new BundleError('SEMANTIC_DRIFT', 'The scene changes semantic labels, identities, or connections. Reconcile it with the model before saving.', result.diagnostics);
}

function assetDescriptor(key, asset) {
  return { key, path: asset.path, mimeType: asset.mimeType, byteLength: asset.bytes.length,
    width: asset.width, height: asset.height, sha256: asset.sha256 };
}

// Bundle-v1 core functions below, together with browser.js legacy helpers, are library-only until the Pi workflow migrates off them.
/** @returns {Promise<object>} Detached, frozen, hash-verified v1 envelope. */
export async function createBundle({ model: modelInput, scene: sceneInput, assets = {} }) {
  const parsed = validatedModel(modelInput);
  const scene = sanitizeScene(sceneInput);
  // Both owners snapshot caller input before the first await. Admission and
  // asset hashing are pure; no install/export effect happens before coherence.
  const [model, checkedAssets] = await Promise.all([admitCueModel(parsed), validateAssets(parsed, assets)]);
  enforceCoherence(model, scene);
  normalizeSavedAuthoredText(model, scene);
  const bundle = {
    manifest: {
      format: 'locus-map', version: 1,
      model: { path: 'model.json', sha256: await jsonHash(model) },
      scene: { path: 'scene.excalidraw', sha256: await jsonHash(scene) },
      assets: [...checkedAssets].map(([key, asset]) => assetDescriptor(key, asset)),
    },
    model, scene,
    assets: [...checkedAssets].map(([key, asset]) => ({ key, base64: encodeBase64(asset.bytes) })),
  };
  checkSerializedSize(canonicalJson(bundle));
  return freezeJson(bundle);
}

/** @returns {Promise<string>} Deterministic UTF-8 JSON contents for .locus-map.json. */
export async function saveBundle(input) {
  return canonicalJson(await createBundle(input));
}

function validateEnvelope(bundle) {
  exactKeys(bundle, ['manifest', 'model', 'scene', 'assets'], 'Bundle');
  const manifest = bundle.manifest;
  exactKeys(manifest, ['format', 'version', 'model', 'scene', 'assets'], 'Manifest');
  requireBundle(manifest.format === 'locus-map' && manifest.version === 1, 'UNSUPPORTED_VERSION', 'Only Locus Map bundle format version 1 is supported.');
  for (const [key, path] of [['model', 'model.json'], ['scene', 'scene.excalidraw']]) {
    exactKeys(manifest[key], ['path', 'sha256'], `Manifest ${key}`);
    requireBundle(manifest[key].path === path && typeof manifest[key].sha256 === 'string'
      && /^sha256:[a-f0-9]{64}$/.test(manifest[key].sha256),
      'INVALID_MANIFEST', `Manifest ${key} path or digest is invalid.`);
  }
  requireBundle(Array.isArray(manifest.assets) && Array.isArray(bundle.assets)
    && manifest.assets.length <= BUNDLE_LIMITS.assets && bundle.assets.length === manifest.assets.length,
    'ASSET_SET_MISMATCH', 'Manifest and payload asset entries do not match.');
  const descriptorIds = new Set();
  for (const entry of manifest.assets) {
    exactKeys(entry, ['key', 'path', 'mimeType', 'byteLength', 'width', 'height', 'sha256'], 'Manifest asset');
    requireBundle(typeof entry.key === 'string' && !descriptorIds.has(entry.key), 'DUPLICATE_ASSET', 'Manifest asset keys must be unique.');
    descriptorIds.add(entry.key);
  }
  const payloadIds = new Set();
  for (const entry of bundle.assets) {
    exactKeys(entry, ['key', 'base64'], 'Asset payload');
    requireBundle(typeof entry.key === 'string' && !payloadIds.has(entry.key), 'DUPLICATE_ASSET', 'Asset payload keys must be unique.');
    requireBundle(descriptorIds.has(entry.key), 'ASSET_SET_MISMATCH', 'Asset payload is missing from its manifest.');
    payloadIds.add(entry.key);
  }
}

/** Validate the entire detached package before returning anything installable.
 * @returns {Promise<{bundle:object, model:object, scene:object, assets:Map<string,{bytes:Uint8Array,path:string,mimeType:string,width:number,height:number,sha256:string}>}>}
 */
export async function loadBundle(input) {
  const source = await readBundleInput(input);
  let parsed;
  try { parsed = JSON.parse(source); }
  catch { throw new BundleError('INVALID_JSON', 'Bundle JSON is malformed.'); }
  rejectDuplicateJsonKeys(source);
  const bundle = copyJson(parsed);
  validateEnvelope(bundle);
  requireBundle(await jsonHash(bundle.model) === bundle.manifest.model.sha256
    && await jsonHash(bundle.scene) === bundle.manifest.scene.sha256,
    'INTEGRITY_MISMATCH', 'Model or scene bytes do not match the bundle manifest.');
  const model = await admitCueModel(validatedModel(bundle.model));
  requireBundle(canonicalJson(model) === canonicalJson(bundle.model), 'NONCANONICAL_MODEL', 'The persisted semantic model is not canonical.');
  const scene = sanitizeScene(bundle.scene);
  requireBundle(canonicalJson(scene) === canonicalJson(bundle.scene), 'NONCANONICAL_SCENE', 'The persisted scene contains unsupported or transient data.');
  enforceCoherence(model, scene);
  const supplied = new Map();
  let total = 0;
  for (const entry of bundle.assets) {
    const bytes = decodeBase64(entry.base64);
    total += bytes.length;
    requireBundle(total <= BUNDLE_LIMITS.totalAssetBytes, 'LIMIT_EXCEEDED', 'Total decoded asset bytes exceed the bundle limit.');
    supplied.set(entry.key, bytes);
  }
  const assets = await validateAssets(model, supplied);
  for (const expected of bundle.manifest.assets) {
    const asset = assets.get(expected.key);
    requireBundle(Boolean(asset) && canonicalJson(assetDescriptor(expected.key, asset)) === canonicalJson(expected),
      'INTEGRITY_MISMATCH', 'Asset metadata or bytes do not match the bundle manifest.');
  }
  freezeJson(bundle);
  return { bundle, model, scene: freezeJson(scene), assets };
}
