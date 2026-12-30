/** Persisted synthetic transport exercises Node consumers; never a positive model-run claim. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir, rename, symlink, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { compactNativeFixture } from './compact-native-fixture.mjs';
import { verifyCompactRun } from '../../scripts/lib/workflow/compact-report.mjs';
import { prepareCompactCall } from '../../scripts/lib/workflow/compact-handoff.mjs';
import {
  assertMapLaunchPaths,
  claimCompactArtifactRoot,
  assertCompactArtifactRoot,
} from '../../scripts/lib/workflow/compact-native-evidence.mjs';
import { startCompactAdmission } from '../../scripts/lib/workflow/compact-admission.mjs';
import { contract } from './fixtures.mjs';

const verify = (f) => verifyCompactRun(f);
const directory = (f) => resolve(f.input.artifactRoot, 'calls', f.children[0].callId);
async function fixture(t) {
  const f = await compactNativeFixture({ version: 5 });
  t.after(f.dispose);
  return f;
}
function controlResult(f, name) {
  return f.children[0].transcript.find(
    (row) => row.message?.role === 'toolResult' && row.message.toolCallId === 'material-' + name + '-1',
  ).message;
}
for (const name of ['assignment.json', 'packet.json', 'contract.json', 'instructions.md']) {
  test('current material tamper is refused: ' + name, async (t) => {
    const f = await fixture(t),
      path = resolve(directory(f), name);
    const original = await readFile(path, 'utf8');
    await writeFile(
      path,
      name.endsWith('.json')
        ? JSON.stringify({ ...JSON.parse(original), forged: true })
        : original + '\nAn unrelated instruction.',
    );
    await assert.rejects(verify(f), /The assignment content changed|HANDOFF_MATERIAL/u);
  });
  test('changed observed material text is refused: ' + name, async (t) => {
    const f = await fixture(t);
    controlResult(f, name).content[0].text += 'extra';
    await f.save();
    await assert.rejects(verify(f), /confirmed full read|HANDOFF_MATERIAL_READ/u);
  });
  test('a missing required material read is refused: ' + name, async (t) => {
    const f = await fixture(t),
      child = f.children[0],
      id = 'material-' + name + '-1';
    child.transcript = child.transcript.filter(
      (row) =>
        row.message?.toolCallId !== id &&
        !row.message?.content?.some?.((block) => block.type === 'toolCall' && block.id === id),
    );
    child.receipt.spent.toolCalls--;
    child.receipt.spent.assistantTurns--;
    child.receipt.rawTurns.shift();
    await f.save();
    await assert.rejects(verify(f), /confirmed full read|HANDOFF_MATERIAL_READ/u);
  });
}
test('equivalent JSON formatting retains the original observed semantic handoff', async (t) => {
  const f = await fixture(t),
    path = resolve(directory(f), 'packet.json');
  await writeFile(path, JSON.stringify(JSON.parse(await readFile(path, 'utf8'))));
  const result = await verify(f);
  assert.equal(result.callCounts.verifiedCompleted, 2);
  assert.equal(result.accepted, false);
});
test('prepare refuses changed instructions instead of overwriting them', async (t) => {
  const f = await fixture(t),
    path = resolve(directory(f), 'instructions.md'),
    changed = 'Changed stage method.';
  await writeFile(path, changed);
  await assert.rejects(
    prepareCompactCall({
      native: { input: f.input, projectRoot: f.projectRoot, runId: f.runId, inputRef: f.inputRef },
      state: startCompactAdmission(contract),
      active: { callId: f.children[0].callId },
      contract,
      context: { projectRoot: f.projectRoot, inputRef: f.inputRef, label: 'p1-research', unitId: '' },
    }),
    /The assigned instruction changed/u,
  );
  assert.equal(await readFile(path, 'utf8'), changed);
});
test('direct launch cannot adopt an existing unclaimed output directory', async (t) => {
  const f = await compactNativeFixture({ version: 5, prepareRefused: true });
  t.after(f.dispose);
  await assert.rejects(verify(f), /existing directory|ARTIFACT_ROOT/u);
});
test('foreign ownership and a symlinked output root refuse before subject replay', async (t) => {
  const f = await fixture(t),
    path = resolve(f.input.artifactRoot, '.map-run.json');
  const value = JSON.parse(await readFile(path, 'utf8'));
  value.runId = 'other-root';
  await writeFile(path, JSON.stringify(value));
  await assert.rejects(verify(f), /existing directory|ARTIFACT_ROOT/u);
  const moved = f.input.artifactRoot + '-real';
  await rename(f.input.artifactRoot, moved);
  await symlink(moved, f.input.artifactRoot);
  await assert.rejects(verify(f), /result directory|ARTIFACT_ROOT/u);
});
test('preparer and current consumer share source/product containment and parent checks', async (t) => {
  const f = await fixture(t);
  await assert.rejects(assertMapLaunchPaths(f.input, { newArtifactRoot: true }), /new separate result directory/u);
  for (const artifactRoot of [f.projectRoot, f.input.productRoot])
    await assert.rejects(assertMapLaunchPaths({ ...f.input, artifactRoot }), /contain the project or the product/u);
  const real = resolve(f.projectRoot, 'real-parent'),
    alias = resolve(f.projectRoot, 'alias-parent');
  await mkdir(real);
  await symlink(real, alias);
  await assert.rejects(
    assertMapLaunchPaths({ ...f.input, artifactRoot: resolve(alias, 'new') }),
    /result parent/u,
  );
});
test('parallel first R4 prepares share one exclusive output ownership claim', async (t) => {
  const f = await fixture(t),
    native = {
      input: { ...f.input, artifactRoot: resolve(f.projectRoot, 'parallel-output') },
      projectRoot: f.projectRoot,
      runId: f.runId,
      inputRef: f.inputRef,
    };
  await Promise.all(Array.from({ length: 16 }, () => claimCompactArtifactRoot(native)));
  assert.equal(await assertCompactArtifactRoot(native), true);
  const marker = JSON.parse(await readFile(resolve(native.input.artifactRoot, '.map-run.json'), 'utf8'));
  assert.deepEqual(marker.inputRef, f.inputRef);
  assert.equal((await stat(native.input.artifactRoot)).isDirectory(), true);
});

test('complete material reads after proposal work cannot prove prior assignment consumption', async (t) => {
  const f = await fixture(t),
    child = f.children[0],
    delayed = [];
  child.transcript = child.transcript.filter((row) => {
    const id =
      row.message?.toolCallId ?? row.message?.content?.find((block) => block.type === 'toolCall')?.id;
    if (id?.startsWith('material-')) {
      delayed.push(row);
      return false;
    }
    return true;
  });
  const index = child.transcript.findIndex((row) => row.message?.toolCallId === 'proposal-1');
  child.transcript.splice(index + 1, 0, ...delayed);
  await f.save();
  await assert.rejects(verify(f), { code: 'HANDOFF_MATERIAL_READ' });
});

test('one turn may read independent materials only with full coverage before work', async (t) => {
  const f = await fixture(t), child = f.children[0];
  const calls = child.transcript.filter(row => row.message?.role === 'assistant' &&
    row.message.content?.[0]?.id?.startsWith('material-'));
  const results = child.transcript.filter(row => row.message?.toolCallId?.startsWith('material-'));
  assert.equal(calls.length, 4);
  const index = child.transcript.indexOf(calls[0]);
  child.transcript = child.transcript.filter(row => !calls.includes(row) && !results.includes(row));
  child.transcript.splice(index, 0, { type: 'message', message: { role: 'assistant',
    content: calls.flatMap(row => row.message.content) } }, ...results);
  child.receipt.spent.assistantTurns -= 3;
  child.receipt.rawTurns.splice(0, 3);
  await f.save();
  assert.equal((await verify(f)).callCounts.verifiedCompleted, 2);

  // A completed batch must still finish every file before proposal work.
  const last = results.at(-1);
  child.transcript.splice(child.transcript.indexOf(last), 1);
  const proposal = child.transcript.findIndex(row => row.message?.toolCallId === 'proposal-1');
  child.transcript.splice(proposal + 1, 0, last);
  await f.save();
  await assert.rejects(verify(f), { code: 'HANDOFF_MATERIAL_READ' });
});

// Reader uses the same production material audit, with exactly two public control files.
async function readerHandoff(t, delayed) {
  const { accepted } = await import('./fixtures.mjs');
  const { physical } = await import('./compact-fixtures.mjs');
  const { compactCallResult } = await import('../../scripts/lib/workflow/compact-route.mjs');
  const { compactPublicFiles, compactCallReads, compactFinishResult, auditCompactHandoff } =
    await import('../../scripts/lib/workflow/compact-handoff.mjs');
  const { compactCommand, compactQuote } = await import('../../scripts/lib/workflow/compact-prompts.mjs');
  const { roleInstructions } = await import('../../scripts/lib/workflow/compact-instructions.mjs');
  const { loadChainBundle } = await import('../../src/bundle/chain.js');
  const { createViewChainState } = await import('../../src/viewer/viewChainState.js');
  const f = await fixture(t),
    packet = structuredClone(accepted),
    bundlePath = resolve('tests/fixtures/legacy-ce6cada/chain-v3-semantic-long-title.json');
  const source = await loadChainBundle(await readFile(bundlePath, 'utf8'));
  const state = {
    ...startCompactAdmission(contract),
    route: { stage: 'reader', revision: 1, outputCorrections: 0, restartAt: 'R7', units: [] },
    packet,
    build: { bundlePath },
  };
  const context = { projectRoot: f.projectRoot, inputRef: f.inputRef, label: 'p1-reader', unitId: '' },
    callId = 'call-0001',
    dir = directory(f),
    proposalPath = resolve(dir, 'proposal.json'),
    responsePath = resolve(dir, 'final-response.json');
  const publicInputs = {
    ...compactPublicFiles(f.input, state),
    questions: {
      purpose: packet.request.verbatim,
      audience: packet.request.audience,
      delivery: packet.request.delivery,
      tasks: packet.readerTasks.map(({ id, kind, question }) => ({ id, kind, question })),
      views: createViewChainState(source.chain).navigationRows.map(({ viewId }, index) => ({
        id: viewId,
        number: index + 1,
        label: source.chain.views.find((view) => view.id === viewId).title,
      })),
    },
  };
  const assignment = {
    schemaVersion: 1,
    duty: 'reader',
    researchRevision: 1,
    restartAt: 'R7',
    unit: null,
    proposalPath,
    finishCommand: compactCommand(f.input, context, 'finish') + ' --proposal ' + compactQuote(proposalPath),
    publicInputs,
    readerStartCommand: compactCommand(f.input, context, 'reader-start'),
    capability: { initialContext: 'unproven' },
    allowedReadPaths: compactCallReads(f.input, callId, state),
  };
  assert.equal(Object.hasOwn(assignment, 'packetPath'), false);
  assert.equal(Object.hasOwn(assignment, 'contractPath'), false);
  const instruction = roleInstructions('reader', f.input),
    assignmentText = JSON.stringify(assignment, null, 2) + '\n';
  await writeFile(resolve(dir, 'assignment.json'), assignmentText);
  await writeFile(resolve(dir, 'instructions.md'), instruction);
  const fullResult = compactCallResult(physical(state, 'reader', {}, 'blocked')),
    value = compactFinishResult(fullResult, responsePath, 3),
    proposal = JSON.stringify(fullResult.proposal, null, 2) + '\n',
    response = JSON.stringify(fullResult, null, 2) + '\n';
  await writeFile(proposalPath, proposal);
  await writeFile(responsePath, response);
  const controls = [
    ['assignment', 'read', { path: resolve(dir, 'assignment.json') }, assignmentText],
    ['instructions', 'read', { path: resolve(dir, 'instructions.md') }, instruction],
  ];
  const operations = [
    [
      'prepare',
      'bash',
      { command: compactCommand(f.input, context, 'prepare') },
      JSON.stringify({
        assignmentPath: resolve(dir, 'assignment.json'),
        instructionsPath: resolve(dir, 'instructions.md'),
      }),
    ],
    ...(!delayed ? controls : []),
    ['proposal', 'write', { path: proposalPath, content: proposal }, 'Successfully wrote assigned proposal.'],
    ...(delayed ? controls : []),
    [
      'finish',
      'bash',
      { command: assignment.finishCommand },
      JSON.stringify(compactFinishResult(fullResult, responsePath, 3)),
    ],
    ['return', 'workflow_return', { value }, 'Accepted.'],
  ];
  const call = {
    callId,
    childSessionId: 'reader-handoff-fixture',
    spent: { toolCalls: operations.length },
    value,
    transcript: [{ type: 'session', version: 3, id: 'reader-handoff-fixture' }],
    receipt: {
      rawTurns: [
        {
          calls: [{ callId: 'return-reader', arguments: JSON.stringify({ value }), validation: 'accepted' }],
        },
      ],
    },
  };
  for (const [name, tool, args, text] of operations) {
    const id = name + '-reader';
    call.transcript.push(
      {
        type: 'message',
        message: { role: 'assistant', content: [{ type: 'toolCall', id, name: tool, arguments: args }] },
      },
      {
        type: 'message',
        message: {
          role: 'toolResult',
          toolCallId: id,
          toolName: tool,
          isError: false,
          content: [{ type: 'text', text }],
        },
      },
    );
  }
  return {
    call,
    audit: () =>
      auditCompactHandoff(
        { input: f.input, projectRoot: f.projectRoot, runId: f.runId, inputRef: f.inputRef },
        state,
        call,
        context,
        contract,
      ),
  };
}
test('reader material audit requires only its complete public assignment and instructions', async (t) =>
  await (await readerHandoff(t, false)).audit());
test('reader material audit refuses full controls read only after first-answer work', async (t) =>
  await assert.rejects((await readerHandoff(t, true)).audit(), { code: 'HANDOFF_MATERIAL_READ' }));
test('reader cannot replace previously written first answers before finish', async (t) => {
  const { audit, call } = await readerHandoff(t, false);
  const index = call.transcript.findIndex((row) => row.message?.toolCallId === 'proposal-reader');
  const original = structuredClone(call.transcript.slice(index - 1, index + 1));
  call.transcript[index - 1].message.content[0].arguments.content = call.transcript[
    index - 1
  ].message.content[0].arguments.content.replace(
    'A specific missing distinction.',
    'Earlier recorded observation.',
  );
  original[0].message.content[0].id = 'replacement-reader';
  original[1].message.toolCallId = 'replacement-reader';
  call.transcript.splice(index + 1, 0, ...original);
  call.spent.toolCalls++;
  await assert.rejects(audit(), /first reader answers are written once/u);
});
