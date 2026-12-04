import { readFile } from 'node:fs/promises';
import { sceneFor } from '../adapter/helpers.js';
import { jsonHash } from '../../src/bundle/safety.js';

export async function inputFor(family = 'component') {
  const path = family === 'component' ? 'tests/fixtures/bundle/component.json' : `tests/fixtures/layouts/${family}.json`;
  const model = JSON.parse(await readFile(new URL(`../../${path}`, import.meta.url), 'utf8'));
  const assets = {};
  if (model.assets?.['request-flow']) assets['request-flow'] = new Uint8Array(await readFile(new URL('../fixtures/contract/assets/request-flow.png', import.meta.url)));
  return { model, scene: sceneFor(model), assets };
}

export async function rehash(bundle) {
  bundle.manifest.model.sha256 = await jsonHash(bundle.model);
  bundle.manifest.scene.sha256 = await jsonHash(bundle.scene);
  return JSON.stringify(bundle);
}

export const errorCode = code => error => error?.name === 'BundleError' && (Array.isArray(code) ? code.includes(error.code) : error.code === code);
