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
    await assert.rejects(redirectedClient.openInEditor(map), { code: 'WORKSPACE_REFUSED' });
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

test('registered <repo>/.locus-map tab without source_root infers repo root only for originals without altering source, workspace, runtime, or generator cwd', async t => {
  const { base, file, roots, distDir, config } = await fixture(t);
  const repo = roots[0];
  const map = 'exp/exp.locus-map.json';
  const noteRel = '.locus-map/exp/alpha/note.md';
  const htmlRel = 'reports/exec.html';
  const citedRel = 'src/app.js';
  const htmlBody = '<!doctype html><title>Exec</title><p>Inferred HTML</p>';
  await fs.mkdir(path.join(repo, '.locus-map', 'exp', 'alpha'), { recursive: true });
  await fs.mkdir(path.join(repo, '.locus-map', 'gen'), { recursive: true });
  await fs.mkdir(path.join(repo, 'reports'), { recursive: true });
  await fs.mkdir(path.join(repo, 'src'), { recursive: true });
  await fs.mkdir(path.join(repo, '.tasks'), { recursive: true });
  await fs.writeFile(path.join(repo, noteRel), '# Alpha experiment\n\nLive linked note.\n');
  await fs.writeFile(path.join(repo, htmlRel), htmlBody);
  await fs.writeFile(path.join(repo, citedRel), 'export const ok = true;\n');
  await fs.writeFile(path.join(repo, 'input.txt'), 'data');
  await fs.writeFile(path.join(repo, '.tasks', 'map.mjs'), 'export default {};\n');
  const genDir = path.join(repo, '.locus-map', 'gen');
  const genCwdFile = path.join(genDir, 'observed-cwd.txt');
  await fs.writeFile(
    path.join(genDir, 'gen.mjs'),
    `import fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(genCwdFile)}, process.cwd());\n`,
  );

  const { loadChainBundle, saveChainBundle } = await import('../../src/bundle/chain.js');
  const loaded = await loadChainBundle(await documentText());
  const firstNode = { ...loaded.model.nodes[0], sources: [citedRel] };
  const model = {
    ...loaded.model,
    nodes: [firstNode, ...loaded.model.nodes.slice(1)],
    reading: {
      files: {
        note: { kind: 'original', sourcePath: noteRel },
        report: { kind: 'original', sourcePath: htmlRel },
      },
      items: { [firstNode.id]: ['note', 'report'] },
    },
  };
  await fs.writeFile(path.join(repo, '.locus-map', map), await saveChainBundle({ ...loaded, model }));
  await fs.writeFile(path.join(repo, '.locus-map', 'locus-map.toml'), [
    '[[taskSources]]',
    'name = "Tasks"',
    'path = ".tasks"',
    '[[mapSources]]',
    `document = ${JSON.stringify(map)}`,
    'inputs = ["input.txt"]',
  ].join('\n') + '\n');

  // Register folder = "../A/.locus-map" WITHOUT source_root, plus an external folder without .locus-map basename.
  const externalLib = path.join(base, 'external-maps');
  await fs.mkdir(path.join(externalLib, 'exp'), { recursive: true });
  await fs.writeFile(path.join(externalLib, map), await saveChainBundle({ ...loaded, model }));
  await config([
    { name: 'InferredRepo', folder: '../A/.locus-map' },
    { name: 'ExternalOnly', folder: '../external-maps' },
  ]);

  const zedLog = path.join(base, 'zed-calls.log');
  const stubBin = path.join(base, 'stub-bin');
  const prevPath = process.env.PATH;
  if (process.platform !== 'win32') {
    await fs.mkdir(stubBin, { recursive: true });
    await fs.writeFile(path.join(stubBin, 'zed'), `#!/bin/sh\nprintf "%s\\n" "$@" >> ${JSON.stringify(zedLog)}\n`, { mode: 0o700 });
    process.env.PATH = stubBin;
  }
  t.after(() => { process.env.PATH = prevPath; });
  const registry = await readProjectRegistry(base, file);
  const viewer = await startMapViewer({ registry, distDir, readOnly: true });
  t.after(() => viewer.close());

  const [inferredTab, externalTab] = registry.list;
  assert.equal(registry.hasOriginals, true, 'hasOriginals must stay true when only an inferred tab has originals');
  assert.equal(viewer.htmlPort, Number(new URL(viewer.url).port), 'sandboxed HTML server must start for inferred originals');
  assert.equal(inferredTab.taskSources, undefined);
  assert.equal(inferredTab.inputMaps, undefined);
  assert.equal(registry.hasSourceRootMatch, false);
  assert.equal(registry.resumeBindings[0].sourceRoot, null);
  assert.equal(registry.resumeBindings[0].authorized, false);
  assert.deepEqual(await registry.readMapInputs(inferredTab.id, map), { status: 'unconfigured' });

  // Runtime metadata and directory targets must NOT report an inferred source_root.
  const runtime = await registry.runtimeProjects();
  assert.equal(runtime[0].sourceRoot, null);
  assert.equal(runtime[0].sourceStatus, null);
  assert.equal(await registry.runtimeDirectory(inferredTab.id, 'source'), null);
  assert.equal(await registry.runtimeDirectory(inferredTab.id, 'folder'), path.join(repo, '.locus-map'));

  // Workspace stays library-scoped (sourceDeclared: false), folder action opens .locus-map, and generator cwd stays topicDir.
  const inferredContext = await registry.get(inferredTab.id);
  process.env.PATH = prevPath;
  assert.equal(inferredContext.project.workspace.sourceDeclared, false);
  assert.equal(inferredContext.project.workspace.projectPath, path.join(repo, '.locus-map'));
  assert.deepEqual(await inferredContext.project.editorPaths(null), [path.join(repo, '.locus-map')]);
  const inferredCatalog = await inferredContext.project.catalog(false, { buildAvailable: true });
  assert.ok(inferredCatalog.diagnostics.some(d => d.code === 'SOURCE_ROOT_REQUIRED'));
  const genDoc = inferredCatalog.documents.find(d => d.id === 'gen/gen.locus-map.json');
  assert.equal(genDoc?.diagnostic?.code, 'TOPIC_GENERATOR');
  const genResult = await inferredContext.project.buildTopic(genDoc.id, genDoc.buildVersion);
  assert.equal(genResult.kind, 'script');
  assert.equal(await fs.readFile(genCwdFile, 'utf8'), genDir);

  // Linked Markdown, HTML preview/frame routes, and original/source Zed actions work through inferred originals.
  const wsOrigin = new URL(viewer.url).origin;
  const workspaceToken = new URLSearchParams(new URL(viewer.url).hash.slice(1)).get('workspace');
  const inferredRes = await fetch(`${wsOrigin}/?tab=InferredRepo`, { redirect: 'manual' });
  const viewerHeaders = { 'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-Dest': 'empty' };
  const inferredClient = createProjectClient({
    url: new URL(inferredRes.headers.get('location'), wsOrigin).href,
    fetcher: (request, options) => fetch(request, { ...options, headers: { ...viewerHeaders, ...options?.headers } }),
  }).document(map);
  const inferredDoc = await inferredClient.read();
  assert.equal(inferredDoc.linkedMarkdownAvailable, undefined);
  assert.equal(await inferredClient.readOriginalMarkdown('note', noteRel), '# Alpha experiment\n\nLive linked note.\n');
  assert.ok(inferredDoc.originalHtmlUrls['file:report']?.startsWith('/html/'));
  const frameHref = inferredDoc.originalHtmlFrameUrls['file:report'];
  assert.ok(frameHref?.startsWith('/html-frame/'));
  const frameResponse = await fetch(new URL(frameHref, wsOrigin), {
    headers: { 'Sec-Fetch-Dest': 'iframe', 'Sec-Fetch-Site': 'same-origin' },
  });
  assert.equal(frameResponse.status, 200);
  assert.equal(await frameResponse.text(), htmlBody);
  assert.ok(Object.hasOwn(inferredDoc.originals, 'note'));
  assert.ok(Object.hasOwn(inferredDoc.sourceFiles, citedRel));
  if (process.platform !== 'win32') {
    assert.equal(inferredDoc.originals.note, 'available');
    assert.equal(inferredDoc.sourceFiles[citedRel].editor, 'available');
    const zedHeaders = { Origin: wsOrigin, 'X-Locus-Workspace': workspaceToken, 'X-Locus-Action': 'open-in-zed' };
    const openNote = await fetch(
      `${wsOrigin}/api/original?project=${encodeURIComponent(inferredTab.id)}&map=${encodeURIComponent(map)}&file=note&source=${encodeURIComponent(noteRel)}`,
      { method: 'POST', headers: zedHeaders },
    );
    assert.equal(openNote.status, 200);
    const openCited = await fetch(
      `${wsOrigin}/api/original/source?project=${encodeURIComponent(inferredTab.id)}&map=${encodeURIComponent(map)}&source=${encodeURIComponent(citedRel)}`,
      { method: 'POST', headers: zedHeaders },
    );
    assert.equal(openCited.status, 200);
    const openFolder = await fetch(
      `${wsOrigin}/api/project/zed?project=${encodeURIComponent(inferredTab.id)}`,
      { method: 'POST', headers: zedHeaders },
    );
    assert.equal(openFolder.status, 200);
    const openRuntimeSource = await fetch(
      `${wsOrigin}/api/runtime/zed?project=${encodeURIComponent(inferredTab.id)}&target=source`,
      { method: 'POST', headers: zedHeaders },
    );
    assert.equal(openRuntimeSource.status, 404);
    assert.deepEqual((await fs.readFile(zedLog, 'utf8')).trim().split('\n'), [
      '--', path.join(repo, noteRel),
      '--', path.join(repo, citedRel),
      '--', path.join(repo, '.locus-map'),
    ]);
  }

  // External folder not named .locus-map keeps originals unbound.
  const externalContext = await registry.get(externalTab.id);
  assert.equal(externalContext.originals, null);
  const externalRes = await fetch(`${wsOrigin}/?tab=ExternalOnly`, { redirect: 'manual' });
  const externalClient = createProjectClient({ url: new URL(externalRes.headers.get('location'), wsOrigin).href }).document(map);
  assert.equal((await externalClient.read()).linkedMarkdownAvailable, false);
});

