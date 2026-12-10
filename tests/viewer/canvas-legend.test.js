import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseAndValidate } from '../../src/contract/index.js';
import { compileDiagramSource, validateDiagramSource } from '../../src/authoring/diagramSource.js';
import { projectedModel } from '../../src/chain/projection.js';
import { buildDrawScene } from '../../src/adapter/skeleton.js';
import { inspectSavedSemanticScene, inspectSemanticDrift, isGuideElement, isGuideKeyElement, isPageLegendElement } from '../../src/adapter/index.js';
import { admitDiagramRepairGeometry, reconcileMapPresentation } from '../../src/adapter/editGeometry.js';
import { pageGroupId, pageRoleElementId } from '../../src/adapter/page.js';
import { createChainBundle, loadChainBundle, saveChainBundle } from '../../src/bundle/chain.js';
import { loadBundle, saveBundle } from '../../src/bundle/index.js';
import { extractRetainedLegend, filterCanvasLegendElements, isCanvasLegendElement, mergeRetainedLegend } from '../../src/viewer/canvasLegend.js';
import { sceneFor } from '../adapter/helpers.js';
import { withoutGuide } from '../adapter/static-delivery-helpers.js';
import { layoutEngines } from '../setup.mjs';

function deploymentSource() {
  return validateDiagramSource({
    schemaVersion: 1,
    id: 'deployment-legend',
    title: 'Deployment map',
    question: 'How does a verified build cross the delivery boundary?',
    profile: 'editorial-v4',
    accent: 'release',
    nodes: [
      { id: 'build', label: 'Build service', kind: 'component' },
      { id: 'release', label: 'Release gate', kind: 'component' },
    ],
    relations: [
      { id: 'handoff', from: 'build', to: 'release', label: 'signal OK', colour: 'accent', line: 'solid' },
    ],
    areas: [
      { id: 'delivery', title: 'Delivery boundary', style: 'outline', nodes: ['build', 'release'] },
    ],
    layout: { mode: 'grid', routing: 'orthogonal', cells: { build: [0, 0], release: [0, 1] } },
    page: {
      eyebrow: 'PIPELINE',
      footer: 'Ordinary footer note stays on the canvas.',
      notes: [{ id: 'guard', text: 'Ordinary note stays on the canvas.', below: 'build', area: 'delivery' }],
      legend: {
        mode: 'declared',
        title: 'Legend',
        items: [
          { id: 'zone', label: 'Delivery boundary', sample: { area: 'delivery' } },
          { id: 'ok', label: 'Verified handoff / signal OK', sample: { relation: 'handoff' } },
          { id: 'gate', label: 'Release gate', sample: { node: 'release' } },
          { id: 'step', label: 'Build step', sample: { node: 'build' } },
        ],
      },
    },
  });
}

test('fresh legend-free composition omits painted legend parts while preserving model legend, diagnostics, admission and roundtrip', async () => {
  const source = deploymentSource();
  const { model, chain } = compileDiagramSource(source);
  const projection = projectedModel(model, chain.views[0]);
  const scene = withoutGuide(projection, sceneFor(projection, { includePageLegend: false }));

  assert.equal(scene.elements.some(el => isPageLegendElement(projection, el)), false, 'fresh scene has no painted legend elements');
  for (const role of ['eyebrow', 'title', 'question', 'footer', 'note', 'area-shape', 'area-title']) {
    assert.ok(scene.elements.some(el => el.customData?.locusMap?.role === role), `fresh scene preserves ${role}`);
  }
  assert.equal(projection.page.legend.items.length, 4, 'model keeps full authored legend declaration');
  assert.equal(inspectSavedSemanticScene(projection, scene).valid, true);

  // Moving a relation label remains repairable on a legend-free scene.
  const movedLabel = structuredClone(scene.elements);
  const label = movedLabel.find(el => el.customData?.locusMap?.kind === 'edge' && el.customData.locusMap.role === 'label');
  label.x += 12;
  assert.equal(admitDiagramRepairGeometry(projection, scene.elements, movedLabel), true);
  const repaired = reconcileMapPresentation(projection, scene.elements, movedLabel);
  assert.equal(inspectSavedSemanticScene(projection, repaired).valid, true);

  // Round-trip through saveChainBundle and loadChainBundle keeps legend declaration and omits painted legend parts.
  const saved = await saveChainBundle({ model, chain, scenes: { [chain.rootViewId]: scene } });
  const reopened = await loadChainBundle(saved);
  const reopenedProjection = projectedModel(reopened.model, reopened.chain.views[0]);
  assert.deepEqual(reopenedProjection.page.legend, projection.page.legend);
  assert.equal(reopened.scenes[chain.rootViewId].elements.some(el => isPageLegendElement(reopenedProjection, el)), false);
  assert.equal(inspectSavedSemanticScene(reopenedProjection, reopened.scenes[chain.rootViewId]).valid, true);

  // Legend-referenced owners still protect their painted treatment.
  const tampered = structuredClone(scene);
  const arrow = tampered.elements.find(el => el.customData?.locusMap?.kind === 'edge' && el.customData.locusMap.semanticId === 'handoff');
  arrow.strokeColor = '#ff0000';
  assert.ok(inspectSavedSemanticScene(projection, tampered).diagnostics.some(d => d.code === 'LEGEND_OWNER_STYLE_CHANGED'));

  // Collision and coverage diagnostics still run when includePageLegend is false.
  const collidingSource = deploymentSource();
  collidingSource.page.legend.items.push({ id: 'dup', label: 'Duplicate step', sample: { node: 'build' } });
  const collidingCompiled = compileDiagramSource(collidingSource);
  const collidingProjection = projectedModel(collidingCompiled.model, collidingCompiled.chain.views[0]);
  const built = buildDrawScene(collidingProjection, layoutEngines, { includePageLegend: false });
  assert.ok(built.build.diagnostics.some(d => d.code === 'LEGEND_SAMPLE_COLLISION'));
});

