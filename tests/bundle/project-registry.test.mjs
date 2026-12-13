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

function tomlFor(projects, port) {
  const lines = [];
  if (port !== undefined) lines.push(`port = ${port}`);
  for (const item of projects) {
    lines.push('[[projects]]');
    if (item.name !== undefined) lines.push(`name = ${JSON.stringify(item.name)}`);
    if (item.folder !== undefined) lines.push(`folder = ${JSON.stringify(item.folder)}`);
    if (item.source_root !== undefined) lines.push(`source_root = ${JSON.stringify(item.source_root)}`);
    if (item.mapSources !== undefined) lines.push(`mapSources = ${JSON.stringify(item.mapSources)}`);
  }
  return lines.join('\n') + '\n';
}

async function fixture(t) {
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'map-registry-')));
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const dir = path.join(base, '.locus-map'), file = path.join(dir, 'projects.toml');
  await fs.mkdir(dir);
  const distDir = path.join(base, 'dist');
  await fs.mkdir(distDir);
  await fs.writeFile(path.join(distDir, 'index.html'), 'Viewer');
  const entries = ['A', 'B'].map(name => ({ name, folder: '../' + name + '/.locus-map', source_root: '../' + name }));
  const roots = entries.map(({ name }) => path.join(base, name));
  for (const root of roots) await fs.mkdir(path.join(root, '.locus-map'), { recursive: true });
  const config = (projects, port) => fs.writeFile(file, tomlFor(projects, port));
  return { base, dir, file, entries, roots, distDir, config };
}

test('TOML registry resolves ordered named folders, matches nested cwd, and rejects legacy projects.json', async t => {
  const { base, dir, file, entries, roots, config } = await fixture(t);
  await config([]);
  assert.equal(await readProjectRegistry(base, file), null);
  await config([{ ...entries[0], source_root: '../B' }, entries[1], { name: ' Offline ', folder: '../offline/.locus-map' }]);
  const registry = await readProjectRegistry(roots[1], file);
  assert.deepEqual(registry.list.map(row => row.name), ['A', 'B', 'Offline']);
  assert.equal(registry.entry, registry.list[1].id);
  assert.deepEqual(registry.list.map(row => row.available), [true, true, false]);
  const runtime = await registry.runtimeProjects();
  assert.deepEqual(runtime.map(row => row.folderStatus), ['available', 'available', 'missing']);
  // Nested subdirectory under a registered checkout matches that project.
  const nestedCwd = path.join(roots[1], '.locus-map', 'sub');
  await fs.mkdir(nestedCwd, { recursive: true });
  assert.equal(await registry.resolveEntry({ cwd: nestedCwd }), registry.list[1].id);

  await fs.rename(path.join(roots[1], '.locus-map'), path.join(roots[1], 'old'));
  await fs.mkdir(path.join(roots[1], '.locus-map'));
  await assert.rejects(registry.get(registry.entry), { code: 'PROJECT_UNAVAILABLE' });
  await assert.rejects(registry.get(registry.list[2].id), { code: 'PROJECT_UNAVAILABLE' });
  assert.equal((await (await registry.get(registry.list[0].id)).project.catalog()).entry, null);
  await registry.close();

  await fs.symlink(path.join(roots[0], '.locus-map'), path.join(base, 'alias-lib'));
  for (const extra of [{ name: ' A ', folder: '../other' }, { name: 'Alias', folder: '../alias-lib' }, { folder: '../missing' }]) {
    await config([...entries, extra]);
    await assert.rejects(readProjectRegistry(base, file), /view --local/);
  }
  const legacyJson = path.join(dir, 'projects.json');
  await fs.writeFile(legacyJson, JSON.stringify({ version: 1, projects: [] }));
  await assert.rejects(readProjectRegistry(base, legacyJson), /Legacy projects\.json registries are no longer supported/);

  await fs.writeFile(file, '[[projects]\n');
  const options = { cwd: roots[0], env: { ...process.env, HOME: base } };
  for (const args of [['--help'], ['view', '--help'], ['view', '-h']]) {
    assert.match((await exec(process.execPath, [cli, ...args], options)).stdout, /view/);
  }
  await assert.rejects(exec(process.execPath, [cli, 'view'], options), /Invalid project registry/);
  await assert.rejects(exec(process.execPath, [cli, 'view', '--port', '--local', '4180'], options), /Usage:/);
});

