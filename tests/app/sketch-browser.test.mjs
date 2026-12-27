import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { resolveBrowserExecutable } from '../../src/authoring/browserExecutable.mjs';
import { launchWorkspace } from '../helpers/workspace-cli.mjs';
import { documentInput, documentText } from '../fixtures/document.mjs';
import { saveChainBundle } from '../../src/bundle/chain.js';

const require = createRequire(import.meta.url);
const drawRequire = createRequire(require.resolve('@locus-forge/locus-draw/package.json'));
const wait = { timeout: 10000 };
const imagePath = new URL('../fixtures/contract/assets/request-flow.png', import.meta.url);
const russian = 'План недели';

const browserOptions = {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' ? 'Set LOCUS_MAP_BROWSER_TESTS=1 after npm run build.' : false,
  timeout: 100000,
};

async function sketchBrowser(t) {
  const root = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'map-sketch-browser-')));
  let viewer, browser;
  t.after(async () => {
    try { await browser?.close(); }
    finally {
      try { await viewer?.close(); }
      finally { await fs.rm(root, { recursive: true, force: true }); }
    }
  });
  const home = join(root, 'home');
  const maps = join(home, '.locus-map', 'maps');
  await fs.mkdir(home);
  const launch = async (args, override) => {
    await viewer?.close();
    viewer = await launchWorkspace({ cwd: root, home, args, override });
    return viewer.url;
  };
  const { chromium } = drawRequire('playwright-core');
  const executablePath = (await resolveBrowserExecutable()).path;
  browser = await chromium.launch({ executablePath, args: ['--disable-gpu', '--use-mock-keychain'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 950 } });
  const page = await context.newPage();
  page.on('pageerror', error => t.diagnostic(error.stack));
  const button = name => page.getByRole('button', { name, exact: true });
  const canvas = () => page.locator('.lm-project-active .lm-sketch-canvas canvas.interactive');
  const status = value => page.getByText(value, { exact: true }).waitFor(wait);
  async function draw(tool, x1, y1, x2, y2) {
    await page.locator('.lm-project-active').getByTestId('toolbar-' + tool).locator('..').click(wait);
    const bounds = await canvas().boundingBox();
    await page.mouse.move(bounds.x + x1, bounds.y + y1);
    await page.mouse.down();
    await page.mouse.move(bounds.x + x2, bounds.y + y2, { steps: 15 });
    await page.mouse.up();
  }
  async function nameDrawing(name) {
    page.once('dialog', dialog => dialog.accept(name));
    await button('Save drawing').click(wait);
  }
  return { root, home, maps, launch, page, button, canvas, status, draw, nameDrawing };
}

async function holdNativeImageLoad(page) {
  await page.evaluate(() => {
    const NativeImage = window.Image;
    const release = [];
    window.resumeImageDecode = () => {
      window.Image = NativeImage;
      for (const run of release) run();
    };
    window.Image = function (...args) {
      const image = new NativeImage(...args);
      Object.defineProperty(image, 'onload', {
        set(handler) {
          image.addEventListener('load', event => {
            if (image.src.startsWith('data:image/png;base64,')) {
              release.push(() => handler.call(image, event));
            } else {
              handler.call(image, event);
            }
          }, { once: true });
          window.imageDecodeIsHeld = () => release.length > 0;
        },
      });
      return image;
    };
  });
}

