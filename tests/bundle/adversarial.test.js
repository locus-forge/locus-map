import test from 'node:test';
import assert from 'node:assert/strict';
import { createBundle, saveBundle, loadBundle, BUNDLE_LIMITS } from '../../src/bundle/index.js';
import { inputFor, rehash, errorCode } from './helpers.js';

test('malformed JSON, invalid UTF-8, prototype pollution and oversized files fail closed', async () => {
  for (const input of ['{', 'null', '{"__proto__":{"polluted":true}}', '{"constructor":{}}']) {
    await assert.rejects(loadBundle(input), errorCode(['INVALID_JSON', 'INVALID_SHAPE']));
  }
  await assert.rejects(loadBundle(Uint8Array.of(0xff)), errorCode('INVALID_JSON'));
  await assert.rejects(loadBundle(' '.repeat(BUNDLE_LIMITS.bundleBytes + 1)), errorCode('LIMIT_EXCEEDED'));
  await assert.rejects(loadBundle(new Blob([new Uint8Array(BUNDLE_LIMITS.bundleBytes + 1)])), errorCode('LIMIT_EXCEEDED'));
  assert.equal({}.polluted, undefined);
});

test('envelope fields, version and checksums are mandatory', async () => {
  const initial = await createBundle(await inputFor());
  for (const mutate of [b => { b.manifest.version = 2; }, b => { b.manifest.format = 'other'; }]) {
    const bundle = structuredClone(initial); mutate(bundle);
    await assert.rejects(loadBundle(JSON.stringify(bundle)), errorCode('UNSUPPORTED_VERSION'));
  }
  for (const mutate of [b => { delete b.model; }, b => { b.unexpected = true; }, b => { b.manifest.scene.remote = 'https://attacker.example'; }]) {
    const bundle = structuredClone(initial); mutate(bundle);
    await assert.rejects(loadBundle(JSON.stringify(bundle)), errorCode('INVALID_SHAPE'));
  }
  const changed = structuredClone(initial); changed.model.title += '!';
  await assert.rejects(loadBundle(JSON.stringify(changed)), errorCode('INTEGRITY_MISMATCH'));
  const wrongPath = structuredClone(initial); wrongPath.manifest.scene.path = '../scene.excalidraw';
  await assert.rejects(loadBundle(JSON.stringify(wrongPath)), errorCode('INVALID_MANIFEST'));
});

test('duplicate JSON keys including escaped equivalent keys fail without last-write-wins parsing', async () => {
  for (const input of ['{"assets":[],"assets":[]}', '{"model":{"id":"a","\\u0069d":"b"}}']) {
    await assert.rejects(loadBundle(input), errorCode('DUPLICATE_KEY'));
  }
});

test('malformed manifest digests return BundleError without invoking coercion', async () => {
  const initial = await createBundle(await inputFor());
  const malformed = [null, false, 42, [], {}, { toString: 'x' }, { valueOf: 'x' }, { toString: null, valueOf: null }];
  for (const target of ['model', 'scene']) {
    for (const digest of malformed) {
      const bundle = structuredClone(initial);
      bundle.manifest[target].sha256 = digest;
      await assert.rejects(loadBundle(JSON.stringify(bundle)), error =>
        errorCode('INVALID_MANIFEST')(error) && Array.isArray(error.diagnostics));
    }
  }
});

test('duplicate, missing, and extra asset entries are rejected', async () => {
  const initial = await createBundle(await inputFor());
  for (const mutate of [b => { b.assets = []; }, b => { b.manifest.assets = []; },
    b => { b.assets[0].key = 'undeclared'; },
    b => { b.assets.push(b.assets[0]); b.manifest.assets.push(b.manifest.assets[0]); }]) {
    const bundle = structuredClone(initial); mutate(bundle);
    await assert.rejects(loadBundle(JSON.stringify(bundle)), errorCode(['DUPLICATE_ASSET', 'ASSET_SET_MISMATCH']));
  }
  const input = await inputFor();
  await assert.rejects(createBundle({ ...input, assets: {} }), errorCode('ASSET_SET_MISMATCH'));
  await assert.rejects(createBundle({ ...input, assets: { ...input.assets, unused: input.assets['request-flow'] } }), errorCode('ASSET_SET_MISMATCH'));
});

test('remote/escaping asset paths, unsupported MIME and mismatched declared metadata fail', async () => {
  for (const path of ['https://example.com/a.png', '../a.png', '/tmp/a.png', 'assets/../a.png', 'assets\\a.png', 'assets/%2e%2e/a.png', 'assets/con.png']) {
    const input = await inputFor(); input.model.assets['request-flow'].path = path;
    await assert.rejects(createBundle(input), errorCode('INVALID_MODEL'));
  }
  for (const mimeType of ['image/svg+xml', 'text/html', 'application/javascript']) {
    const input = await inputFor(); input.model.assets['request-flow'].mimeType = mimeType;
    await assert.rejects(createBundle(input), errorCode('INVALID_MODEL'));
  }
  for (const metadata of [{ byteLength: 999 }, { width: 2 }, { height: 2 }, { contentHash: `sha256:${'a'.repeat(64)}` }]) {
    const input = await inputFor(); Object.assign(input.model.assets['request-flow'], metadata);
    await assert.rejects(createBundle(input), errorCode('ASSET_METADATA_MISMATCH'));
  }
});

