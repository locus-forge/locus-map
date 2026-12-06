import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { readProjectRegistry } from '../../scripts/lib/project-registry.mjs';
import { startMapViewer } from '../../scripts/lib/map-viewer-server.mjs';
import { createProjectClient } from '../../src/bundle/projectClient.js';
import { documentText, styledDocument } from '../fixtures/document.mjs';

const exec = promisify(execFile);
const cli = fileURLToPath(new URL('../../scripts/locus-map.mjs', import.meta.url));

async function fixture(t) {
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'map-registry-')));
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const dir = path.join(base, '.locus-map'), file = path.join(dir, 'projects.json');
  await fs.mkdir(dir);
  const distDir = path.join(base, 'dist');
  await fs.mkdir(distDir);
  await fs.writeFile(path.join(distDir, 'index.html'), 'Viewer');
  const entries = ['A', 'B'].map(name => ({ name, root: '../' + name }));
  const roots = entries.map(({ name }) => path.join(base, name));
  for (const root of roots) await fs.mkdir(path.join(root, '.locus-map'), { recursive: true });
  const config = projects => fs.writeFile(file, JSON.stringify({ version: 1, projects }));
  return { base, dir, file, entries, roots, distDir, config };
}

test('registry resolves ordered named roots relative to its file and binds each root at launch', async t => {
  const { base, file, entries, roots, config } = await fixture(t);
  assert.equal(await readProjectRegistry(base, file), null);
  await config([]);
  assert.equal(await readProjectRegistry(base, file), null);
  await config([{ ...entries[0], sourceRoot: '../B' }, entries[1], { name: ' Offline ', root: '../offline' }]);
  const registry = await readProjectRegistry(roots[1], file);
  assert.deepEqual(registry.list.map(row => row.name), ['A', 'B', 'Offline']);
  assert.equal(registry.entry, registry.list[1].id);
  assert.deepEqual(registry.list.map(row => row.available), [true, true, false]);
  await fs.rename(path.join(roots[1], '.locus-map'), path.join(roots[1], 'old'));
  await fs.mkdir(path.join(roots[1], '.locus-map'));
  await assert.rejects(registry.get(registry.entry), { code: 'PROJECT_UNAVAILABLE' });
  await assert.rejects(registry.get(registry.list[2].id), { code: 'PROJECT_UNAVAILABLE' });
  assert.equal((await (await registry.get(registry.list[0].id)).project.catalog()).entry, null);
  await registry.close();
  await fs.symlink(roots[0], path.join(base, 'alias'));
  for (const extra of [{ name: ' A ', root: '../other' }, { name: 'Alias', root: '../alias' }, { root: '../missing' }]) {
    await config([...entries, extra]);
    await assert.rejects(readProjectRegistry(base, file), /view --local/);
  }
  await fs.writeFile(file, '{');
  const options = { cwd: roots[0], env: { ...process.env, HOME: base } };
  for (const args of [['--help'], ['view', '--help'], ['view', '-h']]) {
    assert.match((await exec(process.execPath, [cli, ...args], options)).stdout, /view/);
  }
  await assert.rejects(exec(process.execPath, [cli, 'view'], options), /Invalid project registry/);
  await assert.rejects(exec(process.execPath, [cli, 'view', '--port', '--local', '4180'], options), /Usage:/);
});

