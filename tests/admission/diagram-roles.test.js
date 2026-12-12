import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { storedDiagram } from '../fixtures/storedDiagram.js';
import { validateDiagramSource } from '../../src/authoring/diagramSource.js';
import { inspectSavedSemanticScene } from '../../src/adapter/semanticAdmission.js';
import { admitDiagramRepairGeometry, reanchorDiagramLabels, reconcileDiagramBindings, reconcileDiagramEndpoints, reconcileDiagramLabels } from '../../src/adapter/relationLabels.js';
import { validateModel } from '../../src/contract/index.js';
import { loadChainBundle, saveChainBundle } from '../../src/bundle/chain.js';
import { canonicalJson, jsonHash } from '../../src/bundle/safety.js';
import { sceneFor } from '../adapter/helpers.js';
import { projectedModel } from '../../src/chain/projection.js';

const source = validateDiagramSource(JSON.parse(await readFile(new URL('../fixtures/authoring/diagram-source-editorial.map.json', import.meta.url), 'utf8')));
const { model: canonicalModel, chain } = storedDiagram(source, 'editorial-v1');
const model = projectedModel(canonicalModel, chain.views[0]);
const viewId = chain.views[0].id;
const mapping = element => element.customData?.locusMap;
const part = (scene, id, role) => scene.elements.find(element => mapping(element)?.semanticId === id && mapping(element).role === role);
const hasDiagnostic = code => error => {
  assert.equal(error?.code, 'SEMANTIC_DRIFT');
  assert(error.diagnostics?.some(diagnostic => diagnostic.code === code), JSON.stringify(error.diagnostics));
  return true;
};

async function assertSaveAndLoadReject(mutator, code) {
  const changed = sceneFor(model);
  mutator(changed);
  await assert.rejects(saveChainBundle({ model: canonicalModel, chain, scenes: { [viewId]: changed } }), hasDiagnostic(code));

  const bundle = JSON.parse(await saveChainBundle({ model: canonicalModel, chain, scenes: { [viewId]: sceneFor(model) } }));
  mutator(bundle.scenes[viewId]);
  bundle.manifest.scenes.find(descriptor => descriptor.viewId === viewId).sha256 = await jsonHash(bundle.scenes[viewId]);
  await assert.rejects(loadChainBundle(canonicalJson(bundle)), hasDiagnostic(code));
}

test('diagram card and grouped relation roles pass shared saved-scene admission', () => {
  const scene = sceneFor(model);
  assert.equal(inspectSavedSemanticScene(model, scene).valid, true);
  assert.deepEqual(part(scene, 'budget', 'shape').groupIds, part(scene, 'budget', 'tag').groupIds);
  assert.deepEqual(part(scene, 'apply-events', 'arrow').groupIds, part(scene, 'apply-events', 'label').groupIds);
  assert.deepEqual(part(scene, 'apply-events', 'arrow').groupIds, part(scene, 'apply-events', 'label-mask').groupIds);
});

test('missing, reassigned or changed card parts and changed relation text fail closed', () => {
  const cases = [
    scene => { part(scene, 'budget', 'tag').isDeleted = true; },
    scene => { part(scene, 'budget', 'technology').groupIds = []; },
    scene => { part(scene, 'budget', 'responsibility').text = 'Changed visible meaning'; },
    scene => { part(scene, 'budget', 'tag').opacity = 0; },
    scene => { part(scene, 'budget', 'technology').opacity = 0; },
    scene => { const label = part(scene, 'apply-events', 'label'); label.text = 'Changed'; label.originalText = 'Changed'; },
    scene => { part(scene, 'apply-events', 'label-mask').x += 100; },
    scene => { part(scene, 'apply-events', 'label').x += 10_000; part(scene, 'apply-events', 'label').y += 10_000; part(scene, 'apply-events', 'label-mask').x += 10_000; part(scene, 'apply-events', 'label-mask').y += 10_000; },
    scene => { part(scene, 'apply-events', 'arrow').points[1][1] += 40; },
  ];
  for (const mutate of cases) {
    const scene = sceneFor(model); mutate(scene);
    assert.equal(inspectSavedSemanticScene(model, scene).valid, false);
  }
});

