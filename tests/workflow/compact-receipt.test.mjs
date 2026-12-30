/** Deterministic receipt/reconstruction checks. No model or Pi workflow is launched. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, rm, rename, symlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { compactNativeFixture } from './compact-native-fixture.mjs';
import { replayLargeReceipt } from './compact-receipt-replay.mjs';
import { readCompactNative } from '../../scripts/lib/workflow/compact-native-evidence.mjs';
import { auditCompactHandoff, prepareCompactCall } from '../../scripts/lib/workflow/compact-handoff.mjs';
import { verifyCompactRun } from '../../scripts/lib/workflow/compact-report.mjs';
import { loadCompactPrefix, prepareCompactReuse } from '../../scripts/lib/workflow/compact-prefix.mjs';
import { startCompactAdmission } from '../../scripts/lib/workflow/compact-admission.mjs';
import { finishCompactCurrent } from '../../scripts/lib/workflow/compact-native.mjs';
import { compactCallProposal, advanceCompact, compactCallResult, compactMaterializedReceipt } from '../../scripts/lib/workflow/compact-route.mjs';
import { compactCommand } from '../../scripts/lib/workflow/compact-prompts.mjs';
import { emptyCompactReuse } from '../../scripts/lib/workflow/compact-reuse.mjs';
import { currentCompactInstructions, compactDuties } from '../../scripts/lib/workflow/compact-instructions.mjs';
import { physical, researchResponse } from './compact-fixtures.mjs';
import { contract } from './fixtures.mjs';

test('67,983-byte English fixture crosses workflow_return only as a short v3 receipt and is re-admitted', async t => {
  const result = await replayLargeReceipt();
  assert.equal(result.nextDuty, 'sourceReviewer');
  assert.equal(result.materializedResultBytes, 67983);
  t.diagnostic(JSON.stringify(result));
});
async function assigned(t, options = {}) {
  const f = await compactNativeFixture({ version: 5, ...options });
  t.after(f.dispose);
  const native = await readCompactNative({ ...f, terminalRequired: true }, contract);
  const call = native.calls[0], child = f.children[0], state = startCompactAdmission(contract);
  const context = { projectRoot: f.projectRoot, inputRef: f.inputRef, label: 'p1-research', unitId: '' };
  return { f, native, call, child, state, context,
    audit: () => auditCompactHandoff(native, state, call, context, contract) };
}
function tool(f, id) {
  return f.call.transcript.find(row => row.message?.content?.[0]?.id === id).message.content[0];
}
function outcome(f, id) {
  return f.call.transcript.find(row => row.message?.toolCallId === id).message;
}
function setReturn(f, value) {
  f.call.value = value;
  tool(f, 'return-1').arguments = { value };
  f.call.receipt.rawTurns.at(-1).calls[0].arguments = JSON.stringify({ value });
}
function insertTool(f, name, args, text = 'Observed complete output.', isError = false, anchor = 'return-1') {
  const id = 'extra-observation-' + f.call.spent.toolCalls;
  const at = f.call.transcript.findIndex(row => row.message?.content?.[0]?.id === anchor);
  f.call.transcript.splice(at, 0,
    { type: 'message', message: { role: 'assistant', content: [{ type: 'toolCall', id, name, arguments: args }] } },
    { type: 'message', message: { role: 'toolResult', toolCallId: id, toolName: name, isError,
      content: [{ type: 'text', text }] } });
  f.call.spent.toolCalls++;
}
for (const [name, mutate] of [
  ['foreign call response path', f => { const value = { ...f.call.value, responsePath: f.f.children[1].responsePath }; setReturn(f, value); }],
  ['unknown receipt version', f => setReturn(f, { ...f.call.value, schemaVersion: 99 })],
  ['unknown receipt kind', f => setReturn(f, { ...f.call.value, kind: 'file' })],
  ['extra payload', f => setReturn(f, { ...f.call.value, payload: {} })],
  ['foreign revision', f => setReturn(f, { ...f.call.value, researchRevision: 2 })],
  ['changed current proposal', f => writeFile(f.child.proposalPath, JSON.stringify({ ...f.child.fullResult.proposal, at: 'R5' }))],
  ['missing response', f => rm(f.child.responsePath)],
  ['non-JSON response', f => writeFile(f.child.responsePath, 'not json')],
  ['truncated response', f => writeFile(f.child.responsePath, '{"schemaVersion":2')],
  ['changed response meaning', f => writeFile(f.child.responsePath, JSON.stringify({ ...f.child.fullResult, extra: true }))],
  ['missing observed write', f => { const at = f.call.transcript.findIndex(row => row.message?.content?.[0]?.id === 'proposal-1'); f.call.transcript.splice(at, 2); f.call.spent.toolCalls--; }],
  ['unpaired observed write', f => { const at = f.call.transcript.findIndex(row => row.message?.toolCallId === 'proposal-1'); f.call.transcript.splice(at, 1); }],
  ['failed write', f => { outcome(f, 'proposal-1').isError = true; }],
  ['truncated finish output', f => { outcome(f, 'finish-1').details = { truncation: { truncated: true } }; }],
  ['reading full response after finish', async f => insertTool(f, 'read', { path: f.child.responsePath }, await readFile(f.child.responsePath, 'utf8'))],
  ['unknown tool before finish', f => insertTool(f, 'other-tool', {}, 'Unknown.', false, 'finish-1')],
  ['manual response write', f => insertTool(f, 'write', { path: f.child.responsePath, content: '{}' }, 'Written.', false, 'finish-1')],
  ['proposal write after finish', f => insertTool(f, 'write', { path: f.child.proposalPath, content: '{}' })],
  ['write started before but completed after finish', f => {
    const at = f.call.transcript.findIndex(row => row.message?.toolCallId === 'proposal-1');
    const [row] = f.call.transcript.splice(at, 1);
    const end = f.call.transcript.findIndex(row => row.message?.toolCallId === 'finish-1');
    f.call.transcript.splice(end + 1, 0, row);
  }],
]) test('v3 refuses ' + name, async t => {
  const f = await assigned(t); await mutate(f);
  await assert.rejects(f.audit());
});

for (const name of ['proposal.json', 'final-response.json', 'call', 'calls', 'root'])
  test('v3 refuses symbolic link at ' + name, async t => {
    const f = await assigned(t);
    const path = name === 'root' ? f.f.input.artifactRoot : name === 'calls' ? resolve(f.f.input.artifactRoot, 'calls') :
      name === 'call' ? resolve(f.child.proposalPath, '..') : resolve(f.child.proposalPath, '..', name);
    const moved = path + '-real';
    await rename(path, moved); await symlink(moved, path);
    await assert.rejects(f.audit());
  });
test('equivalent materialized JSON formatting is admitted without changing the receipt', async t => {
  const f = await assigned(t);
  await writeFile(f.child.proposalPath, JSON.stringify(f.child.fullResult.proposal));
  await writeFile(f.child.responsePath, JSON.stringify(f.child.fullResult));
  assert.deepEqual(await f.audit(), f.child.fullResult);
});
for (const field of ['status', 'at', 'returnTo', 'gaps', 'units'])
  test('v3 compares projected control field ' + field + ' with observed proposal', async t => {
    const f = await assigned(t), value = structuredClone(f.call.value);
    value[field] = { status: 'blocked', at: 'R0', returnTo: 'R0', gaps: [{ id: 'false', owner: 'R0', reason: 'False.' }],
      units: [{ id: 'foreign' }] }[field];
    setReturn(f, value); outcome(f, 'finish-1').content[0].text = JSON.stringify(value);
    await assert.rejects(f.audit());
  });
test('PR-001: a false terminal decision with a clean physical summary/publication fails D4.5', async t => {
  const f = await compactNativeFixture({ version: 5, forgedNoProgress: true }); t.after(f.dispose);
  assert.equal(f.terminal.ok, true);
  assert.equal(f.terminal.result.reason, 'no_progress');
  await assert.rejects(verifyCompactRun(f), { code: 'COMPACT_DECISION' });
  await assert.rejects(loadCompactPrefix({ projectRoot: f.projectRoot, inputRef: f.inputRef,
    label: 'p3-research', unitId: '' }), { code: 'COMPACT_DECISION' });
});
test('PR-001: a false intermediate receipt cannot prepare dependent files', async t => {
  const f = await compactNativeFixture({ version: 5 }); t.after(f.dispose);
  const child = f.children[1];
  child.value.status = 'accepted'; child.value.gaps = [];
  const answer = JSON.stringify(child.value);
  child.result.text = answer;
  child.receipt.rawTurns.at(-1).calls[0].arguments = JSON.stringify({ value: child.value });
  child.transcript.find(row => row.message?.toolCallId === 'finish-2').message.content[0].text = answer;
  f.replay[1].text = answer;
  async function transportRecord(record, text) {
    // Update the existing Pi artifact identity, never pin an ordinary Map materialization.
    record.size = Buffer.byteLength(text);
    record.sha256 = createHash('sha256').update(text).digest('hex');
    await writeFile(resolve(f.runDir, 'runtime/artifacts', record.relativePath), text);
  }
  const answerRecord = f.artifacts.find(row => row.callId === child.callId && row.kind === 'answer');
  await transportRecord(answerRecord, answer); child.end.answerArtifact.sha256 = answerRecord.sha256;
  const publications = f.artifacts.filter(row => row.name === 'compact-call.json');
  await transportRecord(publications[1], JSON.stringify({ pass: 1, duty: 'sourceReviewer', unitId: '', response: child.value }));
  await writeFile(child.responsePath, JSON.stringify({ ...child.fullResult, proposal: {
    ...child.fullResult.proposal, status: 'accepted', gaps: [],
  } }));
  await f.save();
  await assert.rejects(loadCompactPrefix({ projectRoot: f.projectRoot, inputRef: f.inputRef,
    label: 'p1-authorBuild', unitId: '' }), /Current proposal or materialized response/u);
  await assert.rejects(verifyCompactRun(f), /Current proposal or materialized response/u);
  await assert.rejects(readFile(resolve(f.input.artifactRoot, 'calls/call-0003/assignment.json')), { code: 'ENOENT' });
});
test('failed edit followed by a successful exact edit and finish is still refused', async t => {
  const f = await assigned(t);
  const args = { path: f.child.proposalPath, edits: [{ oldText: '"at": "R6"', newText: '"at": "R6"' }] };
  insertTool(f, 'edit', args, 'Ambiguous edit; no effect.', true, 'finish-1');
  insertTool(f, 'edit', args, 'Successfully replaced blocks.', false, 'finish-1');
  await assert.rejects(f.audit(), /must succeed/u);
});
test('prepare-refused cannot replace a successful prepare or use leftover files', async t => {
  const f = await assigned(t);
  const receipt = { ...f.call.value, kind: 'prepare-refused', responsePath: '', at: 'R0', status: 'blocked',
    gaps: [{ id: 'prepare-refused', owner: 'research', reason: 'An invented prepare failure.' }] };
  setReturn(f, receipt); outcome(f, 'finish-1').content[0].text = JSON.stringify(receipt);
  await assert.rejects(f.audit());
  const refused = await assigned(t, { prepareRefused: true });
  await writeFile(refused.child.responsePath, 'Leftover invalid JSON: never a subject input.');
  assert.equal((await refused.audit()).proposal.status, 'blocked');
  insertTool(refused, 'read', { path: refused.child.responsePath }, 'Leftover work.');
  await assert.rejects(refused.audit());
});
for (const status of ['failed', 'cancelled', 'timeout']) test('leftover result cannot replace completed child: ' + status, async t => {
  const f = await compactNativeFixture({ version: 5 }); t.after(f.dispose);
  assert.ok((await readFile(f.children[0].responsePath)).length > 0);
  f.children[0].result.status = status; await f.save();
  await assert.rejects(verifyCompactRun(f), { code: 'CHILD_RESULT_VERSION' });
});
for (const duty of compactDuties) test(duty + ': explicit prepare-refused has no materialized result', async t => {
  const f = await assigned(t, { prepareRefused: true });
  const state = { ...f.state, route: { ...f.state.route, stage: duty, restartAt: duty === 'synthesis' ? 'R5' : 'R0' } };
  const at = duty === 'research' ? 'R0' : duty === 'synthesis' ? 'R5' : duty === 'units' ? 'R4' : duty === 'sourceReviewer' ? 'R7' : duty;
  f.context.label = 'p1-' + duty;
  tool(f, 'prepare-1').arguments.command = compactCommand(f.native.input, f.context, 'prepare');
  const receipt = { ...f.call.value, at, gaps: [{ ...f.call.value.gaps[0], owner: duty }] };
  setReturn(f, receipt);
  compactCallProposal(f.native.input, state.route, duty, receipt);
  const result = await auditCompactHandoff(f.native, state, f.call, f.context, contract);
  assert.equal(result.proposal.status, 'blocked');
  assert.deepEqual(result.proposal.payload, ['research', 'synthesis'].includes(duty) ? { stages: [] } : {});
  if (duty !== 'units') assert.equal(advanceCompact(f.native.input, state.route, duty, receipt).status, 'incomplete');
  for (const bad of [{ ...receipt, responsePath: f.child.responsePath }, { ...receipt, gaps: [{ ...receipt.gaps[0], reason: 'Invented.' }] }]) {
    setReturn(f, bad);
    await assert.rejects(auditCompactHandoff(f.native, state, f.call, f.context, contract));
  }
});
for (const [version, instructionVersion] of [[4, undefined], [5, 1], [5, 2]])
  test(`historical launch ${version}/instructions ${instructionVersion ?? '-'} requires v2 and its full read`, async t => {
    const f = await assigned(t, { version, ...(instructionVersion ? { instructionVersion } : {}) });
    assert.equal(f.call.value.schemaVersion, 2);
    assert.deepEqual(await f.audit(), f.child.fullResult);
    const at = f.call.transcript.findIndex(row => row.message?.content?.[0]?.id === 'read-1');
    f.call.transcript.splice(at, 2); f.call.spent.toolCalls--;
    await assert.rejects(f.audit(), /did not read the complete/u);
    setReturn(f, compactMaterializedReceipt(f.child.fullResult, f.child.responsePath));
    assert.throws(() => compactCallProposal(f.f.input, f.state.route, 'research', f.call.value), /COMPACT_CALL_ENVELOPE/u);
  });
test('new launch refuses full v2; instructions 2→3 gives explicit refresh after historical audit', async t => {
  const origin = await compactNativeFixture({ version: 5, instructionVersion: 2 }); t.after(origin.dispose);
  const input = { ...origin.input, instructions: currentCompactInstructions(), executionMode: 'verified-reuse', reuse: emptyCompactReuse() };
  input.reuse.selection = { origin: { projectRoot: origin.projectRoot, runId: origin.runId }, through: 'R6', unitIds: [], edit: { target: '', unitIds: [], instruction: '' } };
  const selected = await prepareCompactReuse(input);
  assert.equal(selected.prefix.through, ''); assert.equal(selected.decisions[0].status, 'refresh');
  assert.throws(() => compactCallProposal(input, startCompactAdmission(contract).route, 'research', origin.children[0].value), /COMPACT_CALL_ENVELOPE/u);
  await assert.rejects(loadCompactPrefix({ projectRoot: origin.projectRoot, inputRef: origin.inputRef, label: '', unitId: '' },
    { terminalRequired: true }), { code: 'METHOD_CHANGED' });
});
test('an active v4 root cannot continue through the current Node commands', async t => {
  const f = await compactNativeFixture({ activeResearch: true }); t.after(f.dispose);
  await assert.rejects(loadCompactPrefix({ projectRoot: f.projectRoot, inputRef: f.inputRef,
    label: 'p1-research', unitId: '' }), { code: 'METHOD_CHANGED' });
});
test('no_progress and reader capability decisions preserve proposal status in the receipt', async t => {
  const f = await compactNativeFixture({ version: 5, noProgress: true }); t.after(f.dispose);
  assert.equal(f.children[1].value.status, 'revise');
  assert.equal(f.children[1].value.decision.reason, 'no_progress');
  assert.equal((await verifyCompactRun(f)).reason, 'no_progress');
  const state = { ...startCompactAdmission(contract).route, stage: 'reader' };
  const value = compactMaterializedReceipt(compactCallResult({ researchRevision: 1, at: 'reader', status: 'accepted',
    returnTo: '', gaps: [], units: [] }, { reason: 'reader_capability_gap',
    gaps: [{ id: 'reader-context', owner: 'reader', reason: 'Initial context is not attested.' }] }), f.children[0].responsePath);
  assert.equal(advanceCompact(f.input, state, 'reader', value).reason, 'reader_capability_gap');
  assert.equal(value.status, 'accepted');
});
test('real finish refuses a changed existing materialization and returns no successful receipt', async t => {
  const f = await compactNativeFixture({ version: 5, activeResearch: true }); t.after(f.dispose);
  const context = { projectRoot: f.projectRoot, inputRef: f.inputRef, label: 'p1-research', unitId: '' };
  const prefix = await loadCompactPrefix(context); await prepareCompactCall(prefix);
  const path = resolve(f.input.artifactRoot, 'calls/call-0001/proposal.json');
  await writeFile(path, JSON.stringify(researchResponse(f.input, prefix.state)));
  const responsePath = resolve(path, '../final-response.json'); await writeFile(responsePath, '{"existing":"different"}');
  await assert.rejects(finishCompactCurrent(context, path), { code: 'HANDOFF_CHANGED' });
  assert.deepEqual(JSON.parse(await readFile(responsePath)), { existing: 'different' });
});
