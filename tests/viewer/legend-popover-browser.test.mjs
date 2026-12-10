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

test('single vertical legend popover works across deployment, standard, task and retained maps in Chromium', {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' && 'Set LOCUS_MAP_BROWSER_TESTS=1.',
  timeout: 120000,
}, async t => {
  const temporary = await realpath(await mkdtemp(join(tmpdir(), 'map-legend-popover-')));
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

  // 1. Run the existing full camera + minimap + legend + retained-scene browser harness.
  const cameraPage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  cameraPage.setDefaultTimeout(20000);
  cameraPage.on('pageerror', error => t.diagnostic(error.stack));
  await cameraPage.goto(`http://127.0.0.1:${port}/tests/viewer/camera-browser.html`);
  await cameraPage.waitForFunction(() => document.querySelector('#result')?.textContent !== 'pending', undefined, { timeout: 60000 });
  const cameraResult = JSON.parse(await cameraPage.locator('#result').textContent());
  assert.equal(cameraResult.ok, true, cameraResult.error || 'camera-browser failed');
  await cameraPage.close();

  // 2. Exercise deployment map, standard map, task canvas, retained scene, dark theme, narrow viewport and scroll.
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(15000);
  page.on('pageerror', error => t.diagnostic(error.stack));
  await page.goto(`http://127.0.0.1:${port}/tests/viewer/legend-popover-browser.html`);
  await page.waitForFunction(() => window.legendFixture);
  const initInfo = await page.evaluate(() => window.legendFixture.init());
  assert.equal(initInfo.freshDeploymentHasLegendOnScene, false, 'fresh createScene omits painted legend');
  assert.equal(initInfo.retainedHasLegendOnScene, true, 'retained fixture carries painted legend');

  // 2a. Fresh deployment map: custom area & orange handoff in authored order, no canvas legend, camera preserved.
  await page.evaluate(() => window.legendFixture.mount('deployment'));
  await page.waitForFunction(() => window.legendFixture.state('deployment').ready);
  const deployState = await page.evaluate(() => window.legendFixture.state('deployment'));
  assert.equal(deployState.displayedLegendCount, 0);
  assert.equal(deployState.displayedHasTitle, true);
  assert.equal(deployState.displayedHasQuestion, true);
  assert.equal(deployState.displayedHasFooter, true);
  assert.equal(deployState.displayedHasNote, true);
  assert.equal(deployState.emittedValid, true);
  assert.equal(await page.locator('details.lm-diagram-guide').count(), 0);
  assert.equal(await page.locator('.lm-diagram-guide-popover').count(), 0);

  const stageBefore = await page.locator('.lm-viewer-stage').boundingBox();
  await page.locator('.lm-legend-toggle').click();
  await page.locator('.lm-diagram-guide-popover').waitFor();
  const deployLabels = await page.locator('.lm-diagram-role-label').allTextContents();
  assert.deepEqual(deployLabels, [
    'Граница доставки',
    'Проверенный стык / сигнал OK',
    'Ключевой шаг релиза',
    'Обычный шаг пайплайна',
  ]);
  // Verify vertical one-column layout and bounded placement above controls.
  const layoutCheck = await page.evaluate(() => {
    const popover = document.querySelector('.lm-diagram-guide-popover').getBoundingClientRect();
    const controls = document.querySelector('.lm-map-controls').getBoundingClientRect();
    const rows = [...document.querySelectorAll('.lm-diagram-role')].map(el => el.getBoundingClientRect());
    const stacked = rows.every((row, i) => i === 0 || row.top >= rows[i - 1].bottom - 1);
    return { aboveControls: popover.bottom <= controls.top + 1, stacked };
  });
  assert.deepEqual(layoutCheck, { aboveControls: true, stacked: true });
  const stageAfter = await page.locator('.lm-viewer-stage').boundingBox();
  assert.equal(stageAfter.height, stageBefore.height);
  const deployAfterOpen = await page.evaluate(() => window.legendFixture.state('deployment'));
  assert.deepEqual(deployAfterOpen.camera, deployState.camera);
  assert.equal(deployAfterOpen.changeCount, deployState.changeCount);

  // Dark theme toggle keeps popover readable and styled.
  await page.locator('.lm-settings > summary').click();
  await page.locator('.lm-theme-toggle').click();
  assert.equal(await page.locator('.lm-viewer').getAttribute('data-theme'), 'dark');
  await page.locator('.lm-theme-toggle').click();
  await page.locator('.lm-settings > summary').click();

  // Switching to standard map closes popover and exposes profile key.
  await page.evaluate(() => window.legendFixture.mount('standard'));
  await page.waitForFunction(() => window.legendFixture.state('standard').ready);
  assert.equal(await page.locator('.lm-diagram-guide-popover').count(), 0, 'map switch closes popover');
  await page.locator('.lm-legend-toggle').click();
  await page.locator('.lm-diagram-guide-popover').waitFor();
  const standardText = await page.locator('.lm-diagram-guide-popover').textContent();
  assert.match(standardText, /Component/);
  assert.match(standardText, /Data Store/);

  // Switching to bound task canvas closes popover and shows task relationship key.
  await page.evaluate(() => window.legendFixture.mount('tasks'));
  await page.waitForFunction(() => window.legendFixture.state('tasks').ready);
  assert.equal(await page.locator('.lm-diagram-guide-popover').count(), 0, 'switch to tasks closes popover');
  await page.locator('.lm-legend-toggle').click();
  await page.locator('.lm-diagram-guide-popover').waitFor();
  const taskLabels = await page.locator('.lm-diagram-role-label').allTextContents();
  assert.ok(taskLabels.includes('Blocks') && taskLabels.includes('Parent of'), `unexpected task labels: ${taskLabels}`);

  // Retained scene with painted legend suppresses canvas legend while keeping View/Edit round-trip valid.
  await page.evaluate(() => window.legendFixture.mount('retained'));
  await page.waitForFunction(() => window.legendFixture.state('retained').ready);
  const retainedState = await page.evaluate(() => window.legendFixture.state('retained'));
  assert.equal(retainedState.displayedLegendCount, 0, 'retained painted legend hidden from interactive canvas');
  assert.equal(retainedState.displayedHasTitle, true, 'retained title preserved');
  assert.equal(retainedState.emittedValid, true, 'retained emitted scene remains valid');
  assert.ok(retainedState.emittedLegendCount > 0, 'retained emitted scene preserves original legend elements');
  // Switch to Edit mode and back to View mode.
  await page.locator('.lm-mode button', { hasText: 'Edit' }).click();
  await page.waitForFunction(() => document.querySelector('.lm-viewer')?.dataset.mode === 'edit');
  await page.locator('.lm-mode button', { hasText: 'View' }).click();
  await page.waitForFunction(() => document.querySelector('.lm-viewer')?.dataset.mode === 'view');
  const retainedAfterEdit = await page.evaluate(() => window.legendFixture.state('retained'));
  assert.equal(retainedAfterEdit.displayedLegendCount, 0);
  assert.equal(retainedAfterEdit.emittedValid, true);

  // Narrow viewport with long legend list: no horizontal overflow, internal scroll enabled, Escape restores focus.
  await page.setViewportSize({ width: 390, height: 640 });
  await page.evaluate(() => window.legendFixture.mount('deploymentLong'));
  await page.waitForFunction(() => window.legendFixture.state('deploymentLong').ready);
  await page.locator('.lm-minimap-toggle').click();
  assert.equal(await page.locator('.lm-minimap-toggle').getAttribute('aria-expanded'), 'false');
  await page.locator('.lm-legend-toggle').click();
  await page.locator('.lm-diagram-guide-popover').waitFor();
  const narrowMetrics = await page.evaluate(() => {
    const popover = document.querySelector('.lm-diagram-guide-popover');
    const rect = popover.getBoundingClientRect();
    const stage = document.querySelector('.lm-viewer-stage').getBoundingClientRect();
    return {
      withinStageWidth: rect.left >= stage.left - 1 && rect.right <= stage.right + 1,
      withinStageTop: rect.top >= stage.top - 1,
      scrollsInternally: popover.scrollHeight > popover.clientHeight,
      noPageOverflow: document.documentElement.scrollWidth <= window.innerWidth,
    };
  });
  assert.deepEqual(narrowMetrics, {
    withinStageWidth: true,
    withinStageTop: true,
    scrollsInternally: true,
    noPageOverflow: true,
  });
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.lm-diagram-guide-popover'));
  const focusedClass = await page.evaluate(() => document.activeElement?.className);
  assert.equal(focusedClass, 'lm-legend-toggle');
});
