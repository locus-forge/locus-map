import test from 'node:test';
import assert from 'node:assert/strict';
import { sufficientContract as contract, sufficientPayloads, admitSufficient, sufficientAuthorSource } from '../fixtures/authoring/sufficient.mjs';
import { createResearchPacket, researchStageInputs, admitResearchStage } from '../../src/research/contract.js';
import { materializeSourceEvidence } from '../../src/authoring/sourceEvidence.mjs';
import { collectMapAuthoring, compileMapSemantics, applyMapLayouts } from '../../src/authoring/mapAuthoring.js';
import { validateModel } from '../../src/contract/index.js';

const root = new URL('../../', import.meta.url).pathname;
const has = code => error => error.diagnostics?.some(row => row.code === code);
const submit = (packet, stageId, payload) => admitResearchStage(contract, packet, { schemaVersion: 2, contractVersion: 2, stageId, attempt: 1,
  inputs: researchStageInputs(packet, stageId), status: 'accepted', payload, gaps: [] });
async function compile(packet) {
  const author = (await import('data:text/javascript,' + encodeURIComponent(sufficientAuthorSource(packet)))).default;
  const definition = collectMapAuthoring(author);
  const evidence = await materializeSourceEvidence(packet.sources, { repositories: { 'https://github.com/locus-forge/locus-map': { root } } });
  return { definition, evidence, ...compileMapSemantics(definition, packet, contract, evidence) };
}

test('один содержательный вопрос проходит R0–R7 и .mjs без второго вида или фиктивной трассы', async () => {
  const packet = admitSufficient(sufficientPayloads());
  const result = await compile(packet);
  assert.equal(packet.readerTasks.length, 1); assert.equal(packet.readerTasks[0].kind, 'distinction');
  assert.equal(result.model.nodes.length, 1); assert.equal(result.chain.views.length, 1);
  assert.deepEqual(result.chain.links, []);
  assert.equal(applyMapLayouts(result.definition, result.model, result.chain).views.length, 1);
});

test('явные существующие структурные профили проходят тот же одновидовый путь', async () => {
  for (const presentationProfile of ['c4-2b']) {
    const result = await compile(admitSufficient(sufficientPayloads({ family: 'component', presentationProfile })));
    assert.equal(result.model.schemaVersion, 2);
    assert.equal(result.model.presentationProfile, presentationProfile);
    assert.equal(result.chain.schemaVersion, 3);
    assert.equal(applyMapLayouts(result.definition, result.model, result.chain).views[0].presentationProfile, presentationProfile);
  }
  const retired = sufficientPayloads({ family: 'component', presentationProfile: 'compact-b-structure-v1' });
  const before = admitSufficient(retired, 'R5');
  const refused = submit(before, 'R6', retired.R6);
  assert.equal(refused.accepted, false);
  assert.ok(refused.diagnostics.some(row => row.code === 'PROFILE_RETIRED'));
});

test('число заданий следует вопросу: шесть допустимы, пустой и технически избыточный список отказывают', () => {
  const payloads = sufficientPayloads(), base = payloads.R0.readerTasks[0];
  const tasks = Array.from({ length: 6 }, (_, index) => ({ ...base, id: `question-${index}`, question: `${base.question} Различие ${index + 1}.` }));
  payloads.R0.readerTasks = tasks;
  payloads.R5.answerKey = tasks.map(task => ({ ...payloads.R5.answerKey[0], taskId: task.id }));
  payloads.R6.projection.readerTasks = tasks;
  payloads.R6.projection.answerKey = payloads.R5.answerKey;
  payloads.R6.projection.coverage = tasks.map(task => ({ ...payloads.R6.projection.coverage[0], taskId: task.id }));
  payloads.R6.projection.views[0].readerTaskIds = tasks.map(task => task.id);
  assert.equal(admitSufficient(payloads).readerTasks.length, 6);
  for (const count of [0, contract.limits.maxArrayItems + 1]) {
    const rows = Array.from({ length: count }, (_, index) => ({ ...base, id: `q-${index}` }));
    assert.equal(submit(createResearchPacket(contract), 'R0', { ...payloads.R0, readerTasks: rows }).accepted, false);
  }
});

