// Launch policy shared by the preparer, checked source and post-run verifier.
function mapText(value, limit) { return typeof value === 'string' && value.trim() !== '' && (limit === undefined || value.length <= limit); }
function mapPath(value) { return mapText(value, 4096) && value.startsWith('/') && !value.split('/').some((part) => part === '..' || part === '.') && !value.includes('\u0000') && !value.endsWith('/') && !value.includes('//'); }
function mapPortablePath(value, empty = false) { return typeof value === 'string' && (empty && value === '' || value.length > 0 && value.length <= 4096 && !value.startsWith('/') && !value.includes('\\') && !value.includes('\u0000') && value.split('/').every(part => part !== '' && part !== '.' && part !== '..')); }
function mapDocumentRevision(value) { return typeof value === 'string' && value.startsWith('sha256:') && value.length === 71 && value.slice(7).split('').every(character => '0123456789abcdef'.includes(character)); }
function mapSelector(value) {
    if (!mapText(value, 256) || value.split('').some((character) => ' \t\r\n'.includes(character))) return false;
    const parts = value.split('/');
    const selection = parts.slice(1).join('/').split(':');
    return parts.length >= 2 && parts.at(0).length > 0 && selection.length === 2 && selection.at(0).length > 0
        && ['off', 'minimal', 'low', 'medium', 'high', 'xhigh'].includes(selection.at(1));
}
function mapPhysicalCallLimit(input) { return input.limits.maxResearchRounds * (input.schemaVersion >= 4 ? input.researchMode === 'single' ? 5 : input.limits.maxR4Units + 6 : input.limits.maxR4Units + 10) + 3 * input.limits.maxOutputCorrections; }
function mapSourceReadLimit(input) {
    const perChild = input.childLimits.maxToolCalls * 16384, total = mapPhysicalCallLimit(input) * perChild;
    if (!Number.isSafeInteger(perChild) || !Number.isSafeInteger(total)) return mapRouteError('SOURCE_READ_BUDGET', 'Source-read byte bounds exceed safe integers.');
    return { perChild, total };
}
function mapUtf8Bytes(text) {
    let bytes = 0;
    for (let index = 0; index < text.length; index++) {
        const point = text.charCodeAt(index), next = text.charCodeAt(index + 1);
        if (point < 128) bytes++;
        else if (point < 2048) bytes += 2;
        else if (point >= 55296 && point <= 56319 && next >= 56320 && next <= 57343) { bytes += 4; index++; }
        else bytes += 3;
    }
    return bytes;
}
function mapObject(value) { return value !== null && typeof value === 'object' && !Array.isArray(value); }
function mapUniqueTexts(value, maximum, textLimit) { return Array.isArray(value) && value.length <= maximum && value.every(item => mapText(item, textLimit)) && new Set(value).size === value.length; }
function mapReuseProvenance(value) {
    return mapClosedRecord(value, ['callId', 'sessionId', 'artifactRef']) && mapText(value.callId, 256) && mapText(value.sessionId, 256)
        && mapClosedRecord(value.artifactRef, ['runId', 'artifactId', 'name', 'sha256']) && Object.values(value.artifactRef).every(item => mapText(item, 512));
}
function mapImportedUnit(value) {
    return mapClosedRecord(value, ['unitId', 'proposal', 'originInputs', 'provenance']) && mapText(value.unitId, 16384)
        && mapObject(value.originInputs) && mapReuseProvenance(value.provenance) && mapClosedRecord(value.proposal, ['schemaVersion', 'researchRevision', 'at', 'status', 'returnTo', 'payload', 'gaps', 'units'])
        && value.proposal.schemaVersion === 1 && Number.isInteger(value.proposal.researchRevision) && value.proposal.researchRevision >= 1
        && value.proposal.at === 'R4' && value.proposal.status === 'accepted' && value.proposal.returnTo === '' && mapObject(value.proposal.payload)
        && Array.isArray(value.proposal.gaps) && value.proposal.gaps.length === 0 && Array.isArray(value.proposal.units) && value.proposal.units.length === 0;
}
function checkMapPreparedInput(input, contract) {
    const duties = ['research', 'units', 'synthesis', 'sourceReviewer', 'authorBuild', 'reader', 'assessor'];
    const promptFields = ['setup', 'start', 'scope', 'reader', 'source', 'methods', 'failure', 'finish'];
    if (!['fresh', 'verified-reuse'].includes(input.executionMode)) return mapRouteError('EXECUTION_MODE', 'Choose fresh or verified-reuse.');
    if (!mapClosedRecord(input.instructions, ['schemaVersion', 'prompt', 'roles']) || ![1, 2, 3, 4, 5].includes(input.instructions.schemaVersion)
        || !mapClosedRecord(input.instructions.prompt, promptFields) || !mapClosedRecord(input.instructions.roles, duties)
        || !Object.values(input.instructions.prompt).concat(Object.values(input.instructions.roles)).every(value => mapText(value, 8192)))
        return mapRouteError('INSTRUCTION_INPUT', 'Closed values of the current instructions of each role are required.');
    if (!Array.isArray(input.methods) || input.methods.length < 1 || input.methods.length > MAP_LIMITS.maxMethodFiles
        || input.methods.some(method => !mapClosedRecord(method, ['id', 'path', 'duties', 'text']) || typeof method.id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(method.id)
            || !mapPath(method.path) || !mapUniqueTexts(method.duties, duties.length - 1, 32) || !method.duties.length || method.duties.some(duty => duty === 'reader' || !duties.includes(duty))
            || typeof method.text !== 'string' || mapUtf8Bytes(method.text) > MAP_LIMITS.maxMethodBytes || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(method.text))
        || new Set(input.methods.map(method => method.id)).size !== input.methods.length || new Set(input.methods.map(method => method.path)).size !== input.methods.length)
        return mapRouteError('METHOD_INPUT', 'A finite unique catalog of text methods without reader access is required.');
    const reuse = input.reuse;
    if (!mapClosedRecord(reuse, ['selection', 'prefix', 'units', 'decisions']) || !mapClosedRecord(reuse.selection, ['origin', 'through', 'unitIds', 'edit'])
        || !mapClosedRecord(reuse.selection.origin, ['projectRoot', 'runId']) || !mapClosedRecord(reuse.selection.edit, ['target', 'unitIds', 'instruction'])
        // A prefix without kept R4 groups is retained history from earlier preparations.
        || !mapClosedRecord(reuse.prefix, ['through', 'stages', 'units', 'assignments', 'provenance'].concat(Object.hasOwn(reuse.prefix ?? {}, 'kept') ? ['kept'] : [])))
        return mapRouteError('REUSE_INPUT', 'Closed selection, prefix, units, and decisions are required.');
    const selection = reuse.selection, prefix = reuse.prefix, edit = selection.edit, maximum = contract.limits.maxR4Units, kept = prefix.kept ?? [];
    if (!['', 'R3', 'R4', 'R6'].includes(selection.through) || !['', 'R3', 'R4', 'R6'].includes(prefix.through)
        || !mapUniqueTexts(selection.unitIds, maximum, 16384) || !['', 'R4', 'R6'].includes(edit.target) || !mapUniqueTexts(edit.unitIds, maximum, 16384)
        || typeof edit.instruction !== 'string' || edit.instruction.length > contract.limits.maxTextCharacters
        || (edit.target === '' ? edit.instruction !== '' || edit.unitIds.length > 0 : !mapText(edit.instruction, contract.limits.maxTextCharacters))
        || edit.target === 'R6' && edit.unitIds.length > 0 || edit.target === 'R4' && edit.unitIds.length === 0
        || edit.target && Number(selection.through.slice(1)) >= Number(edit.target.slice(1))
        || selection.unitIds.some(id => edit.target === 'R4' && edit.unitIds.includes(id))) return mapRouteError('REUSE_SELECTION', 'The import selection conflicts with the assigned revision.');
    if (!Array.isArray(prefix.stages) || prefix.stages.length > 7 || prefix.stages.some(row => !mapClosedRecord(row, ['stageId', 'payload', 'originInputs', 'callId'])
        || !['R0', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6'].includes(row.stageId) || !mapObject(row.payload) || !mapObject(row.originInputs) || !mapText(row.callId, 256))
        || new Set(prefix.stages.map(row => row.stageId)).size !== prefix.stages.length
        // Each kept R4 group consumed one research round before the selected R4.
        || !Array.isArray(kept) || kept.length >= MAP_LIMITS.maxResearchRounds || kept.some(row => !mapClosedRecord(row, ['payload', 'originInputs', 'callId', 'units'])
            || !mapObject(row.payload) || !mapObject(row.originInputs) || !mapText(row.callId, 256) || !Array.isArray(row.units) || row.units.length > maximum
            || row.units.some(unit => !mapImportedUnit(unit)) || new Set(row.units.map(unit => unit.unitId)).size !== row.units.length)
        || !Array.isArray(prefix.units) || prefix.units.length > maximum || prefix.units.some(row => !mapImportedUnit(row))
        || !Array.isArray(reuse.units) || reuse.units.length > maximum || reuse.units.some(row => !mapImportedUnit(row))
        || new Set(prefix.units.map(row => row.unitId)).size !== prefix.units.length || new Set(reuse.units.map(row => row.unitId)).size !== reuse.units.length
        || !Array.isArray(prefix.provenance) || prefix.provenance.length > MAP_LIMITS.maxReuseImports || prefix.provenance.some(row => !mapReuseProvenance(row))
        || !Array.isArray(prefix.assignments) || prefix.assignments.length > maximum || prefix.assignments.some(row => !mapClosedRecord(row, ['id', 'resultPrefix', 'questionIds', 'maxFacts', 'maxGaps'])
            || !mapText(row.id, 16384) || !mapText(row.resultPrefix, 64) || !mapUniqueTexts(row.questionIds, contract.limits.maxQuestions, 16384)
            || !Number.isInteger(row.maxFacts) || row.maxFacts < 1 || row.maxFacts > contract.limits.maxFacts || !Number.isInteger(row.maxGaps) || row.maxGaps < 1 || row.maxGaps > contract.limits.maxArrayItems))
        return mapRouteError('REUSE_VALUES', 'The import must contain finite selected values and the original provenance.');
    const keptUnits = kept.reduce((count, row) => count + row.units.length, 0);
    if ((prefix.through ? 1 : 0) + kept.length + keptUnits + prefix.units.length + reuse.units.length > MAP_LIMITS.maxReuseImports
        || kept.length && !['R4', 'R6'].includes(prefix.through) || input.researchMode === 'single' && keptUnits
        || prefix.through === '' && (prefix.stages.length || prefix.units.length || prefix.assignments.length || prefix.provenance.length)
        || prefix.through !== '' && prefix.through !== selection.through || input.researchMode === 'single' && (prefix.units.length || prefix.assignments.length || reuse.units.length || selection.unitIds.length)
        || (reuse.units.length || selection.unitIds.length) && selection.through !== 'R3' || reuse.units.length && prefix.through !== 'R3'
        || reuse.units.some(row => !selection.unitIds.includes(row.unitId))) return mapRouteError('REUSE_COMPOSITION', 'The prefix and the separate units do not form a valid initial set.');
    if (!Array.isArray(reuse.decisions) || reuse.decisions.length > MAP_LIMITS.maxReuseImports || reuse.decisions.some(row => !mapClosedRecord(row, ['kind', 'id', 'status', 'reason'])
        || !['prefix', 'unit'].includes(row.kind) || !mapText(row.id, 16384) || !['reused', 'refresh'].includes(row.status) || !mapText(row.reason, 4096)))
        return mapRouteError('REUSE_DECISIONS', 'Each selection must have an explicit applicability outcome.');
    if (input.executionMode === 'fresh') {
        if (selection.origin.projectRoot !== '' || selection.origin.runId !== '' || selection.through !== '' || selection.unitIds.length || edit.target !== ''
            || prefix.through !== '' || reuse.units.length || reuse.decisions.length) return mapRouteError('FRESH_IMPORTS', 'Fresh mode does not accept an import or a revision of a previous result.');
    } else if (!mapPath(selection.origin.projectRoot) || !mapText(selection.origin.runId, 128) || !/^[A-Za-z0-9][A-Za-z0-9_-]*$/u.test(selection.origin.runId) || selection.through === '')
        return mapRouteError('REUSE_ORIGIN', 'Carry-over requires one explicitly selected previous root/run.');
}
function checkMapInput(input, contract) {
    if (!input || ![3, 4, 5].includes(input.schemaVersion)) return mapRouteError('INPUT_V3_REQUIRED', 'Prepare a supported v3/v4/v5 run for packet v2, the delivery surface, and a finite budget.');
    if (!mapClosedRecord(input, ['schemaVersion', 'contractVersion', 'methodVersion', 'request', 'scopeIn', 'scopeOut', 'language', 'audience', 'delivery', 'projectRoot', 'productRoot', 'artifactRoot', 'chromiumPath', 'sources', 'models', 'limits', 'childLimits'].concat(input.schemaVersion >= 4 ? ['researchMode', 'unitConcurrency'] : [], input.schemaVersion === 5 ? ['executionMode', 'methods', 'instructions', 'reuse'] : []))) return mapRouteError('INPUT_FIELDS', 'The input has missing or unknown fields.');
    const serialized = JSON.stringify(input);
    if (input.schemaVersion === 5 ? mapUtf8Bytes(serialized) > MAP_LIMITS.maxPreparedInputBytes : serialized.length > MAP_LIMITS.maxInputCharacters) return mapRouteError('INPUT_SIZE', input.schemaVersion === 5 ? { reason: 'The typed input exceeds 4 MiB UTF-8.', bytes: mapUtf8Bytes(serialized), maximum: MAP_LIMITS.maxPreparedInputBytes, fields: Object.keys(input).map(field => ({ field, bytes: mapUtf8Bytes(JSON.stringify(input[field])) })) } : 'Input exceeds 128000 characters.');
    if (input.contractVersion !== contract.schemaVersion || input.methodVersion !== contract.methodVersion) return mapRouteError('INPUT_CONTRACT_VERSION', 'Unknown research/method version.');
    if (!mapText(input.request) || !['language', 'audience'].every((field) => mapText(input[field], contract.limits.maxTextCharacters))) return mapRouteError('INPUT_TEXT', 'Request must be nonempty text; language and audience must be bounded text.');
    if (!['scopeIn', 'scopeOut'].every((field) => Array.isArray(input[field]) && input[field].length <= 100 && input[field].every((value) => mapText(value, 4096)))) return mapRouteError('INPUT_SCOPE', 'Scope lists must contain bounded text.');
    if (!['projectRoot', 'productRoot', 'artifactRoot', 'chromiumPath'].every((field) => mapPath(input[field]))) return mapRouteError('INPUT_PATH', 'Runtime paths must be explicit normalized absolute paths without trailing separators.');
    // Historical compact inputs recorded R4 units on researchAuthor; preparation fills the new role.
    const roleKeys = input.schemaVersion >= 4 ? MAP_COMPACT_ROLE_KEYS.filter(role => role !== 'researchUnitAuthor' || Object.hasOwn(input.models ?? {}, role)) : MAP_ROLE_KEYS;
    if (!mapClosedRecord(input.models, roleKeys) || !roleKeys.every((role) => mapSelector(input.models[role]))) return mapRouteError('MODEL_ROLES', 'Exact provider/model:effort selectors for the declared launch roles are required.');
    if (!Array.isArray(input.sources) || input.sources.length < 1 || input.sources.length > 32 || input.sources.some((source) => !mapClosedRecord(source, ['type', 'identity', 'root', 'revision', 'path', 'originRoot', 'originPath'])
        || !['repository', 'document'].includes(source.type) || !mapText(source.identity, 4096) || !mapText(source.revision, 256) || !mapPath(source.root)
        || !mapPortablePath(source.path, source.type === 'repository')
        || typeof source.originRoot !== 'string' || typeof source.originPath !== 'string'
        || (source.type === 'document' && (!mapPortablePath(source.identity) || !mapPath(source.originRoot) || !mapPortablePath(source.originPath) || !mapDocumentRevision(source.revision)))
        || (source.type === 'repository' && (source.originRoot !== '' || source.originPath !== '')))) return mapRouteError('INPUT_SOURCES', 'Provide explicit repository revisions or named document snapshots.');
    if (validateDelivery(input.delivery, 'coordinator').length) return mapRouteError('DELIVERY_REQUIRED', validateDelivery(input.delivery, 'coordinator'));
    if (input.sources.some((source, index) => input.sources.slice(0, index).some((prior) => prior.type === source.type && prior.identity === source.identity))) return mapRouteError('DUPLICATE_SOURCE_BINDING', 'Each source type/identity must have one unambiguous binding.');
    if (!mapClosedRecord(input.limits, ['maxResearchRounds', 'maxOutputCorrections', 'maxR4Units'])
        || !Number.isInteger(input.limits.maxResearchRounds) || input.limits.maxResearchRounds < 1 || input.limits.maxResearchRounds > MAP_LIMITS.maxResearchRounds
        || !Number.isInteger(input.limits.maxOutputCorrections) || input.limits.maxOutputCorrections < 0 || input.limits.maxOutputCorrections > MAP_LIMITS.maxOutputCorrections
        || !Number.isInteger(input.limits.maxR4Units) || input.limits.maxR4Units < 1 || input.limits.maxR4Units > contract.limits.maxR4Units) return mapRouteError('INPUT_LIMITS', 'Research rounds must be 1–4, output corrections 0–4, and R4 units within the research contract.');
    if (!mapClosedRecord(input.childLimits, ['timeoutMs', 'maxToolCalls', 'maxTurns'])
        || Object.values(input.childLimits).some((value) => !Number.isSafeInteger(value) || value < 1)) return mapRouteError('CHILD_LIMITS', 'Child limits must be finite positive safe integers derived from the launch budget.');
    if (input.schemaVersion >= 4 && (!['single', 'parallel'].includes(input.researchMode) || !Number.isInteger(input.unitConcurrency) || input.unitConcurrency < 1 || input.unitConcurrency > input.limits.maxR4Units || input.researchMode === 'single' && input.unitConcurrency !== 1)) return mapRouteError('RESEARCH_MODE', 'Choose single with concurrency 1 or bounded parallel units.');
    if (input.schemaVersion >= 4) mapSourceReadLimit(input);
    if (input.schemaVersion === 5) checkMapPreparedInput(input, contract);
    return input;
}
function checkMapBudget(input, budget) {
    if (!mapClosedRecord(budget, ['concurrency', 'totalAgents', 'runtimeMs', 'timeoutMs', 'toolCalls', 'turns'])
        || Object.values(budget).some((value) => !Number.isSafeInteger(value) || value < 1)) return mapRouteError('FINITE_BUDGET_REQUIRED', 'Supply all six finite positive budget axes.');
    if ((input.schemaVersion >= 4 ? input.researchMode === 'single' ? budget.concurrency !== 1 : budget.concurrency < input.unitConcurrency : budget.concurrency !== 1) || budget.totalAgents < mapPhysicalCallLimit(input)) return mapRouteError('BUDGET_CAPACITY', 'Concurrency and totalAgents must cover the selected finite Map route.');
    if (budget.timeoutMs > budget.runtimeMs) return mapRouteError('BUDGET_TIMEOUT', 'Child timeout cannot exceed the run deadline.');
    if (input.childLimits.timeoutMs !== budget.timeoutMs || input.childLimits.maxToolCalls !== budget.toolCalls || input.childLimits.maxTurns !== budget.turns) return mapRouteError('BUDGET_MISMATCH', 'Child limits must be derived from the same declared launch budget.');
    return budget;
}

// Admit model citations against the operator-selected revisions and source scope.
function checkMapSources(input, sources) {
    if (!Array.isArray(sources) || sources.some((source) => !input.sources.some((binding) =>
        binding.type === source.type && (source.type === 'repository'
            ? binding.identity === source.repository && binding.revision === source.revision
                && (binding.path === '' || source.path === binding.path || source.path.startsWith(binding.path + '/'))
            : binding.identity === source.path && binding.revision === source.revision)))) return mapRouteError('SOURCE_SCOPE_MISMATCH', 'Every citation must use a declared source, exact repository revision and allowed path.');
    return sources;
}

function mapSourceScope(input) { return input.sources.map(source => ({ type: source.type, identity: source.identity, revision: source.revision, path: source.type === 'repository' ? source.path : '' })); }
