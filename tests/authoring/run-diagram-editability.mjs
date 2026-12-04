import assert from 'node:assert/strict';
import { parseArgs } from 'node:util';
import { readFile, writeFile } from 'node:fs/promises';
import { loadChainBundle, saveChainBundle } from '../../src/bundle/chain.js';
import { reanchorDiagramLabels, reconcileDiagramEndpoints, reconcileDiagramLabels } from '../../src/adapter/relationLabels.js';

const { values } = parseArgs({ options: { bundle: { type: 'string' }, out: { type: 'string' } } });
if (!values.bundle || !values.out) throw new Error('Usage: node tests/authoring/run-diagram-editability.mjs --bundle FILE --out FILE');
const loaded = await loadChainBundle(await readFile(values.bundle, 'utf8'));
const viewId = loaded.chain.rootViewId, original = loaded.scenes[viewId], moved = structuredClone(original);
const mapping = element => element.customData?.locusMap;
const nodeId = loaded.model.nodes.find(node => node.id === 'budget')?.id ?? loaded.model.nodes[0].id;
const edge = loaded.model.edges.find(item => moved.elements.some(element => mapping(element)?.kind === 'edge'
  && mapping(element).semanticId === item.id && mapping(element).role === 'label')
  && moved.elements.some(element => mapping(element)?.semanticId === item.id && mapping(element).role === 'arrow' && element.points.length > 2));
