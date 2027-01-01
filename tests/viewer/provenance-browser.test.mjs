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

function activeHeader(page) {
  return page.locator('.lm-project-active header.lm-chain-header');
}

function settingsTrigger(page) {
  return activeHeader(page).getByRole('button', { name: 'Viewer settings' });
}

function settingsDialog(page) {
  return page.locator('.lm-project-active').getByRole('dialog', { name: 'Viewer settings' });
}

async function assertNoPersistentVersions(page) {
  const persistent = await page.evaluate(() => {
    const active = document.querySelector('.lm-project-active');
    const nodes = [...active.querySelectorAll('.lm-viewer-version, .lm-build-provenance')].filter(el => {
      if (el.closest('[aria-hidden="true"], [inert], .lm-canvas-suspended, .lm-project-staged')) return false;
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
    });
    return {
      visibleCount: nodes.length,
      inHeader: Boolean(active.querySelector('.lm-chain-header .lm-viewer-version, .lm-chain-header .lm-build-provenance')),
      inFooter: Boolean(active.querySelector('.lm-viewer-body .lm-build-provenance, .lm-edit-navigation .lm-build-provenance')),
    };
  });
  assert.deepEqual(persistent, { visibleCount: 0, inHeader: false, inFooter: false });
}

async function readOpenSettingsVersions(page) {
  return page.evaluate(() => {
    const dialog = document.querySelector('.lm-project-active [role="dialog"][aria-label="Viewer settings"]');
    const versionEl = dialog?.querySelector('.lm-viewer-version') ?? null;
    const versionRect = versionEl?.getBoundingClientRect();
    const provEl = dialog?.querySelector('.lm-build-provenance') ?? null;
    const provRect = provEl?.getBoundingClientRect();
    const entries = provEl
      ? [...provEl.querySelectorAll('dt')].map((dt, index) => [
        dt.textContent.trim(),
        provEl.querySelectorAll('dd')[index]?.textContent.trim() ?? '',
      ])
      : null;
    const dialogRect = dialog?.getBoundingClientRect();
    return {
      dialogOpen: Boolean(dialog),
      viewerVersion: versionEl?.textContent?.trim() ?? null,
      viewerVersionVisible: Boolean(versionEl && getComputedStyle(versionEl).display !== 'none' && versionRect.width > 0 && versionRect.height > 0),
      buildLabel: provEl?.getAttribute('aria-label') ?? null,
      buildVisible: Boolean(provEl && getComputedStyle(provEl).display !== 'none' && provRect.width > 0 && provRect.height > 0),
      buildEntries: entries,
      dialogText: dialog?.textContent ?? '',
      withinViewport: Boolean(dialogRect && dialogRect.left >= 0 && dialogRect.right <= window.innerWidth + 1 && dialogRect.bottom <= window.innerHeight + 1),
      noPageOverflow: document.documentElement.scrollWidth <= window.innerWidth,
    };
  });
}

async function checkSettingsVersions(page, { runningVersion, expectedBuild, forbidden = [] }) {
  await assertNoPersistentVersions(page);
  const trigger = settingsTrigger(page);
  const dialog = settingsDialog(page);
  await trigger.click();
  await dialog.waitFor({ state: 'visible' });
  const state = await readOpenSettingsVersions(page);
  assert.equal(state.dialogOpen, true);
  assert.equal(state.viewerVersion, `v${runningVersion}`);
  assert.equal(state.viewerVersionVisible, true);
  assert.equal(state.withinViewport, true);
  assert.equal(state.noPageOverflow, true);
  if (expectedBuild === null) {
    assert.equal(state.buildEntries, null, 'document without build provenance must omit Document build versions');
    for (const stale of forbidden) {
      const pattern = new RegExp(`(?<![\\d.-])${stale.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\d.-])`);
      assert.equal(pattern.test(state.dialogText), false, `settings panel must not leak "${stale}"`);
    }
  } else {
    assert.equal(state.buildLabel, 'Document build versions');
    assert.equal(state.buildVisible, true);
    const expectedEntries = Array.isArray(expectedBuild)
      ? expectedBuild
      : [
        ['Locus Map', expectedBuild.locusMap],
        ['Locus Draw', expectedBuild.locusDraw],
      ];
    assert.deepEqual(state.buildEntries, expectedEntries);
    for (const stale of forbidden) {
      assert.equal(state.dialogText.includes(stale), false, `settings panel must not leak "${stale}"`);
    }
  }
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  await assertNoPersistentVersions(page);
}

