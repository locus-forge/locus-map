import scenarioFixture from '../scenario.json' with { type: 'json' };
// Synthetic handoffs exercise the contract. No model reviewer runs here.
import { readFileSync } from 'node:fs';
import { createResearchPacket, researchStageInputs, admitResearchStage } from '../../../src/research/contract.js';
import { fixtureRevision } from '../../research/fixtures.mjs';

export const sufficientContract = JSON.parse(readFileSync(new URL('../../../skills/locus-map-research/references/stages.json', import.meta.url), 'utf8'));
export const sufficientRevision = fixtureRevision;
export function sufficientPayloads({ scenario = false, family = 'semantic', presentationProfile, role = 'action' } = {}) {
  const components = scenario ? [
    ['input', role, 'Test input', 'The value goes to the check.'],
    ['gate', 'decision', 'Condition', 'The condition selects one of two outcomes.'],
    ['yes', 'outcome', 'Accepted', 'Allowed outcome.'],
    ['no', 'outcome', 'Rejected', 'Rejected outcome.'],
  ].map(([id, kind, label, body]) => ({ id, kind, label, body, status: 'current', sourceIds: ['fixture-source'],
    technical: { presentation: 'scenario-candidate-v1', language: 'en', responsibility: body } })) : [{
    id: 'admission', kind: 'component', label: 'Authoring approval', status: 'current', sourceIds: ['fixture-source'],
    body: 'Authoring requires independent approval of the research.',
    technical: { presentation: 'explained-v4', type: 'Component', language: 'en', responsibility: 'Authoring requires independent approval of the research.' },
  }];
  const relations = scenario ? [
    { id: 'input-gate', from: 'input', to: 'gate', kind: 'data', action: 'sends the value' },
    { id: 'gate-yes', from: 'gate', to: 'yes', kind: 'decision', action: 'allows', condition: 'condition met' },
    { id: 'gate-no', from: 'gate', to: 'no', kind: 'decision', action: 'rejects', condition: 'condition not met' },
  ].map(edge => ({ ...edge, status: 'current', sourceIds: ['fixture-source'] })) : [];
  const tasks = scenario ? [
    { id: 'result-path', kind: 'trace', question: 'How does the input reach the accepted outcome?' },
    { id: 'branch', kind: 'distinction', question: 'How do the two branches differ?' },
  ] : [{ id: 'admission-question', kind: 'distinction', question: 'When can authoring proceed and when must research resume?' }];
  const source = { id: 'fixture-source', type: 'repository', repository: 'https://github.com/locus-forge/locus-map', revision: sufficientRevision,
    path: scenario ? 'src/contract/presentationProfile.js' : 'src/authoring/mapAuthoring.js', lines: { start: 1, end: scenario ? 31 : 145 } };
  const facts = components.map(node => ({ id: `fact-${node.id}`, claim: node.technical.responsibility, componentIds: [node.id], sourceIds: ['fixture-source'] }));
  const answerKey = tasks.map(task => ({ taskId: task.id, answer: task.kind === 'trace' ? 'The input reaches gate. A satisfied condition leads to yes.'
    : scenario ? 'The path leads to yes if the condition holds and no otherwise.' : 'Independent approval allows authoring. An unresolved required finding sends the work back.',
    factIds: facts.map(fact => fact.id), relationIds: relations.map(edge => edge.id), sourceIds: ['fixture-source'],
    dangerousInferences: scenario ? ['A failed condition also leads to yes.'] : ['Structural validation replaces independent approval.'] }));
  const view = { id: 'overview', title: scenario ? 'Approval scenario' : 'Authoring requirements', question: tasks[0].question, family,
    nodeIds: components.map(node => node.id), edgeIds: relations.map(edge => edge.id), claimIds: [], readerTaskIds: tasks.map(task => task.id),
    maxNodes: components.length, level: 'overview', readingOrder: 'Left to right', placementIntent: 'A single overview covers the whole case.',
    ...(scenario ? { presentationProfile: 'compact-b-scenario-candidate-v1' } : presentationProfile ? { presentationProfile } : {}) };
  return {
    R0: { request: { verbatim: scenario ? 'Show the direction of the check and both possible outcomes.' : 'Show when authoring may begin.',
      audience: 'Test fixture reader', decision: 'Check that authoring preserves meaning.', scopeIn: ['Synthetic example'], scopeOut: ['Behavior of an external ML project'], language: 'en', sourceAccess: ['Local test revision'],
      delivery: { surfaces: ['interactive-bundle'], viewport: { width: 1440, height: 900 }, cards: true, navigation: false, assistance: 'none' },
      sourceScope: [{ type: 'repository', identity: source.repository, revision: source.revision, path: source.path }] }, readerTasks: tasks },
    R1: { project: { purpose: 'This synthetic fixture tests the contract without running an external project.', repositoryType: 'Test fixture', entrypoints: [source.path], tests: ['tests/authoring'], configuration: ['package.json'], exclusions: ['External execution'] }, sources: [source] },
    R2: { components: components.map(({ id, kind, body, status, sourceIds }) => ({ id, kind, description: body, status, sourceIds })) },
    R3: { questions: [{ id: 'meaning', question: tasks[0].question, why: 'Preserve direction and relevant constraints.', stopWhen: 'The reader can find every selected fact.', componentIds: components.map(node => node.id) }],
      depth: components.map(node => ({ componentId: node.id, decision: 'keep', reason: 'The synthetic fixture supplies this fact.', stopWhen: 'The projection preserves the fact.' })) },
    R4: { sources: [], facts, gaps: [] },
    R5: { relations, claims: [], answerKey },
    R6: { projection: { revision: 1, components, relations, claims: [], views: [view], links: [],
      readerTasks: tasks.map(task => task.kind === 'trace' ? { ...task, views: ['overview'], edges: ['input-gate', 'gate-yes'] } : task), answerKey,
      thresholds: { schemaVersion: 1, views: { overview: { crossingPairs: 100, forks: 100, ...(scenario ? { 'trace.result-path.crossings': 100 } : {}) } }, exceptions: [] },
      coverage: tasks.map(task => ({ taskId: task.id, factIds: facts.map(fact => fact.id), relationIds: relations.map(edge => edge.id), surfaces: components.map(node => ({ viewId: 'overview', kind: 'node', id: node.id, access: 'canvas' })).concat(relations.map(edge => ({ viewId: 'overview', kind: 'edge', id: edge.id, access: 'canvas' }))) })),
      dispositions: components.map(node => ({ kind: 'component', id: node.id })).concat(facts.map(fact => ({ kind: 'fact', id: fact.id })), relations.map(edge => ({ kind: 'relation', id: edge.id }))).map(item => ({ ...item, decision: 'include', reason: 'The root view shows this information.' })) } },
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
map.diagram(${JSON.stringify({ id, title: p.views[0].title, description: 'Synthetic authoring and persistence test.', rootViewId: p.views[0].id })});
for (const node of ${JSON.stringify(nodes)}) map.node(node);
for (const edge of ${JSON.stringify(edges)}) map.edge(edge);
for (const view of ${JSON.stringify(views)}) map.view({...view, ...(['semantic','decision'].includes(view.family) ? {arrange:({nodes,layout})=>{
return ${scenario} && view.nodeIds.includes('gate') ? layout.column({input:nodes.input,gate:nodes.gate,outcomes:layout.row({yes:nodes.yes,no:nodes.no},{gap:220})},{gap:180}) : layout.row(nodes);
}} : {})});
for (const link of ${JSON.stringify(p.links)}) map.link(link);
}\n`;
}

// Small graph for profile and format checks only.
export function minimalScenarioModel() { return structuredClone(scenarioFixture); }
