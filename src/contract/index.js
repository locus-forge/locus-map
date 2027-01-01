import { copyJson, deepFreeze, duplicateJsonKeys, LIMITS } from './safety.js';
import { checkModel } from './validation.js';

export { LIMITS, isSafeUrl, isPortablePath, citationFilePath, isReservedKey } from './safety.js';
export { STATUSES, LAYOUT_FAMILIES, EDGE_KINDS, SEQUENCE_MESSAGE_KINDS, FRESHNESS_STATUSES } from './validation.js';
export { ADR_STATUSES, ADR_MAX_PER_NODE, ADR_COVERS_MAX_ITEMS } from './adrs.js';
export { C4_TYPES, PRESENTATION_VERSION, RETIRED_PRESENTATION_VERSION } from './c4Presentation.js';

export class ModelValidationError extends Error {
  constructor(diagnostics) {
    const first = diagnostics[0];
    super(`Invalid Locus Map model: ${first?.path || '/'}: ${first?.message || 'Validation failed.'}`);
    this.name = 'ModelValidationError';
    this.code = 'MODEL_VALIDATION_FAILED';
    this.diagnostics = deepFreeze(diagnostics);
  }
}

/** Bound file allocation before reading, then check the observed byte count too. */
export function assertModelByteLength(byteLength) {
  // UTF-8 can use up to four bytes per character; text admission retains its own ceiling.
  if (!Number.isSafeInteger(byteLength) || byteLength < 0 || byteLength > LIMITS.inputCharacters * 4) {
    throw new ModelValidationError([{ code: 'INPUT_LIMIT', path: '', message: 'Choose a model JSON file within the model size limit.' }]);
  }
}

/** Decode caller-read bytes without replacing malformed UTF-8 or doing any I/O. */
export function decodeModelBytes(bytes) {
  assertModelByteLength(bytes.byteLength);
  try {
    // The decoder consumes one leading UTF-8 BOM. Embedded BOM characters remain text.
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes);
  } catch {
    throw new ModelValidationError([{ code: 'INVALID_UTF8', path: '', message: 'The model file must be valid UTF-8 JSON.' }]);
  }
}

function inspect(input) {
  const diagnostics = [];
  let truncated = false;
  const report = (code, path, message) => {
    if (diagnostics.length < 100) diagnostics.push({ code, path, message });
    else truncated = true;
  };
  const model = copyJson(input, report);
  if (model !== undefined && diagnostics.length === 0) checkModel(model, report);
  if (truncated) diagnostics.push({ code: 'DIAGNOSTIC_LIMIT', path: '', message: 'Further diagnostics omitted after the first 100 errors.' });
  diagnostics.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : a.code < b.code ? -1 : a.code > b.code ? 1 : 0);
  return { model, diagnostics };
}

/** Validate an object without modifying it, fetching sources or reading assets. */
export function validateModel(input) {
  const { diagnostics } = inspect(input);
  return { valid: diagnostics.length === 0, diagnostics: deepFreeze(diagnostics) };
}

/** Parse JSON text or detach an object, validate it, then freeze the model. */
export function parseAndValidate(input) {
  let parsed = input;
  if (typeof input === 'string') {
    if (input.length > LIMITS.inputCharacters) throw new ModelValidationError([{ code: 'INPUT_LIMIT', path: '', message: 'JSON text exceeds the character limit.' }]);
    try {
      parsed = JSON.parse(input);
    } catch {
      throw new ModelValidationError([{ code: 'INVALID_JSON', path: '', message: 'Input is not valid JSON text.' }]);
    }
    const duplicates = duplicateJsonKeys(input);
    if (duplicates.length) throw new ModelValidationError(duplicates);
  }
  const { model, diagnostics } = inspect(parsed);
  if (diagnostics.length) throw new ModelValidationError(diagnostics);
  model.assets ??= {};
  model.evidence ??= {};
  return deepFreeze(model);
}

/** Create independent indexes with immutable values; callers own their Maps. */
export function indexModel(input) {
  const model = parseAndValidate(input);
  const nodesById = new Map(model.nodes.map((node) => [node.id, node]));
  const edgesById = new Map(model.edges.map((edge) => [edge.id, edge]));
  const assetsById = new Map(Object.entries(model.assets));
  const evidenceById = new Map(Object.entries(model.evidence));
  const incomingByNodeId = new Map(model.nodes.map((node) => [node.id, []]));
  const outgoingByNodeId = new Map(model.nodes.map((node) => [node.id, []]));
  for (const edge of model.edges) {
    incomingByNodeId.get(edge.to).push(edge);
    outgoingByNodeId.get(edge.from).push(edge);
  }
  for (const edges of [...incomingByNodeId.values(), ...outgoingByNodeId.values()]) Object.freeze(edges);
  return { nodesById, edgesById, assetsById, evidenceById, incomingByNodeId, outgoingByNodeId };
}
