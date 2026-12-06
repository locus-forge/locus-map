import test from 'node:test';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openLocalDocument } from '../../src/bundle/localDocument.mjs';
import assert from 'node:assert/strict';
import { gardenSource } from '../../examples/compact-tree/map.mjs';
import { compileDiagramSource } from '../../src/authoring/diagramSource.js';
import { validateChain } from '../../src/chain/index.js';
import { projectView } from '../../src/adapter/index.js';
import { loadChainBundle, saveChainBundle } from '../../src/bundle/index.js';
import { sceneFor } from '../adapter/helpers.js';

const { chain, model } = compileDiagramSource(gardenSource());
const table = {
  columns: [{ id: 'plant', label: 'Plant' }, { id: 'count', label: 'Count', align: 'right' }],
  filters: { allLabel: 'Both', options: [{ id: 'sown', label: 'Sown' }] },
  defaultMode: 'canvas',
  rows: [{ nodeId: 'flowers', cells: { plant: 'Aster' } },
    { nodeId: 'herbs', cells: { count: { text: '2', subtext: 'pots', tone: 'ok' } }, dividerBefore: true, filter: 'sown' }],
};
const withTable = value => ({ ...chain, views: [{ ...chain.views[0], readingTable: value }] });

test('save and reopen preserve the ordered subset, filters and sparse cells', async t => {
  const document = withTable(table);
  const id = document.rootViewId;
  const scene = sceneFor(projectView(model, document, id));
  const input = { model, chain: document, scenes: { [id]: scene }, assets: {} };
  const text = await saveChainBundle(input);
  const folder = await mkdtemp(join(tmpdir(), 'reading-table-'));
  const filePath = join(folder, 'garden.json');
  t.after(() => rm(folder, { recursive: true, force: true }));
  await writeFile(filePath, text);
  const owner = await openLocalDocument({ filePath });
  try {
    const { revision } = await owner.read();
    const changed = withTable({ ...table, rows: [...table.rows].reverse() });
    await assert.rejects(owner.save({ revision, text: await saveChainBundle({ ...input, chain: changed }) }), { code: 'DOCUMENT_SCOPE' });
    await owner.save({ revision, text });
  } finally { await owner.close(); }
  const reopenedFile = await openLocalDocument({ filePath, readOnly: true });
  t.after(() => reopenedFile.close());
  const reopened = await loadChainBundle(JSON.stringify((await reopenedFile.read()).bundle));
  assert.deepEqual(reopened.chain.views[0].readingTable, table);
  assert.deepEqual(reopened.chain.views[0].readingTree, chain.views[0].readingTree);
});

test('reading table rejects undeclared fields, invalid references, unsafe text and size violations', () => {
  for (const mutate of [
    t => { t.mode = 'table'; }, t => { t.defaultMode = 'list'; }, t => { t.columns = []; },
    t => t.columns.push(...Array(8).fill(t.columns[0])), t => { t.columns[1].id = 'plant'; },
    t => { t.columns[0].align = 'middle'; }, t => { t.columns[0].label = 'x'.repeat(121); },
    t => { t.columns[0].label = '\u200b'; }, t => { t.filters.options = []; }, t => t.filters.options.push(t.filters.options[0]),
    t => { t.filters.allLabel = 'x'.repeat(65); }, t => { t.rows[0].nodeId = 'other'; },
    t => t.rows.push(t.rows[0]), t => { delete t.filters; }, t => { t.rows[0].filter = 'missing'; },
    t => { t.rows[0].dividerBefore = 1; }, t => { t.rows = Array(501).fill(t.rows[0]); },
    t => { t.rows[0].cells = {}; }, t => { t.rows[0].cells.extra = 'x'; },
    t => { t.rows[0].cells.plant = 'x'.repeat(257); }, t => { t.rows[0].cells.plant = '<b>x</b>'; },
    t => { t.rows[1].cells.count.tone = 'positive'; }, t => { t.rows[1].cells.count.subtext = []; },
    t => { t.rows[1].cells.count.script = 'anything'; },
  ]) {
    const invalid = structuredClone(table);
    mutate(invalid);
    assert.ok(validateChain(withTable(invalid), model).diagnostics.some(d => d.code === 'INVALID_READING_TABLE'), String(mutate));
  }
});
