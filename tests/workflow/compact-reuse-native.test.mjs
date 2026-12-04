/** Synthetic persisted native-format fixtures, never positive model-run evidence. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, readFile, mkdir, symlink, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { compactNativeFixture } from './compact-native-fixture.mjs';
import { loadCompactPrefix, prepareCompactReuse } from '../../scripts/lib/workflow/compact-prefix.mjs';
import { emptyCompactReuse } from '../../scripts/lib/workflow/compact-reuse.mjs';
import { verifyCompactRun } from '../../scripts/lib/workflow/compact-report.mjs';
import { compactCallReads } from '../../scripts/lib/workflow/compact-handoff.mjs';
import { auditSourceOperations } from '../../scripts/lib/workflow/compact-access.mjs';
import { startCompactAdmission } from '../../scripts/lib/workflow/compact-admission.mjs';
import { contract } from './fixtures.mjs';

async function pair(t, { reuseKept = true } = {}) {
  const origin = await compactNativeFixture({ version: 5, reuseKept });
  t.after(origin.dispose);
  const input = {
    ...origin.input,
    artifactRoot: origin.input.artifactRoot + '-new',
    executionMode: 'verified-reuse',
    reuse: emptyCompactReuse(),
  };
  if (!reuseKept) delete input.reuse.prefix.kept;
  input.reuse.selection = {
    origin: { projectRoot: origin.projectRoot, runId: origin.runId },
    through: 'R6',
    unitIds: [],
    edit: { target: '', unitIds: [], instruction: '' },
  };
  const reuse = await prepareCompactReuse(input);
  assert.equal(reuse.prefix.through, 'R6');
  const current = await compactNativeFixture({ version: 5, reuse, reuseKept });
  t.after(current.dispose);
  return { origin, current };
}
function methodRead(fixture, { path, text }) {
  const child = fixture.children[0],
    id = 'method-before-prepare';
  child.transcript.splice(
    2,
    0,
    {
      type: 'message',
      message: { role: 'assistant', content: [{ type: 'toolCall', id, name: 'read', arguments: { path } }] },
    },
    {
      type: 'message',
      message: {
        role: 'toolResult',
        toolCallId: id,
        toolName: 'read',
        isError: false,
        content: [{ type: 'text', text }],
      },
    },
  );
  child.receipt.spent.toolCalls++;
  child.receipt.spent.assistantTurns++;
  child.receipt.rawTurns.unshift({
    responseId: 'method-preparation',
    terminal: 'completed',
    workTools: true,
    calls: [],
  });
}
test('declared pre-prepare method reads match captured text and do not count as source coverage', async (t) => {
  const fixture = await compactNativeFixture({ version: 5 });
  t.after(fixture.dispose);
  const method = fixture.input.methods[0];
  methodRead(fixture, method);
  await fixture.save();
  const result = await verifyCompactRun(fixture);
  assert.equal(result.sourceReadVolume.bytes, 0);
  assert.equal(result.callCounts.verifiedCompleted, 2);
  assert.equal(result.accepted, false);
});
test('a relative method reference resolves from the observed cwd to one declared file', async (t) => {
  const fixture = await compactNativeFixture({ version: 5 });
  t.after(fixture.dispose);
  const method = fixture.input.methods[0];
  methodRead(fixture, { ...method, path: method.path.slice(fixture.input.projectRoot.length + 1) });
  await fixture.save();
  const result = await verifyCompactRun(fixture);
  assert.equal(result.callCounts.verifiedCompleted, 2);
  assert.equal(result.sourceReadVolume.bytes, 0);
});
test('symlink plus dot traversal is refused even when alternate text matches the declared method', async (t) => {
  const f = await compactNativeFixture({ version: 5 });
  t.after(f.dispose);
  const method = f.input.methods[0],
    external = resolve(f.projectRoot, 'external'),
    nested = resolve(external, 'nested');
  await mkdir(nested, { recursive: true });
  const other = resolve(external, 'admission-body.js');
  await writeFile(other, method.text);
  await symlink(nested, resolve(f.input.productRoot, 'src/research/alias'));
  const raw = 'product/src/research/alias/../admission-body.js',
    rawAbsolute = f.projectRoot + '/' + raw;
  assert.equal(resolve(f.projectRoot, raw), method.path);
  assert.equal(await readFile(rawAbsolute, 'utf8'), method.text);
  assert.notEqual((await stat(rawAbsolute)).ino, (await stat(method.path)).ino);
  methodRead(f, { path: raw, text: method.text });
  await f.save();
  await assert.rejects(verifyCompactRun(f), /first prepare|COMPACT_HANDOFF/u);
  const state = startCompactAdmission(contract),
    child = f.children[0];
  await assert.rejects(
    auditSourceOperations(
      { input: f.input },
      state.packet,
      { ...child, stage: 'research', spent: child.receipt.spent },
      { projectRoot: f.projectRoot, inputRef: f.inputRef, label: 'p1-research', unitId: '' },
      { allowedReads: compactCallReads(f.input, child.callId, state), proposalPath: child.proposalPath },
    ),
    { code: 'SOURCE_TOOL_UNSUPPORTED' },
  );
});
for (const [name, alter, pattern] of [
  [
    'changed observed method text',
    (row) => ({ ...row, text: row.text + 'other' }),
    /Observed text|HANDOFF_READ/u,
  ],
  [
    'unknown global method path',
    (row) => ({ ...row, path: '/private/global/rules.md' }),
    /COMPACT_HANDOFF|first prepare/u,
  ],
])
  test('method replay refuses ' + name, async (t) => {
    const fixture = await compactNativeFixture({ version: 5 });
    t.after(fixture.dispose);
    methodRead(fixture, alter(fixture.input.methods[0]));
    await fixture.save();
    await assert.rejects(verifyCompactRun(fixture), pattern);
  });
test('a changed real method stops the current prepared root', async (t) => {
  const fixture = await compactNativeFixture({ version: 5 });
  t.after(fixture.dispose);
  await writeFile(fixture.input.methods[0].path, 'Изменённый текущий метод.');
  await assert.rejects(loadCompactPrefix({ projectRoot: fixture.projectRoot, inputRef: fixture.inputRef, label: '', unitId: '' }, { terminalRequired: true }), /changed after preparation/u);
  assert.equal((await verifyCompactRun(fixture)).callCounts.verifiedCompleted, 2);
});
test('synthetic two-root reconstruction distinguishes seven imported stages from one fresh call', async (t) => {
  const { origin, current } = await pair(t);
  const before = await readFile(resolve(origin.runDir, 'runtime/launch-binding.json'), 'utf8');
  const result = await verifyCompactRun(current);
  assert.equal(result.accepted, false);
  assert.equal(result.reason, 'stage_blocked');
  assert.equal(result.callCounts.physicalStarted, 1);
  assert.equal(result.callCounts.importedStages, 7);
  assert.equal(result.calls[0].stage, 'sourceReviewer');
  assert.deepEqual(result.completedStages, ['R0', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6']);
  assert.equal(await readFile(resolve(origin.runDir, 'runtime/launch-binding.json'), 'utf8'), before);
});
test('roots prepared before kept R4 groups keep their exact typed schema, prefix, and import record', async (t) => {
  const { origin, current } = await pair(t, { reuseKept: false });
  for (const root of [origin, current]) {
    assert.equal(Object.hasOwn(root.input.reuse.prefix, 'kept'), false);
    assert.equal(Object.hasOwn(root.binding.typedInput.schema.properties.reuse.properties.prefix.properties, 'kept'), false);
  }
  const result = await verifyCompactRun(current);
  assert.equal(result.reason, 'stage_blocked');
  assert.equal(result.callCounts.importedStages, 7);
  assert.deepEqual(result.completedStages, ['R0', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6']);
  const fresh = await pair(t);
  assert.deepEqual(fresh.current.input.reuse.prefix.kept, []);
  assert.equal(Object.hasOwn(fresh.current.binding.typedInput.schema.properties.reuse.properties.prefix.properties, 'kept'), true);
});
test('replaying a frozen input refuses changed origin handoff instead of silently refreshing', async (t) => {
  const { origin, current } = await pair(t);
  await writeFile(origin.children[0].proposalPath, '{}');
  await assert.rejects(verifyCompactRun(current), /Current proposal|текущ|handoff|proposal/iu);
});
test('forged prepared payload cannot bypass the actual origin replay', async (t) => {
  const { current } = await pair(t);
  const input = current.binding.typedInput.value;
  input.reuse.prefix.stages[1].payload.project.name += ' forged';
  // Republish the synthetic input honestly at its native transport boundary.
  // The current Node owner must still compare against the independent origin.
  const record = current.artifacts.find((row) => row.name === 'run-input.json');
  const { createHash } = await import('node:crypto');
  const bytes = JSON.stringify(input);
  record.sha256 = createHash('sha256').update(bytes).digest('hex');
  record.size = Buffer.byteLength(bytes);
  current.inputRef.sha256 = record.sha256;
  await writeFile(resolve(current.runDir, 'runtime/artifacts', record.relativePath), bytes);
  // Keep this synthetic transport/ownership layer consistent so the independent
  // origin replay, rather than the earlier root-identity guard, rejects the forgery.
  await writeFile(
    resolve(current.input.artifactRoot, '.map-run.json'),
    JSON.stringify({
      schemaVersion: 1,
      projectRoot: current.projectRoot,
      runId: current.runId,
      inputRef: current.inputRef,
    }),
  );
  await current.save();
  await assert.rejects(verifyCompactRun(current), /REUSE_PREPARED_CHANGED|Provenance|applicability/u);
});
test('a missing origin run is refused before importing subject values', async (t) => {
  const { current } = await pair(t);
  const value = structuredClone(current.input);
  value.reuse.selection.origin.runId = 'missing-origin';
  await assert.rejects(prepareCompactReuse(value), /ENOENT/u);
});

for (const importedIndex of [0, 1, 2])
  test('persisted active R4 uses filtered native ordinal with import ' + importedIndex, async (t) => {
    const origin = await compactNativeFixture({ version: 5, mode: 'parallel' });
    t.after(origin.dispose);
    const { applyCompactReuse } = await import('../../scripts/lib/workflow/compact-reuse.mjs');
    const { researchResponse } = await import('./compact-fixtures.mjs');
    const { admitCompactResponse } = await import('../../scripts/lib/workflow/compact-admission.mjs');
    const initial = applyCompactReuse(contract, origin.input).state;
    const units = admitCompactResponse(
      contract,
      origin.input,
      initial,
      'research',
      researchResponse(origin.input, initial),
    ).route.units;
    const input = {
      ...origin.input,
      artifactRoot: origin.input.artifactRoot + '-new',
      executionMode: 'verified-reuse',
      reuse: emptyCompactReuse(),
    };
    input.reuse.selection = {
      origin: { projectRoot: origin.projectRoot, runId: origin.runId },
      through: 'R3',
      unitIds: [units[importedIndex].id],
      edit: { target: '', unitIds: [], instruction: '' },
    };
    const reuse = await prepareCompactReuse(input);
    assert.equal(reuse.units.length, 1);
    const remaining = units.filter((_, index) => index !== importedIndex),
      activeUnitId = remaining.at(-1).id;
    const current = await compactNativeFixture({ version: 5, mode: 'parallel', reuse, activeUnitId });
    t.after(current.dispose);
    const context = {
      projectRoot: current.projectRoot,
      inputRef: current.inputRef,
      label: 'p1-units',
      unitId: activeUnitId,
    };
    const loaded = await loadCompactPrefix(context);
    assert.equal(loaded.active.slotKey.split('\u001f').at(-1), '1');
    assert.equal(loaded.state.route.stage, 'units');
    assert.equal(loaded.events.length, 1);
    for (const row of current.journal.filter((row) => row.callId === loaded.active.callId))
      row.slotKey = 'units\u001fp1-units\u001f0';
    await current.save();
    await assert.rejects(loadCompactPrefix(context), { code: 'COMPACT_ACTIVE_CALL' });
  });