test('viewer reanchoring repairs a reshaped arrow before saved admission', () => {
  const scene = sceneFor(model), arrow = part(scene, 'apply-events', 'arrow');
  arrow.points[1][1] += 40;
  assert.equal(inspectSavedSemanticScene(model, scene).valid, false);
  scene.elements = reanchorDiagramLabels(scene.elements);
  assert.equal(inspectSavedSemanticScene(model, scene).valid, true);
});

test('direct label movement updates its anchor and mask without snapping back', () => {
  const scene = sceneFor(model), before = scene.elements;
  const oldArrow = part(scene, 'apply-events', 'arrow'), oldLabel = part(scene, 'apply-events', 'label');
  const moved = before.map(element => mapping(element)?.semanticId === 'apply-events' && ['label', 'label-mask'].includes(mapping(element).role)
    ? { ...element, x: element.x + 16 } : element);
  scene.elements = reconcileDiagramLabels(before, moved);
  const arrow = part(scene, 'apply-events', 'arrow'), label = part(scene, 'apply-events', 'label');
  assert.equal(label.x, oldLabel.x + 16);
  assert.notDeepEqual(arrow.customData.locusMapLabelAnchor, oldArrow.customData.locusMapLabelAnchor);
  assert.equal(inspectSavedSemanticScene(model, scene).valid, true);
});

test('new-profile card movement restores declared ports before saved admission', () => {
  const before = sceneFor(model), moved = structuredClone(before);
  for (const element of moved.elements.filter(item => mapping(item)?.kind === 'node' && mapping(item).semanticId === 'budget')) {
    element.x += 24; element.y += 12;
  }
  moved.elements = reconcileDiagramEndpoints(model, before.elements, moved.elements);
  moved.elements = reanchorDiagramLabels(moved.elements);
  assert.equal(inspectSavedSemanticScene(model, moved).valid, true);
});

test('label reanchoring keeps a moved-card relation farther from foreign routes', async () => {
  const gridSource = validateDiagramSource(JSON.parse(await readFile(new URL('../fixtures/authoring/diagram-source-editorial-grid.map.json', import.meta.url), 'utf8')));
  const { model: gridRoot, chain: gridChain } = storedDiagram(gridSource, 'editorial-v1');
  const gridModel = projectedModel(gridRoot, gridChain.views[0]), before = sceneFor(gridModel), moved = structuredClone(before);
  for (const element of moved.elements.filter(item => mapping(item)?.kind === 'node' && mapping(item).semanticId === 'budget')) {
    element.x += 55; element.y += 35;
  }
  moved.elements = reconcileDiagramEndpoints(gridModel, before.elements, moved.elements);
  moved.elements = reconcileDiagramLabels(before.elements, moved.elements);
  assert.equal(inspectSavedSemanticScene(gridModel, moved).diagnostics.some(diagnostic => diagnostic.code === 'EDGE_LABEL_ASSOCIATION_CHANGED'), false);
});

test('card movement preserves admitted interior and opposite-end route points', () => {
  const before = sceneFor(model), reshaped = structuredClone(before), reshapedArrow = part(reshaped, 'apply-events', 'arrow');
  reshapedArrow.points[1][1] += 10;
  reshaped.elements = reanchorDiagramLabels(reshaped.elements);
  assert.equal(inspectSavedSemanticScene(model, reshaped).valid, true);
  const preservedPrefix = reshapedArrow.points.slice(0, 2).map(([x, y]) => [reshapedArrow.x + x, reshapedArrow.y + y]);

  const moved = structuredClone(reshaped);
  for (const element of moved.elements.filter(item => mapping(item)?.kind === 'node' && mapping(item).semanticId === 'budget')) {
    element.x += 24; element.y += 12;
  }
  assert.equal(admitDiagramRepairGeometry(model, reshaped.elements, moved.elements), true);
  moved.elements = reconcileDiagramEndpoints(model, reshaped.elements, moved.elements);
  moved.elements = reanchorDiagramLabels(moved.elements);
  const movedArrow = part(moved, 'apply-events', 'arrow');
  assert.deepEqual(movedArrow.points.slice(0, 2).map(([x, y]) => [movedArrow.x + x, movedArrow.y + y]), preservedPrefix);
  assert.equal(inspectSavedSemanticScene(model, moved).valid, true);
});

