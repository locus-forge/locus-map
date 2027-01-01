import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { reconcileMapPresentation } from '../../src/adapter/editGeometry.js';
import { loadChainBundle, saveChainBundle } from '../../src/bundle/chain.js';
import { createSceneSkeleton, inspectSavedSemanticScene, projectView } from '../../src/adapter/index.js';
import { validateModel } from '../../src/contract/index.js';
import { nativeTextWidth } from '../../src/adapter/cards/text.js';
import { syntheticChain, syntheticModel } from '../chain/fixtures.js';
import { sceneFor } from './helpers.js';
import { layoutEngines } from '../setup.mjs';

const acceptedModel = JSON.parse(await readFile(new URL('../fixtures/chain/model.json', import.meta.url), 'utf8'));
const acceptedChain = JSON.parse(await readFile(new URL('../fixtures/chain/chain.json', import.meta.url), 'utf8'));
test('every contract view projects to a valid family-specific sub-model', () => {
  for (const view of acceptedChain.views) {
    const projected = projectView(acceptedModel, acceptedChain, view.id);
    assert.equal(validateModel(projected).valid, true, view.id);
    assert.equal(projected.layout.family, view.family);
    assert.deepEqual(projected.layout, { ...(view.layout || {}), family: view.family });
    assert.equal(projected.title, view.title);
    assert.equal(projected.description, view.question);
    assert.deepEqual(projected.nodes.map(node => node.id), acceptedModel.nodes.filter(node => view.nodeIds.includes(node.id)).map(node => node.id));
    assert.deepEqual(projected.edges.map(edge => edge.id), acceptedModel.edges.filter(edge => view.edgeIds.includes(edge.id)).map(edge => edge.id));
  }
});

test('every contract view builds a presentation skeleton', () => {
  // Contract validation does not run presentation-role checks; the skeleton does.
  assert.doesNotThrow(() => createSceneSkeleton(acceptedModel, layoutEngines));
  for (const view of acceptedChain.views) {
    assert.doesNotThrow(() => createSceneSkeleton(projectView(acceptedModel, acceptedChain, view.id), layoutEngines), view.id);
  }
});

test('projection includes only evidence cited by selected nodes and edges', () => {
  const model = structuredClone(acceptedModel);
  model.evidence = { inside: {state:'missing',reason:'Contract'}, outside: {state:'missing',reason:'Outside this view'} };
  model.nodes.find(n=>n.id==='api').evidence=['inside']; model.nodes.find(n=>n.id==='actor').evidence=['outside'];
  const view = acceptedChain.views.find(candidate => candidate.id === 'support-components');
  const projected = projectView(model, acceptedChain, view.id);
  const expected = new Set([...projected.nodes, ...projected.edges].flatMap(item => item.evidence));
  assert.deepEqual(new Set(Object.keys(projected.evidence)), expected);
  assert.equal(projected.nodes.some(node => node.id === 'actor'), false);
  assert.equal(projected.edges.some(edge => edge.id === 'message-api'), false);
});

test('synthetic component and sequence projections use the same generic adapter', () => {
  const model = syntheticModel(), chain = syntheticChain();
  for (const id of ['support-components', 'request-sequence']) {
    const projected = projectView(model, chain, id);
    assert.equal(validateModel(projected).valid, true);
    assert.deepEqual(new Set(projected.nodes.map(node => node.id)), new Set(chain.views.find(view => view.id === id).nodeIds));
  }
});

test('unknown view IDs fail closed', () => {
  assert.throws(() => projectView(syntheticModel(), syntheticChain(), 'missing-view'), error => error.code === 'UNKNOWN_VIEW');
});

