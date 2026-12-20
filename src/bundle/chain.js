import { CHAIN_BUNDLE_FORMAT, isChainBundleVersion, versionsForDocument } from '../contract/documentVersions.js';
import { isDrawSceneProfile } from '../contract/presentationProfile.js';
import { validateBundleProvenanceAgainstChain, validateBundleProvenanceShape } from '../contract/provenance.js';
import { admitCueModel } from '../adapter/edgeCues.js';
import { inspectSavedSemanticScene, normalizeSavedAuthoredText } from '../adapter/semanticAdmission.js';
import { projectView } from '../adapter/chain.js';
import { parseAndValidateChain } from '../chain/index.js';
import { parseAndValidate } from '../contract/index.js';
import { readingCanvasEntries, readingLimits } from '../contract/readingMaterials.js';
import { loadSketch, sketchSettings } from './sketch.js';
import { validateAssets } from './assets.js';
import { sanitizeChainScene } from './scene.js';
import {
  BUNDLE_LIMITS,
  BundleError,
  canonicalJson,
  checkSerializedSize,
  copyJson,
  decodeBase64,
  encodeBase64,
  exactKeys,
  freezeJson,
  jsonHash,
  readBundleInput,
  record,
  rejectDuplicateJsonKeys,
  requireBundle,
  sha256,
} from './safety.js';

export { CHAIN_BUNDLE_FORMAT, CHAIN_BUNDLE_VERSION } from '../contract/documentVersions.js';

function validatedModel(input) {
  try { return parseAndValidate(input); }
  catch (error) { throw new BundleError('INVALID_MODEL', 'The chain file semantic model is invalid.', error.diagnostics ?? []); }
}

function validatedChain(input, model) {
  try { return parseAndValidateChain(input, model); }
  catch (error) { throw new BundleError('INVALID_CHAIN', 'The chain file view chain is invalid for its model.', error.diagnostics ?? []); }
}

function descriptor(path, sha256Value) {
  return { path, sha256: sha256Value };
}

function assetDescriptor(key, asset) {
  return { key, path: asset.path, mimeType: asset.mimeType, byteLength: asset.bytes.length,
    width: asset.width, height: asset.height, sha256: asset.sha256 };
}

function scenePath(viewId) {
  return `scenes/${viewId}.excalidraw`;
}

function inputScenes(scenes, viewIds) {
  const entries = scenes instanceof Map ? [...scenes] : Object.entries(record(scenes, 'Scenes'));
  const supplied = new Map(entries);
  requireBundle(supplied.size === entries.length && supplied.size === viewIds.length
    && viewIds.every(id => supplied.has(id)) && [...supplied.keys()].every(id => viewIds.includes(id)),
  'SCENE_SET_MISMATCH', 'The chain file must contain exactly one scene keyed by every declared view ID.');
  return supplied;
}

function enforceScene(model, scene, viewId, baselineScene, sourceDescription) {
  const result = inspectSavedSemanticScene(model, scene, { baselineScene, sourceDescription,includeGeometry:true });
  requireBundle(result && Array.isArray(result.diagnostics), 'INVALID_SCENE', `Scene ${viewId} semantic admission did not return a valid result.`);
  if (!result.valid) throw new BundleError('SEMANTIC_DRIFT', `Scene ${viewId} changes canonical semantics or mappings.`, result.diagnostics);
  return result;
}

function canvasPath(id, format) {
  return `canvases/${id}.${format === 'locus-map' ? 'locus-map.json' : 'excalidraw'}`;
}

function normalizedDrawing(drawing) {
  const normalized = copyJson({ ...record(drawing, 'Drawing'), appState: sketchSettings(drawing.appState ?? {}) });
  return loadSketch(checkSerializedSize(canonicalJson(normalized)));
}

function refuseNested(input) {
  record(input, 'Embedded canvas');
  requireBundle(!readingCanvasEntries(input.model).length && !Object.hasOwn(input, 'canvases')
    && !Object.hasOwn(input.manifest ?? {}, 'canvases'), 'NESTED_CANVAS_UNSUPPORTED',
  'An embedded canvas cannot contain canvas attachments.');
}

