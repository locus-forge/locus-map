import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { admitResearchStage, researchStageInputs } from '../../src/research/contract.js';
import { startCompactAdmission, admitCompactResponse } from '../../scripts/lib/workflow/compact-admission.mjs';
import { preparedCompactInput } from './compact-fixtures.mjs';
import { contract } from './fixtures.mjs';

const fixture = async name => JSON.parse(await readFile(new URL('../fixtures/workflow/' + name, import.meta.url), 'utf8'));
const stages = result => Object.fromEntries(result.proposal.payload.stages.map(row => [row.stageId, row.payload]));

test('the shorter proposal preserves the English fixture’s question, evidence, projection and answers', async () => {
  const original = await fixture('compact-large-response.json');
  const sufficient = await fixture('compact-sufficient-response.json');
  const before = stages(original), after = stages(sufficient);
  assert.equal(before.R0.request.language, 'English');
  assert.deepEqual(Object.keys(after), ['R0', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6']);
  // Keep subject evidence and atomic facts verbatim; shorten only explanatory prose.
  for (const id of ['R0', 'R4', 'R5']) assert.deepEqual(after[id], before[id]);
  assert.deepEqual(after.R1.sources, before.R1.sources);
  assert.deepEqual(after.R1.sources.map(source => source.path),
    ['scripts/build-map.mjs', 'src/authoring/buildDiagram.mjs', 'docs/DIAGRAM-SOURCE.md']);
  assert.deepEqual(after.R1.project.entrypoints, before.R1.project.entrypoints);
  assert.deepEqual(after.R1.project.configuration, before.R1.project.configuration);
  for (const [index, component] of after.R2.components.entries()) {
    const { description, ...identity } = component;
    const { description: oldDescription, ...oldIdentity } = before.R2.components[index];
    assert.deepEqual(identity, oldIdentity);
  }
  for (const [index, question] of after.R3.questions.entries()) {
    const { why, ...meaning } = question;
    const { why: oldWhy, ...oldMeaning } = before.R3.questions[index];
    assert.deepEqual(meaning, oldMeaning);
  }
  assert.deepEqual(after.R3.depth, before.R3.depth);
  const projection = after.R6.projection, oldProjection = before.R6.projection;
  assert.equal(Object.keys(projection).length, 11);
  assert.deepEqual(Object.keys(projection), Object.keys(oldProjection));
  for (const key of Object.keys(projection).filter(key => !['views', 'dispositions'].includes(key)))
    assert.deepEqual(projection[key], oldProjection[key]);
  const viewMeaning = ({ level, readingOrder, placementIntent, ...meaning }) => meaning;
  assert.deepEqual(projection.views.map(viewMeaning), oldProjection.views.map(viewMeaning));
  const dispositionMeaning = ({ reason, ...meaning }) => meaning;
  assert.deepEqual(projection.dispositions.map(dispositionMeaning), oldProjection.dispositions.map(dispositionMeaning));
  for (const value of [result => result.proposal, result => stages(result).R6])
    assert.ok(Buffer.byteLength(JSON.stringify(value(sufficient))) < Buffer.byteLength(JSON.stringify(value(original))));

  let packet = startCompactAdmission(contract).packet;
  for (const row of sufficient.proposal.payload.stages) {
    const admitted = admitResearchStage(contract, packet, { schemaVersion: 2, contractVersion: 2,
      stageId: row.stageId, attempt: 1, inputs: researchStageInputs(packet, row.stageId),
      status: 'accepted', payload: row.payload, gaps: [] });
    assert.equal(admitted.accepted, true, JSON.stringify(admitted.diagnostics));
    packet = admitted.packet;
  }
  const input = preparedCompactInput(), request = after.R0.request;
  for (const key of ['scopeIn', 'scopeOut', 'language', 'audience', 'delivery']) input[key] = request[key];
  input.request = request.verbatim;
  input.sources = request.sourceScope.map(source => ({ ...source, root: input.projectRoot, originRoot: '', originPath: '' }));
  const admitted = admitCompactResponse(contract, input, startCompactAdmission(contract), 'research', sufficient.proposal);
  assert.deepEqual(admitted.packet, packet);
  assert.deepEqual(admitted.packet.completedStages, ['R0', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6']);
  assert.equal(admitted.route.stage, 'sourceReviewer');
  assert.deepEqual(admitted.packet.projection, projection);
  assert.deepEqual(admitted.packet.review, null);
});
