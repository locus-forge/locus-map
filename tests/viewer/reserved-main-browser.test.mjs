import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { initMainPage } from '../../scripts/lib/init-main.mjs';
import { projectView } from '../../src/adapter/chain.js';
import { resolveBrowserExecutable } from '../../src/authoring/browserExecutable.mjs';
import { compileDiagramSource } from '../../src/authoring/diagramSource.js';
import { saveChainBundle } from '../../src/bundle/chain.js';
import { sceneFor } from '../adapter/helpers.js';
import { launchWorkspace } from '../helpers/workspace-cli.mjs';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);
const drawRequire = createRequire(require.resolve('@locus-forge/locus-draw/package.json'));
const CLI = fileURLToPath(new URL('../../scripts/locus-map.mjs', import.meta.url));

async function makeMapText({ id, title, question }) {
  const { model, chain } = compileDiagramSource({
    schemaVersion: 1,
    id,
    title,
    ...(question && { question }),
    profile: 'editorial-v5',
    nodes: [{ id: 'core', label: title, kind: 'component' }],
    relations: [],
    layout: { mode: 'auto' },
  });
  const viewId = chain.rootViewId;
  const scene = sceneFor(projectView(model, chain, viewId));
  return saveChainBundle({ model, chain, scenes: { [viewId]: scene } });
}

const minimalSketch = JSON.stringify({
  type: 'excalidraw',
  version: 2,
  source: 'locus-map',
  elements: [{
    id: 'sketch-rect',
    type: 'rectangle',
    x: 40,
    y: 40,
    width: 1658,
    height: 480,
    angle: 0,
    strokeColor: '#1e1e1e',
    backgroundColor: '#e7f5ff',
    fillStyle: 'solid',
    strokeWidth: 2,
    strokeStyle: 'solid',
    roughness: 0,
    opacity: 100,
    groupIds: [],
    frameId: null,
    index: 'a0',
    roundness: null,
    seed: 1,
    version: 1,
    versionNonce: 1,
    isDeleted: false,
    boundElements: null,
    updated: 1,
    link: null,
    locked: false,
  }],
  appState: { viewBackgroundColor: '#ffffff' },
  files: {},
});

async function checkSketchSidebar(page, activeStage, drawing) {
  const divider = activeStage.getByRole('separator', { name: 'Diagram navigation width' });
  const box = await divider.boundingBox();
  const start = Math.floor(box.x + box.width / 2);
  const y = Math.floor(box.y + box.height / 2);
  // The left edge can be covered. Follow the rectangle's painted right edge
  // in screen pixels, including in Edit where the viewer zoom readout is hidden.
  const rightEdge = () => drawing.locator('canvas.static').evaluate(async canvas => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const rect = canvas.getBoundingClientRect();
    const line = canvas.getContext('2d').getImageData(0, Math.floor(canvas.height / 2), canvas.width, 1).data;
    for (let x = canvas.width - 1; x >= 0; x--) {
      if (line[4 * x + 3] && line[4 * x] < 150) return rect.left + x * rect.width / canvas.width;
    }
    throw new Error('Sketch outline missing');
  });
  const initial = await rightEdge();
  await page.mouse.move(start, y);
  await page.mouse.down();
  for (const target of [Math.round(page.viewportSize().width / 2), start]) {
    await page.mouse.move(target, y, { steps: 6 });
    assert.ok(Math.abs((await drawing.boundingBox()).x - target) <= 2, 'Contents did not follow the pointer');
    assert.ok(Math.abs(await rightEdge() - initial) <= 1, 'Contents moved the sketch');
  }
  await page.mouse.up();
}

