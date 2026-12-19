import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { projectView } from '../../src/adapter/chain.js';
import { resolveBrowserExecutable } from '../../src/authoring/browserExecutable.mjs';
import { compileDiagramSource } from '../../src/authoring/diagramSource.js';
import { saveChainBundle } from '../../src/bundle/chain.js';
import { sceneFor } from '../adapter/helpers.js';
import { launchWorkspace } from '../helpers/workspace-cli.mjs';

const require = createRequire(import.meta.url);
const drawRequire = createRequire(require.resolve('@locus-forge/locus-draw/package.json'));

async function makeMapText({ id, title, nodes }) {
  const { model, chain } = compileDiagramSource({
    schemaVersion: 1,
    id,
    title,
    profile: 'editorial-v5',
    nodes,
    relations: [],
    layout: { mode: 'auto' },
  });
  const viewId = chain.rootViewId;
  const scene = sceneFor(projectView(model, chain, viewId));
  return { viewId, text: await saveChainBundle({ model, chain, scenes: { [viewId]: scene } }) };
}

async function atomicWrite(targetPath, text) {
  const tmp = path.join(path.dirname(targetPath), `.atomic-${Date.now()}-${Math.random().toString(16).slice(2)}.tmp`);
  await fs.writeFile(tmp, text);
  await fs.rename(tmp, targetPath);
}

