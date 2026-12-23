import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { loadSketch, sketchTopicPath } from '../../src/bundle/sketch.js';
import { readSketchRevision } from '../../src/bundle/sketchRevisions.mjs';
import { createProjectClient } from '../../src/bundle/projectClient.js';
import { isIgnoredLibraryDirectory, openProjectLibrary } from '../../scripts/lib/project-catalog.mjs';
import { directoryIdentity } from '../../scripts/lib/library-directory.mjs';
import { publishSketch } from '../../scripts/lib/sketch-publication.mjs';

const empty = { type: 'excalidraw', version: 2, elements: [], appState: {}, files: {} };
const rectangle = { id: 'one', type: 'rectangle', x: 1, y: 2, width: 160, height: 80, angle: 0 };
const drawing = { ...empty, elements: [rectangle] };
const altered = { ...drawing, appState: { viewBackgroundColor: '#dedede' } };
const encode = value => JSON.stringify(value);

test('drawing admission checks restored geometry, settings, and embedded image identity', async () => {
  const png = await fs.readFile(new URL('../fixtures/contract/assets/request-flow.png', import.meta.url), 'base64');
  const picture = { ...rectangle, type: 'image', fileId: 'picture', scale: [1, 1] };
  const image = { id: 'picture', mimeType: 'image/png', dataURL: 'data:image/png;base64,' + png, created: 1 };
  const valid = { ...empty, elements: [picture], files: { picture: image }, extensionMetadata: { author: 'User' } };
  assert.deepEqual(loadSketch(encode(valid)), valid);
  for (const [body, reason] of [
    [{ ...empty, elements: [{ ...rectangle, type: 'unknown' }] }, /unsupported element/],
    [{ ...empty, elements: [{ ...rectangle, type: 'iframe' }] }, /unsupported element/],
    [{ ...empty, elements: [{ ...rectangle, width: '12' }] }, /geometry/],
    [{ ...empty, elements: [{ ...rectangle, type: 'text', text: '' }] }, /text/],
    [{ ...empty, elements: [{ ...rectangle, type: 'arrow', points: [[0, 0], [1, '2']] }] }, /points/],
    [{ ...empty, elements: [picture] }, /missing an embedded image/],
    [{ ...valid, elements: [{ ...picture, fileId: null }] }, /missing an embedded image/],
    [{ ...valid, files: { picture: { ...image, id: 'other' } } }, /embedded image record/],
    [{ ...valid, files: { picture: { ...image, mimeType: 'image/webp' } } }, /embedded image record/],
    [{ ...valid, appState: { gridSize: 'large' } }, /grid or background/],
  ]) assert.throws(() => loadSketch(encode(body)), reason);
});

test('first save acknowledges the normalized namesake destination and sent drawing before binding', async () => {
  const name = '  Cafe\u0301.EXCALIDRAW ';
  const map = 'Café/Café.excalidraw';
  const correct = { project: 'library', map, relativePath: map, kind: 'sketch', revision: '1',
    readOnly: false, outcome: 'confirmed', bundle: drawing };
  for (const packet of [
    { ...correct, map: 'Other/Other.excalidraw', relativePath: 'Other/Other.excalidraw' },
    { ...correct, bundle: altered },
    { ...correct, readOnly: true },
  ]) {
    let posts = 0;
    const client = createProjectClient({ url: 'http://127.0.0.1/?project=library#write=test', fetcher(url, options) {
      assert.equal(new URL(url).pathname, '/api/project/sketch');
      assert.equal(options.method, 'POST');
      posts++;
      return Response.json(packet, { status: 201 });
    } });
    await assert.rejects(client.createSketch(name, encode(drawing)), { code: 'SKETCH_CREATE_UNCONFIRMED', outcome: 'unknown' });
    assert.equal(posts, 1);
  }
  const client = createProjectClient({ url: 'http://127.0.0.1/?project=library#write=test',
    fetcher: () => Response.json(correct, { status: 201 }) });
  assert.equal((await client.createSketch(name, encode(drawing))).map, map);
  // Group/name paths normalize to <group>/<name>/<name>.excalidraw.
  const nestedMap = 'billing/checkout/checkout.excalidraw';
  const nestedClient = createProjectClient({ url: 'http://127.0.0.1/?project=library#write=test',
    fetcher: () => Response.json({ ...correct, map: nestedMap, relativePath: nestedMap }, { status: 201 }) });
  assert.equal((await nestedClient.createSketch('billing/checkout', encode(drawing))).map, nestedMap);
});

