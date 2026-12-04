import scenarioFixture from '../scenario.json' with { type: 'json' };
// Синтетические передачи для проверки продукта; reviewer здесь не является настоящей модельной рецензией.
import { readFileSync } from 'node:fs';
import { createResearchPacket, researchStageInputs, admitResearchStage } from '../../../src/research/contract.js';
import { fixtureRevision } from '../../research/fixtures.mjs';

export const sufficientContract = JSON.parse(readFileSync(new URL('../../../skills/locus-map-research/references/stages.json', import.meta.url), 'utf8'));
export const sufficientRevision = fixtureRevision;
export function sufficientPayloads({ scenario = false, family = 'semantic', presentationProfile, role = 'action' } = {}) {
  const components = scenario ? [
    ['input', role, 'Тестовый вход', 'Значение передаётся на проверку.'],
    ['gate', 'decision', 'Условие', 'Условие выбирает один из двух исходов.'],
    ['yes', 'outcome', 'Принято', 'Разрешённый исход.'],
    ['no', 'outcome', 'Отклонено', 'Отклонённый исход.'],
  ].map(([id, kind, label, body]) => ({ id, kind, label, body, status: 'current', sourceIds: ['fixture-source'],
    technical: { presentation: 'scenario-candidate-v1', language: 'ru', responsibility: body } })) : [{
    id: 'admission', kind: 'component', label: 'Допуск авторства', status: 'current', sourceIds: ['fixture-source'],
    body: 'Авторство требует независимого принятия исследования.',
    technical: { presentation: 'explained-v4', type: 'Component', language: 'ru', responsibility: 'Авторство требует независимого принятия исследования.' },
  }];
  const relations = scenario ? [
    { id: 'input-gate', from: 'input', to: 'gate', kind: 'data', action: 'передаёт значение' },
    { id: 'gate-yes', from: 'gate', to: 'yes', kind: 'decision', action: 'разрешает', condition: 'условие выполнено' },
    { id: 'gate-no', from: 'gate', to: 'no', kind: 'decision', action: 'отказывает', condition: 'условие не выполнено' },
  ].map(edge => ({ ...edge, status: 'current', sourceIds: ['fixture-source'] })) : [];
  const tasks = scenario ? [
    { id: 'result-path', kind: 'trace', question: 'Как вход доходит до разрешённого исхода?' },
    { id: 'branch', kind: 'distinction', question: 'Чем различаются исходы условия?' },
  ] : [{ id: 'admission-question', kind: 'distinction', question: 'Когда авторство разрешено, а когда требуется возврат?' }];
  const source = { id: 'fixture-source', type: 'repository', repository: 'https://github.com/locus-forge/locus-map', revision: sufficientRevision,
    path: scenario ? 'src/contract/presentationProfile.js' : 'src/authoring/mapAuthoring.js', lines: { start: 1, end: scenario ? 31 : 145 } };
  const facts = components.map(node => ({ id: `fact-${node.id}`, claim: node.technical.responsibility, componentIds: [node.id], sourceIds: ['fixture-source'] }));
  const answerKey = tasks.map(task => ({ taskId: task.id, answer: task.kind === 'trace' ? 'Вход поступает в gate; выполненное условие ведёт к yes.'
    : scenario ? 'Выполненное условие ведёт к yes; невыполненное — к no.' : 'Независимое принятие исследования разрешает авторство; открытое обязательное замечание требует возврата.',
    factIds: facts.map(fact => fact.id), relationIds: relations.map(edge => edge.id), sourceIds: ['fixture-source'],
    dangerousInferences: scenario ? ['Невыполненное условие тоже ведёт к yes.'] : ['Структурный допуск заменяет независимое принятие.'] }));
  const view = { id: 'overview', title: scenario ? 'Сценарный пример допуска' : 'Граница авторства', question: tasks[0].question, family,
    nodeIds: components.map(node => node.id), edgeIds: relations.map(edge => edge.id), claimIds: [], readerTaskIds: tasks.map(task => task.id),
    maxNodes: components.length, level: 'overview', readingOrder: 'Слева направо', placementIntent: 'Один достаточный обзор.',
    ...(scenario ? { presentationProfile: 'compact-b-scenario-candidate-v1' } : presentationProfile ? { presentationProfile } : {}) };
  return {
    R0: { request: { verbatim: scenario ? 'Покажи направление проверки и две альтернативы её исхода.' : 'Покажи условие допуска авторства.',
      audience: 'Читатель тестового примера', decision: 'Проверить сохранение смысла при авторстве.', scopeIn: ['Синтетический пример'], scopeOut: ['Истинность поведения внешнего ML-проекта'], language: 'ru', sourceAccess: ['Локальная тестовая ревизия'],
      delivery: { surfaces: ['interactive-bundle'], viewport: { width: 1440, height: 900 }, cards: true, navigation: false, assistance: 'none' },
      sourceScope: [{ type: 'repository', identity: source.repository, revision: source.revision, path: source.path }] }, readerTasks: tasks },
    R1: { project: { purpose: 'Синтетическая проверка договора, не свидетельство запуска внешнего проекта.', repositoryType: 'Тестовый пример', entrypoints: [source.path], tests: ['tests/authoring'], configuration: ['package.json'], exclusions: ['Внешнее исполнение'] }, sources: [source] },
    R2: { components: components.map(({ id, kind, body, status, sourceIds }) => ({ id, kind, description: body, status, sourceIds })) },
    R3: { questions: [{ id: 'meaning', question: tasks[0].question, why: 'Сохранить направление и существенные ограничения.', stopWhen: 'Все выбранные факты имеют доступную поверхность.', componentIds: components.map(node => node.id) }],
      depth: components.map(node => ({ componentId: node.id, decision: 'keep', reason: 'Факт задан синтетическим примером.', stopWhen: 'Проверен перенос факта в проекцию.' })) },
    R4: { sources: [], facts, gaps: [] },
    R5: { relations, claims: [], answerKey },
    R6: { projection: { revision: 1, components, relations, claims: [], views: [view], links: [],
      readerTasks: tasks.map(task => task.kind === 'trace' ? { ...task, views: ['overview'], edges: ['input-gate', 'gate-yes'] } : task), answerKey,
      thresholds: { schemaVersion: 1, views: { overview: { crossingPairs: 100, forks: 100, ...(scenario ? { 'trace.result-path.crossings': 100 } : {}) } }, exceptions: [] },
      coverage: tasks.map(task => ({ taskId: task.id, factIds: facts.map(fact => fact.id), relationIds: relations.map(edge => edge.id), surfaces: components.map(node => ({ viewId: 'overview', kind: 'node', id: node.id, access: 'canvas' })).concat(relations.map(edge => ({ viewId: 'overview', kind: 'edge', id: edge.id, access: 'canvas' }))) })),
      dispositions: components.map(node => ({ kind: 'component', id: node.id })).concat(facts.map(fact => ({ kind: 'fact', id: fact.id })), relations.map(edge => ({ kind: 'relation', id: edge.id }))).map(item => ({ ...item, decision: 'include', reason: 'Смысл показан на единственном корневом виде.' })) } },
    R7: { review: { reviewerId: 'synthetic-reviewer', authorIds: ['synthetic-author'], truthAccepted: true, frameAccepted: true, sketchAccepted: true, status: 'accepted', findings: [], checkedSourceIds: ['fixture-source'] } },
  };
}

