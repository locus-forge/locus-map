import assert from 'node:assert/strict';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { resolveBrowserExecutable } from '../../src/authoring/browserExecutable.mjs';

const require = createRequire(import.meta.url);
const drawRequire = createRequire(require.resolve('@locus-forge/locus-draw/package.json'));

test('viewer downloads aligned edit evidence from native sketches and semantic drift', {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' && 'Set LOCUS_MAP_BROWSER_TESTS=1.',
  timeout: 90000,
}, async t => {
  const temporary = await realpath(await mkdtemp(join(tmpdir(), 'map-edit-handoff-')));
  let server, browser;
  t.after(async () => {
    await browser?.close();
    server?.httpServer?.closeAllConnections();
    await server?.close();
    await rm(temporary, { recursive: true, force: true });
  });
  server = await createServer({
    root: fileURLToPath(new URL('../..', import.meta.url)), logLevel: 'error',
    cacheDir: join(temporary, 'vite'), publicDir: join(temporary, 'public'), server: { host: '127.0.0.1', port: 0 },
  });
  await server.listen();
  browser = await drawRequire('playwright-core').chromium.launch({
    executablePath: (await resolveBrowserExecutable()).path, args: ['--disable-gpu', '--use-mock-keychain'],
  });
  const page = await browser.newPage({ viewport: { width: 1400, height: 980 } });
  page.setDefaultTimeout(10000);
  const pageErrors = [];
  page.on('pageerror', error => {
    pageErrors.push(error.message);
    t.diagnostic(error.stack);
  });
  const button = name => page.getByRole('button', { name, exact: true });
  async function downloadPng() {
    const [file] = await Promise.all([page.waitForEvent('download', { timeout: 12000 }), button('Download PNG').click()]);
    assert.match(file.suggestedFilename(), /\.draft\.png$/);
    return (await readFile(await file.path())).toString('base64');
  }
  async function download({ preview = true } = {}) {
    const [file] = await Promise.all([page.waitForEvent('download', { timeout: 12000 }), button('Export edits').click()]);
    assert.match(file.suggestedFilename(), /\.locus-map-edits\.json$/);
    const evidence = JSON.parse(await readFile(await file.path(), 'utf8'));
    assert.equal(evidence.schema, 'locus-map.edits.v1');
    if (preview) {
      assert.equal(evidence.preview.error, undefined);
      assert.match(evidence.preview.before, /^data:image\/png;base64,/);
      assert.match(evidence.preview.after, /^data:image\/png;base64,/);
    }
    for (const scene of [evidence.before, evidence.after]) {
      assert.equal(scene.type, 'excalidraw');
      for (const field of ['selectedElementIds', 'scrollX', 'zoom', 'editingTextElement']) assert.ok(!(field in scene.appState));
    }
    return evidence;
  }

  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/tests/viewer/edit-handoff-browser.html`);
  await page.waitForFunction(() => window.handoffFixture);
  await page.evaluate(() => window.handoffFixture.sketch());
  assert.equal(await button('Copy PNG').count(), 0);
  assert.equal(await button('Export edits').count(), 0);
  await button('Edit').click();
  await page.evaluate(() => window.handoffFixture.removePhoto());
  const { x, y } = await page.evaluate(() => window.handoffFixture.point('sketch'));
  await page.mouse.dblclick(x, y);
  await page.locator('.excalidraw-wysiwyg').fill('Exact text at export');

  // Copy PNG while the text edit is active: flushes the draft, invokes clipboard.write
  // synchronously inside the click, disables actions while pending, and matches Download PNG.
  await page.evaluate(() => window.handoffFixture.stubClipboard('hold'));
  await button('Copy PNG').click();
  await page.evaluate(() => window.handoffFixture.waitClipboardWriteStart());
  await button('Copying PNG…').waitFor();
  assert.equal(await button('Copying PNG…').isDisabled(), true);
  assert.equal(await button('Download PNG').isDisabled(), true);
  assert.equal(await button('Export edits').isDisabled(), true);
  await button('Copying PNG…').evaluate(el => el.click());
  assert.equal((await page.evaluate(() => window.handoffFixture.clipboardWrites())).length, 1);
  await page.evaluate(() => window.handoffFixture.releaseClipboardWrite());
  await page.getByText('Draft PNG copied. Paste it into your prompt.', { exact: true }).waitFor();
  assert.equal(await button('Copy PNG').isDisabled(), false);
  assert.equal(await button('Download PNG').isDisabled(), false);
  const [sketchCopy] = await page.evaluate(() => window.handoffFixture.clipboardWrites());
  assert.equal(sketchCopy.syncInClick, true);
  assert.equal(sketchCopy.userActive, true);
  assert.equal(sketchCopy.itemCount, 1);
  assert.equal(sketchCopy.isClipboardItem, true);
  assert.deepEqual(sketchCopy.types, ['image/png']);
  assert.equal(sketchCopy.blobType, 'image/png');
  assert.equal(sketchCopy.error, null);
  const sketchDownloadPng = await downloadPng();
  assert.equal(sketchCopy.base64, sketchDownloadPng);

  const native = await download();
  assert.deepEqual(native.target, { kind: 'sketch', document: 'folder/sketch.excalidraw', projectId: 'workspace',
    mapId: 'folder/sketch.excalidraw', viewId: 'sketch', title: 'sketch', openedRevision: 'opened-sketch', knownRevision: 'opened-sketch' });
  assert.equal(native.before.elements.find(element => element.id === 'label').text, 'Opened sketch text');
  assert.equal(native.after.elements.find(element => element.id === 'label').text, 'Exact text at export');
  assert.deepEqual(native.changes.map(({ id, action }) => [id, action]), [['label', 'change'], ['photo', 'remove']]);
  assert.deepEqual(native.groups, [{ id: 'paired', changedElementIds: ['label', 'photo'] }]);
  assert.match(native.before.files['fixture-image'].dataURL, /^data:image\/png;base64,/);
  assert.deepEqual(native.after.files, {});
  assert.ok(native.after.elements.some(element => element.id === 'distant'));
  assert.equal(native.preview.area, 'changed-area');
  assert.equal(native.preview.scale, 1);
  const { bounds, pixelWidth, pixelHeight } = native.preview;
  const pixels = [[105 - bounds.x, 115 - bounds.y], [30 - bounds.x, 110 - bounds.y]];
  for (const [side, color] of [['before', [255, 0, 0, 255]], ['after', [255, 255, 255, 255]]]) {
    const sampled = await page.evaluate(([png, points]) => window.handoffFixture.samples(png, points), [native.preview[side], pixels]);
    assert.deepEqual(sampled, { width: pixelWidth, height: pixelHeight, colors: [color, [0, 0, 255, 255]] });
  }
  await page.evaluate(() => window.handoffFixture.changeCamera());
  const afterCamera = await download();
  assert.deepEqual(afterCamera.preview, native.preview);
  assert.deepEqual(afterCamera.changes, native.changes);

  // Fresh draft edit is reflected in a subsequent Copy PNG without stale bytes.
  const freshPoint = await page.evaluate(() => window.handoffFixture.point('sketch'));
  await page.mouse.dblclick(freshPoint.x, freshPoint.y);
  if (!await page.locator('.excalidraw-wysiwyg').count()) await page.mouse.dblclick(freshPoint.x, freshPoint.y);
  await page.locator('.excalidraw-wysiwyg').fill('Fresh draft text for copy');
  await page.evaluate(() => window.handoffFixture.stubClipboard('resolve'));
  await button('Copy PNG').click();
  await page.getByText('Draft PNG copied. Paste it into your prompt.', { exact: true }).waitFor();
  const [freshSketchCopy] = await page.evaluate(() => window.handoffFixture.clipboardWrites());
  assert.equal(freshSketchCopy.syncInClick, true);
  assert.equal(freshSketchCopy.blobType, 'image/png');
  assert.notEqual(freshSketchCopy.base64, sketchCopy.base64);
  assert.equal(freshSketchCopy.base64, await downloadPng());

  // Unfinished edit aborts clipboard copy cleanly without unhandled rejections.
  await page.evaluate(() => {
    window.handoffFixture.stubClipboard('resolve');
    window.handoffFixture.setResizing(true);
  });
  await button('Copy PNG').click();
  await page.getByText('Finish the current edit before copying.', { exact: true }).waitFor();
  const [unfinishedCopy] = await page.evaluate(() => window.handoffFixture.clipboardWrites());
  assert.equal(unfinishedCopy.blobType, null);
  await page.evaluate(() => window.handoffFixture.setResizing(false));

  await page.evaluate(() => window.handoffFixture.semantic());
  await button('Edit').click();
  await page.locator('.lm-edit-prompt summary').click();
  await button('Copy prompt').waitFor();
  // Opening the prompt shrinks the stage. Measure after ResizeObserver has reframed the map.
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const label = await page.evaluate(() => window.handoffFixture.point('semantic'));
  assert.match(label.at ?? '', /interactive/, JSON.stringify(label));
  await page.mouse.dblclick(label.x, label.y);
  // The first double click enters the existing native group.
  if (!await page.locator('.excalidraw-wysiwyg').count()) await page.mouse.dblclick(label.x, label.y);
  await page.locator('.excalidraw-wysiwyg').fill('Unsupported semantic rename');
  const semantic = await download();
  assert.equal(semantic.target.kind, 'semantic-view');
  assert.equal(semantic.target.openedRevision, 'opened-map');
  assert.equal(semantic.target.knownRevision, 'known-map');
  assert.ok(semantic.after.elements.some(element => element.originalText === 'Unsupported semantic rename'), JSON.stringify(semantic.changes));
  assert.ok(semantic.diagnostics.some(({ code }) => code === 'NODE_LABEL_CHANGED'), JSON.stringify(semantic.diagnostics));
  assert.notEqual(semantic.preview.before, semantic.preview.after);
  await page.getByRole('textbox', { name: 'Prompt for the authoring agent' }).waitFor();
  assert.match(await page.getByRole('textbox', { name: 'Prompt for the authoring agent' }).inputValue(), /Unsupported semantic rename/);

  // Semantic view: Copy PNG succeeds and matches Download PNG, then failure modes fall back to Download PNG.
  await page.evaluate(() => window.handoffFixture.stubClipboard('resolve'));
  await button('Copy PNG').click();
  await page.getByText('Draft PNG copied. Paste it into your prompt.', { exact: true }).waitFor();
  const [semanticCopy] = await page.evaluate(() => window.handoffFixture.clipboardWrites());
  assert.equal(semanticCopy.syncInClick, true);
  assert.equal(semanticCopy.isClipboardItem, true);
  assert.equal(semanticCopy.blobType, 'image/png');
  const semanticDownloadPng = await downloadPng();
  assert.equal(semanticCopy.base64, semanticDownloadPng);

  await page.evaluate(() => window.handoffFixture.stubClipboard('deny'));
  await button('Copy PNG').click();
  await page.getByText('Clipboard access was denied. Use Download PNG instead.', { exact: true }).waitFor();
  assert.equal(await downloadPng(), semanticDownloadPng);

  await page.evaluate(() => window.handoffFixture.stubClipboard('missing'));
  await button('Copy PNG').click();
  await page.getByText('Image clipboard is unavailable here. Use Download PNG instead.', { exact: true }).waitFor();
  assert.equal(await downloadPng(), semanticDownloadPng);

  await page.evaluate(() => {
    window.handoffFixture.stubClipboard('resolve');
    const decode = Image.prototype.decode;
    Image.prototype.decode = function () {
      if (!this.src.startsWith('blob:')) return decode.call(this);
      Image.prototype.decode = decode;
      return Promise.reject(new Error('Test renderer decode failure.'));
    };
  });
  await button('Copy PNG').click();
  await page.getByText('Could not render the draft PNG. Test renderer decode failure. Use Download PNG instead.', { exact: true }).waitFor();
  const [renderFailedCopy] = await page.evaluate(() => window.handoffFixture.clipboardWrites());
  assert.equal(renderFailedCopy.blobType, null);
  assert.equal(await downloadPng(), semanticDownloadPng);
  await page.evaluate(() => window.handoffFixture.restoreClipboard());

  await page.evaluate(() => {
    const decode = Image.prototype.decode;
    Image.prototype.decode = function () {
      if (!this.src.startsWith('blob:')) return decode.call(this);
      Image.prototype.decode = decode;
      return Promise.reject(new Error('Test renderer decode failure.'));
    };
  });
  const fallback = await download({ preview: false });
  assert.deepEqual(fallback.preview, { error: 'Test renderer decode failure.' });
  assert.deepEqual(fallback.changes, semantic.changes);
  await page.getByText('Edits exported. PNG previews could not be rendered.', { exact: true }).waitFor();

  const cases = await page.evaluate(() => window.handoffFixture.edgeCases());
  assert.equal(cases.deleted.error, undefined);
  assert.equal(cases.deleted.area, 'changed-area');
  assert.equal(cases.deleted.size, 1600);
  assert.ok(cases.deleted.scale < 1);
  assert.deepEqual(cases.deleted.before, [255, 0, 0, 255]);
  assert.deepEqual(cases.deleted.after, [255, 255, 255, 255]);
  assert.deepEqual(cases.nearby, { scale: 1, before: [255, 0, 0, 255], after: [0, 0, 255, 255] });
  assert.deepEqual(cases.renamed, { changedPixels: true, before: [0, 0, 255, 255], after: [0, 0, 255, 255] });
  assert.match(cases.missing.error, /no portable image data/);
  assert.deepEqual(cases.empty, { area: 'whole-scene', width: 64, error: undefined });
  assert.deepEqual(pageErrors, []);
  assert.deepEqual(await page.evaluate(() => window.handoffFixture.unhandledRejections()), []);
});
