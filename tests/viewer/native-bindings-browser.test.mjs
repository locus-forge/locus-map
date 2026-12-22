import assert from 'node:assert/strict';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { assertNativeBindings } from '@locus-forge/locus-draw';
import { resolveBrowserExecutable } from '../../src/authoring/browserExecutable.mjs';
import { buildDiagram } from '../../src/authoring/buildDiagram.mjs';
import { loadChainBundle, saveChainBundle } from '../../src/bundle/chain.js';

const drawRequire = createRequire(import.meta.resolve('@locus-forge/locus-draw/package.json'));
const lookup = (elements, id) => elements.find(el => el.id === id);
const arrows = elements => elements.filter(el => el.type === 'arrow');
const ends = ['startBinding', 'endBinding'];

function inspect(elements, originals, legacy, portable = false) {
  if (portable && !legacy) assertNativeBindings(elements);
  for (const original of arrows(originals)) {
    const arrow = lookup(elements, original.id);
    assert.ok(arrow.points.length >= 2 && arrow.points.flat().every(Number.isFinite));
    const text = lookup(elements, original.boundElements.find(ref => ref.type === 'text').id);
    assert.equal(text.containerId, arrow.id);
    assert.equal(text.originalText, lookup(originals, text.id).originalText);
    assert.deepEqual(arrow.boundElements, [{ id: text.id, type: 'text' }]);
    for (const field of ends) {
      const target = lookup(elements, original[field].elementId);
      assert.equal(arrow[field].elementId, target.id);
      assert.equal(target.boundElements.filter(ref => ref.type === 'arrow' && ref.id === arrow.id).length, 1);
      const [x, y] = field === 'startBinding' ? arrow.points[0] : arrow.points.at(-1);
      const dx = arrow.x + x - target.x, dy = arrow.y + y - target.y;
      if (!legacy) {
        const [rx, ry] = original[field].fixedPoint;
        assert.ok(Math.abs(dx - rx * target.width) < 0.1 && Math.abs(dy - ry * target.height) < 0.1,
          'both tips stay at their original local ports, including the stationary card');
      } else {
        assert.ok(dx >= -5 && dy >= -5 && dx <= target.width + 5 && dy <= target.height + 5);
      }
      if (portable) assert.deepEqual(arrow[field], original[field], 'dragging a card preserves both fixed ports');
    }
  }
}

