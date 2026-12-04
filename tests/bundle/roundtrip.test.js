import test from 'node:test';
import { inspectSemanticDrift, resolveSemanticSelection } from '../../src/adapter/index.js';
import { personFixture } from '../adapter/person-fixture.js';
import { sceneFor } from '../adapter/helpers.js';
import assert from 'node:assert/strict';
import { createBundle, saveBundle, loadBundle, sanitizeScene } from '../../src/bundle/index.js';
import { exportSceneBlob } from '../../src/bundle/browser.js';
import { imageExportData } from '../../src/bundle/scene.js'; // internal sanitizer unit coverage, never a public export route
import { parseAndValidate } from '../../src/contract/index.js';
import { inputFor, errorCode } from './helpers.js';
import { admitCueModel, inspectCueLayout } from '../../src/adapter/index.js';
import { renewedModel, cueSceneFor } from '../adapter/fixtures/edge-cues/helpers.js';
import { jsonHash, canonicalJson } from '../../src/bundle/safety.js';

async function assertSaveOpenExportReject(input, mutate) {
  assert.equal(inspectSemanticDrift(input.model, input.scene).valid, true);
  const original = await createBundle(input);
  const scene = structuredClone(input.scene);
  mutate(scene);
  assert.equal(inspectSemanticDrift(input.model, scene).valid, false,
    'The standard view check and portable admission must reject the same drift.');
  await assert.rejects(saveBundle({ ...input, scene }), errorCode('SEMANTIC_DRIFT'));
  const forged = structuredClone(original);
  forged.scene = sanitizeScene(scene);
  forged.manifest.scene.sha256 = await jsonHash(forged.scene);
  await assert.rejects(loadBundle(JSON.stringify(forged)), errorCode('SEMANTIC_DRIFT'));
  await assert.rejects(exportSceneBlob({ ...input, scene }), errorCode('SEMANTIC_DRIFT'));
}

test('cue bundles preserve exact scene edits and full canonical conditions through admitted reopen', async () => {
  const model = await admitCueModel(await renewedModel()), scene = cueSceneFor(model);
  const cue = scene.elements.find(element => element.containerId?.startsWith('lm:edge:'));
  cue.x = -1000; cue.y = -2000; // Native bound text uses derived geometry, not these stored coordinates.
  const serialized = await saveBundle({ model, scene });
  const loaded = await loadBundle(serialized);
  assert.equal(await saveBundle(loaded), serialized);
  assert.deepEqual(loaded.model.edges, model.edges);
  assert.deepEqual(loaded.scene.elements, scene.elements.map(element => sanitizeScene({ ...scene, elements: [element] }).elements[0]));
  assert.equal(inspectCueLayout(loaded.model, loaded.scene).valid, true);
});

test('cue save and rehashed load reject stale/hidden/detached/foreign presentation and retained approval hashes', async () => {
  const model = await admitCueModel(await renewedModel()), scene = cueSceneFor(model), original = await createBundle({ model, scene });
  const label = value => value.elements.find(element => element.containerId?.startsWith('lm:edge:'));
  for (const mutate of [value => label(value).opacity = 0, value => label(value).containerId = null,
    value => label(value).text = 'stale', value => label(value).strokeColor = 'transparent',
    value => label(value).text = [...label(value).text].join(' '),
    value => label(value).text = label(value).text.replace('valid', 'va lid'),
    value => label(value).text = label(value).text.replace('valid input', 'validinput'),
    value => label(value).text = label(value).text.replace('valid input', 'valid  input'),
    value => { const arrow = value.elements.find(element => element.customData?.locusMap?.kind === 'edge' && element.type === 'arrow'); value.elements.push({ ...structuredClone(arrow), id: 'foreign' }); }]) {
    const changed = structuredClone(scene); mutate(changed);
    await assert.rejects(saveBundle({ model, scene: changed }), errorCode('SEMANTIC_DRIFT'));
    const forged = structuredClone(original); forged.scene = sanitizeScene(changed); forged.manifest.scene.sha256 = await jsonHash(forged.scene);
    await assert.rejects(loadBundle(JSON.stringify(forged)), errorCode('SEMANTIC_DRIFT'));
  }
  const forged = structuredClone(original); forged.model.layout.edgeCues.reviewId = 'unreviewed'; forged.manifest.model.sha256 = await jsonHash(forged.model);
  await assert.rejects(loadBundle(JSON.stringify(forged)), error => error.code === 'CUE_APPROVAL_HASH_MISMATCH');
  await assert.rejects(createBundle({ model: forged.model, scene }), error => error.code === 'CUE_APPROVAL_HASH_MISMATCH');
  const stripped = structuredClone(model); delete stripped.layout.edgeCues;
  await assert.rejects(saveBundle({ model: stripped, scene }), errorCode('SEMANTIC_DRIFT'));
});