test('reversed incoming geometry is refused before card-move repair', () => {
  const before = sceneFor(model), changed = structuredClone(before), arrow = part(changed, 'apply-events', 'arrow');
  const reversed = arrow.points.map(([x, y]) => [arrow.x + x, arrow.y + y]).reverse();
  [arrow.x, arrow.y] = reversed[0];
  arrow.points = reversed.map(([x, y]) => [x - arrow.x, y - arrow.y]);
  for (const element of changed.elements.filter(item => mapping(item)?.kind === 'node' && mapping(item).semanticId === 'budget')) {
    element.x += 24; element.y += 12;
  }
  const incomingPoints = structuredClone(arrow.points);
  assert.equal(inspectSavedSemanticScene(model, changed).valid, false);
  assert.equal(admitDiagramRepairGeometry(model, before.elements, changed.elements), false);
  changed.elements = reconcileDiagramEndpoints(model, before.elements, changed.elements);
  assert.deepEqual(part(changed, 'apply-events', 'arrow').points, incomingPoints);
  assert.equal(inspectSavedSemanticScene(model, changed).valid, false);

  const mirrored = structuredClone(before), mirroredArrow = part(mirrored, 'apply-events', 'arrow');
  const original = mirroredArrow.points.map(([x, y]) => [mirroredArrow.x + x, mirroredArrow.y + y]);
  const dx = original[0][0] - original.at(-1)[0], dy = original[0][1] - original.at(-1)[1];
  const reversedMirror = [...original].reverse();
  [mirroredArrow.x, mirroredArrow.y] = reversedMirror[0];
  mirroredArrow.points = reversedMirror.map(([x, y]) => [x - mirroredArrow.x, y - mirroredArrow.y]);
  for (const element of mirrored.elements.filter(item => mapping(item)?.kind === 'node' && mapping(item).semanticId === 'budget')) {
    element.x += dx; element.y += dy;
  }
  const mirroredPoints = structuredClone(mirroredArrow.points);
  assert.equal(admitDiagramRepairGeometry(model, before.elements, mirrored.elements), false);
  mirrored.elements = reconcileDiagramEndpoints(model, before.elements, mirrored.elements);
  assert.deepEqual(part(mirrored, 'apply-events', 'arrow').points, mirroredPoints);
});

test('interior route edits restore only spurious text-tier endpoint bindings', () => {
  const before = sceneFor(model), changed = structuredClone(before);
  const arrow = part(changed, 'apply-events', 'arrow'), targetShape = part(changed, 'budget', 'shape');
  const targetText = part(changed, 'budget', 'responsibility');
  arrow.points[1][1] += 10;
  arrow.endBinding = { ...arrow.endBinding, elementId: targetText.id };
  targetShape.boundElements = targetShape.boundElements.filter(item => item.id !== arrow.id);
  targetText.boundElements = [{ id: arrow.id, type: 'arrow' }];
  changed.elements = reconcileDiagramBindings(model, before.elements, changed.elements);
  changed.elements = reanchorDiagramLabels(changed.elements);
  assert.equal(inspectSavedSemanticScene(model, changed).valid, true);

  const reconnected = structuredClone(before), foreignArrow = part(reconnected, 'apply-events', 'arrow');
  foreignArrow.points.at(-1)[0] += 100;
  foreignArrow.endBinding = { ...foreignArrow.endBinding, elementId: part(reconnected, 'station', 'shape').id };
  reconnected.elements = reconcileDiagramBindings(model, before.elements, reconnected.elements);
  assert.equal(inspectSavedSemanticScene(model, reconnected).valid, false);

  for (const mutate of [
    scene => { const candidate = part(scene, 'apply-events', 'arrow'); [candidate.startBinding, candidate.endBinding] = [candidate.endBinding, candidate.startBinding]; },
    scene => { part(scene, 'apply-events', 'arrow').endBinding.elementId = part(scene, 'station', 'shape').id; },
    scene => { delete part(scene, 'apply-events', 'arrow').endBinding; },
  ]) {
    const candidate = structuredClone(before); mutate(candidate);
    candidate.elements = reconcileDiagramBindings(model, before.elements, candidate.elements);
    assert.equal(inspectSavedSemanticScene(model, candidate).valid, false);
  }
});

