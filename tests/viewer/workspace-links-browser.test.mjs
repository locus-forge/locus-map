import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { projectView } from '../../src/adapter/chain.js';
import { resolveBrowserExecutable } from '../../src/authoring/browserExecutable.mjs';
import { saveChainBundle } from '../../src/bundle/chain.js';
import { sceneFor } from '../adapter/helpers.js';
import { documentText } from '../fixtures/document.mjs';
import { launchWorkspace } from '../helpers/workspace-cli.mjs';

const require = createRequire(import.meta.url);
const drawRequire = createRequire(require.resolve('@locus-forge/locus-draw/package.json'));
const cli = fileURLToPath(new URL('../../scripts/locus-map.mjs', import.meta.url));
const architecture = ['system-architecture', 'build-and-edit-sequence', 'save-and-admission', 'workspace-and-surfaces', 'workflow-ownership'];
const pagePath = id => id === 'main' ? 'main/main.locus-map.json' : `architecture/${id}/${id}.locus-map.json`;

async function libraries(base) {
  const home = join(base, 'home');
  const config = join(home, '.locus-map', 'projects.toml');
  const cwd = join(base, 'source');
  const library = join(cwd, '.locus-map');
  const examples = new URL('../../.locus-map/', import.meta.url);
  for (const id of ['main', ...architecture]) {
    const file = pagePath(id);
    await fs.mkdir(join(library, file, '..'), { recursive: true });
    await fs.copyFile(new URL(file, examples), join(library, file));
  }
  await fs.copyFile(new URL('locus-map.toml', examples), join(library, 'locus-map.toml'));
  await fs.mkdir(join(cwd, 'docs'));
  await fs.copyFile(new URL('../docs/SCENE-ADAPTER.md', examples), join(cwd, 'docs/SCENE-ADAPTER.md'));
  await fs.mkdir(join(home, '.locus-map'), { recursive: true });
  await fs.writeFile(config, `[[projects]]
name = "Personal"
folder = "../../personal"
[[projects]]
name = "Locus Map"
folder = "../../source/.locus-map"
source_root = "../../source"
`);
  const topic = join(base, 'personal', 'parent');
  const draft = join(topic, 'drafts', 'alternate');
  await fs.mkdir(draft, { recursive: true });
  await fs.writeFile(join(topic, 'parent.locus-map.json'), await documentText());
  const fixture = async name => JSON.parse(await fs.readFile(new URL('../fixtures/chain/' + name + '.json', import.meta.url)));
  const model = await fixture('model'), chain = await fixture('chain');
  const scenes = Object.fromEntries(chain.views.map(({ id }) => [id, sceneFor(projectView(model, chain, id))]));
  await fs.writeFile(join(draft, 'alternate.locus-map.json'), await saveChainBundle({ model, chain, scenes, assets: {} }));
  return { cwd, home, config };
}

