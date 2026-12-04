/** Labeled synthetic replay of saved subject content, never a model-backed Pi run. */
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compactNativeFixture } from './compact-native-fixture.mjs';
import { loadCompactPrefix } from '../../scripts/lib/workflow/compact-prefix.mjs';
import { admitCompactResponse, startCompactAdmission } from '../../scripts/lib/workflow/compact-admission.mjs';
import { readCompactNative } from '../../scripts/lib/workflow/compact-native-evidence.mjs';
import { contract } from './fixtures.mjs';

export async function replayLargeReceipt(directory) {
  if (directory) await mkdir(directory, { recursive: true });
  const originalBytes = await readFile(new URL('../fixtures/workflow/compact-large-response.json', import.meta.url));
  const original = JSON.parse(originalBytes);
  assert.equal(originalBytes.length, 67983);
  const fixture = await compactNativeFixture({ version: 5, researchResult: original, realFinish: true,
    ...(directory ? { directory } : {}) });
  try {
    const native = await readCompactNative({ ...fixture, terminalRequired: true }, contract);
    const prefix = await loadCompactPrefix({ projectRoot: fixture.projectRoot, inputRef: fixture.inputRef,
      label: '', unitId: '' }, { terminalRequired: true });
    const first = prefix.events[0], receipt = native.calls[0].value;
    assert.deepEqual(first.verified, original);
    const expected = admitCompactResponse(contract, fixture.input, startCompactAdmission(contract), 'research', original.proposal);
    assert.deepEqual(first.after.packet, expected.packet);
    const materialized = await readFile(fixture.children[0].responsePath);
    assert.deepEqual(JSON.parse(materialized), original);
    const returned = JSON.parse(native.calls[0].receipt.rawTurns.at(-1).calls[0].arguments);
    assert.deepEqual(returned, { value: receipt });
    const published = fixture.artifacts.find(row => row.name === 'compact-call.json');
    const event = JSON.parse(await readFile(resolve(fixture.runDir, 'runtime/artifacts', published.relativePath)));
    assert.deepEqual(event.response, receipt);
    assert.equal('proposal' in receipt || 'payload' in receipt, false);
    const responseReads = fixture.children[0].transcript.flatMap(row => row.message?.content ?? [])
      .filter(tool => tool.name === 'read' && tool.arguments.path === receipt.responsePath);
    assert.equal(responseReads.length, 0);
    const receiptBytes = Buffer.byteLength(JSON.stringify(receipt));
    assert.ok(receiptBytes < 2048);
    const result = {
      provenance: 'Synthetic successful write, mandatory material reads, real Node finish, native-format completion and publication; no models or Pi workflow executed.',
      fixture: 'tests/fixtures/workflow/compact-large-response.json',
      originalResultBytes: originalBytes.length, materializedResultBytes: materialized.length, receiptBytes,
      workflowReturnBytes: Buffer.byteLength(JSON.stringify(returned)), responseReads: responseReads.length,
      reconstructedProposalEqual: true, recomputedDecisionEqual: true, admittedPacketEqual: true,
      admittedStages: first.after.packet.completedStages, nextDuty: first.after.route.stage,
      finalRouteReason: prefix.state.route.reason,
      replacedEnvironment: ['projectRoot and run/call/session identities', 'productRoot and captured method file locations',
        'artifactRoot and assigned call paths', 'chromiumPath (synthetic regular file, never executed)',
        'source root (same repository identity and exact saved revisions)'],
      preservedSubject: ['R0–R6 payloads', 'original question, scope, language, audience and delivery',
        'source identities, paths and revisions', 'proposal revision and Node decision'],
      syntheticProjectRoot: fixture.projectRoot,
    };
    if (directory) await writeFile(resolve(directory, 'replay-result.json'), JSON.stringify(result, null, 2) + '\n');
    return result;
  } finally {
    if (!directory) await fixture.dispose();
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 4 || process.argv[2] !== '--out') throw new Error('Use --out EVIDENCE_DIRECTORY.');
  console.log(JSON.stringify(await replayLargeReceipt(resolve(process.argv[3])), null, 2));
}