async function packCanvases(model, input = {}, baselines) {
  const entries = readingCanvasEntries(model);
  const supplied = input instanceof Map ? input : new Map(Object.entries(record(input, 'Canvases')));
  requireBundle(supplied.size === entries.length && entries.every(e => supplied.has(e.canvasId)),
    'CANVAS_SET_MISMATCH', 'Canvas payloads must match the reading files.');
  return Promise.all(entries.map(async ({ canvasId: id, format }) => {
    const value = supplied.get(id);
    let payload;
    if (format === 'excalidraw') {
      payload = normalizedDrawing(value?.drawing ?? value);
    } else {
      const baseline = baselines instanceof Map ? baselines.get(id) : baselines?.[id];
      const raw = value?.bundle ?? value?.loaded?.bundle ?? (value?.manifest ? value : undefined);
      const parts = raw === undefined ? value : await loadChainBundle(
        typeof raw === 'string' ? raw : canonicalJson(copyJson(raw)), { nested: true });
      // A loaded bundle carries decoded asset bytes and cold-admitted scenes.
      if (raw === undefined) refuseNested(parts);
      const { model, chain, scenes, assets, provenance } = parts;
      payload = await createChainBundle({
        model, chain, scenes, assets,
        ...(provenance !== undefined ? { provenance } : {}),
      }, {
        nested: true, baselineScenes: baseline?.scenes ?? baseline,
      });
    }
    return { id, payload, descriptor: { id, format, path: canvasPath(id, format), sha256: await jsonHash(payload) } };
  }));
}

/** Recompute persisted page facts from admitted model and scenes, using live baselines when available. */
export async function deriveSavedChain(model, chain, scenes, baselines, { normalizeText = false } = {}) {
  // A loaded bundle's geometry catalog is a cold-admission cache, not an
  // authority over the next admitted live scene. Re-derive it only after the
  // scene passes the model/template checks below.
  const admissionChain = structuredClone(chain);
  for (const view of admissionChain.views) if (view.page && Object.hasOwn(view.page, 'geometry')) {
    const { geometry: _geometry, ...page } = view.page;
    view.page = page;
  }
  for (const view of chain.views) {
    const projected = await admitCueModel(projectView(model, admissionChain, view.id));
    enforceScene(projected, scenes[view.id], view.id, baselines?.[view.id], model.description);
    if (normalizeText) normalizeSavedAuthoredText(projected, scenes[view.id], { sourceDescription: model.description });
  }
  const enriched = structuredClone(chain);
  for (const view of enriched.views) {
    if (!view.page) continue;
    if (Object.hasOwn(view.page, 'geometry')) {
      const { geometry: _geometry, ...page } = view.page;
      view.page = page;
    }
    const projected = await admitCueModel(projectView(model, enriched, view.id));
    const inspected = enforceScene(projected, scenes[view.id], view.id, baselines?.[view.id], model.description);
    const offsets = new Map(Object.entries(inspected.saveGeometry?.noteGroupOffsets ?? {}));
    if (offsets.size) view.page = { ...view.page, notes: (view.page.notes ?? []).map(note => {
      if (!offsets.has(note.id)) return note;
      const { groupOffset: _groupOffset, ...plain } = note, offset = offsets.get(note.id);
      return offset ? { ...plain, groupOffset: offset } : plain;
    }) };
    // The admitted live scene may establish a first whole-group note offset.
    // Re-admit that enriched model/scene pair without the live baseline before
    // publishing it, exactly as a later cold load will.
    const enrichedProjection = await admitCueModel(projectView(model, enriched, view.id));
    const verified = enforceScene(enrichedProjection, scenes[view.id], view.id, undefined, model.description);
    const geometry = verified.saveGeometry?.protectedGroups ? {version:1,parts:verified.saveGeometry.protectedGroups} : null;
    if (!geometry) continue;
    view.page = { ...view.page, geometry };
  }
  return validatedChain(enriched, model);
}

/** Build a detached, frozen chain file. An editor may provide its
 * admitted scenes as a non-persisted live-drift baseline. */
