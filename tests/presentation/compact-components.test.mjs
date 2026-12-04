import test from 'node:test';
import assert from 'node:assert/strict';
import { compactFixture as read } from '../fixtures/profiles.mjs';
import { parseAndValidate, validateModel } from '../../src/contract/index.js';
import { parseAndValidateChain, validateChain } from '../../src/chain/validation.js';
import { projectedModel } from '../../src/chain/projection.js';
import { createSceneSkeleton } from '../../src/adapter/skeleton.js';
import { inspectSavedSemanticScene } from '../../src/adapter/semanticAdmission.js';
import { modelCardTemplate } from '../../src/adapter/cards/template.js';
import { nativeCardLayout } from '../../src/adapter/nativePresentation.js';
import { saveChainBundle, loadChainBundle } from '../../src/bundle/chain.js';
import { sceneFor } from '../adapter/helpers.js';
import { layoutEngines } from '../setup.mjs';
const model = parseAndValidate(read('model')), chain = parseAndValidateChain(read('chain'), model);
const projection = id => projectedModel(model, chain.views.find(view => view.id === id));
const role = (scene, kind) => scene.elements.filter(element => element.customData?.locusMap?.role === kind);

test('profile is explicit and closed across standalone model and chain projections', () => {
  assert.equal(projection('compact').presentationProfile, 'compact-b-structure-v1');
  assert.equal(projection('original').presentationProfile, 'c4-2b');
  for (const value of [undefined, 'compact-b-process-v1', 'unknown']) {
    const input = read('model'); if (value === undefined) delete input.presentationProfile; else input.presentationProfile = value;
    assert.equal(validateModel(input).valid, false);
    const c = read('chain'); if (value === undefined) delete c.views[0].presentationProfile; else c.views[0].presentationProfile = value;
    assert.equal(validateChain(c, model).valid, false);
  }
  const old = read('model'); old.schemaVersion = 1; delete old.presentationProfile;
  assert.equal(validateModel(old).valid, true);
  assert.equal(validateChain(read('chain'), old).valid, false);
  const oldChain = read('chain'); oldChain.schemaVersion = 2; oldChain.views.forEach(view => delete view.presentationProfile);
  assert.equal(validateChain(oldChain, model).valid, false);
  assert.equal(validateChain(oldChain, old).valid, true);
  assert(role(sceneFor(projectedModel(old, oldChain.views[0])), 'shape').every(e => e.customData.locusMapPresentation === 'c4-2b'));
});

test('homogeneous components omit repeated type, mixed roles retain it without brackets', () => {
  const compact = sceneFor(projection('compact')), original = sceneFor(projection('original')), mixed = sceneFor(projection('context'));
  assert.equal(role(compact, 'type').length, 0);
  assert.equal(role(original, 'type').length, 3);
  assert.equal(role(mixed, 'type').length, model.nodes.length);
  assert(role(mixed, 'type').every(e => !e.text.includes('[')));
  assert(role(mixed, 'external').length > 0);
  const area = scene => role(scene, 'shape').reduce((sum, e) => sum + e.width * e.height, 0);
  assert(area(compact) < area(original));
  assert.deepEqual(role(compact, 'responsibility').map(e => e.originalText).sort(), role(original, 'responsibility').map(e => e.originalText).sort());
});

test('long text grows; statuses, technology and mixed datastore stay visible', () => {
  const m = structuredClone(projection('compact')); m.nodes[0].status = 'proposed'; m.nodes[1].status = 'unknown';
  m.nodes[0].technical.responsibility = 'Проверяет каждый пункт и не теряет отрицание. '.repeat(5).trim();
  m.nodes[0].technical.technology = 'JavaScript';
  const scene = sceneFor(m);
  assert.equal(role(scene, 'claim').length, 2);
  assert.equal(role(scene, 'type')[0].originalText, 'JavaScript');
  assert(inspectSavedSemanticScene(m, scene).valid);
  const layout = nativeCardLayout(m.nodes[0], {}, undefined, { template: modelCardTemplate(m) });
  assert(layout.height > 200);
  assert.equal(layout.tiers[1].originalText, m.nodes[0].technical.responsibility);
  m.nodes[1].kind = 'database'; m.nodes[1].technical.type = 'Data Store';
  const mixed = sceneFor(m);
  assert.equal(role(mixed, 'type').length, 3);
  assert(role(mixed, 'type').some(e => e.originalText === 'Хранилище данных'));
  assert(inspectSavedSemanticScene(m, mixed).valid);
});

