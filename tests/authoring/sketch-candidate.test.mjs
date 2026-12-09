import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { Scene } from '@locus-forge/locus-draw';
import { inspectSketchCandidate, promoteSketchCandidate } from '../../scripts/lib/sketch-candidate.mjs';
import { compareSketches } from '../../src/authoring/sketchComparison.mjs';
import { acquireDocumentLock, openSketchWriter, openStableDocumentFile } from '../../src/bundle/localDocument.mjs';
import { loadSketch } from '../../src/bundle/sketch.js';
import { findSketchGeneratedBase, listSketchRevisions } from '../../src/bundle/sketchRevisions.mjs';

const rect = (id, key, options = {}) => ({
  id, type: 'rectangle', x: 0, y: 0, width: 80, height: 50, ...options,
  ...(key === undefined ? {} : { customData: { locusMapSketchKey: key } }),
});
const label = (id, key, text, options = {}) => rect(id, key, { type: 'text', text, ...options });
const sketch = (elements, files = {}) => ({ type: 'excalidraw', version: 2, elements, appState: {}, files });
const text = drawing => `${JSON.stringify(drawing, null, 2)}\n`;
const element = (result, key) => result.groups.flatMap(group => group.elements).find(row => row.authorKey === key);
const field = (record, name) => record.fields.find(change => change.field === name);
const run = promisify(execFile);

test('groups independent fields and verified incorporation across regenerated native IDs', () => {
  const baseCard = rect('a', 'orders.card', { groupIds: ['before'], boundElements: [{ id: 'b', type: 'text' }] });
  const baseLabel = label('b', 'orders.title', 'Orders', { containerId: 'a', groupIds: ['before'] });
  const baseArrow = rect('c', 'orders.direction', {
    type: 'arrow', points: [[0, 0], [80, 50]], startBinding: { elementId: 'a', focus: 0 },
  });
  const base = sketch([baseCard, baseLabel, baseArrow]);
  const edited = sketch([{ ...baseCard, x: 18, version: 3, versionNonce: 7 }, { ...baseLabel, text: 'Paid orders' }, baseArrow]);
  const candidate = sketch([
    { ...baseCard, id: 'c', width: 140, groupIds: ['later'], boundElements: [{ id: 'a', type: 'text' }] },
    { ...baseLabel, id: 'a', text: 'Paid orders', containerId: 'c', groupIds: ['later'] },
    { ...baseArrow, id: 'b', startBinding: { elementId: 'c', focus: 0 } },
  ]);
  const comparison = compareSketches({ base, edited, candidate });
  const group = comparison.groups.find(row => row.elements.some(item => item.authorKey === 'orders.card'));
  assert.equal(group.status, 'independent');
  assert.equal(group.elements.length, 2);
  assert.deepEqual(field(element(comparison, 'orders.card'), 'x'), {
    field: 'x', status: 'edited-only', values: { base: 0, edited: 18, candidate: 0 },
  });
  assert.deepEqual(field(element(comparison, 'orders.card'), 'width'), {
    field: 'width', status: 'candidate-only', values: { base: 80, edited: 80, candidate: 140 },
  });
  assert.equal(field(element(comparison, 'orders.title'), 'text').status, 'already-incorporated');
  assert.equal(field(element(comparison, 'orders.title'), 'containerId'), undefined);
  assert.equal(field(element(comparison, 'orders.card'), 'version'), undefined);
  assert.equal(field(element(comparison, 'orders.card'), 'groupIds'), undefined);
  assert.equal(field(element(comparison, 'orders.direction'), 'startBinding'), undefined);
});

test('reports same-field and target-removal conflicts separately from sole candidate changes', () => {
  const base = sketch([rect('left', 'left'), rect('right', 'right'), rect('middle', 'middle')]);
  const edited = structuredClone(base);
  edited.elements[0].x = 10;
  edited.elements[1].x = 10;
  const candidate = sketch([rect('new-left', 'left', { x: 30 }), rect('new-middle', 'middle', { y: 30 })]);
  const report = compareSketches({ base, edited, candidate });
  assert.equal(field(element(report, 'left'), 'x').status, 'conflict');
  assert.equal(field(element(report, 'right'), 'x').status, 'conflict');
  assert.deepEqual(field(element(report, 'right'), '$presence').values, { base: true, edited: true, candidate: false });
  assert.equal(field(element(report, 'middle'), 'y').status, 'candidate-only');
});

test('ignores an unkeyed Draw ID reused for a different shape after reordering', () => {
  const before = new Scene({ now: 1 });
  before.rect(10, 0, 70, 50);
  before.rect(100, 0, 70, 50);
  const base = before.toObject();
  const edited = structuredClone(base);
  edited.elements[0].x = 100;

  const next = new Scene({ now: 2 });
  next.rect(100, 0, 70, 50);
  next.rect(10, 0, 70, 50);
  const candidate = next.toObject();
  assert.equal(candidate.elements[0].id, base.elements[0].id);

  const report = compareSketches({ base, edited, candidate });
  const rows = report.groups.flatMap(group => group.elements);
  const moved = rows.find(item => item.elementIds.base === base.elements[0].id);
  assert.equal(moved.elementIds.candidate, null);
  assert.equal(field(moved, 'x').status, 'unknown');
  assert.equal(field(moved, '$presence').values.candidate, null);
  assert.ok(rows.every(row => row.correspondence === 'unknown'));
});

