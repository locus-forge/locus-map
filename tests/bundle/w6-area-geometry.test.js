import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { compileDiagramSource } from '../../src/authoring/diagramSource.js';
import { projectedModel } from '../../src/chain/projection.js';
import { sceneFor } from '../adapter/helpers.js';
import { inspectSavedSemanticScene } from '../../src/adapter/semanticAdmission.js';
import { createChainBundle, loadChainBundle, saveChainBundle } from '../../src/bundle/chain.js';
import { canonicalJson, jsonHash } from '../../src/bundle/safety.js';

function fixture(profile, direction, nested = false) {
  const source = { schemaVersion: 1, id: 'portable-w6', profile, language: 'en', title: 'Portable areas',
    question: 'Are the final frames retained?', ...(profile === 'editorial-v1' ? { accent: 'a' } : {}),
    nodes: ['a', 'b', ...(nested ? ['c'] : []), 'outside'].map(id => ({ id, label: id })),
    relations: [{ id: 'ab', from: 'a', to: 'b', label: 'calls' }],
    areas: [{ id: 'outer', title: 'An area title long enough to wrap at its final width',
      subtitle: 'A protected subtitle', notes: [{ id: 'copy', text: 'Protected area copy' }], nodes: ['a', 'b'] },
      ...(nested ? [{ id: 'inner', title: 'Inner', nodes: ['c'], parent: 'outer' }] : [])],
    layout: { mode: 'auto', routing: 'orthogonal', direction, hints: [{ column: ['a', 'b', ...(nested ? ['c'] : [])] }] },
    page: { legend: false, notes: [{ id: 'below-a', text: 'A note below A', below: 'a', area: 'outer' }] } };
  const { model, chain } = compileDiagramSource(source), viewId = chain.rootViewId;
  const projection = projectedModel(model, chain.views[0]);
  return { model, chain, viewId, projection, scene: sceneFor(projection) };
}

// A separate process imports only the cold reader, never the layout runtime.
function coldRead(serialized) {
  const reader = new URL('../../src/bundle/chain.js', import.meta.url).href;
  return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e',
    `import {readFileSync} from 'node:fs'; import {loadChainBundle} from ${JSON.stringify(reader)};
     const bundle=await loadChainBundle(readFileSync(0,'utf8')); process.stdout.write(JSON.stringify(bundle.scenes));`],
  { input: serialized, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }));
}

for (const profile of ['c4-reference-v1', 'editorial-v1']) for (const direction of ['TB', 'LR']) for (const nested of [false, true]) {
  test(`final area frames survive cold read, card/group moves and repeated save: ${profile}/${direction}/nested=${nested}`, async () => {
    const f = fixture(profile, direction, nested);
    assert.equal(inspectSavedSemanticScene(f.projection, f.scene).valid, true);
    const bundle = await createChainBundle({ model: f.model, chain: f.chain, scenes: { [f.viewId]: f.scene } });
    assert.deepEqual(coldRead(canonicalJson(bundle)), bundle.scenes);
    let current = await loadChainBundle(canonicalJson(bundle));
    const baseline = structuredClone(current.scenes[f.viewId]), moved = structuredClone(baseline);
    for (const element of moved.elements) {
      const mapping = element.customData?.locusMap;
      if (mapping?.kind === 'node' && mapping.semanticId === 'outside') { element.x += 1000; element.y += 20; }
      if (element.groupIds?.some(id => id.endsWith(':outer:group'))) { element.x += 2000; element.y += 16; }
    }
    const saved = await saveChainBundle({ model: current.model, chain: current.chain,
      scenes: { [f.viewId]: moved }, baselineScenes: { [f.viewId]: baseline } });
    current = await loadChainBundle(saved);
    assert.deepEqual(current.scenes[f.viewId].elements, moved.elements);
    const twice = await saveChainBundle({ model: current.model, chain: current.chain,
      scenes: current.scenes, baselineScenes: current.scenes });
    assert.deepEqual(coldRead(twice), current.scenes);
  });
}

function resize(bundle, viewId, areaId, width) {
  const scene = bundle.scenes[viewId], frame = scene.elements.find(e => e.id.endsWith(`:${areaId}:shape`));
  const delta = width - frame.width;
  for (const e of scene.elements.filter(e => e.id === frame.id || e.type === 'text' && e.groupIds?.includes(frame.groupIds[0]))) {
    e.width += delta;
    e.customData.locusMapGroupGeometry.width = e.width;
    bundle.chain.views.find(v => v.id === viewId).page.geometry.parts[e.id].width = e.width;
  }
}

test('a child wider than its parent is refused independently of a consistent geometry catalog', async () => {
  const f = fixture('c4-reference-v1', 'TB', true);
  const bundle = structuredClone(await createChainBundle({ model: f.model, chain: f.chain, scenes: { [f.viewId]: f.scene } }));
  const parent = bundle.scenes[f.viewId].elements.find(e => e.id.endsWith(':outer:shape'));
  resize(bundle, f.viewId, 'inner', parent.width + 100);
  bundle.manifest.chain.sha256 = await jsonHash(bundle.chain);
  bundle.manifest.scenes.find(row => row.viewId === f.viewId).sha256 = await jsonHash(bundle.scenes[f.viewId]);
  await assert.rejects(loadChainBundle(canonicalJson(bundle)), error => error.code === 'SEMANTIC_DRIFT'
    && error.diagnostics.some(row => row.code === 'PAGE_PART_POSITION_CHANGED'));
});
