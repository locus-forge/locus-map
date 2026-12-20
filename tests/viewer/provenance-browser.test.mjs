import assert from 'node:assert/strict';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { resolveBrowserExecutable } from '../../src/authoring/browserExecutable.mjs';

const require = createRequire(import.meta.url);
const drawRequire = createRequire(require.resolve('@locus-forge/locus-draw/package.json'));

async function visibleProvenanceTexts(page) {
  return page.evaluate(() => {
    const nodes = [...document.querySelectorAll('.lm-build-provenance')];
    return nodes
      .filter(el => {
        if (el.closest('[aria-hidden="true"], [inert], .lm-canvas-suspended, .lm-project-staged')) return false;
        const style = getComputedStyle(el);
        const rect = el.getBoundingClientRect();
        return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
      })
      .map(el => el.textContent.trim());
  });
}

async function waitForVisibleProvenance(page, expected) {
  await page.waitForFunction(target => {
    const nodes = [...document.querySelectorAll('.lm-build-provenance')].filter(el => {
      if (el.closest('[aria-hidden="true"], [inert], .lm-canvas-suspended, .lm-project-staged')) return false;
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
    });
    const texts = nodes.map(el => el.textContent.trim());
    return target === null ? texts.length === 0 : texts.length === 1 && texts[0] === target;
  }, expected);
}