test('paint order changes for unkeyed drawing elements survive the agent comparison', () => {
  const base = sketch([rect('a'), rect('b')]);
  const edited = structuredClone(base);
  edited.elements.reverse();
  const { drawingFields } = compareSketches({ base, edited, candidate: structuredClone(base) });
  assert.deepEqual(drawingFields.find(f => f.field === '$localOrder'), {
    field: '$localOrder', status: 'unknown', values: { base: [0, 1], edited: [1, 0], candidate: null },
  });
});

test('duplicate author keys make regeneration correspondence uncertain', () => {
  const base = sketch([rect('a', 'card')]);
  const edited = sketch([rect('a', 'card', { y: 20 })]);
  const candidate = sketch([rect('a', 'card', { y: 20 }), rect('b', 'card')]);
  const report = compareSketches({ base, edited, candidate });
  const rows = report.groups.flatMap(group => group.elements);
  assert.equal(field(rows.find(row => row.elementIds.edited === 'a'), 'y').status, 'unknown');
  assert.equal(rows.filter(row => row.elementIds.candidate !== null).length, 2);
  assert.ok(rows.every(row => row.correspondence === 'unknown'));
});

test('a missing author key leaves removal uncertain when the candidate contains untracked elements', () => {
  const base = sketch([rect('reused', 'card')]);
  const edited = sketch([rect('reused', 'card', { y: 20 })]);
  const candidate = sketch([rect('reused', undefined, { y: 20 })]);
  const report = compareSketches({ base, edited, candidate });
  const card = element(report, 'card');
  assert.equal(card.correspondence, 'unknown');
  assert.equal(field(card, 'y').status, 'unknown');
  assert.equal(field(card, '$presence').values.candidate, null);
});

async function fixture(t) {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'locus-sketch-review-'));
  t.after(() => fs.rm(tmp, { recursive: true, force: true }));
  const root = await fs.realpath(tmp);
  const library = path.join(root, '.locus-map');
  await fs.mkdir(library);
  const targetPath = path.join(library, 'drawing.excalidraw');
  const basePath = path.join(root, 'base.excalidraw');
  const candidatePath = path.join(root, 'candidate.excalidraw');
  const sourcePath = path.join(root, 'generate.mjs');
  const reviewDir = path.join(root, 'review');
  const dataURL = 'data:image/svg+xml;base64,' + Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>').toString('base64');
  const base = sketch([
    rect('picture', 'diagram.logo', { type: 'image', fileId: 'asset' }),
    label('title', 'diagram.title', 'Orders'),
  ], { asset: { id: 'asset', mimeType: 'image/svg+xml', dataURL } });
  const edited = structuredClone(base);
  edited.elements[0].x = 40;
  const candidate = structuredClone(edited);
  candidate.elements[1].text = 'Orders API';
  await Promise.all([
    fs.writeFile(targetPath, text(edited)), fs.writeFile(basePath, text(base)), fs.writeFile(candidatePath, text(candidate)),
    fs.writeFile(sourcePath, 'throw new Error("The author source must never be executed");'),
  ]);
  return { root, options: { targetPath, basePath, candidatePath, sourcePath, reviewDir }, base, edited, candidate };
}

test('reviews multiple independent candidates and promotes the captured complete snapshot', async t => {
  const { root, options, base, edited, candidate } = await fixture(t);
  const report = await inspectSketchCandidate(options);
  const repeated = await inspectSketchCandidate({ ...options, reviewDir: path.join(root, 'review-2') });
  assert.notEqual(report.snapshots.candidate, repeated.snapshots.candidate);
  assert.equal(report.sourcePath, options.sourcePath);
  assert.equal(await fs.readFile(report.snapshots.base, 'utf8'), text(base));
  assert.equal(await fs.readFile(report.snapshots.edited, 'utf8'), text(edited));
  assert.equal(await fs.readFile(report.snapshots.candidate, 'utf8'), text(candidate));
  assert.equal(await fs.readFile(options.targetPath, 'utf8'), text(edited));
  await assert.rejects(inspectSketchCandidate(options), { code: 'REVIEW_EXISTS' });

  await fs.writeFile(options.candidatePath, text(base));
  const saved = await promoteSketchCandidate(options);
  assert.equal(saved.outcome, 'confirmed');
  assert.deepEqual(loadSketch(await fs.readFile(options.targetPath, 'utf8')), candidate);
  assert.equal(await fs.readFile(saved.backupPath, 'utf8'), text(edited));
  await assert.rejects(promoteSketchCandidate({ ...options, reviewDir: repeated.reviewDir }), { code: 'DOCUMENT_CHANGED' });

  const rows = await listSketchRevisions({ filePath: options.targetPath });
  assert.equal(rows.at(-1).kind, 'generated');
  assert.equal(rows.at(-1).source, '../generate.mjs');
  assert.deepEqual(loadSketch(await fs.readFile(rows.at(-1).path, 'utf8')), candidate);

  const file = await openStableDocumentFile({ filePath: options.targetPath });
  const writer = await openSketchWriter(file);
  try {
    const { revision } = await writer.read();
    await writer.save({ revision, text: await fs.readFile(saved.backupPath, 'utf8') });
  } finally { await writer.close(); }
  assert.deepEqual(loadSketch(await fs.readFile(options.targetPath, 'utf8')), edited);
  const generated = await findSketchGeneratedBase({ filePath: options.targetPath, text: await fs.readFile(options.targetPath, 'utf8') });
  assert.equal(generated.source, '../generate.mjs');
  const inferred = await inspectSketchCandidate({ ...options, basePath: undefined, sourcePath: undefined, reviewDir: path.join(root, 'review-3') });
  assert.equal(inferred.inputs.base, generated.path);
  assert.equal(inferred.sourcePath, options.sourcePath);
});

