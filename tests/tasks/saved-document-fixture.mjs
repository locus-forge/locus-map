import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { startMapViewer } from '../../scripts/lib/map-viewer-server.mjs';
import { readProjectRegistry } from '../../scripts/lib/project-registry.mjs';
import { projectView } from '../../src/adapter/chain.js';
import { reconcileMapPresentation } from '../../src/adapter/editGeometry.js';
import { loadChainBundle, saveChainBundle } from '../../src/bundle/chain.js';
import { openLocalDocument } from '../../src/bundle/localDocument.mjs';

// Build through the public CLI, move one card, then read that exact file through both server paths.
export async function savedTaskFixture(root) {
  const tasksDir = join(root, 'items');
  for (const [id, title, status, meta] of [['T-1', 'First task', 'planning', ''],
    ['T-2', 'Second task', 'doing', 'depends_on: T-1\ndescription: "**literal**"\n']]) {
    const directory = join(tasksDir, id);
    await mkdir(directory, { recursive: true });
    const body = id === 'T-1' ? 'First original' : '# Second task\n\n' + 'A paragraph.\n\n'.repeat(250) + '## Last heading';
    await writeFile(join(directory, 'task.md'), `---\nschema: task.v3\nid: ${id}\ntitle: ${title}\nstatus: ${status}\n${meta}---\n${body}`);
  }
  await copyFile(new URL('../../skills/locus-map/assets/task-map.mjs', import.meta.url), join(tasksDir, 'map.mjs'));
  const cli = fileURLToPath(new URL('../../scripts/locus-map.mjs', import.meta.url));
  const { stdout } = await promisify(execFile)(process.execPath, [cli, 'build', '--tasks-dir', 'items'], { cwd: root });
  const result = JSON.parse(stdout);
  assert.equal(result.bundlePath, 'items/map.locus-map.json');
  assert.equal(result.outputDir, undefined);
  assert.equal(result.render, 'passed');
  const filePath = join(root, result.bundlePath);
  const loaded = await loadChainBundle(await readFile(filePath));
  const viewId = loaded.chain.rootViewId, before = loaded.scenes[viewId], moved = structuredClone(before);
  const target = element => element.customData?.locusMap?.semanticId === 'task:T-2';
  for (const el of moved.elements.filter(target)) { el.x += 48; el.y += 32; }
  moved.elements = reconcileMapPresentation(projectView(loaded.model, loaded.chain, viewId), before.elements, moved.elements);
  const arrow = scene => scene.elements.find(el => el.type === 'arrow');
  assert.notDeepEqual(arrow(moved).points, arrow(before).points);
  assert.equal(moved.elements.find(target).x, before.elements.find(target).x + 48);
  const edited = await saveChainBundle({ ...loaded, scenes: { [viewId]: moved }, baselineScenes: loaded.scenes });
  const savedScene = JSON.parse(edited).scenes[viewId];
  assert.deepEqual(arrow(savedScene).points, arrow(moved).points);
  assert.deepEqual(savedScene.elements.filter(target).map(el => [el.id, el.x, el.y]),
    moved.elements.filter(target).map(el => [el.id, el.x, el.y]));
  await writeFile(filePath, edited);

  const author = await openLocalDocument({ filePath, readOnly: true });
  let document;
  try { document = await author.read(); } finally { await author.close(); }
  const libraryDir = join(root, '.locus-map');
  await mkdir(libraryDir, { recursive: true });
  await writeFile(join(libraryDir, 'locus-map.toml'), 'taskSources = [{ name = "Local tasks", path = "items" }]\n');
  const registryPath = join(root, 'registry.toml');
  await writeFile(registryPath, `[[projects]]
name = "Work"
folder = ".locus-map"
source_root = "."
`);
  const registry = await readProjectRegistry(root, registryPath);
  const distDir = join(root, 'static');
  await mkdir(distDir);
  await writeFile(join(distDir, 'index.html'), 'Viewer');
  const server = await startMapViewer({ registry, readOnly: true, distDir });
  try {
    const url = new URL('/api/project/tasks', server.url);
    url.search = new URLSearchParams({ project: registry.entry, source: '0' });
    const headers = { 'X-Locus-Workspace': new URLSearchParams(new URL(server.url).hash.slice(1)).get('workspace') };
    const canvas = await (await fetch(url, { headers })).json();
    assert.equal(canvas.status, 'ready');
    assert.deepEqual(document.bundle.scenes[viewId], savedScene);
    assert.deepEqual(canvas.bundle, document.bundle);
    url.searchParams.set('task', 'T-2');
    const original = await (await fetch(url, { headers })).json();
    assert.equal(original.status, 'original');
    return { canvas, document, original };
  } finally { await server.close({ force: true }); }
}
