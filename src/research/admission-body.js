// Pure owner of the full v2 packet; Node/Pi wrappers add only exports.
const RESEARCH_METHOD = 'question-map-authoring-v2';
const RESEARCH_PACKET_FIELDS = ['schemaVersion', 'contractVersion', 'revision', 'request', 'readerTasks', 'project', 'sources', 'components', 'questions', 'depth', 'facts', 'relations', 'claims', 'answerKey', 'projection', 'gaps', 'review', 'evidence', 'unitResults', 'attempts', 'completedStages'];
const STAGE_RESULT_FIELDS = ['schemaVersion', 'contractVersion', 'stageId', 'attempt', 'inputs', 'status', 'payload', 'gaps'];
const STATUSES = ['accepted', 'revise', 'blocked'];
const DEPTH_DECISIONS = ['expand', 'keep', 'external', 'exclude'];
const CLAIM_STATUSES = ['current', 'proposed', 'unknown'];
const SEQUENCE_MESSAGE_KINDS = ['call', 'return', 'async'];
// The profile dictionary is materialized by the generator from contract/presentationProfile.js.
const C4_TYPES_BY_KIND = {
    actor: ['Person'], 'external-system': ['Software System'], system: ['Software System'], application: ['Container'],
    database: ['Data Store'], artifact: ['Artifact', 'Data Store'], outcome: ['Artifact'], module: ['Component'],
    component: ['Component'], library: ['Component'], validator: ['Component'], workflow: ['Component'], process: ['Component'],
    action: ['Component'], activity: ['Component'], service: ['Component', 'Container'], worker: ['Component', 'Container'],
};

// JSON key order does not affect applicability. Array element order carries meaning.
// Closed packet shapes fit within 12 levels; unrolling is required by dataflow-v1 (no recursion).
function sameData0(left, right) { return left === right; }
function sameData1(left, right) {
    if (left === right) return true;
    if (Array.isArray(left) && Array.isArray(right)) return left.length === right.length && Object.keys(left).length === left.length && Object.keys(right).length === right.length && left.every((value, index) => sameData0(value, right[index]));
    if (record(left) && record(right)) return Object.keys(left).length === Object.keys(right).length && Object.keys(left).every(key => Object.hasOwn(right, key) && sameData0(left[key], right[key]));
    return false;
}
function sameData2(left, right) {
    if (left === right) return true;
    if (Array.isArray(left) && Array.isArray(right)) return left.length === right.length && Object.keys(left).length === left.length && Object.keys(right).length === right.length && left.every((value, index) => sameData1(value, right[index]));
    if (record(left) && record(right)) return Object.keys(left).length === Object.keys(right).length && Object.keys(left).every(key => Object.hasOwn(right, key) && sameData1(left[key], right[key]));
    return false;
}
function sameData3(left, right) {
    if (left === right) return true;
    if (Array.isArray(left) && Array.isArray(right)) return left.length === right.length && Object.keys(left).length === left.length && Object.keys(right).length === right.length && left.every((value, index) => sameData2(value, right[index]));
    if (record(left) && record(right)) return Object.keys(left).length === Object.keys(right).length && Object.keys(left).every(key => Object.hasOwn(right, key) && sameData2(left[key], right[key]));
    return false;
}
function sameData4(left, right) {
    if (left === right) return true;
    if (Array.isArray(left) && Array.isArray(right)) return left.length === right.length && Object.keys(left).length === left.length && Object.keys(right).length === right.length && left.every((value, index) => sameData3(value, right[index]));
    if (record(left) && record(right)) return Object.keys(left).length === Object.keys(right).length && Object.keys(left).every(key => Object.hasOwn(right, key) && sameData3(left[key], right[key]));
    return false;
}
function sameData5(left, right) {
    if (left === right) return true;
    if (Array.isArray(left) && Array.isArray(right)) return left.length === right.length && Object.keys(left).length === left.length && Object.keys(right).length === right.length && left.every((value, index) => sameData4(value, right[index]));
    if (record(left) && record(right)) return Object.keys(left).length === Object.keys(right).length && Object.keys(left).every(key => Object.hasOwn(right, key) && sameData4(left[key], right[key]));
    return false;
}
function sameData6(left, right) {
    if (left === right) return true;
    if (Array.isArray(left) && Array.isArray(right)) return left.length === right.length && Object.keys(left).length === left.length && Object.keys(right).length === right.length && left.every((value, index) => sameData5(value, right[index]));
    if (record(left) && record(right)) return Object.keys(left).length === Object.keys(right).length && Object.keys(left).every(key => Object.hasOwn(right, key) && sameData5(left[key], right[key]));
    return false;
}
function sameData7(left, right) {
    if (left === right) return true;
    if (Array.isArray(left) && Array.isArray(right)) return left.length === right.length && Object.keys(left).length === left.length && Object.keys(right).length === right.length && left.every((value, index) => sameData6(value, right[index]));
    if (record(left) && record(right)) return Object.keys(left).length === Object.keys(right).length && Object.keys(left).every(key => Object.hasOwn(right, key) && sameData6(left[key], right[key]));
    return false;
}
function sameData8(left, right) {
    if (left === right) return true;
    if (Array.isArray(left) && Array.isArray(right)) return left.length === right.length && Object.keys(left).length === left.length && Object.keys(right).length === right.length && left.every((value, index) => sameData7(value, right[index]));
    if (record(left) && record(right)) return Object.keys(left).length === Object.keys(right).length && Object.keys(left).every(key => Object.hasOwn(right, key) && sameData7(left[key], right[key]));
    return false;
}
function sameData9(left, right) {
    if (left === right) return true;
    if (Array.isArray(left) && Array.isArray(right)) return left.length === right.length && Object.keys(left).length === left.length && Object.keys(right).length === right.length && left.every((value, index) => sameData8(value, right[index]));
    if (record(left) && record(right)) return Object.keys(left).length === Object.keys(right).length && Object.keys(left).every(key => Object.hasOwn(right, key) && sameData8(left[key], right[key]));
    return false;
}
function sameData10(left, right) {
    if (left === right) return true;
    if (Array.isArray(left) && Array.isArray(right)) return left.length === right.length && Object.keys(left).length === left.length && Object.keys(right).length === right.length && left.every((value, index) => sameData9(value, right[index]));
    if (record(left) && record(right)) return Object.keys(left).length === Object.keys(right).length && Object.keys(left).every(key => Object.hasOwn(right, key) && sameData9(left[key], right[key]));
    return false;
}
function sameData11(left, right) {
    if (left === right) return true;
    if (Array.isArray(left) && Array.isArray(right)) return left.length === right.length && Object.keys(left).length === left.length && Object.keys(right).length === right.length && left.every((value, index) => sameData10(value, right[index]));
    if (record(left) && record(right)) return Object.keys(left).length === Object.keys(right).length && Object.keys(left).every(key => Object.hasOwn(right, key) && sameData10(left[key], right[key]));
    return false;
}
function sameValues(left, right) {
    if (left === right) return true;
    if (Array.isArray(left) && Array.isArray(right)) return left.length === right.length && Object.keys(left).length === left.length && Object.keys(right).length === right.length && left.every((value, index) => sameData11(value, right[index]));
    if (record(left) && record(right)) return Object.keys(left).length === Object.keys(right).length && Object.keys(left).every(key => Object.hasOwn(right, key) && sameData11(left[key], right[key]));
    return false;
}

