import assert from 'node:assert/strict';
import { test } from 'node:test';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import * as fs from 'node:fs/promises';
import { createConnection } from 'node:net';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { availablePort } from '../../src/authoring/browserSession.mjs';
import { createProjectClient } from '../../src/bundle/projectClient.js';
import { launchWorkspace } from '../helpers/workspace-cli.mjs';
import { documentText } from '../fixtures/document.mjs';

const built = { skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' ? 'Set LOCUS_MAP_BROWSER_TESTS=1 after npm run build.' : false };

async function fixture(t) {
  const root = await fs.realpath(await fs.mkdtemp(join(tmpdir(), 'map-workspace-cli-')));
  const home = join(root, 'home');
  await fs.mkdir(home);
  const viewers = [];
  t.after(async () => {
    await Promise.all(viewers.map(viewer => viewer.close()));
    await fs.rm(root, { recursive: true, force: true });
  });
  return { root, home, launch: async (args, options) => {
    const viewer = await launchWorkspace({ cwd: root, home, ...options, args });
    viewers.push(viewer);
    return viewer;
  } };
}

function projects(url) {
  return fetch(new URL('/api/projects', url), { headers: { 'X-Locus-Workspace': new URLSearchParams(url.hash.slice(1)).get('workspace') } });
}

async function checkExpiredLaunch(url) {
  // Tab names are still visible after restart. A stale token cannot read operator metadata.
  const tabs = await (await projects(url)).json();
  assert.deepEqual(tabs, await (await fetch(new URL('/api/projects', url))).json());
  const headers = { 'X-Locus-Workspace': new URLSearchParams(url.hash.slice(1)).get('workspace') };
  const runtime = await (await fetch(new URL('/api/runtime', url), { headers })).json();
  assert.equal(runtime.config, null);
  assert.deepEqual(runtime.projects, []);
}

function client(url) {
  return createProjectClient({ url: url.href, fetcher: (resource, options) =>
    fetch(resource, { ...options, headers: { Origin: url.origin, ...options?.headers } }) });
}

test('workspace ports honor configuration and explicit overrides, and old launch credentials expire', built, async t => {
  const { root, home, launch } = await fixture(t);
  const port = await availablePort();
  const defaultViewer = await launch([]).catch(error => {
    // A normally running viewer may already use the product's default port.
    assert.match(error.message, /Port 8181 is in use/);
    return null;
  });
  if (defaultViewer) {
    assert.equal(defaultViewer.url.port, '8181');
    await defaultViewer.close();
  }

  const library = join(root, '.locus-map'), configDir = join(home, '.locus-map');
  await fs.mkdir(library);
  const current = await launch();
  const { projects: choices } = await (await projects(current.url)).json();
  assert.deepEqual(choices.map(row => row.name), ['Personal', root.split('/').at(-1)]);
  assert.equal(current.url.searchParams.get('project'), choices[1].id);
  await current.close();

  await fs.mkdir(configDir);
  const config = join(configDir, 'projects.toml');
  await fs.writeFile(config, `port = ${port}\n[[projects]]\nname = "Named folder"\nfolder = "${library}"\n`);
  await fs.writeFile(join(configDir, 'projects.json'), '{ignored because TOML exists');
  const first = await launch([]);
  assert.equal(first.url.port, String(port));
  assert.match(first.stderr, /Using project registry .*projects\.toml/);
  await assert.rejects(launch(['--read-only']), new RegExp(`Port ${port} is in use.*--port`));
  const isolated = await launch(['--local', '--port', '0']);
  assert.notEqual(isolated.url.port, String(port));
  assert.equal((await client(isolated.url).readCatalog()).library.sketches, true);
  const free = await launch(['--port', '0']);
  assert.notEqual(free.url.port, String(port));
  assert.equal((await projects(free.url)).status, 200);

  const oldUrl = first.url;
  await first.close();
  const restarted = await launch([]);
  assert.equal(restarted.url.origin, oldUrl.origin);
  await checkExpiredLaunch(oldUrl);
  await assert.rejects(client(oldUrl).readCatalog(), { code: 'PROJECT_ADDRESS_NOT_FOUND' });
  const mixed = new URL(restarted.url);
  mixed.hash = oldUrl.hash;
  const drawing = JSON.stringify({ type: 'excalidraw', version: 2, elements: [], appState: {}, files: {} });
  await assert.rejects(client(mixed).createSketch('Expired', drawing), { code: 'READ_ONLY' });

  const explicit = 'operator.toml';
  await fs.writeFile(join(root, explicit), `[[projects]]\nname = "Explicit file"\nfolder = ".locus-map"\n`);
  const overridden = await launch(['--port', '0'], { override: explicit });
  assert.equal((await (await projects(overridden.url)).json()).projects[0].name, 'Explicit file');
});

test('a second plain launch selects the current project on the same server and refuses a different registry', {
  ...built, skip: built.skip || typeof process.getuid !== 'function',
}, async t => {
  const { root, home, launch } = await fixture(t);
  const port = await availablePort();
  const cli = fileURLToPath(new URL('../../scripts/locus-map.mjs', import.meta.url));
  const config = join(home, '.locus-map', 'projects.toml');
  const first = join(root, 'first'), second = join(root, 'second');
  await fs.mkdir(join(home, '.locus-map'));
  for (const dir of [first, second]) await fs.mkdir(join(dir, '.locus-map'), { recursive: true });
  const settings = `port = ${port}
[[projects]]
name = "First"
folder = "../../first/.locus-map"
source_root = "../../first"
[[projects]]
name = "Second"
folder = "../../second/.locus-map"
source_root = "../../second"
`;
  await fs.writeFile(config, settings);
  const viewer = await launch([], { cwd: first });
  const { projects: tabs } = await (await projects(viewer.url)).json();
  const repeat = ({ cwd = second, override = '' } = {}) => promisify(execFile)(process.execPath, [cli, 'view'], {
    cwd, env: { ...process.env, HOME: home, LOCUS_MAP_PROJECTS_FILE: override }, timeout: 15000,
  });
  const { stdout, stderr } = await repeat();
  const reopened = new URL(stdout.trim());
  assert.match(stderr, /Reusing workspace/);
  assert.equal(reopened.origin, viewer.url.origin);
  assert.equal(reopened.searchParams.get('project'), tabs[1].id);
  assert.equal(client(reopened).canWrite, false);
  assert.deepEqual((await (await projects(reopened)).json()).projects, tabs);
  assert.deepEqual((await (await fetch(new URL('/api/projects', reopened))).json()).projects, tabs);

  const third = join(root, 'third');
  await fs.mkdir(join(third, '.locus-map'), { recursive: true });
  const fallback = await repeat({ cwd: third });
  assert.match(fallback.stderr, /not registered.*Opening the first project/);
  assert.match(fallback.stderr, /\[\[projects\]\]\nname = "third"/);
  assert.equal(new URL(fallback.stdout.trim()).searchParams.get('project'), tabs[0].id);

  const other = join(home, '.locus-map', 'other.toml');
  await fs.writeFile(other, settings);
  const refused = error => !error.stdout && !error.stderr.includes('workspace=') && /Port .* in use/.test(error.stderr);
  await assert.rejects(repeat({ override: other }), refused);
  await fs.writeFile(config, settings.replace('name = "Second"', 'name = "Changed"'));
  await assert.rejects(repeat(), refused);
  assert.equal((await projects(viewer.url)).status, 200);
});

test('a personal library adopts an agent-created directory once and enforces sketch write ownership', built, async t => {
  const { home, launch } = await fixture(t);
  const viewer = await launch();
  const owner = client(viewer.url);
  assert.deepEqual((await owner.readCatalog()).documents, []);
  const library = join(home, '.locus-map', 'maps');
  const validDir = join(library, 'Agent pages', 'valid');
  const wrongDir = join(library, 'Agent pages', 'wrong');
  await fs.mkdir(validDir, { recursive: true });
  await fs.mkdir(wrongDir, { recursive: true });
  await fs.writeFile(join(validDir, 'valid.locus-map.json'), await documentText());
  const drawing = JSON.stringify({ type: 'excalidraw', version: 2, elements: [], appState: {}, files: {} });
  await fs.writeFile(join(wrongDir, 'wrong.locus-map.json'), drawing);
  const refreshed = await owner.readCatalog({ refresh: true });
  assert.deepEqual(refreshed.documents.map(row => row.status), ['available', 'unavailable']);
  await assert.rejects(owner.createSketch('../Escape', drawing), { code: 'INVALID_DOCUMENT' });

  const writes = await Promise.allSettled([owner.createSketch('Sketch', drawing), owner.createSketch('Sketch', drawing)]);
  const saved = writes.find(result => result.status === 'fulfilled')?.value;
  assert(saved);
  assert.equal(writes.find(result => result.status === 'rejected')?.reason.code, 'NAME_CONFLICT');
  const projection = text => JSON.stringify({ ...JSON.parse(drawing), appState: { viewBackgroundColor: text } });
  const preferred = projection('#dedede');
  await owner.sketch(saved.map).save({ revision: saved.revision, text: preferred });
  await assert.rejects(owner.sketch(saved.map).save({ revision: saved.revision, text: projection('#ffffff') }), { code: 'DOCUMENT_CHANGED' });
  const onDisk = join(library, saved.map);
  assert.deepEqual(JSON.parse(await fs.readFile(onDisk, 'utf8')), JSON.parse(preferred));

  const otherViewer = await launch();
  assert.equal((await client(otherViewer.url).sketch(saved.map).read()).readOnly, true);
  await fs.chmod(onDisk, 0o444);
  const readonly = await owner.sketch(saved.map).read();
  assert.equal(readonly.readOnly, true);
  await assert.rejects(owner.sketch(saved.map).save({ revision: readonly.revision, text: drawing }), { code: 'READ_ONLY' });
  await fs.chmod(onDisk, 0o600);
  const otherUrl = new URL(viewer.url);
  otherUrl.hash = '';
  await assert.rejects(client(otherUrl).createSketch('Unassigned', drawing), { code: 'READ_ONLY' });

  await fs.rename(library, library + '-previous');
  await fs.mkdir(library);
  await assert.rejects(owner.readCatalog({ refresh: true }), { code: 'PROJECT_UNAVAILABLE' });
  await assert.rejects(owner.createSketch('Replaced folder', drawing), { code: 'PROJECT_UNAVAILABLE' });
  assert.deepEqual(await fs.readdir(library), []);
});

test('the local CLI resumes a live workspace without writing or trusting a shared URL', {
  ...built, skip: built.skip || typeof process.getuid !== 'function',
}, async t => {
  const { root, home, launch } = await fixture(t);
  const cli = fileURLToPath(new URL('../../scripts/locus-map.mjs', import.meta.url));
  const resume = url => promisify(execFile)(process.execPath, [cli, 'view', '--resume', url],
    { cwd: root, env: { ...process.env, HOME: home } });
  await fs.mkdir(join(root, '.locus-map'));
  const viewer = await launch();
  const { origin, port } = viewer.url;
  const { projects: tabs } = await (await projects(viewer.url)).json();
  const target = new URL('/', origin);
  target.search = new URLSearchParams({ project: tabs[0].id, map: 'one/one.locus-map.json', view: 'diagram', node: 'card' });
  const runtime = await (await fetch(origin + '/api/runtime')).json();
  assert.equal(runtime.workspaceRecovery, 'available');
  assert.deepEqual(runtime.projects, []);
  const directory = join(tmpdir(), `lm-${process.getuid()}-${runtime.pid}-${port}`);
  assert.equal((await fs.lstat(directory)).mode & 0o777, 0o700);
  await assert.rejects(launch(['--port', port]), error =>
    error.message.includes('locus-map view --resume ' + origin + '/') && !error.message.includes('workspace='));
  const result = await resume(target.href);
  const recovered = new URL(result.stdout.trim());
  assert.equal(recovered.origin, origin);
  assert.equal(recovered.search, target.search + '&resume=1');
  assert.equal((await projects(recovered)).status, 200);
  assert.equal(client(recovered).canWrite, false);
  assert.equal(result.stderr, '');
  assert.deepEqual((await (await fetch(origin + '/api/projects')).json()).projects, tabs);
  assert.equal(new URL((await resume(origin + '/')).stdout.trim()).search, viewer.url.search + '&resume=1');
  for (const bad of [target.href + '#write=fake', target.href + '&node=duplicate', target.href + '&path=other',
    origin + '/?cwd=here', origin + '/api/runtime', origin.replace('127.0.0.1', 'example.com')]) {
    await assert.rejects(resume(bad), error => !error.stdout && !error.stderr.includes('workspace='));
  }
  async function assertNoPrivateReply(dir) {
    const socket = createConnection(join(dir, 'resume'));
    for await (const chunk of socket) assert.equal(chunk.length, 0, 'the server must refuse an unsafe recovery directory');
  }
  assert.equal((await fs.lstat(join(directory, 'resume'))).mode & 0o777, 0o600);
  await fs.chmod(directory, 0o755);
  try {
    await assert.rejects(resume(target.href), /Cannot resume/);
    await assertNoPrivateReply(directory);
  } finally { await fs.chmod(directory, 0o700); }
  const moved = join(root, 'moved-recovery');
  await fs.rename(directory, moved);
  try {
    await fs.mkdir(directory, { mode: 0o700 });
    await assertNoPrivateReply(moved);
  } finally {
    await fs.rmdir(directory);
    await fs.rename(moved, directory);
  }
  await viewer.close();
  await assert.rejects(fs.lstat(directory), { code: 'ENOENT' });
  await assert.rejects(resume(target.href), /Cannot resume/);
  const restarted = await launch(['--port', port, '--read-only']);
  await checkExpiredLaunch(recovered);
  await assert.rejects(resume(target.href), /Cannot resume/);
  const readOnly = new URL((await resume(origin + '/')).stdout.trim());
  assert.equal((await projects(readOnly)).status, 200);
  assert.equal(client(readOnly).canWrite, false);
  await restarted.close();
  await launch(['--port', port, '--local']);
  await assert.rejects(resume(origin + '/'), /Cannot resume/);
});

test('workspace shutdown preserves replacements of the socket or its directory', {
  skip: typeof process.getuid !== 'function',
}, async t => {
  const { serveWorkspaceResume } = await import('../../scripts/lib/workspace-resume.mjs');
  for (const replaceDirectory of [true, false]) {
    const port = await availablePort();
    const directory = join(tmpdir(), `lm-${process.getuid()}-${process.pid}-${port}`);
    const close = await serveWorkspaceResume(port, { entry: 'one', list: [{ id: 'one' }] }, 'fixture');
    const socket = join(directory, 'resume');
    const original = replaceDirectory ? directory : socket;
    const scratch = await fs.mkdtemp(join(tmpdir(), 'map-socket-test-'));
    const moved = join(scratch, 'original');
    t.after(async () => {
      await fs.rm(directory, { recursive: true, force: true });
      await fs.rm(scratch, { recursive: true, force: true });
    });
    try {
      await fs.rename(original, moved);
      if (replaceDirectory) await fs.mkdir(directory, { mode: 0o700 });
      await fs.writeFile(socket, 'replacement', { flag: 'wx' });
    } finally { await close(); }
    assert.equal(await fs.readFile(socket, 'utf8'), 'replacement');
  }
});
