#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { loadCompactPrefix, compactContract as contract } from './compact-prefix.mjs';
import {
  compactCallDirectory,
  writeCompactJsonOnce,
  prepareCompactCall,
  publicCompactHandoff,
  compactFinishResult,
  assertCompactCallPaths,
} from './compact-handoff.mjs';
import { admitCompactResponse, inspectCompactUnit, compactFinishDecision } from './compact-admission.mjs';
import { compactCallResult, compactReceiptVersion } from './compact-route.mjs';
import { readerPreflightDecision } from './compact-reader.mjs';
import { buildCompactNativeMap } from './build-native-map.mjs';
import { assertCompactBuildCurrent } from './compact-builds.mjs';
import { startReaderSurface } from './reader-surface.mjs';
import { verifyMapOutput } from './native-output.mjs';
import { loadChainBundle } from '../../../src/bundle/chain.js';
const fail = (code, message) => {
  throw Object.assign(new Error(message), { code });
};
const json = async (path) => JSON.parse(await readFile(path, 'utf8'));
export async function finishCompactCurrent(context, proposal) {
  const prefix = await loadCompactPrefix(context),
    { native, state, active } = prefix;
  const expected = resolve(compactCallDirectory(native.input, active.callId), 'proposal.json');
  if (proposal !== expected) fail('PROPOSAL_PATH', 'Only the assigned proposal is admitted.');
  await assertCompactCallPaths(native, active.callId);
  const value = await json(expected);
  let next,
    repeatedUnit = false;
  if (state.route.stage === 'units')
    repeatedUnit = inspectCompactUnit(contract, native.input, state, context.unitId, value);
  else {
    const observedBuild = state.build
      ? (await loadChainBundle(await readFile(state.build.bundlePath, 'utf8'))).scenes
      : undefined;
    next = admitCompactResponse(contract, native.input, state, state.route.stage, value, { observedBuild });
    if (state.route.stage === 'authorBuild' && value.status === 'accepted') {
      await assertCompactBuildCurrent(compactCallDirectory(native.input, active.callId), value.payload);
      await verifyMapOutput(native.input, next);
      await assertCompactBuildCurrent(compactCallDirectory(native.input, active.callId), value.payload);
    }
  }
  const decision = compactFinishDecision(value, next, readerPreflightDecision(native.input.delivery), repeatedUnit);
  // Keep the observed proposal intact; the admitted route owns compiled assignments.
  const admitted = state.route.stage === 'research' && native.input.researchMode === 'parallel' && value.status === 'accepted'
    ? { ...value, units: next.route.units } : value;
  const result = compactCallResult(admitted, decision),
    responsePath = resolve(compactCallDirectory(native.input, active.callId), 'final-response.json');
  await writeCompactJsonOnce(responsePath, result);
  return compactFinishResult(result, responsePath, compactReceiptVersion(native.input));
}
async function main() {
  const { values } = parseArgs({
    options: { context: { type: 'string' }, action: { type: 'string' }, proposal: { type: 'string' } },
  });
  if (!values.context || !['prepare', 'finish', 'build', 'reader-start'].includes(values.action))
    throw new Error('Use --context JSON --action prepare|finish|build|reader-start [--proposal ASSIGNED-PATH].');
  const context = JSON.parse(values.context);
  let result;
  if (values.action === 'prepare') result = await prepareCompactCall(await loadCompactPrefix(context));
  if (values.action === 'finish') result = await finishCompactCurrent(context, values.proposal);
  if (values.action === 'build') result = await buildCompactNativeMap(await loadCompactPrefix(context));
  if (values.action === 'reader-start') {
    const { native, state, active } = await loadCompactPrefix(context);
    if (state.route.stage !== 'reader') fail('READER_ROLE', 'Only the active reader can start its public surface.');
    const handoff = await publicCompactHandoff(native, state);
    result = await startReaderSurface({
      runId: native.runId,
      callId: active.callId,
      runDir: native.runDir,
      filePath: handoff.documentPath,
      distDir: resolve(native.input.productRoot, 'dist'),
      recordPath: resolve(compactCallDirectory(native.input, active.callId), 'surface.json'),
      timeoutMs: native.input.childLimits.timeoutMs,
    });
  }
  process.stdout.write(JSON.stringify(result));
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await main();
  } catch (error) {
    console.error(`compact-native: ${error.code ?? 'REFUSED'}: ${error.message}`);
    process.exitCode = 2;
  }
}
