import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import {
  DEFAULT_SKETCH_LIBRARY,
  DEFAULT_SKETCH_LIBRARY_ITEMS,
  SKETCH_LIBRARY_STORAGE_KEY,
  SKETCH_LIBRARY_STORAGE_VERSION,
  addCardTemplate,
  loadSketchLibrary,
  saveSketchLibrary,
  sketchLibraryBinding,
} from '../../src/viewer/sketchLibrary.js';
import { resolveBrowserExecutable } from '../../src/authoring/browserExecutable.mjs';
import { launchWorkspace } from '../helpers/workspace-cli.mjs';

const require = createRequire(import.meta.url);
const drawRequire = createRequire(require.resolve('@locus-forge/locus-draw/package.json'));
const wait = { timeout: 15000 };

const portableLibraryPath = new URL('../../dist/locus-map.excalidrawlib', import.meta.url);
const bundledLibraryPath = new URL('../../src/viewer/sketchLibraryDefaults.json', import.meta.url);

const browserOptions = {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' ? 'Set LOCUS_MAP_BROWSER_TESTS=1 after npm run build.' : false,
  timeout: 120000,
};

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(key, String(value)); },
    removeItem(key) { map.delete(key); },
    dump() { return Object.fromEntries(map); },
  };
}

function personalItem(id = 'personal-note-1', text = 'Personal note') {
  return {
    id,
    name: text,
    status: 'unpublished',
    created: 1796612000000,
    elements: [
      {
        id: `${id}-rect`,
        type: 'rectangle',
        x: 10,
        y: 20,
        width: 140,
        height: 80,
        angle: 0,
        strokeColor: '#1e1e1e',
        backgroundColor: '#fef3c7',
        fillStyle: 'solid',
        strokeWidth: 1,
        strokeStyle: 'solid',
        roughness: 0,
        opacity: 100,
        groupIds: [`group-${id}`],
        frameId: null,
        roundness: null,
        seed: 101,
        version: 1,
        versionNonce: 202,
        isDeleted: false,
        boundElements: [],
        updated: 1,
        link: null,
        locked: false,
      },
    ],
  };
}

test('default library contains both editable Draw templates with their authored text', async () => {
  const parsed = JSON.parse(await fs.readFile(bundledLibraryPath, 'utf8'));
  assert.equal(parsed.type, 'excalidrawlib');
  assert.equal(parsed.version, 2);
  assert.deepEqual(parsed, DEFAULT_SKETCH_LIBRARY);
  assert.deepEqual(
    DEFAULT_SKETCH_LIBRARY_ITEMS.map(item => [item.id, item.name]),
    [
      ['example-experiment-card', 'Experiment card'],
      ['example-c4-container', 'C4 · Loan API'],
    ],
  );

  const [experimentCard, c4Container] = DEFAULT_SKETCH_LIBRARY_ITEMS;
  assert.equal(experimentCard.elements.length, 25);
  for (const element of experimentCard.elements.filter(el => el.type === 'text')) {
    assert.equal(element.originalText, element.text);
    assert.doesNotMatch(element.text, /\p{Script=Cyrillic}/u);
  }
  assert.equal(new Set(experimentCard.elements.flatMap(el => el.groupIds)).size, 1);
  const experimentTexts = experimentCard.elements.filter(el => el.type === 'text').map(el => el.text);
  for (const sample of ['DRAFT', 'Experiment name', 'Hypothesis', 'What are we testing?']) {
    assert(experimentTexts.includes(sample), `Expected authored sample text: ${sample}`);
  }

  assert.equal(c4Container.elements.length, 5);
  assert.equal(new Set(c4Container.elements.flatMap(el => el.groupIds)).size, 1);
  const c4Texts = c4Container.elements.filter(el => el.type === 'text').map(el => el.text);
  assert.deepEqual(c4Texts, ['«container»', 'Loan API', '[Node.js]', 'Handles loan requests']);

  // Returned items are deep clones and cannot mutate module defaults.
  const loaded = loadSketchLibrary({ storage: memoryStorage() });
  loaded[0].elements[0].x = -9999;
  assert.notEqual(DEFAULT_SKETCH_LIBRARY_ITEMS[0].elements[0].x, -9999);
});