test('сценарное авторство сохраняет роли, обе альтернативы и связанный направленный путь', async () => {
  const payloads = sufficientPayloads({ scenario: true }), packet = admitSufficient(payloads);
  const result = await compile(packet);
  assert.equal(result.model.schemaVersion, 2); assert.equal(result.chain.schemaVersion, 3);
  assert.equal(result.model.presentationProfile, 'compact-b-scenario-candidate-v1');
  assert.equal(result.model.nodes.length, 4); assert.equal(result.model.edges.length, 3);
  assert.deepEqual(result.model.nodes.map(({ id, kind, technical }) => [id, kind, technical.presentation]),
    payloads.R6.projection.components.map(({ id, kind, technical }) => [id, kind, technical.presentation]));
  assert.deepEqual(result.model.edges.filter(edge => edge.from === 'gate').map(edge => edge.condition), ['условие выполнено', 'условие не выполнено']);
  assert.equal(packet.projection.readerTasks[0].edges.length, 2);
  const before = admitSufficient(payloads, 'R5');
  for (const edges of [[], ['gate-yes', 'gate-no']]) {
    const bad = structuredClone(payloads.R6); bad.projection.readerTasks[0].edges = edges;
    assert.ok(submit(before, 'R6', bad).diagnostics.some(row => row.code === 'INVALID_TRACE_PATH'));
  }
});

test('R6 не вводит executionRole и отказывает C4 type, неподдержанному семейству и неполному покрытию', () => {
  const payloads = sufficientPayloads({ scenario: true }), before = admitSufficient(payloads, 'R5');
  for (const [code, mutate] of [
    ['UNSUPPORTED_EXECUTION_ROLE', p => { p.components[0].technical.executionRole = 'independent-command'; }],
    ['SCENARIO_C4_CONFLICT', p => { p.components.find(node => node.kind === 'action').technical.type = 'Component'; }],
    ['SCENARIO_FAMILY', p => { p.views[0].family = 'component'; }],
    ['REQUIRED_MEANING_MISSING', p => { p.coverage[0].factIds = []; }],
  ]) {
    const input = structuredClone(payloads.R6); mutate(input.projection);
    const preservedInput = JSON.stringify(input), result = submit(before, 'R6', input);
    assert.equal(result.accepted, false, code);
    assert.ok(result.diagnostics.some(row => row.code === code), JSON.stringify(result.diagnostics));
    assert.equal(JSON.stringify(input), preservedInput, 'Отказ сохраняет исходный материал, включая неподдержанное поле');
  }
});

test('.mjs не подменяет роль, текст, направление или условие до размещения', async () => {
  const packet = admitSufficient(sufficientPayloads({ scenario: true }));
  const result = await compile(packet);
  const native = structuredClone(result.model); native.nodes[0].technical.executionRole = 'independent-command';
  assert.equal(validateModel(native).valid, true, 'Существующий model owner допускает технические метаданные; нужная граница находится в авторстве');
  for (const [code, mutate] of [
    ['NODE_PACKET_DRIFT', d => { d.nodes[0].technical.executionRole = 'independent-command'; }],
    ['NODE_PACKET_DRIFT', d => { d.nodes[0].label = 'Подменённое название'; }],
    ['EDGE_PACKET_DRIFT', d => { [d.edges[0].from, d.edges[0].to] = [d.edges[0].to, d.edges[0].from]; }],
    ['EDGE_PACKET_DRIFT', d => { d.edges.find(edge => edge.condition).condition = 'Условие потеряно'; }],
  ]) {
    const changed = await compile(packet); mutate(changed.definition);
    for (const view of changed.definition.views) view.arrange = () => { throw new Error('Геометрия не должна запускаться'); };
    assert.throws(() => compileMapSemantics(changed.definition, packet, contract, changed.evidence), has(code));
  }
});

test('каждая из шести существующих ролей проходит исследование и модель без C4 type', async () => {
  for (const role of ['action', 'artifact', 'store', 'service', 'decision', 'outcome']) {
    const result = await compile(admitSufficient(sufficientPayloads({ scenario: true, role })));
    assert.equal(result.model.nodes[0].kind, role);
    assert.equal(Object.hasOwn(result.model.nodes[0].technical, 'type'), false);
  }
});

