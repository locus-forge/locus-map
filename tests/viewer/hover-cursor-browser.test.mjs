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

test('view mode shows pointer cursor on clickable cards and edges, grab on background/areas/drag/space, and restores cleanly', {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' && 'Set LOCUS_MAP_BROWSER_TESTS=1.',
  timeout: 90000,
}, async t => {
  const temporary = await realpath(await mkdtemp(join(tmpdir(), 'map-hover-cursor-')));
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
  const page = await browser.newPage({ viewport: { width: 1280, height: 820 } });
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => t.diagnostic(error.stack));

  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/tests/viewer/hover-cursor-browser.html`);
  await page.waitForFunction(() => window.hoverFixture);
  await page.evaluate(() => window.hoverFixture.mount());
  await page.waitForTimeout(150);

  const pts = await page.evaluate(() => window.hoverFixture.points());
  assert.ok(pts.card && pts.area && pts.edge && pts.background, `missing test points: ${JSON.stringify(pts)}`);

  const readState = () => page.evaluate(() => window.hoverFixture.state());

  // 1. Hover clickable card
  await page.mouse.move(pts.card.x, pts.card.y);
  const onCard = await readState();
  assert.equal(onCard.clickable, 'true');
  assert.equal(onCard.cursor, 'pointer');

  // 2. Hover empty canvas background
  await page.mouse.move(pts.background.x, pts.background.y);
  const onBg = await readState();
  assert.equal(onBg.clickable, null);
  assert.equal(onBg.cursor, 'grab');

  // 3. Hover layout.areas empty interior
  await page.mouse.move(pts.area.x, pts.area.y);
  const onArea = await readState();
  assert.equal(onArea.clickable, null);
  assert.equal(onArea.cursor, 'grab');

  // 4. Hover clickable edge/arrow
  await page.mouse.move(pts.edge.x, pts.edge.y);
  const onEdge = await readState();
  assert.equal(onEdge.clickable, 'true');
  assert.equal(onEdge.cursor, 'pointer');

  // 5. Press and drag pan starting on a clickable card
  await page.mouse.move(pts.card.x, pts.card.y);
  assert.equal((await readState()).cursor, 'pointer');
  await page.mouse.down();
  const onPress = await readState();
  assert.equal(onPress.clickable, null);
  assert.equal(onPress.cursor, 'grabbing');
  await page.mouse.move(pts.card.x + 40, pts.card.y);
  const duringDrag = await readState();
  assert.equal(duringDrag.clickable, null);
  assert.equal(duringDrag.cursor, 'grabbing');
  await page.mouse.up();
  await page.waitForTimeout(80);
  const afterDrag = await readState();
  assert.equal(afterDrag.inspectorOpen, false);
  assert.equal(afterDrag.clickable, 'true');
  assert.equal(afterDrag.cursor, 'pointer');

  // Recompute points after panning
  const shifted = await page.evaluate(() => window.hoverFixture.points());

  // 6. Hold Space while hovering a card
  await page.mouse.move(shifted.card.x, shifted.card.y);
  assert.equal((await readState()).cursor, 'pointer');
  await page.keyboard.down('Space');
  const duringSpace = await readState();
  assert.equal(duringSpace.clickable, null);
  assert.equal(duringSpace.cursor, 'grab');
  await page.keyboard.up('Space');
  await page.mouse.move(shifted.card.x + 1, shifted.card.y);
  const afterSpace = await readState();
  assert.equal(afterSpace.clickable, 'true');
  assert.equal(afterSpace.cursor, 'pointer');

  // 7. Edit mode clears pointer cursor
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.waitForTimeout(80);
  await page.mouse.move(shifted.card.x, shifted.card.y);
  const inEdit = await readState();
  assert.equal(inEdit.mode, 'edit');
  assert.equal(inEdit.clickable, null);
  assert.notEqual(inEdit.cursor, 'pointer');

  // 8. Switch back to View, click card -> Inspector opens and no transient cursor state leaked
  await page.getByRole('button', { name: 'View', exact: true }).click();
  await page.waitForTimeout(80);
  await page.mouse.move(shifted.card.x, shifted.card.y);
  assert.equal((await readState()).cursor, 'pointer');
  await page.mouse.click(shifted.card.x, shifted.card.y);
  await page.waitForFunction(() => Boolean(document.querySelector('.lm-inspector')));
  const afterClick = await readState();
  assert.equal(afterClick.inspectorOpen, true);
  assert.equal(afterClick.emittedHasTransient, false);

  // 9. Moving mouse off stage clears data-clickable
  await page.mouse.move(shifted.outside.x, shifted.outside.y);
  const offStage = await readState();
  assert.equal(offStage.clickable, null);
});
