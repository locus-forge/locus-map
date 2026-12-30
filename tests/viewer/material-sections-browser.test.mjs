import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { findEditors } from '../../scripts/lib/host-apps.mjs';
import { startMapViewer } from '../../scripts/lib/map-viewer-server.mjs';
import { resolveBrowserExecutable } from '../../src/authoring/browserExecutable.mjs';
import { buildDiagram } from '../../src/authoring/buildDiagram.mjs';
import { loadChainBundle, saveChainBundle } from '../../src/bundle/chain.js';

const drawRequire = createRequire(import.meta.resolve('@locus-forge/locus-draw/package.json'));

test('a built map opens each assigned section, restores Back and sends the heading to the preferred editor after reload', {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' && 'Set LOCUS_MAP_BROWSER_TESTS=1 after npm run build.',
  timeout: 180_000,
}, async t => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'map-material-sections-')));
  const originalPath = process.env.PATH;
  let viewer, browser;
  t.after(async () => {
    try {
      await browser?.close();
      await viewer?.close({ force: true });
    } finally {
      if (originalPath === undefined) delete process.env.PATH;
      else process.env.PATH = originalPath;
      await rm(root, { recursive: true, force: true });
    }
  });

  // Each paragraph spans more than an Inspector viewport but occupies one source line.
  const paragraph = 'Check the evidence before moving to the next stage. '.repeat(65);
  const guide = ['---', 'title: Guide', '---', '', paragraph, '## Overview Δ', paragraph, '## Overview Δ', paragraph].join('\r\n');
  await writeFile(join(root, 'guide.md'), guide);
  await writeFile(join(root, 'appendix.md'), [paragraph, '## Checks', paragraph].join('\n'));
  await writeFile(join(root, 'plain.md'), 'No heading selected.');
  await writeFile(join(root, 'summary.md'), 'Packaged summary.');
  await mkdir(join(root, 'docs'));
  await writeFile(join(root, 'docs', 'summary.md'), 'Different source.');
  const sourcePath = join(root, 'review.mjs');
  await writeFile(sourcePath, `export default {
    schemaVersion: 1, id: 'review', title: 'Review', profile: 'editorial-v5', layout: { mode: 'auto' },
    nodes: [
      { id: 'first', label: 'First review', kind: 'component',
        materials: [{ sourcePath: 'guide.md#overview-δ' }, 'appendix.md#checks'] },
      { id: 'second', label: 'Second review', kind: 'component',
        materials: [{ original: 'guide.md#overview-%CE%B4-1' }, 'plain.md', { file: 'summary.md', sourcePath: 'docs/summary.md' }] },
    ],
    relations: [{ id: 'next', from: 'first', to: 'second', label: 'continues',
      materials: [{ sourcePath: 'guide.md#retired' }] }],
  };`);
  const built = await buildDiagram({ sourcePath, sourceRoot: root, outputDir: join(root, 'build') });
  const loaded = await loadChainBundle(await readFile(built.bundlePath));
  const { model, chain, scenes } = loaded;
  assert.equal(model.reading.items.first[0], model.reading.items.second[0]);
  const filePath = join(root, 'saved.locus-map.json');
  await writeFile(filePath, await saveChainBundle({ model, chain, scenes, baselineScenes: scenes }));

  // Keep the test editor isolated through teardown, including lazy file resolution. Do not write to the system clipboard.
  const receipt = join(root, 'opened');
  await writeFile(join(root, 'zed'), '#!/bin/sh\nprintf "%s\\n" "$@" > "${0%/*}/opened"\n', { mode: 0o700 });
  await writeFile(join(root, 'code'), '#!/bin/sh\nprintf "%s\\n" "$@" > "${0%/*}/opened"\n', { mode: 0o700 });
  const executablePath = (await resolveBrowserExecutable()).path;
  process.env.PATH = root;
  assert.equal((await findEditors()).find(editor => editor.id === 'zed').command, join(root, 'zed'));
  viewer = await startMapViewer({ filePath, sourceRoot: root });
  browser = await drawRequire('playwright-core').chromium.launch({
    executablePath, args: ['--disable-gpu', '--use-mock-keychain'],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 920 } });
  page.setDefaultTimeout(12000);
  page.on('pageerror', error => t.diagnostic(error.stack));
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { async writeText(text) { window.copiedPath = text; } } });
  });
  const card = page.locator('.lm-inspector');
  const source = card.locator('.lm-inspector-material');
  const picker = card.locator('[data-material-picker]');
  const selectMaterial = async name => {
    await picker.click();
    await card.getByRole('option', { name, exact: true }).click();
  };
  const inspect = async (id, kind = 'node') => {
    const picker = page.getByLabel('Inspect a diagram item');
    if (!await picker.isVisible()) await page.locator('summary[aria-label="Options"]').click();
    await picker.selectOption(`${kind}:${id}`);
    await page.locator('.lm-inspector[data-semantic-id="' + id + '"]').waitFor();
  };
  const expectTarget = async (id, line) => {
    await page.waitForFunction(({ id, line }) => {
      const card = document.querySelector('.lm-inspector');
      const target = card.querySelector('[aria-label="Primary document"] [data-heading-id="' + id + '"]');
      if (target?.dataset.headingLine !== String(line)) return false;
      const { top, bottom, left } = target.getBoundingClientRect();
      return card.scrollTop > 0 && top >= card.getBoundingClientRect().top && bottom <= card.getBoundingClientRect().bottom
        && target.contains(document.elementFromPoint(left + 2, top + 2));
    }, { id, line });
  };
  const expectEditor = async (path, line, operator = true, editor = 'zed') => {
    const [response] = await Promise.all([
      page.waitForResponse(r => new URL(r.url()).pathname === '/api/original' && r.request().method() === 'POST'),
      source.locator('[data-path-action="editor"]').click(),
    ]);
    assert.equal(response.status(), 200);
    assert.equal(Boolean(response.request().headers()['x-locus-workspace']), operator);
    const query = new URL(response.url()).searchParams;
    assert.equal(query.get('source'), path);
    assert.deepEqual(query.getAll('line'), line ? [String(line)] : []);
    assert.equal(response.request().headers()['x-locus-editor'], editor);
    const prefix = editor === 'zed' ? '--\n' : line ? '--goto\n' : '';
    assert.equal(await readFile(receipt, 'utf8'), prefix + join(root, path) + (line ? ':' + line : '') + '\n');
  };

  await page.goto(viewer.url);
  await page.getByLabel('Inspect a diagram item').waitFor({ state: 'attached' });
  const address = page.url();
  const launch = new URLSearchParams(new URL(address).hash.slice(1));
  assert.ok(launch.has('write') && launch.has('workspace'), 'exercise both launch parameters');
  const holdRead = async () => {
    const gate = Promise.withResolvers();
    const pattern = '**/api/original/markdown?*';
    const requested = page.waitForRequest(pattern);
    await page.route(pattern, async route => {
      await gate.promise;
      await route.continue();
    }, { times: 1 });
    return { requested, release: gate.resolve };
  };
  const first = await holdRead();
  await inspect('first');
  await card.locator('[data-markdown-pending]').waitFor();
  assert.equal(await picker.locator('.lm-material-path-text').textContent(), 'guide.md');
  assert.equal(new URL((await first.requested).url()).searchParams.get('source'), 'guide.md');
  first.release();
  await expectTarget('overview-δ', 6);
  const initialScroll = await card.evaluate(element => element.scrollTop);
  assert.equal(await picker.locator('.lm-material-path-text').textContent(), 'guide.md');
  await source.locator('[data-path-action="copy"]').click();
  await page.waitForFunction(() => window.copiedPath === 'guide.md');
  await picker.click();
  await card.getByRole('listbox', { name: 'Materials' }).waitFor({ state: 'visible' });
  await page.keyboard.press('Escape');
  await card.getByRole('listbox', { name: 'Materials' }).waitFor({ state: 'hidden' });
  assert.equal(await card.isVisible(), true, 'Escape while the material list is open must not close the Inspector');
  assert.equal(await picker.evaluate(el => el === document.activeElement), true, 'Escape must return focus to the material trigger');

  assert.equal(await card.locator('.lm-connections, [data-card-section="description"]').count(), 0);
  await card.evaluate(el => { el.scrollTop = Math.max(el.scrollTop + 200, el.scrollHeight - el.clientHeight); });
  const savedScroll = await card.evaluate(element => element.scrollTop);
  assert.ok(savedScroll > initialScroll, 'Back must restore a different position from the authored section');
  await inspect('next', 'edge');
  await page.locator('.lm-inspector[data-semantic-id="next"]').waitFor();
  await card.getByRole('status').filter({ hasText: 'Section “retired” was not found in this document.' }).waitFor();
  await card.locator('[aria-label="Primary document"] h2').first().waitFor();
  const resume = await holdRead();
  await card.getByRole('button', { name: 'Back to previous details' }).click();
  await card.locator('[data-markdown-pending]').waitFor();
  await resume.requested;
  resume.release();
  await card.locator('[data-linked-markdown]').waitFor();
  await page.waitForFunction(scroll => Math.abs(document.querySelector('.lm-inspector').scrollTop - scroll) < 2, savedScroll);
  assert.equal(await picker.locator('.lm-material-path-text').textContent(), 'guide.md');
  await selectMaterial('appendix.md');
  await expectTarget('checks', 2);

  const delayed = await holdRead();
  await selectMaterial('guide.md');
  await card.locator('[data-markdown-pending]').waitFor();
  const stale = await delayed.requested;
  await selectMaterial('appendix.md');
  delayed.release();
  // The viewer may cancel this read. If it completes, allow the response to settle before checking the new option.
  await (await stale.response())?.finished();
  await expectTarget('checks', 2);
  await inspect('second');
  await expectTarget('overview-δ-1', 8);
  await expectEditor('guide.md', 8);
  await selectMaterial('plain.md');
  await card.getByText('No heading selected.', { exact: true }).first().waitFor();
  await expectEditor('plain.md');
  assert.equal(await card.locator('.lm-material-packaged').count(), 0);
  await selectMaterial('docs/summary.md');
  await card.getByText('Packaged summary.', { exact: true }).waitFor();
  assert.equal(await card.locator('.lm-material-packaged code').textContent(), 'summary.md');
  await expectEditor('docs/summary.md');
  assert.ok(page.url() === address, 'section navigation replaced the viewer address');

  await page.getByRole('button', { name: 'Viewer settings' }).click();
  const editor = page.getByRole('combobox', { name: 'Open in', exact: true });
  assert.equal(await editor.inputValue(), 'zed');
  await editor.selectOption('vscode');
  await page.keyboard.press('Escape');
  await source.getByRole('button', { name: 'Open in VS Code' }).waitFor();
  await expectEditor('docs/summary.md', undefined, true, 'vscode');

  const link = new URL(address);
  link.hash = '';
  await page.goto(link.href);
  await page.getByLabel('Inspect a diagram item').waitFor({ state: 'attached' });
  await inspect('first');
  await expectTarget('overview-δ', 6);
  assert.doesNotMatch(await card.innerText(), /Shared link|operator launch address/);
  await source.getByRole('button', { name: 'Open in VS Code' }).waitFor();
  await expectEditor('guide.md', 6, false, 'vscode');
  await picker.click();
  await page.keyboard.press('Escape');
  assert.equal(await picker.getAttribute('aria-expanded'), 'false');
  await page.keyboard.press('Escape');
  await card.waitFor({ state: 'detached' });
});