export function admitSufficient(payloads, until = 'R7') {
  let packet = createResearchPacket(sufficientContract);
  for (const { id } of sufficientContract.stages) {
    const result = admitResearchStage(sufficientContract, packet, { schemaVersion: 2, contractVersion: 2, stageId: id, attempt: 1,
      inputs: researchStageInputs(packet, id), status: 'accepted', payload: payloads[id], gaps: [] });
    if (!result.accepted) throw new Error(JSON.stringify(result.diagnostics));
    packet = result.packet;
    if (id === until) return packet;
  }
  return packet;
}

export function sufficientAuthorSource(packet, { id = 'sufficient-view' } = {}) {
  const p = packet.projection;
  const nodes = p.components.map(({ sourceIds, ...node }) => ({ ...node, evidence: sourceIds }));
  const edges = p.relations.map(({ action, sourceIds, ...edge }) => ({ ...edge, label: action, evidence: sourceIds }));
  const views = p.views.map(({ level, readingOrder, placementIntent, ...view }) => view);
  const scenario = p.views[0].presentationProfile === 'compact-b-scenario-candidate-v1';
  return `export default function(map) {
map.diagram(${JSON.stringify({ id, title: p.views[0].title, description: 'Синтетическая проверка авторства и сохранения.', rootViewId: p.views[0].id })});
for (const node of ${JSON.stringify(nodes)}) map.node(node);
for (const edge of ${JSON.stringify(edges)}) map.edge(edge);
for (const view of ${JSON.stringify(views)}) map.view({...view, ...(['semantic','decision'].includes(view.family) ? {arrange:({nodes,layout})=>{
return ${scenario} && view.nodeIds.includes('gate') ? layout.column({input:nodes.input,gate:nodes.gate,outcomes:layout.row({yes:nodes.yes,no:nodes.no},{gap:220})},{gap:180}) : layout.row(nodes);
}} : {})});
for (const link of ${JSON.stringify(p.links)}) map.link(link);
}\n`;
}

// Малый граф для проверки профиля/формата; это не предметная демонстрация проекта.
export function minimalScenarioModel() { return structuredClone(scenarioFixture); }
