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
    profile: 'editorial-v4',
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
  await activeStage.locator('.lm-located-node[data-node-id="core"]').waitFor();
  const afterRefreshUrl = new URL(page.url());
  assert.equal(afterRefreshUrl.searchParams.get('map'), targetMapId);
  assert.equal(afterRefreshUrl.searchParams.get('view'), targetViewId);
  assert.equal(afterRefreshUrl.searchParams.get('node'), 'core');
  assert.match(await inspectNodeBody('core'), /Rebuilt target body v2/);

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

  // Also verify project-less standalone /?map=... missing bookmark and explicit choice to open project entry.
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

  await fs.rename(parkedTarget, targetFile);
  await standaloneViewer.close();
  standaloneViewer = null;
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
  const lockBefore = await fs.lstat(lockFile);
  assert.equal(lockBefore.isFile(), true, 'opening writable map must acquire write lock');

  // Switch to Edit mode and change canvas background color to dirty the editor cleanly.
  await activeStage.locator('.lm-mode button', { hasText: 'Edit' }).click();
  await activeStage.getByTestId('main-menu-trigger').click();
  await activeStage.locator('.dropdown-menu-container .color-picker__button').nth(1).click();
  await page.keyboard.press('Escape');
  const canvas = activeStage.locator('canvas.interactive').first();
  await activeStage.locator('.lm-save-status', { hasText: 'Есть несохранённые правки' }).waitFor();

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
  await activeStage.locator('.lm-save-status', { hasText: 'Есть несохранённые правки' }).waitFor();
  const warningText = await activeStage.locator('.lm-chain-file-message').textContent();
  assert.match(warningText, /DOCUMENT_CHANGED/);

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
  await activeStage.locator('.lm-save-status', { hasText: 'Правки остаются в окне' }).waitFor({ timeout: 5000 });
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
});
