/** Assignment compilation and native transport checks; no model calls. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { contract } from './fixtures.mjs';
import { compactInput, preparedCompactInput, researchResponse } from './compact-fixtures.mjs';
import { compactNativeFixture } from './compact-native-fixture.mjs';
import { currentCompactInstructions } from '../../scripts/lib/workflow/compact-instructions.mjs';
import { admitCompactResponse, startCompactAdmission } from '../../scripts/lib/workflow/compact-admission.mjs';
import { readCompactNative } from '../../scripts/lib/workflow/compact-native-evidence.mjs';
import { auditCompactHandoff, prepareCompactCall } from '../../scripts/lib/workflow/compact-handoff.mjs';
import { finishCompactCurrent } from '../../scripts/lib/workflow/compact-native.mjs';
import { loadCompactPrefix } from '../../scripts/lib/workflow/compact-prefix.mjs';
import { verifyCompactRun } from '../../scripts/lib/workflow/compact-report.mjs';
import { advanceCompact, compactCallResult, compactMaterializedReceipt } from '../../scripts/lib/workflow/compact-route.mjs';
import { domainReuseOrigin, reuseCandidate } from './compact-reuse-fixtures.mjs';
import { selectCompactReuse, applyCompactReuse, compactUnitInputs } from '../../scripts/lib/workflow/compact-reuse.mjs';

function proposal(input = preparedCompactInput('parallel')) {
  const state = startCompactAdmission(contract);
  const value = researchResponse(input, state);
  value.units = [];
  return { input, state, value };
}

test('accepted R3 compiles technical assignments without changing the original proposal', () => {
  const { input, state, value } = proposal();
  const before = structuredClone(value);
  const next = admitCompactResponse(contract, input, state, 'research', value);
  const r3 = value.payload.stages.at(-1).payload;
  const expanded = r3.depth.filter(row => row.decision === 'expand');
  assert.ok(expanded.length > 0);
  assert.equal(next.route.stage, 'units');
  assert.deepEqual(next.route.units, expanded.map((row, index) => ({
    id: row.componentId,
    resultPrefix: `u${index + 1}:`,
    questionIds: r3.questions.filter(q => q.componentIds.includes(row.componentId)).map(q => q.id),
    maxFacts: Math.floor(contract.limits.maxFacts / expanded.length),
    maxGaps: Math.floor(contract.limits.maxArrayItems / expanded.length),
  })));
  assert.deepEqual(value, before);
  const reordered = structuredClone(value);
  reordered.payload.stages.at(-1).payload.depth.reverse();
  const changed = admitCompactResponse(contract, input, state, 'research', reordered);
  assert.deepEqual(changed.route.units.map(row => row.id), next.route.units.map(row => row.id).reverse());
  assert.equal(changed.route.units[0].resultPrefix, 'u1:');
  const wrong = structuredClone(next.route.units);
  wrong[0].maxFacts--;
  assert.throws(() => admitCompactResponse(contract, input, state, 'research', { ...value, units: wrong }), /COMPACT_ASSIGNMENTS/u);
});

test('R4 receives a shared exchange question and a separate decision check for its owner', () => {
  const { input, state, value } = proposal();
  const r3 = value.payload.stages.at(-1).payload;
  r3.questions = [
    { id: 'exchange', componentIds: ['research', 'author'], question: 'What reaches the author after review?',
      why: 'Distinguish a proposal from an accepted projection.', stopWhen: 'Trace the transfer at both ends.' },
    { id: 'gate', componentIds: ['research'], question: 'When does review prevent authoring?',
      why: 'A return for correction changes the path.', stopWhen: 'Identify the check and each outcome.' },
  ];
  for (const row of r3.depth)
    row.decision = ['research', 'author'].includes(row.componentId) ? 'expand' : 'keep';
  const next = admitCompactResponse(contract, input, state, 'research', value);
  const research = compactUnitInputs(input, next, 'research');
  const author = compactUnitInputs(input, next, 'author');
  assert.deepEqual(research.assignment.questionIds, ['exchange', 'gate']);
  assert.deepEqual(author.assignment.questionIds, ['exchange']);
  assert.deepEqual(research.catalog.questions, r3.questions);
  assert.deepEqual(author.catalog.questions, r3.questions);
});

for (const version of [null, 1, 2, 3]) test(`historical ${version ?? 'input4'} keeps the explicit assignment contract`, () => {
  const input = version === null ? compactInput('parallel') : preparedCompactInput('parallel');
  if (version !== null) input.instructions = currentCompactInstructions(version);
  const { state, value } = proposal(input);
  assert.throws(() => admitCompactResponse(contract, input, state, 'research', value), /COMPACT_UNITS/u);
  const empty = structuredClone(value);
  empty.units = researchResponse(input, state).units;
  empty.payload.stages.at(-1).payload.questions = [];
  empty.payload.stages.at(-1).payload.depth.forEach(row => { row.decision = 'keep'; });
  assert.throws(() => admitCompactResponse(contract, input, state, 'research', empty), /COMPACT_ASSIGNMENTS/u);
});

test('the physical receipt still requires nonempty assignments even when the raw proposal requests compilation', () => {
  const { input, state, value } = proposal();
  const receipt = compactMaterializedReceipt(compactCallResult(value), input.artifactRoot + '/calls/call-0001/final-response.json');
  assert.throws(() => advanceCompact(input, state.route, 'research', receipt), /COMPACT_UNITS/u);
});

test('a domain-valid empty R3 and unassigned questions do not become an accepted parallel group', () => {
  const { input, state, value } = proposal();
  const empty = structuredClone(value);
  empty.payload.stages.at(-1).payload.questions = [];
  empty.payload.stages.at(-1).payload.depth.forEach(row => { row.decision = 'keep'; });
  assert.throws(() => admitCompactResponse(contract, input, state, 'research', empty), /COMPACT_UNITS/u);
  const uncovered = structuredClone(value);
  uncovered.payload.stages.at(-1).payload.depth.forEach(row => { row.decision = 'keep'; });
  assert.throws(() => admitCompactResponse(contract, input, state, 'research', uncovered), /QUESTION_WITHOUT_UNIT/u);
  const missing = structuredClone(value);
  missing.payload.stages.pop();
  assert.throws(() => admitCompactResponse(contract, input, state, 'research', missing), /COMPACT_STAGES/u);
  assert.throws(() => admitCompactResponse(contract, input, state, 'research', { ...value, researchRevision: 2 }), /COMPACT_RESPONSE/u);
});

test('real finish and cold native replay agree on assignments compiled from an empty proposal list', async t => {
  const { value } = proposal();
  const f = await compactNativeFixture({ version: 5, mode: 'parallel', researchResult: { proposal: value }, realFinish: true });
  t.after(f.dispose);
  const first = f.children[0];
  assert.deepEqual(JSON.parse(await readFile(first.proposalPath)).units, []);
  const saved = JSON.parse(await readFile(first.responsePath));
  assert.ok(saved.proposal.units.length > 0);
  assert.deepEqual(first.value.units, saved.proposal.units);
  assert.equal(advanceCompact(f.input, startCompactAdmission(contract).route, 'research', first.value).stage, 'units');
  const cold = await loadCompactPrefix({ projectRoot: f.projectRoot, inputRef: f.inputRef, label: '', unitId: '' },
    { terminalRequired: true, historical: true });
  assert.deepEqual(cold.events[0].after.route.units, saved.proposal.units);
  assert.deepEqual(cold.events[0].verified, saved);
  const report = await verifyCompactRun(f);
  assert.equal(report.reason, 'stage_blocked');
  assert.ok(report.completedStages.includes('R6'));
  // This fixture's deliberate reviewer refusal is not a successful live graph or reader trial.
  assert.equal(report.accepted, false);

  const native = await readCompactNative({ ...f, terminalRequired: true }, contract);
  const context = { projectRoot: f.projectRoot, inputRef: f.inputRef, label: 'p1-research', unitId: '' };
  const state = startCompactAdmission(contract), call = native.calls[0];
  const altered = structuredClone(saved);
  altered.proposal.payload.stages.at(-1).payload.questions[0].question += ' Changed meaning.';
  await writeFile(first.responsePath, JSON.stringify(altered));
  await assert.rejects(auditCompactHandoff(native, state, call, context, contract), /Current proposal or materialized response/u);
  await writeFile(first.responsePath, JSON.stringify(saved));
  const changedRaw = JSON.parse(await readFile(first.proposalPath));
  changedRaw.payload.stages.at(-1).payload.questions[0].question += ' Changed on disk.';
  await writeFile(first.proposalPath, JSON.stringify(changedRaw));
  await assert.rejects(auditCompactHandoff(native, state, call, context, contract), /Current proposal or materialized response/u);

  const observedWrite = call.transcript.find(row => row.message?.content?.[0]?.id === 'proposal-1').message.content[0];
  const originalText = observedWrite.arguments.content;
  const malformed = JSON.parse(originalText);
  malformed.payload.stages.pop();
  observedWrite.arguments.content = JSON.stringify(malformed);
  // Disk mismatch takes precedence even when the observed proposal also violates the stage contract.
  await assert.rejects(auditCompactHandoff(native, state, call, context, contract), { code: 'COMPACT_HANDOFF' });
  delete malformed.units;
  observedWrite.arguments.content = JSON.stringify(malformed);
  await writeFile(first.proposalPath, observedWrite.arguments.content);
  await assert.rejects(auditCompactHandoff(native, state, call, context, contract), /COMPACT_RESPONSE/u);
});

test('a changed canonical materialization refuses the next prepare before assignment publication', async t => {
  const { input, state, value } = proposal();
  const unitId = admitCompactResponse(contract, input, state, 'research', value).route.units[0].id;
  const f = await compactNativeFixture({ version: 5, mode: 'parallel', activeUnitId: unitId });
  t.after(f.dispose);
  const saved = JSON.parse(await readFile(f.children[0].responsePath));
  saved.proposal.units[0].id = 'foreign-unit';
  await writeFile(f.children[0].responsePath, JSON.stringify(saved));
  const context = { projectRoot: f.projectRoot, inputRef: f.inputRef, label: 'p1-units', unitId };
  await assert.rejects(loadCompactPrefix(context), /Current proposal or materialized response/u);
  await assert.rejects(readFile(resolve(f.input.artifactRoot, 'calls/call-0002/assignment.json')), { code: 'ENOENT' });
});

test('empty computed assignments fail real finish before a result or receipt exists', async t => {
  const f = await compactNativeFixture({ version: 5, mode: 'parallel', activeResearch: true });
  t.after(f.dispose);
  const context = { projectRoot: f.projectRoot, inputRef: f.inputRef, label: 'p1-research', unitId: '' };
  const prefix = await loadCompactPrefix(context);
  await prepareCompactCall(prefix);
  const { value } = proposal(f.input);
  value.payload.stages.at(-1).payload.questions = [];
  value.payload.stages.at(-1).payload.depth.forEach(row => { row.decision = 'keep'; });
  const path = resolve(f.input.artifactRoot, 'calls/call-0001/proposal.json');
  await writeFile(path, JSON.stringify(value));
  await assert.rejects(finishCompactCurrent(context, path), /COMPACT_UNITS/u);
  await assert.rejects(readFile(resolve(path, '../final-response.json')), { code: 'ENOENT' });
});

test('terminal instructions3 remain readable while an active old preparation needs refresh', async t => {
  const f = await compactNativeFixture({ version: 5, instructionVersion: 3, mode: 'parallel' });
  t.after(f.dispose);
  assert.equal((await verifyCompactRun(f)).reason, 'stage_blocked');
  await assert.rejects(loadCompactPrefix({ projectRoot: f.projectRoot, inputRef: f.inputRef, label: '', unitId: '' },
    { terminalRequired: true }), { code: 'METHOD_CHANGED' });
  const origin = domainReuseOrigin('parallel');
  const current = reuseCandidate(origin, 'R3');
  current.reuse = selectCompactReuse(contract, current, origin);
  assert.equal(current.reuse.prefix.through, 'R3');
  assert.deepEqual(applyCompactReuse(contract, current).state.route.units, origin.state.route.units);
  origin.native.input.instructions = currentCompactInstructions(3);
  const refreshed = selectCompactReuse(contract, current, origin);
  assert.equal(refreshed.prefix.through, '');
  assert.ok(refreshed.decisions.some(row => row.kind === 'prefix' && row.status === 'refresh'));
});
