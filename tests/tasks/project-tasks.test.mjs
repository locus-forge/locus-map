import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { readProjectRegistry } from '../../scripts/lib/project-registry.mjs';
import { parseTaskSources } from '../../scripts/lib/project-tasks.mjs';
import { startMapViewer } from '../../scripts/lib/map-viewer-server.mjs';
import { captureLocalTasks } from '../../src/tasks/locus.mjs';
import { taskRelationKey } from '../../src/tasks/taskIndex.js';
import { taskStatusColor } from '../../src/adapter/cards/taskStatus.js';
import { attachDrawMetadata } from '../../src/adapter/drawProjection.js';
import { buildDrawScene } from '../../src/adapter/skeleton.js';
import { buildExample, fixtureBuild } from './authored-map.js';
import { sourcePrimitives } from '../../src/authoring/sourceView.js';
import { publishOutput } from '../../src/authoring/buildDelivery.mjs';
import { loadChainBundle, saveChainBundle } from '../../src/bundle/chain.js';
import { openLocalDocument } from '../../src/bundle/localDocument.mjs';
import { buildTaskDocument } from '../../scripts/lib/task-map-build.mjs';
import { installSuiteStateDir } from '../helpers/local-state.mjs';

await installSuiteStateDir();

async function fixture(t) {
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'project-tasks-')));
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const repo = path.join(base, 'repository');
  const source = { name: 'Work', path: 'work/items', includeArchived: true };
  const root = path.join(repo, source.path);
  await fs.mkdir(root, { recursive: true });
  const write = async (folder, id, fields = '', body = 'Original description') => {
    const dir = path.join(root, folder);
    await fs.mkdir(dir, { recursive: true });
    const text = `---\nschema: task.v3\nid: ${id}\ntitle: "Work: ${id}"\nstatus: doing\n${fields}---\n\n${body}\n`;
    await fs.writeFile(path.join(dir, 'task.md'), text);
    return text;
  };
  return { base, repo, source, root, write };
}

test('selected local records preserve direction, nested hierarchy, archive policy and original text', async t => {
  const { repo, source, write } = await fixture(t);
  await write('_archive/W-1-old', 'W-1');
  await write('W-2-work', 'W-2', 'depends_on: [W01, W-8]\ndescription: "Literal **description**"\n', '## Original description\n\n- *Item*');
  await write('W-2-work/subtasks/prep', 'W-2-prep', 'parent: W-2\n');
  const s = await captureLocalTasks(repo, source);
  assert.deepEqual(s.relations, [
    { type: 'blocks', from: 'W-1', to: 'W-2' }, { type: 'parent', from: 'W-2', to: 'W-2-prep' },
  ]);
  const p = buildExample(s);
  assert.deepEqual(p.model.edges.map(e => [e.from, e.label, e.to]), [
    ['task:W-1', 'Blocks', 'task:W-2'], ['task:W-2', 'Parent of', 'task:W-2-prep'],
  ]);
  const preview = p.tasks.find(task => task.id === 'W-2');
  assert.equal(preview.locator, 'work/items/W-2-work/task.md');
  assert(!Object.hasOwn(preview, 'excerpt') && !Object.hasOwn(preview, 'body'));
  assert(preview.references.includes('Prerequisite: W-8 (unresolved)'));
  assert.equal(p.model.nodes.find(node => node.id === 'task:W-2').technical.responsibility, 'Literal **description**');
  const literal = { ...s.tasks[0], title: '- # Heading', description: '1. 2. Verify the setup' };
  const page = buildExample({ tasks: [literal], relations: [] });
  assert.equal(page.tasks[0].title, literal.title);
  assert.equal(page.model.nodes[0].technical.responsibility, '“1. 2. Verify the setup”');
  const active = await captureLocalTasks(repo, { ...source, includeArchived: false });
  assert.equal(active.tasks.length, 2);
  assert.equal(active.relations.length, 1);
});