test('new sequence labels clear participant lifelines and adjacent messages without changing their endpoints or text', () => {
  const model=projectView(acceptedModel,acceptedChain,'request-sequence');
  const skeleton=createSceneSkeleton(model,layoutEngines);
  const lifelines=skeleton.filter(e=>e.customData?.locusMap?.role==='lifeline');
  const messages=skeleton.filter(e=>e.customData?.locusMap?.kind==='edge' && e.customData.locusMap.role==='arrow');
  const boxes=[];
  for(const message of messages) {
    const edge=model.edges.find(e=>e.id===message.customData.locusMap.semanticId);
    const start=lifelines.find(e=>e.customData.locusMap.semanticId===edge.from);
    const end=lifelines.find(e=>e.customData.locusMap.semanticId===edge.to);
    assert.equal(message.x,start.x+1);
    assert.equal(message.x+message.points.at(-1)[0],end.x+1);
    assert.ok(message.points.every(p=>p[1]===0),'message path stays straight');
    const mid=message.points.length%2===1
      ? message.points[Math.floor(message.points.length/2)][0]
      : (message.points[message.points.length/2-1][0]+message.points[message.points.length/2][0])/2;
    const centerX=message.x+mid;
    const lines=message.label.text.split('\n');
    const width=Math.max(...lines.map(line=>nativeTextWidth(line,message.label.fontSize)));
    const height=lines.length*message.label.fontSize*1.25;
    const box={left:centerX-width/2,right:centerX+width/2,top:message.y-height/2,bottom:message.y+height/2};
    assert.ok(lifelines.every(l=>l.x+1<box.left-8 || l.x+1>box.right+8),edge.id+' intersects a lifeline');
    assert.equal(message.label.text.replace(/\s+/gu,' '),message.label.originalText.replace(/\s+/gu,' '));
    assert.ok(boxes.every(previous=>previous.bottom<box.top-8),edge.id+' intersects an earlier message');
    boxes.push(box);
  }
});

test('ArchiMate projection preserves two independently valid description ranges', () => {
  for (const length of [2500, 4096]) {
    const model = { schemaVersion: 2, id: 'context', title: 'Context', description: 'd'.repeat(length), presentationProfile: 'archimate-application-v1',
      nodes: [{ id: 'app', label: 'App', body: 'Application context', kind: 'component', status: 'current', evidence: [], technical: { presentation: 'explained-v4', type: 'Component', responsibility: 'Serves requests' }, notation: { type: 'application-component' } }],
      edges: [], assets: {}, evidence: {}, layout: { family: 'semantic' } };
    const chain = { schemaVersion: 3, question: 'Context?', rootViewId: 'view', views: [{ id: 'view', title: 'View', question: 'q'.repeat(length), family: 'semantic', presentationProfile: model.presentationProfile, maxNodes: 1, nodeIds: ['app'], edgeIds: [] }], links: [] };
    const before = structuredClone({ model, chain });
    const projected = projectView(model, chain, 'view');
    assert.equal(projected.description, chain.views[0].question);
    assert.equal(validateModel(projected).valid, true);
    assert.deepEqual({ model, chain }, before);
  }
});

test('the editable build walkthrough binds each visible message to its two participants', async () => {
  const id = 'build-and-edit-sequence';
  const url = new URL(`../../.locus-map/architecture/${id}/${id}.locus-map.json`, import.meta.url);
  const { model, chain, scenes } = await loadChainBundle(await readFile(url, 'utf8'));
  const view = projectView(model, chain, id);
  const { elements } = scenes[id];
  const bindings = new Map(elements.map(e => [e.id, e.customData?.locusMap]));
  assert.equal(view.nodes.length, 5);
  assert.equal(view.edges.length, 20);
  for (const edge of view.edges) {
    const parts = elements.filter(e => bindings.get(e.id)?.semanticId === edge.id);
    const arrow = parts.find(e => e.type === 'arrow');
    assert.equal(bindings.get(arrow.startBinding.elementId)?.semanticId, edge.from);
    assert.equal(bindings.get(arrow.endBinding.elementId)?.semanticId, edge.to);
    assert.equal(parts.find(e => e.type === 'text')?.text, edge.label);
    assert.ok(edge.body && edge.sources.length);
  }
});