async function waitForAnimationFrames(page, count = 2) {
  await page.evaluate(n => new Promise(resolve => {
    let remaining = n;
    const step = () => {
      remaining -= 1;
      if (remaining <= 0) resolve();
      else requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }), count);
}

async function mountAndWaitReady(page, bundleText, path) {
  const previousReady = await page.evaluate(() => window.nativeBindingsFixture.readyCount());
  await page.evaluate(([text, filePath]) => window.nativeBindingsFixture.mount(text, filePath), [bundleText, path]);
  await page.waitForFunction(
    prev => window.nativeBindingsFixture.readyCount() > prev && window.nativeBindingsFixture.isReady(),
    previousReady,
  );
  await waitForAnimationFrames(page, 2);
}

async function dragCard(page, cardId, sceneDx, sceneDy) {
  const start = await page.evaluate(id => window.nativeBindingsFixture.viewportPoint(id, 0.5, 0.25), cardId);
  assert.ok(start, `could not compute viewport point for ${cardId}`);
  assert.match(start.at ?? '', /interactive/, `drag start should hit interactive canvas: ${JSON.stringify(start)}`);
  const endX = start.x + sceneDx * start.zoom;
  const endY = start.y + sceneDy * start.zoom;
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(endX, endY, { steps: 12 });
  await page.mouse.up();
  await waitForAnimationFrames(page, 3);
}

test('official viewer preserves native Draw 0.9.7 bindings and legacy focus/gap bindings across real Edit drag, Save, Download, and reopen', {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' && 'Set LOCUS_MAP_BROWSER_TESTS=1.',
  timeout: 120000,
}, async t => {
  const temporary = await realpath(await mkdtemp(join(tmpdir(), 'map-native-bindings-')));
  let server;
  let browser;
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
  const port = server.httpServer.address().port;

  browser = await drawRequire('playwright-core').chromium.launch({
    executablePath: (await resolveBrowserExecutable()).path,
    args: ['--disable-gpu', '--use-mock-keychain'],
  });

  const page = await browser.newPage({ viewport: { width: 1280, height: 820 } });
  page.setDefaultTimeout(15000);
  const pageErrors = [];
  page.on('pageerror', error => {
    pageErrors.push(error.stack || error.message);
    t.diagnostic(error.stack || error.message);
  });

  await page.goto(`http://127.0.0.1:${port}/tests/viewer/native-bindings-browser.html`);
  await page.waitForFunction(() => Boolean(window.nativeBindingsFixture));

  // Exercise the same routed scene through the official build, native editing
  // and both delivery paths. A legacy copy differs only in endpoint metadata.
  const sourcePath = fileURLToPath(new URL('../fixtures/authoring/native-arrow-workflow.mjs', import.meta.url));
  const built = await buildDiagram({ sourcePath, outputDir: join(temporary, 'build') });
  const modern = await readFile(built.bundlePath, 'utf8');
  const { model, chain, scenes } = structuredClone(await loadChainBundle(modern));
  assertNativeBindings(scenes.orders.elements);
  assert.equal(arrows(scenes.orders.elements).length, 2);
  for (const arrow of arrows(scenes.orders.elements)) {
    for (const field of ends) arrow[field] = { elementId: arrow[field].elementId, focus: 0, gap: 3 };
  }
  const old = await saveChainBundle({ model, chain, scenes });

  for (const [name, text] of [['Draw fixed points', modern], ['legacy focus/gap', old]]) {
    await t.test(name, async () => {
      const legacy = text === old;
      const originals = JSON.parse(text).scenes.orders.elements;
      const id = originals.find(el => el.type === 'rectangle' && el.customData?.locusMap?.semanticId === 'service').id;
      const read = async () => {
        assert.deepEqual(await page.evaluate(() => window.nativeBindingsFixture.alerts()), []);
        const elements = await page.evaluate(() => window.nativeBindingsFixture.sceneElements());
        inspect(elements, originals, legacy);
        return lookup(elements, id);
      };
      const drag = async dx => {
        const before = await read();
        await page.locator('.lm-mode button', { hasText: 'Edit' }).click();
        await page.waitForFunction(() => document.querySelector('.lm-viewer')?.dataset.mode === 'edit');
        await dragCard(page, id, dx, -dx);
        const after = await read();
        assert.ok(Math.abs(after.x - before.x - dx) < 2 && Math.abs(after.y - before.y + dx) < 2);
        return after;
      };
      await mountAndWaitReady(page, text, 'orders/orders.locus-map.json');
      const moved = await drag(45);
      await page.waitForFunction(() => Boolean(document.querySelector('.lm-save-status[data-dirty]')));
      await page.locator('button[aria-label="Save chain file"]').click();
      await page.waitForFunction(() => !document.querySelector('.lm-save-status[data-dirty]'));
      const saved = await page.evaluate(() => window.nativeBindingsFixture.savedText());
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.locator('button[aria-label="Download a copy"]').click(),
      ]);
      const bytes = await readFile(await download.path());
      for (const result of [saved, bytes]) {
        const bundle = await loadChainBundle(result);
        inspect(bundle.scenes.orders.elements, originals, legacy, true);
      }
      const ready = await page.evaluate(() => window.nativeBindingsFixture.readyCount());
      await page.locator('input.lm-chain-file-input').setInputFiles({
        name: 'orders-copy.locus-map.json', mimeType: 'application/json', buffer: bytes,
      });
      await page.waitForFunction(prev => window.nativeBindingsFixture.readyCount() > prev && window.nativeBindingsFixture.isReady(), ready);
      const reopened = await read();
      assert.equal(reopened.x, moved.x);
      assert.equal(reopened.y, moved.y);
      await drag(-30);
    });
  }
  assert.deepEqual(pageErrors, []);
});