test('library persistence preserves personal items, remembers deleted defaults, and avoids duplicate defaults', () => {
  const storage = memoryStorage();

  // First open seeds both default templates.
  const initial = loadSketchLibrary({ storage });
  assert.deepEqual(initial.map(item => item.id), ['example-experiment-card', 'example-c4-container']);

  // Saving the initial library and reopening does not duplicate defaults.
  assert.equal(saveSketchLibrary(initial, { storage }), true);
  assert.deepEqual(
    loadSketchLibrary({ storage }).map(item => item.id),
    ['example-experiment-card', 'example-c4-container'],
  );

  // Adding a personal item and deleting one default persists across reopening.
  const custom = personalItem();
  const afterEdit = [custom, initial[1]];
  assert.equal(saveSketchLibrary(afterEdit, { storage }), true);
  const reopened = loadSketchLibrary({ storage });
  assert.deepEqual(reopened.map(item => item.id), ['personal-note-1', 'example-c4-container']);

  // Deleting every item (including all defaults) persists as an empty library.
  assert.equal(saveSketchLibrary([], { storage }), true);
  assert.deepEqual(loadSketchLibrary({ storage }), []);

  // Re-adding a personal item after clearing defaults keeps defaults deleted.
  assert.equal(saveSketchLibrary([custom], { storage }), true);
  assert.deepEqual(loadSketchLibrary({ storage }).map(item => item.id), ['personal-note-1']);

  // A genuinely new unseeded default is appended once without reviving deleted defaults or duplicating existing elements.
  const brandNewDefault = personalItem('example-new-default', 'New template');
  const duplicateByElements = {
    ...structuredClone(custom),
    id: 'example-alias-of-personal',
  };
  const upgraded = loadSketchLibrary({
    storage,
    defaults: [...DEFAULT_SKETCH_LIBRARY_ITEMS, brandNewDefault, duplicateByElements],
  });
  assert.deepEqual(upgraded.map(item => item.id), ['personal-note-1', 'example-new-default']);
});

test('unavailable and malformed stored settings fall back cleanly without throwing', () => {
  assert.deepEqual(
    loadSketchLibrary({ storage: null }).map(item => item.id),
    ['example-experiment-card', 'example-c4-container'],
  );
  assert.equal(saveSketchLibrary([], { storage: null }), false);

  const throwingStorage = {
    getItem() { throw new Error('SecurityError'); },
    setItem() { throw new Error('QuotaExceededError'); },
  };
  assert.deepEqual(
    loadSketchLibrary({ storage: throwingStorage }).map(item => item.id),
    ['example-experiment-card', 'example-c4-container'],
  );
  assert.equal(saveSketchLibrary(DEFAULT_SKETCH_LIBRARY_ITEMS, { storage: throwingStorage }), false);

  const malformedPayloads = [
    '',
    '{not-json',
    'null',
    '[]',
    '42',
    JSON.stringify({ version: 99, seededIds: [], libraryItems: [] }),
    JSON.stringify({ version: SKETCH_LIBRARY_STORAGE_VERSION, seededIds: 'bad', libraryItems: [] }),
    JSON.stringify({ version: SKETCH_LIBRARY_STORAGE_VERSION, seededIds: [], libraryItems: 'bad' }),
    JSON.stringify({
      version: SKETCH_LIBRARY_STORAGE_VERSION,
      seededIds: ['example-experiment-card', 'example-c4-container'],
      libraryItems: [{ id: 'broken', elements: [] }, { id: 'broken-el', elements: [{ id: 'x', type: 'rectangle', x: null, y: 0 }] }],
    }),
  ];

  for (const payload of malformedPayloads) {
    const storage = memoryStorage({ [SKETCH_LIBRARY_STORAGE_KEY]: payload });
    assert.deepEqual(
      loadSketchLibrary({ storage }).map(item => item.id),
      ['example-experiment-card', 'example-c4-container'],
      `Expected fallback to defaults for malformed payload: ${payload}`,
    );
  }

  // Partially corrupt list still preserves valid personal items and respects seededIds.
  const custom = personalItem();
  const partialStorage = memoryStorage({
    [SKETCH_LIBRARY_STORAGE_KEY]: JSON.stringify({
      version: SKETCH_LIBRARY_STORAGE_VERSION,
      seededIds: ['example-experiment-card', 'example-c4-container'],
      libraryItems: [custom, { id: 'corrupt-item', elements: [null] }, custom],
    }),
  });
  assert.deepEqual(loadSketchLibrary({ storage: partialStorage }).map(item => item.id), ['personal-note-1']);
});

