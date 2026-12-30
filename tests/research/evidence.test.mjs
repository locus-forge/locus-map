import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { validateAcceptedResearchPacket, researchStageInputs, readerEvidenceInputs, assessmentEvidenceInputs, sameValues } from '../../src/research/contract.js';
import { buildAcceptedPacket, fixtureRevision } from './fixtures.mjs';

const contract = JSON.parse(await readFile(new URL('../../skills/locus-map-research/references/stages.json', import.meta.url), 'utf8'));
const packet = () => buildAcceptedPacket(contract, fixtureRevision);
const header = callId => ({ schemaVersion: 1, runId: 'synthetic', callId, sessionId: `session-${callId}`, transcriptRef: { runId: 'synthetic', artifactId: callId, name: 'transcript', sha256: 'synthetic-native-reference' }, complete: true });
function shapedEvidence() {
  const p = packet();
  p.evidence.sourceReview = { ...header('reviewer'), inputs: researchStageInputs(p, 'R7'), checkedSourceIds: p.sources.map(row => row.id), reads: p.sources.map(row => ({ sourceId: row.id, revision: row.revision, path: row.path, lines: row.lines, toolCallId: `read-${row.id}` })) };
  p.evidence.reader = { ...header('reader'), publicArtifactIds: ['image'], reads: [{ artifactId: 'image', toolCallId: 'open-image' }], inputs: readerEvidenceInputs(p), answers: p.readerTasks.map(row => ({ taskId: row.id, answer: 'Synthetic answer for schema validation.', viewport: p.request.delivery.viewport, zoom: 1, viewIds: [p.projection.views[0].id], usedSurfaces: ['interactive-bundle'], assistance: [], uncertainty: '' })) };
  p.evidence.assessment = { ...header('assessor'), readerCallId: 'reader', inputs: assessmentEvidenceInputs(p), results: p.readerTasks.map(row => ({ taskId: row.id, correct: true, misconceptions: [], reason: 'Synthetic assessment for schema validation.' })), status: 'accepted', findings: [] };
  return p;
}
test('valid v2 evidence satisfies the schema without proving a native run', () => {
  const p = shapedEvidence();
  assert.deepEqual(validateAcceptedResearchPacket(contract, p), { valid: true, diagnostics: [] });
  assert.equal(Object.hasOwn(readerEvidenceInputs(p), 'answerKey'), false);
  assert.equal(Object.hasOwn(readerEvidenceInputs(p), 'facts'), false);
  assert.equal(Object.hasOwn(readerEvidenceInputs(p), 'gaps'), false);
});
for (const [name, mutate] of [
  ['extra access field', p => { p.evidence.sourceReview.reads[0].secret = true; }],
  ['unrelated source', p => { p.evidence.sourceReview.reads[0].revision = 'other'; }],
  ['stale window', p => { p.evidence.reader.inputs.delivery.viewport.width += 1; }],
  ['unknown reader input', p => { p.evidence.reader.inputs.cache = {}; }],
  ['assistance that violates the reading conditions', p => { p.evidence.reader.answers[0].assistance = ['Hint']; }],
  ['inaccessible surface', p => { p.evidence.reader.answers[0].usedSurfaces = ['private-key']; }],
  ['duplicate response', p => { p.evidence.reader.answers.push(p.evidence.reader.answers[0]); }],
  ['response replaced after assessment', p => { p.evidence.reader.answers[0].answer = 'Different answer'; }],
  ['different reader session', p => { p.evidence.assessment.readerCallId = 'other'; }],
  ['incorrect answer marked as accepted', p => { p.evidence.assessment.results[0].correct = false; }],
  ['unknown finding shape', p => { p.evidence.assessment.findings = ['Fix this']; }],
  ['unknown acceptance field', p => { p.review.override = true; }],
  ['unknown previous input field', p => { p.attempts[1].inputs.request.override = true; }],
  ['unknown line format', p => { p.sources[0].lines.extra = true; }],
  ['arbitrary order object', p => { p.facts[0].order = { nested: true }; }],
  ['unknown dossier shape', p => { p.project.entrypoints = [{}]; }],
  ['invalid request conditions', p => { p.request.delivery = null; }],
  ['invalid coverage', p => { p.projection.coverage[0].factIds = 42; }],
]) test(`v2 rejects ${name}`, () => {
  const p = shapedEvidence(); mutate(p);
  assert.equal(validateAcceptedResearchPacket(contract, p).valid, false);
});
test('semantic comparison covers complete closed structures and rejects sparse arrays', () => {
  const p = shapedEvidence();
  for (const value of [p.review.inputs, p.evidence.reader.inputs, p.evidence.assessment.inputs]) {
    const reorder = value => Array.isArray(value) ? value.map(reorder) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).reverse().map(([key, child]) => [key, reorder(child)])) : value;
    assert.equal(sameValues(value, reorder(value)), true);
  }
  const sparse = ['R0', 'R1']; delete sparse[0];
  assert.equal(sameValues(sparse, ['R0', 'R1']), false);
});