test('working, draft and archived tasks share one vertical canvas with complete hierarchy and prerequisite edges', async t => {
  const { repo, source, write } = await fixture(t);
  await write('W-2-family', 'W-2');
  await write('_archive/W-1-old', 'W-1', 'parent: W-2\n');
  await write('W-2-family/subtasks/build', 'W-2-build', 'depends_on: W-1\n');
  await write('W-2-family/subtasks/check', 'W-2-check', 'depends_on: W-2-build\n');
  for (let i = 10; i < 40; i++) await write('_archive/W-' + i, 'W-' + i);
  const snapshot = await captureLocalTasks(repo, source);
  snapshot.tasks.find(t => t.id === 'W-2-check').status = 'draft';
  const canvas = buildExample(snapshot);
  assert.equal(canvas.tasks.length, snapshot.tasks.length);
  assert.equal(canvas.tasks.filter(t => t.archived).length, 31);
  assert.equal(canvas.model.edges.length, snapshot.relations.length);
  const { positions } = canvas.model.layout;
  const p = id => positions['task:' + id];
  assert(p('W-2').y < p('W-1').y && p('W-1').y < p('W-2-build').y && p('W-2-build').y < p('W-2-check').y);
  assert(p('W-2').x < p('W-2-build').x);
  assert.equal(p('W-10').x, p('W-39').x);
  assert(p('W-39').y > p('W-10').y);
  assert.deepEqual(taskRelationKey(canvas.model).map(key => [key.label, key.strokeStyle]).sort(),
    [['Blocks', 'solid'], ['Parent of', 'dashed']]);
  const built = buildDrawScene(canvas.model).build;
  assert.deepEqual(built.diagnostics, []);
  const arrows = built.elements.filter(e => e.type === 'arrow' && e.id.startsWith('lm:edge:'));
  assert.equal(arrows.length, canvas.model.edges.length);
  for (const arrow of arrows) {
    assert.deepEqual(arrow.roundness, { type: 2 });
    const [dx, dy] = arrow.points.at(-1);
    const distance = ([x, y]) => Math.abs(x * dy - y * dx) / Math.hypot(dx, dy);
    assert(arrow.points.slice(1, -1).some(point => distance(point) >= 4), 'A visibly bent native relation needs non-collinear control points');
  }
  assert.equal(canvas.model.nodes.find(n => n.id === 'task:W-1').technical.technology, 'Archived · doing');
});