export async function createChainBundle(input, options = {}) {
  if (options.nested) refuseNested(input);
  const { model: modelInput, chain: chainInput, scenes: sceneInput, assets = {}, canvases, baselineCanvases,
    baselineScenes: baselineInput = options.baselineScenes, provenance: provenanceInput } = input;
  // Detach every caller-owned input before the first asynchronous hash. The
  // editor may keep changing its live scene map while this save is in flight.
  const parsedModel = validatedModel(modelInput);
  const chain = validatedChain(chainInput, parsedModel);
  const provenance = provenanceInput === undefined ? undefined : copyJson(provenanceInput);
  if (provenance !== undefined) validateBundleProvenanceAgainstChain(provenance, chain);
  const viewIds = chain.views.map(view => view.id);
  const suppliedScenes = inputScenes(sceneInput, viewIds);
  const scenes = {};
  for (const view of chain.views) scenes[view.id] = sanitizeChainScene(suppliedScenes.get(view.id), view);
  const suppliedBaselines = baselineInput === undefined ? null : inputScenes(baselineInput, viewIds);
  const baselines = suppliedBaselines ? Object.fromEntries(chain.views.map(view => [view.id, sanitizeChainScene(suppliedBaselines.get(view.id), view)])) : null;
  // validateAssets copies every byte before its first await. Start both async
  // admissions only after the JSON snapshots above are complete.
  const modelPromise = admitCueModel(parsedModel);
  const assetsPromise = validateAssets(parsedModel, assets);
  const [model, checkedAssets, canvasRows] = await Promise.all([modelPromise, assetsPromise, packCanvases(parsedModel, canvases, baselineCanvases)]);
  const persistedChain = await deriveSavedChain(model, chain, scenes, baselines, { normalizeText: true });
  const sceneManifest = [];
  for (const view of chain.views) sceneManifest.push({ viewId: view.id, ...descriptor(scenePath(view.id), await jsonHash(scenes[view.id])) });
  const bundle = {
    manifest: {
      format: CHAIN_BUNDLE_FORMAT,
      ...versionsForDocument(model, chain),
      model: descriptor('model.json', await jsonHash(model)),
      chain: descriptor('chain.json', await jsonHash(persistedChain)),
      scenes: sceneManifest,
      ...(canvasRows.length && { canvases: canvasRows.map(row => row.descriptor) }),
      ...(provenance !== undefined && { provenance }),
      assets: [...checkedAssets].map(([key, asset]) => assetDescriptor(key, asset)),
    },
    model,
    chain: persistedChain,
    ...(canvasRows.length && { canvases: Object.fromEntries(canvasRows.map(row => [row.id, row.payload])) }),
    scenes,
    assets: [...checkedAssets].map(([key, asset]) => ({ key, base64: encodeBase64(asset.bytes) })),
  };
  const checked = copyJson(bundle);
  rejectDuplicateJsonKeys(checkSerializedSize(canonicalJson(checked)));
  return freezeJson(checked);
}

export async function saveChainBundle(input) {
  return canonicalJson(await createChainBundle(input));
}

function versionRefusal(format, version) {
  const detectedFormat = typeof format === 'string' ? `“${format}”` : String(format);
  const detectedVersion = String(version);
  return new BundleError('UNSUPPORTED_VERSION', `This file is format ${detectedFormat} version ${detectedVersion}. Locus Map opens bundle version 3 and 4 chain files only.`);
}

