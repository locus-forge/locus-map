import { isDeepStrictEqual as equal } from 'node:util';
import { researchStageInputs, restartResearchAt } from '../../../src/research/contract.js';
import {
  startCompactAdmission,
  admitCompactStage,
  admitCompactUnits,
  inspectCompactUnit,
} from './compact-admission.mjs';
import { mapResearchUnits } from './route.mjs';

const stages = ['R0', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6'];
const fail = (code, message) => {
  throw Object.assign(new Error(message), { code });
};

/** Empty typed state, not an assertion that an origin is valid or applicable. */
export function emptyCompactReuse() {
  return {
    selection: {
      origin: { projectRoot: '', runId: '' },
      through: '',
      unitIds: [],
      edit: { target: '', unitIds: [], instruction: '' },
    },
    prefix: {
      through: '',
      stages: [],
      // Earlier accepted R4 groups that a return to R4 kept as incremental input of the selected R4.
      kept: [],
      units: [],
      assignments: [],
      provenance: [],
    },
    units: [],
    decisions: [],
  };
}

export function compactSubjectInputs(value) {
  const { revision, ...inputs } = value;
  // Projection revision identifies its application, while every semantic field remains compared.
  return inputs.projection ? { ...inputs, projection: { ...inputs.projection, revision: 0 } } : inputs;
}
function frame(input) {
  return Object.fromEntries(
    [
      'contractVersion',
      'methodVersion',
      'request',
      'scopeIn',
      'scopeOut',
      'language',
      'audience',
      'delivery',
      'sources',
      'researchMode',
    ].map((key) => [key, input[key]]),
  );
}
function editFor(input, duty, unitId) {
  const edit = input.reuse?.selection.edit;
  return edit?.target && (duty === 'synthesis' || (duty === 'units' && edit.unitIds.includes(unitId)))
    ? edit
    : null;
}
export function compactRoleDependencies(input, duty, unitId = '') {
  const role = duty === 'units' ? 'researchUnitAuthor' : ['research', 'synthesis'].includes(duty) ? 'researchAuthor' : duty;
  const { reader, ...prompt } = input.instructions?.prompt ?? {};
  return {
    frame: frame(input),
    duty,
    model: input.models[role] ?? (duty === 'units' ? input.models.researchAuthor : undefined),
    criteria: { maxR4Units: input.limits.maxR4Units },
    instructions: {
      schemaVersion: input.instructions?.schemaVersion,
      prompt,
      role: input.instructions?.roles[duty],
    },
    methods: input.methods
      ?.filter((row) => row.duties.includes(duty))
      .map(({ path, ...row }) => row)
      .sort((a, b) => a.id.localeCompare(b.id)),
    edit: editFor(input, duty, unitId),
  };
}
export function compactUnitInputs(input, state, unitId) {
  const { revision, evidence, attempts, completedStages, review, unitResults, ...catalog } = state.packet;
  return {
    ...compactRoleDependencies(input, 'units', unitId),
    catalog: {
      ...catalog,
      attempts: attempts.map((row) => ({ ...row, inputs: compactSubjectInputs(row.inputs) })),
      unitResults: unitResults.map(({ revision, provenance, ...row }) => ({
        ...row,
        inputs: compactSubjectInputs(row.inputs),
      })),
    },
    assignment: state.route.units.find((unit) => unit.id === unitId),
  };
}
function currentProposal(record, state) {
  return { ...record.proposal, researchRevision: state.route.revision };
}
export function compactImportedUnits(input, pass = 1) {
  return input.schemaVersion === 5 && pass === 1 ? input.reuse.units : [];
}
export function compactImportApplications(input, state, records) {
  return records.map((row) => ({
    kind: 'unit',
    id: row.unitId,
    origin: input.reuse.selection.origin,
    provenance: row.provenance,
    originInputs: row.originInputs,
    currentInputs: compactUnitInputs(input, state, row.unitId),
    originRevision: row.proposal.researchRevision,
    // The packet revision the unit is admitted to, as for stage applications.
    currentRevision: state.packet.revision,
  }));
}

/** Only domain admission builds the packet. This function never opens an origin or trusts refs. */
export function applyCompactReuse(contract, input) {
  let state = startCompactAdmission(contract);
  const applications = [],
    prefix = input.schemaVersion === 5 ? input.reuse.prefix : null;
  if (!prefix?.through) return { state, applications };
  const expected = stages.slice(0, stages.indexOf(prefix.through) + 1),
    kept = prefix.kept ?? [];
  if (
    !equal(
      prefix.stages.map((row) => row.stageId),
      expected,
    ) ||
    (kept.length && !expected.includes('R4'))
  )
    fail('REUSE_PREFIX_ORDER', 'The import is not a complete selected prefix.');
  const imports = prefix.stages.flatMap((row) =>
    row.stageId === 'R4'
      ? kept
          .map((group) => ({ stageId: 'R4', ...group, kept: true }))
          .concat([{ ...row, units: prefix.units, kept: false }])
      : [{ ...row, units: [], kept: false }],
  );
  for (const row of imports) {
    const currentInputs = researchStageInputs(state.packet, row.stageId);
    if (!equal(compactSubjectInputs(row.originInputs), compactSubjectInputs(currentInputs)))
      fail(
        'REUSE_INPUT_CHANGED',
        'Subject inputs of the carry-over changed: ' + row.stageId + (row.kept ? ' (kept earlier group)' : ''),
      );
    if (row.stageId === 'R4' && input.researchMode === 'parallel') {
      state = {
        ...state,
        route: {
          ...state.route,
          stage: 'units',
          units: mapResearchUnits(contract, input, state.packet),
        },
      };
      if (!equal(state.route.units, prefix.assignments))
        fail('REUSE_ASSIGNMENTS', 'The full R4 assignment changed.');
      for (const record of row.units)
        if (!equal(record.originInputs, compactUnitInputs(input, state, record.unitId)))
          fail('REUSE_UNIT_INPUT_CHANGED', 'The full assignment of the imported unit changed.');
      applications.push(...compactImportApplications(input, state, row.units));
      const values = row.units.map((record) => ({
        unitId: record.unitId,
        response: currentProposal(record, state),
      }));
      state = admitCompactUnits(contract, input, state, values);
      state = applyCompactUnitProvenance(input, state, row.units);
    } else {
      const payload =
        row.stageId === 'R6'
          ? {
              ...row.payload,
              projection: {
                ...row.payload.projection,
                revision: state.packet.revision,
              },
            }
          : row.payload;
      state = {
        ...state,
        packet: admitCompactStage(contract, input, state.packet, row.stageId, payload),
      };
    }
    applications.push({
      kind: 'stage',
      id: row.stageId,
      origin: input.reuse.selection.origin,
      callId: row.callId,
      originInputs: row.originInputs,
      currentInputs,
      originRevision: row.originInputs.revision,
      currentRevision: state.packet.revision,
    });
    // The same domain return as in origin: R4 restarts and keeps this group's catalog as incremental input.
    if (row.kept) state = { ...state, packet: restartResearchAt(contract, state.packet, 'R4') };
  }
  const units = input.researchMode === 'parallel' ? mapResearchUnits(contract, input, state.packet) : [];
  if (input.researchMode === 'parallel' && !equal(units, prefix.assignments))
    fail('REUSE_ASSIGNMENTS', 'The unit set must be preserved after import.');
  state = {
    ...state,
    route: {
      ...state.route,
      stage:
        prefix.through === 'R6'
          ? 'sourceReviewer'
          : prefix.through === 'R4'
            ? 'synthesis'
            : input.researchMode === 'parallel'
              ? 'units'
              : 'research',
      restartAt: prefix.through === 'R6' ? 'R7' : prefix.through === 'R4' ? 'R5' : 'R4',
      units,
    },
  };
  for (const record of input.reuse.units)
    inspectCompactUnit(contract, input, state, record.unitId, currentProposal(record, state));
  applications.push(...compactImportApplications(input, state, input.reuse.units));
  return { state, applications };
}
export function applyCompactUnitProvenance(input, state, records) {
  if (!records.length) return state;
  return {
    ...state,
    packet: {
      ...state.packet,
      unitResults: state.packet.unitResults.map((unit) => {
        const record = records.find((row) => row.unitId === unit.unitId);
        return record
          ? {
              ...unit,
              provenance: {
                runId: input.reuse.selection.origin.runId,
                ...record.provenance,
              },
            }
          : unit;
      }),
    },
  };
}

/** Select from already audited actual events; no synthetic result becomes native evidence. */
export function selectCompactReuse(contract, input, origin) {
  const reuse = emptyCompactReuse();
  // Re-verifying a root prepared before kept R4 groups keeps its exact historical prefix shape.
  const historical = !Object.hasOwn(input.reuse.prefix, 'kept');
  if (historical) delete reuse.prefix.kept;
  reuse.selection = structuredClone(input.reuse.selection);
  const selection = reuse.selection;
  const decisions = (reason) => {
    reuse.decisions = [
      { kind: 'prefix', id: selection.through, status: 'refresh', reason },
      ...selection.unitIds.map((id) => ({
        kind: 'unit',
        id,
        status: 'refresh',
        reason: 'The selected prefix is not applicable: ' + reason,
      })),
    ];
    return reuse;
  };
  if (origin.native.input.schemaVersion !== 5 || origin.native.input.executionMode !== 'fresh')
    return decisions('No declared method of an ordinary fresh-v5 origin; research runs again.');
  const activeStages = new Map(),
    activeUnits = new Map();
  let assignments = [],
    kept = [];
  // Units of one parallel R4 barrier share its research revision and finish in any order.
  let rejectedUnitRevision = -Infinity;
  for (const row of origin.events) {
    if (!row.after) continue;
    const completed = row.after.packet.completedStages;
    // Only a domain return changes the packet revision; it restarts at the first stage it removed.
    if (row.after.packet.revision !== row.before.packet.revision) {
      const target = completed.length;
      // A return to R4 keeps the accepted R4 catalog as incremental input of the next R4.
      if (target === 4 && row.before.packet.completedStages.includes('R4')) {
        const group = activeStages.get('R4');
        const units = group?.duty === 'units' ? assignments.map((unit) => activeUnits.get(unit.id)) : [];
        kept = kept.concat([
          group && units.every(Boolean)
            ? {
                payload: group.payload,
                originInputs: group.originInputs,
                callId: group.callId,
                units,
                duty: group.duty,
                provenance: group.provenance,
              }
            : null,
        ]);
      } else if (target < 4) kept = [];
    }
    for (const id of activeStages.keys()) if (!completed.includes(id)) activeStages.delete(id);
    if (!completed.includes('R3')) {
      activeUnits.clear();
      assignments = [];
    }
    const proposal = row.verified.proposal;
    // A stopped retry retains the packet for diagnosis. Its explicit rejection still
    // invalidates reuse, even when no new revision was scheduled or budget remained.
    const invalidFrom = proposal.status === 'revise' ? stages.indexOf(proposal.returnTo) : -1;
    if (invalidFrom >= 0) {
      for (const id of activeStages.keys())
        if (stages.indexOf(id) >= invalidFrom) activeStages.delete(id);
      if (invalidFrom <= stages.indexOf('R4')) {
        activeUnits.clear();
        rejectedUnitRevision = Math.max(rejectedUnitRevision, proposal.researchRevision);
      }
      if (invalidFrom <= stages.indexOf('R3')) assignments = [];
    }
    if (proposal.status !== 'accepted') {
      if (!completed.includes('R4')) activeUnits.clear();
      continue;
    }
    const provenance = {
      callId: row.call.callId,
      sessionId: row.call.childSessionId,
      artifactRef: row.call.end.answerArtifact,
    };
    if (row.event.duty === 'units') {
      // A sibling accepted after the rejection still belongs to the rejected barrier.
      if (proposal.researchRevision <= rejectedUnitRevision) continue;
      activeUnits.set(row.event.unitId, {
        unitId: row.event.unitId,
        proposal,
        originInputs: compactUnitInputs(origin.native.input, row.before, row.event.unitId),
        provenance,
      });
      if (completed.includes('R4'))
        activeStages.set('R4', {
          stageId: 'R4',
          payload: {},
          originInputs: researchStageInputs(row.before.packet, 'R4'),
          callId: row.call.callId,
          duty: 'units',
          provenance,
        });
    } else if (['research', 'synthesis'].includes(row.event.duty)) {
      for (const stage of proposal.payload.stages) {
        const attempt = row.after.packet.attempts.findLast(
          (item) => item.stageId === stage.stageId && item.status === 'accepted',
        );
        activeStages.set(stage.stageId, {
          ...stage,
          originInputs: attempt.inputs,
          callId: row.call.callId,
          duty: row.event.duty,
          provenance,
        });
      }
      if (row.event.duty === 'research' && origin.native.input.researchMode === 'parallel')
        assignments = proposal.units;
    }
  }
  const selectedStages = stages
    .slice(0, stages.indexOf(selection.through) + 1)
    .map((id) => activeStages.get(id));
  // The selected R4 consumed every kept group, so only an R4/R6 import carries them.
  const keptGroups = ['R4', 'R6'].includes(selection.through) ? kept : [];
  if (selectedStages.some((row) => !row) || keptGroups.some((row) => !row))
    fail('REUSE_ORIGIN_INCOMPLETE', 'Origin does not contain the selected accepted prefix of completed calls.');
  for (const id of selection.unitIds)
    if (!activeUnits.has(id))
      fail('REUSE_ORIGIN_UNIT', 'Origin does not contain the accepted selected unit: ' + id);
  for (const row of selectedStages) {
    if (
      !equal(compactRoleDependencies(input, row.duty), compactRoleDependencies(origin.native.input, row.duty))
    )
      return decisions(
        'The full conditions, role, model, criteria, or declared method changed: ' + row.stageId,
      );
  }
  const provenance = [
    ...new Map(selectedStages.concat(keptGroups).map((row) => [row.callId, row.provenance])).values(),
  ];
  for (const unit of keptGroups.flatMap((group) => group.units))
    if (!provenance.some((row) => row.callId === unit.provenance.callId)) provenance.push(unit.provenance);
  if (input.researchMode === 'parallel' && ['R4', 'R6'].includes(selection.through)) {
    reuse.prefix.units = assignments.map((unit) => activeUnits.get(unit.id));
    if (reuse.prefix.units.some((row) => !row))
      fail('REUSE_ORIGIN_UNITS', 'A complete accepted origin R4 barrier is required.');
    for (const unit of reuse.prefix.units)
      if (!provenance.some((row) => row.callId === unit.provenance.callId)) provenance.push(unit.provenance);
  }
  reuse.prefix = {
    ...reuse.prefix,
    through: selection.through,
    stages: selectedStages.map(({ duty, provenance, ...row }) => row),
    ...(historical && !keptGroups.length ? {} : { kept: keptGroups.map(({ duty, provenance, ...row }) => row) }),
    assignments,
    provenance,
  };
  reuse.decisions.push({
    kind: 'prefix',
    id: selection.through,
    status: 'reused',
    reason: 'The previous prefix was rechecked; subject and method dependencies are applicable.',
  });
  const candidate = { ...input, reuse },
    applied = applyCompactReuse(contract, candidate);
  for (const id of selection.unitIds) {
    const record = activeUnits.get(id);
    const applicable = equal(record.originInputs, compactUnitInputs(candidate, applied.state, id));
    reuse.decisions.push({
      kind: 'unit',
      id,
      status: applicable ? 'reused' : 'refresh',
      reason: applicable
        ? 'The full assigned catalog, method, and R4 assignment are preserved.'
        : 'The full assigned subject input, method, or resultPrefix changed.',
    });
    if (applicable) reuse.units.push(record);
  }
  applyCompactReuse(contract, { ...input, reuse });
  return reuse;
}
