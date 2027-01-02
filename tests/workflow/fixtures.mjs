import { readFile } from 'node:fs/promises';
import { buildAcceptedPacket, fixtureRevision } from '../research/fixtures.mjs';
import { MAP_ROLE_KEYS, mapResearchUnits, mapBuildDirectory } from '../../scripts/lib/workflow/route.mjs';
export const contract = JSON.parse(await readFile(new URL('../../skills/locus-map-research/references/stages.json', import.meta.url), 'utf8'));
export const accepted = buildAcceptedPacket(contract, fixtureRevision);
export function inputFixture() {
  return { schemaVersion: 3, contractVersion: 2, methodVersion: 'question-map-authoring-v2', request: accepted.request.verbatim,
    scopeIn: accepted.request.scopeIn, scopeOut: accepted.request.scopeOut, language: accepted.request.language, audience: accepted.request.audience, delivery: structuredClone(accepted.request.delivery),
    projectRoot: '/tmp/map-project', productRoot: '/tmp/map-product', artifactRoot: '/tmp/map-result', chromiumPath: '/tmp/chromium',
    sources: [{ type: 'repository', identity: 'https://github.com/locus-forge/locus-map', root: '/tmp/map-source', revision: fixtureRevision, path: '', originRoot: '', originPath: '' }],
    models: Object.fromEntries(MAP_ROLE_KEYS.map(role => [role, 'openai-codex/gpt-6.1-sol:high'])),
    limits: { maxResearchRounds: 2, maxOutputCorrections: 1, maxR4Units: 4 },
    childLimits: { timeoutMs: 120000, maxToolCalls: 200, maxTurns: 200 } };
}
export function budgetFixture() { return { concurrency: 1, totalAgents: 31, runtimeMs: 3600000, timeoutMs: 120000, toolCalls: 200, turns: 200 }; }
export function payloadFixture(stage, input, state) {
  const p = structuredClone(accepted);
  if ([2, 3, 4, 5].includes(input.instructions?.schemaVersion) && !input.multiViewFixture) {
    p.projection.views = p.projection.views.slice(0, 1);
    p.projection.links = [];
    delete p.projection.thresholds.views['admission-detail'];
  }
  if (stage === 'R0') return { request: { ...p.request, verbatim: input.request, audience: input.audience, language: input.language, scopeIn: input.scopeIn, scopeOut: input.scopeOut, delivery: input.delivery, sourceScope: input.sources.map(source => ({ type: source.type, identity: source.identity, revision: source.revision, path: source.type === 'repository' ? source.path : '' })) }, readerTasks: p.readerTasks };
  if (stage === 'R1') return { project: p.project, sources: p.sources };
  if (stage === 'R2') return { components: p.components };
  if (stage === 'R3') return { questions: p.questions, depth: p.depth.map(row => row.componentId === 'reader' ? { ...row, decision: 'keep' } : row) };
  if (stage === 'R5') return { relations: p.relations, claims: p.claims, answerKey: p.answerKey.map(row => ({ ...row, factIds: state.packet.facts.map(fact => fact.id) })) };
  if (stage === 'R6') return { projection: { ...p.projection, revision: state.packet.revision, answerKey: state.packet.answerKey, coverage: p.projection.coverage.map(row => ({ ...row, factIds: state.packet.facts.map(fact => fact.id) })), dispositions: p.projection.dispositions.filter(row => row.kind !== 'fact').concat(state.packet.facts.map(fact => ({ kind: 'fact', id: fact.id, decision: 'include', reason: 'Answers a required question.' }))) } };
  if (stage === 'R7') { const { inputs, revision, ...review } = p.review; return { review: { ...review, reviewerId: 'sourceReviewer', authorIds: ['planner', 'researcher'] } }; }
  if (stage === 'author') return { authorPath: input.artifactRoot + '/author/map.mjs' };
  if (stage === 'build') return { buildPath: mapBuildDirectory(input, state) + '/build.json', bundlePath: mapBuildDirectory(input, state) + '/map.locus-map.json', status: 'verified' };
  if (stage === 'mapReviewer') return { requestAccepted: true, imagesInspected: true, automaticChecksAccepted: true, findings: [] };
  throw new Error(`No payload for ${stage}`);
}
export function responseFixture(stage, input, state) {
  return { schemaVersion: 2, researchRevision: state.researchRevision, status: 'accepted', returnTo: '', payload: payloadFixture(stage, input, state), gaps: [] };
}
export function unitFixtures(input, state) {
  return mapResearchUnits(contract, input, state.packet).map(unit => {
    const facts = accepted.facts.filter(fact => fact.componentIds.includes(unit.id)).map(fact => ({ ...fact, id: unit.resultPrefix + fact.id }));
    return { unitId: unit.id, response: { schemaVersion: 2, researchRevision: state.researchRevision, status: 'accepted', returnTo: '', payload: { sources: [], facts, gaps: [] }, gaps: [] },
      answers: unit.questionIds.map(questionId => ({ questionId, factIds: facts.map(fact => fact.id), gapIds: [] })) };
  });
}
export function revised(state, returnTo) { return { schemaVersion: 2, researchRevision: state.researchRevision, status: 'revise', returnTo, payload: {}, gaps: [{ id: 'fix', owner: returnTo, reason: 'A concrete missing fact or output defect.' }] }; }
