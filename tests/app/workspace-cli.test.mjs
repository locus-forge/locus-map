import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as fs from 'node:fs/promises';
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
  await assert.rejects(launch([]), new RegExp(`Port ${port} is in use.*--port`));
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
  assert.equal((await projects(oldUrl)).status, 403);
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