test('operator-only HTTP reads use the selected repository and task ID, distinguish source states and reread on request', async t => {
  const { base, repo, source, root, write } = await fixture(t);
  const mapRoot = path.join(base, 'maps'), distDir = path.join(base, 'dist');
  await fs.mkdir(mapRoot);
  await fs.mkdir(distDir);
  await fs.writeFile(path.join(distDir, 'index.html'), 'Viewer');
  await fs.mkdir(path.join(repo, 'empty'));
  const file = path.join(base, 'registry.toml');
  const tomlSources = [source, { name: 'Missing', path: 'missing' }, { name: 'Empty', path: 'empty' }]
    .map(item => `{ name = ${JSON.stringify(item.name)}, path = ${JSON.stringify(item.path)}${item.includeArchived ? ', includeArchived = true' : ''} }`)
    .join(', ');
  await fs.writeFile(path.join(mapRoot, 'locus-map.toml'), `taskSources = [${tomlSources}]\n`);
  await fs.writeFile(file, `[[projects]]
name = "Maps"
folder = "maps"
source_root = "repository"

[[projects]]
name = "Sibling"
folder = "repository"
source_root = "repository"
`);
  const registry = await readProjectRegistry(mapRoot, file);
  const viewer = await startMapViewer({ registry, readOnly: true, distDir });
  t.after(() => viewer.close({ force: true }));
  const url = new URL(viewer.url);
  const headers = { 'X-Locus-Workspace': new URLSearchParams(url.hash.slice(1)).get('workspace') };
  const request = (params, options) => fetch(url.origin + '/api/project/tasks?' + new URLSearchParams(params), { headers, ...options });
  const [a, b] = registry.list;
  const selected = { project: a.id, source: '0' };
  const markdown = '## Full original\n' + 'x'.repeat(20_000);
  const original = await write('W-1', 'W-1', 'description: "Literal *description*"\n', markdown);
  assert.equal((await request(selected, { headers: {} })).status, 403);
  assert.equal((await request(selected, { method: 'POST' })).status, 403);
  assert.equal((await request({ ...selected, path: 'other.md' })).status, 400);
  assert.equal((await request({ ...selected, page: '1' })).status, 400);
  assert.equal((await request({ ...selected, task: '../outside' })).status, 404);
  const read = async params => (await request(params)).json();
  assert.equal((await read(selected)).status, 'unauthored');
  const authorPath = path.join(root, 'map.mjs');
  const starter = await fs.readFile(new URL('../../skills/locus-map/assets/task-map.mjs', import.meta.url), 'utf8');
  await fs.writeFile(authorPath, starter.replace("title: 'Tasks'", "title: 'Billing work'"));
  assert.equal((await read(selected)).status, 'unbuilt');
  const build = () => buildTaskDocument({ root: repo, tasksDir: source.path, includeArchived: true }, { build: fixtureBuild });
  await build();
  const firstBuild = await read(selected);
  assert.equal(firstBuild.bundle.model.title, 'Billing work');
  await fs.writeFile(authorPath, starter.replace("title: 'Tasks'", "title: 'Team roadmap'"));
  await fs.utimes(authorPath, new Date(), new Date(Date.now() + 1000));
  const stale = await read(selected);
  assert.equal(stale.status, 'outdated');
  assert.deepEqual(stale.bundle, firstBuild.bundle);
  assert.equal(stale.revision, firstBuild.revision);
  await fs.utimes(authorPath, new Date(), new Date());
  await build();
  const secondBuild = await read(selected);
  assert.equal(secondBuild.bundle.model.title, 'Team roadmap');
  assert.notEqual(secondBuild.revision, firstBuild.revision);
  assert.equal(stale.workingDirectory, repo);
  const recordPath = path.join(root, 'W-1', 'task.md');
  await fs.writeFile(recordPath, 'Invalid task record');
  const unavailableInputs = await read(selected);
  assert.equal(unavailableInputs.status, 'unavailable');
  assert.deepEqual(unavailableInputs.bundle, secondBuild.bundle);
  assert.deepEqual(unavailableInputs.tasks, []);
  await fs.writeFile(recordPath, original);
  const filePath = path.join(root, 'map.locus-map.json');
  const valid = await fs.readFile(filePath);
  const tampered = JSON.parse(valid);
  tampered.model.title = 'Mismatched manifest';
  for (const invalid of [JSON.stringify(tampered), Buffer.from([0xff]), '{"schemaVersion":1}']) {
    await fs.writeFile(filePath, invalid);
    assert.equal((await read(selected)).status, 'invalid');
  }
  await fs.writeFile(filePath, valid);
  const originalFile = path.join(base, 'original.json');
  await fs.rename(filePath, originalFile);
  for (const link of [fs.symlink, fs.link]) {
    await link(originalFile, filePath);
    assert.equal((await read(selected)).status, 'unavailable');
    await fs.unlink(filePath);
  }
  await fs.rename(originalFile, filePath);
  const record = await read({ ...selected, task: 'W-1' });
  assert.equal(record.text, original);
  assert.equal(record.body, '\n' + markdown + '\n');
  assert.equal(record.title, 'Work: W-1');
  assert.equal(record.description, 'Literal *description*');
  await write('W-1', 'W-1', '', 'Revised original');
  assert.match((await read({ ...selected, task: 'W-1' })).text, /Revised original/);
  await write('W-1', 'W-9');
  await fs.utimes(path.join(root, 'W-1', 'task.md'), new Date(0), new Date(0));
  assert.equal((await read(selected)).status, 'outdated', 'Older replacement record must still bind by ID');
  assert.equal((await read({ ...selected, source: '1' })).status, 'missing');
  assert.equal((await read({ ...selected, source: '2' })).status, 'empty');
  assert.equal((await read({ ...selected, project: b.id })).status, 'unconfigured');
  await fs.rename(mapRoot, mapRoot + '-moved');
  await fs.symlink(mapRoot + '-moved', mapRoot);
  assert.equal((await read(selected)).status, 'unavailable');
  await fs.unlink(mapRoot);
  await fs.rename(mapRoot + '-moved', mapRoot);
  await fs.rename(root, root + '-old');
  await fs.mkdir(root);
  assert.equal((await read(selected)).status, 'unavailable');
});

