import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { build } from 'esbuild';
import { resolveBrowserExecutable } from '../../src/authoring/browserExecutable.mjs';

const require = createRequire(import.meta.url);
const drawRequire = createRequire(require.resolve('@locus-forge/locus-draw/package.json'));

test('Markdown outline tracks the mounted original, keyboard jumps, scrolling and Back', {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' && 'Set LOCUS_MAP_BROWSER_TESTS=1.', timeout: 60_000,
}, async t => {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('./markdown-outline-browser.jsx', import.meta.url))],
    bundle: true, write: false, outdir: 'out', external: ['*.woff2', '*.woff', '*.ttf'],
    plugins: [{ name: 'observe-selected-line', setup(build) {
      build.onResolve({ filter: /^\.\/details\/MaterialPathPicker\.jsx$/, namespace: 'file' }, args => ({
        path: args.path, namespace: 'observed', pluginData: args.resolveDir,
      }));
      build.onLoad({ filter: /.*/, namespace: 'observed' }, args => ({ resolveDir: args.pluginData, contents: `
        import React from 'react';
        import { MaterialPathPicker as Picker } from './details/MaterialPathPicker.jsx';
        export * from './details/MaterialPathPicker.jsx';
        export function MaterialPathPicker(props) {
          window.outlineFixture.line = props.selectedLine;
          return React.createElement(Picker, props);
        }
      ` }));
    } }],
  });
  const browser = await drawRequire('playwright-core').chromium.launch({
    executablePath: (await resolveBrowserExecutable()).path, args: ['--disable-gpu', '--use-mock-keychain'],
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 960, height: 800 } });
  page.setDefaultTimeout(4500);
  page.on('pageerror', error => t.diagnostic(error.stack));
  await page.setContent('<!doctype html><div class="lm-viewer" style="height:760px"><div class="lm-viewer-stage" id="root"></div></div>');
  await page.addStyleTag({ content: outputFiles.find(file => file.path.endsWith('.css')).text });
  await page.addScriptTag({ content: outputFiles.find(file => file.path.endsWith('.js')).text });

  const card = page.getByRole('dialog'), nav = page.getByRole('navigation', { name: 'Document outline' });
  const toggle = card.locator('.lm-outline-toggle');
  const tab = async id => {
    await card.locator('[data-material-picker]').click();
    await card.locator(`[data-material-option="${id}"]`).click();
  };
  const current = nav.locator('[aria-current="location"]');
  const line = () => page.evaluate(() => window.outlineFixture.line);
  const rawLine = name => page.evaluate(key => window.outlineFixture[key].split('\n').findIndex(row => row.startsWith('#### ')) + 1, name);
  const settle = async failed => {
    await page.waitForFunction(() => window.outlineFixture.pending.length);
    await page.evaluate(error => window.outlineFixture.settle(error), failed);
  };
  const jump = name => nav.getByRole('button', { name, exact: true }).click();

  assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
  assert.ok((await toggle.boundingBox()).x < (await card.locator('.lm-back').boundingBox()).x);
  assert.equal(await line(), undefined);
  await toggle.click();
  assert.deepEqual(await nav.getByRole('button').allTextContents(),
    ['Note', 'Runbook', 'Overview Δ', 'Overview Δ', 'Last']);
  assert.equal(await current.textContent(), 'Note');
  assert.equal(await nav.locator('ol > li').nth(1).evaluate(row => getComputedStyle(row).borderTopWidth), '1px');
  await nav.locator('[data-level="2"]').focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await card.locator('[data-heading-id="overview-δ-1"]:focus').waitFor();
  assert.equal(await current.getAttribute('data-level'), '4');
  assert.equal(await line(), await rawLine('text'));
  const headingVisible = () => card.evaluate(el => {
    const target = el.querySelector('[data-heading-id="overview-δ-1"]').getBoundingClientRect();
    return target.top >= el.querySelector('.lm-inspector-top').getBoundingClientRect().bottom
      && target.bottom <= el.getBoundingClientRect().bottom;
  });
  assert(await headingVisible());
  await toggle.click();
  assert(await headingVisible());
  await toggle.click();
  assert.equal(await current.getAttribute('data-level'), '4');
  await card.evaluate(el => { el.scrollTop -= 420; });
  await nav.locator('[data-level="2"][aria-current]').waitFor();
  assert(await toggle.evaluate(button => button === document.activeElement));
  await jump('Last');
  assert.equal(await current.textContent(), 'Last');
  await jump('Note');
  assert.equal(await line(), undefined);
  await page.keyboard.press('Space');
  await jump('Runbook');
  assert.equal(await card.locator('.lm-author-note-toggle').getAttribute('aria-expanded'), 'false');
  assert.equal(await line(), await page.evaluate(() => window.outlineFixture.text.split('\n').indexOf('# Runbook') + 1));

  await tab('local');
  await card.locator('[data-markdown-pending]').waitFor();
  assert.equal(await toggle.count(), 0);
  assert.equal(await line(), undefined);
  await settle();
  await nav.locator('[data-level="4"][aria-current]').waitFor();
  assert.equal(await line(), await rawLine('linked'));
  assert(await headingVisible());
  await jump('Last');
  assert.equal(await current.textContent(), 'Last');
  const sourcesSummary = card.locator('.lm-evidence-section > summary');
  await sourcesSummary.focus();
  const scroll = await card.evaluate(el => el.scrollTop);
  await page.evaluate(() => window.outlineFixture.navigate({ kind: 'edge', id: 'queues-work' }));
  await page.locator('[data-semantic-kind="edge"]').waitFor();
  assert.equal(await toggle.count(), 0);
  await card.locator('.lm-back').click();
  await card.locator('[data-markdown-pending]').waitFor();
  await settle();
  await nav.waitFor();
  await page.waitForFunction(y => Math.abs(document.querySelector('.lm-inspector').scrollTop - y) < 2, scroll);
  assert(await sourcesSummary.evaluate(button => button === document.activeElement));
  assert.equal(await current.textContent(), 'Last');
  await tab('single');
  assert.deepEqual(await nav.getByRole('button').allTextContents(), ['Price forecast without dividends']);
  assert.equal(await nav.locator('li').evaluate(row => getComputedStyle(row).borderTopWidth), '0px');
  assert.equal(await current.textContent(), 'Price forecast without dividends');
  assert.equal(await line(), undefined, 'the initial highlight must not select an editor line');
  await jump('Price forecast without dividends');
  await card.locator('h1:focus').waitFor();
  assert.equal(await line(), 1);
  await tab('empty');
  await card.getByText('Section “missing” was not found in this document.').waitFor();
  assert.equal(await nav.count(), 0);
  assert.equal(await toggle.count(), 0);
  await tab('local');
  await card.locator('[data-markdown-pending]').waitFor();
  await tab('guide');
  await settle();
  await nav.getByText('Runbook').waitFor();
  assert.equal(await line(), undefined);
  await tab('local');
  await settle(true);
  await card.locator('.lm-material-notice[role="status"]:not([data-markdown-pending])').waitFor();
  assert.equal(await toggle.count(), 0);
  await tab('other');
  assert.equal(await toggle.count(), 0);
  assert.equal(await line(), undefined);
  await tab('local');
  await settle();
  await nav.locator('[data-level="4"][aria-current]').waitFor();
  const distanceFromBar = () => card.evaluate(el =>
    el.querySelector('[data-heading-id="overview-δ-1"]').getBoundingClientRect().top
    - el.querySelector('.lm-inspector-top').getBoundingClientRect().bottom);
  const resize = async width => {
    await page.setViewportSize({ width, height: 700 });
    await page.waitForFunction(narrow => (document.querySelector('.lm-inspector').clientWidth < 360) === narrow, width === 360);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  };
  await resize(360);
  assert(await headingVisible());
  assert(await card.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  assert.equal(await line(), await rawLine('linked'));

  await resize(960);
  await card.evaluate(el => new Promise(resolve => {
    el.addEventListener('scroll', () => resolve(), { once: true });
    el.scrollTop += 70;
  }));
  const offset = await distanceFromBar();
  await resize(360);
  const narrowOffset = await distanceFromBar();
  assert(Math.abs(narrowOffset - offset) < 2, `reflow changed the section offset from ${offset} to ${narrowOffset}`);
  assert.equal(await line(), await rawLine('linked'));

  await jump('Last');
  const last = await line();
  assert.equal(last, await card.locator('[data-heading-id="last"]').evaluate(el => Number(el.dataset.headingLine)));
  await resize(960);
  assert.equal(await current.textContent(), 'Last');
  assert.equal(await line(), last);

  // A short wide section cannot retain a deep offset from a narrow column.
  await resize(360);
  await nav.locator('[data-level="2"]').click();
  const firstLine = await line();
  await card.evaluate(el => new Promise(resolve => {
    el.addEventListener('scroll', () => resolve(), { once: true });
    el.scrollTop += 1350;
  }));
  assert.equal(await current.getAttribute('data-level'), '2');
  await resize(960);
  assert.equal(await line(), firstLine);
  assert(await card.evaluate(el => {
    const first = el.querySelector('[data-heading-id="overview-δ"]').getBoundingClientRect();
    const header = el.querySelector('.lm-inspector-top').getBoundingClientRect();
    return first.top >= header.bottom && first.bottom <= el.getBoundingClientRect().bottom;
  }), 'an offset beyond the new section length must return to the same heading');

  // The same headingless document still needs a skip target after a card note.
  await page.evaluate(() => window.outlineFixture.navigate({ kind: 'node', id: 'worker' }));
  await nav.getByRole('button', { name: 'empty.md' }).waitFor();
  assert.deepEqual(await nav.getByRole('button').allTextContents(), ['Note', 'empty.md']);
  await jump('empty.md');
  await card.locator('.lm-commonmark-body:focus').waitFor();
});