test('reviews a real Draw JavaScript generator writing into fresh output directories', async t => {
  const { root, options } = await fixture(t);
  await fs.writeFile(options.sourcePath, `
    import { mkdir } from 'node:fs/promises';
    import { join } from 'node:path';
    const [, , drawModule, out, variant] = process.argv;
    const { Scene } = await import(drawModule);
    const scene = new Scene({ now: 1 });
    if (variant === 'next') scene.rect(400, 0, 70, 50);
    const title = scene.text(10, 0, variant === 'next' ? 'Paid orders' : 'Orders');
    title.customData = { locusMapSketchKey: 'orders.title' };
    await mkdir(out);
    scene.write(join(out, 'draw.excalidraw'));
  `);
  const drawModule = import.meta.resolve('@locus-forge/locus-draw');
  const build = async variant => {
    const output = path.join(root, variant);
    await run(process.execPath, [options.sourcePath, drawModule, output, variant]);
    return path.join(output, 'draw.excalidraw');
  };
  const basePath = await build('base');
  const drawing = loadSketch(await fs.readFile(basePath, 'utf8'));
  drawing.elements[0].text = 'Paid orders';
  await fs.writeFile(options.targetPath, text(drawing));
  const candidatePath = await build('next');
  const report = await inspectSketchCandidate({ ...options, basePath, candidatePath });
  const title = element(report.comparison, 'orders.title');
  assert.notEqual(title.elementIds.base, title.elementIds.candidate);
  assert.equal(field(title, 'text').status, 'already-incorporated');
  assert.equal(await fs.readFile(options.targetPath, 'utf8'), text(drawing));
});

test('rejects edits to the reviewed target or snapshot and respects the existing document lock', async t => {
  const { root, options, base, edited } = await fixture(t);
  const report = await inspectSketchCandidate(options);
  const other = path.join(root, 'other.excalidraw');
  await fs.writeFile(other, text(edited));
  await assert.rejects(promoteSketchCandidate({ ...options, targetPath: other }), { code: 'REVIEW_TARGET_MISMATCH' });
  const lock = await acquireDocumentLock(options.targetPath);
  try { await assert.rejects(promoteSketchCandidate(options), { code: 'DOCUMENT_LOCKED' }); }
  finally { await lock.release(); }
  await fs.writeFile(options.targetPath, text(base));
  await assert.rejects(promoteSketchCandidate(options), { code: 'DOCUMENT_CHANGED' });
  assert.equal(await fs.readFile(options.targetPath, 'utf8'), text(base));
  await fs.writeFile(options.targetPath, text(edited));
  await fs.unlink(report.snapshots.candidate);
  await fs.writeFile(report.snapshots.candidate, text(base));
  await assert.rejects(promoteSketchCandidate(options), { code: 'REVIEW_CHANGED' });
  assert.equal(await fs.readFile(options.targetPath, 'utf8'), text(edited));
});

test('rejects unadmitted input, absent ancestry and in-place candidates before creating a review', async t => {
  const { options } = await fixture(t);
  await assert.rejects(inspectSketchCandidate({ ...options, basePath: undefined }), { code: 'BASE_REQUIRED' });
  await assert.rejects(inspectSketchCandidate({ ...options, candidatePath: options.targetPath }), { code: 'CANDIDATE_NOT_SEPARATE' });
  await fs.writeFile(options.candidatePath, '{"type":"locus-map"}');
  await assert.rejects(inspectSketchCandidate(options), error => error.code === 'UNSUPPORTED_VERSION' && error.message.startsWith('Candidate drawing'));
  await assert.rejects(fs.stat(options.reviewDir), { code: 'ENOENT' });
});
