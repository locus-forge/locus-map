import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { collectMapAuthoring, compileMapSemantics, applyMapLayouts } from '../../src/authoring/mapAuthoring.js';
import { materializeSourceEvidence } from '../../src/authoring/sourceEvidence.mjs';
import { runBrowserBuild } from '../../src/authoring/browserBuild.mjs';
import { resolveBrowserExecutable } from '../../src/authoring/browserExecutable.mjs';
import { projectedModel } from '../../src/chain/projection.js';
import { createSceneSkeleton, inspectSavedSemanticScene } from '../../src/adapter/index.js';
import { layoutModel } from '../../src/adapter/layout.js';
import { validateModel } from '../../src/contract/index.js';
import { loadChainBundle, saveChainBundle } from '../../src/bundle/chain.js';
import { measureElements } from '../../scripts/traceability/view.mjs';
import { compareMeasures, measureViews, runMeasure } from '../../scripts/traceability/run.mjs';
import { sceneFor } from '../adapter/helpers.js';
import { familyContract, familyPacket, declareFamily } from '../fixtures/authoring/families.mjs';

const root = new URL('../../', import.meta.url).pathname;
const packet = familyPacket('component');
const evidence = await materializeSourceEvidence(packet.sources, { repositories: { 'https://github.com/locus-forge/locus-map': { root } } });
const definition = collectMapAuthoring(map => declareFamily(map, 'component'));
const compiled = compileMapSemantics(definition, packet, familyContract, evidence);
const chain = applyMapLayouts(definition, compiled.model, compiled.chain);
const documentFor = (model, views = chain) => ({ kind: 'fresh', model, chain: views,
  views: new Map(views ? views.views.map(view => [view.id, projectedModel(model, view)]) : [[model.id, model]]),
  elementsFor() { throw new Error('Fresh rendering must never read saved elements'); },
});
const has = code => error => error.diagnostics?.some(item => item.code === code);

// Keep this exact literal: its native label rectangles disprove estimated boxes.
const longLabel = 'Send the XML and JSON payloads between components and confirm the HTTP OK response '.repeat(2).trim();
assert.equal([...longLabel].length, 165);

test('fresh component measurement refuses skeletons and missing placement instead of inventing labels', () => {
  for (const view of chain.views) {
    const projection = projectedModel(compiled.model, view), layout = layoutModel(projection), skeleton = createSceneSkeleton(projection);
    assert.equal(layout.edgeRoutes, undefined);
    for (const elements of [undefined, skeleton, skeleton.filter(item => item.type !== 'arrow')]) {
      assert.throws(() => measureElements(projection, elements, { source: 'fresh', layout }), has('FRESH_COMPONENT_SCENE_REQUIRED'));
    }
    const invalid = structuredClone(projection); invalid.edges[0].label = '';
    assert.equal(validateModel(invalid).valid, false, 'canonical empty labels remain invalid');
  }
});

test('only executing a fresh component requires an available Chromium', async () => {
  for (const chromiumPath of ['', join(root, 'missing-chromium'), join(root, 'package.json')]) {
    await assert.rejects(measureViews(documentFor(compiled.model), { chromiumPath }), error =>
      error.diagnostics?.some(item => ['BROWSER_REQUIRED', 'BROWSER_BUILD_FAILED'].includes(item.code)));
  }
  for (const family of ['semantic', 'decision', 'sequence']) {
    const model = JSON.parse(await readFile(join(root, `tests/fixtures/layouts/${family}.json`), 'utf8'));
    const result = await measureViews(documentFor(model, null), { chromiumPath: '' });
    assert.equal(result.length, family === 'sequence' ? 0 : 1);
  }
});

test('saved-only component measurement and begin-build stay browser independent', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'component-measure-input-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const model = compiled.model, scenes = Object.fromEntries(chain.views.map(view => [view.id, sceneFor(projectedModel(model, view))]));
  const saved = join(directory, 'saved.json'), modelPath = join(directory, 'model.json'), chainPath = join(directory, 'chain.json');
  const tasks = join(directory, 'tasks.json'), thresholds = join(directory, 'thresholds.json');
  await writeFile(saved, await saveChainBundle({ model, chain, scenes }));
  for (const [path, value] of [[modelPath, model], [chainPath, chain], [tasks, { schemaVersion: 1, tasks: packet.projection.readerTasks }], [thresholds, packet.projection.thresholds]]) {
    await writeFile(path, JSON.stringify(value));
  }
  const measured = await runMeasure({ scene: saved, chromiumPath: '' });
  assert.equal(measured.views.length, 2);
  assert.ok(measured.views.every(view => view.edges.every(edge => edge.labelPlaced)));
  const begun = await runMeasure({ model: modelPath, chain: chainPath, tasks, thresholds, journal: join(directory, 'journal.jsonl'), beginBuild: true, chromiumPath: '' });
  assert.equal(begun.passed, true);
  await assert.rejects(runMeasure({ scene: saved, tasks, compareFresh: true, chromiumPath: '' }), has('BROWSER_REQUIRED'));
});

