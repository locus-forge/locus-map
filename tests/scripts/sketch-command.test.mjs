import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs, { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { acquireDocumentLock, openSketchWriter, openStableDocumentFile } from '../../src/bundle/localDocument.mjs';
import { installPreparedFile } from '../../scripts/lib/file-publication.mjs';

const run = promisify(execFile);
const cli = fileURLToPath(new URL('../../scripts/locus-map.mjs', import.meta.url));

function drawingSource({ firstX, title, secondY }) {
  return `import { Scene } from ${JSON.stringify(import.meta.resolve('@locus-forge/locus-draw'))};
const scene = new Scene({ seed: 42, now: 0 });
const first = scene.rect(${firstX}, 10, 200, 70);
const label = scene.text(${firstX + 10}, 20, ${JSON.stringify(title)}, { width: 170 });
scene.group([first, label]);
const second = scene.rect(400, ${secondY}, 200, 70);
const edge = scene.arrow([[${firstX + 200},45],[400,${secondY + 35}]]);
edge.startBinding = { elementId: first.id, focus: 0, gap: 0 };
edge.endBinding = { elementId: second.id, focus: 0, gap: 0 };
first.boundElements = second.boundElements = [{ id: edge.id, type: 'arrow' }];
for (const [key, element] of Object.entries({ first, label, second, edge })) {
  element.customData = { locusMapSketchKey: key };
}

scene.write(process.argv[2]);`;
}

test('file publication reads back ambiguous link and rename outcomes and preserves a competing file', async t => {
  const dir = await realpath(await mkdtemp(path.join(tmpdir(), 'file-publication-')));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const prepared = path.join(dir, 'stage'), target = path.join(dir, 'result');
  const lost = () => Object.assign(new Error('Lost reply'), { code: 'EIO' });
  await writeFile(prepared, 'first');
  const io = { ...fs,
    async link(from, to) { await fs.link(from, to); throw lost(); },
    async rename(from, to) { await fs.rename(from, to); throw lost(); },
  };
  assert.equal(await installPreparedFile(prepared, target, 'first', null, io), true);
  await fs.unlink(prepared);
  const before = await (await openStableDocumentFile({ filePath: target })).read();
  await writeFile(prepared, 'second');
  assert.equal(await installPreparedFile(prepared, target, 'second', before.stamp, io), true);
  assert.equal(await readFile(target, 'utf8'), 'second');
  await writeFile(prepared, 'third');
  const refused = { ...fs, rename: async () => { throw lost(); } };
  const current = await (await openStableDocumentFile({ filePath: target })).read();
  await assert.rejects(installPreparedFile(prepared, target, 'third', current.stamp, refused), { outcome: 'rejected' });
  await assert.rejects(installPreparedFile(prepared, target, 'third', before.stamp, refused), { outcome: 'unknown' });
  assert.equal(await readFile(target, 'utf8'), 'second');
});

test('the CLI retains saved edits across independent JS builds and promotes the reviewed reconciliation', async t => {
  const folder = await realpath(await mkdtemp(path.join(tmpdir(), 'locus-sketch-cli-')));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const author = path.join(folder, 'draw.mjs');
  const drawing = path.join(folder, 'board.excalidraw');
  const sketch = async (...args) => JSON.parse((await run(process.execPath, [cli, 'sketch', ...args], { cwd: folder })).stdout);
  const generate = async (name, props) => {
    const dir = path.join(folder, name);
    await mkdir(dir);
    await writeFile(author, drawingSource(props));
    const scene = path.join(dir, 'scene.excalidraw');
    await run(process.execPath, [author, scene], { cwd: folder });
    return scene;
  };
  const original = { firstX: 10, title: 'First', secondY: 10 };
  const initial = await generate('initial', original);
  await sketch('publish', drawing, '--from', initial, '--source', author);
  await assert.rejects(sketch('publish', drawing, '--from', initial));

  const file = await openStableDocumentFile({ filePath: drawing });
  const writer = await openSketchWriter(file, await acquireDocumentLock(drawing));
  try {
    const current = await writer.read();
    const [first, label] = current.bundle.elements;
    first.x += 40;
    label.x += 40;
    label.text = label.originalText = 'Reviewed';
    await writer.save({ revision: current.revision, text: JSON.stringify(current.bundle) });
  } finally { await writer.close(); }
  const edited = await readFile(drawing, 'utf8');
  const history = (await sketch('history', drawing)).revisions;
  assert.deepEqual(history.map(r => [r.kind, r.parent]), [['generated', null], ['saved', 1]]);
  await sketch('restore', drawing, '--version', '2', '--out', 'recovered.excalidraw');
  assert.equal(await readFile(path.join(folder, 'recovered', 'recovered.excalidraw'), 'utf8'), edited);
  await assert.rejects(sketch('restore', drawing, '--version', '1', '--out', 'recovered.excalidraw'));
  await assert.rejects(sketch('restore', drawing, '--version', '1', '--out', '.hidden.excalidraw'), /visible/);
  await assert.rejects(sketch('restore', drawing, '--version', '1', '--out', 'archive/snap'), /reserved|hidden/);
  await assert.rejects(sketch('restore', drawing, '--version', '1', '--out', '.hidden/snap'), /reserved|hidden/);
  await assert.rejects(sketch('restore', drawing, '--version', '1', '--out', 'build-1/snap.excalidraw'), /reserved|hidden/);
  await mkdir(path.join(folder, 'group'), { recursive: true });
  await sketch('restore', drawing, '--version', '1', '--out', 'group/snap');
  assert.equal(JSON.parse(await readFile(path.join(folder, 'group', 'snap', 'snap.excalidraw'), 'utf8')).elements[1].text, 'First');

  // Publishing directly under .locus-map/ or inside a reserved ancestor folder is rejected; namesake .locus-map/<name>/<name>.excalidraw succeeds.
  const dotLocus = path.join(folder, '.locus-map');
  await mkdir(dotLocus, { recursive: true });
  await assert.rejects(sketch('publish', path.join(dotLocus, 'loose.excalidraw'), '--from', initial), /namesake topic folder/);
  await assert.rejects(sketch('publish', path.join(dotLocus, 'archive', 'nested', 'nested.excalidraw'), '--from', initial), /visible namesake topic folder/);
  await assert.rejects(sketch('restore', drawing, '--version', '1', '--out', '.locus-map/archive/snap/snap.excalidraw'), /reserved|hidden/);
  const publishedInLib = await sketch('publish', path.join(dotLocus, 'board', 'board.excalidraw'), '--from', initial);
  assert.equal(publishedInLib.drawing, path.join(dotLocus, 'board', 'board.excalidraw'));

  // Custom-library restore destinations outside both cwd and source folder still reject nested reserved ancestors.
  const outsideCwd = await realpath(await mkdtemp(path.join(tmpdir(), 'locus-sketch-cwd-')));
  const customLib = await realpath(await mkdtemp(path.join(tmpdir(), 'locus-sketch-custom-lib-')));
  const registeredLib = await realpath(await mkdtemp(path.join(tmpdir(), 'locus-sketch-reg-lib-')));
  t.after(() => Promise.all([
    rm(outsideCwd, { recursive: true, force: true }),
    rm(customLib, { recursive: true, force: true }),
    rm(registeredLib, { recursive: true, force: true }),
  ]));
  await writeFile(path.join(customLib, 'locus-map.toml'), 'title = "Custom"\n');
  await mkdir(path.join(customLib, 'archive', 'nested'), { recursive: true });
  await mkdir(path.join(customLib, 'group', 'sub'), { recursive: true });
  await mkdir(path.join(registeredLib, 'builds', 'deep'), { recursive: true });
  const registryFile = path.join(outsideCwd, 'projects.toml');
  await writeFile(registryFile, `[[projects]]\nname = "RegisteredCustom"\nfolder = ${JSON.stringify(registeredLib)}\n`);
  const sketchFrom = (cwd, extraEnv, ...args) => run(process.execPath, [cli, 'sketch', ...args], {
    cwd,
    env: { ...process.env, ...extraEnv },
  }).then(res => JSON.parse(res.stdout));

  await assert.rejects(
    sketchFrom(outsideCwd, {}, 'restore', drawing, '--version', '1', '--out', path.join(customLib, 'archive', 'nested', 'snap', 'snap.excalidraw')),
    /reserved|hidden/,
  );
  await assert.rejects(
    sketchFrom(outsideCwd, { LOCUS_MAP_PROJECTS_FILE: registryFile }, 'restore', drawing, '--version', '1', '--out', path.join(registeredLib, 'builds', 'deep', 'snap')),
    /reserved|hidden/,
  );
  // Relative path with leading .. escaping cwd into a reserved ancestor is also rejected.
  await mkdir(path.join(folder, 'archive', 'deep'), { recursive: true });
  await assert.rejects(
    sketchFrom(path.join(folder, 'group'), {}, 'restore', drawing, '--version', '1', '--out', '../archive/deep/snap'),
    /reserved|hidden/,
  );
  // Valid nested destination inside a custom library succeeds cleanly.
  const customRestored = await sketchFrom(outsideCwd, {}, 'restore', drawing, '--version', '1', '--out', path.join(customLib, 'group', 'sub', 'snap', 'snap.excalidraw'));
  assert.equal(customRestored.drawing, path.join(customLib, 'group', 'sub', 'snap', 'snap.excalidraw'));

  // Nested locus-map.toml under .locus-map/archive/nested/ must not mask outer .locus-map/ reserved-segment validation.
  await mkdir(path.join(dotLocus, 'archive', 'nested'), { recursive: true });
  await writeFile(path.join(dotLocus, 'archive', 'nested', 'locus-map.toml'), 'title = "Nested"\n');
  await assert.rejects(
    sketchFrom(outsideCwd, {}, 'restore', drawing, '--version', '1', '--out', path.join(dotLocus, 'archive', 'nested', 'snap', 'snap.excalidraw')),
    /reserved|hidden/,
  );

  // Relative cwd inside archive/sub with --out ../snap and symlink-hop --out ../hop/snap must both be rejected.
  const plainLib = await realpath(await mkdtemp(path.join(tmpdir(), 'locus-sketch-plain-lib-')));
  t.after(() => rm(plainLib, { recursive: true, force: true }));
  await mkdir(path.join(plainLib, 'archive', 'sub'), { recursive: true });
  await mkdir(path.join(plainLib, 'team', 'sub'), { recursive: true });
  await mkdir(path.join(plainLib, 'clean'), { recursive: true });
  await fs.symlink(path.join(plainLib, 'archive', 'sub'), path.join(plainLib, 'hop'));
  await assert.rejects(
    sketchFrom(path.join(plainLib, 'archive', 'sub'), {}, 'restore', drawing, '--version', '1', '--out', '../snap'),
    /reserved|hidden/,
  );
  await assert.rejects(
    sketchFrom(path.join(plainLib, 'clean'), {}, 'restore', drawing, '--version', '1', '--out', '../hop/snap'),
    /reserved|hidden/,
  );
  // Valid relative path normalized with posix.normalize (sub/../../clean/snap -> ../clean/snap) must succeed.
  const normalizedOk = await sketchFrom(path.join(plainLib, 'team'), {}, 'restore', drawing, '--version', '1', '--out', 'sub/../../clean/snap');
  assert.equal(normalizedOk.drawing, path.join(plainLib, 'clean', 'snap', 'snap.excalidraw'));

  // Unrelated destination under <workspace>/data/project-b/snap must behave identically for relative and absolute --out
  // when exiting an enclosing .locus-map library boundary (both from cwd=<workspace>/.locus-map and from outsideCwd).
  const workspaceRoot = await realpath(await mkdtemp(path.join(tmpdir(), 'locus-sketch-ws-')));
  t.after(() => rm(workspaceRoot, { recursive: true, force: true }));
  const wsDotLocus = path.join(workspaceRoot, '.locus-map');
  const projBDest = path.join(workspaceRoot, 'data', 'project-b');
  await mkdir(wsDotLocus, { recursive: true });
  await mkdir(projBDest, { recursive: true });
  const wsDrawing = path.join(wsDotLocus, 'board', 'board.excalidraw');
  await sketchFrom(workspaceRoot, {}, 'publish', wsDrawing, '--from', initial);
  const absFromLib = await sketchFrom(wsDotLocus, {}, 'restore', wsDrawing, '--version', '1', '--out', path.join(projBDest, 'snap-abs'));
  assert.equal(absFromLib.drawing, path.join(projBDest, 'snap-abs', 'snap-abs.excalidraw'));
  const relFromLib = await sketchFrom(wsDotLocus, {}, 'restore', wsDrawing, '--version', '1', '--out', '../data/project-b/snap-rel');
  assert.equal(relFromLib.drawing, path.join(projBDest, 'snap-rel', 'snap-rel.excalidraw'));
  const unrelatedRestored = await sketchFrom(outsideCwd, {}, 'restore', wsDrawing, '--version', '1', '--out', path.join(projBDest, 'snap'));
  assert.equal(unrelatedRestored.drawing, path.join(projBDest, 'snap', 'snap.excalidraw'));

  const changed = await generate('independent', { ...original, secondY: 120 });
  const review = await sketch('candidate', drawing, '--candidate', changed, '--review-dir', 'review-1');
  assert.equal(review.sourcePath, author);
  const rebuilt = await generate('reconciled', { firstX: 50, title: 'Reviewed', secondY: 120 });
  await sketch('candidate', drawing, '--candidate', rebuilt, '--review-dir', 'review-2');
  assert.equal(await readFile(drawing, 'utf8'), edited);
  await sketch('promote', drawing, '--review-dir', 'review-2');
  const { elements } = JSON.parse(await readFile(drawing, 'utf8'));
  assert.deepEqual([elements[0].x, elements[1].text, elements[2].y], [50, 'Reviewed', 120]);
  assert.equal(elements[3].startBinding.elementId, elements[0].id);
  assert.equal(elements[3].endBinding.elementId, elements[2].id);
  await assert.rejects(sketch('promote', drawing, '--review-dir', 'review-1'));
  const next = (await sketch('history', drawing)).revisions.at(-1);
  assert.equal(next.kind, 'generated');
  assert.equal(next.parent, 2);

  const injected = path.join(folder, 'fail-lock-release.mjs');
  await writeFile(injected, `import fs from 'node:fs/promises';
const unlink = fs.unlink;
fs.unlink = name => String(name).endsWith('.locus-map.lock')
  ? Promise.reject(Object.assign(new Error('lock unlink failed'), { code: 'EIO' }))
  : unlink(name);`);
  const delivered = await run(process.execPath,
    ['--import', injected, cli, 'sketch', 'publish', 'other.excalidraw', '--from', rebuilt], { cwd: folder });
  const result = JSON.parse(delivered.stdout);
  assert.equal(result.publication, 'created');
  assert.match(result.cleanupWarnings.join(' '), /lock unlink failed/);
  assert.equal(JSON.parse(await readFile(result.drawing, 'utf8')).elements[1].text, 'Reviewed');
});
