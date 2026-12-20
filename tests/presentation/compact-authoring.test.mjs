import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { buildAcceptedPacket, overviewAuthor, fixtureRevision } from '../research/fixtures.mjs';
import { validateAcceptedResearchPacket } from '../../src/research/contract.js';
import { collectMapAuthoring, compileMapSemantics, applyMapLayouts, authoringSnapshot, assertSameAuthoringSnapshot } from '../../src/authoring/mapAuthoring.js';
import { materializeSourceEvidence } from '../../src/authoring/sourceEvidence.mjs';
import { projectedModel } from '../../src/chain/projection.js';
import { sceneFor } from '../adapter/helpers.js';
import { inspectSavedSemanticScene } from '../../src/adapter/semanticAdmission.js';
const contract = JSON.parse(await readFile(new URL('../../skills/locus-map-research/references/stages.json', import.meta.url)));
const revision = fixtureRevision;
const profile = 'c4-2b';
const packetFor = () => structuredClone(buildAcceptedPacket(contract, revision, { presentationProfile: profile }));
const author = value => collectMapAuthoring(map => overviewAuthor({ ...map, view(view) { map.view({ ...view, presentationProfile: value }); } }));

test('accepted research -> author -> model2/chain3 -> DSL projection retains chosen profile', async () => {
  const packet = packetFor();
  assert.equal(validateAcceptedResearchPacket(contract, packet).valid, true);
  const evidence = await materializeSourceEvidence(packet.sources, { repositories: { 'https://github.com/locus-forge/locus-map': { root: new URL('../../', import.meta.url).pathname } } });
  const definition = author(profile), compiled = compileMapSemantics(definition, packet, contract, evidence);
  assert.equal(compiled.model.schemaVersion, 2); assert.equal(compiled.chain.schemaVersion, 3);
  assert.equal(compiled.model.presentationProfile, profile);
  const chain = applyMapLayouts(definition, compiled.model, compiled.chain);
  for (const view of chain.views) {
    const model = projectedModel(compiled.model, view);
    assert.equal(model.presentationProfile, profile);
    assert(inspectSavedSemanticScene(model, sceneFor(model)).valid);
  }
  assert.throws(() => compileMapSemantics(author('c4-reference-v1'), packet, contract, evidence), error => error.diagnostics.some(d => d.code === 'VIEW_PACKET_DRIFT'));
  assert.throws(() => assertSameAuthoringSnapshot(authoringSnapshot(definition), authoringSnapshot(author('c4-reference-v1'))));
  assert.throws(() => author('compact-b-structure-v1'), error => error.diagnostics.some(d => d.code === 'PROFILE_RETIRED'));
});

test('research refuses omitted, unknown, retired and deferred process profiles once any view opts in', () => {
  for (const [value, expectedCode] of [
    [undefined, 'PRESENTATION_PROFILE'],
    ['compact-b-process-v1', 'PRESENTATION_PROFILE'],
    ['other', 'PRESENTATION_PROFILE'],
    ['compact-b-structure-v1', 'PROFILE_RETIRED'],
  ]) {
    const packet = packetFor();
    if (value === undefined) delete packet.projection.views[1].presentationProfile; else packet.projection.views[1].presentationProfile = value;
    const result = validateAcceptedResearchPacket(contract, packet);
    assert.equal(result.valid, false);
    assert(result.diagnostics.some(d => d.code === expectedCode), JSON.stringify(result.diagnostics));
  }
  assert(validateAcceptedResearchPacket(contract, buildAcceptedPacket(contract, revision)).valid);
});
