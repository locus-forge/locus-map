import { hydrateScene } from './catalogFiles.js';
import { inspectImage } from './assets.js';
import { loadChainBundle, saveChainBundle } from './chain.js';
import { BUNDLE_LIMITS, BundleError } from './safety.js';

/** Validate/decode every local asset before exposing any object URL to the UI.
 * @returns {Promise<{urls:Map<string,string>,dispose:()=>void}>}
 */
export async function createAssetUrls(assets) {
  if (!(assets instanceof Map) || assets.size > BUNDLE_LIMITS.assets) throw new BundleError('INVALID_ASSET', 'Expected a validated asset map.');
  const urls = new Map();
  let total = 0;
  let totalPixels = 0;
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const url of urls.values()) URL.revokeObjectURL(url);
    urls.clear();
  };
  try {
    for (const [key, asset] of assets) {
      const dimensions = inspectImage(asset.bytes, asset.mimeType);
      total += asset.bytes.length;
      totalPixels += dimensions.width * dimensions.height;
      if (total > BUNDLE_LIMITS.totalAssetBytes || totalPixels > BUNDLE_LIMITS.totalImagePixels) throw new BundleError('LIMIT_EXCEEDED', 'Asset URL memory limit exceeded.');
      const url = URL.createObjectURL(new Blob([asset.bytes], { type: asset.mimeType }));
      urls.set(key, url);
      const image = new Image();
      try {
        image.src = url;
        await image.decode();
        if (image.naturalWidth !== dimensions.width || image.naturalHeight !== dimensions.height) {
          throw new BundleError('INVALID_ASSET', 'Decoded image dimensions do not match the asset header.');
        }
      } finally {
        image.removeAttribute('src');
      }
    }
    return { urls, dispose };
  } catch (error) {
    dispose();
    if (error instanceof BundleError) throw error;
    throw new BundleError('INVALID_ASSET', 'A bundled image cannot be decoded safely.');
  }
}

/** Stage a complete chain file and every local asset URL before installation. */
export async function prepareChainBundle(input) {
  const loaded = await loadChainBundle(input);
  const scenes = Object.fromEntries(await Promise.all(Object.entries(loaded.scenes).map(async ([id, scene]) => [id, await hydrateScene(scene)])));
  const lease = await createAssetUrls(loaded.assets);
  return { ...loaded, scenes, assetUrls: lease.urls, dispose: lease.dispose };
}

/** No download side effect; the caller chooses filename/destination. */
export async function exportChainBundleBlob(input) {
  return new Blob([await saveChainBundle(input)], { type: 'application/json' });
}
