// Physical orchestration only. Node admission owns domain payloads and evidence.
export function compactFail(code, detail) {
  throw new Error(JSON.stringify({ code, owner: 'workflow', detail }));
}
export function compactClosed(value, keys) {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === keys.length &&
    keys.every((key) => Object.hasOwn(value, key))
  );
}
export function startCompactRoute(input) {
  const state = {
    status: 'running',
    stage: 'research',
    restartAt: 'R0',
    revision: 1,
    researchRounds: 1,
    outputCorrections: 0,
    units: [],
    reason: '',
    gaps: [],
  };
  const prefix = input && input.schemaVersion === 5 ? input.reuse.prefix : null;
  if (!prefix || !prefix.through) return state;
  return compactPatch(state, {
    stage:
      prefix.through === 'R6'
        ? 'sourceReviewer'
        : prefix.through === 'R4'
          ? 'synthesis'
          : input.researchMode === 'parallel'
            ? 'units'
            : 'research',
    restartAt: prefix.through === 'R6' ? 'R7' : prefix.through === 'R4' ? 'R5' : 'R4',
    units: prefix.assignments,
  });
}
export function compactFreshUnits(input, state, pass) {
  const imported = input.schemaVersion === 5 && pass === 1 ? input.reuse.units : [];
  return state.units.filter((unit) => !imported.some((row) => row.unitId === unit.id));
}
export function compactUnitImports(input, pass) {
  return input.schemaVersion === 5 && pass === 1
    ? input.reuse.units.map((row) => ({
        unitId: row.unitId,
        response: { researchRevision: 1, at: row.proposal.at, status: row.proposal.status,
          returnTo: row.proposal.returnTo, gaps: row.proposal.gaps, units: row.proposal.units },
      }))
    : [];
}
export function compactImportRecord(input) {
  const reuse = input.reuse,
    kept = reuse.prefix.kept ?? [];
  // currentRevision is the applied packet revision: each replayed kept group's return to R4
  // advances it once before the selected R4. Without kept groups every import applies to 1.
  const stages = reuse.prefix.stages.map((row) => ({
    stageId: row.stageId,
    callId: row.callId,
    originRevision: row.originInputs.revision,
    currentRevision: 1 + (['R4', 'R5', 'R6'].includes(row.stageId) ? kept.length : 0),
  }));
  // Earlier R4 groups replayed only as the kept incremental input of the selected R4.
  const keptRecords = kept.map((row, index) => ({
    stageId: 'R4',
    callId: row.callId,
    originRevision: row.originInputs.revision,
    currentRevision: 1 + index,
    units: row.units.map((unit) => ({
      unitId: unit.unitId,
      provenance: unit.provenance,
      originRevision: unit.proposal.researchRevision,
      currentRevision: 1 + index,
    })),
  }));
  const units = reuse.prefix.units
    .map((row) => ({ row, currentRevision: 1 + kept.length }))
    .concat(reuse.units.map((row) => ({ row, currentRevision: 1 })))
    .map(({ row, currentRevision }) => ({
      unitId: row.unitId,
      provenance: row.provenance,
      originRevision: row.proposal.researchRevision,
      currentRevision,
    }));
  // Preserve the historical record's absent kept field without mutation or object spread.
  return reuse.prefix.kept
    ? {
        schemaVersion: 1,
        origin: reuse.selection.origin,
        stages,
        kept: keptRecords,
        units,
        provenance: reuse.prefix.provenance,
        decisions: reuse.decisions,
      }
    : {
        schemaVersion: 1,
        origin: reuse.selection.origin,
        stages,
        units,
        provenance: reuse.prefix.provenance,
        decisions: reuse.decisions,
      };
}
export function compactPatch(state, changes) {
  return JSON.parse(
    '{' +
      Object.keys(state)
        .map(
          (key) =>
            JSON.stringify(key) +
            ':' +
            JSON.stringify(Object.hasOwn(changes, key) ? changes[key] : state[key]),
        )
        .join(',') +
      '}',
  );
}
export function compactResearchTarget(input, target) {
  return input.researchMode === 'single' || ['R0', 'R1', 'R2', 'R3'].includes(target)
    ? 'research'
    : target === 'R4'
      ? 'units'
      : 'synthesis';
}
export function checkCompactProposal(input, state, duty, response) {
  if (
    !compactClosed(response, [
      'schemaVersion', 'researchRevision', 'at', 'status', 'returnTo', 'payload', 'gaps', 'units',
    ]) || response.schemaVersion !== 1 || response.payload === null ||
    typeof response.payload !== 'object' || Array.isArray(response.payload)
  ) compactFail('COMPACT_RESPONSE', 'Expected the assigned closed proposal v1.');
  const compileUnits = input.schemaVersion === 5 && input.instructions.schemaVersion >= 4;
  return checkCompactControl(input, state, duty, response, compileUnits);
}
export function checkCompactControl(input, state, duty, response, compileUnits = false) {
  if (
    response.researchRevision !== state.revision ||
    !['accepted', 'revise', 'blocked'].includes(response.status) ||
    !Array.isArray(response.gaps) || !Array.isArray(response.units)
  ) compactFail('COMPACT_RESPONSE', 'Expected the assigned control fields.');
  if (state.status !== 'running' || state.stage !== duty)
    compactFail('COMPACT_ORDER', 'Response does not belong to the next physical duty.');
  const stages = ['R0', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6'];
  const allowed =
    duty === 'research'
      ? stages.slice(stages.indexOf(state.restartAt), input.researchMode === 'single' ? 7 : 4)
      : duty === 'synthesis'
        ? stages.slice(stages.indexOf(state.restartAt) > 5 ? stages.indexOf(state.restartAt) : 5, 7)
        : duty === 'units'
          ? ['R4']
          : duty === 'sourceReviewer'
            ? ['R7']
            : [duty];
  if (!allowed.includes(response.at) || (response.status === 'accepted' && response.at !== allowed.at(-1)))
    compactFail('COMPACT_DOMAIN_STAGE', 'The physical response must name its assigned domain stage.');
  if (
    response.gaps.some(
      (row) =>
        !compactClosed(row, ['id', 'owner', 'reason']) ||
        Object.values(row).some((value) => typeof value !== 'string' || !value.trim()),
    )
  )
    compactFail('COMPACT_GAPS', 'Gaps require stable identity, owner and reason.');
  if (
    response.status === 'accepted'
      ? response.gaps.length !== 0 || response.returnTo !== ''
      : response.gaps.length === 0
  )
    compactFail('COMPACT_STATUS', 'Response status and explicit gaps disagree.');
  if (response.status !== 'revise' && response.returnTo !== '')
    compactFail('COMPACT_RETURN', 'Only revise can select a return target.');
  if (response.status === 'revise') {
    const target = stages.indexOf(response.returnTo),
      at = stages.indexOf(response.at);
    const research =
      target >= 0 && (['sourceReviewer', 'authorBuild', 'assessor'].includes(duty) || target <= at);
    if (duty === 'reader' || !(research || (duty === 'assessor' && response.returnTo === 'authorBuild')))
      compactFail('COMPACT_RETURN', 'This duty cannot select that return target.');
  }
  if (
    !(duty === 'research' && input.researchMode === 'parallel' && response.status === 'accepted') &&
    response.units.length
  )
    compactFail('COMPACT_UNITS', 'Only the admitted parallel R0–R3 author assigns units.');
  if (duty === 'research' && input.researchMode === 'parallel' && response.status === 'accepted') {
    const units = response.units;
    if ((!units.length && !compileUnits) ||
      units.length > input.limits.maxR4Units || units.some((unit, index) =>
      !compactClosed(unit, ['id', 'resultPrefix', 'questionIds', 'maxFacts', 'maxGaps']) ||
      typeof unit.id !== 'string' || !unit.id.trim() ||
      typeof unit.resultPrefix !== 'string' || !unit.resultPrefix.trim() ||
      !Array.isArray(unit.questionIds) || unit.questionIds.some(id => typeof id !== 'string' || !id.trim()) ||
      !Number.isInteger(unit.maxFacts) || unit.maxFacts < 1 ||
      !Number.isInteger(unit.maxGaps) || unit.maxGaps < 1 ||
      units.slice(0, index).some(prior => prior.id === unit.id)
    )) compactFail('COMPACT_UNITS', 'Expected a complete unique bounded assignment set.');
  }
  return response;
}
export function returnCompact(input, state, response) {
  if (response.status === 'blocked')
    return compactPatch(state, {
      status: 'incomplete',
      reason: 'stage_blocked',
      gaps: response.gaps,
    });
  if (response.returnTo === 'authorBuild') {
    if (state.outputCorrections >= input.limits.maxOutputCorrections)
      return compactPatch(state, {
        status: 'incomplete',
        reason: 'output_correction_limit',
        gaps: response.gaps,
      });
    return compactPatch(state, {
      stage: 'authorBuild',
      outputCorrections: state.outputCorrections + 1,
      gaps: response.gaps,
    });
  }
  if (state.researchRounds >= input.limits.maxResearchRounds)
    return compactPatch(state, {
      status: 'incomplete',
      reason: 'research_round_limit',
      gaps: response.gaps,
    });
  return compactPatch(state, {
    stage: compactResearchTarget(input, response.returnTo),
    restartAt: response.returnTo,
    revision: state.revision + 1,
    researchRounds: state.researchRounds + 1,
    gaps: response.gaps,
    units: ['R0', 'R1', 'R2', 'R3'].includes(response.returnTo) ? [] : state.units,
  });
}
export function advanceCompactProposal(input, state, duty, response) {
  checkCompactControl(input, state, duty, response);
  if (duty === 'units') compactFail('COMPACT_GROUP_REQUIRED', 'R4 must pass through the full group barrier.');
  if (response.status !== 'accepted') return returnCompact(input, state, response);
  if (duty === 'research' && input.researchMode === 'parallel') {
    return compactPatch(state, { stage: 'units', units: response.units, gaps: [] });
  }
  const next =
    duty === 'research' || duty === 'synthesis'
      ? 'sourceReviewer'
      : duty === 'sourceReviewer'
        ? 'authorBuild'
        : duty === 'authorBuild'
          ? 'reader'
          : duty === 'reader'
            ? 'assessor'
            : 'done';
  return compactPatch(state, {
    stage: next,
    status: next === 'done' ? 'candidate' : 'running',
    gaps: [],
  });
}
export function advanceCompactUnitProposals(input, state, values) {
  if (
    !Array.isArray(values) ||
    values.length !== state.units.length ||
    state.units.some((unit) => values.filter((value) => value.unitId === unit.id).length !== 1)
  )
    compactFail('COMPACT_UNIT_COVERAGE', 'Every assigned R4 unit must return exactly once.');
  const ordered = state.units.map((unit) => values.find((value) => value.unitId === unit.id));
  const checked = ordered.map((value) => {
    if (!compactClosed(value, ['unitId', 'response']))
      compactFail('COMPACT_UNIT_SHAPE', 'Unknown R4 result fields.');
    checkCompactControl(input, state, 'units', value.response);
    return value;
  });
  const blocked = checked.filter((value) => value.response.status === 'blocked');
  if (blocked.length)
    return compactPatch(state, {
      status: 'incomplete',
      reason: 'unit_blocked',
      gaps: ordered.flatMap((value) => value.response.gaps),
    });
  const revised = checked.filter((value) => value.response.status === 'revise');
  if (revised.length) {
    const stages = ['R0', 'R1', 'R2', 'R3', 'R4'];
    const earliest = stages.find((stage) => revised.some((value) => value.response.returnTo === stage));
    return returnCompact(input, state, {
      status: 'revise',
      returnTo: earliest,
      gaps: ordered.flatMap((value) => value.response.gaps),
    });
  }
  return compactPatch(state, { stage: 'synthesis', restartAt: 'R5', gaps: [] });
}
export function compactAttemptDirectory(input, state) {
  return input.artifactRoot + '/r' + state.revision + '-o' + state.outputCorrections;
}

/** Node finish owns decision; native replay independently derives and compares it. */
export function compactCallResult(proposal, decision = { reason: '', gaps: [] }) {
  return { schemaVersion: 2, proposal: proposal, decision: decision };
}
/** The saved launch contract, never the returned object's version, selects the wire format. */
export function compactReceiptVersion(input) {
  if (input.schemaVersion === 4) return 2;
  if (input.schemaVersion === 5 && [1, 2, 3, 4, 5].includes(input.instructions.schemaVersion))
    return input.instructions.schemaVersion >= 3 ? 3 : 2;
  compactFail('COMPACT_CALL_ENVELOPE', 'Unknown saved receipt contract.');
}
export function compactMaterializedReceipt(result, responsePath) {
  const proposal = result.proposal;
  return {
    schemaVersion: 3, kind: 'materialized', responsePath: responsePath,
    researchRevision: proposal.researchRevision, at: proposal.at, status: proposal.status,
    returnTo: proposal.returnTo, gaps: proposal.gaps, units: proposal.units, decision: result.decision,
  };
}
export function compactCallProposal(input, state, duty, result) {
  if (compactReceiptVersion(input) === 2) {
    if (!compactClosed(result, ['schemaVersion', 'proposal', 'decision']) || result.schemaVersion !== 2)
      compactFail('COMPACT_CALL_ENVELOPE', 'Expected the closed physical call result v2.');
    checkCompactProposal(input, state, duty, result.proposal);
  } else {
    if (!compactClosed(result, ['schemaVersion', 'kind', 'responsePath', 'researchRevision', 'at',
      'status', 'returnTo', 'gaps', 'units', 'decision']) || result.schemaVersion !== 3 ||
      !['materialized', 'prepare-refused'].includes(result.kind) || typeof result.responsePath !== 'string' ||
      (result.kind === 'materialized' ? !result.responsePath.startsWith(input.artifactRoot + '/calls/') :
        result.responsePath !== '' || result.status !== 'blocked' || result.returnTo !== '')
    ) compactFail('COMPACT_CALL_ENVELOPE', 'Expected the closed physical receipt v3.');
    checkCompactControl(input, state, duty, result);
  }
  const proposal = result.schemaVersion === 2 ? result.proposal : result;
  const decision = result.decision;
  if (
    !compactClosed(decision, ['reason', 'gaps']) ||
    !['', 'no_progress', 'reader_capability_gap'].includes(decision.reason) ||
    !Array.isArray(decision.gaps) ||
    (decision.reason === '' ? decision.gaps.length !== 0 : decision.gaps.length === 0) ||
    decision.gaps.some(
      (gap) =>
        !compactClosed(gap, ['id', 'owner', 'reason']) ||
        Object.values(gap).some((value) => typeof value !== 'string' || !value.trim()),
    ) ||
    (decision.reason === 'no_progress' && proposal.status !== 'revise') ||
    (decision.reason === 'reader_capability_gap' &&
      (duty !== 'reader' || proposal.status !== 'accepted'))
  )
    compactFail('COMPACT_CALL_DECISION', 'Unsupported or contradictory Node decision.');
  if (result.schemaVersion === 3 && result.kind === 'prepare-refused' &&
    (result.units.length !== 0 || result.gaps.length !== 1 || result.gaps[0].id !== 'prepare-refused' ||
      result.gaps[0].owner !== duty || decision.reason !== ''))
    compactFail('COMPACT_CALL_ENVELOPE', 'A prepare refusal has one exact gap and no result.');
  return proposal;
}
export function advanceCompact(input, state, duty, result) {
  const proposal = compactCallProposal(input, state, duty, result);
  if (result.decision.reason)
    return compactPatch(state, {
      status: 'incomplete',
      reason: result.decision.reason,
      gaps: result.decision.gaps,
    });
  return advanceCompactProposal(input, state, duty, proposal);
}
export function advanceCompactUnits(input, state, values, imports = []) {
  const proposals = values.map((value) => ({
    unitId: value.unitId,
    response: compactCallProposal(input, state, 'units', value.response),
  })).concat(imports.map(value => ({
    unitId: value.unitId, response: checkCompactControl(input, state, 'units', value.response),
  })));
  const next = advanceCompactUnitProposals(input, state, proposals);
  if (proposals.some((value) => value.response.status === 'blocked')) return next;
  if (values.some((value) => value.response.decision.reason))
    return compactPatch(state, {
      status: 'incomplete',
      reason: 'no_progress',
      gaps: state.units.flatMap((unit) => proposals.find((value) => value.unitId === unit.id).response.gaps),
    });
  return next;
}
