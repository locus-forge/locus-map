import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { isDeepStrictEqual as equal } from 'node:util';
import { readCompactNative, nativeRef, assertCompactArtifactRoot } from './compact-native-evidence.mjs';
import { auditNativeAssignment } from './native-calls.mjs';
import { readNativeArtifact } from './native-artifacts.mjs';
import {
  startCompactAdmission,
  admitCompactResponse,
  admitCompactUnits,
  inspectCompactUnit,
  compactFinishDecision,
} from './compact-admission.mjs';
import {
  compactClosed,
  compactCallProposal,
  compactCallResult,
  checkCompactProposal,
  compactMaterializedReceipt,
  compactReceiptVersion,
  startCompactRoute,
  advanceCompact,
  advanceCompactUnits,
  compactImportRecord,
  compactUnitImports,
} from './compact-route.mjs';
import {
  compactCallDirectory,
  compactCallReads,
  compactReaderFiles,
  auditCompactHandoff,
} from './compact-handoff.mjs';
import { auditSourceAccess, auditSourceOperations } from './compact-access.mjs';
import { auditCompactBuildInvocation } from './build-native-map.mjs';
import { observedCompactBuilds } from './compact-builds.mjs';
import { inspectReaderCall, readerPreflightDecision, applyReaderObservation } from './compact-reader.mjs';
import { materializeAssessmentEvidence } from './compact-final.mjs';
import { mapSourceReadLimit } from './route.mjs';
import { readSourceObservation } from '../../../src/authoring/sourceEvidence.mjs';
import { loadChainBundle } from '../../../src/bundle/chain.js';
import { validateAcceptedResearchPacket } from '../../../src/research/contract.js';
import { assertCompactMethodsCurrent } from './compact-methods.mjs';
import {
  applyCompactReuse,
  selectCompactReuse,
  compactImportedUnits,
  applyCompactUnitProvenance,
} from './compact-reuse.mjs';
export const compactContract = JSON.parse(
  await readFile(
    new URL('../../../skills/locus-map-research/references/stages.json', import.meta.url),
    'utf8',
  ),
);
const contract = compactContract;
const duties = ['research', 'units', 'synthesis', 'sourceReviewer', 'authorBuild', 'reader', 'assessor'];
const fail = (code, message) => {
  throw Object.assign(new Error(message), { code });
};
function contextFor(native, label, unitId = '') {
  return {
    projectRoot: native.projectRoot,
    inputRef: native.inputRef,
    label,
    unitId,
  };
}
function auditTimeline(native) {
  const active = new Map(),
    failed = new Set();
  for (const row of native.journal) {
    if (row.kind === 'agent_start') {
      if (
        active.size &&
        (row.phase !== 'units' ||
          [...active.values()].some((value) => value.phase !== 'units' || value.label !== row.label))
      )
        fail('COMPACT_CONCURRENCY', 'Only one assigned R4 group may overlap.');
      active.set(row.callId, row);
      if (
        active.size > native.budget.concurrency ||
        (row.phase === 'units' && active.size > native.input.unitConcurrency)
      )
        fail('COMPACT_CONCURRENCY', 'Physical concurrency exceeds its admitted bound.');
    }
    if (row.kind === 'error' && row.callId) {
      active.delete(row.callId);
      failed.add(row.callId);
    }
    if (row.kind === 'agent_end') {
      if (!active.has(row.callId) && !failed.has(row.callId))
        fail('COMPACT_CALL_ORDER', 'Child completion is not paired with an active start.');
      active.delete(row.callId);
      if (row.status === 'completed' && failed.has(row.callId))
        fail('COMPACT_CALL_ERROR', 'A completed child also carries a physical failure.');
    }
  }
  if (native.terminal?.ok && active.size)
    fail('COMPACT_CALL_ORDER', 'Successful terminal has unfinished children.');
}
export async function prepareCompactReuse(input) {
  if (input.schemaVersion !== 5 || input.executionMode !== 'verified-reuse') return input.reuse;
  const origin = input.reuse.selection.origin;
  const originNative = await readCompactNative({ ...origin, terminalRequired: true }, contract);
  if (originNative.input.schemaVersion === 5 && originNative.input.executionMode !== 'fresh') {
    // A known transitive origin is stale, not a recursively trusted provenance graph.
    return selectCompactReuse(contract, input, {
      native: originNative,
      events: [],
    });
  }
  const prefix = await loadCompactPrefix(
    {
      projectRoot: origin.projectRoot,
      inputRef: originNative.inputRef,
      label: '',
      unitId: '',
    },
    { terminalRequired: true, historical: true },
  );
  return selectCompactReuse(contract, input, prefix);
}
export async function loadCompactPrefix(context, { terminalRequired = false, historical = false } = {}) {
  if (
    !compactClosed(context, ['projectRoot', 'inputRef', 'label', 'unitId']) ||
    typeof context.projectRoot !== 'string' ||
    typeof context.label !== 'string' ||
    typeof context.unitId !== 'string'
  )
    fail('COMPACT_CONTEXT', 'Use the exact assigned native context.');
  const native = await readCompactNative(
    {
      projectRoot: context.projectRoot,
      runId: context.inputRef?.runId,
      inputRef: context.inputRef,
      terminalRequired,
    },
    contract,
  );
  auditTimeline(native);
  const claimed = await assertCompactArtifactRoot(native);
  if (native.input.schemaVersion === 5 && !claimed && native.calls.length)
    fail('ARTIFACT_ROOT', 'Completed calls require a result directory that belongs to them.');
  if (!historical) await assertCompactMethodsCurrent(native.input);
  if (native.input.schemaVersion === 5 && native.input.executionMode === 'verified-reuse') {
    if (
      (native.input.reuse.selection.origin.runId === native.runId &&
        native.input.reuse.selection.origin.projectRoot === native.projectRoot)
    )
      fail('REUSE_ORIGIN_CYCLE', 'Origin must be a separate ordinary fresh-v5 root.');
    const verified = await prepareCompactReuse(native.input);
    if (!equal(verified, native.input.reuse))
      fail(
        'REUSE_PREPARED_CHANGED',
        'Provenance or applicability changed after preparation; a new root is required.',
      );
  }
  if (native.input.schemaVersion === 5) {
    const imports = native.index.artifacts.filter(
      (row) => row.kind === 'published' && row.name === 'compact-imports.json',
    );
    if (
      imports.length !== 1 ||
      !equal(
        JSON.parse(
          (await readNativeArtifact(native.projectRoot, nativeRef(imports[0]))).bytes.toString('utf8'),
        ),
        compactImportRecord(native.input),
      )
    )
      fail('REUSE_PUBLICATION', 'A single separate exact publication of the imports of the current root is required.');
  }
  const initial = applyCompactReuse(contract, native.input);
  let state = initial.state,
    wireRoute = startCompactRoute(native.input),
    pending = compactImportedUnits(native.input).map((row) => ({
      unitId: row.unitId,
      response: { ...row.proposal, researchRevision: 1 },
    })),
    wirePending = [],
    wireImports = compactUnitImports(native.input, 1),
    lastPass = 1;
  if (state.route.stage === 'units' && pending.length === state.route.units.length) {
    state = admitCompactUnits(contract, native.input, state, pending);
    state = applyCompactUnitProvenance(native.input, state, compactImportedUnits(native.input));
    wireRoute = advanceCompactUnits(native.input, wireRoute, wirePending, wireImports);
    pending = [];
    wirePending = [];
    wireImports = [];
  }
  const used = new Set(),
    events = [];
  let sourceAccess = null,
    readerAccess = null;
  const sourceReadVolume = {
    scope: 'completed-published-calls',
    interface: 'bounded-source-read',
    bytes: 0,
    operations: 0,
    perCall: [],
  };
  const publications = native.index.artifacts.filter(
    (row) => row.kind === 'published' && row.name === 'compact-call.json',
  );
  for (const record of publications) {
    const event = JSON.parse(
      (await readNativeArtifact(native.projectRoot, nativeRef(record))).bytes.toString('utf8'),
    );
    if (
      !compactClosed(event, ['pass', 'duty', 'unitId', 'response']) ||
      !Number.isInteger(event.pass) ||
      event.pass < lastPass ||
      event.pass > lastPass + 1 ||
      event.pass > 8 ||
      !duties.includes(event.duty) ||
      typeof event.unitId !== 'string' ||
      record.stage !== event.duty
    )
      fail('COMPACT_EVENT', 'Unknown, unordered or foreign route publication.');
    const label = `p${event.pass}-${event.duty}`;
    const matching = native.calls
      .filter(
        (call) => !used.has(call.callId) && call.start.label === label && equal(call.value, event.response),
      )
      .filter((call) => {
        try {
          auditNativeAssignment(call, native.input, native.inputRef, event.unitId, state.route);
          return true;
        } catch {
          return false;
        }
      });
    if (matching.length !== 1)
      fail(
        'COMPACT_EVENT_CALL',
        'Publication does not identify exactly one completed native assigned child.',
      );
    const call = matching[0],
      context = contextFor(native, label, event.unitId);
    if (
      !Number.isFinite(Date.parse(record.createdAt)) ||
      !Number.isFinite(Date.parse(call.end.ts)) ||
      Date.parse(record.createdAt) < Date.parse(call.end.ts)
    )
      fail('COMPACT_PUBLICATION_ORDER', 'Publication time is invalid or precedes child completion.');
    used.add(call.callId);
    lastPass = event.pass;
    const auditedEvent = { event, call, record, before: state };
    events.push(auditedEvent);
    const beforeEvent = state;
    try {
      compactCallProposal(native.input, state.route, event.duty, event.response);
      const verified = await auditCompactHandoff(native, state, call, context, contract);
      const proposal = checkCompactProposal(native.input, state.route, event.duty, verified.proposal);
      const compareDecision = (expected) => {
        if (!equal(verified.decision, expected) || !equal(event.response.decision, expected) ||
          (compactReceiptVersion(native.input) === 3 && event.response.kind === 'materialized' &&
            !equal(event.response, compactMaterializedReceipt({proposal, decision: expected},
              resolve(compactCallDirectory(native.input, call.callId), 'final-response.json')))))
          fail('COMPACT_DECISION', 'Receipt and materialized decision differ from repeated domain admission.');
        auditedEvent.verified = compactCallResult(proposal, expected);
      };
      const observations =
        event.duty === 'reader'
          ? { reads: [], bytes: 0, operations: 0 }
          : await auditSourceOperations(native, state.packet, call, context, {
              strict: event.duty === 'sourceReviewer',
              allowedReads: compactCallReads(native.input, call.callId, state,
                event.duty === 'authorBuild' ? observedCompactBuilds(native, state, call, context).map(row => row.value) : []),
              proposalPath: resolve(compactCallDirectory(native.input, call.callId), 'proposal.json'),
            });
      sourceReadVolume.bytes += observations.bytes;
      sourceReadVolume.operations += observations.operations;
      sourceReadVolume.perCall.push({
        callId: call.callId,
        bytes: observations.bytes,
        operations: observations.operations,
      });
      if (sourceReadVolume.bytes > mapSourceReadLimit(native.input).total)
        fail('SOURCE_READ_BUDGET', 'Observed source reads exceed the complete route bound.');
      if (event.duty === 'units') {
        const repeated = inspectCompactUnit(contract, native.input, state, event.unitId, proposal);
        const expected = compactFinishDecision(proposal, null, null, repeated);
        compareDecision(expected);
        pending.push({ unitId: event.unitId, response: proposal });
        wirePending.push({ unitId: event.unitId, response: event.response });
        if (pending.length === state.route.units.length) {
          state = admitCompactUnits(contract, native.input, state, pending);
          state = applyCompactUnitProvenance(
            native.input,
            state,
            compactImportedUnits(native.input, event.pass),
          );
          wireRoute = advanceCompactUnits(native.input, wireRoute, wirePending, wireImports);
          pending = [];
          wirePending = [];
          wireImports = [];
          sourceAccess = null;
        }
        auditedEvent.after = state;
        continue;
      }
      if (event.unitId !== '' || pending.length)
        fail('COMPACT_GROUP_BARRIER', 'A dependent duty preceded its full R4 group.');
      const observedBuild =
        event.duty === 'assessor' &&
        proposal.status === 'revise' &&
        proposal.returnTo === 'authorBuild' &&
        state.build
          ? (await loadChainBundle(await readFile(state.build.bundlePath, 'utf8'))).scenes
          : undefined;
      state = admitCompactResponse(contract, native.input, state, event.duty, proposal, { observedBuild });
      const expected = compactFinishDecision(proposal, state, readerPreflightDecision(native.input.delivery));
      compareDecision(expected);
      wireRoute = advanceCompact(native.input, wireRoute, event.duty, event.response);
      if (event.duty === 'sourceReviewer' && proposal.status === 'accepted') {
        sourceAccess = await auditSourceAccess(native, state, call, context, {
          observations,
        });
        state = {
          ...state,
          packet: {
            ...state.packet,
            evidence: {
              ...state.packet.evidence,
              sourceReview: sourceAccess.evidence,
            },
          },
        };
        if (!validateAcceptedResearchPacket(contract, state.packet).valid)
          fail(
            'SOURCE_EVIDENCE_PACKET',
            'Normalized source evidence is not admitted by the packet contract.',
          );
      }
      if (event.duty === 'authorBuild' && proposal.status === 'accepted')
        auditCompactBuildInvocation(native, state, call, context);
      if (event.duty === 'reader') {
        const readerState = {
          ...state,
          reader: proposal.status === 'accepted' ? state.reader : null,
        };
        const inspected = inspectReaderCall(
          native,
          readerState,
          call,
          context,
          compactReaderFiles(native.input, state, call.callId),
        );
        readerAccess = inspected.capability;
        state = applyReaderObservation(readerState, inspected);
      }
      if (event.duty === 'assessor' && proposal.status === 'accepted')
        state = {
          ...state,
          packet: materializeAssessmentEvidence(contract, state.packet, call, state.assessment),
        };
      if (
        state.route.status === 'running' &&
        proposal.status === 'revise' &&
        proposal.returnTo.startsWith('R')
      ) {
        sourceAccess = null;
        readerAccess = null;
      }
      auditedEvent.after = state;
    } catch (error) {
      let code = error.code;
      if (!code)
        try {
          const detail = JSON.parse(error.message);
          if (detail.owner === 'workflow') code = detail.code;
        } catch {}
      if (
        !terminalRequired ||
        native.terminal?.ok !== false ||
        record !== publications.at(-1) ||
        !code ||
        !String(native.terminal.error).includes(code)
      )
        throw error;
      state = {
        ...beforeEvent,
        route: { ...beforeEvent.route, status: 'incomplete', reason: code },
      };
      break;
    }
  }
  if (native.terminal?.ok && used.size !== native.calls.length)
    fail('COMPACT_UNCONSUMED_CALL', 'A completed native child is absent from the published route.');
  const auditedIds = new Set(sourceReadVolume.perCall.map((row) => row.callId));
  sourceReadVolume.unverifiedCallIds = native.starts
    .filter((row) => !auditedIds.has(row.callId))
    .map((row) => row.callId);
  sourceReadVolume.complete =
    sourceReadVolume.unverifiedCallIds.length === 0 && used.size === native.calls.length;
  let active = null;
  if (!terminalRequired) {
    if (native.terminal || state.route.status !== 'running')
      fail('COMPACT_NOT_RUNNING', 'The current route is terminal or admission refused further work.');
    if (compactReceiptVersion(native.input) !== 3)
      fail('METHOD_CHANGED', 'The historical receipt contract cannot continue; prepare a new run.');
    const match = /^p([1-8])-(research|units|synthesis|sourceReviewer|authorBuild|reader|assessor)$/u.exec(
      context.label,
    );
    if (
      !match ||
      match[2] !== state.route.stage ||
      Number(match[1]) < lastPass ||
      Number(match[1]) > lastPass + 1
    )
      fail('COMPACT_ACTIVE_DUTY', 'The command does not belong to the next physical duty.');
    let starts = native.starts.filter(
      (start) =>
        start.label === context.label &&
        !native.ends.some((end) => end.callId === start.callId) &&
        !native.journal.some((row) => row.kind === 'error' && row.callId === start.callId),
    );
    if (state.route.stage === 'units') {
      const importedIds = compactImportedUnits(native.input, Number(match[1])).map((row) => row.unitId);
      const ordinal = state.route.units
        .filter((unit) => !importedIds.includes(unit.id))
        .findIndex((unit) => unit.id === context.unitId);
      if (ordinal < 0) fail('COMPACT_ACTIVE_UNIT', 'Unknown current unit.');
      starts = starts.filter((start) => start.slotKey?.split('\u001f').at(-1) === String(ordinal));
    } else if (context.unitId !== '') fail('COMPACT_ACTIVE_UNIT', 'Only R4 may carry a unit ID.');
    if (starts.length !== 1)
      fail('COMPACT_ACTIVE_CALL', 'Exactly one active assigned physical call is required.');
    active = starts[0];
    const model =
      native.input.models[
        {
          research: 'researchAuthor',
          units: 'researchUnitAuthor',
          synthesis: 'researchAuthor',
          sourceReviewer: 'sourceReviewer',
          authorBuild: 'mapAuthor',
          reader: 'reader',
          assessor: 'assessor',
        }[state.route.stage]
      ] ?? (state.route.stage === 'units' ? native.input.models.researchAuthor : undefined);
    const colon = model.lastIndexOf(':');
    if (
      active.model !== model.slice(0, colon) ||
      active.thinking !== model.slice(colon + 1) ||
      active.attempt !== 1 ||
      active.attempts !== 1
    )
      fail('COMPACT_ACTIVE_MODEL', 'The actual active model/effort differs from its assignment.');
  }
  return {
    contract,
    native,
    state,
    events,
    applications: initial.applications,
    sourceAccess,
    sourceReadVolume,
    wireRoute,
    readerAccess,
    active,
    context: contextFor(native, context.label, context.unitId),
  };
}
export async function sourceReadFromCurrentCall(context, query) {
  const { native, state } = await loadCompactPrefix(context);
  if (!['research', 'units', 'synthesis', 'sourceReviewer'].includes(state.route.stage))
    fail('SOURCE_ROLE', 'This duty has no research-source access.');
  return readSourceObservation(native.input.sources, state.packet.sources, query);
}
