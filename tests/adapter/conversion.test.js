import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizeConvertedElements } from '../../src/adapter/conversion.js';
import { createSceneSkeleton as createSceneSkeletonRaw, inspectSemanticDrift as inspectSemanticDriftRaw } from '../../src/adapter/index.js';
import { stableSeed } from '../../src/adapter/identity.js';
import { saveBundle, loadBundle } from '../../src/bundle/index.js';
import { personFixture } from './person-fixture.js';
import { sceneFor } from './helpers.js';
import { isGuideElement } from '../../src/adapter/presentation.js';
import { layoutEngines } from '../setup.mjs';

const createSceneSkeleton = input => createSceneSkeletonRaw(input, layoutEngines);
const inspectSemanticDrift = (model, scene) => inspectSemanticDriftRaw(model, scene, layoutEngines);

function unboundGuideReproduction() {
  const model = personFixture();
  const scene = sceneFor(model);
  // Official-runtime absence was limited to unbound title/scope/key metadata.
  const guide = scene.elements.filter(element => element.type === 'text' && isGuideElement(model, element)
    && [':title', ':scope', ':key'].some(suffix => element.id.endsWith(suffix)));
  guide.forEach(element => { element.customData = undefined; });
  return { model, scene, guide };
}

test('official unbound-guide undefined metadata is omitted before strict bundle persistence', async () => {
  const { model, scene, guide } = unboundGuideReproduction();
  assert.equal(guide.length, 3);
  const undefinedPaths = scene.elements.flatMap((element, index) => Object.hasOwn(element, 'customData') && element.customData === undefined ? [`$.elements.${index}.customData`] : []);
  assert.deepEqual(undefinedPaths, guide.map(element => `$.elements.${scene.elements.indexOf(element)}.customData`));
  await assert.rejects(saveBundle({ model, scene }), error => error.code === 'INVALID_JSON');
  const normalized = { ...scene, elements: normalizeConvertedElements(scene.elements) };
  assert.ok(normalized.elements.filter(element => guide.some(item => item.id === element.id)).every(element => !Object.hasOwn(element, 'customData')));
  const loaded = await loadBundle(await saveBundle({ model, scene: normalized }));
  assert.equal(inspectSemanticDrift(model, loaded.scene).valid, true);
  assert.ok(guide.every(element => Object.hasOwn(element, 'customData')), 'Do not mutate official input objects.');
});

test('conversion normalization preserves genuine mapping metadata and stable deterministic values', () => {
  const { scene } = unboundGuideReproduction(), before = structuredClone(scene.elements);
  const first = normalizeConvertedElements(scene.elements), second = normalizeConvertedElements(scene.elements);
  assert.deepEqual(first, second);
  assert.deepEqual(scene.elements, before);
  assert.notStrictEqual(first, scene.elements);
  for (let index = 0; index < scene.elements.length; index++) {
    const source = scene.elements[index], actual = first[index];
    assert.notStrictEqual(actual, source);
    if (source.customData !== undefined) assert.deepEqual(actual.customData, source.customData);
    assert.equal(actual.seed, stableSeed(source.id));
    assert.equal(actual.versionNonce, stableSeed(`${source.id}:version`));
    assert.equal(actual.version, 1); assert.equal(actual.updated, 1);
  }
});

test('only the verified optional metadata absence is normalized; invalid JSON still fails closed', async () => {
  for (const key of ['unrecognized', 'containerId']) {
    const { model, scene } = unboundGuideReproduction(); scene.elements[0][key] = undefined;
    const normalized = normalizeConvertedElements(scene.elements);
    assert.equal(Object.hasOwn(normalized[0], key), true, 'Unrelated undefined properties must not be silently dropped.');
    await assert.rejects(saveBundle({ model, scene: { ...scene, elements: normalized } }), error => error.code === 'INVALID_JSON');
  }
  const { model, scene } = unboundGuideReproduction(); scene.elements[0].customData = null;
  assert.equal(normalizeConvertedElements(scene.elements)[0].customData, null);
  await assert.rejects(saveBundle({ model, scene: { ...scene, elements: normalizeConvertedElements(scene.elements) } }), error => error.code === 'INVALID_JSON');
});

test('fresh conversion source readback restores exact original/display channels; arbitrary edits stay visible to drift', () => {
  const model = personFixture(), skeleton = createSceneSkeleton(model), scene = sceneFor(model);
  const converted = structuredClone(scene.elements);
  for (const element of converted.filter(item => item.type === 'text' && item.customData?.locusMap?.kind === 'node')) element.originalText = element.text;
  assert.equal(inspectSemanticDrift(model, converted).valid, false);
  const fresh = normalizeConvertedElements(converted, skeleton);
  assert.equal(inspectSemanticDrift(model, fresh).valid, true);
  for (const wanted of skeleton.filter(item => item.type === 'text' && item.originalText)) {
    const actual = fresh.find(item => item.id === wanted.id);
    assert.equal(actual.originalText, wanted.originalText); assert.equal(actual.text, wanted.text);
  }
  const edited = structuredClone(fresh);
  edited.find(item => item.id === 'lm:node:app:type').text = 'WRONG TYPE';
  edited.find(item => item.id === 'lm:node:app:responsibility').originalText = 'Changed responsibility';
  const arbitrary = normalizeConvertedElements(edited);
  assert.equal(arbitrary.find(item => item.id === 'lm:node:app:type').text, 'WRONG TYPE');
  assert.equal(arbitrary.find(item => item.id === 'lm:node:app:responsibility').originalText, 'Changed responsibility');
  assert.equal(inspectSemanticDrift(model, arbitrary).valid, false);
  assert.equal(inspectSemanticDrift(model, normalizeConvertedElements(converted)).valid, false, 'omitted source must not repair a loaded scene');
});
