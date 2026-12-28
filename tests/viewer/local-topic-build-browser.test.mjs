import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { resolveBrowserExecutable } from '../../src/authoring/browserExecutable.mjs';
import { plantumlAvailable } from '../../src/authoring/plantumlSyntax.js';
import { startMapViewer } from '../../scripts/lib/map-viewer-server.mjs';
import { readWorkspaceRegistry } from '../../scripts/lib/project-registry.mjs';
import { installSuiteStateDir } from '../helpers/local-state.mjs';

await installSuiteStateDir();

const require = createRequire(import.meta.url);
const drawRequire = createRequire(require.resolve('@locus-forge/locus-draw/package.json'));

test('Build runs a draft generator on demand and opens only a verified map on its current page', {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' && 'Run after npm run build with LOCUS_MAP_BROWSER_TESTS=1.',
  timeout: 180_000,
}, async t => {
  const base = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'local-map-build-')));
  const home = join(base, 'home');
  const cwd = join(base, 'repo');
  const lib = join(cwd, '.locus-map');
  let viewer, browser;
  t.after(async () => {
    await Promise.all([browser?.close(), viewer?.close({ force: true })]);
    await fs.rm(base, { recursive: true, force: true });
  });
  await fs.mkdir(join(home, '.locus-map'), { recursive: true });
  await fs.writeFile(join(home, '.locus-map', 'projects.toml'),
    `[[projects]]\nname = "Demo"\nfolder = ${JSON.stringify(lib)}\nsource_root = ${JSON.stringify(cwd)}\n`);
  const billing = 'billing-and-reconciliation';
  const generator = 'experiment-reader';
  const folder = name => name === generator ? `${billing}/drafts/${name}` : name;
  for (const name of [billing, generator, 'failed', 'sample', 'swap']) await fs.mkdir(join(lib, folder(name)), { recursive: true });
  const marker = "import { appendFileSync } from 'node:fs'; appendFileSync(new URL('./runs', import.meta.url), 'run');";
  await fs.writeFile(join(lib, billing, billing + '.mjs'), `${marker}
    export default {
      schemaVersion: 1, id: 'billing', title: 'Billing overview', profile: 'editorial-v5',
      nodes: [{ id: 'ledger', label: 'Ledger', kind: 'component', body: 'Records the settled amount' }],
      relations: [], layout: { mode: 'auto' },
    };`);
  const original = await fs.readFile(join(lib, billing, billing + '.mjs'), 'utf8');
  await fs.writeFile(join(lib, 'swap', 'swap.mjs'), original.replace('Billing overview', 'Initial billing'));
  await fs.mkdir(join(lib, folder(generator), 'materials'));
  await fs.writeFile(join(lib, folder(generator), generator + '.mjs'), `${marker}
    import { createRequire } from 'node:module';
    import { writeFileSync } from 'node:fs';
    const { Scene } = createRequire(import.meta.url)('@locus-forge/locus-draw');
    if (!Scene || process.cwd() !== ${JSON.stringify(cwd)}) throw new Error('Missing project context');
    writeFileSync(new URL('materials/new.html', import.meta.url), '<p>Generated</p>');`);
  await fs.writeFile(join(lib, folder(generator), 'materials', 'experiments.html'), '<h1>Existing report</h1>');
  await fs.writeFile(join(lib, folder(generator), 'materials', generator + '.excalidraw'), '{}');
  await fs.writeFile(join(lib, 'failed', 'failed.mjs'), 'export default () => { throw new Error("internal details"); };');
  await fs.writeFile(join(lib, 'sample', 'sample.puml'), `@startuml sample
!include <C4/C4_Component>
!include locus-map.puml
LM_Language(en)
LM_Profile("c4-reference-v1")
title Sample diagram
Component(one, "Viewer", "Local", "Opens a saved map")
@enduml`);

  const registry = await readWorkspaceRegistry(cwd, join(home, '.locus-map', 'projects.toml'));
  viewer = await startMapViewer({ registry });
  browser = await drawRequire('playwright-core').chromium.launch({
    executablePath: (await resolveBrowserExecutable()).path, args: ['--disable-gpu', '--use-mock-keychain'],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 850 } });
  await page.addInitScript(() => {
    let copied;
    Object.defineProperty(navigator, 'clipboard', { value: {
      writeText: async text => { copied = text; }, readText: async () => copied,
    } });
  });
  page.setDefaultTimeout(20000);
  page.on('pageerror', error => t.diagnostic(error.stack));
  const active = page.locator('.lm-project-active > .lm-project-active');
  const panel = active.locator('.lm-unbuilt-panel');
  const build = panel.getByRole('button', { name: 'Build', exact: true });
  const id = name => `${folder(name)}/${name}.locus-map.json`;
  const row = name => active.locator(`nav[aria-label="Contents"] [data-target-map-id="${id(name)}"]`).first();
  const select = async name => {
    await row(name).click();
    await active.locator(`[data-unbuilt-topic="${id(name)}"]`).waitFor();
  };
  const posts = [];
  page.on('request', request => {
    if (new URL(request.url()).pathname === '/api/project/build') posts.push(request);
  });
  await page.goto(viewer.url);
  await active.locator('.lm-tree-destination').first().waitFor();
  if (!await row(generator).isVisible()) await active.getByRole('button', { name: 'Expand all' }).click();
  await select(generator);
  assert.match(await panel.textContent(), /no map export/i);
  assert.match(await panel.textContent(), /DRAFT/);
  assert.equal(await panel.getByRole('button', { name: 'Copy path', exact: true }).count(), 0);
  assert.ok(await build.isEnabled());
  assert.equal(await panel.getByRole('button', { name: 'Copy command' }).count(), 0);
  assert.equal(await panel.locator('a,iframe').count(), 0);
  assert.equal(await panel.getByRole('button', { name: /^Copy path to / }).count(), 2);
  await panel.getByRole('button', { name: /Copy path to .*experiments.html/ }).click();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), join(lib, folder(generator), 'materials', 'experiments.html'));
  await assert.rejects(fs.stat(join(lib, folder(generator), 'runs')), { code: 'ENOENT' });

  const readonly = await browser.newPage();
  const readonlyUrl = new URL(viewer.url);
  readonlyUrl.search = new URL(page.url()).search;
  const credentials = new URLSearchParams(readonlyUrl.hash.slice(1));
  credentials.delete('write');
  readonlyUrl.hash = credentials.toString();
  await readonly.goto(readonlyUrl.href);
  const disabledBuild = readonly.getByRole('button', { name: 'Build', exact: true });
  await disabledBuild.waitFor();
  assert.ok(await disabledBuild.isDisabled());
  await readonly.close();
  await build.evaluate(button => { button.click(); button.click(); });
  await panel.getByText(/Script finished/).waitFor();
  await panel.getByRole('button', { name: /Copy path to .*new.html/ }).waitFor();
  assert.equal(await fs.readFile(join(lib, folder(generator), 'runs'), 'utf8'), 'run');
  assert.equal(new URL(page.url()).searchParams.get('map'), id(generator));
  assert.equal(posts.length, 1);

  await select('failed');
  await build.click();
  assert.match(await panel.getByRole('alert').innerText(), /source module failed/i);
  assert.ok(await build.isEnabled());
  assert.equal(new URL(page.url()).searchParams.get('view'), 'unbuilt');

  await select(billing);
  await build.waitFor();
  await assert.rejects(fs.stat(join(lib, billing, 'runs')), { code: 'ENOENT' });
  const shared = await browser.newPage();
  await shared.goto(page.url());
  await shared.locator('.lm-project-active .lm-unbuilt-panel').waitFor();
  assert.ok(await shared.getByRole('button', { name: 'Build', exact: true }).isDisabled());
  await shared.close();
  await page.setViewportSize({ width: 680, height: 900 });
  const command = panel.locator('pre');
  await panel.getByRole('button', { name: 'Copy command' }).click();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), await command.textContent());
  assert.ok(await command.evaluate(pre => pre.scrollWidth <= pre.clientWidth
    && pre.getBoundingClientRect().bottom < pre.closest('.lm-unbuilt-section').querySelector('p').getBoundingClientRect().top));
  await page.setViewportSize({ width: 1280, height: 850 });
  await build.evaluate(button => { button.click(); button.click(); });
  await panel.getByText('Building and checking the map…').waitFor();
  assert.ok(await build.isDisabled());
  await active.locator('summary[aria-label="Options"]').waitFor({ timeout: 90000 });
  const address = new URL(page.url());
  assert.equal(address.searchParams.get('map'), id(billing));
  assert.notEqual(address.searchParams.get('view'), 'unbuilt');
  const saved = JSON.parse(await fs.readFile(join(lib, id(billing)), 'utf8'));
  assert.equal(address.searchParams.get('view'), saved.chain.rootViewId);
  assert.equal(await fs.readFile(join(lib, billing, 'runs'), 'utf8'), 'run');
  assert.equal(posts.length, 3);
  await active.locator('summary[aria-label="Options"]').click();
  await active.locator('select[aria-label="Inspect a diagram item"]').selectOption('node:ledger');
  await active.locator('summary[aria-label="Options"]').click();
  await active.locator('.lm-inspector').waitFor();
  assert.match(await active.locator('.lm-inspector').innerText(), /Records the settled amount/);

  // A different valid map with the same view has no claim on automatic opening.
  await select('swap');
  const replacement = await fs.readFile(join(lib, id(billing)), 'utf8');
  await page.route('**/api/project/build?*', async route => {
    const response = await route.fetch({ timeout: 90000 });
    await fs.writeFile(join(base, 'replacement'), replacement);
    await fs.rename(join(base, 'replacement'), join(lib, id('swap')));
    await route.fulfill({ response });
  }, { times: 1 });
  const refused = page.waitForResponse(response => new URL(response.url()).pathname === '/api/project/open'
    && response.status() === 409, { timeout: 90000 });
  await build.click();
  assert.equal((await (await refused).json()).outcome, 'unknown');
  await active.getByText(/built map could not be confirmed/i).first().waitFor();
  assert.equal(new URL(page.url()).searchParams.get('view'), 'unbuilt');
  assert.equal(await fs.readFile(join(lib, id('swap')), 'utf8'), replacement);
  await panel.getByRole('button', { name: 'Open built map' }).click();
  await active.locator('summary[aria-label="Options"]').waitFor();
  assert.equal(new URL(page.url()).searchParams.get('view'), saved.chain.rootViewId);

  await select('sample');
  if (!plantumlAvailable) {
    assert.match(await panel.innerText(), /PlantUML.*\.locus-map\.json.*\.map\.json/u);
    assert.ok(await build.isDisabled());
    assert.equal(await panel.getByRole('button', { name: 'Copy command' }).count(), 0);
    assert.equal(posts.length, 4);
    await assert.rejects(fs.stat(join(lib, id('sample'))), { code: 'ENOENT' });
    return;
  }
  // Hold the real successful reply while the reader moves to a different topic.
  const received = Promise.withResolvers();
  const release = Promise.withResolvers();
  await page.route('**/api/project/build?*', async route => {
    try {
      const response = await route.fetch({ timeout: 90000 });
      received.resolve(response.status());
      await release.promise;
      await route.fulfill({ response });
    } catch (error) { received.reject(error); }
  }, { times: 1 });
  await build.click();
  assert.equal(await received.promise, 201);
  await select(generator);
  const finished = page.waitForResponse(response => new URL(response.url()).pathname === '/api/project/build');
  release.resolve();
  await finished;
  await active.getByRole('button', { name: 'Refresh library' }).click();
  await active.locator('button[aria-label="Refresh library"]:not([disabled])').waitFor();
  assert.equal(new URL(page.url()).searchParams.get('map'), id(generator));
  assert.ok(await build.isEnabled());
  assert.equal(await panel.getByText(/Script finished/).count(), 0);
  await row('sample').click();
  await active.locator('summary[aria-label="Options"]').waitFor();
  assert.equal(new URL(page.url()).searchParams.get('map'), id('sample'));
  assert.notEqual(new URL(page.url()).searchParams.get('view'), 'unbuilt');
  assert.equal(posts.length, 5);
  await page.close();
});
