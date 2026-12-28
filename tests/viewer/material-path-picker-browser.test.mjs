import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { build } from 'esbuild';
import { resolveBrowserExecutable } from '../../src/authoring/browserExecutable.mjs';

const require = createRequire(import.meta.url);
const drawRequire = createRequire(require.resolve('@locus-forge/locus-draw/package.json'));

test('Inspector header path picker supports long paths, keyboard, Escape-only dismissal, actions, narrow widths, single/no-file and Back', {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' && 'Set LOCUS_MAP_BROWSER_TESTS=1.',
  timeout: 60_000,
}, async t => {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('./material-path-picker-browser.jsx', import.meta.url))],
    bundle: true,
    write: false,
    outdir: 'out',
    external: ['*.woff2', '*.woff', '*.ttf'],
  });
  const browser = await drawRequire('playwright-core').chromium.launch({
    executablePath: (await resolveBrowserExecutable()).path,
    args: ['--disable-gpu', '--use-mock-keychain'],
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1120, height: 820 } });
  page.setDefaultTimeout(5000);
  page.on('pageerror', error => t.diagnostic(error.stack));
  await page.setContent('<!doctype html><div id="root"></div>');
  await page.addStyleTag({ content: outputFiles.find(file => file.path.endsWith('.css')).text });
  await page.addScriptTag({ content: outputFiles.find(file => file.path.endsWith('.js')).text });

  const card = page.getByRole('dialog');
  const trigger = card.locator('[data-material-picker]');
  const listbox = card.getByRole('listbox', { name: 'Materials' });
  const options = listbox.getByRole('option');
  const headerMaterial = card.locator('.lm-inspector-material');

  await card.locator('[data-linked-markdown="runbook"]').waitFor();

  // Starts closed by default with first material active, count badge 1/5, collapsible Attached files list, no old tabs, no duplicate body path bar, outline before Back.
  assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
  assert.equal(await listbox.isVisible(), false);
  assert.equal(await trigger.locator('.lm-material-path-text').textContent(), 'docs/ops/runbooks/publish-score-service.md');
  assert.equal(await trigger.locator('.lm-material-picker-count').textContent(), '1/5');
  assert.equal(await card.locator('.lm-attached-files-toggle').getAttribute('aria-expanded'), 'true');
  assert.equal(await card.locator('.lm-attached-file').count(), 5);
  assert.equal(await card.locator('.lm-attached-file[aria-current="true"]').getAttribute('data-attached-file'), 'runbook');
  assert.equal(await card.locator('.lm-material-tabs, .lm-material-source-top').count(), 0);
  const outlineBox = await card.locator('.lm-outline-toggle').boundingBox();
  const backBox = await card.locator('.lm-back').boundingBox();
  assert.ok(outlineBox.x < backBox.x, 'outline toggle must remain before Back');

  // Attached files supports 1-click switching, primary-only Note scoping, and independent collapse/expand from Note.
  await card.locator('[data-attached-file="reference"]').click();
  await card.locator('[data-linked-markdown="reference"]').waitFor();
  assert.equal(await trigger.locator('.lm-material-picker-count').textContent(), '2/5');
  assert.equal(await card.locator('.lm-author-note-toggle').count(), 0,
    'Card note must not duplicate above secondary materials[1..n]');
  await card.locator('[data-attached-file="runbook"]').click();
  await card.locator('[data-linked-markdown="runbook"]').waitFor();
  assert.equal(await trigger.locator('.lm-material-picker-count').textContent(), '1/5');
  await card.locator('.lm-attached-files-toggle').click();
  assert.equal(await card.locator('.lm-attached-files-toggle').getAttribute('aria-expanded'), 'false');
  assert.equal(await card.locator('.lm-attached-file').count(), 0);
  assert.equal(await card.locator('.lm-author-note-toggle').getAttribute('aria-expanded'), 'true',
    'collapsing Attached files must not collapse Note on materials[0]');
  await card.locator('.lm-attached-files-toggle').click();
  assert.equal(await card.locator('.lm-attached-files-toggle').getAttribute('aria-expanded'), 'true');

  // Click opens vertical checked list with complete paths in exact assignment order.
  await trigger.click();
  await listbox.waitFor({ state: 'visible' });
  assert.equal(await trigger.getAttribute('aria-expanded'), 'true');
  assert.deepEqual(await options.allTextContents(), [
    'docs/ops/runbooks/publish-score-service.md',
    'docs/reference/rollout-policy-delivery-guide.md',
    'experiments/v5-models/20261211-run9-v5-gates-comparison.md',
    'embedded-checklist.md',
    'reports/release-summary.html',
  ]);
  assert.equal(await options.nth(0).getAttribute('aria-selected'), 'true');
  assert.equal(await options.nth(2).getAttribute('aria-selected'), 'false');

  // Escape dismisses the menu and returns focus to the trigger.
  await page.keyboard.press('Escape');
  await listbox.waitFor({ state: 'hidden' });
  assert.equal(await card.isVisible(), true, 'Escape with menu open must not close Inspector');
  assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
  assert.equal(await trigger.evaluate(el => el === document.activeElement), true, 'Escape must return focus to trigger');

  // A click outside the list keeps the Inspector open.
  await trigger.click();
  await listbox.waitFor({ state: 'visible' });
  await card.locator('.lm-author-note-toggle').click();
  await listbox.waitFor({ state: 'hidden' });
  assert.equal(await card.isVisible(), true);
  assert.equal(await card.locator('.lm-author-note-toggle').getAttribute('aria-expanded'), 'false',
    'clicking note toggle collapsed the shared note');

  // Keyboard navigation: ArrowDown opens, ArrowDown x2 focuses comparison, Enter selects and returns focus to trigger.
  await trigger.focus();
  await page.keyboard.press('ArrowDown');
  await listbox.waitFor({ state: 'visible' });
  assert.equal(await options.nth(0).evaluate(el => el === document.activeElement), true);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  assert.equal(await options.nth(2).evaluate(el => el === document.activeElement), true);
  await page.keyboard.press('End');
  assert.equal(await options.nth(4).evaluate(el => el === document.activeElement), true);
  await page.keyboard.press('Home');
  assert.equal(await options.nth(0).evaluate(el => el === document.activeElement), true);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await listbox.waitFor({ state: 'hidden' });
  await card.locator('[data-linked-markdown="comparison"]').waitFor();
  assert.equal(await trigger.locator('.lm-material-path-text').textContent(),
    'experiments/v5-models/20261211-run9-v5-gates-comparison.md');
  assert.equal(await trigger.evaluate(el => el === document.activeElement), true,
    'selecting an option must return focus to trigger');
  // Primary-only Card note is omitted on secondary documents and remembers its collapsed state when returning to materials[0].
  assert.equal(await card.locator('.lm-author-note-toggle').count(), 0,
    'Card note must remain omitted on secondary material comparison');
  await card.locator('[data-attached-file="runbook"]').click();
  await card.locator('[data-linked-markdown="runbook"]').waitFor();
  assert.equal(await card.locator('.lm-author-note-toggle').getAttribute('aria-expanded'), 'false',
    'collapsed Card note preference must persist on materials[0]');
  await card.locator('[data-attached-file="comparison"]').click();
  await card.locator('[data-linked-markdown="comparison"]').waitFor();

  // Active file actions (Copy, Zed with selected heading line, Reveal) agree with the selected file.
  await headerMaterial.locator('[data-path-action="copy"]').click();
  await headerMaterial.locator('[data-path-action="reveal"]').click();
  await card.locator('.lm-outline-toggle').click();
  const nav = card.getByRole('navigation', { name: 'Document outline' });
  await nav.getByRole('button', { name: '0.1. First revision' }).click();
  await headerMaterial.locator('[data-path-action="editor"]').click();
  const callsAfterComparison = await page.evaluate(() => structuredClone(window.pickerFixture.calls));
  assert.deepEqual(callsAfterComparison.copy, ['experiments/v5-models/20261211-run9-v5-gates-comparison.md']);
  assert.deepEqual(callsAfterComparison.reveal, [{ id: 'comparison', sourcePath: 'experiments/v5-models/20261211-run9-v5-gates-comparison.md' }]);
  assert.equal(callsAfterComparison.zed.length, 1);
  assert.equal(callsAfterComparison.zed[0].id, 'comparison');
  assert.equal(callsAfterComparison.zed[0].sourcePath, 'experiments/v5-models/20261211-run9-v5-gates-comparison.md');
  assert.equal(callsAfterComparison.zed[0].line, 5);

  // Back restoration remembers the active material picked from the header menu.
  assert.equal(await card.locator('.lm-connections').count(), 0);
  await page.evaluate(() => window.pickerFixture.navigate({ kind: 'edge', id: 'queues-work' }));
  await card.locator('[data-card-section="header"]').waitFor();
  assert.equal(await card.getAttribute('data-semantic-kind'), 'edge');
  await card.locator('.lm-back').click();
  await card.locator('[data-linked-markdown="comparison"]').waitFor();
  assert.equal(await trigger.getAttribute('data-material-active'), 'comparison');

  // Responsive widths (default desktop 760px, medium 680px, compact 520px, narrow 360px):
  // full visible long paths, dropdown fits inside Inspector bounds without clipping or horizontal overflow, all controls remain visible.
  for (const width of [1100, 760, 520, 360, 304]) {
    await page.setViewportSize({ width, height: 760 });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await trigger.click();
    await listbox.waitFor({ state: 'visible' });
    const metrics = await card.evaluate(el => {
      const cardRect = el.getBoundingClientRect();
      const menuRect = el.querySelector('.lm-material-menu').getBoundingClientRect();
      const triggerEl = el.querySelector('[data-material-picker]');
      const triggerRect = triggerEl.getBoundingClientRect();
      const textStyle = getComputedStyle(triggerEl.querySelector('.lm-material-path-text'));
      const controls = ['.lm-outline-toggle', '.lm-back', '[data-path-action="copy"]', '[data-path-action="editor"]',
        '[data-path-action="reveal"]', '.lm-details-action', '.lm-save-template', '.lm-dock-toggle', '.lm-settings-toggle', '.lm-close'];
      const clippedControls = controls.filter(selector => {
        const node = el.querySelector(selector);
        if (!node) return true;
        const rect = node.getBoundingClientRect();
        return rect.width <= 0 || rect.height <= 0 || rect.left < cardRect.left - 1 || rect.right > cardRect.right + 1;
      });
      return {
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
        menuInside: menuRect.left >= cardRect.left - 1 && menuRect.right <= cardRect.right + 1 && menuRect.bottom <= cardRect.bottom + 1,
        triggerInside: triggerRect.left >= cardRect.left - 1 && triggerRect.right <= cardRect.right + 1,
        noEllipsisOnPath: textStyle.textOverflow !== 'ellipsis',
        clippedControls,
      };
    });
    assert.ok(metrics.scrollWidth <= metrics.clientWidth + 1, `width ${width}: horizontal overflow ${metrics.scrollWidth} > ${metrics.clientWidth}`);
    assert.ok(metrics.menuInside, `width ${width}: dropdown escaped Inspector bounds`);
    assert.ok(metrics.triggerInside, `width ${width}: trigger escaped Inspector bounds`);
    assert.ok(metrics.noEllipsisOnPath, `width ${width}: path text must not truncate with ellipsis`);
    assert.deepEqual(metrics.clippedControls, [], `width ${width}: clipped or hidden controls`);
    await page.keyboard.press('Escape');
    await listbox.waitFor({ state: 'hidden' });
  }

  // At 280px the title yields to controls, including the optional branch action.
  const title = card.locator('.lm-inspector-title');
  assert.equal(await title.getAttribute('title'), 'Check the scoring service');
  assert.ok(await title.evaluate(el => el.clientWidth > 0 && el.scrollWidth > el.clientWidth
    && getComputedStyle(el).textOverflow === 'ellipsis' && getComputedStyle(el).whiteSpace === 'nowrap'));
  const titleBox = await title.boundingBox();
  const center = titleBox.y + titleBox.height / 2;
  for (const button of await card.locator('.lm-inspector-navigation button, .lm-inspector-controls button, .lm-close').all()) {
    const box = await button.boundingBox();
    assert.ok(box.y < center && center < box.y + box.height, 'Header action wrapped below the title');
  }
  await card.getByRole('button', { name: 'Collapse branch' }).click();
  assert.equal(await page.evaluate(() => window.pickerFixture.calls.branch), 'api');

  // Even below the normal minimum, the title and Close must remain reachable.
  await page.setViewportSize({ width: 180, height: 760 });
  assert.ok((await title.boundingBox()).width > 16);
  await card.locator('.lm-close').click({ trial: true });
  await card.getByRole('button', { name: 'More Inspector actions' }).click();
  await card.getByRole('button', { name: 'Collapse branch' }).click();
  await card.locator('.lm-details-action').waitFor({ state: 'hidden' });

  // File without sourcePath shows fallback name in header and packaged provenance without path actions.
  await page.setViewportSize({ width: 960, height: 760 });
  await trigger.click();
  await card.locator('[data-material-option="noPath"]').click();
  assert.equal(await trigger.locator('.lm-material-path-text').textContent(), 'embedded-checklist.md');
  assert.equal(await headerMaterial.locator('[data-path-action]').count(), 0);
  assert.equal(await card.locator('.lm-material-provenance').textContent(), 'Packaged file');

  // Unavailable Zed/Reveal + Browser link and body HTML preview controls, then shared mode hiding host controls.
  await trigger.click();
  await card.locator('[data-material-option="htmlReport"]').click();
  const expectedHtmlHref = '/html/demo/reports/release-summary.html?t=Y29udGV4dA.' + 'a'.repeat(43);
  const expectedHtmlFrameHref = '/html-frame/demo/reports/release-summary.html?t=Y29udGV4dA.' + 'a'.repeat(43);
  assert.equal(await headerMaterial.locator('[data-path-action="editor"]').getAttribute('aria-disabled'), 'true');
  assert.equal(await headerMaterial.locator('[data-path-action="editor"]').getAttribute('aria-description'), 'Zed unavailable for HTML.');
  assert.equal(await headerMaterial.locator('[data-path-action="reveal"]').getAttribute('aria-disabled'), 'true');
  assert.equal(await headerMaterial.locator('[data-path-action="browser"]').getAttribute('href'), expectedHtmlHref);
  const previewBtn = card.locator('[data-html-preview-action]');
  assert.equal(await previewBtn.textContent(), 'Preview HTML · 58 KB');
  const openBrowserLink = card.locator('.lm-html-open-browser');
  assert.equal(await openBrowserLink.textContent(), 'Open in browser ↗');
  assert.equal(await openBrowserLink.getAttribute('href'), expectedHtmlHref);
  await previewBtn.click();
  assert.deepEqual(await page.evaluate(() => structuredClone(window.pickerFixture.calls.previewHtml)), [
    { sourcePath: 'reports/release-summary.html', frameHref: expectedHtmlFrameHref, href: expectedHtmlHref },
  ]);
  assert.ok((await card.innerText()).includes('Zed unavailable for HTML.'));
  await headerMaterial.locator('[data-path-action="editor"]').click({ force: true });
  assert.equal(await page.evaluate(() => window.pickerFixture.calls.zed.length), 1, 'disabled Zed must not invoke openOriginal');

  await page.evaluate(() => window.pickerFixture.setMode('shared'));
  await card.locator('[data-path-action="editor"]').waitFor({ state: 'detached' });
  assert.equal(await headerMaterial.locator('[data-path-action="reveal"]').count(), 0);
  assert.equal(await headerMaterial.locator('[data-path-action="copy"]').count(), 1);
  assert.equal(await headerMaterial.locator('[data-path-action="browser"]').count(), 1);
  assert.equal(await card.locator('[data-html-preview-action]').textContent(), 'Preview HTML · 58 KB');
  assert.equal(await card.locator('.lm-html-open-browser').getAttribute('href'), expectedHtmlHref);
  assert.equal((await card.innerText()).includes('Zed unavailable'), false);

  // Single attachment shows full path in header without menu; text pointerdown does not drag the card.
  await page.evaluate(() => { window.pickerFixture.setMode('local'); window.pickerFixture.inspect('worker'); });
  await card.locator('[data-linked-markdown="singleFile"]').waitFor();
  assert.equal(await card.locator('[data-material-picker]').count(), 0, 'single attachment must not render a dropdown trigger');
  assert.equal(await card.locator('.lm-attached-files').count(), 0, 'single attachment must not render Attached files list');
  assert.equal(await card.locator('[role="listbox"]').count(), 0, 'single attachment must not render a listbox');
  const staticPath = card.locator('.lm-material-path-static');
  assert.equal(await staticPath.textContent(), 'docs/workers/single-file-worker-runbook.md');
  assert.equal(await headerMaterial.locator('[data-path-action="copy"]').count(), 1);
  const beforeDrag = await card.boundingBox();
  const staticBox = await staticPath.boundingBox();
  await page.mouse.move(staticBox.x + 10, staticBox.y + 10);
  await page.mouse.down();
  await page.mouse.move(staticBox.x + 80, staticBox.y + 60);
  await page.mouse.up();
  const afterDrag = await card.boundingBox();
  assert.ok(Math.abs(afterDrag.x - beforeDrag.x) < 1 && Math.abs(afterDrag.y - beforeDrag.y) < 1,
    'dragging over static header path must not move the Inspector');

  // No-file node renders no header material group and renders unwrapped primary prose without a collapsible Note toggle.
  await page.evaluate(() => window.pickerFixture.inspect('service'));
  await card.locator('[data-card-section="header"]').waitFor();
  assert.equal(await card.locator('.lm-inspector-material').count(), 0);
  assert.equal(await card.locator('.lm-note-primary').count(), 1);
  assert.equal(await card.locator('.lm-author-note-toggle').count(), 0);

  await page.evaluate(() => window.pickerFixture.inspect('api', 'reference'));
  await card.locator('[data-linked-markdown="reference"]').waitFor();
  assert.equal(await trigger.locator('.lm-material-path-text').textContent(), 'docs/reference/rollout-policy-delivery-guide.md');

  // Make the list scroll inside the smallest supported Inspector. Check what a reader can see,
  // since focus alone can point to a row outside a scrolled menu.
  await page.evaluate(() => window.pickerFixture.inspect('many'));
  await card.locator('[data-material-id="report-0"]').waitFor();
  await card.locator('.lm-settings-toggle').click();
  for (const name of ['Inspector height', 'Inspector width']) {
    await card.getByRole('slider', { name }).press('Home');
  }
  await card.locator('.lm-settings-toggle').click();
  assert.ok(await card.evaluate(el => {
    const header = el.querySelector('.lm-inspector-top');
    return header.clientHeight < el.clientHeight - 22;
  }), 'a deep folder path must leave room for the document');
  await trigger.click();
  assert.ok(await listbox.evaluate(el => el.scrollHeight > el.clientHeight));
  const checkVisible = async option => {
    assert.ok(await option.evaluate(el => {
      const { left, top, width, height } = el.getBoundingClientRect();
      return document.activeElement === el && el.contains(document.elementFromPoint(left + width / 2, top + height / 2));
    }), 'the focused file must be visible in the menu');
  };
  // A press in the scrollbar gutter or padding must stay inside the list.
  // The header is also focusable to support moving the Inspector.
  const menu = await listbox.boundingBox();
  await page.mouse.move(menu.x + menu.width / 2, menu.y + menu.height / 2);
  await page.mouse.wheel(0, 60);
  await page.waitForFunction(() => document.querySelector('.lm-material-menu').scrollTop > 0);
  for (const x of [menu.x + menu.width - 3, menu.x + 3]) {
    await page.mouse.move(x, menu.y + menu.height / 2);
    await page.mouse.down();
    assert.ok(await listbox.isVisible(), 'pressing inside the list must not dismiss it');
    await page.mouse.up();
  }
  assert.ok(await listbox.evaluate(el => el === document.activeElement), 'list padding keeps focus within the picker');
  await page.keyboard.press('ArrowUp');
  await checkVisible(options.last());
  await page.keyboard.press('Home');
  await checkVisible(options.first());
  await page.keyboard.press('End');
  const selectedReport = await options.last().getAttribute('data-material-option');
  await page.keyboard.press('Enter');
  assert.equal(await trigger.getAttribute('data-material-active'), selectedReport);
  await trigger.click();
  await checkVisible(options.last());
  await page.keyboard.press('Escape');
  assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
  await page.evaluate(() => window.pickerFixture.inspect('worker'));
  await card.locator('[data-linked-markdown="singleFile"]').waitFor();
  await page.evaluate(() => window.pickerFixture.inspect('many'));
  await card.locator('[data-material-id="report-0"]').waitFor();
});
