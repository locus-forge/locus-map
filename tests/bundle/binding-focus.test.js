import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { BUNDLE_LIMITS, createBundle, loadBundle, saveBundle } from '../../src/bundle/index.js';
import { sceneFor } from '../adapter/helpers.js';
import { errorCode, inputFor } from './helpers.js';

test('official decision binding focus survives portable roundtrip without clamping', async () => {
  const model = JSON.parse(await readFile(new URL('../fixtures/contract/decision.json', import.meta.url), 'utf8'));
  const scene = sceneFor(model);
  // Excalidraw 0.18.1 real-browser capture, 2026-10-10:
  // locus-map-evidence/bundle-decision-binding-diagnostics.json, request-decision.
  // Apply the captured arrow to the deterministic scene test double. This tests
  // persistence of actual upstream geometry, not a new live renderer execution.
  const captured = {
    id: 'lm:edge:reject-invalid:arrow', x: 220, y: 276, width: 688, height: 180,
    points: [[0.5, 0.5], [687.5, 179.5]],
    startBinding: { elementId: 'lm:node:valid-request:shape', focus: 1.0000000000000007, gap: 1 },
    endBinding: { elementId: 'lm:node:rejected:shape', focus: 0.6161719549641758, gap: 1 },
  };
  Object.assign(scene.elements.find(element => element.id === captured.id), captured);
  const loaded = await loadBundle(await saveBundle({ model, scene }));
  const persisted = loaded.scene.elements.find(element => element.id === captured.id);
  for (const key of Object.keys(captured)) assert.deepEqual(persisted[key], captured[key]);
});

test('binding focus remains strictly numeric, finite, and within the local safety ceiling', async () => {
  for (const focus of [BUNDLE_LIMITS.coordinate, -BUNDLE_LIMITS.coordinate]) {
    const input = await inputFor('semantic');
    input.scene.elements.find(element => element.type === 'arrow' && element.customData?.locusMap?.kind === 'edge').startBinding.focus = focus;
    const bundle = await createBundle(input);
    assert.equal(bundle.scene.elements.find(element => element.type === 'arrow' && element.customData?.locusMap?.kind === 'edge').startBinding.focus, focus);
  }
  for (const focus of [BUNDLE_LIMITS.coordinate + 1, -BUNDLE_LIMITS.coordinate - 1, '1.0000000000000007', null, { toString: 'x' }]) {
    const input = await inputFor('semantic');
    input.scene.elements.find(element => element.type === 'arrow' && element.customData?.locusMap?.kind === 'edge').startBinding.focus = focus;
    await assert.rejects(createBundle(input), errorCode('INVALID_SCENE'));
  }
  for (const focus of [Infinity, -Infinity, NaN]) {
    const input = await inputFor('semantic');
    input.scene.elements.find(element => element.type === 'arrow' && element.customData?.locusMap?.kind === 'edge').startBinding.focus = focus;
    await assert.rejects(createBundle(input), errorCode('INVALID_JSON'));
  }
});
