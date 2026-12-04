#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer as createNetServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { createServer as createViteServer } from 'vite';

const { values } = parseArgs({ options: { chromium: { type: 'string' } } });
if (!values.chromium) throw new Error('Usage: node tests/viewer/run-page-note-repair-browser.mjs --chromium PATH');
const projectRoot = resolve(new URL('../..', import.meta.url).pathname), profile = await mkdtemp(join(tmpdir(), 'locus-map-page-note-'));
const availablePort = async () => {
  const server = createNetServer();
  await new Promise((accept, reject) => server.once('error', reject).listen(0, '127.0.0.1', accept));
  const port = server.address().port;
  await new Promise(accept => server.close(accept));
  return port;
};
const debugPort = await availablePort();
const server = await createViteServer({ root: projectRoot, logLevel: 'error', server: { host: '127.0.0.1', port: 0 } });
let browser;
try {
  await server.listen();
  const port = server.httpServer.address().port;
  browser = spawn(resolve(values.chromium), ['--headless', '--disable-gpu', '--disable-dev-shm-usage', '--no-first-run',
    '--no-default-browser-check', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${profile}`,
    `http://127.0.0.1:${port}/tests/viewer/page-note-repair-browser.html`], { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  browser.stderr.on('data', chunk => { if (stderr.length < 8192) stderr += chunk; });
  const deadline = Date.now() + 30_000;
  let target;
  while (Date.now() < deadline && !target) {
    try {
      const tabs = await (await fetch(`http://127.0.0.1:${debugPort}/json`)).json();
      target = tabs.find(tab => tab.url?.includes('page-note-repair-browser.html'));
    } catch {}
    if (!target) await new Promise(accept => setTimeout(accept, 50));
  }
  if (!target?.webSocketDebuggerUrl) throw new Error(`Chromium debugging target did not start. ${stderr}`);
  const socket = new WebSocket(target.webSocketDebuggerUrl), replies = new Map();
  let nextId = 0;
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data), pending = replies.get(message.id);
    if (pending) { replies.delete(message.id); pending(message); }
  });
  await new Promise((accept, reject) => {
    socket.addEventListener('open', accept, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  const command = (method, params = {}) => new Promise(accept => {
    const id = ++nextId; replies.set(id, accept); socket.send(JSON.stringify({ id, method, params }));
  });
  await command('Runtime.enable');
  let text = 'pending';
  while (Date.now() < deadline && text === 'pending') {
    const reply = await command('Runtime.evaluate', { expression: "document.querySelector('#result')?.textContent", returnByValue: true });
    text = reply.result?.result?.value ?? 'pending';
    if (text === 'pending') await new Promise(accept => setTimeout(accept, 50));
  }
  socket.close();
  if (text === 'pending') throw new Error(`Viewer callback case timed out. ${stderr}`);
  const result = JSON.parse(text);
  if (!result.ok) throw new Error(result.error ?? JSON.stringify(result));
  process.stdout.write(`${JSON.stringify(result)}\n`);
} finally {
  browser?.kill('SIGTERM');
  await server.close();
  await rm(profile, { recursive: true, force: true });
}
