import { isDeepStrictEqual as equal } from 'node:util';
import {
  createResearchPacket,
  researchStageInputs,
  restartResearchAt,
  admitResearchStage,
  validateAcceptedResearchPacket,
} from '../../../src/research/contract.js';
import { checkMapSources, mapResearchUnits, admitMapUnit, admitMapUnits } from './route.mjs';
import { assertSingleDiagram } from '../../../src/authoring/mapAuthoring.js';
import { isCompactBuildPayload } from './compact-builds.mjs';
import {
  startCompactRoute,
  checkCompactProposal,
  advanceCompactProposal,
  advanceCompactUnitProposals,
  compactClosed,
  compactFail,
} from './compact-route.mjs';
const stages = ['R0', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7'];
export function startCompactAdmission(contract) {
  return {
    route: startCompactRoute(),
    packet: createResearchPacket(contract),
    author: null,
    build: null,
    reader: null,
    assessment: null,
    history: [],
  };
}
export function admitCompactStage(contract, input, packet, stage, payload, status = 'accepted', gaps = []) {
  const result = admitResearchStage(contract, packet, {
    schemaVersion: 2,
    contractVersion: 2,
    stageId: stage,
    attempt: 1,
    inputs: researchStageInputs(packet, stage),
    status,
    payload,
    gaps,
  });
  if (
    status === 'accepted'
      ? !result.accepted
      : result.diagnostics.some((row) => !['STAGE_REVISE', 'STAGE_BLOCKED'].includes(row.code))
  )
    compactFail('COMPACT_DOMAIN_REFUSED', result.diagnostics);
  if (status !== 'accepted') return packet;
  const next = result.packet;
  // Instruction v1–v4 are retained history (v2–v4 enforce one diagram); v5 admits acyclic reachable overview-to-child view chains.
  if (['R6', 'R7'].includes(stage) && input.schemaVersion === 5 && [2, 3, 4].includes(input.instructions.schemaVersion))
    assertSingleDiagram(next.projection);
  if (
    stage === 'R0' &&
    !equal(next.request, {
      ...next.request,
      verbatim: input.request,
      audience: input.audience,
      language: input.language,
      scopeIn: input.scopeIn,
      scopeOut: input.scopeOut,
      delivery: input.delivery,
      sourceScope: input.sources.map((source) => ({
        type: source.type,
        identity: source.identity,
        revision: source.revision,
        path: source.type === 'repository' ? source.path : '',
      })),
    })
  )
    compactFail('FRAME_MISMATCH', 'The coordinator request and conditions changed.');
  if (['R1', 'R4'].includes(stage)) checkMapSources(input, next.sources);
  if (
    stage === 'R7' &&
    (next.review.reviewerId !== 'sourceReviewer' || !equal(next.review.authorIds, ['researchAuthor']))
  )
    compactFail(
      'REVIEW_ROLE_MISMATCH',
      'R7 must name the distinct configured research author and source reviewer.',
    );
  return next;
}
const admitStage = admitCompactStage;
function domainState(state) {
  return {
    ...state.route,
    schemaVersion: 2,
    researchRevision: state.route.revision,
    route: 'R4',
    packet: state.packet,
    prefixes: [],
    seen: [],
    unitResults: [],
    author: null,
    build: null,
    review: null,
    gaps: [],
  };
}
function unitValue(value) {
  return {
    unitId: value.unitId,
    response: {
      ...value.response,
      schemaVersion: 2,
      payload: {
        sources: value.response.payload.sources,
        facts: value.response.payload.facts,
        gaps: value.response.payload.gaps,
      },
    },
    answers: value.response.payload.answers,
  };
}
function cleanUnitResponse(value) {
  const converted = unitValue(value);
  const { schemaVersion, researchRevision, status, returnTo, payload, gaps } = converted.response;
  return { ...converted, response: { schemaVersion, researchRevision, status, returnTo, payload, gaps } };
}
// Native service identity is not presentation progress. Binding IDs become local ordinals.
function compositionInputs(scenes) {
  if (!scenes) return null;
  const fields = [
    'type',
    'x',
    'y',
    'width',
    'height',
    'angle',
    'strokeColor',
    'backgroundColor',
    'fillStyle',
    'strokeWidth',
    'strokeStyle',
    'roughness',
    'opacity',
    'roundness',
    'text',
    'originalText',
    'fontSize',
    'fontFamily',
    'textAlign',
    'verticalAlign',
    'lineHeight',
    'points',
    'startArrowhead',
    'endArrowhead',
    'elbowed',
    'startBinding',
    'endBinding',
    'containerId',
    'groupIds',
    'frameId',
    'boundElements',
    'scale',
    'crop',
    'fileId',
  ];
  return Object.fromEntries(
    Object.entries(scenes).map(([viewId, scene]) => {
      const elements = Array.isArray(scene) ? scene : scene.elements;
      if (!Array.isArray(elements)) compactFail('COMPACT_COMPOSITION', 'Expected observed scene elements.');
      const active = elements.filter((element) => !element.isDeleted);
      const ids = new Map(active.map((element, index) => [element.id, 'element-' + index])),
        groups = new Map();
      for (const element of active)
        for (const id of element.groupIds ?? []) if (!groups.has(id)) groups.set(id, 'group-' + groups.size);
      const identity = (id) => (id == null ? id : (ids.get(id) ?? id));
      const rows = active.map((element) =>
        Object.fromEntries(
          fields
            .filter((key) => Object.hasOwn(element, key))
            .map((key) => {
              let value = element[key];
              if (['containerId', 'frameId'].includes(key)) value = identity(value);
              if (key === 'groupIds') value = value.map((id) => groups.get(id));
              if (key === 'boundElements') value = value?.map((row) => ({ ...row, id: identity(row.id) }));
              if (['startBinding', 'endBinding'].includes(key) && value)
                value = { ...value, elementId: identity(value.elementId) };
              return [key, value];
            }),
        ),
      );
      return [viewId, rows];
    }),
  );
}
function progressCandidates(packet, response, observedBuild, unitId = '') {
  const { revision: _revision, ...inputs } = researchStageInputs(packet, 'R7');
  const projection = inputs.projection && { ...inputs.projection, revision: 0 };
  const relevant = { ...inputs, projection };
  const composition = response.returnTo === 'authorBuild' ? compositionInputs(observedBuild) : null;
  return response.gaps.map(({ id, owner }) => ({
    finding: { unitId, id, owner, returnTo: response.returnTo },
    inputs: relevant,
    composition,
  }));
}
export function compactRepeatedCorrection(state, response, observedBuild, unitId = '') {
  return (
    response.status === 'revise' &&
    progressCandidates(state.packet, response, observedBuild, unitId).some((candidate) =>
      state.history.some((previous) => equal(previous, candidate)),
    )
  );
}
function reconcileReturn(contract, state, packet, nextRoute, response, observedBuild) {
  const repeated = compactRepeatedCorrection({ ...state, packet }, response, observedBuild);
  const route = repeated
    ? { ...state.route, status: 'incomplete', reason: 'no_progress', gaps: response.gaps }
    : nextRoute;
  const history =
    response.status === 'revise'
      ? state.history.concat(progressCandidates(packet, response, observedBuild))
      : state.history;
  if (route.status !== 'running') return { ...state, route, packet, history };
  const restarted =
    route.revision !== state.route.revision ? restartResearchAt(contract, packet, response.returnTo) : packet;
  return {
    ...state,
    route,
    packet: restarted,
    author: null,
    build: null,
    reader: null,
    assessment: null,
    history,
  };
}
export function admitCompactResponse(contract, input, state, duty, response, { observedBuild } = {}) {
  checkCompactProposal(input, state.route, duty, response);
  let packet = state.packet;
  if (['research', 'synthesis'].includes(duty)) {
    if (!compactClosed(response.payload, ['stages']) || !Array.isArray(response.payload.stages))
      compactFail('COMPACT_STAGES', 'The grouped author returns only ordered stage payloads.');
    const start = stages.indexOf(state.route.restartAt),
      end = stages.indexOf(response.at);
    const expected = stages.slice(
      duty === 'synthesis' ? Math.max(5, start) : start,
      end + (response.status === 'accepted' ? 1 : 0),
    );
    if (
      !equal(
        response.payload.stages.map((row) => row.stageId),
        expected,
      ) ||
      response.payload.stages.some((row) => !compactClosed(row, ['stageId', 'payload']))
    )
      compactFail('COMPACT_STAGES', 'Grouped stages must be the exact admitted contiguous suffix.');
    for (const row of response.payload.stages)
      packet = admitStage(contract, input, packet, row.stageId, row.payload);
    if (response.status !== 'accepted')
      admitStage(contract, input, packet, response.at, {}, response.status, response.gaps);
    if (response.status === 'accepted' && input.researchMode === 'parallel' && duty === 'research') {
      const units = mapResearchUnits(contract, input, packet);
      if (input.schemaVersion === 5 && input.instructions.schemaVersion >= 4 && !response.units.length) {
        if (!units.length) compactFail('COMPACT_UNITS', 'Expected a nonempty admitted parallel assignment set.');
        response = { ...response, units };
      }
      if (!equal(response.units, units))
        compactFail('COMPACT_ASSIGNMENTS', 'Physical assignments differ from the admitted R3 questions and depth.');
    }
  } else if (duty === 'sourceReviewer')
    packet = admitStage(contract, input, packet, 'R7', response.payload, response.status, response.gaps);
  const route = advanceCompactProposal(input, state.route, duty, response);
  if (response.status !== 'accepted')
    return reconcileReturn(contract, state, packet, route, response, observedBuild);
  const next = { ...state, route, packet };
  if (
    ['authorBuild', 'reader', 'assessor'].includes(duty) &&
    !validateAcceptedResearchPacket(contract, packet).valid
  )
    compactFail('RESEARCH_REQUIRED', 'Output work requires the current accepted R7.');
  if (duty === 'authorBuild') {
    if (
      !compactClosed(response.payload, ['authorPath', 'buildPath', 'bundlePath']) ||
      !isCompactBuildPayload(input, state.route, response.payload)
    )
      compactFail('COMPACT_BUILD_PATH', 'Use only the assigned immutable attempt files.');
    next.author = { authorPath: response.payload.authorPath };
    next.build = {
      buildPath: response.payload.buildPath,
      bundlePath: response.payload.bundlePath,
      status: 'verified',
    };
  }
  if (duty === 'reader') {
    const p = response.payload;
    if (
      !compactClosed(p, ['answers']) ||
      !Array.isArray(p.answers) ||
      p.answers.length !== packet.readerTasks.length ||
      packet.readerTasks.some((task) => p.answers.filter((row) => row.taskId === task.id).length !== 1) ||
      p.answers.some(
        (row) =>
          !compactClosed(row, [
            'taskId',
            'answer',
            'viewport',
            'zoom',
            'viewIds',
            'usedSurfaces',
            'assistance',
            'uncertainty',
          ]) ||
          typeof row.answer !== 'string' ||
          !row.answer.trim() ||
          row.answer.length > contract.limits.maxTextCharacters ||
          !equal(row.viewport, input.delivery.viewport) ||
          !Number.isFinite(row.zoom) ||
          row.zoom <= 0 ||
          !Array.isArray(row.viewIds) ||
          row.viewIds.some((id) => !packet.projection.views.some((view) => view.id === id)) ||
          !Array.isArray(row.usedSurfaces) ||
          !row.usedSurfaces.length ||
          row.usedSurfaces.some((id) => !input.delivery.surfaces.includes(id)) ||
          !Array.isArray(row.assistance) ||
          (input.delivery.assistance === 'none' && row.assistance.length) ||
          typeof row.uncertainty !== 'string',
      )
    )
      compactFail(
        'COMPACT_FIRST_ANSWERS',
        'All immutable first answers and actual public reading conditions are required.',
      );
    next.reader = p;
  }
  if (duty === 'assessor') {
    const p = response.payload;
    if (
      !state.reader ||
      !compactClosed(p, ['results', 'findings']) ||
      !Array.isArray(p.results) ||
      p.results.length !== packet.readerTasks.length ||
      packet.readerTasks.some((task) => p.results.filter((row) => row.taskId === task.id).length !== 1) ||
      p.results.some(
        (row) =>
          !compactClosed(row, ['taskId', 'correct', 'misconceptions', 'reason']) ||
          row.correct !== true ||
          !Array.isArray(row.misconceptions) ||
          row.misconceptions.length ||
          typeof row.reason !== 'string' ||
          !row.reason.trim(),
      ) ||
      !Array.isArray(p.findings) ||
      p.findings.length
    )
      compactFail(
        'COMPACT_ASSESSMENT',
        'Accepted assessment requires every correct answer and no open findings.',
      );
    next.assessment = p;
  }
  return next;
}
export function inspectCompactUnit(contract, input, state, unitId, response) {
  checkCompactProposal(input, state.route, 'units', response);
  const value = { unitId, response };
  if (
    response.status === 'accepted' &&
    !compactClosed(response.payload, ['sources', 'facts', 'gaps', 'answers'])
  )
    compactFail('COMPACT_UNIT_PAYLOAD', 'R4 owns only its source/fact/gap catalogs and answers.');
  if (!state.route.units.some((unit) => unit.id === unitId))
    compactFail('COMPACT_UNIT_ASSIGNMENT', 'Unknown assigned unit.');
  if (response.status === 'accepted')
    admitMapUnit(contract, input, domainState(state), unitId, cleanUnitResponse(value));
  else admitStage(contract, input, state.packet, 'R4', {}, response.status, response.gaps);
  return compactRepeatedCorrection(state, response, undefined, unitId);
}
export function admitCompactUnits(contract, input, state, values) {
  // Merge the complete barrier in assignment order, independent of import or completion order.
  const order = new Map(state.route.units.map((unit, index) => [unit.id, index]));
  values = [...values].sort((left, right) => order.get(left.unitId) - order.get(right.unitId));
  let route = advanceCompactUnitProposals(input, state.route, values);
  const repeated = values.map((value) =>
    inspectCompactUnit(contract, input, state, value.unitId, value.response),
  );
  if (values.some((value) => value.response.status !== 'accepted')) {
    const history = state.history.concat(
      values.flatMap((value) =>
        value.response.status === 'revise'
          ? progressCandidates(state.packet, value.response, undefined, value.unitId)
          : [],
      ),
    );
    if (!values.some((value) => value.response.status === 'blocked') && repeated.some(Boolean))
      route = { ...state.route, status: 'incomplete', reason: 'no_progress', gaps: route.gaps };
    if (route.status !== 'running') return { ...state, route, history };
    const packet =
      route.revision !== state.route.revision
        ? restartResearchAt(contract, state.packet, route.restartAt)
        : state.packet;
    return { ...state, route, packet, author: null, build: null, reader: null, assessment: null, history };
  }
  const admitted = admitMapUnits(contract, input, domainState(state), values.map(cleanUnitResponse));
  return { ...state, route, packet: admitted.packet };
}

export function compactFinishDecision(proposal, next, readerDecision, repeatedUnit = false) {
  if (repeatedUnit || next?.route.reason === 'no_progress')
    return { reason: 'no_progress', gaps: proposal.gaps };
  if (proposal.at === 'reader' && proposal.status === 'accepted') {
    if (!readerDecision)
      compactFail('COMPACT_READER_CAPABILITY', 'An observed host capability profile is required.');
    return readerDecision;
  }
  return { reason: '', gaps: [] };
}
