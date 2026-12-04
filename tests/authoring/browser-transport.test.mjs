import test from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdtemp, readFile, rm, writeFile, stat, mkdir, symlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { runBrowserBuild, admitBrowserWorkerReply, describeProcessFailure } from '../../src/authoring/browserBuild.mjs';
import { execFileBounded } from '../../src/authoring/boundedProcess.mjs';

const root = new URL('../../', import.meta.url).pathname;
const has = code => error => error.diagnostics?.some(row => row.code === code);
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
const result = { ok: true, mode: 'build', staticDelivery: false, layoutDiagnostics: [], viewport: { width: 1440, height: 900 }, scenes: {}, images: {}, checks: [] }; // Только синтетический транспорт, не renderer.

async function fakeBrowser(t, behavior) {
  const directory = await mkdtemp(resolve(tmpdir(), 'map-browser-transport-'));
  const receipt = resolve(directory, 'process.json'), executable = resolve(directory, 'browser.mjs');
  t.after(async () => {
    try { const info = JSON.parse(await readFile(receipt, 'utf8')); for (const pid of [info.pid, info.childPid]) if (alive(pid)) process.kill(pid, 'SIGKILL'); } catch {}
    await rm(directory, { recursive: true, force: true });
  });
  await writeFile(executable, `#!${process.execPath}
import { spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import http from 'node:http';
const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 10000)'], { stdio: 'ignore' });
const url = new URL(process.argv.at(-1));
const endpoint = new URL('/__locus-map-build-result/' + url.searchParams.get('build'), url);
await writeFile(${JSON.stringify(receipt)}, JSON.stringify({ pid: process.pid, childPid: child.pid, url: String(url), profile: process.argv.find(value => value.startsWith('--user-data-dir=')).split('=').slice(1).join('=') }));
const payload = Buffer.from(${JSON.stringify(JSON.stringify(result))}).toString('base64');
${behavior}
setInterval(() => {}, 10000);
`);
  await chmod(executable, 0o755);
  return { executable, receipt };
}
async function cleaned(receipt) {
  const info = JSON.parse(await readFile(receipt, 'utf8'));
  for (let attempt = 0; attempt < 40 && (alive(info.pid) || alive(info.childPid)); attempt++) await new Promise(resolve => setTimeout(resolve, 25));
  assert.equal(alive(info.pid), false, 'Браузер завершён владельцем');
  assert.equal(alive(info.childPid), false, 'Дочерний процесс завершён владельцем');
  await assert.rejects(stat(info.profile), { code: 'ENOENT' });
  await assert.rejects(fetch(info.url), 'Локальный сервер закрыт');
}
test('штатное ожидание принимает полный ответ страницы и закрывает процесс, потомка, сервер и профиль', async t => {
  const x = await fakeBrowser(t, "process.stderr.write('SUCCESS_TEARDOWN_STDERR'); await fetch(endpoint, { method: 'POST', body: payload });");
  assert.deepEqual(await runBrowserBuild({ projectRoot: root, model: {}, chromiumPath: x.executable, timeoutMs: 5000 }), result);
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
  await assert.rejects(runBrowserBuild({ projectRoot: root, model: {}, browser, timeoutMs: 5000 }), error => {
    assert.deepEqual(error.diagnostics, diagnostics);
    assert(!error.message.includes('Selected browser')); return true;
  });
  await cleaned(x.receipt);
});
for (const [name, behavior, code] of [
  ['ошибка страницы', "await fetch(endpoint, { method: 'POST', body: Buffer.from(JSON.stringify({ok:false,message:'Failure',code:'PAGE_FAILURE',diagnostics:[]})).toString('base64') });", 'PAGE_FAILURE'],
  ['неизвестная форма', "await fetch(endpoint, { method: 'POST', body: 'not-base64-result' });", 'BROWSER_RESULT_SHAPE'],
  ['чужая идентичность', "endpoint.pathname += '-foreign'; await fetch(endpoint, { method: 'POST', body: payload });", 'BROWSER_TIMEOUT'],
  ['незавершённое тело', "const request = http.request(endpoint, {method:'POST', headers:{'Content-Length':10000}}); request.on('error',()=>{}); request.write('partial');", 'BROWSER_TIMEOUT'],
  ['превышенный размер', "const request = http.request(endpoint, {method:'POST', headers:{'Content-Length':67108865}}); request.on('error',()=>{}); request.write('partial');", 'BROWSER_RESULT_LIMIT'],
  ['ранняя смерть worker', "process.kill(process.ppid, 'SIGKILL');", 'BROWSER_BUILD_FAILED'],
  ['неверное окно', "await fetch(endpoint, {method:'POST',body:Buffer.from(JSON.stringify({...JSON.parse(Buffer.from(payload,'base64').toString()),viewport:{width:800,height:600}})).toString('base64')});", 'BROWSER_VIEWPORT_MISMATCH'],
  ['ранний выход', "process.exit(0);", 'BROWSER_EARLY_EXIT'],
]) test(`ожидание отказывает и очищает процессы: ${name}`, async t => {
  const x = await fakeBrowser(t, behavior);
  await assert.rejects(runBrowserBuild({ projectRoot: root, model: {}, chromiumPath: x.executable, timeoutMs: 4000 }), error => {
    assert(has(code)(error), error.message);
    if (['PAGE_FAILURE', 'BROWSER_RESULT_SHAPE', 'BROWSER_RESULT_LIMIT', 'BROWSER_VIEWPORT_MISMATCH'].includes(code)) assert(!error.message.includes('role=chromium'));
    return true;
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
    { ...value, staticDelivery: 'yes' }, { ...value, frameToViewport: 'yes' }, { ...value, staticDelivery: true, frameToViewport: true },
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
test('viewport-framed result carries closed browser measurements', () => {
  const measurement = {
    viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1, fitZoom: 0.8, png: { width: 1600, height: 1000 }, fontsAvailable: true,
    text: { name: { count: 1, minSceneUnits: 18, minRenderedPx: 14.4 } }, overflows: [],
  };
  const framed = { ...result, viewport: measurement.viewport, diagramMeasurements: { view: measurement },
    checks: [{ viewId: 'view', officialScene: true, officialRestore: true, pngBytes: 8, viewportFramed: true }],
    scenes: { view: {} }, images: { view: 'cG5n' }, layoutDiagnostics: [{ viewId: 'view', diagnostics: [] }] };
  assert.deepEqual(admitBrowserWorkerReply({ ok: true, result: framed }, '--run'), framed);
  for (const changed of [
    { ...framed, diagramMeasurements: { view: { ...measurement, extra: true } } },
    { ...framed, diagramMeasurements: { view: { ...measurement, fitZoom: null } } },
    { ...framed, checks: [{ ...framed.checks[0], viewportFramed: false }] },
  ]) assert.throws(() => admitBrowserWorkerReply({ ok: true, result: changed }, '--run'));
});
test('родитель отказывает фактическому stdout worker с лишним полем и сохраняет cleanup', async t => {
  const directory = await mkdtemp(resolve(tmpdir(), 'map-worker-reply-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const receipt = resolve(directory, 'profile.txt');
  await writeFile(resolve(directory, 'vite.config.mjs'), `import {writeFileSync} from 'node:fs'; export default {plugins:[{name:'invalid-reply',configureServer(){writeFileSync(${JSON.stringify(receipt)},process.argv[3]);process.stdout.write(${JSON.stringify(JSON.stringify({ ok: true, result, extra: true }))});process.exit(0);}}]};`);
  await assert.rejects(runBrowserBuild({ projectRoot: directory, model: {}, chromiumPath: process.execPath, timeoutMs: 5000 }), has('BROWSER_PROTOCOL'));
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
  await assert.rejects(runBrowserBuild({ projectRoot: root, model: {}, chromiumPath: x.executable, timeoutMs: 5000 }), error => has('PAGE_FAILURE')(error) && has('BROWSER_CLEANUP_FAILED')(error));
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
  await assert.rejects(runBrowserRestore({ projectRoot: root, bundle: '{}', chromiumPath: x.executable, timeoutMs: 5000 }), has('BROWSER_RESULT_MODE'));
  await cleaned(x.receipt);
});

// Synthetic processes exercise the actual transport; none of these results prove rendering.
for (const exitCode of [0, 23]) test(`actual transport preserves Chromium stderr and exit ${exitCode}`, async t => {
  const x = await fakeBrowser(t, `
const {readFile} = await import('node:fs/promises');
const profile = process.argv.find(value => value.startsWith('--user-data-dir=')).slice('--user-data-dir='.length);
const owner = JSON.parse(await readFile(profile+'/.locus-map-owner.json', 'utf8')).ownerToken;
process.stdout.write('PRIVATE_STDOUT_PACKET_SENTINEL');
process.stderr.write('CHROMIUM_STDERR_SENTINEL '+owner+' '+url.searchParams.get('build')+' '+String(url));
process.exit(${exitCode});`);
  await assert.rejects(runBrowserBuild({ projectRoot: root, model: { private: 'PRIVATE_INPUT_SENTINEL' }, chromiumPath: x.executable, timeoutMs: 5000 }), error => {
    assert(has(exitCode === 0 ? 'BROWSER_EARLY_EXIT' : 'BROWSER_BUILD_FAILED')(error));
    const message = error.diagnostics[0].message;
    assert.match(message, new RegExp('role=chromium operation=run code='+exitCode+' signal=null'));
    assert.match(message, /CHROMIUM_STDERR_SENTINEL/);
    assert.match(message, /\[redacted\]/);
    assert.match(message, /\[loopback URL redacted\]/);
    assert(!message.includes('PRIVATE_STDOUT_PACKET_SENTINEL'));
    assert(!message.includes('PRIVATE_INPUT_SENTINEL'));
    assert(!message.includes('/__locus-map-build'));
    assert(!/[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}/u.test(message));
    return true;
  });
  await cleaned(x.receipt);
});
for (const [name, stderr, expectedBytes, truncated] of [
  ['empty', '', 0, false], ['exact', 'x'.repeat(8192), 8192, false],
  ['oversized', 'x'.repeat(9000), 8192, true], ['unicode', '🙂'.repeat(2047)+'界'.repeat(10), 8191, true],
]) test(`actual transport bounds ${name} stderr in UTF-8`, async t => {
  const x = await fakeBrowser(t, `process.stderr.write(${JSON.stringify(stderr)}, () => process.exit(7));`);
  await assert.rejects(runBrowserBuild({ projectRoot: root, model: {}, chromiumPath: x.executable, timeoutMs: 5000 }), error => {
    assert(has('BROWSER_BUILD_FAILED')(error));
    const message = error.diagnostics[0].message;
    const excerpt = message.slice(message.indexOf('): ') + 3);
    assert.equal(Buffer.byteLength(excerpt), expectedBytes);
    assert.equal(message.includes('truncated'), truncated);
    assert.equal(message.includes(', empty'), name === 'empty');
    assert(!excerpt.includes('�'));
    return true;
  });
  await cleaned(x.receipt);
});

test('actual Node worker abnormal exit retains only its stderr and process identity', async t => {
  const directory = await mkdtemp(resolve(tmpdir(), 'map-worker-stderr-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const receipt = resolve(directory, 'profile.txt');
  await writeFile(resolve(directory, 'vite.config.mjs'), `import {writeFileSync,readFileSync} from 'node:fs';
export default {plugins:[{name:'worker-stderr',configureServer(){
writeFileSync(${JSON.stringify(receipt)},process.argv[3]);
const owner = JSON.parse(readFileSync(process.argv[3]+'/.locus-map-owner.json','utf8')).ownerToken;
process.stdout.write('NODE_STDOUT_PRIVATE');
process.stderr.write('NODE_WORKER_STDERR '+owner+' http://127.0.0.1:1234/private?token='+owner,()=>process.exit(29));
return new Promise(()=>{});
}}]};`);
  await assert.rejects(runBrowserBuild({ projectRoot: directory, model: { private: 'NODE_INPUT_PRIVATE' }, chromiumPath: process.execPath, timeoutMs: 5000 }), error => {
    assert(has('BROWSER_BUILD_FAILED')(error));
    assert.match(error.message, /role=node-worker operation=run code=29 signal=null/);
    assert.match(error.message, /NODE_WORKER_STDERR/);
    for (const secret of ['NODE_STDOUT_PRIVATE', 'NODE_INPUT_PRIVATE', '/private?token=', 'role=chromium', 'Selected browser']) assert(!error.message.includes(secret));
    return true;
  });
  await assert.rejects(stat(await readFile(receipt, 'utf8')), { code: 'ENOENT' });
});

for (const phase of ['configure', 'listen', 'close']) test(`Vite ${phase} failure is not a Chromium crash; close retains original failure`, async t => {
  const directory = await mkdtemp(resolve(tmpdir(), 'map-vite-error-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const receipt = resolve(directory, 'profile.txt');
  const behavior = phase === 'configure' ? "await server.close(); throw Error('VITE_CONFIGURE_SENTINEL');"
    : phase === 'listen' ? "server.listen = async () => { throw Error('VITE_LISTEN_SENTINEL'); };"
      : "const close=server.close.bind(server); server.close=async()=>{await close(); throw Error('VITE_CLOSE_SENTINEL');};";
  await writeFile(resolve(directory, 'vite.config.mjs'), `import {writeFileSync} from 'node:fs';
export default {plugins:[{name:'vite-error',async configureServer(server){writeFileSync(${JSON.stringify(receipt)},process.argv[3]);${behavior}}}]};`);
  const x = await fakeBrowser(t, "process.stderr.write('ORIGINAL_CHROMIUM_ERROR', () => process.exit(19));");
  await assert.rejects(runBrowserBuild({ projectRoot: directory, model: {}, chromiumPath: x.executable, timeoutMs: 5000 }), error => {
    assert.match(error.diagnostics.map(row => row.message).join('\n'), new RegExp('VITE_'+phase.toUpperCase()+'_SENTINEL'));
    if (phase === 'close') {
      assert(has('BROWSER_CLEANUP_FAILED')(error)); assert(has('BROWSER_BUILD_FAILED')(error));
      assert.match(error.diagnostics[0].message, /ORIGINAL_CHROMIUM_ERROR/);
      assert(!error.diagnostics.find(row => row.code === 'BROWSER_CLEANUP_FAILED').message.includes('role=chromium'));
    } else for (const marker of ['role=chromium', 'Selected browser']) assert(!error.message.includes(marker));
    return true;
  });
  await assert.rejects(stat(await readFile(receipt, 'utf8')), { code: 'ENOENT' });
  if (phase === 'close') await cleaned(x.receipt);
});

test('bounded collector timeout, cancellation and maxBuffer observables survive formatting', async () => {
  for (const mode of ['timeout', 'cancel', 'maxBuffer']) {
    const controller = new AbortController();
    const job = execFileBounded(process.execPath, ['-e', mode === 'maxBuffer'
      ? "process.stderr.write('BUFFER_SENTINEL'+ 'x'.repeat(4096));setInterval(()=>{},1000)"
      : "process.stderr.write('PROCESS_SENTINEL');setInterval(()=>{},1000)"],
    { timeoutMs: mode === 'timeout' ? 500 : 3000, maxBuffer: mode === 'maxBuffer' ? 256 : 1024, signal: controller.signal });
    const timer = mode === 'cancel' ? setTimeout(() => controller.abort(), 500) : undefined;
    try {
      await assert.rejects(job, error => {
        const message = describeProcessFailure(error, 'node-worker', 'cleanup');
        assert.match(message, mode === 'maxBuffer' ? /code=ERR_CHILD_PROCESS_STDIO_MAXBUFFER/ : /signal=SIGKILL/);
        assert.match(message, mode === 'maxBuffer' ? /BUFFER_SENTINEL/ : /PROCESS_SENTINEL/);
        assert.equal(message.includes('timeout=true'), mode === 'timeout');
        assert.equal(message.includes('cancelled=true'), mode === 'cancel');
        return true;
      });
    } finally { clearTimeout(timer); }
  }
});

test('process formatter excludes non-stderr channels and redacts before bounding', () => {
  const token = 'known-owner-token';
  const message = describeProcessFailure({ code: null, signal: 'SIGABRT', stderr: token+' '+
    'http://localhost:123/a?private=value ws://[::1]:456/b?secret=value '+ '🙂'.repeat(3000),
    stdout: 'STDOUT_SECRET', input: 'PACKET_SECRET', env: { key: 'ENV_SECRET' } }, 'chromium', 'run', [token]);
  for (const secret of [token, '/a?', '/b?', 'STDOUT_SECRET', 'PACKET_SECRET', 'ENV_SECRET']) assert(!message.includes(secret));
  assert.match(message, /code=null signal=SIGABRT/);
  assert.match(message, /truncated/);
  assert(Buffer.byteLength(message.slice(message.indexOf('): ')+3)) <= 8192);
});
