import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { startMapViewer } from '../../scripts/lib/map-viewer-server.mjs';
import { resolveBrowserExecutable } from '../../src/authoring/browserExecutable.mjs';
import { buildDiagram } from '../../src/authoring/buildDiagram.mjs';
import { loadChainBundle, saveChainBundle } from '../../src/bundle/chain.js';

const drawRequire = createRequire(import.meta.resolve('@locus-forge/locus-draw/package.json'));

const INTERACTIVE_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Interactive Benchmark Report</title>
  <style>
    @font-face {
      font-family: 'InlineDataFont';
      src: url('data:font/woff2;base64,d09GMgABAAAAAA==') format('woff2');
    }
    body {
      margin: 0;
      padding: 20px;
      background: rgb(244, 248, 252);
      color: #16273a;
      font-family: 'InlineDataFont', system-ui, sans-serif;
    }
    .tabs { display: flex; gap: 8px; margin-bottom: 12px; }
    .panel[hidden] { display: none; }
    canvas { display: block; margin-top: 12px; border: 1px solid #cbd5e1; }
  </style>
</head>
<body>
  <h1>Interactive Benchmark Report</h1>
  <div class="tabs" role="tablist">
    <button id="tab-overview" type="button" role="tab" aria-selected="true">Overview</button>
    <button id="tab-details" type="button" role="tab" aria-selected="false">Details</button>
  </div>
  <section id="panel-overview" class="panel">
    <button id="increment" type="button">Count clicks</button>
    <output id="count">0</output>
    <canvas id="chart" width="120" height="40"></canvas>
  </section>
  <section id="panel-details" class="panel" hidden>
    <p id="details-text">Interactive tab panel rendered.</p>
  </section>
  <script>
    const countEl = document.getElementById('count');
    let clicks = 0;
    document.getElementById('increment').addEventListener('click', () => {
      clicks += 1;
      countEl.textContent = String(clicks);
    });
    const tabOverview = document.getElementById('tab-overview');
    const tabDetails = document.getElementById('tab-details');
    const panelOverview = document.getElementById('panel-overview');
    const panelDetails = document.getElementById('panel-details');
    tabDetails.addEventListener('click', () => {
      tabOverview.setAttribute('aria-selected', 'false');
      tabDetails.setAttribute('aria-selected', 'true');
      panelOverview.hidden = true;
      panelDetails.hidden = false;
    });
    tabOverview.addEventListener('click', () => {
      tabOverview.setAttribute('aria-selected', 'true');
      tabDetails.setAttribute('aria-selected', 'false');
      panelOverview.hidden = false;
      panelDetails.hidden = true;
    });
    const canvas = document.getElementById('chart');
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#2563eb';
    ctx.fillRect(10, 10, 80, 20);
  </script>
</body>
</html>
`;

async function syncOopifCompositor(page, frame) {
  // Wait for both OOPIF and parent compositors to commit so Chromium's hit-test surface routes clicks deterministically.
  await frame.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

async function openCardFromPicker(page, nodeId) {
  const optionsSummary = page.locator('.lm-settings > summary');
  const details = page.locator('.lm-settings');
  if (!(await details.evaluate(el => el.open))) await optionsSummary.click();
  await page.getByLabel('Inspect a diagram item').selectOption(`node:${nodeId}`);
}

test('HTML preview and standalone tab enforce opaque sandbox, CSP isolation, frame-src navigation locks, and clean teardown', {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' && 'Set LOCUS_MAP_BROWSER_TESTS=1 after npm run build.',
  timeout: 180_000,
}, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'map-html-preview-')));
  let viewer, browser, context;
  t.after(async () => {
    try {
      await context?.close();
      await browser?.close();
      await viewer?.close({ force: true });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  await mkdir(join(root, 'reports'), { recursive: true });
  await writeFile(join(root, 'reports', 'interactive.html'), INTERACTIVE_HTML);
  const sourcePath = join(root, 'report-map.mjs');
  await writeFile(sourcePath, `export default {
    schemaVersion: 1, id: 'report-map', title: 'Report Map', profile: 'editorial-v5', layout: { mode: 'auto' },
    nodes: [
      { id: 'report-card', label: 'Benchmark Report', kind: 'component',
        body: 'Author note for the interactive HTML benchmark.',
        materials: [{ sourcePath: 'reports/interactive.html' }] },
      { id: 'other-card', label: 'Secondary Service', kind: 'component',
        body: 'Second node used to verify iframe teardown on card switch.' },
    ],
    relations: [
      { id: 'r1', from: 'report-card', to: 'other-card', label: 'informs' },
    ],
  };`);

  const built = await buildDiagram({ sourcePath, sourceRoot: root, outputDir: join(root, 'build') });
  const loaded = await loadChainBundle(await readFile(built.bundlePath));
  const { model, chain, scenes } = loaded;
  const filePath = join(root, 'saved.locus-map.json');
  await writeFile(filePath, await saveChainBundle({ model, chain, scenes, baselineScenes: scenes }));

  viewer = await startMapViewer({ filePath, sourceRoot: root });
  const viewerOrigin = new URL(viewer.url).origin;
  const executablePath = (await resolveBrowserExecutable()).path;
  browser = await drawRequire('playwright-core').chromium.launch({
    executablePath,
    args: ['--disable-gpu', '--use-mock-keychain'],
  });
  context = await browser.newContext({ viewport: { width: 1440, height: 920 } });
  context.setDefaultTimeout(12_000);

  const page = await context.newPage();
  page.on('pageerror', error => t.diagnostic(error.stack));
  await page.addInitScript(() => {
    window.__parentCspViolations = [];
    document.addEventListener('securitypolicyviolation', event => {
      window.__parentCspViolations.push({
        directive: event.effectiveDirective || event.violatedDirective,
        blockedURI: event.blockedURI,
      });
    });
  });

  const externalRequests = [];
  context.on('request', request => {
    if (request.url().startsWith('https://example.com')) {
      externalRequests.push(request.url());
    }
  });

  await page.goto(viewer.url);
  await page.getByLabel('Inspect a diagram item').waitFor({ state: 'attached' });
  await page.waitForFunction(() => {
    const hint = document.querySelector('.lm-hint');
    return Boolean(hint && !hint.textContent.includes('Loading diagram'));
  });

  // 1. Opening a node with an HTML material opens Inspector lazily (no auto-mounted iframe).
  await openCardFromPicker(page, 'report-card');
  const inspector = page.locator('.lm-inspector[data-semantic-id="report-card"]');
  await inspector.waitFor({ state: 'visible' });
  assert.equal(await page.locator('.lm-html-preview').count(), 0, 'opening a node must not auto-open HtmlPreview');
  assert.equal(await page.locator('iframe').count(), 0, 'opening a node must not auto-mount any iframe');

  const previewButton = inspector.locator('[data-html-preview-action]');
  await previewButton.waitFor({ state: 'visible' });
  assert.match(await previewButton.textContent(), /^Preview HTML · \d/u);
  const bodyOpenLink = inspector.locator('.lm-html-open-browser');
  assert.equal(await bodyOpenLink.getAttribute('target'), '_blank');
  assert.equal(await bodyOpenLink.getAttribute('rel'), 'noopener noreferrer');
  const canonicalShellHref = await bodyOpenLink.getAttribute('href');
  assert.match(
    canonicalShellHref,
    /^\/html\/[a-z0-9][a-z0-9_-]*\/reports\/interactive\.html\?t=[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/u,
  );

  // 2. Clicking Preview HTML mounts <iframe src="/html-frame/..." sandbox="allow-scripts"> and runs interactive JS.
  await previewButton.click();
  const htmlDialog = page.locator('.lm-html-preview');
  await htmlDialog.waitFor({ state: 'visible' });
  const iframe = htmlDialog.locator('iframe.lm-html-preview-frame');
  await iframe.waitFor({ state: 'attached' });
  assert.equal(await iframe.getAttribute('sandbox'), 'allow-scripts', 'iframe must strictly set sandbox="allow-scripts" only');
  assert.equal(await iframe.getAttribute('referrerpolicy'), 'no-referrer');
  const canonicalFrameHref = await iframe.getAttribute('src');
  assert.match(
    canonicalFrameHref,
    /^\/html-frame\/[a-z0-9][a-z0-9_-]*\/reports\/interactive\.html\?t=[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{43}$/u,
  );
  await htmlDialog.locator('.lm-html-preview-stage[aria-busy="false"]').waitFor();

  const iframeHandle = await iframe.elementHandle();
  const frame = await iframeHandle.contentFrame();
  assert.ok(frame, 'sandboxed iframe must have an accessible Playwright contentFrame');
  await syncOopifCompositor(page, frame);

  // Verify inline CSS, canvas rendering, interactive clicks, and tab switching.
  const initialRender = await frame.evaluate(() => {
    const bg = getComputedStyle(document.body).backgroundColor;
    const canvas = document.getElementById('chart');
    const pixel = canvas.getContext('2d').getImageData(20, 20, 1, 1).data;
    return { bg, pixel: [...pixel], count: document.getElementById('count').textContent };
  });
  assert.equal(initialRender.bg, 'rgb(244, 248, 252)', 'inline CSS must apply inside sandboxed iframe');
  assert.ok(initialRender.pixel[2] > 200 && initialRender.pixel[3] === 255, 'inline canvas drawing must execute');
  assert.equal(initialRender.count, '0');

  await frame.locator('#increment').click();
  await frame.locator('#increment').click();
  assert.equal(await frame.locator('#count').textContent(), '2', 'interactive click handler must update DOM state');

  await frame.locator('#tab-details').click();
  await frame.locator('#panel-details').waitFor({ state: 'visible' });
  assert.equal(await frame.locator('#details-text').textContent(), 'Interactive tab panel rendered.');

  // 3. Standalone "Open in browser ↗" tab opens the zero-JS wrapper shell with frame-src isolation.
  const [standaloneTab] = await Promise.all([
    context.waitForEvent('page'),
    htmlDialog.locator('.lm-html-preview-open').click(),
  ]);
  await standaloneTab.waitForLoadState('load');
  assert.equal(new URL(standaloneTab.url()).origin, viewerOrigin);
  assert.equal(new URL(standaloneTab.url()).pathname + new URL(standaloneTab.url()).search, canonicalShellHref);
  assert.equal(await standaloneTab.title(), 'Interactive Benchmark Report');
  const shellIframe = standaloneTab.locator('iframe');
  assert.equal(await shellIframe.getAttribute('sandbox'), 'allow-scripts');
  assert.equal(await shellIframe.getAttribute('referrerpolicy'), 'no-referrer');
  assert.equal(await shellIframe.getAttribute('src'), canonicalFrameHref);
  const standaloneFrame = await (await shellIframe.elementHandle()).contentFrame();
  assert.ok(standaloneFrame, 'standalone wrapper shell must mount sandboxed iframe');
  await syncOopifCompositor(standaloneTab, standaloneFrame);
  await standaloneFrame.locator('#increment').click();
  assert.equal(await standaloneFrame.locator('#count').textContent(), '1', 'standalone tab must execute interactive JS');

  // Verify self-navigation from inside the standalone tab's report is blocked by the shell's frame-src CSP.
  const shellCspViolations = [];
  await standaloneTab.evaluate(() => {
    window.__shellViolations = [];
    document.addEventListener('securitypolicyviolation', event => {
      window.__shellViolations.push(event.effectiveDirective || event.violatedDirective);
    });
  });
  await standaloneFrame.evaluate(() => { setTimeout(() => { window.location.href = 'https://example.com/'; }, 0); });
  await standaloneTab.waitForFunction(() => window.__shellViolations.some(d => d.startsWith('frame-src')));
  shellCspViolations.push(...await standaloneTab.evaluate(() => window.__shellViolations));
  assert.ok(shellCspViolations.some(d => d.startsWith('frame-src')));
  assert.notEqual(standaloneFrame.url(), 'https://example.com/', 'standalone tab iframe must not navigate externally');
  await standaloneTab.close();

  // Direct top-level document navigation to /html-frame/... must be refused with 404.
  const directFrameTab = await context.newPage();
  const directFrameRes = await directFrameTab.goto(`${viewerOrigin}${canonicalFrameHref}`);
  assert.equal(directFrameRes.status(), 404, 'direct top-level browser navigation to /html-frame/ must return 404');
  await directFrameTab.close();

  // 4. Security isolation checks inside the live sandboxed iframe (including eval and blob: worker CSP inheritance).
  const isolation = await frame.evaluate(async () => {
    const violations = [];
    document.addEventListener('securitypolicyviolation', event => {
      violations.push({
        directive: event.effectiveDirective || event.violatedDirective,
        blockedURI: event.blockedURI,
      });
    });

    let parentDocError = null;
    try { void window.parent.document; } catch (error) { parentDocError = error.name; }

    let cookieError = null;
    try { void document.cookie; } catch (error) { cookieError = error.name; }

    let localStorageError = null;
    try { void window.localStorage; } catch (error) { localStorageError = error.name; }

    let runtimeFetchBlocked = false;
    try { await fetch('/api/runtime'); } catch { runtimeFetchBlocked = true; }

    let externalFetchBlocked = false;
    try { await fetch('https://example.com/'); } catch { externalFetchBlocked = true; }

    // Verify unsafe-eval works for WebGL shader libs (e.g., Plotly regl) while staying confined.
    const evalResult = new Function('return 42')();

    // Verify blob: worker runs and inherits connect-src 'none'.
    const workerResult = await new Promise(resolve => {
      const blob = new Blob([`
        self.onmessage = async () => {
          let blocked = false;
          try { await fetch('https://example.com/'); } catch { blocked = true; }
          self.postMessage({ origin: self.origin, blocked });
        };
      `], { type: 'text/javascript' });
      const url = URL.createObjectURL(blob);
      const worker = new Worker(url);
      worker.onmessage = event => { worker.terminate(); URL.revokeObjectURL(url); resolve(event.data); };
      worker.onerror = () => { worker.terminate(); URL.revokeObjectURL(url); resolve({ error: true }); };
      worker.postMessage('go');
    });

    await new Promise(resolve => setTimeout(resolve, 100));
    return {
      origin: window.origin,
      parentDocError,
      cookieError,
      localStorageError,
      runtimeFetchBlocked,
      externalFetchBlocked,
      evalResult,
      workerResult,
      violations,
    };
  });

  assert.equal(isolation.origin, 'null', 'sandboxed iframe must have opaque origin "null"');
  assert.equal(isolation.parentDocError, 'SecurityError', 'window.parent.document access must throw SecurityError');
  assert.equal(isolation.cookieError, 'SecurityError', 'document.cookie access must throw SecurityError');
  assert.equal(isolation.localStorageError, 'SecurityError', 'localStorage access must throw SecurityError');
  assert.equal(isolation.runtimeFetchBlocked, true, 'fetch("/api/runtime") must be blocked');
  assert.equal(isolation.externalFetchBlocked, true, 'fetch("https://example.com/") must be blocked');
  assert.equal(isolation.evalResult, 42, 'unsafe-eval must work inside opaque sandbox for WebGL libraries');
  assert.deepEqual(isolation.workerResult, { origin: 'null', blocked: true }, 'blob: worker must run in opaque origin and inherit connect-src none');
  const connectViolations = isolation.violations.filter(item => item.directive.startsWith('connect-src'));
  assert.ok(connectViolations.length >= 2, `expected CSP connect-src violations for both fetches, got ${JSON.stringify(isolation.violations)}`);

  // Attempting iframe self-navigation to "/" is blocked by parent CSP frame-src <origin>/html-frame/.
  await page.evaluate(() => { window.__parentCspViolations = []; });
  await frame.evaluate(() => { setTimeout(() => { window.location.href = '/'; }, 0); });
  await page.waitForFunction(() => window.__parentCspViolations.some(v => v.directive.startsWith('frame-src')));
  assert.notEqual(frame.url(), `${viewerOrigin}/`, 'iframe self-navigation to "/" must not commit');

  // 5a. Even after interacting inside the iframe (focus inside opaque OOPIF), Close button unmounts iframe and restores focus.
  await htmlDialog.locator('button[aria-label="Close HTML preview"]').click();
  await htmlDialog.waitFor({ state: 'detached' });
  assert.equal(await page.locator('iframe').count(), 0, 'closing HtmlPreview must unmount the iframe');
  assert.equal(await inspector.isVisible(), true, 'Inspector must reappear after closing HtmlPreview');
  assert.equal(await previewButton.evaluate(el => el === document.activeElement), true, 'Close button must restore focus to Preview HTML');

  // 5b. Reopen, verify external self-navigation is blocked, and verify Escape closes when focus is on HtmlPreview chrome.
  await previewButton.click();
  await htmlDialog.waitFor({ state: 'visible' });
  await htmlDialog.locator('.lm-html-preview-stage[aria-busy="false"]').waitFor();
  const secondFrame = await (await htmlDialog.locator('iframe.lm-html-preview-frame').elementHandle()).contentFrame();
  await page.evaluate(() => { window.__parentCspViolations = []; });
  await secondFrame.evaluate(() => { setTimeout(() => { window.location.href = 'https://example.com/'; }, 0); });
  await page.waitForFunction(() => window.__parentCspViolations.some(v => v.directive.startsWith('frame-src')));
  assert.notEqual(secondFrame.url(), 'https://example.com/', 'iframe self-navigation to external origin must not commit');
  assert.deepEqual(externalRequests, [], 'external origin must never be requested by either floating preview or standalone tab');

  await htmlDialog.locator('button[aria-label="Close HTML preview"]').focus();
  await page.keyboard.press('Escape');
  await htmlDialog.waitFor({ state: 'detached' });
  assert.equal(await page.locator('iframe').count(), 0, 'Escape on HtmlPreview chrome must unmount the iframe');
  assert.equal(await inspector.isVisible(), true, 'Escape on HtmlPreview must keep Inspector open');
  assert.equal(await previewButton.evaluate(el => el === document.activeElement), true, 'Escape must restore focus to Preview HTML');

  // 5c. Switching to another card while HtmlPreview is open immediately unmounts the iframe.
  await previewButton.click();
  await htmlDialog.waitFor({ state: 'visible' });
  await openCardFromPicker(page, 'other-card');
  await htmlDialog.waitFor({ state: 'detached' });
  assert.equal(await page.locator('iframe').count(), 0, 'switching cards must unmount HtmlPreview iframe');
  await page.locator('.lm-inspector[data-semantic-id="other-card"]').waitFor({ state: 'visible' });

  // 5d. Switching to Edit mode while HtmlPreview is open immediately unmounts the iframe.
  await openCardFromPicker(page, 'report-card');
  await inspector.waitFor({ state: 'visible' });
  await previewButton.click();
  await htmlDialog.waitFor({ state: 'visible' });
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await htmlDialog.waitFor({ state: 'detached' });
  assert.equal(await page.locator('iframe').count(), 0, 'entering Edit mode must unmount HtmlPreview iframe');
});
