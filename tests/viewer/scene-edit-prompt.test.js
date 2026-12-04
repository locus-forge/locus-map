import assert from 'node:assert/strict';
import test from 'node:test';
import { documentDraftElements } from '../../src/viewer/sceneState.js';
import { formatSceneEditPrompt, sceneEditChanges } from '../../src/viewer/sceneEditPrompt.js';

const mark = { version: 1, modelId: 'model', kind: 'node', semanticId: 'source', role: 'name' };
const title = { id: 'native-1', type: 'text', x: -1.5, y: 4, text: 'Before', originalText: 'Before',
  customData: { locusMap: mark, unrelated: 'not for the prompt' } };

test('moving, renaming and copying a mapped item keep the native identities and exact coordinates', () => {
  const changed = { ...title, x: 20, text: 'After', originalText: 'After' };
  const copy = { ...changed, id: 'copy', x: 64, y: 18 };
  const removed = { id: 'previous', type: 'rectangle', x: 0, y: 0 };
  const changes = sceneEditChanges([title, removed], [changed, copy, { ...removed, isDeleted: true }]);
  assert.deepEqual(changes.map(row => [row.action, row.id]), [['change', title.id], ['add', 'copy'], ['remove', 'previous']]);
  assert.deepEqual(changes[0].from, { x: -1.5, y: 4, text: 'Before', originalText: 'Before' });
  assert.deepEqual(changes[0].to, { x: 20, y: 4, text: 'After', originalText: 'After' });
  assert.deepEqual(changes[0].delta, { x: 21.5, y: 0 });
  assert.equal(changes[1].element.mapping.semanticId, 'source');
  assert.equal(changes[1].element.text, 'After');
  const target = { document: 'maps/team.locus-map.json', viewId: 'detail' };
  const prompt = formatSceneEditPrompt({ target, changes, diagnostics: [{ code: 'NODE_NAME_CHANGED', path: 'name', message: 'Changed.' }] });
  for (const term of [target.document, 'detail', 'NODE_NAME_CHANGED', 'Before', 'After', '21.5']) assert(prompt.includes(term));
  assert(!prompt.includes('not for the prompt'));
});

test('undo, deleted temporary objects and editor bookkeeping produce no handoff', () => {
  const scene = [title, { id: 'shape', type: 'rectangle' }];
  const same = scene.map(element => ({ ...element, version: 22, versionNonce: 37, updated: 100, index: 'aV' }));
  assert.deepEqual(sceneEditChanges(scene, [...same, { ...title, id: 'temporary', isDeleted: true }]), []);
  assert.equal(formatSceneEditPrompt({ target: {}, changes: [], diagnostics: [] }), '');
  assert.deepEqual(sceneEditChanges(scene, same.reverse()), [{ action: 'reorder', from: ['native-1', 'shape'], to: ['shape', 'native-1'] }]);
});

test('a native link change can be reported without copying either link target', () => {
  const previous = { ...title, link: 'https://example.test/?code=private-one' };
  const next = { ...title, link: 'https://example.test/?code=private-two' };
  const changes = sceneEditChanges([previous], [next, { ...next, id: 'dup' }]);
  const prompt = formatSceneEditPrompt({ target: {}, changes, diagnostics: [] });
  assert.match(prompt, /nativeLink/);
  assert.doesNotMatch(prompt, /private-one|private-two|example\.test/);
});

test('Undo discards only temporary tombstones from the draft sent to validation and export', () => {
  const deleted = { ...title, isDeleted: true }, copy = { ...deleted, id: 'temporary' };
  const elements = [deleted, copy];
  assert.deepEqual(documentDraftElements(elements, new Set([title.id])), [deleted]);
  assert.deepEqual(elements, [deleted, copy]);
  const liveCopy = { ...copy, isDeleted: false };
  assert.deepEqual(documentDraftElements([title, liveCopy], new Set([title.id])), [title, liveCopy]);
});
