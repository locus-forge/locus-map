// The transport shape of the coordinator request is shared by the launch and the standalone R0 probe.
const text = (maxLength, minLength = 1) => ({ type: 'string', minLength, maxLength });
const list = (items, maxItems, minItems = 0) => ({ type: 'array', items, minItems, maxItems });
const closed = properties => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties });
export function researchFrameSchema(contract) {
  const dimension = { type: 'integer', minimum: 1, maximum: Number.MAX_SAFE_INTEGER };
  return closed({
    verbatim: { type: 'string', minLength: 1 }, audience: text(contract.limits.maxTextCharacters), language: text(contract.limits.maxTextCharacters),
    scopeIn: list(text(4096), 100), scopeOut: list(text(4096), 100),
    delivery: closed({ surfaces: list({ type: 'string', enum: ['static-images', 'interactive-bundle'] }, 2, 1), viewport: closed({ width: dimension, height: dimension }), cards: { type: 'boolean' }, navigation: { type: 'boolean' }, assistance: { type: 'string', enum: ['none', 'recorded-help'] } }),
    sourceScope: list(closed({ type: { type: 'string', enum: ['repository', 'document'] }, identity: text(4096), revision: text(256), path: text(4096, 0) }), 32, 1),
  });
}