function record(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function copyData(value) {
    if (value === undefined)
        return undefined;
    return JSON.parse(JSON.stringify(value));
}

function unique(values) {
    return Array.isArray(values) && values.every((value, index) => typeof value === 'string' && value.trim() !== '' && values.indexOf(value) === index);
}

function exactFields(value, fields) {
    return record(value) && Object.keys(value).every((key) => fields.includes(key)) && fields.every((key) => Object.hasOwn(value, key));
}

function contractStage(contract, stageId) {
    return contract.stages.find((stage) => stage.id === stageId);
}

function diagnostic(code, path, message, owner) {
    return { code, path, message, owner };
}

function checkText(value, path, contract, owner, optional = false) {
    if (optional && value === undefined)
        return [];
    const invalidTextCheck = typeof value !== 'string' || value.trim() === '' || value.length > contract.limits.maxTextCharacters ? [diagnostic('INVALID_TEXT', path, `Expected nonempty text within ${contract.limits.maxTextCharacters} characters.`, owner)] : [];
    return invalidTextCheck;
}

function checkQuestion(value, path, owner) {
    return typeof value !== 'string' || value.trim() === ''
        ? [diagnostic('INVALID_TEXT', path, 'Expected nonempty question text.', owner)] : [];
}

function checkIds(values, path, contract, owner, maximum = contract.limits.maxArrayItems) {
    const invalidIdsCheck = !unique(values) || values.length > maximum ? [diagnostic('INVALID_IDS', path, `Expected unique nonempty IDs with at most ${maximum} entries.`, owner)] : [];
    return invalidIdsCheck;
}

function checkArray(value, path, contract, owner, maximum = contract.limits.maxArrayItems) { return !Array.isArray(value) || value.length > maximum ? [diagnostic('INVALID_ARRAY', path, `Expected an array with at most ${maximum} entries.`, owner)] : []; }

function checkRows(value, path, contract, owner, maximum = contract.limits.maxArrayItems) { return checkArray(value, path, contract, owner, maximum).concat(arrayWithinLimit(value, maximum).flatMap((row, index) => record(row) ? [] : [diagnostic('INVALID_ROW', `${path}/${index}`, 'Expected an object row.', owner)])); }

function checkFields(value, path, required, optional, owner) {
    if (!record(value))
        return [];
    const allowed = required.concat(optional);
    const fieldChecks = [required.some((field) => !Object.hasOwn(value, field)) || Object.keys(value).some((field) => !allowed.includes(field))].flatMap((matches) => {
        if (matches) {
            const invalidRowFieldsCheck = [diagnostic('INVALID_ROW_FIELDS', path, `Expected fields ${required.join(', ')}${optional.length ? ` with optional ${optional.join(', ')}` : ''}.`, owner)];
            return invalidRowFieldsCheck;
        }
        return [];
    });
    return fieldChecks;
}

function checkStableId(value, path, owner) {
    const invalidStableIdCheck = typeof value !== 'string' || value.length > 128 || !stableIdCharacters(value) ? [diagnostic('INVALID_STABLE_ID', path, 'Expected 1-128 letters, digits, dots, underscores, colons, or hyphens.', owner)] : [];
    return invalidStableIdCheck;
}

function validateVisualContractObject(vc, path, contract, owner) {
    if (!record(vc)) return [diagnostic('INVALID_ROW', path, 'visualContract must be a closed object.', owner)];
    const fieldChecks = checkFields(vc, path, [], C4_VISUAL_CONTRACT_FIELDS, owner);
    const notationChecks = Object.hasOwn(vc, 'notation') ? checkText(vc.notation, `${path}/notation`, contract, owner) : [];
    const refChecks = !Object.hasOwn(vc, 'referenceProfile') ? []
        : checkText(vc.referenceProfile, `${path}/referenceProfile`, contract, owner).concat(
            RETIRED_RESEARCH_PROFILES.includes(vc.referenceProfile)
                ? [diagnostic('PROFILE_RETIRED', `${path}/referenceProfile`, `${vc.referenceProfile} is retired for new research and authoring.`, owner)]
                : typeof vc.referenceProfile === 'string' && vc.referenceProfile.trim() && !PRESENTATION_PROFILES.includes(vc.referenceProfile)
                    ? [ALL_PRESENTATION_PROFILES.includes(vc.referenceProfile)
                        ? diagnostic('ROUTE_PROFILE_CONFLICT', `${path}/referenceProfile`, `Profile "${vc.referenceProfile}" is unavailable on the research route; use --source instead.`, owner)
                        : diagnostic('PRESENTATION_PROFILE', `${path}/referenceProfile`, `Unknown presentation profile "${vc.referenceProfile}". Admitted research profiles: ${PRESENTATION_PROFILES.join(', ')}.`, owner)]
                    : [],
        );
    const roleShapeChecks = !Object.hasOwn(vc, 'roleShapes') ? []
        : checkArray(vc.roleShapes, `${path}/roleShapes`, contract, owner, 16)
            .concat(arrayWithinLimit(vc.roleShapes, 16).flatMap((item, index) => checkText(item, `${path}/roleShapes/${index}`, contract, owner)));
    const fieldOrderChecks = !Object.hasOwn(vc, 'cardFieldOrder') ? []
        : checkArray(vc.cardFieldOrder, `${path}/cardFieldOrder`, contract, owner, 8)
            .concat(arrayWithinLimit(vc.cardFieldOrder, 8).flatMap((item, index) => checkText(item, `${path}/cardFieldOrder/${index}`, contract, owner)));
    const vcCornerChecks = Object.hasOwn(vc, 'boundaryCorners') && !['square', 'rounded'].includes(vc.boundaryCorners)
        ? [diagnostic('INVALID_VALUE', `${path}/boundaryCorners`, 'Expected square or rounded boundaryCorners.', owner)] : [];
    const vcRoutingChecks = Object.hasOwn(vc, 'connectorRouting') && !['orthogonal', 'rounded', 'straight', 'curved'].includes(vc.connectorRouting)
        ? [diagnostic('INVALID_VALUE', `${path}/connectorRouting`, 'Expected orthogonal, rounded, straight, or curved connectorRouting.', owner)] : [];
    const structural = fieldChecks.concat(notationChecks, refChecks, roleShapeChecks, fieldOrderChecks, vcCornerChecks, vcRoutingChecks);
    if (structural.length) return structural;
    return isVisualContractSatisfiableOnResearch(vc, PRESENTATION_PROFILES)
        ? []
        : [diagnostic('VISUAL_CONTRACT_MISMATCH', path, 'No admitted research profile can satisfy the declared visualContract without silent substitution; use --source / Locus Draw visual selection or align the contract.', owner)];
}

function checkComponentPresentation(component, path, owner) {
    const technical = component.technical;
    if (!record(technical) || !['explained-v4', DIAGRAM_CARD_PRESENTATION, SCENARIO_PRESENTATION].includes(technical.presentation))
        return [diagnostic('INVALID_COMPONENT_PRESENTATION', `${path}/technical`, 'A supported explained-v4, diagram-card-v1, or scenario-candidate-v1 marker is required.', owner)];
    const scenario = technical.presentation === SCENARIO_PRESENTATION;
    const diagramCard = technical.presentation === DIAGRAM_CARD_PRESENTATION;
    const unsupported = Object.hasOwn(technical, 'executionRole') ? [diagnostic('UNSUPPORTED_EXECUTION_ROLE', `${path}/technical/executionRole`, 'Preserve the source material; express the essential meaning through the supported kind/body/condition or state a capability gap.', owner)] : [];
    const metadata = [['type', 80, !scenario && component.kind !== 'decision'], ['technology', 120, false], ['responsibility', 240, true]].flatMap(([field, maximum, required]) => {
        const value = technical[field];
        if (!required && value === undefined)
            return [];
        return typeof value !== 'string' || !value.trim() || value.length > maximum ? [diagnostic('PRESENTATION_METADATA', `${path}/technical/${field}`, `Expected ${required ? 'required' : 'optional'} nonempty ${field} text of at most ${maximum} characters.`, owner)] : [];
    });
    const tagCheck = diagramCard && Object.hasOwn(technical, 'tag') && (typeof technical.tag !== 'string' || !technical.tag.trim() || technical.tag.length > 48)
        ? [diagnostic('PRESENTATION_METADATA', `${path}/technical/tag`, 'Diagram card tag must contain 1-48 characters.', owner)] : [];
    const sizeCheck = diagramCard && Object.hasOwn(technical, 'size')
        ? [diagnostic('PRESENTATION_METADATA', `${path}/technical/size`, 'Diagram card size belongs to layout.presentation.nodeSizes.', owner)] : [];
    const techLeakCheck = diagramCard && hasTechnologyPathLeak(technical.technology)
        ? [diagnostic('C4_TECHNOLOGY_PATH_LEAK', `${path}/technical/technology`, 'Keep module/file paths out of the C4 technology line; cite file paths in sources instead.', owner)] : [];
    const language = technical.language !== undefined && !['en', 'ru'].includes(technical.language) ? [diagnostic('PRESENTATION_LANGUAGE', `${path}/technical/language`, 'Presentation language must be en or ru.', owner)] : [];
    if (scenario) return metadata.concat(language, unsupported,
        !SCENARIO_ROLES.includes(component.kind) ? [diagnostic('SCENARIO_ROLE', `${path}/kind`, 'Choose an existing role: action, artifact, store, service, decision, or outcome.', owner)] : [],
        ['type', 'external'].filter(field => Object.hasOwn(technical, field)).map(field => diagnostic('SCENARIO_C4_CONFLICT', `${path}/technical/${field}`, 'C4 type/external are not scenario roles.', owner)));
    if (component.kind === 'decision')
        return metadata.concat(tagCheck, sizeCheck, techLeakCheck, language, unsupported, Object.hasOwn(technical, 'type') ? [diagnostic('PRESENTATION_ROLE_CONFLICT', `${path}/technical/type`, 'Decision nodes cannot declare a C4 type.', owner)] : []);
    const externalConflict = diagramCard
        ? (Object.hasOwn(technical, 'external') && typeof technical.external !== 'boolean')
            || (component.kind === 'external-system' && technical.external !== true)
            || (technical.external === true && !['Person', 'Software System', 'Data Store', 'Artifact'].includes(technical.type))
        : (component.kind === 'external-system' && technical.external !== true)
            || (component.kind !== 'external-system' && technical.type === 'Software System' && technical.external === true);
    const role = !C4_TYPES_BY_KIND[component.kind]?.includes(technical.type)
        || externalConflict
        || ((component.kind === 'service' || component.kind === 'worker') && technical.type === 'Container' && (typeof technical.deployment !== 'string' || !technical.deployment.trim()))
        ? [diagnostic('PRESENTATION_ROLE_CONFLICT', `${path}/technical/type`, 'The declared C4 type conflicts with the explicit component kind or required deployment evidence.', owner)] : [];
    return metadata.concat(tagCheck, sizeCheck, techLeakCheck, language, unsupported, role);
}

function checkEvidenceIds(values, path, contract, owner, required) {
    const idsCheck = checkIds(values, path, contract, owner, contract.limits.maxSources);
    const evidenceRequiredCheck = required && (!Array.isArray(values) || values.length === 0) ? [diagnostic('EVIDENCE_REQUIRED', path, 'Current facts and claims, and all reader answers, need at least one accepted source ID.', owner)] : [];
    return idsCheck.concat(evidenceRequiredCheck);
}

function validateGaps(value, path, contract, owner) {
    const arrayCheck = checkArray(value, path, contract, owner);
    const rows = arrayWithinLimit(value, contract.limits.maxArrayItems);
    const idsCheck = checkIds(idsOf(rows), `${path}/ids`, contract, owner);
    const rowsChecks = rows.flatMap((gap) => {
        const gapPath = `${path}/${gap?.id ?? '?'}`;
        if (!record(gap) || !Object.hasOwn(gap, 'id') || !Object.hasOwn(gap, 'owner') || Object.keys(gap).some((field) => !['id', 'owner', 'reason'].includes(field)))
            return [diagnostic('INVALID_GAP', gapPath, 'A gap has id and owner, with optional reason, and no other fields.', owner)];
        const textCheck = checkText(gap.id, `${gapPath}/id`, contract, owner);
        const textCheck2 = checkText(gap.owner, `${gapPath}/owner`, contract, owner);
        const textCheck3 = checkText(gap.reason, `${gapPath}/reason`, contract, owner, true);
        return textCheck.concat(textCheck2, textCheck3);
    });
    return arrayCheck.concat(idsCheck, rowsChecks);
}

function idsOf(rows) {
    return Array.isArray(rows) ? rows.map((row) => row?.id) : [];
}

function sameIdSet(left, right) {
    return unique(left) && unique(right) && left.length === right.length && left.every((value) => right.includes(value));
}

function stageIds(contract) {
    return contract.stages.map((stage) => stage.id);
}

function validateResearchContract(contract) {
    const owner = 'contract-owner';
    if (!record(contract) || contract.schemaVersion !== 2 || contract.packetSchemaVersion !== 2 || contract.stageResultSchemaVersion !== 2 || contract.methodVersion !== RESEARCH_METHOD) {
        return { valid: false, diagnostics: [diagnostic('UNSUPPORTED_CONTRACT_VERSION', '/', 'A v2 contract, packet, and stage result with the question-map-authoring-v2 method are required.', owner)] };
    }
    const required = ['maxSerializedCharacters', 'maxTextCharacters', 'maxArrayItems', 'maxSources', 'maxComponents', 'maxQuestions', 'maxFacts', 'maxRelations', 'maxViews', 'maxViewNodes', 'minViews', 'minReaderTasks', 'maxReaderTasks', 'maxStageAttempts', 'maxR4Units', 'maxResearchRounds'];
    const limits = !record(contract.limits) ? [diagnostic('INVALID_LIMITS', '/limits', 'The contract must own one limits record.', owner)] : required.flatMap((key) => !Number.isInteger(contract.limits[key]) || contract.limits[key] < 1 ? [diagnostic('INVALID_LIMIT', `/limits/${key}`, 'Expected a positive integer limit.', owner)] : []);
    const expected = ['R0', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7'];
    const order = !Array.isArray(contract.stages) || !sameValues(contract.stages.map((stage) => stage?.id), expected) ? [diagnostic('INVALID_STAGE_ORDER', '/stages', 'The contract must declare R0 through R7 exactly once and in order.', owner)] : [];
    // Index data is made dense without cloning stage values: for-of previously visited sparse slots.
    const stageValues = Array.isArray(contract.stages) ? contract.stages : [];
    const positions = JSON.parse(JSON.stringify(stageValues.map(() => 0)));
    const stages = positions.flatMap((position, index) => {
        const stage = stageValues[index];
        if (!record(stage))
            return [diagnostic('INVALID_STAGE', '/stages', 'Every stage declaration must be an object.', owner)];
        return ['id', 'title', 'owner', 'input', 'output', 'instruction', 'transition'].flatMap((field) => checkText(stage[field], `/stages/${stage.id}/${field}`, contract, owner));
    });
    const families = !sameValues(contract.supportedAuthoringFamilies, ['semantic', 'decision', 'component', 'sequence']) ? [diagnostic('INVALID_AUTHORING_FAMILIES', '/supportedAuthoringFamilies', 'Authoring supports semantic, decision, component and sequence exactly.', owner)] : [];
    const kinds = !sameValues(contract.supportedRelationKinds, ['data', 'call', 'dependency', 'flow', 'sequence', 'contains', 'decision']) ? [diagnostic('INVALID_RELATION_KINDS', '/supportedRelationKinds', 'Research must use exactly the relation kinds admitted by canonical model version 1.', owner)] : [];
    const diagnostics = limits.concat(order, stages, families, kinds);
    return { valid: diagnostics.length === 0, diagnostics };
}

function validateReaderTasks(tasks, path, contract, owner, requireBindings) {
    const rowsCheck = checkRows(tasks, path, contract, owner, contract.limits.maxReaderTasks);
    const rows = arrayWithinLimit(tasks, contract.limits.maxReaderTasks).filter(record);
    const readerTaskCountCheck = rows.length < contract.limits.minReaderTasks || rows.length > contract.limits.maxReaderTasks ? [diagnostic('READER_TASK_COUNT', path, `Expected ${contract.limits.minReaderTasks}-${contract.limits.maxReaderTasks} reader tasks.`, owner)] : [];
    const idsCheck = checkIds(idsOf(rows), `${path}/ids`, contract, owner, contract.limits.maxReaderTasks);
    const rowsChecks = rows.flatMap((task) => {
        const fieldsCheck = checkFields(task, `${path}/${task.id ?? '?'}`, ['id', 'kind', 'question'], requireBindings && task.kind === 'trace' ? ['views', 'edges'] : [], owner);
        const textCheck = checkText(task?.id, `${path}/${task?.id}/id`, contract, owner);
        const textCheck2 = checkQuestion(task?.question, `${path}/${task?.id}/question`, owner);
        const invalidTaskKindCheck = !['trace', 'distinction'].includes(task?.kind) ? [diagnostic('INVALID_TASK_KIND', `${path}/${task?.id}/kind`, 'Reader task kind must be trace or distinction.', owner)] : [];
        const fieldChecks = [requireBindings && task?.kind === 'trace'].flatMap((matches) => {
            if (matches) {
                const idsCheck2 = checkIds(task.views, `${path}/${task.id}/views`, contract, owner, contract.limits.maxViews);
                const idsCheck3 = checkIds(task.edges, `${path}/${task.id}/edges`, contract, owner, contract.limits.maxRelations);
                const traceBindingsRequiredCheck = !task.views?.length || !task.edges?.length ? [diagnostic('TRACE_BINDINGS_REQUIRED', `${path}/${task.id}`, 'A trace task needs at least one view and one directed edge.', owner)] : [];
                return idsCheck2.concat(idsCheck3, traceBindingsRequiredCheck);
            }
            return [];
        });
        return fieldsCheck.concat(textCheck, textCheck2, invalidTaskKindCheck, fieldChecks);
    });
    return rowsCheck.concat(readerTaskCountCheck, idsCheck, rowsChecks);
}

function validateSources(rows, contract, owner) {
    const idsCheck = checkIds(idsOf(rows), '/payload/sources/ids', contract, owner, contract.limits.maxSources);
    const rowsChecks = rows.flatMap((source) => {
        const fieldsCheck = checkFields(source, `/payload/sources/${source?.id ?? '?'}`, source.type === 'repository'
            ? ['id', 'type', 'repository', 'revision', 'path', 'lines'] : ['id', 'type', 'revision', 'path', 'lines'], [], owner);
        const invalidSourceTypeCheck = !['repository', 'document'].includes(source?.type) ? [diagnostic('INVALID_SOURCE_TYPE', `/payload/sources/${source?.id}/type`, 'Source type must be repository or document.', owner)] : [];
        const textCheck = checkText(source?.path, `/payload/sources/${source?.id}/path`, contract, owner);
        const fieldChecks = [source?.type === 'repository'].flatMap((matches) => {
            if (matches) {
                const textCheck2 = checkText(source.repository, `/payload/sources/${source.id}/repository`, contract, owner);
                const textCheck3 = checkText(source.revision, `/payload/sources/${source.id}/revision`, contract, owner);
                return textCheck2.concat(textCheck3);
            }
            return [];
        });
        const revisionCheck = checkText(source.revision, `/payload/sources/${source.id}/revision`, contract, owner);
        const invalidSourceLinesCheck = !exactFields(source?.lines, ['start', 'end']) || !Number.isSafeInteger(source.lines.start) || !Number.isSafeInteger(source.lines.end) || source.lines.start < 1 || source.lines.end < source.lines.start ? [diagnostic('INVALID_SOURCE_LINES', `/payload/sources/${source?.id}/lines`, 'Source lines must be a one-based inclusive range.', owner)] : [];
        return fieldsCheck.concat(invalidSourceTypeCheck, textCheck, fieldChecks, revisionCheck, invalidSourceLinesCheck);
    });
    return idsCheck.concat(rowsChecks);
}

function validateR0Payload(contract, packet, payload, owner) {
    const invalidPayloadFieldsCheck = !exactFields(payload, ['request', 'readerTasks']) ? [diagnostic('INVALID_PAYLOAD_FIELDS', '/payload', 'R0 returns request and readerTasks exactly.', owner)] : [];
    const request = payload.request;
    const requestFieldsOk = record(request) && checkFields(request, '/payload/request', ['verbatim', 'audience', 'decision', 'scopeIn', 'scopeOut', 'language', 'sourceAccess', 'delivery', 'sourceScope'], ['visualContract'], owner).length === 0;
    const fieldChecks = [!requestFieldsOk].flatMap((matches) => {
        if (matches) {
            const invalidRequestCheck = [diagnostic('INVALID_REQUEST', '/payload/request', 'R0 request fields are closed and required.', owner)];
            return invalidRequestCheck;
        }
        const fieldChecks2 = ['verbatim', 'audience', 'decision', 'language'].flatMap((field) => {
            const textCheck = field === 'verbatim' ? checkQuestion(request[field], `/payload/request/${field}`, owner)
                : checkText(request[field], `/payload/request/${field}`, contract, owner);
            return textCheck;
        });
        const fieldChecks3 = ['scopeIn', 'scopeOut', 'sourceAccess'].flatMap((field) => {
            const arrayCheck = checkArray(request[field], `/payload/request/${field}`, contract, owner);
            const values = arrayWithinLimit(request[field], contract.limits.maxArrayItems);
            const valuesChecks = values.flatMap((value, index) => {
                const textCheck2 = checkText(value, `/payload/request/${field}/${index}`, contract, owner);
                return textCheck2;
            });
            return arrayCheck.concat(valuesChecks);
        });
        return fieldChecks2.concat(fieldChecks3);
    });
    const requestVisualChecks = record(request) && Object.hasOwn(request, 'visualContract')
        ? validateVisualContractObject(request.visualContract, '/payload/request/visualContract', contract, owner)
        : [];
    const readerTasksCheck = validateReaderTasks(payload.readerTasks, '/payload/readerTasks', contract, owner, false);
    return invalidPayloadFieldsCheck.concat(fieldChecks, requestVisualChecks, readerTasksCheck, validateDelivery(request?.delivery, owner), validateSourceScope(request?.sourceScope, contract, owner));
}

function validateR1Payload(contract, packet, payload, owner) {
    const invalidPayloadFieldsCheck = !exactFields(payload, ['project', 'sources']) ? [diagnostic('INVALID_PAYLOAD_FIELDS', '/payload', 'R1 returns project and sources exactly.', owner)] : [];
    const fieldChecks = [!record(payload.project) || !exactFields(payload.project, ['purpose', 'repositoryType', 'entrypoints', 'tests', 'configuration', 'exclusions'])].flatMap((matches) => {
        if (matches) {
            const invalidProjectCheck = [diagnostic('INVALID_PROJECT', '/payload/project', 'R1 project passport fields are closed and required.', owner)];
            return invalidProjectCheck;
        }
        const textCheck = checkText(payload.project.purpose, '/payload/project/purpose', contract, owner);
        const textCheck2 = checkText(payload.project.repositoryType, '/payload/project/repositoryType', contract, owner);
        const fieldChecks2 = ['entrypoints', 'tests', 'configuration', 'exclusions'].flatMap((field) => {
            const arrayCheck = checkArray(payload.project[field], `/payload/project/${field}`, contract, owner);
            return arrayCheck.concat(arrayWithinLimit(payload.project[field], contract.limits.maxArrayItems).flatMap(value => checkText(value, `/payload/project/${field}`, contract, owner)));
        });
        const entrypointRequiredCheck = !payload.project.entrypoints?.length ? [diagnostic('ENTRYPOINT_REQUIRED', '/payload/project/entrypoints', 'Name at least one verified entry point.', owner)] : [];
        return textCheck.concat(textCheck2, fieldChecks2, entrypointRequiredCheck);
    });
    const rowsCheck = checkRows(payload.sources, '/payload/sources', contract, owner, contract.limits.maxSources);
    const sources = arrayWithinLimit(payload.sources, contract.limits.maxSources).filter(record);
    const sourcesCheck = validateSources(sources, contract, owner);
    return invalidPayloadFieldsCheck.concat(fieldChecks, rowsCheck, sourcesCheck);
}

function validateProjectedComponentsPayload(contract, packet, payload, owner, rawComponents) {
    const invalidPayloadFieldsCheck = !exactFields(payload, ['components']) ? [diagnostic('INVALID_PAYLOAD_FIELDS', '/payload', 'R2 returns components exactly.', owner)] : [];
    const rowsCheck = checkRows(payload.components, '/payload/components', contract, owner, contract.limits.maxComponents);
    const boundedRows = arrayWithinLimit(payload.components, contract.limits.maxComponents);
    const components = boundedRows.filter(record);
    const idsCheck = checkIds(idsOf(components), '/payload/components/ids', contract, owner, contract.limits.maxComponents);
    const sourceIds = idsOf(packet.sources);
    const componentsChecks = boundedRows.flatMap((component, index) => {
        if (!record(component)) return [];
        const rawComponent = Array.isArray(rawComponents) && record(rawComponents[index]) ? rawComponents[index] : component;
        const fieldsCheck = checkFields(component, `/payload/components/${component.id ?? '?'}`, ['id', 'label', 'body', 'kind', 'status', 'sourceIds', 'technical'], ['notation', 'coverage', 'adrs'], owner);
        const invalidComponentLabelCheck = typeof component.label !== 'string' || !component.label.trim() || component.label.length > 256 ? [diagnostic('INVALID_COMPONENT_LABEL', `/payload/components/${component.id}/label`, 'Component label must be nonempty text of at most 256 characters.', owner)] : [];
        const fieldChecks = ['body', 'status'].flatMap((field) => {
            const textCheck = checkText(component?.[field], `/payload/components/${component?.id}/${field}`, contract, owner);
            return textCheck;
        });
        const stableIdCheck = checkStableId(component.kind, `/payload/components/${component.id}/kind`, owner);
        const evidenceIdsCheck = checkEvidenceIds(component?.sourceIds, `/payload/components/${component?.id}/sourceIds`, contract, owner, component?.status === 'current');
        const unknownSourceCheck = !knownValues(component?.sourceIds, sourceIds) ? [diagnostic('UNKNOWN_SOURCE', `/payload/components/${component?.id}/sourceIds`, 'Component evidence must name accepted source IDs.', owner)] : [];
        const invalidClaimStatusCheck = !CLAIM_STATUSES.includes(component?.status) ? [diagnostic('INVALID_CLAIM_STATUS', `/payload/components/${component?.id}/status`, 'Component status must be current, proposed, or unknown.', owner)] : [];
        const fieldChecks2 = [!record(component?.technical)].flatMap((matches) => {
            if (matches) {
                const technicalRequiredCheck = [diagnostic('TECHNICAL_REQUIRED', `/payload/components/${component?.id}/technical`, 'Component needs the current Map technical presentation fields.', owner)];
                return technicalRequiredCheck;
            }
            const componentPresentationCheck = checkComponentPresentation(component, `/payload/components/${component.id}`, owner);
            return componentPresentationCheck;
        });
        const notationCheck = Object.hasOwn(component, 'notation') ? notationDiagnostics(component, 'node').map(error => diagnostic(error.code, `/payload/components/${component.id}${error.path}`, error.message, owner)) : [];
        const coverageHolder = Object.hasOwn(rawComponent, 'coverage') ? rawComponent : component;
        const adrsHolder = Object.hasOwn(rawComponent, 'adrs') ? rawComponent : component;
        const coverageCheck = Object.hasOwn(coverageHolder, 'coverage') ? validateNodeCoverage(coverageHolder.coverage, `/payload/components/${component.id}/coverage`).map(error => diagnostic(error.code, error.path, error.message, owner)) : [];
        const adrsCheck = Object.hasOwn(adrsHolder, 'adrs') ? validateNodeAdrs(adrsHolder.adrs, `/payload/components/${component.id}/adrs`, { allowCompiledFileBinding: false }).map(error => diagnostic(error.code, error.path, error.message, owner)) : [];
        return fieldsCheck.concat(notationCheck, coverageCheck, adrsCheck, invalidComponentLabelCheck, fieldChecks, stableIdCheck, evidenceIdsCheck, unknownSourceCheck, invalidClaimStatusCheck, fieldChecks2);
    });
    return invalidPayloadFieldsCheck.concat(rowsCheck, idsCheck, componentsChecks);
}

function validateR3Payload(contract, packet, payload, owner) {
    const invalidPayloadFieldsCheck = !exactFields(payload, ['questions', 'depth']) ? [diagnostic('INVALID_PAYLOAD_FIELDS', '/payload', 'R3 returns questions and depth exactly.', owner)] : [];
    const rowsCheck = checkRows(payload.questions, '/payload/questions', contract, owner, contract.limits.maxQuestions);
    const questions = arrayWithinLimit(payload.questions, contract.limits.maxQuestions).filter(record);
    const idsCheck = checkIds(idsOf(questions), '/payload/questions/ids', contract, owner, contract.limits.maxQuestions);
    const componentIds = idsOf(packet.components);
    const questionsChecks = questions.flatMap((question) => {
        const fieldsCheck = checkFields(question, `/payload/questions/${question.id ?? '?'}`, ['id', 'question', 'why', 'stopWhen', 'componentIds'], [], owner);
        const fieldChecks = ['question', 'why', 'stopWhen'].flatMap((field) => {
            const textCheck = field === 'question' ? checkQuestion(question?.[field], `/payload/questions/${question?.id}/${field}`, owner)
                : checkText(question?.[field], `/payload/questions/${question?.id}/${field}`, contract, owner);
            return textCheck;
        });
        const idsCheck2 = checkIds(question?.componentIds, `/payload/questions/${question?.id}/componentIds`, contract, owner, contract.limits.maxComponents);
        const unknownComponentCheck = !knownValues(question?.componentIds, componentIds) ? [diagnostic('UNKNOWN_COMPONENT', `/payload/questions/${question?.id}/componentIds`, 'Question assignment must name accepted components.', owner)] : [];
        return fieldsCheck.concat(fieldChecks, idsCheck2, unknownComponentCheck);
    });
    const rowsCheck2 = checkRows(payload.depth, '/payload/depth', contract, owner, contract.limits.maxComponents);
    const depth = arrayWithinLimit(payload.depth, contract.limits.maxComponents).filter(record);
    const depthCoverageCheck = !sameIdSet(depth.map((item) => item.componentId), componentIds) ? [diagnostic('DEPTH_COVERAGE', '/payload/depth', 'Every accepted component needs exactly one depth decision.', owner)] : [];
    const r4UnitLimitCheck = depth.filter((item) => item.decision === 'expand').length > contract.limits.maxR4Units ? [diagnostic('R4_UNIT_LIMIT', '/payload/depth', `At most ${contract.limits.maxR4Units} components may expand in one research pass.`, owner)] : [];
    const depthChecks = depth.flatMap((item) => {
        const fieldsCheck2 = checkFields(item, `/payload/depth/${item.componentId ?? '?'}`, ['componentId', 'decision', 'reason', 'stopWhen'], [], owner);
        const invalidDepthDecisionCheck = !DEPTH_DECISIONS.includes(item?.decision) ? [diagnostic('INVALID_DEPTH_DECISION', `/payload/depth/${item?.componentId}/decision`, 'Depth decision must be expand, keep, external, or exclude.', owner)] : [];
        const textCheck2 = checkText(item?.reason, `/payload/depth/${item?.componentId}/reason`, contract, owner);
        const textCheck3 = checkText(item?.stopWhen, `/payload/depth/${item?.componentId}/stopWhen`, contract, owner);
        return fieldsCheck2.concat(invalidDepthDecisionCheck, textCheck2, textCheck3);
    });
    return invalidPayloadFieldsCheck.concat(rowsCheck, idsCheck, questionsChecks, rowsCheck2, depthCoverageCheck, r4UnitLimitCheck, depthChecks);
}

function validateFactsPayload(contract, packet, payload, owner) {
    const invalidPayloadFieldsCheck = !exactFields(payload, ['facts', 'gaps']) ? [diagnostic('INVALID_PAYLOAD_FIELDS', '/payload', 'R4 returns facts and gaps exactly.', owner)] : [];
    const rowsCheck = checkRows(payload.facts, '/payload/facts', contract, owner, contract.limits.maxFacts);
    const facts = arrayWithinLimit(payload.facts, contract.limits.maxFacts).filter(record);
    const idsCheck = checkIds(idsOf(facts), '/payload/facts/ids', contract, owner, contract.limits.maxFacts);
    const factsChecks = facts.flatMap((fact) => {
        const fieldsCheck = checkFields(fact, `/payload/facts/${fact.id ?? '?'}`, ['id', 'claim', 'sourceIds', 'componentIds'], ['order'], owner);
        const textCheck = checkText(fact?.claim, `/payload/facts/${fact?.id}/claim`, contract, owner);
        const evidenceIdsCheck = checkEvidenceIds(fact?.sourceIds, `/payload/facts/${fact?.id}/sourceIds`, contract, owner, true);
        const idsCheck2 = checkIds(fact?.componentIds, `/payload/facts/${fact?.id}/componentIds`, contract, owner, contract.limits.maxComponents);
        const unknownSourceCheck = !knownValues(fact?.sourceIds, idsOf(packet.sources)) ? [diagnostic('UNKNOWN_SOURCE', `/payload/facts/${fact?.id}/sourceIds`, 'Fact evidence must name accepted sources.', owner)] : [];
        const unknownComponentCheck = !knownValues(fact?.componentIds, idsOf(packet.components)) ? [diagnostic('UNKNOWN_COMPONENT', `/payload/facts/${fact?.id}/componentIds`, 'Fact subjects must name accepted components.', owner)] : [];
        return fieldsCheck.concat(textCheck, evidenceIdsCheck, idsCheck2, unknownSourceCheck, unknownComponentCheck, issue(Object.hasOwn(fact, 'order') && (!Number.isSafeInteger(fact.order) || fact.order < 1), 'FACT_ORDER', `/payload/facts/${fact.id}/order`, 'Fact order must be a positive integer.', owner));
    });
    const gapsCheck = validateGaps(payload.gaps, '/payload/gaps', contract, owner);
    return invalidPayloadFieldsCheck.concat(rowsCheck, idsCheck, factsChecks, gapsCheck);
}

function validateRelationsPayload(contract, packet, payload, owner) {
    const invalidPayloadFieldsCheck = !exactFields(payload, ['relations', 'claims', 'answerKey']) ? [diagnostic('INVALID_PAYLOAD_FIELDS', '/payload', 'R5 returns relations, claims, and answerKey exactly.', owner)] : [];
    const rowsCheck = checkRows(payload.relations, '/payload/relations', contract, owner, contract.limits.maxRelations);
    const relations = arrayWithinLimit(payload.relations, contract.limits.maxRelations).filter(record);
    const rowsCheck2 = checkRows(payload.claims, '/payload/claims', contract, owner, contract.limits.maxFacts);
    const claims = arrayWithinLimit(payload.claims, contract.limits.maxFacts).filter(record);
    const idsCheck = checkIds(idsOf(relations), '/payload/relations/ids', contract, owner, contract.limits.maxRelations);
    const idsCheck2 = checkIds(idsOf(claims), '/payload/claims/ids', contract, owner, contract.limits.maxFacts);
    const componentIds = idsOf(packet.components);
    const sourceIds = idsOf(packet.sources);
    const relationsChecks = relations.flatMap((relation) => {
        const fieldsCheck = checkFields(relation, `/payload/relations/${relation.id ?? '?'}`, ['id', 'from', 'to', 'action', 'kind', 'status', 'sourceIds'], ['condition', 'order', 'messageKind', 'body', 'alternative', 'owner', 'data', 'notation'], owner);
        const unsupported = ['alternative', 'owner', 'data'].filter((field) => Object.hasOwn(relation ?? {}, field));
        const notationCheck = Object.hasOwn(relation, 'notation') ? notationDiagnostics(relation, 'edge').map(error => diagnostic(error.code, `/payload/relations/${relation.id}${error.path}`, error.message, owner)) : [];
        const unsupportedRelationSemanticsCheck = unsupported.length ? [diagnostic('UNSUPPORTED_RELATION_SEMANTICS', `/payload/relations/${relation?.id}`, `The current persisted Map edge cannot preserve ${unsupported.join(', ')}. Express data in action, model an alternative as its own conditioned relation, and keep write ownership in component responsibility.`, owner)] : [];
        const fieldChecks = ['from', 'to', 'kind', 'status'].flatMap((field) => {
            const textCheck = checkText(relation?.[field], `/payload/relations/${relation?.id}/${field}`, contract, owner);
            return textCheck;
        });
        const invalidRelationActionCheck = typeof relation?.action !== 'string' || !relation.action.trim() || relation.action.length > 256 ? [diagnostic('INVALID_RELATION_ACTION', `/payload/relations/${relation?.id}/action`, 'Relation action must be nonempty text of at most 256 characters.', owner)] : [];
        const bodyError = Object.hasOwn(relation, 'body') ? parseRelationshipBody(relation.body).error : null;
        const bodyCheck = bodyError ? [diagnostic('INVALID_RELATION_BODY', `/payload/relations/${relation.id}/body`, bodyError, owner)] : [];
        const invalidRelationConditionCheck = relation?.condition !== undefined && (typeof relation.condition !== 'string' || !relation.condition.trim() || relation.condition.length > 2048) ? [diagnostic('INVALID_RELATION_CONDITION', `/payload/relations/${relation?.id}/condition`, 'Relation condition must be nonempty text of at most 2048 characters.', owner)] : [];
        const textCheck2 = checkText(relation?.alternative, `/payload/relations/${relation?.id}/alternative`, contract, owner, true);
        const textCheck3 = checkText(relation?.owner, `/payload/relations/${relation?.id}/owner`, contract, owner, true);
        const textCheck4 = checkText(relation?.data, `/payload/relations/${relation?.id}/data`, contract, owner, true);
        const evidenceIdsCheck = checkEvidenceIds(relation?.sourceIds, `/payload/relations/${relation?.id}/sourceIds`, contract, owner, relation?.status === 'current');
        const invalidRelationKindCheck = !contract.supportedRelationKinds.includes(relation?.kind) ? [diagnostic('INVALID_RELATION_KIND', `/payload/relations/${relation?.id}/kind`, `Expected one of: ${contract.supportedRelationKinds.join(', ')}.`, owner)] : [];
        const decisionConditionRequiredCheck = relation?.kind === 'decision' && (typeof relation.condition !== 'string' || !relation.condition.trim()) ? [diagnostic('DECISION_CONDITION_REQUIRED', `/payload/relations/${relation?.id}/condition`, 'A decision relation needs an explicit guard or outcome condition.', owner)] : [];
        const invalidSequenceOrderCheck = relation?.kind === 'sequence' && (!Number.isInteger(relation.order) || relation.order < 1 || relation.order > contract.limits.maxRelations) ? [diagnostic('INVALID_SEQUENCE_ORDER', `/payload/relations/${relation?.id}/order`, `Sequence order must be an integer from 1 to ${contract.limits.maxRelations}.`, owner)] : [];
        const invalidSequenceOrderCheck2 = relation?.kind !== 'sequence' && Object.hasOwn(relation ?? {}, 'order') ? [diagnostic('INVALID_SEQUENCE_ORDER', `/payload/relations/${relation?.id}/order`, 'Only sequence relations can declare order.', owner)] : [];
        const invalidSequenceMessageKindCheck = relation?.kind === 'sequence' && Object.hasOwn(relation ?? {}, 'messageKind') && !SEQUENCE_MESSAGE_KINDS.includes(relation.messageKind) ? [diagnostic('INVALID_SEQUENCE_MESSAGE_KIND', `/payload/relations/${relation?.id}/messageKind`, `Expected one of: ${SEQUENCE_MESSAGE_KINDS.join(', ')}.`, owner)] : [];
        const invalidSequenceMessageKindCheck2 = relation?.kind !== 'sequence' && Object.hasOwn(relation ?? {}, 'messageKind') ? [diagnostic('INVALID_SEQUENCE_MESSAGE_KIND', `/payload/relations/${relation?.id}/messageKind`, 'Only sequence relations can declare messageKind.', owner)] : [];
        const unknownRelationEndpointCheck = !componentIds.includes(relation?.from) || !componentIds.includes(relation?.to) ? [diagnostic('UNKNOWN_RELATION_ENDPOINT', `/payload/relations/${relation?.id}`, 'Both relation endpoints must be accepted component IDs.', owner)] : [];
        const unknownSourceCheck = !knownValues(relation?.sourceIds, sourceIds) ? [diagnostic('UNKNOWN_SOURCE', `/payload/relations/${relation?.id}/sourceIds`, 'Relation evidence must name accepted source IDs.', owner)] : [];
        const invalidClaimStatusCheck = !CLAIM_STATUSES.includes(relation?.status) ? [diagnostic('INVALID_CLAIM_STATUS', `/payload/relations/${relation?.id}/status`, 'Relation status must be current, proposed, or unknown.', owner)] : [];
        return fieldsCheck.concat(notationCheck, unsupportedRelationSemanticsCheck, fieldChecks, invalidRelationActionCheck, bodyCheck, invalidRelationConditionCheck, textCheck2, textCheck3, textCheck4, evidenceIdsCheck, invalidRelationKindCheck, decisionConditionRequiredCheck, invalidSequenceOrderCheck, invalidSequenceOrderCheck2, invalidSequenceMessageKindCheck, invalidSequenceMessageKindCheck2, unknownRelationEndpointCheck, unknownSourceCheck, invalidClaimStatusCheck);
    });
    const sequenceRelations = relations.filter((item) => item.kind === 'sequence' && Number.isInteger(item.order));
    const sequenceRelationsChecks = sequenceRelations.flatMap((relation, index) => {
        const invalidSequenceOrderCheck3 = sequenceRelations.slice(0, index).some((item) => item.order === relation.order) ? [diagnostic('INVALID_SEQUENCE_ORDER', `/payload/relations/${relation.id}/order`, 'Sequence relations must have unique order values.', owner)] : [];
        return invalidSequenceOrderCheck3;
    });
    const relationComponentCollisionChecks = relations.flatMap((relation) => componentIds.includes(relation?.id) ? [diagnostic('ID_COLLISION', `/payload/relations/${relation.id}`, 'Relation ID collides with an accepted component ID.', owner)] : []);
    const containsRelations = relations.filter((item) => item?.kind === 'contains');
    const duplicateParentChecks = containsRelations.flatMap((relation, index) => containsRelations.slice(0, index).some((prior) => prior.to === relation.to) ? [diagnostic('INVALID_CONTAINMENT', `/payload/relations/${relation.id}/to`, 'A component can have only one declared parent.', owner)] : []);
    const containsNodes = containsRelations.map((item) => item.from).concat(containsRelations.map((item) => item.to)).filter((id, index, ids) => typeof id === 'string' && ids.indexOf(id) === index);
    const containsCycleRemaining = containsNodes.reduce((nodes) => nodes.filter((id) => containsRelations.some((edge) => edge.to === id && nodes.includes(edge.from))), containsNodes);
    const containsCycleChecks = containsCycleRemaining.length > 0 ? [diagnostic('INVALID_CONTAINMENT', '/payload/relations', 'Component containment must be acyclic.', owner)] : [];
    const claimsChecks = claims.flatMap((claim) => {
        const fieldsCheck2 = checkFields(claim, `/payload/claims/${claim.id ?? '?'}`, ['id', 'subjectId', 'predicate', 'statement', 'status', 'sourceIds'], [], owner);
        const fieldChecks2 = ['subjectId', 'predicate', 'statement', 'status'].flatMap((field) => {
            const textCheck5 = checkText(claim?.[field], `/payload/claims/${claim?.id}/${field}`, contract, owner);
            return textCheck5;
        });
        const evidenceIdsCheck2 = checkEvidenceIds(claim?.sourceIds, `/payload/claims/${claim?.id}/sourceIds`, contract, owner, claim?.status === 'current');
        const unknownClaimSubjectCheck = !componentIds.concat(idsOf(relations)).includes(claim?.subjectId) ? [diagnostic('UNKNOWN_CLAIM_SUBJECT', `/payload/claims/${claim?.id}/subjectId`, 'Claim subject must be an accepted component or relation.', owner)] : [];
        const unknownSourceCheck2 = !knownValues(claim?.sourceIds, sourceIds) ? [diagnostic('UNKNOWN_SOURCE', `/payload/claims/${claim?.id}/sourceIds`, 'Claim evidence must name accepted source IDs.', owner)] : [];
        const invalidClaimStatusCheck2 = !CLAIM_STATUSES.includes(claim?.status) ? [diagnostic('INVALID_CLAIM_STATUS', `/payload/claims/${claim?.id}/status`, 'Claim status must be current, proposed, or unknown.', owner)] : [];
        const conflicts = claims.filter((other) => other !== claim && other.subjectId === claim.subjectId && other.predicate === claim.predicate && other.status === 'current' && claim.status === 'current' && other.statement !== claim.statement);
        const contradictoryClaimsCheck = conflicts.length ? [diagnostic('CONTRADICTORY_CLAIMS', `/payload/claims/${claim?.id}`, 'Current claims with the same subject and predicate disagree.', owner)] : [];
        return fieldsCheck2.concat(fieldChecks2, evidenceIdsCheck2, unknownClaimSubjectCheck, unknownSourceCheck2, invalidClaimStatusCheck2, contradictoryClaimsCheck);
    });
    const taskIds = idsOf(packet.readerTasks);
    const rowsCheck3 = checkRows(payload.answerKey, '/payload/answerKey', contract, owner, contract.limits.maxReaderTasks);
    const answerKey = arrayWithinLimit(payload.answerKey, contract.limits.maxReaderTasks).filter(record);
    const answerKeyCoverageCheck = !sameIdSet(answerKey.map((item) => item?.taskId), taskIds) ? [diagnostic('ANSWER_KEY_COVERAGE', '/payload/answerKey', 'The private answer key must cover every reader task exactly once.', owner)] : [];
    const answerKeyChecks = answerKey.flatMap((answer) => {
        const invalidAnswerCheck = !record(answer) || !exactFields(answer, ['taskId', 'answer', 'sourceIds', 'factIds', 'relationIds', 'dangerousInferences']) ? [diagnostic('INVALID_ANSWER', `/payload/answerKey/${answer?.taskId ?? '?'}`, 'Each private answer has taskId, answer, and sourceIds exactly.', owner)] : [];
        const textCheck6 = checkText(answer?.answer, `/payload/answerKey/${answer?.taskId ?? '?'}/answer`, contract, owner);
        const evidenceIdsCheck3 = checkEvidenceIds(answer?.sourceIds, `/payload/answerKey/${answer?.taskId ?? '?'}/sourceIds`, contract, owner, true);
        const unknownSourceCheck3 = !knownValues(answer?.sourceIds, sourceIds) ? [diagnostic('UNKNOWN_SOURCE', `/payload/answerKey/${answer?.taskId ?? '?'}/sourceIds`, 'Answer evidence must name accepted source IDs.', owner)] : [];
        const dependenciesCheck = checkIds(answer.factIds, `/payload/answerKey/${answer.taskId}/factIds`, contract, owner).concat(checkIds(answer.relationIds, `/payload/answerKey/${answer.taskId}/relationIds`, contract, owner));
        const meaningCheck = !answer.factIds?.length || !knownValues(answer.factIds, idsOf(packet.facts)) || !knownValues(answer.relationIds, idsOf(relations)) ? [diagnostic('ANSWER_MEANING_REQUIRED', `/payload/answerKey/${answer.taskId}`, 'The answer key must name known essential facts and relations.', owner)] : [];
        const dangersCheck = checkArray(answer.dangerousInferences, `/payload/answerKey/${answer.taskId}/dangerousInferences`, contract, owner).concat(arrayWithinLimit(answer.dangerousInferences, contract.limits.maxArrayItems).flatMap(value => checkText(value, '/answerKey/dangerousInferences', contract, owner)));
        return invalidAnswerCheck.concat(textCheck6, evidenceIdsCheck3, unknownSourceCheck3, dependenciesCheck, meaningCheck, dangersCheck);
    });
    return invalidPayloadFieldsCheck.concat(rowsCheck, rowsCheck2, idsCheck, idsCheck2, relationsChecks, sequenceRelationsChecks, relationComponentCollisionChecks, duplicateParentChecks, containsCycleChecks, claimsChecks, rowsCheck3, answerKeyCoverageCheck, answerKeyChecks);
}

function expectedComponentMarker(profile) {
    if (profile === SCENARIO_PROFILE) return SCENARIO_PRESENTATION;
    if (profile === C4_REFERENCE_PROFILE) return DIAGRAM_CARD_PRESENTATION;
    return 'explained-v4';
}

function checkProfileComponents(profile, components, path, owner) {
    const expected = expectedComponentMarker(profile);
    return (Array.isArray(components) ? components : []).filter(record).flatMap(component => {
        if (component.technical?.presentation !== expected)
            return [diagnostic('PROFILE_MARKER_MISMATCH', `${path}/${component.id}/technical/presentation`, 'Each node marker must match the model profile and the profiles of its views.', owner)];
        if (profile === STRUCTURE_PROFILE && PROCESS_KINDS.includes(component.kind))
            return [diagnostic('STRUCTURE_ROLE_CONFLICT', `${path}/${component.id}/kind`, 'Actions, decisions, and outcomes require the scenario profile.', owner)];
        return [];
    });
}

function checkViewVisualContract(view, requestContract, contract, owner) {
    const path = `/payload/views/${view.id ?? '?'}`;
    const routingChecks = !Object.hasOwn(view, 'routing') ? []
        : view.presentationProfile !== C4_REFERENCE_PROFILE
            ? [diagnostic('PROFILE_KIND', `${path}/routing`, `Routing override requires ${C4_REFERENCE_PROFILE}.`, owner)]
            : !['orthogonal', 'rounded', 'straight', 'curved'].includes(view.routing)
                ? [diagnostic('INVALID_VALUE', `${path}/routing`, 'Expected routing to be orthogonal, rounded, straight, or curved.', owner)]
                : ['straight', 'curved'].includes(view.routing) && view.family !== 'semantic'
                    ? [diagnostic('UNSUPPORTED_ROUTE_STYLE', `${path}/routing`, 'Straight and curved routing require the semantic family.', owner)]
                    : [];
    const cornerChecks = !Object.hasOwn(view, 'boundaryCorners') ? []
        : view.presentationProfile !== C4_REFERENCE_PROFILE
            ? [diagnostic('PROFILE_KIND', `${path}/boundaryCorners`, `Boundary corner override requires ${C4_REFERENCE_PROFILE}.`, owner)]
            : !['square', 'rounded'].includes(view.boundaryCorners)
                ? [diagnostic('INVALID_VALUE', `${path}/boundaryCorners`, 'Expected boundaryCorners to be square or rounded.', owner)]
                : [];
    const baseChecks = routingChecks.concat(cornerChecks);
    const hasViewContract = Object.hasOwn(view, 'visualContract');
    const viewContractChecks = hasViewContract
        ? validateVisualContractObject(view.visualContract, `${path}/visualContract`, contract, owner)
        : [];
    const requestDriftChecks = record(requestContract) && record(view.visualContract)
        ? C4_VISUAL_CONTRACT_FIELDS.flatMap((key) => (
            Object.hasOwn(requestContract, key) && Object.hasOwn(view.visualContract, key) && !sameValues(requestContract[key], view.visualContract[key])
                ? [diagnostic('VISUAL_CONTRACT_MISMATCH', `${path}/visualContract/${key}`, `View visualContract.${key} contradicts the accepted R0 request visualContract.`, owner)]
                : []
        ))
        : [];
    const effective = mergeVisualContracts(requestContract, view.visualContract);
    if (!hasVisualContractRequirement(effective)) return baseChecks.concat(viewContractChecks, requestDriftChecks);
    const missingProfileChecks = !Object.hasOwn(view, 'presentationProfile')
        ? [diagnostic('VISUAL_CONTRACT_MISMATCH', `${path}/presentationProfile`, 'An explicit compatible presentationProfile is required whenever a visualContract is declared.', owner)]
        : [];
    const cornerMismatchChecks = Object.hasOwn(view, 'boundaryCorners')
        && effective.boundaryCorners !== undefined
        && view.boundaryCorners !== effective.boundaryCorners
        ? [diagnostic('VISUAL_CONTRACT_MISMATCH', `${path}/boundaryCorners`, `View boundaryCorners "${view.boundaryCorners}" contradicts visualContract.boundaryCorners "${effective.boundaryCorners}".`, owner)]
        : [];
    const routingMismatchChecks = Object.hasOwn(view, 'routing')
        && effective.connectorRouting !== undefined
        && view.routing !== effective.connectorRouting
        ? [diagnostic('VISUAL_CONTRACT_MISMATCH', `${path}/routing`, `View routing "${view.routing}" contradicts visualContract.connectorRouting "${effective.connectorRouting}".`, owner)]
        : [];
    const effectiveRouteStyleChecks = ['straight', 'curved'].includes(effective.connectorRouting) && view.family !== 'semantic'
        ? [diagnostic('UNSUPPORTED_ROUTE_STYLE', `${path}/visualContract/connectorRouting`, 'Straight and curved routing require the semantic family.', owner)]
        : [];
    const profileReasonChecks = typeof view.presentationProfile === 'string' && PRESENTATION_PROFILES.includes(view.presentationProfile)
        ? visualContractProfileReasons(effective, view.presentationProfile).map(item => diagnostic(item.code, `${path}/visualContract${item.subpath}`, item.message, owner))
        : [];
    return baseChecks.concat(viewContractChecks, requestDriftChecks, missingProfileChecks, cornerMismatchChecks, routingMismatchChecks, effectiveRouteStyleChecks, profileReasonChecks);
}

function validateProjectedViewsPayload(contract, packet, payload, owner) {
    const invalidPayloadFieldsCheck = !exactFields(payload, ['views', 'links', 'readerTasks', 'thresholds']) ? [diagnostic('INVALID_PAYLOAD_FIELDS', '/payload', 'R6 returns views, links, completed readerTasks, and thresholds exactly.', owner)] : [];
    const rowsCheck = checkRows(payload.views, '/payload/views', contract, owner, contract.limits.maxViews);
    const views = arrayWithinLimit(payload.views, contract.limits.maxViews).filter(record);
    const viewCountCheck = views.length < contract.limits.minViews || views.length > contract.limits.maxViews ? [diagnostic('VIEW_COUNT', '/payload/views', `Expected ${contract.limits.minViews}-${contract.limits.maxViews} nonempty views.`, owner)] : [];
    const idsCheck = checkIds(idsOf(views), '/payload/views/ids', contract, owner, contract.limits.maxViews);
    const componentIds = idsOf(packet.components);
    const relationIds = idsOf(packet.relations);
    const claimIds = idsOf(packet.claims);
    const taskIds = idsOf(packet.readerTasks);
    const profiledViews = views.some((view) => Object.hasOwn(view, 'presentationProfile'));
    const retiredView = views.find((view) => RETIRED_RESEARCH_PROFILES.includes(view.presentationProfile));
    const unavailableView = profiledViews ? views.find((view) => !PRESENTATION_PROFILES.includes(view.presentationProfile) && !RETIRED_RESEARCH_PROFILES.includes(view.presentationProfile)) : undefined;
    const profilesCheck = retiredView
      ? [diagnostic('PROFILE_RETIRED', '/payload/views', `${retiredView.presentationProfile} is retired for new research and authoring. Use ${C4_REFERENCE_PROFILE} for standard C4 or choose a Draw composition via the Locus Draw workflow.`, owner)]
      : unavailableView
        ? [diagnostic('PRESENTATION_PROFILE', '/payload/views', `Profile "${String(unavailableView.presentationProfile)}" is unavailable on the research route; use --source for Draw-only profiles or choose an admitted research profile: ${PRESENTATION_PROFILES.join(', ')}.`, owner)]
        : [];
    // The compiler creates one model from all published nodes in the profile of the first view.
    const modelProfileCheck = checkProfileComponents(views[0]?.presentationProfile, packet.components, '/projection/components', owner);
    const viewsChecks = views.flatMap((view) => {
        const fieldsCheck = checkFields(view, `/payload/views/${view.id ?? '?'}`, ['id', 'title', 'question', 'family', 'nodeIds', 'edgeIds', 'claimIds', 'readerTaskIds', 'maxNodes', 'level', 'readingOrder', 'placementIntent'], ['presentationProfile', 'routing', 'boundaryCorners', 'visualContract', 'diagramType'], owner);
        const diagramTypeCheck = Object.hasOwn(view, 'diagramType') && !isValidDiagramType(view.diagramType)
            ? [diagnostic('INVALID_DIAGRAM_TYPE', `/payload/views/${view.id ?? '?'}/diagramType`, 'Expected a valid diagramType identifier (1-64 ASCII characters).', owner)]
            : [];
        const visualContractChecks = checkViewVisualContract(view, packet.request?.visualContract, contract, owner);
        const stableIdCheck = checkStableId(view.id, `/payload/views/${view.id ?? '?'}/id`, owner);
        const fieldChecks = ['title', 'question', 'family', 'level', 'readingOrder', 'placementIntent'].flatMap((field) => {
            const textCheck = field === 'question' ? checkQuestion(view?.[field], `/payload/views/${view?.id}/${field}`, owner)
                : checkText(view?.[field], `/payload/views/${view?.id}/${field}`, contract, owner);
            return textCheck;
        });
        const notationCheck = archimateModelDiagnostics({ schemaVersion: 2, presentationProfile: view.presentationProfile, layout: { family: view.family }, nodes: packet.components, edges: packet.relations }).map(error => diagnostic(error.code, `/payload/views/${view.id}${error.path}`, error.message, owner));
        const unsupportedAuthoringFamilyCheck = !contract.supportedAuthoringFamilies.includes(view?.family) ? [diagnostic('UNSUPPORTED_AUTHORING_FAMILY', `/payload/views/${view?.id}/family`, 'Authoring supports semantic, decision, component and sequence; record other families as gaps before authoring.', owner)] : [];
        const idsCheck2 = checkIds(view?.nodeIds, `/payload/views/${view?.id}/nodeIds`, contract, owner, contract.limits.maxViewNodes);
        const idsCheck3 = checkIds(view?.edgeIds, `/payload/views/${view?.id}/edgeIds`, contract, owner, contract.limits.maxRelations);
        const idsCheck4 = checkIds(view?.claimIds, `/payload/views/${view?.id}/claimIds`, contract, owner, contract.limits.maxFacts);
        const idsCheck5 = checkIds(view?.readerTaskIds, `/payload/views/${view?.id}/readerTaskIds`, contract, owner, contract.limits.maxReaderTasks);
        const nodeIds = Array.isArray(view?.nodeIds) ? view.nodeIds : [];
        const scenario = view.presentationProfile === SCENARIO_PROFILE;
        const profileChecks = (scenario && !['semantic', 'decision', 'sequence'].includes(view.family) ? [diagnostic('SCENARIO_FAMILY', `/payload/views/${view.id}/family`, 'The scenario profile supports semantic, decision, or sequence.', owner)] : [])
            .concat(checkProfileComponents(view.presentationProfile, packet.components.filter(record).filter(component => nodeIds.includes(component.id)), `/payload/views/${view.id}/nodeIds`, owner));
        const edgeIds = Array.isArray(view?.edgeIds) ? view.edgeIds : [];
        const claimIdsInView = Array.isArray(view?.claimIds) ? view.claimIds : [];
        const readerTaskIds = Array.isArray(view?.readerTaskIds) ? view.readerTaskIds : [];
        const viewNodeLimitCheck = !nodeIds.length || nodeIds.length > contract.limits.maxViewNodes ? [diagnostic('VIEW_NODE_LIMIT', `/payload/views/${view?.id}/nodeIds`, `Each view needs 1-${contract.limits.maxViewNodes} nodes.`, owner)] : [];
        const viewBudgetCheck = !Number.isInteger(view?.maxNodes) || view.maxNodes < nodeIds.length || view.maxNodes > contract.limits.maxViewNodes ? [diagnostic('VIEW_BUDGET', `/payload/views/${view?.id}/maxNodes`, `Each view declares a budget from its node count through ${contract.limits.maxViewNodes}.`, owner)] : [];
        const unknownViewReferenceCheck = !knownValues(view?.nodeIds, componentIds) || !knownValues(view?.edgeIds, relationIds) || !knownValues(view?.claimIds, claimIds) || !knownValues(view?.readerTaskIds, taskIds) ? [diagnostic('UNKNOWN_VIEW_REFERENCE', `/payload/views/${view?.id}`, 'View references must name accepted node, edge, claim, and task IDs.', owner)] : [];
        const viewIdCollisionCheck = componentIds.concat(relationIds).includes(view?.id) ? [diagnostic('ID_COLLISION', `/payload/views/${view?.id}/id`, 'View ID collides with an accepted component or relation ID.', owner)] : [];
        const edgeOutsideViewChecks = edgeIds.flatMap((edgeId) => {
            const relation = packet.relations.find((item) => item?.id === edgeId);
            return relation && (!nodeIds.includes(relation.from) || !nodeIds.includes(relation.to))
                ? [diagnostic('EDGE_OUTSIDE_VIEW', `/payload/views/${view?.id}/edgeIds/${edgeId}`, `Edge ${edgeId} has an endpoint outside view ${view?.id}.`, owner)]
                : [];
        });
        const sequenceViewEdgeChecks = view?.family === 'sequence'
            ? edgeIds.flatMap((edgeId) => {
                const relation = packet.relations.find((item) => item?.id === edgeId);
                return relation && relation.kind !== 'sequence'
                    ? [diagnostic('INVALID_SEQUENCE', `/payload/views/${view?.id}/edgeIds/${edgeId}`, 'A sequence view supports only explicitly ordered sequence relations.', owner)]
                    : [];
            })
            : [];
        const archimateChainCheck = (views[0]?.presentationProfile === ARCHIMATE_PROFILE || view.presentationProfile === ARCHIMATE_PROFILE)
            && (view.presentationProfile !== views[0]?.presentationProfile || view.family !== 'semantic')
            ? [diagnostic('ARCHIMATE_PROFILE', `/payload/views/${view?.id}`, 'ArchiMate views must retain the canonical profile and semantic layout.', owner)]
            : [];
        return fieldsCheck.concat(diagramTypeCheck, visualContractChecks, notationCheck, archimateChainCheck, stableIdCheck, fieldChecks, unsupportedAuthoringFamilyCheck, profileChecks, idsCheck2, idsCheck3, idsCheck4, idsCheck5, viewNodeLimitCheck, viewBudgetCheck, unknownViewReferenceCheck, viewIdCollisionCheck, edgeOutsideViewChecks, sequenceViewEdgeChecks);
    });
    const rootSequenceModelCheck = views[0]?.family === 'sequence' && packet.relations.some((relation) => record(relation) && relation.kind !== 'sequence')
        ? [diagnostic('INVALID_SEQUENCE', '/payload/views/0/family', 'When the root view uses the sequence family, every canonical relation in the projection must be kind sequence.', owner)]
        : [];
    const viewNodeCoverageCheck = !componentIds.every((id) => views.some((view) => Array.isArray(view?.nodeIds) && view.nodeIds.includes(id))) ? [diagnostic('VIEW_NODE_COVERAGE', '/payload/views', 'Every accepted component must appear in at least one view.', owner)] : [];
    const viewEdgeCoverageCheck = !relationIds.every((id) => views.some((view) => Array.isArray(view?.edgeIds) && view.edgeIds.includes(id))) ? [diagnostic('VIEW_EDGE_COVERAGE', '/payload/views', 'Every accepted relation must appear in at least one view.', owner)] : [];
    const viewClaimCoverageCheck = !claimIds.every((id) => views.some((view) => Array.isArray(view?.claimIds) && view.claimIds.includes(id))) ? [diagnostic('VIEW_CLAIM_COVERAGE', '/payload/views', 'Every accepted claim must appear in at least one view.', owner)] : [];
    const viewTaskCoverageCheck = !taskIds.every((id) => views.some((view) => Array.isArray(view?.readerTaskIds) && view.readerTaskIds.includes(id))) ? [diagnostic('VIEW_TASK_COVERAGE', '/payload/views', 'Every accepted reader task must appear in at least one view.', owner)] : [];
    const readerTasksCheck = validateReaderTasks(payload.readerTasks, '/payload/readerTasks', contract, owner, true);
    const readerTaskIdDriftCheck = !sameIdSet(idsOf(payload.readerTasks), taskIds) ? [diagnostic('READER_TASK_ID_DRIFT', '/payload/readerTasks', 'R6 may bind reader tasks but cannot replace their IDs.', owner)] : [];
    const taskChecks = (Array.isArray(payload.readerTasks) ? payload.readerTasks : []).flatMap((task) => {
        if (!record(task))
            return [];
        const original = packet.readerTasks.find((candidate) => candidate?.id === task.id);
        const readerTaskFrameDriftCheck = !original || task.kind !== original.kind || task.question !== original.question ? [diagnostic('READER_TASK_FRAME_DRIFT', `/payload/readerTasks/${task?.id}`, 'R6 may add bindings but cannot change an accepted reader task kind or question.', owner)] : [];
        const fieldChecks2 = [task.kind === 'trace' && Array.isArray(task.views) && Array.isArray(task.edges)].flatMap((matches) => {
            if (matches) {
                const boundViews = task.views.map((id) => views.find((view) => view.id === id)).filter((value) => Boolean(value));
                const unknownTraceBindingCheck = boundViews.length !== task.views.length || task.edges.some((id) => !relationIds.includes(id) || boundViews.some((view) => !Array.isArray(view.edgeIds) || !view.edgeIds.includes(id))) ? [diagnostic('UNKNOWN_TRACE_BINDING', `/payload/readerTasks/${task.id}`, 'Trace view IDs must exist and every bound edge must exist in every named view.', owner)] : [];
                const trace = task.edges.map(id => packet.relations.find(relation => relation.id === id));
                const pathCheck = !task.views.length || !trace.length || trace.some((edge, index) => !edge || (index > 0 && trace[index - 1]?.to !== edge.from))
                    ? [diagnostic('INVALID_TRACE_PATH', `/payload/readerTasks/${task.id}/edges`, 'A trace requires a non-empty connected directed path, not a list of alternative branches.', owner)] : [];
                return unknownTraceBindingCheck.concat(pathCheck);
            }
            return [];
        });
        return readerTaskFrameDriftCheck.concat(fieldChecks2);
    });
    const rowsCheck2 = checkRows(payload.links, '/payload/links', contract, owner, contract.limits.maxViews * 2);
    const links = arrayWithinLimit(payload.links, contract.limits.maxViews * 2).filter(record);
    const linksChecks = links.flatMap((link, index) => {
        const invalidLinkCheck = !record(link) || !exactFields(link, ['fromViewId', 'trigger', 'toViewId']) ? [diagnostic('INVALID_LINK', `/payload/links/${link?.fromViewId ?? '?'}`, 'Links use the existing chain fields fromViewId, trigger, and toViewId exactly.', owner)] : [];
        const fieldChecks3 = ['fromViewId', 'trigger', 'toViewId'].flatMap((field) => {
            const textCheck2 = checkText(link?.[field], `/payload/links/${link?.fromViewId ?? '?'}/${field}`, contract, owner);
            return textCheck2;
        });
        const unknownLinkViewCheck = !idsOf(views).includes(link?.fromViewId) || !idsOf(views).includes(link?.toViewId) ? [diagnostic('UNKNOWN_LINK_VIEW', `/payload/links/${link?.fromViewId ?? '?'}`, 'Both link views must be accepted R6 view IDs.', owner)] : [];
        const fromView = views.find((view) => view?.id === link?.fromViewId);
        const unknownLinkTriggerCheck = fromView && !(Array.isArray(fromView.nodeIds) ? fromView.nodeIds : []).concat(Array.isArray(fromView.edgeIds) ? fromView.edgeIds : []).includes(link?.trigger) ? [diagnostic('UNKNOWN_LINK_TRIGGER', `/payload/links/${link?.fromViewId ?? '?'}/trigger`, 'A link trigger must be a node or edge in its source view.', owner)] : [];
        const key = `${link?.fromViewId}\u0000${link?.trigger}`;
        const duplicateLinkTriggerCheck = links.slice(0, index).some((item) => `${item?.fromViewId}\u0000${item?.trigger}` === key) ? [diagnostic('DUPLICATE_LINK_TRIGGER', `/payload/links/${link?.fromViewId ?? '?'}/trigger`, 'Each source-view trigger has exactly one target.', owner)] : [];
        return invalidLinkCheck.concat(fieldChecks3, unknownLinkViewCheck, unknownLinkTriggerCheck, duplicateLinkTriggerCheck);
    });
    const fieldChecks4 = [views.length].flatMap((matches) => {
        if (matches) {
            const reached = reachableViews(views, links);
            const viewsChecks2 = views.flatMap((view) => {
                const unreachableViewCheck = !reached.includes(view?.id) ? [diagnostic('UNREACHABLE_VIEW', '/payload/views', `View ${String(view?.id)} is unreachable from root view ${String(views[0]?.id)}.`, owner)] : [];
                return unreachableViewCheck;
            });
            return viewsChecks2;
        }
        return [];
    });
    const fieldChecks5 = [!record(payload.thresholds) || !exactFields(payload.thresholds, ['schemaVersion', 'views', 'exceptions']) || payload.thresholds.schemaVersion !== 1 || !record(payload.thresholds.views) || !Array.isArray(payload.thresholds.exceptions)].flatMap((matches) => {
        if (matches) {
            const invalidThresholdsCheck = [diagnostic('INVALID_THRESHOLDS', '/payload/thresholds', 'Thresholds must use the current closed schemaVersion 1 form.', owner)];
            return invalidThresholdsCheck;
        }
        const viewIds = idsOf(views);
        const thresholdViewCoverageCheck = !sameIdSet(Object.keys(payload.thresholds.views), viewIds) ? [diagnostic('THRESHOLD_VIEW_COVERAGE', '/payload/thresholds/views', 'Thresholds must cover every accepted view exactly once.', owner)] : [];
        const rowChecks = Object.entries(payload.thresholds.views).flatMap(([viewId, limits]) => {
            const invalidThresholdLimitsCheck = !record(limits) || Object.values(limits).some((limit) => !Number.isFinite(limit)) ? [diagnostic('INVALID_THRESHOLD_LIMITS', `/payload/thresholds/views/${viewId}`, 'Every threshold view must map metric names to finite limits.', owner)] : [];
            return invalidThresholdLimitsCheck;
        });
        const exceptionChecks = payload.thresholds.exceptions.flatMap((exception, index) => {
            const path = `/payload/thresholds/exceptions/${index}`;
            const fieldsCheck2 = checkFields(exception, path, ['view', 'edge', 'metric', 'limit', 'reason'], [], owner);
            if (!fieldsMatch(exception, ['view', 'edge', 'metric', 'limit', 'reason'], []))
                return fieldsCheck2;
            const fieldChecks6 = ['view', 'edge', 'metric', 'reason'].flatMap((field) => {
                const textCheck3 = checkText(exception[field], `${path}/${field}`, contract, owner);
                return textCheck3;
            });
            const invalidThresholdExceptionCheck = !Number.isFinite(exception.limit) ? [diagnostic('INVALID_THRESHOLD_EXCEPTION', `${path}/limit`, 'An exception limit must be finite.', owner)] : [];
            const view = views.find((item) => item.id === exception.view);
            const invalidThresholdExceptionCheck2 = !view || !Array.isArray(view.edgeIds) || !view.edgeIds.includes(exception.edge) || !Object.hasOwn(payload.thresholds.views[exception.view] ?? {}, exception.metric) ? [diagnostic('INVALID_THRESHOLD_EXCEPTION', path, 'An exception must name an accepted view edge and one of that view\'s thresholds.', owner)] : [];
            const key = `${exception.view}\u0000${exception.edge}\u0000${exception.metric}`;
            const duplicateThresholdExceptionCheck = payload.thresholds.exceptions.slice(0, index).filter((item) => fieldsMatch(item, ['view', 'edge', 'metric', 'limit', 'reason'], [])).some((item) => `${item.view}\u0000${item.edge}\u0000${item.metric}` === key) ? [diagnostic('DUPLICATE_THRESHOLD_EXCEPTION', path, 'Threshold exceptions must be unique by view, edge, and metric.', owner)] : [];
            return fieldsCheck2.concat(fieldChecks6, invalidThresholdExceptionCheck, invalidThresholdExceptionCheck2, duplicateThresholdExceptionCheck);
        });
        return thresholdViewCoverageCheck.concat(rowChecks, exceptionChecks);
    });
    return invalidPayloadFieldsCheck.concat(rowsCheck, viewCountCheck, idsCheck, profilesCheck, modelProfileCheck, viewsChecks, rootSequenceModelCheck, viewNodeCoverageCheck, viewEdgeCoverageCheck, viewClaimCoverageCheck, viewTaskCoverageCheck, readerTasksCheck, readerTaskIdDriftCheck, taskChecks, rowsCheck2, linksChecks, fieldChecks4, fieldChecks5);
}

function stableIdCharacters(value) {
    const first = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    const rest = first + '._:-';
    return value.length > 0 && first.includes(value.at(0)) && value.split('').every((character) => rest.includes(character));
}

function arrayWithinLimit(value, maximum) {
    return Array.isArray(value) && value.length <= maximum ? value : [];
}

function fieldsMatch(value, required, optional) {
    return record(value) && required.every((field) => Object.hasOwn(value, field)) && Object.keys(value).every((field) => required.concat(optional).includes(field));
}

function reachableViews(views, links) {
    const ids = idsOf(views);
    const edges = links.filter((link) => ids.includes(link?.fromViewId) && ids.includes(link?.toViewId));
    return views.reduce((reached) => reached.concat(edges.filter((link) => reached.includes(link.fromViewId) && !reached.includes(link.toViewId)).map((link) => link.toViewId)), [views.at(0)?.id]);
}

function knownValues(values, allowed) { return Array.isArray(values) && Array.isArray(allowed) && values.every((id) => allowed.includes(id)); }

function unboundReaderTask(task) {
    // Preserve unknown fields for closed-form validation; only R6 bindings are removed.
    return researchRecord(Object.entries(task).filter(([field]) => !['views', 'edges'].includes(field)));
}

function researchRecord(entries) {
    // Equivalent to Object.fromEntries for the finite JSON values admitted by this core.
    // Pi permits JSON parsing but not Object.fromEntries or computed property writes.
    return JSON.parse('{' + entries.map(([key, value]) => JSON.stringify(key) + ':' + JSON.stringify(value)).join(',') + '}');
}

function issue(when, code, path, message, owner) { return when ? [diagnostic(code, path, message, owner)] : []; }
function patchedPacket(packet, changes) { return researchRecord(Object.keys(packet).map(key => [key, Object.hasOwn(changes, key) ? copyData(changes[key]) : copyData(packet[key])])); }
function catalogUnion(prior, incoming) { return prior.concat(incoming.filter(row => !prior.some(previous => previous.id === row.id))); }
function catalogConflicts(prior, incoming, path, owner) {
    return incoming.flatMap(row => issue(prior.some(previous => previous.id === row.id && !sameValues(previous, row)), 'CATALOG_CONFLICT', `${path}/${row.id}`, 'One ID cannot denote different information; an owner decision is required.', owner));
}
function validateDelivery(delivery, owner) {
    if (!exactFields(delivery, ['surfaces', 'viewport', 'cards', 'navigation', 'assistance'])) return [diagnostic('DELIVERY_REQUIRED', '/request/delivery', 'The coordinator sets the surfaces, viewport, access, and allowed assistance.', owner)];
    return issue(!Array.isArray(delivery.surfaces) || !delivery.surfaces.length || !unique(delivery.surfaces) || !delivery.surfaces.every(value => ['static-images', 'interactive-bundle'].includes(value)), 'DELIVERY_SURFACES', '/request/delivery/surfaces', 'Unknown or repeated delivery surfaces.', owner)
        .concat(issue(!exactFields(delivery.viewport, ['width', 'height']) || !Object.values(delivery.viewport).every(value => Number.isSafeInteger(value) && value > 0), 'DELIVERY_VIEWPORT', '/request/delivery/viewport', 'The viewport size is given in positive integer CSS pixels.', owner),
            issue(typeof delivery.cards !== 'boolean' || typeof delivery.navigation !== 'boolean' || !['none', 'recorded-help'].includes(delivery.assistance), 'DELIVERY_ACCESS', '/request/delivery', 'Access and assistance must be set explicitly.', owner),
            issue(Array.isArray(delivery.surfaces) && !delivery.surfaces.includes('interactive-bundle') && (delivery.cards || delivery.navigation), 'STATIC_ACCESS', '/request/delivery', 'Static images do not provide cards and transitions.', owner));
}
function validateSourceScope(scope, contract, owner) {
    if (!Array.isArray(scope) || !scope.length || scope.length > 32) return [diagnostic('SOURCE_SCOPE_REQUIRED', '/request/sourceScope', 'The coordinator source scope is required (1–32 entries).', owner)];
    return scope.flatMap((binding, index) => checkFields(binding, `/request/sourceScope/${index}`, ['type', 'identity', 'revision', 'path'], [], owner)
        .concat(issue(!['repository', 'document'].includes(binding?.type) || typeof binding?.path !== 'string', 'SOURCE_SCOPE_SHAPE', `/request/sourceScope/${index}`, 'Unknown source type or path.', owner),
            ['identity', 'revision'].flatMap(field => checkText(binding?.[field], `/request/sourceScope/${index}/${field}`, contract, owner))));
}
function validateScopedSources(packet, sources, owner) {
    const scope = packet.request?.sourceScope;
    return issue(!Array.isArray(scope) || sources.some(source => !scope.some(binding => binding.type === source.type && binding.revision === source.revision
        && (source.type === 'repository' ? binding.identity === source.repository && (binding.path === '' || source.path === binding.path || source.path.startsWith(binding.path + '/')) : binding.identity === source.path))),
        'SOURCE_SCOPE_MISMATCH', '/sources', 'A source must belong to the allowed identity, revision, and scope. A scope change is returned to the coordinator.', owner);
}
function createResearchPacket(contract) {
    const checked = validateResearchContract(contract);
    if (!checked.valid) throw new Error(JSON.stringify(checked.diagnostics));
    return { schemaVersion: 2, contractVersion: 2, revision: 1, request: null, readerTasks: [], project: null, sources: [], components: [], questions: [], depth: [], facts: [], relations: [], claims: [], answerKey: [], projection: null, gaps: [], review: null,
        evidence: { sourceReview: null, reader: null, assessment: null }, unitResults: [], attempts: [], completedStages: [] };
}
function researchStageInputs(packet, stageId) {
    if (stageId === 'R0') return copyData({ stageId, revision: packet.revision });
    if (stageId === 'R1') return copyData({ stageId, revision: packet.revision, request: packet.request, readerTasks: packet.readerTasks });
    if (stageId === 'R2') return copyData({ stageId, revision: packet.revision, request: packet.request, sources: packet.sources });
    if (stageId === 'R3') return copyData({ stageId, revision: packet.revision, request: packet.request, components: packet.components, readerTasks: packet.readerTasks });
    if (stageId === 'R4') return copyData({ stageId, revision: packet.revision, request: packet.request, sources: packet.sources, components: packet.components, questions: packet.questions, depth: packet.depth, facts: packet.facts });
    if (stageId === 'R5') return copyData({ stageId, revision: packet.revision, request: packet.request, sources: packet.sources, components: packet.components, facts: packet.facts, gaps: packet.gaps, readerTasks: packet.readerTasks });
    if (stageId === 'R6') return copyData({ stageId, revision: packet.revision, request: packet.request, sources: packet.sources, components: packet.components, facts: packet.facts, relations: packet.relations, claims: packet.claims, answerKey: packet.answerKey, readerTasks: packet.readerTasks, gaps: packet.gaps });
    return copyData({ stageId, revision: packet.revision, request: packet.request, project: packet.project, sources: packet.sources, components: packet.components, questions: packet.questions, depth: packet.depth, facts: packet.facts, relations: packet.relations, claims: packet.claims, answerKey: packet.answerKey, readerTasks: packet.readerTasks, gaps: packet.gaps, projection: packet.projection });
}
function validateR2Payload(contract, packet, payload, owner) {
    const rows = arrayWithinLimit(payload.components, contract.limits.maxComponents).filter(record);
    return checkFields(payload, '/payload', ['components'], [], owner).concat(checkRows(payload.components, '/payload/components', contract, owner, contract.limits.maxComponents), checkIds(idsOf(rows), '/payload/components', contract, owner, contract.limits.maxComponents), rows.flatMap(row =>
        checkFields(row, `/components/${row.id}`, ['id', 'kind', 'description', 'status', 'sourceIds'], [], owner)
        .concat(checkStableId(row.kind, `/components/${row.id}/kind`, owner), checkText(row.description, `/components/${row.id}/description`, contract, owner),
            issue(!CLAIM_STATUSES.includes(row.status), 'INVALID_CLAIM_STATUS', `/components/${row.id}/status`, 'Unknown entity status.', owner),
            checkEvidenceIds(row.sourceIds, `/components/${row.id}/sourceIds`, contract, owner, row.status === 'current'),
            issue(!knownValues(row.sourceIds, idsOf(packet.sources)), 'UNKNOWN_SOURCE', `/components/${row.id}/sourceIds`, 'The entity evidence must exist in the catalog.', owner))));
}
function validateR4Payload(contract, packet, payload, owner) {
    const sourceChecks = checkRows(payload.sources, '/payload/sources', contract, owner, contract.limits.maxSources);
    if (sourceChecks.length) return sourceChecks;
    const sources = catalogUnion(packet.sources, payload.sources);
    const facts = arrayWithinLimit(payload.facts, contract.limits.maxFacts).filter(record);
    const context = patchedPacket(packet, { sources });
    return checkFields(payload, '/payload', ['sources', 'facts', 'gaps'], [], owner)
        .concat(validateSources(payload.sources, contract, owner), validateScopedSources(packet, sources, owner), catalogConflicts(packet.sources, payload.sources, '/sources', owner),
            issue(sources.length > contract.limits.maxSources, 'SOURCE_LIMIT', '/sources', 'Total source limit exceeded.', owner),
            validateFactsPayload(contract, context, { facts: payload.facts, gaps: payload.gaps }, owner), catalogConflicts(packet.facts, facts, '/facts', owner),
            issue(catalogUnion(packet.facts, facts).length > contract.limits.maxFacts, 'FACT_LIMIT', '/facts', 'Total fact limit exceeded.', owner));
}
function projectionContext(packet, projection) {
    return { request: packet.request, sources: packet.sources, components: projection.components, facts: packet.facts, relations: projection.relations, claims: projection.claims, answerKey: projection.answerKey, readerTasks: projection.readerTasks, gaps: packet.gaps };
}
// The text of an actually existing surface is checked, not a promise by ID.
function displayText(value) {
    return typeof value === 'string' ? value.split('').map(character => ' \n\r\t\u00a0'.includes(character) ? ' ' : character).join('').split(' ').filter(word => word !== '').join(' ') : '';
}
// The Inspector shows text between paired backticks as inline code, without the backticks.
function inlineText(value) {
    return value.replace(/`([^`\n]+)`/gu, '$1');
}
function cardParagraphs(component) {
    const responsibility = component.technical.responsibility.trim();
    // MeaningFirst: the literal responsibility comes first; body paragraphs follow once each, without a repeat of it,
    // and only body text renders paired backticks as inline code.
    const paragraphs = component.body.trim().split('\n').reduce((rows, line) => line.trim() === '' ? rows.concat(['']) : rows.slice(0, -1).concat([rows.at(-1) === '' ? line : rows.at(-1) + '\n' + line]), [''])
        .map(row => row.trim()).filter((row, index, rows) => row !== '' && row !== responsibility && rows.indexOf(row) === index);
    return (responsibility === '' ? [] : [responsibility]).concat(paragraphs.map(inlineText));
}
function surfaceText(projection, surface) {
    if (surface.kind === 'node') {
        const component = projection.components.find(row => row.id === surface.id);
        if (!component) return [];
        return surface.access === 'card' ? [component.label].concat(cardParagraphs(component)) : [component.label, component.technical.responsibility];
    }
    const relation = projection.relations.find(row => row.id === surface.id);
    if (!relation) return [];
    const bodyText = surface.access === 'card' && relation.body !== undefined
        ? parseRelationshipBody(relation.body).blocks.flatMap(block => block.type === 'list' ? block.items.map(inlineText)
            : block.type === 'code' ? [block.text] : [inlineText(block.text)]) : [];
    return [relation.action, relation.condition ?? ''].concat(bodyText);
}
function surfaceAvailable(packet, projection, surface) {
    const delivery = packet.request.delivery;
    const view = projection.views.find(row => row.id === surface?.viewId);
    if (!view || !['node', 'edge'].includes(surface.kind) || !(surface.kind === 'node' ? view.nodeIds : view.edgeIds).includes(surface.id)) return false;
    if (!['canvas', 'card'].includes(surface.access) || (surface.access === 'card' && !delivery.cards)) return false;
    return delivery.navigation || delivery.surfaces.includes('static-images') || surface.viewId === projection.views[0].id;
}
function statementShown(projection, surface, statement) {
    const required = displayText(statement);
    // An atom occupies a separate field/paragraph: a substring inside a negation or another word does not prove it is shown.
    return required !== '' && surfaceText(projection, surface).some(text => displayText(text) === required);
}
function factShown(packet, projection, fact, surface) {
    if (!surfaceAvailable(packet, projection, surface)) return false;
    const relation = surface.kind === 'edge' ? projection.relations.find(row => row.id === surface.id) : null;
    const subjectMatches = surface.kind === 'node' ? fact.componentIds.includes(surface.id) : relation && fact.componentIds.some(id => id === relation.from || id === relation.to);
    return subjectMatches && statementShown(projection, surface, fact.claim);
}
function allProjectionSurfaces(packet, projection) {
    return projection.views.flatMap(view => view.nodeIds.map(id => ({ viewId: view.id, kind: 'node', id })).concat(view.edgeIds.map(id => ({ viewId: view.id, kind: 'edge', id }))))
        .flatMap(surface => ['canvas', 'card'].map(access => ({ viewId: surface.viewId, kind: surface.kind, id: surface.id, access })))
        .filter(surface => surfaceAvailable(packet, projection, surface));
}
function objectSurfaces(packet, projection, kind, id) {
    const surfaces = allProjectionSurfaces(packet, projection);
    if (kind === 'component' || kind === 'relation') return surfaces.filter(surface => surface.access === 'canvas' && surface.kind === (kind === 'component' ? 'node' : 'edge') && surface.id === id);
    if (kind === 'fact') { const fact = packet.facts.find(row => row.id === id); return fact ? surfaces.filter(surface => factShown(packet, projection, fact, surface)) : []; }
    const claim = projection.claims.find(row => row.id === id);
    return claim ? surfaces.filter(surface => surface.id === claim.subjectId && statementShown(projection, surface, claim.statement)) : [];
}
function navigationCycle(views, links) {
    const remaining = views.reduce(nodes => nodes.filter(id => links.some(link => link.toViewId === id && nodes.includes(link.fromViewId))), idsOf(views));
    return remaining.length > 0;
}
function projectionSurfaces(packet, projection, coverage, owner) {
    if (!Array.isArray(coverage.surfaces)) return [diagnostic('COVERAGE_SURFACES', '/projection/coverage', 'Available answer surfaces are required.', owner)];
    const delivery = packet.request.delivery;
    return coverage.surfaces.flatMap(surface => {
        if (!record(surface)) return [diagnostic('COVERAGE_TARGET', '/projection/coverage/surfaces', 'Expected a closed surface record.', owner)];
        const view = projection.views.find(row => row.id === surface?.viewId);
        const ids = surface?.kind === 'node' ? view?.nodeIds : surface?.kind === 'edge' ? view?.edgeIds : [];
        return checkFields(surface, '/projection/coverage/surfaces', ['viewId', 'kind', 'id', 'access'], [], owner)
            .concat(issue(!Array.isArray(ids) || !ids.includes(surface.id), 'COVERAGE_TARGET', '/projection/coverage/surfaces', 'The surface must show the named object in an existing view.', owner),
                issue(!['canvas', 'card'].includes(surface.access) || (surface.access === 'card' && (!delivery.cards || !['node', 'edge'].includes(surface.kind))), 'COVERAGE_ACCESS', '/projection/coverage/surfaces', 'The answer surface is unavailable in the specified delivery mode.', owner),
                issue(!delivery.navigation && !delivery.surfaces.includes('static-images') && surface.viewId !== projection.views[0]?.id, 'COVERAGE_NAVIGATION', '/projection/coverage/surfaces', 'The specified mode does not provide a transition to this view.', owner));
    });
}
function validateCoverage(contract, packet, projection, owner) {
    const rows = arrayWithinLimit(projection.coverage, contract.limits.maxReaderTasks).filter(record);
    const requiredStatic = packet.request.delivery.surfaces.includes('static-images');
    return checkRows(projection.coverage, '/projection/coverage', contract, owner, contract.limits.maxReaderTasks)
        .concat(issue(!sameIdSet(rows.map(row => row.taskId), idsOf(packet.readerTasks)), 'QUESTION_COVERAGE', '/projection/coverage', 'Each required task requires exactly one coverage record.', owner), rows.flatMap(row => {
            const answer = packet.answerKey.find(item => item.taskId === row.taskId);
            const surfaces = Array.isArray(row.surfaces) ? row.surfaces.filter(record) : [];
            const available = surfaces.filter(surface => !requiredStatic || surface.access === 'canvas');
            return checkFields(row, `/projection/coverage/${row.taskId}`, ['taskId', 'factIds', 'relationIds', 'surfaces'], [], owner)
                .concat(checkIds(row.factIds, '/projection/coverage/factIds', contract, owner), checkIds(row.relationIds, '/projection/coverage/relationIds', contract, owner),
                    issue(!answer || !knownValues(answer.factIds, row.factIds ?? []) || !knownValues(answer.relationIds, row.relationIds ?? []) || !knownValues(row.factIds, idsOf(packet.facts)) || !knownValues(row.relationIds, idsOf(projection.relations)), 'REQUIRED_MEANING_MISSING', `/projection/coverage/${row.taskId}`, 'Coverage lost a required fact or relation of the answer key.', owner),
                    issue(arrayWithinLimit(row.factIds, contract.limits.maxFacts).some(id => { const fact = packet.facts.find(item => item.id === id); return !fact || !available.some(surface => factShown(packet, projection, fact, surface)); })
                        || arrayWithinLimit(row.relationIds, contract.limits.maxRelations).some(id => !available.some(surface => surface.kind === 'edge' && surface.id === id)), 'ANSWER_SURFACE_MISSING', `/projection/coverage/${row.taskId}`, 'Required meaning has no answer surface in the required mode.', owner),
                    projectionSurfaces(packet, projection, row, owner));
        }));
}
function researchObjects(packet) {
    return packet.components.map(row => ({ kind: 'component', id: row.id })).concat(packet.facts.map(row => ({ kind: 'fact', id: row.id })), packet.relations.map(row => ({ kind: 'relation', id: row.id })), packet.claims.map(row => ({ kind: 'claim', id: row.id })));
}
function projectedObject(projection, kind, id) {
    if (kind === 'component') return projection.components.some(row => row.id === id);
    if (kind === 'relation') return projection.relations.some(row => row.id === id);
    if (kind === 'claim') return projection.claims.some(row => row.id === id);
    return projection.coverage.some(row => Array.isArray(row?.factIds) && row.factIds.includes(id));
}
function validateDispositions(contract, packet, projection, owner) {
    const objects = researchObjects(packet), rows = Array.isArray(projection.dispositions) ? projection.dispositions : [];
    return checkRows(projection.dispositions, '/projection/dispositions', contract, owner, contract.limits.maxComponents + 3 * contract.limits.maxFacts)
        .concat(issue(rows.length !== objects.length || objects.some(object => rows.filter(row => row?.kind === object.kind && row.id === object.id).length !== 1), 'DISPOSITION_COVERAGE', '/projection/dispositions', 'Each researched object requires exactly one decision.', owner), rows.filter(record).flatMap(row => {
            const selected = projectedObject(projection, row.kind, row.id);
            const surfaces = selected ? objectSurfaces(packet, projection, row.kind, row.id) : [];
            const onRoot = surfaces.some(surface => surface.viewId === projection.views[0].id && surface.access === 'canvas');
            const expected = !selected ? 'exclude' : onRoot ? 'include' : surfaces.length ? 'disclose' : null;
            return checkFields(row, '/projection/dispositions', ['kind', 'id', 'decision', 'reason'], [], owner)
                .concat(checkText(row.reason, '/projection/dispositions/reason', contract, owner), issue(!['include', 'disclose', 'exclude'].includes(row.decision), 'DISPOSITION_DECISION', '/projection/dispositions', 'Unknown display decision.', owner),
                    issue(row.decision !== expected, 'DISPOSITION_MISMATCH', `/projection/dispositions/${row.id}`, 'include requires the root canvas; disclose requires only an accessible drill-down/card; exclude requires absence from the projection.', owner));
        }));
}
function validateR6Payload(contract, packet, payload, owner, rawPayload) {
    const projection = payload.projection;
    if (!exactFields(payload, ['projection']) || !exactFields(projection, ['revision', 'components', 'relations', 'claims', 'views', 'links', 'readerTasks', 'answerKey', 'thresholds', 'coverage', 'dispositions'])) return [diagnostic('PROJECTION_REQUIRED', '/payload/projection', 'R6 returns one complete closed projection.', owner)];
    if (['components', 'relations', 'claims', 'views', 'links', 'readerTasks', 'answerKey', 'coverage', 'dispositions'].some(field => !Array.isArray(projection[field]))) return [diagnostic('PROJECTION_ARRAYS', '/payload/projection', 'Projection catalogs must be arrays.', owner)];
    const context = projectionContext(packet, projection);
    const rowChecks = validateProjectedComponentsPayload(contract, context, { components: projection.components }, owner, rawPayload?.projection?.components)
        .concat(validateRelationsPayload(contract, context, { relations: projection.relations, claims: projection.claims, answerKey: projection.answerKey }, owner),
            validateProjectedViewsPayload(contract, context, { views: projection.views, links: projection.links, readerTasks: projection.readerTasks, thresholds: projection.thresholds }, owner));
    if (rowChecks.length) return rowChecks;
    return issue(projection.revision !== packet.revision, 'PROJECTION_REVISION', '/projection/revision', 'The projection belongs to the current packet revision.', owner)
        .concat(issue(!sameValues(projection.answerKey, packet.answerKey) || !sameValues(projection.readerTasks.map(unboundReaderTask), packet.readerTasks), 'PROJECTION_FRAME_DRIFT', '/projection', 'The projection preserves the required tasks and their essential answer key.', owner),
            projection.components.flatMap(row => { const original = packet.components.find(item => item.id === row.id); return issue(!original || row.kind !== original.kind || row.status !== original.status, 'PROJECTION_ENTITY_DRIFT', `/projection/components/${row.id}`, 'The projection does not change the identity, kind, or status of a researched entity.', owner); }),
            projection.relations.flatMap(row => { const original = packet.relations.find(item => item.id === row.id); return issue(!original || !sameValues(row, original), 'PROJECTION_RELATION_DRIFT', `/projection/relations/${row.id}`, 'The relation action, evidence, direction, condition, order, and kind are preserved from R5.', owner); }),
            projection.claims.flatMap(row => issue(!packet.claims.some(original => sameValues(row, original)), 'PROJECTION_CLAIM_DRIFT', `/projection/claims/${row.id}`, 'The projection selects confirmed claims without replacing their meaning.', owner)),
            issue(navigationCycle(projection.views, projection.links), 'LINK_CYCLE', '/projection/links', 'Navigation must be acyclic, as the production chain contract requires.', owner), validateCoverage(contract, packet, projection, owner), validateDispositions(contract, packet, projection, owner));
}
function projectionSourceIds(packet) {
    const projection = packet.projection;
    const factIds = projection.coverage.flatMap(row => row.factIds);
    const selectedFacts = packet.facts.filter(fact => factIds.includes(fact.id));
    return projection.components.concat(projection.relations, projection.claims, projection.answerKey, selectedFacts).flatMap(row => row.sourceIds).filter((id, index, ids) => ids.indexOf(id) === index);
}
function findingTargetExists(packet, target) {
    if (!exactFields(target, ['kind', 'id'])) return false;
    if (target.kind === 'request') return target.id === 'frame';
    const rows = target.kind === 'source' ? packet.sources : target.kind === 'component' ? packet.components : target.kind === 'fact' ? packet.facts : target.kind === 'relation' ? packet.relations : target.kind === 'claim' ? packet.claims : target.kind === 'view' ? packet.projection?.views : target.kind === 'readerTask' ? packet.readerTasks : [];
    return Array.isArray(rows) && rows.some(row => row.id === target.id);
}
function validateFindings(contract, packet, review, owner) {
    const findings = arrayWithinLimit(review.findings, contract.limits.maxArrayItems).filter(record);
    return checkRows(review.findings, '/review/findings', contract, owner).concat(checkIds(idsOf(findings), '/review/findings', contract, owner), findings.flatMap(finding => {
        const closure = finding.closure;
        const closed = finding.status === 'closed';
        return checkFields(finding, `/review/findings/${finding.id}`, ['id', 'targets', 'required', 'severity', 'status', 'owner', 'requiredChange', 'closure'], [], owner)
            .concat(checkText(finding.owner, '/review/findings/owner', contract, owner), checkText(finding.requiredChange, '/review/findings/requiredChange', contract, owner),
                issue(!Array.isArray(finding.targets) || !finding.targets.length || finding.targets.some(target => !findingTargetExists(packet, target)), 'FINDING_TARGET', '/review/findings/targets', 'A finding must refer to existing objects of the current inputs.', owner),
                issue(typeof finding.required !== 'boolean' || !['minor', 'major', 'blocking'].includes(finding.severity) || !['open', 'closed'].includes(finding.status), 'FINDING_SHAPE', '/review/findings', 'Unknown requiredness, severity, or state.', owner),
                issue((finding.required || finding.severity === 'blocking') && !closed, 'OPEN_REQUIRED_FINDING', '/review/findings', 'An open required finding forbids acceptance.', owner),
                issue(closed ? !exactFields(closure, ['reviewerId', 'revision', 'reason']) || closure.reviewerId !== review.reviewerId || review.authorIds.includes(closure.reviewerId) || closure.revision !== packet.revision || typeof closure.reason !== 'string' || !closure.reason.trim() : closure !== null,
                    'FINDING_CLOSURE', '/review/findings/closure', 'Closure is confirmed by the current independent accepting reviewer on the current revision, with grounds.', owner));
    }));
}
function reviewValue(review) {
    return { reviewerId: review?.reviewerId, authorIds: review?.authorIds, truthAccepted: review?.truthAccepted, frameAccepted: review?.frameAccepted, sketchAccepted: review?.sketchAccepted, status: review?.status, findings: review?.findings, checkedSourceIds: review?.checkedSourceIds };
}
function validateR7Payload(contract, packet, payload, owner) {
    const review = payload.review;
    if (!exactFields(payload, ['review']) || !exactFields(review, ['reviewerId', 'authorIds', 'truthAccepted', 'frameAccepted', 'sketchAccepted', 'status', 'findings', 'checkedSourceIds'])) return [diagnostic('INVALID_REVIEW', '/payload/review', 'A closed independent v2 decision is required.', owner)];
    if (!Array.isArray(review.authorIds)) return [diagnostic('REVIEW_AUTHORS', '/review/authorIds', 'Authors must be listed explicitly.', owner)];
    return checkText(review.reviewerId, '/review/reviewerId', contract, owner).concat(checkIds(review.authorIds, '/review/authorIds', contract, owner),
        issue(!review.authorIds.length || review.authorIds.includes(review.reviewerId), 'REVIEW_NOT_INDEPENDENT', '/review/reviewerId', 'The accepting reviewer cannot be an author of the conclusions under review.', owner),
        issue(review.status !== 'accepted' || review.truthAccepted !== true || review.frameAccepted !== true || review.sketchAccepted !== true, 'R7_NOT_ACCEPTED', '/review', 'Authoring requires independent decisions on the facts, the request, and the projection.', owner),
        checkIds(review.checkedSourceIds, '/review/checkedSourceIds', contract, owner),
        issue(!knownValues(review.checkedSourceIds, idsOf(packet.sources)) || !knownValues(projectionSourceIds(packet), review.checkedSourceIds ?? []), 'REVIEW_SOURCE_COVERAGE', '/review/checkedSourceIds', 'The review must name all evidence of the accepted projection; actual reading is confirmed separately.', owner),
        validateFindings(contract, packet, review, owner));
}
function validateStagePayload(contract, packet, result, rawPayload) {
    const owner = contractStage(contract, result.stageId)?.owner ?? 'contract-owner', payload = result.payload;
    if (!record(payload)) return [diagnostic('INVALID_PAYLOAD', '/payload', 'The stage result must be an object.', owner)];
    if (result.stageId === 'R0') return validateR0Payload(contract, packet, payload, owner);
    if (result.stageId === 'R1') return validateR1Payload(contract, packet, payload, owner).concat(validateScopedSources(packet, arrayWithinLimit(payload.sources, contract.limits.maxSources).filter(record), owner));
    if (result.stageId === 'R2') return validateR2Payload(contract, packet, payload, owner);
    if (result.stageId === 'R3') return validateR3Payload(contract, packet, payload, owner);
    if (result.stageId === 'R4') return validateR4Payload(contract, packet, payload, owner);
    if (result.stageId === 'R5') return validateRelationsPayload(contract, packet, payload, owner);
    if (result.stageId === 'R6') return validateR6Payload(contract, packet, payload, owner, rawPayload);
    if (result.stageId === 'R7') return validateR7Payload(contract, packet, payload, owner);
    return [diagnostic('UNKNOWN_STAGE', '/stageId', 'Unknown research stage.', owner)];
}
function mergedPacket(packet, result) {
    const stage = result.status === 'accepted' ? result.stageId : null, payload = result.payload;
    const changes = {
        request: stage === 'R0' ? payload.request : packet.request,
        readerTasks: stage === 'R0' ? payload.readerTasks : packet.readerTasks,
        project: stage === 'R1' ? payload.project : packet.project,
        sources: stage === 'R1' ? payload.sources : stage === 'R4' ? catalogUnion(packet.sources, payload.sources) : packet.sources,
        components: stage === 'R2' ? payload.components : packet.components,
        questions: stage === 'R3' ? payload.questions : packet.questions,
        depth: stage === 'R3' ? payload.depth : packet.depth,
        facts: stage === 'R4' ? catalogUnion(packet.facts, payload.facts) : packet.facts,
        relations: stage === 'R5' ? payload.relations : packet.relations,
        claims: stage === 'R5' ? payload.claims : packet.claims,
        answerKey: stage === 'R5' ? payload.answerKey : packet.answerKey,
        projection: stage === 'R6' ? payload.projection : packet.projection,
        gaps: stage === 'R4' ? payload.gaps : packet.gaps,
        review: stage === 'R7' ? { reviewerId: payload.review.reviewerId, authorIds: payload.review.authorIds, truthAccepted: payload.review.truthAccepted, frameAccepted: payload.review.frameAccepted, sketchAccepted: payload.review.sketchAccepted, status: payload.review.status, findings: payload.review.findings, checkedSourceIds: payload.review.checkedSourceIds, revision: packet.revision, inputs: result.inputs } : packet.review,
        attempts: packet.attempts.concat([{ stageId: result.stageId, attempt: result.attempt, status: result.status, inputs: result.inputs, gaps: result.gaps }]),
        completedStages: stage === null ? packet.completedStages : packet.completedStages.concat([stage]),
    };
    return patchedPacket(packet, changes);
}
function validateResearchPrefix(contract, packet) {
    const payloads = { R0: { request: packet.request, readerTasks: packet.readerTasks }, R1: { project: packet.project, sources: packet.sources }, R2: { components: packet.components }, R3: { questions: packet.questions, depth: packet.depth },
        R4: { sources: [], facts: packet.facts, gaps: packet.gaps }, R5: { relations: packet.relations, claims: packet.claims, answerKey: packet.answerKey }, R6: { projection: packet.projection }, R7: { review: reviewValue(packet.review) } };
    return packet.completedStages.reduce((diagnostics, stageId) => diagnostics.length ? diagnostics : validateStagePayload(contract, packet, { stageId, payload: payloads[stageId] }), []);
}
function packetShape(contract, packet) {
    const arrays = ['readerTasks', 'sources', 'components', 'questions', 'depth', 'facts', 'relations', 'claims', 'answerKey', 'gaps', 'unitResults', 'attempts', 'completedStages'];
    return exactFields(packet, RESEARCH_PACKET_FIELDS) && packet.schemaVersion === 2 && packet.contractVersion === contract.schemaVersion && Number.isSafeInteger(packet.revision) && packet.revision > 0 && arrays.every(field => Array.isArray(packet[field]) && Object.keys(packet[field]).length === packet[field].length)
        && sameValues(packet.completedStages, stageIds(contract).slice(0, packet.completedStages.length))
        && packet.attempts.length <= contract.limits.maxResearchRounds && packet.attempts.every(row => exactFields(row, ['stageId', 'attempt', 'status', 'inputs', 'gaps']) && stageIds(contract).includes(row.stageId) && Number.isSafeInteger(row.attempt) && row.attempt > 0 && row.attempt <= contract.limits.maxStageAttempts && STATUSES.includes(row.status) && validResearchInputs(contract, packet, row.inputs, row.stageId) && row.inputs.revision <= packet.revision && validateGaps(row.gaps, '/attempts/gaps', contract, 'coordinator').length === 0)
        && (packet.review === null || exactFields(packet.review, ['reviewerId', 'authorIds', 'truthAccepted', 'frameAccepted', 'sketchAccepted', 'status', 'findings', 'checkedSourceIds', 'revision', 'inputs']));
}
function admitResearchStage(contract, packetInput, resultInput) {
    const contractCheck = validateResearchContract(contract);
    if (!contractCheck.valid) return { accepted: false, packet: packetInput, diagnostics: contractCheck.diagnostics };
    if (!packetShape(contract, packetInput)) return { accepted: false, packet: packetInput, diagnostics: [diagnostic('INVALID_PACKET', '/', 'New authoring requires a full v2 packet; v1 is available only as history.', 'contract-owner')] };
    const prefixCheck = validateResearchPrefix(contract, packetInput);
    if (prefixCheck.length) return { accepted: false, packet: packetInput, diagnostics: prefixCheck };
    const packet = copyData(packetInput), result = copyData(resultInput);
    if (!exactFields(result, STAGE_RESULT_FIELDS) || result.schemaVersion !== 2 || result.contractVersion !== 2) return { accepted: false, packet, diagnostics: [diagnostic('INVALID_STAGE_RESULT', '/result', 'A closed v2 stage result is required.', 'stage-owner')] };
    const expected = stageIds(contract).at(packet.completedStages.length), owner = contractStage(contract, result.stageId)?.owner ?? 'stage-owner';
    const checks = issue(result.stageId !== expected, 'UNEXPECTED_STAGE', '/stageId', `Expected ${String(expected)}.`, owner)
        .concat(issue(!STATUSES.includes(result.status), 'INVALID_STAGE_STATUS', '/status', 'Unknown status.', owner),
            issue(result.attempt !== packet.attempts.filter(row => row.stageId === result.stageId).length + 1 || result.attempt > contract.limits.maxStageAttempts, 'ATTEMPT_LIMIT', '/attempt', 'Sequential attempt limit violated.', owner),
            issue(packet.attempts.length + 1 > contract.limits.maxResearchRounds, 'RESEARCH_ROUND_LIMIT', '/attempts', 'Stage limit exhausted.', 'coordinator'),
            issue(!sameValues(result.inputs, researchStageInputs(packet, result.stageId)), 'INPUT_CHANGED', '/inputs', 'The result belongs to different subject inputs.', owner), validateGaps(result.gaps, '/gaps', contract, owner));
    if (checks.length) return { accepted: false, packet, diagnostics: checks };
    const diagnostics = result.status === 'accepted' ? validateStagePayload(contract, packet, result, resultInput?.payload) : issue(!result.gaps.length, 'GAP_REQUIRED', '/gaps', 'A rejection must name the missing evidence.', owner);
    if (diagnostics.length) return { accepted: false, packet, diagnostics };
    const next = mergedPacket(packet, result);
    if (JSON.stringify(next).length > contract.limits.maxSerializedCharacters) return { accepted: false, packet, diagnostics: [diagnostic('PACKET_LIMIT', '/', 'The packet exceeded the limit; silent truncation is forbidden.', 'coordinator')] };
    return { accepted: result.status === 'accepted', packet: next, diagnostics: result.status === 'accepted' ? [] : [diagnostic(result.status === 'blocked' ? 'STAGE_BLOCKED' : 'STAGE_REVISE', `/stages/${result.stageId}`, 'The stage was not accepted.', owner)] };
}
function admitPiR0(contract, result, expectedAttempt, expectedVerbatim) {
    const admitted = admitResearchStage(contract, createResearchPacket(contract), result);
    const mismatch = (expectedAttempt !== undefined && result.attempt !== expectedAttempt) || (expectedVerbatim !== undefined && result.payload?.request?.verbatim !== expectedVerbatim);
    return mismatch ? { accepted: false, packet: null, code: 'R0_VERBATIM_MISMATCH', diagnostics: [diagnostic('R0_VERBATIM_MISMATCH', '/payload/request', 'The original request or attempt was changed.', 'coordinator')] } : { accepted: admitted.accepted, packet: admitted.accepted ? admitted.packet : null, code: admitted.accepted ? 'ADMITTED' : 'R0_REFUSED', diagnostics: admitted.diagnostics };
}
function restartResearchAt(contract, packet, stageId) {
    if (!validateResearchContract(contract).valid || !packetShape(contract, packet) || !Number.isSafeInteger(packet.revision + 1)) throw new Error('Restart requires a bounded full v2 packet.');
    const index = ['R0', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6'].indexOf(stageId);
    if (index < 0) throw new Error('Unknown research return point.');
    // R4 extends the R1 catalog. A return to R2 or R3 withdraws the R4 catalog with its facts: only the
    // sources that the admitted R2 consumed remain. Without an admitted R2, R4 has not run since R1.
    const consumedByR2 = packet.attempts.filter(row => row.stageId === 'R2' && row.status === 'accepted').at(-1)?.inputs.sources;
    const r1Sources = consumedByR2 ? packet.sources.filter(source => consumedByR2.some(row => sameValues(row, source))) : packet.sources;
    return patchedPacket(packet, { revision: packet.revision + 1,
        request: index === 0 ? null : packet.request, readerTasks: index === 0 ? [] : packet.readerTasks,
        project: index <= 1 ? null : packet.project, sources: index <= 1 ? [] : index <= 3 ? r1Sources : packet.sources, gaps: index <= 3 ? [] : packet.gaps,
        components: index <= 2 ? [] : packet.components, questions: index <= 3 ? [] : packet.questions, depth: index <= 3 ? [] : packet.depth,
        facts: index <= 3 ? [] : packet.facts, relations: index <= 5 ? [] : packet.relations, claims: index <= 5 ? [] : packet.claims, answerKey: index <= 5 ? [] : packet.answerKey,
        projection: null, review: null, evidence: { sourceReview: null, reader: null, assessment: null }, unitResults: index <= 3 ? [] : packet.unitResults,
        attempts: packet.attempts.filter(row => stageIds(contract).indexOf(row.stageId) >= 0 && stageIds(contract).indexOf(row.stageId) < index), completedStages: packet.completedStages.slice(0, index) });
}
function validateAcceptedResearchPacket(contract, packet) {
    const checked = validateResearchContract(contract);
    if (!checked.valid) return checked;
    if (!packetShape(contract, packet)) return { valid: false, diagnostics: [diagnostic('INVALID_PACKET', '/', 'Authoring requires a full v2 packet.', 'contract-owner')] };
    const malformedRows = ['readerTasks', 'sources', 'components', 'questions', 'depth', 'facts', 'relations', 'claims', 'answerKey', 'gaps', 'attempts', 'unitResults'].flatMap(field => packet[field].flatMap((row, index) => issue(!record(row), 'INVALID_ROW', `/${field}/${index}`, 'Expected a closed catalog record.', 'contract-owner')));
    if (malformedRows.length) return { valid: false, diagnostics: malformedRows };
    const owner = 'independent-reviewer';
    const initial = issue(!sameValues(packet.completedStages, stageIds(contract)), 'INCOMPLETE_RESEARCH', '/completedStages', 'All stages must be admitted in order.', 'coordinator')
        .concat(issue(!packet.projection || !packet.review, 'R7_REQUIRED', '/review', 'An accepted projection and an independent decision are required.', owner));
    if (initial.length) return { valid: false, diagnostics: initial };
    const diagnostics = validateResearchPrefix(contract, packet);
    if (diagnostics.length) return { valid: false, diagnostics };
    const r7 = packet.attempts.find(row => row.stageId === 'R7' && row.status === 'accepted'), inputs = researchStageInputs(packet, 'R7');
    const complete = diagnostics.concat(issue(!r7 || !sameValues(r7.inputs, inputs) || packet.review.revision !== packet.revision || !sameValues(packet.review.inputs, inputs), 'R7_INPUT_CHANGED', '/review/inputs', 'Meaning, projection, delivery surface, or evidence changed after the independent decision.', owner),
        validatePacketEvidence(contract, packet), issue(JSON.stringify(packet).length > contract.limits.maxSerializedCharacters, 'PACKET_LIMIT', '/', 'The packet exceeded the limit.', 'coordinator'));
    return { valid: complete.length === 0, diagnostics: complete };
}


// This is the shape of the evidence, not proof of an actual call. Native-verifier opens the log separately.
function evidenceReference(value) { return exactFields(value, ['runId', 'artifactId', 'name', 'sha256']) && Object.values(value).every(item => typeof item === 'string' && item.length > 0); }
function nativeEvidenceHeader(value) { return value.schemaVersion === 1 && ['runId', 'callId', 'sessionId'].every(field => typeof value[field] === 'string' && value[field].length > 0) && evidenceReference(value.transcriptRef) && value.transcriptRef.runId === value.runId && typeof value.complete === 'boolean'; }
function readerEvidenceInputs(packet) {
    const projection = packet.projection;
    return copyData({ revision: packet.revision, delivery: packet.request.delivery, components: projection.components, relations: projection.relations, claims: projection.claims, views: projection.views, links: projection.links, readerTasks: projection.readerTasks, thresholds: projection.thresholds });
}
function assessmentEvidenceInputs(packet) {
    return copyData({ revision: packet.revision, readerCallId: packet.evidence.reader?.callId, answers: packet.evidence.reader?.answers, answerKey: packet.projection.answerKey, delivery: packet.request.delivery });
}
function textList(value, contract) { return Array.isArray(value) && value.length <= contract.limits.maxArrayItems && value.every(item => typeof item === 'string' && item.trim() !== '' && item.length <= contract.limits.maxTextCharacters); }
function inputShape(inputs, stageId) {
    return record(inputs) && inputs.stageId === stageId && Number.isSafeInteger(inputs.revision) && inputs.revision > 0 && sameValues(inputs, researchStageInputs(inputs, stageId));
}
function validResearchInputs(contract, packet, inputs, stageId) {
    if (!inputShape(inputs, stageId)) return false;
    if (stageId === 'R0') return true;
    const owner = 'coordinator', tasks = inputs.readerTasks ?? packet.readerTasks;
    const context = { revision: inputs.revision, request: inputs.request, readerTasks: tasks, sources: inputs.sources ?? [], components: inputs.components ?? [], facts: inputs.facts ?? [], relations: inputs.relations ?? [], claims: inputs.claims ?? [], answerKey: inputs.answerKey ?? [], gaps: inputs.gaps ?? [] };
    if (validateR0Payload(contract, context, { request: inputs.request, readerTasks: tasks }, owner).length) return false;
    if (Object.hasOwn(inputs, 'sources') && (checkRows(inputs.sources, '/inputs/sources', contract, owner, contract.limits.maxSources).length || validateSources(inputs.sources, contract, owner).length || validateScopedSources(context, inputs.sources, owner).length)) return false;
    if (Object.hasOwn(inputs, 'project') && validateR1Payload(contract, context, { project: inputs.project, sources: inputs.sources }, owner).length) return false;
    // R3 does not consume sources, but its copied component evidence still has a closed form.
    const componentContext = { sources: Object.hasOwn(inputs, 'sources') ? inputs.sources : packet.sources };
    if (Object.hasOwn(inputs, 'components') && validateR2Payload(contract, componentContext, { components: inputs.components }, owner).length) return false;
    if (Object.hasOwn(inputs, 'questions') && validateR3Payload(contract, context, { questions: inputs.questions, depth: inputs.depth }, owner).length) return false;
    if (Object.hasOwn(inputs, 'facts') && validateFactsPayload(contract, context, { facts: inputs.facts, gaps: inputs.gaps ?? [] }, owner).length) return false;
    if (Object.hasOwn(inputs, 'relations') && validateRelationsPayload(contract, context, { relations: inputs.relations, claims: inputs.claims, answerKey: inputs.answerKey }, owner).length) return false;
    if (Object.hasOwn(inputs, 'projection') && validateR6Payload(contract, context, { projection: inputs.projection }, owner).length) return false;
    return true;
}
function validateUnitEvidence(contract, packet, unit) {
    const owner = 'native-verifier';
    if (!exactFields(unit, ['unitId', 'revision', 'inputs', 'sources', 'facts', 'gaps', 'answers', 'provenance']) || !packet.components.some(row => row.id === unit.unitId) || !Number.isSafeInteger(unit.revision) || unit.revision < 1 || unit.revision > packet.revision || !validResearchInputs(contract, packet, unit.inputs, 'R4') || unit.inputs.revision !== unit.revision
        || !['sources', 'facts', 'gaps', 'answers'].every(field => Array.isArray(unit[field]) && unit[field].length <= contract.limits.maxArrayItems && unit[field].every(record))) return [diagnostic('UNIT_EVIDENCE_SHAPE', '/unitResults', 'Unknown shape of the saved research result.', owner)];
    return issue(unit.sources.some(row => !packet.sources.some(source => sameValues(row, source))) || unit.facts.some(row => !packet.facts.some(fact => sameValues(row, fact))) || unit.gaps.some(row => !packet.gaps.some(gap => sameValues(row, gap))), 'UNIT_RESULT_CHANGED', '/unitResults', 'Saved results must match the research catalog.', owner)
        .concat(validateGaps(unit.gaps, '/unitResults/gaps', contract, owner), issue(unit.answers.some(answer => !exactFields(answer, ['questionId', 'factIds', 'gapIds']) || !packet.questions.some(question => question.id === answer.questionId && question.componentIds.includes(unit.unitId)) || !unique(answer.factIds) || !unique(answer.gapIds) || !knownValues(answer.factIds, idsOf(unit.facts)) || !knownValues(answer.gapIds, idsOf(unit.gaps)) || answer.factIds.length + answer.gapIds.length === 0)
            || !sameIdSet(unit.answers.map(row => row.questionId), packet.questions.filter(row => row.componentIds.includes(unit.unitId)).map(row => row.id)), 'UNIT_ANSWER_SHAPE', '/unitResults/answers', 'Each assigned question requires facts or an explicit gap.', owner),
            issue(unit.provenance !== null && (!exactFields(unit.provenance, ['runId', 'callId', 'sessionId', 'artifactRef']) || !['runId', 'callId', 'sessionId'].every(field => typeof unit.provenance[field] === 'string' && unit.provenance[field]) || !evidenceReference(unit.provenance.artifactRef) || unit.provenance.artifactRef.runId !== unit.provenance.runId), 'UNIT_PROVENANCE_SHAPE', '/unitResults/provenance', 'Provenance must point to one native call and its artifact.', owner));
}
function validatePacketEvidence(contract, packet) {
    const evidence = packet.evidence, owner = 'native-verifier';
    if (!exactFields(evidence, ['sourceReview', 'reader', 'assessment'])) return [diagnostic('EVIDENCE_SHAPE', '/evidence', 'Explicit slots for access, first answers, and assessment are required.', owner)];
    const source = evidence.sourceReview, reader = evidence.reader, assessment = evidence.assessment;
    const sourceCheck = source === null ? [] : issue(!exactFields(source, ['schemaVersion', 'runId', 'callId', 'sessionId', 'transcriptRef', 'complete', 'inputs', 'checkedSourceIds', 'reads']) || !nativeEvidenceHeader(source)
        || !sameValues(source.inputs, researchStageInputs(packet, 'R7')) || !unique(source.checkedSourceIds) || !knownValues(source.checkedSourceIds, idsOf(packet.sources)) || !Array.isArray(source.reads) || source.reads.length > contract.limits.maxArrayItems || source.reads.some(row => !exactFields(row, ['sourceId', 'revision', 'path', 'lines', 'toolCallId']) || !packet.sources.some(item => item.id === row.sourceId && item.revision === row.revision && item.path === row.path && exactFields(row.lines, ['start', 'end']) && Number.isSafeInteger(row.lines.start) && Number.isSafeInteger(row.lines.end) && row.lines.start >= item.lines.start && row.lines.end >= row.lines.start && row.lines.end <= item.lines.end) || typeof row.toolCallId !== 'string' || !row.toolCallId), 'SOURCE_ACCESS_SHAPE', '/evidence/sourceReview', 'Unknown shape or stale inputs of the normalized source reading.', owner);
    const readerCheck = reader === null ? [] : issue(!exactFields(reader, ['schemaVersion', 'runId', 'callId', 'sessionId', 'transcriptRef', 'complete', 'publicArtifactIds', 'reads', 'inputs', 'answers']) || !nativeEvidenceHeader(reader)
        || !packet.projection || !sameValues(reader.inputs, readerEvidenceInputs(packet)) || !unique(reader.publicArtifactIds) || !reader.publicArtifactIds.length || !Array.isArray(reader.reads) || reader.reads.length > contract.limits.maxArrayItems || reader.reads.some(row => !exactFields(row, ['artifactId', 'toolCallId']) || !reader.publicArtifactIds.includes(row.artifactId) || typeof row.toolCallId !== 'string' || !row.toolCallId)
        || !Array.isArray(reader.answers) || !sameIdSet(reader.answers.map(row => row?.taskId), idsOf(packet.readerTasks)) || reader.answers.some(row => !exactFields(row, ['taskId', 'answer', 'viewport', 'zoom', 'viewIds', 'usedSurfaces', 'assistance', 'uncertainty']) || typeof row.answer !== 'string' || row.answer.length > contract.limits.maxTextCharacters || !sameValues(row.viewport, packet.request.delivery.viewport) || !Number.isFinite(row.zoom) || row.zoom <= 0 || !unique(row.viewIds) || !knownValues(row.viewIds, idsOf(packet.projection.views)) || !unique(row.usedSurfaces) || !knownValues(row.usedSurfaces, packet.request.delivery.surfaces) || !textList(row.assistance, contract) || (packet.request.delivery.assistance === 'none' && row.assistance.length) || typeof row.uncertainty !== 'string' || row.uncertainty.length > contract.limits.maxTextCharacters), 'READER_EVIDENCE_SHAPE', '/evidence/reader', 'Unknown shape, invalid conditions, or stale inputs of the first answers.', owner);
    const assessmentShape = assessment === null ? [] : issue(!exactFields(assessment, ['schemaVersion', 'runId', 'callId', 'sessionId', 'transcriptRef', 'complete', 'readerCallId', 'inputs', 'results', 'status', 'findings']) || !nativeEvidenceHeader(assessment)
        || !reader || !packet.projection || assessment.readerCallId !== reader.callId || !sameValues(assessment.inputs, assessmentEvidenceInputs(packet)) || !STATUSES.includes(assessment.status) || !Array.isArray(assessment.findings) || !Array.isArray(assessment.results) || !sameIdSet(assessment.results.map(row => row?.taskId), idsOf(packet.readerTasks)) || assessment.results.some(row => !exactFields(row, ['taskId', 'correct', 'misconceptions', 'reason']) || typeof row.correct !== 'boolean' || !textList(row.misconceptions, contract) || typeof row.reason !== 'string' || !row.reason.trim() || row.reason.length > contract.limits.maxTextCharacters), 'ASSESSMENT_EVIDENCE_SHAPE', '/evidence/assessment', 'Unknown shape or stale inputs of the answer assessment.', owner);
    const assessmentCheck = assessment === null || assessmentShape.length ? assessmentShape : validateFindings(contract, packet, { reviewerId: assessment.callId, authorIds: [reader.callId], findings: assessment.findings }, owner)
        .concat(issue(assessment.status === 'accepted' && assessment.results.some(row => !row.correct || row.misconceptions.length), 'ASSESSMENT_CONTRADICTION', '/evidence/assessment', 'A wrong answer or a dangerous conclusion cannot accompany an accepted decision.', owner));
    return sourceCheck.concat(readerCheck, assessmentCheck, packet.unitResults.flatMap(unit => validateUnitEvidence(contract, packet, unit)));
}

function recordResearchUnits(contract, packet, units) {
    const next = patchedPacket(packet, { unitResults: units });
    const diagnostics = validatePacketEvidence(contract, next);
    if (diagnostics.length) throw new Error(JSON.stringify(diagnostics));
    return next;
}
