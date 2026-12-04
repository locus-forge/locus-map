import { parseAndValidateChain } from '../chain/index.js';
import { projectedModel } from '../chain/projection.js';
import { parseAndValidate, validateModel } from '../contract/index.js';

export class ViewProjectionError extends Error {
  constructor(code, path, message, diagnostics = [{ code, path, message }]) {
    super(message);
    this.name = 'ViewProjectionError';
    this.code = code;
    this.diagnostics = diagnostics;
  }
}

/** Project one admitted view without inventing semantic or presentation facts. */
export function projectView(modelInput, chainInput, viewId) {
  const model = parseAndValidate(modelInput);
  const chain = parseAndValidateChain(chainInput, model);
  const view = chain.views.find(candidate => candidate.id === viewId);
  if (!view) throw new ViewProjectionError('UNKNOWN_VIEW', '/viewId', `View ${String(viewId)} is not declared by the chain.`);
  const candidate = projectedModel(model, view);
  const result = validateModel(candidate);
  if (!result.valid) throw new ViewProjectionError('INVALID_VIEW_MODEL', '/viewId', `View ${viewId} does not form a valid ${view.family} model.`, result.diagnostics);
  return parseAndValidate(candidate);
}