test('viewer links open the selected page with every project tab, including after restart', {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' || typeof process.getuid !== 'function',
  timeout: 150_000,
}, async t => {
  const base = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'map-bookmarks-')));
  let browser, viewer, context;
  t.after(async () => {
    await viewer?.close();
    await context?.close();
    await browser?.close();
    await fs.rm(base, { recursive: true, force: true });
  });
  const { cwd, home, config } = await libraries(base);
  // Isolate editor dispatch from installed applications, including the restarted workspace.
  const oldPath = process.env.PATH;
  for (const name of ['zed', 'code', 'pycharm']) {
    await fs.writeFile(join(base, name), '#!/bin/sh\nprintf "%s\\n" "$0" "$@" > "${0%/*}/opened"\n', { mode: 0o700 });
  }
  process.env.PATH = base + ':' + oldPath;
  t.after(() => { process.env.PATH = oldPath; });
  viewer = await launchWorkspace({ cwd, home });
  const { origin, port } = viewer.url;
  browser = await drawRequire('playwright-core').chromium.launch({
    executablePath: (await resolveBrowserExecutable()).path,
    args: ['--disable-gpu', '--use-mock-keychain'],
  });
  context = await browser.newContext({ viewport: { width: 1360, height: 900 } });
  // Keep the OS clipboard untouched while exercising the real Copy actions.
  await context.addInitScript(() => {
    let value;
    Object.defineProperty(navigator, 'clipboard', { value: {
      writeText: async text => { value = text; }, readText: async () => value,
    } });
  });
  context.setDefaultTimeout(12000);
  const page = await context.newPage();
  const active = page.locator('.lm-project-active > .lm-project-active');
  const button = (scope, name) => scope.getByRole('button', { name, exact: true });
  const current = (scope, id) => scope.locator(`[data-target-map-id="${pagePath(id)}"][aria-current="page"]`).waitFor();
  const clipboard = scope => scope.evaluate(() => navigator.clipboard.readText());
  await page.goto(viewer.url.href);
  await current(active, 'main');
  const insets = await active.locator('.lm-project-navigation').evaluate(rail => {
    const inset = element => element.getBoundingClientRect().left - rail.getBoundingClientRect().left;
    return {
      heading: inset(rail.querySelector('h2')),
      titles: [...rail.querySelectorAll('.lm-tree-title-row strong')].map(inset),
    };
  });
  assert.equal(insets.titles.length, architecture.length + 1);
  assert.ok(insets.heading <= 14 && insets.titles[0] === insets.heading,
    'main/ aligns with the heading without reserving a disclosure column');
  assert.ok(insets.titles.slice(1).every(left => left === insets.heading + 12),
    'topics inside architecture/ share one extra indent even without an architecture page');
  assert.equal(await active.locator('.lm-rail-root').innerText(), '.locus-map/');
  assert.deepEqual(await active.locator('.lm-project-strip button').allTextContents(), ['Personal', 'Locus Map']);
  assert.equal(new URL(page.url()).hash, '');
  await button(active, 'Viewer settings').click();
  const settings = active.getByRole('dialog', { name: 'Viewer settings' });
  assert.equal(await settings.locator('.lm-vs-project').count(), 2);
  await settings.locator('.lm-vs-path-row [data-path-action="copy"]').click();
  await settings.getByRole('status').waitFor();
  assert.equal(await clipboard(page), config);
  assert.equal(await settings.locator('.lm-vs-project-current [data-path-action="editor"]').count(), 2);
  assert.equal(await settings.locator('.lm-vs-project-current [data-path-action="reveal"]').count(), 2);
  const editor = settings.getByRole('combobox', { name: 'Open in', exact: true });
  await editor.selectOption('vscode');
  const [configOpen] = await Promise.all([
    page.waitForResponse(r => new URL(r.url()).pathname === '/api/runtime/editor'),
    button(settings.locator('.lm-vs-path-row'), 'Open in VS Code').click(),
  ]);
  assert.equal(configOpen.status(), 200);
  assert.equal(await fs.readFile(join(base, 'opened'), 'utf8'), join(base, 'code') + '\n' + config + '\n');
  await button(settings, 'Copy project link for Personal').click();
  await settings.getByText('Project link copied.').waitFor();
  assert.equal(await clipboard(page), origin + '/?tab=Personal&exact=1');
  await page.keyboard.press('Escape');

  const shared = await context.newPage();
  const publicStage = shared.locator('.lm-project-active > .lm-project-active');
  const projectLabel = publicStage.locator('[data-editor-action="project"] .lm-location-name');
  async function checkLink() {
    await button(publicStage, 'Viewer settings').waitFor();
    if (!await projectLabel.isVisible()) await button(publicStage, 'Toggle diagram navigation').click();
    await publicStage.locator('[data-editor-action="document"] [data-path-action="editor"]').waitFor();
    assert.deepEqual(await publicStage.locator('.lm-project-strip button').allTextContents(), ['Personal', 'Locus Map']);
    assert.equal(await publicStage.locator('.lm-project-strip [aria-current]').innerText(), 'Locus Map');
    assert.equal(await projectLabel.innerText(), 'Locus Map');
    assert.equal(await button(publicStage, 'Save chain file').isDisabled(), true);
    assert.equal(new URL(shared.url()).hash, '');
    assert.doesNotMatch(await publicStage.innerText(), /Shared link|All projects|operator launch address/);
  }
  for (const query of ['', '?cwd=' + encodeURIComponent(cwd), '?tab=Locus+Map']) {
    await shared.goto(origin + '/' + query);
    await current(publicStage, 'main');
    await checkLink();
  }
  const mapAction = scope => scope.locator('[data-editor-action="document"] [data-path-action="editor"]');
  assert.match(await mapAction(publicStage).getAttribute('aria-label'), /Open active JSON in VS Code/);
  const [mapOpen] = await Promise.all([
    shared.waitForResponse(r => new URL(r.url()).pathname === '/api/project/editor'),
    mapAction(publicStage).click(),
  ]);
  assert.equal(mapOpen.status(), 200);
  assert.equal(await fs.readFile(join(base, 'opened'), 'utf8'), join(base, 'code') + '\n' + join(cwd, '.locus-map', pagePath('main')) + '\n');
  await button(active, 'Viewer settings').click();
  await editor.selectOption('pycharm');
  await page.keyboard.press('Escape');
  await publicStage.getByRole('button', { name: /Open active JSON in PyCharm/ }).waitFor();
  await publicStage.getByRole('button', { name: /Open source project in PyCharm/ }).waitFor();
  const original = new URL('/', origin);
  original.search = new URLSearchParams({ tab: 'Locus Map', map: pagePath(architecture[0]), view: architecture[0], node: 'viewer' });
  await shared.goto(original.href);
  await publicStage.locator('.lm-located-node[data-node-id="viewer"]').waitFor();
  await checkLink();
  await publicStage.locator('summary[aria-label="Options"]').click();
  await publicStage.getByLabel('Inspect a diagram item').selectOption('node:admission');
  await publicStage.locator('summary[aria-label="Options"]').click();
  await publicStage.locator('.lm-inspector').waitFor();
  await publicStage.locator('summary[aria-label="Share saved diagram"]').click();
  await publicStage.getByText('Card · Semantic admission').waitFor();
  const bookmarks = {};
  for (const scope of ['project', 'map', 'view', 'card']) {
    await button(publicStage, 'Copy ' + scope + ' link').click();
    await publicStage.getByText(new RegExp('^' + scope + ' link copied', 'i')).waitFor();
    const link = new URL(await clipboard(shared));
    assert.equal(link.origin, origin);
    assert.equal(link.hash, '');
    assert.deepEqual(Object.fromEntries(link.searchParams), {
      tab: 'Locus Map', exact: '1', ...(scope !== 'project' && { map: pagePath(architecture[0]) }),
      ...(['view', 'card'].includes(scope) && { view: architecture[0] }), ...(scope === 'card' && { node: 'admission' }),
    });
    bookmarks[scope] = link.href;
  }
  await publicStage.locator('summary[aria-label="Share saved diagram"]').click();
  await viewer.close();
  viewer = await launchWorkspace({ cwd, home, args: ['--port', port] });
  await button(active, 'Viewer settings').click();
  await page.getByText(/The viewer restarted/).waitFor();
  await page.keyboard.press('Escape');
  for (const [scope, url] of Object.entries(bookmarks)) {
    await shared.goto(url);
    await current(publicStage, scope === 'project' ? 'main' : architecture[0]);
    await checkLink();
  }
  await publicStage.locator('.lm-located-node[data-node-id="admission"]').waitFor();
  const cardUrl = shared.url();
  await button(publicStage, 'Personal').click();
  await publicStage.locator('[data-map-id="parent/parent.locus-map.json"]').waitFor();
  assert.equal(await button(publicStage, 'Save chain file').isDisabled(), true);
  assert.equal(await publicStage.locator('.lm-project-strip [aria-current]').innerText(), 'Personal');
  assert.equal(await projectLabel.innerText(), 'Personal');
  assert.equal(await publicStage.locator('.lm-rail-root').innerText(), 'personal/');
  await shared.goBack();
  await publicStage.locator('.lm-located-node[data-node-id="admission"]').waitFor();
  assert.equal(shared.url(), cardUrl);
  await shared.reload();
  await publicStage.locator('.lm-located-node[data-node-id="admission"]').waitFor();
  await checkLink();
  await button(publicStage, 'Viewer settings').click();
  assert.equal(await publicStage.locator('.lm-vs-project').count(), 2);
  await shared.keyboard.press('Escape');

  // The explicit CLI resume command still accepts an ordinary address.
  const result = await promisify(execFile)(process.execPath, [cli, 'view', '--resume', shared.url()], { cwd, env: { ...process.env, HOME: home } });
  // Pasting the private URL into the same public page must trigger a new launch.
  await page.goto(bookmarks.card);
  await button(active, 'Viewer settings').waitFor();
  assert.equal(page.url(), shared.url());
  await page.goto(result.stdout.trim());
  await active.locator('.lm-located-node[data-node-id="admission"]').waitFor();
  await button(active, 'Viewer settings').waitFor();
  assert.equal(new URL(page.url()).hash, '');
  assert.equal(page.url(), shared.url());
  assert.equal(await button(active, 'Save chain file').isDisabled(), true);
  assert.deepEqual(await active.locator('.lm-project-strip button').allTextContents(), ['Personal', 'Locus Map']);
  if (!await active.locator('.lm-document-location').isVisible()) await button(active, 'Toggle diagram navigation').click();
  await active.locator('[data-editor-action="document"] [data-path-action="editor"]').waitFor();
  assert.equal(await button(active, 'Toggle diagram navigation').innerText(), '');
  assert.equal(await active.locator('.lm-page-steps, [aria-label="Previous page"], [aria-label="Next page"]').count(), 0);
  await button(active, 'Inspect card').click();
  const saveLayout = active.locator('.lm-inspector-top button[aria-label="Save layout to library"]');
  await saveLayout.waitFor();
  assert.equal(await saveLayout.getAttribute('title'), 'Save layout to library');
  assert.equal(await active.locator('.lm-card-library').count(), 0);
  await saveLayout.click();
  await active.getByText(/Card layout saved/).waitFor();
  await button(active, 'Edit').click();
  assert.equal(await saveLayout.count(), 0);
  await button(active, 'View').click();
  for (const id of ['main', ...architecture]) {
    await active.locator(`[data-target-map-id="${pagePath(id)}"]`).click();
    await current(active, id);
    assert.equal(new URL(page.url()).searchParams.get('view'), id);
  }
  await page.goBack();
  await current(active, architecture.at(-2));
  await button(active, 'Personal').click();
  await active.locator('[data-map-id="parent/parent.locus-map.json"]').waitFor();
  await button(active, 'Expand all').click();
  await active.locator('[data-target-view-id="support-components"]').click();
  await active.locator('[data-view-id="support-components"]').waitFor();
  assert.ok(await active.locator('[data-draft="true"] [aria-current="page"]').count());
  await button(active, 'Locus Map').click();
  await current(active, architecture.at(-2));
  await page.setViewportSize({ width: 390, height: 820 });
  const toggle = button(active, 'Toggle diagram navigation');
  const before = await toggle.boundingBox();
  await toggle.click();
  await active.getByRole('navigation', { name: 'Contents' }).waitFor({ state: 'hidden' });
  assert.deepEqual(await toggle.boundingBox(), before);
  await toggle.click();
  await current(active, architecture.at(-2));
  await checkLink();
  await shared.goto(origin + '/?tab=Retired&exact=1');
  await shared.getByText('Requested project tab not found').waitFor();
  assert.deepEqual(await shared.locator('.lm-project-strip button').allTextContents(), ['Personal', 'Locus Map']);
  await button(shared.locator('.lm-project-strip'), 'Personal').click();
  await publicStage.locator('[data-map-id="parent/parent.locus-map.json"]').waitFor();
  // Tabs may arrive before the catalog for an invalid address. A later
  // selection must keep its own tree and must not inherit the old error.
  const invalidLink = origin + '/?tab=Locus+Map&exact=1&map=../outside';
  const held = Promise.withResolvers();
  const release = Promise.withResolvers();
  await shared.route(url => url.pathname === '/api/project', async route => {
    const response = await route.fetch();
    held.resolve(route.request());
    await release.promise;
    await route.fulfill({ response });
  }, { times: 1 });
  await shared.goto(invalidLink);
  const delayed = await held.promise;
  await button(shared.locator('.lm-project-strip'), 'Personal').click();
  await publicStage.locator('[data-map-id="parent/parent.locus-map.json"]').waitFor();
  release.resolve();
  await (await delayed.response())?.finished();
  await shared.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(await publicStage.locator('.lm-project-strip [aria-current]').innerText(), 'Personal');
  assert.equal(await publicStage.locator('[data-target-map-id="parent/parent.locus-map.json"][aria-current="page"]').count(), 1);
  assert.doesNotMatch(await shared.locator('body').innerText(), /This map address is invalid/);

  await shared.goto(invalidLink);
  await shared.getByText(/This map address is invalid/).waitFor();
  assert.equal(await publicStage.locator('[data-map-id]').count(), 0);
  await shared.getByRole('navigation', { name: 'Contents' }).waitFor();
  await shared.goto(origin + '/?tab=Locus+Map&map=architecture');
  await publicStage.getByText('Choose a map in this folder').waitFor();
  assert.equal(await publicStage.locator('[data-choice-map-id]').count(), 5);
  await shared.goto(bookmarks.card.replace('node=admission', 'node=gone'));
  await publicStage.getByText(/Card "gone" is missing/).waitFor();
  await current(publicStage, architecture[0]);
});
