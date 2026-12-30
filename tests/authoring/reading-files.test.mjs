import assert from 'node:assert/strict';
import test from 'node:test';
import { copyFile, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkOriginalMaterials, inferSourceRootForFile, readDetailsFiles, readInlineMaterials } from '../../src/authoring/readDetailsFiles.mjs';
import { readingLimits } from '../../src/contract/readingMaterials.js';
import { loadChainBundle, saveChainBundle } from '../../src/bundle/chain.js';
import { parseAndValidate, validateModel } from '../../src/contract/index.js';
import { projectedModel } from '../../src/chain/projection.js';
import { documentInput } from '../fixtures/document.mjs';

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

test('cards share Markdown files but retain their own ordered targets after save, reopen and projection', async t => {
  const { root } = await setup(t);
  const input = documentInput();
  const text = '## Review\n\nFirst pass.\n\n## Review\n\nSecond pass.';
  await writeFile(join(root, 'notes/guide.md'), text);
  const items = {
    input: [{ original: 'notes/runbook.md#overview-δ' }, 'notes/guide.md#review'],
    gate: [{ file: 'notes/guide.md#review-1', sourcePath: 'notes/guide.md' },
      { sourcePath: 'notes/runbook.md#' + encodeURIComponent('overview-δ-1') }],
    'input-gate': ['notes/guide.md'],
  };
  const packed = await readInlineMaterials({ items }, { baseDir: root, sourceRoot: root, model: input.model });
  const saved = await saveChainBundle({ ...input, model: { ...input.model, reading: packed.reading } });
  const { model } = await loadChainBundle(saved);
  const { reading } = model;
  const [linked, embedded] = reading.items.input;
  assert.deepEqual(reading.files, {
    [linked]: { kind: 'original', sourcePath: 'notes/runbook.md' },
    [embedded]: { kind: 'markdown', name: 'notes/guide.md', sourcePath: 'notes/guide.md', text, images: {} },
  });
  assert.deepEqual(reading.items.gate, [embedded, linked]);
  assert.deepEqual(reading.fragments, {
    input: { [linked]: 'overview-δ', [embedded]: 'review' },
    gate: { [embedded]: 'review-1', [linked]: 'overview-δ-1' },
  });
  const selected = projectedModel(model, { nodeIds: ['gate'], edgeIds: [] });
  assert.deepEqual(selected.reading.fragments, { gate: reading.fragments.gate });
  assert.deepEqual(selected.reading.items, { gate: [embedded, linked] });
  const relation = projectedModel(model, { nodeIds: [], edgeIds: ['input-gate'] });
  assert.deepEqual(relation.reading, { items: { 'input-gate': [embedded] }, files: { [embedded]: reading.files[embedded] } });
});

test('index targets are separate from source overrides and support linked .markdown originals', async t => {
  const { root, model, index } = await setup(t);
  const node = model.nodes[0].id, edge = model.edges[0].id;
  await writeFile(join(root, 'notes/guide.md'), '# Overview');
  const items = { [node]: ['notes/guide.md#overview'], [edge]: [{ sourcePath: 'docs/guide.markdown#missing' }] };
  const sourcePaths = { 'notes/guide.md': 'docs/original.md' };
  await writeFile(index, JSON.stringify({ version: 1, items, sourcePaths }));
  const { reading } = await readDetailsFiles(index, model);
  const [embedded] = reading.items[node], [linked] = reading.items[edge];
  assert.equal(reading.files[embedded].sourcePath, 'docs/original.md');
  assert.equal(reading.files[linked].sourcePath, 'docs/guide.markdown');
  assert.deepEqual(reading.fragments, { [node]: { [embedded]: 'overview' }, [edge]: { [linked]: 'missing' } });
  for (const invalid of [{ 'notes/guide.md#overview': 'docs/original.md' }, { 'notes/guide.md': 'docs/original.md#overview' }]) {
    await writeFile(index, JSON.stringify({ version: 1, items, sourcePaths: invalid }));
    await assert.rejects(readDetailsFiles(index, model), /portable material/);
  }
});

test('fragments cannot bypass path checks, duplicate detection or the Markdown boundary', async t => {
  const { root, model, index, assign } = await setup(t);
  await writeFile(join(root, 'notes/guide.md'), '# Overview');
  await writeFile(join(root, 'report.html'), '<h1>Report</h1>');
  for (const entries of [
    ...['', '#second', 'a#b', '%', '%C3', 'a b', '%00', '%2F', '%5c', '%23', '%252f', 'a?b', 'x'.repeat(513)]
      .map(suffix => ['notes/guide.md#' + suffix]),
    ['report.html#report'], [{ sourcePath: 'report.html#report' }], ['notes/guide.md#one', './notes/guide.md#two'],
    [{ sourcePath: 'guide.md#one' }, { sourcePath: 'guide.md' }],
    [{ sourcePath: '../guide.md#overview' }], [{ sourcePath: '%2e%2e/guide.md#overview' }],
    [{ sourcePath: '/docs/guide.md#overview' }], ['../guide.md#overview'],
    [{ file: 'notes/guide.md#overview', sourcePath: 'notes/guide.md#overview' }],
  ]) {
    await assign({ [model.nodes[0].id]: entries });
    await assert.rejects(readDetailsFiles(index, model), error => error.diagnostics?.[0].code === 'INVALID_DETAILS_FILE',
      JSON.stringify(entries));
  }
});