function validateEnvelope(bundle) {
  record(bundle, 'Chain file');
  record(bundle.manifest, 'Manifest');
  const { format, version } = bundle.manifest;
  if (format !== CHAIN_BUNDLE_FORMAT || !isChainBundleVersion(version)) throw versionRefusal(format, version);
  const entries = readingCanvasEntries(bundle.model);
  requireBundle(entries.length <= readingLimits.canvases, 'LIMIT_EXCEEDED', 'The document declares too many canvas attachments.');
  const extra = entries.length ? ['canvases'] : [];
  const manifestExtra = [...extra, ...(Object.hasOwn(bundle.manifest, 'provenance') ? ['provenance'] : [])];
  exactKeys(bundle, [...extra, 'manifest', 'model', 'chain', 'scenes', 'assets'], 'Chain file');
  exactKeys(bundle.manifest, [...manifestExtra, 'format', 'version', 'semanticMappingVersion', 'model', 'chain', 'scenes', 'assets'], 'Manifest');
  if (Object.hasOwn(bundle.manifest, 'provenance')) validateBundleProvenanceShape(bundle.manifest.provenance);
  if (entries.length) {
    const payloads = record(bundle.canvases, 'Canvas payloads');
    requireBundle(Object.keys(payloads).length === entries.length && Array.isArray(bundle.manifest.canvases)
      && bundle.manifest.canvases.length === entries.length, 'CANVAS_SET_MISMATCH', 'Canvas entries must match the model.');
    for (const [index, { canvasId, format }] of entries.entries()) {
      const row = bundle.manifest.canvases[index];
      exactKeys(row, ['id', 'format', 'path', 'sha256'], 'Manifest canvas');
      requireBundle(Object.hasOwn(payloads, canvasId) && row.id === canvasId && row.format === format
        && row.path === canvasPath(canvasId, format) && typeof row.sha256 === 'string' && /^sha256:[a-f0-9]{64}$/.test(row.sha256),
      'INVALID_MANIFEST', 'Canvas identity, format, path or digest is invalid.');
    }
  }
  requireBundle(Number.isSafeInteger(bundle.manifest.semanticMappingVersion) && bundle.manifest.semanticMappingVersion >= 1,
    'INVALID_MANIFEST', 'Manifest semanticMappingVersion must be a positive integer.');
  for (const [key, path] of [['model', 'model.json'], ['chain', 'chain.json']]) {
    exactKeys(bundle.manifest[key], ['path', 'sha256'], `Manifest ${key}`);
    requireBundle(bundle.manifest[key].path === path && typeof bundle.manifest[key].sha256 === 'string'
      && /^sha256:[a-f0-9]{64}$/.test(bundle.manifest[key].sha256),
    'INVALID_MANIFEST', `Manifest ${key} path or digest is invalid.`);
  }
  requireBundle(Array.isArray(bundle.manifest.scenes) && bundle.manifest.scenes.length >= 1 && bundle.manifest.scenes.length <= 32,
    'INVALID_MANIFEST', 'The manifest must describe one to 32 view scenes.');
  const sceneIds = new Set();
  for (const entry of bundle.manifest.scenes) {
    exactKeys(entry, ['viewId', 'path', 'sha256'], 'Manifest scene');
    requireBundle(typeof entry.viewId === 'string' && !sceneIds.has(entry.viewId)
      && entry.path === scenePath(entry.viewId) && typeof entry.sha256 === 'string'
      && /^sha256:[a-f0-9]{64}$/.test(entry.sha256),
    'INVALID_MANIFEST', 'Manifest scene identity, path, or digest is invalid.');
    sceneIds.add(entry.viewId);
  }
  record(bundle.scenes, 'Scenes');
  requireBundle(Object.keys(bundle.scenes).length === sceneIds.size && [...sceneIds].every(id => Object.hasOwn(bundle.scenes, id)),
    'SCENE_SET_MISMATCH', 'Manifest and payload scene entries do not match.');
  requireBundle(Array.isArray(bundle.manifest.assets) && Array.isArray(bundle.assets)
    && bundle.manifest.assets.length <= BUNDLE_LIMITS.assets && bundle.assets.length === bundle.manifest.assets.length,
  'ASSET_SET_MISMATCH', 'Manifest and payload asset entries do not match.');
  const assetIds = new Set();
  for (const entry of bundle.manifest.assets) {
    exactKeys(entry, ['key', 'path', 'mimeType', 'byteLength', 'width', 'height', 'sha256'], 'Manifest asset');
    requireBundle(typeof entry.key === 'string' && !assetIds.has(entry.key) && typeof entry.sha256 === 'string'
      && /^sha256:[a-f0-9]{64}$/.test(entry.sha256), 'INVALID_MANIFEST', 'Manifest asset identity or digest is invalid.');
    assetIds.add(entry.key);
  }
  const payloadIds = new Set();
  for (const entry of bundle.assets) {
    exactKeys(entry, ['key', 'base64'], 'Asset payload');
    requireBundle(typeof entry.key === 'string' && assetIds.has(entry.key) && !payloadIds.has(entry.key),
      'ASSET_SET_MISMATCH', 'Asset payload identity does not match the manifest.');
    payloadIds.add(entry.key);
  }
}

