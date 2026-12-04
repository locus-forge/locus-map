import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { admitCueModel } from '../../src/adapter/index.js';
import { createBundle, loadBundle, sanitizeScene, saveBundle } from '../../src/bundle/index.js';
import { jsonHash } from '../../src/bundle/safety.js';
import { ModelValidationError, parseAndValidate } from '../../src/contract/index.js';
import { renewedModel } from '../adapter/fixtures/edge-cues/helpers.js';
import { inputFor } from '../bundle/helpers.js';

const component = JSON.parse(await readFile(new URL('../fixtures/contract/component.json', import.meta.url), 'utf8'));
const modelDiagnostic = (code, path) => error => error instanceof ModelValidationError
  && error.code === 'MODEL_VALIDATION_FAILED'
  && error.diagnostics.some(diagnostic => diagnostic.code === code && diagnostic.path === path);

function withPresentation(model, version) {
  const candidate = structuredClone(model);
  for (const node of candidate.nodes) node.technical.presentation = version;
  return candidate;
}

test('model v1 with explained-v4 admits; explained-v3, missing, future and partial markers fail closed', () => {
  assert.equal(parseAndValidate(component).schemaVersion, 1);
  assert.equal(parseAndValidate(withPresentation(component, 'explained-v4')).nodes[0].technical.presentation, 'explained-v4');
  assert.throws(() => parseAndValidate(withPresentation(component, 'explained-v3')),
    modelDiagnostic('RETIRED_PRESENTATION', '/nodes/0/technical/presentation'));
  const missing = structuredClone(component);
  missing.nodes.forEach(node => { delete node.technical.presentation; });
  assert.throws(() => parseAndValidate(missing), modelDiagnostic('PRESENTATION_REQUIRED', '/nodes'));

  const futureModel = structuredClone(component);
  futureModel.schemaVersion = 3;
  assert.throws(() => parseAndValidate(futureModel), modelDiagnostic('UNSUPPORTED_VERSION', '/schemaVersion'));

  const futurePresentation = withPresentation(component, 'explained-v5');
  assert.throws(() => parseAndValidate(futurePresentation), modelDiagnostic('UNSUPPORTED_PRESENTATION', '/nodes/0/technical/presentation'));

  const partial = withPresentation(component, 'explained-v4');
  delete partial.nodes[1].technical.presentation;
  assert.throws(() => parseAndValidate(partial), modelDiagnostic('PRESENTATION_INCOMPLETE', '/nodes'));
});

test('cue catalog v1 admits through its real reader and an unknown cue version is refused', async () => {
  const current = await renewedModel();
  const admitted = await admitCueModel(current);
  assert.equal(admitted.layout.edgeCues.version, 1);
  assert.equal(admitted.layout.edgeCues.mode, 'reviewed-condition-cues');

  const future = structuredClone(current);
  future.layout.edgeCues.version = 2;
  await assert.rejects(admitCueModel(future), modelDiagnostic('UNSUPPORTED_CUE_VERSION', '/layout/edgeCues/version'));
});

test('scene v2 and bundle v1 admit, future versions refuse, and rehashing cannot legalize semantic drift', async () => {
  const input = await inputFor('semantic');
  const currentScene = sanitizeScene(input.scene);
  assert.equal(currentScene.version, 2);

  const futureScene = structuredClone(input.scene);
  futureScene.version = 3;
  assert.throws(() => sanitizeScene(futureScene), error => error?.name === 'BundleError' && error.code === 'UNSUPPORTED_SCENE');

  const serialized = await saveBundle(input);
  const reopened = await loadBundle(serialized);
  assert.deepEqual(reopened.model, parseAndValidate(input.model));
  assert.deepEqual(reopened.scene, currentScene);

  const futureBundle = JSON.parse(serialized);
  futureBundle.manifest.version = 2;
  await assert.rejects(loadBundle(JSON.stringify(futureBundle)), error => error?.name === 'BundleError' && error.code === 'UNSUPPORTED_VERSION');

  const rehashedDrift = await createBundle(input);
  const forged = structuredClone(rehashedDrift);
  forged.model.nodes[0].label += ' changed';
  forged.manifest.model.sha256 = await jsonHash(forged.model);
  await assert.rejects(loadBundle(JSON.stringify(forged)), error => error?.name === 'BundleError' && error.code === 'SEMANTIC_DRIFT');
});
