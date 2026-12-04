import test from 'node:test';
import assert from 'node:assert/strict';
import {
  startCompactAdmission,
  admitCompactResponse,
  admitCompactUnits,
} from '../../scripts/lib/workflow/compact-admission.mjs';
import { contract, unitFixtures } from './fixtures.mjs';
import {
  compactInput,
  physical,
  researchResponse,
  reviewResponse,
  buildResponse,
  readerResponse,
  assessmentResponse,
  throughReview,
} from './compact-fixtures.mjs';
test('single route admits the complete domain research in five physical duties', () => {
  const input = compactInput();
  let state = throughReview(input);
  assert.deepEqual(state.packet.completedStages, ['R0', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7']);
  state = admitCompactResponse(contract, input, state, 'authorBuild', buildResponse(input, state));
  state = admitCompactResponse(contract, input, state, 'reader', readerResponse(input, state));
  state = admitCompactResponse(contract, input, state, 'assessor', assessmentResponse(state));
  assert.equal(state.route.status, 'candidate');
  assert.equal(state.route.researchRounds, 1);
  assert.equal(state.route.outputCorrections, 0);
});
test('grouped research rejects skipped stages, foreign revisions and changed coordinator conditions', () => {
  const input = compactInput(),
    state = startCompactAdmission(contract),
    good = researchResponse(input, state);
  const skipped = structuredClone(good);
  skipped.payload.stages.splice(1, 1);
  assert.throws(() => admitCompactResponse(contract, input, state, 'research', skipped), /COMPACT_STAGES/);
  assert.throws(
    () => admitCompactResponse(contract, input, state, 'research', { ...good, researchRevision: 2 }),
    /COMPACT_RESPONSE/,
  );
  const changed = structuredClone(good);
  changed.payload.stages[0].payload.request.verbatim = 'Another request';
  assert.throws(() => admitCompactResponse(contract, input, state, 'research', changed), /FRAME_MISMATCH/);
});
test('late research return invalidates dependent work and unchanged repeat stops', () => {
  const input = compactInput();
  input.limits.maxResearchRounds = 4;
  let state = throughReview(input);
  state = admitCompactResponse(contract, input, state, 'authorBuild', buildResponse(input, state));
  state = admitCompactResponse(contract, input, state, 'reader', readerResponse(input, state));
  state = admitCompactResponse(contract, input, state, 'assessor', physical(state, 'assessor', {}, 'revise', 'R6'));
  assert.equal(state.route.stage, 'research');
  assert.equal(state.packet.review, null);
  assert.equal(state.reader, null);
  assert.equal(state.packet.completedStages.at(-1), 'R5');
  state = admitCompactResponse(contract, input, state, 'research', researchResponse(input, state));
  state = admitCompactResponse(contract, input, state, 'sourceReviewer', reviewResponse(input, state));
  state = admitCompactResponse(contract, input, state, 'authorBuild', buildResponse(input, state));
  state = admitCompactResponse(contract, input, state, 'reader', readerResponse(input, state));
  state = admitCompactResponse(contract, input, state, 'assessor', physical(state, 'assessor', {}, 'revise', 'R6'));
  assert.equal(state.route.status, 'incomplete');
  assert.equal(state.route.reason, 'no_progress');
  assert.equal(state.route.revision, state.packet.revision);
  assert.equal(state.route.researchRounds, 2);
});
test('presentation correction consumes global O, preserves R7 and clears first answers', () => {
  const input = compactInput();
  let state = throughReview(input);
  state = admitCompactResponse(contract, input, state, 'authorBuild', buildResponse(input, state));
  state = admitCompactResponse(contract, input, state, 'reader', readerResponse(input, state));
  const packet = state.packet;
  state = admitCompactResponse(
    contract,
    input,
    state,
    'assessor',
    physical(state, 'assessor', {}, 'revise', 'authorBuild'),
    { observedBuild: { elements: [{ x: 1 }] } },
  );
  assert.equal(state.packet, packet);
  assert.equal(state.reader, null);
  assert.equal(state.route.outputCorrections, 1);
  state = admitCompactResponse(contract, input, state, 'authorBuild', buildResponse(input, state));
  state = admitCompactResponse(contract, input, state, 'reader', readerResponse(input, state));
  state = admitCompactResponse(
    contract,
    input,
    state,
    'assessor',
    physical(state, 'assessor', {}, 'revise', 'authorBuild'),
    { observedBuild: { elements: [{ x: 2 }] } },
  );
  assert.equal(state.route.reason, 'output_correction_limit');
});
test('author semantic return is allowed; mechanical stop and invalid target do not retry', () => {
  const input = compactInput(),
    state = throughReview(input);
  const revised = admitCompactResponse(
    contract,
    input,
    state,
    'authorBuild',
    physical(state, 'authorBuild', {}, 'revise', 'R5'),
  );
  assert.equal(revised.route.restartAt, 'R5');
  assert.equal(revised.route.researchRounds, 2);
  const stopped = admitCompactResponse(
    contract,
    input,
    state,
    'authorBuild',
    physical(state, 'authorBuild', {}, 'blocked'),
  );
  assert.equal(stopped.route.status, 'incomplete');
  assert.equal(stopped.route.outputCorrections, 0);
  assert.throws(
    () =>
      admitCompactResponse(
        contract,
        input,
        state,
        'authorBuild',
        physical(state, 'authorBuild', {}, 'revise', 'authorBuild'),
      ),
    /COMPACT_RETURN/,
  );
});
test('full incorrect reader answer reaches separate assessor; missing or blank answer refuses', () => {
  const input = compactInput();
  let state = throughReview(input);
  state = admitCompactResponse(contract, input, state, 'authorBuild', buildResponse(input, state));
  const wrong = readerResponse(input, state);
  wrong.payload.answers[0].answer = 'A clearly wrong claim, to be judged separately.';
  const next = admitCompactResponse(contract, input, state, 'reader', wrong);
  assert.equal(next.route.stage, 'assessor');
  const blank = structuredClone(wrong);
  blank.payload.answers[0].answer = ' ';
  assert.throws(() => admitCompactResponse(contract, input, state, 'reader', blank), /COMPACT_FIRST_ANSWERS/);
  const missing = structuredClone(wrong);
  missing.payload.answers.pop();
  assert.throws(() => admitCompactResponse(contract, input, state, 'reader', missing), /COMPACT_FIRST_ANSWERS/);
  assert.throws(
    () => admitCompactResponse(contract, input, state, 'reader', physical(state, 'reader', {}, 'revise', 'R0')),
    /COMPACT_RETURN/,
  );
  const bad = assessmentResponse(next);
  bad.payload.results[0].correct = false;
  assert.throws(() => admitCompactResponse(contract, input, next, 'assessor', bad), /COMPACT_ASSESSMENT/);
});
test('parallel R4 barrier validates all values then selects blocked or earliest domain return', () => {
  const input = compactInput('parallel');
  let state = startCompactAdmission(contract);
  state = admitCompactResponse(contract, input, state, 'research', researchResponse(input, state));
  const units = state.route.units;
  assert.ok(units.length >= 2, 'This barrier case needs several independently assigned units.');
  const values = unitFixtures(input, { packet: state.packet, researchRevision: state.route.revision }).map((value) => ({
    unitId: value.unitId,
    response: physical(state, 'R4', { ...value.response.payload, answers: value.answers }),
  }));
  let next = admitCompactUnits(contract, input, state, values);
  assert.equal(next.route.stage, 'synthesis');
  next = admitCompactResponse(contract, input, next, 'synthesis', researchResponse(input, next));
  assert.equal(next.route.stage, 'sourceReviewer');
  const revised = values.map((value, index) => ({
    unitId: value.unitId,
    response: physical(state, 'R4', {}, 'revise', index ? 'R1' : 'R3'),
  }));
  const returned = admitCompactUnits(contract, input, state, revised);
  assert.equal(returned.route.restartAt, 'R1');
  const blocked = structuredClone(revised);
  blocked[0].response = physical(state, 'R4', {}, 'blocked');
  assert.equal(admitCompactUnits(contract, input, state, blocked).route.reason, 'unit_blocked');
  const malformed = structuredClone(blocked);
  malformed[1].response.extra = true;
  assert.throws(() => admitCompactUnits(contract, input, state, malformed), /COMPACT_RESPONSE/);
  assert.throws(() => admitCompactUnits(contract, input, state, values.concat(values[0])), /COMPACT_UNIT_COVERAGE/);
});

test('early research revision, finite research limit and partial R4 group remain distinct refusals', () => {
  const input = compactInput();
  const state = startCompactAdmission(contract);
  const early = physical(state, 'R0', { stages: [] }, 'revise', 'R0');
  const next = admitCompactResponse(contract, input, state, 'research', early);
  assert.equal(next.route.researchRounds, 2);
  assert.deepEqual(next.packet.completedStages, []);
  const last = admitCompactResponse(contract, input, next, 'research', {
    ...early,
    researchRevision: next.route.revision,
    gaps: [{ id: 'different', owner: 'R0', reason: 'A distinct unresolved input.' }],
  });
  assert.equal(last.route.reason, 'research_round_limit');
  const parallel = compactInput('parallel');
  const group = admitCompactResponse(contract, parallel, state, 'research', researchResponse(parallel, state));
  const values = group.route.units.map((unit) => ({ unitId: unit.id, response: physical(group, 'R4', {}, 'blocked') }));
  assert.throws(() => admitCompactUnits(contract, parallel, group, values.slice(1)), /COMPACT_UNIT_COVERAGE/);
  assert.throws(
    () => admitCompactResponse(contract, parallel, group, 'synthesis', physical(group, 'R6', { stages: [] })),
    /COMPACT_ORDER/,
  );
});
test('conflicting accepted source catalogs cannot bypass a full R4 barrier', () => {
  const input = compactInput('parallel');
  const state = startCompactAdmission(contract);
  const group = admitCompactResponse(contract, input, state, 'research', researchResponse(input, state));
  const values = unitFixtures(input, { packet: group.packet, researchRevision: group.route.revision }).map((value) => ({
    unitId: value.unitId,
    response: physical(group, 'R4', { ...value.response.payload, answers: value.answers }),
  }));
  values[0].response.payload.sources = [{ ...group.packet.sources[0], lines: { start: 2, end: 74 } }];
  assert.throws(() => admitCompactUnits(contract, input, group, values));
});

test('composition progress ignores native bookkeeping while retaining geometry and bindings', () => {
  const input = compactInput();
  input.limits.maxOutputCorrections = 4;
  const scene = (suffix, x, seed) => ({
    main: {
      elements: [
        {
          id: 'box' + suffix,
          type: 'rectangle',
          x,
          y: 0,
          width: 100,
          height: 60,
          seed,
          version: seed,
          updated: seed,
          boundElements: [{ id: 'label' + suffix, type: 'text' }],
        },
        {
          id: 'label' + suffix,
          type: 'text',
          x: 5,
          y: 5,
          width: 80,
          height: 20,
          text: 'Same label',
          containerId: 'box' + suffix,
          seed,
          versionNonce: seed,
        },
      ],
    },
  });
  function correction(state, observedBuild, reason) {
    state = admitCompactResponse(contract, input, state, 'authorBuild', buildResponse(input, state));
    state = admitCompactResponse(contract, input, state, 'reader', readerResponse(input, state));
    const value = physical(state, 'assessor', {}, 'revise', 'authorBuild');
    value.gaps[0].reason = reason;
    return admitCompactResponse(contract, input, state, 'assessor', value, { observedBuild });
  }
  const first = correction(throughReview(input), scene('a', 0, 1), 'Separate the two boxes.');
  const repeated = correction(first, scene('b', 0, 999), 'The same boxes still need separation.');
  assert.equal(repeated.route.reason, 'no_progress');
  const changed = correction(first, scene('c', 100, 999), 'The same boxes still need separation.');
  assert.equal(changed.route.status, 'running');
  assert.equal(changed.route.outputCorrections, 2);
});