test('sequence cards keep icons and notes separate from ordered messages and their lifelines', async () => {
  // Exercise native sequence admission independently of the gallery's custom Draw scene.
  const id = 'request-sequence';
  const request = projectView(acceptedModel, acceptedChain, id);
  const nodeIds = request.nodes.map(node => node.id);
  const edgeIds = request.edges.map(edge => edge.id);
  const presentationProfile = 'editorial-v2';
  const layout = { mode: 'auto', presentation: {
    version: 1, routing: 'orthogonal',
    nodeSizes: Object.fromEntries(nodeIds.map(id => [id, 'normal'])),
    nodeAppearance: Object.fromEntries(nodeIds.map(id => [id, { iconId: 'arch_build_package_03-05' }])),
    relations: Object.fromEntries(edgeIds.map(id => [id, { display: true, line: 'solid', colour: 'default' }])),
  } };
  const nodes = request.nodes.map(node => ({ ...node, kind: 'component',
    technical: { presentation: 'diagram-card-v1', type: 'Component', responsibility: '', language: 'en' } }));
  const model = { ...request, schemaVersion: 2, presentationProfile, nodes, layout: { family: 'sequence', ...layout } };
  const chain = { schemaVersion: 3, rootViewId: id, links: [], views: [{
    id, title: request.title, family: 'sequence', presentationProfile, maxNodes: nodes.length, nodeIds, edgeIds, layout,
  }] };
  const view = projectView(model, chain, id);
  const scene = sceneFor(view, { includeGuide: false });
  assert.equal(view.layout.family, 'sequence');
  assert.equal(view.nodes.length, 3);
  assert.equal(view.edges.length, 2);
  const skeleton = createSceneSkeleton(view);
  for (const node of view.nodes) {
    const parts = skeleton.filter(e => e.customData?.locusMap?.semanticId === node.id);
    assert.ok(node.body && parts.some(e => e.type === 'image'));
    assert.deepEqual(parts.filter(e => e.type === 'text').map(e => e.text), [node.label]);
  }
  for (const edge of view.edges) {
    const label = skeleton.find(e => e.id === `lm:edge:${edge.id}:label`);
    assert.ok(label.text.startsWith(edge.order + '. ' + edge.label));
  }
  for (const restoreBoundEndpoints of [false, true]) {
    const moved = scene.elements.map(e => ({ ...e, x: e.x + 15, y: e.y + 24 }));
    const elements = reconcileMapPresentation(view, scene.elements, moved, undefined, { restoreBoundEndpoints });
    assert.deepEqual(elements, moved);
    const saved = await saveChainBundle({ model, chain, scenes: { [id]: { ...scene, elements } }, baselineScenes: { [id]: scene } });
    const reopened = await loadChainBundle(saved);
    assert.equal(reopened.chain.rootViewId, id);
    const firstMessage = list => list.find(e => e.id === 'lm:edge:message-api:arrow');
    assert.equal(firstMessage(reopened.scenes[id].elements).y, firstMessage(scene.elements).y + 24);
  }
  function rejectChange(change, code) {
    const changed = structuredClone(scene);
    const get = key => changed.elements.find(e => e.id === key);
    change(get('lm:edge:message-api:arrow'), get);
    const result = inspectSavedSemanticScene(view, changed);
    assert.equal(result.valid, false);
    assert.ok(result.diagnostics.some(row => row.code === code), JSON.stringify(result.diagnostics));
  }
  rejectChange(arrow => { arrow.points[1][0] -= 40; }, 'EDGE_DIRECTION_CHANGED');
  rejectChange(arrow => { arrow.points.reverse(); }, 'EDGE_DIRECTION_CHANGED');
  rejectChange((arrow, get) => { get('lm:node:actor:lifeline').x += 32; }, 'EDGE_DIRECTION_CHANGED');
  rejectChange((arrow, get) => { arrow.y = get('lm:edge:message-store:arrow').y; }, 'SEQUENCE_ORDER_CHANGED');
  rejectChange((arrow, get) => { get('lm:edge:message-api:label').text = '2. Save'; }, 'EDGE_LABEL_CHANGED');
});
