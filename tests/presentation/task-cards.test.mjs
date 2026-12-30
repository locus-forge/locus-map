import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePlantumlSource } from '../../src/authoring/plantumlSource.js';
import { compileDiagramSource } from '../../src/authoring/diagramSource.js';
import { projectedModel } from '../../src/chain/projection.js';
import { inspectSavedSemanticScene } from '../../src/adapter/semanticAdmission.js';
import { saveChainBundle, loadChainBundle } from '../../src/bundle/chain.js';
import { validateModel } from '../../src/contract/index.js';
import { sceneFor } from '../adapter/helpers.js';

const title = 'Review the saved parcel records and explain when each destination first became available';
const source = (language = 'en') => parsePlantumlSource(`@startuml task-review
!include <C4/C4_Component>
!include locus-map.puml
LM_Profile("task-card-v1")
LM_Language(${language})
LM_Question("What does the parcel review produce?")
title Parcel review
Component(review, "${title}", "Ready", "Check saved destinations against their known delivery dates.")
LM_Tag(review, "JOB-12")
LM_Outcome(review, "Matching records and explicit unknown dates.")
LM_Cell(review, 0, 0)
LM_Legend($mode="declared")
@enduml`).source;

const part = (scene, role) => scene.elements.find(element => element.customData?.locusMap?.kind === 'node'
  && element.customData.locusMap.role === role);

test('task-card source preserves a full heading, header metadata and separate outcome through portable save and cold reopen', async () => {
  const { model, chain } = compileDiagramSource(source());
  assert.equal(model.presentationProfile, 'task-card-v1');
  assert.equal(model.nodes[0].label, title);
  assert.equal(model.nodes[0].technical.outcome, 'Matching records and explicit unknown dates.');
  const projection = projectedModel(model, chain.views[0]), scene = sceneFor(projection);
  assert.equal(part(scene, 'name').originalText, title);
  assert.equal(part(scene, 'tag').originalText, 'JOB-12');
  assert.equal(part(scene, 'tag').y, part(scene, 'technology').y);
  assert(part(scene, 'tag').x < part(scene, 'technology').x);
  assert.equal(part(scene, 'technology').textAlign, 'right');
  assert(part(scene, 'responsibility').y > part(scene, 'name').y);
  assert(part(scene, 'outcome').y > part(scene, 'responsibility').y);
  assert.equal(part(scene, 'outcome').originalText, 'Outcome: Matching records and explicit unknown dates.');
  assert(part(scene, 'outcome-rule'));
  assert.equal(inspectSavedSemanticScene(projection, scene).valid, true);
  const id = chain.rootViewId;
  const reopened = await loadChainBundle(await saveChainBundle({ model, chain, scenes: { [id]: scene }, assets: {} }));
  assert.deepEqual(reopened.model, model);
  assert.deepEqual(reopened.scenes[id].elements, scene.elements);
  const moved = structuredClone(scene);
  for (const element of moved.elements) if (element.customData?.locusMap?.kind === 'node') { element.x += 32; element.y += 16; }
  assert.equal(inspectSavedSemanticScene(projection, moved, { baselineScene: scene }).valid, true);
  await loadChainBundle(await saveChainBundle({ model, chain, scenes: { [id]: moved }, baselineScenes: { [id]: scene }, assets: {} }));
});

test('an explicit Russian task locale translates the outcome prefix and preserves the authored result', () => {
  const { model, chain } = compileDiagramSource(source('ru'));
  const scene = sceneFor(projectedModel(model, chain.views[0]));
  const outcome = part(scene, 'outcome').originalText;
  assert.match(outcome, /^\p{Script=Cyrillic}+ \p{Script=Cyrillic}+: /u);
  assert.ok(outcome.endsWith(': Matching records and explicit unknown dates.'));
});

test('task-card admission refuses outcome substitutions, missing rows, hidden separators and model overflow', async () => {
  const { model, chain } = compileDiagramSource(source());
  const projection = projectedModel(model, chain.views[0]), scene = sceneFor(projection), id = chain.rootViewId;
  for (const mutate of [
    candidate => { part(candidate, 'outcome').text = 'A different result'; part(candidate, 'outcome').originalText = 'A different result'; },
    candidate => { part(candidate, 'outcome').isDeleted = true; },
    candidate => { part(candidate, 'outcome-rule').isDeleted = true; },
    candidate => { part(candidate, 'name').text = 'A shorter alias'; part(candidate, 'name').originalText = 'A shorter alias'; },
  ]) {
    const candidate = structuredClone(scene); mutate(candidate);
    await assert.rejects(saveChainBundle({ model, chain, scenes: { [id]: candidate }, assets: {} }), { code: 'SEMANTIC_DRIFT' });
  }
  const forged = structuredClone(model); forged.nodes[0].technical.outcome = 'x'.repeat(241);
  assert.equal(validateModel(forged).valid, false);
});

test('legacy technical outcome metadata remains opaque and survives portable save without a new scene row', async () => {
  const legacySource = structuredClone(source());
  legacySource.profile = 'c4-reference-v1';
  legacySource.nodes[0].label = 'Parcel review';
  legacySource.nodes[0].body = 'Check saved destinations.';
  assert.throws(() => compileDiagramSource(legacySource));
  delete legacySource.nodes[0].outcome;
  const compiled = compileDiagramSource(legacySource), model = structuredClone(compiled.model), chain = compiled.chain;
  model.nodes[0].technical.outcome = 'Existing domain annotation';
  assert.equal(validateModel(model).valid, true);
  const projection = projectedModel(model, chain.views[0]), scene = sceneFor(projection);
  assert.equal(part(scene, 'outcome'), undefined);
  assert.equal(part(scene, 'outcome-rule'), undefined);
  const id = chain.rootViewId;
  const reopened = await loadChainBundle(await saveChainBundle({ model, chain, scenes: { [id]: scene }, assets: {} }));
  assert.equal(reopened.model.nodes[0].technical.outcome, 'Existing domain annotation');
  assert.equal(part(reopened.scenes[id], 'outcome'), undefined);
});