async function verifyManifest(bundle) {
  requireBundle(await jsonHash(bundle.model) === bundle.manifest.model.sha256
    && await jsonHash(bundle.chain) === bundle.manifest.chain.sha256,
  'INTEGRITY_MISMATCH', 'Model or chain bytes do not match the manifest.');
  for (const entry of bundle.manifest.scenes) {
    requireBundle(await jsonHash(bundle.scenes[entry.viewId]) === entry.sha256,
      'INTEGRITY_MISMATCH', `Scene ${entry.viewId} bytes do not match the manifest.`);
  }
  for (const row of bundle.manifest.canvases ?? []) {
    requireBundle(await jsonHash(bundle.canvases[row.id]) === row.sha256, 'INTEGRITY_MISMATCH',
      `Canvas ${row.id} bytes do not match the manifest.`);
  }
  const bytes = new Map();
  let total = 0;
  for (const entry of bundle.assets) {
    const decoded = decodeBase64(entry.base64);
    total += decoded.length;
    requireBundle(total <= BUNDLE_LIMITS.totalAssetBytes, 'LIMIT_EXCEEDED', 'Total decoded asset bytes exceed the bundle limit.');
    const expected = bundle.manifest.assets.find(asset => asset.key === entry.key);
    requireBundle(decoded.length === expected.byteLength && await sha256(decoded) === expected.sha256,
      'INTEGRITY_MISMATCH', `Asset ${entry.key} bytes do not match the manifest.`);
    bytes.set(entry.key, decoded);
  }
  return bytes;
}

function unsupportedMapping(version, { nested = false, canvasId, rebuildAvailable = true } = {}) {
  if (nested) {
    const error = new BundleError('UNSUPPORTED_MAPPING_VERSION', `Embedded canvas "${canvasId}" uses semantic-mapping version ${String(version)} and cannot be rebuilt through the parent document.`);
    return Object.assign(error, { rebuildAvailable: false, nestedCanvas: true, detectedMappingVersion: version });
  }
  const message = rebuildAvailable
    ? `This chain file uses semantic-mapping version ${String(version)}. Rebuild from model with the current mapping rules to open it; manual layout edits will be lost.`
    : `This Draw Scene file uses semantic-mapping version ${String(version)} and must be rebuilt from its authoring .mjs source.`;
  const error = new BundleError('UNSUPPORTED_MAPPING_VERSION', message);
  error.rebuildAvailable = rebuildAvailable;
  error.detectedMappingVersion = version;
  return error;
}