test('source configuration and record capture refuse paths outside the assigned directory', async t => {
  const { base, repo, root, source, write } = await fixture(t);
  for (const invalid of ['../outside', '/absolute', 'a/../b', 'a\\b']) {
    assert.throws(() => parseTaskSources([{ name: 'Outside', path: invalid }]));
    assert.throws(() => parseTaskSources([{ name: 'Unsafe module', path: 'work', map: invalid + '.mjs' }]));
    await assert.rejects(captureLocalTasks(repo, { path: invalid }));
  }
  const outside = path.join(base, 'outside.md');
  await fs.writeFile(outside, 'Outside');
  await write('W-1', 'W-1');
  const leaf = path.join(root, 'W-1', 'task.md');
  await fs.unlink(leaf);
  await fs.symlink(outside, leaf);
  await assert.rejects(captureLocalTasks(repo, source));
  await fs.unlink(leaf);
  await fs.link(outside, leaf);
  await assert.rejects(captureLocalTasks(repo, source));
  await fs.unlink(leaf);
  await fs.symlink(base, path.join(root, 'W-2'));
  await assert.rejects(captureLocalTasks(repo, source));
  await fs.symlink(root, path.join(repo, 'alias'));
  await assert.rejects(captureLocalTasks(repo, { path: 'alias' }));
});

test('the directory parent stays exact when active and archive records use aliases', async t => {
  const { repo, source, write } = await fixture(t);
  await write('W0002-current', 'W0002');
  await write('_archive/W-2-history', 'W-2');
  await write('_archive/W-2-history/subtasks/prepare', 'W-2-prepare', 'parent: W-2\n');
  const { relations } = await captureLocalTasks(repo, source);
  assert.deepEqual(relations, [{ type: 'parent', from: 'W-2', to: 'W-2-prepare' }]);
});

test('a whole canvas can exceed both 64 rows and the packaged reading-file limit; oversize sources are reported intact', () => {
  const tasks = Array.from({ length: 500 }, (_, i) => ({ id: 'W-' + (i + 1), title: 'Work item ' + i,
    status: 'doing', archived: false, unresolved: [], body: 'Task body', locator: 'work/' + i + '/task.md' }));
  const relations = tasks.slice(1, 61).map(task => ({ type: 'blocks', from: tasks[0].id, to: task.id }));
  const canvas = buildExample({ tasks, relations });
  assert.equal(canvas.tasks[0].references.length, 60);
  assert.equal(canvas.model.nodes.length, 500);
  assert.equal(Object.keys(canvas.model.layout.positions).length, 500);
  assert.equal(canvas.model.edges.length || canvas.tasks[0].references.length, 60);
  assert.throws(() => buildExample({ tasks: [...tasks, { ...tasks[0], id: 'W-501' }], relations }));
});

test('native task faces use the source status across working, archived and reference-only views', async () => {
  const statuses = ['draft', 'planning', 'planned', 'doing', 'review', 'done', 'blocked', 'custom', 'Archived · doing', ' local-review ', 'a'.repeat(96)];
  const tasks = statuses.map((status, i) => ({ id: 'T-' + i, title: 'Task ' + i, status,
    archived: status === 'doing', locator: 'work/T-' + i + '/task.md', unresolved: [] }));
  for (const fallback of [false, true]) {
    const { model } = buildExample({ tasks, relations: [{ from: 'T-0', to: 'T-1', type: 'blocks' }] }, {
      ...sourcePrimitives, checkGeometry(source) {
        if (fallback) throw Object.assign(new Error('Test geometry budget'), { code: 'CURVE_UNREADABLE' });
        sourcePrimitives.checkGeometry(source);
      },
    });
    assert.equal(model.edges.length, fallback ? 0 : 1);
    const { build } = buildDrawScene(model);
    const faces = attachDrawMetadata(model, build.elements, build.geometry).filter(e => e.customData?.locusMap?.role === 'shape');
    assert.equal(faces.length, tasks.length);
    for (const { id, status } of tasks) {
      assert.equal(faces.find(e => e.customData.locusMap.semanticId === 'task:' + id).backgroundColor, taskStatusColor(status));
    }
    assert.equal(new Set(statuses.slice(0, 6).map(taskStatusColor)).size, 5);
    assert.equal(taskStatusColor('custom'), taskStatusColor('draft'));
  }
});

