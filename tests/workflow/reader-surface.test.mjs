import test from 'node:test';
import assert from 'node:assert/strict';
import fs, { mkdtemp, realpath, mkdir, writeFile, readFile, appendFile, readdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import net from 'node:net';
import { once } from 'node:events';
import { startReaderSurface } from '../../scripts/lib/workflow/reader-surface.mjs';
import { documentText } from '../fixtures/document.mjs';
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function setup(t, timeoutMs = 15000) {
  const root = await realpath(await mkdtemp(resolve(tmpdir(), 'map-reader-worker-')));
  const distDir = resolve(root, 'dist'),
    runDir = resolve(root, 'run');
  await mkdir(distDir);
  await mkdir(resolve(runDir, 'runtime'), { recursive: true });
  await writeFile(resolve(distDir, 'index.html'), '<!doctype html><title>Fixture HTTP consumer</title>');
  const filePath = resolve(root, 'public.json');
  await writeFile(filePath, await documentText());
  await writeFile(resolve(root, 'answer-key.json'), 'private');
  await writeFile(resolve(runDir, 'runtime/journal.ndjson'), '');
  const config = {
    runId: 'fixture-run',
    callId: 'fixture-reader',
    runDir,
    filePath,
    distDir,
    recordPath: resolve(root, 'surface.json'),
    timeoutMs,
  };
  t.after(async () => {
    await appendFile(
      resolve(runDir, 'runtime/journal.ndjson'),
      JSON.stringify({ runId: config.runId, callId: config.callId, kind: 'agent_end' }) + '\n',
    ).catch(() => {});
    await waitClosed(config).catch(() => {});
    await rm(root, { recursive: true, force: true });
  });
  return config;
}
async function waitClosed(config) {
  const until = Date.now() + 6000;
  while (Date.now() < until) {
    const record = JSON.parse(await readFile(config.recordPath, 'utf8'));
    if (['closed', 'failed'].includes(record.state)) return record;
    await delay(40);
  }
  throw new Error('Reader worker did not close within its test deadline.');
}
async function marker(path) {
  const deadline = Date.now() + 6000;
  for (;;) {
    try { await fs.access(path); return; }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (Date.now() >= deadline) throw new Error('Controlled worker did not reach its write barrier.');
    await delay(10);
  }
}
async function holdPublication(t, config, state) {
  await writeFile(config.recordPath + '.hold-state', state);
  const fork = childProcess.fork;
  let child;
  t.mock.method(childProcess, 'fork', (path, args, options) => {
    child = fork(path, args, { ...options,
      execArgv: ['--import', fileURLToPath(new URL('./reader-publication-hook.mjs', import.meta.url))] });
    return child;
  });
  syncBuiltinESMExports();
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });
  return () => child;
}
test('a real worker publishes a complete old or new record during a held closing write', async t => {
  const config = await setup(t);
  await holdPublication(t, config, 'closed');
  await startReaderSurface(config);
  const before = JSON.parse(await readFile(config.recordPath, 'utf8'));
  await writeFile(resolve(config.runDir, 'runtime/result.json'), '{}');
  await marker(config.recordPath + '.held');
  try {
    assert.deepEqual(JSON.parse(await readFile(config.recordPath, 'utf8')), before);
  } finally { await writeFile(config.recordPath + '.release', 'release'); }
  await marker(config.recordPath + '.complete');
  const after = await waitClosed(config);
  assert.equal(after.reason, 'run_terminal');
  assert.equal(after.runId, before.runId);
  assert.equal(after.callId, before.callId);
  assert.equal(after.pid, before.pid);
  assert.equal(after.startedAt, before.startedAt);
  assert.equal(after.expiresAt, before.expiresAt);
  assert.equal(after.url, before.url);
  assert.deepEqual((await readdir(resolve(config.recordPath, '..'))).filter(name => name.endsWith('.tmp')), []);
});
test('closing during a held running publication cannot return a late ready or restore running', async t => {
  const config = await setup(t);
  const child = await holdPublication(t, config, 'running');
  const pending = assert.rejects(startReaderSurface(config), { code: 'READER_START_FAILED' });
  await marker(config.recordPath + '.held');
  process.kill(child().pid, 'SIGTERM');
  await marker(config.recordPath + '.signal-seen');
  await writeFile(config.recordPath + '.release', 'release');
  await pending;
  const record = JSON.parse(await readFile(config.recordPath, 'utf8'));
  assert.equal(record.state, 'failed');
  assert.equal(record.runId, config.runId);
  assert.equal(record.callId, config.callId);
  assert.deepEqual((await readdir(resolve(config.recordPath, '..'))).filter(name => name.endsWith('.tmp')), []);
  await assert.rejects(startReaderSurface(config), { code: 'READER_ALREADY_STARTED' });
});
test('permanently corrupt surface JSON stays a visible consumer failure', async t => {
  const config = await setup(t);
  await writeFile(config.recordPath, '{broken');
  await assert.rejects(waitClosed(config), SyntaxError);
});
test('a failed parent publication rejects with its IO error and original startup cause', async t => {
  const config = await setup(t);
  config.filePath += '.missing';
  t.mock.method(fs, 'rename', async () => { throw Object.assign(new Error('Publication denied'), { code: 'EACCES' }); });
  syncBuiltinESMExports();
  t.after(() => { t.mock.restoreAll(); syncBuiltinESMExports(); });
  await assert.rejects(startReaderSurface(config), error => {
    assert.equal(error.code, 'EACCES');
    assert.equal(error.cause?.code, 'READER_START_FAILED');
    // The real CLI exposes code/message, so both failures must survive in those fields.
    assert.match(error.message, /Publication denied/u);
    assert.ok(error.message.includes(error.cause.message));
    return true;
  });
  assert.deepEqual((await readdir(resolve(config.recordPath, '..'))).filter(name => name.endsWith('.tmp')), []);
  await assert.rejects(startReaderSurface(config), { code: 'READER_ALREADY_STARTED' });
});
test('actual read-only worker closes on reader completion even with an unfinished HTTP connection', async (t) => {
  const config = await setup(t);
  const started = await startReaderSurface(config),
    url = new URL(started.url);
  assert.equal((await fetch(url.origin + '/answer-key.json')).status, 404);
  const api = url.origin + '/api/document' + url.search;
  assert.equal((await fetch(api, { method: 'POST', body: '{}' })).status, 403);
  assert.equal((await (await fetch(api)).json()).readOnly, true);
  await assert.rejects(startReaderSurface(config), { code: 'READER_ALREADY_STARTED' });
  const socket = net.connect(Number(url.port), '127.0.0.1');
  await once(socket, 'connect');
  socket.write('GET / HTTP/1.1\r\n');
  const closed = once(socket, 'close');
  await appendFile(
    resolve(config.runDir, 'runtime/journal.ndjson'),
    JSON.stringify({ runId: config.runId, callId: config.callId, kind: 'agent_end' }) + '\n',
  );
  assert.equal((await waitClosed(config)).reason, 'reader_finished');
  await closed;
  await assert.rejects(fetch(started.url));
});
for (const kind of ['terminal', 'cancel', 'deadline'])
  test(`actual reader worker ends on ${kind}`, async (t) => {
    const config = await setup(t, kind === 'deadline' ? 1000 : 15000);
    await startReaderSurface(config);
    if (kind === 'terminal') await writeFile(resolve(config.runDir, 'runtime/result.json'), '{}');
    if (kind === 'cancel')
      await appendFile(
        resolve(config.runDir, 'runtime/journal.ndjson'),
        JSON.stringify({
          runId: config.runId,
          kind: 'log',
          source: 'runtime',
          message: '[workflow:cancelled] reason=operator',
        }) + '\n',
      );
    assert.equal(
      (await waitClosed(config)).reason,
      { terminal: 'run_terminal', cancel: 'run_cancelled', deadline: 'child_deadline' }[kind],
    );
  });