test('viewer links list both libraries and preserve the selected /?cwd=&map= destination', async t => {
  const { base, file, entries, roots, distDir, config } = await fixture(t);
  const map = 'overview/overview.locus-map.json';
  const paths = roots.map(root => path.join(root, '.locus-map', map));
  const original = await documentText();
  for (const target of paths) {
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, original);
  }
  await config(entries);
  const registry = await readProjectRegistry(base, file);
  const viewer = await startMapViewer({ registry, distDir });
  try {
    const url = new URL(viewer.url);
    const index = url.origin + '/api/projects';
    const workspaceToken = new URLSearchParams(url.hash.slice(1)).get('workspace');
    const authorized = { headers: { 'X-Locus-Workspace': workspaceToken } };
    assert.equal((await fetch(index, { headers: { Origin: 'https://example.net' } })).status, 403);
    assert.equal((await fetch(index, { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
    assert.equal((await fetch(index, { method: 'POST' })).status, 405);
    const { projects } = await (await fetch(index, authorized)).json();
    assert.deepEqual(projects.map(row => row.name), ['A', 'B']);

    const linked = await (await fetch(index)).json();
    assert.deepEqual(linked.projects, projects.map(({ id, name, available }) => ({ id, name, available })));

    // A bare HTTP request sees the launch type without host paths.
    const runtimeOperator = await (await fetch(url.origin + '/api/runtime', authorized)).json();
    assert.equal(runtimeOperator.launchMode, 'workspace');
    assert.equal(runtimeOperator.config.path, file);
    assert.equal(runtimeOperator.config.exists, true);
    assert.equal(runtimeOperator.projects.length, 2);
    assert.equal(runtimeOperator.projects[0].folder, path.join(roots[0], '.locus-map'));
    const runtimeShared = await (await fetch(url.origin + '/api/runtime')).json();
    assert.equal(runtimeShared.launchMode, 'workspace');
    assert.equal(runtimeShared.config, null);
    assert.deepEqual(runtimeShared.projects, []);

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

    const bareRoot = await fetch(url.origin + '/', { redirect: 'manual' });
    assert.equal(bareRoot.status, 200);
    const entry = await (await fetch(url.origin + '/api/entry')).json();
    assert.deepEqual(entry, { project: projects[0].id });
    assert.equal(Object.hasOwn(entry, 'workspace'), false, '/api/entry must never leak operator workspace token');
    assert.equal(Object.hasOwn(entry, 'write'), false);
    assert.equal((await fetch(url.origin + '/api/entry', { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);

    const byCwd = await fetch(url.origin + '/?cwd=' + encodeURIComponent(roots[1]), { redirect: 'manual' });
    assert.equal(byCwd.status, 302);
    const byCwdUrl = new URL(byCwd.headers.get('location'), url.origin);
    assert.equal(byCwdUrl.searchParams.get('project'), projects[1].id);
    assert.equal(byCwdUrl.hash, '', '/?cwd= redirect must never leak operator workspace or write credentials');

    // Deep-link /?cwd=...&map=... auto-discovers newly added maps and fills default view without leaking credentials.
    const freshMap = 'topic/topic.locus-map.json';
    await fs.mkdir(path.join(roots[1], '.locus-map', 'topic'), { recursive: true });
    await fs.writeFile(path.join(roots[1], '.locus-map', freshMap), original);
    const deepLink = await fetch(url.origin + '/?cwd=' + encodeURIComponent(roots[1]) + '&map=' + encodeURIComponent(freshMap), { redirect: 'manual' });
    assert.equal(deepLink.status, 302);
    const deepUrl = new URL(deepLink.headers.get('location'), url.origin);
    assert.equal(deepUrl.searchParams.get('project'), projects[1].id);
    assert.equal(deepUrl.searchParams.get('map'), freshMap);
    assert.equal(deepUrl.searchParams.get('view'), 'overview');
    assert.equal(deepUrl.hash, '');

    // Missing / moved map bookmark via /?tab=...&map=... preserves the requested map address without leaking tokens.
    const movedMap = 'moved/moved.locus-map.json';
    const missingByTab = await fetch(
      url.origin + '/?tab=B&map=' + encodeURIComponent(movedMap) + '&node=gate',
      { redirect: 'manual' },
    );
    assert.equal(missingByTab.status, 302);
    const missingHeader = missingByTab.headers.get('location');
    assert.ok(!missingHeader.includes(workspaceToken), 'missing deep-link redirect must never leak workspace token');
    const missingUrl = new URL(missingHeader, url.origin);
    assert.equal(missingUrl.searchParams.get('project'), projects[1].id);
    assert.equal(missingUrl.searchParams.get('map'), movedMap);
    assert.equal(missingUrl.searchParams.get('view'), null);
    assert.equal(missingUrl.searchParams.get('node'), 'gate');
    assert.equal(missingUrl.hash, '');

    // Atomically replaced map via /?tab=...&map=... revalidates and redirects to its view without leaking tokens.
    const tmpFresh = path.join(roots[1], '.locus-map', 'topic', '.topic-atomic.tmp');
    await fs.writeFile(tmpFresh, edited);
    await fs.rename(tmpFresh, path.join(roots[1], '.locus-map', freshMap));
    const replacedByTab = await fetch(
      url.origin + '/?tab=B&map=' + encodeURIComponent(freshMap),
      { redirect: 'manual' },
    );
    assert.equal(replacedByTab.status, 302);
    const replacedTabUrl = new URL(replacedByTab.headers.get('location'), url.origin);
    assert.equal(replacedTabUrl.searchParams.get('project'), projects[1].id);
    assert.equal(replacedTabUrl.searchParams.get('map'), freshMap);
    assert.equal(replacedTabUrl.searchParams.get('view'), 'overview');
    assert.equal(replacedTabUrl.hash, '');

    const byTab = await fetch(url.origin + '/?tab=B', { redirect: 'manual' });
    assert.equal(byTab.status, 302);
    const byTabUrl = new URL(byTab.headers.get('location'), url.origin);
    assert.equal(byTabUrl.searchParams.get('project'), projects[1].id);
    assert.equal(byTabUrl.hash, '', '/?tab= redirect must never leak operator workspace or write credentials');

    // Explicit unmatched ?tab=... with a map that exists in default project A must NOT redirect to A's map or leak tokens.
    const unmatchedTab = await fetch(
      url.origin + '/?tab=UnregisteredTab&map=' + encodeURIComponent(map),
      { redirect: 'manual' },
    );
    assert.equal(unmatchedTab.status, 200);
    assert.equal(unmatchedTab.headers.get('location'), null);
    const unmatchedBody = await unmatchedTab.text();
    assert.ok(!unmatchedBody.includes(workspaceToken), 'unmatched tab response must never leak workspace token');

    // Conflicting ?tab=... + ?project=... or ?document=... must NOT redirect or leak tokens.
    const conflictingProject = await fetch(
      url.origin + '/?tab=Retired&project=' + encodeURIComponent(projects[0].id),
      { redirect: 'manual' },
    );
    assert.equal(conflictingProject.status, 200);
    assert.equal(conflictingProject.headers.get('location'), null);
    const conflictingDoc = await fetch(
      url.origin + '/?tab=Retired&document=' + encodeURIComponent('/tmp/other.locus-map.json'),
      { redirect: 'manual' },
    );
    assert.equal(conflictingDoc.status, 200);
    assert.equal(conflictingDoc.headers.get('location'), null);

    // Invalid raw ?tab= values (control characters such as trailing %0A, or raw length > 128) must NOT match or redirect.
    const controlCharTab = await fetch(url.origin + '/?tab=B%0A', { redirect: 'manual' });
    assert.equal(controlCharTab.status, 200);
    assert.equal(controlCharTab.headers.get('location'), null);
    const oversizedTab = await fetch(url.origin + '/?tab=' + encodeURIComponent(' '.repeat(128) + 'B'), { redirect: 'manual' });
    assert.equal(oversizedTab.status, 200);
    assert.equal(oversizedTab.headers.get('location'), null);

    // Unmatched ?cwd=... (without explicit tab) keeps existing fallback to the default selected project.
    const unmatchedCwd = await fetch(
      url.origin + '/?cwd=' + encodeURIComponent(path.join(base, 'unregistered-dir')),
      { redirect: 'manual' },
    );
    assert.equal(unmatchedCwd.status, 302);
    const unmatchedCwdUrl = new URL(unmatchedCwd.headers.get('location'), url.origin);
    assert.equal(unmatchedCwdUrl.searchParams.get('project'), projects[0].id);
    assert.equal(unmatchedCwdUrl.hash, '');

    // A normal browser link gets local file actions but no write, build or task credentials.
    const viewerHeaders = { 'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-Dest': 'empty' };
    const linkedClient = createProjectClient({
      url: byCwdUrl.href,
      fetcher: (request, options) => fetch(request, { ...options, headers: { ...viewerHeaders, ...options?.headers } }),
    });
    const linkedCatalog = await linkedClient.readCatalog();
    assert.equal(linkedCatalog.workspace.shared, undefined);
    assert.equal(linkedCatalog.workspace.buildAvailable, false);
    assert.equal(linkedCatalog.workspace.projectPath, catalogs[1].workspace.projectPath);
    assert.equal((await linkedClient.document(map).read()).readOnly, true);
    const tasks = new URL('/api/project/tasks', url);
    tasks.searchParams.set('project', linkedClient.id);
    assert.equal((await fetch(tasks, { headers: viewerHeaders })).status, 403);
    const unsafeAction = new URL('/api/project/zed', url);
    unsafeAction.searchParams.set('project', linkedClient.id);
    for (const headers of [
      { ...viewerHeaders, Origin: 'https://example.net', 'X-Locus-Action': 'open-in-zed' },
      { ...viewerHeaders, Origin: url.origin },
      { ...viewerHeaders, Origin: url.origin, 'Sec-Fetch-Site': 'same-site', 'X-Locus-Action': 'open-in-zed' },
    ]) assert.equal((await fetch(unsafeAction, { method: 'POST', headers })).status, 403);

    // A direct HTTP request without a credential or viewer fetch metadata gets no local controls.
    const redirectedClient = createProjectClient({
      url: byCwdUrl.href,
      fetcher: (request, options) => fetch(request, { ...options, headers: { Origin: url.origin, ...options?.headers } }),
    });
    const redirectedCatalog = await redirectedClient.readCatalog();
    assert.equal(redirectedCatalog.workspace.shared, true);
    assert.equal(redirectedCatalog.workspace.projectPath, undefined);
    await assert.rejects(redirectedClient.openInZed(map), { code: 'WORKSPACE_REFUSED' });
    await assert.rejects(redirectedClient.revealInFileManager(map), { code: 'WORKSPACE_REFUSED' });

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
  await config([{ ...entries[0], source_root: '../source' }, entries[1]]);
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

test('TOML opens folders directly, scopes source actions, and avoids home collision', async t => {
  const { base, dir, roots, distDir } = await fixture(t);
  const named = path.join(base, 'A', 'Drawings Anywhere');
  await fs.mkdir(path.join(named, 'portable'), { recursive: true });
  await fs.copyFile(new URL('../fixtures/authoring/plantuml/a.puml', import.meta.url), path.join(roots[0], 'a.puml'));
  const map = 'portable/portable.locus-map.json';
  await fs.writeFile(path.join(named, map), await documentText());
  await fs.writeFile(path.join(roots[1], '.locus-map', 'locus-map.toml'),
    `[[mapSources]]\ndocument = ${JSON.stringify(map)}\ninputs = ["a.puml"]\n`);
  const toml = path.join(dir, 'projects.toml');
  const text = `port = 8088
html_port = 8089
[[projects]]
name = "A folder"
folder = "~/A/Drawings Anywhere"
[[projects]]
name = "From source"
folder = "../B/.locus-map"
source_root = "../A"
`;
  await fs.writeFile(toml, text);
  const cliResult = await exec(process.execPath, [cli, 'view', '--help'], { cwd: base });
  assert.match(cliResult.stdout, /8181/);
  const { spawnSync } = await import('node:child_process');
  const moduleUrl = new URL('../../scripts/lib/project-registry.mjs', import.meta.url).href;
  const report = spawnSync(process.execPath, ['--input-type=module', '-e',
    `import { readWorkspaceRegistry } from ${JSON.stringify(moduleUrl)};
    const registry = await readWorkspaceRegistry(process.cwd());
    console.log(JSON.stringify({ file: registry.file, port: registry.port, htmlPort: registry.htmlPort, selected: registry.list.find(row => row.id === registry.entry)?.name }));
    await registry.close();`],
  { cwd: roots[0], env: { ...process.env, HOME: base, LOCUS_MAP_PROJECTS_FILE: '' }, encoding: 'utf8' });
  assert.equal(report.status, 0, report.stderr);
  assert.deepEqual(JSON.parse(report.stdout), { file: toml, port: 8088, htmlPort: 8089, selected: 'From source' });

  for (const bad of [
    'port = 70000',
    'html_port = 70000',
    text + 'mapSources = [{ document = "a/a.locus-map.json", inputs = ["a.puml"] }]\n',
    text.replace('../B/.locus-map', named),
  ]) {
    const invalid = path.join(dir, 'invalid.toml');
    await fs.writeFile(invalid, bad.replace('~/A/Drawings Anywhere', named));
    await assert.rejects(readProjectRegistry(base, invalid), /Invalid project registry/);
  }
  await fs.writeFile(toml, text.replace('~/A/Drawings Anywhere', named));
  const registry = await readProjectRegistry(roots[0], toml);
  const viewer = await startMapViewer({ registry, distDir });
  try {
    const launch = new URL(viewer.url);
    const [bare, contextual] = registry.list;
    const direct = await registry.get(bare.id);
    const linked = await registry.get(contextual.id);
    assert.equal((await direct.project.catalog()).entry.map, map);
    assert.deepEqual(await direct.project.editorPaths(null), [named]);
    assert.equal(direct.originals, null);
    assert.deepEqual(await linked.project.editorPaths(null), [roots[0]]);
    assert(linked.originals);
    assert.deepEqual(await registry.readMapInputs(bare.id, map), { status: 'unconfigured' });
    assert.equal((await registry.readMapInputs(contextual.id, map)).status, 'unchanged-since-open');
    const client = createProjectClient({ url: launch.href });
    assert.deepEqual((await client.readCatalog()).documents, []);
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

test('default workspace launch without projects.toml does not authorize locus-map.toml taskSources or mapSources', async t => {
  const { spawnSync } = await import('node:child_process');
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'map-default-unauth-')));
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const fakeHome = path.join(base, 'home');
  const repo = path.join(base, 'cloned-repo');
  await fs.mkdir(path.join(fakeHome, '.locus-map'), { recursive: true });
  await fs.mkdir(path.join(repo, '.locus-map', 'overview'), { recursive: true });
  await fs.mkdir(path.join(repo, '.tasks'), { recursive: true });
  await fs.writeFile(path.join(repo, 'input.txt'), 'secret');
  await fs.writeFile(path.join(repo, '.tasks', 'map.mjs'), 'export default {};\n');
  await fs.writeFile(path.join(repo, '.locus-map', 'overview', 'overview.locus-map.json'), await documentText());
  await fs.writeFile(path.join(repo, '.locus-map', 'locus-map.toml'), [
    '[[taskSources]]',
    'name = "Cloned Tasks"',
    'path = ".tasks"',
    '[[mapSources]]',
    'document = "overview/overview.locus-map.json"',
    'inputs = ["input.txt"]',
  ].join('\n') + '\n');

  const moduleUrl = new URL('../../scripts/lib/project-registry.mjs', import.meta.url).href;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { readWorkspaceRegistry } from ${JSON.stringify(moduleUrl)};
    const registry = await readWorkspaceRegistry(process.cwd());
    const tab = registry.list.find(row => row.name === 'cloned-repo');
    const mapInput = await registry.readMapInputs(tab.id, 'overview/overview.locus-map.json');
    const { project } = await registry.get(tab.id);
    const catalog = await project.catalog();
    console.log(JSON.stringify({
      tab,
      mapInput,
      diagnostics: catalog.diagnostics.map(d => d.code),
      hasSourceRootMatch: registry.hasSourceRootMatch,
    }));
    await registry.close();
  `], { cwd: repo, env: { ...process.env, HOME: fakeHome, LOCUS_MAP_PROJECTS_FILE: '' }, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  const result = JSON.parse(run.stdout);
  assert.equal(result.tab.taskSources, undefined);
  assert.equal(result.tab.inputMaps, undefined);
  assert.deepEqual(result.mapInput, { status: 'unconfigured' });
  assert.ok(result.diagnostics.includes('SOURCE_ROOT_REQUIRED'));
  assert.equal(result.hasSourceRootMatch, false);
});

test('self-referential mapSources in one repository degrades only that tab instead of crashing the workspace', async t => {
  const { base, file, entries, roots, config } = await fixture(t);
  const map = 'overview/overview.locus-map.json';
  for (const root of roots) {
    await fs.mkdir(path.join(root, '.locus-map', 'overview'), { recursive: true });
    await fs.writeFile(path.join(root, '.locus-map', map), await documentText());
  }
  await fs.writeFile(path.join(roots[0], '.locus-map', 'locus-map.toml'), [
    '[[mapSources]]',
    `document = ${JSON.stringify(map)}`,
    `inputs = [${JSON.stringify(`.locus-map/${map}`)}]`,
  ].join('\n') + '\n');
  await fs.writeFile(path.join(roots[1], 'src.txt'), 'ok');
  await fs.writeFile(path.join(roots[1], '.locus-map', 'locus-map.toml'), [
    '[[mapSources]]',
    `document = ${JSON.stringify(map)}`,
    'inputs = ["src.txt"]',
  ].join('\n') + '\n');
  await config(entries);

  const registry = await readProjectRegistry(roots[1], file);
  t.after(() => registry.close());
  const [bad, good] = registry.list;
  assert.equal(bad.inputMaps, undefined);
  assert.deepEqual(good.inputMaps, [map]);
  assert.deepEqual(await registry.readMapInputs(bad.id, map), { status: 'unconfigured' });
  assert.equal((await registry.readMapInputs(good.id, map)).status, 'unchanged-since-open');
  const badCatalog = await (await registry.get(bad.id)).project.catalog();
  assert.ok(badCatalog.diagnostics.some(item => item.code === 'FOLDER_CATALOG_UNAVAILABLE' && /own inputs/.test(item.message)));
});

test('exact bookmarks refuse a removed tab even when a legacy selector can still match by case', async t => {
  const { base, file, entries, roots, distDir, config } = await fixture(t);
  const map = 'one/one.locus-map.json';
  for (const root of roots) {
    await fs.mkdir(path.join(root, '.locus-map', 'one'));
    await fs.writeFile(path.join(root, '.locus-map', map), await documentText());
  }
  const alpha = { ...entries[1], name: 'alpha' };
  await config([{ ...entries[0], name: 'Alpha' }, alpha]);
  const start = async port => startMapViewer({ registry: await readProjectRegistry(base, file), distDir, port });
  const first = await start(0);
  const launch = new URL(first.url);
  const bookmark = new URL('/?tab=Alpha&exact=1&map=' + encodeURIComponent(map), launch);
  const resolve = async url => (await fetch(url, { redirect: 'manual' })).headers.get('location');
  try {
    const publicTarget = new URL(await resolve(bookmark), launch);
    assert.equal(publicTarget.searchParams.get('project'), launch.searchParams.get('project'));
    assert.equal(publicTarget.hash, '');
    assert.equal((await createProjectClient({ url: publicTarget.href }).readCatalog()).library.tab, 'Alpha');
    for (const query of ['map=../outside', 'map=one/one.locus-map.json&view=%2F', 'node=abc', 'map=']) {
      const refused = new URL(await resolve(launch.origin + '/?tab=Alpha&exact=1&' + query), launch);
      assert.deepEqual(Object.fromEntries(refused.searchParams), { project: launch.searchParams.get('project'), invalidRoute: '1' });
      assert.equal(refused.hash, '');
    }
    assert.equal(await resolve(bookmark.href + '&exact=1'), null);
    assert.equal(await resolve(bookmark.href + '&cwd=other'), null);
  } finally { await first.close(); }
  await config([alpha]);
  const next = await start(Number(launch.port));
  try {
    assert.equal(await resolve(bookmark), null);
    bookmark.searchParams.delete('exact');
    assert.equal(new URL(await resolve(bookmark), launch).searchParams.get('map'), map);
  } finally { await next.close(); }
});

test('settings actions require an authorized request and the original registered directory', {
  skip: process.platform === 'win32',
}, async t => {
  const { base, file, entries, roots, distDir, config } = await fixture(t);
  const log = path.join(base, 'calls');
  const previous = process.env.PATH;
  for (const name of ['zed', 'open', 'xdg-open']) {
    await fs.writeFile(path.join(base, name), '#!/bin/sh\nprintf "%s\\n" "$@" >> "${0%/*}/calls"\n', { mode: 0o700 });
  }
  await config(entries);
  process.env.PATH = base;
  let viewer;
  try { viewer = await startMapViewer({ registry: await readProjectRegistry(base, file), distDir }); }
  finally { process.env.PATH = previous; }
  try {
    const launch = new URL(viewer.url);
    const project = launch.searchParams.get('project');
    const workspace = new URLSearchParams(launch.hash.slice(1)).get('workspace');
    const action = (kind, query, headers) => fetch(new URL('/api/runtime/' + kind + query, launch), {
      method: 'POST', headers: { Origin: launch.origin, 'X-Locus-Workspace': workspace,
        'X-Locus-Action': kind === 'zed' ? 'open-in-zed' : 'open-in-file-manager', ...headers },
    });
    const folder = `?project=${project}&target=folder`;
    const source = `?project=${project}&target=source`;
    for (const kind of ['zed', 'reveal']) {
      for (const headers of [{ 'X-Locus-Workspace': '' }, { 'X-Locus-Action': 'wrong' }, { Origin: 'https://example.org' }]) {
        assert.equal((await action(kind, folder, headers)).status, 403);
      }
      for (const query of [folder + '&path=/tmp', folder + '&target=source', '?project=bad&target=folder', `?project=${project}&target=/tmp`]) {
        assert.equal((await action(kind, query)).status, 404);
      }
      await assert.rejects(fs.stat(log), { code: 'ENOENT' });
      for (const [query, expected] of [['', file], [folder, path.join(roots[0], '.locus-map')], [source, roots[0]]]) {
        assert.equal((await action(kind, query)).status, 200);
        const args = (await fs.readFile(log, 'utf8')).trim().split('\n');
        const revealParent = !query && kind === 'reveal' && process.platform !== 'darwin';
        assert.equal(args.at(-1), revealParent ? path.dirname(expected) : expected);
        await fs.unlink(log);
      }
    }
    await fs.rename(roots[0], roots[0] + '-old');
    await fs.mkdir(path.join(roots[0], '.locus-map'), { recursive: true });
    assert.equal((await action('zed', source)).status, 404);
    assert.equal((await action('reveal', folder)).status, 404);
    await assert.rejects(fs.stat(log), { code: 'ENOENT' });
  } finally { await viewer.close(); }
});
