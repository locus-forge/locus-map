import { isDeepStrictEqual as equal } from 'node:util';
import { readCompactNative, nativeRef } from './compact-native-evidence.mjs';
import { readNativeArtifact } from './native-artifacts.mjs';
import { loadCompactPrefix, compactContract as contract } from './compact-prefix.mjs';
import { verifyMapOutput } from './native-output.mjs';
import { admitCompactFinal } from './compact-final.mjs';
const fail = (code, message) => {
  throw Object.assign(new Error(message), { code });
};
export async function verifyCompactRun({ projectRoot, runId }) {
  const native = await readCompactNative({ projectRoot, runId, terminalRequired: true }, contract);
  const prefix = await loadCompactPrefix(
    { projectRoot, inputRef: native.inputRef, label: '', unitId: '' },
    { terminalRequired: true, historical: true },
  );
  const { state } = prefix;
  const primary = native.index.artifacts.filter(
    (row) => row.kind === 'primary' && row.name === 'map-result.json',
  );
  if (native.terminal.ok) {
    if (primary.length !== 1) fail('COMPACT_PRIMARY', 'One final primary result is required.');
    const result = JSON.parse(
      (
        await readNativeArtifact(projectRoot, nativeRef(primary[0]), {
          kind: 'primary',
        })
      ).bytes.toString('utf8'),
    );
    if (!equal(result, native.terminal.result))
      fail('COMPACT_PRIMARY', 'Published primary differs from actual terminal result.');
    const physical = prefix.wireRoute;
    const expected = {
      schemaVersion: 1,
      status: physical.status,
      researchRevision: physical.revision,
      researchRounds: physical.researchRounds,
      outputCorrections: physical.outputCorrections,
      reason: physical.reason,
      gaps: physical.gaps,
      inputRef: native.inputRef,
    };
    if (!equal(result, expected))
      fail('COMPACT_TERMINAL', 'Terminal fields differ from reconstructed physical outcomes.');
  }
  const builtState = {
    ...state,
    packet: {
      ...state.packet,
      evidence: { ...state.packet.evidence, reader: null, assessment: null },
    },
  };
  const output = state.build ? await verifyMapOutput(native.input, builtState) : null;
  const final = admitCompactFinal(contract, state.packet, {
    buildVerified: Boolean(output),
    sourceCallId: prefix.sourceAccess?.evidence.callId,
    sourceAccessComplete: prefix.sourceAccess?.evidence.complete === true,
    readerCallId: state.packet.evidence.reader?.callId,
    observedReaderAccessComplete: prefix.readerAccess?.observedAccessComplete === true,
    initialReaderContextVerified: prefix.readerAccess?.initialContext.verified === true,
    requestedSurfaceVerified: prefix.readerAccess?.surfaces.every((surface) => surface.verified) === true,
    assessorCallId: state.packet.evidence.assessment?.callId,
    authorCallIds: prefix.events
      .filter((row) => ['research', 'units', 'synthesis', 'authorBuild'].includes(row.event.duty))
      .map((row) => row.call.callId),
    distinctNativeSessions: true,
  });
  return {
    schemaVersion: 3,
    ...final,
    runId,
    reason: state.route.reason || native.terminal.error || 'reader_capability_gap',
    completedStages: state.packet.completedStages,
    calls: native.calls.map(({ transcript, receipt, start, end, value, ...call }) => call),
    imports: prefix.applications,
    sourceReview: prefix.sourceAccess
      ? {
          complete: true,
          bytes: prefix.sourceAccess.bytes,
          operations: prefix.sourceAccess.operations,
        }
      : null,
    callCounts: {
      physicalStarted: native.starts.length,
      physicalFailed: native.starts.filter(
        (start) =>
          native.ends.some((end) => end.callId === start.callId && end.status !== 'completed') ||
          native.journal.some((row) => row.kind === 'error' && row.callId === start.callId),
      ).length,
      verifiedCompleted: native.calls.length,
      published: prefix.events.length,
      importedStages: prefix.applications.filter((row) => row.kind === 'stage').length,
      importedUnits: prefix.applications.filter((row) => row.kind === 'unit').length,
    },
    sourceReadVolume: prefix.sourceReadVolume,
    readerAccess: prefix.readerAccess ?? {
      complete: false,
      initialContext: { verified: false, reason: 'No completed reader call.' },
      surfaces: native.input.delivery.surfaces.map((surface) => ({
        surface,
        verified: false,
        reason: 'No completed reader call.',
      })),
    },
    output,
  };
}
