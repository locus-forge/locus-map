// Replace Chromium only: keep the real model projection, Map adapter and installed Draw builder.
import { projectedModel } from '../../src/chain/projection.js';
import { buildDrawScene } from '../../src/adapter/skeleton.js';
import { initLayoutEngines } from '../../src/adapter/autoLayout/engines.js';
export async function buildInstalledScene({ model, chain }) {
  const view = chain.views.find(view => view.id === chain.rootViewId);
  return buildDrawScene(projectedModel(model, view), await initLayoutEngines()).build;
}
export async function runBrowserBuild(input) {
  await buildInstalledScene(input);
  throw new Error('Expected the route-refusal fixture to fail before browser conversion.');
}
export async function runBrowserRestore() { throw new Error('A refused build cannot reach restore.'); }