test('the CLI viewer saves and restores native drawing tools and refreshes alongside an edited drawing', browserOptions, async t => {
  const { home, maps, launch, page, button, canvas, status, draw, nameDrawing } = await sketchBrowser(t);
  await page.goto((await launch()).href);
  await canvas().waitFor(wait);
  // Leaving the untouched draft is side-effect free.
  const untouched = await canvas().elementHandle();
  await button('New drawing').click(wait);
  await page.waitForFunction(oldCanvas => !oldCanvas.isConnected, untouched);
  await canvas().waitFor(wait);
  await assert.rejects(fs.stat(join(home, '.locus-map')), { code: 'ENOENT' });
  await canvas().click({ position: { x: 390, y: 240 } });
  await draw('rectangle', 290, 270, 490, 380);
  await status('Unsaved changes');
  const modified = await canvas().elementHandle();
  await page.locator('.lm-project-active .lm-save-status').click(wait);
  await button('Download PNG').waitFor(wait);
  await button('Export edits').waitFor(wait);
  await button('Discard').click(wait);
  await page.waitForFunction(oldCanvas => !oldCanvas.isConnected, modified);
  await canvas().waitFor(wait);
  await assert.rejects(fs.stat(join(home, '.locus-map')), { code: 'ENOENT' });
  await draw('rectangle', 290, 270, 490, 380);
  await status('Unsaved changes');
  await canvas().click({ position: { x: 290, y: 325 } });
  await page.keyboard.press('Enter');
  await page.locator('.excalidraw-wysiwyg').fill('Bound label', wait);
  await page.keyboard.press('Escape');
  await draw('rectangle', 710, 270, 910, 380);
  await draw('arrow', 491, 325, 709, 325);
  await page.keyboard.press('Escape');
  await status('Unsaved changes');
  await nameDrawing(russian);
  await status('Saved');
  assert.deepEqual((await fs.readdir(maps)).filter(name => !name.startsWith('.')), [russian]);
  const file = join(maps, russian, russian + '.excalidraw');
  const initial = JSON.parse(await fs.readFile(file, 'utf8'));
  const [box, destination] = initial.elements.filter(element => element.type === 'rectangle');
  const label = initial.elements.find(element => element.type === 'text');
  const arrow = initial.elements.find(element => element.type === 'arrow');
  assert.equal(label.containerId, box.id);
  assert.equal(label.text, 'Bound label');
  assert.equal(arrow.startBinding.elementId, box.id);
  assert.equal(arrow.endBinding.elementId, destination.id);

  await draw('ellipse', 420, 345, 510, 395);
  await page.evaluate(() => {
    const read = FileReader.prototype.readAsDataURL;
    FileReader.prototype.readAsDataURL = function(file) {
      FileReader.prototype.readAsDataURL = read;
      window.continueImageRead = () => read.call(this, file);
    };
  });
  const dataTransfer = await page.evaluateHandle(bytes => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([Uint8Array.from(bytes)], 'sample.png', { type: 'image/png' }));
    return transfer;
  }, [...await fs.readFile(imagePath)]);
  const canvasBounds = await canvas().boundingBox();
  await canvas().dispatchEvent('drop', { dataTransfer, clientX: canvasBounds.x + 680, clientY: canvasBounds.y + 490 });
  await dataTransfer.dispose();
  await page.waitForFunction(() => typeof window.continueImageRead === 'function');
  const editing = await canvas().elementHandle();
  const downloads = [];
  page.on('download', download => downloads.push(download));
  await button('Save drawing').click(wait);
  await status('Finish the current drawing edit and try again.');
  await button('Download a copy').click(wait);
  assert.equal(downloads.length, 0);
  await button('New drawing').click(wait);
  await page.getByText(/Could not open a new drawing.*Finish the current edit/).waitFor(wait);
  assert.equal(await editing.evaluate(element => element.isConnected), true);
  assert.deepEqual(JSON.parse(await fs.readFile(file, 'utf8')), initial);
  await holdNativeImageLoad(page);
  await page.evaluate(() => window.continueImageRead());
  await page.waitForFunction(() => window.imageDecodeIsHeld?.(), null, wait);
  // The resize handle changes the native cursor before the image is decoded.
  await page.mouse.move(canvasBounds.x + 730, canvasBounds.y + 540);
  await page.mouse.down();
  await page.mouse.move(canvasBounds.x + 810, canvasBounds.y + 620, { steps: 8 });
  await page.mouse.up();
  await button('Save drawing').click(wait);
  await status('Finish the current drawing edit and try again.');
  await button('New drawing').click(wait);
  await page.getByText(/Could not open a new drawing.*Finish the current edit/).waitFor(wait);
  assert.deepEqual(JSON.parse(await fs.readFile(file, 'utf8')), initial);
  await page.evaluate(() => window.resumeImageDecode());
  await fs.mkdir(join(maps, 'Agent output'));
  await fs.writeFile(join(maps, 'Agent output', 'Agent output.locus-map.json'), await documentText());
  await button('Refresh library').click(wait);
  await page.locator('[data-target-map-id="Agent output/Agent output.locus-map.json"]').waitFor(wait);
  await status('Unsaved changes');
  await button('Save drawing').click(wait);
  await status('Saved');
  const updated = JSON.parse(await fs.readFile(file, 'utf8'));
  assert.equal(updated.elements.filter(el => el.type === 'ellipse').length, 1);
  const image = updated.elements.find(el => el.type === 'image');
  assert.deepEqual([image.width, image.height], [1, 1]);
  assert.match(updated.files[image.fileId].dataURL, /^data:image\/png;base64,/);
  assert.deepEqual(updated.elements.filter(el => !['ellipse', 'image'].includes(el.type)), initial.elements);

  const broken = structuredClone(updated);
  broken.files[image.fileId].dataURL = 'data:image/png;base64,iVBORw0KGgo=';
  await fs.mkdir(join(maps, 'Unreadable'), { recursive: true });
  const badFile = join(maps, 'Unreadable', 'Unreadable.excalidraw');
  await fs.writeFile(badFile, JSON.stringify(broken));
  await button('Refresh library').click(wait);
  await button('Unreadable').click(wait);
  await page.getByText(/An embedded image could not be opened/).waitFor(wait);
  assert.equal(await editing.evaluate(element => element.isConnected), true);
  assert.deepEqual(JSON.parse(await fs.readFile(badFile, 'utf8')), broken);

  await button('New drawing').click(wait);
  await page.getByRole('region', { name: 'New drawing', exact: true }).waitFor(wait);
  await draw('rectangle', 290, 330, 400, 450);
  await nameDrawing(russian);
  await status('A drawing or topic with that name already exists. Choose a different name.');
  assert.deepEqual(JSON.parse(await fs.readFile(file, 'utf8')), updated);
  await button('New drawing').click(wait);
  await button('Stay').click(wait);
  await nameDrawing('Another drawing');
  await status('Saved');
  const retry = JSON.parse(await fs.readFile(join(maps, 'Another drawing', 'Another drawing.excalidraw'), 'utf8'));
  assert.equal(retry.elements[0].type, 'rectangle');

  await page.goto((await launch()).href);
  await button(russian).click(wait);
  await page.locator('.lm-project-active article').getByRole('region', { name: russian, exact: true }).waitFor(wait);
  assert.equal(await button('View').getAttribute('aria-pressed'), 'true');
  assert.equal(await button('Edit').getAttribute('aria-pressed'), 'false');
  assert.equal(await page.locator('.lm-project-active [data-testid="toolbar-rectangle"]').count(), 0);
  const zoomStatus = page.locator('.lm-project-active output[aria-label="Current zoom"]');
  await zoomStatus.waitFor(wait);
  const beforeZoom = await zoomStatus.textContent();
  await button('Zoom in').click(wait);
  assert.notEqual(await zoomStatus.textContent(), beforeZoom);
  await button('Fit').click(wait);
  const fittedZoom = await zoomStatus.textContent();
  // Queued Ctrl+wheel on SketchCanvas must not override an immediately following Fit click.
  await page.evaluate(() => {
    const active = document.querySelector('.lm-project-active');
    const c = active.querySelector('.lm-sketch-canvas canvas.interactive');
    const rect = c.getBoundingClientRect();
    c.dispatchEvent(new WheelEvent('wheel', {
      bubbles: true, cancelable: true, ctrlKey: true, deltaY: -120,
      clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2,
    }));
    active.querySelector('.lm-camera button[title^="Fit"]').click();
  });
  await page.waitForTimeout(80);
  assert.equal(await zoomStatus.textContent(), fittedZoom);
  await button('Edit').click(wait);
  assert.equal(await button('Edit').getAttribute('aria-pressed'), 'true');
  await page.locator('.lm-project-active [data-testid="toolbar-rectangle"]').waitFor(wait);
  await button('View').click(wait);
  assert.equal(await button('View').getAttribute('aria-pressed'), 'true');
  await status('Saved');
  const writing = page.waitForResponse(response => new URL(response.url()).pathname === '/api/project/document'
    && response.request().method() === 'POST');
  await button('Save drawing').click(wait);
  assert.equal((await writing).ok(), true);
  await status('Saved');
  const reopened = JSON.parse(await fs.readFile(file, 'utf8'));
  const preserved = element => [element.id, element.type, element.x, element.y, element.width, element.height,
    element.text, element.fileId, element.containerId, element.boundElements ?? [], element.startBinding, element.endBinding, element.points];
  assert.deepEqual(reopened.elements.map(preserved), updated.elements.map(preserved));
  assert.equal(reopened.files[image.fileId].dataURL, updated.files[image.fileId].dataURL);

  await page.goto((await launch(['--port', '0', '--read-only'])).href);
  await button(russian).click(wait);
  await page.locator('.lm-project-active article').getByRole('region', { name: russian, exact: true }).waitFor(wait);
  const downloading = page.waitForEvent('download');
  await button('Download a copy').click(wait);
  assert.equal((await downloading).suggestedFilename(), russian + '.excalidraw');
  assert.equal(await button('Save drawing').isDisabled(), true);
});

