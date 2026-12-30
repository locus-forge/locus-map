import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { documentInput } from '../fixtures/document.mjs';
import { syntheticModel, syntheticChain } from '../chain/fixtures.js';
import { sceneFor } from '../adapter/helpers.js';
import { parseAndValidate } from '../../src/contract/index.js';
import { projectView } from '../../src/adapter/chain.js';
import { compareMeasures } from '../../scripts/traceability/run.mjs';
import { measureElements, freshView } from '../../scripts/traceability/view.mjs';
import { layoutEngines } from '../setup.mjs';
import { measureBuiltScenes, compareBuiltScenes, inspectBuiltOutput, readBuiltScenes } from '../../scripts/traceability/built-scene.mjs';
import { loadChainBundle, saveChainBundle } from '../../src/bundle/chain.js';
import { sanitizeChainScene } from '../../src/bundle/scene.js';
import { captionFrame } from '../../src/authoring/staticExport.js';
import { createStaticDeliveryScene } from '../../src/adapter/staticDelivery.js';
import { convertElements, pngFixture, pngFixtureForScene, withoutGuide } from '../adapter/static-delivery-helpers.js';

const has = code => error => error.diagnostics?.some(row => row.code === code);
function input() {
  const { model, chain, scenes } = documentInput();
  return { model, chain, scenes, assets: [], viewport: { width: 1440, height: 900 },
    layoutDiagnostics: [{ viewId: 'overview', diagnostics: [] }], readerTasks: { schemaVersion: 1, tasks: [{ id: 'outcome', kind: 'distinction', question: 'How is the outcome selected?' }] },
    thresholds: { schemaVersion: 1, views: { overview: { crossingPairs: 100 } }, exceptions: [] } };
}

test('measurement and skeleton share a single call to a provider whose geometry changes on each call', () => {
  const model = structuredClone(input().model);
  model.nodes = model.nodes.slice(0, 2); model.edges = []; model.layout = { family: 'semantic' };
  let calls = 0;
  const engines = { ...layoutEngines, graphviz: { layout(...args) {
    const graph = JSON.parse(layoutEngines.graphviz.layout(...args));
    // Force opposite vertical orders even when the provider initially aligns the nodes.
    const node = graph.objects.find(row => row.name === model.nodes[0].id);
    const [x, y] = node.pos.split(',').map(Number);
    const offset = ++calls % 2 === 0 ? 1000 : -1000;
    node.pos = [x, y + offset].join(',');
    return JSON.stringify(graph);
  } } };
  const first = freshView(model, null, model.id, engines), second = freshView(model, null, model.id, engines);
  assert.equal(calls, 2, 'One calculation per new scene');
  assert.notDeepEqual([...first.layout.boxes], [...second.layout.boxes], 'The provider must actually change the geometry');
  for (const result of [first, second]) for (const [id, box] of result.layout.boxes) {
    const shape = result.elements.find(row => row.customData?.locusMap?.semanticId === id && row.customData.locusMap.role === 'shape');
    assert.deepEqual({ x: shape.x, y: shape.y, width: shape.width, height: shape.height }, box);
  }
});

test('measurement uses the actual scene text bounds', () => {
  const data = input(), model = projectView(data.model, data.chain, 'overview'), scene = structuredClone(data.scenes.overview);
  for (const element of scene.elements.filter(row => row.type === 'text' && row.customData?.locusMap?.kind === 'edge')) {
    element.x = 10000; element.y = 10000; element.width = 100; element.height = 25;
  }
  const card = scene.elements.find(row => row.customData?.locusMap?.role === 'shape');
  const layout = { diagnostics: [], edgeRoutes: new Map(model.edges.map(edge => [edge.id, { labelBox: {
    left: card.x + 1, right: card.x + 40, top: card.y + 1, bottom: card.y + 20,
  } }])) };
  const native = measureElements(model, scene.elements, { source: 'fresh', representation: 'official-scene', layout });
  const estimate = measureElements(model, scene.elements, { source: 'fresh', layout });
  assert.equal(native.metrics.labelOnCard, 0); assert(estimate.metrics.labelOnCard > 0);
});

