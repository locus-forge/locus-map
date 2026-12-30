import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { openLocalDocumentForComparison } from '../../src/bundle/localDocument.mjs';
import { documentText, styledDocument } from '../fixtures/document.mjs';

async function setup(t, text = undefined) {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'map-previous-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const filePath = path.join(root, 'previous.json');
  await fs.writeFile(filePath, text ?? (await documentText()));
  return { root, filePath };
}

test('previous owner is immutable and creates no lock or backup', async (t) => {
  const { root, filePath } = await setup(t);
  const owner = await openLocalDocumentForComparison({ filePath });
  assert.equal((await owner.read()).path, filePath);
  assert.deepEqual(await fs.readdir(root), ['previous.json']);
  await fs.writeFile(filePath, await styledDocument());
  await assert.rejects(owner.read(), { code: 'DOCUMENT_CHANGED' });
  await owner.close();
  await assert.rejects(owner.read(), { code: 'OWNER_CLOSED' });
});

test('comparison input refuses symlinks and admits only the explicit unsupported-mapping fallback', async (t) => {
  const { root, filePath } = await setup(t);
  const link = path.join(root, 'link.json');
  await fs.symlink(filePath, link);
  await assert.rejects(openLocalDocumentForComparison({ filePath: link }), { code: 'INVALID_PATH' });
  const old = JSON.parse(await documentText());
  old.manifest.semanticMappingVersion = 42;
  await fs.writeFile(filePath, JSON.stringify(old));
  const owner = await openLocalDocumentForComparison({ filePath });
  assert.equal((await owner.read()).loaded.scenes, undefined);
  await owner.close();
  old.model.title = 'Changed title with an unchanged manifest';
  await fs.writeFile(filePath, JSON.stringify(old));
  await assert.rejects(openLocalDocumentForComparison({ filePath }), { code: 'INTEGRITY_MISMATCH' });
});

test('previous snapshot rejects malformed UTF-8 without replacing bytes', async (t) => {
  const { filePath } = await setup(t);
  const bytes = Buffer.from([123, 34, 120, 34, 58, 34, 255, 34, 125]);
  await fs.writeFile(filePath, bytes);
  await assert.rejects(openLocalDocumentForComparison({ filePath }), { code: 'INVALID_DOCUMENT' });
  assert.deepEqual(await fs.readFile(filePath), bytes);
});