test('a genuine cycle keeps both directions and each task exactly once', async t => {
  const { repo, source, write } = await fixture(t);
  await write('W-2', 'W-2', 'depends_on: W-1\n');
  await write('W-1', 'W-1', 'depends_on: W-2\n');
  const canvas = buildExample(await captureLocalTasks(repo, source));
  assert.equal(canvas.tasks.length, 2);
  assert.deepEqual(canvas.model.edges.map(e => [e.from, e.to]), [['task:W-2', 'task:W-1'], ['task:W-1', 'task:W-2']]);
  assert.deepEqual(buildDrawScene(canvas.model).build.diagnostics, []);
});

test('native Draw builds every card of a long chain and a dense epic with its relationship facts', async () => {
  const tasks = Array.from({ length: 500 }, (_, i) => ({ id: 'W-' + (i + 1), title: 'Step ' + i,
    archived: false, body: '', status: 'doing', locator: 'work/W-' + (i + 1) + '/task.md', unresolved: [] }));
  for (const [type, size] of [['parent', 61], ['blocks', 61], ['blocks', 500]]) {
    const items = tasks.slice(0, size);
    const relations = items.slice(1).map((task, i) => ({ type, from: items[type === 'parent' ? 0 : i].id, to: task.id }));
    const canvas = buildExample({ tasks: items, relations });
    const drawing = buildDrawScene(canvas.model).build;
    assert.equal(canvas.model.nodes.length, size);
    assert.equal(drawing.layout.boxes.size, size);
    assert(canvas.model.layout.positions['task:W-' + size].y > canvas.model.layout.positions['task:W-1'].y);
    if (type === 'blocks' && size === 61) assert.equal(canvas.model.edges.length, 60);
    if (!canvas.model.edges.length) {
      const last = canvas.model.nodes.at(-1);
      assert.match(last.technical.responsibility, type === 'parent' ? /Child of W-1/ : /Requires W-499/);
      assert.equal(canvas.model.edges.length, 0);
      assert(canvas.tasks.at(-1).references.some(ref => last.technical.responsibility.includes(ref)));
    }
  }
});