test('quiet visible build provenance caption renders without menus, respects narrow widths, map switching, nested children, Save, rebuild, and private write URL protection', {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' && 'Set LOCUS_MAP_BROWSER_TESTS=1.',
  timeout: 120000,
}, async t => {
  const temporary = await realpath(await mkdtemp(join(tmpdir(), 'map-provenance-ui-')));
  let server, browser;
  t.after(async () => {
    await browser?.close();
    server?.httpServer?.closeAllConnections();
    await server?.close();
    await rm(temporary, { recursive: true, force: true });
  });
  server = await createServer({
    root: fileURLToPath(new URL('../..', import.meta.url)),
    logLevel: 'error',
    cacheDir: join(temporary, 'vite'),
    publicDir: join(temporary, 'public'),
    server: { host: '127.0.0.1', port: 0 },
  });
  await server.listen();
  const port = server.httpServer.address().port;
  browser = await drawRequire('playwright-core').chromium.launch({
    executablePath: (await resolveBrowserExecutable()).path,
    args: ['--disable-gpu', '--use-mock-keychain'],
  });

  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(15000);
  const pageErrors = [];
  page.on('pageerror', error => {
    pageErrors.push(error.stack || error.message);
    t.diagnostic(error.stack || error.message);
  });

  await page.goto(`http://127.0.0.1:${port}/tests/viewer/provenance-browser.html`);
  await page.waitForFunction(() => window.provenanceFixture);
  const { runningVersion } = await page.evaluate(() => window.provenanceFixture.init());
  assert.ok(runningVersion && runningVersion !== '0.7.5', `running version should differ from fixture build version: ${runningVersion}`);

  // 1. Mount Map Alpha: build provenance visible immediately without opening any menu, separate from running viewer badge.
  await page.evaluate(() => window.provenanceFixture.mount('map-a/map-a.locus-map.json'));
  await page.waitForFunction(() => window.provenanceFixture.isReady());
  await waitForVisibleProvenance(page, 'Locus Map 0.7.5 · Locus Draw 0.9.4');

  const initialCheck = await page.evaluate(() => {
    const caption = document.querySelector('.lm-project-active .lm-canvas-layer:not(.lm-canvas-suspended) .lm-build-provenance');
    const stage = document.querySelector('.lm-project-active .lm-canvas-layer:not(.lm-canvas-suspended) .lm-viewer-stage');
    const controls = document.querySelector('.lm-project-active .lm-canvas-layer:not(.lm-canvas-suspended) .lm-map-controls');
    const badge = document.querySelector('.lm-project-active .lm-viewer-version');
    const captionRect = caption.getBoundingClientRect();
    const stageRect = stage.getBoundingClientRect();
    const controlsRect = controls.getBoundingClientRect();
    return {
      captionText: caption.textContent.trim(),
      captionAriaLabel: caption.getAttribute('aria-label'),
      captionInsideInspector: Boolean(caption.closest('.lm-inspector')),
      inspectorOpen: Boolean(document.querySelector('.lm-inspector')),
      viewerBadgeText: badge?.textContent?.trim() ?? null,
      belowStage: captionRect.top >= stageRect.bottom - 1,
      clearOfControls: captionRect.top >= controlsRect.bottom - 1,
      withinViewport: captionRect.right <= window.innerWidth && captionRect.bottom <= window.innerHeight,
      noPageOverflow: document.documentElement.scrollWidth <= window.innerWidth,
      canvasTexts: window.provenanceFixture.activeSceneNodeLabels(),
    };
  });
  assert.equal(initialCheck.captionText, 'Locus Map 0.7.5 · Locus Draw 0.9.4');
  assert.equal(initialCheck.captionAriaLabel, 'Document build versions');
  assert.equal(initialCheck.captionInsideInspector, false);
  assert.equal(initialCheck.inspectorOpen, false);
  assert.equal(initialCheck.viewerBadgeText, `v${runningVersion}`);
  assert.equal(initialCheck.belowStage, true);
  assert.equal(initialCheck.clearOfControls, true);
  assert.equal(initialCheck.withinViewport, true);
  assert.equal(initialCheck.noPageOverflow, true);
  assert.equal(
    initialCheck.canvasTexts.some(text => text.includes('0.7.5') || text.includes('0.9.4')),
    false,
    'build provenance must not be injected as a diagram node or canvas text',
  );

  // 2. Dark theme and Edit mode keep caption readable and non-overlapping.
  await page.locator('.lm-project-active .lm-settings > summary').click();
  await page.locator('.lm-project-active .lm-theme-toggle').click();
  assert.equal(await page.locator('.lm-project-active .lm-viewer').getAttribute('data-theme'), 'dark');
  assert.deepEqual(await visibleProvenanceTexts(page), ['Locus Map 0.7.5 · Locus Draw 0.9.4']);
  await page.locator('.lm-project-active .lm-theme-toggle').click();
  await page.locator('.lm-project-active .lm-settings > summary').click();

  await page.locator('.lm-project-active .lm-mode button', { hasText: 'Edit' }).click();
  await page.waitForFunction(() => document.querySelector('.lm-project-active .lm-viewer')?.dataset.mode === 'edit');
  await waitForVisibleProvenance(page, 'Locus Map 0.7.5 · Locus Draw 0.9.4');
  const editGeometry = await page.evaluate(() => {
    const caption = document.querySelector('.lm-project-active .lm-build-provenance');
    const stage = document.querySelector('.lm-project-active .lm-viewer-stage');
    const controls = document.querySelector('.lm-project-active .lm-edit-navigation .lm-map-controls');
    const cr = caption.getBoundingClientRect();
    const sr = stage.getBoundingClientRect();
    const mr = controls.getBoundingClientRect();
    const overlapsControls = cr.left < mr.right && cr.right > mr.left && cr.top < mr.bottom && cr.bottom > mr.top;
    return {
      belowStage: cr.top >= sr.bottom - 1,
      overlapsControls,
      noPageOverflow: document.documentElement.scrollWidth <= window.innerWidth,
    };
  });
  assert.deepEqual(editGeometry, { belowStage: true, overlapsControls: false, noPageOverflow: true });

  // 3. Edit outer scene + Save -> saved bundle retains outer and child provenance (and omits legacy child provenance).
  assert.equal(await page.evaluate(() => window.provenanceFixture.nudgeActiveScene()), true);
  await page.waitForFunction(() => Boolean(document.querySelector('.lm-project-active .lm-save-status[data-dirty]')));
  await page.locator('.lm-project-active button[aria-label="Save chain file"]').click();
  await page.waitForFunction(() => !document.querySelector('.lm-project-active .lm-save-status[data-dirty]'));
  const savedAlpha = JSON.parse(await page.evaluate(() => window.provenanceFixture.savedText('map-a/map-a.locus-map.json')));
  assert.deepEqual(savedAlpha.manifest.provenance.tools, { locusMap: '0.7.5', locusDraw: '0.9.4' });
  assert.deepEqual(savedAlpha.canvases['child-prov'].manifest.provenance.tools, { locusMap: '0.7.6', locusDraw: '0.9.5' });
  assert.equal(Object.hasOwn(savedAlpha.canvases['child-legacy'].manifest, 'provenance'), false);

  // Switch back to View mode and verify cold reopen still displays saved provenance.
  await page.evaluate(() => window.provenanceFixture.mount('map-a/map-a.locus-map.json'));
  await page.waitForFunction(() => window.provenanceFixture.isReady());
  await waitForVisibleProvenance(page, 'Locus Map 0.7.5 · Locus Draw 0.9.4');

  async function openNodeInspector() {
    const settings = page.locator('.lm-project-active .lm-settings');
    if ((await settings.getAttribute('open')) === null) {
      await settings.locator('> summary').click();
    }
    await page.locator('.lm-project-active select[aria-label="Inspect a diagram item"]').selectOption('node:svc');
    await page.locator('.lm-project-active .lm-inspector').waitFor();
  }

  // 4. Open Inspector: provenance stays outside Inspector and opening nested child canvases switches provenance cleanly.
  await openNodeInspector();
  const inspectorCheck = await page.evaluate(() => {
    const inspector = document.querySelector('.lm-project-active .lm-inspector');
    return {
      inspectorContainsBuild: inspector.textContent.includes('0.7.5') || inspector.textContent.includes('0.9.4'),
      captionStillOutside: !document.querySelector('.lm-project-active .lm-build-provenance').closest('.lm-inspector'),
    };
  });
  assert.deepEqual(inspectorCheck, { inspectorContainsBuild: false, captionStillOutside: true });

  // 4a. Open nested child WITH distinct provenance (0.7.6 · 0.9.5).
  await page.locator('.lm-project-active .lm-inspector .lm-canvas-open-full').click();
  await page.waitForFunction(() => document.querySelector('.lm-project-active .lm-view-chain')?.dataset.openCanvas === 'child-prov');
  await waitForVisibleProvenance(page, 'Locus Map 0.7.6 · Locus Draw 0.9.5');

  // Return to parent -> parent provenance restores.
  await page.locator('.lm-project-active .lm-return-source').click();
  await page.waitForFunction(() => !document.querySelector('.lm-project-active .lm-view-chain')?.dataset.openCanvas);
  await waitForVisibleProvenance(page, 'Locus Map 0.7.5 · Locus Draw 0.9.4');

  // 4b. Open nested legacy child WITHOUT provenance -> visible caption disappears (never shows parent or viewer version).
  await openNodeInspector();
  await page.locator('.lm-project-active .lm-inspector .lm-material-picker-trigger').click();
  await page.locator('.lm-project-active .lm-inspector button[data-material-option="childLegacy"]').click();
  await page.locator('.lm-project-active .lm-inspector .lm-canvas-open-full').click();
  await page.waitForFunction(() => document.querySelector('.lm-project-active .lm-view-chain')?.dataset.openCanvas === 'child-legacy');
  await waitForVisibleProvenance(page, null);

  await page.locator('.lm-project-active .lm-return-source').click();
  await page.waitForFunction(() => !document.querySelector('.lm-project-active .lm-view-chain')?.dataset.openCanvas);
  await waitForVisibleProvenance(page, 'Locus Map 0.7.5 · Locus Draw 0.9.4');

  // 4c. Open nested native sketch child -> visible caption disappears.
  await openNodeInspector();
  await page.locator('.lm-project-active .lm-inspector .lm-material-picker-trigger').click();
  await page.locator('.lm-project-active .lm-inspector button[data-material-option="childSketch"]').click();
  await page.locator('.lm-project-active .lm-inspector .lm-canvas-open-full').click();
  await page.waitForFunction(() => document.querySelector('.lm-project-active .lm-view-chain')?.dataset.openCanvas === 'child-sketch');
  await waitForVisibleProvenance(page, null);

  await page.locator('.lm-project-active .lm-return-source').click();
  await page.waitForFunction(() => !document.querySelector('.lm-project-active .lm-view-chain')?.dataset.openCanvas);
  await waitForVisibleProvenance(page, 'Locus Map 0.7.5 · Locus Draw 0.9.4');

  // 5. Switch maps in ProjectRail: Map Alpha -> Map Beta -> Map Legacy -> Unbuilt -> Map Alpha.
  await page.locator('.lm-project-active .lm-project-navigation button', { hasText: 'Map Beta' }).click();
  await waitForVisibleProvenance(page, 'Locus Map 0.7.8-dev.20261220.g1a2b3c4 · Locus Draw 0.9.7');

  // Narrow viewport check (320×568) with long preview version: viewer header badge hides <= 600px, but build provenance stays visible with both versions and zero overflow!
  await page.setViewportSize({ width: 320, height: 568 });
  await page.waitForTimeout(100);
  const narrowLongCheck = await page.evaluate(() => {
    const badge = document.querySelector('.lm-project-active .lm-viewer-version');
    const caption = document.querySelector('.lm-project-active .lm-canvas-layer:not(.lm-canvas-suspended) .lm-build-provenance');
    const stage = document.querySelector('.lm-project-active .lm-canvas-layer:not(.lm-canvas-suspended) .lm-viewer-stage');
    const cr = caption.getBoundingClientRect();
    const sr = stage.getBoundingClientRect();
    return {
      badgeHiddenAtNarrow: badge ? getComputedStyle(badge).display === 'none' : true,
      captionVisible: cr.width > 0 && cr.height > 0 && getComputedStyle(caption).display !== 'none',
      captionText: caption.textContent.trim(),
      belowStage: cr.top >= sr.bottom - 1,
      withinViewport: cr.left >= 0 && cr.right <= window.innerWidth + 1 && cr.bottom <= window.innerHeight + 1,
      noPageOverflow: document.documentElement.scrollWidth <= window.innerWidth,
    };
  });
  assert.deepEqual(narrowLongCheck, {
    badgeHiddenAtNarrow: true,
    captionVisible: true,
    captionText: 'Locus Map 0.7.8-dev.20261220.g1a2b3c4 · Locus Draw 0.9.7',
    belowStage: true,
    withinViewport: true,
    noPageOverflow: true,
  });

  // Also test Edit mode at narrow 360×640 viewport.
  await page.setViewportSize({ width: 360, height: 640 });
  await page.locator('.lm-project-active .lm-mode button', { hasText: 'Edit' }).click();
  await page.waitForFunction(() => document.querySelector('.lm-project-active .lm-viewer')?.dataset.mode === 'edit');
  await waitForVisibleProvenance(page, 'Locus Map 0.7.8-dev.20261220.g1a2b3c4 · Locus Draw 0.9.7');
  const narrowEditCheck = await page.evaluate(() => {
    const caption = document.querySelector('.lm-project-active .lm-build-provenance');
    const cr = caption.getBoundingClientRect();
    return {
      visible: cr.width > 0 && cr.height > 0,
      withinViewport: cr.right <= window.innerWidth + 1 && cr.bottom <= window.innerHeight + 1,
      noPageOverflow: document.documentElement.scrollWidth <= window.innerWidth,
    };
  });
  assert.deepEqual(narrowEditCheck, { visible: true, withinViewport: true, noPageOverflow: true });
  await page.locator('.lm-project-active .lm-mode button', { hasText: 'View' }).click();
  await page.setViewportSize({ width: 1280, height: 800 });

  // Switch to Legacy map (no provenance) -> caption must disappear, never leak Map Beta or substitute current viewer version.
  await page.locator('.lm-project-active .lm-project-navigation button', { hasText: 'Map Legacy' }).click();
  await page.waitForFunction(() => document.querySelector('.lm-project-active .lm-view-chain')?.dataset.mapId === 'map-legacy/map-legacy.locus-map.json');
  await waitForVisibleProvenance(page, null);

  // Switch to Unbuilt topic -> no provenance caption.
  await page.locator('.lm-project-active .lm-project-navigation button', { hasText: 'Unbuilt Topic' }).click();
  await page.locator('.lm-project-active .lm-unbuilt-screen').waitFor();
  await waitForVisibleProvenance(page, null);

  // 6. Rebuild from model: uploading unsupported mapping bundle with old provenance (0.7.4 · 0.9.3) + attached child (0.7.6 · 0.9.5).
  const unsupportedText = await page.evaluate(() => window.provenanceFixture.unsupportedBundleJson());
  await page.locator('.lm-project-host > input.lm-chain-file-input').setInputFiles({
    name: 'legacy-rebuild.locus-map.json',
    mimeType: 'application/json',
    buffer: Buffer.from(unsupportedText, 'utf8'),
  });
  await page.locator('.lm-chain-file-message button', { hasText: 'Rebuild from model' }).waitFor();
  await page.locator('.lm-chain-file-message button', { hasText: 'Rebuild from model' }).click();
  await page.waitForFunction(() => document.querySelector('.lm-project-active .lm-chain-breadcrumb')?.textContent?.includes('Map Rebuild'));
  // Rebuilt outer map MUST omit stale 0.7.4 · 0.9.3 and MUST NOT synthesize running viewer versions.
  await waitForVisibleProvenance(page, null);

  // Opening the untouched nested child carried across rebuild STILL shows the child's own provenance (0.7.6 · 0.9.5).
  await openNodeInspector();
  await page.locator('.lm-project-active .lm-inspector .lm-canvas-open-full').click();
  await page.waitForFunction(() => document.querySelector('.lm-project-active .lm-view-chain')?.dataset.openCanvas === 'child-prov');
  await waitForVisibleProvenance(page, 'Locus Map 0.7.6 · Locus Draw 0.9.5');

  // 7. Existing private write URL protection remains intact (strips #write and #workspace from location and bookmark links).
  const writeCheck = await page.evaluate(() => window.provenanceFixture.checkPrivateWriteUrl());
  assert.deepEqual(writeCheck, {
    strippedUrl: 'http://127.0.0.1:4180/?project=prov-demo&map=map-a%2Fmap-a.locus-map.json',
    hasHash: false,
    leaksWrite: false,
    leaksWorkspace: false,
    canWrite: true,
  });

  assert.deepEqual(pageErrors, []);
});