test('inferred originals reject symlink aliases, home, personal, root, and explicit missing source_root while preserving OS parent aliases', async t => {
  const { base, file, roots, config } = await fixture(t);
  const repo = roots[0];
  const externalLib = path.join(base, 'external-maps');
  await fs.mkdir(externalLib, { recursive: true });

  // 1. Symlink alias with a non-.locus-map basename -> rejected.
  const aliasOtherName = path.join(base, 'alias-lib');
  await fs.symlink(path.join(repo, '.locus-map'), aliasOtherName);
  // 2. Symlink named .locus-map itself pointing to another .locus-map -> rejected.
  const symHost = path.join(base, 'sym-host');
  await fs.mkdir(symHost, { recursive: true });
  await fs.symlink(path.join(roots[1], '.locus-map'), path.join(symHost, '.locus-map'));
  // 3. Symlink named .locus-map itself pointing to an external directory -> rejected.
  const symExternalHost = path.join(base, 'sym-external-host');
  await fs.mkdir(symExternalHost, { recursive: true });
  await fs.symlink(externalLib, path.join(symExternalHost, '.locus-map'));

  await config([
    { name: 'AliasOther', folder: '../alias-lib' },
    { name: 'SymDotLocusMap', folder: '../sym-host/.locus-map' },
    { name: 'SymExternal', folder: '../sym-external-host/.locus-map' },
    { name: 'RootDotLocusMap', folder: '/.locus-map' },
  ]);
  const symRegistry = await readProjectRegistry(base, file);
  t.after(() => symRegistry.close());
  assert.equal(symRegistry.hasOriginals, false);
  for (const row of symRegistry.list.slice(0, 3)) {
    const context = await symRegistry.get(row.id);
    assert.equal(context.originals, null, `${row.name} must not infer originals through a symlink`);
  }

  // 4. Explicit missing source_root must NOT fall back to inferring parent repo.
  await config([{ name: 'ExplicitMissing', folder: '../A/.locus-map', source_root: '../does-not-exist' }]);
  const missingSourceRegistry = await readProjectRegistry(base, file);
  t.after(() => missingSourceRegistry.close());
  assert.equal(missingSourceRegistry.hasOriginals, false);
  const [missingRuntime] = await missingSourceRegistry.runtimeProjects();
  assert.equal(missingRuntime.sourceRoot, path.join(base, 'does-not-exist'));
  assert.equal(missingRuntime.sourceStatus, 'missing');
  const missingContext = await missingSourceRegistry.get(missingSourceRegistry.list[0].id);
  assert.equal(missingContext.project.workspace.sourceDeclared, true);
  assert.equal(missingContext.project.workspace.projectAvailable, false);
  assert.deepEqual(
    await missingContext.originals.readMarkdown({ bundle: { model: {} } }, 'note', 'note.md'),
    { code: 'SOURCE_ROOT_UNAVAILABLE', reason: 'The declared source root is unavailable. Restart the viewer with its repository directory.' },
  );

  // 5. Home (~/.locus-map), Personal (~/.locus-map/maps), and nested .locus-map inside Personal must not infer originals.
  const { spawnSync } = await import('node:child_process');
  const fakeHome = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'map-home-infer-')));
  t.after(() => fs.rm(fakeHome, { recursive: true, force: true }));
  await fs.mkdir(path.join(fakeHome, '.locus-map', 'maps', 'nested', '.locus-map'), { recursive: true });
  const homeToml = path.join(fakeHome, '.locus-map', 'projects.toml');
  await fs.writeFile(homeToml, tomlFor([
    { name: 'HomeDot', folder: '~/.locus-map' },
    { name: 'Personal', folder: '~/.locus-map/maps' },
    { name: 'NestedPersonal', folder: '~/.locus-map/maps/nested/.locus-map' },
  ]));
  const moduleUrl = new URL('../../scripts/lib/project-registry.mjs', import.meta.url).href;
  const homeCheck = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { readProjectRegistry } from ${JSON.stringify(moduleUrl)};
    const registry = await readProjectRegistry(process.cwd(), ${JSON.stringify(homeToml)});
    const originals = [];
    for (const row of registry.list) {
      const ctx = await registry.get(row.id);
      originals.push({ name: row.name, hasOriginals: ctx.originals !== null });
    }
    console.log(JSON.stringify({ registryHasOriginals: registry.hasOriginals, originals }));
    await registry.close();
  `], { cwd: fakeHome, env: { ...process.env, HOME: fakeHome, LOCUS_MAP_PROJECTS_FILE: '' }, encoding: 'utf8' });
  assert.equal(homeCheck.status, 0, homeCheck.stderr);
  assert.deepEqual(JSON.parse(homeCheck.stdout), {
    registryHasOriginals: false,
    originals: [
      { name: 'HomeDot', hasOriginals: false },
      { name: 'Personal', hasOriginals: false },
      { name: 'NestedPersonal', hasOriginals: false },
    ],
  });

  // An alias above the actual library (as with /var on macOS) does not turn the library itself into a link.
  const rawTmp = path.join(base, 'temp-alias');
  await fs.mkdir(path.join(base, 'temp-real'));
  await fs.symlink(path.join(base, 'temp-real'), rawTmp);
  const aliasRepo = path.join(rawTmp, 'var-repo');
  const aliasDot = path.join(aliasRepo, '.locus-map');
  await fs.mkdir(aliasDot, { recursive: true });
  await fs.writeFile(path.join(aliasRepo, 'note.md'), '# Alias Parent Note\n');
  const symUnderAliasParent = path.join(rawTmp, 'sym-under-alias');
  await fs.mkdir(symUnderAliasParent, { recursive: true });
  await fs.symlink(aliasDot, path.join(symUnderAliasParent, '.locus-map'));
  const varToml = path.join(rawTmp, 'projects.toml');
  await fs.writeFile(varToml, tomlFor([{ name: 'VarParentRepo', folder: aliasDot }]));
  const varRegistry = await readProjectRegistry(rawTmp, varToml);
  t.after(() => varRegistry.close());
  assert.equal(varRegistry.hasOriginals, true);
  const varCtx = await varRegistry.get(varRegistry.list[0].id);
  assert.ok(varCtx.originals, 'real .locus-map under OS parent alias (e.g. macOS /var) must infer originals');
  const readBack = await varCtx.originals.readMarkdown(
    { bundle: { model: { reading: { files: { n: { kind: 'original', sourcePath: 'note.md' } } } } } },
    'n',
    'note.md',
  );
  assert.deepEqual(readBack, { text: '# Alias Parent Note\n' });

  // Even under the same OS parent alias, a symlinked .locus-map itself must still be rejected.
  await fs.writeFile(varToml, tomlFor([{ name: 'VarParentSym', folder: path.join(symUnderAliasParent, '.locus-map') }]));
  const varSymRegistry = await readProjectRegistry(rawTmp, varToml);
  t.after(() => varSymRegistry.close());
  assert.equal(varSymRegistry.hasOriginals, false);
  assert.equal((await varSymRegistry.get(varSymRegistry.list[0].id)).originals, null);
});

test('Viewer builds cannot recover an implicit originals root from the canonical target of an alias', async t => {
  const { base, file, roots, config } = await fixture(t);
  const library = path.join(roots[0], '.locus-map');
  const topic = path.join(library, 'review');
  await fs.mkdir(topic);
  await fs.symlink(library, path.join(base, 'alias'));
  await fs.writeFile(path.join(topic, 'review.mjs'), `export default {
    schemaVersion: 1, id: 'review', title: 'Review', profile: 'editorial-v5', layout: { mode: 'auto' },
    nodes: [{ id: 'a', label: 'Alpha', kind: 'component',
      materials: [{ original: 'local.md' }, 'missing.md'] }],
    relations: [],
  };`);
  await config([{ name: 'Alias', folder: '../alias' }]);
  const registry = await readProjectRegistry(base, file);
  t.after(() => registry.close());
  const { project, originals } = await registry.get(registry.entry);
  assert.equal(originals, null);
  const catalog = await project.catalog(false, { buildAvailable: true });
  const unbuilt = catalog.documents.find(row => row.id === 'review/review.locus-map.json');
  // The missing packaged file stops a regressed build before Chromium launches.
  await assert.rejects(() => project.buildTopic(unbuilt.id, unbuilt.buildVersion),
    error => error.diagnostics?.some(d => d.code === 'INVALID_DETAILS_FILE' && /without a source root/.test(d.message)));
});

test('inferred originals never change project matching and explicit source_root tabs take precedence in nested cwd', async t => {
  const { base, file, config } = await fixture(t);
  const outer = path.join(base, 'outer');
  const inner = path.join(outer, 'sub');
  const nestedCwd = path.join(inner, 'src');
  const explicitLib = path.join(base, 'explicit-lib');
  const otherLib = path.join(base, 'other-lib');
  await fs.mkdir(path.join(outer, '.locus-map'), { recursive: true });
  await fs.mkdir(path.join(inner, '.locus-map'), { recursive: true });
  await fs.mkdir(nestedCwd, { recursive: true });
  await fs.mkdir(explicitLib, { recursive: true });
  await fs.mkdir(otherLib, { recursive: true });

  // 1. Deeper inferred tab (outer/sub/.locus-map without source_root) must NOT steal nested cwd from explicit source_root tab (outer).
  await config([
    { name: 'InferredInner', folder: '../outer/sub/.locus-map' },
    { name: 'ExplicitOuter', folder: '../explicit-lib', source_root: '../outer' },
  ]);
  const nestedReg = await readProjectRegistry(nestedCwd, file);
  t.after(() => nestedReg.close());
  const [innerTab, outerTab] = nestedReg.list;
  assert.equal(nestedReg.matchedCurrent, true);
  assert.equal(nestedReg.entry, outerTab.id);
  assert.equal(await nestedReg.resolveEntry({ cwd: nestedCwd }), outerTab.id);
  // Exact match on inner's own .locus-map folder or inside it still selects InferredInner.
  assert.equal(await nestedReg.resolveEntry({ cwd: inner }), innerTab.id);
  assert.equal(await nestedReg.resolveEntry({ cwd: path.join(inner, '.locus-map') }), innerTab.id);

  // 2. Same-repo inferred tab listed first must NOT beat a later explicit source_root tab in a nested cwd.
  await config([
    { name: 'InferredOuter', folder: '../outer/.locus-map' },
    { name: 'ExplicitOuter', folder: '../explicit-lib', source_root: '../outer' },
  ]);
  const sameRepoReg = await readProjectRegistry(nestedCwd, file);
  t.after(() => sameRepoReg.close());
  assert.equal(sameRepoReg.matchedCurrent, true);
  assert.equal(sameRepoReg.entry, sameRepoReg.list[1].id);
  assert.equal(await sameRepoReg.resolveEntry({ cwd: nestedCwd }), sameRepoReg.list[1].id);

  // 3. Without any explicit source_root tab, inferred-only tab does NOT match an unrelated nested subdir.
  await config([
    { name: 'OtherFirst', folder: '../other-lib' },
    { name: 'InferredOuter', folder: '../outer/.locus-map' },
  ]);
  const unmatchedReg = await readProjectRegistry(nestedCwd, file);
  t.after(() => unmatchedReg.close());
  assert.equal(unmatchedReg.matchedCurrent, false);
  assert.equal(unmatchedReg.entry, unmatchedReg.list[0].id);
});
