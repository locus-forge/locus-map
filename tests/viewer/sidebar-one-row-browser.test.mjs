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
      ['API', 'a/api/api.mjs', ''],
      ['Subtopic', 'sub/sub.puml', ''],
      ['V1', 'v1/', 'DRAFT'],
      ['API', 'b/api/', ''],
      ['pending', 'pending/pending.mjs', 'UNBUILT'],
    ],
    JSON.stringify(rowSummary),
  );
  assert.equal(await rail.locator('p').count(), 0, 'nav must contain zero non-clickable <p> rows');
  assert.ok(rowSummary[0].ariaLabel.includes('a/') && rowSummary[3].ariaLabel.includes('b/'), 'disambiguators must be keyboard/screen-reader accessible');

  // Competing primary files diagnostic moves out of Contents rail into the top bar beside View/Edit
  assert.equal(await page.locator('.lm-project-active .lm-rail-diagnostics').count(), 0,
    'Contents rail must not render .lm-rail-diagnostics');
  const warningButton = page.locator('.lm-project-active').getByRole('button', { name: 'Library warnings (1)' });
  await warningButton.waitFor();
  const [warnBox, modeBox] = await Promise.all([
    warningButton.boundingBox(),
    page.locator('.lm-project-active .lm-mode').boundingBox(),
  ]);
  assert.ok(warnBox.x >= 0 && warnBox.x + warnBox.width <= modeBox.x, 'Library warnings button must sit beside View');
  assert.ok(warnBox.y >= modeBox.y - 4 && warnBox.y + warnBox.height <= modeBox.y + modeBox.height + 4,
    'Library warnings button must share the View/Edit header row without adding a row');
  await warningButton.click();
  const warningDialog = page.locator('.lm-project-active').getByRole('dialog', { name: 'Library warnings' });
  await warningDialog.waitFor();
  assert.match(await warningDialog.textContent(), /conflict\s+Competing primary files in "conflict"/);
  await warningDialog.locator('.lm-library-warning-message').click();
  await page.keyboard.press('Escape');
  await warningDialog.waitFor({ state: 'detached' });
  assert.ok(await warningButton.evaluate(el => el === document.activeElement),
    'Escape must return focus to the Library warnings button');

  // 2. Click unbuilt .mjs row -> highlights row & opens dedicated status screen with Zed & build command
  await rail.locator('[data-target-map-id="pending/pending.locus-map.json"]').click();
  const unbuiltPanel = page.locator('.lm-project-active .lm-unbuilt-screen');
  await unbuiltPanel.waitFor();
  await page.locator('.lm-project-active').getByRole('button', { name: 'Library warnings (1)' }).waitFor();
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

  // 4. Empty library shows root + missing-folder diagnostics in top-bar Library warnings, keeping Contents clean
  await page.evaluate(() => window.sidebarFixture.mountEmptyWithRootDiagnostics());
  assert.equal(await page.locator('.lm-rail-diagnostics').count(), 0,
    'Empty library Contents rail must not render .lm-rail-diagnostics');
  const emptyWarningBtn = page.getByRole('button', { name: 'Library warnings (3)' });
  await emptyWarningBtn.waitFor();
  assert.equal(await page.locator('nav[aria-label="Contents"] .lm-tree-destination').count(), 0);
  // Closing Contents keeps the top-bar warning control reachable on empty libraries too
  await page.getByRole('button', { name: 'Toggle diagram navigation' }).click();
  assert.equal(await page.locator('nav[aria-label="Contents"]').count(), 0);
  await emptyWarningBtn.click();
  const emptyDialog = page.getByRole('dialog', { name: 'Library warnings' });
  await emptyDialog.waitFor();
  const diagText = await emptyDialog.textContent();
  assert.match(diagText, /taskSources require a locally authorized source_root/);
  assert.match(diagText, /Could not parse locus-map\.toml/);
  assert.match(diagText, /ghost-topic\s+Declared topic folder is missing\./);
  await page.keyboard.press('Escape');
  await emptyDialog.waitFor({ state: 'detached' });
  assert.ok(await emptyWarningBtn.evaluate(el => el === document.activeElement),
    'Escape on empty library must return focus to the Library warnings button');

  // Empty library warnings panel must not clip at narrow 320px width
  await page.setViewportSize({ width: 320, height: 640 });
  await emptyWarningBtn.click();
  await emptyDialog.waitFor();
  const emptyNarrowBox = await emptyDialog.boundingBox();
  assert.ok(emptyNarrowBox.x >= 0 && emptyNarrowBox.x + emptyNarrowBox.width <= 320,
    `Empty library warnings panel clipped horizontally at 320px: ${JSON.stringify(emptyNarrowBox)}`);
  assert.ok(emptyNarrowBox.y >= 0 && emptyNarrowBox.y + emptyNarrowBox.height <= 640,
    `Empty library warnings panel clipped vertically at 320px: ${JSON.stringify(emptyNarrowBox)}`);
  await page.keyboard.press('Escape');
  await emptyDialog.waitFor({ state: 'detached' });
  await page.setViewportSize({ width: 1360, height: 900 });

  await t.test('library warnings beside View: path preference, closed Contents, scrollable narrow panel, outside close, and clean library switch', async () => {
    await page.setViewportSize({ width: 1360, height: 900 });
    await page.evaluate(() => window.sidebarFixture.mountWorkspaceWithWarnings());
    const active = page.locator('.lm-project-active > .lm-view-chain');
    await active.locator('[data-target-map-id="a/api/api.locus-map.json"][aria-current="page"]').waitFor();
    assert.equal(await active.locator('.lm-rail-diagnostics').count(), 0);

    // Close Contents and verify warning button stays reachable beside View/Edit
    await active.getByRole('button', { name: 'Toggle diagram navigation' }).click();
    assert.equal(await active.locator('nav[aria-label="Contents"]').count(), 0);

    const alphaTrigger = active.getByRole('button', { name: 'Library warnings (12)' });
    await alphaTrigger.waitFor();
    await alphaTrigger.click();
    const dialog = active.getByRole('dialog', { name: 'Library warnings' });
    await dialog.waitFor();
    const panelText = await dialog.textContent();
    assert.match(panelText, /broken\/broken\.locus-map\.json\s+Could not parse map JSON at line 4\./,
      'Relative file path must be shown when present');
    assert.match(panelText, /conflict\s+Competing primary files in "conflict"/,
      'Folder must be shown when path is absent');
    assert.match(panelText, /taskSources require a locally authorized source_root\./,
      'Root diagnostics must be shown');

    // Outside click closes the panel
    await active.locator('.lm-chain-breadcrumb').click();
    await dialog.waitFor({ state: 'detached' });

    // Narrow viewport (320x480): no header overflow, no panel clipping, and list scrolls cleanly
    await page.setViewportSize({ width: 320, height: 480 });
    assert.equal(await active.locator('.lm-chain-header').count(), 1);
    const narrowHeader = active.locator('.lm-chain-header:has(.lm-mode)');
    assert.ok(await narrowHeader.evaluate(row => row.scrollWidth <= row.clientWidth),
      'Narrow header with Library warnings must not overflow');
    await alphaTrigger.click();
    await dialog.waitFor();
    const narrowBox = await dialog.boundingBox();
    assert.ok(narrowBox.x >= 0 && narrowBox.x + narrowBox.width <= 320,
      `Warnings panel clipped horizontally at 320px: ${JSON.stringify(narrowBox)}`);
    assert.ok(narrowBox.y >= 0 && narrowBox.y + narrowBox.height <= 480,
      `Warnings panel clipped vertically at 480px: ${JSON.stringify(narrowBox)}`);
    const list = dialog.getByRole('list');
    assert.ok(await list.evaluate(el => el === document.activeElement));
    await page.keyboard.press('End');
    await page.waitForFunction(() => document.activeElement.scrollTop > 0);

    // A polling result can move the toolbar without resizing the window.
    await page.evaluate(() => window.sidebarFixture.showInputNotice());
    await page.locator('.lm-map-input-notice').waitFor();
    await page.waitForFunction(() => document.querySelector('.lm-library-warnings-panel')?.getBoundingClientRect().bottom <= innerHeight,
      undefined, { timeout: 2000 });

    // Switching library while panel is open must close panel and never leak previous library warnings
    await page.setViewportSize({ width: 1360, height: 900 });
    await active.getByRole('button', { name: 'Beta', exact: true }).click();
    const betaTrigger = page.locator('.lm-project-active').getByRole('button', { name: 'Library warnings (1)' });
    await betaTrigger.waitFor();
    assert.equal(await page.getByRole('dialog', { name: 'Library warnings' }).count(), 0,
      'Open warnings panel must not leak across library switch');
    await betaTrigger.click();
    const betaDialog = page.locator('.lm-project-active').getByRole('dialog', { name: 'Library warnings' });
    await betaDialog.waitFor();
    const betaText = await betaDialog.textContent();
    assert.match(betaText, /beta-only\s+Beta-only warning message\./);
    assert.doesNotMatch(betaText, /broken\/broken\.locus-map\.json|Competing primary files/);

    // History navigation (without pointer click) while panel is open must also reset open state across library switch
    await page.goBack();
    await page.locator('.lm-project-active').getByRole('button', { name: 'Library warnings (12)' }).waitFor();
    assert.equal(await page.getByRole('dialog', { name: 'Library warnings' }).count(), 0,
      'History library switch must close any previously open warnings panel');

    // Switching to a library with zero warnings hides the trigger completely
    await page.locator('.lm-project-active').getByRole('button', { name: 'Clean', exact: true }).click();
    await page.locator('.lm-project-active [data-map-id="0-intro/0-intro.locus-map.json"]').waitFor();
    assert.equal(await page.locator('.lm-library-warnings-trigger').count(), 0,
      'Library warnings button must hide when diagnostic count is zero');
    assert.equal(await page.getByRole('dialog', { name: 'Library warnings' }).count(), 0);
  });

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

  await t.test('editing, reverting and saving keep the workspace still with Back and optional project tabs', async () => {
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
        assert.equal(await active.locator('.lm-chain-header').count(), 1);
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
        await body.getByRole('button', { name: 'Copy PNG' }).waitFor();
        assert.match(await body.locator('textarea').inputValue(), /#fdeced/);
        assert.ok(await body.evaluate(panel => panel.scrollWidth <= panel.clientWidth), 'Draft controls must wrap');
        assert.deepEqual(await geometry(), initial, 'Opening the prompt moved the workspace');
        if (tab && width === 1360) {
          await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true,
            value: { writeText: async value => { window.copiedEditPrompt = value; } } }));
          const intent = body.getByRole('textbox', { name: /What did you intend/ });
          await intent.fill('Show the new background!');
          await intent.press('Backspace');
          assert.equal(await intent.inputValue(), 'Show the new background');
          await body.getByRole('button', { name: 'Copy prompt' }).click();
          await body.getByText(/Prompt copied/).waitFor();
          const copied = await page.evaluate(() => window.copiedEditPrompt);
          assert.equal(copied, await body.locator('textarea').inputValue());
          assert.match(copied, /Show the new background/);
          await intent.fill('');
          assert.doesNotMatch(await body.locator('textarea').inputValue(), /Show the new background/);
          await page.evaluate(() => { delete navigator.clipboard; delete window.copiedEditPrompt; });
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

  await t.test('the Contents footer keeps visible rows still across source, draft and copy changes', async () => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(() => window.sidebarFixture.mountControl());
    const aside = page.locator('.lm-project-active > article .lm-project-navigation');
    const footer = aside.locator('.lm-rail-files');
    const files = footer.getByRole('group', { name: 'Page files' });
    const footerTop = () => footer.evaluate(el => {
      const bounds = el.getBoundingClientRect();
      const tree = el.parentElement.querySelector('nav').getBoundingClientRect();
      const bottom = el.parentElement.getBoundingClientRect().bottom;
      return bounds.top >= tree.bottom && bounds.bottom === bottom ? bounds.top : null;
    });
    const current = map => rail.locator(`[aria-current="page"][data-target-map-id="${map}"]`).waitFor();
    const select = async map => {
      await rail.locator(`[data-target-map-id="${map}"]`).click();
      await current(map);
    };
    const geometry = () => rail.evaluate(nav => ({
      top: nav.getBoundingClientRect().top,
      height: nav.clientHeight,
      scroll: nav.scrollTop,
      rows: [...nav.querySelectorAll('.lm-tree-row')].map(row => row.getBoundingClientRect().top),
    }));
    const first = 'a/api/api.locus-map.json';
    const second = 'b/api/api.locus-map.json';
    const draft = 'a/api/drafts/v1/v1.locus-map.json';
    await current(first);
    assert.equal(await rail.locator('.lm-document-location').count(), 0);
    const top = await footerTop();
    assert.ok(top > 0, 'Paths must be pinned below the tree at the bottom of Contents');
    const project = aside.locator('[data-editor-action="project"]');
    const root = aside.locator('.lm-rail-root');
    assert.equal(await project.locator('.lm-location-name').innerText(), 'demo');
    assert.equal(await root.innerText(), '.locus-map/');
    assert.ok((await project.boundingBox()).y < (await root.boundingBox()).y);
    assert.ok((await root.boundingBox()).y < (await rail.boundingBox()).y);
    assert.equal(await footer.locator('[data-editor-action]').count(), 1);
    assert.equal(await footer.locator('.lm-location-filename').innerText(), 'api.mjs');
    assert.equal(await footer.locator('.lm-location-prefix').evaluate(el => el.getBoundingClientRect().width), 0);
    const before = await geometry();
    await select(second);
    assert.equal(await footerTop(), top, 'A missing source must leave the project and file in place');
    assert.deepEqual(await geometry(), before);
    assert.equal(await files.locator('[data-editor-action="source"]').count(), 0);
    await select(draft);
    assert.deepEqual(await geometry(), before);
    await aside.getByRole('separator').press('Home');
    await page.waitForFunction(() => document.querySelector('.lm-project-active aside.lm-project-navigation')?.offsetWidth === 160);
    const narrow = await geometry();
    await select(first);
    assert.deepEqual(await geometry(), narrow);
    assert.deepEqual(await files.locator('code').allTextContents(), ['.locus-map/a/api/api.mjs']);
    await files.getByRole('button', { name: 'Show saved map — .locus-map/' + first }).click();
    assert.equal(await files.locator('.lm-location-filename').innerText(), 'api.locus-map.json');
    const selected = rail.locator('[aria-current="page"]');
    assert.equal(await selected.locator('small').textContent(), 'a/api/api.mjs');
    assert.match(await selected.getAttribute('aria-description'), /\.locus-map\/a\/api\/api\.mjs/);
    assert.deepEqual(await geometry(), narrow);
    for (const row of await footer.locator('.lm-location-item').all()) {
      assert.ok(await row.evaluate(item => {
        const line = item.getBoundingClientRect();
        const label = item.querySelector('.lm-location-name').getBoundingClientRect();
        const buttons = [...item.querySelectorAll('button')].map(b => b.getBoundingClientRect());
        return label.width > 0 && line.height <= 24 && label.height <= 20 && buttons.length === 3
          && buttons[0].left >= label.right && buttons.every(b => b.left >= line.left && b.right <= line.right
            && b.top >= line.top && b.bottom <= line.bottom && b.width >= 20);
      }), 'File name and all three actions must fit on the same line');
    }
    await files.locator('code').first().click();
    assert.equal(await page.evaluate(() => getSelection().toString()), '.locus-map/' + first,
      'The entire relative path must select as one line even when both ends are clipped');
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true,
      value: { writeText: async value => { window.copiedFile = value; } } }));
    await files.locator('[data-editor-action="document"] [data-path-action="copy"]').click();
    assert.equal(await page.evaluate(() => window.copiedFile), '/fixture/.locus-map/' + first);
    await files.getByRole('button', { name: 'Show source — .locus-map/a/api/api.mjs' }).click();
    const copy = files.locator('[data-editor-action="source"] [data-path-action="copy"]');
    await copy.click();
    await files.getByRole('status').waitFor({ state: 'attached' });
    assert.equal(await page.evaluate(() => window.copiedFile), '/fixture/.locus-map/a/api/api.mjs');
    assert.deepEqual(await geometry(), narrow);
    await select('a/api/sub/sub.locus-map.json');
    await copy.click();
    assert.equal(await page.evaluate(() => window.copiedFile), '/fixture/.locus-map/a/api/sub/sub.puml');
    await select(first);
    await page.evaluate(() => { navigator.clipboard.writeText = async () => { throw new Error('Denied'); }; });
    await copy.click();
    await copy.locator('svg circle').waitFor();
    assert.equal(await copy.getAttribute('title'), 'Select and copy manually');
    assert.deepEqual(await geometry(), narrow, 'A failed copy must leave the page rows in place');
    await page.evaluate(() => { delete navigator.clipboard; delete window.copiedFile; });
    await select('pending/pending.locus-map.json');
    assert.deepEqual(await geometry(), narrow);
    await select(second);
    assert.deepEqual(await geometry(), narrow);
    await page.setViewportSize({ width: 1280, height: 260 });
    const shortTop = await footerTop();
    const rootTop = (await root.boundingBox()).y;
    assert.ok(shortTop > 0);
    await rail.evaluate(nav => { nav.scrollTop = nav.scrollHeight; });
    await page.waitForFunction(() => document.querySelector('.lm-project-active nav[aria-label="Contents"]').scrollTop > 0);
    assert.equal(await footerTop(), shortTop, 'Scrolling the tree must leave the paths at the bottom');
    assert.equal((await root.boundingBox()).y, rootTop);
    const scrolled = await geometry();
    await select('pending/pending.locus-map.json');
    assert.deepEqual(await geometry(), scrolled, 'Selecting another visible row must preserve the scroll position');
  });

  await t.test('narrow Contents keeps parent navigation independent of folding', async () => {
    await page.setViewportSize({ width: 1360, height: 900 });
    await page.evaluate(() => window.sidebarFixture.mountTopics(true));
    const aside = page.locator('.lm-project-active aside.lm-project-navigation');
    const title = name => rail.locator(`[data-target-map-id$="/${name}.locus-map.json"]`);
    const toggle = name => rail.locator('.lm-tree-row').filter({ has: page.locator(`[data-target-map-id$="/${name}.locus-map.json"]`) })
      .locator('.lm-library-group-toggle');
    const selected = name => title(name).and(rail.locator('[aria-current="page"]')).waitFor();
    await selected('platform');
    await aside.getByRole('separator', { name: 'Diagram navigation width' }).press('Home');
    await page.waitForFunction(() => document.querySelector('.lm-project-active aside.lm-project-navigation')?.offsetWidth === 160);
    await aside.getByRole('button', { name: 'Expand all' }).click();
    await title('tokens').waitFor();
    const rows = await rail.evaluate(nav => [...nav.querySelectorAll('.lm-tree-row')].map(row => {
      const label = row.querySelector('strong');
      const button = row.querySelector('.lm-library-group-toggle');
      const box = button?.getBoundingClientRect();
      const icon = button?.querySelector('svg').getBoundingClientRect();
      return {
        x: label.getBoundingClientRect().left,
        height: row.getBoundingClientRect().height,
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
    assert.ok(rows.every(row => row.clipped && row.height >= 40 && row.height <= 46), JSON.stringify(rows));
    assert.equal(platform.x, operations.x);
    assert.equal(gateway.x, storage.x);
    assert.ok(platform.x < gateway.x && gateway.x < tokens.x && gateway.x - platform.x <= 14, JSON.stringify(rows));
    assert.ok([tokens, storage, operations].every(row => !row.toggle));
    for (const { x, toggle: button } of [platform, gateway]) {
      assert.ok(button.visible && button.width >= 18 && button.width <= 20 && button.height >= 40 && button.height <= 46, JSON.stringify(button));
      assert.equal(button.iconSize, 12);
      assert.ok(button.right <= x && button.gap <= 6, JSON.stringify({ x, button }));
    }
    await title('gateway').hover();
    await aside.locator('.lm-tree-hint').waitFor();
    const hint = await aside.locator('.lm-tree-hint').textContent();
    assert.ok(hint.includes(await title('gateway').locator('strong').innerText()));
    assert.ok(hint.includes('.locus-map/platform/gateway/gateway.mjs'));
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
    assert.equal(await page.locator('.lm-project-active .lm-return-source').count(), 0, 'visible parent needs no duplicate action');
    await page.setViewportSize({ width: 660, height: 780 });
    const header = page.locator('.lm-project-active .lm-chain-header');
    const actions = header.getByRole('button', { name: 'Chain file actions' });
    await actions.click();
    await header.locator('summary[aria-label="Options"]').click();
    await header.getByLabel('Inspect a diagram item').waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await header.locator('details[open]').count(), 0, 'Hidden options must not block Backspace');
    assert.ok(await actions.evaluate(el => el === document.activeElement));
    await actions.click();
    await page.setViewportSize({ width: 1360, height: 900 });
    await header.locator('.lm-file-menu > button[aria-expanded="false"]').waitFor({ state: 'attached' });
    // A non-modal disclosure outside the header must not consume navigation keys.
    await aside.evaluate(el => {
      const disclosure = document.createElement('details');
      disclosure.open = true;
      el.append(disclosure);
    });
    await page.locator('.lm-project-active .lm-viewer-stage').focus();
    await page.keyboard.press('Backspace');
    await selected('gateway');
    assert.equal(await toggle('gateway').getAttribute('aria-expanded'), 'true');

    await page.setViewportSize({ width: 1360, height: 900 });
    // A library without groups needs no chevron column, and zero diagnostics hides the warnings button.
    await page.evaluate(() => window.sidebarFixture.mountTopics(false));
    await selected('platform');
    assert.equal(await page.locator('.lm-project-active .lm-library-warnings-trigger').count(), 0);
    assert.equal(await rail.locator('.lm-library-group-toggle').count(), 0);
    assert.ok(await aside.evaluate(el => {
      const heading = el.querySelector('h2').getBoundingClientRect().left;
      return [...el.querySelectorAll('.lm-tree-row')].every(row =>
        row.offsetHeight >= 40 && row.offsetHeight <= 46 && Math.abs(row.querySelector('strong').getBoundingClientRect().left - heading) < 1);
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

test('direct topic open resolves Return to main entry ahead of sibling [[links]], while card-link navigation preserves origin (#154)', {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' && 'Set LOCUS_MAP_BROWSER_TESTS=1 after npm run build.',
  timeout: 90000,
}, async t => {
  const { compileDiagramSource } = await import('../../src/authoring/diagramSource.js');
  const { projectView } = await import('../../src/adapter/chain.js');
  const { saveChainBundle } = await import('../../src/bundle/chain.js');
  const { sceneFor } = await import('../adapter/helpers.js');

  const buildNamedBundle = async ({ id, title, nodes }) => {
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
    return saveChainBundle({ model, chain, scenes: { [viewId]: sceneFor(projectView(model, chain, viewId)) } });
  };

  const temporary = await realpath(await mkdtemp(join(tmpdir(), 'map-issue-154-return-browser-')));
  let viewer, browser;
  t.after(async () => {
    await browser?.close();
    await viewer?.close({ force: true });
    await rm(temporary, { recursive: true, force: true });
  });

  const lib = join(temporary, '.locus-map');
  for (const dir of ['main', 'connections', 'engine']) {
    await mkdir(join(lib, dir), { recursive: true });
  }
  await writeFile(join(lib, 'main', 'main.mjs'), 'export default () => ({});\n');
  await writeFile(join(lib, 'main', 'main.locus-map.json'), await buildNamedBundle({
    id: 'main',
    title: 'System Atlas',
    nodes: [
      { id: 'card-connections', label: 'Connections', kind: 'component', sources: ['.locus-map/connections/connections.locus-map.json'] },
      { id: 'card-engine', label: 'Engine Overview', kind: 'component', sources: ['.locus-map/engine/engine.locus-map.json'] },
    ],
  }));
  await writeFile(join(lib, 'connections', 'connections.locus-map.json'), await buildNamedBundle({
    id: 'connections',
    title: 'Connections',
    nodes: [{ id: 'eng-peer', label: 'Engine Peer Link', kind: 'component' }],
  }));
  await writeFile(join(lib, 'engine', 'engine.locus-map.json'), await buildNamedBundle({
    id: 'engine',
    title: 'Engine',
    nodes: [{ id: 'core', label: 'Engine Core', kind: 'component' }],
  }));
  await writeFile(join(lib, 'locus-map.toml'), [
    'version = 1',
    'entry = { map = "main/main.locus-map.json", view = "main" }',
    '',
    '[[links]]',
    'from = { map = "connections/connections.locus-map.json", view = "connections", trigger = "eng-peer" }',
    'to = { map = "engine/engine.locus-map.json", view = "engine" }',
    '',
  ].join('\n'));

  viewer = await startMapViewer({ libraryRoot: temporary, port: 0, readOnly: true });
  browser = await drawRequire('playwright-core').chromium.launch({
    executablePath: (await resolveBrowserExecutable()).path,
    args: ['--disable-gpu', '--use-mock-keychain'],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(15000);
  page.on('pageerror', error => t.diagnostic(error.stack));

  const origin = new URL(viewer.url).origin;
  // 1. Open `engine` directly with no navigation history: Return to points to `main` (not `connections`).
  await page.goto(`${origin}/?map=${encodeURIComponent('engine/engine.locus-map.json')}&view=engine`);
  const rail = page.locator('.lm-project-active nav[aria-label="Contents"]');
  await rail.locator('[data-target-map-id="engine/engine.locus-map.json"][aria-current="page"]').waitFor();

  const returnBtn = page.locator('.lm-project-active .lm-return-source');
  await returnBtn.waitFor();
  assert.match(await returnBtn.getAttribute('aria-label'), /Return to System Atlas › Engine Overview/);
  await returnBtn.click();
  await rail.locator('[data-target-map-id="main/main.locus-map.json"][aria-current="page"]').waitFor();
  assert.equal(new URL(page.url()).searchParams.get('node'), 'card-engine');

  // 2. Navigate to `connections` via Contents, then follow its card link corner to `engine`:
  //    explicit navigation `origin` wins and Return to points back to `connections`.
  await rail.locator('[data-target-map-id="connections/connections.locus-map.json"]').click();
  await rail.locator('[data-target-map-id="connections/connections.locus-map.json"][aria-current="page"]').waitFor();
  const openEngineCorner = page.locator('.lm-project-active').getByRole('button', { name: /Open diagram: Engine/ });
  await openEngineCorner.waitFor();
  await openEngineCorner.click();
  await rail.locator('[data-target-map-id="engine/engine.locus-map.json"][aria-current="page"]').waitFor();
  assert.match(await returnBtn.getAttribute('aria-label'), /Return to Connections › Engine Peer Link/);
});
