import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAndValidate, validateModel } from '../../src/contract/index.js';
import { admitCueModel, cueApprovalHash, resolveEdgeDisplay } from '../../src/adapter/edgeCues.js';
import { createSceneSkeleton as createSceneSkeletonRaw, inspectSemanticDrift as inspectSemanticDriftRaw, resolveSemanticSelection as resolveSemanticSelectionRaw, inspectCueLayout, semanticElementId } from '../../src/adapter/index.js';
import { layoutModel } from '../../src/adapter/layout.js';
import { createBundle, loadBundle, sanitizeScene, saveBundle } from '../../src/bundle/index.js';
import { jsonHash } from '../../src/bundle/safety.js';
import { baseModel, cueSceneFor, renewedModel } from '../adapter/fixtures/edge-cues/helpers.js';
import { layoutEngines } from '../setup.mjs';

const createSceneSkeleton = input => createSceneSkeletonRaw(input, layoutEngines);
const inspectSemanticDrift = (model, scene) => inspectSemanticDriftRaw(model, scene, layoutEngines);
const resolveSemanticSelection = (model, scene, ids) => resolveSemanticSelectionRaw(model, scene, ids, layoutEngines);
const cueLabel = scene => scene.elements.find(element => element.id === semanticElementId('edge', 'call', 'label'));
const cueTextChanged = result => result.diagnostics.some(diagnostic => diagnostic.code === 'CUE_TEXT_CHANGED');
const semanticDriftWithChangedCue = error => error?.code === 'SEMANTIC_DRIFT' && cueTextChanged(error);

test('compact synthetic catalog retains the exact full condition and reviewed cue', async () => {
  const raw = await renewedModel();
  const model = await admitCueModel(raw);
  const entry = model.layout.edgeCues.entries.call;
  assert.equal(Object.keys(model.layout.edgeCues.entries).length, 1);
  assert.equal(entry.cue, 'valid input + reviewed source');
  assert.equal(entry.condition, model.edges[0].condition);
  assert.deepEqual(entry.relation, {
    from: 'source', to: 'target', label: 'calls', kind: 'call', status: 'current',
  });
  const changed = structuredClone(raw);
  changed.layout.edgeCues.entries.call.cue = 'first fragment only';
  await assert.rejects(admitCueModel(changed), error => error.code === 'CUE_APPROVAL_HASH_MISMATCH');
});

test('reviewed catalog is structural only; async admission returns one frozen exact object', async () => {
  const raw = await renewedModel();
  assert.equal(validateModel(raw).valid, true);
  const model = await admitCueModel(raw);
  assert.notEqual(model, raw); assert(Object.isFrozen(model.layout.edgeCues.entries.call));
  assert.equal(await cueApprovalHash(model), raw.layout.edgeCues.sourcePacketHash);
  assert.equal(await admitCueModel(model), model);
  assert.equal(resolveEdgeDisplay(model, model.edges[0]).replace(/\s+/gu, ' '), 'calls [valid input + reviewed source]');
  assert(createSceneSkeleton(model).some(element => element.label?.text.includes('reviewed source')));
  assert(!createSceneSkeleton(model).some(element => element.label?.text.includes('The input must')));
});

test('every raw synchronous model-bearing cue path refuses raw, parsed, cloned, and serialized models', async () => {
  const raw = await renewedModel(), admitted = await admitCueModel(raw);
  const paths = [model => createSceneSkeleton(model), model => layoutModel(model), model => inspectSemanticDrift(model, []),
    model => resolveSemanticSelection(model, [], []), model => inspectCueLayout(model, []), model => resolveEdgeDisplay(model, model.edges[0])];
  for (const model of [raw, parseAndValidate(raw), structuredClone(admitted), parseAndValidate(JSON.stringify(admitted))]) {
    for (const call of paths) assert.throws(() => call(model), error => error.code === 'CUE_ADMISSION_REQUIRED');
  }
  for (const call of [model => createSceneSkeleton(model), model => inspectSemanticDrift(model, []), model => resolveSemanticSelection(model, [], [])]) assert.throws(() => call(JSON.stringify(admitted)), error => error.code === 'CUE_ADMISSION_REQUIRED');
});

test('new admission routing does not invoke hostile model or layout getters', async () => {
  let calls = 0;
  const getter = { ...baseModel() }; Object.defineProperty(getter, 'layout', { enumerable: true, get() { calls++; return {}; } });
  assert.throws(() => createSceneSkeleton(getter));
  await assert.rejects(admitCueModel(getter));
  const catalogGetter = baseModel(); Object.defineProperty(catalogGetter.layout, 'edgeCues', { enumerable: true, get() { calls++; return {}; } });
  assert.throws(() => createSceneSkeleton(catalogGetter));
  await assert.rejects(admitCueModel(catalogGetter));
  assert.equal(calls, 0);
});

