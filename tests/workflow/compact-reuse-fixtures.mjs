/** Domain-only origin doubles. These are never native execution or source-access proof. */
import { preparedCompactInput, researchResponse, physical } from './compact-fixtures.mjs';
import { accepted, contract, payloadFixture, unitFixtures } from './fixtures.mjs';
import {
  startCompactAdmission,
  admitCompactResponse,
  admitCompactStage,
  admitCompactUnits,
} from '../../scripts/lib/workflow/compact-admission.mjs';
import { compactCallResult } from '../../scripts/lib/workflow/compact-route.mjs';

function recordEvent(events, duty, unitId, proposal, before, after) {
  const callId = 'call-' + String(events.length + 1).padStart(4, '0');
  events.push({
    before,
    after,
    event: { duty, unitId, response: compactCallResult(proposal) },
    verified: compactCallResult(proposal),
    call: {
      callId,
      childSessionId: 'synthetic-child-' + callId,
      end: {
        answerArtifact: {
          runId: 'synthetic-origin',
          artifactId: callId,
          name: 'child-answer',
          sha256: 'synthetic-only',
        },
      },
    },
  });
}
// One complete parallel R4 barrier; `extend` may add facts to an assigned unit.
function admitUnitBarrier(input, state, events, extend = (value) => value) {
  const before = state;
  const values = unitFixtures(input, {
    packet: state.packet,
    researchRevision: state.route.revision,
  }).map((value, index) => {
    const { response, answers } = extend(value, state.route.units[index], index);
    return {
      unitId: value.unitId,
      response: physical(state, 'R4', { ...response.payload, answers }),
    };
  });
  const after = admitCompactUnits(contract, input, state, values);
  values.forEach((row, index) =>
    recordEvent(events, 'units', row.unitId, row.response, before, index === values.length - 1 ? after : before),
  );
  return after;
}
function admitResponse(input, state, events, duty, response) {
  const after = admitCompactResponse(contract, input, state, duty, response);
  recordEvent(events, duty, '', response, state, after);
  return after;
}
function origin(input, state, events) {
  return {
    native: {
      input,
      projectRoot: input.projectRoot,
      runId: 'synthetic-origin',
    },
    state,
    events,
  };
}
export function domainReuseOrigin(mode = 'single') {
  const input = preparedCompactInput(mode),
    events = [];
  let state = startCompactAdmission(contract);
  state = admitResponse(input, state, events, 'research', researchResponse(input, state));
  if (mode === 'parallel') {
    state = admitUnitBarrier(input, state, events);
    state = admitResponse(input, state, events, 'synthesis', researchResponse(input, state));
  }
  return origin(input, state, events);
}
/**
 * R7 returns the accepted R0–R6 to R4 and the second research round is accepted.
 * The domain keeps the first R4 catalog; the retried R4 adds one new source to it.
 */
export function retriedReuseOrigin(mode = 'single') {
  const first = domainReuseOrigin(mode),
    input = first.native.input,
    events = first.events;
  let state = admitResponse(
    input,
    first.state,
    events,
    'sourceReviewer',
    physical(first.state, 'R7', {}, 'revise', 'R4'),
  );
  const source = (prefix = '') => ({
    ...structuredClone(accepted.sources[0]),
    id: prefix + 'retry-source',
    path: 'src/authoring/mapAuthoring.js',
  });
  if (mode === 'parallel') {
    state = admitUnitBarrier(input, state, events, (value, unit, index) => {
      if (index) return value;
      const payload = value.response.payload;
      return {
        ...value,
        response: { ...value.response, payload: { ...payload, sources: payload.sources.concat([source(unit.resultPrefix)]) } },
      };
    });
    return origin(input, admitResponse(input, state, events, 'synthesis', researchResponse(input, state)), events);
  }
  // Incremental R4: kept facts stay in the catalog; this round adds only the new source.
  let packet = state.packet;
  const rows = ['R4', 'R5', 'R6'].map((stageId) => {
    const payload =
      stageId === 'R4'
        ? { sources: [source()], facts: [], gaps: [] }
        : payloadFixture(stageId, input, { packet, researchRevision: packet.revision });
    packet = admitCompactStage(contract, input, packet, stageId, payload);
    return { stageId, payload };
  });
  return origin(
    input,
    admitResponse(input, state, events, 'research', physical(state, 'R6', { stages: rows })),
    events,
  );
}
/**
 * The first R4 adds a source and a gap; R7 then returns to R2 or R3 and the second round is accepted.
 * The domain withdraws the whole first R4 catalog, so the retried R4 starts from the R1 sources.
 */
export function returnedReuseOrigin(mode = 'single', returnTo = 'R3') {
  const input = preparedCompactInput(mode),
    events = [];
  const source = (prefix = '') => ({
    ...structuredClone(accepted.sources[0]),
    id: prefix + 'first-round-source',
    path: 'src/authoring/mapAuthoring.js',
  });
  const gap = (prefix = '') => ({
    id: prefix + 'first-round-gap',
    owner: 'researcher',
    reason: 'A bounded fact that the first round left open.',
  });
  let state = startCompactAdmission(contract);
  if (mode === 'parallel') {
    state = admitResponse(input, state, events, 'research', researchResponse(input, state));
    state = admitUnitBarrier(input, state, events, (value, unit, index) => {
      if (index) return value;
      const payload = value.response.payload;
      return {
        ...value,
        response: {
          ...value.response,
          payload: {
            ...payload,
            sources: payload.sources.concat([source(unit.resultPrefix)]),
            gaps: payload.gaps.concat([gap(unit.resultPrefix)]),
          },
        },
      };
    });
    state = admitResponse(input, state, events, 'synthesis', researchResponse(input, state));
  } else {
    let packet = state.packet;
    const rows = researchResponse(input, state).payload.stages.map(({ stageId, payload }) => {
      const value =
        stageId === 'R4'
          ? { ...payload, sources: [source()], gaps: [gap()] }
          : ['R5', 'R6'].includes(stageId)
            ? payloadFixture(stageId, input, { packet, researchRevision: packet.revision })
            : payload;
      packet = admitCompactStage(contract, input, packet, stageId, value);
      return { stageId, payload: value };
    });
    state = admitResponse(input, state, events, 'research', physical(state, 'R6', { stages: rows }));
  }
  state = admitResponse(input, state, events, 'sourceReviewer', physical(state, 'R7', {}, 'revise', returnTo));
  state = admitResponse(input, state, events, 'research', researchResponse(input, state));
  if (mode === 'parallel') {
    state = admitUnitBarrier(input, state, events);
    state = admitResponse(input, state, events, 'synthesis', researchResponse(input, state));
  }
  return origin(input, state, events);
}
export function reuseCandidate(origin, through = 'R6', unitIds = []) {
  const input = structuredClone(origin.native.input);
  input.executionMode = 'verified-reuse';
  input.artifactRoot += '-new';
  input.reuse.selection = {
    origin: {
      projectRoot: origin.native.projectRoot,
      runId: origin.native.runId,
    },
    through,
    unitIds,
    edit: { target: '', unitIds: [], instruction: '' },
  };
  return input;
}
