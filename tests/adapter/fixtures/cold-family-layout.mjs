import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// The parent also blocks peer/runtime resolution. A regression cannot hide a
// previously loaded engine behind a successful geometry result in this process.
globalThis.fetch = () => { throw new Error('Engine-free family generation fetched a resource'); };
for (const method of ['compile', 'compileStreaming', 'instantiate', 'instantiateStreaming']) {
  WebAssembly[method] = () => { throw new Error(`Engine-free family generation used WebAssembly.${method}`); };
}
const { createSceneSkeleton } = await import('../../../src/adapter/skeleton.js');
const { layoutModel, needsLayoutEngines } = await import('../../../src/adapter/layout.js');
const { savedCardTemplate } = await import('../../../src/adapter/cards/template.js');
const results = [];
for (const family of ['component', 'sequence']) {
  const model = JSON.parse(await readFile(new URL(`../../fixtures/layouts/${family}.json`, import.meta.url), 'utf8'));
  const before = structuredClone(model);
  assert.equal(needsLayoutEngines(model), false);
  for (const marker of [undefined, 'e2', 'c4-2b']) {
    const layout = layoutModel(model, undefined, { legacy: marker === undefined, template: savedCardTemplate(marker) });
    assert.equal(layout.boxes.size, model.nodes.length);
    assert.equal(layout.edgeGeometry.size, model.edges.length);
    if (family === 'sequence') assert.equal(layout.lifelines.size, model.nodes.length);
    results.push({ family, presentation: marker ?? 'pre-E2', nodes: layout.boxes.size, edges: layout.edgeGeometry.size });
  }
  const skeleton = createSceneSkeleton(model);
  assert.equal(skeleton.filter(element => element.customData?.locusMap?.kind === 'edge' && element.customData.locusMap.role === 'arrow').length, model.edges.length);
  assert.deepEqual(createSceneSkeleton(model), skeleton);
  assert.deepEqual(model, before);
}
console.log(JSON.stringify(results));
