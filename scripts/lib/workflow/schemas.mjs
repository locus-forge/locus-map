import { researchFrameSchema } from '../../../src/research/schemas.mjs';
import { readMapPolicy } from './source-bodies.mjs';
const mapPolicy = await readMapPolicy();
const MAP_LIMITS = mapPolicy.limits,
  MAP_ROLE_KEYS = mapPolicy.roles;
const text = (maxLength = 16384, minLength = 1) => ({ type: 'string', minLength, maxLength });
const integer = (minimum, maximum) => ({ type: 'integer', minimum, maximum });
const list = (items, maxItems, minItems = 0) => ({ type: 'array', items, minItems, maxItems });
const closed = (properties) => ({
  type: 'object',
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
});
function preparedMapFields(contract, instructionVersion, reuseKept) {
  const duty = {
    type: 'string',
    enum: ['research', 'units', 'synthesis', 'sourceReviewer', 'authorBuild', 'assessor'],
  };
  const ids = () => list(text(contract.limits.maxTextCharacters), contract.limits.maxR4Units);
  const provenance = closed({
    callId: text(256),
    sessionId: text(256),
    artifactRef: closed({ runId: text(512), artifactId: text(512), name: text(512), sha256: text(512) }),
  });
  const unit = closed({
    unitId: text(contract.limits.maxTextCharacters),
    proposal: compactProposalSchema(contract),
    originInputs: { type: 'object' },
    provenance,
  });
  const assignment = compactProposalSchema(contract).properties.units.items;
  return {
    executionMode: { type: 'string', enum: ['fresh', 'verified-reuse'] },
    methods: list(
      closed({
        id: text(128),
        path: text(4096),
        duties: list(duty, 6, 1),
        text: text(MAP_LIMITS.maxMethodBytes, 0),
      }),
      MAP_LIMITS.maxMethodFiles,
      1,
    ),
    instructions: closed({
      schemaVersion: { type: 'integer', enum: [instructionVersion] },
      prompt: closed(
        Object.fromEntries(
          ['setup', 'start', 'scope', 'reader', 'source', 'methods', 'failure', 'finish'].map((key) => [
            key,
            text(8192),
          ]),
        ),
      ),
      roles: closed(
        Object.fromEntries(
          ['research', 'units', 'synthesis', 'sourceReviewer', 'authorBuild', 'reader', 'assessor'].map(
            (key) => [key, text(8192)],
          ),
        ),
      ),
    }),
    reuse: closed({
      selection: closed({
        origin: closed({ projectRoot: text(4096, 0), runId: text(128, 0) }),
        through: { type: 'string', enum: ['', 'R3', 'R4', 'R6'] },
        unitIds: ids(),
        edit: closed({
          target: { type: 'string', enum: ['', 'R4', 'R6'] },
          unitIds: ids(),
          instruction: text(contract.limits.maxTextCharacters, 0),
        }),
      }),
      prefix: closed({
        through: { type: 'string', enum: ['', 'R3', 'R4', 'R6'] },
        stages: list(
          closed({
            stageId: { type: 'string', enum: ['R0', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6'] },
            payload: { type: 'object' },
            originInputs: { type: 'object' },
            callId: text(256),
          }),
          7,
        ),
        // Preparations before kept R4 groups are retained history without this field.
        ...(reuseKept
          ? {
              kept: list(
                closed({
                  payload: { type: 'object' },
                  originInputs: { type: 'object' },
                  callId: text(256),
                  units: list(unit, contract.limits.maxR4Units),
                }),
                MAP_LIMITS.maxResearchRounds - 1,
              ),
            }
          : {}),
        units: list(unit, contract.limits.maxR4Units),
        assignments: list(assignment, contract.limits.maxR4Units),
        provenance: list(provenance, MAP_LIMITS.maxReuseImports),
      }),
      units: list(unit, contract.limits.maxR4Units),
      decisions: list(
        closed({
          kind: { type: 'string', enum: ['prefix', 'unit'] },
          id: text(contract.limits.maxTextCharacters),
          status: { type: 'string', enum: ['reused', 'refresh'] },
          reason: text(4096),
        }),
        MAP_LIMITS.maxReuseImports,
      ),
    }),
  };
}
export function mapInputSchema(
  contract,
  { compact = false, version = compact ? 5 : 3, instructionVersion = 5, reuseKept = true, unitRole = true } = {},
) {
  if (compact ? ![4, 5].includes(version) : version !== 3)
    throw new Error('Unsupported launch schema version.');
  if (version === 5 && ![1, 2, 3, 4, 5].includes(instructionVersion))
    throw new Error('Unsupported instruction schema version.');
  const frame = researchFrameSchema(contract).properties;
  return closed({
    schemaVersion: { type: 'integer', enum: [version] },
    contractVersion: { type: 'integer', enum: [contract.schemaVersion] },
    methodVersion: { type: 'string', enum: [contract.methodVersion] },
    request: frame.verbatim,
    scopeIn: list(text(4096), 100),
    scopeOut: list(text(4096), 100),
    language: text(),
    audience: text(),
    delivery: frame.delivery,
    projectRoot: text(4096),
    productRoot: text(4096),
    artifactRoot: text(4096),
    chromiumPath: text(4096),
    sources: list(
      closed({
        type: { type: 'string', enum: ['repository', 'document'] },
        identity: text(4096),
        root: text(4096),
        revision: text(256),
        path: text(4096, 0),
        originRoot: text(4096, 0),
        originPath: text(4096, 0),
      }),
      32,
      1,
    ),
    models: closed(
      Object.fromEntries((compact ? mapPolicy.compactRoles.filter(role => unitRole || role !== 'researchUnitAuthor') : MAP_ROLE_KEYS).map((role) => [role, text(256)])),
    ),
    limits: closed({
      maxResearchRounds: integer(1, MAP_LIMITS.maxResearchRounds),
      maxOutputCorrections: integer(0, MAP_LIMITS.maxOutputCorrections),
      maxR4Units: integer(1, contract.limits.maxR4Units),
    }),
    ...(compact
      ? {
          researchMode: { type: 'string', enum: ['single', 'parallel'] },
          unitConcurrency: integer(1, contract.limits.maxR4Units),
        }
      : {}),
    ...(version === 5 ? preparedMapFields(contract, instructionVersion, reuseKept) : {}),
    childLimits: closed({
      timeoutMs: integer(1, Number.MAX_SAFE_INTEGER),
      maxToolCalls: integer(1, Number.MAX_SAFE_INTEGER),
      maxTurns: integer(1, Number.MAX_SAFE_INTEGER),
    }),
  });
}
export function mapResponseSchema(contract) {
  return closed({
    schemaVersion: { type: 'integer', enum: [2] },
    researchRevision: integer(1, MAP_LIMITS.maxResearchRounds),
    status: { type: 'string', enum: ['accepted', 'revise', 'blocked'] },
    returnTo: { type: 'string', enum: ['', 'R0', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'author', 'build'] },
    // Native schema transports finite JSON; the shared domain core owns every stage's closed payload shape.
    payload: { type: 'object' },
    gaps: list(closed({ id: text(), owner: text(), reason: text() }), contract.limits.maxArrayItems),
  });
}
export function mapUnitSchema(contract) {
  return closed({
    unitId: text(),
    response: mapResponseSchema(contract),
    answers: list(
      closed({
        questionId: text(),
        factIds: list(text(), contract.limits.maxFacts),
        gapIds: list(text(), contract.limits.maxArrayItems),
      }),
      contract.limits.maxQuestions,
    ),
  });
}

export function compactProposalSchema(contract) {
  return closed({
    schemaVersion: { type: 'integer', enum: [1] },
    researchRevision: integer(1, MAP_LIMITS.maxResearchRounds),
    at: {
      type: 'string',
      enum: ['R0', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'authorBuild', 'reader', 'assessor'],
    },
    status: { type: 'string', enum: ['accepted', 'revise', 'blocked'] },
    returnTo: { type: 'string', enum: ['', 'R0', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'authorBuild'] },
    payload: { type: 'object' },
    gaps: list(closed({ id: text(), owner: text(), reason: text() }), contract.limits.maxArrayItems),
    units: list(
      closed({
        id: text(),
        resultPrefix: text(),
        questionIds: list(text(), contract.limits.maxQuestions),
        maxFacts: integer(1, contract.limits.maxFacts),
        maxGaps: integer(1, contract.limits.maxArrayItems),
      }),
      contract.limits.maxR4Units,
    ),
  });
}

export function compactResponseSchema(contract, version = 3) {
  const decision = closed({
    reason: { type: 'string', enum: ['', 'no_progress', 'reader_capability_gap'] },
    gaps: list(closed({ id: text(), owner: text(), reason: text() }), contract.limits.maxArrayItems),
  });
  if (version === 3) {
    const { schemaVersion, payload, ...control } = compactProposalSchema(contract).properties;
    return closed({
      schemaVersion: { type: 'integer', enum: [3] },
      kind: { type: 'string', enum: ['materialized', 'prepare-refused'] },
      responsePath: text(4096, 0), ...control, decision,
    });
  }
  if (version !== 2) throw new Error('Unsupported receipt schema version.');
  return closed({
    schemaVersion: { type: 'integer', enum: [2] },
    proposal: compactProposalSchema(contract),
    decision,
  });
}
