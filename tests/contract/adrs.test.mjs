import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import {
  ADR_COVERS_MAX_ITEMS,
  ADR_MAX_PER_NODE,
  ADR_STATUSES,
  validateNodeAdrs,
  validateNodeCoverage,
} from '../../src/contract/adrs.js';
import { parseAndValidate, validateModel } from '../../src/contract/index.js';
import { projectReadingMaterials } from '../../src/contract/readingMaterials.js';
import { projectedModel } from '../../src/chain/projection.js';

const loadComponentFixture = async () => JSON.parse(
  await readFile(new URL('../fixtures/contract/component.json', import.meta.url), 'utf8'),
);

test('adrs.js exports expected bounds and validates coverage and ADRs across all statuses', () => {
  assert.deepEqual(ADR_STATUSES, ['proposed', 'accepted', 'superseded', 'deprecated']);
  assert.equal(ADR_MAX_PER_NODE, 16);
  assert.equal(ADR_COVERS_MAX_ITEMS, 12);

  assert.deepEqual(validateNodeCoverage('Handles idempotent charge submission.', '/nodes/0/coverage'), []);
  assert.deepEqual(validateNodeCoverage(['Idempotency keys', 'Retry deduplication'], '/nodes/0/coverage'), []);

  assert.equal(validateNodeCoverage('', '/nodes/0/coverage')[0].code, 'OUT_OF_RANGE');
  assert.equal(validateNodeCoverage('a'.repeat(1025), '/nodes/0/coverage')[0].code, 'OUT_OF_RANGE');
  assert.equal(validateNodeCoverage('<b>bad</b>', '/nodes/0/coverage')[0].code, 'INVALID_TEXT');
  assert.equal(validateNodeCoverage('bad\u0007bell', '/nodes/0/coverage')[0].code, 'INVALID_TEXT');
  assert.equal(validateNodeCoverage([], '/nodes/0/coverage')[0].code, 'OUT_OF_RANGE');
  assert.equal(validateNodeCoverage(Array.from({ length: 13 }, (_, i) => `item ${i}`), '/nodes/0/coverage')[0].code, 'OUT_OF_RANGE');
  assert.equal(validateNodeCoverage(['a'.repeat(257)], '/nodes/0/coverage')[0].code, 'OUT_OF_RANGE');

  // Sparse arrays and arrays with balancing or extra properties are rejected.
  const sparse = [];
  sparse[1] = 'gap';
  assert.equal(validateNodeCoverage(sparse, '/nodes/0/coverage')[0].code, 'INVALID_TYPE');

  const balancedSparse = [];
  balancedSparse[1] = 'Scope';
  balancedSparse.extra = 'sneaky';
  assert.equal(validateNodeCoverage(balancedSparse, '/nodes/0/coverage')[0].code, 'INVALID_TYPE');

  const balancedSparseAdrs = [];
  balancedSparseAdrs[1] = { id: 'ADR-001', title: 'Decision', status: 'accepted' };
  balancedSparseAdrs.extra = 'sneaky';
  assert.equal(validateNodeAdrs(balancedSparseAdrs, '/nodes/0/adrs', { allowCompiledFileBinding: false })[0].code, 'INVALID_TYPE');

  const extendedCovers = ['Scope A'];
  extendedCovers.extra = 'sneaky';
  assert.equal(
    validateNodeAdrs([{ id: 'ADR-001', title: 'Decision', status: 'accepted', covers: extendedCovers }], '/nodes/0/adrs')[0].code,
    'INVALID_TYPE',
  );

  const validAdrs = ADR_STATUSES.map((status, i) => ({
    id: `ADR-00${i + 1}`,
    title: `Decision ${i + 1}`,
    status,
    ...(status === 'superseded' ? { supersededBy: 'ADR-002' } : {}),
    summary: `Summary for ${status} decision.`,
    covers: i % 2 === 0 ? 'Single scope' : ['Scope A', 'Scope B'],
    sourcePath: `docs/adr/ADR-00${i + 1}.md`,
  }));
  assert.deepEqual(validateNodeAdrs(validAdrs, '/nodes/0/adrs', { allowCompiledFileBinding: false }), []);

  // Raw author/R6 mode rejects forged fileId and fragment.
  const forged = validateNodeAdrs([
    { id: 'ADR-001', title: 'Forged', status: 'accepted', fileId: 'adr-1', fragment: 'decision' },
  ], '/nodes/0/adrs', { allowCompiledFileBinding: false });
  assert.deepEqual(forged.map(d => [d.code, d.path]), [
    ['UNKNOWN_FIELD', '/nodes/0/adrs/0/fileId'],
    ['UNKNOWN_FIELD', '/nodes/0/adrs/0/fragment'],
  ]);

  // Duplicate IDs, self-supersession, invalid status, unsafe path, reserved ID.
  const bad = validateNodeAdrs([
    { id: 'ADR-001', title: 'One', status: 'accepted', supersededBy: 'ADR-001' },
    { id: 'ADR-001', title: '<b>Two</b>', status: 'draft', sourcePath: '../escape.md' },
    { id: '__proto__', title: 'Bad ID', status: 'proposed' },
  ], '/nodes/0/adrs', { allowCompiledFileBinding: false });
  const byPath = Object.fromEntries(bad.map(d => [`${d.path}:${d.code}`, d]));
  assert.ok(byPath['/nodes/0/adrs/0/supersededBy:INVALID_VALUE']);
  assert.ok(byPath['/nodes/0/adrs/1/id:DUPLICATE_ID']);
  assert.ok(byPath['/nodes/0/adrs/1/title:INVALID_TEXT']);
  assert.ok(byPath['/nodes/0/adrs/1/status:INVALID_VALUE']);
  assert.ok(byPath['/nodes/0/adrs/1/sourcePath:UNSAFE_PATH']);
  assert.ok(byPath['/nodes/0/adrs/2/id:INVALID_ID']);
});

