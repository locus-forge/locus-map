const configurations = new WeakMap();

/** Fresh author opt-in: the seed callback never executes during semantic collection. */
export function automaticLayout(options) {
  if (!options || Object.getPrototypeOf(options) !== Object.prototype
    || Object.keys(options).some(key => !['seed', 'movableIds'].includes(key))
    || typeof options.seed !== 'function' || !Array.isArray(options.movableIds) || !options.movableIds.length
    || options.movableIds.some(id => typeof id !== 'string' || !id.length)
    || new Set(options.movableIds).size !== options.movableIds.length) {
    throw Object.assign(new Error('automaticLayout requires a fresh synchronous seed callback and unique movableIds.'), { code: 'AUTOMATIC_LAYOUT_OPTIONS' });
  }
  const arrange = () => { throw Object.assign(new Error('automaticLayout runs only in the admitted fresh-author layout phase.'), { code: 'AUTOMATIC_LAYOUT_PHASE' }); };
  configurations.set(arrange, { seed: options.seed, movableIds: [...options.movableIds].sort() });
  return arrange;
}

export function automaticLayoutOptions(arrange) {
  const config = configurations.get(arrange);
  return config === undefined ? null : { mode: 'fresh-seed-v1', movableIds: [...config.movableIds] };
}

export function automaticLayoutSeed(arrange) {
  return configurations.get(arrange)?.seed;
}