async function fixture(t) {
  const root = await fs.realpath(await fs.mkdtemp(path.join(tmpdir(), 'map-sketch-safety-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  return root;
}

test('post-publication cleanup and readback failures preserve an unknown outcome and on-disk drawing', async t => {
  const root = await fixture(t);
  const library = { path: root, identity: await directoryIdentity(root) };
  const check = async () => assert.equal(await directoryIdentity(root), library.identity);
  const cases = [
    ['Cleanup.excalidraw', drawing, { unlink: async file => {
      if (path.basename(file).startsWith('.sketch-')) throw new Error('injected staged unlink failure');
      return fs.unlink(file);
    } }],
    ['Changed.excalidraw', altered, { link: async (source, file) => {
      await fs.link(source, file);
      await fs.writeFile(file, encode(altered));
    } }],
    ['Interrupted.excalidraw', drawing, { link: async (source, file) => {
      await fs.link(source, file);
      throw new Error('injected loss of link acknowledgement');
    } }],
  ];
  for (const [map, expected, fault] of cases) {
    await assert.rejects(publishSketch({ library, map, text: encode(drawing), check, io: { ...fs, ...fault } }),
      { code: 'SKETCH_CREATE_UNCONFIRMED', outcome: 'unknown' });
    assert.deepEqual(JSON.parse(await fs.readFile(path.join(root, map), 'utf8')), expected);
    const revision = await readSketchRevision({ filePath: path.join(root, map), version: 1 });
    assert.equal(revision.status, 'pending');
    assert.deepEqual(JSON.parse(revision.text), drawing);
    await assert.rejects(fs.stat(path.join(root, '.' + map + '.locus-map.lock')), { code: 'ENOENT' });
  }
});

test('ordered catalog discovery retires missing assignments and releases their locks before reuse', async t => {
  const root = await fixture(t);
  const folder = path.join(root, '.locus-map');
  await fs.mkdir(folder);
  const project = await openProjectLibrary({ directory: root, sketches: true });
  try {
    const refresh = project.catalog(true);
    const creation = project.create('Result', encode(drawing));
    const after = project.catalog();
    await refresh;
    const first = await creation;
    assert.deepEqual((await after).documents.map(item => item.id), [first.map]);
    assert.equal((await project.open(first.map)).revision, first.revision);
    const filename = path.join(folder, first.map);
    await fs.unlink(filename);
    assert.equal((await project.catalog(true)).documents.length, 0);
    assert.equal(project.includes(first.map), false);
    await assert.rejects(project.read(first.map), { code: 'PROJECT_ADDRESS_NOT_FOUND' });
    await assert.rejects(fs.stat(path.join(folder, '.' + first.map + '.locus-map.lock')), { code: 'ENOENT' });
    await fs.writeFile(filename, encode(altered));
    assert.equal((await project.catalog(true)).documents[0].id, first.map);
    const revived = await project.open(first.map);
    assert.notEqual(revived.revision, first.revision);
    assert.deepEqual(revived.bundle, altered);
    await assert.rejects(project.save(first.map, { revision: first.revision, text: encode(drawing) }), { code: 'DOCUMENT_CHANGED' });
    assert.deepEqual(JSON.parse(await fs.readFile(filename, 'utf8')), altered);
  } finally { await project.close(); }
});

test('library scanner skips __pycache__ and node_modules and ignores colocated notes/scripts without warnings', async t => {
  const root = await fixture(t);
  const lib = path.join(root, '.locus-map');
  const topic = path.join(lib, 'experiment-list');
  await fs.mkdir(path.join(topic, 'alpha', 'w3', '__pycache__'), { recursive: true });
  await fs.mkdir(path.join(topic, 'alpha', 'node_modules', 'pkg'), { recursive: true });
  await fs.writeFile(path.join(topic, 'experiment-list.excalidraw'), encode(drawing));
  await fs.writeFile(path.join(topic, 'alpha', 'w3', 'notes.md'), '# W3 notes\n');
  await fs.writeFile(path.join(topic, 'alpha', 'w3', 'run.py'), 'print("ok")\n');
  await fs.writeFile(path.join(topic, 'alpha', 'w3', '__pycache__', '__pycache__.mjs'), 'export default {};\n');
  await fs.writeFile(path.join(topic, 'alpha', 'node_modules', 'pkg', 'pkg.mjs'), 'export default {};\n');

  assert.equal(isIgnoredLibraryDirectory('__pycache__'), true);
  assert.equal(isIgnoredLibraryDirectory('node_modules'), true);
  assert.equal(isIgnoredLibraryDirectory('NODE_MODULES'), true);
  assert.equal(sketchTopicPath('__pycache__/demo'), null);
  assert.equal(sketchTopicPath('alpha/node_modules/demo'), null);

  const project = await openProjectLibrary({ directory: root, sketches: true });
  try {
    const catalog = await project.catalog();
    assert.deepEqual(catalog.documents.map(doc => doc.id), ['experiment-list/experiment-list.excalidraw']);
    assert.deepEqual(catalog.diagnostics, []);
  } finally { await project.close(); }
});
