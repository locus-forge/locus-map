import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import {
  compactMethodDeclarations,
  captureCompactMethods,
  compactMethodPaths,
  assertCompactMethodsCurrent,
} from '../../scripts/lib/workflow/compact-methods.mjs';

async function fixture(t) {
  const productRoot = await realpath(await mkdtemp(join(tmpdir(), 'map-methods-')));
  t.after(() => rm(productRoot, { recursive: true, force: true }));
  const input = { productRoot };
  for (const row of compactMethodDeclarations(input)) {
    await mkdir(dirname(row.path), { recursive: true });
    await writeFile(row.path, 'Продуктовый метод: ' + row.id + '\n');
  }
  const path = join(productRoot, 'host.md');
  await writeFile(path, '\uFEFFОбщий метод\n');
  return { input, host: { id: 'host:preparation', path, duties: ['research', 'sourceReviewer'] } };
}

test('explicit methods preserve actual UTF-8 text and exact role paths without granting reader access', async (t) => {
  const { input, host } = await fixture(t);
  const captured = await captureCompactMethods(input, [host]);
  assert.equal(captured.methods.length, compactMethodDeclarations(input).length + 1);
  assert.equal(captured.methods.find((row) => row.id === host.id).text, '\uFEFFОбщий метод\n');
  const prepared = { ...input, schemaVersion: 5, ...captured };
  await assertCompactMethodsCurrent(prepared);
  assert.ok(compactMethodPaths(prepared, 'research').includes(host.path));
  assert.ok(compactMethodPaths(prepared, 'sourceReviewer').includes(host.path));
  assert.deepEqual(compactMethodPaths(prepared, 'reader'), []);
  assert.deepEqual(compactMethodPaths(prepared, 'assessor'), []);
  await writeFile(host.path, 'Изменённое обязательное правило\n');
  await assert.rejects(assertCompactMethodsCurrent(prepared), { code: 'METHOD_CHANGED' });
});

test('method declarations reject unknown authority, duplicate IDs and duplicate paths', async (t) => {
  const { input, host } = await fixture(t);
  for (const extra of [
    [{ ...host, duties: ['reader'] }],
    [{ ...host, unknown: true }],
    [{ ...host, id: 'product:override' }],
  ])
    await assert.rejects(captureCompactMethods(input, extra), { code: 'METHOD_DECLARATION' });
  await assert.rejects(captureCompactMethods(input, [host, { ...host }]), { code: 'METHOD_DUPLICATE' });
  await assert.rejects(captureCompactMethods(input, [host, { ...host, id: 'other' }]), {
    code: 'METHOD_DUPLICATE',
  });
});

test('method capture refuses symlinks, directories, invalid UTF-8 and binary controls', async (t) => {
  const { input, host } = await fixture(t);
  const alias = join(input.productRoot, 'alias.md');
  await symlink(host.path, alias);
  await assert.rejects(captureCompactMethods(input, [{ ...host, path: alias }]), { code: 'METHOD_PATH' });
  await assert.rejects(captureCompactMethods(input, [{ ...host, path: input.productRoot }]), {
    code: 'METHOD_FILE',
  });
  for (const bytes of [Buffer.from([255]), Buffer.from('not\u0000text')]) {
    await writeFile(host.path, bytes);
    await assert.rejects(captureCompactMethods(input, [host]), { code: 'METHOD_ENCODING' });
  }
});

test('the 1 MiB method boundary is inclusive and aggregate refusal names every contributing file', async (t) => {
  const { input, host } = await fixture(t);
  await writeFile(host.path, 'x'.repeat(1048576));
  const captured = await captureCompactMethods(input, [host]);
  assert.equal(Buffer.byteLength(captured.methods.at(-1).text), 1048576);
  await writeFile(host.path, 'x'.repeat(1048577));
  await assert.rejects(captureCompactMethods(input, [host]), { code: 'METHOD_FILE' });
  const extra = [];
  for (let index = 0; index < 4; index++) {
    const path = join(input.productRoot, 'large-' + index + '.md');
    await writeFile(path, 'x'.repeat(1048576));
    extra.push({ ...host, id: 'large-' + index, path });
  }
  await assert.rejects(captureCompactMethods(input, extra), (error) => {
    assert.equal(error.code, 'METHOD_INPUT_SIZE');
    assert.ok(error.details.bytes > 4194304);
    assert.equal(error.details.files.at(-1).id, 'large-3');
    return true;
  });
});
