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

test('Inspector and CanvasPreview suppress duplicate card-face Note, preserve ADR-001 switching, and restore offline/failed linked Markdown fallback', {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' && 'Set LOCUS_MAP_BROWSER_TESTS=1.',
  timeout: 90_000,
}, async t => {
  const temporary = await realpath(await mkdtemp(join(tmpdir(), 'map-note-suppression-')));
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
  const page = await browser.newPage({ viewport: { width: 1280, height: 820 } });
  page.setDefaultTimeout(10_000);
  page.on('pageerror', error => t.diagnostic(error.stack));

  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/tests/viewer/inspector-note-suppression-browser.html`);
  await page.waitForFunction(() => window.noteSuppressionFixture);

  const mount = opts => page.evaluate(args => window.noteSuppressionFixture.mount(args), opts);
  const noteCount = () => page.locator('[data-card-section="note"]').count();
  const previewNoteToggleCount = () => page.locator('.lm-preview-note-toggle').count();

  // 1. Packaged Markdown, packaged report, and live linked Markdown suppress redundant Note in Inspector.
  await mount({ surface: 'inspector', modelKey: 'card', focus: { kind: 'node', id: 'pkg-md' }, bindingKey: 'live' });
  await page.locator('[data-material-id="md"]').waitFor();
  assert.equal(await noteCount(), 0, 'packaged markdown suppresses duplicate Note');

  await mount({ surface: 'inspector', modelKey: 'card', focus: { kind: 'node', id: 'pkg-report' }, bindingKey: 'live' });
  await page.locator('[data-material-id="rep"]').waitFor();
  assert.equal(await noteCount(), 0, 'packaged report suppresses duplicate Note');

  await mount({ surface: 'inspector', modelKey: 'card', focus: { kind: 'node', id: 'live-linked' }, bindingKey: 'live' });
  await page.locator('[data-linked-markdown="linkedOk"]').waitFor();
  assert.equal(await noteCount(), 0, 'live linked markdown suppresses duplicate Note');

  // 2. Explicit distinct details, bodyFormat commonmark-v1, edge focus, draw-scene-v1, and no materials keep Note.
  for (const [modelKey, focus, label] of [
    ['card', { kind: 'node', id: 'distinct' }, 'distinct details'],
    ['card', { kind: 'node', id: 'cm' }, 'commonmark-v1'],
    ['card', { kind: 'edge', id: 'rel' }, 'edge focus'],
    ['scene', { kind: 'node', id: 'pkg-md' }, 'draw-scene-v1'],
    ['card', { kind: 'node', id: 'none' }, 'no materials'],
  ]) {
    await mount({ surface: 'inspector', modelKey, focus, bindingKey: 'live' });
    await page.locator('[data-card-section="note"]').waitFor();
    assert.equal(await noteCount(), 1, `${label} keeps Note visible`);
  }

  // 3. Multi-material switching invariance (ADR-001): switching from md to canvas keeps Note suppressed.
  await mount({ surface: 'inspector', modelKey: 'card', focus: { kind: 'node', id: 'multi-mat' }, bindingKey: 'live' });
  await page.locator('[data-material-id="md"]').waitFor();
  assert.equal(await noteCount(), 0);
  await page.locator('[data-material-picker]').click();
  await page.getByRole('option', { name: /Child Map/ }).click();
  await page.locator('[data-material-id="canvas"]').waitFor();
  assert.equal(await noteCount(), 0, 'switching to canvas keeps Note invariant');

  // 4. Offline linked Markdown (linkedMarkdownAvailable: false) restores fallback Note immediately.
  await mount({ surface: 'inspector', modelKey: 'card', focus: { kind: 'node', id: 'live-linked' }, bindingKey: 'offline' });
  await page.locator('[data-card-section="note"]').waitFor();
  assert.equal(await noteCount(), 1, 'offline linked markdown keeps fallback Note');

  // 5. Multi-linked-Markdown: failing first file keeps Note suppressed until ALL linked files fail.
  await mount({ surface: 'inspector', modelKey: 'card', focus: { kind: 'node', id: 'multi-linked' }, bindingKey: 'live' });
  await page.getByText(/Missing docs\/broken\.md/).waitFor();
  assert.equal(await noteCount(), 0, 'one unfailed linked doc still keeps Note suppressed');
  await page.locator('[data-material-picker]').click();
  await page.getByRole('option', { name: /docs\/broken-2\.md/ }).click();
  await page.getByText(/Missing docs\/broken-2\.md/).waitFor();
  await page.locator('[data-card-section="note"]').waitFor();
  assert.equal(await noteCount(), 1, 'when all linked markdown files fail, fallback Note returns');

  // 5b. Distinct authored note on legacy multi-material card stays primary-only even when materials[1] is offline or fails asynchronously.
  await mount({ surface: 'inspector', modelKey: 'card', focus: { kind: 'node', id: 'distinct-multi' }, bindingKey: 'offline' });
  await page.locator('[data-material-id="md"]').waitFor();
  assert.equal(await noteCount(), 1, 'distinct authored note renders on primary material');
  await page.locator('[data-attached-file="linkedFail"]').click();
  await page.getByText(/Configure source_root/).waitFor();
  assert.equal(await noteCount(), 0, 'offline secondary linked Markdown must not repeat primary authored note');

  await mount({ surface: 'inspector', modelKey: 'card', focus: { kind: 'node', id: 'distinct-multi' }, bindingKey: 'live' });
  await page.locator('[data-material-id="md"]').waitFor();
  assert.equal(await noteCount(), 1);
  await page.locator('[data-attached-file="linkedFail"]').click();
  await page.getByText(/Missing docs\/broken\.md/).waitFor();
  assert.equal(await noteCount(), 0, 'async-failed secondary linked Markdown must not repeat primary authored note');

  // 6. CanvasPreview mirrors suppression and offline fallback.
  await mount({ surface: 'preview', modelKey: 'card', focus: { kind: 'node', id: 'pkg-md' }, bindingKey: 'live' });
  await page.locator('.lm-canvas-preview').waitFor();
  assert.equal(await previewNoteToggleCount(), 0, 'CanvasPreview suppresses duplicate Note for packaged md');

  await mount({ surface: 'preview', modelKey: 'card', focus: { kind: 'node', id: 'live-linked' }, bindingKey: 'offline' });
  await page.locator('.lm-preview-note-toggle').waitFor();
  assert.equal(await previewNoteToggleCount(), 1, 'CanvasPreview restores Note for offline linked md');

  await mount({ surface: 'preview', modelKey: 'card', focus: { kind: 'node', id: 'live-linked' }, bindingKey: 'live' });
  await page.locator('.lm-canvas-preview').waitFor();
  assert.equal(await previewNoteToggleCount(), 0, 'CanvasPreview suppresses Note for live linked md');

  await mount({ surface: 'preview', modelKey: 'card', focus: { kind: 'node', id: 'distinct' }, bindingKey: 'live' });
  await page.locator('.lm-preview-note-toggle').waitFor();
  assert.equal(await previewNoteToggleCount(), 1, 'CanvasPreview keeps distinct Note');
});
