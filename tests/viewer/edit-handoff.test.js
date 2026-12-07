import assert from 'node:assert/strict';
import test from 'node:test';
import { createEditHandoff, snapshotEditScene } from '../../src/viewer/editHandoff.js';

const rectangle = (id, x, groupIds = ['nested', 'outer']) => ({ id, type: 'rectangle', x, y: 0, width: 25, height: 30, groupIds });
const image = (id, fileId, isDeleted = false) => ({ id, type: 'image', fileId, isDeleted });

test('the handoff detaches scene data and keeps only presentation settings and visible image files', () => {
  const input = {
    elements: [rectangle('first', 8), image('picture', 'asset'), image('deleted', 'old', true)],
    appState: { viewBackgroundColor: '#ffeeee', scrollX: 500, zoom: { value: 2 }, selectedElementIds: { first: true } },
    files: { asset: { id: 'asset', dataURL: 'data:image/png;base64,b2s=' }, old: { id: 'old' } },
  };
  const scene = snapshotEditScene(input);
  input.elements[0].x = 909;
  input.files.asset.dataURL = 'replaced';
  assert.equal(scene.elements[0].x, 8);
  assert.equal(scene.files.asset.dataURL, 'data:image/png;base64,b2s=');
  assert.deepEqual(scene.appState, { viewBackgroundColor: '#ffeeee' });
  assert.deepEqual(Object.keys(scene.files), ['asset']);
});

test('native grouping preserves element-level changes and only attributes unambiguous group membership', () => {
  const before = snapshotEditScene({ elements: [rectangle('moved', 0), rectangle('regrouped', 30), rectangle('removed', 60)] });
  const after = snapshotEditScene({ elements: [rectangle('moved', 20), rectangle('regrouped', 30, ['different']), rectangle('added', 90)] });
  const handoff = createEditHandoff({ target: { kind: 'sketch' }, before, after });
  assert.deepEqual(handoff.changes.map(({ action, id }) => [action, id]),
    [['change', 'moved'], ['change', 'regrouped'], ['add', 'added'], ['remove', 'removed']]);
  assert.deepEqual(handoff.groups, [{ id: 'outer', changedElementIds: ['moved', 'added', 'removed'] }]);
  assert.equal(handoff.changes[0].delta.x, 20);
});

test('a rejected semantic inspection is carried as handoff evidence', () => {
  const before = snapshotEditScene({ elements: [rectangle('original', 0)] });
  const after = snapshotEditScene({ elements: [] });
  const diagnostic = { code: 'NODE_MISSING', message: 'Original node was removed.' };
  const result = createEditHandoff({ target: { kind: 'semantic-view' }, before, after, inspectScene(_model, scene) {
    assert.equal(scene, after);
    return { valid: false, diagnostics: [diagnostic] };
  } });
  assert.deepEqual(result.diagnostics, [diagnostic]);
  assert.deepEqual(result.before, before);
  assert.deepEqual(result.after, after);
  assert.deepEqual(result.groups, []);
});
