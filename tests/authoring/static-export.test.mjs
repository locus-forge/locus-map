import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { rollup } from 'rollup';
import { selectDeliveryScene, staticExportGeometry } from '../../src/authoring/staticExport.js';

const client = fileURLToPath(new URL('../../src/authoring/browserBuildClient.js', import.meta.url));

async function closeAfter(build) {
  try { return await build.generate({ format: 'es' }); }
  finally { await build.close(); }
}

test('production delivery scene selection exports P only for static delivery', () => {
  const source = { elements: [{ id: 'source' }] };
  const delivered = { elements: [{ id: 'export' }] };
  assert.equal(selectDeliveryScene(source, delivered, false), source);
  assert.equal(selectDeliveryScene(source, delivered, true), delivered);
  assert.throws(() => selectDeliveryScene(source, null, true), { code: 'STATIC_EXPORT_SCENE' });
});

test('static export geometry includes rotation and accepts official common bounds', () => {
  const rotated = staticExportGeometry([
    { type: 'rectangle', x: 0, y: 0, width: 10, height: 10, angle: Math.PI / 4, isDeleted: false },
  ], { padding: 1, scale: 1 });
  assert.deepEqual({ widthPx: rotated.widthPx, heightPx: rotated.heightPx }, { widthPx: 16, heightPx: 16 });
  const official = staticExportGeometry([
    { type: 'rectangle', x: 0, y: 0, width: 1, height: 1, angle: 0, isDeleted: false },
  ], { padding: 1, scale: 2 }, [0, 0, 10, 20]);
  assert.deepEqual({ widthPx: official.widthPx, heightPx: official.heightPx }, { widthPx: 24, heightPx: 44 });
});

test('production browser client links against both installed Excalidraw entries', async () => {
  for (const mode of ['dev', 'prod']) {
    const library = fileURLToPath(new URL(`../../node_modules/@excalidraw/excalidraw/dist/${mode}/index.js`, import.meta.url));
    const build = await rollup({
      input: client,
      onwarn() {},
      plugins: [{
        name: 'link-installed-excalidraw-entry',
        resolveId(source, importer) {
          if (source === '@excalidraw/excalidraw') return library;
          if (importer === client || importer === library) return { id: source, external: true };
          return null;
        },
      }],
    });
    await closeAfter(build);
  }
});

async function bundleClientWithStubs() {
  const directStubs = new Map([
    ['../adapter/index.js', `
      export async function createScene(_model, options) {
        options.onLayoutDiagnostics([]);
        return structuredClone(globalThis.__browserClientScenes.source);
      }
      export function inspectSavedSemanticScene() { return { valid: true, diagnostics: [] }; }
    `],
    ['../adapter/semanticAdmission.js', 'export const normalizeSavedAuthoredText = (_model, scene) => scene;'],
    ['../chain/projection.js', 'export const projectedModel = model => model;'],
    ['../bundle/chain.js', `
      export async function loadChainBundle() { return { model: { id: 'view' }, chain: { views: [{ id: 'view' }] }, scenes: { view: structuredClone(globalThis.__browserClientScenes.source) } }; }
      export async function saveChainBundle() { throw new Error('chain save is not exercised'); }
    `],
    ['../bundle/catalogFiles.js', 'export const hydrateScene = async scene => scene;'],
    ['../bundle/scene.js', 'export const sanitizeChainScene = scene => scene;'],
    ['../adapter/staticDelivery.js', `
      export const STATIC_EXPORT = { scale: 1, padding: 10, guideLanguage: 'en' };
      export async function createStaticDeliveryScene() { return structuredClone(globalThis.__browserClientScenes.delivery); }
    `],
    ['@locus-forge/locus-draw/scene/browser', `
      export async function loadSceneFonts(elements) {
        await Promise.resolve();
        globalThis.__browserClientFontEvents.push('fonts-ready');
      }
    `],
    ['@excalidraw/excalidraw', `
      export function restore(scene) {
        globalThis.__browserClientFontEvents.push('restore');
        return structuredClone(scene);
      }
      export function getCommonBounds() { return [0, 0, 10, 10]; }
      export async function exportToCanvas() { throw new Error('viewport framing is not exercised'); }
      export async function exportToBlob(input) {
        const dimensions = input.getDimensions?.(...globalThis.__browserClientDimensions);
        globalThis.__browserClientExports.push({ ...input, getDimensions: undefined, dimensions });
        return new Blob(['png'], { type: 'image/png' });
      }
    `],
  ]);
  const build = await rollup({
    input: client,
    plugins: [{
      name: 'browser-client-boundary-stubs',
      resolveId(source, importer) {
        if (source === '../contract/provenance.js') return { id: new URL('../../src/contract/provenance.js', import.meta.url).href, external: true };
        if (source === '@locus-forge/locus-draw/scene') return fileURLToPath(import.meta.resolve(source));
        // A data: module has no package-resolution base; retain the real Node dependency.
        if (source === 'roughjs' || source === 'd3-color') return { id: import.meta.resolve(source), external: true };
        if (importer === client && directStubs.has(source)) return `\0browser-client-stub:${source}`;
        return null;
      },
      load(id) { return id.startsWith('\0browser-client-stub:') ? directStubs.get(id.slice('\0browser-client-stub:'.length)) : null; },
    }],
  });
  return closeAfter(build);
}

