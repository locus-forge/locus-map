import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { admitResearchStage, createResearchPacket, researchStageInputs, validateAcceptedResearchPacket } from '../../src/research/contract.js';
import { collectMapAuthoring, compileMapSemantics, applyMapLayouts } from '../../src/authoring/mapAuthoring.js';
import { projectedModel } from '../../src/chain/projection.js';
import { ARCHIMATE_PROFILE } from '../../src/contract/archimateNotation.js';
import { buildAcceptedPacket, researchPayload } from '../research/fixtures.mjs';

const contract = JSON.parse(await readFile(new URL('../../skills/locus-map-research/references/stages.json', import.meta.url), 'utf8'));
const evidence = { 'dsl-source': { state: 'available', source: { type: 'document', path: 'synthetic.txt', contentHash: `sha256:${'a'.repeat(64)}` }, freshness: { status: 'unknown' } } };
const relationNotation = relation => relation.to === 'bundle' ? { type: 'access', mode: 'write', owner: relation.from } : { type: 'flow' };

// Synthetic contract fixture only. Its review is not real source-review evidence.
function mappedPacket(mutate = () => {}) {
  const original = buildAcceptedPacket(contract, 'a'.repeat(40), { singleDiagram: true });
  let packet = createResearchPacket(contract);
  for (const { id: stageId } of contract.stages) {
    const payload = structuredClone(researchPayload(original, stageId));
    if (stageId === 'R5') payload.relations.forEach(row => { row.notation = relationNotation(row); });
    if (stageId === 'R6') {
      payload.projection.components.forEach(row => { row.notation = { type: row.id === 'bundle' ? 'data-object' : 'application-process' }; });
      payload.projection.relations.forEach(row => { row.notation = relationNotation(row); });
      payload.projection.views.forEach(row => { row.presentationProfile = ARCHIMATE_PROFILE; });
    }
    mutate(stageId, payload);
    const result = admitResearchStage(contract, packet, { schemaVersion: 2, contractVersion: 2, stageId, attempt: 1,
      inputs: researchStageInputs(packet, stageId), status: 'accepted', payload, gaps: [] });
    if (!result.accepted) return result;
    packet = result.packet;
  }
  return { accepted: true, packet };
}
function declare(packet, arrange = ({ nodes, layout }) => layout.row(nodes, { gap: 240 })) {
  return collectMapAuthoring(map => {
    assert.equal(typeof map.fromPacket, 'function');
    map.diagram({ id: 'notation-fixture', title: 'Synthetic notation fixture', rootViewId: packet.projection.views[0].id });
    for (const { sourceIds, ...row } of packet.projection.components) map.node({ ...row, evidence: sourceIds });
    for (const { action, sourceIds, ...row } of packet.projection.relations) map.edge({ ...row, label: action, evidence: sourceIds });
    for (const row of packet.projection.claims) map.claim(row);
    for (const { level, readingOrder, placementIntent, ...row } of packet.projection.views) map.view({ ...row, arrange });
    for (const row of packet.projection.links) map.link(row);
  });
}

test('synthetic v2 R5 relation shapes and R6 typed endpoints are admitted with structured inputs', () => {
  const result = mappedPacket();
  assert.equal(result.accepted, true, JSON.stringify(result.diagnostics));
  assert.equal(validateAcceptedResearchPacket(contract, result.packet).valid, true);
  assert.equal(result.packet.components.every(row => row.notation === undefined), true, 'R2 descriptions are not presentation records');
  for (const mutate of [
    (stage, payload) => { if (stage === 'R5') payload.relations[2].notation.owner = 'bundle'; },
    (stage, payload) => { if (stage === 'R6') payload.projection.components[0].notation.mode = 'read'; },
    (stage, payload) => { if (stage === 'R6') delete payload.projection.components[0].notation; },
    (stage, payload) => { if (stage === 'R6') payload.projection.views[0].presentationProfile = 'c4-2b'; },
    (stage, payload) => { if (stage === 'R6') payload.projection.views[0].family = 'decision'; },
    (stage, payload) => { if (stage === 'R6') payload.projection.components[3].notation.type = 'application-process'; },
  ]) assert.equal(mappedPacket(mutate).accepted, false);
});

test('explicit author preserves admitted v2 notation, guards, evidence and deferred layout', () => {
  const result = mappedPacket(); assert.equal(result.accepted, true, JSON.stringify(result.diagnostics));
  const packet = result.packet;
  let arranged = false;
  const definition = declare(packet, ({ nodes, layout }) => { arranged = true; return layout.row(nodes, { gap: 240 }); });
  const { model, chain } = compileMapSemantics(definition, packet, contract, evidence);
  assert.equal(arranged, false);
  assert.equal(model.schemaVersion, 2); assert.equal(chain.schemaVersion, 3);
  assert.deepEqual(model.nodes.map(row => row.notation), packet.projection.components.map(row => row.notation));
  assert.deepEqual(model.edges.map(row => [row.id,row.from,row.to,row.condition,row.notation,row.evidence]), packet.projection.relations.map(row => [row.id,row.from,row.to,row.condition,row.notation,row.sourceIds]));
  const laidOut = applyMapLayouts(definition, model, chain); assert.equal(arranged, true);
  assert.deepEqual(projectedModel(model, laidOut.views[0]).edges, model.edges);
  for (const change of [d => { d.nodes[0].notation.type = 'application-component'; }, d => { d.edges[0].notation.type = 'association'; }, d => { d.edges[1].condition = 'wrong'; }]) {
    const changed = declare(packet); change(changed);
    assert.throws(() => compileMapSemantics(changed, packet, contract, evidence), error => error.code === 'MAP_AUTHORING_FAILED');
  }
  const stale = structuredClone(packet); stale.projection.components[0].notation.type = 'application-component';
  assert.equal(validateAcceptedResearchPacket(contract, stale).valid, false, 'changed projection invalidates its accepted review inputs');
});


test('packet-derived author preserves ArchiMate notation with the same deferred compiler', () => {
  const { packet } = mappedPacket();
  const arrange = ({ nodes, layout }) => layout.row(nodes, { gap: 240 });
  const definition = collectMapAuthoring(map => map.fromPacket({
    diagram: { id: 'notation-fixture', title: 'Synthetic notation fixture' }, arrange,
  }), { packet, contract });
  const compiled = compileMapSemantics(definition, packet, contract, evidence);
  assert.deepEqual(compiled, compileMapSemantics(declare(packet, arrange), packet, contract, evidence));
  assert.equal(applyMapLayouts(definition, compiled.model, compiled.chain).views[0].presentationProfile, ARCHIMATE_PROFILE);
});