test('library bindings augment native scenes and preserve changes made by another open editor', async () => {
  const storage = memoryStorage();
  const first = sketchLibraryBinding(null, { storage });
  const newScene = first.initialData;
  assert.deepEqual(newScene.libraryItems.map(item => item.id), ['example-experiment-card', 'example-c4-container']);

  const savedScene = { elements: [{ id: 'a' }], appState: { viewModeEnabled: true }, files: {} };
  const second = sketchLibraryBinding(savedScene, { storage });
  const merged = second.initialData;
  assert.equal(merged.elements, savedScene.elements);
  assert.equal(merged.appState, savedScene.appState);
  assert.deepEqual(merged.libraryItems.map(item => item.id), ['example-experiment-card', 'example-c4-container']);
  assert.equal('libraryItems' in savedScene, false);
  const [experiment, container] = newScene.libraryItems;
  const a = personalItem('one'), b = personalItem('two');
  await first.onLibraryChange(first.initialData.libraryItems);
  await first.onLibraryChange([a, container]);
  await second.onLibraryChange(second.initialData.libraryItems.map(item => ({ ...item, created: 1 })));
  assert.deepEqual(loadSketchLibrary({ storage }).map(item => item.id), [a.id, container.id]);
  await second.onLibraryChange([b, ...[experiment, container].map(item => ({ ...item, created: 1 }))]);
  assert.deepEqual(loadSketchLibrary({ storage }).map(item => item.id), [b.id, container.id, a.id]);
});