async function checkPreviewWindow(page, activeStage) {
  const popup = activeStage.locator('.lm-canvas-preview');
  const handles = activeStage.locator('.lm-inspector-resize[data-preview]');
  const grip = popup.getByRole('group', { name: 'Move diagram window' });
  const percent = popup.getByRole('button', { name: 'Fit preview' });
  const parent = activeStage.locator('.lm-camera output');
  const originalZoom = await parent.textContent();
  const initialZoom = parseInt(await percent.textContent(), 10);
  const rect = () => popup.boundingBox();
  const start = await rect();
  const drag = async (target, dx, dy) => {
    const box = await target.boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    const hit = await target.evaluate((node, { x, y }) => {
      const el = document.elementFromPoint(x, y);
      return el === node ? null : el?.outerHTML.slice(0, 120);
    }, { x, y });
    assert.equal(hit, null, 'Covered window control: ' + hit);
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 5 });
    await page.mouse.up();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  };

  await drag(grip, -38, 24);
  const moved = await rect();
  assert.equal(moved.x, start.x - 38);
  assert.equal(moved.y, start.y + 24);
  await grip.press('Home');
  assert.deepEqual(await rect(), start);
  for (const edge of ['n', 'e', 's', 'w', 'ne', 'se', 'sw', 'nw']) {
    const handle = handles.locator(`[data-resize-edge="${edge}"]`);
    const dx = edge.includes('w') ? 12 : edge.includes('e') ? -12 : 0;
    const dy = edge.includes('n') ? 10 : edge.includes('s') ? -10 : 0;
    const old = await rect();
    await drag(handle, dx, dy);
    const resized = await rect();
    assert.equal(resized.width, old.width - Math.abs(dx), edge);
    assert.equal(resized.height, old.height - Math.abs(dy), edge);
    assert.equal(resized.x, old.x + Math.max(0, dx), edge);
    assert.equal(resized.y, old.y + Math.max(0, dy), edge);
    assert.equal(await percent.textContent(), initialZoom + '%', 'Window resize changed the diagram scale');
  }

  const frame = await rect();
  await popup.getByRole('button', { name: 'Zoom in preview' }).click();
  assert.equal(await percent.textContent(), initialZoom + 5 + '%');
  await popup.getByRole('button', { name: 'Zoom out preview' }).click();
  assert.equal(await percent.textContent(), initialZoom + '%');
  await percent.click();
  assert.ok(parseInt(await percent.textContent(), 10) < initialZoom, 'Fit ignored the resized window');
  assert.deepEqual(await rect(), frame, 'Preview zoom changed the window');
  assert.equal(await parent.textContent(), originalZoom, 'Preview controls zoomed the main diagram');
}

