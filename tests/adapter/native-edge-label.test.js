import test from 'node:test';
import assert from 'node:assert/strict';
import { createSceneSkeleton, inspectSemanticDrift } from '../../src/adapter/index.js';
import { resolveEdgeAuthoredText, resolveEdgeDisplay } from '../../src/adapter/edgeCues.js';
import { normalizeConvertedElements } from '../../src/adapter/conversion.js';
import { loadBundle, saveBundle } from '../../src/bundle/index.js';
import { personFixture } from './person-fixture.js';
import { sceneFor } from './helpers.js';
import { layoutEngines } from '../setup.mjs';
import { matchesNativeText } from '../../src/adapter/nativePresentation.js';

function fixture() {
  const model = personFixture();
  model.edges[0].label = 'writes browser-built portable bundle';
  model.edges[0].condition = 'browser proof and comparison checks pass';
  return model;
}
const labelFor = (scene, id) => scene.elements.find(element => element.customData?.locusMap?.semanticId === id && element.customData.locusMap.role === 'label');
const geometry = scene => scene.elements.map(element => Object.fromEntries(['id', 'x', 'y', 'width', 'height', 'angle', 'points', 'containerId', 'boundElements', 'startBinding', 'endBinding'].filter(key => Object.hasOwn(element, key)).map(key => [key, element[key]])));

test('fresh nested edge label supplies native explicit breaks without changing model action or guard', () => {
  const model = fixture(), before = structuredClone(model), edge = model.edges[0];
  const arrow = createSceneSkeleton(model, layoutEngines).find(element => element.type === 'arrow' && element.customData?.locusMap?.semanticId === edge.id);
  const display = resolveEdgeDisplay(model, edge), authored = resolveEdgeAuthoredText(model, edge);
  assert.equal(display.split('\n').length, 4);
  assert.equal(arrow.label.originalText, display);
  assert.equal(matchesNativeText(arrow.label.text, authored), true, 'predicted native reflow keeps every word and guard');
  assert.equal(display.replaceAll('\n', ' '), authored);
  assert.match(authored, /\[browser proof and comparison checks pass\]$/);
  assert.deepEqual(model, before);
});

test('legacy unwrapped original remains admitted; save canonicalizes only the detached text channel', async () => {
  const model = fixture(), edge = model.edges[0], scene = sceneFor(model);
  labelFor(scene, edge.id).originalText = resolveEdgeAuthoredText(model, edge);
  const before = structuredClone(scene);
  assert.equal(inspectSemanticDrift(model, scene).valid, true);
  const reopened = await loadBundle(await saveBundle({ model, scene }));
  assert.equal(labelFor(reopened.scene, edge.id).originalText, resolveEdgeDisplay(model, edge));
  assert.deepEqual(geometry(reopened.scene), geometry(scene), 'geometry, bindings and routes unchanged');
  assert.deepEqual(scene, before, 'caller scene unchanged');
  assert.deepEqual(reopened.model, model);
  assert.equal(inspectSemanticDrift(model, reopened.scene).valid, true);
});

test('third text forms and edited guard remain rejected, never repaired without fresh source', async () => {
  const model = fixture(), edge = model.edges[0];
  for (const edit of [text => text.replace('\n', ' \n'), text => text.replace('pass]', 'skipped]')]) {
    const scene = sceneFor(model), label = labelFor(scene, edge.id);
    label.originalText = edit(resolveEdgeDisplay(model, edge));
    const normalized = { ...scene, elements: normalizeConvertedElements(scene.elements) };
    assert.equal(labelFor(normalized, edge.id).originalText, label.originalText);
    assert.equal(inspectSemanticDrift(model, normalized).valid, false);
    await assert.rejects(saveBundle({ model, scene: normalized }));
  }
});
