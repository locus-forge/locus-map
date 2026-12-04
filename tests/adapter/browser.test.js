import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { createServer } from 'vite';
import { availablePort, runBrowserUntilResult } from '../../src/authoring/browserSession.mjs';

import { resolveBrowserExecutable } from '../../src/authoring/browserExecutable.mjs';
let chromium;
const cwd = fileURLToPath(new URL('../../', import.meta.url));

async function runPage(server, receivers, path) {
  const profile = mkdtempSync(join(tmpdir(), 'locus-map-adapter-browser-'));
  const resultPath = `/__adapter-result/${randomUUID()}`;
  let accept, refuse;
  const completed = new Promise((resolve, reject) => { accept = resolve; refuse = reject; });
  const receiver = (request, response, next) => {
    if (request.url !== resultPath) return next();
    if (request.method !== 'POST') { response.statusCode = 405; response.end(); return; }
    const chunks = []; let bytes = 0;
    request.on('data', chunk => {
      bytes += chunk.length;
      if (bytes > 20 * 1024 * 1024) { refuse(new Error('Browser test result exceeded 20 MiB.')); request.destroy(); }
      else chunks.push(chunk);
    });
    request.on('error', refuse);
    request.on('end', () => {
      try { const value = JSON.parse(Buffer.concat(chunks).toString('utf8')); response.end('ok'); accept(value); }
      catch (error) { response.statusCode = 400; response.end(); refuse(error); }
    });
  };
  receivers.set(resultPath, receiver);
  try {
    const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
    return await runBrowserUntilResult({ executable: chromium, profile, viewport: {width: 1600, height: 1000},
      timeoutMs: 65000, maxBuffer: 20 * 1024 * 1024, extraArgs: ['--no-sandbox'], completed,
      url: `${origin}${path}?testResult=${encodeURIComponent(resultPath)}` });
  } finally { receivers.delete(resultPath); rmSync(profile, { recursive: true, force: true }); }
}

// Report only a completed page result; asynchronous imports, rendering and font work keep running.
const reportResult = `const endpoint = new URL(location.href).searchParams.get('testResult');
if (endpoint) {
  let sent = false;
  const report = () => {
    const value = document.getElementById('result')?.textContent;
    if (!sent && value && value !== 'pending') { sent = true; fetch(endpoint, {method: 'POST', body: value}); }
  };
  new MutationObserver(report).observe(document.documentElement, {subtree: true, childList: true, characterData: true});
  report();
}`;

test('official Excalidraw 0.18.1 converts, restores, exports and preserves semantic IDs in Chromium', { skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' ? 'Set LOCUS_MAP_BROWSER_TESTS=1 in a Chromium-capable environment.' : false, timeout: 210000 }, async () => {
  chromium = (await resolveBrowserExecutable()).path;
  const receivers = new Map(), port = await availablePort();
  const server = await createServer({root: cwd, logLevel: 'error', server: {host: '127.0.0.1', port, strictPort: true},
    plugins: [{name: 'adapter-page-result', configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const receiver = receivers.get(request.url);
        if (receiver) receiver(request, response, next); else next();
      });
    }, transformIndexHtml() {
      return [{tag: 'script', attrs: {type: 'module'}, children: reportResult, injectTo: 'body'}];
    }}]});
  try {
    await server.listen();
    const result = await runPage(server, receivers, '/tests/adapter/browser.html');
    assert.equal(result.ok, true, JSON.stringify(result, null, 2));
    assert.equal(result.results.length, 4);
    assert.ok(result.results.every(family => family.officialRestore && family.officialSvg));
    const profiles = await runPage(server, receivers, '/tests/adapter/card-profiles-browser.html');
    assert.equal(profiles.ok, true, JSON.stringify(profiles, null, 2));
    const warnings = await runPage(server, receivers, '/tests/app/layout-warnings-browser.html');
    assert.equal(warnings.ok, true, JSON.stringify(warnings, null, 2));
    assert.ok(warnings.visibleFit && warnings.warningPaths && warnings.viewIsolation && warnings.sceneClean && warnings.bundleClean);
    const questionless = await runPage(server, receivers, '/tests/viewer/questionless-browser.html');
    assert.equal(questionless.ok, true, JSON.stringify(questionless, null, 2));
    assert.ok(questionless.pageLessHeading && questionless.noQuestionGap && questionless.linkedTooltip && questionless.noEmptyTooltipTrack);
    const history = await runPage(server, receivers, '/tests/viewer/route-history-browser.html');
    assert.equal(history.ok, true, JSON.stringify(history, null, 2));
    assert.ok(history.officialUndo && history.officialRedo && history.saveReopen);
    const fonts = await runPage(server, receivers, '/tests/viewer/saved-fonts-browser.html');
    assert.equal(fonts.ok, true, JSON.stringify(fonts, null, 2));
    assert.equal(fonts.coldOpens, 2);
    assert.equal(fonts.saveReload, true);
    const path = await runPage(server, receivers, '/tests/viewer/path-browser.html');
    assert.equal(path.ok, true, JSON.stringify(path, null, 2));
    for (const flag of ['emptyClearDisabled', 'foundViaSelects', 'setViaInspector', 'noneMessage', 'sameMessage',
      'alternativesMessage', 'fullCondition', 'relationDetails', 'liveRegionUpdated', 'keyboardOnly',
      'focusVisible', 'inspectorFocusVisible', 'highlightPainted', 'highlightCleared',
      'sceneUnchangedAfterSelection', 'sceneUnchangedAfterClear', 'noPathSceneEmissions', 'svgUnchanged',
      'clearFocus', 'toolbarClearFocus', 'partialStartMessage', 'desktopPanelBounded', 'narrowPanelBounded',
      'panelAvoidsStart', 'stepsCollapsible', 'labelNotStruck', 'liveRegionPersistent',
      'focusAndPathCoexist', 'noRelationEndpointButtons', 'modeClearsPath', 'replacementClearsPath',
      'sceneReplacementClearsPath', 'replacementErrorClearsPath', 'driftClearsPath']) {
      assert.equal(path[flag], true, `Directed path: ${flag}`);
    }
  } finally { server.httpServer?.closeAllConnections(); await server.close(); }
});
