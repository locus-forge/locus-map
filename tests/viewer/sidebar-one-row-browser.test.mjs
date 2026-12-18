import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { startMapViewer } from '../../scripts/lib/map-viewer-server.mjs';
import { resolveBrowserExecutable } from '../../src/authoring/browserExecutable.mjs';
import { documentText } from '../fixtures/document.mjs';
import { launchWorkspace } from '../helpers/workspace-cli.mjs';

const require = createRequire(import.meta.url);
const drawRequire = createRequire(require.resolve('@locus-forge/locus-draw/package.json'));

test('1-row = 1-page sidebar: flattening, disambiguators, inline DRAFTs, routable unbuilt screen, deep-link expansion, and root diagnostics', {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' && 'Set LOCUS_MAP_BROWSER_TESTS=1.',
  timeout: 90000,
}, async t => {
  const temporary = await realpath(await mkdtemp(join(tmpdir(), 'map-sidebar-one-row-')));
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
  browser = await drawRequire('playwright-core').chromium.launch({
    executablePath: (await resolveBrowserExecutable()).path,
    args: ['--disable-gpu', '--use-mock-keychain'],
  });
  const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
  page.setDefaultTimeout(12000);
  page.on('pageerror', error => t.diagnostic(error.stack));

  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/tests/viewer/sidebar-one-row-browser.html`);
  await page.waitForFunction(() => window.sidebarFixture);

  // 1. Control case: a/api, b/api, a/api/drafts/v1, unbuilt pending, competing diagnostic
  await page.evaluate(() => window.sidebarFixture.mountControl());
  const rail = page.locator('.lm-project-active nav[aria-label="Contents"]');
  await rail.locator('[data-target-map-id="a/api/api.locus-map.json"][aria-current="page"]').waitFor();

  const rowSummary = await rail.evaluate(nav => [...nav.querySelectorAll('.lm-tree-destination')].map(btn => ({
    map: btn.dataset.targetMapId,
    view: btn.dataset.targetViewId,
    title: btn.querySelector('strong')?.textContent,
    disambiguator: btn.querySelector('.lm-tree-disambiguator')?.textContent ?? null,
    pills: [...btn.querySelectorAll('.lm-draft-pill')].map(p => p.textContent),
    ariaLabel: btn.getAttribute('aria-label'),
    current: btn.getAttribute('aria-current'),
  })));
  assert.deepEqual(
    rowSummary.map(row => [row.title, row.disambiguator, row.pills.join(',')]),
    [
      ['API', 'a/', ''],
      ['Subtopic', null, ''],
      ['V1', null, 'DRAFT'],
      ['API', 'b/', ''],
      ['pending', null, 'UNBUILT'],
    ],
    JSON.stringify(rowSummary),
  );
  assert.equal(await rail.locator('p').count(), 0, 'nav must contain zero non-clickable <p> rows');
  assert.ok(rowSummary[0].ariaLabel.includes('a/') && rowSummary[3].ariaLabel.includes('b/'), 'disambiguators must be keyboard/screen-reader accessible');

  // Competing primary files diagnostic appears above Contents nav
  const railDiagnostics = page.locator('.lm-project-active .lm-rail-diagnostics');
  await railDiagnostics.waitFor();
  assert.match(await railDiagnostics.textContent(), /Competing primary files in "conflict"/);

  // 2. Click unbuilt .mjs row -> highlights row & opens dedicated status screen with Zed & build command
  await rail.locator('[data-target-map-id="pending/pending.locus-map.json"]').click();
  const unbuiltPanel = page.locator('.lm-project-active .lm-unbuilt-screen');
  await unbuiltPanel.waitFor();
  await rail.locator('[data-target-map-id="pending/pending.locus-map.json"][aria-current="page"]').waitFor();
  assert.match(await unbuiltPanel.textContent(), /\.locus-map\/pending\/pending\.mjs/);
  assert.match(await unbuiltPanel.textContent(), /locus-map build --source \.locus-map\/pending\/pending\.mjs/);
  await unbuiltPanel.getByRole('button', { name: 'Open source in Zed', exact: true }).click();
  const zedCalls = await page.evaluate(() => window.sidebarFixture.zedCalls);
  assert.deepEqual(zedCalls, [{ map: 'pending/pending.locus-map.json', target: 'source' }]);

  // Back/Forward history works cleanly between built map and unbuilt screen
  await page.goBack();
  await rail.locator('[data-target-map-id="a/api/api.locus-map.json"][aria-current="page"]').waitFor();
  await page.goForward();
  await page.locator('.lm-project-active .lm-unbuilt-screen').waitFor();

  // Leaving dirty edits on a built map to click an unbuilt row triggers DepartureChoice
  await page.goBack();
  await rail.locator('[data-target-map-id="a/api/api.locus-map.json"][aria-current="page"]').waitFor();
  await page.locator('.lm-project-active .lm-mode button', { hasText: 'Edit' }).click();
  await page.evaluate(() => window.sidebarFixture.markDirty());
  await page.locator('.lm-project-active .lm-save-status').waitFor();
  await rail.locator('[data-target-map-id="pending/pending.locus-map.json"]').click();
  const departure = page.locator('.lm-project-departure');
  await departure.waitFor();
  assert.match(await departure.textContent(), /Unsaved changes/);
  await departure.getByRole('button', { name: 'Stay' }).click();
  await departure.waitFor({ state: 'detached' });
  await rail.locator('[data-target-map-id="a/api/api.locus-map.json"][aria-current="page"]').waitFor();

  await rail.locator('[data-target-map-id="pending/pending.locus-map.json"]').click();
  await departure.waitFor();
  await departure.getByRole('button', { name: 'Discard and open' }).click();
  await page.locator('.lm-project-active .lm-unbuilt-screen').waitFor();
  assert.equal(await page.locator('.lm-project-active .lm-unbuilt-screen').getAttribute('data-map-id'), 'pending/pending.locus-map.json');
  assert.equal(await page.locator('.lm-project-active .lm-unbuilt-screen').getAttribute('data-view-id'), 'unbuilt');

  // 2b. Unbuilt -> built externally -> Refresh library -> Open built map replaces view=unbuilt history entry so Back returns to a/api
  const pendingBuiltViewId = await page.evaluate(() => window.sidebarFixture.pendingBuiltViewId);
  await page.evaluate(() => window.sidebarFixture.markPendingBuilt());
  await page.locator('.lm-project-active button[aria-label="Refresh library"]').click();
  await page.locator('.lm-project-active .lm-unbuilt-primary', { hasText: 'Open built map' }).click();
  await rail.locator(`[data-target-map-id="pending/pending.locus-map.json"][data-target-view-id="${pendingBuiltViewId}"][aria-current="page"]`).waitFor();
  assert.equal(new URL(page.url()).searchParams.get('view'), pendingBuiltViewId, 'Open built map must canonicalize URL view');
  await page.goBack();
  await rail.locator('[data-target-map-id="a/api/api.locus-map.json"][aria-current="page"]').waitFor();

  // 2c. Reloading a stale ?view=unbuilt URL after the topic is built normalizes cleanly to the built view
  await page.evaluate(() => {
    window.sidebarFixture.mountControl(
      `?project=demo&map=${encodeURIComponent('pending/pending.locus-map.json')}&view=unbuilt`,
      { builtPending: true },
    );
  });
  await rail.locator(`[data-target-map-id="pending/pending.locus-map.json"][data-target-view-id="${pendingBuiltViewId}"][aria-current="page"]`).waitFor();
  assert.equal(new URL(page.url()).searchParams.get('view'), pendingBuiltViewId, 'Stale ?view=unbuilt reload must canonicalize to built view');

  // 3. Deep link into nested draft expands ancestors, highlights exact row, keeps Return to working,
  //    and stable collapse keys survive adding an earlier sibling via Refresh library.
  const nestedDraftViewId = await page.evaluate(() => window.sidebarFixture.nestedDraftViewId);
  await page.evaluate(viewId => {
    window.sidebarFixture.mountControl(`?project=demo&map=${encodeURIComponent('a/api/sub/drafts/d1/d1.locus-map.json')}&view=${viewId}`);
  }, nestedDraftViewId);
  await rail.locator('[data-target-map-id="a/api/sub/drafts/d1/d1.locus-map.json"][aria-current="page"]').waitFor();
  const subToggle = rail.locator('[aria-label="Collapse Subtopic"]');
  assert.equal(await subToggle.getAttribute('aria-expanded'), 'true', 'deep link must auto-expand nested Subtopic ancestor');

  // Return to API works cleanly
  const returnButton = page.locator('.lm-project-active .lm-return-source');
  assert.match(await returnButton.getAttribute('aria-label'), /Return to API/);
  await returnButton.click();
  await rail.locator('[data-target-map-id="a/api/api.locus-map.json"][aria-current="page"]').waitFor();

  // Collapse Subtopic, prepend 0-intro, Refresh library -> Subtopic stays collapsed, Intro stays expanded
  await rail.locator('[aria-label="Collapse Subtopic"]').click();
  assert.equal(await rail.locator('[aria-label="Expand Subtopic"]').getAttribute('aria-expanded'), 'false');
  await page.evaluate(() => window.sidebarFixture.prependIntroForRefresh());
  await page.locator('.lm-project-active button[aria-label="Refresh library"]').click();
  await rail.locator('[data-target-map-id="0-intro/0-intro.locus-map.json"]').waitFor();
  assert.equal(await rail.locator('[aria-label="Expand Subtopic"]').getAttribute('aria-expanded'), 'false',
    'stable page-address collapse keys must survive prepending a sibling');

  // 4. Empty library displays root + missing-folder diagnostics above Contents
  await page.evaluate(() => window.sidebarFixture.mountEmptyWithRootDiagnostics());
  const emptyDiagnostics = page.locator('.lm-rail-diagnostics');
  await emptyDiagnostics.waitFor();
  const diagText = await emptyDiagnostics.textContent();
  assert.match(diagText, /taskSources require a locally authorized source_root/);
  assert.match(diagText, /Could not parse locus-map\.toml/);
  assert.match(diagText, /ghost-topic Declared topic folder is missing\./);
  assert.equal(await page.locator('nav[aria-label="Contents"] .lm-tree-destination').count(), 0);

  await t.test('navigation and Inspector resize targets show only the cursor under the pointer', async () => {
    await page.evaluate(() => window.sidebarFixture.mountControl());
    const active = page.locator('.lm-project-active > .lm-view-chain');
    const divider = active.getByRole('separator', { name: 'Diagram navigation width' });
    async function checkHandle(handle, cursor) {
      const appearance = () => handle.evaluate(element => {
        const style = getComputedStyle(element);
        return [style.cursor, style.backgroundColor, style.outlineStyle];
      });
      const expected = [cursor, 'rgba(0, 0, 0, 0)', 'none'];
      await handle.hover();
      assert.deepEqual(await appearance(), expected, cursor + ' hover');
      await page.mouse.down();
      const pressed = await appearance();
      await page.mouse.up();
      assert.deepEqual(pressed, expected, cursor + ' press');
    }
    await checkHandle(divider, 'col-resize');
    await divider.press('ArrowRight');
    assert.notEqual(await divider.evaluate(element => getComputedStyle(element).outlineStyle), 'none');

    const options = active.locator('summary[aria-label="Options"]');
    await options.click();
    await active.getByLabel('Inspect a diagram item').selectOption('node:svc');
    await options.click();
    for (const edge of ['n', 'e', 's', 'w', 'nw', 'ne', 'sw', 'se']) {
      await checkHandle(active.locator(`[data-resize-edge="${edge}"]`), edge + '-resize');
    }
  });

  await t.test('editing, reverting and saving keep the workspace still with Back and both header layouts', async () => {
    const active = page.locator('.lm-project-active > .lm-view-chain');
    const mode = active.locator('.lm-mode');
    const status = active.locator('.lm-save-status');
    const geometry = () => active.evaluate(stage => ['.lm-chain-navigation', '.lm-chain-canvas', '.lm-mode']
      .map(selector => stage.querySelector(selector).getBoundingClientRect().toJSON()));
    for (const tab of [false, true]) {
      await page.evaluate(tab => window.sidebarFixture.mountControl(undefined, { tab }), tab);
      await active.locator('[data-target-map-id="a/api/api.locus-map.json"][aria-current="page"]').waitFor();
      await active.locator('.lm-tree-destination[data-target-map-id="b/api/api.locus-map.json"]').click();
      await active.locator('[data-target-map-id="b/api/api.locus-map.json"][aria-current="page"]').waitFor();
      await active.locator('.lm-chain-back').waitFor();
      for (const width of [320, 390, 1360]) {
        await page.setViewportSize({ width, height: 900 });
        await active.locator('.lm-document-controls').waitFor({ state: tab && width <= 540 ? 'visible' : 'detached' });
        await mode.getByText('Edit', { exact: true }).click();
        assert.equal(await active.locator('.lm-edit-prompt').count(), 0);
        const initial = await geometry();
        const original = await page.evaluate(() => window.sidebarFixture.changeBackground('#fdeced'));
        await status.waitFor();
        assert.deepEqual(await geometry(), initial, 'Unsaved edits must not shift Contents, canvas or mode switch');
        const discard = active.getByRole('button', { name: 'Discard', exact: true });
        await discard.waitFor();
        const notice = await active.locator('.lm-draft-actions').boundingBox(), toggle = await mode.boundingBox();
        assert.ok(notice.x >= 0 && notice.x + notice.width <= toggle.x && toggle.x - notice.x - notice.width <= 10);
        assert.ok(notice.y >= toggle.y - 2 && notice.y + notice.height <= toggle.y + toggle.height + 2);
        const header = active.locator('.lm-chain-header:has(.lm-mode)');
        assert.ok(await header.evaluate(row => row.scrollWidth <= row.clientWidth), 'header actions overflow');
        assert.match(await status.textContent(), /Unsaved changes/);
        const visibility = await status.evaluate(element => ({
          background: getComputedStyle(element).backgroundColor,
          textWidth: element.querySelector('span').getBoundingClientRect().width,
          iconWidth: element.querySelector('svg').getBoundingClientRect().width,
        }));
        assert.equal(visibility.background, 'rgb(255, 240, 173)');
        if (width === 1360) assert.ok(visibility.textWidth > 100, 'the wide header hides the unsaved label');
        else assert.ok(visibility.iconWidth > 0, 'the compact header hides the indicator');
        await status.click();
        const body = active.locator('.lm-edit-prompt-body');
        await body.getByRole('button', { name: 'Copy prompt' }).waitFor();
        assert.match(await body.locator('textarea').inputValue(), /#fdeced/);
        assert.deepEqual(await geometry(), initial, 'Opening the prompt moved the workspace');
        if (tab && width === 1360) {
          const [file] = await Promise.all([
            page.waitForEvent('download'), body.getByRole('button', { name: 'Download PNG' }).click(),
          ]);
          assert.match(file.suggestedFilename(), /\.draft\.png$/);
          const png = await readFile(await file.path());
          const pixel = await page.evaluate(async data => {
            const image = new Image();
            image.src = 'data:image/png;base64,' + data;
            await image.decode();
            const context = document.createElement('canvas').getContext('2d');
            context.drawImage(image, 0, 0);
            return [...context.getImageData(0, 0, 1, 1).data];
          }, png.toString('base64'));
          assert.deepEqual(pixel, [253, 236, 237, 255], 'The PNG must show the current unsaved background');
          assert.ok(await status.isVisible());
        }
        await page.keyboard.press('Escape');
        await body.waitFor({ state: 'hidden' });
        await page.evaluate(color => window.sidebarFixture.changeBackground(color), original);
        await status.waitFor({ state: 'hidden' });
        assert.deepEqual(await geometry(), initial, 'Reverting the edit moved the workspace');
      }
    }
    await page.evaluate(() => window.sidebarFixture.changeBackground('#fafaff'));
    await status.waitFor();
    const beforeSave = await geometry();
    await active.getByRole('button', { name: 'Save chain file' }).click();
    await status.filter({ hasText: 'Saved to file' }).waitFor();
    assert.equal(await status.getAttribute('data-dirty'), null);
    assert.deepEqual(await geometry(), beforeSave, 'Saving moved the workspace');
  });

  await t.test('narrow Contents keeps parent navigation independent of folding', async () => {
    await page.setViewportSize({ width: 1360, height: 900 });
    await page.evaluate(() => window.sidebarFixture.mountTopics(true));
    const aside = page.locator('.lm-project-active aside.lm-project-navigation');
    const title = name => rail.locator(`[data-target-map-id="${name}/${name}.locus-map.json"]`);
    const toggle = name => rail.locator('.lm-tree-row').filter({ has: page.locator(`[data-target-map-id^="${name}/"]`) })
      .locator('.lm-library-group-toggle');
    const selected = name => title(name).and(rail.locator('[aria-current="page"]')).waitFor();
    await selected('platform');
    await aside.getByRole('separator', { name: 'Diagram navigation width' }).press('Home');
    await page.waitForFunction(() => document.querySelector('.lm-project-active aside.lm-project-navigation')?.offsetWidth === 160);
    await title('tokens').waitFor();
    const rows = await rail.evaluate(nav => [...nav.querySelectorAll('.lm-tree-row')].map(row => {
      const label = row.querySelector('strong');
      const button = row.querySelector('.lm-library-group-toggle');
      const box = button?.getBoundingClientRect();
      const icon = button?.querySelector('svg').getBoundingClientRect();
      return {
        x: label.getBoundingClientRect().left,
        clipped: label.scrollWidth > label.clientWidth && getComputedStyle(label).textOverflow === 'ellipsis',
        toggle: button && {
          visible: button.checkVisibility({ opacityProperty: true, visibilityProperty: true }),
          width: box.width, height: box.height, iconSize: icon.width, right: box.right,
          gap: label.getBoundingClientRect().left - icon.right,
        },
      };
    }));
    const [platform, gateway, tokens, storage, operations] = rows;
    assert.ok(await rail.evaluate(nav => nav.scrollWidth <= nav.clientWidth));
    assert.ok(rows.every(row => row.clipped));
    assert.equal(platform.x, operations.x);
    assert.equal(gateway.x, storage.x);
    assert.ok(platform.x < gateway.x && gateway.x < tokens.x);
    assert.ok([tokens, storage, operations].every(row => !row.toggle));
    for (const { x, toggle: button } of [platform, gateway]) {
      assert.ok(button.visible && button.width >= 24 && button.height >= 36);
      assert.equal(button.iconSize, 12);
      assert.ok(button.right <= x && button.gap <= 14);
    }
    await title('gateway').hover();
    await aside.locator('.lm-tree-hint').waitFor();
    assert.ok((await aside.locator('.lm-tree-hint').textContent()).includes(await title('gateway').getAttribute('aria-label')));
    await title('platform').focus();
    for (const button of [toggle('gateway'), title('gateway')]) {
      await page.keyboard.press('Tab');
      assert.ok(await button.evaluate(el => el === document.activeElement && getComputedStyle(el).outlineStyle !== 'none'));
    }

    await title('tokens').click();
    await selected('tokens');
    const address = page.url();
    for (const parent of ['gateway', 'platform']) {
      await toggle(parent).click();
      await title(parent).locator('.lm-active-branch-dot').waitFor();
      assert.equal(page.url(), address);
      assert.equal(await toggle(parent).getAttribute('aria-expanded'), 'false');
      assert.equal(await title('tokens').count(), 0);
    }
    await title('platform').click();
    await selected('platform');
    assert.equal(await toggle('platform').getAttribute('aria-expanded'), 'false');
    assert.equal(await rail.locator('.lm-active-branch-dot').count(), 0);
    await toggle('platform').click();
    await selected('platform');
    await title('gateway').click();
    await selected('gateway');
    assert.equal(await toggle('gateway').getAttribute('aria-expanded'), 'false');
    await toggle('gateway').click();
    await title('tokens').waitFor();
    await selected('gateway');
    await title('tokens').click();
    await selected('tokens');
    await page.locator('.lm-project-active .lm-return-source').click();
    await selected('gateway');
    assert.equal(await toggle('gateway').getAttribute('aria-expanded'), 'true');

    // A library without groups needs no chevron column.
    await page.evaluate(() => window.sidebarFixture.mountTopics(false));
    await selected('platform');
    assert.equal(await rail.locator('.lm-library-group-toggle').count(), 0);
    assert.ok(await aside.evaluate(el => {
      const heading = el.querySelector('h2').getBoundingClientRect().left;
      return [...el.querySelectorAll('.lm-tree-row')].every(row =>
        row.offsetHeight < 34 && Math.abs(row.querySelector('strong').getBoundingClientRect().left - heading) < 1);
    }));
  });
});

test('reloading ?project=...&map=...&view=unbuilt against a running server refreshes catalog and opens newly built map', {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' && 'Set LOCUS_MAP_BROWSER_TESTS=1 after npm run build.',
  timeout: 90000,
}, async t => {
  const temporary = await realpath(await mkdtemp(join(tmpdir(), 'map-unbuilt-reload-')));
  let standaloneViewer, workspaceViewer, browser;
  t.after(async () => {
    await browser?.close();
    await standaloneViewer?.close();
    await workspaceViewer?.close();
    await rm(temporary, { recursive: true, force: true });
  });

  const builtText = await documentText();
  const executablePath = (await resolveBrowserExecutable()).path;
  browser = await drawRequire('playwright-core').chromium.launch({
    executablePath,
    args: ['--disable-gpu', '--use-mock-keychain'],
  });

  const verifyReloadOnRunningServer = async (projectDir, startUrl) => {
    const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
    page.setDefaultTimeout(15000);
    page.on('pageerror', error => t.diagnostic(error.stack));
    try {
      await page.goto(startUrl);
      const rail = page.locator('.lm-project-active > .lm-project-active nav[aria-label="Contents"]');
      const pendingBtn = rail.locator('[data-target-map-id="pending/pending.locus-map.json"]');
      await pendingBtn.waitFor();
      await pendingBtn.click();
      await page.locator('.lm-project-active > .lm-project-active .lm-unbuilt-screen').waitFor();
      assert.equal(new URL(page.url()).searchParams.get('view'), 'unbuilt');

      // Externally build the topic while the viewer server keeps running (no restart, no Refresh click).
      await writeFile(join(projectDir, '.locus-map', 'pending', 'pending.locus-map.json'), builtText);

      // Browser reload must request ?refresh=1, normalize view=unbuilt -> overview, and render the built map.
      await page.reload();
      await rail.locator('[data-target-map-id="pending/pending.locus-map.json"][data-target-view-id="overview"][aria-current="page"]').waitFor();
      assert.equal(await page.locator('.lm-project-active .lm-unbuilt-screen').count(), 0);
      assert.equal(new URL(page.url()).searchParams.get('view'), 'overview');
    } finally {
      await page.close();
    }
  };

  // 1. Standalone viewer mode (startMapViewer) — test literal project-less ?map=...&view=unbuilt reload
  const standaloneProject = join(temporary, 'standalone');
  await mkdir(join(standaloneProject, '.locus-map', 'home'), { recursive: true });
  await mkdir(join(standaloneProject, '.locus-map', 'pending'), { recursive: true });
  await writeFile(join(standaloneProject, '.locus-map', 'home', 'home.locus-map.json'), builtText);
  await writeFile(join(standaloneProject, '.locus-map', 'pending', 'pending.mjs'), 'export default {};\n');
  standaloneViewer = await startMapViewer({ libraryRoot: standaloneProject, port: 0, readOnly: true });
  {
    const standaloneOrigin = new URL(standaloneViewer.url).origin;
    const projectLessUnbuiltUrl = `${standaloneOrigin}/?map=${encodeURIComponent('pending/pending.locus-map.json')}&view=unbuilt`;
    const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
    page.setDefaultTimeout(15000);
    page.on('pageerror', error => t.diagnostic(error.stack));
    try {
      // Loading project-less ?map=...&view=unbuilt before build must open the unbuilt screen.
      await page.goto(projectLessUnbuiltUrl);
      const rail = page.locator('.lm-project-active > .lm-project-active nav[aria-label="Contents"]');
      await page.locator('.lm-project-active > .lm-project-active .lm-unbuilt-screen').waitFor();
      assert.equal(new URL(page.url()).searchParams.get('view'), 'unbuilt');

      // Externally build the topic while the standalone server keeps running.
      await writeFile(join(standaloneProject, '.locus-map', 'pending', 'pending.locus-map.json'), builtText);

      // Re-opening the literal project-less ?map=...&view=unbuilt URL must refresh the catalog and open overview.
      await page.goto(projectLessUnbuiltUrl);
      await rail.locator('[data-target-map-id="pending/pending.locus-map.json"][data-target-view-id="overview"][aria-current="page"]').waitFor();
      assert.equal(await page.locator('.lm-project-active .lm-unbuilt-screen').count(), 0);
      assert.equal(new URL(page.url()).searchParams.get('view'), 'overview');
    } finally {
      await page.close();
    }
  }

  // 2. Workspace viewer mode (locus-map view) — reload ?project=...&map=...&view=unbuilt against running server
  const workspaceProject = join(temporary, 'workspace');
  const homeDir = join(temporary, 'home');
  await mkdir(homeDir, { recursive: true });
  await mkdir(join(workspaceProject, '.locus-map', 'home'), { recursive: true });
  await mkdir(join(workspaceProject, '.locus-map', 'pending'), { recursive: true });
  await writeFile(join(workspaceProject, '.locus-map', 'home', 'home.locus-map.json'), builtText);
  await writeFile(join(workspaceProject, '.locus-map', 'pending', 'pending.mjs'), 'export default {};\n');
  workspaceViewer = await launchWorkspace({ cwd: workspaceProject, home: homeDir });
  await verifyReloadOnRunningServer(workspaceProject, workspaceViewer.url.href);
});
