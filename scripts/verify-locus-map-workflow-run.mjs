#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { verifyMapOutput } from './lib/workflow/native-output.mjs';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, isDeepStrictEqual } from 'node:util';
import {
  nativeRunDirectory,
  readNativeIndex,
  readNativeArtifact,
  confinedNativeFile,
} from './lib/workflow/native-artifacts.mjs';
import { mapInputSchema, mapResponseSchema, mapUnitSchema } from './lib/workflow/schemas.mjs';
import { auditNativeAdmissions, auditNativeCall, stageForLabel } from './lib/workflow/native-calls.mjs';
import {
  startMapRoute,
  admitMapResponse,
  admitMapUnits,
  checkMapInput,
  checkMapBudget,
  mapPhysicalCallLimit,
} from './lib/workflow/route.mjs';
const contract = JSON.parse(
  await readFile(new URL('../skills/locus-map-research/references/stages.json', import.meta.url), 'utf8'),
);
const refOf = (row) => ({ runId: row.runId, artifactId: row.artifactId, name: row.name, sha256: row.sha256 });
const fail = (code, message) => {
  throw Object.assign(new Error(message), { code });
};
async function readJson(path) {
  return JSON.parse(await readFile(path, 'utf8'));
}
export { verifyMapOutput } from './lib/workflow/native-output.mjs';
export async function verifyMapRun({ projectRoot, runId }) {
  const runDir = nativeRunDirectory(projectRoot, runId);
  const terminal = await readJson(await confinedNativeFile(runDir, 'runtime/result.json'));
  if (
    terminal.runId !== runId ||
    terminal.scriptIdentity?.schemaVersion !== 2 ||
    terminal.scriptIdentity.identityCoverage !== 'self-contained-static' ||
    terminal.scriptIdentity.executionSource !== 'snapshot'
  )
    fail('NATIVE_RESULT_VERSION', 'Unsupported native execution identity.');
  const binding = await readJson(await confinedNativeFile(runDir, 'runtime/launch-binding.json'));
  if ([4, 5].includes(binding.typedInput?.value?.schemaVersion))
    return (await import('./lib/workflow/compact-report.mjs')).verifyCompactRun({ projectRoot, runId });
  if (
    binding.schema !== 'locus-pi.workflow-launch-binding.v4' ||
    binding.runId !== runId ||
    binding.rootLineageId !== runId ||
    !isDeepStrictEqual(terminal.lineage, { depth: 0, rootRunId: runId }) ||
    terminal.storageRootRunId !== runId ||
    terminal.replay?.recorded !== true ||
    terminal.replay.replayed !== false ||
    terminal.replay.replayedCalls !== 0 ||
    Object.keys(terminal.replay).sort().join(',') !== 'freshCalls,recorded,replayed,replayedCalls'
  )
    fail('NOT_FRESH_ROOT', 'Only a fresh root execution can satisfy this verifier.');
  const terminalTarget = terminal.target;
  const launchTarget = terminalTarget && {
    kind: terminalTarget.kind,
    ref: terminalTarget.ref,
    source: terminalTarget.source,
  };
  if (
    !isDeepStrictEqual(binding.scriptIdentity, terminal.scriptIdentity) ||
    !isDeepStrictEqual(binding.target, launchTarget) ||
    !isDeepStrictEqual(binding.typedInput?.identity, terminal.typedInput) ||
    !isDeepStrictEqual(binding.typedInput?.schema, mapInputSchema(contract))
  )
    fail(
      'LAUNCH_PROJECTION_MISMATCH',
      'Native terminal projection differs from the private launch or current typed input schema.',
    );
  const authority = {
    runId,
    sourceIdentity: terminal.scriptIdentity.scriptSha256,
    inputIdentity: binding.recoveryInputSha256,
  };
  const index = await readNativeIndex(runDir, runId);
  const inputRecords = index.artifacts.filter(
    (row) => row.kind === 'published' && row.name === 'run-input.json',
  );
  if (inputRecords.length !== 1) fail('RUN_INPUT', 'Expected one exact native run input artifact.');
  const input = JSON.parse(
    (await readNativeArtifact(projectRoot, refOf(inputRecords[0]))).bytes.toString('utf8'),
  );
  checkMapInput(input, contract);
  checkMapBudget(input, terminal.budget);
  if (
    binding.typedInput?.identity?.kind !== 'json' ||
    binding.typedInput.identity.dialect !== 'locus-json-subset-v1' ||
    binding.typedInput.operatorContext !== undefined ||
    !isDeepStrictEqual(binding.typedInput.value, input)
  )
    fail('TYPED_LAUNCH_MISMATCH', 'Published input differs from the private native typed launch authority.');
  const sourcePath = resolve(projectRoot, '.locus-pi/workflows/locus-map/locus-map.workflow.mjs');
  const target = terminal.target,
    identity = terminal.scriptIdentity;
  if (
    !target ||
    !['name', 'scriptPath'].includes(target.kind) ||
    target.source !== 'project' ||
    Object.keys(target).sort().join(',') !== 'kind,path,ref,source' ||
    target.ref !== (target.kind === 'name' ? 'locus-map' : sourcePath) ||
    target.path !== sourcePath ||
    identity.sourcePath !== sourcePath
  )
    fail('WORKFLOW_TARGET', 'Native execution must target the exact project Locus Map scenario.');
  if (
    identity.identityPolicy !== 'static-node-only-v1' ||
    !/^[a-f0-9]{64}$/u.test(identity.scriptSha256 ?? '') ||
    !Array.isArray(identity.builtinImports) ||
    identity.builtinImports.length ||
    !Array.isArray(identity.unboundDependencies) ||
    identity.unboundDependencies.length ||
    !['nodeVersion', 'platform', 'arch', 'snapshotPath'].every(
      (key) => typeof identity[key] === 'string' && identity[key],
    )
  )
    fail('NATIVE_RESULT_VERSION', 'Native snapshot identity is incomplete or has unbound imports.');
  // Consume Pi's existing frozen execution-snapshot identity, not a new source/acceptance pin.
  const snapshotPath = await confinedNativeFile(
    runDir,
    `runtime/script-${identity.scriptSha256}.workflow.mjs`,
  );
  if (
    snapshotPath !== identity.snapshotPath ||
    createHash('sha256')
      .update(await readFile(snapshotPath))
      .digest('hex') !== identity.scriptSha256
  )
    fail('SNAPSHOT_PATH', 'Native frozen source snapshot differs from its execution identity.');
  if (input.projectRoot !== resolve(projectRoot))
    fail('PROJECT_MISMATCH', 'Published input belongs to a different project.');
  const journal = (await readFile(await confinedNativeFile(runDir, 'runtime/journal.ndjson'), 'utf8'))
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  if (journal.some((row) => row.runId !== runId)) fail('JOURNAL_RUN', 'Foreign journal event.');
  const starts = journal.filter((row) => row.kind === 'agent_start'),
    ends = journal.filter((row) => row.kind === 'agent_end');
  if (starts.length > mapPhysicalCallLimit(input) || starts.length > terminal.budget.totalAgents)
    fail('CALL_BUDGET', 'Physical calls exceed the declared route bound.');
  if (
    new Set(starts.map((row) => row.callId)).size !== starts.length ||
    ends.some((end) => !starts.some((start) => start.callId === end.callId))
  )
    fail('CALL_IDENTITY', 'Duplicate starts or orphan end events.');
  const admissions = (await readFile(await confinedNativeFile(runDir, 'runtime/replay.ndjson'), 'utf8'))
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  const preDispatchStop = auditNativeAdmissions(terminal, journal, admissions, index.artifacts);
  const calls = [];
  const sessions = new Set();
  let receiptIdentity;
  for (const start of starts) {
    const matches = ends.filter((row) => row.callId === start.callId);
    if (matches.length !== 1) {
      if (terminal.ok) fail('MISSING_CHILD_END', start.callId);
      break;
    }
    const end = matches[0];
    if (end.status !== 'completed') {
      if (terminal.ok) fail('FAILED_CHILD', start.callId);
      break;
    }
    if (typeof end.childSessionId !== 'string' || !end.childSessionId)
      fail('CHILD_ARTIFACT_IDENTITY', 'A fresh child must name its session.');
    const stage = stageForLabel(start.label);
    const readChildArtifact = async (ref, kind) => {
      if (ref?.runId !== runId)
        fail('CHILD_ARTIFACT_IDENTITY', 'Child evidence must belong to the current run.');
      if (index.artifacts.filter((row) => row.kind === kind && row.callId === start.callId).length !== 1)
        fail('CHILD_ARTIFACT_IDENTITY', 'A native call must have one artifact of each evidence kind.');
      return readNativeArtifact(projectRoot, ref, {
        kind,
        stage,
        callId: start.callId,
        ...(kind === 'answer' ? {} : { childSessionId: end.childSessionId }),
      });
    };
    const childFile = await readChildArtifact(end.resultEnvelopeArtifact, 'result');
    const envelope = JSON.parse(childFile.bytes.toString('utf8'));
    const child = JSON.parse(envelope.content);
    const answer = (await readChildArtifact(end.answerArtifact, 'answer')).bytes.toString('utf8');
    const transcript = await readChildArtifact(end.transcriptArtifact, 'transcript');
    let session;
    try {
      session = JSON.parse(transcript.bytes.toString('utf8').split('\n', 1)[0]);
    } catch {
      fail('CHILD_TRANSCRIPT', 'Native child transcript has no readable session header.');
    }
    if (session.type !== 'session' || session.version !== 3 || session.id !== end.childSessionId)
      fail('CHILD_TRANSCRIPT', 'Native transcript session differs from the child call.');
    const call = auditNativeCall(input, start, end, child, answer, {
      ...authority,
      schema: stage === 'R4' ? mapUnitSchema(contract) : mapResponseSchema(contract),
    });
    if (receiptIdentity !== undefined && receiptIdentity !== call.receiptIdentity)
      fail('MIXED_RECEIPT_IDENTITY', 'One run cannot mix structured identity modes.');
    receiptIdentity = call.receiptIdentity;
    if (sessions.has(call.childSessionId))
      fail('REUSED_CHILD_SESSION', 'Reviewer/author calls must use fresh child sessions.');
    sessions.add(call.childSessionId);
    calls.push(call);
  }
  let state = startMapRoute(contract),
    cursor = 0,
    routeRefusal;
  const routeEvents = index.artifacts.filter(
    (row) => row.kind === 'published' && row.name === 'route-event.json',
  );
  for (const [eventIndex, record] of routeEvents.entries()) {
    const event = JSON.parse((await readNativeArtifact(projectRoot, refOf(record))).bytes.toString('utf8'));
    if (event.schemaVersion !== 2 || event.researchRevision !== state.researchRevision)
      fail('EVENT_REVISION', 'Route event version/revision differs.');
    const values = event.stage === 'R4' ? event.units : [event.response];
    if (!Array.isArray(values)) fail('EVENT_VALUES', 'Route event is missing typed results.');
    for (const value of values) {
      const call = calls[cursor++];
      if (!call || call.stage !== event.stage || !isDeepStrictEqual(call.value, value))
        fail(
          'NATIVE_EVENT_MISMATCH',
          'Published route event differs from native typed child evidence or order.',
        );
    }
    try {
      state =
        event.stage === 'R4'
          ? admitMapUnits(contract, input, state, event.units)
          : admitMapResponse(contract, input, state, event.stage, event.response);
    } catch (error) {
      let refusal;
      try {
        refusal = JSON.parse(error.message);
      } catch {
        throw error;
      }
      if (
        terminal.ok !== false ||
        eventIndex !== routeEvents.length - 1 ||
        cursor !== calls.length ||
        refusal.owner !== 'workflow' ||
        typeof refusal.code !== 'string' ||
        !String(terminal.error).includes(refusal.code)
      )
        throw error;
      routeRefusal = refusal;
    }
  }
  if (terminal.ok && cursor !== calls.length)
    fail('UNCONSUMED_NATIVE_RESULTS', 'Completed native results did not reach route admission.');
  if (
    preDispatchStop &&
    (state.status !== 'running' ||
      preDispatchStop.stage !== state.route ||
      routeRefusal ||
      calls.slice(cursor).some((call) => call.stage !== state.route))
  )
    fail('PRE_DISPATCH_STOP', 'The refused admission is not the next route stage.');
  if (!['candidate', 'accepted'].includes(state.status) || terminal.ok !== true)
    return {
      schemaVersion: 2,
      status: state.status === 'running' ? 'incomplete' : state.status,
      accepted: false,
      runId,
      receiptIdentity: receiptIdentity ?? null,
      researchRevision: state.researchRevision,
      completedStages: state.packet.completedStages,
      calls: calls.map(({ value, ...call }) => call),
      reason: routeRefusal?.code || state.reason || terminal.error || 'native_stopped',
      gaps: state.gaps,
      ...(routeRefusal ? { routeRefusal } : {}),
      ...(preDispatchStop ? { preDispatchStop } : {}),
    };
  const expectedResult = {
    schemaVersion: 2,
    status: state.status,
    researchRevision: state.researchRevision,
    researchRounds: state.researchRounds,
    outputCorrections: state.outputCorrections,
    reason: state.reason,
    gaps: state.gaps,
    build: state.build,
    inputRef: refOf(inputRecords[0]),
  };
  if (terminal.disposition?.status !== 'completed' || !isDeepStrictEqual(terminal.result, expectedResult))
    fail('TERMINAL_MISMATCH', 'Native final result differs from the reconstructed route.');
  const primaryRecords = index.artifacts.filter(
    (row) => row.kind === 'primary' && row.name === 'map-result.json',
  );
  if (primaryRecords.length !== 1) fail('PRIMARY_RESULT', 'Expected one native primary Map result.');
  const primary = JSON.parse(
    (await readNativeArtifact(projectRoot, refOf(primaryRecords[0]), { kind: 'primary' })).bytes.toString(
      'utf8',
    ),
  );
  if (!isDeepStrictEqual(primary, expectedResult))
    fail('PRIMARY_RESULT', 'Published primary result differs from native reconstructed results.');
  const output = await verifyMapOutput(input, state);
  return {
    schemaVersion: 2,
    accepted: false,
    status: 'candidate',
    missingEvidence: ['source-review-access', 'cold-reader', 'reader-assessment'],
    runId,
    receiptIdentity,
    researchRevision: state.researchRevision,
    researchRounds: state.researchRounds,
    outputCorrections: state.outputCorrections,
    calls: calls.map(({ value, ...call }) => call),
    output,
    interactiveAcceptance: 'not-checked-here',
    semanticTruth: 'authoring-admitted-final-acceptance-unverified',
  };
}
async function main() {
  const { values } = parseArgs({
    options: {
      'project-root': { type: 'string' },
      'run-id': { type: 'string' },
      out: { type: 'string' },
    },
  });
  if (!values['project-root'] || !values['run-id'])
    throw new Error(
      'Usage: node scripts/verify-locus-map-workflow-run.mjs --project-root PATH --run-id ID [--out report.json]',
    );
  const result = await verifyMapRun({
    projectRoot: resolve(values['project-root']),
    runId: values['run-id'],
  });
  if (values.out) await writeFile(resolve(values.out), JSON.stringify(result, null, 2) + '\n');
  console.log(JSON.stringify(result, null, 2));
  return result.accepted ? 0 : 1;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = await main();
  } catch (error) {
    console.error(`verify-locus-map-workflow-run: ${error.code ?? 'EVIDENCE_REFUSED'}: ${error.message}`);
    process.exitCode = 2;
  }
}
