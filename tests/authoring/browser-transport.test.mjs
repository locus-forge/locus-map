import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile, stat, mkdir, symlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { runBrowserBuild, admitBrowserWorkerInput, admitBrowserWorkerReply } from '../../src/authoring/browserBuild.mjs';
import { createBuildProvenance } from '../../src/contract/provenance.js';
import { pngFixture } from '../adapter/static-delivery-helpers.js';
import { admitBuiltDelivery } from '../../src/authoring/buildDelivery.mjs';
import { execFileBounded } from '../../src/authoring/boundedProcess.mjs';
import { root, has, alive, result, fakeBrowser, cleaned } from '../helpers/fake-browser-transport.mjs';

test('a browser worker only captions builds with valid versions and matching chain views', () => {
  const input = { mode: 'build', projectRoot: root, chromiumPath: 'chrome', viewport: { width: 800, height: 500 },
    timeoutMs: 10000, ownerToken: randomUUID(), model: {} };
  const chain = { views: [{ id: 'overview' }] };
  const provenance = createBuildProvenance('source', { locusMap: '0.7.7', locusDraw: '0.9.6' }, chain);
  const admit = fields => admitBrowserWorkerInput({ ...input, ...fields }, '--run');
  assert.equal(admit({ chain, provenance }).provenance, provenance);
  assert.throws(() => admit({ provenance }), has('BROWSER_PROTOCOL'));
  assert.throws(() => admit({ chain, provenance: { ...provenance, tools: { ...provenance.tools, locusMap: 'bad' } } }), has('BROWSER_PROTOCOL'));
  assert.throws(() => admit({ chain: { views: [{ id: 'other' }] }, provenance }), has('BROWSER_PROTOCOL'));
});