test('process aliases are rejected by the new structure profile, old profile is unchanged', () => {
  for (const kind of ['action', 'process', 'workflow', 'activity', 'decision', 'outcome']) {
    const m = structuredClone(projection('compact')); m.nodes[0].kind = kind;
    if (kind === 'decision') delete m.nodes[0].technical.type;
    if (kind === 'outcome') m.nodes[0].technical.type = 'Artifact';
    assert.throws(() => createSceneSkeleton(m, layoutEngines), error => error.diagnostics.some(d => d.code === 'STRUCTURE_ROLE_CONFLICT'));
    m.presentationProfile = 'c4-2b';
    assert.doesNotThrow(() => createSceneSkeleton(m, layoutEngines));
  }
});

test('saved admission detects missing text, changed text, swapped rows and profile drift', () => {
  const m = projection('compact');
  for (const mutate of [
    scene => scene.elements.splice(scene.elements.indexOf(role(scene, 'responsibility')[0]), 1),
    scene => { role(scene, 'responsibility')[0].text = 'Другой смысл'; },
    scene => { role(scene, 'shape').forEach(e => e.customData.locusMapPresentation = 'c4-2b'); },
    scene => { const a = role(scene, 'name')[0], b = role(scene, 'responsibility')[0]; [a.y, b.y] = [b.y, a.y]; },
  ]) {
    const scene = sceneFor(m); mutate(scene); assert.equal(inspectSavedSemanticScene(m, scene).valid, false);
  }
});

test('chain bundle round trip preserves profiles, full text and manually moved groups without regeneration', async () => {
  const scenes = Object.fromEntries(chain.views.map(view => [view.id, sceneFor(projectedModel(model, view))]));
  const movedId = role(scenes.compact, 'shape')[0].customData.locusMap.semanticId;
  for (const e of scenes.compact.elements.filter(e => e.customData?.locusMap?.semanticId === movedId)) { e.x += 63; e.y += 19; }
  const saved = await saveChainBundle({ model, chain, scenes });
  const loaded = await loadChainBundle(saved);
  assert.deepEqual(loaded.chain, chain);
  assert.deepEqual(loaded.model, model);
  assert.equal(role(loaded.scenes.compact, 'shape')[0].x, role(scenes.compact, 'shape')[0].x);
  for (const view of chain.views) assert(inspectSavedSemanticScene(projectedModel(loaded.model, view), loaded.scenes[view.id]).valid);
});

test('component nesting uses the same profile sizes and saved admission', () => {
  const m = structuredClone(projection('compact')); m.layout = { family: 'component' };
  m.edges = [{ ...m.edges[0], id: 'contains', from: m.nodes[0].id, to: m.nodes[1].id, kind: 'contains' }];
  const scene = sceneFor(m); assert(inspectSavedSemanticScene(m, scene).valid);
});

test('canonical model may contain an old process view outside the compact structural projection', () => {
  const m = read('model'), c = read('chain');
  const process = { ...structuredClone(m.nodes.find(n => n.id === 'module-a')), id: 'legacy-action', kind: 'action' };
  m.nodes.push(process);
  c.views.find(v => v.id === 'original').nodeIds.push(process.id);
  assert(validateModel(m).valid, 'canonical admission must not apply the root appearance to nodes outside that view');
  assert(validateChain(c, m).valid, 'the action belongs only to the old c4-2b projection');
  for (const view of c.views) {
    const projected = projectedModel(m, view);
    assert.doesNotThrow(() => createSceneSkeleton(projected, layoutEngines));
    assert(inspectSavedSemanticScene(projected, sceneFor(projected)).valid);
  }
  assert.throws(() => createSceneSkeleton(m, layoutEngines), error => error.diagnostics.some(d => d.code === 'STRUCTURE_ROLE_CONFLICT'));
  const wrong = structuredClone(c); wrong.views[0].nodeIds.push(process.id);
  assert.equal(validateChain(wrong, m).valid, false, 'the same action cannot enter the compact root projection');
});