test('source scenes and diagnostics cover every view exactly once', () => {
  for (const mutate of [x => { delete x.scenes.overview; }, x => { x.scenes.extra = x.scenes.overview; },
    x => { x.layoutDiagnostics = []; }, x => { x.layoutDiagnostics.push(x.layoutDiagnostics[0]); },
    x => { delete x.layoutDiagnostics[0].diagnostics; }]) {
    const value = input(); mutate(value);
    assert.throws(() => measureBuiltScenes(value), error => error.diagnostics?.some(row => /^BUILD_(VIEW_SET|DIAGNOSTIC)/u.test(row.code)));
  }
  assert.throws(() => compareMeasures([], []), has('COMPARE_VIEW_SET'));
  assert.throws(() => compareMeasures([{ view: 'one' }], []), has('COMPARE_VIEW_SET'));
});

test('file input rejects missing and extra views before comparison', async t => {
  const directory = await mkdtemp(resolve(tmpdir(), 'built-scene-files-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const { scenes } = input();
  await assert.rejects(readBuiltScenes(directory, ['overview']), has('BUILD_VIEW_SET'));
  await assert.rejects(readBuiltScenes(directory, []), has('BUILD_VIEW_SET'));
  await writeFile(resolve(directory, 'overview.excalidraw'), JSON.stringify(scenes.overview));
  assert.deepEqual(await readBuiltScenes(directory, ['overview']), scenes);
  await writeFile(resolve(directory, 'extra.excalidraw'), JSON.stringify(scenes.overview));
  await assert.rejects(readBuiltScenes(directory, ['overview']), has('BUILD_VIEW_SET'));
  await assert.rejects(readBuiltScenes(directory, []), has('BUILD_VIEW_SET'));
});

test('full comparison detects changes to labels, points, style and appState even when counts match', async () => {
  const value = input();
  for (const mutate of [scene => { scene.elements.find(row => row.type === 'text' && row.customData?.locusMap?.kind === 'edge').x += 3; },
    scene => { scene.elements.find(row => row.type === 'arrow' && row.customData?.locusMap?.kind === 'edge').points[1][0] += 2; },
    scene => { scene.elements.find(row => row.customData?.locusMap?.kind === 'node' && row.customData.locusMap.role === 'shape').strokeColor = '#ff0000'; }, scene => { scene.appState.viewBackgroundColor = '#eeeeee'; }]) {
    const observed = structuredClone(value.scenes); mutate(observed.overview);
    const result = compareBuiltScenes(value.model, value.chain, value.scenes, observed);
    assert.equal(result.matches, false); assert.equal(result.views[0].different.length, 1);
  }
  const loaded = await loadChainBundle(await saveChainBundle({ ...value, assets: {} }));
  assert.equal(inspectBuiltOutput(value, loaded, value.scenes).comparison.passed, true);
  assert.throws(() => inspectBuiltOutput({ ...value, assets: [{ key: 'different', base64: 'AA==' }] }, loaded, value.scenes), has('BUILT_DOCUMENT_CHANGED'));
});

test('a measurable scene with no selected thresholds reports neither inapplicability nor passed checks', async () => {
  const value = input(); value.thresholds.views.overview = {};
  const measured = measureBuiltScenes(value);
  assert.equal(measured.views[0].measurement, 'measured');
  assert.equal(measured.thresholds.status, 'not-configured');
  assert.equal(measured.passed, null); assert.equal(measured.thresholds.passed, null);
  assert.deepEqual(measured.thresholds.checks, []);
  const saved = await loadChainBundle(await saveChainBundle({ ...value, assets: {} }));
  assert.equal(inspectBuiltOutput(value, saved, value.scenes).comparison.passed, true);
});

test('static measurement uses P and its PNG independently of S and prior reports', async () => {
  const value = input(), model = projectView(value.model, value.chain, 'overview');
  const source = sanitizeChainScene(withoutGuide(model, value.scenes.overview));
  const exported = await createStaticDeliveryScene(model, source, { sourceDescription: value.model.description, convertElements });
  value.scenes = { overview: source };
  value.staticDelivery = { exportScenes: { overview: exported }, images: { overview: pngFixtureForScene(exported) } };
  const measured = measureBuiltScenes(value), stat = measured.views[0].staticDelivery;
  assert.deepEqual(stat.image, { widthPx: stat.export.widthPx, heightPx: stat.export.heightPx });
  assert.equal(stat.wholeImagePlacement.scale, Number(Math.min(1440 / stat.image.widthPx, 900 / stat.image.heightPx).toFixed(3)));
  assert(stat.text.title.cssPx > stat.text.nodeNames.cssPx);
  assert(stat.text.question.cssPx >= stat.text.nodeNames.cssPx);

  const withCaption = structuredClone(value);
  withCaption.staticDelivery.captioned = true;
  assert.throws(() => measureBuiltScenes(withCaption), error => error.code === 'STATIC_PNG_EXPORT_GEOMETRY');
  const frame = captionFrame(stat.image.widthPx, stat.image.heightPx);
  withCaption.staticDelivery.images.overview = pngFixture(frame.widthPx, frame.heightPx);
  const framed = measureBuiltScenes(withCaption).views[0].staticDelivery;
  assert.equal(framed.image.heightPx, stat.image.heightPx + framed.caption.heightPx);
  assert.equal(framed.wholeImagePlacement.scale, Number(Math.min(1440 / frame.widthPx, 900 / frame.heightPx).toFixed(3)));
  assert.equal(stat.caption, undefined);

  const changed = structuredClone(exported);
  const nodeId = changed.elements.find(row => row.customData?.locusMap?.role === 'shape').customData.locusMap.semanticId;
  for (const element of changed.elements.filter(row => row.customData?.locusMap?.semanticId === nodeId)) element.x += 1;
  value.staticDelivery.exportScenes.overview = changed;
  assert.throws(() => measureBuiltScenes(value), error => error.diagnostics?.some(row => row.code === 'STATIC_GRAPH_CHANGED'));

  value.staticDelivery.exportScenes.overview = exported;
  value.staticDelivery.images.overview = pngFixture(stat.image.widthPx + 1, stat.image.heightPx);
  assert.throws(() => measureBuiltScenes(value), error => error.code === 'STATIC_PNG_EXPORT_GEOMETRY');
  value.staticDelivery.images.overview = pngFixture(0, 1200);
  assert.throws(() => measureBuiltScenes(value), error => error.code === 'STATIC_PNG_DIMENSIONS');
});

test('full comparison includes sequence views without reporting unmeasured metrics as passed', async () => {
  let model = syntheticModel();
  const original = syntheticChain(), view = original.views.find(row => row.family === 'sequence');
  model.nodes = model.nodes.filter(node => view.nodeIds.includes(node.id));
  model.edges = model.edges.filter(edge => view.edgeIds.includes(edge.id));
  model = parseAndValidate(model);
  const chain = { schemaVersion: 2, question: 'How is the request passed on?', rootViewId: view.id, views: [{ ...view, maxNodes: view.nodeIds.length }], links: [] };
  const value = { ...input(), model, chain, scenes: { [view.id]: sceneFor(projectView(model, chain, view.id)) },
    layoutDiagnostics: [{ viewId: view.id, diagnostics: [] }], thresholds: { schemaVersion: 1, views: { [view.id]: {} }, exceptions: [] } };
  const measurement = measureBuiltScenes(value);
  assert.equal(measurement.passed, null); assert.equal(measurement.thresholds.status, 'not-applicable');
  assert.equal(measurement.views.length, 1); assert.equal(measurement.views[0].measurement, 'not-applicable');
  const projected = projectView(model, chain, view.id);
  const source = sanitizeChainScene(withoutGuide(projected, value.scenes[view.id]));
  value.scenes[view.id] = source;
  const exported = await createStaticDeliveryScene(projected, source, { sourceDescription: model.description, convertElements });
  value.staticDelivery = { exportScenes: { [view.id]: exported }, images: { [view.id]: pngFixtureForScene(exported) } };
  const staticMeasurement = measureBuiltScenes(value);
  assert.equal(staticMeasurement.views[0].measurement, 'not-applicable');
  assert.equal(staticMeasurement.views[0].staticDelivery.basis, 'export-scene-and-png');
  const saved = await loadChainBundle(await saveChainBundle({ ...value, assets: {} }));
  const proof = inspectBuiltOutput(value, saved, value.scenes);
  assert.equal(proof.comparison.passed, true); assert.equal(proof.comparison.file.comparison.views.length, 1);
  value.thresholds.views[view.id] = { labelOnCard: 0 };
  assert.throws(() => measureBuiltScenes(value), has('THRESHOLD_NOT_APPLICABLE'));
});