test('structural pins reject catalog, identity, condition, relation, evidence, source and freshness drift', async () => {
  const raw = await renewedModel();
  const mutations = [
    model => delete model.layout.edgeCues.entries.call,
    model => model.layout.edgeCues.entries.extra = model.layout.edgeCues.entries.call,
    model => model.layout.edgeCues.modelId = 'other',
    model => model.layout.edgeCues.version = 2,
    model => model.layout.edgeCues.mode = 'guessed',
    model => model.layout.family = 'component',
    model => model.nodes[0].technical.presentation = 'retired-presentation',
    model => model.layout.edgeCues.entries.call.cue = 'x'.repeat(97),
    model => model.layout.edgeCues.entries.call.cue = 'line\nbreak',
    model => model.layout.edgeCues.entries.call.condition += ' stale',
    model => model.layout.edgeCues.entries.call.relation.to = 'source',
    model => model.layout.edgeCues.entries.call.relation.status = 'unknown',
    model => model.layout.edgeCues.entries.call.relation.order = 1,
    model => model.layout.edgeCues.entries.call.evidenceIds = [],
    model => delete model.layout.edgeCues.entries.call.evidencePins['source-code'],
    model => model.layout.edgeCues.entries.call.evidencePins['source-code'].source.path = 'other.txt',
    model => model.layout.edgeCues.entries.call.evidencePins['source-code'].freshness.status = 'changed',
    model => { model.edges[0].condition = undefined; delete model.edges[0].condition; },
  ];
  for (const mutate of mutations) { const model = structuredClone(raw); mutate(model); assert.equal(validateModel(model).valid, false); }
  const duplicate = JSON.stringify(raw).replace('"cue":"valid input + reviewed source"', '"cue":"valid input + reviewed source","cue":"other"');
  assert.throws(() => parseAndValidate(duplicate), error => error.diagnostics.some(item => item.code === 'DUPLICATE_KEY'));
});

test('missing evidence is allowed only as an exact reviewed unknown gap', async () => {
  const raw = baseModel(); raw.edges[0].status = 'unknown'; raw.evidence['source-code'] = { state: 'missing', reason: 'Linking receipt absent.', note: 'Transfer remains unproved.' };
  const reviewed = await renewedModel(raw);
  assert.equal(validateModel(reviewed).valid, true); await admitCueModel(reviewed);
  for (const mutate of [model => delete model.layout.edgeCues.entries.call.approvalClass,
    model => model.edges[0].status = 'current', model => delete model.evidence['source-code'],
    model => model.layout.edgeCues.entries.call.evidencePins['source-code'].reason = 'verified',
    model => model.layout.edgeCues.entries.call.evidencePins['source-code'].note = 'different']) {
    const model = structuredClone(reviewed); mutate(model); assert.equal(validateModel(model).valid, false);
  }
  const unavailable = baseModel(); unavailable.evidence['source-code'].freshness = { status: 'unavailable', reason: 'Could not read source.' };
  assert.equal(validateModel(await renewedModel(unavailable)).valid, false);
});

test('non-circular hash includes semantic and review bytes but permits geometry changes', async () => {
  const raw = await renewedModel();
  for (const mutate of [model => model.id = model.layout.edgeCues.modelId = 'renewed-id',
    model => model.layout.edgeCues.reviewId = 'renewed-review', model => model.layout.edgeCues.entries.call.cue = 'another cue',
    model => model.title = 'Changed semantic title', model => model.layout.edgeCues.sourcePacketHash = `sha256:${'f'.repeat(64)}`]) {
    const candidate = structuredClone(raw); mutate(candidate);
    await assert.rejects(admitCueModel(candidate), error => error.code === 'CUE_APPROVAL_HASH_MISMATCH');
  }
  const geometry = structuredClone(raw); geometry.layout.positions = { source: { x: 40, y: 100 } };
  assert.equal(await cueApprovalHash(geometry), raw.layout.edgeCues.sourcePacketHash); await admitCueModel(geometry);
});

test('visible cue matching preserves renderer line reflow and long-token splitting through save/reopen', async () => {
  const model = await admitCueModel(await renewedModel());
  const controls = [
    'calls\n[valid input + reviewed\nsource]',
    'calls\r\n[valid input + reviewed\r\nsource]',
    'calls\r[valid input + reviewed\rsource]',
    'cal\nls [valid input + reviewed source]',
  ];
  for (const text of controls) {
    const scene = cueSceneFor(model);
    cueLabel(scene).text = text;
    const cueInspection = inspectCueLayout(model, scene);
    assert.equal(cueInspection.valid, true, `${JSON.stringify(text)}: ${JSON.stringify(cueInspection.diagnostics)}`);
    assert.equal(inspectSemanticDrift(model, scene).valid, true, JSON.stringify(text));
    const serialized = await saveBundle({ model, scene });
    const reopened = await loadBundle(serialized);
    assert.equal(cueLabel(reopened.scene).text, text);
    assert.equal(inspectCueLayout(reopened.model, reopened.scene).valid, true, JSON.stringify(text));
    assert.equal(await saveBundle(reopened), serialized);
  }
});

