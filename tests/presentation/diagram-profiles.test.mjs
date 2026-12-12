import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compileDiagramSource, validateDiagramSource } from '../../src/authoring/diagramSource.js';
import { storedDiagram } from '../fixtures/storedDiagram.js';
import { semanticElementId } from '../../src/adapter/identity.js';
import { sceneFor } from '../adapter/helpers.js';
import { createSceneSkeleton } from '../../src/adapter/skeleton.js';
import { inspectSavedSemanticScene } from '../../src/adapter/semanticAdmission.js';
import { validateModel } from '../../src/contract/index.js';
import { reanchorDiagramLabels, reconcileDiagramEndpoints } from '../../src/adapter/relationLabels.js';
import { inspectLayout } from '../../src/adapter/layoutDiagnostics.js';
import { layoutEngines } from '../setup.mjs';

const read = async name => {
  const source = JSON.parse(await readFile(new URL(`../fixtures/authoring/diagram-source-${name}.map.json`, import.meta.url), 'utf8'));
  source.layout.routing ??= 'orthogonal'; // Profile and endpoint tests retain their original geometry.
  return validateDiagramSource(source);
};
const mapping = element => element.customData?.locusMap;
const role = (scene, kind, id) => scene.elements.filter(element => mapping(element)?.role === kind
  && (id === undefined || mapping(element).semanticId === id));

test('C4 profile owns compact tiers, external-store cylinder and filled relation triangles', async () => {
  const { model } = compileDiagramSource(await read('c4')), scene = sceneFor(model);
  assert.equal(model.presentationProfile, 'c4-reference-v1');
  assert.equal(role(scene, 'tag').length, 0, 'tag:null suppresses the C4 tag tier');
  assert.equal(role(scene, 'technology').length, 10);
  assert.equal(role(scene, 'card-cap', 'files').length, 1);
  assert.equal(role(scene, 'card-outline', 'files').length, 1);
  assert.equal(role(scene, 'shape', 'files')[0].backgroundColor, 'transparent');
  assert(scene.elements.filter(element => mapping(element)?.kind === 'edge' && mapping(element).role === 'arrow')
    .every(element => element.endArrowhead === 'triangle'));
});

test('editorial profile owns accent, tag outlines, empty tiers and hidden labels', async () => {
  const { model } = storedDiagram(await read('editorial'), 'editorial-v1'), scene = sceneFor(model);
  assert.equal(model.presentationProfile, 'editorial-v1');
  assert.equal(role(scene, 'tag-shape').length, model.nodes.length);
  assert.equal(role(scene, 'shape', 'budget')[0].backgroundColor, '#F8ECE8');
  for (const id of ['rules', 'kernel', 'files']) assert.equal(role(scene, 'responsibility', id).length, 0);
  for (const id of ['station-reader', 'reader-scheduler', 'scheduler-budget', 'budget-sender', 'sender-valves', 'valve-events']) {
    assert.equal(role(scene, 'label', id).length, 0);
    assert.equal(role(scene, 'label-mask', id).length, 0);
  }
  const labelled = role(scene, 'label');
  assert.equal(labelled.length, 5);
  assert(labelled.every(element => element.containerId == null && element.groupIds.length === 1));
  assert.equal(scene.elements.find(element => element.id === semanticElementId('edge', 'valve-events', 'arrow')).strokeStyle, 'dashed');
  assert.equal(scene.elements.find(element => element.id === semanticElementId('edge', 'station-reader', 'arrow')).strokeColor, '#2E5AA8');
});

test('editorial person glyph shares the tag row without covering painted copy', async () => {
  const source = structuredClone(await read('editorial'));
  source.nodes.find(node => node.id === 'budget').kind = 'person';
  const { model } = storedDiagram(source, 'editorial-v1'), scene = sceneFor(model);
  assert.equal(inspectLayout(scene.elements).counts.glyphTextOverlaps, 0);
  const glyph = role(scene, 'icon-body', 'budget')[0];
  const tag = role(scene, 'tag', 'budget')[0];
  assert(glyph.x + glyph.width < tag.x + tag.width);
  assert(tag.x >= glyph.x + glyph.width);
});

test('conditions stay in the model and Inspector copy, never in visible relation labels', async () => {
  const source = structuredClone(await read('details'));
  source.relations[0].condition = 'only after admission';
  const { model } = compileDiagramSource(validateDiagramSource(source)), scene = sceneFor(model);
  const label = role(scene, 'label', 'submit')[0];
  assert.equal(model.edges[0].condition, 'only after admission');
  assert.equal(label.originalText.includes('only after admission'), false);
  assert.equal(label.text.includes('only after admission'), false);
});

test('one-sided ports are honoured and nodeSizes is the only card-width owner', async () => {
  const source = structuredClone(await read('details'));
  source.relations = [{ ...source.relations[0], label: '', technology: '', displayLabel: false,
    ports: { from: { side: 'top', at: 0.1 } } }];
  source.nodes[0].size = 'wide';
  const { model } = compileDiagramSource(validateDiagramSource(source));
  assert.equal(Object.hasOwn(model.nodes[0].technical, 'size'), false);
  const scene = createSceneSkeleton(model, layoutEngines);
  const gateway = role({ elements: scene }, 'shape', 'gateway')[0];
  const arrow = role({ elements: scene }, 'arrow', 'submit')[0];
  assert.equal(gateway.width, 320);
  assert.deepEqual([arrow.x + arrow.points[0][0], arrow.y + arrow.points[0][1]], [gateway.x + gateway.width * 0.1, gateway.y]);
});