test('Issue #33 end-to-end: atomic rebuild refresh & reload, missing deep links & recovery, and dirty editor lock preservation', {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' && 'Set LOCUS_MAP_BROWSER_TESTS=1 after npm run build.',
  timeout: 180_000,
}, async t => {
  const base = await fs.realpath(await fs.mkdtemp(path.join(tmpdir(), 'map-issue-33-e2e-')));
  const homeDir = path.join(base, 'home');
  const demoRepo = path.join(base, 'demo-repo');
  const lib = path.join(demoRepo, '.locus-map');
  let roWorkspace, rwWorkspace, standaloneViewer, browser;
  t.after(async () => {
    await browser?.close();
    await roWorkspace?.close();
    await rwWorkspace?.close();
    await standaloneViewer?.close();
    await fs.rm(base, { recursive: true, force: true });
  });

  await fs.mkdir(path.join(homeDir, '.locus-map'), { recursive: true });
  await fs.mkdir(path.join(lib, 'home'), { recursive: true });
  await fs.mkdir(path.join(lib, 'target'), { recursive: true });

  const homeMapId = 'home/home.locus-map.json';
  const targetMapId = 'target/target.locus-map.json';
  const targetFile = path.join(lib, targetMapId);

  const homeBuilt = await makeMapText({
    id: 'demo-home',
    title: 'Demo Home',
    nodes: [{ id: 'entry-node', label: 'Entry Node', kind: 'component', body: 'Home diagram body' }],
  });
  const targetV1 = await makeMapText({
    id: 'demo-target',
    title: 'Target Architecture',
    nodes: [
      { id: 'core', label: 'Core Engine', kind: 'component', body: 'Initial target body v1' },
      { id: 'aux', label: 'Aux Service', kind: 'component', body: 'Auxiliary body' },
    ],
  });
  const targetViewId = targetV1.viewId;

  await fs.writeFile(path.join(lib, homeMapId), homeBuilt.text);
  await fs.writeFile(targetFile, targetV1.text);
  await fs.writeFile(
    path.join(lib, 'locus-map.toml'),
    `version = 1\nentry = { map = ${JSON.stringify(homeMapId)}, view = ${JSON.stringify(homeBuilt.viewId)} }\n`,
  );
  await fs.writeFile(
    path.join(homeDir, '.locus-map', 'projects.toml'),
    `[[projects]]\nname = "Demo"\nfolder = ${JSON.stringify(lib)}\nsource_root = ${JSON.stringify(demoRepo)}\n`,
  );

  browser = await drawRequire('playwright-core').chromium.launch({
    executablePath: (await resolveBrowserExecutable()).path,
    args: ['--disable-gpu', '--use-mock-keychain'],
  });
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
  page.setDefaultTimeout(15000);
  page.on('pageerror', error => t.diagnostic(error.stack));

  const activeStage = page.locator('.lm-project-active > .lm-project-active');
  const rail = activeStage.locator('nav[aria-label="Contents"]');

  const inspectNodeBody = async nodeId => {
    const inspectBtn = activeStage.locator('.lm-route-context button', { hasText: 'Inspect card' });
    if (await inspectBtn.count()) {
      await inspectBtn.waitFor({ state: 'visible' });
      await inspectBtn.click();
    } else {
      await activeStage.locator('summary[aria-label="Options"]').click();
      await activeStage.locator('select[aria-label="Inspect a diagram item"]').selectOption(`node:${nodeId}`);
      await activeStage.locator('summary[aria-label="Options"]').click();
    }
    const inspector = activeStage.locator('.lm-inspector');
    await inspector.waitFor();
    const text = await inspector.textContent();
    await inspector.getByRole('button', { name: 'Close details' }).click();
    await inspector.waitFor({ state: 'detached' });
    return text;
  };
  const clickRefreshAndWait = async () => {
    const refreshBtn = activeStage.locator('button[aria-label="Refresh library"]');
    await refreshBtn.click();
    await activeStage.locator('button[aria-label="Refresh library"]:not([disabled])').waitFor();
    await page.locator('.lm-project-pending').waitFor({ state: 'detached' });
  };

  // =========================================================================
  // (a) Clean external atomic rebuild + Refresh library + browser reload
  // =========================================================================
  roWorkspace = await launchWorkspace({ cwd: demoRepo, home: homeDir, args: ['--port', '0', '--read-only'] });
  const roOrigin = roWorkspace.url.origin;
  const roToken = new URLSearchParams(roWorkspace.url.hash.slice(1)).get('workspace');
  assert.ok(roToken);

  const deepLinkUrl = `${roOrigin}/?tab=Demo&map=${encodeURIComponent(targetMapId)}&view=${encodeURIComponent(targetViewId)}&node=core`;
  await page.goto(deepLinkUrl);
  await rail.locator(`[data-target-map-id="${targetMapId}"][aria-current="page"]`).waitFor();
  await activeStage.locator('.lm-located-node[data-node-id="core"]').waitFor();
  assert.match(await inspectNodeBody('core'), /Initial target body v1/);

  // Replacing an inactive file can fail navigation without ever entering Edit.
  await rail.locator(`[data-target-map-id="${homeMapId}"]`).click();
  await rail.locator(`[data-target-map-id="${homeMapId}"][aria-current="page"]`).waitFor();
  await atomicWrite(targetFile, targetV1.text);
  await rail.locator(`[data-target-map-id="${targetMapId}"]`).click();
  await activeStage.locator('.lm-chain-file-message', { hasText: 'DOCUMENT_CHANGED' }).waitFor();
  await activeStage.getByRole('button', { name: 'Open latest version' }).click();
  await rail.locator(`[data-target-map-id="${targetMapId}"][aria-current="page"]`).waitFor();
  assert.match(await inspectNodeBody('core'), /Initial target body v1/);

  // A replaced library entry must not make an unrelated deep link look broken.
  await atomicWrite(path.join(lib, homeMapId), homeBuilt.text);
  await page.goto(deepLinkUrl);
  await activeStage.locator('.lm-located-node[data-node-id="core"]').waitFor();
  const warnings = activeStage.getByRole('button', { name: 'Library warnings (1)' });
  await warnings.click();
  const libraryWarningText = await activeStage.getByRole('dialog', { name: 'Library warnings' }).innerText();
  assert.ok(libraryWarningText.includes(homeMapId));
  assert.match(libraryWarningText, /changed on disk.*Refresh library/u);
  assert.doesNotMatch(libraryWarningText, /missing/iu);
  await page.keyboard.press('Escape');

  // Control: add a new sibling map and atomically replace target (same model ID & path, new inode).
  const addedMapId = 'added/added.locus-map.json';
  await fs.mkdir(path.join(lib, 'added'), { recursive: true });
  await fs.writeFile(
    path.join(lib, addedMapId),
    (await makeMapText({ id: 'demo-added', title: 'Added Topic', nodes: [{ id: 'a', label: 'A', kind: 'component' }] })).text,
  );
  const targetV2 = await makeMapText({
    id: 'demo-target',
    title: 'Target Architecture',
    nodes: [
      { id: 'core', label: 'Core Engine', kind: 'component', body: 'Rebuilt target body v2' },
      { id: 'aux', label: 'Aux Service', kind: 'component', body: 'Auxiliary body' },
    ],
  });
  await atomicWrite(targetFile, targetV2.text);

  // Click Refresh library -> discovers added map, revalidates replaced target, updates content, keeps map/view/node.
  await clickRefreshAndWait();
  await rail.locator(`[data-target-map-id="${addedMapId}"]`).waitFor();
  assert.equal(await activeStage.getByRole('button', { name: /Library warnings/u }).count(), 0);
  await rail.locator(`[data-target-map-id="${homeMapId}"]`).waitFor();
  await activeStage.locator('.lm-located-node[data-node-id="core"]').waitFor();
  const afterRefreshUrl = new URL(page.url());
  assert.equal(afterRefreshUrl.searchParams.get('map'), targetMapId);
  assert.equal(afterRefreshUrl.searchParams.get('view'), targetViewId);
  assert.equal(afterRefreshUrl.searchParams.get('node'), 'core');
  assert.match(await inspectNodeBody('core'), /Rebuilt target body v2/);

  // Unchanged Refresh library must keep an open Inspector open without relocating/closing it.
  await activeStage.locator('.lm-route-context button', { hasText: 'Inspect card' }).click();
  await activeStage.locator('.lm-inspector').waitFor();
  await clickRefreshAndWait();
  assert.equal(await activeStage.locator('.lm-inspector').isVisible(), true, 'unchanged Refresh library must keep open Inspector visible');
  await activeStage.locator('.lm-inspector').getByRole('button', { name: 'Close details' }).click();
  await activeStage.locator('.lm-inspector').waitFor({ state: 'detached' });

  // Built map with namesake .mjs -> removing built JSON while keeping .mjs preserves map/view/node on Refresh,
  // and restoring the built JSON + Refresh recovers the exact view and selected node.
  const targetMjs = path.join(lib, 'target', 'target.mjs');
  await fs.writeFile(targetMjs, 'throw new Error("NEVER EXECUTE TARGET MJS");\n');
  const parkedForUnbuilt = path.join(base, 'parked-unbuilt-target.locus-map.json');
  await fs.rename(targetFile, parkedForUnbuilt);
  await clickRefreshAndWait();
  const unbuiltMissingScreen = activeStage.locator('.lm-missing-screen');
  await unbuiltMissingScreen.waitFor();
  assert.equal(await unbuiltMissingScreen.getAttribute('data-missing-reason'), 'unbuilt-mismatch');
  const unbuiltUrl = new URL(page.url());
  assert.equal(unbuiltUrl.searchParams.get('map'), targetMapId);
  assert.equal(unbuiltUrl.searchParams.get('view'), targetViewId, 'removing built JSON must preserve view bookmark instead of rewriting to view=unbuilt');
  assert.equal(unbuiltUrl.searchParams.get('node'), 'core', 'removing built JSON must preserve selected node bookmark');
  await fs.rename(parkedForUnbuilt, targetFile);
  await unbuiltMissingScreen.locator('.lm-missing-card').getByRole('button', { name: 'Refresh library' }).click();
  await rail.locator(`[data-target-map-id="${targetMapId}"][aria-current="page"]`).waitFor();
  await activeStage.locator('.lm-located-node[data-node-id="core"]').waitFor();
  assert.equal(new URL(page.url()).searchParams.get('view'), targetViewId);
  assert.equal(new URL(page.url()).searchParams.get('node'), 'core');
  await fs.rm(targetMjs);

  // Atomically replace target again -> browser reload (Cmd+R) displays updated content and keeps map/view/node.
  const targetV3 = await makeMapText({
    id: 'demo-target',
    title: 'Target Architecture',
    nodes: [
      { id: 'core', label: 'Core Engine', kind: 'component', body: 'Reloaded target body v3' },
      { id: 'aux', label: 'Aux Service', kind: 'component', body: 'Auxiliary body' },
    ],
  });
  await atomicWrite(targetFile, targetV3.text);
  await page.reload();
  await rail.locator(`[data-target-map-id="${targetMapId}"][aria-current="page"]`).waitFor();
  await activeStage.locator('.lm-located-node[data-node-id="core"]').waitFor();
  const afterReloadUrl = new URL(page.url());
  assert.equal(afterReloadUrl.searchParams.get('map'), targetMapId);
  assert.equal(afterReloadUrl.searchParams.get('view'), targetViewId);
  assert.equal(afterReloadUrl.searchParams.get('node'), 'core');
  assert.match(await inspectNodeBody('core'), /Reloaded target body v3/);

  // Atomically rebuild removing the previously selected node -> Refresh updates content and clears stale node param.
  const targetWithoutCore = await makeMapText({
    id: 'demo-target',
    title: 'Target Architecture',
    nodes: [{ id: 'aux', label: 'Aux Service', kind: 'component', body: 'Only aux remains' }],
  });
  await atomicWrite(targetFile, targetWithoutCore.text);
  await clickRefreshAndWait();
  await page.waitForFunction(() => !new URL(window.location.href).searchParams.has('node'));
  await rail.locator(`[data-target-map-id="${targetMapId}"][aria-current="page"]`).waitFor();
  assert.match(await inspectNodeBody('aux'), /Only aux remains/);

  // Restore target with core before moving it away for missing-link tests.
  await atomicWrite(targetFile, targetV3.text);

  // =========================================================================
  // (b) Missing / moved deep-link bookmark + visible recovery
  // =========================================================================
  const parkedTarget = path.join(base, 'parked-target.locus-map.json');
  await fs.rename(targetFile, parkedTarget);

  // Follow /?tab=Demo&map=... bookmark while target is missing.
  const bookmarkUrl = `${roOrigin}/?tab=Demo&map=${encodeURIComponent(targetMapId)}`;
  await page.goto(bookmarkUrl);
  const missingScreen = activeStage.locator('.lm-missing-screen');
  await missingScreen.waitFor();
  assert.equal(await missingScreen.getAttribute('data-missing-map'), targetMapId);
  assert.equal(await missingScreen.getAttribute('data-missing-reason'), 'not-found');

  // Requested address stays visible in BOTH the browser URL and the UI without leaking operator tokens.
  const missingCurrentUrl = new URL(page.url());
  assert.equal(missingCurrentUrl.searchParams.get('map'), targetMapId);
  assert.equal(missingCurrentUrl.hash, '', 'missing deep-link URL must never carry operator tokens');
  assert.ok(!page.url().includes(roToken), 'missing deep-link URL must never leak workspace token');
  const addressText = await missingScreen.locator('[data-missing-address="true"]').textContent();
  assert.match(addressText, /target\/target\.locus-map\.json/);

  // Must NOT silently open Demo Home; offers Refresh library, Open project entry, and Available maps + Contents.
  const missingCard = missingScreen.locator('.lm-missing-card');
  await missingCard.getByRole('button', { name: 'Refresh library' }).waitFor();
  await missingCard.getByRole('button', { name: /Open project entry \(Demo Home\)/ }).waitFor();
  await missingCard.locator(`[data-choice-map-id="${homeMapId}"]`).waitFor();
  await rail.locator(`[data-target-map-id="${homeMapId}"]`).waitFor();

  // Restore target to its original relative path -> click Refresh library -> recovers cleanly to intended canvas.
  await fs.rename(parkedTarget, targetFile);
  await missingCard.getByRole('button', { name: 'Refresh library' }).click();
  await rail.locator(`[data-target-map-id="${targetMapId}"][aria-current="page"]`).waitFor();
  assert.equal(new URL(page.url()).searchParams.get('map'), targetMapId);
  assert.equal(new URL(page.url()).searchParams.get('view'), targetViewId);
  assert.match(await inspectNodeBody('core'), /Reloaded target body v3/);

  // Retained cleanly through both page reload and Refresh library.
  await page.reload();
  await rail.locator(`[data-target-map-id="${targetMapId}"][aria-current="page"]`).waitFor();
  await clickRefreshAndWait();
  await rail.locator(`[data-target-map-id="${targetMapId}"][aria-current="page"]`).waitFor();

  // Also verify project-less standalone /?map=... missing bookmark, explicit entry choice, and Back preserving missing bookmark in history.
  await fs.rename(targetFile, parkedTarget);
  standaloneViewer = await launchWorkspace({ cwd: demoRepo, home: homeDir, args: ['--local', '--port', '0', '--read-only'] });
  const standaloneToken = new URLSearchParams(standaloneViewer.url.hash.slice(1)).get('workspace');
  await page.goto(`${standaloneViewer.url.origin}/?map=${encodeURIComponent(targetMapId)}`);
  await missingScreen.waitFor();
  assert.equal(new URL(page.url()).searchParams.get('map'), targetMapId);
  assert.equal(new URL(page.url()).hash, '');
  if (standaloneToken) assert.ok(!page.url().includes(standaloneToken));
  await missingScreen.getByRole('button', { name: /Open project entry \(Demo Home\)/ }).click();
  await rail.locator(`[data-target-map-id="${homeMapId}"][aria-current="page"]`).waitFor();
  // Choosing another map from MissingMapScreen must push history so Back returns to the missing bookmark.
  await page.goBack();
  await missingScreen.waitFor();
  assert.equal(await missingScreen.getAttribute('data-missing-map'), targetMapId);
  assert.equal(new URL(page.url()).searchParams.get('map'), targetMapId);

  await fs.rename(parkedTarget, targetFile);
  await standaloneViewer.close();
  standaloneViewer = null;

  // Unmatched explicit ?tab=... with a map that exists in default project Demo must NOT silently open Demo Home.
  const unmatchedTabUrl = `${roOrigin}/?tab=UnregisteredTab&map=${encodeURIComponent(homeMapId)}`;
  await page.goto(unmatchedTabUrl);
  const missingProjectScreen = page.locator('.lm-missing-screen[data-missing-reason="project-not-found"]');
  await missingProjectScreen.waitFor();
  assert.equal(await missingProjectScreen.getAttribute('data-missing-project-tab'), 'UnregisteredTab');
  assert.equal(await missingProjectScreen.getAttribute('data-missing-map'), homeMapId);
  assert.equal(new URL(page.url()).searchParams.get('tab'), 'UnregisteredTab');
  assert.equal(new URL(page.url()).hash, '');
  assert.ok(!page.url().includes(roToken));
  assert.equal(await page.locator('[data-map-id]').count(), 0, 'unmatched tab must not silently open another project canvas');
  await missingProjectScreen.getByRole('button', { name: 'Open Demo' }).click();
  await rail.locator(`[data-target-map-id="${homeMapId}"][aria-current="page"]`).waitFor();
  const demoProjectId = new URL(page.url()).searchParams.get('project');

  // Conflicting ?tab=... + ?project=... or ?document=... must NOT request /api/project or open Demo before recovery click.
  const conflictingProjectRequests = [];
  const trackConflictingProjectRequests = request => {
    if (new URL(request.url()).pathname === '/api/project') conflictingProjectRequests.push(request.url());
  };
  page.on('request', trackConflictingProjectRequests);
  try {
    const conflictingTabUrl = `${roOrigin}/?tab=Retired&project=${encodeURIComponent(demoProjectId)}#workspace=secret&write=secret`;
    await page.goto(conflictingTabUrl);
    const conflictingScreen = page.locator('.lm-missing-screen[data-missing-reason="conflicting-selector"]');
    await conflictingScreen.waitFor();
    assert.equal(await conflictingScreen.getAttribute('data-missing-project-tab'), 'Retired');
    assert.equal(new URL(page.url()).hash, '');
    assert.ok(!page.url().includes('secret'));
    assert.ok(!page.url().includes(roToken));
    assert.equal(await page.locator('[data-map-id]').count(), 0, 'conflicting tab+project must not silently open another project canvas');
    assert.deepEqual(conflictingProjectRequests, [], 'conflicting ?tab+&project= must not request /api/project before recovery click');

    const conflictingDocUrl = `${roOrigin}/?tab=Retired&document=${encodeURIComponent('/tmp/other.locus-map.json')}#write=secret`;
    await page.goto(conflictingDocUrl);
    await conflictingScreen.waitFor();
    assert.equal(await conflictingScreen.getAttribute('data-missing-project-tab'), 'Retired');
    assert.equal(new URL(page.url()).hash, '');
    assert.ok(!page.url().includes('secret'));
    assert.ok(!page.url().includes(roToken));
    assert.equal(await page.locator('[data-map-id]').count(), 0, 'conflicting tab+document must not silently open another project canvas');
    assert.deepEqual(conflictingProjectRequests, [], 'conflicting ?tab+&document= must not request /api/project before recovery click');
  } finally {
    page.off('request', trackConflictingProjectRequests);
  }
  await page.locator('.lm-missing-screen[data-missing-reason="conflicting-selector"]').getByRole('button', { name: 'Open default project' }).click();
  await rail.locator(`[data-target-map-id="${homeMapId}"][aria-current="page"]`).waitFor();

  // Slow refresh + concurrent navigation on a clean map must not cancel the newer navigation.
  await rail.locator(`[data-target-map-id="${targetMapId}"]`).click();
  await rail.locator(`[data-target-map-id="${targetMapId}"][aria-current="page"]`).waitFor();
  const cleanRefreshStarted = Promise.withResolvers();
  const releaseCleanRefresh = Promise.withResolvers();
  const cleanRefreshMatcher = url => url.pathname === '/api/project' && url.searchParams.get('refresh') === '1';
  await page.route(cleanRefreshMatcher, async route => {
    const response = await route.fetch();
    cleanRefreshStarted.resolve();
    await releaseCleanRefresh.promise;
    try { await route.fulfill({ response }); } catch { /* Aborted by concurrent navigation. */ }
  }, { times: 1 });
  await activeStage.locator('button[aria-label="Refresh library"]').click();
  await cleanRefreshStarted.promise;
  await rail.locator(`[data-target-map-id="${homeMapId}"]`).click();
  await rail.locator(`[data-target-map-id="${homeMapId}"][aria-current="page"]`).waitFor();
  releaseCleanRefresh.resolve();
  await page.unroute(cleanRefreshMatcher);
  await page.waitForTimeout(80);
  await rail.locator(`[data-target-map-id="${homeMapId}"][aria-current="page"]`).waitFor();
  assert.equal(await activeStage.locator('.lm-chain-file-message').count(), 0);

  await roWorkspace.close();
  roWorkspace = null;

  // =========================================================================
  // (c) Dirty editor with unsaved changes + write lock preservation on Refresh
  // =========================================================================
  rwWorkspace = await launchWorkspace({ cwd: demoRepo, home: homeDir, args: ['--port', '0'] });
  await page.goto(rwWorkspace.url.href);
  await rail.locator(`[data-target-map-id="${homeMapId}"][aria-current="page"]`).waitFor();
  await rail.locator(`[data-target-map-id="${targetMapId}"]`).click();
  await rail.locator(`[data-target-map-id="${targetMapId}"][aria-current="page"]`).waitFor();

  const lockFile = path.join(lib, 'target', '.target.locus-map.json.locus-map.lock');
  const beforeEdit = JSON.parse(await fs.readFile(targetFile, 'utf8'));
  const lockBefore = await fs.lstat(lockFile);
  assert.equal(lockBefore.isFile(), true, 'opening writable map must acquire write lock');

  // Switch to Edit mode and change canvas background color to dirty the editor cleanly.
  await activeStage.locator('.lm-mode button', { hasText: 'Edit' }).click();
  await activeStage.getByTestId('main-menu-trigger').click();
  await activeStage.locator('.dropdown-menu-container .color-picker__button').nth(1).click();
  await page.keyboard.press('Escape');
  const canvas = activeStage.locator('canvas.interactive').first();
  await activeStage.locator('.lm-save-status', { hasText: 'Unsaved changes' }).waitFor();

  // Externally atomically replace target AND add a new sibling map while the editor is dirty.
  const siblingMapId = 'sibling/sibling.locus-map.json';
  await fs.mkdir(path.join(lib, 'sibling'), { recursive: true });
  await fs.writeFile(
    path.join(lib, siblingMapId),
    (await makeMapText({ id: 'demo-sibling', title: 'Sibling Map', nodes: [{ id: 's', label: 'S', kind: 'component' }] })).text,
  );
  const targetV4 = await makeMapText({
    id: 'demo-target',
    title: 'Target Architecture',
    nodes: [
      { id: 'core', label: 'Core Engine', kind: 'component', body: 'External build v4 body' },
      { id: 'aux', label: 'Aux Service', kind: 'component', body: 'Auxiliary body' },
    ],
  });
  await atomicWrite(targetFile, targetV4.text);

  // Click Refresh library -> discovers sibling, preserves dirty editor & write lock, warns non-destructively!
  const canvasHandleBefore = await canvas.elementHandle();
  await clickRefreshAndWait();
  await rail.locator(`[data-target-map-id="${siblingMapId}"]`).waitFor();
  const lockAfter = await fs.lstat(lockFile);
  assert.equal(
    `${lockAfter.dev}:${lockAfter.ino}`,
    `${lockBefore.dev}:${lockBefore.ino}`,
    'Refresh library on dirty editor must preserve the exact write lock on disk',
  );
  assert.equal(
    await canvasHandleBefore.evaluate(el => el.isConnected),
    true,
    'Refresh library must NOT unmount or clobber a dirty editor',
  );
  await activeStage.locator('.lm-save-status', { hasText: 'Unsaved changes' }).waitFor();
  const warningText = await activeStage.locator('.lm-chain-file-message').textContent();
  assert.match(warningText, /DOCUMENT_CHANGED/);

  await activeStage.getByRole('button', { name: 'Open latest version' }).click();
  const recovery = page.getByRole('dialog').filter({ hasText: 'Unsaved changes' });
  const download = page.waitForEvent('download');
  await recovery.getByRole('button', { name: 'Download a copy' }).click();
  const copy = JSON.parse(await fs.readFile(await (await download).path(), 'utf8'));
  assert.deepEqual(copy.model, beforeEdit.model);
  assert.notEqual(copy.scenes[targetViewId].appState.viewBackgroundColor, beforeEdit.scenes[targetViewId].appState.viewBackgroundColor);
  await recovery.getByRole('button', { name: 'Stay' }).click();
  await recovery.waitFor({ state: 'detached' });
  assert.equal(await canvasHandleBefore.evaluate(el => el.isConnected), true);

  // Attempting Save from the stale dirty editor MUST be rejected without clobbering the v4 external build on disk!
  const saveResponsePromise = page.waitForResponse(
    res => new URL(res.url()).pathname === '/api/project/document' && res.request().method() === 'POST',
    { timeout: 10000 },
  );
  await activeStage.locator('button[aria-label="Save chain file"]').click({ timeout: 5000 });
  const saveResponse = await saveResponsePromise;
  assert.equal(saveResponse.status(), 409, `Expected 409 on stale Save, got ${saveResponse.status()}`);
  const saveBody = await saveResponse.json();
  assert.equal(saveBody.code, 'DOCUMENT_CHANGED');
  await activeStage.locator('.lm-save-status[data-dirty]', { hasText: 'Unsaved changes' }).waitFor({ timeout: 5000 });
  await activeStage.locator('.lm-chain-file-message', { hasText: 'DOCUMENT_CHANGED' }).waitFor({ timeout: 5000 });
  assert.equal(
    await canvasHandleBefore.evaluate(el => el.isConnected),
    true,
    'Rejected Save must keep the dirty editor draft open',
  );
  const diskAfterFailedSave = JSON.parse(await fs.readFile(targetFile, 'utf8'));
  assert.equal(
    diskAfterFailedSave.model.nodes.find(n => n.id === 'core')?.body,
    'External build v4 body',
    'Rejected Save must never clobber the external atomic rebuild on disk',
  );

  // Slow dirty-editor previewDocument check during Refresh + concurrent navigation to Home
  // must NOT show target's DOCUMENT_CHANGED banner over Home.
  await activeStage.locator('.lm-chain-file-message button', { hasText: 'Dismiss' }).click();
  const previewStarted = Promise.withResolvers();
  const releasePreview = Promise.withResolvers();
  const previewMatcher = url => url.pathname === '/api/project/document' && url.searchParams.get('map') === targetMapId;
  await page.route(previewMatcher, async route => {
    const response = await route.fetch();
    previewStarted.resolve();
    await releasePreview.promise;
    try { await route.fulfill({ response }); } catch { /* Aborted by concurrent navigation. */ }
  }, { times: 1 });
  await activeStage.locator('button[aria-label="Refresh library"]').click();
  await previewStarted.promise;
  await rail.locator(`[data-target-map-id="${homeMapId}"]`).click();
  const departure = page.locator('.lm-project-departure');
  await departure.waitFor();
  await departure.getByRole('button', { name: 'Discard and open' }).click();
  await rail.locator(`[data-target-map-id="${homeMapId}"][aria-current="page"]`).waitFor();
  releasePreview.resolve();
  await page.unroute(previewMatcher);
  await page.waitForTimeout(80);
  await rail.locator(`[data-target-map-id="${homeMapId}"][aria-current="page"]`).waitFor();
  assert.equal(await activeStage.locator('.lm-chain-file-message').count(), 0, 'stale dirty refresh error must never appear over newly navigated map');

  // Reopen target, dirty it, remove built JSON while keeping namesake .mjs -> Refresh MUST preserve
  // the dirty editor and held write lock on disk, block Save with DOCUMENT_MISSING, and retain the lock after restore.
  await rail.locator(`[data-target-map-id="${targetMapId}"]`).click();
  await rail.locator(`[data-target-map-id="${targetMapId}"][aria-current="page"]`).waitFor();
  await activeStage.locator('.lm-mode button', { hasText: 'Edit' }).click();
  await activeStage.getByTestId('main-menu-trigger').click();
  await activeStage.locator('.dropdown-menu-container .color-picker__button').nth(2).click();
  await page.keyboard.press('Escape');
  await activeStage.locator('.lm-save-status', { hasText: 'Unsaved changes' }).waitFor();
  const dirtyCanvasHandle = await activeStage.locator('canvas.interactive').first().elementHandle();

  const targetSourceFile = path.join(lib, 'target', 'target.mjs');
  await fs.writeFile(targetSourceFile, 'export const map = {};\n');
  await fs.rm(targetFile);
  await clickRefreshAndWait();
  const lockWhileUnbuilt = await fs.lstat(lockFile);
  assert.equal(
    `${lockWhileUnbuilt.dev}:${lockWhileUnbuilt.ino}`,
    `${lockBefore.dev}:${lockBefore.ino}`,
    'Refresh library on dirty editor with built JSON removed (keeping .mjs) must retain the write lock on disk',
  );
  assert.equal(
    await dirtyCanvasHandle.evaluate(el => el.isConnected),
    true,
    'Refresh library must keep dirty editor open when built JSON temporarily disappears',
  );
  const missingSavePromise = page.waitForResponse(
    res => new URL(res.url()).pathname === '/api/project/document' && res.request().method() === 'POST',
    { timeout: 10000 },
  );
  await activeStage.locator('button[aria-label="Save chain file"]').click({ timeout: 5000 });
  const missingSaveResponse = await missingSavePromise;
  assert.equal(missingSaveResponse.status(), 404);
  assert.equal((await missingSaveResponse.json()).code, 'DOCUMENT_MISSING');

  // Restore target JSON + Refresh -> lock is still held cleanly on disk, and closing the server releases it.
  await atomicWrite(targetFile, targetV4.text);
  await clickRefreshAndWait();
  const lockAfterRestore = await fs.lstat(lockFile);
  assert.equal(
    `${lockAfterRestore.dev}:${lockAfterRestore.ino}`,
    `${lockBefore.dev}:${lockBefore.ino}`,
    'Restoring built JSON + Refresh must preserve the exact held write lock',
  );
  const discard = activeStage.getByRole('button', { name: 'Discard', exact: true });
  const addressBeforeDiscard = page.url();
  await discard.click();
  await discard.waitFor({ state: 'detached' });
  assert.equal(await recovery.count(), 0, 'Discard should not need a second confirmation');
  assert.equal(await dirtyCanvasHandle.evaluate(el => el.isConnected), false);
  assert.equal(page.url(), addressBeforeDiscard);
  assert.equal(await fs.readFile(targetFile, 'utf8'), targetV4.text);
  await fs.rm(targetSourceFile);
  await rwWorkspace.close();
  rwWorkspace = null;
  await assert.rejects(fs.lstat(lockFile), { code: 'ENOENT' });
});
