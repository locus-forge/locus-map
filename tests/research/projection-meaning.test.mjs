import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { admitResearchStage, researchStageInputs } from '../../src/research/contract.js';
import { buildAcceptedPacket, beforeResearchStage, fixtureRevision } from './fixtures.mjs';
const contract = JSON.parse(await readFile(new URL('../../skills/locus-map-research/references/stages.json', import.meta.url), 'utf8'));
const revision = fixtureRevision;
const fixture = () => ({ packet: beforeResearchStage(contract, revision, 'R6'), projection: buildAcceptedPacket(contract, revision).projection });
const admit = ({ packet, projection }) => admitResearchStage(contract, packet, { schemaVersion: 2, contractVersion: 2, stageId: 'R6', attempt: 1, inputs: researchStageInputs(packet, 'R6'), status: 'accepted', payload: { projection }, gaps: [] });
const has = (result, code) => result.diagnostics.some(row => row.code === code);
test('проекция не меняет действие и основания отношения, даже если новые значения сами по себе допустимы', () => {
  for (const field of ['action', 'sourceIds']) {
    const x = fixture();
    x.packet.sources.push({ ...x.packet.sources[0], id: 'other-source' });
    x.projection.relations[0][field] = field === 'action' ? 'silently rewritten by map planner' : ['other-source'];
    assert.ok(has(admit(x), 'PROJECTION_RELATION_DRIFT'));
  }
});
test('изменение названия допустимо, исчезновение обязательного утверждения при тех же ID — нет', () => {
  const x = fixture(); x.projection.components[0].label = 'Читатель исходного вопроса';
  assert.equal(admit(x).accepted, true);
  Object.assign(x.projection.components[0], { label: 'Unrelated widget', body: 'Unrelated body' });
  x.projection.components[0].technical.responsibility = 'Unrelated responsibility';
  assert.ok(has(admit(x), 'ANSWER_SURFACE_MISSING'));
});
test('карточка показывает responsibility первым, даже когда абзац тела повторяет его', () => {
  const x = fixture();
  for (const row of x.projection.coverage) row.surfaces.find(surface => surface.id === 'reader').access = 'card';
  assert.equal(x.projection.components[0].technical.responsibility, x.packet.facts[0].claim);
  assert.ok(x.projection.components[0].body.includes(x.packet.facts[0].claim));
  const result = admit(x);
  assert.equal(result.accepted, true, JSON.stringify(result.diagnostics));
});
test('карточка сравнивает утверждение с видимым текстом: парные обратные кавычки становятся кодом', () => {
  const x = fixture(), component = x.projection.components[0], claim = x.packet.facts[0].claim;
  for (const row of x.projection.coverage) row.surfaces.find(surface => surface.id === 'reader').access = 'card';
  x.projection.dispositions.find(row => row.kind === 'fact' && row.id === 'fact-reader').decision = 'disclose';
  component.technical.responsibility = 'Starts the explanation.';
  component.body = claim.replace('original project question', '`original project question`') + '\n\nThe reader question remains the authoring frame.';
  assert.equal(admit(x).accepted, true, 'Inline code shows the same words without backticks');
  x.packet.facts[0].claim = claim.replace('original project question', '`original project question`');
  assert.ok(has(admit(x), 'ANSWER_SURFACE_MISSING'), 'Backticks are not visible text');
});
test('responsibility остаётся буквальным: его обратные кавычки видны и не снимаются', () => {
  const x = fixture(), component = x.projection.components[0], claim = x.packet.facts[0].claim;
  for (const row of x.projection.coverage) row.surfaces.find(surface => surface.id === 'reader').access = 'card';
  x.projection.dispositions.find(row => row.kind === 'fact' && row.id === 'fact-reader').decision = 'disclose';
  component.technical.responsibility = claim.replace('original project question', '`original project question`');
  component.body = 'The reader question remains the authoring frame.';
  assert.ok(has(admit(x), 'ANSWER_SURFACE_MISSING'), 'The panel shows the responsibility with its backticks');
  x.packet.facts[0].claim = component.technical.responsibility;
  // The literal responsibility is also on the root canvas card, so the fact is included there.
  x.projection.dispositions.find(row => row.kind === 'fact' && row.id === 'fact-reader').decision = 'include';
  const accepted = admit(x);
  assert.equal(accepted.accepted, true, JSON.stringify(accepted.diagnostics));
});
test('include и disclose различают корневой canvas и реально доступный текст карточки', () => {
  const x = fixture();
  const fact = x.projection.dispositions.find(row => row.kind === 'fact' && row.id === 'fact-reader');
  fact.decision = 'disclose';
  assert.ok(has(admit(x), 'DISPOSITION_MISMATCH'), 'Факт пока виден на корневом canvas');
  x.projection.components[0].technical.responsibility = 'Starts the explanation.';
  for (const row of x.projection.coverage) row.surfaces.find(surface => surface.id === 'reader').access = 'card';
  const accepted = admit(x);
  assert.equal(accepted.accepted, true, JSON.stringify(accepted.diagnostics));
  x.packet.request.delivery = { ...x.packet.request.delivery, surfaces: ['static-images'], cards: false, navigation: false };
  assert.equal(admit(x).accepted, false, 'Статическая выдача не предоставляет эту карточку');
});
test('один claimId без statement на реальном subject не объявляет утверждение показанным', () => {
  const x = fixture();
  const node = x.projection.components[0]; node.body = node.technical.responsibility;
  assert.ok(has(admit(x), 'DISPOSITION_MISMATCH'));
});
test('атом совпадает с целым полем, а не с отрицанием, частью слова или дополненной фразой', () => {
  for (const shown of ['This capability is not enabled.', 'not enabled', 'reenabled', 'enabledness', 'enabled, except for this request']) {
    const x = fixture(); x.packet.facts[0].claim = 'enabled';
    x.projection.components[0].technical.responsibility = shown;
    x.projection.components[0].body = shown + '\n\n' + x.projection.claims.find(row => row.subjectId === 'reader').statement;
    assert.ok(has(admit(x), 'ANSWER_SURFACE_MISSING'), shown);
  }
  const x = fixture(); x.packet.facts[0].claim = 'Request is enabled.';
  x.projection.components[0].technical.responsibility = 'Request\n is  enabled.';
  x.projection.components[0].body = x.projection.components[0].technical.responsibility + '\n\n' + x.projection.claims.find(row => row.subjectId === 'reader').statement;
  assert.equal(admit(x).accepted, true, 'Переносы и пробелы не меняют полный атом');
});
test('выбранный claim также не покрывается внутри отрицания', () => {
  const x = fixture(); const claim = x.projection.claims.find(row => row.subjectId === 'reader');
  const original = x.packet.claims.find(row => row.id === claim.id);
  claim.statement = original.statement = 'enabled';
  x.projection.components[0].body = x.projection.components[0].technical.responsibility + '\n\nnot enabled';
  assert.ok(has(admit(x), 'DISPOSITION_MISMATCH'));
});


