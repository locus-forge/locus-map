import test from 'node:test';
import assert from 'node:assert/strict';
import { candidateModel } from '../fixtures/profiles.mjs';
import { SCENARIO_PROFILE } from '../../src/contract/presentationProfile.js';
import { validateModel, parseAndValidate } from '../../src/contract/index.js';
import { sceneFor } from '../adapter/helpers.js';
import { inspectSavedSemanticScene } from '../../src/adapter/semanticAdmission.js';
import { createSceneSkeleton } from '../../src/adapter/skeleton.js';
import { modelCardTemplate } from '../../src/adapter/cards/template.js';
import { nativeCardLayout } from '../../src/adapter/nativePresentation.js';
import { resolveEdgeAuthoredText } from '../../src/adapter/edgeCues.js';
import { toLayoutRequest } from '../../src/adapter/autoLayout/shared.js';
import { saveBundle, loadBundle } from '../../src/bundle/index.js';
const mapping = element => element.customData?.locusMap;

test('candidate role contract rejects C4, missing markers, unknown roles and unsupported families', () => {
  for(const mutate of [m=>m.nodes[0].technical.type='Component',m=>m.nodes[0].technical.external=false,m=>m.nodes[0].kind='component',m=>delete m.nodes[0].technical.presentation,m=>m.nodes[0].technical.presentation='explained-v4',m=>m.layout.family='sequence']){
    const m=candidateModel();mutate(m);assert.equal(validateModel(m).valid,false);
  }
  const malformed=candidateModel();malformed.nodes={};assert.equal(validateModel(malformed).valid,false);
  const old=candidateModel({legacy:true});assert(validateModel(old).valid);
  const structure=structuredClone(old);structure.presentationProfile='compact-b-structure-v1';
  assert.throws(()=>createSceneSkeleton(structure),e=>e.diagnostics.some(d=>d.code==='STRUCTURE_ROLE_CONFLICT'));
});

test('candidate uses compact measured rectangle geometry and exact branch text without duplication', () => {
  const m=parseAndValidate(candidateModel()),template=modelCardTemplate(m);
  const sizes=new Map(m.nodes.map(n=>[n.id,nativeCardLayout(n,{},undefined,{template})]));
  assert(toLayoutRequest(m,sizes).nodes.every(n=>n.shape==='rectangle'));
  assert.equal(sizes.get('gate').width,320);
  for(const e of m.edges.filter(e=>e.kind==='decision')){
    assert.equal(resolveEdgeAuthoredText(m,e),e.label);
    assert.equal(resolveEdgeAuthoredText(m,{...e,condition:'all checks pass AND attempt 1'}),`${e.label} [all checks pass AND attempt 1]`);
    assert.equal(resolveEdgeAuthoredText({...m,presentationProfile:'c4-2b'},e),`${e.label} [${e.condition}]`);
  }
});

test('reordering and supported rename keep semantic and scene identities', () => {
  const m=candidateModel(),original=sceneFor(m);m.nodes.reverse();m.edges.reverse();
  m.nodes.find(n=>n.id==='input').label='Raw dataset input';
  const renamed=sceneFor(m);
  assert.deepEqual(renamed.elements.map(e=>e.id).sort(),original.elements.map(e=>e.id).sort());
  assert(inspectSavedSemanticScene(m,renamed).valid);
  assert.equal(inspectSavedSemanticScene(m,original).valid,false);
});

test('saved candidate admits movement and bundle round trip; refuses semantic mutations',async()=>{
  const m=candidateModel(),scene=sceneFor(m);
  for(const e of scene.elements.filter(e=>mapping(e)?.semanticId==='input')){e.x+=20;e.y+=10;}
  assert(inspectSavedSemanticScene(m,scene).valid);
  const loaded=await loadBundle(await saveBundle({model:m,scene}));
  assert.deepEqual(loaded.model,parseAndValidate(m));assert(inspectSavedSemanticScene(loaded.model,loaded.scene).valid);
  for(const mutate of [
    s=>s.elements.find(e=>mapping(e)?.role==='name').text='changed',
    s=>s.elements.find(e=>mapping(e)?.role==='type').text='Component',
    s=>s.elements.find(e=>mapping(e)?.role==='arrow').endArrowhead=null,
    s=>{const e=s.elements.find(e=>mapping(e)?.role==='arrow');[e.startBinding,e.endBinding]=[e.endBinding,e.startBinding];},
    s=>s.elements.filter(e=>mapping(e)?.role==='shape').forEach(e=>e.customData.locusMapPresentation='c4-2b'),
    s=>{const e=s.elements.find(e=>mapping(e)?.semanticId==='gate-no'&&mapping(e)?.role==='label');e.text='pass: promote';e.originalText=e.text;},
  ]){const changed=structuredClone(scene);mutate(changed);assert.equal(inspectSavedSemanticScene(m,changed).valid,false);}
  const roleChange=structuredClone(m);roleChange.nodes[0].kind='service';assert.equal(inspectSavedSemanticScene(roleChange,scene).valid,false);
});

test('synthetic qualifiers, statuses, and full details survive measured card layout',()=>{
  const m=candidateModel();m.nodes[0].status='proposed';m.nodes[1].status='unknown';
  m.nodes[0].technical.responsibility='Every attempt preserves all inputs AND does not publish OR retry without review; attempt 2 remains separate.';
  m.nodes[0].body+=' Full additional details are retained.';
  const scene=sceneFor(m);assert(inspectSavedSemanticScene(m,scene).valid);
  assert.equal(scene.elements.filter(e=>mapping(e)?.role==='claim').length,2);
  assert.equal(scene.elements.find(e=>mapping(e)?.semanticId==='input'&&mapping(e)?.role==='responsibility').originalText,m.nodes[0].technical.responsibility);
});