test('startup failure is finite and leaves a failed attempt instead of a reusable duplicate start', async (t) => {
  const config = await setup(t);
  config.filePath += '.missing';
  await assert.rejects(startReaderSurface(config), { code: 'READER_START_FAILED' });
  assert.equal((await waitClosed(config)).state, 'failed');
  assert.deepEqual((await readdir(resolve(config.recordPath, '..'))).filter(name => name.endsWith('.tmp')), []);
  await assert.rejects(startReaderSurface(config), { code: 'READER_ALREADY_STARTED' });
});
test('startup failure does not race a worker closed publication or leave temporary files', async (t) => {
  const config = await setup(t);
  config.filePath += '.missing';
  await writeFile(config.recordPath + '.hold-state', 'closed');
  const fork = childProcess.fork;
  let safetyKill;
  let forcedKill = false;
  let childRef;
  t.mock.method(childProcess, 'fork', (path, args, options) => {
    const child = fork(path, args, {
      ...options,
      execArgv: ['--import', fileURLToPath(new URL('./reader-publication-hook.mjs', import.meta.url))],
    });
    childRef = child;
    const kill = child.kill.bind(child);
    // Let the worker finish its post-error path naturally; only SIGKILL on a safety timeout if it hangs.
    child.kill = (signal) => {
      if (child.exitCode !== null || child.signalCode !== null) return false;
      clearTimeout(safetyKill);
      safetyKill = setTimeout(() => {
        forcedKill = true;
        kill(signal);
      }, 3000);
      child.once('close', () => clearTimeout(safetyKill));
      return true;
    };
    return child;
  });
  syncBuiltinESMExports();
  t.after(() => {
    clearTimeout(safetyKill);
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });
  await assert.rejects(startReaderSurface(config), { code: 'READER_START_FAILED' });
  assert.equal(forcedKill, false);
  assert.equal(childRef.exitCode, 1);
  assert.equal(childRef.signalCode, null);
  const entries = await readdir(resolve(config.recordPath, '..'));
  assert.deepEqual(entries.filter((name) => name.endsWith('.tmp')), []);
  assert.equal(entries.includes('surface.json.held'), false);
  const record = JSON.parse(await readFile(config.recordPath, 'utf8'));
  assert.equal(record.state, 'failed');
  assert.equal(record.runId, config.runId);
  assert.equal(record.callId, config.callId);
});
test('parent SIGKILL during a held running publication removes the worker temp file', async (t) => {
  const config = await setup(t);
  const child = await holdPublication(t, config, 'running');
  const pending = assert.rejects(startReaderSurface(config), { code: 'READER_PROTOCOL' });
  await marker(config.recordPath + '.held');
  assert.equal((await readdir(resolve(config.recordPath, '..'))).filter((name) => name.endsWith('.tmp')).length, 1);
  // Trigger rejectStart so the parent SIGKILLs the worker mid-publication.
  child().emit('message', { kind: 'unexpected' });
  await pending;
  assert.deepEqual((await readdir(resolve(config.recordPath, '..'))).filter((name) => name.endsWith('.tmp')), []);
  const record = JSON.parse(await readFile(config.recordPath, 'utf8'));
  assert.equal(record.state, 'failed');
  assert.equal(record.runId, config.runId);
  assert.equal(record.callId, config.callId);
});
test('failed parent publication closes its temp handle once and still removes the temp file on close error', async (t) => {
  const config = await setup(t);
  config.filePath += '.missing';
  const originalOpen = fs.open;
  let closeCalls = 0;
  t.mock.method(fs, 'open', async (...args) => {
    const handle = await originalOpen(...args);
    const originalClose = handle.close.bind(handle);
    handle.close = async () => {
      closeCalls += 1;
      await originalClose();
      throw Object.assign(new Error('Close failed'), { code: 'EIO' });
    };
    return handle;
  });
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });
  await assert.rejects(startReaderSurface(config), (error) => {
    assert.equal(error.code, 'EIO');
    assert.equal(error.cause?.code, 'READER_START_FAILED');
    return true;
  });
  assert.equal(closeCalls, 1);
  assert.deepEqual((await readdir(resolve(config.recordPath, '..'))).filter((name) => name.endsWith('.tmp')), []);
});
