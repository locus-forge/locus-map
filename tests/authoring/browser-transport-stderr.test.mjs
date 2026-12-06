import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { runBrowserBuild, describeProcessFailure } from '../../src/authoring/browserBuild.mjs';
import { execFileBounded } from '../../src/authoring/boundedProcess.mjs';
import { root, has, fakeBrowser, cleaned } from '../helpers/fake-browser-transport.mjs';

// Synthetic processes exercise the actual transport; none of these results prove rendering.
for (const exitCode of [0, 23]) test(`actual transport preserves Chromium stderr and exit ${exitCode}`, async t => {
  const x = await fakeBrowser(t, `
const {readFile} = await import('node:fs/promises');
const profile = process.argv.find(value => value.startsWith('--user-data-dir=')).slice('--user-data-dir='.length);
const owner = JSON.parse(await readFile(profile+'/.locus-map-owner.json', 'utf8')).ownerToken;
process.stdout.write('PRIVATE_STDOUT_PACKET_SENTINEL');
process.stderr.write('CHROMIUM_STDERR_SENTINEL '+owner+' '+url.searchParams.get('build')+' '+String(url));
process.exit(${exitCode});`);
  await assert.rejects(runBrowserBuild({ projectRoot: root, model: { private: 'PRIVATE_INPUT_SENTINEL' }, chromiumPath: x.executable, timeoutMs: 10000 }), error => {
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
  await assert.rejects(runBrowserBuild({ projectRoot: root, model: {}, chromiumPath: x.executable, timeoutMs: 10000 }), error => {
    assert(has('BROWSER_BUILD_FAILED')(error));
    const message = error.diagnostics[0].message;
    const excerpt = message.slice(message.indexOf('): ') + 3);
    assert.equal(Buffer.byteLength(excerpt), expectedBytes);
    assert.equal(message.includes('truncated'), truncated);
    assert.equal(message.includes(', empty'), name === 'empty');
    assert(!excerpt.includes('\uFFFD'));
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
  await assert.rejects(runBrowserBuild({ projectRoot: directory, model: { private: 'NODE_INPUT_PRIVATE' }, chromiumPath: process.execPath, timeoutMs: 10000 }), error => {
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
  await assert.rejects(runBrowserBuild({ projectRoot: directory, model: {}, chromiumPath: x.executable, timeoutMs: 10000 }), error => {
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