test('malformed diagram arrow points return diagnostics instead of throwing', () => {
  for (const points of [null, [null], Array.from({ length: 257 }, (_, index) => [index, 0])]) {
    const scene = sceneFor(model); part(scene, 'apply-events', 'arrow').points = points;
    assert.doesNotThrow(() => inspectSavedSemanticScene(model, scene));
    assert.equal(inspectSavedSemanticScene(model, scene).valid, false);
  }
});

test('missing diagram label anchor returns diagnostics instead of throwing', () => {
  const scene = sceneFor(model), arrow = part(scene, 'apply-events', 'arrow');
  delete arrow.customData.locusMapLabelAnchor;
  assert.doesNotThrow(() => inspectSavedSemanticScene(model, scene));
  const result = inspectSavedSemanticScene(model, scene);
  assert.equal(result.valid, false);
  assert(result.diagnostics.some(diagnostic => diagnostic.code === 'EDGE_LABEL_ANCHOR_CHANGED'));
});

test('model-side presentation rejects external accent, empty visible label and duplicate size owner', () => {
  for (const mutate of [
    candidate => { candidate.layout.presentation.accent = 'station'; },
    candidate => { candidate.edges[0].label = ''; candidate.layout.presentation.relations[candidate.edges[0].id].display = true; },
    candidate => { candidate.nodes[0].technical.size = 'wide'; },
  ]) {
    const candidate = structuredClone(model); mutate(candidate);
    assert.equal(validateModel(candidate).valid, false);
  }
});

test('hidden-label relations reject inserted mapped label text', () => {
  const scene = sceneFor(model), arrow = part(scene, 'station-reader', 'arrow');
  scene.elements.push({ ...structuredClone(part(scene, 'apply-events', 'label')),
    id: 'lm:edge:station-reader:label', groupIds: [...arrow.groupIds],
    text: 'invented', originalText: 'invented', customData: { locusMap: { ...mapping(arrow), role: 'label' } } });
  const result = inspectSavedSemanticScene(model, scene);
  assert.equal(result.valid, false);
  assert(result.diagnostics.some(diagnostic => diagnostic.code === 'UNEXPECTED_EDGE_LABEL'));
});