test('viewer and build versions live only inside Viewer settings across desktop and narrow widths, map switching, nested children, Save, rebuild, linked cards, and private write URL protection', {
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

  // 1. Mount Map Alpha: no versions in persistent header or footer; full canvas height; both versions inside Viewer settings.
  await page.evaluate(() => window.provenanceFixture.mount('map-a/map-a.locus-map.json'));
  await page.waitForFunction(() => window.provenanceFixture.isReady());

  const initialCheck = await page.evaluate(() => {
    const active = document.querySelector('.lm-project-active');
    const header = active.querySelector('.lm-chain-header');
    const viewer = active.querySelector('.lm-canvas-layer:not(.lm-canvas-suspended) .lm-viewer');
    const stage = active.querySelector('.lm-canvas-layer:not(.lm-canvas-suspended) .lm-viewer-stage');
    const headerRect = header.getBoundingClientRect();
    const viewerRect = viewer.getBoundingClientRect();
    const stageRect = stage.getBoundingClientRect();
    return {
      stageReachesViewerBottom: Math.abs(viewerRect.bottom - stageRect.bottom) <= 1,
      headerHeightOk: headerRect.height <= 38.5,
      inspectorOpen: Boolean(document.querySelector('.lm-inspector')),
      noPageOverflow: document.documentElement.scrollWidth <= window.innerWidth,
      canvasTexts: window.provenanceFixture.activeSceneNodeLabels(),
    };
  });
  assert.equal(initialCheck.stageReachesViewerBottom, true);
  assert.equal(initialCheck.headerHeightOk, true);
  assert.equal(initialCheck.inspectorOpen, false);
  assert.equal(initialCheck.noPageOverflow, true);
  assert.equal(
    initialCheck.canvasTexts.some(text => text.includes('0.7.5') || text.includes('0.9.4')),
    false,
    'build provenance must not be injected as a diagram node or canvas text',
  );
  await checkSettingsVersions(page, {
    runningVersion,
    expectedBuild: { locusMap: '0.7.5', locusDraw: '0.9.4' },
  });

  // 2. Dark theme and Edit mode keep versions out of header/edit dock and readable inside Viewer settings.
  await page.locator('.lm-project-active .lm-settings > summary').click();
  await page.locator('.lm-project-active .lm-theme-toggle').click();
  assert.equal(await page.locator('.lm-project-active .lm-viewer').getAttribute('data-theme'), 'dark');
  await page.locator('.lm-project-active .lm-settings > summary').click();
  await checkSettingsVersions(page, {
    runningVersion,
    expectedBuild: { locusMap: '0.7.5', locusDraw: '0.9.4' },
  });
  await page.locator('.lm-project-active .lm-settings > summary').click();
  await page.locator('.lm-project-active .lm-theme-toggle').click();
  await page.locator('.lm-project-active .lm-settings > summary').click();

  await page.locator('.lm-project-active .lm-mode button', { hasText: 'Edit' }).click();
  await page.waitForFunction(() => document.querySelector('.lm-project-active .lm-viewer')?.dataset.mode === 'edit');
  await checkSettingsVersions(page, {
    runningVersion,
    expectedBuild: { locusMap: '0.7.5', locusDraw: '0.9.4' },
  });

  // 3. Edit outer scene + Save -> saved bundle retains outer and child provenance (and omits legacy child provenance).
  assert.equal(await page.evaluate(() => window.provenanceFixture.nudgeActiveScene()), true);
  await page.waitForFunction(() => Boolean(document.querySelector('.lm-project-active .lm-save-status[data-dirty]')));
  await page.locator('.lm-project-active button[aria-label="Save chain file"]').click();
  await page.waitForFunction(() => !document.querySelector('.lm-project-active .lm-save-status[data-dirty]'));
  const savedAlpha = JSON.parse(await page.evaluate(() => window.provenanceFixture.savedText('map-a/map-a.locus-map.json')));
  assert.deepEqual(savedAlpha.manifest.provenance.tools, { locusMap: '0.7.5', locusDraw: '0.9.4' });
  assert.deepEqual(savedAlpha.canvases['child-prov'].manifest.provenance.tools, { locusMap: '0.7.6', locusDraw: '0.9.5' });
  assert.equal(Object.hasOwn(savedAlpha.canvases['child-legacy'].manifest, 'provenance'), false);

  // Cold reopen still displays saved provenance in Viewer settings.
  await page.evaluate(() => window.provenanceFixture.mount('map-a/map-a.locus-map.json'));
  await page.waitForFunction(() => window.provenanceFixture.isReady());
  await checkSettingsVersions(page, {
    runningVersion,
    expectedBuild: { locusMap: '0.7.5', locusDraw: '0.9.4' },
  });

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
      provenanceInsideInspector: Boolean(inspector.querySelector('.lm-build-provenance')),
    };
  });
  assert.deepEqual(inspectorCheck, { inspectorContainsBuild: false, provenanceInsideInspector: false });

  // 4a. Open nested child WITH distinct provenance (0.7.6 · 0.9.5).
  await page.locator('.lm-project-active .lm-inspector .lm-canvas-open-full').click();
  await page.waitForFunction(() => document.querySelector('.lm-project-active .lm-view-chain')?.dataset.openCanvas === 'child-prov');
  await checkSettingsVersions(page, {
    runningVersion,
    expectedBuild: { locusMap: '0.7.6', locusDraw: '0.9.5' },
  });

  // Return to parent -> parent provenance restores.
  await page.locator('.lm-project-active .lm-return-source').click();
  await page.waitForFunction(() => !document.querySelector('.lm-project-active .lm-view-chain')?.dataset.openCanvas);
  await checkSettingsVersions(page, {
    runningVersion,
    expectedBuild: { locusMap: '0.7.5', locusDraw: '0.9.4' },
  });

  // 4b. Open nested legacy child WITHOUT provenance -> Document build versions disappears (never falls back to parent).
  await openNodeInspector();
  await page.locator('.lm-project-active .lm-inspector .lm-material-picker-trigger').click();
  await page.locator('.lm-project-active .lm-inspector button[data-material-option="childLegacy"]').click();
  await page.locator('.lm-project-active .lm-inspector .lm-canvas-open-full').click();
  await page.waitForFunction(() => document.querySelector('.lm-project-active .lm-view-chain')?.dataset.openCanvas === 'child-legacy');
  await checkSettingsVersions(page, {
    runningVersion,
    expectedBuild: null,
    forbidden: ['0.7.5', '0.9.4'],
  });

  await page.locator('.lm-project-active .lm-return-source').click();
  await page.waitForFunction(() => !document.querySelector('.lm-project-active .lm-view-chain')?.dataset.openCanvas);
  await checkSettingsVersions(page, {
    runningVersion,
    expectedBuild: { locusMap: '0.7.5', locusDraw: '0.9.4' },
  });

  // 4c. Open nested native sketch child -> Document build versions disappears (never falls back to parent).
  await openNodeInspector();
  await page.locator('.lm-project-active .lm-inspector .lm-material-picker-trigger').click();
  await page.locator('.lm-project-active .lm-inspector button[data-material-option="childSketch"]').click();
  await page.locator('.lm-project-active .lm-inspector .lm-canvas-open-full').click();
  await page.waitForFunction(() => document.querySelector('.lm-project-active .lm-view-chain')?.dataset.openCanvas === 'child-sketch');
  await checkSettingsVersions(page, {
    runningVersion,
    expectedBuild: null,
    forbidden: ['0.7.5', '0.9.4'],
  });

  await page.locator('.lm-project-active .lm-return-source').click();
  await page.waitForFunction(() => !document.querySelector('.lm-project-active .lm-view-chain')?.dataset.openCanvas);
  await checkSettingsVersions(page, {
    runningVersion,
    expectedBuild: { locusMap: '0.7.5', locusDraw: '0.9.4' },
  });

  // 5. Switch maps in ProjectRail: Map Alpha -> Map Beta (long preview version) -> desktop & narrow Viewer settings interactions.
  await page.locator('.lm-project-active .lm-project-navigation button', { hasText: 'Map Beta' }).click();
  await page.waitForFunction(() => document.querySelector('.lm-project-active .lm-view-chain')?.dataset.mapId === 'map-b/map-b.locus-map.json');
  await assertNoPersistentVersions(page);

  // Desktop click open + full readable preview version + outside click close.
  const trigger = settingsTrigger(page);
  const dialog = settingsDialog(page);
  await trigger.click();
  await dialog.waitFor({ state: 'visible' });
  const desktopBeta = await readOpenSettingsVersions(page);
  assert.equal(desktopBeta.viewerVersion, `v${runningVersion}`);
  assert.deepEqual(desktopBeta.buildEntries, [
    ['Locus Map', '0.7.8-dev.20261220.g1a2b3c4'],
    ['Locus Draw', '0.9.7'],
  ]);
  assert.equal(desktopBeta.withinViewport, true);
  assert.equal(desktopBeta.noPageOverflow, true);
  const desktopStage = await page.locator('.lm-project-active .lm-viewer-stage').first().boundingBox();
  await page.mouse.click(desktopStage.x + desktopStage.width - 20, desktopStage.y + desktopStage.height - 20);
  await dialog.waitFor({ state: 'detached' });

  // Desktop panels yield to Escape, the canvas and keyboard focus changes.
  const options = activeHeader(page).locator('.lm-settings > summary');
  const optionsBody = activeHeader(page).locator('.lm-settings-panel');
  await options.click();
  await optionsBody.waitFor();
  await page.keyboard.press('Escape');
  assert.ok(await options.evaluate(el => el === document.activeElement));
  assert.ok(await optionsBody.isHidden());
  await options.click();
  await page.mouse.click(desktopStage.x + 80, desktopStage.y + 90);
  assert.ok(await optionsBody.isHidden());
  await options.click();
  await trigger.press('Enter');
  await dialog.waitFor();
  assert.ok(await optionsBody.isHidden());
  await options.press('Enter');
  await optionsBody.waitFor();
  await dialog.waitFor({ state: 'detached' });
  await trigger.click();
  await dialog.locator('.lm-viewer-version').click();
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  assert.ok(await trigger.evaluate(el => el === document.activeElement));

  // Mid-narrow viewport (900×720): keyboard Enter opens Viewer settings with full versions; Escape closes and restores focus.
  await page.setViewportSize({ width: 900, height: 720 });
  await page.waitForTimeout(80);
  await assertNoPersistentVersions(page);
  await trigger.focus();
  await page.keyboard.press('Enter');
  await dialog.waitFor({ state: 'visible' });
  const midNarrowBeta = await readOpenSettingsVersions(page);
  assert.equal(midNarrowBeta.viewerVersion, `v${runningVersion}`);
  assert.equal(midNarrowBeta.viewerVersionVisible, true);
  assert.deepEqual(midNarrowBeta.buildEntries, [
    ['Locus Map', '0.7.8-dev.20261220.g1a2b3c4'],
    ['Locus Draw', '0.9.7'],
  ]);
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  assert.equal(
    await page.evaluate(() => document.activeElement?.getAttribute('aria-label')),
    'Viewer settings',
    'Escape should restore focus to the Viewer settings trigger',
  );

  // Narrow viewport (320×568): Viewer settings gear stays directly accessible independent of File actions, full canvas height, keyboard Space opens readable dialog with zero overflow.
  await page.setViewportSize({ width: 320, height: 568 });
  await page.waitForTimeout(100);
  await assertNoPersistentVersions(page);
  const narrowGearCheck = await page.evaluate(() => {
    const active = document.querySelector('.lm-project-active');
    const gear = active.querySelector('.lm-chain-header button[aria-label="Viewer settings"]');
    const viewer = active.querySelector('.lm-canvas-layer:not(.lm-canvas-suspended) .lm-viewer');
    const stage = active.querySelector('.lm-canvas-layer:not(.lm-canvas-suspended) .lm-viewer-stage');
    const gr = gear.getBoundingClientRect();
    const vr = viewer.getBoundingClientRect();
    const sr = stage.getBoundingClientRect();
    return {
      gearVisible: gr.width > 0 && gr.height > 0 && getComputedStyle(gear).display !== 'none',
      stageReachesBottom: Math.abs(vr.bottom - sr.bottom) <= 1,
      withinViewport: gr.left >= 0 && gr.right <= window.innerWidth + 1 && gr.bottom <= window.innerHeight + 1,
      noPageOverflow: document.documentElement.scrollWidth <= window.innerWidth,
    };
  });
  assert.deepEqual(narrowGearCheck, {
    gearVisible: true,
    stageReachesBottom: true,
    withinViewport: true,
    noPageOverflow: true,
  });

  await trigger.focus();
  await page.keyboard.press('Space');
  await dialog.waitFor({ state: 'visible' });
  const narrowDialogCheck = await readOpenSettingsVersions(page);
  assert.equal(narrowDialogCheck.viewerVersion, `v${runningVersion}`);
  assert.equal(narrowDialogCheck.viewerVersionVisible, true);
  assert.deepEqual(narrowDialogCheck.buildEntries, [
    ['Locus Map', '0.7.8-dev.20261220.g1a2b3c4'],
    ['Locus Draw', '0.9.7'],
  ]);
  assert.equal(narrowDialogCheck.withinViewport, true);
  assert.equal(narrowDialogCheck.noPageOverflow, true);
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  assert.equal(
    await page.evaluate(() => document.activeElement?.getAttribute('aria-label')),
    'Viewer settings',
    'Escape at 320px should restore focus to the Viewer settings trigger',
  );
  await trigger.click();
  await dialog.waitFor({ state: 'visible' });
  const narrowStage = await page.locator('.lm-project-active .lm-viewer-stage').first().boundingBox();
  await page.mouse.click(narrowStage.x + narrowStage.width - 20, narrowStage.y + narrowStage.height - 20);
  await dialog.waitFor({ state: 'detached' });

  // Narrow Edit mode (360×640): no persistent versions in header or edit dock; Viewer settings still opens cleanly.
  await page.setViewportSize({ width: 360, height: 640 });
  await page.locator('.lm-project-active .lm-mode button', { hasText: 'Edit' }).click();
  await page.waitForFunction(() => document.querySelector('.lm-project-active .lm-viewer')?.dataset.mode === 'edit');
  await checkSettingsVersions(page, {
    runningVersion,
    expectedBuild: { locusMap: '0.7.8-dev.20261220.g1a2b3c4', locusDraw: '0.9.7' },
  });
  await page.locator('.lm-project-active .lm-mode button', { hasText: 'View' }).click();
  await page.setViewportSize({ width: 1280, height: 800 });

  // Switch to Map Gamma: root view shows Diagram type, distinct Profile, and Style; switching to its detail view removes those optional rows cleanly.
  await page.locator('.lm-project-active .lm-project-navigation button', { hasText: 'Map Gamma' }).first().click();
  await page.waitForFunction(() => document.querySelector('.lm-project-active .lm-view-chain')?.dataset.mapId === 'map-c/map-c.locus-map.json'
    && document.querySelector('.lm-project-active .lm-view-chain')?.dataset.viewId === 'map-c');
  await checkSettingsVersions(page, {
    runningVersion,
    expectedBuild: [
      ['Locus Map', '0.7.9'],
      ['Locus Draw', '0.13.0'],
      ['Diagram type', 'c4-context'],
      ['Profile', 'c4-reference-v1 (requested c4-alias-v1)'],
      ['Style', 'handwritten (hachure)'],
    ],
  });
  await page.locator('.lm-project-active .lm-project-navigation button', { hasText: 'Map Gamma Detail' }).click();
  await page.waitForFunction(() => document.querySelector('.lm-project-active .lm-view-chain')?.dataset.viewId === 'map-c-detail');
  await checkSettingsVersions(page, {
    runningVersion,
    expectedBuild: { locusMap: '0.7.9', locusDraw: '0.13.0' },
    forbidden: ['c4-context', 'c4-alias-v1', 'handwritten (hachure)'],
  });

  // Switch to Legacy map (no provenance) -> Document build versions disappears, never leaks Map Gamma or Map Beta or substitutes current viewer version.
  await page.locator('.lm-project-active .lm-project-navigation button', { hasText: 'Map Legacy' }).click();
  await page.waitForFunction(() => document.querySelector('.lm-project-active .lm-view-chain')?.dataset.mapId === 'map-legacy/map-legacy.locus-map.json');
  await checkSettingsVersions(page, {
    runningVersion,
    expectedBuild: null,
    forbidden: ['0.7.8-dev.20261220.g1a2b3c4', '0.9.7'],
  });

  // Switch to Unbuilt topic -> Viewer settings stays accessible with running version and no Document build versions.
  await page.locator('.lm-project-active .lm-project-navigation button', { hasText: 'Unbuilt Topic' }).click();
  await page.locator('.lm-project-active .lm-unbuilt-screen').waitFor();
  await checkSettingsVersions(page, {
    runningVersion,
    expectedBuild: null,
    forbidden: ['0.7.8-dev.20261220.g1a2b3c4', '0.9.7'],
  });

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
  // Rebuilt outer map MUST omit stale 0.7.4 · 0.9.3 and MUST NOT synthesize running viewer versions as build provenance.
  await checkSettingsVersions(page, {
    runningVersion,
    expectedBuild: null,
    forbidden: ['0.7.4', '0.9.3'],
  });

  // Opening the untouched nested child carried across rebuild STILL shows the child's own provenance (0.7.6 · 0.9.5).
  await openNodeInspector();
  await page.locator('.lm-project-active .lm-inspector .lm-canvas-open-full').click();
  await page.waitForFunction(() => document.querySelector('.lm-project-active .lm-view-chain')?.dataset.openCanvas === 'child-prov');
  await checkSettingsVersions(page, {
    runningVersion,
    expectedBuild: { locusMap: '0.7.6', locusDraw: '0.9.5' },
  });

  // A deep link must leave full-height drawing space even when several projects and Tasks are available.
  await page.evaluate(() => window.provenanceFixture.mount(undefined, { linked: true }));
  const header = activeHeader(page);
  const inspect = header.getByRole('button', { name: 'Inspect card', exact: true });
  await inspect.waitFor();
  await page.waitForFunction(() => window.provenanceFixture.isReady());
  const bounds = () => page.locator('.lm-project-active .lm-viewer-stage').first().boundingBox();
  for (const width of [1280, 1051, 900, 761, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    const area = await bounds();
    assert.ok(area.y <= 40 && area.y + area.height === 800, `Extra rows at ${width}px`);
    assert.ok(await header.evaluate(el => el.scrollWidth <= el.clientWidth), `Header overflow at ${width}px`);
    await assertNoPersistentVersions(page);
    await inspect.click({ trial: true });
    await settingsTrigger(page).click({ trial: true });
  }
  const beforeInspect = await bounds();
  await inspect.click();
  await page.locator('.lm-inspector[data-semantic-id="svc"]').waitFor();
  assert.deepEqual(await bounds(), beforeInspect, 'Inspecting a linked card moved the canvas');
  const more = header.getByRole('button', { name: 'Chain file actions' });
  await more.click();
  await header.locator('.lm-settings > summary').click();
  await header.getByLabel('Inspect a diagram item').waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await more.getAttribute('aria-expanded'), 'false');
  assert.deepEqual(await bounds(), beforeInspect);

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
