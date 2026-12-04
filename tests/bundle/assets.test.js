import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { inspectImage, createBundle, loadBundle, BUNDLE_LIMITS } from '../../src/bundle/index.js';
import { decodeBase64, encodeBase64 } from '../../src/bundle/safety.js';
import { inputFor, errorCode } from './helpers.js';

for (const [filename, mimeType] of [['local.jpg', 'image/jpeg'], ['local.webp', 'image/webp'], ['local-lossy.webp', 'image/webp']]) {
  test(`${filename}: real raster format validates and roundtrips`, async () => {
    const bytes = new Uint8Array(await readFile(new URL(`fixtures/${filename}`, import.meta.url)));
    assert.deepEqual(inspectImage(bytes, mimeType), { width: 2, height: 3 });
    const input = await inputFor();
    input.model.assets['request-flow'] = { path: `assets/${filename}`, mimeType, alt: 'Local test image' };
    input.assets['request-flow'] = bytes;
    const bundle = await createBundle(input);
    assert.deepEqual((await loadBundle(JSON.stringify(bundle))).assets.get('request-flow').bytes, bytes);
    assert.throws(() => inspectImage(bytes.slice(0, -1), mimeType), errorCode('INVALID_ASSET'));
  });
}

function withPngSize(input, width, height) {
  const bytes = new Uint8Array(input);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  let crc = 0xffffffff;
  for (let i = 12; i < 29; i++) {
    crc ^= bytes[i];
    for (let bit = 0; bit < 8; bit++) crc = crc >>> 1 ^ (crc & 1 ? 0xedb88320 : 0);
  }
  view.setUint32(29, (crc ^ 0xffffffff) >>> 0);
  return bytes;
}

test('encoded bytes, image dimensions, and aggregate decoded pixels are bounded', async () => {
  const input = await inputFor();
  const png = input.assets['request-flow'];
  assert.throws(() => inspectImage(new Uint8Array(BUNDLE_LIMITS.assetBytes + 1), 'image/png'), errorCode('INVALID_ASSET'));
  for (const [width, height] of [[8193, 1], [8192, 8192], [0, 1]]) {
    assert.throws(() => inspectImage(withPngSize(png, width, height), 'image/png'), errorCode('LIMIT_EXCEEDED'));
  }
  const large = withPngSize(png, 4096, 4096);
  input.model.assets = {};
  input.assets = {};
  delete input.model.nodes.find(node => node.imageRef).imageRef;
  for (let index = 0; index < 3; index++) {
    input.model.assets[`image-${index}`] = { path: `assets/image-${index}.png`, mimeType: 'image/png', alt: 'Bounded pixels' };
    input.assets[`image-${index}`] = large;
  }
  await assert.rejects(createBundle(input), errorCode('LIMIT_EXCEEDED'));
});

test('portable case-insensitive duplicate paths are rejected', async () => {
  const input = await inputFor();
  input.model.assets.second = { ...input.model.assets['request-flow'], path: 'assets/REQUEST-FLOW.png' };
  input.assets.second = input.assets['request-flow'];
  await assert.rejects(createBundle(input), errorCode(['DUPLICATE_ASSET', 'INVALID_MODEL']));
});

test('maximum supported base64 is decoded without regex stack overflow', () => {
  const original = new Uint8Array(BUNDLE_LIMITS.assetBytes);
  original[0] = 123;
  original[original.length - 1] = 99;
  assert.deepEqual(decodeBase64(encodeBase64(original)), original);
});

test('all caller-owned assets are snapshotted before asynchronous hashing', async () => {
  const input = await inputFor();
  input.model.assets.second = { ...input.model.assets['request-flow'], path: 'assets/second.png' };
  input.assets.second = new Uint8Array(input.assets['request-flow']);
  const pending = createBundle(input);
  input.assets.second.fill(0);
  const bundle = await pending;
  assert.equal((await loadBundle(JSON.stringify(bundle))).assets.size, 2);
});

test('asset identity syntax agrees with the model contract, including colons', async () => {
  const input = await inputFor();
  input.model.assets['image:flow'] = input.model.assets['request-flow'];
  delete input.model.assets['request-flow'];
  input.model.nodes.find(node => node.imageRef).imageRef = 'image:flow';
  input.assets['image:flow'] = input.assets['request-flow'];
  delete input.assets['request-flow'];
  assert.equal((await loadBundle(JSON.stringify(await createBundle(input)))).assets.size, 1);
});

test('public raster inspection rejects hostile MIME values without coercion', async () => {
  const bytes = (await inputFor()).assets['request-flow'];
  const malformed = [undefined, null, false, 42, [], {}, { toString: 'x' }, { valueOf: 'x' }, { toString: null, valueOf: null }];
  for (const mimeType of malformed) {
    assert.throws(() => inspectImage(bytes, mimeType), error =>
      errorCode('INVALID_ASSET')(error) && Array.isArray(error.diagnostics));
  }
  let invoked = false;
  assert.throws(() => inspectImage(bytes, { toString() { invoked = true; return 'image/png'; } }), errorCode('INVALID_ASSET'));
  assert.equal(invoked, false);
});

test('asset Maps reject non-string and hostile keys without coercion', async () => {
  const input = await inputFor();
  const bytes = input.assets['request-flow'];
  let invoked = false;
  const malformed = [null, false, 42, [], {}, { toString: 'x' }, { valueOf: 'x' },
    { toString: null, valueOf: null }, { toString() { invoked = true; return 'request-flow'; } }];
  for (const key of malformed) {
    await assert.rejects(createBundle({ ...input, assets: new Map([[key, bytes]]) }), error =>
      errorCode('ASSET_SET_MISMATCH')(error) && Array.isArray(error.diagnostics));
  }
  assert.equal(invoked, false);
});