async function executeClient(code, staticDelivery, dimensions = [10.9, 20.9], mode = 'build') {
  const saved = Object.fromEntries(['document', 'fetch', 'innerWidth', 'innerHeight', 'location', '__browserClientScenes', '__browserClientExports', '__browserClientDimensions', '__browserClientFontEvents']
    .map(key => [key, globalThis[key]]));
  const result = { textContent: '' };
  try {
    globalThis.document = { querySelector: () => result, fonts: { ready: Promise.resolve() } };
    globalThis.innerWidth = 1600;
    globalThis.innerHeight = 1000;
    globalThis.location = { href: 'http://locus-map.test/build' };
    globalThis.__browserClientScenes = {
      source: { elements: [{ id: 'S', isDeleted: false, x: 0, y: 0, width: 10, height: 10 }], appState: {}, files: {} },
      delivery: { elements: [{ id: 'P', isDeleted: false, x: 0, y: 0, width: 10, height: 10 }], appState: {}, files: {} },
    };
    globalThis.__browserClientExports = [];
    globalThis.__browserClientFontEvents = [];
    globalThis.__browserClientDimensions = dimensions;
    globalThis.fetch = async () => ({ json: async () => ({
      mode, viewport: { width: 1600, height: 1000 }, staticDelivery, model: { id: 'view' },
    }) });
    await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}#${staticDelivery}-${Date.now()}`);
    return {
      exports: structuredClone(globalThis.__browserClientExports),
      fontEvents: [...globalThis.__browserClientFontEvents],
      result: result.textContent,
      payload: JSON.parse(Buffer.from(result.textContent, 'base64').toString('utf8')),
    };
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  }
}

test('production browser client passes P to exportToBlob only for static delivery', async () => {
  const generated = await bundleClientWithStubs();
  const code = generated.output.find(chunk => chunk.type === 'chunk').code;
  const interactive = await executeClient(code, false);
  const staticResult = await executeClient(code, true);
  assert.equal(interactive.exports.length, 1, JSON.stringify(interactive.payload));
  assert.equal(staticResult.exports.length, 1, JSON.stringify(staticResult.payload));
  assert.equal(interactive.payload.ok, true);
  assert.equal(staticResult.payload.ok, true);
  assert.deepEqual(interactive.exports[0].elements.map(element => element.id), ['S']);
  assert.deepEqual(staticResult.exports[0].elements.map(element => element.id), ['P']);
  assert.deepEqual(interactive.exports[0].dimensions, { width: 10, height: 20, scale: 1 });
  assert.deepEqual(staticResult.exports[0].dimensions, { width: 10, height: 20, scale: 1 });
  assert(interactive.result && staticResult.result, 'the real client completed both build paths');
});

test('production browser client preserves a typed raster refusal before publishing image bytes', async () => {
  const generated = await bundleClientWithStubs();
  const code = generated.output.find(chunk => chunk.type === 'chunk').code;
  for (const staticDelivery of [false, true]) {
    const result = await executeClient(code, staticDelivery, [8193, 1]);
    assert.equal(result.payload.ok, false);
    assert.equal(result.payload.code, 'RASTER_LIMIT');
    assert.equal(result.payload.diagnostics[0].path, '/export/png');
    assert.deepEqual(result.exports, []);
    assert.equal(result.payload.images, undefined);
  }
});

for (const mode of ['build', 'restore']) test(`production ${mode} awaits Draw fonts before official restore`, async () => {
  const generated = await bundleClientWithStubs();
  const code = generated.output.find(chunk => chunk.type === 'chunk').code;
  const result = await executeClient(code, false, [10, 20], mode);
  assert.equal(result.payload.ok, true, JSON.stringify(result.payload));
  assert.deepEqual(result.fontEvents, ['fonts-ready', 'restore']);
});