test('ported relations prefer a clear straight segment and a compact same-side U', async () => {
  const base = structuredClone(await read('details'));
  base.relations = [{ ...base.relations[0], label: '', technology: '', displayLabel: false,
    ports: { from: { side: 'bottom', at: 0.33 }, to: { side: 'top', at: 0.33 } } }];
  base.layout.positions = { gateway: { x: 80, y: 80 }, processor: { x: 80, y: 320 } };
  const straightModel = compileDiagramSource(validateDiagramSource(base)).model;
  const straight = role(sceneFor(straightModel), 'arrow', 'submit')[0];
  const straightPoints = straight.points.map(([x, y]) => [straight.x + x, straight.y + y]);
  assert.equal(straightPoints.length, 2);
  assert.equal(straightPoints[0][0], straightPoints[1][0]);

  const editorial = structuredClone(base);
  editorial.profile = 'editorial-v1'; editorial.accent = 'processor';
  editorial.layout.positions = { gateway: { x: 80, y: 100 }, processor: { x: 460, y: 100 } };
  editorial.relations[0].ports = { from: { side: 'bottom', at: 0.33 }, to: { side: 'bottom', at: 0.67 } };
  const uModel = storedDiagram(editorial).model;
  const u = role(sceneFor(uModel), 'arrow', 'submit')[0];
  const points = u.points.map(([x, y]) => [u.x + x, u.y + y]);
  assert(points.length >= 4 && points.length <= 6);
  assert(points[1][1] > points[0][1] && points.at(-2)[1] > points.at(-1)[1]);
  assert.equal(points[0][0], points[1][0]);
  assert.equal(points.at(-2)[0], points.at(-1)[0]);
  const length = points.slice(1).reduce((sum, point, i) => sum + Math.hypot(point[0] - points[i][0], point[1] - points[i][1]), 0);
  const oldBay = Math.max(points[0][1], points.at(-1)[1]) + 40;
  const oldLength = oldBay - points[0][1] + Math.abs(points.at(-1)[0] - points[0][0]) + oldBay - points.at(-1)[1];
  assert(length <= oldLength);

});

test('auto label placement still validates declared relation ports', async () => {
  const { model } = compileDiagramSource(await read('details'));
  const candidate = structuredClone(model), presentation = candidate.layout.presentation.relations.submit;
  presentation.labelPosition = 'auto';
  presentation.ports.from = { side: 'diagonal', at: 99 };
  assert.equal(validateModel(candidate).valid, false);
});

test('details route stays outside endpoint cards and the former inward approach is rejected', async () => {
  const fixed = await read('details'), admitted = compileDiagramSource(fixed).model;
  assert.equal(inspectSavedSemanticScene(admitted, sceneFor(admitted)).valid, true);

  const crossed = structuredClone(fixed);
  crossed.relations.find(relation => relation.id === 'result').route.waypoints = [{ x: 360, y: 310 }, { x: 180, y: 310 }];
  const { model } = compileDiagramSource(validateDiagramSource(crossed));
  const result = inspectSavedSemanticScene(model, sceneFor(model));
  assert.equal(result.valid, false);
  assert(result.diagnostics.some(diagnostic => diagnostic.code === 'ENDPOINT_CARD_CROSSING'));
  assert(result.diagnostics.some(diagnostic => diagnostic.code === 'ENDPOINT_TEXT_CROSSING'));
});

test('moving the details gateway keeps waypoint approaches outside its new boundary', async () => {
  const { model } = compileDiagramSource(await read('details'));
  const before = sceneFor(model);
  for (const [dx, dy] of [[24, 12], [400, 100]]) {
    const moved = structuredClone(before);
    for (const element of moved.elements.filter(item => mapping(item)?.kind === 'node' && mapping(item).semanticId === 'gateway')) {
      element.x += dx; element.y += dy;
    }
    moved.elements = reconcileDiagramEndpoints(model, before.elements, moved.elements);
    moved.elements = reanchorDiagramLabels(moved.elements);
    const result = inspectSavedSemanticScene(model, moved);
    if (dx === 24) assert.equal(result.valid, true, `${dx},${dy}`);
    else assert.equal(result.diagnostics.some(diagnostic => ['ENDPOINT_CARD_CROSSING', 'ENDPOINT_TEXT_CROSSING'].includes(diagnostic.code)), false, `${dx},${dy}`);
  }
});

test('editorial keeps budget-kernel on the right side with an admitted label slot', async () => {
  const source = await read('editorial'), relation = source.relations.find(item => item.id === 'budget-kernel');
  assert.equal(relation.labelPosition.side, 'right');
  const { model } = storedDiagram(source, 'editorial-v1'), scene = sceneFor(model);
  assert.equal(inspectSavedSemanticScene(model, scene).valid, true);
  assert.equal(role(scene, 'arrow', 'budget-kernel')[0].customData.locusMapLabelAnchor.side, 'right');
});