test('browser: official Excalidraw Library inserts two independent groups, binds an arrow to C4, saves, reopens, and persists edits across reloads', browserOptions, async t => {
  assert.deepEqual(JSON.parse(await fs.readFile(portableLibraryPath, 'utf8')), DEFAULT_SKETCH_LIBRARY);
  const root = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'map-sketch-library-browser-')));
  const home = join(root, 'home');
  const maps = join(home, '.locus-map', 'maps');
  await fs.mkdir(home);

  let viewer, browser;
  t.after(async () => {
    try { await browser?.close(); }
    finally {
      try { await viewer?.close(); }
      finally { await fs.rm(root, { recursive: true, force: true }); }
    }
  });

  const launch = async () => {
    await viewer?.close();
    viewer = await launchWorkspace({ cwd: root, home });
    return viewer.url;
  };

  const { chromium } = drawRequire('playwright-core');
  const executablePath = (await resolveBrowserExecutable()).path;
  browser = await chromium.launch({ executablePath, args: ['--disable-gpu', '--use-mock-keychain'] });
  const context = await browser.newContext({ viewport: { width: 1440, height: 950 } });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', error => {
    pageErrors.push(error.message);
    t.diagnostic(error.stack);
  });

  const active = () => page.locator('.lm-project-active');
  const canvas = () => active().locator('.lm-sketch-canvas canvas.interactive');
  const button = name => page.getByRole('button', { name, exact: true });
  const libraryItems = () => active().locator('.library-unit:not(.library-unit--skeleton):not(:has(.library-unit__adder))');

  async function openLibrary() {
    const sidebar = active().locator('.default-sidebar');
    if (await sidebar.count() === 0) {
      await active().locator('.sidebar-trigger').first().click(wait);
      await sidebar.waitFor(wait);
    }
  }

  async function closeLibrary() {
    const sidebar = active().locator('.default-sidebar');
    if (await sidebar.count() > 0) {
      await sidebar.locator('.sidebar__close').first().click(wait);
      await sidebar.waitFor({ state: 'detached', ...wait });
    }
  }

  async function waitLibraryCount(expected) {
    await page.waitForFunction(count => {
      const scope = document.querySelector('.lm-project-active');
      if (!scope) return false;
      const units = [...scope.querySelectorAll('.library-unit:not(.library-unit--skeleton)')]
        .filter(el => !el.querySelector('.library-unit__adder'));
      return units.length === count;
    }, expected, wait);
  }

  const firstUrl = await launch();
  await page.goto(firstUrl.href);
  await canvas().waitFor(wait);

  // 1. Official Excalidraw Library exposes both default templates on first open.
  await openLibrary();
  await waitLibraryCount(2);
  assert.equal(await libraryItems().count(), 2);

  // 2. Insert two independent copies of the experiment card and one C4 container.
  await libraryItems().nth(0).locator('.library-unit__dragger').click(wait);
  await closeLibrary();
  const bounds = await canvas().boundingBox();
  const cx = bounds.x + bounds.width / 2;
  const cy = bounds.y + bounds.height / 2;

  // Move first experiment card up-left so the second insertion is clearly separated.
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx - 320, cy - 180, { steps: 10 });
  await page.mouse.up();
  await page.keyboard.press('Escape');

  await openLibrary();
  await libraryItems().nth(0).locator('.library-unit__dragger').click(wait);
  await closeLibrary();
  // Move second experiment card down-left.
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx - 320, cy + 200, { steps: 10 });
  await page.mouse.up();
  await page.keyboard.press('Escape');

  // Insert C4 container at canvas center and leave it there so its center is known.
  await openLibrary();
  await libraryItems().nth(1).locator('.library-unit__dragger').click(wait);
  await closeLibrary();
  await page.keyboard.press('Escape');

  // 3. Draw an arrow connecting into the left edge of the inserted C4 container rectangle (clear of inner text).
  await active().getByTestId('toolbar-arrow').locator('..').click(wait);
  await page.mouse.move(cx - 190, cy - 20);
  await page.mouse.down();
  await page.mouse.move(cx - 72, cy - 20, { steps: 15 });
  await page.mouse.up();
  await page.keyboard.press('Escape');

  // 4. Save the drawing and verify the saved .excalidraw file on disk.
  const dirtyStatus = active().locator('.lm-chain-header .lm-save-status[data-dirty]');
  await dirtyStatus.waitFor(wait);
  assert.equal(await dirtyStatus.textContent(), 'Unsaved changes');
  page.once('dialog', dialog => dialog.accept('Library Sketch'));
  await button('Save drawing').click(wait);
  await page.getByText('Saved', { exact: true }).waitFor(wait);

  const sketchFile = join(maps, 'Library Sketch', 'Library Sketch.excalidraw');
  const saved = JSON.parse(await fs.readFile(sketchFile, 'utf8'));
  const live = saved.elements.filter(el => !el.isDeleted);

  const byGroup = new Map();
  for (const el of live) {
    for (const gid of el.groupIds ?? []) {
      byGroup.set(gid, [...(byGroup.get(gid) ?? []), el]);
    }
  }
  const experimentGroups = [...byGroup.entries()].filter(([, els]) => els.some(el => el.type === 'text' && el.text === 'Experiment name'));
  assert.equal(experimentGroups.length, 2, 'Expected two independent inserted experiment card groups.');
  assert.notEqual(experimentGroups[0][0], experimentGroups[1][0], 'The two experiment card groups must have distinct groupIds.');
  assert.equal(experimentGroups[0][1].length, 25);
  assert.equal(experimentGroups[1][1].length, 25);
  const firstIds = new Set(experimentGroups[0][1].map(el => el.id));
  assert(experimentGroups[1][1].every(el => !firstIds.has(el.id)), 'The two experiment card groups must have distinct element IDs.');

  const c4Groups = [...byGroup.entries()].filter(([, els]) => els.some(el => el.type === 'text' && el.text === 'Loan API'));
  assert.equal(c4Groups.length, 1, 'Expected one inserted C4 container group.');
  const c4Rect = c4Groups[0][1].find(el => el.type === 'rectangle');
  assert(c4Rect, 'C4 container group must contain its rectangle shape.');
  const arrow = live.find(el => el.type === 'arrow');
  assert(arrow, 'Expected drawn arrow element.');
  assert.equal(arrow.endBinding?.elementId, c4Rect.id, 'Arrow must bind to the inserted C4 container rectangle.');
  assert(
    (c4Rect.boundElements ?? []).some(binding => binding.id === arrow.id && binding.type === 'arrow'),
    'C4 container rectangle must record the bound arrow.',
  );

  // The new drawing is at 100% zoom. The last inserted group was centered in the canvas.
  const titles = experimentGroups.map(([, group]) => group.find(el => el.text === 'Experiment name'));
  const title = titles[0];
  const titleX = cx + title.x + title.width / 2 - (c4Rect.x + c4Rect.width / 2);
  const titleY = cy + title.y + title.height / 2 - (c4Rect.y + c4Rect.height / 2);
  await active().getByTestId('toolbar-selection').locator('..').click(wait);
  await page.mouse.dblclick(titleX, titleY);
  const input = active().locator('textarea.excalidraw-wysiwyg');
  if (!await input.count()) await page.mouse.dblclick(titleX, titleY);
  await input.waitFor(wait);
  assert.equal(await input.inputValue(), title.text);
  await input.fill('Revised experiment');
  await page.keyboard.press('Escape');
  await button('Save drawing').click(wait);
  await page.getByText('Saved', { exact: true }).waitFor(wait);

  // 5. Reopen the saved drawing on the same origin (preserving localStorage) and verify it loads cleanly.
  await page.reload();
  await button('Library Sketch').click(wait);
  await active().getByRole('region', { name: 'Library Sketch', exact: true }).waitFor(wait);
  const download = page.waitForEvent('download');
  await button('Download a copy').click(wait);
  const reopened = JSON.parse(await fs.readFile(await (await download).path(), 'utf8')).elements;
  assert.deepEqual(titles.map(label => reopened.find(el => el.id === label.id).text), ['Revised experiment', 'Experiment name']);
  assert.equal(reopened.find(el => el.id === arrow.id).endBinding.elementId, c4Rect.id);
  await button('Edit').click(wait);
  await openLibrary();
  await waitLibraryCount(2);

  // 6. Add a personal item to the native library, delete one default, and verify persistence across reload.
  await closeLibrary();
  await active().getByTestId('toolbar-ellipse').locator('..').click(wait);
  await page.mouse.move(bounds.x + 880, bounds.y + 180);
  await page.mouse.down();
  await page.mouse.move(bounds.x + 980, bounds.y + 250, { steps: 10 });
  await page.mouse.up();

  await openLibrary();
  await active().locator('.library-unit:has(.library-unit__adder) .library-unit__dragger').click({ ...wait, force: true });
  await waitLibraryCount(3);

  // Select the first default item (index 1, after the newly prepended personal item) and remove it via Excalidraw's menu.
  await libraryItems().nth(1).hover();
  await libraryItems().nth(1).locator('.library-unit__checkbox').click(wait);
  await active().locator('.library-menu-dropdown-container--in-heading button').click(wait);
  await page.getByRole('button', { name: /^Remove$/i }).click(wait);
  await page.getByRole('button', { name: /Confirm/i }).click(wait);
  await waitLibraryCount(2);

  // Reload and verify the personal item survives, the deleted default stays deleted, and no duplicate default appears.
  await page.reload();
  await button('New drawing').click(wait);
  await canvas().waitFor(wait);
  await openLibrary();
  await waitLibraryCount(2);

  const persistedIds = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).libraryItems.map(item => item.id), SKETCH_LIBRARY_STORAGE_KEY);
  assert.equal(persistedIds.length, 2);
  assert(!persistedIds.includes('example-experiment-card'), 'Deleted default must not reappear after reload.');
  assert(persistedIds.includes('example-c4-container'), 'Remaining default must persist without duplication.');
  assert(persistedIds.some(id => id !== 'example-c4-container'), 'Personal item must persist across reload.');

  // 7. Reset library (delete all items including remaining default) and verify empty library persists across reload.
  await active().locator('.library-menu-dropdown-container--in-heading button').click(wait);
  await page.getByRole('button', { name: /Reset library/i }).click(wait);
  await page.getByRole('button', { name: /Confirm/i }).click(wait);
  await waitLibraryCount(0);

  await page.reload();
  await button('New drawing').click(wait);
  await canvas().waitFor(wait);
  await openLibrary();
  await waitLibraryCount(0);

  // 8. Malformed stored setting recovers gracefully back to the two default templates.
  await page.evaluate(key => localStorage.setItem(key, '{malformed-json'), SKETCH_LIBRARY_STORAGE_KEY);
  await page.reload();
  await button('New drawing').click(wait);
  await canvas().waitFor(wait);
  await openLibrary();
  await waitLibraryCount(2);

  // One damaged personal item must not erase a healthy item on native initialization.
  const healthy = personalItem('keep-this-note');
  const damaged = personalItem('broken-arrow');
  Object.assign(damaged.elements[0], { type: 'arrow', points: [null, [1, 2]] });
  const record = { version: 1, seededIds: DEFAULT_SKETCH_LIBRARY_ITEMS.map(item => item.id), libraryItems: [damaged, healthy] };
  await page.evaluate(([key, value]) => localStorage.setItem(key, JSON.stringify(value)), [SKETCH_LIBRARY_STORAGE_KEY, record]);
  await page.reload();
  await button('New drawing').click(wait);
  await canvas().waitFor(wait);
  await openLibrary();
  await waitLibraryCount(1);
  const retained = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).libraryItems, SKETCH_LIBRARY_STORAGE_KEY);
  assert(retained.some(item => item.id === healthy.id));

  assert.deepEqual(pageErrors, [], 'Browser session must run without page errors.');
});


