import assert from 'node:assert/strict';
import test from 'node:test';
import { canReadLinkedMarkdownBinding, hasRedundantCardFaceNote, primaryPreview, primaryMaterialId, itemSources } from '../../src/viewer/itemReading.js';

const target = { viewId: 'detail' };
const file = { kind: 'canvas', canvasId: 'child', sourcePath: 'child.mjs' };
const reading = {
  items: { map: ['drawing', 'guide'], text: ['guide', 'drawing'] },
  files: { drawing: file, guide: { kind: 'markdown' } },
};

test('links default to the reader, even when a canvas precedes the first Markdown', () => {
  assert.equal(primaryPreview(undefined, 'map', target), null);
  assert.equal(primaryPreview(reading, 'map', target), null);
  assert.equal(primaryMaterialId(reading, 'map', target), 'guide');
  assert.equal(primaryMaterialId(reading, 'map', null), 'drawing');
  assert.equal(primaryMaterialId(undefined, 'map', target), undefined);
  assert.deepEqual(primaryPreview(reading, 'map', null), { file });
  const linked = { ...reading, files: { ...reading.files, guide: { kind: 'original', sourcePath: 'docs/orders.md' } } };
  assert.equal(primaryMaterialId(linked, 'map', target), 'guide');
  assert.equal(primaryMaterialId(reading, 'constructor', target), undefined);
});

test('explicit preview preference respects file order and unavailable targets', () => {
  assert.deepEqual(primaryPreview(undefined, 'map', target, true), { target });
  assert.deepEqual(primaryPreview(reading, 'map', target, true), { file });
  assert.equal(primaryPreview(reading, 'text', target, true), null);
  assert.equal(primaryPreview(reading, 'other', { ...target, disabled: true }, true), null);
  assert.equal(primaryPreview(reading, 'constructor', null, true), null);
});

test('the reader and menu omit duplicate file paths but retain citations and verified evidence', () => {
  const item = { sources: ['child.mjs', 'child.mjs:4'], evidence: ['observed'] };
  assert.deepEqual(itemSources(reading, ['drawing'], item),
    { citedSources: ['child.mjs:4'], sourceCount: 2, attachedCitedCount: 1 });
});

test('hasRedundantCardFaceNote suppresses only duplicate card-profile responsibility above readable non-canvas docs', () => {
  const cardReading = {
    files: {
      md: { kind: 'markdown', name: 'materials/a.md', text: '# A', images: {} },
      rep: { kind: 'report', name: 'materials/r.html', content: ['R'] },
      canvas: { kind: 'canvas', canvasId: 'c1', format: 'locus-map', title: 'Child', name: 'child' },
      linked1: { kind: 'original', sourcePath: 'docs/one.md' },
      linked2: { kind: 'original', sourcePath: 'docs/two.md' },
      htmlOrig: { kind: 'original', sourcePath: 'docs/raw.html' },
    },
    items: {
      n: ['md'],
      r: ['rep'],
      mc: ['canvas', 'md'],
      cOnly: ['canvas'],
      l1: ['linked1'],
      l2: ['linked1', 'linked2'],
      h: ['htmlOrig'],
    },
  };
  const makeModel = (presentationProfile = 'editorial-v5') => ({ presentationProfile, reading: cardReading });
  const node = (id, overrides = {}) => ({
    id,
    body: 'Validates rows',
    technical: { responsibility: '  Validates rows  ' },
    ...overrides,
  });

  // Packaged markdown, report, and canvas+markdown suppress redundant fallback note.
  assert.equal(hasRedundantCardFaceNote({ model: makeModel(), focusKind: 'node', item: node('n') }), true);
  assert.equal(hasRedundantCardFaceNote({ model: makeModel(), focusKind: 'node', item: node('r') }), true);
  assert.equal(hasRedundantCardFaceNote({ model: makeModel(), focusKind: 'node', item: node('mc') }), true);

  // Canvas-only, path-only HTML, and non-matching items keep Note.
  assert.equal(hasRedundantCardFaceNote({ model: makeModel(), focusKind: 'node', item: node('cOnly') }), false);
  assert.equal(hasRedundantCardFaceNote({ model: makeModel(), focusKind: 'node', item: node('h') }), false);
  assert.equal(hasRedundantCardFaceNote({ model: makeModel(), focusKind: 'node', item: node('none') }), false);

  // Explicit distinct details, bodyFormat, edge focus, and non-diagram profile keep Note.
  assert.equal(hasRedundantCardFaceNote({ model: makeModel(), focusKind: 'node', item: node('n', { body: 'Extra note' }) }), false);
  assert.equal(hasRedundantCardFaceNote({ model: makeModel(), focusKind: 'node', item: node('n', { bodyFormat: 'commonmark-v1' }) }), false);
  assert.equal(hasRedundantCardFaceNote({ model: makeModel(), focusKind: 'edge', item: node('n') }), false);
  assert.equal(hasRedundantCardFaceNote({ model: makeModel('draw-scene-v1'), focusKind: 'node', item: node('n') }), false);

  // Linked markdown requires synchronous capability and excludes failed IDs.
  assert.equal(hasRedundantCardFaceNote({ model: makeModel(), focusKind: 'node', item: node('l1'), canReadLinkedMarkdown: false }), false);
  assert.equal(hasRedundantCardFaceNote({ model: makeModel(), focusKind: 'node', item: node('l1'), canReadLinkedMarkdown: true }), true);
  assert.equal(hasRedundantCardFaceNote({
    model: makeModel(),
    focusKind: 'node',
    item: node('l1'),
    canReadLinkedMarkdown: true,
    failedLinkedMarkdownIds: new Set(['linked1']),
  }), false);
  // Multi-linked-markdown stays suppressed if another linked markdown file has not failed.
  assert.equal(hasRedundantCardFaceNote({
    model: makeModel(),
    focusKind: 'node',
    item: node('l2'),
    canReadLinkedMarkdown: true,
    failedLinkedMarkdownIds: new Set(['linked1']),
  }), true);
  assert.equal(hasRedundantCardFaceNote({
    model: makeModel(),
    focusKind: 'node',
    item: node('l2'),
    canReadLinkedMarkdown: true,
    failedLinkedMarkdownIds: new Set(['linked1', 'linked2']),
  }), false);

  assert.equal(canReadLinkedMarkdownBinding(null), false);
  assert.equal(canReadLinkedMarkdownBinding({ linkedMarkdownAvailable: false, client: { readOriginalMarkdown() {} } }), false);
  assert.equal(canReadLinkedMarkdownBinding({ client: { readOriginalMarkdown() {} } }), true);
  assert.equal(canReadLinkedMarkdownBinding({ linkedMarkdownAvailable: true, client: { readOriginalMarkdown() {} } }), true);
});