test('relationship explanation is immutable after R5 and covers only full visible card blocks', () => {
  const sentence = 'The writer stores the accepted part. The reader checks its manifest.';
  const setup = body => {
    const x = fixture();
    x.packet.relations[0].body = x.projection.relations[0].body = body;
    x.packet.facts[0].claim = sentence;
    x.projection.dispositions.find(row => row.kind === 'fact' && row.id === 'fact-reader').decision = 'disclose';
    for (const row of x.projection.coverage) row.surfaces.push({ viewId: x.projection.views[0].id, kind: 'edge', id: x.packet.relations[0].id, access: 'card' });
    return x;
  };
  for (const body of [sentence, '## Transfer\n- ' + sentence, '```text\n' + sentence + '\n```']) {
    const x = setup(body);
    assert.equal(admit(x).accepted, true, JSON.stringify(admit(x).diagnostics));
    x.projection.relations[0].body += '\n\nChanged by planner.';
    assert.ok(has(admit(x), 'PROJECTION_RELATION_DRIFT'));
  }
  const negative = setup('Not true: ' + sentence);
  assert.ok(has(admit(negative), 'ANSWER_SURFACE_MISSING'));
  const partial = setup(sentence); partial.packet.facts[0].claim = 'The writer stores the accepted part.';
  assert.ok(has(admit(partial), 'ANSWER_SURFACE_MISSING'));
  const canvas = setup(sentence);
  for (const row of canvas.projection.coverage) row.surfaces.at(-1).access = 'canvas';
  assert.ok(has(admit(canvas), 'ANSWER_SURFACE_MISSING'));
  const noCards = setup(sentence); noCards.packet.request.delivery.cards = false;
  assert.equal(admit(noCards).accepted, false);
});