test('only a detached, blank card enters the shared personal palette', async () => {
  const storage = memoryStorage();
  const [first, second] = DEFAULT_SKETCH_LIBRARY_ITEMS;
  const personal = personalItem();
  saveSketchLibrary([personal, second], { storage });
  const prior = sketchLibraryBinding(null, { storage });
  await prior.onLibraryChange(prior.initialData.libraryItems);
  const frame = { ...personal.elements[0], id: 'private-frame', groupIds: ['private-group'],
    customData: { locusMap: { kind: 'node', role: 'shape', semanticId: 'private-id' }, source: 'private-file' },
    boundElements: [{ type: 'arrow', id: 'private-arrow' }] };
  const text = { ...frame, type: 'text', x: 22, y: 65, id: 'private-label', text: 'private content', originalText: 'private content',
    customData: { locusMap: { ...frame.customData.locusMap, role: 'part' } },
    fontSize: 18, lineHeight: 1.25, fontFamily: 2, containerId: frame.id };
  const card = [frame, text, { type: 'arrow', id: 'private-arrow' }];
  const before = structuredClone(card);
  const interrupted = memoryStorage(storage.dump());
  const get = interrupted.getItem;
  let reads = 0;
  interrupted.getItem = key => {
    if (++reads > 1) throw new Error('Storage disappeared');
    return get(key);
  };
  assert.equal(await addCardTemplate(card, 'private-id', { storage: interrupted }), 'added');
  assert.equal(reads, 1);
  assert.deepEqual(JSON.parse(get(SKETCH_LIBRARY_STORAGE_KEY)).libraryItems[1], personal);
  assert.equal(await addCardTemplate(card, 'private-id', { storage }), 'added');
  assert.equal(await addCardTemplate(card, 'private-id', { storage }), 'duplicate');
  const moved = card.map(part => ({ ...part, x: part.x + 7.2, y: part.y + 7.2 }));
  assert.equal(await addCardTemplate(moved, 'private-id', { storage }), 'duplicate');
  const [template, retained] = loadSketchLibrary({ storage });
  assert.deepEqual(retained, personal);
  assert.deepEqual(card, before);
  assert.doesNotMatch(JSON.stringify(template), /private|locusMap|customData/);
  assert.equal(template.elements.length, 2);
  assert.equal(template.elements[0].groupIds[0], template.elements[1].groupIds[0]);
  assert.equal(template.elements[1].text, 'Title');
  await prior.onLibraryChange([personalItem('new-item'), ...prior.initialData.libraryItems]);
  const current = loadSketchLibrary({ storage });
  assert.ok(current.some(item => item.id === template.id));
  assert.ok(!current.some(item => item.id === first.id));
  assert.equal(await addCardTemplate([], 'private-id', { storage }), 'unsupported');
  assert.equal(await addCardTemplate(card, 'private-id', { storage: null }), 'failed');
  const broken = memoryStorage({ [SKETCH_LIBRARY_STORAGE_KEY]: 'unreadable' });
  assert.equal(await addCardTemplate(card, 'private-id', { storage: broken }), 'failed');
  assert.equal(broken.getItem(SKETCH_LIBRARY_STORAGE_KEY), 'unreadable');
});
