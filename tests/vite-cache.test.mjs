import test from 'node:test';
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const entryPlugin = name => ({
  name,
  resolveId(id) { if (id === '/cache-entry.js') return id; },
  load(id) { if (id === '/cache-entry.js') return "import React from 'react'; export default React;"; },
});
const options = name => ({
  // Intentionally load the root vite.config.js; Vite merges its include list with this one.
  root, logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, preTransformRequests: false },
  optimizeDeps: { noDiscovery: true, include: ['react'] },
  plugins: [entryPlugin(name)],
});
async function readReact(server) {
  const entry = await server.transformRequest('/cache-entry.js');
  const url = entry.code.match(/from "([^"]+react\.js\?v=[^"]+)"/u)?.[1];
  assert.ok(url, entry.code);
  const response = await fetch(`http://127.0.0.1:${server.httpServer.address().port}${url}`);
  assert.equal(response.status, 200, await response.text());
}

test('concurrent Vite servers keep live optimized imports and clean only their own cache', { timeout: 60_000 }, async t => {
  const first = await createServer(options('first-cache-consumer'));
  let second, secondListening, releaseOptimization, optimizationStarted;
  const heldOptimization = new Promise(resolve => { releaseOptimization = resolve; });
  const started = new Promise(resolve => { optimizationStarted = resolve; });
  // Release held resources on timeout as well, so the runner can actually exit.
  t.signal.addEventListener('abort', () => { releaseOptimization(); optimizationStarted(); }, { once: true });
  try {
    await first.listen();
    await access(join(first.config.cacheDir, 'deps/react.js'));
    const secondOptions = options('second-cache-consumer');
    // Hold the second optimizer where a real slow cold start leaves its cache empty.
    secondOptions.optimizeDeps.esbuildOptions = { plugins: [{
      name: 'hold-second-optimizer',
      setup(build) { build.onStart(async () => { optimizationStarted(); await heldOptimization; }); },
    }] };
    second = await createServer(secondOptions);
    secondListening = second.listen();
    await started;
    await readReact(first);
    releaseOptimization();
    await secondListening;
    await readReact(second);
    await first.close();
    await readReact(second);
    await assert.rejects(access(first.config.cacheDir), { code: 'ENOENT' });
  } finally {
    releaseOptimization();
    await secondListening;
    first.httpServer?.closeAllConnections();
    second?.httpServer?.closeAllConnections();
    await Promise.all([first.close(), second?.close()]);
  }
  await assert.rejects(access(second.config.cacheDir), { code: 'ENOENT' });
});
