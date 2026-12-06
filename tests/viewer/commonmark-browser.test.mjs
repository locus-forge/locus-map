import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { runBrowserUntilResult } from '../../src/authoring/browserSession.mjs';
import { resolveBrowserExecutable } from '../../src/authoring/browserExecutable.mjs';
import { compileDiagramSource } from '../../src/authoring/diagramSource.js';
import { savedTaskFixture } from '../tasks/saved-document-fixture.mjs';
import { gardenSource } from '../../examples/compact-tree/map.mjs';

test('CommonMark, legacy Inspectors and reading companions work in the official browser viewer', {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' ? 'Set LOCUS_MAP_BROWSER_TESTS=1.' : false, timeout: 380_000,
}, async () => {
  const owned = await realpath(await mkdtemp(join(tmpdir(), 'map-commonmark-browser-')));
  let receive, taskFixture;
  const server = await createServer({ root: fileURLToPath(new URL('../..', import.meta.url)), logLevel: 'error',
    cacheDir: join(owned, 'cache'), publicDir: join(owned, 'public'), server: { host: '127.0.0.1', port: 0 },
    plugins: [{ name: 'commonmark-test-result', configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.url === '/__task-fixture' && request.method === 'GET') {
          response.setHeader('content-type', 'application/json');
          response.end(JSON.stringify(taskFixture));
          return;
        }
        if (request.url === '/__garden-tree' && request.method === 'GET') {
          response.setHeader('content-type', 'application/json');
          response.end(JSON.stringify(compileDiagramSource(gardenSource())));
          return;
        }
        if (request.url !== '/__commonmark-result' || request.method !== 'POST') return next();
        const chunks = []; let bytes = 0;
        request.on('data', chunk => { bytes += chunk.length; if (bytes < 1024 * 1024) chunks.push(chunk); else request.destroy(); });
        request.on('end', () => { response.end('ok'); receive(JSON.parse(Buffer.concat(chunks).toString('utf8'))); });
      });
    }, transformIndexHtml() { return [{ tag: 'script', attrs: { type: 'module' }, injectTo: 'body', children: `
      let sent=false; const report=()=>{const text=document.querySelector('#result')?.textContent;
        if(!sent&&text&&text!=='pending'){sent=true;fetch('/__commonmark-result',{method:'POST',body:text});}};
      new MutationObserver(report).observe(document.documentElement,{subtree:true,childList:true,characterData:true});report();` }]; } }],
  });
  try {
    taskFixture = await savedTaskFixture(owned);
    await server.listen();
    const executable = (await resolveBrowserExecutable()).path;
    for (const [index, page] of ['reading-table-browser', 'reading-table-browser?narrow', 'reading-tree-browser', 'commonmark-browser', 'inspector-browser'].entries()) {
      const profile = join(owned, 'profile-' + index), completed = new Promise(resolve => { receive = resolve; });
      const result = await runBrowserUntilResult({ executable, profile, viewport: { width: page.endsWith('?narrow') ? 700 : 1600, height: 1000 }, timeoutMs: 70_000,
        maxBuffer: 1024 * 1024, completed, url: `http://127.0.0.1:${server.httpServer.address().port}/tests/viewer/${page.replace('-browser', '-browser.html')}` });
      assert.equal(result.ok, true, JSON.stringify(result));
      console.log(JSON.stringify({ page, ...result }));
    }
  } finally { server.httpServer?.closeAllConnections(); await server.close(); await rm(owned, { recursive: true, force: true }); }
});
