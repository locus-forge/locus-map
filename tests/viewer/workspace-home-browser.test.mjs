import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { resolveBrowserExecutable } from '../../src/authoring/browserExecutable.mjs';
import { documentText } from '../fixtures/document.mjs';
import { launchWorkspace } from '../helpers/workspace-cli.mjs';

const require = createRequire(import.meta.url);
const drawRequire = createRequire(require.resolve('@locus-forge/locus-draw/package.json'));

async function makeWorkspace(base, extra = []) {
  const home = join(base, 'home');
  const registry = join(home, '.locus-map');
  await mkdir(registry, { recursive: true });
  const text = await documentText();
  const projects = [];
  for (const name of ['Personal', 'Locus Map', 'Research Archive', 'Data Engineering', 'Forecast Service', ...extra]) {
    const root = join(base, name);
    const folder = join(root, '.locus-map');
    for (const page of ['overview', 'detail']) {
      await mkdir(join(folder, page), { recursive: true });
      await writeFile(join(folder, page, page + '.locus-map.json'), text);
    }
    await writeFile(join(folder, 'locus-map.toml'), 'version = 1\nentry = { map = "overview/overview.locus-map.json", view = "overview" }\n');
    projects.push(`[[projects]]\nname = "${name}"\nfolder = ${JSON.stringify(folder)}\nsource_root = ${JSON.stringify(root)}`);
  }
  await writeFile(join(registry, 'projects.toml'), projects.join('\n'));
  return { home, cwd: join(base, 'Locus Map') };
}

test('the home link recovers a stale project on the same origin and protects unsaved edits', {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' && 'Set LOCUS_MAP_BROWSER_TESTS=1 after npm run build.',
  timeout: 120_000,
}, async t => {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'map-workspace-home-')));
  const options = await makeWorkspace(base);
  let viewer, browser;
  t.after(async () => {
    await browser?.close();
    await viewer?.close();
    await rm(base, { recursive: true, force: true });
  });
  viewer = await launchWorkspace(options);
  const { origin, port } = viewer.url;
  const expired = viewer.url.searchParams.get('project');
  assert.notEqual(port, '8181');
  assert.ok(expired);

  browser = await drawRequire('playwright-core').chromium.launch({
    executablePath: (await resolveBrowserExecutable()).path,
    args: ['--disable-gpu', '--use-mock-keychain', '--password-store=basic'],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const home = page.getByRole('link', { name: 'Locus Map home', exact: true });
  const active = page.locator('.lm-project-active > .lm-project-active');
  const selected = name => active.locator(`[data-target-map-id="${name}/${name}.locus-map.json"][aria-current="page"]`);
  const picker = active.getByRole('navigation', { name: 'Projects', exact: true });
  const alert = page.locator('.lm-chain-file-message[role="alert"]');

  async function goHome() {
    const root = new URL('/', page.url()).href;
    const [request] = await Promise.all([
      page.waitForRequest(req => req.isNavigationRequest() && req.frame() === page.mainFrame()),
      home.click(),
    ]);
    assert.equal(request.url(), root, 'request a new entry without the previous selectors');
    await selected('overview').waitFor();
    assert.equal(new URL(page.url()).hash, '');
    assert.ok(await active.getByRole('button', { name: 'Save chain file', exact: true }).isDisabled());
  }

  await page.goto(viewer.url.href);
  await selected('overview').waitFor();
  assert.equal(await home.getAttribute('href'), '/');
  assert.ok(await home.evaluate(link => link === link.parentElement.firstElementChild));
  await home.focus();
  assert.ok(await home.evaluate(link => document.activeElement === link));
  const icon = await home.locator('img').evaluate(async image => {
    await image.decode();
    return image.currentSrc;
  });
  assert.equal(icon, await page.locator('link[rel="icon"]').evaluate(link => link.href));
  assert.equal(new URL(icon).origin, origin);
  await active.locator('[data-target-map-id="detail/detail.locus-map.json"]').click();
  await selected('detail').waitFor();

  await page.setViewportSize({ width: 360, height: 800 });
  const files = active.getByRole('button', { name: 'Projects and library' });
  const before = await home.boundingBox();
  assert.ok(before.x + before.width <= (await files.boundingBox()).x);
  await files.click();
  await picker.waitFor();
  await page.keyboard.press('Escape');
  await picker.waitFor({ state: 'hidden' });
  assert.deepEqual(await home.boundingBox(), before);
  await home.click({ trial: true });
  assert.ok(await active.locator('header.lm-chain-header').evaluate(row =>
    row.offsetHeight <= 40 && row.scrollWidth <= row.clientWidth));
  await page.setViewportSize({ width: 1280, height: 860 });

  // Keep the old page alive across a real restart. Personal still points to the old registry.
  await viewer.close();
  viewer = await launchWorkspace({ ...options, args: ['--port', port] });
  const current = viewer.url.searchParams.get('project');
  assert.notEqual(current, expired);
  await active.getByRole('button', { name: 'Personal', exact: true }).click();
  assert.match(await alert.innerText(), /PROJECT_ADDRESS_NOT_FOUND.*Unknown project for this launch.*Locus Map home/su);
  await goHome();
  assert.equal(new URL(page.url()).searchParams.get('project'), current);
  await active.getByRole('button', { name: 'Personal', exact: true }).click();
  await active.locator('.lm-project-strip button[aria-current="page"][title="Personal"]').waitFor();
  assert.equal(await alert.count(), 0);

  // An expired deep link fails before there is an active editor.
  await page.goto(`${origin}/?project=${expired}&map=detail/detail.locus-map.json#write=stale&workspace=stale`);
  assert.match(await alert.innerText(), /PROJECT_ADDRESS_NOT_FOUND/u);
  await goHome();
  await page.goto(`${origin}/?tab=Retired&exact=1`);
  await page.getByText('Requested project tab not found').waitFor();
  assert.ok((await home.boundingBox()).x < (await page.getByRole('navigation', { name: 'Projects' }).boundingBox()).x);
  await goHome();

  await page.goto(viewer.url.href);
  await selected('overview').waitFor();
  await active.getByRole('button', { name: 'Edit', exact: true }).click();
  await active.locator('.lm-viewer[data-mode="edit"] canvas.interactive').waitFor();
  const { x, y } = await active.locator('.excalidraw').boundingBox();
  await page.mouse.click(x + 120, y + 120);
  await page.keyboard.press('2');
  await page.mouse.move(x + 220, y + 220);
  await page.mouse.down();
  await page.mouse.move(x + 340, y + 300, { steps: 8 });
  await page.mouse.up();
  const dirty = active.locator('.lm-save-status[data-dirty]');
  await dirty.waitFor();
  const edited = page.url();
  const answer = accept => page.waitForEvent('dialog').then(async dialog => {
    if (accept) await dialog.accept();
    else await dialog.dismiss();
    assert.equal(dialog.type(), 'beforeunload');
  });
  await Promise.all([answer(false), home.click()]);
  assert.equal(page.url(), edited);
  assert.ok(await dirty.isVisible());
  await Promise.all([answer(true), goHome()]);

  // A single library has a title instead of tabs. Its home stays on the alternate hostname.
  await viewer.close();
  viewer = await launchWorkspace({ ...options, args: ['--local', '--read-only', '--port', '0'] });
  const single = new URL('/', viewer.url);
  single.hostname = 'localhost';
  single.searchParams.set('map', 'detail/detail.locus-map.json');
  await page.goto(single.href);
  await selected('detail').waitFor();
  assert.ok((await home.boundingBox()).x < (await active.locator('.lm-project-single').boundingBox()).x);
  await goHome();
  assert.equal(new URL(page.url()).origin, single.origin);
  assert.deepEqual(errors, []);
});

