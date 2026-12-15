import assert from 'node:assert/strict';
import test from 'node:test';
import { primaryPreview, itemSources } from '../../src/viewer/itemReading.js';

const target = { viewId: 'detail' };
const file = { kind: 'canvas', canvasId: 'child', sourcePath: 'child.mjs' };
const reading = {
  items: { map: ['drawing', 'guide'], text: ['guide', 'drawing'] },
  files: { drawing: file, guide: { kind: 'markdown' } },
};

test('a first attachment wins over a link, a secondary attachment does not override text', () => {
  assert.deepEqual(primaryPreview(reading, 'map', target), { file });
  assert.equal(primaryPreview(reading, 'text', target), null);
});

test('only available diagram links can stand in for an absent primary material', () => {
  assert.deepEqual(primaryPreview(undefined, 'map', target), { target });
  assert.equal(primaryPreview(reading, 'other', { ...target, disabled: true }), null);
  assert.equal(primaryPreview(reading, 'constructor', null), null);
});

test('the reader and menu omit duplicate file paths but retain citations and verified evidence', () => {
  const item = { sources: ['child.mjs', 'child.mjs:4'], evidence: ['observed'] };
  assert.deepEqual(itemSources(reading, ['drawing'], item),
    { citedSources: ['child.mjs:4'], sourceCount: 2, attachedCitedCount: 1 });
});
