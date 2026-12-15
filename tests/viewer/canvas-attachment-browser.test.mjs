import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { runBrowserUntilResult } from '../../src/authoring/browserSession.mjs';
import { resolveBrowserExecutable } from '../../src/authoring/browserExecutable.mjs';

async function runHarnessScenario({ query = '', viewport }) {
  const owned = await realpath(await mkdtemp(join(tmpdir(), 'map-canvas-attachment-browser-')));
  let receive;
  const server = await createServer({
    root: fileURLToPath(new URL('../..', import.meta.url)),
    logLevel: 'error',
    cacheDir: join(owned, 'cache'),
    publicDir: join(owned, 'public'),
    server: { host: '127.0.0.1', port: 0 },
    plugins: [{
      name: 'canvas-attachment-test-result',
      configureServer(viteServer) {
        viteServer.middlewares.use((request, response, next) => {
          if (request.url !== '/__canvas-attachment-result' || request.method !== 'POST') return next();
          const chunks = [];
          let bytes = 0;
          request.on('data', chunk => {
            bytes += chunk.length;
            if (bytes < 1024 * 1024) chunks.push(chunk);
            else request.destroy();
          });
          request.on('end', () => {
            response.end('ok');
            receive(JSON.parse(Buffer.concat(chunks).toString('utf8')));
          });
        });
      },
      transformIndexHtml() {
        return [{
          tag: 'script',
          attrs: { type: 'module' },
          injectTo: 'body',
          children: `
            let sent = false;
            const report = () => {
              const text = document.querySelector('#result')?.textContent;
              if (!sent && text && text !== 'pending') {
                sent = true;
                fetch('/__canvas-attachment-result', { method: 'POST', body: text });
              }
            };
            new MutationObserver(report).observe(document.documentElement, { subtree: true, childList: true, characterData: true });
            report();
          `,
        }];
      },
    }],
  });
  try {
    await server.listen();
    const executable = (await resolveBrowserExecutable()).path;
    const profile = join(owned, 'profile');
    const completed = new Promise(resolve => { receive = resolve; });
    const suffix = query ? `?${query}` : '';
    const result = await runBrowserUntilResult({
      executable,
      profile,
      viewport,
      timeoutMs: 90_000,
      maxBuffer: 1024 * 1024,
      completed,
      url: `http://127.0.0.1:${server.httpServer.address().port}/tests/viewer/canvas-attachment-browser.html${suffix}`,
    });
    return result;
  } finally {
    server.httpServer?.closeAllConnections();
    await server.close();
    await rm(owned, { recursive: true, force: true });
  }
}

const skip = process.env.LOCUS_MAP_BROWSER_TESTS !== '1' ? 'Set LOCUS_MAP_BROWSER_TESTS=1.' : false;

test('borderless canvas attachments, pop-out editing, child readingTree/drilldown, rejected drawing guard, Escape handling, and detail previews work in standalone viewer', {
  skip,
  timeout: 180_000,
}, async () => {
  const result = await runHarnessScenario({ query: 'mode=standalone', viewport: { width: 1440, height: 1000 } });
  assert.equal(result.ok, true, JSON.stringify(result));
  console.log(JSON.stringify(result));
});

for (const viewport of [
  { width: 390, height: 844 },
  { width: 320, height: 700 },
]) {
  test(`ProjectViewChainViewer embedded canvas pop-out, return, same-route navigation, refresh, and save work at ${viewport.width}x${viewport.height}`, {
    skip,
    timeout: 180_000,
  }, async () => {
    const result = await runHarnessScenario({ query: 'mode=project', viewport });
    assert.equal(result.ok, true, JSON.stringify(result));
    console.log(JSON.stringify(result));
  });
}
