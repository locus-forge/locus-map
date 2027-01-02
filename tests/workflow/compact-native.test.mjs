import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { compactNativeFixture } from './compact-native-fixture.mjs';
import { verifyCompactRun } from '../../scripts/lib/workflow/compact-report.mjs';
import { loadCompactPrefix } from '../../scripts/lib/workflow/compact-prefix.mjs';
import { accepted } from './fixtures.mjs';
const verify = (f) => verifyCompactRun({ projectRoot: f.projectRoot, runId: f.runId });

for (const version of [4, 5]) for (const legacyModels of [false, true]) {
  test(`v${version} native R4 audit preserves ${legacyModels ? 'historical researchAuthor' : 'dedicated unit model'}`, async (t) => {
    const fixture = await compactNativeFixture({ version, mode: 'parallel', legacyModels,
      unitModel: 'openai-codex/gpt-6-luna:medium' });
    t.after(fixture.dispose);
    const result = await verify(fixture);
    assert.equal(result.reason, 'stage_blocked');
    assert.ok(result.completedStages.includes('R6'));
    const units = fixture.journal.filter(row => row.kind === 'agent_start' && row.phase === 'units');
    assert.ok(units.length > 0);
    for (const start of units) {
      assert.equal(start.model, legacyModels ? 'openai-codex/gpt-6.1-sol' : 'openai-codex/gpt-6-luna');
      assert.equal(start.thinking, legacyModels ? 'high' : 'medium');
    }
  });
}