test('project modules keep local imports and the last good build survives changed facts or author errors', async t => {
  const { repo, root, source, write } = await fixture(t);
  await write('W-1', 'W-1');
  const folder = path.join(root, 'views');
  await fs.mkdir(folder);
  const module = path.join(folder, 'team.mjs'), output = path.join(folder, 'team.locus-map.json');
  const starter = await fs.readFile(new URL('../../skills/locus-map/assets/task-map.mjs', import.meta.url), 'utf8');
  await fs.writeFile(path.join(folder, 'name.mjs'), "export const title = 'Team canvas';");
  const script = "import { title } from './name.mjs';\n" + starter.replace("title: 'Tasks'", 'title');
  await fs.writeFile(module, script);
  const options = { root: repo, tasksDir: source.path, map: 'views/team.mjs' };
  const build = () => buildTaskDocument(options, { build: fixtureBuild });
  await build();
  assert.equal(JSON.parse(await fs.readFile(output, 'utf8')).model.title, 'Team canvas');
  const editor = await openLocalDocument({ filePath: output });
  try { await assert.rejects(build(), { code: 'DOCUMENT_LOCKED' }); }
  finally { await editor.close(); }
  await buildTaskDocument(options, { build: async (input, callbacks) => {
    await assert.rejects(build(), { code: 'DOCUMENT_LOCKED' });
    await assert.rejects(openLocalDocument({ filePath: output }), { code: 'DOCUMENT_LOCKED' });
    return fixtureBuild(input, callbacks);
  } });

  const original = await fs.readFile(output, 'utf8');
  const retained = path.join(repo, 'retained');
  await assert.rejects(buildTaskDocument({ ...options, outputDir: retained }, { build: async (input, callbacks) => {
    await write('W-2', 'W-2', 'depends_on: W-1\n');
    return fixtureBuild(input, callbacks);
  } }), /changed during the build/);
  await assert.rejects(fs.stat(retained), { code: 'ENOENT' });
  assert.equal(await fs.readFile(output, 'utf8'), original);
  await fs.writeFile(module, 'throw new Error("Author failed")');
  await assert.rejects(build(), /Author failed/);
  assert.equal(await fs.readFile(output, 'utf8'), original);
  await fs.writeFile(module, script);
  await assert.rejects(buildTaskDocument(options, { build: async (options, callbacks) => {
    await fs.appendFile(module, '\n// Edited during build.');
    return fixtureBuild(options, callbacks);
  } }), /changed during the build/);
  assert.equal(await fs.readFile(output, 'utf8'), original);
  await assert.rejects(buildTaskDocument(options, { browserBuilder() { throw new Error('Render unavailable'); } }), /Render unavailable/);
  assert.equal(await fs.readFile(output, 'utf8'), original);
  await fs.writeFile(module, script.replace("from: key(from), to: key(to)", "from: key(to), to: key(from)"));
  let browserStarted = false;
  await assert.rejects(buildTaskDocument(options, { browserResolver() { browserStarted = true; } }), /must match/);
  assert.equal(browserStarted, false);
  assert.equal(await fs.readFile(output, 'utf8'), original);
  await fs.writeFile(module, script);
  await build();
  assert.deepEqual(JSON.parse(await fs.readFile(output, 'utf8')).model.edges.map(e => [e.from, e.to]), [['task:W-1', 'task:W-2']]);
  assert.equal(await fs.readFile(module, 'utf8'), script);
});

test('task rebuilds retain successive candidates after editor Save and resume after explicit adoption', async t => {
  const { repo, root, source, write } = await fixture(t);
  await write('W-1', 'W-1');
  const starter = await fs.readFile(new URL('../../skills/locus-map/assets/task-map.mjs', import.meta.url), 'utf8');
  const author = path.join(root, 'map.mjs');
  await fs.writeFile(author, starter);
  const options = { root: repo, tasksDir: source.path };
  const dependencies = { build: fixtureBuild };
  const output = path.join(root, 'map.locus-map.json');
  const first = await buildTaskDocument(options, dependencies);
  const editor = await openLocalDocument({ filePath: output });
  try {
    const opened = await editor.read();
    const loaded = await loadChainBundle(JSON.stringify(opened.bundle));
    const viewId = loaded.chain.rootViewId;
    const scene = structuredClone(loaded.scenes[viewId]);
    const face = scene.elements.find(el => el.customData?.locusMap?.role === 'shape');
    face.backgroundColor = '#ffdd99';
    const text = await saveChainBundle({ ...loaded, scenes: { ...loaded.scenes, [viewId]: scene } });
    const saved = await editor.save({ revision: opened.revision, text });
    assert.equal(saved.outcome, 'confirmed');
  } finally { await editor.close(); }
  const edited = await fs.readFile(output);

  await fs.writeFile(author, starter.replace("title: 'Tasks'", "title: 'Refreshed work'"));
  const a = await buildTaskDocument(options, dependencies);
  assert((await fs.readFile(output)).equals(edited), 'A rebuild must preserve the editor save');
  assert.equal(first.publication, 'published');
  assert.equal(first.bundlePath, output);
  assert.equal(a.publication, 'candidate');
  assert.equal(a.currentBundlePath, output);
  assert.equal(a.publishedBundlePath, undefined);
  assert.equal(a.bundlePath, a.candidateBundlePath);
  const candidate = await fs.readFile(a.candidateBundlePath);
  assert.equal(JSON.parse(candidate).model.title, 'Refreshed work');

  const b = await buildTaskDocument(options, dependencies);
  assert.equal(b.publication, 'candidate');
  assert.notEqual(a.candidateBundlePath, b.candidateBundlePath);
  assert.deepEqual(await fs.readFile(a.candidateBundlePath), candidate);
  assert.deepEqual(await fs.readFile(output), edited);

  await fs.rename(output, output + '.archived');
  await fs.copyFile(b.candidateBundlePath, output);
  await fs.writeFile(author, starter.replace("title: 'Tasks'", "title: 'After adoption'"));
  const c = await buildTaskDocument(options, dependencies);
  assert.equal(c.publication, 'published');
  assert.equal(c.bundlePath, output);
  assert.equal(JSON.parse(await fs.readFile(output)).model.title, 'After adoption');
  assert.deepEqual(await fs.readFile(output + '.archived'), edited);
  assert.equal(JSON.parse(await fs.readFile(b.candidateBundlePath)).model.title, 'Refreshed work');
  assert.deepEqual((await fs.readdir(root)).filter(name => name.endsWith('.generated')), []);
});

