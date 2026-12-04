import assert from 'node:assert/strict';
import test from 'node:test';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readDetailsFiles } from '../../src/authoring/readDetailsFiles.mjs';
import { parseAndValidate, validateModel } from '../../src/contract/index.js';
import { projectedModel } from '../../src/chain/projection.js';

async function setup(t) {
  const root = await mkdtemp(join(tmpdir(), 'map-reading-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const model = parseAndValidate(await readFile(new URL('../fixtures/contract/component.json', import.meta.url), 'utf8'));
  const index = join(root, 'materials.json');
  const assign = items => writeFile(index, JSON.stringify({ version: 1, items }));
  await mkdir(join(root, 'notes'));
  await copyFile(new URL('../fixtures/contract/assets/request-flow.png', import.meta.url), join(root, 'chart.png'));
  return { root, model, index, assign };
}

test('source files share reading content across a node and a relation and project only assigned assets', async t => {
  const { root, model, index, assign } = await setup(t);
  const node = model.nodes[0].id, edge = model.edges[0].id;
  await assign({ [node]: ['notes/guide.md', 'report.html'], [edge]: ['report.html'] });
  await writeFile(join(root, 'notes/guide.md'), '![Measured counts][plot]\n\n[plot]: ../chart.png');
  await writeFile(join(root, 'report.html'), '<html><head><title>Page title</title></head><body><table><tr><th colspan="2" rowspan="0">Week</th></tr><tr><td>1</td><td>12</td></tr></table><img src="chart.png" alt="Counts"><div>First paragraph</div><div>Second paragraph</div><ol start="4" reversed><li value="2">Stage</li></ol></body></html>');
  const { reading, metadata, assets } = await readDetailsFiles(index, model);
  assert.equal(Object.keys(reading.files).length, 2);
  assert.equal(assets.size, 1);
  const admitted = parseAndValidate({ ...model, reading, assets: { ...model.assets, ...metadata } });
  assert.equal(admitted.reading.files[reading.items[node][0]].images['../chart.png'], [...assets.keys()][0]);
  const report = reading.files[reading.items[edge][0]];
  assert.equal(report.content[0].tag, 'table');
  assert.equal(report.content[0].children[0].children[0].children[0].colSpan, 2);
  assert.equal(report.content[0].children[0].children[0].children[0].rowSpan, 0);
  assert.equal(report.content[1].asset, [...assets.keys()][0]);
  assert.deepEqual(report.content.slice(2, 4).map(n => [n.tag, n.children[0]]),
    [['div', 'First paragraph'], ['div', 'Second paragraph']]);
  const list = report.content[4];
  assert.deepEqual([list.start, list.reversed, list.children[0].value], [4, true, 2]);
  const view = projectedModel(admitted, { nodeIds: [], edgeIds: [edge] });
  assert.deepEqual(Object.keys(view.reading.files), reading.items[edge]);
  assert.deepEqual(Object.keys(view.assets), [...assets.keys()]);
  assert.equal(projectedModel(admitted, { nodeIds: [], edgeIds: [] }).reading, undefined);

  await writeFile(join(root, 'notes/guide.md'), 'Updated results.');
  const revised = await readDetailsFiles(index, model);
  assert.equal(revised.reading.files[reading.items[node][0]].text, 'Updated results.');
  await rm(join(root, 'notes'), { recursive: true });
  assert.match(admitted.reading.files[reading.items[node][0]].text, /Measured counts/);
  const missing = structuredClone(admitted);
  missing.reading.files[reading.items[node][0]].images = {};
  assert.equal(validateModel(missing).valid, false);
});

test('the index names a real element and a local existing reading file', async t => {
  const { model, index, assign } = await setup(t);
  for (const items of [{ absent: ['note.md'] }, { [model.nodes[0].id]: ['missing.md'] },
    { [model.nodes[0].id]: ['../outside.md'] }, { [model.nodes[0].id]: ['content.pdf'] }]) {
    await assign(items);
    await assert.rejects(readDetailsFiles(index, model), error => error.diagnostics?.[0].code === 'INVALID_DETAILS_FILE');
  }
});


test('records an author-declared source path independently of the packaged name', async t => {
  const { root, model, index } = await setup(t);
  const items = { [model.nodes[0].id]: ['note.md'] };
  const sourcePaths = { 'note.md': '.locus-map/demo/notes/explanation.md' };
  await writeFile(join(root, 'note.md'), 'A portable explanation.');
  await writeFile(index, JSON.stringify({ version: 1, items, sourcePaths }));
  const { reading } = await readDetailsFiles(index, model);
  const admitted = parseAndValidate({ ...model, reading });
  const file = Object.values(admitted.reading.files)[0];
  assert.equal(file.name, 'note.md');
  assert.equal(file.sourcePath, sourcePaths['note.md']);
  await writeFile(index, JSON.stringify({ version: 1, items, sourcePaths: { 'other.md': 'docs/other.md' } }));
  await assert.rejects(readDetailsFiles(index, model), /unassigned material/);
});

test('an original-only reference carries only its path and shares the normal assignment limits', async t => {
  const { root, index, assign, model } = await setup(t);
  const node = model.nodes[0].id, edge = model.edges[0].id;
  const original = { sourcePath: 'reports/complete.html' };
  await writeFile(join(root, 'note.md'), 'A portable explanation.');
  await assign({ [node]: ['note.md', original], [edge]: [original] });
  const { reading, assets } = await readDetailsFiles(index, model);
  const [fileId] = reading.items[edge];
  assert.deepEqual(reading.files[fileId], { kind: 'original', ...original });
  assert.equal(reading.items[node][1], fileId);
  assert.equal(assets.size, 0);
  const admitted = parseAndValidate({ ...model, reading });
  const projection = projectedModel(admitted, { nodeIds: [], edgeIds: [edge] });
  assert.deepEqual(Object.keys(projection.reading.files), [fileId]);
  assert.deepEqual(projection.assets, {});
  assert.equal(projectedModel(admitted, { nodeIds: [], edgeIds: [] }).reading, undefined);
  for (const modification of [{ sourcePath: '/outside' }, { content: [] }, { sourcePath: null }]) {
    const altered = structuredClone(admitted);
    Object.assign(altered.reading.files[fileId], modification);
    assert.equal(validateModel(altered).valid, false);
  }
  for (const entries of [[original, original], [{ sourcePath: '../elsewhere' }], [{ ...original, content: 'extra' }],
    Array.from({ length: 13 }, (_, i) => ({ sourcePath: 'report-' + i }))]) {
    await assign({ [node]: entries });
    await assert.rejects(readDetailsFiles(index, model), error => error.diagnostics?.[0].code === 'INVALID_DETAILS_FILE');
  }
});

test('full Markdown documents can exceed the element note limit without losing text or admitting metadata images', async t => {
  const { root, model, index, assign } = await setup(t);
  const body = '\uFEFF---\ntitle: "![metadata](unavailable.png)"\n---\n' + 'An observation.\n\n'.repeat(1200) + 'Final paragraph.';
  await writeFile(join(root, 'notes/protocol.md'), body);
  await assign({ [model.nodes[0].id]: ['notes/protocol.md'] });
  const { reading } = await readDetailsFiles(index, model);
  assert.deepEqual(Object.keys(Object.values(reading.files)[0].images), []);
  assert.equal(Object.values(parseAndValidate({ ...model, reading }).reading.files)[0].text, body);
});

test('a document outside the Markdown structure limit is refused at build and saved-file admission', async t => {
  const { root, model, index, assign } = await setup(t);
  const source = '# H\n'.repeat(11_000);
  await writeFile(join(root, 'notes/length.md'), source);
  const element = model.nodes[0].id;
  await assign({ [element]: ['notes/length.md'] });
  await assert.rejects(readDetailsFiles(index, model), /oversized Markdown/);
  const reading = { files: { f: { kind: 'markdown', name: 'length.md', text: source, images: {} } }, items: { [element]: ['f'] } };
  assert.equal(validateModel({ ...model, reading }).valid, false);
});