test('штатное ожидание принимает полный ответ страницы и закрывает процесс, потомка, сервер и профиль', async t => {
  const x = await fakeBrowser(t, "process.stderr.write('SUCCESS_TEARDOWN_STDERR'); await fetch(endpoint, { method: 'POST', body: payload });");
  assert.deepEqual(await runBrowserBuild({ projectRoot: root, model: {}, chromiumPath: x.executable, timeoutMs: 10000 }), result);
  await cleaned(x.receipt);
});
test('build page uses local Excalidraw assets under a same-origin policy, and assets and the dependency cache live in the owned temporary directory', async t => {
  const pageReceipt = resolve(await mkdtemp(resolve(tmpdir(), 'map-build-page-')), 'page.json');
  t.after(() => rm(resolve(pageReceipt, '..'), { recursive: true, force: true }));
  const x = await fakeBrowser(t, `const { readdirSync } = await import('node:fs');
const owned = process.argv.find(value => value.startsWith('--user-data-dir=')).split('=').slice(1).join('=');
const pageResponse = await fetch(url);
const policy = pageResponse.headers.get('content-security-policy');
const page = await pageResponse.text();
const wasm = await fetch(new URL('/layout-runtime/libavoid.wasm', url));
const wasmMagic = [...new Uint8Array(await wasm.arrayBuffer()).subarray(0, 4)];
const font = await fetch(new URL('/fonts/Cascadia/CascadiaCode-Regular.woff2', url));
const client = await (await fetch(new URL('/src/authoring/browserBuildClient.js', url))).text();
await writeFile(${JSON.stringify(pageReceipt)}, JSON.stringify({ page, policy, wasm: wasm.status, wasmMagic, font: font.status, client, owned: readdirSync(owned).sort(), publicEntries: readdirSync(owned + '/public').sort() }));
await fetch(endpoint, { method: 'POST', body: payload });`);
  assert.deepEqual(await runBrowserBuild({ projectRoot: root, model: {}, chromiumPath: x.executable, timeoutMs: 20000 }), result);
  const seen = JSON.parse(await readFile(pageReceipt, 'utf8'));
  const assetPath = seen.page.indexOf('window.EXCALIDRAW_ASSET_PATH = "/"'), client = seen.page.indexOf('/src/authoring/browserBuildClient.js');
  assert.ok(assetPath >= 0 && assetPath < client, 'Excalidraw asset path is set before the build client loads');
  const directives = new Map(seen.policy.split(';').map(part => part.trim().split(/\s+/u)).map(([name, ...sources]) => [name, sources]));
  for (const name of ['default-src', 'script-src', 'style-src', 'img-src', 'font-src', 'connect-src', 'worker-src']) {
    assert.ok(directives.get(name)?.includes("'self'"), name);
    assert.ok(directives.get(name).every(source => ["'self'", "'unsafe-inline'", "'unsafe-eval'", 'data:', 'blob:'].includes(source)), `${name} admits only the page origin, data and blob`);
  }
  assert.deepEqual([seen.wasm, seen.wasmMagic, seen.font], [200, [0, 97, 115, 109], 200]);
  assert.deepEqual(seen.publicEntries, ['fonts', 'layout-runtime', 'licenses']);
  assert.ok(seen.owned.includes('public') && seen.owned.includes('vite-cache'), seen.owned.join(','));
  assert.match(seen.client, /\/vite-cache\/deps\//u, 'Optimized dependencies are served from the owned cache');
  await cleaned(x.receipt);
});
test('page diagnostics pass through unchanged without selected-browser advice', async t => {
  const diagnostics = [
    { code: 'CURVE_UNREADABLE', path: '/edges/route', message: 'Relation "route" has no clear route.' },
    { code: 'LAYOUT_RESOURCE_LIMIT', path: '/layout/labels', message: 'Page layout limit.' },
    { code: 'BROWSER_VIEWPORT_MISMATCH', path: '/viewport', message: 'Page viewport mismatch.' },
    { code: 'BROWSER_BUILD_FAILED', path: '/browser', message: 'Page build failed.' },
    { code: 'BROWSER_TIMEOUT', path: '/browser', message: 'Page timeout.' },
  ];
  const x = await fakeBrowser(t, `await fetch(endpoint, { method: 'POST', body: Buffer.from(${JSON.stringify(JSON.stringify({ ok: false, message: 'Page refused.', diagnostics }))}).toString('base64') });`);
  const browser = { path: x.executable, source: 'api', product: 'Chromium', version: '157.0', location: 'explicit override' };
  await assert.rejects(runBrowserBuild({ projectRoot: root, model: {}, browser, timeoutMs: 10000 }), error => {
    assert.deepEqual(error.diagnostics, diagnostics);
    assert(!error.message.includes('Selected browser')); return true;
  });
  await cleaned(x.receipt);
});
test('отмена ограниченного процесса работает и до его запуска', async () => {
  const controller = new AbortController(); controller.abort();
  await assert.rejects(execFileBounded(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { timeoutMs: 5000, signal: controller.signal }), { code: 'ABORT_ERR' });
});

for (const phase of ['configure', 'listen', 'close']) test(`общий срок ограничивает зависший Vite ${phase} и очищает собственные ресурсы`, async t => {
  const directory = await mkdtemp(resolve(tmpdir(), 'map-vite-lifecycle-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const ownerPath = resolve(directory, 'owner.json');
  const behavior = phase === 'configure' ? 'return new Promise(() => {});'
    : phase === 'listen' ? 'server.httpServer.listen = function () { return this; };'
      : 'const close = server.close.bind(server); server.close = async () => { await close(); setInterval(() => {}, 10000); return new Promise(() => {}); };';
  await writeFile(resolve(directory, 'vite.config.mjs'), `import {writeFile} from 'node:fs/promises';
export default { plugins: [{
  name: 'bounded-lifecycle-fixture',
  async configureServer(server) {
    await writeFile(${JSON.stringify(ownerPath)}, JSON.stringify({pid:process.pid,profile:process.argv[3],url:'http://127.0.0.1:'+server.config.server.port}));
    ${behavior}
  }
}] };`);
  const x = await fakeBrowser(t, "await fetch(endpoint, {method:'POST',body:payload});");
  const start = Date.now();
  await assert.rejects(runBrowserBuild({ projectRoot: directory, model: {}, chromiumPath: x.executable, timeoutMs: 2500 }), has('BROWSER_TIMEOUT'));
  assert.ok(Date.now() - start < 6500, 'Работа и ограниченная завершающая очистка укладываются в объявленные сроки');
  const owner = JSON.parse(await readFile(ownerPath, 'utf8'));
  assert.equal(alive(owner.pid), false);
  await assert.rejects(stat(owner.profile), { code: 'ENOENT' });
  await assert.rejects(fetch(owner.url));
  if (phase === 'close') await cleaned(x.receipt);
});

const worker = new URL('../../src/authoring/browser-build-worker.mjs', import.meta.url).pathname;
async function workerCall(operation, profile, value) {
  const { stdout } = await execFileBounded(process.execPath, [worker, operation, profile], { input: JSON.stringify(value), timeoutMs: 5000 });
  return JSON.parse(stdout);
}
test('реальный worker отказывает лишним и отсутствующим входам до создания профиля', async () => {
  const value = { mode: 'build', projectRoot: root, model: {}, chromiumPath: process.execPath, viewport: { width: 1440, height: 900 }, timeoutMs: 5000, ownerToken: randomUUID() };
  const missing = key => Object.fromEntries(Object.entries(value).filter(([field]) => field !== key));
  for (const input of [{ ...value, extra: true }, missing('model'), missing('viewport'), missing('ownerToken'), { ...value, chain: [] },
    { ...value, staticDelivery: 'yes' }, { ...value, pngFrame: 'yes' }, { ...value, staticDelivery: true, pngFrame: 'scene' },
    { ...value, readingPng: true }, { ...value, frameToViewport: true, readingPng: 'yes' },
    { ...value, viewport: { ...value.viewport, extra: true } }]) {
    const profile = resolve(tmpdir(), 'locus-map-build-browser-' + randomUUID());
    const reply = await workerCall('--run', profile, input);
    assert.equal(reply.ok, false); assert.ok(reply.diagnostics.some(row => row.code === 'BROWSER_PROTOCOL'));
    await assert.rejects(stat(profile), { code: 'ENOENT' });
  }
});
test('родитель закрывает envelope, результат и подтверждение cleanup', () => {
  for (const reply of [{ ok: true }, { ok: true, result, extra: true }, { ok: true, result: { ...result, extra: true } }, { ok: true, result: { ok: true, viewport: result.viewport } }, { ok: false, message: 'bad', diagnostics: [] }]) {
    assert.throws(() => admitBrowserWorkerReply(reply, '--run'));
  }
  assert.throws(() => admitBrowserWorkerReply({ ok: true }, '--cleanup'), has('BROWSER_PROTOCOL'));
  assert.throws(() => admitBrowserWorkerReply({ ok: true, operation: 'cleanup', extra: true }, '--cleanup'), has('BROWSER_PROTOCOL'));
});
test('закрытый browser result требует export snapshot только для статической поставки', () => {
  const staticResult = { ...result, staticDelivery: true, exportScenes: {}, checks: [] };
  assert.deepEqual(admitBrowserWorkerReply({ ok: true, result: staticResult }, '--run'), staticResult);
  for (const changed of [
    { ...staticResult, exportScenes: undefined },
    { ...staticResult, extra: true },
    { ...result, exportScenes: {} },
  ]) assert.throws(() => admitBrowserWorkerReply({ ok: true, result: changed }, '--run'));
});
test('source delivery binds the frame, dimensions and reading scale to the actual PNG', () => {
  const png = pngFixture(490, 2100);
  const measurement = {
    viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1, fitZoom: 0.4, png: { width: 490, height: 2100, scale: 1 },
    fontsAvailable: true, text: { name: { count: 1, minSceneUnits: 18, minRenderedPx: 7.2 } }, overflows: [],
  };
  const framed = { ...result, viewport: measurement.viewport, diagramMeasurements: { view: measurement },
    checks: [{ viewId: 'view', officialScene: true, officialRestore: true, pngBytes: png.length, pngFrame: 'exact' }],
    scenes: { view: {} }, images: { view: png.toString('base64') }, layoutDiagnostics: [{ viewId: 'view', diagnostics: [] }] };
  const accept = (reply, pngFrame = 'exact') => admitBuiltDelivery(
    admitBrowserWorkerReply({ ok: true, result: reply }, '--run'), ['view'], { pngFrame });
  assert.deepEqual(accept(framed).imageBuffers.view, png);
  const badHeader = Buffer.from(png);
  badHeader.writeUInt32BE(0, 8);
  assert.throws(() => accept({ ...framed, images: { view: badHeader.toString('base64') } }), has('BROWSER_PROOF_INCOMPLETE'));
  assert.throws(() => accept(framed, 'slide'), has('BROWSER_PROOF_INCOMPLETE'));
  for (const change of [{ width: 491 }, { height: 2099 }, { scale: 0.5 }]) {
    assert.throws(() => accept({ ...framed, diagramMeasurements: { view: {
      ...measurement, png: { ...measurement.png, ...change },
    } } }), has('BROWSER_PROOF_INCOMPLETE'));
  }
  assert.throws(() => accept({ ...framed, images: { view: Buffer.alloc(png.length).toString('base64') } }), has('BROWSER_PROOF_INCOMPLETE'));
  assert.throws(() => accept({ ...framed, checks: [{ ...framed.checks[0], pngBytes: 9 }] }), has('BROWSER_PROOF_INCOMPLETE'));
  for (const changed of [
    { ...framed, diagramMeasurements: { view: { ...measurement, extra: true } } },
    { ...framed, diagramMeasurements: { view: { ...measurement, fitZoom: null } } },
    { ...framed, diagramMeasurements: { view: { ...measurement, viewport: { width: 222, height: 555 } } } },
    { ...framed, checks: [{ ...framed.checks[0], pngFrame: 'bogus' }] },
    { ...framed, readingImages: framed.images },
  ]) assert.throws(() => admitBrowserWorkerReply({ ok: true, result: changed }, '--run'));
});
test('родитель отказывает фактическому stdout worker с лишним полем и сохраняет cleanup', async t => {
  const directory = await mkdtemp(resolve(tmpdir(), 'map-worker-reply-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const receipt = resolve(directory, 'profile.txt');
  await writeFile(resolve(directory, 'vite.config.mjs'), `import {writeFileSync} from 'node:fs'; export default {plugins:[{name:'invalid-reply',configureServer(){writeFileSync(${JSON.stringify(receipt)},process.argv[3]);process.stdout.write(${JSON.stringify(JSON.stringify({ ok: true, result, extra: true }))});process.exit(0);}}]};`);
  await assert.rejects(runBrowserBuild({ projectRoot: directory, model: {}, chromiumPath: process.execPath, timeoutMs: 10000 }), has('BROWSER_PROTOCOL'));
  await assert.rejects(stat(await readFile(receipt, 'utf8')), { code: 'ENOENT' });
});
for (const mode of ['missing', 'wrong', 'symlink']) test(`cleanup сохраняет чужой каталог с подходящим именем: ${mode}`, async t => {
  const profile = resolve(tmpdir(), 'locus-map-build-browser-' + randomUUID());
  await mkdir(profile); t.after(() => rm(profile, { recursive: true, force: true }));
  await writeFile(resolve(profile, 'foreign.txt'), 'Preserve me');
  const ownerToken = randomUUID(), marker = resolve(profile, '.locus-map-owner.json');
  if (mode === 'wrong') await writeFile(marker, JSON.stringify({ ownerToken: randomUUID() }));
  if (mode === 'symlink') {
    await writeFile(resolve(profile, 'foreign-owner.json'), JSON.stringify({ ownerToken }));
    await symlink(resolve(profile, 'foreign-owner.json'), marker);
  }
  const reply = await workerCall('--cleanup', profile, { ownerToken });
  assert.equal(reply.ok, false); assert.ok(reply.diagnostics.some(row => row.code === 'BROWSER_PROFILE_OWNERSHIP'));
  assert.equal(await readFile(resolve(profile, 'foreign.txt'), 'utf8'), 'Preserve me');
});
test('ошибка очистки не скрывает исходный отказ и не удаляет каталог с изменённым владельцем', async t => {
  const x = await fakeBrowser(t, `const profile=process.argv.find(value=>value.startsWith('--user-data-dir=')).split('=').slice(1).join('=');
await writeFile(profile+'/.locus-map-owner.json',JSON.stringify({ownerToken:'00000000-0000-4000-8000-000000000000'}));
await fetch(endpoint,{method:'POST',body:Buffer.from(JSON.stringify({ok:false,code:'PAGE_FAILURE',message:'Page failed',diagnostics:[]})).toString('base64')});`);
  let ownedProfile;
  t.after(async () => { if (ownedProfile) await rm(ownedProfile, { recursive: true, force: true }); });
  await assert.rejects(runBrowserBuild({ projectRoot: root, model: {}, chromiumPath: x.executable, timeoutMs: 10000 }), error => has('PAGE_FAILURE')(error) && has('BROWSER_CLEANUP_FAILED')(error));
  const info = JSON.parse(await readFile(x.receipt, 'utf8'));
  ownedProfile = info.profile;
  assert.equal((await stat(info.profile)).isDirectory(), true);
  assert.equal(alive(info.pid), false);
  assert.equal(alive(info.childPid), false);
});

test('restore worker требует собственный закрытый вход и не принимает build-ответ вместо восстановления', async t => {
  const valid = { mode: 'restore', projectRoot: root, bundle: '{}', chromiumPath: process.execPath,
    viewport: { width: 1440, height: 900 }, timeoutMs: 5000, ownerToken: randomUUID() };
  for (const input of [{ ...valid, model: {} }, { ...valid, bundle: undefined }, { ...valid, mode: 'other' }]) {
    const profile = resolve(tmpdir(), 'locus-map-build-browser-' + randomUUID());
    const reply = await workerCall('--run', profile, input);
    assert.equal(reply.ok, false); assert(reply.diagnostics.some(row => row.code === 'BROWSER_PROTOCOL'));
    await assert.rejects(stat(profile), { code: 'ENOENT' });
  }
  const { runBrowserRestore } = await import('../../src/authoring/browserBuild.mjs');
  const x = await fakeBrowser(t, "await fetch(endpoint,{method:'POST',body:payload});");
  await assert.rejects(runBrowserRestore({ projectRoot: root, bundle: '{}', chromiumPath: x.executable, timeoutMs: 10000 }), has('BROWSER_RESULT_MODE'));
  await cleaned(x.receipt);
});
