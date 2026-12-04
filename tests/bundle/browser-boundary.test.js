import test from 'node:test';
import assert from 'node:assert/strict';
import { createAssetUrls, prepareBundle, exportBundleBlob, exportSceneBlob, exportImageBlob } from '../../src/bundle/browser.js';
import { loadBundle, saveBundle } from '../../src/bundle/index.js';
import { inputFor, errorCode } from './helpers.js';
import { admitCueModel, createScene } from '../../src/adapter/index.js';
import { renewedModel, cueSceneFor } from '../adapter/fixtures/edge-cues/helpers.js';
import { jsonHash } from '../../src/bundle/safety.js';

test('all asynchronous public cue routes check approval before browser/renderer effects', async t => {
  const browser = mockBrowser(t), model = await admitCueModel(await renewedModel()), scene = cueSceneFor(model);
  const bad = structuredClone(model); bad.layout.edgeCues.reviewId = 'retained-hash';
  const input = { model: bad, scene };
  for (const operation of [() => createScene(bad), () => exportBundleBlob(input), () => exportSceneBlob(input),
    () => exportImageBlob(input, { format: 'svg' }), () => exportImageBlob(input, { format: 'png' })]) await assert.rejects(operation(), error => error.code === 'CUE_APPROVAL_HASH_MISMATCH');
  const forged = JSON.parse(await saveBundle({ model, scene })); forged.model = bad; forged.manifest.model.sha256 = await jsonHash(bad);
  await assert.rejects(prepareBundle(JSON.stringify(forged)), error => error.code === 'CUE_APPROVAL_HASH_MISMATCH');
  assert.equal(browser.created.length, 0);
});

function mockBrowser(t, { failAt = 0, width = 1, height = 1 } = {}) {
  const created = [], revoked = [], sources = [];
  let decoded = 0;
  const original = Object.getOwnPropertyDescriptor(globalThis, 'Image');
  globalThis.Image = class {
    naturalWidth = width;
    naturalHeight = height;
    set src(value) { sources.push(value); }
    removeAttribute(key) { assert.equal(key, 'src'); }
    async decode() { decoded++; if (decoded === failAt) throw new Error('Invalid image'); }
  };
  t.after(() => { if (original) Object.defineProperty(globalThis, 'Image', original); else delete globalThis.Image; });
  t.mock.method(URL, 'createObjectURL', blob => { assert(blob instanceof Blob); const url = `blob:local-${created.length}`; created.push(url); return url; });
  t.mock.method(URL, 'revokeObjectURL', url => { revoked.push(url); });
  t.mock.method(globalThis, 'fetch', () => { throw new Error('Network access is forbidden'); });
  return { created, revoked, sources };
}

test('browser boundary creates only blob URLs and revokes every URL exactly once', async t => {
  const browser = mockBrowser(t);
  const loaded = await loadBundle(await saveBundle(await inputFor()));
  const lease = await createAssetUrls(loaded.assets);
  assert.equal(lease.urls.get('request-flow'), 'blob:local-0');
  assert.deepEqual(browser.sources, ['blob:local-0']);
  lease.dispose(); lease.dispose();
  assert.deepEqual(browser.revoked, browser.created);
  assert.equal(lease.urls.size, 0);
});

test('decode failure revokes staged URLs and returns no partial asset lease', async t => {
  const browser = mockBrowser(t, { failAt: 2 });
  const loaded = await loadBundle(await saveBundle(await inputFor()));
  loaded.assets.set('second', loaded.assets.get('request-flow'));
  await assert.rejects(createAssetUrls(loaded.assets), errorCode('INVALID_ASSET'));
  assert.equal(browser.created.length, 2);
  assert.deepEqual(browser.revoked, browser.created);
});

test('decoder/header size mismatch fails atomically with URL cleanup', async t => {
  const browser = mockBrowser(t, { width: 30000 });
  await assert.rejects(prepareBundle(await saveBundle(await inputFor())), errorCode('INVALID_ASSET'));
  assert.deepEqual(browser.revoked, browser.created);
});

test('invalid bundle allocates no URL and valid prepare exposes a disposal handle', async t => {
  const browser = mockBrowser(t);
  await assert.rejects(prepareBundle('{"bad":true}'), errorCode('INVALID_SHAPE'));
  assert.equal(browser.created.length, 0);
  const prepared = await prepareBundle(await saveBundle(await inputFor()));
  assert.equal(prepared.model.id, 'message-service');
  assert.equal(prepared.assetUrls.size, 1);
  prepared.dispose();
  assert.deepEqual(browser.revoked, browser.created);
});

test('bundle browser export is a JSON Blob without download or network side effects', async () => {
  const input = await inputFor();
  const blob = await exportBundleBlob(input);
  assert.equal(blob.type, 'application/json');
  assert.equal((await loadBundle(blob)).model.id, input.model.id);
});
