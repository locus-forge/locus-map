import assert from 'node:assert/strict';
import { admitResearchStage, researchStageInputs } from '../../src/research/contract.js';
import {
  startCompactAdmission,
  admitCompactResponse,
  admitCompactUnits,
} from '../../scripts/lib/workflow/compact-admission.mjs';
import { compactAttemptDirectory } from '../../scripts/lib/workflow/compact-route.mjs';
import { mapResearchUnits, MAP_COMPACT_ROLE_KEYS } from '../../scripts/lib/workflow/route.mjs';
import { accepted, contract, inputFixture, payloadFixture, unitFixtures } from './fixtures.mjs';
import { currentCompactInstructions } from '../../scripts/lib/workflow/compact-instructions.mjs';
import { emptyCompactReuse } from '../../scripts/lib/workflow/compact-reuse.mjs';
export const compactInput = (mode) => ({
  ...inputFixture(),
  schemaVersion: 4,
  researchMode: mode ?? 'single',
  unitConcurrency: mode === 'parallel' ? 2 : 1,
  models: Object.fromEntries(MAP_COMPACT_ROLE_KEYS.map((role) => [role, 'openai-codex/gpt-6.1-sol:high'])),
});
// Domain/DSL test values only; native admission separately opens and checks the real method catalog.
export const preparedCompactInput = (mode) => ({
  ...compactInput(mode),
  schemaVersion: 5,
  executionMode: 'fresh',
  methods: [
    {
      id: 'fixture:method',
      path: '/fixture/method.md',
      duties: ['research', 'units', 'synthesis'],
      text: 'Метод тестовых данных.',
    },
  ],
  instructions: currentCompactInstructions(),
  reuse: emptyCompactReuse(),
});
export const physical = (state, at, payload, status = 'accepted', returnTo = '') => ({
  schemaVersion: 1,
  researchRevision: state.route.revision,
  at,
  status,
  returnTo,
  payload,
  gaps:
    status === 'accepted'
      ? []
      : [
          {
            id: 'repair',
            owner: returnTo || at,
            reason: 'A specific missing distinction.',
          },
        ],
  units: [],
});
export function researchResponse(input, state) {
  let packet = state.packet;
  const rows = [];
  const start =
    state.route.stage === 'synthesis'
      ? Math.max(5, Number(state.route.restartAt.slice(1)))
      : Number(state.route.restartAt.slice(1));
  const end = state.route.stage === 'research' && input.researchMode === 'parallel' ? 3 : 6;
  for (let i = start; i <= end; i++) {
    const stage = 'R' + i;
    const payload =
      stage === 'R4'
        ? { sources: [], facts: structuredClone(accepted.facts), gaps: [] }
        : payloadFixture(stage, input, {
            packet,
            researchRevision: packet.revision,
          });
    rows.push({ stageId: stage, payload });
    const admitted = admitResearchStage(contract, packet, {
      schemaVersion: 2,
      contractVersion: 2,
      stageId: stage,
      attempt: 1,
      inputs: researchStageInputs(packet, stage),
      status: 'accepted',
      payload,
      gaps: [],
    });
    assert.ok(admitted.accepted, JSON.stringify(admitted.diagnostics));
    packet = admitted.packet;
  }
  const response = physical(state, 'R' + end, { stages: rows });
  if (end === 3) response.units = mapResearchUnits(contract, input, packet);
  return response;
}
export function reviewResponse(input, state) {
  const payload = payloadFixture('R7', input, { packet: state.packet });
  payload.review.authorIds = ['researchAuthor'];
  return physical(state, 'R7', payload);
}
export function buildResponse(input, state) {
  const dir = compactAttemptDirectory(input, state.route);
  return physical(state, 'authorBuild', {
    authorPath: dir + '/author/map.mjs',
    buildPath: dir + '/builds/01/build.json',
    bundlePath: dir + '/builds/01/map.locus-map.json',
  });
}
export function readerResponse(input, state) {
  return physical(state, 'reader', {
    answers: state.packet.readerTasks.map((task) => ({
      taskId: task.id,
      answer: 'An independently recorded first answer.',
      viewport: input.delivery.viewport,
      zoom: 1,
      viewIds: [state.packet.projection.views[0].id],
      usedSurfaces: input.delivery.surfaces,
      assistance: [],
      uncertainty: '',
    })),
  });
}
export function assessmentResponse(state) {
  return physical(state, 'assessor', {
    results: state.packet.readerTasks.map((task) => ({
      taskId: task.id,
      correct: true,
      misconceptions: [],
      reason: 'The required distinction is supported by the answer.',
    })),
    findings: [],
  });
}
export function throughReview(input) {
  let state = startCompactAdmission(contract);
  state = admitCompactResponse(contract, input, state, 'research', researchResponse(input, state));
  return admitCompactResponse(contract, input, state, 'sourceReviewer', reviewResponse(input, state));
}
