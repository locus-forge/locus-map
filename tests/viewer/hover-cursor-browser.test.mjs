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

const options = {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' && 'Set LOCUS_MAP_BROWSER_TESTS=1.',
  timeout: 90000,
};

async function openViewer(t) {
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
  const page = await browser.newPage({
    viewport: { width: 1280, height: 820 },
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(() => assert.deepEqual(errors, []));

  await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/tests/viewer/hover-cursor-browser.html`);
  await page.waitForFunction(() => window.hoverFixture);
  await page.evaluate(() => window.hoverFixture.mount());
  await page.waitForTimeout(150);
  return page;
}

test('view mode shows pointer cursor on clickable cards and edges, grab on background/areas/drag/space, and restores cleanly', options, async t => {
  const page = await openViewer(t);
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

test('a pause over letters in View selects a word or an exact range without inspecting or panning', options, async t => {
  const page = await openViewer(t);
  const read = () => page.evaluate(() => window.hoverFixture.state());
  const point = column => page.evaluate(col => window.hoverFixture.labelPoint('Intake API', col), column);
  const start = await point(1.2), end = await point(5.8);
  const { camera } = await read();
  const scene = await page.evaluate(() => window.hoverFixture.scene());
  await page.mouse.move(start.x, start.y);
  assert.equal((await read()).cursor, 'pointer');
  await page.waitForTimeout(375);
  assert.equal((await read()).cursor, 'text');
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 8 });
  await page.mouse.up();
  const selected = await read();
  assert.equal(selected.selection, 'ntake');
  assert.equal(selected.inspectorOpen, false);
  assert.deepEqual(selected.camera, camera);
  await page.keyboard.press('ControlOrMeta+c');
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'ntake');
  assert.deepEqual(await page.evaluate(async () => (await navigator.clipboard.read())[0].types), ['text/plain']);
  await page.mouse.click(start.x, start.y);
  assert.equal((await read()).selection, 'Intake');
  assert.equal((await read()).inspectorOpen, false);
  await page.keyboard.press('Escape');
  assert.equal((await read()).selection, '');
  const body = await page.evaluate(() => window.hoverFixture.labelPoint('Intake API in this illustrative\ndiagram.', 5.9));
  await page.mouse.move(start.x + 1, start.y);
  await page.mouse.move(start.x, start.y);
  await page.waitForFunction(() => window.hoverFixture.state().cursor === 'text');
  await page.mouse.down();
  await page.mouse.move(body.x, body.y, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.press('ControlOrMeta+c');
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'ntake API\n\n[Component]\n\nIntake');
  assert.deepEqual((await read()).camera, camera);
  assert.equal((await read()).inspectorOpen, false);
  assert.deepEqual(await page.evaluate(() => window.hoverFixture.scene()), scene);

  // A space inside the label and the empty part of its card remain clickable.
  const gap = await point(6.5);
  const { card } = await page.evaluate(() => window.hoverFixture.points());
  for (const pt of [gap, card]) {
    await page.mouse.move(pt.x, pt.y);
    await page.waitForTimeout(375);
    assert.equal((await read()).cursor, 'pointer');
  }
  await page.mouse.click(card.x, card.y);
  await page.locator('.lm-inspector').waitFor();

  // Picking another label must leave the reader open, even when Escape
  // clears the range. Escape a second time to dismiss the Inspector.
  const other = await page.evaluate(() => window.hoverFixture.labelPoint('Message store', 1.2));
  await page.mouse.move(other.x, other.y);
  await page.waitForTimeout(375);
  await page.mouse.click(other.x, other.y);
  assert.equal((await read()).selection, 'Message');
  await page.keyboard.press('Escape');
  assert.equal((await read()).selection, '');
  assert.equal((await read()).inspectorOpen, true);
  await page.keyboard.press('Escape');
  await page.locator('.lm-inspector').waitFor({ state: 'detached' });
});

test('a press before 300 ms stays a regular card click through release', options, async t => {
  const page = await openViewer(t);
  const point = await page.evaluate(() => window.hoverFixture.labelPoint('Intake API', 2.5));
  await page.clock.install();
  await page.clock.pauseAt(new Date(Date.now() + 1000));
  await page.mouse.move(point.x, point.y);
  await page.clock.runFor(300);
  assert.equal(await page.evaluate(() => window.hoverFixture.state().cursor), 'text');
  const { background } = await page.evaluate(() => window.hoverFixture.points());
  await page.mouse.move(background.x, background.y);
  await page.mouse.move(point.x, point.y);
  await page.clock.runFor(299);
  assert.equal(await page.evaluate(() => window.hoverFixture.state().cursor), 'pointer');
  await page.mouse.down();
  await page.clock.runFor(400);
  await page.mouse.up();
  await page.clock.resume();
  await page.locator('.lm-inspector').waitFor();
  assert.equal(await page.evaluate(() => window.getSelection().toString()), '');
});

test('unlinked and rotated drawing labels support backward multiline selection on both drawing hosts', options, async t => {
  const page = await openViewer(t);
  for (const surface of ['sketch', 'embedded']) {
    await page.evaluate(type => window.hoverFixture.mountDrawing(type), surface);
    await page.waitForTimeout(150);
    const [start, end] = await page.evaluate(() => [
      window.hoverFixture.labelPoint('North coast\nCafe\u0301 trail', 3.8, 1),
      window.hoverFixture.labelPoint('North coast\nCafe\u0301 trail', 6.1, 0),
    ]);
    await page.mouse.move(start.x, start.y);
    await page.waitForTimeout(375);
    assert.equal(await page.evaluate(() => window.hoverFixture.state().cursor), 'text', surface);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 5 });
    await page.mouse.up();
    assert.equal(await page.evaluate(() => window.getSelection().toString()), 'coast\nCafe\u0301', surface);
    await page.keyboard.press('ControlOrMeta+c');
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'coast\nCafe\u0301', surface);
  }
  await page.evaluate(() => window.hoverFixture.coverRightHalf());
  await page.waitForFunction(() => window.hoverFixture.state().selection === '');
  const [visible, covered] = await page.evaluate(() => [
    window.hoverFixture.labelPoint('North coast\nCafe\u0301 trail', 1.5),
    window.hoverFixture.labelPoint('North coast\nCafe\u0301 trail', 9.5),
  ]);
  await page.mouse.move(visible.x, visible.y);
  await page.waitForFunction(() => window.hoverFixture.state().cursor === 'text');
  await page.mouse.move(covered.x, covered.y);
  assert.equal(await page.evaluate(() => window.hoverFixture.state().cursor), 'grab');
  await page.waitForTimeout(375);
  assert.equal(await page.evaluate(() => window.hoverFixture.state().cursor), 'grab');
});

test('a text gesture leaves navigation, wheel zoom and native editing available', options, async t => {
  const page = await openViewer(t);
  const read = () => page.evaluate(() => window.hoverFixture.state());
  const point = text => page.evaluate(value => window.hoverFixture.labelPoint(value, 2.2), text);
  const initial = await read();
  const start = await point('Intake API');
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 60, start.y, { steps: 5 });
  await page.mouse.up();
  const panned = await read();
  assert.notDeepEqual(panned.camera, initial.camera);
  assert.equal(panned.inspectorOpen, false);
  assert.equal(panned.selection, '');

  const label = await point('sends message');
  await page.mouse.move(label.x, label.y);
  await page.waitForTimeout(385);
  assert.equal((await read()).cursor, 'text');
  await page.mouse.click(label.x, label.y);
  assert.equal((await read()).selection, 'sends');
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -90);
  await page.keyboard.up('Control');
  await page.waitForFunction(zoom => window.hoverFixture.state().camera[2] > zoom, panned.camera[2]);
  assert.equal((await read()).selection, '');
  const zoomed = await read();
  const afterZoom = await point('sends message');
  await page.mouse.move(afterZoom.x, afterZoom.y);
  await page.waitForTimeout(385);
  assert.equal((await read()).cursor, 'text');
  await page.keyboard.down('Space');
  assert.notEqual((await read()).cursor, 'text');
  await page.mouse.down();
  await page.mouse.move(afterZoom.x - 40, afterZoom.y, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up('Space');
  assert.notEqual((await read()).camera[0], zoomed.camera[0]);
  assert.equal((await read()).inspectorOpen, false);
  assert.equal((await read()).selection, '');

  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.waitForFunction(() => window.hoverFixture.state().mode === 'edit');
  const edit = await point('Intake API');
  await page.mouse.move(edit.x, edit.y);
  await page.waitForTimeout(375);
  assert.notEqual((await read()).cursor, 'text');
  await page.mouse.click(edit.x, edit.y);
  assert.ok(await page.evaluate(() => window.hoverFixture.nativeSelection().length));
  assert.equal((await read()).selection, '');
  assert.equal((await read()).inspectorOpen, false);
});

test('text in a floating preview can be copied without closing the preview', options, async t => {
  const page = await openViewer(t);
  await page.evaluate(() => window.hoverFixture.mountDrawing('preview'));
  const canvas = page.locator('.lm-canvas-preview-stage[aria-busy="false"] canvas.interactive');
  await canvas.waitFor();
  const { x, y, width, height } = await canvas.boundingBox();
  await page.mouse.move(x + width / 2, y + height / 2 + 24);
  await page.waitForTimeout(400);
  assert.equal(await canvas.evaluate(node => getComputedStyle(node).cursor), 'text');
  await page.mouse.down();
  await page.mouse.up();
  assert.equal(await page.evaluate(() => window.getSelection().toString()), 'Orders');
  await page.keyboard.press('ControlOrMeta+c');
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'Orders');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => window.getSelection().toString()), '');
  assert.equal(await canvas.isVisible(), true);
  await page.getByRole('button', { name: 'Close diagram', exact: true }).click();
  await canvas.waitFor({ state: 'detached' });
});

test('one drag selects separate paragraphs in reading order with partial ends and a blank line between blocks', options, async t => {
  const page = await openViewer(t);
  await page.evaluate(() => window.hoverFixture.paragraphs());
  await page.waitForTimeout(150);
  const [first, middle, last] = await page.evaluate(() => [
    window.hoverFixture.labelPoint('North coast', 6.1),
    window.hoverFixture.labelPoint('Between rows\nSecond line', 6.9),
    window.hoverFixture.labelPoint('South coast', 4.9),
  ]);
  const state = () => page.evaluate(() => window.hoverFixture.state());
  const clipboard = async () => {
    await page.keyboard.press('ControlOrMeta+c');
    return page.evaluate(() => navigator.clipboard.readText());
  };
  const { camera } = await state();
  const expected = 'coast\n\nBetween rows\nSecond line\n\nSouth';
  for (const [start, end] of [[first, last], [last, first]]) {
    await page.mouse.move(start.x, start.y);
    await page.waitForFunction(() => window.hoverFixture.state().cursor === 'text');
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 7 });
    await page.mouse.up();
    assert.equal(await clipboard(), expected);
    const current = await state();
    assert.equal(current.selection, expected);
    assert.deepEqual(current.camera, camera);
    assert.equal(current.inspectorOpen, false);
    await page.keyboard.press('Escape');
    assert.equal((await state()).selection, '');
  }

  // Shrinking back across the gap must remove the last paragraph.
  await page.mouse.move(first.x, first.y);
  await page.waitForFunction(() => window.hoverFixture.state().cursor === 'text');
  await page.mouse.down();
  await page.mouse.move(last.x, last.y);
  await page.mouse.move(middle.x, middle.y);
  assert.equal((await state()).selection, 'coast\n\nBetween');
  await page.mouse.move(middle.x, (middle.y + first.y) / 2);
  assert.equal((await state()).selection, 'coast');
  await page.mouse.move(middle.x, middle.y);
  await page.mouse.up();
  assert.equal(await clipboard(), 'coast\n\nBetween');

  // A drag ending in the indent just before the next paragraph should
  // not leave a trailing separator in the copied text.
  await page.mouse.move(first.x, first.y);
  await page.waitForFunction(() => window.hoverFixture.state().cursor === 'text');
  await page.mouse.down();
  const indent = await page.evaluate(() => window.hoverFixture.labelPoint('Between rows\nSecond line', 0));
  await page.mouse.move(indent.x - 5, middle.y);
  await page.mouse.up();
  assert.equal(await clipboard(), 'coast');
});
