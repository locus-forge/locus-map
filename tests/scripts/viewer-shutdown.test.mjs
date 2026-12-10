import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { startMapViewer } from '../../scripts/lib/map-viewer-server.mjs';
import { startOriginalHtmlServer } from '../../scripts/lib/original-html-server.mjs';
import { runOpenMap } from '../../scripts/open-map.mjs';
import { documentText } from '../fixtures/document.mjs';

const openMapScript = fileURLToPath(new URL('../../scripts/open-map.mjs', import.meta.url));

async function createFixture(t) {
  const folder = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'locus-map-shutdown-')));
  t.after(() => fs.rm(folder, { recursive: true, force: true }));
  const distDir = path.join(folder, 'dist');
  await fs.mkdir(distDir);
  await fs.writeFile(path.join(distDir, 'index.html'), '<!doctype html><title>Shutdown Test</title>');
  const filePath = path.join(folder, 'diagram.locus-map.json');
  await fs.writeFile(filePath, await documentText());
  return { folder, distDir, filePath };
}

function keepAliveGet(targetUrl, agent) {
  return new Promise((resolve, reject) => {
    const req = http.get(targetUrl, { agent, headers: { Connection: 'keep-alive' } }, res => {
      res.resume();
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers }));
    });
    req.on('error', reject);
  });
}

async function withTimeout(promise, ms, label) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
        timer.unref();
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function openPreconnectSocket(t, address) {
  const socket = net.createConnection({ host: address.hostname, port: Number(address.port) });
  t.after(() => socket.destroy());
  await withTimeout(new Promise((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('error', reject);
  }), 2000, '0-byte preconnect TCP connect');
  socket.on('error', () => {});
  return socket;
}

function waitForContinue(socket) {
  return withTimeout(new Promise((resolve, reject) => {
    let buffer = '';
    const cleanup = () => {
      socket.off('data', onData);
      socket.off('error', onError);
      socket.off('close', onClose);
    };
    const onData = chunk => {
      buffer += chunk.toString('utf8');
      if (buffer.includes('100 Continue')) {
        cleanup();
        resolve();
      }
    };
    const onError = error => { cleanup(); reject(error); };
    const onClose = () => { cleanup(); reject(new Error('Socket closed before HTTP 100 Continue')); };
    socket.on('data', onData);
    socket.once('error', onError);
    socket.once('close', onClose);
  }), 2000, 'HTTP 100 Continue');
}

