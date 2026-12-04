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
  p.evidence.reader = { ...header('reader'), publicArtifactIds: ['image'], reads: [{ artifactId: 'image', toolCallId: 'open-image' }], inputs: readerEvidenceInputs(p), answers: p.readerTasks.map(row => ({ taskId: row.id, answer: 'Синтетический ответ для проверки формы.', viewport: p.request.delivery.viewport, zoom: 1, viewIds: [p.projection.views[0].id], usedSurfaces: ['interactive-bundle'], assistance: [], uncertainty: '' })) };
  p.evidence.assessment = { ...header('assessor'), readerCallId: 'reader', inputs: assessmentEvidenceInputs(p), results: p.readerTasks.map(row => ({ taskId: row.id, correct: true, misconceptions: [], reason: 'Синтетическая оценка формы.' })), status: 'accepted', findings: [] };
  return p;
}
test('полная форма свидетельств v2 допустима, но не удостоверяет native-исполнение', () => {
  const p = shapedEvidence();
  assert.deepEqual(validateAcceptedResearchPacket(contract, p), { valid: true, diagnostics: [] });
  assert.equal(Object.hasOwn(readerEvidenceInputs(p), 'answerKey'), false);
  assert.equal(Object.hasOwn(readerEvidenceInputs(p), 'facts'), false);
  assert.equal(Object.hasOwn(readerEvidenceInputs(p), 'gaps'), false);
});
for (const [name, mutate] of [
  ['лишнее поле доступа', p => { p.evidence.sourceReview.reads[0].secret = true; }],
  ['чужой источник', p => { p.evidence.sourceReview.reads[0].revision = 'other'; }],
  ['устаревшее окно', p => { p.evidence.reader.inputs.delivery.viewport.width += 1; }],
  ['неизвестный вход читателя', p => { p.evidence.reader.inputs.cache = {}; }],
  ['помощь вопреки условиям', p => { p.evidence.reader.answers[0].assistance = ['Подсказка']; }],
  ['недоступная поверхность', p => { p.evidence.reader.answers[0].usedSurfaces = ['private-key']; }],
  ['повторный ответ', p => { p.evidence.reader.answers.push(p.evidence.reader.answers[0]); }],
  ['подменённый ответ после оценки', p => { p.evidence.reader.answers[0].answer = 'Другой ответ'; }],
  ['иная сессия читателя', p => { p.evidence.assessment.readerCallId = 'other'; }],
  ['ошибочный принятый ответ', p => { p.evidence.assessment.results[0].correct = false; }],
  ['неизвестная форма замечания', p => { p.evidence.assessment.findings = ['Исправить']; }],
  ['неизвестное поле принятия', p => { p.review.override = true; }],
  ['неизвестное поле старого входа', p => { p.attempts[1].inputs.request.override = true; }],
  ['неизвестный формат строк', p => { p.sources[0].lines.extra = true; }],
  ['произвольный объект порядка', p => { p.facts[0].order = { nested: true }; }],
  ['неизвестная форма паспорта', p => { p.project.entrypoints = [{}]; }],
  ['повреждённые условия запроса', p => { p.request.delivery = null; }],
  ['повреждённое покрытие', p => { p.projection.coverage[0].factIds = 42; }],
]) test(`v2 отказывает: ${name}`, () => {
  const p = shapedEvidence(); mutate(p);
  assert.equal(validateAcceptedResearchPacket(contract, p).valid, false);
});
test('семантическое сравнение покрывает полные закрытые формы и не принимает разреженные массивы', () => {
  const p = shapedEvidence();
  for (const value of [p.review.inputs, p.evidence.reader.inputs, p.evidence.assessment.inputs]) {
    const reorder = value => Array.isArray(value) ? value.map(reorder) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).reverse().map(([key, child]) => [key, reorder(child)])) : value;
    assert.equal(sameValues(value, reorder(value)), true);
  }
  const sparse = ['R0', 'R1']; delete sparse[0];
  assert.equal(sameValues(sparse, ['R0', 'R1']), false);
});