test('cue native line rewrapping survives exact save and reopen', async () => {
  const model = await admitCueModel(await renewedModel()), scene = cueSceneFor(model);
  scene.elements.find(element => element.containerId?.startsWith('lm:edge:')).text = 'cal\nls [valid\ninput + reviewed source]';
  const serialized = await saveBundle({ model, scene }), loaded = await loadBundle(serialized);
  assert.equal(await saveBundle(loaded), serialized);
  assert.equal(inspectCueLayout(loaded.model, loaded.scene).valid, true);
});

for (const family of ['semantic', 'component', 'sequence', 'decision']) {
  test(`${family}: deterministic complete portable roundtrip (Node scene test double)`, async () => {
    const input = await inputFor(family);
    const json = await saveBundle(input);
    assert.equal(await saveBundle(input), json);
    const loaded = await loadBundle(json);
    assert.deepEqual(loaded.model, parseAndValidate(input.model));
    assert.deepEqual(loaded.scene, sanitizeScene(input.scene));
    assert.equal(loaded.assets.size, Object.keys(input.assets).length);
    for (const [key, asset] of loaded.assets) assert.deepEqual(asset.bytes, input.assets[key]);
    assert.equal(await saveBundle(loaded), json);
    assert(Object.isFrozen(loaded.model));
    assert(Object.isFrozen(loaded.bundle.manifest));
    assert(Object.isFrozen(loaded.scene.elements));
    assert.deepEqual((await loadBundle(new TextEncoder().encode(json))).model, loaded.model);
    assert.deepEqual((await loadBundle(new Blob([json]))).model, loaded.model);
  });
}

test('layout and style edits roundtrip without changing canonical semantics', async () => {
  const input = await inputFor('semantic');
  const originalModel = structuredClone(input.model);
  for (const element of input.scene.elements) {
    element.x += 130;
    element.y += 75;
    element.strokeColor = '#123456';
    element.opacity = 70;
  }
  input.scene.elements.push({ id: 'annotation', type: 'text', text: 'Review note', originalText: 'Review note',
    x: 40, y: 50, width: 80, height: 30, angle: 0, containerId: null });
  const loaded = await loadBundle(await saveBundle(input));
  assert.deepEqual(loaded.model, parseAndValidate(originalModel));
  assert.equal(loaded.scene.elements[0].strokeColor, '#123456');
  assert.equal(loaded.scene.elements.at(-1).text, 'Review note');
});

test('persistence strips all transient UI and arbitrary appState/custom metadata', async () => {
  const input = await inputFor();
  Object.assign(input.scene.appState, {
    selectedElementIds: { private: true }, highlightedElementIds: ['private'], popup: { secret: true },
    collaborators: new Map([['private', { username: 'Secret' }]]), openDialog: 'secret',
    theme: 'javascript:alert(1)', libraryReturnUrl: 'https://attacker.example', exportEmbedScene: true,
    gridSize: 20, gridModeEnabled: true,
  });
  input.scene.elements.find(element => element.customData?.locusMap).customData.privateEvidence = 'DO NOT EXPORT';
  const bundle = await createBundle(input);
  assert.deepEqual(bundle.scene.appState, { gridSize: 20, gridModeEnabled: true, viewBackgroundColor: '#ffffff',
    exportBackground: true, exportWithDarkMode: false, exportEmbedScene: false });
  assert.deepEqual(Object.keys(bundle.scene.elements.find(element => element.customData?.locusMap).customData), ['locusMap', 'locusMapPresentation']);
  assert(!JSON.stringify(bundle).includes('DO NOT EXPORT'));
  assert.equal(input.scene.appState.exportEmbedScene, true, 'caller state is not mutated');
});