test('effective visibility and paint order fail closed on both save and load', async () => {
  const interposeForeignFill = (scene, budgetNameColor) => {
    const budgetName = part(scene, 'budget', 'name');
    // Isolate paint-order admission from the separate card-move corridor contract.
    const width = budgetName.width + 20, height = budgetName.height + 20;
    const fill = {id:'annotation:foreign-name-fill',type:'line',x:budgetName.x-10,y:budgetName.y-10,
      width,height,points:[[0,0],[width,0],[width,height],[0,height],[0,0]],angle:0,
      opacity:100,roughness:0,strokeWidth:1,strokeStyle:'solid',fillStyle:'solid',
      backgroundColor:'#1f2937',strokeColor:'#1f2937',roundness:null,groupIds:[],boundElements:null,link:null};
    budgetName.strokeColor = budgetNameColor;
    scene.elements.splice(scene.elements.indexOf(budgetName), 0, fill);
  };
  const appendLineCover = (scene, closed) => {
    const name = part(scene, 'budget', 'name'), cover = structuredClone(part(scene, 'budget', 'shape'));
    Object.assign(cover, {
      id: `annotation:${closed ? 'closed' : 'open'}-name-cover`, type: 'line', x: name.x, y: name.y, width: name.width, height: name.height,
      points: closed ? [[0, 0], [name.width, 0], [name.width, name.height], [0, name.height], [0, 0]] : [[0, 0], [name.width, name.height]],
      backgroundColor: name.strokeColor, strokeColor: name.strokeColor, groupIds: [], boundElements: null, roundness: null,
    });
    delete cover.customData;
    scene.elements.push(cover);
  };
  const cases = [
    ['NODE_PART_HIDDEN', scene => { part(scene, 'budget', 'tag').strokeColor = 'transparent'; }],
    ['NODE_PART_HIDDEN', scene => { part(scene, 'budget', 'technology').strokeColor = '#00000000'; }],
    ['NODE_PART_HIDDEN', scene => {
      const tag = part(scene, 'budget', 'tag'), shape = part(scene, 'budget', 'shape');
      scene.elements.splice(scene.elements.indexOf(tag), 1);
      scene.elements.splice(scene.elements.indexOf(shape), 0, tag);
    }],
    ['EDGE_HIDDEN', scene => { part(scene, 'apply-events', 'arrow').strokeColor = '#00000000'; }],
    ['EDGE_LABEL_HIDDEN', scene => { part(scene, 'apply-events', 'label').strokeColor = 'transparent'; }],
    ['NODE_PART_HIDDEN', scene => { part(scene, 'budget', 'name').strokeColor = part(scene, 'budget', 'shape').backgroundColor; }],
    ['NODE_PART_HIDDEN', scene => { part(scene, 'budget', 'name').strokeColor = '#00000001'; }],
    ['EDGE_LABEL_HIDDEN', scene => { part(scene, 'apply-events', 'label').strokeColor = part(scene, 'apply-events', 'label-mask').backgroundColor; }],
    ['EDGE_LABEL_HIDDEN', scene => { part(scene, 'apply-events', 'label').strokeColor = '#00000001'; }],
    ['NODE_PART_HIDDEN', scene => { interposeForeignFill(scene, '#1f2937'); }],
    ['NODE_PART_HIDDEN', scene => { appendLineCover(scene, true); }],
    ['EDGE_LABEL_MASK_CHANGED', scene => { part(scene, 'apply-events', 'label-mask').backgroundColor = '#ffffff00'; }],
  ];
  for (const [code, mutate] of cases) await assertSaveAndLoadReject(mutate, code);

  const permitted = sceneFor(model);
  const shape = part(permitted, 'scheduler', 'shape');
  shape.backgroundColor = 'transparent';
  assert.equal(inspectSavedSemanticScene(model, permitted).valid, true, 'A visible card outline remains a permitted whole-card style.');

  const restyled = sceneFor(model);
  part(restyled, 'scheduler', 'shape').backgroundColor = '#1f2937';
  for (const role of ['tag', 'name', 'technology', 'responsibility']) part(restyled, 'scheduler', role).strokeColor = '#ffffff';
  assert.equal(inspectSavedSemanticScene(model, restyled).valid, true, 'Whole-card styling remains permitted when every text tier preserves contrast.');

  const interposed = sceneFor(model);
  interposeForeignFill(interposed, '#ffffff');
  assert.equal(inspectSavedSemanticScene(model, interposed).valid, true, 'Text may use a foreign interposed fill when it contrasts with the actual last paint.');

  const openLine = sceneFor(model);
  appendLineCover(openLine, false);
  assert.equal(inspectSavedSemanticScene(model, openLine).valid, true, 'An open Excalidraw line does not paint its background fill.');
  await assert.doesNotReject(async () => loadChainBundle(await saveChainBundle({ model: canonicalModel, chain, scenes: { [viewId]: openLine } })));
});

test('painted relation direction, angle, label mask and coverage fail closed', async () => {
  await assertSaveAndLoadReject(scene => {
    const arrow = part(scene, 'apply-events', 'arrow');
    const reversed = arrow.points.map(([x, y]) => [arrow.x + x, arrow.y + y]).reverse();
    [arrow.x, arrow.y] = reversed[0];
    arrow.points = reversed.map(([x, y]) => [x - arrow.x, y - arrow.y]);
  }, 'EDGE_DIRECTION_CHANGED');
  await assertSaveAndLoadReject(scene => { part(scene, 'apply-events', 'arrow').angle = Math.PI; }, 'EDGE_DIRECTION_CHANGED');
  await assertSaveAndLoadReject(scene => { part(scene, 'apply-events', 'label-mask').angle = 0.1; }, 'EDGE_LABEL_MASK_CHANGED');
  await assertSaveAndLoadReject(scene => {
    const mask = part(scene, 'apply-events', 'label-mask'), label = part(scene, 'apply-events', 'label');
    Object.assign(mask, { x: label.x, y: label.y, width: label.width, height: label.height });
  }, 'EDGE_LABEL_MASK_CHANGED');
});