test('canonical model validates node coverage, ADRs, ADR-only reading.files, and view projection with ADR images', async () => {
  const model = await loadComponentFixture();
  const api = model.nodes.find(node => node.id === 'api');
  api.coverage = ['Request authentication', 'Idempotency key enforcement'];
  api.adrs = [
    {
      id: 'ADR-010',
      title: 'Use Postgres idempotency keys',
      status: 'accepted',
      summary: 'Persist retry tokens in the primary transactional store.',
      covers: 'POST /charges deduplication',
      sourcePath: 'docs/adr/ADR-010.md',
      fileId: 'adr-1',
      fragment: 'decision',
    },
    {
      id: 'ADR-004',
      title: 'Redis retry cache',
      status: 'superseded',
      supersededBy: 'ADR-010',
      sourcePath: 'docs/adr/ADR-004.md',
    },
  ];
  model.assets = {
    ...(model.assets ?? {}),
    'adr-img-1': { path: 'assets/adr-img-1.png', mimeType: 'image/png', alt: 'Sequence' },
  };
  model.reading = {
    items: {},
    files: {
      'adr-1': {
        kind: 'markdown',
        name: 'docs/adr/ADR-010.md',
        sourcePath: 'docs/adr/ADR-010.md',
        text: '# ADR-010\n\n## Decision\n\nStore keys in Postgres.\n\n![Sequence](seq.png)\n',
        images: { 'seq.png': 'adr-img-1' },
      },
    },
  };

  const parsed = parseAndValidate(model);
  assert.equal(parsed.nodes.find(n => n.id === 'api').adrs.length, 2);
  assert.deepEqual(parsed.reading.items, {});
  assert.ok(parsed.reading.files['adr-1']);

  // projectReadingMaterials and projectedModel keep ADR files + ADR images even when reading.items is empty.
  const projectedAssets = new Set();
  const projectedReading = projectReadingMaterials(parsed.reading, [parsed.nodes.find(n => n.id === 'api')], projectedAssets);
  assert.deepEqual(Object.keys(projectedReading.files), ['adr-1']);
  assert.deepEqual(projectedReading.items, {});
  assert.deepEqual([...projectedAssets], ['adr-img-1']);

  const viewWithApi = projectedModel(parsed, {
    id: 'v-api',
    title: 'API View',
    family: 'component',
    nodeIds: ['api'],
    edgeIds: [],
  });
  assert.deepEqual(Object.keys(viewWithApi.reading.files), ['adr-1']);
  assert.ok(Object.hasOwn(viewWithApi.assets, 'adr-img-1'));

  const otherNode = parsed.nodes.find(n => n.id !== 'api');
  const viewWithoutApi = projectedModel(parsed, {
    id: 'v-other',
    title: 'Other View',
    family: 'component',
    nodeIds: [otherNode.id],
    edgeIds: [],
  });
  assert.equal(viewWithoutApi.reading, undefined);
  assert.deepEqual(Object.keys(viewWithoutApi.assets), []);
});

test('canonical model rejects missing or non-Markdown ADR fileId and invalid fragment', async () => {
  const base = await loadComponentFixture();
  const api = base.nodes.find(node => node.id === 'api');

  const missingFile = structuredClone(base);
  missingFile.nodes.find(n => n.id === 'api').adrs = [
    { id: 'ADR-001', title: 'Missing file', status: 'accepted', fileId: 'adr-missing' },
  ];
  const missingResult = validateModel(missingFile);
  assert.equal(missingResult.valid, false);
  assert.ok(missingResult.diagnostics.some(d => d.code === 'INVALID_READING_MATERIAL' && d.path.endsWith('/adrs/0/fileId')));

  const nonMarkdown = structuredClone(base);
  nonMarkdown.nodes.find(n => n.id === 'api').adrs = [
    { id: 'ADR-001', title: 'HTML file', status: 'accepted', fileId: 'rep-1' },
  ];
  nonMarkdown.reading = {
    items: { [api.id]: ['rep-1'] },
    files: {
      'rep-1': { kind: 'report', name: 'report.html', content: [{ tag: 'p', children: ['Hi'] }] },
    },
  };
  const nonMdResult = validateModel(nonMarkdown);
  assert.equal(nonMdResult.valid, false);
  assert.ok(nonMdResult.diagnostics.some(d => d.code === 'INVALID_READING_MATERIAL' && d.path.endsWith('/adrs/0/fileId')));

  const orphanFragment = structuredClone(base);
  orphanFragment.nodes.find(n => n.id === 'api').adrs = [
    { id: 'ADR-001', title: 'Orphan fragment', status: 'proposed', fragment: 'decision' },
  ];
  const fragResult = validateModel(orphanFragment);
  assert.equal(fragResult.valid, false);
  assert.ok(fragResult.diagnostics.some(d => d.code === 'INVALID_VALUE' && d.path.endsWith('/adrs/0/fragment')));
});
