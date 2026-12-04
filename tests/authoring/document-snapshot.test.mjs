import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, realpath, stat, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectDocumentSnapshots, materializeDocumentSnapshots, materializeSourceEvidence, observeDocumentOrigins } from '../../src/authoring/sourceEvidence.mjs';
import { sourceBindings } from '../../scripts/lib/workflow/source-bindings.mjs';
import { prepareMapRun } from '../../scripts/prepare-locus-map-run.mjs';
import { inputFixture, budgetFixture } from '../workflow/fixtures.mjs';
import { compactInput } from '../workflow/compact-fixtures.mjs';
import { compactMethodDeclarations } from '../../scripts/lib/workflow/compact-methods.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

async function fixture() {
  const root = await realpath(await mkdtemp(resolve(tmpdir(), 'map-document-')));
  const origin = resolve(root, 'origin'); await mkdir(origin);
  await writeFile(resolve(origin, 'source.md'), 'Первоначальное основание.\n');
  return { root, origin, sources: [{ type: 'document', identity: 'external/source.md', root: origin, path: 'source.md', revision: 'snapshot', originRoot: '', originPath: '' }] };
}
const has = code => error => error.diagnostics?.[0]?.code === code;
test('snapshot selection is read-only, exact bytes are fixed before research and original freshness is separate', async () => {
  const x = await fixture();
  try {
    const directory = resolve(x.root, 'inputs');
    const plan = await inspectDocumentSnapshots(x.sources, directory);
    await assert.rejects(stat(directory), { code: 'ENOENT' });
    const sources = await materializeDocumentSnapshots(plan), bindings = sourceBindings({ sources });
    const cited = [{ id: 'document', type: 'document', path: x.sources[0].identity, revision: sources[0].revision, lines: { start: 1, end: 1 } }];
    const evidence = await materializeSourceEvidence(cited, bindings);
    assert.equal((await observeDocumentOrigins(cited, bindings))[0].status, 'unchanged');
    await writeFile(resolve(x.origin, 'source.md'), 'Новое основание.\n');
    assert.equal((await observeDocumentOrigins(cited, bindings))[0].status, 'changed');
    assert.deepEqual(await materializeSourceEvidence(cited, bindings), evidence);
    await rm(resolve(x.origin, 'source.md'));
    assert.equal((await observeDocumentOrigins(cited, bindings))[0].status, 'unavailable');
    assert.equal(JSON.stringify(await observeDocumentOrigins(cited, bindings)).includes(x.origin), false);
    assert.equal(Object.hasOwn((await observeDocumentOrigins(cited, bindings))[0], 'origin'), false);
    assert.deepEqual(await materializeSourceEvidence(cited, bindings), evidence);
    assert.equal(await readFile(resolve(directory, sources[0].path), 'utf8'), 'Первоначальное основание.\n');
    await assert.rejects(inspectDocumentSnapshots(x.sources, directory), has('SNAPSHOT_EXISTS'));
    await writeFile(resolve(directory, sources[0].path), 'Подмена принятой копии.\n');
    await assert.rejects(materializeSourceEvidence(cited, bindings), has('DOCUMENT_SNAPSHOT_CHANGED'));
  } finally { await rm(x.root, { recursive: true, force: true }); }
});

