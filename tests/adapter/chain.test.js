import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createSceneSkeleton, projectView } from '../../src/adapter/index.js';
import { validateModel } from '../../src/contract/index.js';
import { nativeTextWidth } from '../../src/adapter/cards/text.js';
import { syntheticChain, syntheticModel } from '../chain/fixtures.js';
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
  model.evidence = { inside: {state:'missing',reason:'Контракт'}, outside: {state:'missing',reason:'За границей вида'} };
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
  const messages=skeleton.filter(e=>e.customData?.locusMap?.kind==='edge');
  const boxes=[];
  for(const message of messages) {
    const edge=model.edges.find(e=>e.id===message.customData.locusMap.semanticId);
    const start=lifelines.find(e=>e.customData.locusMap.semanticId===edge.from);
    const end=lifelines.find(e=>e.customData.locusMap.semanticId===edge.to);
    assert.equal(message.x,start.x+1);
    assert.equal(message.x+message.points.at(-1)[0],end.x+1);
    assert.ok(message.points.every(p=>p[1]===0),'message path stays straight');
    const centerX=message.x+message.points[1][0];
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