test('ambiguous first save, refresh ordering, and failed drawing installation keep the actual draft', browserOptions, async t => {
  const { root, home, maps, launch, page, button, canvas, status, draw, nameDrawing } = await sketchBrowser(t);
  const team = join(root, 'team');
  await fs.mkdir(team);
  await fs.mkdir(join(team, 'records'));
  await fs.mkdir(join(home, '.locus-map'));
  await fs.writeFile(join(home, '.locus-map', 'projects.toml'), `[[projects]]
name = "Personal"
folder = "maps"
[[projects]]
name = "Team"
folder = ${JSON.stringify(team)}
source_root = ${JSON.stringify(team)}
`);
  await fs.writeFile(join(team, 'locus-map.toml'), 'taskSources = [{ name = "Team work", path = "records" }]\n');
  const url = await launch();
  url.hash += '&section=tasks';
  await page.goto(url.href);
  await button('Personal').waitFor(wait);
  await canvas().waitFor(wait);
  assert.equal(await button('Tasks').count(), 0);

  const refreshUrl = route => route.pathname === '/api/project' && route.searchParams.get('refresh') === '1';
  const staleRefresh = Promise.withResolvers();
  const releaseRefresh = Promise.withResolvers();
  const refreshFinished = Promise.withResolvers();
  let held = false;
  await page.route(refreshUrl, async route => {
    if (held) return route.continue();
    held = true;
    const old = await route.fetch();
    staleRefresh.resolve();
    await releaseRefresh.promise;
    try { await route.fulfill({ response: old }); }
    catch { /* A newer visit can abort the held delivery. */ }
    refreshFinished.resolve();
  });
  await draw('rectangle', 290, 270, 490, 380);
  await button('Refresh library').click(wait);
  await staleRefresh.promise;
  const createURL = route => route.pathname === '/api/project/sketch';
  await page.route(createURL, async route => {
    const actual = await route.fetch();
    const modified = await actual.json();
    modified.bundle.appState.viewBackgroundColor = '#ffeeaa';
    await route.fulfill({ response: actual, json: modified });
  }, { times: 1 });

  await nameDrawing('Recovered');
  await status('The drawing may have been created. Check the saved drawing before retrying. Your edits are still open.');
  const result = join(maps, 'Recovered', 'Recovered.excalidraw');
  assert.equal(JSON.parse(await fs.readFile(result, 'utf8')).elements.length, 1);
  await draw('ellipse', 500, 335, 610, 420);
  await button('Check saved drawing').click(wait);
  await page.locator('article[data-map-id="Recovered/Recovered.excalidraw"] canvas.interactive').waitFor(wait);
  await button('Recovered').waitFor(wait);
  await status('Unsaved changes');
  releaseRefresh.resolve();
  await refreshFinished.promise;
  await button('Recovered').waitFor(wait);
  assert.equal(JSON.parse(await fs.readFile(result, 'utf8')).elements.length, 1);
  await page.unroute(refreshUrl);

  const original = await canvas().elementHandle();
  await fs.mkdir(join(maps, 'Broken'), { recursive: true });
  const broken = join(maps, 'Broken', 'Broken.excalidraw');
  await fs.writeFile(broken, JSON.stringify({ type: 'excalidraw', version: 2, elements: [], appState: {}, files: {} }));
  await button('Refresh library').click(wait);
  await button('Broken').waitFor(wait);
  await page.evaluate(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(...args) {
      if (this.closest('article[data-map-id="Broken/Broken.excalidraw"]')) throw new Error('Injected drawing mount failure');
      return getContext.apply(this, args);
    };
  });
  await button('Broken').click(wait);
  await page.getByText(/Could not open Broken.*Injected drawing mount failure/).waitFor(wait);
  assert.equal(await original.evaluate(element => element.isConnected), true);
  await button('Team').click(wait);
  await button('Stay').click(wait);
  assert.equal(await original.evaluate(element => element.isConnected), true);

  // Hold a response from this Personal visit until we leave and return.
  const oldVisit = Promise.withResolvers();
  const releaseVisit = Promise.withResolvers();
  const doneVisit = Promise.withResolvers();
  await page.route(refreshUrl, async route => {
    oldVisit.resolve();
    await releaseVisit.promise;
    try { await route.fulfill({ status: 409, json: { code: 'OLD_VISIT', message: 'Obsolete refresh response' } }); }
    catch { /* Leaving cancels this response. */ }
    doneVisit.resolve();
  }, { times: 1 });
  await button('Refresh library').click(wait);
  await oldVisit.promise;
  await button('Team').click(wait);
  await button('Save and open').click(wait);
  await button('Tasks').waitFor(wait);
  assert.equal(JSON.parse(await fs.readFile(result, 'utf8')).elements.length, 2);
  await button('Tasks').click(wait);
  await status('Team work');
  await button('Personal').click(wait);
  await page.locator('.lm-project-active article[data-map-id="Recovered/Recovered.excalidraw"] canvas.interactive').waitFor(wait);
  releaseVisit.resolve();
  await doneVisit.promise;
  assert.equal(await page.getByText('Obsolete refresh response').count(), 0);
  assert.equal(await button('Tasks').count(), 0);
});