for (const failure of ['chromium', 'product', 'output']) test(`поздний отказ подготовщика ${failure} убирает только новые копии`, async () => {
  const x = await fixture();
  try {
    const input = { ...compactInput(), schemaVersion: 5, executionMode: 'fresh' };
    Object.assign(input, { projectRoot: x.root, productRoot: fileURLToPath(new URL('../../', import.meta.url)).replace(/\/$/u, ''), artifactRoot: resolve(x.root, 'output'), chromiumPath: process.execPath, sources: x.sources });
    const previous = resolve(x.root, 'previous'); await mkdir(previous); await writeFile(resolve(previous, 'keep'), 'Не менять');
    if (failure === 'chromium') input.chromiumPath = resolve(x.root, 'missing-chromium');
    if (failure === 'product') {
      // Методы доступны на первом проходе; отсутствует только команда, проверяемая после копирования.
      const product = input.productRoot, partial = resolve(x.root,'partial-product');
      for (const {path} of compactMethodDeclarations({productRoot:product})) {
        const destination = resolve(partial,relative(product,path));
        await mkdir(dirname(destination),{recursive:true});
        await writeFile(destination,await readFile(path));
      }
      input.productRoot = partial;
    }
    if (failure === 'output') await mkdir(input.artifactRoot);
    const launch = resolve(x.root, 'launch.json'), snapshots = resolve(x.root, 'inputs');
    await writeFile(launch, JSON.stringify({ inputValue: input, budget: budgetFixture() }));
    await assert.rejects(promisify(execFile)(process.execPath, [new URL('../../scripts/prepare-locus-map-run.mjs', import.meta.url).pathname, '--input', launch, '--snapshot-documents', snapshots]), error => {
      const expected = failure === 'chromium' ? /ENOENT.*missing-chromium/su
        : failure === 'product' ? /ENOENT.*scripts\/build-map\.mjs/su : /ARTIFACT_ROOT/u;
      return error.code === 2 && error.stdout === '' && expected.test(error.stderr)
        && !error.stderr.includes('CURRENT_LAUNCH_REQUIRED') && !error.stderr.includes('METHOD_UNAVAILABLE');
    });
    await assert.rejects(stat(snapshots), { code: 'ENOENT' });
    assert.equal(await readFile(resolve(x.origin, 'source.md'), 'utf8'), 'Первоначальное основание.\n');
    assert.equal(await readFile(resolve(previous, 'keep'), 'utf8'), 'Не менять');
    if (failure === 'output') assert.equal((await stat(input.artifactRoot)).isDirectory(), true);
  } finally { await rm(x.root, { recursive: true, force: true }); }
});
test('a document changed during copying does not publish completed inputs or touch earlier directories', async () => {
  const x = await fixture();
  try {
    const first = await inspectDocumentSnapshots(x.sources, resolve(x.root, 'first'));
    await materializeDocumentSnapshots(first);
    const later = await inspectDocumentSnapshots(x.sources, resolve(x.root, 'later'));
    await writeFile(resolve(x.origin, 'source.md'), 'Изменение после выбора.\n');
    await assert.rejects(materializeDocumentSnapshots(later), has('DOCUMENT_CHANGED_DURING_SNAPSHOT'));
    await assert.rejects(stat(later.root), { code: 'ENOENT' });
    assert.equal(await readFile(resolve(first.root, first.sources[0].path), 'utf8'), 'Первоначальное основание.\n');
    assert.equal(await readFile(resolve(x.origin, 'source.md'), 'utf8'), 'Изменение после выбора.\n');
  } finally { await rm(x.root, { recursive: true, force: true }); }
});
test('source paths, selected revisions, symlinks and launch snapshot identities fail before research', async () => {
  const x = await fixture();
  try {
    const target = resolve(x.root, 'inputs');
    await assert.rejects(inspectDocumentSnapshots([{ ...x.sources[0], path: '../outside' }], target), has('DOCUMENT_SOURCE'));
    await assert.rejects(inspectDocumentSnapshots([{ ...x.sources[0], revision: 'other' }], target), has('DOCUMENT_REVISION'));
    await symlink(resolve(x.origin, 'source.md'), resolve(x.origin, 'link.md'));
    await assert.rejects(inspectDocumentSnapshots([{ ...x.sources[0], path: 'link.md' }], target), { code: 'UNSAFE_LOCAL_PATH' });
    const input = { ...compactInput(), schemaVersion: 5, executionMode: 'fresh',
      productRoot: fileURLToPath(new URL('../../', import.meta.url)).replace(/\/$/u, ''), sources: x.sources };
    await assert.rejects(prepareMapRun({ inputValue: input, budget: budgetFixture() }, { checkPaths: false }), /INPUT_SOURCES/);
    await assert.rejects(stat(target), { code: 'ENOENT' });
  } finally { await rm(x.root, { recursive: true, force: true }); }
});