test('basic image export removes semantic metadata and scene embedding; opt-in is explicit', async () => {
  const { scene } = await createBundle(await inputFor());
  const basic = imageExportData(scene);
  assert.equal(basic.appState.exportEmbedScene, false);
  assert(basic.elements.every(element => element.link === null && !element.customData));
  assert(!JSON.stringify(basic).includes('api-source'));
  const embedded = imageExportData(scene, { embedScene: true });
  assert.equal(embedded.appState.exportEmbedScene, true);
  assert(embedded.elements.some(element => element.customData?.locusMap));
  assert.throws(() => imageExportData(scene, { embedScene: 'true' }), errorCode('INVALID_EXPORT'));
});

test('model and asset bytes are detached from caller data', async () => {
  const input = await inputFor();
  const bundle = await createBundle(input);
  const oldTitle = bundle.model.title;
  input.model.title = 'Changed after creation';
  input.assets['request-flow'].fill(0);
  assert.equal(bundle.model.title, oldTitle);
  assert.equal((await loadBundle(JSON.stringify(bundle))).assets.size, 1);
});

test('bundle v1 preserves native Person geometry/group/identity through reopen/resave and a whole-group move', async () => {
  const model = personFixture(), scene = sceneFor(model);
  const serialized = await saveBundle({ model, scene }), reopened = await loadBundle(serialized);
  assert.deepEqual(reopened.scene, sanitizeScene(scene));
  assert.equal(await saveBundle(reopened), serialized);
  const edited = structuredClone(reopened.scene);
  for (const part of edited.elements.filter(element => element.customData?.locusMap?.semanticId === 'operator')) { part.x += 32; part.y += 18; }
  assert.equal(inspectSemanticDrift(model, edited).valid, true);
  const moved = await loadBundle(await saveBundle({ model, scene: edited }));
  assert.equal(await saveBundle(moved), await saveBundle({ model, scene: edited }));
  for (const part of moved.scene.elements.filter(element => element.customData?.locusMap?.semanticId === 'operator')) {
    assert.deepEqual(resolveSemanticSelection(model, moved.scene, [part.id]).nodeIds, ['operator']);
    assert.deepEqual(part.customData, edited.elements.find(element => element.id === part.id).customData);
  }
});

test('Person deletion, foreign grouping, reassignment and glyph topology drift refuse coherent save/selection', async () => {
  const model = personFixture();
  for (const mutate of [part => { part.isDeleted = true; }, part => { part.groupIds.push('foreign-group'); },
    part => { part.groupIds = ['lm:node-group:app']; }, part => { part.customData.locusMap.semanticId = 'app'; },
    part => { part.customData.locusMap.role = 'shape'; }, part => { part.points[1][0] += 3; },
    part => { part.startBinding = { elementId: 'lm:node:app:shape', focus: 0, gap: 1 }; }]) {
    const scene = sceneFor(model), shoulder = scene.elements.find(element => element.customData?.locusMap?.semanticId === 'operator' && element.customData.locusMap.role === 'icon-detail');
    mutate(shoulder);
    assert.equal(inspectSemanticDrift(model, scene).valid, false);
    assert.deepEqual(resolveSemanticSelection(model, scene, [shoulder.id]).nodeIds, []);
    await assert.rejects(saveBundle({ model, scene }), error => error.code === 'SEMANTIC_DRIFT');
  }
});