function disjointProfiles(rootProfile, detailProfile, detailKind = 'artifact') {
  const payloads = sufficientPayloads({ presentationProfile: rootProfile });
  payloads.R0.request.delivery.navigation = true;
  if (rootProfile === 'compact-b-scenario-candidate-v1') {
    payloads.R2.components[0].kind = 'action';
    const node = payloads.R6.projection.components[0]; node.kind = 'action';
    node.technical.presentation = 'scenario-candidate-v1'; delete node.technical.type;
  }
  const scenario = detailProfile === 'compact-b-scenario-candidate-v1';
  const node = { id: 'detail-node', kind: detailKind, label: 'Деталь', status: 'current', body: 'Дополнительное условие.', sourceIds: ['fixture-source'],
    technical: { presentation: scenario ? 'scenario-candidate-v1' : 'explained-v4', language: 'ru', responsibility: 'Дополнительное условие.',
      ...(scenario ? {} : { type: detailKind === 'artifact' ? 'Artifact' : 'Component' }) } };
  payloads.R2.components.push({ id: node.id, kind: node.kind, description: node.body, status: node.status, sourceIds: node.sourceIds });
  payloads.R3.depth.push({ componentId: node.id, decision: 'keep', reason: 'Проверить непересекающиеся виды.', stopWhen: 'Профиль принят либо явно отклонён.' });
  payloads.R4.facts.push({ id: 'fact-detail', claim: node.body, componentIds: [node.id], sourceIds: node.sourceIds });
  payloads.R5.answerKey[0].factIds.push('fact-detail');
  const p = payloads.R6.projection;
  p.components.push(node);
  p.views.push({ ...p.views[0], id: 'detail', level: 'detail', presentationProfile: detailProfile, nodeIds: [node.id], maxNodes: 1 });
  p.links.push({ fromViewId: 'overview', trigger: 'admission', toViewId: 'detail' });
  p.thresholds.views.detail = { crossingPairs: 0 };
  p.coverage[0].factIds.push('fact-detail');
  p.coverage[0].surfaces.push({ viewId: 'detail', kind: 'node', id: node.id, access: 'canvas' });
  p.dispositions.push({ kind: 'component', id: node.id, decision: 'disclose', reason: 'Деталь доступна переходом.' },
    { kind: 'fact', id: 'fact-detail', decision: 'disclose', reason: 'Условие показано в достижимой детали.' });
  return payloads;
}

test('R6 проверяет всю модель в корневом профиле, включая узлы только в деталях', async () => {
  for (const [rootProfile, detailProfile, detailKind, code] of [
    ['compact-b-scenario-candidate-v1', 'c4-2b', 'artifact', 'PROFILE_MARKER_MISMATCH'],
    ['c4-2b', 'compact-b-scenario-candidate-v1', 'artifact', 'PROFILE_MARKER_MISMATCH'],
    ['compact-b-structure-v1', 'c4-2b', 'action', 'PROFILE_RETIRED'],
  ]) {
    const payloads = disjointProfiles(rootProfile, detailProfile, detailKind);
    const result = submit(admitSufficient(payloads, 'R5'), 'R6', payloads.R6);
    assert.equal(result.accepted, false);
    assert.ok(result.diagnostics.some(row => row.code === code), JSON.stringify(result.diagnostics));
    if (code === 'PROFILE_MARKER_MISMATCH') {
      assert.ok(result.diagnostics.every(row => row.path.startsWith('/projection/components/')));
    }
  }
  const c4Ref = disjointProfiles('c4-2b', 'c4-2b');
  const result = await compile(admitSufficient(c4Ref));
  assert.equal(result.model.presentationProfile, 'c4-2b');
  assert.equal(result.model.nodes.length, 2);
  assert.equal(result.chain.views[1].presentationProfile, 'c4-2b');
  const scenarioResult = await compile(admitSufficient(disjointProfiles('compact-b-scenario-candidate-v1', 'compact-b-scenario-candidate-v1')));
  assert.equal(scenarioResult.model.presentationProfile, 'compact-b-scenario-candidate-v1');
});
