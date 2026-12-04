import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compileDiagramSource, validateDiagramSource } from '../../src/authoring/diagramSource.js';
import { inspectSavedSemanticScene } from '../../src/adapter/semanticAdmission.js';
import { reconcileMapPresentation } from '../../src/adapter/editGeometry.js';
import { projectedModel } from '../../src/chain/projection.js';
import { sceneFor } from './helpers.js';

const source = validateDiagramSource(JSON.parse(await readFile(
  new URL('../fixtures/authoring/diagram-source-c4.map.json', import.meta.url), 'utf8')));
const { model: canonicalModel, chain } = compileDiagramSource({...source, layout: {...source.layout, routing: 'orthogonal'}});
const model = projectedModel(canonicalModel, chain.views[0]);
const mapping = element => element.customData?.locusMap;
const part = (scene, id, role) => scene.elements.find(element => mapping(element)?.semanticId === id && mapping(element).role === role);
const worldPoints = arrow => arrow.points.map(([x, y]) => [arrow.x + x, arrow.y + y]);
function setWorldPoints(arrow, points) {
  [arrow.x, arrow.y] = points[0];
  arrow.points = points.map(([x, y]) => [x - arrow.x, y - arrow.y]);
}

test('greenhouse target-card movement repairs stationary and moved declared ports without weakening admission', () => {
  const before = sceneFor(model), moved = structuredClone(before);
  for (const element of moved.elements.filter(item => mapping(item)?.kind === 'node' && mapping(item).semanticId === 'station')) {
    element.x += 80;
  }
  const incoming = part(moved, 'weather-station', 'arrow'), points = worldPoints(incoming);
  points[0][0] += 13; // SDK 0.18.1 may drift the stationary source endpoint.
  points.at(-1)[0] += 80;
  setWorldPoints(incoming, points);
  moved.elements = reconcileMapPresentation(model, before.elements, moved.elements);

  const arrow = part(moved, 'weather-station', 'arrow');
  const sourceShape = part(moved, 'weather', 'shape'), targetShape = part(moved, 'station', 'shape');
  const repaired = worldPoints(arrow);
  assert.deepEqual(repaired[0], [sourceShape.x + sourceShape.width / 2, sourceShape.y + sourceShape.height]);
  assert.deepEqual(repaired.at(-1), [targetShape.x + targetShape.width / 2, targetShape.y]);
  assert.equal(inspectSavedSemanticScene(model, moved).valid, true);

  const rebound = structuredClone(before), reboundArrow = part(rebound, 'weather-station', 'arrow');
  for (const element of rebound.elements.filter(item => mapping(item)?.kind === 'node' && mapping(item).semanticId === 'station')) {
    element.x += 80;
  }
  reboundArrow.endBinding.elementId = part(rebound, 'rules', 'shape').id;
  const unchanged = reconcileMapPresentation(model, before.elements, rebound.elements);
  assert.strictEqual(unchanged, rebound.elements);
  rebound.elements = unchanged;
  assert.equal(inspectSavedSemanticScene(model, rebound).valid, false);
});
