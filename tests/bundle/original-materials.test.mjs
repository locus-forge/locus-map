import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { startOriginalReportServer } from '../../scripts/lib/original-report-server.mjs';
import { originalMaterials } from '../../scripts/lib/original-materials.mjs';

test('a saved material opens the declared original and reports a missing file independently of its packaged text', {
  skip: process.platform === 'win32' && 'The fixture uses a POSIX executable.',
}, async t => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'map-original-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const original = path.join(root, 'Original README'), receipt = path.join(root, 'requested');
  await fs.writeFile(original, 'Original text');
  await fs.writeFile(path.join(root, 'zed'), '#!/bin/sh\nprintf "%s" "$2" > "$MAP_TEST_OPEN_RECEIPT"\n', { mode: 0o700 });
  const env = { PATH: process.env.PATH, receipt: process.env.MAP_TEST_OPEN_RECEIPT };
  process.env.PATH = root;
  process.env.MAP_TEST_OPEN_RECEIPT = receipt;
  t.after(() => {
    process.env.PATH = env.PATH;
    if (env.receipt === undefined) delete process.env.MAP_TEST_OPEN_RECEIPT;
    else process.env.MAP_TEST_OPEN_RECEIPT = env.receipt;
  });
  const material = { kind: 'markdown', name: 'note.md', sourcePath: 'Original README', text: 'Packaged text', images: {} };
  const snapshot = { bundle: { model: { reading: { files: { note: material } } } } };
  assert.equal(await originalMaterials(), null);
  const service = await originalMaterials(root);
  assert.equal((await service.describe(snapshot)).originals.note, 'available');
  assert.equal((await service.open(snapshot, 'note', material.sourcePath)).opened, true);
  assert.equal(await fs.readFile(receipt, 'utf8'), original);
  snapshot.bundle.model.reading.files.note = { kind: 'original', sourcePath: material.sourcePath };
  assert.equal((await service.open(snapshot, 'note', material.sourcePath)).opened, true);
  assert.equal(await fs.readFile(receipt, 'utf8'), original);
  await fs.unlink(original);
  assert.match((await service.describe(snapshot)).originals.note, /unavailable/);
  assert.match((await service.open(snapshot, 'note', material.sourcePath)).reason, /unavailable/);
  assert.equal(material.text, 'Packaged text');
});

test('both assigned HTML material kinds open repeatably on the read-only report origin', async t => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'map-report-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const text = '<!doctype html><title>Measurements</title><table><tr><td>17</td></tr></table>';
  await fs.writeFile(path.join(root, 'report.html'), text);
  const service = await originalMaterials(root);
  const files = { embedded: { kind: 'report', sourcePath: 'report.html' }, original: { kind: 'original', sourcePath: 'report.html' } };
  const snapshot = { map: 'measurements', bundle: { model: { reading: { files } } } };
  const server = await startOriginalReportServer((map, id, source) => {
    assert.equal(map, snapshot.map);
    return service.readHtml(snapshot, id, source);
  });
  t.after(() => server.close());
  const { originalReports } = await service.describe(snapshot, server);
  assert.deepEqual((await service.describe(snapshot, server)).originalReports, originalReports);
  for (const url of [originalReports.embedded, originalReports.original, originalReports.embedded]) {
    const response = await fetch(url);
    assert.equal(response.status, 200);
    assert.equal(await response.text(), text);
    assert.match(response.headers.get('content-security-policy'), /^sandbox; default-src 'none';/);
    assert.equal(response.headers.get('cross-origin-opener-policy'), 'same-origin');
    assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  }
  // A late description from the previous document cannot invalidate a URL
  // already sent for the current, still assigned original.
  await service.describe({ ...snapshot, bundle: { model: { reading: { files: {} } } } }, server);
  assert.equal(await (await fetch(originalReports.embedded)).text(), text);
  delete files.embedded;
  assert.equal((await fetch(originalReports.embedded)).status, 404, 'removing a saved assignment revokes reading');
  const refreshed = await service.describe(snapshot, server);
  assert.deepEqual(Object.keys(refreshed.originalReports), ['original']);
  assert.equal(await (await fetch(refreshed.originalReports.original)).text(), text);
});