test('script bytes, corrupt/truncated PNG, trailing payload and wrong MIME are rejected', async () => {
  const original = await inputFor();
  const bytes = original.assets['request-flow'];
  const corrupt = new Uint8Array(bytes); corrupt[40] ^= 1;
  const cases = [new TextEncoder().encode('<svg onload="alert(1)"/>'), new TextEncoder().encode('<script>alert(1)</script>'),
    bytes.slice(0, -1), corrupt, new Uint8Array([...bytes, ...new TextEncoder().encode('<script/>')])];
  for (const invalid of cases) await assert.rejects(createBundle({ ...original, assets: { 'request-flow': invalid } }), errorCode('INVALID_ASSET'));
  const wrongMime = await inputFor();
  wrongMime.model.assets['request-flow'].mimeType = 'image/jpeg'; wrongMime.model.assets['request-flow'].path = 'assets/flow.jpg';
  await assert.rejects(createBundle(wrongMime), errorCode('INVALID_ASSET'));
});

test('invalid base64 and forged asset manifests fail before returning a staged package', async () => {
  const initial = await createBundle(await inputFor());
  for (const data of ['data:image/png;base64,AAAA', 'https://attacker.example/a.png', '====', 'a', 'AA=A', 'AAAA\n', 'AB==']) {
    const bundle = structuredClone(initial); bundle.assets[0].base64 = data;
    await assert.rejects(loadBundle(JSON.stringify(bundle)), errorCode('INVALID_ASSET'));
  }
  const bundle = structuredClone(initial); bundle.manifest.assets[0].sha256 = `sha256:${'0'.repeat(64)}`;
  await assert.rejects(loadBundle(JSON.stringify(bundle)), errorCode('INTEGRITY_MISMATCH'));
});

test('semantic label, deletion, reconnection and identity changes fail on save and on rehashed load', async () => {
  const mapped = (scene, kind, type) => scene.elements.find(element => element.customData?.locusMap?.kind === kind && (!type || element.type === type));
  const mutations = [
    scene => { mapped(scene, 'node', 'text').text = 'Forged meaning'; },
    scene => { mapped(scene, 'node', 'text').originalText = 'Forged meaning'; },
    scene => { mapped(scene, 'node').isDeleted = true; },
    scene => { scene.elements.splice(scene.elements.indexOf(mapped(scene, 'node')), 1); },
    scene => { mapped(scene, 'edge', 'arrow').endBinding.elementId = 'forged'; },
    scene => { mapped(scene, 'edge', 'arrow').startArrowhead = 'arrow'; },
    scene => { mapped(scene, 'node').customData.locusMap.semanticId = 'forged'; },
  ];
  for (const mutate of mutations) {
    const input = await inputFor();
    const valid = structuredClone(await createBundle(input));
    mutate(input.scene);
    await assert.rejects(createBundle(input), errorCode('SEMANTIC_DRIFT'));
    mutate(valid.scene);
    await assert.rejects(loadBundle(await rehash(valid)), errorCode('SEMANTIC_DRIFT'));
  }
});

test('injected links, iframes and unsafe style are rejected even with recomputed integrity', async () => {
  for (const link of ['javascript:alert(1)', 'https://private.example/evidence', 'data:text/html,<script/>', '#local']) {
    const input = await inputFor(); input.scene.elements[0].link = link;
    await assert.rejects(createBundle(input), errorCode('UNSAFE_NAVIGATION'));
  }
  for (const type of ['iframe', 'embeddable', 'image', 'magicframe']) {
    const input = await inputFor(); input.scene.elements[0].type = type;
    await assert.rejects(createBundle(input), errorCode('INVALID_SCENE'));
  }
  const input = await inputFor(); input.scene.elements[0].strokeColor = 'url(https://attacker.example)';
  await assert.rejects(createBundle(input), errorCode('INVALID_SCENE'));
});

test('persisted transient or unsupported state is rejected, never silently installed', async () => {
  const bundle = structuredClone(await createBundle(await inputFor()));
  bundle.scene.appState.selectedElementIds = { secret: true };
  await assert.rejects(loadBundle(await rehash(bundle)), errorCode('NONCANONICAL_SCENE'));
  delete bundle.scene.appState.selectedElementIds;
  bundle.scene.elements.find(element => element.customData?.locusMap).customData.evidence = 'private';
  await assert.rejects(loadBundle(await rehash(bundle)), errorCode('NONCANONICAL_SCENE'));
});

test('getter/prototype/depth attacks do not execute accessors or mutate input', async () => {
  const input = await inputFor();
  let invoked = false;
  Object.defineProperty(input.scene.elements[0], 'attack', { enumerable: true, get() { invoked = true; return 1; } });
  await assert.rejects(createBundle(input), errorCode('INVALID_JSON'));
  assert.equal(invoked, false);
  const nested = await inputFor();
  let cursor = nested.scene.elements[0];
  for (let i = 0; i < 40; i++) { cursor.nested = {}; cursor = cursor.nested; }
  await assert.rejects(createBundle(nested), errorCode('LIMIT_EXCEEDED'));
});

test('failed open preserves caller current diagram, assets, and selection as a whole', async () => {
  const current = { model: 'current', scene: 'current scene', selection: ['node'], assets: ['existing'] };
  const expected = structuredClone(current);
  try { Object.assign(current, await loadBundle('{"manifest":{"version":99}}')); }
  catch { /* UI reports the error and retains its prior installed state. */ }
  assert.deepEqual(current, expected);
  const input = await inputFor(); input.scene.elements[0].x = Infinity;
  await assert.rejects(saveBundle(input), errorCode('INVALID_JSON'));
});