async function spawnOpenMap(t, { filePath, distDir, shutdownGraceMs, readOnly = true }) {
  const launcher = `
    import { runOpenMap } from ${JSON.stringify(pathToFileURL(openMapScript).href)};
    const args = ['--document', process.env.TEST_DOC, '--port', '0'];
    if (process.env.TEST_READ_ONLY === '1') args.push('--read-only');
    await runOpenMap(
      args,
      { distDir: process.env.TEST_DIST, shutdownGraceMs: Number(process.env.TEST_GRACE_MS) },
    );
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', launcher], {
    env: {
      ...process.env,
      TEST_DOC: filePath,
      TEST_DIST: distDir,
      TEST_GRACE_MS: String(shutdownGraceMs),
      TEST_READ_ONLY: readOnly ? '1' : '0',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = new Promise(resolve => child.once('exit', resolve));
      child.kill('SIGKILL');
      await withTimeout(exited, 2000, 'open-map SIGKILL cleanup').catch(() => {});
    }
  });

  let stdout = '';
  let stderr = '';
  child.stderr.on('data', chunk => { stderr += chunk; });

  const url = await withTimeout(new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => reject(new Error(`open-map exited early (code=${code}, signal=${signal}): ${stderr}`)));
    child.stdout.on('data', chunk => {
      stdout += chunk;
      const newline = stdout.indexOf('\n');
      if (newline === -1) return;
      const line = stdout.slice(0, newline).trim();
      if (line.startsWith('http://127.0.0.1:')) resolve(line);
    });
  }), 10000, 'open-map startup');

  return { child, url, getStderr: () => stderr };
}

test('startMapViewer.close() resolves promptly while clients hold idle keep-alive and 0-byte preconnect sockets', async t => {
  const { distDir, filePath } = await createFixture(t);
  const viewer = await startMapViewer({ filePath, readOnly: true, distDir });
  const agent = new http.Agent({ keepAlive: true, keepAliveMsecs: 60000 });
  t.after(async () => {
    agent.destroy();
    await viewer.close({ force: true });
  });

  const address = new URL(viewer.url);
  const endpoint = `${address.origin}/api/document?document=${encodeURIComponent(filePath)}`;

  const raw = await keepAliveGet(endpoint, agent);
  assert.equal(raw.status, 200);
  // Confirm an idle keep-alive socket is currently held open in the client pool.
  assert.ok(Object.values(agent.freeSockets).some(list => list.length > 0), 'expected an open keep-alive socket in agent pool');

  // Hold a 0-byte speculative preconnect TCP socket like Chromium opens.
  await openPreconnectSocket(t, address);

  const fetched = await fetch(endpoint);
  assert.equal(fetched.status, 200);
  await fetched.json();

  const started = Date.now();
  await withTimeout(viewer.close(), 1200, 'startMapViewer.close() with keep-alive and 0-byte preconnect sockets');
  assert.ok(Date.now() - started < 1200, 'close() should not wait for keepAliveTimeout or headersTimeout');
});

test('startMapViewer.close() preserves an active request until upgraded to force', async t => {
  const { distDir, filePath } = await createFixture(t);
  const viewer = await startMapViewer({ filePath, distDir });
  const address = new URL(viewer.url);
  const token = new URLSearchParams(address.hash.slice(1)).get('write');
  const query = `/api/document?document=${encodeURIComponent(filePath)}`;

  const socket = net.createConnection({ host: address.hostname, port: Number(address.port) });
  t.after(async () => {
    socket.destroy();
    await viewer.close({ force: true });
  });

  await withTimeout(new Promise((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('error', reject);
  }), 2000, 'raw TCP connect');
  socket.on('error', () => {});

  // Wait for HTTP 100 Continue so the server has deterministically accepted and entered the POST handler.
  const continued = waitForContinue(socket);
  socket.write([
    `POST ${query} HTTP/1.1`,
    `Host: ${address.host}`,
    `Origin: ${address.origin}`,
    'Content-Type: application/json',
    `X-Locus-Write: ${token}`,
    'X-Locus-Revision: rev',
    'Expect: 100-continue',
    'Content-Length: 100',
    'Connection: keep-alive',
    '',
    '',
  ].join('\r\n'));
  await continued;
  socket.write('{');

  let settled = false;
  const firstClose = viewer.close().then(() => { settled = true; });
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(settled, false, 'non-forced close() must not immediately kill an active in-flight request');

  const upgraded = viewer.close({ force: true });
  await withTimeout(Promise.all([firstClose, upgraded]), 1500, 'upgraded forced close()');
  assert.equal(settled, true);
});

test('open-map.mjs exits cleanly and promptly on SIGTERM while clients hold idle keep-alive and 0-byte preconnect sockets', { skip: process.platform === 'win32' }, async t => {
  const { distDir, filePath } = await createFixture(t);
  const { child, url, getStderr } = await spawnOpenMap(t, { filePath, distDir, shutdownGraceMs: 1500 });
  const agent = new http.Agent({ keepAlive: true, keepAliveMsecs: 60000 });
  t.after(() => agent.destroy());

  const address = new URL(url);
  const endpoint = `${address.origin}/api/document?document=${encodeURIComponent(filePath)}`;

  const raw = await keepAliveGet(endpoint, agent);
  assert.equal(raw.status, 200);
  assert.ok(Object.values(agent.freeSockets).some(list => list.length > 0), 'expected an open keep-alive socket');

  // Hold a 0-byte speculative preconnect TCP socket alongside the idle keep-alive pool.
  await openPreconnectSocket(t, address);

  const fetched = await fetch(endpoint);
  assert.equal(fetched.status, 200);
  await fetched.json();

  const exited = new Promise(resolve => child.once('exit', (code, signal) => resolve({ code, signal })));
  const started = Date.now();
  child.kill('SIGTERM');

  const result = await withTimeout(exited, 2000, 'open-map SIGTERM exit with keep-alive and 0-byte preconnect sockets');
  assert.equal(result.code, 0, `expected exit code 0, stderr: ${getStderr()}`);
  assert.equal(result.signal, null);
  assert.ok(Date.now() - started < 1200, 'idle keep-alive and 0-byte preconnect sockets should close immediately before the 1500ms force grace timer');
});

test('open-map.mjs force-closes stalled active sockets after the shutdown grace period on SIGTERM', { skip: process.platform === 'win32' }, async t => {
  const { distDir, filePath } = await createFixture(t);
  const { child, url, getStderr } = await spawnOpenMap(t, { filePath, distDir, shutdownGraceMs: 250, readOnly: false });
  const address = new URL(url);
  const token = new URLSearchParams(address.hash.slice(1)).get('write');

  const socket = net.createConnection({ host: address.hostname, port: Number(address.port) });
  t.after(() => socket.destroy());
  await withTimeout(new Promise((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('error', reject);
  }), 2000, 'raw TCP connect');
  socket.on('error', () => {});

  // Wait for HTTP 100 Continue so the server is deterministically waiting on the incomplete POST body.
  const continued = waitForContinue(socket);
  socket.write([
    `POST /api/document?document=${encodeURIComponent(filePath)} HTTP/1.1`,
    `Host: ${address.host}`,
    `Origin: ${address.origin}`,
    'Content-Type: application/json',
    `X-Locus-Write: ${token}`,
    'X-Locus-Revision: rev',
    'Expect: 100-continue',
    'Content-Length: 100',
    '',
    '',
  ].join('\r\n'));
  await continued;
  socket.write('{');

  const exited = new Promise(resolve => child.once('exit', (code, signal) => resolve({ code, signal })));
  const started = Date.now();
  child.kill('SIGTERM');

  const result = await withTimeout(exited, 2500, 'open-map SIGTERM exit with stalled request');
  const elapsed = Date.now() - started;
  assert.equal(result.code, 0, `expected exit code 0, stderr: ${getStderr()}`);
  assert.equal(result.signal, null);
  assert.ok(elapsed >= 200, `expected shutdown to respect grace period before force-closing (elapsed=${elapsed}ms)`);
});

test('runOpenMap() detaches SIGINT and SIGTERM listeners once viewer.close() settles', async t => {
  const { distDir, filePath } = await createFixture(t);
  const sigintBefore = process.listenerCount('SIGINT');
  const sigtermBefore = process.listenerCount('SIGTERM');
  const viewer = await runOpenMap(['--document', filePath, '--read-only', '--port', '0'], { distDir });
  t.after(() => viewer.close({ force: true }));

  assert.equal(process.listenerCount('SIGINT'), sigintBefore + 1);
  assert.equal(process.listenerCount('SIGTERM'), sigtermBefore + 1);

  await withTimeout(viewer.close(), 1500, 'runOpenMap viewer.close()');
  assert.equal(process.listenerCount('SIGINT'), sigintBefore);
  assert.equal(process.listenerCount('SIGTERM'), sigtermBefore);
});

test('startOriginalHtmlServer.close() resolves promptly while a client holds an idle keep-alive socket', async t => {
  const htmlServer = await startOriginalHtmlServer(async () => '<!doctype html><p>Report</p>');
  const agent = new http.Agent({ keepAlive: true, keepAliveMsecs: 60000 });
  t.after(async () => {
    agent.destroy();
    await htmlServer.close();
  });

  const links = htmlServer.links('map', [['file', 'r1', 'source.html']], 'proj', 'Project');
  const res = await keepAliveGet(links['file:r1'], agent);
  assert.equal(res.status, 200);
  assert.ok(Object.values(agent.freeSockets).some(list => list.length > 0), 'expected an open keep-alive socket');

  await withTimeout(htmlServer.close(), 1500, 'startOriginalHtmlServer.close() with keep-alive');
});