assert(edge, 'Fixture needs one visible relation label.');
const nodeParts = moved.elements.filter(element => mapping(element)?.kind === 'node' && mapping(element).semanticId === nodeId);
let edgeParts = moved.elements.filter(element => mapping(element)?.kind === 'edge' && mapping(element).semanticId === edge.id);
assert(nodeParts.length >= 2 && edgeParts.some(element => mapping(element).role === 'label'));
for (const element of nodeParts) { element.x += 24; element.y += 12; }
moved.elements = reconcileDiagramEndpoints(loaded.model, original.elements, moved.elements);
moved.elements = reanchorDiagramLabels(moved.elements);
const movedArrow = moved.elements.find(element => mapping(element)?.semanticId === edge.id && mapping(element).role === 'arrow');
const originalArrowPoints = structuredClone(movedArrow.points);
for (let index = 1; index < movedArrow.points.length - 1; index += 1) {
  movedArrow.points[index][0] += 18;
  movedArrow.points[index][1] += 10;
}
moved.elements = reanchorDiagramLabels(moved.elements);
edgeParts = moved.elements.filter(element => mapping(element)?.kind === 'edge' && mapping(element).semanticId === edge.id);
const savedText = await saveChainBundle({ model: loaded.model, chain: loaded.chain, scenes: { [viewId]: moved }, baselineScenes: { [viewId]: original } });
const reopened = await loadChainBundle(savedText), reopenedScene = reopened.scenes[viewId];
for (const before of nodeParts) {
  const after = reopenedScene.elements.find(element => element.id === before.id);
  assert.deepEqual([after.x, after.y], [before.x, before.y]);
}
const reopenedArrow = reopenedScene.elements.find(element => element.id === movedArrow.id);
assert.deepEqual(reopenedArrow.points, movedArrow.points);
assert.notDeepEqual(reopenedArrow.points, originalArrowPoints);
for (const before of edgeParts.filter(element => mapping(element).role !== 'arrow')) assert.deepEqual(
  [reopenedScene.elements.find(element => element.id === before.id).x, reopenedScene.elements.find(element => element.id === before.id).y],
  [before.x, before.y],
);
const label = edgeParts.find(element => mapping(element).role === 'label');
const changed = structuredClone(reopenedScene), changedLabel = changed.elements.find(element => element.id === label.id);
changedLabel.text = 'Changed relation meaning'; changedLabel.originalText = changedLabel.text;
let refusal;
try { await saveChainBundle({ model: reopened.model, chain: reopened.chain, scenes: { [viewId]: changed }, baselineScenes: { [viewId]: reopenedScene } }); }
catch (error) { refusal = error; }
assert.equal(refusal?.code, 'SEMANTIC_DRIFT');
assert(refusal.diagnostics.some(diagnostic => diagnostic.code === 'EDGE_LABEL_CHANGED'));
const directMoved = structuredClone(reopenedScene), directLabel = directMoved.elements.find(element => element.id === label.id);
const directMask = directMoved.elements.find(element => mapping(element)?.semanticId === edge.id && mapping(element).role === 'label-mask');
const directArrow = directMoved.elements.find(element => mapping(element)?.semanticId === edge.id && mapping(element).role === 'arrow');
const originalAnchor = structuredClone(directArrow.customData.locusMapLabelAnchor);
directLabel.y -= 12; directMask.y -= 12;
directMoved.elements = reconcileDiagramLabels(reopenedScene.elements, directMoved.elements);
const anchoredArrow = directMoved.elements.find(element => element.id === directArrow.id);
assert.notDeepEqual(anchoredArrow.customData.locusMapLabelAnchor, originalAnchor);
const directText = await saveChainBundle({ model: reopened.model, chain: reopened.chain, scenes: { [viewId]: directMoved }, baselineScenes: { [viewId]: reopenedScene } });
const directReload = await loadChainBundle(directText), directReloadLabel = directReload.scenes[viewId].elements.find(element => element.id === label.id);
assert.equal(directReloadLabel.y, directLabel.y);
async function refusedMutation(mutate, diagnosticCode) {
  const candidate = structuredClone(reopenedScene);
  mutate(candidate);
  let error;
  try { await saveChainBundle({ model: reopened.model, chain: reopened.chain, scenes: { [viewId]: candidate }, baselineScenes: { [viewId]: reopenedScene } }); }
  catch (failure) { error = failure; }
  assert.equal(error?.code, 'SEMANTIC_DRIFT');
  assert(error.diagnostics.some(diagnostic => diagnostic.code === diagnosticCode));
}
await refusedMutation(scene => { scene.elements.find(element => mapping(element)?.semanticId === nodeId && mapping(element).role === 'tag').opacity = 0; }, 'NODE_PART_HIDDEN');
await refusedMutation(scene => {
  for (const element of scene.elements.filter(item => mapping(item)?.semanticId === edge.id && ['label', 'label-mask'].includes(mapping(item).role))) { element.x += 10_000; element.y += 10_000; }
}, 'EDGE_LABEL_ANCHOR_CHANGED');
await refusedMutation(scene => { scene.elements.find(element => mapping(element)?.semanticId === edge.id && mapping(element).role === 'arrow').points[1][1] += 40; }, 'EDGE_LABEL_ANCHOR_CHANGED');
const hidden = loaded.model.edges.filter(item => !moved.elements.some(element => mapping(element)?.kind === 'edge'
  && mapping(element).semanticId === item.id && mapping(element).role === 'label'));
const emptyBodies = loaded.model.nodes.filter(node => !node.technical.responsibility);
const result = { ok: true, nodeId, edgeId: edge.id, nodeParts: nodeParts.map(element => mapping(element).role),
  edgeParts: edgeParts.map(element => mapping(element).role), cardMovePersisted: true, labelledArrowMovePersisted: true,
  labelStayedGrouped: edgeParts.every(element => element.groupIds?.includes(edgeParts[0].groupIds[0])),
  labelTextEditRefused: true, directLabelAnchorPersisted: true, hiddenPartRefused: true, detachedLabelRefused: true, staleAnchorRefused: true,
  hiddenRelationsWithoutLabels: hidden.map(item => item.id), emptyBodiesWithoutResponsibilityTier: emptyBodies.map(item => item.id) };
await writeFile(values.out, `${JSON.stringify(result, null, 2)}\n`);
console.log(JSON.stringify(result));
