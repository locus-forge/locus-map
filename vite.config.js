import { defineConfig } from 'vite';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { readFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { prepareAssets } from './scripts/prepare-assets.mjs';
import { prepareViteCache } from './scripts/vite-cache.mjs';
import { BROWSER_DEPENDENCIES } from './scripts/vite-browser-dependencies.mjs';

const pkgVersion = (() => {
  try {
    const parsed = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
    return typeof parsed?.version === 'string' ? parsed.version : '';
  } catch {
    return '';
  }
})();

// Both the UI server and programmatic official-browser builds need the same
// local runtime assets. No runtime fetch goes to a CDN or the source checkout.
// Assets go to the resolved publicDir: the checkout's ignored public/ by default,
// or the temporary directory a map build passes so that it writes nothing into the checkout.
export default defineConfig(({ command, isPreview }) => {
  const config = {
    define: { __LOCUS_MAP_VERSION__: JSON.stringify(pkgVersion) },
    resolve: { dedupe: ['react', 'react-dom', '@excalidraw/excalidraw'] },
    plugins: [{
      name: 'locus-map-local-assets',
      async configResolved(value) { if (value.publicDir) await prepareAssets(value.publicDir); },
      async generateBundle() {
        const source = await readFile(new URL('./src/viewer/sketchLibraryDefaults.json', import.meta.url));
        this.emitFile({ type: 'asset', fileName: 'locus-map.excalidrawlib', source });
      },
    }],
  };
  if (command === 'serve' && !isPreview) {
    // Finish runtime imports before listen resolves, including short-lived builds.
    // tests/vite-browser-dependencies.test.mjs checks this list against browser imports.
    config.optimizeDeps = { noDiscovery: true, include: BROWSER_DEPENDENCIES };
    // Concurrent servers can invalidate and replace each other's optimized deps in a shared cache.
    const cacheName = `server-${randomUUID()}`;
    config.cacheDir = `node_modules/.vite/${cacheName}`;
    let ownedCache;
    config.plugins.push({
      name: 'locus-map-owned-vite-cache',
      async configResolved(value) {
        // A caller-supplied cacheDir (a map build's temporary directory) is already isolated and removed by its owner.
        if (resolve(value.cacheDir) !== resolve(value.root, config.cacheDir)) return;
        ownedCache = await prepareViteCache({ root: resolve(value.root, 'node_modules/.vite'), name: cacheName });
      },
      async closeBundle() {
        if (ownedCache) await rm(ownedCache, { recursive: true, force: true });
      },
    });
  }
  return config;
});