test('a legacy map stays intact while explicit build output retains a candidate', async t => {
  const { repo, root, source, write } = await fixture(t);
  await write('W-1', 'W-1');
  const starter = await fs.readFile(new URL('../../skills/locus-map/assets/task-map.mjs', import.meta.url), 'utf8');
  const author = path.join(root, 'map.mjs'), output = path.join(root, 'map.locus-map.json');
  await fs.writeFile(author, starter);
  await fs.writeFile(path.join(root, 'legacy.mjs'), starter);
  const options = { root: repo, tasksDir: source.path };
  const dependencies = { build: fixtureBuild };
  const previous = await buildTaskDocument({ ...options, map: 'legacy.mjs' }, dependencies);
  await fs.copyFile(previous.bundlePath, output);
  const legacy = await fs.readFile(output);
  const first = await buildTaskDocument({ ...options, outputDir: path.join(repo, 'first') }, dependencies);
  assert.equal(first.publication, 'candidate');
  assert.equal(first.currentBundlePath, output);
  assert.equal(first.candidateBundlePath, first.bundlePath);
  assert.equal(path.dirname(first.bundlePath), path.join(repo, 'first'));
  assert.equal(first.publishedBundlePath, undefined);
  assert.deepEqual(await fs.readFile(first.candidateBundlePath), legacy);

  await fs.writeFile(author, starter.replace("title: 'Tasks'", "title: 'Rebuilt work'"));
  const second = await buildTaskDocument({ ...options, outputDir: path.join(repo, 'second') }, dependencies);
  assert.equal(second.publication, 'candidate', 'An identical candidate must not authorize replacing the existing file');
  assert.deepEqual(await fs.readFile(output), legacy);
  assert.deepEqual(await fs.readFile(first.candidateBundlePath), legacy);
  assert.equal(JSON.parse(await fs.readFile(second.candidateBundlePath)).model.title, 'Rebuilt work');
});

test('a destination changed during a task build stays intact while the build retains a candidate', async t => {
  const { repo, root, source, write } = await fixture(t);
  await write('W-1', 'W-1');
  await fs.copyFile(new URL('../../skills/locus-map/assets/task-map.mjs', import.meta.url), path.join(root, 'map.mjs'));
  const options = { root: repo, tasksDir: source.path };
  const output = path.join(root, 'map.locus-map.json');
  await buildTaskDocument(options, { build: fixtureBuild });
  const changed = Buffer.from('External edit during rendering\n');
  const result = await buildTaskDocument(options, { build: async (input, callbacks) => {
    await fs.writeFile(output, changed);
    return fixtureBuild(input, callbacks);
  } });
  assert.equal(result.publication, 'candidate');
  assert.deepEqual(await fs.readFile(output), changed);
  assert.equal(JSON.parse(await fs.readFile(result.candidateBundlePath)).model.title, 'Tasks');
});

