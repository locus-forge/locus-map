import model from '../fixtures/chain/model.json' with { type: 'json' };
import chain from '../fixtures/chain/chain.json' with { type: 'json' };

export const syntheticModel = () => structuredClone(model);
export const syntheticChain = () => structuredClone(chain);