for (const legacyModels of [false, true]) {
  test(`active unit admission checks the ${legacyModels ? 'historical' : 'dedicated'} model and effort`, async (t) => {
    const unitId = accepted.depth.filter(row => row.decision === 'expand').at(-1).componentId;
    const fixture = await compactNativeFixture({ version: 5, mode: 'parallel', legacyModels,
      unitModel: 'openai-codex/gpt-6-luna:medium', activeUnitId: unitId });
    t.after(fixture.dispose);
    const context = { projectRoot: fixture.projectRoot, inputRef: fixture.inputRef,
      label: 'p1-units', unitId };
    const loaded = await loadCompactPrefix(context);
    assert.equal(loaded.active.model, legacyModels ? 'openai-codex/gpt-6.1-sol' : 'openai-codex/gpt-6-luna');
    const active = fixture.journal.find(row => row.kind === 'agent_start' && row.callId === loaded.active.callId);
    active.thinking = 'low';
    await fixture.save();
    await assert.rejects(loadCompactPrefix(context), { code: 'COMPACT_ACTIVE_MODEL' });
  });
}
for (const [name, options, reason, calls] of [
  ['explicit source-review refusal', {}, 'stage_blocked', 2],
  ['terminal malformed response', { malformed: true }, 'COMPACT_DOMAIN_STAGE', 2],
  ['physical source-review failure', { failedChild: true }, 'Synthetic child failure', 1],
])
  test(`synthetic native reconstruction preserves R0–R6 after ${name}`, async (t) => {
    const f = await compactNativeFixture(options);
    t.after(f.dispose);
    const result = await verify(f);
    assert.equal(result.accepted, false);
    assert.equal(result.reason, reason);
    assert.deepEqual(result.completedStages, ['R0', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6']);
    assert.equal(result.calls.length, calls);
    assert.equal(result.output, null);
    assert.equal(result.sourceReadVolume.bytes, 0);
    assert.equal(result.sourceReadVolume.scope, 'completed-published-calls');
    assert.equal(result.callCounts.physicalStarted, 2);
    assert.equal(result.callCounts.verifiedCompleted, calls);
    assert.equal(result.sourceReadVolume.complete, !options.malformed && !options.failedChild);
  });
for (const [name, mutate] of [
  [
    'changed applied budget',
    (f) => {
      f.journal[0].message = f.journal[0].message.replace('toolCalls=200', 'toolCalls=201');
    },
  ],
  [
    'missing child start',
    (f) => {
      f.journal.splice(
        f.journal.findIndex((row) => row.kind === 'agent_start' && row.callId === 'call-0002'),
        1,
      );
    },
  ],
  [
    'duplicate physical identity',
    (f) => {
      f.journal.push(f.journal.find((row) => row.kind === 'agent_start'));
    },
  ],
  [
    'foreign terminal summary',
    (f) => {
      f.terminal.result.researchRevision = 2;
    },
  ],
  [
    'foreign replay answer',
    (f) => {
      f.replay[0].text = '{}';
    },
  ],
  [
    'unsupported replay version',
    (f) => {
      f.replay[0].v = 3;
    },
  ],
  [
    'nonboolean replay outcome',
    (f) => {
      f.replay[0].ok = 'true';
    },
  ],
  [
    'duplicated successful admission',
    (f) => {
      f.replay.push({ ...f.replay[0], seq: 2 });
      f.terminal.replay.freshCalls = 3;
    },
  ],
  [
    'unsettled successful receipt',
    (f) => {
      f.replay.pop();
      f.terminal.replay.freshCalls = 1;
    },
  ],
  [
    'reused lineage',
    (f) => {
      f.binding.rootLineageId = 'prior-run';
    },
  ],
])
  test(`synthetic native admission refuses ${name}`, async (t) => {
    const f = await compactNativeFixture();
    t.after(f.dispose);
    mutate(f);
    await f.save();
    await assert.rejects(verify(f));
  });
test('a republished changed response still must join its actual native child', async (t) => {
  const f = await compactNativeFixture();
  t.after(f.dispose);
  const record = f.artifacts.find((row) => row.name === 'compact-call.json');
  const path = resolve(f.runDir, 'runtime/artifacts', record.relativePath);
  const value = JSON.parse(await readFile(path, 'utf8'));
  value.response.proposal.researchRevision = 2;
  const bytes = JSON.stringify(value);
  record.sha256 = createHash('sha256').update(bytes).digest('hex');
  record.size = Buffer.byteLength(bytes);
  await writeFile(path, bytes);
  await f.save();
  await assert.rejects(verify(f), { code: 'COMPACT_EVENT_CALL' });
});
test('terminal refusal does not allow another active preparation', async (t) => {
  const f = await compactNativeFixture();
  t.after(f.dispose);
  await assert.rejects(
    loadCompactPrefix({ projectRoot: f.projectRoot, inputRef: f.inputRef, label: 'p1-authorBuild', unitId: '' }),
    { code: 'COMPACT_NOT_RUNNING' },
  );
});

test('failed native admission needs an actual physical failure observation', async (t) => {
  const f = await compactNativeFixture({ failedChild: true });
  t.after(f.dispose);
  f.journal.splice(
    f.journal.findIndex((row) => row.kind === 'error'),
    1,
  );
  await f.save();
  await assert.rejects(verify(f), { code: 'COMPACT_ADMISSION' });
});

test('production replay retains verified no_progress despite a paraphrased reason', async (t) => {
  const f = await compactNativeFixture({ noProgress: true });
  t.after(f.dispose);
  const result = await verify(f);
  assert.equal(result.accepted, false);
  assert.equal(result.reason, 'no_progress');
  assert.equal(f.terminal.result.reason, 'no_progress');
  assert.equal(result.callCounts.physicalStarted, 2);
});
test('a model cannot forge the Node no_progress decision', async (t) => {
  const f = await compactNativeFixture({ forgedNoProgress: true });
  t.after(f.dispose);
  await assert.rejects(verify(f), { code: 'COMPACT_DECISION' });
});

const toolResult = (child, id) => child.transcript.find((row) => row.message?.toolCallId === id).message;
for (const [name, mutate] of [
  [
    'unknown prepare outcome',
    (c) => {
      delete toolResult(c, 'prepare-1').isError;
    },
  ],
  [
    'missing prepare text',
    (c) => {
      delete toolResult(c, 'prepare-1').content[0].text;
    },
  ],
  ['manual v2 with no observed work', (c) => c.transcript.splice(2)],
  ['missing prepare', (c) => c.transcript.splice(2, 2)],
  [
    'duplicated prepare',
    (c) => {
      c.transcript[4].message.content[0] = { ...c.transcript[2].message.content[0], id: 'proposal-1' };
      c.transcript[5].message.toolName = 'bash';
    },
  ],
  [
    'failed prepare with a subject result',
    (c) => {
      toolResult(c, 'prepare-1').isError = true;
    },
  ],
  [
    'foreign prepared paths',
    (c) => {
      toolResult(c, 'prepare-1').content[0].text = '{"assignmentPath":"/other","instructionsPath":"/other"}';
    },
  ],
  ['missing finish', (c) => c.transcript.splice(6, 2)],
  [
    'failed finish',
    (c) => {
      toolResult(c, 'finish-1').isError = true;
    },
  ],
  ['unread final response', (c) => c.transcript.splice(8, 2)],
  [
    'final response read before finish',
    (c) => {
      const read = c.transcript.splice(8, 2);
      c.transcript.splice(6, 0, ...read);
    },
  ],
  [
    'truncated response with no continuation',
    (c) => {
      toolResult(c, 'read-1').details = { truncation: { truncated: true } };
    },
  ],
  [
    'changed observed response',
    (c) => {
      toolResult(c, 'read-1').content[0].text = '{}';
    },
  ],
  [
    'proposal write after finish',
    (c) => {
      const write = c.transcript.splice(4, 2);
      c.transcript.splice(6, 0, ...write);
    },
  ],
  [
    'finish with a foreign response path',
    (c) => {
      const r = toolResult(c, 'finish-1');
      r.content[0].text = r.content[0].text.replace('final-response.json', 'foreign.json');
    },
  ],
])
  test(`production replay refuses ${name}`, async (t) => {
    const f = await compactNativeFixture();
    t.after(f.dispose);
    mutate(f.children[0]);
    await f.save();
    const code = ['truncated response with no continuation', 'changed observed response'].includes(name)
      ? 'HANDOFF_READ'
      : name === 'proposal write after finish'
        ? 'COMPACT_HANDOFF_TOOL'
        : 'COMPACT_HANDOFF';
    await assert.rejects(verify(f), { code });
  });
for (const name of ['proposalPath', 'responsePath'])
  test(`production replay refuses a changed current ${name}`, async (t) => {
    const f = await compactNativeFixture();
    t.after(f.dispose);
    await writeFile(f.children[0][name], '{}');
    await assert.rejects(verify(f), { code: 'COMPACT_HANDOFF' });
  });
test('a real prepare refusal preserves only its observed closed fallback', async (t) => {
  const f = await compactNativeFixture({ prepareRefused: true });
  t.after(f.dispose);
  const result = await verify(f);
  assert.equal(result.accepted, false);
  assert.equal(result.reason, 'stage_blocked');
  assert.deepEqual(result.completedStages, []);
  assert.equal(result.callCounts.physicalStarted, 1);
  assert.equal(result.callCounts.verifiedCompleted, 1);
  const returned = f.children[0].transcript.at(-2).message.content[0];
  returned.arguments.value.proposal.gaps[0].reason = 'An invented different failure.';
  await f.save();
  await assert.rejects(verify(f));
});

// Insert one extra observed call and its result, and count it in the native receipt.
function insertExtraWork(c, callPosition, resultPosition, tool, args) {
  c.transcript.splice(callPosition, 0, {
    type: 'message',
    message: { role: 'assistant', content: [{ type: 'toolCall', id: 'extra-work', name: tool, arguments: args }] },
  });
  c.transcript.splice(resultPosition, 0, {
    type: 'message',
    message: {
      role: 'toolResult',
      toolCallId: 'extra-work',
      toolName: tool,
      isError: false,
      content: [{ type: 'text', text: 'Successful extra operation.' }],
    },
  });
  c.receipt.spent.toolCalls++;
  c.receipt.spent.assistantTurns++;
  c.receipt.rawTurns.splice(-1, 0, { responseId: 'extra-response', terminal: 'completed', workTools: true, calls: [] });
}
for (const [name, position, tool, args] of [
  ['unassigned private read', 6, 'read', { path: '/private/unassigned-secret.txt' }],
  ['source path through direct read', 6, 'read', { path: '/tmp/committed-source.py' }],
  ['bash writer before finish', 6, 'bash', { command: 'printf fake > final-response.json' }],
  ['bash writer after finish', 8, 'bash', { command: 'printf fake > final-response.json' }],
  ['unknown writer before finish', 6, 'mystery_writer', {}],
  ['extra work read after finish', 8, 'read', { path: '/other/method.md' }],
  ['foreign author edit', 6, 'edit', { path: '/other/map.mjs', oldText: 'a', newText: 'b' }],
  ['method search through rg', 6, 'bash', { command: "rg -n 'validateRelationsPayload' src/research/admission-body.js" }],
  ['multi-line long search', 6, 'bash', { command: `grep -n x \\\n  ${'a'.repeat(300)}` }],
])
  test(`production verifier refuses ${name}`, async (t) => {
    const f = await compactNativeFixture();
    t.after(f.dispose);
    insertExtraWork(f.children[0], position, position + 1, tool, args);
    await f.save();
    // LM-128: the refusal names the refused tool by call id and shape on one bounded line; bash arguments stay
    // in the native transcript because the refusal text crosses into the next role.
    const detail =
      tool === 'bash'
        ? `call extra-work, executable ${args.command.trim().split(/\s+/u)[0]}; arguments withheld`
        : args.path
          ? `call extra-work, path ${args.path}`
          : 'call extra-work, arguments withheld';
    await assert.rejects(verify(f), (error) => {
      assert.equal(error.code, 'COMPACT_HANDOFF_TOOL');
      assert.ok(error.message.includes(tool), error.message);
      assert.ok(error.message.includes(`(${detail}`), error.message);
      if (tool === 'bash') assert.ok(!error.message.includes(args.command.trim().split(/\s+/u)[1]), error.message);
      assert.doesNotMatch(error.message, /\n/u);
      assert.ok(error.message.length < 600, error.message);
      return true;
    });
  });
for (const [command, executable] of [
  ["curl -H 'Authorization: Bearer TEST_SECRET_123' 'https://user:pw@example.test/x?token=abc123' --password hunter2", 'curl'],
  ['curl -H Cookie:"session=COOKIE_123" https://example.test', 'curl'],
  ['curl -H Authorization:"Basic dXNlcjpwYXNz" https://example.test', 'curl'],
  ['tool --password "prefix\\"SUFFIX_123"', 'other'],
  ['API_KEY=n4Gv9Bz2-Lq8Hr5Ms0_Yd3Kx7Pc1-Vt6Jn4Qa9 tool', 'other'],
  ['TOKEN=prefix\\ SECRET_SUFFIX rg -n needle', 'other'],
  ['TOKEN=prefix\\\nSECRET_SUFFIX rg -n needle', 'other'],
  ['https://user:pw@host/SECRET_123 --flag', 'other'],
  ['/tmp/SECRET_EXECUTABLE_123 --flag', 'other'],
  ['/opt/homebrew/bin/rg -n TEST_SECRET_123 src', 'rg'],
])
  test(`a refused call is named without its arguments: ${command.slice(0, 24)}`, async (t) => {
    const f = await compactNativeFixture();
    t.after(f.dispose);
    insertExtraWork(f.children[0], 6, 7, 'bash', { command });
    await f.save();
    await assert.rejects(verify(f), (error) => {
      assert.equal(error.code, 'COMPACT_HANDOFF_TOOL');
      assert.ok(error.message.includes(`(call extra-work, executable ${executable}; arguments withheld`), error.message);
      for (const secret of ['TEST_SECRET', 'user:pw', 'abc123', 'hunter2', 'COOKIE_123', 'dXNlcjpwYXNz', 'SUFFIX', 'n4Gv9Bz2', 'SECRET'])
        assert.ok(!error.message.includes(secret), secret);
      return true;
    });
  });
test('naming a very long refused command stays bounded', { timeout: 10_000 }, async (t) => {
  const f = await compactNativeFixture();
  t.after(f.dispose);
  insertExtraWork(f.children[0], 6, 7, 'bash', { command: 'rg ' + 'token-'.repeat(100_000) });
  await f.save();
  await assert.rejects(verify(f), (error) => {
    assert.equal(error.code, 'COMPACT_HANDOFF_TOOL');
    assert.match(error.message, /executable rg; arguments withheld/u);
    assert.ok(error.message.length < 600, error.message);
    return true;
  });
});
test('another refused tool shows neither its path nor its argument keys, however many', { timeout: 10_000 }, async (t) => {
  const f = await compactNativeFixture();
  t.after(f.dispose);
  const args = { path: '/tmp/SECRET_PATH_123' };
  for (let index = 0; index < 100_000; index++) args[`SECRET_KEY_${index}`] = index;
  insertExtraWork(f.children[0], 6, 7, 'mystery_writer', args);
  await f.save();
  await assert.rejects(verify(f), (error) => {
    assert.equal(error.code, 'COMPACT_HANDOFF_TOOL');
    assert.ok(error.message.includes('mystery_writer tool for research (call extra-work, arguments withheld'), error.message);
    assert.ok(!error.message.includes('SECRET'), error.message);
    return true;
  });
});
test('a call still running when finish starts is named as unfinished work', async (t) => {
  const f = await compactNativeFixture();
  t.after(f.dispose);
  insertExtraWork(f.children[0], 6, 9, 'read', { path: '/other/method.md' });
  await f.save();
  await assert.rejects(verify(f), (error) => {
    assert.equal(error.code, 'COMPACT_HANDOFF_TOOL');
    assert.match(error.message, /must complete before finish; unfinished read \(call extra-work, path \/other\/method\.md\)/u);
    return true;
  });
});

test('recorded instructions1 uses its original exact typed schema; a fresh run requires instructions5', async (t) => {
  const { readCompactNative } = await import('../../scripts/lib/workflow/compact-native-evidence.mjs');
  const { mapInputSchema } = await import('../../scripts/lib/workflow/schemas.mjs');
  const { contract } = await import('./fixtures.mjs');
  const f = await compactNativeFixture({ version: 5, instructionVersion: 1 });
  t.after(f.dispose);
  const native = await readCompactNative({ projectRoot: f.projectRoot, runId: f.runId, terminalRequired: true }, contract);
  assert.equal(native.input.instructions.schemaVersion, 1);
  assert.deepEqual(f.binding.typedInput.schema.properties.instructions.properties.schemaVersion.enum, [1]);
  assert.deepEqual(mapInputSchema(contract, {compact:true}).properties.instructions.properties.schemaVersion.enum, [5]);
  const context={projectRoot:f.projectRoot,inputRef:native.inputRef,label:'',unitId:''};
  const old=await loadCompactPrefix(context,{terminalRequired:true,historical:true});
  assert.equal(old.state.packet.projection.views.length,2);
  await assert.rejects(loadCompactPrefix(context,{terminalRequired:true}),error=>error.code==='METHOD_CHANGED');
});

test('actual compact finish CLI admits multi-level overview-to-child under instructions5 and refuses unreachable child views before publishing', async (t) => {
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const { fileURLToPath } = await import('node:url');
  const { access } = await import('node:fs/promises');
  const { researchResponse } = await import('./compact-fixtures.mjs');
  const { startCompactAdmission } = await import('../../scripts/lib/workflow/compact-admission.mjs');
  const { contract } = await import('./fixtures.mjs');
  const cli = fileURLToPath(new URL('../../scripts/lib/workflow/compact-native.mjs',import.meta.url));
  const run=promisify(execFile);

  const badFixture = await compactNativeFixture({version:5,activeResearch:true});
  t.after(badFixture.dispose);
  const badContext=JSON.stringify({projectRoot:badFixture.projectRoot,inputRef:badFixture.inputRef,label:'p1-research',unitId:''});
  const badPrepared=JSON.parse((await run(process.execPath,[cli,'--context',badContext,'--action','prepare'])).stdout);
  const badAssignment=JSON.parse(await readFile(badPrepared.assignmentPath,'utf8'));
  const multiTemplate=researchResponse({ ...badFixture.input, multiViewFixture: true },startCompactAdmission(contract));
  const unreachable=structuredClone(multiTemplate);
  unreachable.payload.stages.at(-1).payload.projection.links = [];
  await writeFile(badAssignment.proposalPath,JSON.stringify(unreachable));
  await assert.rejects(run(process.execPath,[cli,'--context',badContext,'--action','finish','--proposal',badAssignment.proposalPath]),
    error=>error.code===2 && error.stderr.includes('UNREACHABLE_VIEW'));
  await assert.rejects(access(resolve(badAssignment.proposalPath,'../final-response.json')),error=>error.code==='ENOENT');

  const okFixture = await compactNativeFixture({version:5,activeResearch:true});
  t.after(okFixture.dispose);
  const okContext=JSON.stringify({projectRoot:okFixture.projectRoot,inputRef:okFixture.inputRef,label:'p1-research',unitId:''});
  const okPrepared=JSON.parse((await run(process.execPath,[cli,'--context',okContext,'--action','prepare'])).stdout);
  const okAssignment=JSON.parse(await readFile(okPrepared.assignmentPath,'utf8'));
  const validMulti=researchResponse({ ...okFixture.input, multiViewFixture: true },startCompactAdmission(contract));
  await writeFile(okAssignment.proposalPath,JSON.stringify(validMulti));
  const receipt=JSON.parse((await run(process.execPath,[cli,'--context',okContext,'--action','finish','--proposal',okAssignment.proposalPath])).stdout);
  assert.equal(receipt.status,'accepted');
  const saved=JSON.parse(await readFile(resolve(okAssignment.proposalPath,'../final-response.json'),'utf8'));
  assert.equal(saved.proposal.payload.stages.at(-1).payload.projection.views.length,2);
});
