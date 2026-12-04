/** Synthetic tool observations. They verify the API parser, never model execution. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { compactNativeFixture } from './compact-native-fixture.mjs';
import { verifyCompactRun } from '../../scripts/lib/workflow/compact-report.mjs';
import { auditCompactHandoff } from '../../scripts/lib/workflow/compact-handoff.mjs';
import { compactCommand } from '../../scripts/lib/workflow/compact-prompts.mjs';
import { startCompactAdmission } from '../../scripts/lib/workflow/compact-admission.mjs';
import { contract } from './fixtures.mjs';

async function eofFixture(t, { mode = 'exact', missingCoverage = false, method = false } = {}) {
  const f = await compactNativeFixture({ version: 5 });
  t.after(f.dispose);
  const child = f.children[0],
    path = method
      ? f.input.methods[0].path
      : resolve(f.input.artifactRoot, 'calls', child.callId, 'contract.json');
  const total = (await readFile(path, 'utf8')).split('\n').length,
    offset = mode === 'inside' ? 1 : 805;
  if (missingCoverage) {
    const id = 'material-contract.json-1';
    child.transcript = child.transcript.filter(
      (row) => row.message?.toolCallId !== id && !row.message?.content?.some((block) => block.id === id),
    );
    child.receipt.spent.toolCalls--;
    child.receipt.spent.assistantTurns--;
    child.receipt.rawTurns.shift();
  }
  const id = 'empty-eof-read',
    index = child.transcript.findIndex(
      (row) => row.message?.role === 'assistant' && row.message.content?.[0]?.id === 'proposal-1',
    );
  let text = `Offset ${offset} is beyond end of file (${mode === 'wrong-total' ? total + 1 : total} lines total)`;
  if (mode === 'other-error') text = 'File cannot be read.';
  child.transcript.splice(
    index,
    0,
    {
      type: 'message',
      message: {
        role: 'assistant',
        content: [{ type: 'toolCall', id, name: 'read', arguments: { path, offset, limit: 2000 } }],
      },
    },
    {
      type: 'message',
      message: {
        role: 'toolResult',
        toolCallId: id,
        toolName: 'read',
        isError: true,
        details: {},
        content: [{ type: 'text', text }],
      },
    },
  );
  child.receipt.spent.toolCalls++;
  child.receipt.spent.assistantTurns++;
  child.receipt.rawTurns.unshift({
    responseId: 'eof-observation',
    terminal: 'completed',
    workTools: true,
    calls: [],
  });
  await f.save();
  return f;
}
test('an exact extra EOF request adds no data and does not erase prior full control coverage', async (t) => {
  const report = await verifyCompactRun(await eofFixture(t));
  assert.equal(report.callCounts.verifiedCompleted, 2);
  assert.equal(report.sourceReadVolume.bytes, 0);
  assert.equal(report.accepted, false);
});
test('an optional declared method EOF request never counts as source evidence', async (t) => {
  const report = await verifyCompactRun(await eofFixture(t, { method: true }));
  assert.equal(report.sourceReadVolume.operations, 0);
  assert.equal(report.callCounts.verifiedCompleted, 2);
});
for (const mode of ['wrong-total', 'inside', 'other-error'])
  test(
    'EOF parser refuses ' + mode,
    async (t) =>
      await assert.rejects(verifyCompactRun(await eofFixture(t, { mode })), {
        code: 'HANDOFF_MATERIAL_READ',
      }),
  );
test('EOF metadata alone cannot supply missing required control coverage', async (t) =>
  await assert.rejects(verifyCompactRun(await eofFixture(t, { missingCoverage: true })), {
    code: 'HANDOFF_MATERIAL_READ',
  }));

async function refusalAudit(
  t,
  {
    footer = '\n\n\nCommand exited with code 2',
    paraphrase = false,
    work = false,
    returnEnvelope = false,
    prefix = 'compact-native: ',
  } = {},
) {
  const f = await compactNativeFixture({ version: 5 });
  t.after(f.dispose);
  const state = startCompactAdmission(contract),
    context = { projectRoot: f.projectRoot, inputRef: f.inputRef, label: 'p1-research', unitId: '' };
  const reason = prefix + 'REFUSED: declared prerequisite unavailable';
  const value = {
    schemaVersion: 3, kind: 'prepare-refused', responsePath: '',
      researchRevision: 1,
      at: 'R0',
      status: 'blocked',
      returnTo: '',
      gaps: [
        {
          id: 'prepare-refused',
          owner: 'research',
          reason: paraphrase ? 'Different claimed error.' : returnEnvelope ? reason + footer : reason,
        },
      ],
      units: [],
    decision: { reason: '', gaps: [] },
  };
  const call = {
    callId: 'call-0100',
    value,
    spent: { toolCalls: work ? 3 : 2 },
    receipt: {
      rawTurns: [
        {
          calls: [{ callId: 'return-refused', arguments: JSON.stringify({ value }), validation: 'accepted' }],
        },
      ],
    },
    transcript: [{ type: 'session', version: 3, id: 'refusal-fixture' }],
  };
  function tool(id, name, args, text, isError = false) {
    call.transcript.push(
      {
        type: 'message',
        message: { role: 'assistant', content: [{ type: 'toolCall', id, name, arguments: args }] },
      },
      {
        type: 'message',
        message: {
          role: 'toolResult',
          toolCallId: id,
          toolName: name,
          isError,
          content: [{ type: 'text', text }],
        },
      },
    );
  }
  tool(
    'prepare-refused',
    'bash',
    { command: compactCommand(f.input, context, 'prepare') },
    reason + footer,
    true,
  );
  if (work) tool('forbidden-work', 'read', { path: '/private/other.json' }, 'Other content.');
  tool('return-refused', 'workflow_return', { value }, 'Accepted.');
  return () =>
    auditCompactHandoff(
      { input: f.input, projectRoot: f.projectRoot, runId: f.runId, inputRef: f.inputRef },
      state,
      call,
      context,
      contract,
    );
}
test('the exact installed exit-2 footer is transport metadata around the same Node error', async (t) =>
  await (
    await refusalAudit(t)
  )());
test('a raw exact Node error remains supported without a transport footer', async (t) =>
  await (
    await refusalAudit(t, { footer: '' })
  )());
for (const [name, options] of [
  ['other exit', { footer: '\n\n\nCommand exited with code 3' }],
  ['unknown footer', { footer: '\n\nCommand exited with code 2' }],
  ['foreign producer', { prefix: 'Other command: ' }],
  ['paraphrased error', { paraphrase: true }],
  ['work after refusal', { work: true }],
])
  test(
    'prepare envelope refuses ' + name,
    async (t) => await assert.rejects((await refusalAudit(t, options))(), { code: 'COMPACT_HANDOFF' }),
  );

test('the complete exact SDK error envelope remains a valid blocked reason', async (t) =>
  await (
    await refusalAudit(t, { returnEnvelope: true })
  )());
