import { createScene, projectView } from '../adapter/index.js';
import { exportChainBundleBlob, prepareChainBundle } from '../bundle/chainBrowser.js';
import { parseAndValidateChain } from '../chain/index.js';
import { parseAndValidate } from '../contract/index.js';

export async function openChainBundle(input) {
  const prepared = await prepareChainBundle(input?.manifest ? JSON.stringify(input) : input);
  try { return installationFromPrepared(prepared); }
  catch (error) { prepared.dispose(); throw error; }
}

function installationFromPrepared(prepared) {
  const projected = new Map(prepared.chain.views.map(view => [view.id, projectView(prepared.model, prepared.chain, view.id)]));
  return { ...prepared, projected, canvases: prepared.canvases ?? new Map(), scenes: new Map(Object.entries(prepared.scenes)) };
}

export async function generateInstallation(modelInput, chainInput, assets, canvases, { provenance } = {}) {
  const model = parseAndValidate(modelInput);
  const chain = parseAndValidateChain(chainInput, model);
  const projected = new Map(chain.views.map(view => [view.id, projectView(model, chain, view.id)]));
  const layoutDiagnostics = new Map();
  const scenes = Object.fromEntries(await Promise.all(chain.views.map(async view => [view.id, await createScene(projected.get(view.id), {
    sourceDescription: model.description,
    onLayoutDiagnostics: diagnostics => layoutDiagnostics.set(view.id, diagnostics),
  })])));
  const blob = await exportChainBundleBlob({
    model, chain, scenes, assets,
    ...(canvases?.size && { canvases }),
    ...(provenance !== undefined ? { provenance } : {}),
  });
  return { ...await openChainBundle(blob), layoutDiagnostics };
}
