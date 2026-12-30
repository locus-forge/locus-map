/** Deterministic domain evidence; the actual two-root model pair is required separately. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { domainReuseOrigin, retriedReuseOrigin, returnedReuseOrigin, reuseCandidate } from './compact-reuse-fixtures.mjs';
import { contract, unitFixtures } from './fixtures.mjs';
import {
  selectCompactReuse,
  applyCompactReuse,
  compactSubjectInputs,
  compactUnitInputs,
  compactRoleDependencies,
} from '../../scripts/lib/workflow/compact-reuse.mjs';
import {
  startCompactRoute,
  compactFreshUnits,
  compactUnitImports,
  advanceCompactUnits,
  compactImportRecord,
} from '../../scripts/lib/workflow/compact-route.mjs';
import { checkMapInput } from '../../scripts/lib/workflow/route.mjs';
import { admitCompactResponse, admitCompactUnits, startCompactAdmission } from '../../scripts/lib/workflow/compact-admission.mjs';
import { physical, preparedCompactInput, researchResponse } from './compact-fixtures.mjs';
import { compactCallResult, compactMaterializedReceipt } from '../../scripts/lib/workflow/compact-route.mjs';
import { researchStageInputs } from '../../src/research/contract.js';

const stages = ['R0', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6'];

test('unit model changes refresh R4 reuse without changing research or synthesis dependencies', () => {
  const origin = domainReuseOrigin('parallel');
  const unitId = origin.state.route.units[0].id;
  const input = reuseCandidate(origin, 'R3', [unitId]);
  const research = compactRoleDependencies(input, 'research');
  const synthesis = compactRoleDependencies(input, 'synthesis');
  input.models.researchUnitAuthor = 'openai-codex/gpt-6-luna:medium';
  assert.deepEqual(compactRoleDependencies(input, 'research'), research);
  assert.deepEqual(compactRoleDependencies(input, 'synthesis'), synthesis);
  assert.equal(compactRoleDependencies(input, 'units', unitId).model, input.models.researchUnitAuthor);
  const reuse = selectCompactReuse(contract, input, origin);
  assert.equal(reuse.prefix.through, 'R3');
  assert.deepEqual(reuse.units, []);
  assert.ok(reuse.decisions.some(row => row.kind === 'unit' && row.status === 'refresh'));
  delete input.models.researchUnitAuthor;
  assert.equal(compactRoleDependencies(input, 'units', unitId).model, input.models.researchAuthor);
  assert.equal(selectCompactReuse(contract, input, origin).units.length, 1);
});

for (const through of ['R4', 'R6'])
  test(`unit model changes refresh a full ${through} prefix at R4`, () => {
    const origin = domainReuseOrigin('parallel');
    const input = reuseCandidate(origin, through);
    const kept = selectCompactReuse(contract, input, origin);
    assert.equal(kept.prefix.through, through);
    assert.ok(!kept.decisions.some(row => row.status === 'refresh'));
    input.models.researchUnitAuthor = 'openai-codex/gpt-6-luna:medium';
    const changed = selectCompactReuse(contract, input, origin);
    const prefix = changed.decisions.find(row => row.kind === 'prefix');
    assert.equal(prefix.status, 'refresh');
    assert.match(prefix.reason, /: R4$/u);
  });

// Execute domain admission and retain immutable event snapshots, as the native reader does.
function appendOriginResponse(origin, duty, proposal) {
  const before = origin.state;
  const after = admitCompactResponse(contract, origin.native.input, before, duty, proposal);
  const callId = 'call-' + String(origin.events.length + 1).padStart(4, '0');
  origin.events.push({
    before, after,
    event: { duty, unitId: '', response: compactCallResult(proposal) },
    verified: compactCallResult(proposal),
    call: { callId, childSessionId: 'synthetic-' + callId, end: { answerArtifact: { callId } } },
  });
  origin.state = after;
}

for (const mode of ['single', 'parallel'])
  test(`${mode}: rejected research cannot be reused when the retry budget is exhausted`, () => {
    const origin = domainReuseOrigin(mode);
    origin.native.input.limits.maxResearchRounds = 1;
    appendOriginResponse(origin, 'sourceReviewer', physical(origin.state, 'R7', {}, 'revise', 'R4'));
    assert.equal(origin.state.route.reason, 'research_round_limit');
    const retained = structuredClone(origin);
    // The stopped packet is a historical snapshot, not permission to reuse its rejected suffix.
    assert.throws(() => selectCompactReuse(contract, reuseCandidate(origin), origin),
      { code: 'REUSE_ORIGIN_INCOMPLETE' });
    const input = reuseCandidate(origin, 'R3');
    input.reuse = selectCompactReuse(contract, input, origin);
    const { state } = applyCompactReuse(contract, input);
    assert.deepEqual(state.packet.completedStages, ['R0', 'R1', 'R2', 'R3']);
    assert.deepEqual(state.packet.facts, []);
    assert.equal(state.packet.review, null);
    assert.equal(state.route.stage, mode === 'parallel' ? 'units' : 'research');
    if (mode === 'parallel') {
      const unitId = origin.events.find(row => row.event.duty === 'units').event.unitId;
      assert.throws(() => selectCompactReuse(contract, reuseCandidate(origin, 'R3', [unitId]), origin),
        { code: 'REUSE_ORIGIN_UNIT' });
    } else {
      const resumed = admitCompactResponse(contract, input, state, 'research', researchResponse(input, state));
      assert.equal(resumed.route.stage, 'sourceReviewer');
      assert.equal(resumed.packet.completedStages.at(-1), 'R6');
      assert.equal(resumed.packet.review, null, 'R7 must run again');
    }
    assert.deepEqual(origin, retained, 'recovery must not rewrite prior evidence');
  });

test('no-progress rejection blocks R6 reuse but preserves valid research through R4', () => {
  const origin = domainReuseOrigin();
  origin.native.input.limits.maxResearchRounds = 4;
  appendOriginResponse(origin, 'sourceReviewer', physical(origin.state, 'R7', {}, 'revise', 'R6'));
  appendOriginResponse(origin, 'research', researchResponse(origin.native.input, origin.state));
  appendOriginResponse(origin, 'sourceReviewer', physical(origin.state, 'R7', {}, 'revise', 'R6'));
  assert.equal(origin.state.route.reason, 'no_progress');
  const retained = structuredClone(origin);
  assert.throws(() => selectCompactReuse(contract, reuseCandidate(origin), origin),
    { code: 'REUSE_ORIGIN_INCOMPLETE' });
  const input = reuseCandidate(origin, 'R4');
  input.reuse = selectCompactReuse(contract, input, origin);
  const { state } = applyCompactReuse(contract, input);
  assert.equal(state.route.stage, 'synthesis');
  assert.deepEqual(state.packet.facts, origin.state.packet.facts);
  assert.equal(state.packet.projection, null);
  assert.deepEqual(origin, retained);
});

// The published import record and the applied replay must name the same revisions.
function assertImportRevisions(input, applications) {
  const record = compactImportRecord(input);
  const published = record.stages
    .map((row) => ['stage', row.stageId, row.originRevision, row.currentRevision])
    .concat(
      (record.kept ?? []).flatMap((row) =>
        [['stage', row.stageId, row.originRevision, row.currentRevision]].concat(
          row.units.map((unit) => ['unit', unit.unitId, unit.originRevision, unit.currentRevision]),
        ),
      ),
      record.units.map((row) => ['unit', row.unitId, row.originRevision, row.currentRevision]),
    );
  const applied = applications.map((row) => [row.kind, row.id, row.originRevision, row.currentRevision]);
  const order = (rows) => rows.map((row) => JSON.stringify(row)).sort();
  assert.deepEqual(order(applied), order(published));
}

test('single R6 import reconstructs admitted values with separate application records and no old R7', () => {
  const origin = domainReuseOrigin(),
    original = structuredClone(origin);
  const input = reuseCandidate(origin);
  input.reuse = selectCompactReuse(contract, input, origin);
  const applied = applyCompactReuse(contract, input);
  assert.equal(input.reuse.prefix.through, 'R6');
  assert.equal(applied.state.route.stage, 'sourceReviewer');
  assert.deepEqual(applied.state.route, startCompactRoute(input));
  assert.deepEqual(applied.state.packet, origin.state.packet);
  assert.equal(applied.applications.length, 7);
  assertImportRevisions(input, applied.applications);
  assert.equal(applied.state.packet.evidence.sourceReview, null);
  assert.equal(applied.state.packet.review, null);
  assert.deepEqual(origin, original);
  const corrupt = structuredClone(input);
  corrupt.reuse.prefix.stages[2].originInputs.sources = [];
  assert.throws(() => applyCompactReuse(contract, corrupt), /Subject inputs/);
});

test('R6 editing preserves R0–R4 and sends fresh synthesis through common admission', () => {
  const origin = domainReuseOrigin(),
    input = reuseCandidate(origin, 'R4');
  input.reuse.selection.edit = {
    target: 'R6',
    unitIds: [],
    instruction: 'Shorten labels without changing their meaning.',
  };
  input.reuse = selectCompactReuse(contract, input, origin);
  let { state } = applyCompactReuse(contract, input);
  assert.equal(state.route.stage, 'synthesis');
  assert.equal(state.packet.projection, null);
  assert.deepEqual(state.packet.facts, origin.state.packet.facts);
  state = admitCompactResponse(contract, input, state, 'synthesis', researchResponse(input, state));
  assert.equal(state.route.stage, 'sourceReviewer');
});

test('full assigned unit input controls partial reuse, including first imported unit and changed resultPrefix', () => {
  const origin = domainReuseOrigin('parallel');
  const ids = origin.state.route.units.map((unit) => unit.id),
    input = reuseCandidate(origin, 'R3', [ids[0]]);
  input.reuse.selection.edit = {
    target: 'R4',
    unitIds: [ids[1]],
    instruction: 'Recheck the assigned component.',
  };
  input.reuse = selectCompactReuse(contract, input, origin);
  const { state } = applyCompactReuse(contract, input),
    wire = startCompactRoute(input);
  assert.deepEqual(
    input.reuse.units.map((row) => row.unitId),
    [ids[0]],
  );
  assert.deepEqual(
    compactFreshUnits(input, wire, 1).map((unit) => unit.id),
    ids.slice(1),
  );
  const fresh = origin.events
    .filter((row) => row.event.duty === 'units' && row.event.unitId !== ids[0])
    .map((row) => ({ unitId: row.event.unitId, response: compactMaterializedReceipt(row.verified, input.artifactRoot + '/calls/' + row.call.callId + '/final-response.json') }));
  const values = fresh.concat(compactUnitImports(input, 1));
  assert.equal(advanceCompactUnits(input, wire, fresh, compactUnitImports(input, 1)).stage, 'synthesis');
  const next = admitCompactUnits(
    contract,
    input,
    state,
    values.map((row) => ({
      unitId: row.unitId,
      response: origin.events.find(event => event.event.unitId === row.unitId).verified.proposal,
    })),
  );
  assert.equal(next.route.stage, 'synthesis');
  assert.equal(compactFreshUnits(input, { ...wire, revision: 2 }, 2).length, ids.length);
  const modified = structuredClone(state);
  modified.route.units[0].resultPrefix = 'new-prefix-';
  assert.notDeepEqual(compactUnitInputs(input, modified, ids[0]), input.reuse.units[0].originInputs);
  const catalog = structuredClone(state);
  catalog.packet.components[0].description += ' another responsibility';
  assert.notDeepEqual(compactUnitInputs(input, catalog, ids[0]), input.reuse.units[0].originInputs);
  const priorKnowledge = structuredClone(state);
  priorKnowledge.packet.unitResults = [structuredClone(origin.state.packet.unitResults[1])];
  assert.notDeepEqual(compactUnitInputs(input, priorKnowledge, ids[0]), input.reuse.units[0].originInputs);
  const transported = structuredClone(priorKnowledge);
  transported.packet.unitResults[0].revision = 9;
  transported.packet.unitResults[0].inputs.revision = 9;
  transported.packet.unitResults[0].provenance = {
    runId: 'new-root',
    callId: 'new-call',
    sessionId: 'new-session',
    artifactRef: {},
  };
  assert.deepEqual(
    compactUnitInputs(input, transported, ids[0]),
    compactUnitInputs(input, priorKnowledge, ids[0]),
  );
  transported.packet.unitResults[0].answers[0].factIds = [];
  assert.notDeepEqual(
    compactUnitInputs(input, transported, ids[0]),
    compactUnitInputs(input, priorKnowledge, ids[0]),
  );
  const previousGap = structuredClone(state);
  previousGap.packet.attempts[0].gaps.push({
    id: 'earlier-gap',
    owner: 'R0',
    reason: 'Significant prior constraint.',
  });
  assert.notDeepEqual(compactUnitInputs(input, previousGap, ids[0]), input.reuse.units[0].originInputs);
});

test('the all-imported R4 barrier needs no fresh unit and preserves each answer', () => {
  const origin = domainReuseOrigin('parallel'),
    ids = origin.state.route.units.map((unit) => unit.id);
  const input = reuseCandidate(origin, 'R3', ids);
  input.reuse = selectCompactReuse(contract, input, origin);
  const { state } = applyCompactReuse(contract, input),
    route = startCompactRoute(input);
  assert.deepEqual(compactFreshUnits(input, route, 1), []);
  assertImportRevisions(input, applyCompactReuse(contract, input).applications);
  const values = compactUnitImports(input, 1);
  assert.equal(advanceCompactUnits(input, route, [], values).stage, 'synthesis');
  const next = admitCompactUnits(
    contract,
    input,
    state,
    values.map((row) => ({
      unitId: row.unitId,
      response: input.reuse.units.find(unit => unit.unitId === row.unitId).proposal,
    })),
  );
  assert.deepEqual(next.packet.facts, origin.state.packet.facts);
  assert.equal(next.packet.unitResults.length, ids.length);
});

for (const mutate of [
  (input) => {
    input.request += ' A different question.';
  },
  (input) => {
    input.delivery.viewport.width += 1;
  },
  (input) => {
    input.sources[0].revision = 'another-revision';
  },
  (input) => {
    input.models.researchAuthor = 'other/model:high';
  },
  (input) => {
    input.methods[0].text += ' Changed method.';
  },
  (input) => {
    input.instructions.roles.research += ' New role.';
  },
])
  test('changed assigned frame/method/model conservatively refreshes the selected research', () => {
    const origin = domainReuseOrigin(),
      input = reuseCandidate(origin);
    mutate(input);
    const reuse = selectCompactReuse(contract, input, origin);
    assert.equal(reuse.prefix.through, '');
    assert.equal(reuse.decisions[0].status, 'refresh');
  });

test('assessor-only instruction changes retain research, and old/recursive origins require fresh research', () => {
  const origin = domainReuseOrigin(),
    input = reuseCandidate(origin);
  input.instructions.roles.assessor += ' Revised assessment.';
  assert.equal(selectCompactReuse(contract, input, origin).prefix.through, 'R6');
  origin.native.input.schemaVersion = 4;
  assert.equal(selectCompactReuse(contract, input, origin).decisions[0].status, 'refresh');
  origin.native.input.schemaVersion = 5;
  origin.native.input.executionMode = 'verified-reuse';
  assert.equal(selectCompactReuse(contract, input, origin).decisions[0].status, 'refresh');
});

// A parallel R4 barrier whose first unit returns revise → R4 while its sibling is accepted.
function rejectedBarrierOrigin(rejectedFirst) {
  const input = preparedCompactInput('parallel');
  input.limits.maxResearchRounds = 1;
  const events = [];
  const event = (duty, unitId, proposal, before, after) => {
    const callId = 'call-' + String(events.length + 1).padStart(4, '0');
    events.push({ before, after, event: { duty, unitId, response: compactCallResult(proposal) },
    verified: compactCallResult(proposal),
      call: { callId, childSessionId: 'synthetic-' + callId, end: { answerArtifact: { callId } } } });
  };
  let state = startCompactAdmission(contract);
  const first = researchResponse(input, state), initial = state;
  state = admitCompactResponse(contract, input, state, 'research', first);
  event('research', '', first, initial, state);
  const values = unitFixtures(input, { packet: state.packet, researchRevision: state.route.revision }).map((value, index) => ({
    unitId: value.unitId,
    response: index === 0
      ? physical(state, 'R4', { ...value.response.payload, answers: value.answers }, 'revise', 'R4')
      : physical(state, 'R4', { ...value.response.payload, answers: value.answers }),
  }));
  assert.ok(values.length >= 2, 'the barrier needs a rejected unit and an accepted sibling');
  const before = state;
  state = admitCompactUnits(contract, input, state, values);
  const published = rejectedFirst ? values : [...values.slice(1), values[0]];
  published.forEach((row, index) => event('units', row.unitId, row.response, before, index === published.length - 1 ? state : before));
  return { native: { input, projectRoot: input.projectRoot, runId: 'synthetic-origin' }, state, events, accepted: values[1].unitId };
}

for (const rejectedFirst of [true, false])
  test(`a unit revise to R4 rejects the whole barrier when published ${rejectedFirst ? 'before' : 'after'} an accepted sibling`, () => {
    const origin = rejectedBarrierOrigin(rejectedFirst);
    assert.equal(origin.state.route.reason, 'research_round_limit');
    const retained = structuredClone(origin);
    assert.throws(() => selectCompactReuse(contract, reuseCandidate(origin, 'R3', [origin.accepted]), origin),
      { code: 'REUSE_ORIGIN_UNIT' });
    const input = reuseCandidate(origin, 'R3');
    input.reuse = selectCompactReuse(contract, input, origin);
    assert.deepEqual(input.reuse.units, []);
    assert.deepEqual(origin, retained, 'selection must not rewrite prior evidence');
  });

test('single R6 import after an R7→R4 retry replays the kept R4 group and its return first', () => {
  const origin = retriedReuseOrigin(),
    input = reuseCandidate(origin);
  input.reuse = selectCompactReuse(contract, input, origin);
  checkMapInput(input, contract);
  const [kept] = input.reuse.prefix.kept;
  assert.equal(input.reuse.prefix.kept.length, 1);
  assert.equal(kept.callId, origin.events[0].call.callId);
  assert.equal(kept.originInputs.revision, 1);
  assert.deepEqual(kept.payload.facts, origin.state.packet.facts);
  assert.deepEqual(kept.units, []);
  assert.deepEqual(
    input.reuse.prefix.stages.map((row) => row.originInputs.revision),
    [1, 1, 1, 1, 2, 2, 2],
  );
  const applied = applyCompactReuse(contract, input);
  assert.deepEqual(applied.state.route, startCompactRoute(input));
  // The selected R4 added only a source; the kept facts come from the replayed first round.
  assert.deepEqual(applied.state.packet, origin.state.packet);
  assert.ok(applied.state.packet.sources.some((row) => row.id === 'retry-source'));
  assert.deepEqual(
    applied.applications.map((row) => [row.id, row.originRevision, row.currentRevision]),
    [
      ['R0', 1, 1],
      ['R1', 1, 1],
      ['R2', 1, 1],
      ['R3', 1, 1],
      ['R4', 1, 1],
      ['R4', 2, 2],
      ['R5', 2, 2],
      ['R6', 2, 2],
    ],
  );
  assert.deepEqual(compactImportRecord(input).kept, [
    { stageId: 'R4', callId: kept.callId, originRevision: 1, currentRevision: 1, units: [] },
  ]);
  assert.deepEqual(
    compactImportRecord(input).stages.map((row) => row.currentRevision),
    [1, 1, 1, 1, 2, 2, 2],
  );
  assertImportRevisions(input, applied.applications);
  const missing = structuredClone(input);
  missing.reuse.prefix.kept = [];
  assert.throws(() => applyCompactReuse(contract, missing), /carry-over changed: R4$/);
  const changed = structuredClone(input);
  changed.reuse.prefix.kept[0].originInputs.sources = [];
  assert.throws(() => applyCompactReuse(contract, changed), /R4 \(kept earlier group\)/);
});

test('single R4 import after a retry continues synthesis on the kept catalog', () => {
  const origin = retriedReuseOrigin(),
    input = reuseCandidate(origin, 'R4');
  input.reuse.selection.edit = { target: 'R6', unitIds: [], instruction: 'Shorten the labels.' };
  input.reuse = selectCompactReuse(contract, input, origin);
  const applied = applyCompactReuse(contract, input);
  assertImportRevisions(input, applied.applications);
  let { state } = applied;
  assert.equal(state.route.stage, 'synthesis');
  assert.equal(state.route.revision, 1);
  // The replayed return already advanced the packet revision that the new projection must name.
  assert.equal(state.packet.revision, 2);
  assert.deepEqual(state.packet.facts, origin.state.packet.facts);
  state = admitCompactResponse(contract, input, state, 'synthesis', researchResponse(input, state));
  assert.equal(state.route.stage, 'sourceReviewer');
});

test('parallel R6 import after an R7→R4 retry restores kept units before the selected barrier', () => {
  const origin = retriedReuseOrigin('parallel'),
    ids = origin.state.route.units.map((unit) => unit.id),
    input = reuseCandidate(origin);
  input.reuse = selectCompactReuse(contract, input, origin);
  checkMapInput(input, contract);
  const [kept] = input.reuse.prefix.kept;
  assert.equal(input.reuse.prefix.kept.length, 1);
  assert.deepEqual(kept.payload, {});
  assert.deepEqual(
    kept.units.map((row) => [row.unitId, row.proposal.researchRevision]),
    ids.map((id) => [id, 1]),
  );
  assert.deepEqual(
    input.reuse.prefix.units.map((row) => [row.unitId, row.proposal.researchRevision]),
    ids.map((id) => [id, 2]),
  );
  // The selected units consumed the kept unit results, so their recorded input contains them.
  assert.equal(input.reuse.prefix.units[0].originInputs.catalog.unitResults.length, ids.length);
  for (const unit of kept.units)
    assert.ok(input.reuse.prefix.provenance.some((row) => row.callId === unit.provenance.callId));
  const { state, applications } = applyCompactReuse(contract, input);
  assert.equal(state.route.stage, 'sourceReviewer');
  assert.deepEqual(state.route.units, origin.state.route.units);
  const semantic = ({ provenance, ...row }) => row;
  assert.deepEqual(
    { ...state.packet, unitResults: state.packet.unitResults.map(semantic) },
    { ...origin.state.packet, unitResults: origin.state.packet.unitResults.map(semantic) },
  );
  assert.ok(state.packet.sources.some((row) => row.id.endsWith(':retry-source')));
  assert.deepEqual(
    applications.filter((row) => row.kind === 'unit').map((row) => row.originRevision),
    ids.map(() => 1).concat(ids.map(() => 2)),
  );
  assert.deepEqual(
    compactImportRecord(input).kept[0].units.map((row) => [row.unitId, row.currentRevision]),
    ids.map((id) => [id, 1]),
  );
  assert.deepEqual(
    compactImportRecord(input).units.map((row) => row.currentRevision),
    ids.map(() => 2),
  );
  assertImportRevisions(input, applications);
  const missing = structuredClone(input);
  missing.reuse.prefix.kept = [];
  assert.throws(() => applyCompactReuse(contract, missing), /carry-over changed: R4$/);
});

test('an R3 unit selection after an R7→R4 retry refreshes units that consumed the kept group', () => {
  const origin = retriedReuseOrigin('parallel'),
    ids = origin.state.route.units.map((unit) => unit.id),
    input = reuseCandidate(origin, 'R3', [ids[0]]);
  input.reuse = selectCompactReuse(contract, input, origin);
  checkMapInput(input, contract);
  assert.deepEqual(input.reuse.prefix.kept, []);
  assert.deepEqual(input.reuse.units, []);
  assert.deepEqual(
    input.reuse.decisions.map((row) => [row.kind, row.id, row.status]),
    [
      ['prefix', 'R3', 'reused'],
      ['unit', ids[0], 'refresh'],
    ],
  );
  const { state } = applyCompactReuse(contract, input);
  assert.equal(state.route.stage, 'units');
  assert.deepEqual(state.packet.facts, []);
});

test('kept R4 groups are admitted only with an R4/R6 import and carry units only in parallel', () => {
  const single = reuseCandidate(retriedReuseOrigin());
  single.reuse = selectCompactReuse(contract, single, retriedReuseOrigin());
  const parallel = reuseCandidate(retriedReuseOrigin('parallel'));
  parallel.reuse = selectCompactReuse(contract, parallel, retriedReuseOrigin('parallel'));
  const withUnits = structuredClone(single);
  withUnits.reuse.prefix.kept[0].units = structuredClone(parallel.reuse.prefix.kept[0].units);
  assert.throws(() => checkMapInput(withUnits, contract), /REUSE_COMPOSITION/);
  const early = structuredClone(single);
  early.reuse.selection.through = 'R3';
  early.reuse.prefix.through = 'R3';
  early.reuse.prefix.stages = early.reuse.prefix.stages.slice(0, 4);
  assert.throws(() => checkMapInput(early, contract), /REUSE_COMPOSITION/);
  early.reuse.prefix.kept = [];
  checkMapInput(early, contract);
  const historical = structuredClone(early);
  delete historical.reuse.prefix.kept;
  checkMapInput(historical, contract);
  const foreign = structuredClone(single);
  foreign.reuse.prefix.extra = [];
  assert.throws(() => checkMapInput(foreign, contract), /REUSE_INPUT/);
});

test('re-selection for a root prepared before kept R4 groups keeps its historical prefix shape', () => {
  const origin = domainReuseOrigin(),
    input = reuseCandidate(origin);
  delete input.reuse.prefix.kept;
  input.reuse = selectCompactReuse(contract, input, origin);
  assert.equal(Object.hasOwn(input.reuse.prefix, 'kept'), false);
  checkMapInput(input, contract);
  assert.equal(Object.hasOwn(compactImportRecord(input), 'kept'), false);
  assert.deepEqual(applyCompactReuse(contract, input).state.packet, origin.state.packet);
  // Such a root cannot have imported a retried R4: re-selection now differs and stops it.
  const retried = retriedReuseOrigin(),
    candidate = reuseCandidate(retried);
  delete candidate.reuse.prefix.kept;
  assert.equal(selectCompactReuse(contract, candidate, retried).prefix.kept.length, 1);
});

for (const mode of ['single', 'parallel'])
  test(`${mode}: a stopped second R7→R4 rejection leaves no reusable R4 and no kept input for R3`, () => {
    const origin = retriedReuseOrigin(mode);
    // The retry consumed the second research round, so this rejection stops the run.
    appendOriginResponse(origin, 'sourceReviewer', physical(origin.state, 'R7', {}, 'revise', 'R4'));
    assert.equal(origin.state.route.reason, 'research_round_limit');
    for (const through of ['R4', 'R6'])
      assert.throws(() => selectCompactReuse(contract, reuseCandidate(origin, through), origin), {
        code: 'REUSE_ORIGIN_INCOMPLETE',
      });
    const input = reuseCandidate(origin, 'R3');
    input.reuse = selectCompactReuse(contract, input, origin);
    assert.deepEqual(input.reuse.prefix.kept, []);
    assert.equal(applyCompactReuse(contract, input).state.packet.facts.length, 0);
  });

const firstRound = (rows) => rows.filter((row) => row.id.endsWith('first-round-source') || row.id.endsWith('first-round-gap'));
for (const mode of ['single', 'parallel'])
  for (const returnTo of ['R2', 'R3'])
    test(`${mode}: R4/R6 import after an R7→${returnTo} retry replays only the selected prefix`, () => {
      const origin = returnedReuseOrigin(mode, returnTo),
        packet = origin.state.packet,
        retried = stages.indexOf(returnTo);
      // The domain withdrew the first R4 catalog, so the retried R4 consumed only the R1 sources.
      const r4 = packet.attempts.findLast((row) => row.stageId === 'R4' && row.status === 'accepted');
      assert.equal(r4.inputs.revision, 2);
      assert.deepEqual(firstRound(r4.inputs.sources), []);
      assert.deepEqual(firstRound(packet.sources.concat(packet.gaps)), []);
      for (const through of ['R4', 'R6']) {
        const input = reuseCandidate(origin, through);
        input.reuse = selectCompactReuse(contract, input, origin);
        checkMapInput(input, contract);
        assert.deepEqual(input.reuse.prefix.kept, []);
        assert.deepEqual(
          input.reuse.prefix.stages.map((row) => row.originInputs.revision),
          stages.slice(0, stages.indexOf(through) + 1).map((id) => (stages.indexOf(id) < retried ? 1 : 2)),
        );
        const applied = applyCompactReuse(contract, input);
        assertImportRevisions(input, applied.applications);
        assert.equal(applied.state.route.stage, through === 'R6' ? 'sourceReviewer' : 'synthesis');
        // No return is replayed: the same subject catalog is rebuilt at the first packet revision.
        assert.equal(applied.state.packet.revision, 1);
        assert.deepEqual(
          compactSubjectInputs(researchStageInputs(applied.state.packet, through === 'R6' ? 'R7' : 'R5')),
          compactSubjectInputs(researchStageInputs(packet, through === 'R6' ? 'R7' : 'R5')),
        );
      }
    });

for (const returnTo of ['R2', 'R3'])
  test(`an R3 unit selection after an R7→${returnTo} retry reuses units: the withdrawn R4 catalog is not their input`, () => {
    const origin = returnedReuseOrigin('parallel', returnTo),
      ids = origin.state.route.units.map((unit) => unit.id),
      input = reuseCandidate(origin, 'R3', ids);
    input.reuse = selectCompactReuse(contract, input, origin);
    checkMapInput(input, contract);
    assert.deepEqual(
      input.reuse.decisions.map((row) => [row.kind, row.id, row.status]),
      [['prefix', 'R3', 'reused']].concat(ids.map((id) => ['unit', id, 'reused'])),
    );
    for (const unit of input.reuse.units) {
      const { catalog } = unit.originInputs;
      assert.deepEqual(firstRound(catalog.sources.concat(catalog.gaps)), []);
      assert.deepEqual(catalog.unitResults, []);
    }
    const { state } = applyCompactReuse(contract, input);
    assert.deepEqual(state.route.units, origin.state.route.units);
  });

test('stage rows admitted by a rejected research response stay in the domain prefix but are not reused', () => {
  const input = preparedCompactInput('single'),
    origin = { native: { input, projectRoot: input.projectRoot, runId: 'synthetic-origin' }, state: startCompactAdmission(contract), events: [] };
  // The author admits R0–R2 and then returns its own R3; the retry is accepted through R6.
  const rows = researchResponse(input, origin.state).payload.stages.slice(0, 3);
  appendOriginResponse(origin, 'research', physical(origin.state, 'R3', { stages: rows }, 'revise', 'R3'));
  assert.deepEqual(origin.state.packet.completedStages, ['R0', 'R1', 'R2']);
  appendOriginResponse(origin, 'research', researchResponse(input, origin.state));
  assert.equal(origin.state.route.stage, 'sourceReviewer');
  // Selection counts only accepted calls, so it refuses the prefix instead of importing other input.
  for (const through of ['R3', 'R4', 'R6'])
    assert.throws(() => selectCompactReuse(contract, reuseCandidate(origin, through), origin), {
      code: 'REUSE_ORIGIN_INCOMPLETE',
    });
});