test('a portable target must belong to an assigned Markdown file and be decoded already', async t => {
  const { model } = await setup(t);
  const node = model.nodes[0].id, other = model.nodes[1].id;
  const files = { guide: { kind: 'original', sourcePath: 'guide.md' }, report: { kind: 'original', sourcePath: 'report.html' } };
  const reading = { files, items: { [node]: ['guide'], [other]: ['report'] } };
  assert.deepEqual(parseAndValidate({ ...model, reading }).reading, reading);
  for (const fragments of [
    null, [], {}, { [node]: null }, { [node]: {} }, { [node]: ['guide'] }, { absent: { guide: 'intro' } },
    { [other]: { guide: 'intro' } }, { [other]: { report: 'intro' } }, { [node]: { absent: 'intro' } },
    ...[null, 1, [], '', '#intro', 'path/intro', '%61', 'a\nb', 'x'.repeat(513)].map(guide => ({ [node]: { guide } })),
  ]) {
    const result = validateModel({ ...model, reading: { ...reading, fragments } });
    assert.ok(result.diagnostics.some(d => d.code === 'INVALID_READING_MATERIAL' && d.path.startsWith('/reading/fragments')),
      JSON.stringify(fragments));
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

test('inferSourceRootForFile infers repo roots above .locus-map while refusing HOME, Personal, root, and symlinked .locus-map', async t => {
  const fakeHome = await realpath(await mkdtemp(join(tmpdir(), 'map-infer-home-')));
  t.after(() => rm(fakeHome, { recursive: true, force: true }));
  const prevHome = process.env.HOME;
  process.env.HOME = fakeHome;
  t.after(() => {
    if (prevHome === undefined) delete process.env.HOME;
    else process.env.HOME = prevHome;
  });

  const repoTopic = join(fakeHome, 'work', 'repo', '.locus-map', 'topic');
  const homeTopic = join(fakeHome, '.locus-map', 'topic');
  const personalTopic = join(fakeHome, '.locus-map', 'maps', 'personal-topic');
  const personalNested = join(fakeHome, '.locus-map', 'maps', 'sub', '.locus-map', 'topic');
  const externalLib = join(fakeHome, 'work', 'external-lib');
  const symRepo = join(fakeHome, 'work', 'sym-repo');
  await mkdir(repoTopic, { recursive: true });
  await mkdir(homeTopic, { recursive: true });
  await mkdir(personalTopic, { recursive: true });
  await mkdir(personalNested, { recursive: true });
  await mkdir(join(externalLib, 'topic'), { recursive: true });
  await mkdir(symRepo, { recursive: true });
  await symlink(externalLib, join(symRepo, '.locus-map'));
  const libraryAlias = join(fakeHome, 'work', 'alias');
  await mkdir(libraryAlias);
  await symlink(join(fakeHome, 'work', 'repo', '.locus-map'), join(libraryAlias, '.locus-map'));

  assert.equal(await inferSourceRootForFile(join(repoTopic, 'topic.mjs')), join(fakeHome, 'work', 'repo'));
  assert.equal(await inferSourceRootForFile(join(homeTopic, 'topic.mjs')), undefined);
  assert.equal(await inferSourceRootForFile(join(personalTopic, 'personal-topic.mjs')), undefined);
  assert.equal(await inferSourceRootForFile(join(personalTopic, 'missing-sub', 'topic.mjs')), undefined);
  assert.equal(await inferSourceRootForFile(join(personalNested, 'topic.mjs')), undefined);
  assert.equal(await inferSourceRootForFile('/.locus-map/topic/topic.mjs'), undefined);
  assert.equal(await inferSourceRootForFile(join(symRepo, '.locus-map', 'topic', 'topic.mjs')), undefined);
  assert.equal(await inferSourceRootForFile(join(libraryAlias, '.locus-map', 'topic', 'topic.mjs')), undefined);
});

test('checkOriginalMaterials validates UTF-8 and reader text limit for linked Markdown even without a fragment', async t => {
  const { root } = await setup(t);
  await writeFile(join(root, 'notes/ok.md'), '# Valid\n\nWithin limits.\n');
  await writeFile(join(root, 'notes/bad-utf8.md'), Buffer.from([0x23, 0x20, 0xff, 0xfe]));
  await writeFile(join(root, 'notes/oversized.md'), 'a'.repeat(readingLimits.text + 1));

  const reading = {
    files: {
      ok: { kind: 'original', sourcePath: 'notes/ok.md' },
      badUtf8: { kind: 'original', sourcePath: 'notes/bad-utf8.md' },
      oversized: { kind: 'original', sourcePath: 'notes/oversized.md' },
    },
    items: {
      nodeA: ['ok', 'badUtf8', 'oversized'],
    },
  };
  const diagnostics = await checkOriginalMaterials(reading, root);
  assert.equal(diagnostics.length, 2);
  assert.deepEqual(diagnostics.map(d => d.code), ['ORIGINAL_MATERIAL_MISSING', 'ORIGINAL_MATERIAL_MISSING']);
  assert.deepEqual(diagnostics.map(d => d.path).sort(), ['/reading/files/badUtf8', '/reading/files/oversized']);
  assert.ok(diagnostics.every(d => d.severity === 'warning' && !d.message.includes(root)));
});
