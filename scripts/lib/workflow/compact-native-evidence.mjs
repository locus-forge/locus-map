import { readFile, realpath, stat, lstat, mkdir, writeFile } from 'node:fs/promises';
import { resolve, dirname, relative, isAbsolute } from 'node:path';
import { isDeepStrictEqual as equal } from 'node:util';
import { createHash } from 'node:crypto';
import {
  nativeRunDirectory,
  confinedNativeFile,
  readNativeIndex,
  readNativeArtifact,
} from './native-artifacts.mjs';
import { checkMapInput, checkMapBudget, mapPhysicalCallLimit } from './route.mjs';
import { compactReceiptVersion } from './compact-route.mjs';
import { mapInputSchema, compactResponseSchema } from './schemas.mjs';
import { auditNativeCall, stageForLabel } from './native-calls.mjs';
import { materializeSourceEvidence } from '../../../src/authoring/sourceEvidence.mjs';
export const nativeRef = (row) => ({
  runId: row.runId,
  artifactId: row.artifactId,
  name: row.name,
  sha256: row.sha256,
});
const fail = (code, message) => {
  throw Object.assign(new Error(message), { code });
};
async function json(path) {
  return JSON.parse(await readFile(path, 'utf8'));
}
function contains(parent, child) {
  const path = relative(parent, child);
  return path === '' || (path !== '..' && !path.startsWith('../') && !isAbsolute(path));
}
async function normalParent(path) {
  let parent = dirname(path);
  for (;;) {
    try {
      if ((await realpath(parent)) !== parent || !(await stat(parent)).isDirectory())
        fail('RUN_PATH', 'The result parent must be a real directory: ' + parent);
      return;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      parent = dirname(parent);
    }
  }
}
/** Shared by preflight and the actual Node consumer, including a direct typed launch. */
export async function assertMapLaunchPaths(input, { newArtifactRoot = false } = {}) {
  for (const field of ['projectRoot', 'productRoot']) {
    if ((await realpath(input[field])) !== input[field] || !(await stat(input[field])).isDirectory())
      fail('RUN_PATH', 'A real directory is required: ' + field);
    if (contains(input.artifactRoot, input[field]))
      fail('RUN_PATH', 'The result cannot contain the project or the product.');
  }
  if (!(await stat(input.chromiumPath)).isFile() || contains(input.artifactRoot, input.chromiumPath))
    fail('RUN_PATH', 'A separate Chromium executable is required.');
  await stat(resolve(input.productRoot, 'scripts/build-map.mjs'));
  await normalParent(input.artifactRoot);
  for (const source of input.sources) {
    const actual = await realpath(source.root);
    if (
      !(await stat(actual)).isDirectory() ||
      contains(input.artifactRoot, actual) ||
      contains(input.artifactRoot, source.root)
    )
      fail('RUN_PATH', 'The result cannot contain a source.');
    if (source.type === 'document')
      await materializeSourceEvidence(
        [
          {
            id: 'launch-document',
            type: 'document',
            path: source.identity,
            revision: source.revision,
            lines: { start: 1, end: 1 },
          },
        ],
        {
          documents: {
            [source.identity]: { root: source.root, path: source.path, revision: source.revision },
          },
        },
      );
  }
  try {
    const info = await lstat(input.artifactRoot);
    if (newArtifactRoot || !info.isDirectory() || (await realpath(input.artifactRoot)) !== input.artifactRoot)
      fail('ARTIFACT_ROOT', 'A new separate result directory without symbolic links is required.');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}
function rootClaim(native) {
  return {
    schemaVersion: 1,
    projectRoot: native.projectRoot,
    runId: native.runId,
    inputRef: native.inputRef,
  };
}
/** A semantic ownership record, not authenticity or acceptance of the result. */
export async function assertCompactArtifactRoot(native) {
  if (native.input.schemaVersion !== 5) return false;
  await assertMapLaunchPaths(native.input);
  try {
    await lstat(native.input.artifactRoot);
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
  const marker = resolve(native.input.artifactRoot, '.map-run.json');
  // Parallel R4 may start this new root. Only the short exclusive mkdir→write gap is retried.
  for (let attempt = 0; attempt <= 10; attempt++) {
    try {
      if (
        !(await lstat(marker)).isFile() ||
        (await realpath(marker)) !== marker ||
        !equal(await json(marker), rootClaim(native))
      )
        fail('ARTIFACT_ROOT', 'The result directory belongs to another run or input.');
      return true;
    } catch (error) {
      if ((error.code !== 'ENOENT' && !(error instanceof SyntaxError)) || attempt === 10)
        fail('ARTIFACT_ROOT', 'The existing directory was not created by the current Node prepare.');
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }
}
export async function claimCompactArtifactRoot(native) {
  if (native.input.schemaVersion !== 5 || (await assertCompactArtifactRoot(native))) return;
  await mkdir(dirname(native.input.artifactRoot), { recursive: true });
  try {
    await mkdir(native.input.artifactRoot);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    await assertCompactArtifactRoot(native);
    return;
  }
  await writeFile(
    resolve(native.input.artifactRoot, '.map-run.json'),
    JSON.stringify(rootClaim(native), null, 2) + '\n',
    { flag: 'wx' },
  );
}
export async function nativeJournal(runDir) {
  const text = await readFile(await confinedNativeFile(runDir, 'runtime/journal.ndjson'), 'utf8');
  if (text && !text.endsWith('\n'))
    fail('JOURNAL_INCOMPLETE', 'The current native journal record is incomplete.');
  return text.split('\n').filter(Boolean).map(JSON.parse);
}
function appliedBudget(journal) {
  const rows = journal.filter(
    (row) =>
      row.kind === 'log' && row.source === 'runtime' && row.message?.startsWith('[workflow:budget] applied '),
  );
  const match =
    rows.length === 1 &&
    /^\[workflow:budget\] applied concurrency=(\d+) totalAgents=(\d+) runtimeMs=(\d+) timeoutMs=(\d+) toolCalls=(\d+) turns=(\d+)$/u.exec(
      rows[0].message,
    );
  if (!match) fail('NATIVE_BUDGET', 'One supported finite applied native budget is required before work.');
  return Object.fromEntries(
    ['concurrency', 'totalAgents', 'runtimeMs', 'timeoutMs', 'toolCalls', 'turns'].map((key, index) => [
      key,
      Number(match[index + 1]),
    ]),
  );
}
export async function readCompactNative(
  { projectRoot, runId, inputRef, terminalRequired = false },
  contract,
) {
  const runDir = nativeRunDirectory(projectRoot, runId);
  const binding = await json(await confinedNativeFile(runDir, 'runtime/launch-binding.json'));
  const identity = binding.scriptIdentity;
  const sourcePath = resolve(
    projectRoot,
    '.locus-pi/workflows/locus-map-compact/locus-map-compact.workflow.mjs',
  );
  if (
    binding.schema !== 'locus-pi.workflow-launch-binding.v4' ||
    binding.runId !== runId ||
    binding.rootLineageId !== runId ||
    identity?.schemaVersion !== 2 ||
    identity.identityPolicy !== 'static-node-only-v1' ||
    identity.identityCoverage !== 'self-contained-static' ||
    identity.executionSource !== 'snapshot' ||
    identity.sourcePath !== sourcePath ||
    !/^[a-f0-9]{64}$/u.test(identity.scriptSha256 ?? '') ||
    !Array.isArray(identity.builtinImports) ||
    identity.builtinImports.length ||
    !Array.isArray(identity.unboundDependencies) ||
    identity.unboundDependencies.length ||
    !equal(binding.target, {
      kind: binding.target?.kind,
      ref: binding.target?.kind === 'name' ? 'locus-map-compact' : sourcePath,
      source: 'project',
    }) ||
    !['name', 'scriptPath'].includes(binding.target.kind)
  )
    fail(
      'COMPACT_LAUNCH_IDENTITY',
      'Expected the fresh compact project source and supported frozen native identity.',
    );
  const snapshot = await confinedNativeFile(runDir, `runtime/script-${identity.scriptSha256}.workflow.mjs`);
  // Existing Pi transport identity, not a new ordinary-source pin.
  if (
    snapshot !== identity.snapshotPath ||
    createHash('sha256')
      .update(await readFile(snapshot))
      .digest('hex') !== identity.scriptSha256
  )
    fail('COMPACT_SNAPSHOT', 'The native snapshot differs from its recorded identity.');
  const index = await readNativeIndex(runDir, runId),
    records = index.artifacts.filter((row) => row.kind === 'published' && row.name === 'run-input.json');
  if (records.length !== 1 || (inputRef && !equal(inputRef, nativeRef(records[0]))))
    fail('COMPACT_INPUT_REF', 'One exact current run input publication is required.');
  const ref = nativeRef(records[0]);
  const input = JSON.parse((await readNativeArtifact(projectRoot, ref)).bytes.toString('utf8'));
  if (
    ![4, 5].includes(input.schemaVersion) ||
    input.projectRoot !== resolve(projectRoot) ||
    binding.typedInput?.identity?.kind !== 'json' ||
    binding.typedInput.identity.dialect !== 'locus-json-subset-v1' ||
    binding.typedInput.operatorContext !== undefined ||
    !equal(binding.typedInput.value, input) ||
    !equal(
      binding.typedInput.schema,
      mapInputSchema(contract, { compact: true, version: input.schemaVersion,
        instructionVersion: input.instructions?.schemaVersion,
        unitRole: Object.hasOwn(input.models ?? {}, 'researchUnitAuthor'),
        reuseKept: Object.hasOwn(input.reuse?.prefix ?? {}, 'kept') }),
    )
  )
    fail('COMPACT_TYPED_INPUT', 'The publication differs from the private typed launch.');
  checkMapInput(input, contract);
  const journal = await nativeJournal(runDir);
  if (journal.some((row) => row.runId !== runId)) fail('JOURNAL_RUN', 'Foreign journal record.');
  const budget = appliedBudget(journal);
  checkMapBudget(input, budget);
  let terminal = null;
  try {
    terminal = await json(await confinedNativeFile(runDir, 'runtime/result.json'));
  } catch (error) {
    if (error.code !== 'ENOENT' || terminalRequired) throw error;
  }
  if (
    terminal &&
    (terminal.runId !== runId ||
      !equal(terminal.scriptIdentity, identity) ||
      !equal(terminal.typedInput, binding.typedInput.identity) ||
      !equal(terminal.budget, budget) ||
      !equal(terminal.lineage, { depth: 0, rootRunId: runId }) ||
      terminal.storageRootRunId !== runId ||
      terminal.replay?.recorded !== true ||
      terminal.replay.replayed !== false ||
      terminal.replay.replayedCalls !== 0)
  )
    fail('NOT_FRESH_ROOT', 'Compact admission requires a fresh root native execution.');
  const starts = journal.filter((row) => row.kind === 'agent_start'),
    ends = journal.filter((row) => row.kind === 'agent_end'),
    queued = journal.filter((row) => row.kind === 'agent_queued');
  if (
    starts.length > mapPhysicalCallLimit(input) ||
    starts.length > budget.totalAgents ||
    new Set(starts.map((row) => row.callId)).size !== starts.length ||
    new Set(queued.map((row) => row.callId)).size !== queued.length ||
    ends.some((end) => !starts.some((start) => start.callId === end.callId)) ||
    starts.some((start) => queued.filter((row) => row.callId === start.callId).length !== 1)
  )
    fail('COMPACT_CALLS', 'Native calls exceed their bound or have duplicate/orphan identities.');
  const authority = {
    runId,
    sourceIdentity: identity.scriptSha256,
    inputIdentity: binding.recoveryInputSha256,
    schema: compactResponseSchema(contract, compactReceiptVersion(input)),
  };
  const calls = [];
  const sessions = new Set();
  for (const start of starts) {
    const matches = ends.filter((end) => end.callId === start.callId);
    if (matches.length > 1) fail('DUPLICATE_CHILD_END', 'Duplicate child completion.');
    if (!matches.length || matches[0].status !== 'completed') continue;
    const end = matches[0],
      stage = stageForLabel(start.label);
    const readChild = async (ref, kind) => {
      if (
        ref?.runId !== runId ||
        index.artifacts.filter((row) => row.kind === kind && row.callId === start.callId).length !== 1
      )
        fail('CHILD_ARTIFACT_IDENTITY', 'Expected one artifact of each completed child kind.');
      return readNativeArtifact(projectRoot, ref, {
        kind,
        stage,
        callId: start.callId,
        ...(kind === 'answer' ? {} : { childSessionId: end.childSessionId }),
      });
    };
    const envelope = JSON.parse(
      (await readChild(end.resultEnvelopeArtifact, 'result')).bytes.toString('utf8'),
    );
    const child = JSON.parse(envelope.content),
      answer = (await readChild(end.answerArtifact, 'answer')).bytes.toString('utf8');
    const transcript = (await readChild(end.transcriptArtifact, 'transcript')).bytes
      .toString('utf8')
      .split('\n')
      .filter(Boolean)
      .map(JSON.parse);
    if (
      transcript[0]?.type !== 'session' ||
      transcript[0].version !== 3 ||
      transcript[0].id !== end.childSessionId ||
      sessions.has(end.childSessionId)
    )
      fail('CHILD_TRANSCRIPT', 'A distinct supported child session is required.');
    sessions.add(end.childSessionId);
    const call = auditNativeCall(input, start, end, child, answer, authority);
    calls.push({ ...call, start, end, transcript, receipt: child.outputAcceptance.structuredReceipt });
  }
  let replayText = '';
  try {
    replayText = await readFile(await confinedNativeFile(runDir, 'runtime/replay.ndjson'), 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT' || terminal) throw error;
  }
  const replay = replayText
    .split('\n')
    .filter(Boolean)
    .map(JSON.parse)
    .sort((a, b) => a.seq - b.seq);
  const seen = new Set(),
    occurrences = new Map(),
    consumed = new Set();
  for (const row of replay) {
    let node;
    try {
      node = JSON.parse(row.node);
    } catch {
      fail('COMPACT_ADMISSION', 'Unrecognized native admission node.');
    }
    if (
      row.v !== 4 ||
      row.rcv !== 4 ||
      row.kind !== 'agent' ||
      typeof row.ok !== 'boolean' ||
      !Number.isSafeInteger(row.seq) ||
      row.seq < 0 ||
      seen.has(row.seq) ||
      !/^[a-f0-9]{64}$/u.test(row.key ?? '') ||
      !Array.isArray(node) ||
      node.length !== 3 ||
      node[0] !== stageForLabel(node[1]) ||
      !Number.isSafeInteger(node[2]) ||
      node[2] < 0
    )
      fail('COMPACT_ADMISSION', 'Unrecognized or duplicate native admission.');
    seen.add(row.seq);
    const occurrenceKey = JSON.stringify(node.slice(0, 2));
    const occurrence = occurrences.get(occurrenceKey) ?? 0;
    if (node[2] !== occurrence) fail('COMPACT_ADMISSION', 'Native admission occurrence differs.');
    occurrences.set(occurrenceKey, occurrence + 1);
    const queue = queued.filter((item) => item.phase === node[0] && item.label === node[1])[node[2]];
    const call = queue && calls.find((item) => item.callId === queue.callId);
    if (
      row.ok
        ? !call || !equal(row.structuredReceipt, call.receipt) || !equal(JSON.parse(row.text), call.value)
        : call !== undefined || 'text' in row || 'structuredReceipt' in row
    )
      fail('COMPACT_ADMISSION', 'The admission and physical child result disagree.');
    if (call) {
      if (consumed.has(call.callId))
        fail('COMPACT_ADMISSION', 'One physical child was consumed by two admissions.');
      consumed.add(call.callId);
    }
    if (
      !row.ok &&
      queue &&
      !journal.some(
        (item) =>
          item.callId === queue.callId &&
          ((item.kind === 'error' && item.replayed === false) ||
            (item.kind === 'agent_end' && item.status !== 'completed' && item.replayed === false)),
      )
    )
      fail('COMPACT_ADMISSION', 'Failed admission lacks its physical failure or cancellation.');
    if (
      !queue &&
      (row.ok ||
        !journal.some(
          (item) =>
            item.kind === 'log' &&
            item.source === 'runtime' &&
            /^\[workflow:budget\] stopped by budget (totalAgents|runtimeMs): /u.test(item.message ?? ''),
        ))
    )
      fail('COMPACT_ADMISSION', 'Unstarted admission lacks its actual native budget refusal.');
  }
  if (
    terminal &&
    (replay.some((row, index) => row.seq !== index) || terminal.replay.freshCalls !== replay.length)
  )
    fail('COMPACT_ADMISSION', 'Terminal admission count or sequence differs.');
  const settled = calls.filter((call) =>
    replay.some((row) => row.ok && equal(row.structuredReceipt, call.receipt)),
  );
  if (terminal && settled.length !== calls.length)
    fail('COMPACT_ADMISSION', 'Completed child has no settled native admission.');
  if (new Set(calls.map((call) => call.receiptIdentity)).size > 1)
    fail('MIXED_RECEIPT_IDENTITY', 'One run cannot mix structured identity modes.');
  return {
    projectRoot,
    runId,
    runDir,
    binding,
    index,
    input,
    inputRef: ref,
    budget,
    journal,
    terminal,
    starts,
    ends,
    calls: settled,
  };
}