test('topic directories open maps and resolve original HTML materials', browserOptions, async t => {
  const { root, launch, page } = await sketchBrowser(t);
  const loose = join(root, '.locus-map');
  await fs.mkdir(join(loose, 'legacy'), { recursive: true });

  const input = documentInput();
  input.model.reading = { items: { [input.model.nodes[0].id]: ['source'] },
    files: { source: { kind: 'original', sourcePath: 'original.html' } } };
  const html = '<!doctype html><title>Original evidence</title>';
  await fs.writeFile(join(root, 'original.html'), html);
  await fs.writeFile(join(loose, 'legacy', 'legacy.locus-map.json'), await saveChainBundle(input));
  await fs.writeFile(join(loose, 'locus-map.toml'), 'title = "Legacy topic"\nentry = { map = "legacy/legacy.locus-map.json", view = "overview" }\n');
  const explicit = await launch([loose, '--source-root', root, '--port', '0']);
  const read = page.waitForResponse(response => new URL(response.url()).pathname === '/api/project/open');
  await page.goto(explicit.href);
  await page.locator('.lm-project-active article[data-map-id="legacy/legacy.locus-map.json"][data-view-id="overview"] canvas.interactive').waitFor(wait);
  const packet = await (await read).json();
  assert.match(packet.originalHtmlUrls['file:source'], /^\/html\//);
  const report = await page.context().newPage();
  assert.equal((await report.goto(new URL(packet.originalHtmlUrls['file:source'], explicit.origin).href)).status(), 200);
  assert.equal(await report.title(), 'Original evidence');
  await report.close();
});

test('an image matching the placeholder retains its native size through a resize attempt during insertion', browserOptions, async t => {
  const { page, canvas, button, status, draw, maps, launch, nameDrawing } = await sketchBrowser(t);
  await page.goto((await launch()).href);
  await canvas().waitFor(wait);
  await draw('rectangle', 290, 270, 490, 380);
  await nameDrawing('Canvas');
  await status('Saved');
  const path = join(maps, 'Canvas', 'Canvas.excalidraw');
  const saved = await fs.readFile(path, 'utf8');
  await holdNativeImageLoad(page);
  const transfer = await page.evaluateHandle(async () => {
    const image = document.createElement('canvas');
    image.width = image.height = 100;
    const blob = await new Promise(resolve => image.toBlob(resolve));
    const data = new DataTransfer();
    data.items.add(new File([blob], 'Square.png', { type: 'image/png' }));
    return data;
  });
  const bounds = await canvas().boundingBox();
  await canvas().dispatchEvent('drop', { dataTransfer: transfer, clientX: bounds.x + 680, clientY: bounds.y + 490 });
  await transfer.dispose();
  await page.waitForFunction(() => window.imageDecodeIsHeld?.(), null, wait);
  await page.mouse.move(bounds.x + 730, bounds.y + 540);
  await page.mouse.down();
  await page.mouse.move(bounds.x + 810, bounds.y + 620, { steps: 8 });
  await page.mouse.up();
  await button('Save drawing').click(wait);
  await status('Finish the current drawing edit and try again.');
  assert.equal(await fs.readFile(path, 'utf8'), saved);
  await page.evaluate(() => window.resumeImageDecode());
  await status('Unsaved changes');
  await button('Save drawing').click(wait);
  await status('Saved');
  const image = JSON.parse(await fs.readFile(path, 'utf8')).elements.find(el => el.type === 'image');
  assert.deepEqual([image.width, image.height], [100, 100]);
});

test('named libraries keep the top row and anchor the contents toggle across workspace states and widths', browserOptions, async t => {
  const { root, home, launch, page, button, canvas, draw, status } = await sketchBrowser(t);
  const primary = join(root, 'forecast'), second = join(root, 'locus-repo'), emptyLocal = join(root, 'empty-local');
  const primaryLib = join(primary, '.locus-map'), secondLib = join(second, '.locus-map');
  await fs.mkdir(join(home, '.locus-map'), { recursive: true });
  await fs.mkdir(join(primaryLib, 'Release Candidate 3'), { recursive: true });
  await fs.mkdir(join(primary, '.tasks'), { recursive: true });
  await fs.mkdir(join(secondLib, 'overview'), { recursive: true });
  await fs.mkdir(join(emptyLocal, '.locus-map'), { recursive: true });
  const research = await fs.mkdtemp(join(root, 'research-'));
  const engineering = await fs.mkdtemp(join(root, 'engineering-'));
  const savedMap = await documentText();
  await fs.writeFile(join(primaryLib, 'Release Candidate 3', 'Release Candidate 3.locus-map.json'), savedMap);
  await fs.writeFile(join(secondLib, 'overview', 'overview.locus-map.json'), savedMap);
  await fs.writeFile(join(primaryLib, 'locus-map.toml'), 'taskSources = [{ name = "Work", path = ".tasks" }]\n');
  await fs.writeFile(join(home, '.locus-map', 'projects.toml'), `[[projects]]
name = "Forecast Service"
folder = ${JSON.stringify(primaryLib)}
source_root = ${JSON.stringify(primary)}

[[projects]]
name = "Research Archive"
folder = ${JSON.stringify(research)}

[[projects]]
name = "Data Engineering"
folder = ${JSON.stringify(engineering)}

[[projects]]
name = "Locus Map"
folder = ${JSON.stringify(secondLib)}
source_root = ${JSON.stringify(second)}

[[projects]]
name = "Personal"
folder = "maps"
`);

  const picker = page.getByRole('combobox', { name: 'Switch project' });
  const switchTo = async label => {
    if (await picker.isVisible()) await picker.selectOption({ label }, wait);
    else await button(label).click(wait);
  };
  const measure = () => page.evaluate(() => {
    const active = document.querySelector('.lm-project-active:has(> article)') ?? document.querySelector('article.lm-view-chain');
    const box = selector => {
      const el = active?.querySelector(selector);
      if (!el) return null;
      const { x, y, width, height, bottom } = el.getBoundingClientRect();
      return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height), bottom: Math.round(bottom) };
    };
    const header = active?.querySelector('header.lm-chain-header');
    const toggle = active?.querySelector('.lm-rail-toggle');
    return {
      brandCount: active?.querySelectorAll('.lm-chain-brand').length ?? 0,
      tabs: [...(active?.querySelectorAll('.lm-project-picker option') ?? [])].map(item => ({
        name: item.textContent.trim(), current: item.selected ? 'page' : null,
      })),
      picker: box('.lm-project-picker'),
      strip: box('.lm-project-strip'),
      headerOverflow: header ? header.scrollWidth - header.clientWidth : 0,
      header: box('.lm-chain-header'),
      error: box('.lm-chain-file-message'),
      files: box('.lm-workspace-menu .lm-header-trigger'),
      stage: box('.lm-viewer-stage') ?? box('.lm-sketch-canvas'),
      projectLocation: box('.lm-project-location'),
      projectLabel: box('[data-editor-action="project"] .lm-location-name'),
      documentLabel: box('[data-editor-action="document"] .lm-location-name'),
      toggle: box('.lm-rail-toggle'),
      expanded: toggle?.getAttribute('aria-expanded') ?? null,
      railHeading: box('.lm-rail-heading'),
      focusedToggle: document.activeElement === toggle,
    };
  });

  async function assertAnchoredToggle(contextLabel, { namedLibrary = true, savedPath = true } = {}) {
    const toggle = page.locator('.lm-project-active .lm-rail-toggle').first();
    await toggle.focus();
    const before = await measure();
    assert.equal(before.brandCount, 0, `${contextLabel}: unexpected standalone brand label`);
    assert(before.toggle, `${contextLabel}: missing toggle`);
    assert(before.toggle.y >= before.header.y && before.toggle.bottom <= before.header.bottom,
      `${contextLabel}: toggle must stay inside the header`);
    await page.keyboard.press('Space');
    await page.waitForFunction(prev => {
      const active = document.querySelector('.lm-project-active:has(> article)') ?? document.querySelector('article.lm-view-chain');
      return active?.querySelector('.lm-rail-toggle')?.getAttribute('aria-expanded') !== prev;
    }, before.expanded, wait);
    const after = await measure();
    for (const state of [before, after]) {
      assert(state.header.height <= 40, `${contextLabel}: header must fit one row`);
      assert.equal(state.headerOverflow, 0, `${contextLabel}: header controls overflow`);
      if (state.stage) assert(Math.abs(state.stage.y - (state.error ?? state.header).bottom) <= 1,
        `${contextLabel}: redundant space above stage`);
      if (namedLibrary && state.header.width > 1100) {
        const projects = state.strip?.width ? state.strip : state.picker;
        assert(projects?.width > 0 && projects.y >= state.header.y && projects.bottom <= state.header.bottom,
          `${contextLabel}: project switcher missing or outside header`);
      }
    }
    assert.equal(after.focusedToggle, true, `${contextLabel}: keyboard toggle lost focus`);
    assert.deepEqual([after.toggle.x, after.toggle.y], [before.toggle.x, before.toggle.y],
      `${contextLabel}: toggle moved across collapse/expand`);
    if (namedLibrary) assert.deepEqual(after.files, before.files, `${contextLabel}: library trigger moved across collapse/expand`);
    const expanded = after.expanded === 'true' ? after : before;
    assert(expanded.railHeading && expanded.railHeading.y >= expanded.header.bottom - 1,
      `${contextLabel}: Contents heading overlapped header`);
    if (namedLibrary) assert(expanded.projectLabel?.width >= 16, `${contextLabel}: project label is hidden`);
    if (savedPath) assert(expanded.documentLabel?.width >= 16, `${contextLabel}: saved map path is hidden`);
    if (after.header.width <= 1100 && namedLibrary) {
      const trigger = button('Projects and library');
      await trigger.click(wait);
      const open = await measure();
      assert(open.picker?.width > 0 && open.tabs.some(tab => tab.current === 'page'), `${contextLabel}: no current library in the project switcher`);
      assert.deepEqual(open.stage, after.stage, `${contextLabel}: opening library actions moved the drawing`);
      assert.equal(open.headerOverflow, 0, `${contextLabel}: open project menu overflow`);
      await page.keyboard.press('Escape');
      assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
      assert.ok(await trigger.evaluate(el => el === document.activeElement));
    }
    await toggle.focus();
    return { before, after };
  }

  await page.setViewportSize({ width: 1280, height: 800 });
  const workspaceUrl = await launch();
  // The bare root and directory selector keep every tab and the local file controls.
  await page.goto(workspaceUrl.origin + '/');
  await page.locator('.lm-project-active article[data-view-id="overview"] canvas.interactive').waitFor(wait);
  await page.locator('.lm-project-active .lm-project-strip').waitFor(wait);
  assert.equal(await page.locator('.lm-project-active .lm-project-strip button').count(), 5);
  await page.locator('.lm-project-active [data-editor-action="document"] [data-path-action="zed"]').waitFor(wait);
  await page.goto(`${workspaceUrl.origin}/?cwd=${encodeURIComponent(second)}`);
  await page.locator('.lm-project-active article[data-map-id="overview/overview.locus-map.json"] canvas.interactive').waitFor(wait);
  await page.locator('.lm-project-active .lm-project-strip').waitFor(wait);
  assert.equal(await page.locator('.lm-project-active .lm-project-strip button').count(), 5);
  assert.equal(await button('Locus Map').getAttribute('aria-current'), 'page');
  await page.goto(workspaceUrl.href);
  await page.locator('.lm-project-active article[data-view-id="overview"] canvas.interactive').waitFor(wait);
  await page.locator('.lm-project-active .lm-project-strip').waitFor(wait);
  const { before: savedBefore } = await assertAnchoredToggle('saved-map@1280');
  assert.ok(savedBefore.strip.width > 420,
    `saved-map@1280: expected wider project tabs strip (>420px) for 5 libraries, got ${savedBefore.strip.width}px`);
  assert.deepEqual(savedBefore.tabs, [
    { name: 'Forecast Service', current: 'page' },
    { name: 'Research Archive', current: null },
    { name: 'Data Engineering', current: null },
    { name: 'Locus Map', current: null },
    { name: 'Personal', current: null },
  ]);
  // Re-expand from the same keyboard position.
  await page.keyboard.press('Space');
  await page.locator('.lm-project-active aside.lm-project-navigation').waitFor(wait);
  assert.ok(await button('Toggle diagram navigation').evaluate(el => el === document.activeElement));

  // Switch to the genuine configured library named "Locus Map".
  await switchTo('Locus Map');
  await page.locator('.lm-project-active article[data-map-id="overview/overview.locus-map.json"] canvas.interactive').waitFor(wait);
  const { before: locusMapState } = await assertAnchoredToggle('locus-map@1280');
  assert.deepEqual(locusMapState.tabs.find(tab => tab.current === 'page'), { name: 'Locus Map', current: 'page' });
  assert.equal(locusMapState.projectLabel !== null, locusMapState.expanded === 'true');
  assert.equal(locusMapState.documentLabel !== null, locusMapState.expanded === 'true');

  // Resizing preserves the selection even near the end of a long list.
  await page.setViewportSize({ width: 900, height: 800 });
  await assertAnchoredToggle('locus-map@900');
  await page.setViewportSize({ width: 1280, height: 800 });

  // Switch to empty library ("Personal" opens active drawing).
  await switchTo('Personal');
  await canvas().waitFor(wait);
  const { after: sketchBeforeDraw } = await assertAnchoredToggle('sketch@1280', { savedPath: false });
  await draw('rectangle', 290, 270, 420, 360);
  await status('Unsaved changes');
  const sketchAfterDraw = await measure();
  assert.deepEqual([sketchAfterDraw.toggle.x, sketchAfterDraw.toggle.y], [sketchBeforeDraw.toggle.x, sketchBeforeDraw.toggle.y],
    'sketch@1280: save status shifted the contents toggle');
  assert.deepEqual(sketchAfterDraw.files, sketchBeforeDraw.files, 'sketch@1280: save status shifted the library trigger');

  // Switch back to Forecast Service (discarding draft) and open Tasks.
  await switchTo('Forecast Service');
  await button('Discard and open').click(wait);
  await page.locator('.lm-project-active article[data-view-id="overview"] canvas.interactive').waitFor(wait);
  await button('Tasks').click(wait);
  await page.locator('.lm-task-source').waitFor(wait);
  assert.equal(await page.locator('.lm-chain-brand').count(), 0);
  assert.deepEqual(await page.locator('article:has(.lm-task-source) .lm-project-picker option').allTextContents(),
    ['Forecast Service', 'Research Archive', 'Data Engineering', 'Locus Map', 'Personal']);
  await button('Maps').click(wait);
  await page.locator('.lm-project-active article[data-view-id="overview"] canvas.interactive').waitFor(wait);

  for (const width of [900, 480, 360, 320]) {
    await page.setViewportSize({ width, height: 800 });
    await assertAnchoredToggle(`saved-map@${width}`);
  }

  const beforeError = await measure();
  await page.locator('.lm-chain-file-input').setInputFiles({
    name: 'broken.locus-map.json', mimeType: 'application/json', buffer: Buffer.from('{'),
  });
  await page.getByText('Chain file action failed.').waitFor(wait);
  const { before: withError } = await assertAnchoredToggle('invalid-file@320');
  assert.deepEqual(withError.toggle, beforeError.toggle, 'file alert moved the toggle');
  await button('Dismiss').click(wait);

  await page.setViewportSize({ width: 480, height: 800 });
  await button('Projects and library').click(wait);
  await switchTo('Locus Map');
  await page.locator('.lm-project-active article[data-map-id="overview/overview.locus-map.json"] canvas.interactive').waitFor(wait);
  await assertAnchoredToggle('locus-map@480');
  await button('Projects and library').click(wait);
  await switchTo('Personal');
  await canvas().waitFor(wait);
  await assertAnchoredToggle('sketch@480', { savedPath: false });

  // A manually opened file replaces Contents with its own diagram list.
  await page.setViewportSize({ width: 1280, height: 800 });
  const rail = page.locator('.lm-project-active .lm-rail-toggle').first();
  if (await rail.getAttribute('aria-expanded') !== 'true') await rail.click(wait);
  await page.locator('.lm-chain-file-input').setInputFiles({
    name: 'outside.locus-map.json', mimeType: 'application/json', buffer: Buffer.from(savedMap),
  });
  await page.locator('.lm-project-active article[data-view-id="overview"]:not([data-map-id]) canvas.interactive').waitFor(wait);
  for (const name of ['New drawing', 'Refresh library']) await button(name).click({ ...wait, trial: true });

  // Empty --local library (!active without sketches).
  await page.setViewportSize({ width: 1280, height: 800 });
  const emptyViewer = await launchWorkspace({ cwd: emptyLocal, home, args: ['--local', '--port', '0'] });
  try {
    await page.goto(emptyViewer.url.href);
    await page.getByText('No saved maps found in this library.').waitFor(wait);
    await assertAnchoredToggle('empty-local@1280', { namedLibrary: false, savedPath: false });
  } finally {
    await emptyViewer.close();
  }
});
