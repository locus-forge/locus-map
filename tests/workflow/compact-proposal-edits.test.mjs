/** Synthetic native-format writer observations; not positive model evidence. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { compactNativeFixture } from './compact-native-fixture.mjs';
import { verifyCompactRun } from '../../scripts/lib/workflow/compact-report.mjs';
import { inspectNativeTextEdit } from '../../scripts/lib/workflow/native-calls.mjs';

function editPair(edits) {
  return {
    call: { name: 'edit', arguments: { path: '/assigned/proposal.json', edits } },
    result: { isError: false, content: [{ type: 'text', text: 'Successfully replaced blocks.' }] },
  };
}
test('installed batch edit semantics match unique disjoint regions of the original, independent of edit order', () => {
  const edits = [
    { oldText: 'right', newText: 'left' },
    { oldText: 'left', newText: 'right' },
  ];
  assert.equal(inspectNativeTextEdit(editPair(edits), 'left middle right'), 'right middle left');
});
for (const [name, text, edits] of [
  ['ambiguous old text', 'aa', [{ oldText: 'a', newText: 'b' }]],
  [
    'overlap',
    'abcdef',
    [
      { oldText: 'abc', newText: 'x' },
      { oldText: 'bc', newText: 'y' },
    ],
  ],
  ['fuzzy match', 'curly “word”', [{ oldText: '"word"', newText: 'other' }]],
  ['missing text', 'abc', [{ oldText: 'other', newText: 'x' }]],
  ['empty match', 'abc', [{ oldText: '', newText: 'x' }]],
  ['line ending normalization', 'a\r\nb', [{ oldText: 'b', newText: 'c' }]],
])
  test('proposal edit refuses ' + name, () =>
    assert.throws(() => inspectNativeTextEdit(editPair(edits), text), { code: 'HANDOFF_EDIT' }),
  );

async function altered(t, { afterFinish = false, failed = false } = {}) {
  const f = await compactNativeFixture({ version: 5 });
  t.after(f.dispose);
  const child = f.children[0],
    write = child.transcript.find(
      (row) => row.message?.role === 'assistant' && row.message.content?.[0]?.id === 'proposal-1',
    );
  const tool = write.message.content[0],
    final = tool.arguments.content;
  tool.arguments.content = final.replace('"at": "R6"', '"at": "R5"');
  assert.notEqual(tool.arguments.content, final);
  const id = 'exact-edit-1',
    pair = editPair([{ oldText: '"at": "R5"', newText: '"at": "R6"' }]);
  pair.call.arguments.path = tool.arguments.path;
  const rows = [
    { type: 'message', message: { role: 'assistant', content: [{ type: 'toolCall', id, ...pair.call }] } },
    {
      type: 'message',
      message: {
        role: 'toolResult',
        toolCallId: id,
        toolName: 'edit',
        isError: failed,
        content: pair.result.content,
      },
    },
  ];
  const anchor = afterFinish ? 'finish-1' : 'proposal-1',
    index = child.transcript.findIndex((row) => row.message?.toolCallId === anchor);
  child.transcript.splice(index + 1, 0, ...rows);
  child.receipt.spent.toolCalls++;
  child.receipt.spent.assistantTurns++;
  child.receipt.rawTurns.unshift({
    responseId: 'extra-edit-turn',
    terminal: 'completed',
    workTools: true,
    calls: [],
  });
  await f.save();
  return f;
}
test('persisted write plus exact proposal edit proves the returned subject', async (t) => {
  const result = await verifyCompactRun(await altered(t));
  assert.equal(result.callCounts.verifiedCompleted, 2);
  assert.equal(result.accepted, false);
});
test('proposal edit after finish is refused', async (t) =>
  await assert.rejects(
    verifyCompactRun(await altered(t, { afterFinish: true })),
    /After finish|before Node finish|HANDOFF/u,
  ));
test('failed proposal edit cannot be accepted from the current file alone', async (t) =>
  await assert.rejects(verifyCompactRun(await altered(t, { failed: true })), /must succeed|HANDOFF/u));

test('overlapping writer observations cannot be reconstructed as a sequential edit', async (t) => {
  const f = await altered(t),
    child = f.children[0];
  const index = child.transcript.findIndex(
    (row) => row.message?.role === 'assistant' && row.message.content?.[0]?.id === 'exact-edit-1',
  );
  const [call] = child.transcript.splice(index, 1),
    writeResult = child.transcript.findIndex((row) => row.message?.toolCallId === 'proposal-1');
  child.transcript.splice(writeResult, 0, call);
  await f.save();
  await assert.rejects(verifyCompactRun(f), /writers must be sequential/u);
});

test('an otherwise valid edit cannot target a foreign file', async (t) => {
  const f = await altered(t),
    edit = f.children[0].transcript.find(
      (row) => row.message?.role === 'assistant' && row.message.content?.[0]?.id === 'exact-edit-1',
    );
  edit.message.content[0].arguments.path = '/private/other.json';
  await f.save();
  await assert.rejects(verifyCompactRun(f), /Unsupported observable edit|COMPACT_HANDOFF_TOOL/u);
});

test('non-reader full replacement write remains an observable correction before finish', async (t) => {
  const f = await altered(t),
    child = f.children[0];
  const at = child.transcript.findIndex(
    (row) => row.message?.role === 'assistant' && row.message.content?.[0]?.id === 'exact-edit-1',
  );
  child.transcript[at].message.content[0] = {
    type: 'toolCall',
    id: 'exact-edit-1',
    name: 'write',
    arguments: { path: child.proposalPath, content: JSON.stringify(child.fullResult.proposal, null, 2) + '\n' },
  };
  child.transcript[at + 1].message.toolName = 'write';
  child.transcript[at + 1].message.content = [
    { type: 'text', text: 'Successfully wrote replacement proposal.' },
  ];
  await f.save();
  const result = await verifyCompactRun(f);
  assert.equal(result.callCounts.verifiedCompleted, 2);
});
