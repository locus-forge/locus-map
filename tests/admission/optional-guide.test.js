import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectSavedSemanticScene, isGuideElement } from '../../src/adapter/index.js';
import { loadBundle, saveBundle, sanitizeScene } from '../../src/bundle/index.js';
import { imageExportData } from '../../src/bundle/scene.js';
import { sceneFor } from '../adapter/helpers.js';
import { admitDiagramRepairGeometry } from '../../src/adapter/editGeometry.js';

const withoutGuide = (model, scene) => ({ ...structuredClone(scene),
  elements: structuredClone(scene.elements.filter(element => !isGuideElement(model, element))),
});

test('2B admits, saves and exports both the complete native guide and the new guide-free scene', async () => {
  for (const family of ['semantic', 'component', 'sequence', 'decision']) {
    const model = JSON.parse(readFileSync(new URL(`../fixtures/layouts/${family}.json`, import.meta.url)));
    const withGuide = sceneFor(model), clean = withoutGuide(model, withGuide);
    assert.ok(withGuide.elements.some(element => isGuideElement(model, element)));
    const movedClean = structuredClone(clean);
    movedClean.elements.find(element => element.customData?.locusMap?.kind === 'edge'
      && element.customData.locusMap.role === 'label').x += 12;
    assert.equal(admitDiagramRepairGeometry(model, clean.elements, movedClean.elements), true,
      `${family}: optional guide absence must not block repair`);
    for (const scene of [withGuide, clean]) {
      assert.equal(inspectSavedSemanticScene(model, scene).valid, true, family);
      const loaded = await loadBundle(await saveBundle({ model, scene }));
      assert.equal(inspectSavedSemanticScene(model, loaded.scene).valid, true);
      const ids = value => value.elements.filter(element => isGuideElement(model, element)).map(element => element.id);
      assert.deepEqual(ids(loaded.scene), ids(scene));
      assert.deepEqual(ids({ elements: imageExportData(loaded.scene).elements }), ids(scene));
    }
    const changed = structuredClone(clean);
    changed.elements.find(element => element.customData?.locusMap?.role === 'name').text = 'Changed semantic name';
    assert.equal(inspectSavedSemanticScene(model, changed).valid, false, 'Guide omission must not relax canonical text');
  }
});

test('partial, deleted and corrupted 2B guides remain refused and an admitted guide cannot silently disappear', () => {
  const model = JSON.parse(readFileSync(new URL('../fixtures/layouts/semantic.json', import.meta.url)));
  const scene = sceneFor(model), guide = scene.elements.filter(element => isGuideElement(model, element));
  assert.ok(guide.length > 1);
  const partial = structuredClone(scene);
  partial.elements = partial.elements.filter(element => element.id !== guide[0].id);
  assert.ok(inspectSavedSemanticScene(model, partial).diagnostics.some(d => d.code === 'MISSING_GUIDE_ELEMENT'));
  const deleted = structuredClone(scene);
  deleted.elements.filter(element => isGuideElement(model, element)).forEach(element => { element.isDeleted = true; });
  assert.ok(inspectSavedSemanticScene(model, deleted).diagnostics.some(d => d.code === 'MISSING_GUIDE_ELEMENT'));
  const changed = structuredClone(scene);
  changed.elements.find(element => element.id.endsWith(':title') && isGuideElement(model, element)).text = 'Wrong title';
  assert.ok(inspectSavedSemanticScene(model, changed).diagnostics.some(d => d.code === 'GUIDE_TEXT_CHANGED'));
  assert.ok(inspectSavedSemanticScene(model, withoutGuide(model, scene), { baselineScene: scene })
    .diagnostics.some(d => d.code === 'MISSING_GUIDE_ELEMENT'));
});

test('E2 and pre-E2 retain their native guide requirement and saved layout', async () => {
  for (const version of ['e2', 'pre-e2']) {
    const { model, scene } = JSON.parse(readFileSync(new URL(`../fixtures/native-v4/${version}.json`, import.meta.url)));
    const before = structuredClone(scene);
    assert.equal(inspectSavedSemanticScene(model, scene).valid, true);
    assert.ok(inspectSavedSemanticScene(model, withoutGuide(model, scene)).diagnostics.some(d => d.code === 'MISSING_GUIDE_ELEMENT'));
    const loaded = await loadBundle(await saveBundle({ model, scene }));
    assert.deepEqual(loaded.scene.elements, sanitizeScene(scene).elements);
    assert.deepEqual(scene, before);
  }
});
