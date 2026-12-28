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

async function settleFrames(page) {
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)))));
}

test('Inspector reaches the viewer bottom and drag controls show focus only for keyboard input', {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' && 'Set LOCUS_MAP_BROWSER_TESTS=1.',
  timeout: 120000,
}, async t => {
  const temporary = await realpath(await mkdtemp(join(tmpdir(), 'map-inspector-edge-')));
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
  const port = server.httpServer.address().port;
  browser = await drawRequire('playwright-core').chromium.launch({
    executablePath: (await resolveBrowserExecutable()).path,
    args: ['--disable-gpu', '--use-mock-keychain'],
  });

  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(15000);
  const pageErrors = [];
  page.on('pageerror', error => {
    pageErrors.push(error.stack || error.message);
    t.diagnostic(error.stack || error.message);
  });

  await page.goto(`http://127.0.0.1:${port}/tests/viewer/provenance-browser.html`);
  await page.waitForFunction(() => window.provenanceFixture);
  await page.evaluate(() => window.provenanceFixture.init());
  await page.evaluate(() => window.provenanceFixture.mount('map-a/map-a.locus-map.json'));
  await page.waitForFunction(() => window.provenanceFixture.isReady());
  await page.waitForFunction(() => window.provenanceFixture.isReady() && Boolean(window.provenanceFixture.cardCenter('db')));
  await settleFrames(page);

  const stage = page.locator('.lm-project-active .lm-viewer-stage').first();
  const stageBefore = await stage.boundingBox();
  const cardPoint = await page.evaluate(() => window.provenanceFixture.cardCenter('db'));
  assert.ok(cardPoint, 'expected db card viewport coordinates');

  // 1. Realistic pointer selection on canvas opens Inspector cleanly above footer without blue header outline.
  await page.mouse.click(cardPoint.x, cardPoint.y);
  const card = page.locator('.lm-project-active .lm-inspector');
  await card.waitFor({ state: 'visible' });
  await settleFrames(page);
  assert.equal(await card.getAttribute('data-semantic-id'), 'db');

  const inspectInspector = () => page.evaluate(() => {
    const active = document.querySelector('.lm-project-active');
    const cardEl = active.querySelector('.lm-inspector');
    const topEl = cardEl.querySelector('.lm-inspector-top');
    const resizeEl = active.querySelector('.lm-inspector-resize');
    const headerEl = active.querySelector('.lm-chain-header');
    const viewerEl = active.querySelector('.lm-viewer');
    const stageEl = active.querySelector('.lm-viewer-stage');
    const cardRect = cardEl.getBoundingClientRect();
    const resizeRect = resizeEl.getBoundingClientRect();
    const headerRect = headerEl.getBoundingClientRect();
    const viewerRect = viewerEl.getBoundingClientRect();
    const stageRect = stageEl.getBoundingClientRect();
    const midX = cardRect.left + cardRect.width / 2;
    const hitAt = (x, y) => {
      const hit = document.elementFromPoint(x, y);
      return hit?.dataset?.resizeEdge || hit?.className || hit?.tagName || null;
    };
    const hitInsideStage = (x, y) => Boolean(stageEl.contains(document.elementFromPoint(x, y)));
    const topStyle = getComputedStyle(topEl);
    return {
      card: { left: cardRect.left, top: cardRect.top, right: cardRect.right, bottom: cardRect.bottom, width: cardRect.width, height: cardRect.height },
      resize: { left: resizeRect.left, top: resizeRect.top, right: resizeRect.right, bottom: resizeRect.bottom, height: resizeRect.height },
      headerBottom: headerRect.bottom,
      hasPersistentVersion: Boolean(active.querySelector('.lm-build-provenance, .lm-viewer-version')),
      viewerBottom: viewerRect.bottom,
      stageTop: stageRect.top,
      stageBottom: stageRect.bottom,
      gapToViewerBottom: viewerRect.bottom - cardRect.bottom,
      hitBottomCenter: hitAt(midX, viewerRect.bottom - 1),
      hitBottomCenterInStage: hitInsideStage(midX, viewerRect.bottom - 1),
      hitBottomRight: hitAt(cardRect.right - 2, viewerRect.bottom - 1),
      hitBottomLeft: hitAt(cardRect.left + 2, viewerRect.bottom - 1),
      topOutlineStyle: topStyle.outlineStyle,
      activeClass: document.activeElement?.className || '',
      returnShown: Boolean(active.querySelector('.lm-inspector-return[data-needed]')),
    };
  });

  const initial = await inspectInspector();
  assert.equal(initial.hasPersistentVersion, false, 'versions must stay inside Viewer settings, never in the persistent header or footer');
  assert.ok(initial.headerBottom <= initial.stageTop + 1, 'header must stay above the diagram stage');
  assert.ok(Math.abs(initial.viewerBottom - initial.stageBottom) <= 1, 'stage should reach the viewer bottom directly with no footer');
  assert.ok(initial.card.bottom <= initial.stageBottom + 1, 'normal placement stays inside stage bounds');
  assert.equal(initial.topOutlineStyle, 'none', 'pointer canvas selection must not frame .lm-inspector-top');

  // 2. Pointer drag of .lm-inspector-top leaves no blue frame during or after drag, and keeps header focused.
  const headerBox = await card.locator('.lm-inspector-top').boundingBox();
  await page.mouse.move(headerBox.x + 80, headerBox.y + 14);
  await page.mouse.down();
  await page.mouse.move(headerBox.x + 80, stageBefore.y + 20, { steps: 5 });
  await settleFrames(page);
  const duringMove = await inspectInspector();
  assert.equal(duringMove.topOutlineStyle, 'none', 'header must not show blue frame during pointer drag');
  await page.mouse.up();
  await settleFrames(page);
  const afterMove = await inspectInspector();
  assert.equal(afterMove.topOutlineStyle, 'none', 'header must not show blue frame after pointer drag');
  assert.equal(afterMove.activeClass, 'lm-inspector-top');

  // 3. Drag bottom edge ('s') all the way to actual viewer bottom.
  const midX = afterMove.card.left + afterMove.card.width / 2;
  // Grab the part of the grip outside the card. The pointer stops at the last visible pixel.
  await page.mouse.move(midX, afterMove.card.bottom + 1);
  await page.mouse.down();
  await page.mouse.move(midX, afterMove.viewerBottom - 1, { steps: 6 });
  await settleFrames(page);
  const duringBottomDrag = await inspectInspector();
  await page.mouse.up();
  await settleFrames(page);
  const atViewerBottom = await inspectInspector();

  for (const [label, snap] of [['during bottom drag', duringBottomDrag], ['after bottom drag', atViewerBottom]]) {
    assert.ok(Math.abs(snap.gapToViewerBottom) < 1, `${label}: expected card bottom at viewer bottom, gap=${snap.gapToViewerBottom}`);
    assert.ok(Math.abs(snap.card.top - afterMove.card.top) < 1, `${label}: opposite top edge must stay fixed`);
    assert.ok(Math.abs(snap.resize.bottom - snap.card.bottom) <= 1, `${label}: resize handles must stay aligned with card bottom`);
    assert.equal(snap.hitBottomCenter, 's', `${label}: bottom edge grip must be hit-testable at viewer bottom`);
    assert.equal(snap.returnShown, false, `${label}: Return Inspector must not falsely appear when flush with viewer bottom`);
    assert.equal(snap.topOutlineStyle, 'none', `${label}: pointer resize must not show blue frame on header`);
  }
  assert.deepEqual(await stage.boundingBox(), stageBefore, 'dragging to bottom must not alter stage/canvas dimensions');
  assert.deepEqual(await page.evaluate(() => window.provenanceFixture.cardCenter('db')), cardPoint, 'dragging to bottom must not shift canvas camera');

  // Re-grab bottom edge at viewer bottom and drag back up -> shrinks cleanly and exposes stage/canvas at viewer bottom.
  await page.mouse.move(midX, atViewerBottom.viewerBottom - 2);
  await page.mouse.down();
  await page.mouse.move(midX, atViewerBottom.viewerBottom - 122, { steps: 4 });
  await page.mouse.up();
  await settleFrames(page);
  const shrunk = await inspectInspector();
  assert.ok(Math.abs(shrunk.gapToViewerBottom - 120) <= 2, `expected ~120px gap after dragging up, got ${shrunk.gapToViewerBottom}`);
  assert.ok(Math.abs(shrunk.card.top - afterMove.card.top) < 1, 'opposite top edge must remain fixed on upward shrink');
  assert.notEqual(shrunk.hitBottomCenter, 's', 'bottom resize grip should move up with shrunk card');
  assert.equal(shrunk.hitBottomCenterInStage, true, 'diagram stage should be exposed directly at viewer bottom once card shrinks');

  // 4. Tall window (1500px): drag bottom-right ('se') and bottom-left ('sw') corners all the way to viewer bottom (> 1200px height).
  await page.setViewportSize({ width: 1280, height: 1500 });
  await settleFrames(page);
  const tallBefore = await inspectInspector();
  await page.mouse.move(tallBefore.card.right - 2, tallBefore.card.bottom - 2);
  await page.mouse.down();
  await page.mouse.move(tallBefore.card.right + 40, tallBefore.viewerBottom - 1, { steps: 6 });
  await page.mouse.up();
  await settleFrames(page);
  const tallExtended = await inspectInspector();
  assert.ok(tallExtended.card.height > 1200, `tall window height must exceed old 1200px cap, got ${tallExtended.card.height}`);
  assert.ok(Math.abs(tallExtended.gapToViewerBottom) < 1, `se corner must reach tall viewer bottom, gap=${tallExtended.gapToViewerBottom}`);
  assert.ok(Math.abs(tallExtended.card.top - tallBefore.card.top) < 1, 'se drag must keep top edge fixed');
  assert.ok(Math.abs(tallExtended.card.left - tallBefore.card.left) < 1, 'se drag must keep left edge fixed');
  assert.equal(tallExtended.hitBottomRight, 'se', 'se corner grip must remain hit-testable at tall viewer bottom');
  assert.equal(tallExtended.hitBottomLeft, 'sw', 'sw corner grip must remain hit-testable at tall viewer bottom');

  // Drag sw corner inward/upward from viewer bottom -> keeps top and right fixed.
  await page.mouse.move(tallExtended.card.left + 2, tallExtended.viewerBottom - 2);
  await page.mouse.down();
  await page.mouse.move(tallExtended.card.left + 60, tallExtended.viewerBottom - 202, { steps: 5 });
  await page.mouse.up();
  await settleFrames(page);
  const afterSw = await inspectInspector();
  assert.ok(Math.abs(afterSw.card.top - tallExtended.card.top) < 1, 'sw drag must keep top edge fixed');
  assert.ok(Math.abs(afterSw.card.right - tallExtended.card.right) < 1, 'sw drag must keep right edge fixed');
  assert.ok(Math.abs(afterSw.gapToViewerBottom - 200) <= 3, `sw upward drag expected ~200px gap, got ${afterSw.gapToViewerBottom}`);

  // Drag sw corner back down to viewer bottom to verify sw reaches bottom too.
  await page.mouse.move(afterSw.card.left + 2, afterSw.card.bottom - 2);
  await page.mouse.down();
  await page.mouse.move(afterSw.card.left - 30, afterSw.viewerBottom - 1, { steps: 5 });
  await page.mouse.up();
  await settleFrames(page);
  const swAtBottom = await inspectInspector();
  assert.ok(Math.abs(swAtBottom.gapToViewerBottom) < 1, `sw corner must reach tall viewer bottom, gap=${swAtBottom.gapToViewerBottom}`);
  assert.ok(Math.abs(swAtBottom.card.top - afterSw.card.top) < 1, 'sw downward drag must keep top edge fixed');
  assert.ok(Math.abs(swAtBottom.card.right - afterSw.card.right) < 1, 'sw downward drag must keep right edge fixed');

  // Return to 800px viewport and verify recovery + keyboard focus + pointer suppression after keyboard focus.
  await page.setViewportSize({ width: 1280, height: 800 });
  await settleFrames(page);
  const afterShrinkViewport = await inspectInspector();
  assert.ok(afterShrinkViewport.card.bottom <= afterShrinkViewport.viewerBottom + 1, 'shrinking viewport must keep extended card inside viewer');

  // Drag past viewer bottom to trigger Return Inspector, recover by pointer click (no blue header outline), then verify keyboard focus outline.
  const hdr = await card.locator('.lm-inspector-top').boundingBox();
  await page.mouse.move(hdr.x + 80, hdr.y + 14);
  await page.mouse.down();
  await page.mouse.move(hdr.x + 80, 740, { steps: 4 });
  await page.mouse.up();
  await settleFrames(page);
  const returnButton = page.locator('.lm-project-active .lm-inspector-return[data-needed]');
  await returnButton.waitFor({ state: 'visible' });
  await returnButton.click();
  await returnButton.waitFor({ state: 'hidden' });
  await settleFrames(page);
  const recoveredByPointer = await inspectInspector();
  assert.equal(recoveredByPointer.activeClass, 'lm-inspector-top');
  assert.equal(recoveredByPointer.topOutlineStyle, 'none', 'pointer click on Return Inspector must not flash blue frame on header');

  // A height preference can exceed the space below the default opening position.
  assert.ok(Math.abs(recoveredByPointer.card.top - stageBefore.y - 12) < 1);
  const settings = card.getByRole('button', { name: 'Reading settings' });
  await settings.click();
  const heightSlider = card.getByLabel('Inspector height');
  await heightSlider.fill('800');
  await settleFrames(page);
  const fromSlider = await inspectInspector();
  assert.ok(Math.abs(fromSlider.gapToViewerBottom) < 1, `height slider left a gap of ${fromSlider.gapToViewerBottom}px`);
  assert.equal(fromSlider.card.left, recoveredByPointer.card.left);
  assert.equal(fromSlider.hitBottomCenter, 's');
  assert.equal(fromSlider.returnShown, false);
  await settings.click();
  await card.locator('.lm-inspector-top').focus();

  // Keyboard arrow on header brings back visible keyboard focus outline.
  await page.keyboard.press('ArrowLeft');
  await settleFrames(page);
  const afterKey = await inspectInspector();
  assert.notEqual(afterKey.topOutlineStyle, 'none', 'keyboard movement on header must show visible focus outline');

  // Pointer resize AFTER keyboard focus on header clears the blue frame immediately during & after, while keeping Escape working.
  await page.mouse.move(afterKey.card.left + afterKey.card.width / 2, afterKey.card.bottom - 2);
  await page.mouse.down();
  await page.mouse.move(afterKey.card.left + afterKey.card.width / 2, afterKey.card.bottom - 40, { steps: 3 });
  await settleFrames(page);
  const duringResizeAfterKey = await inspectInspector();
  assert.equal(duringResizeAfterKey.topOutlineStyle, 'none', 'pointer resize after keyboard focus must clear blue frame during drag');
  await page.mouse.up();
  await settleFrames(page);
  const afterResizeAfterKey = await inspectInspector();
  assert.equal(afterResizeAfterKey.topOutlineStyle, 'none', 'pointer resize after keyboard focus must stay clear after release');

  await page.keyboard.press('Escape');
  await card.waitFor({ state: 'detached', timeout: 2500 });

  // 4b. Docked right Inspector supports dynamic left-edge pointer drag, keyboard resize, pointer focus suppression,
  // Reading settings Width slider, and persists its docked width across reopen without affecting floating mode.
  await page.mouse.click(cardPoint.x, cardPoint.y);
  await card.waitFor({ state: 'visible' });
  await card.getByRole('button', { name: 'Dock Inspector to right' }).click();
  await settleFrames(page);
  assert.equal(await card.getAttribute('data-docked'), 'right');
  const dockResize = page.locator('.lm-project-active .lm-inspector-dock-resize');
  await dockResize.waitFor({ state: 'visible' });
  const dockInitial = await card.boundingBox();
  assert.ok(Math.abs(dockInitial.width - 480) <= 2, `expected initial docked width ~480px, got ${dockInitial.width}`);

  // Drag left edge 160px leftward -> widens dynamically without flashing keyboard outline.
  const sepBox = await dockResize.boundingBox();
  await page.mouse.move(sepBox.x + sepBox.width / 2, sepBox.y + 180);
  await page.mouse.down();
  await page.mouse.move(sepBox.x + sepBox.width / 2 - 160, sepBox.y + 180, { steps: 6 });
  await settleFrames(page);
  const duringDockDrag = await dockResize.evaluate(el => ({
    resizing: el.getAttribute('data-resizing'),
    outline: getComputedStyle(el).outlineStyle,
    cardWidth: Math.round(document.querySelector('.lm-project-active .lm-inspector').getBoundingClientRect().width),
  }));
  await page.mouse.up();
  await settleFrames(page);
  const afterDockDrag = await card.boundingBox();
  assert.equal(duringDockDrag.resizing, 'true', 'dock separator must expose active resizing state');
  assert.equal(duringDockDrag.outline, 'none', 'pointer dock drag must not show keyboard focus outline');
  assert.ok(Math.abs(duringDockDrag.cardWidth - 640) <= 4, `expected ~640px during drag, got ${duringDockDrag.cardWidth}`);
  assert.ok(Math.abs(afterDockDrag.width - 640) <= 4, `expected ~640px after drag, got ${afterDockDrag.width}`);

  // Keyboard ArrowLeft / ArrowRight on dock separator resizes and shows keyboard focus outline.
  await page.keyboard.press('ArrowLeft');
  await settleFrames(page);
  const afterDockKey = await dockResize.evaluate(el => ({
    outline: getComputedStyle(el).outlineStyle,
    valueNow: Number(el.getAttribute('aria-valuenow')),
    cardWidth: Math.round(document.querySelector('.lm-project-active .lm-inspector').getBoundingClientRect().width),
  }));
  assert.notEqual(afterDockKey.outline, 'none', 'keyboard resize on dock separator must show visible focus outline');
  assert.ok(afterDockKey.cardWidth >= afterDockDrag.width + 20, `expected ArrowLeft to widen docked inspector, got ${afterDockKey.cardWidth}`);
  assert.equal(afterDockKey.valueNow, afterDockKey.cardWidth);

  // Reading settings in docked mode exposes 1px-step Width slider synchronized with keyboard resize and stage bounds.
  await card.getByRole('button', { name: 'Reading settings' }).click();
  const dockWidthSlider = card.getByLabel('Inspector width');
  const keySyncedSlider = await dockWidthSlider.evaluate(el => ({
    value: Number(el.value),
    step: el.getAttribute('step'),
    max: Number(el.getAttribute('max')),
    output: el.parentElement.querySelector('output').textContent,
  }));
  assert.equal(keySyncedSlider.step, '1', 'docked Width slider must use 1px step so keyboard widths stay exact');
  assert.equal(keySyncedSlider.value, afterDockKey.cardWidth, 'docked Width slider must match keyboard-resized width');
  assert.equal(keySyncedSlider.output, `${afterDockKey.cardWidth}px`);

  // Keyboard Home / End on dock separator clamp cleanly to min (280px) and stage max, keeping slider in sync.
  await dockResize.focus();
  await page.keyboard.press('Home');
  await settleFrames(page);
  assert.equal(Number(await dockWidthSlider.inputValue()), 280);
  assert.ok(Math.abs((await card.boundingBox()).width - 280) <= 2);
  await page.keyboard.press('End');
  await settleFrames(page);
  const atStageMax = await dockWidthSlider.evaluate(el => ({
    value: Number(el.value),
    max: Number(el.getAttribute('max')),
  }));
  assert.equal(atStageMax.value, atStageMax.max);
  assert.ok(Math.abs((await card.boundingBox()).width - atStageMax.max) <= 2);

  // Set 760px preference, passively narrow viewport to 720px (mid-range clamp) and 500px (sub-280px stage clamp) ->
  // panel and slider clamp to narrow stage max without overwriting saved 760px; restoring 1280px restores 760px automatically.
  await dockWidthSlider.fill('760');
  await settleFrames(page);
  assert.ok(Math.abs((await card.boundingBox()).width - 760) <= 2);
  for (const narrowViewport of [720, 500]) {
    await page.setViewportSize({ width: narrowViewport, height: 800 });
    await settleFrames(page);
    const narrowSlider = await dockWidthSlider.evaluate(el => ({
      value: Number(el.value),
      max: Number(el.getAttribute('max')),
      output: el.parentElement.querySelector('output').textContent,
      stored: JSON.parse(localStorage.getItem('locus-map.inspector.reading.v2') || '{}').dockWidth,
    }));
    const narrowBox = await card.boundingBox();
    assert.ok(narrowSlider.max < 760, `viewport ${narrowViewport}: expected stage max < 760, got ${narrowSlider.max}`);
    assert.equal(narrowSlider.value, narrowSlider.max, `viewport ${narrowViewport}: narrowed stage must clamp docked slider value to visible width`);
    assert.ok(Math.abs(narrowBox.width - narrowSlider.value) <= 2, `viewport ${narrowViewport}: docked slider (${narrowSlider.value}) must agree with visible clamped panel (${narrowBox.width})`);
    assert.equal(narrowSlider.output, `${narrowSlider.value}px`);
    assert.equal(narrowSlider.stored, 760, `viewport ${narrowViewport}: passive viewport shrink must preserve saved 760px dockWidth preference`);
  }

  // Escape belongs to the open actions first, even inside the real viewer.
  const more = card.getByRole('button', { name: 'More Inspector actions' });
  await more.click();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Escape');
  assert.equal(await more.getAttribute('aria-expanded'), 'false');
  assert.ok(await more.evaluate(el => document.activeElement === el));
  await card.locator('.lm-close').click({ trial: true });

  await page.setViewportSize({ width: 1280, height: 800 });
  await settleFrames(page);
  assert.equal(Number(await dockWidthSlider.inputValue()), 760, 'widening viewport must restore saved 760px dockWidth');
  assert.ok(Math.abs((await card.boundingBox()).width - 760) <= 2);

  await dockWidthSlider.fill('560');
  await settleFrames(page);
  assert.ok(Math.abs((await card.boundingBox()).width - 560) <= 2, 'Reading settings Width slider must resize docked inspector');
  await card.getByRole('button', { name: 'Reading settings' }).click();

  // Escape closes docked inspector and reopening restores the saved 560px docked width; switching back to Float cleanly removes separator.
  await dockResize.focus();
  await page.keyboard.press('Escape');
  await card.waitFor({ state: 'detached', timeout: 2500 });
  await page.mouse.click(cardPoint.x, cardPoint.y);
  await card.waitFor({ state: 'visible' });
  await settleFrames(page);
  assert.equal(await card.getAttribute('data-docked'), 'right');
  assert.ok(Math.abs((await card.boundingBox()).width - 560) <= 2, 'reopened docked inspector must preserve saved width');
  await card.getByRole('button', { name: 'Float Inspector' }).click();
  await settleFrames(page);
  assert.equal(await dockResize.count(), 0, 'floating mode must remove docked separator');
  await page.keyboard.press('Escape');
  await card.waitFor({ state: 'detached', timeout: 2500 });

  // 5. Analogous viewer drag/resize controls: keyboard -> pointer drag -> keyboard.
  // 5a. Sidebar width divider (.lm-rail-resize).
  const rail = page.getByRole('separator', { name: 'Diagram navigation width' });
  const readRail = () => rail.evaluate(el => {
    const s = getComputedStyle(el);
    return { focus: document.activeElement === el, outline: s.outlineStyle, bg: s.backgroundColor, x: el.getBoundingClientRect().left };
  });
  await rail.press('ArrowRight');
  await settleFrames(page);
  const railKey1 = await readRail();
  assert.notEqual(railKey1.outline, 'none', 'sidebar divider must show outline on keyboard resize');
  await rail.hover();
  await page.mouse.down();
  await page.mouse.move(railKey1.x + 40, 300, { steps: 3 });
  await settleFrames(page);
  const railDrag = await readRail();
  await page.mouse.up();
  await settleFrames(page);
  const railRelease = await readRail();
  assert.equal(railDrag.outline, 'none', 'sidebar divider must hide outline during pointer drag after keyboard use');
  assert.equal(railDrag.bg, 'rgba(0, 0, 0, 0)', 'sidebar divider must hide accent background during pointer drag');
  assert.equal(railRelease.outline, 'none', 'sidebar divider must keep outline hidden after pointer release');
  assert.equal(railRelease.focus, true, 'sidebar divider must remain focused for subsequent keyboard use');
  await page.keyboard.press('ArrowLeft');
  await settleFrames(page);
  const railKey2 = await readRail();
  assert.notEqual(railKey2.outline, 'none', 'sidebar divider must restore outline on next keyboard arrow');

  // 5b. Minimap drag surface (.lm-minimap-surface).
  const minimap = page.locator('.lm-project-active .lm-minimap-surface');
  const readMinimap = () => minimap.evaluate(el => ({
    focus: document.activeElement === el,
    outline: getComputedStyle(el).outlineStyle,
  }));
  await minimap.focus();
  await page.keyboard.press('ArrowRight');
  await settleFrames(page);
  const miniKey1 = await readMinimap();
  assert.notEqual(miniKey1.outline, 'none', 'minimap surface must show outline on keyboard pan');
  const miniBox = await minimap.boundingBox();
  await page.mouse.move(miniBox.x + miniBox.width / 2, miniBox.y + miniBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(miniBox.x + miniBox.width / 2 + 12, miniBox.y + miniBox.height / 2, { steps: 2 });
  await settleFrames(page);
  const miniDrag = await readMinimap();
  await page.mouse.up();
  await settleFrames(page);
  const miniRelease = await readMinimap();
  assert.equal(miniDrag.outline, 'none', 'minimap surface must hide outline during pointer drag');
  assert.equal(miniRelease.outline, 'none', 'minimap surface must keep outline hidden after pointer release');
  await page.keyboard.press('ArrowLeft');
  await settleFrames(page);
  const miniKey2 = await readMinimap();
  assert.notEqual(miniKey2.outline, 'none', 'minimap surface must restore outline on next keyboard pan');

  // 5c. CanvasPreview move handle (.lm-preview-handle): clicking svc opens CanvasPreview directly; pointer drag shows no outline, keyboard shows outline, Escape closes preview.
  const svcPoint = await page.evaluate(() => window.provenanceFixture.cardCenter('svc'));
  await page.mouse.click(svcPoint.x, svcPoint.y);
  const previewHandle = page.locator('.lm-project-active .lm-preview-handle');
  await previewHandle.waitFor({ state: 'visible' });
  await settleFrames(page);
  const readPreviewHandle = () => previewHandle.evaluate(el => ({
    focus: document.activeElement === el,
    outline: getComputedStyle(el).outlineStyle,
  }));
  const phBox = await previewHandle.boundingBox();
  await page.mouse.move(phBox.x + phBox.width / 2, phBox.y + phBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(phBox.x + phBox.width / 2 - 20, phBox.y + phBox.height / 2 + 15, { steps: 3 });
  await settleFrames(page);
  const phDrag = await readPreviewHandle();
  await page.mouse.up();
  await settleFrames(page);
  const phRelease = await readPreviewHandle();
  assert.equal(phDrag.outline, 'none', 'CanvasPreview handle must not show blue frame during pointer drag');
  assert.equal(phRelease.outline, 'none', 'CanvasPreview handle must not show blue frame after pointer drag');
  assert.equal(phRelease.focus, true, 'CanvasPreview handle must stay focused for Escape/keyboard');
  await page.keyboard.press('ArrowRight');
  await settleFrames(page);
  assert.notEqual((await readPreviewHandle()).outline, 'none', 'CanvasPreview handle must show outline on keyboard move');
  // Pointer drag after keyboard clears it again.
  const phBox2 = await previewHandle.boundingBox();
  await page.mouse.move(phBox2.x + phBox2.width / 2, phBox2.y + phBox2.height / 2);
  await page.mouse.down();
  await page.mouse.up();
  await settleFrames(page);
  assert.equal((await readPreviewHandle()).outline, 'none', 'CanvasPreview handle must clear outline on pointer press after keyboard');
  await page.keyboard.press('Escape');
  await page.locator('.lm-project-active .lm-canvas-preview').waitFor({ state: 'detached', timeout: 2500 });

  assert.deepEqual(pageErrors, []);
});