async function loadChainBundleInternal(input, rebuildOnly, { nested = false } = {}) {
  const source = await readBundleInput(input);
  let parsed;
  try { parsed = JSON.parse(source); }
  catch { throw new BundleError('INVALID_JSON', 'Chain file JSON is malformed.'); }
  rejectDuplicateJsonKeys(source);
  const bundle = copyJson(parsed);
  if (nested) refuseNested(bundle);
  validateEnvelope(bundle);
  checkSerializedSize(canonicalJson(bundle));
  const supplied = await verifyManifest(bundle);
  const model = await admitCueModel(validatedModel(bundle.model));
  requireBundle(canonicalJson(model) === canonicalJson(bundle.model), 'NONCANONICAL_MODEL', 'The persisted semantic model is not canonical.');
  const chain = validatedChain(bundle.chain, model);
  requireBundle(canonicalJson(chain) === canonicalJson(bundle.chain), 'NONCANONICAL_CHAIN', 'The persisted view chain is not canonical.');
  if (Object.hasOwn(bundle.manifest, 'provenance')) validateBundleProvenanceAgainstChain(bundle.manifest.provenance, chain);
  const viewIds = chain.views.map(view => view.id);
  requireBundle(bundle.manifest.scenes.length === viewIds.length
    && viewIds.every((id, index) => bundle.manifest.scenes[index].viewId === id)
    && Object.keys(bundle.scenes).length === viewIds.length && viewIds.every(id => Object.hasOwn(bundle.scenes, id)),
  'SCENE_SET_MISMATCH', 'Scene manifest order and keys must match the declared chain views.');
  for (const view of chain.views) {
    const wire = record(bundle.scenes[view.id], 'Scene');
    requireBundle(Object.keys(record(wire.files, 'Scene files')).length === 0, 'UNSUPPORTED_SCENE_ASSETS', 'Saved scenes must omit all image payloads.');
  }
  const assets = await validateAssets(model, supplied);
  for (const expected of bundle.manifest.assets) {
    const asset = assets.get(expected.key);
    requireBundle(Boolean(asset) && canonicalJson(assetDescriptor(expected.key, asset)) === canonicalJson(expected),
      'INTEGRITY_MISMATCH', 'Asset metadata or bytes do not match the manifest.');
  }
  const canvases = new Map();
  for (const { id, format } of bundle.manifest.canvases ?? []) {
    const payload = bundle.canvases[id];
    if (format === 'locus-map') {
      try {
        const loaded = await loadChainBundle(canonicalJson(payload), { nested: true });
        canvases.set(id, { id, format, loaded });
      } catch (error) {
        if (error.code === 'UNSUPPORTED_MAPPING_VERSION') throw unsupportedMapping(error.detectedMappingVersion, { nested: true, canvasId: id });
        throw error;
      }
    } else {
      const drawing = normalizedDrawing(payload);
      requireBundle(canonicalJson(payload) === canonicalJson(drawing), 'NONCANONICAL_CANVAS', 'Drawing contains transient settings.');
      canvases.set(id, { id, format, drawing: freezeJson(drawing) });
    }
  }
  const mappingVersion = bundle.manifest.semanticMappingVersion;
  const required = versionsForDocument(model, chain);
  requireBundle(bundle.manifest.version === required.version, 'UNSUPPORTED_VERSION', 'The bundle version must match the model and view features.');
  if (mappingVersion !== required.semanticMappingVersion) {
    requireBundle(mappingVersion > 2, 'INVALID_MANIFEST', 'The semantic mapping must match the bundle features.');
    const hasDrawScene = isDrawSceneProfile(model.presentationProfile) || chain.views.some(view => isDrawSceneProfile(view.presentationProfile));
    if (!rebuildOnly) throw unsupportedMapping(mappingVersion, { rebuildAvailable: !hasDrawScene });
    if (hasDrawScene) throw unsupportedMapping(mappingVersion, { rebuildAvailable: false });
    freezeJson(bundle);
    return {
      bundle, model, chain, assets, canvases, semanticMappingVersion: mappingVersion,
      ...(Object.hasOwn(bundle.manifest, 'provenance') ? { provenance: bundle.manifest.provenance } : {}),
    };
  }
  if (rebuildOnly) throw new BundleError('REBUILD_NOT_REQUIRED', 'This chain file already uses the supported semantic-mapping version.');
  const scenes = {};
  for (const view of chain.views) {
    const scene = sanitizeChainScene(bundle.scenes[view.id], view);
    requireBundle(canonicalJson(scene) === canonicalJson(bundle.scenes[view.id]), 'NONCANONICAL_SCENE', `Scene ${view.id} contains unsupported or transient data.`);
    const projected = await admitCueModel(projectView(model, chain, view.id));
    enforceScene(projected, scene, view.id, undefined, model.description);
    scenes[view.id] = freezeJson(scene);
  }
  freezeJson(bundle);
  return {
    bundle, model, chain, scenes: freezeJson(scenes), assets, canvases, semanticMappingVersion: mappingVersion,
    ...(Object.hasOwn(bundle.manifest, 'provenance') ? { provenance: bundle.manifest.provenance } : {}),
  };
}

/** Full chain admission; nothing installable is returned on failure. */
export async function loadChainBundle(input, options) {
  return loadChainBundleInternal(input, false, options);
}

/** Admit only the model/chain/assets of an unsupported mapping for explicit rebuild. */
export async function loadChainBundleForRebuild(input) {
  return loadChainBundleInternal(input, true);
}
