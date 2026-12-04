import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { saveBundle, loadBundle, sanitizeScene } from '../../src/bundle/index.js';
import { sceneFor } from '../adapter/helpers.js';

const model = () => {
  return JSON.parse(readFileSync(new URL('../fixtures/layouts/semantic.json', import.meta.url)));
};
test('portable bundle preserves explicit native tier roles and grouping', async () => {
  const input = model(), scene = sceneFor(input);
  const loaded = await loadBundle(await saveBundle({ model: input, scene }));
  for (const element of scene.elements.filter(element => ['name', 'type', 'responsibility', 'claim'].includes(element.customData?.locusMap.role))) {
    const reopened = loaded.scene.elements.find(other => other.id === element.id);
    assert.deepEqual(reopened.customData, element.customData);
    assert.deepEqual(reopened.groupIds, element.groupIds);
    assert.equal(reopened.originalText, element.originalText);
    assert.equal(reopened.containerId, null);
  }
});
test('unknown and forged roles reach the shared semantic admission and fail closed', async () => {
  const input = model(), scene = sceneFor(input);
  scene.elements.find(element => element.customData).customData.locusMap.role = 'unrecognized-tier';
  assert.equal(sanitizeScene(scene).elements.find(element => element.customData)
    .customData.locusMap.role, 'unrecognized-tier');
  await assert.rejects(saveBundle({ model: input, scene }), error => error.code === 'SEMANTIC_DRIFT'
    && error.diagnostics?.some(item => item.code === 'UNKNOWN_MAPPING'));
  const forged = sceneFor(input); forged.elements.find(element => element.customData?.locusMap.role === 'shape').customData.locusMap.role = 'name';
  await assert.rejects(saveBundle({ model: input, scene: forged }), error => error.code === 'SEMANTIC_DRIFT');
});