test('retained diagram-page scenes hide painted legend parts on display while round-tripping edits, whole-page moves and saves', async () => {
  const source = deploymentSource();
  const { model, chain } = compileDiagramSource(source);
  const projection = projectedModel(model, chain.views[0]);
  // Legacy/retained scene with painted page legend elements.
  const retainedScene = withoutGuide(projection, sceneFor(projection, { includePageLegend: true }));
  assert.ok(retainedScene.elements.some(el => isPageLegendElement(projection, el)), 'retained fixture has painted legend elements');

  const bundle = await createChainBundle({ model, chain, scenes: { [chain.rootViewId]: retainedScene } });
  const loaded = await loadChainBundle(JSON.stringify(bundle));
  const loadedProjection = projectedModel(loaded.model, loaded.chain.views[0]);
  const loadedScene = loaded.scenes[chain.rootViewId];

  // Add a free-form author annotation and verify it is NOT suppressed.
  const freeText = {
    id: 'annotation:free-note', type: 'text', x: 40, y: 40, width: 120, height: 24, angle: 0,
    text: 'Free note', originalText: 'Free note', fontSize: 16, fontFamily: 2, lineHeight: 1.25,
    textAlign: 'left', verticalAlign: 'top', strokeColor: '#1e293b', backgroundColor: 'transparent',
    fillStyle: 'solid', strokeWidth: 1, strokeStyle: 'solid', roughness: 0, opacity: 100,
    groupIds: [], boundElements: null, containerId: null, frameId: null, isDeleted: false,
    version: 1, versionNonce: 1, seed: 1, updated: 1,
  };
  const withAnnotation = { ...loadedScene, elements: [...loadedScene.elements, freeText] };
  assert.equal(inspectSavedSemanticScene(loadedProjection, withAnnotation).valid, true);

  const retained = extractRetainedLegend(loadedProjection, withAnnotation.elements);
  const display = filterCanvasLegendElements(loadedProjection, withAnnotation.elements);
  assert.equal(display.some(el => isCanvasLegendElement(loadedProjection, el)), false, 'display omits painted page legend');
  assert.ok(display.some(el => el.id === pageRoleElementId(loadedProjection, 'title')), 'display preserves title');
  assert.ok(display.some(el => el.id === pageRoleElementId(loadedProjection, 'question')), 'display preserves question');
  assert.ok(display.some(el => el.id === freeText.id), 'display preserves free-form annotations');

  // Unedited merge restores exact original elements and order.
  assert.deepEqual(mergeRetainedLegend(loadedProjection, display, retained), withAnnotation.elements);

  // Moving the whole page header group in Edit translates hidden legend members in sync.
  const movedDisplay = structuredClone(display);
  const groupId = pageGroupId(loadedProjection);
  for (const el of movedDisplay) {
    if (el.groupIds?.includes(groupId)) { el.x += 24; el.y += 16; }
  }
  const mergedMoved = mergeRetainedLegend(loadedProjection, movedDisplay, retained);
  const movedScene = { ...withAnnotation, elements: mergedMoved };
  assert.equal(inspectSavedSemanticScene(loadedProjection, movedScene, { baselineScene: withAnnotation }).valid, true);

  const resaved = await saveChainBundle({
    model: loaded.model,
    chain: loaded.chain,
    scenes: { [chain.rootViewId]: movedScene },
    baselineScenes: { [chain.rootViewId]: withAnnotation },
  });
  const reopened = await loadChainBundle(resaved);
  const reopenedProjection = projectedModel(reopened.model, reopened.chain.views[0]);
  assert.equal(inspectSavedSemanticScene(reopenedProjection, reopened.scenes[chain.rootViewId]).valid, true);
  assert.ok(reopened.scenes[chain.rootViewId].elements.some(el => isPageLegendElement(reopenedProjection, el)), 'retained legend survives round-trip save');
});

test('retained native-guide scenes suppress only :key parts on display while preserving :title/:scope and round-trip validity', async () => {
  for (const name of ['e2', 'pre-e2']) {
    const raw = JSON.parse(readFileSync(new URL(`../fixtures/native-v4/${name}.json`, import.meta.url), 'utf8'));
    const model = parseAndValidate(raw.model);
    const scene = raw.scene;
    assert.ok(scene.elements.some(el => isGuideKeyElement(model, el)), `${name}: has native guide key`);

    const retained = extractRetainedLegend(model, scene.elements);
    const display = filterCanvasLegendElements(model, scene.elements);
    assert.equal(display.some(el => isGuideKeyElement(model, el)), false, `${name}: display omits native guide key`);
    assert.ok(display.some(el => isGuideElement(model, el) && el.id.endsWith(':title')), `${name}: display preserves title`);
    if (scene.elements.some(el => el.id.endsWith(':scope'))) {
      assert.ok(display.some(el => isGuideElement(model, el) && el.id.endsWith(':scope')), `${name}: display preserves scope`);
    }

    const merged = mergeRetainedLegend(model, display, retained);
    assert.deepEqual(merged, scene.elements);
    const roundtripped = await loadBundle(await saveBundle({ model, scene: { ...scene, elements: merged } }));
    assert.equal(inspectSemanticDrift(roundtripped.model, roundtripped.scene).valid, true);
  }
});