test('v4 preserves all native source/display/group channels in save-load-resave without UI/profile fields', async () => {
  const model = personFixture(), scene = sceneFor(model), before = structuredClone(model);
  Object.assign(scene.appState, { theme: 'dark', selectedElementIds: { 'lm:node:app:shape': true }, cardProfile: 'reference' });
  const json = await saveBundle({ model, scene }), reopened = await loadBundle(json);
  assert.deepEqual(reopened.model, before);
  assert.equal(await saveBundle(reopened), json);
  for (const key of ['theme', 'selectedElementIds', 'selectedGroupIds', 'cardProfile']) assert.equal(Object.hasOwn(reopened.scene.appState, key), false);
  for (const original of scene.elements.filter(item => item.customData?.locusMap?.kind === 'node')) {
    const actual = reopened.scene.elements.find(item => item.id === original.id);
    assert.deepEqual(actual.groupIds, original.groupIds); assert.deepEqual(actual.customData, original.customData);
    if (original.type === 'text') { assert.equal(actual.text, original.text); assert.equal(actual.originalText, original.originalText); }
    assert.deepEqual(resolveSemanticSelection(model, reopened.scene, [actual.id]).nodeIds, [original.customData.locusMap.semanticId]);
  }
  assert.deepEqual(model, before);
});

test('portable model parity ignores JSON object-key order but detects changed canonical values', async () => {
  const model = personFixture(), canonical = parseAndValidate(model), reopened = await loadBundle(await saveBundle({ model, scene: sceneFor(model) }));
  assert.notEqual(JSON.stringify(reopened.model), JSON.stringify(model), 'fixture exercises canonical key-order normalization');
  assert.equal(canonicalJson(parseAndValidate(reopened.model)), canonicalJson(canonical));
  const changed = structuredClone(reopened.model); changed.nodes[0].label += ' changed';
  assert.notEqual(canonicalJson(parseAndValidate(changed)), canonicalJson(canonical));
  const endpoint = structuredClone(reopened.model); endpoint.edges[0].to = endpoint.nodes[2].id;
  assert.notEqual(canonicalJson(parseAndValidate(endpoint)), canonicalJson(canonical));
});

test('component primitive IDs remain canonical across save, open, view and export admission', async () => {
  await assertSaveOpenExportReject(await inputFor('component'), scene => {
    const primitive = scene.elements.find(element => element.customData?.locusMap?.kind === 'node'
      && element.customData.locusMap.role === 'icon-body');
    assert.ok(primitive);
    primitive.id += ':renamed';
  });
});

test('legend authored whitespace remains exact across save, open, view and export admission', async () => {
  await assertSaveOpenExportReject(await inputFor('component'), scene => {
    const legend = scene.elements.find(element => !element.customData?.locusMap && element.type === 'text');
    assert.ok(legend);
    legend.originalText = ` ${legend.originalText}`;
  });
});

test('legend angle remains required across save, open, view and export admission', async () => {
  await assertSaveOpenExportReject(await inputFor('component'), scene => {
    const legend = scene.elements.find(element => !element.customData?.locusMap);
    assert.ok(legend);
    delete legend.angle;
  });
});


test('relationship body survives ordinary and chain bundles without entering the scene', async () => {
  const { relationshipBody } = await import('../fixtures/relationship-body.mjs');
  const { documentInput } = await import('../fixtures/document.mjs');
  const { saveChainBundle, loadChainBundle } = await import('../../src/bundle/chain.js');
  const input = await inputFor('semantic');
  const originalScene = structuredClone(input.scene);
  input.model.edges[0].body = relationshipBody;
  const loaded = await loadBundle(await saveBundle(input));
  assert.equal(loaded.model.edges[0].body, relationshipBody);
  assert.deepEqual(loaded.scene, sanitizeScene(originalScene));
  const chain = documentInput(); chain.model.edges[0].body = relationshipBody;
  const reopened = await loadChainBundle(await saveChainBundle(chain));
  assert.equal(reopened.model.edges[0].body, relationshipBody);
  const cue = await renewedModel(); cue.edges[0].body = relationshipBody;
  await assert.rejects(admitCueModel(cue), { code: 'CUE_APPROVAL_HASH_MISMATCH' });
  const renewed = await admitCueModel(await renewedModel(cue));
  assert.equal((await loadBundle(await saveBundle({ model: renewed, scene: cueSceneFor(renewed) }))).model.edges[0].body, relationshipBody);
});
