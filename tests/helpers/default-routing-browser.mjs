// Test transport/raster double. The real installed Draw builder, Map compiler,
// reader checks, bundle save/load and buildDiagram publication still run.
import { sceneFor } from '../adapter/helpers.js';
import { withoutGuide, pngFixture } from '../adapter/static-delivery-helpers.js';
import { projectedModel } from '../../src/chain/projection.js';
import { buildSceneSkeleton } from '../../src/adapter/skeleton.js';
import { layoutEngines } from '../setup.mjs';
import { loadChainBundle, saveChainBundle } from '../../src/bundle/chain.js';
export async function runBrowserBuild({ model, chain, viewport, provenance, pngFrame }) {
  const id = chain.rootViewId, projection = projectedModel(model, chain.views[0]);
  const built = buildSceneSkeleton(projection, layoutEngines);
  const scene = withoutGuide(projection, sceneFor(projection));
  const png = pngFixture();
  const curved = model.layout.presentation.routing === 'curved', refusal = process.env.T15_TEST_READER_REFUSAL;
  const readerRefusal = refusal === 'both' || (refusal === '1' && curved);
  const cardRefusal = refusal === 'card' && curved;
  return {
    ok: true, mode: 'build', staticDelivery: false, viewport,
    scenes: { [id]: scene }, images: { [id]: png.toString('base64') },
    bundle: await saveChainBundle({ model, chain, scenes: { [id]: scene }, provenance }),
    checks: [{ viewId: id, officialScene: true, officialRestore: true, pngBytes: png.length, pngFrame }],
    layoutDiagnostics: [{ viewId: id, diagnostics: built.layout.diagnostics }],
    diagramMeasurements: { [id]: { viewport, png: { ...viewport, scale: 1 }, deviceScaleFactor: 1, fitZoom: readerRefusal ? 0.4 : 0.8,
      fontsAvailable: true, text: {}, overflows: cardRefusal ? [{ id: 'a' }] : [] } },
  };
}
export async function runBrowserRestore({ bundle, viewport }) {
  const loaded = await loadChainBundle(bundle);
  return { ok: true, mode: 'restore', viewport, scenes: loaded.scenes,
    checks: loaded.chain.views.map(view=>({viewId:view.id,officialRestore:true})) };
}