test('reserved main page end-to-end: default entry, pinned first row, source ↘ drilldowns to map & sketch, tab state, and freshness notice', {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' && 'Set LOCUS_MAP_BROWSER_TESTS=1 after npm run build.',
  timeout: 180_000,
}, async t => {
  const base = await realpath(await mkdtemp(path.join(tmpdir(), 'map-reserved-main-e2e-')));
  const stateDir = path.join(base, 'state');
  const homeDir = path.join(base, 'home');
  const repo = path.join(base, 'atlas-repo');
  const lib = path.join(repo, '.locus-map');
  let workspace, browser;
  t.after(async () => {
    await browser?.close();
    await workspace?.close();
    await rm(base, { recursive: true, force: true });
  });

  await mkdir(stateDir, { recursive: true });
  await mkdir(homeDir, { recursive: true });
  await mkdir(path.join(lib, 'alpha'), { recursive: true });
  await mkdir(path.join(lib, 'board'), { recursive: true });
  await writeFile(path.join(lib, 'alpha', 'alpha.locus-map.json'), await makeMapText({
    id: 'alpha-overview',
    title: 'Alpha Pipeline',
    question: 'How does Alpha ingest events?',
  }));
  await writeFile(path.join(lib, 'board', 'board.excalidraw'), minimalSketch);
  await writeFile(path.join(lib, 'locus-map.toml'), 'version = 1\ntitle = "Atlas Overview"\n');

  // 1. Scaffold and build .locus-map/main/main.mjs with real Chromium build CLI.
  const initResult = await initMainPage({ cwd: repo });
  const env = { ...process.env, LOCUS_MAP_STATE_DIR: stateDir };
  const { stdout } = await execFileAsync(
    process.execPath,
    [CLI, 'build', '--source', initResult.displayPath],
    { cwd: repo, env },
  );
  const buildResult = JSON.parse(stdout);
  assert.equal(buildResult.publication, 'published');
  assert.equal(buildResult.publishedBundlePath, '.locus-map/main/main.locus-map.json');

  // Poison main.mjs so any accidental viewer auto-execution crashes loudly.
  await writeFile(initResult.path, 'throw new Error("Viewer must never auto-execute main.mjs");\n');

  // 2. Launch real workspace viewer and open in Chromium.
  const prevStateDir = process.env.LOCUS_MAP_STATE_DIR;
  process.env.LOCUS_MAP_STATE_DIR = stateDir;
  t.after(() => {
    if (prevStateDir === undefined) delete process.env.LOCUS_MAP_STATE_DIR;
    else process.env.LOCUS_MAP_STATE_DIR = prevStateDir;
  });

  workspace = await launchWorkspace({ cwd: repo, home: homeDir });
  browser = await drawRequire('playwright-core').chromium.launch({
    executablePath: (await resolveBrowserExecutable()).path,
    args: ['--disable-gpu', '--use-mock-keychain'],
  });
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
  page.setDefaultTimeout(15000);
  page.on('pageerror', error => t.diagnostic(error.stack));

  await page.goto(workspace.url.href);
  const rail = page.locator('.lm-project-active > .lm-project-active nav[aria-label="Contents"]');

  // 3. Default entry opens main, pinned first at depth 0 using model.title ("Atlas Overview"), NOT raw "main".
  await rail.locator('[data-target-map-id="main/main.locus-map.json"][aria-current="page"]').waitFor();
  const rows = await rail.evaluate(nav => [...nav.querySelectorAll('.lm-tree-row')].map(row => ({
    map: row.querySelector('.lm-tree-destination')?.dataset.targetMapId,
    title: row.querySelector('strong')?.textContent,
    depth: row.style.getPropertyValue('--tree-depth').trim(),
    isMain: row.dataset.main === 'true',
    isRoot: row.dataset.root === 'true',
  })));
  assert.deepEqual(rows, [
    { map: 'main/main.locus-map.json', title: 'Atlas Overview', depth: '0', isMain: true, isRoot: true },
    { map: 'alpha/alpha.locus-map.json', title: 'Alpha Pipeline', depth: '0', isMain: false, isRoot: true },
    { map: 'board/board.excalidraw', title: 'board', depth: '0', isMain: false, isRoot: true },
  ]);

  // No freshness notice initially.
  assert.equal(await page.locator('.lm-map-input-notice[data-notice-kind="main-freshness"]').count(), 0);

  // 4. Zero-boilerplate ↘ drilldowns exist for BOTH alpha (.locus-map.json) and board (.excalidraw).
  const alphaDrilldown = page.locator('.lm-project-active > .lm-project-active .lm-drilldown button[aria-label*="Alpha Pipeline"]');
  const boardDrilldown = page.locator('.lm-project-active > .lm-project-active .lm-drilldown button[aria-label*="board"]');
  await alphaDrilldown.waitFor();
  await boardDrilldown.waitFor();

  // The generated row starts at a thin marker. Click the label alongside it.
  const activeStage = page.locator('.lm-project-active > .lm-project-active');
  const inspector = activeStage.locator('.lm-inspector');
  const clickAlpha = async () => {
    const badge = await alphaDrilldown.boundingBox();
    const scale = parseInt(await activeStage.locator('.lm-camera output').textContent(), 10) / 100;
    await page.mouse.click(badge.x + badge.width / 2 + 45 * scale, badge.y + badge.height / 2 + 6 * scale);
  };
  await clickAlpha();
  await inspector.getByText('How does Alpha ingest events?').waitFor();
  assert.equal(await activeStage.locator('.lm-canvas-preview, .lm-details-section').count(), 0);
  await inspector.getByRole('button', { name: 'Close details' }).click();

  // Only an explicit browser choice enables destination previews. Check persistence.
  const settings = activeStage.getByRole('button', { name: 'Viewer settings', exact: true });
  const preference = activeStage.getByRole('checkbox', { name: 'Preview linked diagrams' });
  await settings.click();
  assert.equal(await preference.isChecked(), false);
  await preference.check();
  await page.reload();
  await alphaDrilldown.waitFor();
  await clickAlpha();
  await activeStage.locator('.lm-canvas-preview-stage[aria-busy="false"] canvas').first().waitFor();
  await activeStage.getByRole('button', { name: 'Close diagram', exact: true }).click();
  await activeStage.locator('summary[aria-label="Options"]').click();
  await activeStage.locator('select[aria-label="Inspect a diagram item"]').selectOption('node:alpha');
  await inspector.getByText('Preview diagram: Alpha Pipeline').waitFor();
  await inspector.locator('.lm-details-section .lm-preview-action').click();
  await activeStage.locator('.lm-canvas-preview-stage[aria-busy="false"] canvas').first().waitFor();
  await activeStage.getByRole('button', { name: 'Close diagram', exact: true }).click();
  await activeStage.locator('summary[aria-label="Options"]').click();
  await activeStage.locator('select[aria-label="Inspect a diagram item"]').selectOption('node:board');
  await inspector.getByText('Preview diagram: board').waitFor();
  await inspector.locator('.lm-details-section .lm-preview-action').click();
  await activeStage.locator('.lm-canvas-preview-stage[aria-busy="false"] canvas').first().waitFor();
  await checkPreviewWindow(page, activeStage);
  await activeStage.getByRole('button', { name: 'Close diagram', exact: true }).click();
  assert.equal(await activeStage.locator('.lm-settings[open]').count(), 0);
  await inspector.getByRole('button', { name: 'Close details' }).click();
  await inspector.waitFor({ state: 'detached' });

  await settings.click();
  assert.equal(await preference.isChecked(), true);
  await preference.uncheck();
  await page.keyboard.press('Escape');
  await clickAlpha();
  await inspector.getByText('How does Alpha ingest events?').waitFor();
  await inspector.getByRole('button', { name: 'Close details' }).click();

  // Click ↘ on Alpha -> opens Alpha Pipeline with Return to pill -> click Return to -> back to main.
  await alphaDrilldown.click();
  await rail.locator('[data-target-map-id="alpha/alpha.locus-map.json"][aria-current="page"]').waitFor();
  const returnPill = page.locator('.lm-project-active > .lm-project-active .lm-return-source');
  await returnPill.waitFor();
  await returnPill.click();
  await rail.locator('[data-target-map-id="main/main.locus-map.json"][aria-current="page"]').waitFor();

  // Click ↘ on Board -> opens .excalidraw sketch -> click first row in Contents -> back to main.
  await boardDrilldown.waitFor();
  await boardDrilldown.click();
  await rail.locator('[data-target-map-id="board/board.excalidraw"][aria-current="page"]').waitFor();
  const drawing = activeStage.locator('.lm-sketch-canvas');
  const percent = value => drawing.locator('output[aria-label="Current zoom"]').filter({ hasText: new RegExp('^' + value + '%$') }).waitFor();
  const fit = drawing.getByRole('button', { name: 'Fit', exact: true });
  const original = page.viewportSize();
  const bounds = await drawing.boundingBox();
  // At 1,076 px the 1,658-unit sketch has a full fitted width of 61%.
  const width = original.width + 1076 - Math.round(bounds.width);
  await page.setViewportSize({ width, height: original.height });
  await percent(55);
  await checkSketchSidebar(page, activeStage, drawing);
  await percent(55);
  await fit.click();
  await percent(56);
  await fit.click();
  await percent(56);
  await page.setViewportSize({ width: width - 100, height: original.height });
  await percent(50);
  await page.setViewportSize({ width, height: original.height });
  await percent(56);
  await drawing.getByRole('button', { name: 'Zoom in' }).click();
  await percent(61);
  await activeStage.locator('.lm-mode').getByText('Edit', { exact: true }).click();
  await checkSketchSidebar(page, activeStage, drawing);
  await activeStage.locator('.lm-mode').getByText('View', { exact: true }).click();
  await percent(61);
  await page.setViewportSize({ width: width - 100, height: original.height });
  await percent(61);
  await rail.locator('[data-target-map-id="main/main.locus-map.json"]').click();
  await boardDrilldown.click();
  await percent(61);
  await page.setViewportSize(original);
  await rail.locator('[data-target-map-id="main/main.locus-map.json"]').click();
  await rail.locator('[data-target-map-id="main/main.locus-map.json"][aria-current="page"]').waitFor();

  // 5. Clicking Alpha directly in Contents does NOT attach a permanent Return to pill.
  await rail.locator('[data-target-map-id="alpha/alpha.locus-map.json"]').click();
  await rail.locator('[data-target-map-id="alpha/alpha.locus-map.json"][aria-current="page"]').waitFor();
  assert.equal(await page.locator('.lm-project-active > .lm-project-active .lm-return-source').count(), 0);

  // 6. Switching to Personal tab and back preserves last route (Alpha); clicking first row returns to main.
  const tabs = page.locator('.lm-project-active .lm-project-tabs');
  await tabs.getByRole('button', { name: 'Personal', exact: true }).click();
  await tabs.getByRole('button', { name: 'atlas-repo', exact: true }).click();
  await rail.locator('[data-target-map-id="alpha/alpha.locus-map.json"][aria-current="page"]').waitFor();
  await rail.locator('[data-target-map-id="main/main.locus-map.json"]').click();
  await rail.locator('[data-target-map-id="main/main.locus-map.json"][aria-current="page"]').waitFor();

  // 7. Add a new topic on disk, click Refresh library -> new topic appears in Contents AND freshness notice appears!
  await mkdir(path.join(lib, 'gamma'), { recursive: true });
  await writeFile(path.join(lib, 'gamma', 'gamma.locus-map.json'), await makeMapText({
    id: 'gamma-overview',
    title: 'Gamma Service',
  }));
  await page.locator('.lm-project-active > .lm-project-active button[aria-label="Refresh library"]').click();
  await rail.locator('[data-target-map-id="gamma/gamma.locus-map.json"]').waitFor();

  const notice = page.locator('.lm-map-input-notice[data-notice-kind="main-freshness"]');
  await notice.waitFor();
  const noticeText = await notice.textContent();
  assert.match(noticeText, /Project pages changed/);
  assert.match(noticeText, /rebuild main/);
  assert.match(noticeText, /locus-map build --source \.locus-map\/main\/main\.mjs/);

  // 8. Reload browser (hash stripped) -> workspace credential is restored into initial projectClient
  //    so clicking Refresh library immediately sends X-Locus-Workspace and updates freshness.
  await page.reload();
  await rail.locator('[data-target-map-id="main/main.locus-map.json"][aria-current="page"]').waitFor();
  await mkdir(path.join(lib, 'delta'), { recursive: true });
  await writeFile(path.join(lib, 'delta', 'delta.locus-map.json'), await makeMapText({
    id: 'delta-overview',
    title: 'Delta Worker',
  }));
  const refreshRequestPromise = page.waitForRequest(
    req => req.url().includes('/api/project?') && req.url().includes('refresh=1'),
  );
  await page.locator('.lm-project-active > .lm-project-active button[aria-label="Refresh library"]').click();
  const refreshRequest = await refreshRequestPromise;
  assert.ok(refreshRequest.headers()['x-locus-workspace'], 'reload Refresh library must send X-Locus-Workspace immediately');
  await rail.locator('[data-target-map-id="delta/delta.locus-map.json"]').waitFor();
  await page.locator('.lm-map-input-notice[data-notice-kind="main-freshness"]', { hasText: 'delta' }).waitFor();
});
