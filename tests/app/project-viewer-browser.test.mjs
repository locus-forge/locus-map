import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'vite';
import { runBrowserUntilResult } from '../../src/authoring/browserSession.mjs';
import { resolveBrowserExecutable } from '../../src/authoring/browserExecutable.mjs';

test('project navigation uses the official editor, keeps the source on failure, and binds Save to the active file', {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' ? 'Set LOCUS_MAP_BROWSER_TESTS=1.' : false,
  timeout: 170_000,
}, async () => {
  const owned = await realpath(await mkdtemp(join(tmpdir(), 'map-project-browser-')));
  let receive;

  let fixture;
  const server = await createServer({
    logLevel: 'error', cacheDir: join(owned, 'cache'), server: { host: '127.0.0.1', port: 0 },
    plugins: [{ name: 'project-browser-test-fixture', configureServer(vite) {
      const receiveJson = accept => (request, response) => {
        request.setEncoding('utf8');
        let result = '';
        request.on('data', chunk => { result += chunk; });
        request.on('end', () => { accept(JSON.parse(result)); response.end(); });
      };
      vite.middlewares.use('/__project-result', receiveJson(value => receive(value)));
      vite.middlewares.use('/__project-fixture', receiveJson(value => { fixture = value; }));
      vite.middlewares.use('/api/project', (request, response) => {
        const address = new URL(request.url, 'http://localhost');
        const map = address.searchParams.get('map');
        const member = fixture.catalog.documents.find(item => item.id === map);
        response.setHeader('Content-Type', 'application/json');
        if (!map) response.end(JSON.stringify(fixture.catalog));
        else response.end(JSON.stringify({
          project: fixture.catalog.project, map, relativePath: member.relativePath, revision: '1', bundle: fixture.bundle,
          readOnly: address.pathname !== '/open' || request.headers['x-locus-write'] !== 'regression-token',
        }));
      });
    }, transformIndexHtml(_html, context) {
      if (context.path === '/index.html') return [{
        tag: 'script', attrs: { type: 'module', src: '/tests/app/project-viewer-browser.jsx' }, injectTo: 'body',
      }];
    } }],
  });
  try {
    await server.listen();
    const { port } = server.httpServer.address();
    const executable = (await resolveBrowserExecutable()).path;
    for (const viewport of [{ width: 320, height: 760 }, { width: 390, height: 844 }, { width: 440, height: 844 }, { width: 1440, height: 1000 }]) {
      const completed = new Promise(resolve => { receive = resolve; });
      const result = await runBrowserUntilResult({
        executable, profile: join(owned, 'profile-' + viewport.width), viewport, timeoutMs: 150_000, maxBuffer: 1024 * 1024,
        completed, url: `http://127.0.0.1:${port}/tests/app/project-viewer-browser.html`,
      });
      assert.equal(result.ok, true, JSON.stringify({ viewport, ...result }));
    }
  } finally {
    server.httpServer?.closeAllConnections();
    await server.close();
    await rm(owned, { recursive: true, force: true });
  }
});
