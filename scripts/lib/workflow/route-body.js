// One route automaton shared by checked Pi source and native-result verification.
// Domain payload admission remains in src/research/admission-body.js.
const MAP_RESEARCH_STAGES = ['R0', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7'];
const MAP_ROUTE_STAGES = ['R0', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'author', 'build', 'mapReviewer'];
const MAP_RESPONSE_FIELDS = ['schemaVersion', 'researchRevision', 'status', 'returnTo', 'payload', 'gaps'];

function mapClosedRecord(value, fields) {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
        && Object.keys(value).length === fields.length && fields.every((field) => Object.hasOwn(value, field));
}
function mapRouteError(code, detail) {
    throw new Error(JSON.stringify({ code, owner: 'workflow', detail }));
}
function mapPatchRoute(state, changes) {
    return {
        schemaVersion: state.schemaVersion,
        researchRevision: changes.researchRevision ?? state.researchRevision,
        researchRounds: changes.researchRounds ?? state.researchRounds,
        outputCorrections: changes.outputCorrections ?? state.outputCorrections,
        route: changes.route ?? state.route,
        status: changes.status ?? state.status,
        packet: changes.packet ?? state.packet,
        prefixes: changes.prefixes ?? state.prefixes,
        seen: changes.seen ?? state.seen,
        unitResults: changes.unitResults ?? state.unitResults,
        author: Object.hasOwn(changes, 'author') ? changes.author : state.author,
        build: Object.hasOwn(changes, 'build') ? changes.build : state.build,
        review: Object.hasOwn(changes, 'review') ? changes.review : state.review,
        gaps: changes.gaps ?? state.gaps,
        reason: changes.reason ?? state.reason,
    };
}
function startMapRoute(contract) {
    const packet = createResearchPacket(contract);
    return { schemaVersion: 2, researchRevision: 1, researchRounds: 1, outputCorrections: 0,
        route: 'R0', status: 'running', packet, prefixes: [packet], seen: [], unitResults: [],
        author: null, build: null, review: null, gaps: [], reason: '' };
}
function mapStageResult(contract, packet, stage, response) {
    return { schemaVersion: contract.stageResultSchemaVersion, contractVersion: contract.schemaVersion,
        stageId: stage, attempt: 1, inputs: researchStageInputs(packet, stage),
        status: response.status, payload: response.payload, gaps: response.gaps };
}
function mapResearchUnits(contract, input, packet) {
    const expanded = packet.depth.filter((row) => row.decision === 'expand');
    if (expanded.length > input.limits.maxR4Units || expanded.length > contract.limits.maxR4Units) return mapRouteError('R4_UNIT_LIMIT', 'The accepted depth plan exceeds the launch unit budget.');
    if (packet.questions.some((question) => !expanded.some((row) => question.componentIds.includes(row.componentId)))) return mapRouteError('QUESTION_WITHOUT_UNIT', 'Every question must name an expand component.');
    if (expanded.some((row) => !packet.questions.some((question) => question.componentIds.includes(row.componentId)))) return mapRouteError('UNIT_WITHOUT_QUESTION', 'Every expand component must have an assigned question.');
    return expanded.map((row, index) => ({
        id: row.componentId,
        // Fixed ordinal prefixes avoid imposing a new alphabet on domain component IDs.
        resultPrefix: `u${index + 1}:`,
        questionIds: packet.questions.filter((question) => question.componentIds.includes(row.componentId)).map((question) => question.id),
        maxFacts: (contract.limits.maxFacts - contract.limits.maxFacts % (expanded.length || 1)) / (expanded.length || 1),
        maxGaps: (contract.limits.maxArrayItems - contract.limits.maxArrayItems % (expanded.length || 1)) / (expanded.length || 1),
    }));
}
function mapCheckResponse(state, stage, response) {
    if (!mapClosedRecord(response, MAP_RESPONSE_FIELDS)) return mapRouteError('RESPONSE_SHAPE', 'Expected the closed Map response envelope.');
    if (response.schemaVersion !== 2 || response.researchRevision !== state.researchRevision) return mapRouteError('RESPONSE_REVISION', 'The response must belong to this research revision.');
    if (!['accepted', 'revise', 'blocked'].includes(response.status) || !Array.isArray(response.gaps)) return mapRouteError('RESPONSE_STATUS', 'Expected an admitted status and gaps array.');
    if (response.status !== 'accepted' && response.gaps.length === 0) return mapRouteError('GAP_REQUIRED', 'A stopped or revised response must explain the missing result.');
    if (response.status !== 'revise' && response.returnTo !== '') return mapRouteError('UNEXPECTED_RETURN', 'Only revise can select a return target.');
    if (state.status !== 'running' || state.route !== stage) return mapRouteError('ROUTE_ORDER', `Expected ${state.route}, received ${stage}.`);
    return response;
}
function mapReturn(contract, input, state, stage, response) {
    if (response.status === 'blocked') return mapPatchRoute(state, { status: 'blocked', reason: 'stage_blocked', gaps: response.gaps });
    const target = response.returnTo;
    const researchIndex = MAP_RESEARCH_STAGES.indexOf(target);
    const research = researchIndex >= 0 && researchIndex < 7;
    const output = target === 'author' || target === 'build';
    if ((!research && !output) || MAP_ROUTE_STAGES.indexOf(target) > MAP_ROUTE_STAGES.indexOf(stage)) return mapRouteError('INVALID_RETURN_TARGET', `Stage ${stage} cannot return to ${String(target)}.`);
    if (research) {
        if (state.researchRounds >= input.limits.maxResearchRounds) return mapPatchRoute(state, { status: 'incomplete', reason: 'research_round_limit', gaps: response.gaps });
        const packet = restartResearchAt(contract, state.packet, target);
        if (!packet) return mapRouteError('MISSING_PREFIX', 'The requested research prefix has not been accepted.');
        return mapPatchRoute(state, { researchRevision: state.researchRevision + 1, researchRounds: state.researchRounds + 1,
            route: target, packet, prefixes: state.prefixes.slice(0, researchIndex + 1), unitResults: [],
            author: null, build: null, review: null, gaps: response.gaps, reason: '' });
    }
    if (state.outputCorrections >= input.limits.maxOutputCorrections) return mapPatchRoute(state, { status: 'incomplete', reason: 'output_correction_limit', gaps: response.gaps });
    return mapPatchRoute(state, { route: target, outputCorrections: state.outputCorrections + 1,
        author: target === 'author' ? null : state.author, build: null, review: null, gaps: response.gaps, reason: '' });
}
function mapResponseKey(state, stage, unitId) {
    // Output corrections have a distinct attempt identity within one research revision.
    return JSON.stringify([state.researchRevision, stage, unitId ?? null, MAP_RESEARCH_STAGES.includes(stage) ? 0 : state.outputCorrections]);
}
function mapRecordResponse(state, stage, unitId) {
    const key = mapResponseKey(state, stage, unitId);
    if (state.seen.includes(key)) return mapRouteError('DUPLICATE_RESPONSE', 'The same stage/unit attempt was already consumed.');
    return mapPatchRoute(state, { seen: state.seen.concat([key]) });
}
function admitMapResponse(contract, input, state, stage, response) {
    mapCheckResponse(state, stage, response);
    const recorded = mapRecordResponse(state, stage, null);
    if (MAP_RESEARCH_STAGES.includes(stage)) {
        if (stage === 'R4') return mapRouteError('R4_REQUIRES_UNITS', 'R4 is admitted only by the complete unit aggregator.');
        const admitted = admitResearchStage(contract, state.packet, mapStageResult(contract, state.packet, stage, response));
        if (response.status !== 'accepted') {
            if (admitted.diagnostics.some((item) => !['STAGE_REVISE', 'STAGE_BLOCKED'].includes(item.code))) return mapRouteError('DOMAIN_REFUSED', admitted.diagnostics);
            return mapReturn(contract, input, recorded, stage, response);
        }
        if (!admitted.accepted) return mapRouteError('DOMAIN_REFUSED', admitted.diagnostics);
        if (stage === 'R0' && (!sameValues(admitted.packet.request.delivery, input.delivery) || !sameValues(admitted.packet.request.sourceScope, mapSourceScope(input)) || admitted.packet.request.verbatim !== input.request || admitted.packet.request.language !== input.language || admitted.packet.request.audience !== input.audience
            || JSON.stringify(admitted.packet.request.scopeIn) !== JSON.stringify(input.scopeIn) || JSON.stringify(admitted.packet.request.scopeOut) !== JSON.stringify(input.scopeOut))) return mapRouteError('FRAME_MISMATCH', 'The original request, language, audience and scope must be preserved.');
        if (['R1', 'R4'].includes(stage)) checkMapSources(input, admitted.packet.sources);
        if (stage === 'R3') mapResearchUnits(contract, input, admitted.packet);
        if (stage === 'R7' && (admitted.packet.review.reviewerId !== 'sourceReviewer'
            || !sameMapRoleIds(admitted.packet.review.authorIds, ['planner', 'researcher']))) return mapRouteError('REVIEW_ROLE_MISMATCH', 'R7 must name the configured author and reviewer roles; native receipts are checked separately.');
        return mapPatchRoute(recorded, { packet: admitted.packet, prefixes: state.prefixes.concat([admitted.packet]),
            route: stage === 'R7' ? 'author' : MAP_RESEARCH_STAGES.at(MAP_RESEARCH_STAGES.indexOf(stage) + 1), gaps: [] });
    }
    if (response.status !== 'accepted') return mapReturn(contract, input, recorded, stage, response);
    if (!validateAcceptedResearchPacket(contract, state.packet).valid) return mapRouteError('RESEARCH_REQUIRED', 'Output stages require the currently accepted R7.');
    if (stage === 'author') {
        if (!mapClosedRecord(response.payload, ['authorPath']) || response.payload.authorPath !== input.artifactRoot + '/author/map.mjs') return mapRouteError('AUTHOR_PATH', 'Author must write the assigned source path.');
        return mapPatchRoute(recorded, { author: response.payload, route: 'build', gaps: [] });
    }
    if (stage === 'build') {
        if (!mapClosedRecord(response.payload, ['buildPath', 'bundlePath', 'status']) || response.payload.buildPath !== mapBuildDirectory(input, state) + '/build.json'
            || !mapBundlePath(input, state, response.payload.bundlePath) || response.payload.status !== 'verified') return mapRouteError('BUILD_RESULT', 'Builder must return the assigned verified production output.');
        return mapPatchRoute(recorded, { build: response.payload, route: 'mapReviewer', gaps: [] });
    }
    if (stage === 'mapReviewer') {
        if (!mapClosedRecord(response.payload, ['requestAccepted', 'imagesInspected', 'automaticChecksAccepted', 'findings'])
            || response.payload.requestAccepted !== true || response.payload.imagesInspected !== true || response.payload.automaticChecksAccepted !== true
            || !Array.isArray(response.payload.findings) || response.payload.findings.length !== 0) return mapRouteError('MAP_REVIEW_REQUIRED', 'Final acceptance requires all independent image and automatic-check judgments without open findings.');
        return mapPatchRoute(recorded, { review: response.payload, status: 'candidate', route: 'done', gaps: [] });
    }
    return mapRouteError('UNKNOWN_STAGE', stage);
}
function sameMapRoleIds(actual, expected) {
    return Array.isArray(actual) && actual.length === expected.length && expected.every((id) => actual.includes(id));
}
function admitMapUnit(contract, input, state, unitId, value) {
    if (!mapClosedRecord(value, ['unitId', 'response', 'answers']) || value.unitId !== unitId || !Array.isArray(value.answers)) return mapRouteError('UNIT_SHAPE', 'Expected assigned unit identity, response and answers.');
    const unit = mapResearchUnits(contract, input, state.packet).find((candidate) => candidate.id === unitId);
    if (!unit) return mapRouteError('UNKNOWN_UNIT', unitId);
    const response = mapCheckResponse(state, 'R4', value.response);
    const admitted = admitResearchStage(contract, state.packet, mapStageResult(contract, state.packet, 'R4', response));
    if (response.status !== 'accepted') {
        if (admitted.diagnostics.some((item) => !['STAGE_REVISE', 'STAGE_BLOCKED'].includes(item.code))) return mapRouteError('DOMAIN_REFUSED', admitted.diagnostics);
        return value;
    }
    if (!admitted.accepted) return mapRouteError('DOMAIN_REFUSED', admitted.diagnostics);
    const facts = response.payload.facts;
    if (response.payload.sources.some(source => !source.id.startsWith(unit.resultPrefix))) return mapRouteError('UNIT_SOURCE_ID', 'New sources of a unit use the assigned prefix.');
    const gaps = response.payload.gaps;
    if (facts.length > unit.maxFacts || gaps.length > unit.maxGaps) return mapRouteError('UNIT_RESULT_LIMIT', 'The unit exceeded its share of the aggregate limits.');
    if (facts.some((fact) => !fact.componentIds.includes(unitId))) return mapRouteError('UNIT_FACT_COMPONENT', 'A unit fact must concern its assigned component.');
    if (facts.concat(gaps).some((row) => !row.id.startsWith(unit.resultPrefix))) return mapRouteError('UNIT_RESULT_ID', 'Fact and gap IDs must use the assigned unit prefix.');
    if (value.answers.length !== unit.questionIds.length || unit.questionIds.some((id) => value.answers.filter((answer) => answer.questionId === id).length !== 1)) return mapRouteError('UNIT_QUESTION_COVERAGE', 'Every assigned question must have exactly one answer.');
    if (value.answers.some((answer) => !mapClosedRecord(answer, ['questionId', 'factIds', 'gapIds']) || !Array.isArray(answer.factIds) || !Array.isArray(answer.gapIds)
        || answer.factIds.length + answer.gapIds.length === 0
        || answer.factIds.some((id) => !facts.some((fact) => fact.id === id)) || answer.gapIds.some((id) => !gaps.some((gap) => gap.id === id)))) return mapRouteError('UNIT_ANSWER_REFERENCE', 'An answer must name existing unit facts or gaps.');
    return value;
}
function admitMapUnits(contract, input, state, results) {
    if (state.route !== 'R4' || state.status !== 'running' || !Array.isArray(results)) return mapRouteError('R4_ROUTE', 'Unit aggregation requires current R4.');
    const units = mapResearchUnits(contract, input, state.packet);
    if (results.length !== units.length || units.some((unit) => results.filter((result) => result.unitId === unit.id).length !== 1)) return mapRouteError('UNIT_COVERAGE', 'Every assigned unit must appear exactly once.');
    const checked = results.map((result) => admitMapUnit(contract, input, state, result.unitId, result));
    const recorded = checked.reduce((next, result) => mapRecordResponse(next, 'R4', result.unitId), state);
    const stopped = checked.find((result) => result.response.status !== 'accepted');
    if (stopped) return mapReturn(contract, input, recorded, 'R4', stopped.response);
    const response = { status: 'accepted', payload: { sources: checked.flatMap((result) => result.response.payload.sources), facts: checked.flatMap((result) => result.response.payload.facts), gaps: checked.flatMap((result) => result.response.payload.gaps) }, gaps: [] };
    const admitted = admitResearchStage(contract, state.packet, mapStageResult(contract, state.packet, 'R4', response));
    if (!admitted.accepted) return mapRouteError('DOMAIN_REFUSED', admitted.diagnostics);
    const packet = recordResearchUnits(contract, admitted.packet, checked.map(result => ({ unitId: result.unitId, revision: state.packet.revision, inputs: researchStageInputs(state.packet, 'R4'), sources: result.response.payload.sources, facts: result.response.payload.facts, gaps: result.response.payload.gaps, answers: result.answers, provenance: null })));
    checkMapSources(input, packet.sources);
    return mapPatchRoute(recorded, { packet, prefixes: state.prefixes.concat([packet]), unitResults: checked, route: 'R5', gaps: [] });
}

function mapBundlePath(input, state, path) {
    const prefix = mapBuildDirectory(input, state) + '/';
    return typeof path === 'string' && path.startsWith(prefix) && path.endsWith('.locus-map.json')
        && !path.slice(prefix.length).includes('/') && !path.slice(prefix.length).startsWith('.');
}

function mapBuildDirectory(input, state) { return input.artifactRoot + '/build-r' + state.researchRevision + '-o' + state.outputCorrections; }