test('the project menu follows Contents, preserves selection until confirmed and folds into the narrow header', {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' && 'Set LOCUS_MAP_BROWSER_TESTS=1 after npm run build.',
  timeout: 60_000,
}, async t => {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'map-project-menu-')));
  t.after(() => rm(base, { recursive: true, force: true }));
  const viewer = await launchWorkspace(await makeWorkspace(base, ['Prediction']));
  t.after(() => viewer.close());
  const browser = await drawRequire('playwright-core').chromium.launch({
    executablePath: (await resolveBrowserExecutable()).path,
    args: ['--disable-gpu', '--use-mock-keychain', '--password-store=basic'],
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(7000);
  await page.goto(viewer.url.href);
  const active = page.locator('.lm-project-active article.lm-view-chain');
  const trigger = active.getByRole('button', { name: 'Switch project' });
  const list = active.locator('.lm-project-strip');
  const rail = active.locator('.lm-project-navigation');
  const toggle = active.getByRole('button', { name: 'Toggle diagram navigation' });
  const stage = active.locator('.lm-viewer-stage');
  await stage.waitFor();
  await rail.getByRole('separator').press('ArrowRight');
  const bounds = await stage.boundingBox();
  await trigger.click();
  await list.waitFor();
  const sidebar = await rail.boundingBox(), menu = await list.boundingBox();
  assert.equal(menu.x, sidebar.x + 6);
  assert.equal(menu.width, sidebar.width - 12);
  assert.deepEqual(await stage.boundingBox(), bounds);
  assert.equal(await list.locator('button').count(), 6);
  assert.equal(await list.locator(':focus').textContent(), 'Locus Map');
  await page.keyboard.press('End');
  assert.equal(await list.locator(':focus').textContent(), 'Prediction');
  assert.equal(await list.locator('[aria-current]').textContent(), 'Locus Map');
  await page.keyboard.press('Escape');
  assert.ok(await trigger.evaluate(el => el === document.activeElement));
  assert.ok(await list.isHidden());
  await trigger.press('Space');
  await page.keyboard.press('Tab');
  assert.ok(await list.isHidden());
  assert.ok(await page.evaluate(() => document.activeElement !== document.body));
  await toggle.click();
  await trigger.press('ArrowDown');
  assert.equal((await list.boundingBox()).x, (await trigger.boundingBox()).x);
  await stage.click({ position: { x: 600, y: 200 } });
  assert.ok(await list.isHidden());
  await trigger.click();
  await page.keyboard.type('pre');
  assert.equal(await list.locator(':focus').textContent(), 'Prediction');
  await page.keyboard.press('Enter');
  await trigger.filter({ hasText: 'Prediction' }).waitFor();
  await trigger.click();
  await page.setViewportSize({ width: 360, height: 600 });
  await list.waitFor({ state: 'hidden' });
  const group = active.getByRole('button', { name: 'Projects and library' });
  await group.click();
  assert.ok(await trigger.isHidden());
  assert.equal(await list.locator('[aria-current]').innerText(), 'Prediction');
  assert.ok(await list.evaluate(el => el.scrollWidth <= el.clientWidth));
  await list.getByRole('button', { name: 'Personal' }).click();
  await list.locator('[aria-current="page"][title="Personal"]').waitFor({ state: 'attached' });
  assert.ok(await list.isHidden());
});