test('Unicode cue content stays exact while renderer wraps only at an authored ASCII space', async () => {
  const controls = [
    ['token😀tail ready', 'token😀tail\nready'],
    ['café ready', 'café\r\nready'],
    ['valid\u00a0input ready', 'valid\u00a0input\rready'],
  ];
  for (const [authoredCue, visibleCue] of controls) {
    const model = await admitCueModel(await renewedModel(baseModel(), { call: authoredCue }));
    const scene = cueSceneFor(model);
    const label = cueLabel(scene);
    const originalText = label.originalText;
    label.text = label.text.replace(authoredCue, visibleCue);
    assert.equal(label.originalText, originalText);
    assert.equal(inspectCueLayout(model, scene).valid, true, JSON.stringify(visibleCue));
    assert.equal(inspectSemanticDrift(model, scene).valid, true, JSON.stringify(visibleCue));
    const serialized = await saveBundle({ model, scene });
    const reopened = await loadBundle(serialized);
    assert.equal(cueLabel(reopened.scene).text, label.text);
    assert.equal(inspectCueLayout(reopened.model, reopened.scene).valid, true, JSON.stringify(visibleCue));
    assert.equal(await saveBundle(reopened), serialized);
  }
});

test('renderer-impossible Unicode breaks fail inspection, drift, save and correctly rehashed load', async () => {
  const corruptions = [
    ['LF beside retained NBSP', 'valid\u00a0input', 'valid\n\u00a0input'],
    ['LF beside retained EM SPACE', 'valid\u2003input', 'valid\n\u2003input'],
    ['LF beside retained NARROW NBSP', 'valid\u202finput', 'valid\n\u202finput'],
    ['emoji-bearing token split', 'token😀tail', 'token\n😀tail'],
    ['extended grapheme split', 'cafe\u0301tail', 'cafe\n\u0301tail'],
    ['ZWJ emoji sequence split', 'go👩‍💻tail', 'go👩\n‍💻tail'],
  ];
  for (const [name, authoredCue, visibleCue] of corruptions) {
    const model = await admitCueModel(await renewedModel(baseModel(), { call: authoredCue }));
    const baselineScene = cueSceneFor(model);
    const baselineBundle = await createBundle({ model, scene: baselineScene });
    const scene = structuredClone(baselineScene);
    const label = cueLabel(scene);
    const originalText = label.originalText;
    label.text = label.text.replace(authoredCue, visibleCue);
    assert.equal(label.originalText, originalText, name);
    const cueInspection = inspectCueLayout(model, scene);
    assert.equal(cueInspection.valid, false, name);
    assert.equal(cueTextChanged(cueInspection), true, name);
    const drift = inspectSemanticDrift(model, scene);
    assert.equal(drift.valid, false, name);
    assert.equal(cueTextChanged(drift), true, name);
    await assert.rejects(saveBundle({ model, scene }), semanticDriftWithChangedCue, name);

    const rehashed = structuredClone(baselineBundle);
    rehashed.scene = sanitizeScene(scene);
    rehashed.manifest.scene.sha256 = await jsonHash(rehashed.scene);
    await assert.rejects(loadBundle(JSON.stringify(rehashed)), semanticDriftWithChangedCue, name);
  }
});

test('visible cue spacing corruption fails inspection, drift, save and correctly rehashed load', async () => {
  const model = await admitCueModel(await renewedModel());
  const baselineScene = cueSceneFor(model);
  const baselineBundle = await createBundle({ model, scene: baselineScene });
  const corruptions = new Map([
    ['TAB separator', text => text.replace('valid input', 'valid\tinput')],
    ['NBSP separator', text => text.replace('valid input', 'valid\u00a0input')],
    ['EM SPACE separator', text => text.replace('valid input', 'valid\u2003input')],
    ['missing ASCII separator', text => text.replace('valid input', 'validinput')],
    ['doubled ASCII separator', text => text.replace('valid input', 'valid  input')],
    ['intra-token horizontal insertion', text => text.replace('valid', 'va lid')],
    ['retained margin before LF', text => text.replace('valid input', 'valid  \ninput')],
    ['retained margin after LF', text => text.replace('valid input', 'valid\n  input')],
  ]);
  for (const [name, corrupt] of corruptions) {
    const scene = structuredClone(baselineScene);
    cueLabel(scene).text = corrupt(cueLabel(scene).text);
    const cueInspection = inspectCueLayout(model, scene);
    assert.equal(cueInspection.valid, false, name);
    assert.equal(cueTextChanged(cueInspection), true, name);
    const drift = inspectSemanticDrift(model, scene);
    assert.equal(drift.valid, false, name);
    assert.equal(cueTextChanged(drift), true, name);
    await assert.rejects(saveBundle({ model, scene }), semanticDriftWithChangedCue, name);

    const rehashed = structuredClone(baselineBundle);
    rehashed.scene = sanitizeScene(scene);
    rehashed.manifest.scene.sha256 = await jsonHash(rehashed.scene);
    await assert.rejects(loadBundle(JSON.stringify(rehashed)), semanticDriftWithChangedCue, name);
  }
});
