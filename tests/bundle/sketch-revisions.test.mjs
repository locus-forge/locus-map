import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { Scene } from '@locus-forge/locus-draw';
import { openSketchWriter, openStableDocumentFile } from '../../src/bundle/localDocument.mjs';
import { beginSketchRevision, findSketchGeneratedBase, listSketchRevisions, readSketchRevision } from '../../src/bundle/sketchRevisions.mjs';
import { directoryIdentity } from '../../scripts/lib/library-directory.mjs';
import { openProjectLibrary } from '../../scripts/lib/project-catalog.mjs';
import { publishSketch } from '../../scripts/lib/sketch-publication.mjs';

function draw(x) {
  const scene = new Scene({ seed: 1, now: 0, assetRegistry: null });
  scene.rect(x, 2, 160, 80);
  return scene;
}

async function fixture(t) {
  const root = await fs.realpath(await fs.mkdtemp(path.join(tmpdir(), 'map-sketch-revisions-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const library = { path: root, identity: await directoryIdentity(root) };
  const check = async () => assert.equal(await directoryIdentity(root), library.identity);
  return { library, check, filePath: path.join(root, 'Drawing.excalidraw') };
}

async function save(writer, text) {
  const { revision } = await writer.read();
  return writer.save({ revision, text });
}

const historyShape = rows => rows.map(({ version, parent, kind, status }) => [version, parent, kind, status]);

test('consecutive uncertain saves retain the generated ancestor of the live drawing', async t => {
  const { filePath } = await fixture(t);
  const base = draw(1).toJson(), firstEdit = draw(2).toJson();
  const generation = await beginSketchRevision({ filePath, text: base, kind: 'generated' });
  await generation.confirm();
  await beginSketchRevision({ filePath, before: base, text: firstEdit });
  await beginSketchRevision({ filePath, before: firstEdit, text: draw(3).toJson() });
  assert.equal((await findSketchGeneratedBase({ filePath, text: firstEdit })).version, 1);
  const last = await beginSketchRevision({ filePath, before: firstEdit, text: draw(4).toJson() });
  await last.confirm();
  assert.equal((await listSketchRevisions({ filePath })).at(-1).parent, 2);
});

test('two real viewer saves survive reopen and a later direct Draw write', async t => {
  const { library } = await fixture(t);
  const map = 'Drawing/Drawing.excalidraw';
  const filePath = path.join(library.path, map);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  draw(1).write(filePath);
  const original = await fs.readFile(filePath, 'utf8');
  const published = [];

  for (const x of [20, 40]) {
    const project = await openProjectLibrary({ libraryDirectory: library.path });
    try {
      const { revision } = await project.open(map);
      const result = await project.save(map, { revision, text: draw(x).toJson() });
      assert.equal(result.outcome, 'confirmed');
      await assert.rejects(project.save(map, { revision, text: original }), { code: 'DOCUMENT_CHANGED' });
      assert.deepEqual((await project.catalog(true)).documents.map(doc => doc.id), [map]);
      published.push(await fs.readFile(filePath, 'utf8'));
    } finally { await project.close(); }
  }
  draw(70).write(filePath);
  const external = await fs.readFile(filePath, 'utf8');
  assert.notEqual(external, published[1]);
  const writer = await openSketchWriter(await openStableDocumentFile({ filePath, projectRoot: library }));
  try { await save(writer, draw(90).toJson()); }
  finally { await writer.close(); }
  const resaved = await fs.readFile(filePath, 'utf8');
  assert.deepEqual(historyShape(await listSketchRevisions({ filePath })), [
    [1, null, 'observed', 'confirmed'], [2, 1, 'saved', 'confirmed'], [3, 2, 'saved', 'confirmed'],
    [4, null, 'observed', 'confirmed'], [5, 4, 'saved', 'confirmed'],
  ]);
  await fs.unlink(filePath);
  for (const [index, expected] of [original, ...published, external, resaved].entries()) {
    const recovered = await readSketchRevision({ filePath, version: index + 1 });
    assert.equal(recovered.text, expected);
  }
  assert.equal(await findSketchGeneratedBase({ filePath, text: published[1] }), null);
});

test('first publication and generated promotion record explicit ancestry and source', async t => {
  const { library, check, filePath } = await fixture(t);
  const map = path.basename(filePath);
  const raw = await publishSketch({ library, check, map: 'Raw.excalidraw', text: draw(1).toJson() });
  await raw.writer.close();
  const exactRaw = await fs.readFile(raw.file.path, 'utf8');
  draw(2).write(raw.file.path);
  const recoveredRaw = await readSketchRevision({ filePath: raw.file.path, version: 1 });
  assert.equal(recoveredRaw.text, exactRaw);
  assert.equal(recoveredRaw.kind, 'saved');

  const source = '../author/drawing.mjs';
  const generated = await publishSketch({ library, check, map, text: draw(1).toJson(), kind: 'generated', source });
  try { await save(generated.writer, draw(10).toJson()); }
  finally { await generated.writer.close(); }
  const edited = await fs.readFile(filePath, 'utf8');
  const base = await findSketchGeneratedBase({ filePath, text: edited });
  assert.equal(base.version, 1);
  assert.equal(base.source, source);

  const writer = await openSketchWriter(generated.file, undefined, fs, { kind: 'generated', source: 'new.mjs' });
  try { await save(writer, draw(30).toJson()); }
  finally { await writer.close(); }
  const reopened = await openStableDocumentFile({ filePath, projectRoot: library });
  const editor = await openSketchWriter(reopened);
  try { await save(editor, draw(45).toJson()); }
  finally { await editor.close(); }
  const published = await fs.readFile(filePath, 'utf8');
  const promoted = await findSketchGeneratedBase({ filePath, text: published });
  assert.equal(promoted.version, 3);
  assert.equal(promoted.source, 'new.mjs');
  assert.deepEqual(historyShape(await listSketchRevisions({ filePath })), [
    [1, null, 'generated', 'confirmed'], [2, 1, 'saved', 'confirmed'],
    [3, 2, 'generated', 'confirmed'], [4, 3, 'saved', 'confirmed'],
  ]);
  draw(60).write(filePath);
  assert.equal(await findSketchGeneratedBase({ filePath, text: await fs.readFile(filePath, 'utf8') }), null);
  assert.equal((await findSketchGeneratedBase({ filePath, version: 2, text: edited })).version, 1);
});

test('definite write rejection discards the attempt, while a lost acknowledgement retains a pending scene', async t => {
  const { library, filePath } = await fixture(t);
  draw(1).write(filePath);
  const original = await fs.readFile(filePath, 'utf8');
  const edited = draw(2).toJson();
  for (const changed of [false, true]) {
    const failure = Object.assign(new Error('injected rename failure'), { code: 'EIO' });
    const io = { ...fs, async rename(src, dest) {
      if (dest !== filePath) return fs.rename(src, dest);
      if (changed) await fs.rename(src, dest);
      throw failure;
    } };
    const writer = await openSketchWriter(await openStableDocumentFile({ filePath, projectRoot: library, io }), undefined, io);
    try {
      await assert.rejects(save(writer, edited), changed
        ? { code: 'SAVE_UNCONFIRMED', outcome: 'unknown' } : { code: 'EIO', outcome: 'rejected' });
    } finally { await writer.close(); }
    const rows = await listSketchRevisions({ filePath });
    if (changed) {
      assert.deepEqual(historyShape(rows), [[1, null, 'observed', 'confirmed'], [2, 1, 'saved', 'pending']]);
      const exact = await fs.readFile(filePath, 'utf8');
      draw(3).write(filePath);
      const pending = await readSketchRevision({ filePath, version: 2 });
      assert.equal(pending.text, exact);
    } else {
      assert.deepEqual(historyShape(rows), [[1, null, 'observed', 'confirmed']]);
      assert.equal(await fs.readFile(filePath, 'utf8'), original);
    }
  }
});

test('a failure immediately after staging a revision does not leave a rejected save in history', async t => {
  const { library, filePath } = await fixture(t);
  draw(1).write(filePath);
  const original = await fs.readFile(filePath, 'utf8');
  const io = { ...fs, async rename(from, to) {
    await fs.rename(from, to);
    if (to.endsWith('.pending')) throw Object.assign(new Error('Staging acknowledgement lost'), { code: 'EIO' });
  } };
  const writer = await openSketchWriter(await openStableDocumentFile({ filePath, projectRoot: library, io }), undefined, io);
  try { await assert.rejects(save(writer, draw(2).toJson()), { code: 'EIO', outcome: 'rejected' }); }
  finally { await writer.close(); }
  assert.equal(await fs.readFile(filePath, 'utf8'), original);
  assert.deepEqual(historyShape(await listSketchRevisions({ filePath })), [[1, null, 'observed', 'confirmed']]);
});

test('linked revision directories and files cannot redirect archive reads or writes', async t => {
  const { library, check, filePath } = await fixture(t);
  const map = path.basename(filePath);
  draw(1).write(filePath);
  const original = await fs.readFile(filePath, 'utf8');
  const outside = await fs.mkdtemp(path.join(library.path, 'outside-'));
  const revisionRoot = path.join(library.path, `.${map}.locus-map-revisions`);
  await fs.symlink(outside, revisionRoot);
  const writer = await openSketchWriter(await openStableDocumentFile({ filePath, projectRoot: library }));
  try { await assert.rejects(save(writer, draw(2).toJson()), { code: 'INVALID_PATH', outcome: 'rejected' }); }
  finally { await writer.close(); }
  assert.equal(await fs.readFile(filePath, 'utf8'), original);
  assert.deepEqual(await fs.readdir(outside), []);
  await assert.rejects(listSketchRevisions({ filePath }), { code: 'INVALID_PATH' });
  await fs.unlink(revisionRoot);
  await fs.unlink(filePath);
  const first = await publishSketch({ library, check, map, text: original });
  await first.writer.close();
  const [snapshot] = await listSketchRevisions({ filePath });
  const external = path.join(outside, 'Outside.excalidraw');
  draw(3).write(external);
  await fs.unlink(snapshot.path);
  for (const link of [fs.symlink, fs.link]) {
    await link(external, snapshot.path);
    await assert.rejects(readSketchRevision({ filePath, version: 1 }), { code: 'INVALID_REVISION' });
    await fs.unlink(snapshot.path);
  }
});