test('one operator discovers both libraries; equal map names keep distinct read, save and share bindings', async t => {
  const { base, file, entries, roots, distDir, config } = await fixture(t);
  const map = 'overview.locus-map.json';
  const paths = roots.map(root => path.join(root, '.locus-map', map));
  const original = await documentText();
  for (const target of paths) await fs.writeFile(target, original);
  await config(entries);
  const registry = await readProjectRegistry(base, file);
  const viewer = await startMapViewer({ registry, distDir });
  try {
    const url = new URL(viewer.url);
    const index = url.origin + '/api/projects';
    const authorized = { headers: { 'X-Locus-Workspace': new URLSearchParams(url.hash.slice(1)).get('workspace') } };
    assert.equal((await fetch(index)).status, 403);
    const { projects } = await (await fetch(index, authorized)).json();
    assert.deepEqual(projects.map(row => row.name), ['A', 'B']);
    const [a, b] = projects.map(({ id }) => {
      const address = new URL(url);
      address.searchParams.set('project', id);
      return createProjectClient({ url: address.href, fetcher: (request, options) =>
        fetch(request, { ...options, headers: { Origin: url.origin, ...options.headers } }) });
    });
    const catalogs = await Promise.all([a.readCatalog(), b.readCatalog()]);
    assert(catalogs.every(catalog => catalog.entry.map === map));
    const [first, second] = await Promise.all([b.document(map).read(), b.document(map).read()]);
    assert.equal(first.revision, second.revision);
    const edited = await styledDocument();
    const saved = await b.document(map).save({ revision: first.revision, text: edited });
    assert.equal(saved.outcome, 'confirmed');
    assert.equal(await fs.readFile(paths[0], 'utf8'), original);
    assert.deepEqual(JSON.parse(await fs.readFile(paths[1], 'utf8')), JSON.parse(edited));
    const share = createProjectClient({ url: url.origin + '/?project=' + projects[1].id });
    assert.equal((await share.document(map).read()).readOnly, true);
    // Bare root serves index.html (preserving history.state on detached-import reloads);
    // /api/entry and /?cwd=/tab expose read-only workspace browsing without #write=.
    const bareRoot = await fetch(url.origin + '/', { redirect: 'manual' });
    assert.equal(bareRoot.status, 200);
    const entry = await (await fetch(url.origin + '/api/entry')).json();
    assert.equal(entry.project, projects[0].id);
    assert.equal(entry.workspace, new URLSearchParams(url.hash.slice(1)).get('workspace'));
    assert.equal(Object.hasOwn(entry, 'write'), false);
    assert.equal((await fetch(url.origin + '/api/entry', { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
    const byCwd = await fetch(url.origin + '/?cwd=' + encodeURIComponent(roots[1]), { redirect: 'manual' });
    assert.equal(byCwd.status, 302);
    const byCwdUrl = new URL(byCwd.headers.get('location'), url.origin);
    assert.equal(byCwdUrl.searchParams.get('project'), projects[1].id);
    assert.equal(new URLSearchParams(byCwdUrl.hash.slice(1)).get('workspace'), entry.workspace);
    assert.equal(new URLSearchParams(byCwdUrl.hash.slice(1)).has('write'), false);
    const byTab = await fetch(url.origin + '/?tab=B', { redirect: 'manual' });
    assert.equal(byTab.status, 302);
    const byTabUrl = new URL(byTab.headers.get('location'), url.origin);
    assert.equal(byTabUrl.searchParams.get('project'), projects[1].id);
    assert.equal(new URLSearchParams(byTabUrl.hash.slice(1)).has('write'), false);
    assert.equal((await fetch(url.origin + '/?tab=A&tab=B', { redirect: 'manual' })).status, 200);
    const sharedPage = await fetch(url.origin + '/?project=' + projects[1].id, { redirect: 'manual' });
    assert.equal(sharedPage.status, 200);
  } finally { await viewer.close(); }
  for (const root of roots) assert(!(await fs.readdir(path.join(root, '.locus-map'))).some(name => name.endsWith('.lock')));
});

test('unavailable libraries stay isolated and a changed source only disables its own actions', async t => {
  const { base, file, entries, roots, config } = await fixture(t);
  const source = path.join(base, 'source');
  await fs.mkdir(source);
  const damaged = path.join(roots[1], '.locus-map');
  await fs.rmdir(damaged);
  await fs.writeFile(damaged, 'not a directory');
  await config([{ ...entries[0], sourceRoot: '../source' }, entries[1]]);
  const registry = await readProjectRegistry(base, file);
  try {
    await fs.rename(source, source + '-moved');
    await fs.mkdir(source);
    await assert.rejects(registry.get(registry.list[1].id), { code: 'PROJECT_UNAVAILABLE' });
    const { project, originals } = await registry.get(registry.list[0].id);
    assert.equal((await project.catalog()).entry, null);
    assert.equal(project.workspace.projectAvailable, false);
    await assert.rejects(project.editorPaths(null), { code: 'DOCUMENT_CHANGED' });
    assert.deepEqual(await originals.describe({ bundle: { model: {} } }), { bundle: { model: {} }, originals: {} });
  } finally { await registry.close(); }
});

test('TOML has precedence, opens its folders directly, and scopes source actions to declared checkouts', async t => {
  const { base, dir, file, entries, roots, config, distDir } = await fixture(t);
  await config(entries);
  const named = path.join(base, 'A', 'Drawings Anywhere');
  await fs.mkdir(named);
  await fs.copyFile(new URL('../fixtures/authoring/plantuml/a.puml', import.meta.url), path.join(roots[0], 'a.puml'));
  const map = 'portable.locus-map.json';
  await fs.writeFile(path.join(named, map), await documentText());
  const toml = path.join(dir, 'projects.toml');
  const text = `port = 8088
[[projects]]
name = "A folder"
folder = "~/A/Drawings Anywhere"
[[projects]]
name = "From source"
folder = "../B/.locus-map"
source_root = "../A"
mapSources = [{ document = "${map}", inputs = ["a.puml"] }]
`;
  await fs.writeFile(toml, text);
  const cliResult = await exec(process.execPath, [cli, 'view', '--help'], { cwd: base });
  assert.match(cliResult.stdout, /8181/);
  const { spawnSync } = await import('node:child_process');
  const moduleUrl = new URL('../../scripts/lib/project-registry.mjs', import.meta.url).href;
  // os.homedir is an input to the actual reader. The test process's home stays untouched.
  const report = spawnSync(process.execPath, ['--input-type=module', '-e',
    `import { readWorkspaceRegistry } from ${JSON.stringify(moduleUrl)};
    const registry = await readWorkspaceRegistry(process.cwd());
    console.log(JSON.stringify({ file: registry.file, port: registry.port, selected: registry.list.find(row => row.id === registry.entry)?.name }));
    await registry.close();`],
  { cwd: roots[0], env: { ...process.env, HOME: base, LOCUS_MAP_PROJECTS_FILE: '' }, encoding: 'utf8' });
  assert.equal(report.status, 0, report.stderr);
  assert.deepEqual(JSON.parse(report.stdout), { file: toml, port: 8088, selected: 'From source' });
  for (const bad of ['port = 70000', text.replace('source_root = "../A"', ''), text.replace('../B/.locus-map', named)]) {
    const invalid = path.join(dir, 'invalid.toml');
    // The last case uses two distinct spellings of the same canonical directory.
    await fs.writeFile(invalid, bad.replace('~/A/Drawings Anywhere', named));
    await assert.rejects(readProjectRegistry(base, invalid), /Invalid project registry/);
  }
  await fs.writeFile(toml, text.replace('~/A/Drawings Anywhere', named));
  const registry = await readProjectRegistry(roots[0], toml);
  const viewer = await startMapViewer({ registry, distDir });
  try {
    const launch = new URL(viewer.url);
    const [bare, contextual] = registry.list;
    const get = id => registry.get(id);
    const direct = await get(bare.id);
    const linked = await get(contextual.id);
    assert.equal((await direct.project.catalog()).entry.map, map);
    assert.deepEqual(await direct.project.editorPaths(null), [named]);
    assert.equal(direct.originals, null);
    assert.deepEqual(await linked.project.editorPaths(null), [roots[0]]);
    assert(linked.originals);
    assert.deepEqual(await registry.readMapInputs(bare.id, map), { status: 'unconfigured' });
    assert.equal((await registry.readMapInputs(contextual.id, map)).status, 'unchanged-since-open');
    const client = createProjectClient({ url: launch.href });
    assert.deepEqual((await client.readCatalog()).documents, []);
    assert.equal((await readProjectRegistry(base, file)).list[0].name, 'A');
  } finally { await viewer.close(); }

  // Launching from HOME without projects.toml must not auto-add ~/.locus-map as a duplicate project tab.
  const isolatedHome = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'map-home-collision-')));
  t.after(() => fs.rm(isolatedHome, { recursive: true, force: true }));
  await fs.mkdir(path.join(isolatedHome, '.locus-map', 'maps'), { recursive: true });
  const homeLaunch = spawnSync(process.execPath, ['--input-type=module', '-e',
    `import { readWorkspaceRegistry } from ${JSON.stringify(moduleUrl)};
    const registry = await readWorkspaceRegistry(process.cwd());
    console.log(JSON.stringify({ names: registry.list.map(row => row.name), selected: registry.list.find(row => row.id === registry.entry)?.name }));
    await registry.close();`],
  { cwd: isolatedHome, env: { ...process.env, HOME: isolatedHome, LOCUS_MAP_PROJECTS_FILE: '' }, encoding: 'utf8' });
  assert.equal(homeLaunch.status, 0, homeLaunch.stderr);
  assert.deepEqual(JSON.parse(homeLaunch.stdout), { names: ['Personal'], selected: 'Personal' });
});