test('failed sibling publication rolls back the retained output and releases the writer lock', async t => {
  const { repo, root, source, write } = await fixture(t);
  await write('W-1', 'W-1');
  await fs.copyFile(new URL('../../skills/locus-map/assets/task-map.mjs', import.meta.url), path.join(root, 'map.mjs'));
  const outputDir = path.join(repo, 'retained');
  const dest = path.join(root, 'map.locus-map.json');
  const options = { root: repo, tasksDir: source.path, outputDir };
  await assert.rejects(buildTaskDocument(options, { build: async (input, callbacks) => {
    await fs.mkdir(dest);
    await fs.writeFile(path.join(dest, 'other'), 'keep');
    return fixtureBuild(input, callbacks);
  } }), { code: 'UNSAFE_LOCAL_PATH' });
  await assert.rejects(fs.stat(outputDir), { code: 'ENOENT' });
  assert.equal(await fs.readFile(path.join(dest, 'other'), 'utf8'), 'keep');
  assert.deepEqual((await fs.readdir(root)).filter(name => name.startsWith('.')), []);
});

test('replacing the output directory during final input checks prevents the sibling commit', async t => {
  const { repo } = await fixture(t);
  const stage = path.join(repo, 'stage'), out = path.join(repo, 'result');
  const sibling = path.join(repo, 'map.locus-map.json');
  await fs.mkdir(stage);
  await fs.writeFile(path.join(stage, 'check.json'), 'original checks');
  await fs.writeFile(sibling, 'previous document');
  await assert.rejects(publishOutput(stage, out, { prepareCommit: async () => {
    await fs.rename(out, path.join(repo, 'moved'));
    await fs.mkdir(out);
    await fs.writeFile(path.join(out, 'check.json'), 'foreign checks');
    return () => fs.writeFile(sibling, 'new document');
  } }), error => error.diagnostics?.some(row => row.code === 'OUTPUT_OWNERSHIP_CHANGED'));
  assert.equal(await fs.readFile(sibling, 'utf8'), 'previous document');
  assert.equal(await fs.readFile(path.join(out, 'check.json'), 'utf8'), 'foreign checks');
});

test('public task commands export facts and reject obsolete or conflicting build modes', async t => {
  const { repo, root, source, write } = await fixture(t);
  const cli = fileURLToPath(new URL('../../scripts/locus-map.mjs', import.meta.url));
  await assert.rejects(buildTaskDocument({ root: repo, tasksDir: source.path }), /no task records/);
  await write('W-1', 'W-1');
  const facts = JSON.parse(execFileSync(process.execPath, [cli, 'tasks', 'export', '--root', repo, '--dir', source.path]));
  assert.equal(facts.tasks[0].locator, 'work/items/W-1/task.md');
  const legacy = execFileSync(process.execPath, [cli, 'tasks', 'export', '--root', repo, '--dir', source.path, '--map', 'team.mjs']);
  assert.deepEqual(JSON.parse(legacy), facts);
  for (const args of [['tasks', 'build'], ['tasks', 'build', '--help'], ['build', '--tasks-dir', source.path, '--source', 'input.map.json'],
    ['build', '--tasks-dir', source.path, '--single-diagram'], ['build', '--include-archived']]) {
    const result = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Usage: locus-map tasks export|INVALID_INVOCATION/);
  }
  const options = { root: repo, tasksDir: source.path };
  await assert.rejects(buildTaskDocument(options), /project .mjs is missing/);
  await assert.rejects(buildTaskDocument({ ...options, outputDir: path.join(root, 'map.locus-map.json') }), /outside the task source/);
  const foreign = path.join(repo, 'outside.mjs'), author = path.join(root, 'map.mjs');
  await fs.writeFile(foreign, 'throw new Error("Must not execute")');
  for (const link of [fs.symlink, fs.link]) {
    await link(foreign, author);
    await assert.rejects(buildTaskDocument(options), { code: 'UNSAFE_LOCAL_PATH' });
    await fs.unlink(author);
  }
});