test('official standalone and chain component measures preserve the long-label counterexample and detect saved changes',
  { skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1', timeout: 120000 }, async () => {
    const browserExecutable = await resolveBrowserExecutable();
    for (const label of [null, longLabel, 'First step\nSecond step\nThird step']) {
      const model = structuredClone(compiled.model);
      if (label !== null) for (const edge of model.edges) edge.label = label;
      assert.equal(validateModel(model).valid, true);
      // This chain is independently built and persisted; measureViews below
      // gets only the model and renders its own standalone projections.
      const browser = await runBrowserBuild({ projectRoot: root, model, chain, browser: browserExecutable });
      assert.ok(browser.checks.every(check => check.officialScene && check.officialRestore && check.pngBytes > 0));
      const reopened = await loadChainBundle(browser.bundle);
      const records = await measureViews(documentFor(model));
      for (const view of chain.views) {
        const projection = projectedModel(model, view), record = records.find(item => item.view === view.id), scene = reopened.scenes[view.id];
        assert.equal(record.source, 'fresh');
        assert.equal(record.view, projection.id);
        const saved = measureElements(projection, scene.elements, { source: 'scene' });
        const comparison = compareMeasures([record], [saved]);
        assert.equal(comparison.matches, true, JSON.stringify({ label, view: view.id, comparison }));
        assert.ok(record.edges.every(edge => edge.labelPlaced));
        assert.ok(saved.metrics.labelOnCard > 0);
        if (label === longLabel && view.id === 'authoring-path') {
          const expected = [
            ['author-builds', 'reader'], ['author-builds', 'research'],
            ['reader-asks', 'reader'], ['reader-asks', 'research'],
            ['research-admits', 'author'], ['research-admits', 'reader'], ['research-admits', 'research'],
          ];
          const cards = scene.elements.filter(element => element.customData?.locusMap?.role === 'shape');
          const labels = scene.elements.filter(element => element.type === 'text' && element.customData?.locusMap?.kind === 'edge');
          // Independent positive-area intersections of the official scene, without measureLabels.
          const pairs = labels.flatMap(text => cards.filter(card =>
            Math.min(text.x + text.width, card.x + card.width) > Math.max(text.x, card.x)
            && Math.min(text.y + text.height, card.y + card.height) > Math.max(text.y, card.y))
            .map(card => [text.customData.locusMap.semanticId, card.customData.locusMap.semanticId])).sort();
          assert.deepEqual(pairs, expected, 'all seven native intersections must have geometric evidence');
          for (const measured of [record, saved]) {
            assert.deepEqual([...measured.detail.labels.labelOnCard].sort(), expected);
            assert.equal(measured.metrics.labelOnCard, expected.length);
          }

          const shiftedScene = structuredClone(scene);
          const text = shiftedScene.elements.find(element => element.type === 'text' && element.customData?.locusMap?.semanticId === 'reader-asks');
          const card = cards.find(element => element.customData.locusMap.semanticId === 'research');
          // Clear the shallow reader-asks/research overlap while keeping reader-asks/reader.
          text.y = card.y - text.height - 1;
          const shifted = measureElements(projection, shiftedScene.elements, { source: 'scene' });
          assert.deepEqual([...shifted.detail.labels.labelOnCard].sort(), expected.filter(([edge, node]) => edge !== 'reader-asks' || node !== 'research'));
          assert.equal(shifted.metrics.labelOnCard, expected.length - 1);
          assert.equal(compareMeasures([record], [shifted]).matches, false);
        }
        assert.deepEqual(comparison.views[0].incomparable.map(row => [row.field, row.fresh, row.saved]), [['metrics.labelNoSlot', 0, null]]);

        const deleted = structuredClone(scene), missing = deleted.elements.find(element => element.type === 'text' && element.customData?.locusMap?.kind === 'edge');
        missing.isDeleted = true;
        assert.ok(inspectSavedSemanticScene(projection, deleted).diagnostics.some(item => item.code === 'MISSING_EDGE_LABEL'));
        assert.throws(() => measureElements(projection, deleted.elements, { source: 'fresh', layout: layoutModel(projection) }), has('FRESH_COMPONENT_SCENE_REQUIRED'));
        for (const text of ['', '   ']) {
          const empty = structuredClone(scene); empty.elements.find(element => element.id === missing.id).text = text;
          assert.throws(() => measureElements(projection, empty.elements, { source: 'fresh', layout: layoutModel(projection) }), has('FRESH_COMPONENT_SCENE_REQUIRED'));
        }
        const moved = structuredClone(scene), shifted = moved.elements.find(element => element.id === missing.id);
        shifted.x = -10000; shifted.y = -10000;
        const different = compareMeasures([record], [measureElements(projection, moved.elements, { source: 'scene' })]);
        assert.equal(different.matches, false, 'moving a saved label must not alter the independent fresh side');
        assert.ok(different.views[0].different.some(row => row.field.includes('labelOnCard')));
      }
      if (label === null) {
        const projection = projectedModel(model, chain.views[0]);
        const standalone = await runBrowserBuild({ projectRoot: root, model: projection, browser: browserExecutable });
        assert.equal(Object.hasOwn(standalone, 'bundle'), false);
        assert.deepEqual(Object.keys(standalone.scenes), [projection.id]);
        assert.deepEqual(Object.keys(standalone.images), [projection.id]);
        assert.equal(standalone.checks.length, 1);
        assert.ok(standalone.checks[0].officialRestore);
        const measured = await measureViews(documentFor(projection, null));
        assert.equal(measured.length, 1);
        assert.equal(compareMeasures(measured, [measureElements(projection, standalone.scenes[projection.id].elements, { source: 'scene' })]).matches, true);
      }
    }
  });
