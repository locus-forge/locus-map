import test from 'node:test';
import { storedDiagram } from '../fixtures/storedDiagram.js';
import assert from 'node:assert/strict';
import {compileDiagramSource} from '../../src/authoring/diagramSource.js';
import {projectedModel} from '../../src/chain/projection.js';
import {inspectSavedSemanticScene} from '../../src/adapter/semanticAdmission.js';
import {reconcileMapPresentation} from '../../src/adapter/editGeometry.js';
import {saveChainBundle,loadChainBundle} from '../../src/bundle/chain.js';
import {sceneFor} from '../adapter/helpers.js';

const source = (manual=false,gap=true)=>({schemaVersion:1,id:'parcel-pair',title:'Parcel dispatch',question:'Where does the parcel go?',profile:'c4-reference-v1',
 nodes:[{id:'sender',label:'Sender'},{id:'receiver',label:'Receiver'}],relations:[{id:'delivery',from:'sender',to:'receiver',label:manual?'snapshot of\naccepted\nrequests':'snapshot of accepted requests'}],
 layout:{mode:'grid',routing:'orthogonal',cells:{sender:[0,0],receiver:[0,1]},...(gap?{gap:[128,96]}:{})},page:{legend:false}});
const label=scene=>scene.elements.find(e=>e.id==='lm:edge:delivery:label');
for(const manual of [false,true])test(`real installed Draw assembly preserves ${manual?'manual':'automatic'} line breaks through Map Save, reopen, move and Undo`,async()=>{
 const {model,chain}=compileDiagramSource(source(manual)),projected=projectedModel(model,chain.views[0]);
 const scene=sceneFor(projected), viewId=chain.views[0].id;
 assert.ok(label(scene).text.includes('\n'));assert.equal(label(scene).originalText,label(scene).text);
 assert.equal(inspectSavedSemanticScene(projected,scene).valid,true);
 const loaded=await loadChainBundle(await saveChainBundle({model,chain,scenes:{[viewId]:scene},assets:{}}));
 const reopened=loaded.scenes[viewId];
 assert.equal(label(reopened).text,label(scene).text);assert.equal(label(reopened).originalText,label(scene).text);
 assert.equal(model.edges[0].label,manual?'snapshot of\naccepted\nrequests':'snapshot of accepted requests');
 const moved=structuredClone(reopened);
 for(const element of moved.elements)if(element.customData?.locusMap?.kind==='node'&&element.customData.locusMap.semanticId==='receiver')element.x+=60;
 moved.elements=reconcileMapPresentation(projected,reopened.elements,moved.elements,(e,p)=>({...e,...p}));
 const inspection=inspectSavedSemanticScene(projected,moved,{baselineScene:reopened});
 assert.deepEqual(inspection.diagnostics,[]);
 const roundtrip=await loadChainBundle(await saveChainBundle({model,chain,scenes:{[viewId]:moved},baselineScenes:{[viewId]:reopened},assets:{}}));
 assert.equal(label(roundtrip.scenes[viewId]).text,label(scene).text);
 const undone={...reopened,elements:reconcileMapPresentation(projected,moved.elements,reopened.elements,(e,p)=>({...e,...p}))};
 assert.equal(inspectSavedSemanticScene(projected,undone).valid,true);
 await loadChainBundle(await saveChainBundle({model,chain,scenes:{[viewId]:undone},assets:{}}));
 const forged=structuredClone(reopened);label(forged).text='snapshot of\naltered requests';label(forged).originalText=label(forged).text;
 await assert.rejects(saveChainBundle({model,chain,scenes:{[viewId]:forged},assets:{}}),{code:'SEMANTIC_DRIFT'});
});

test('source omission of a grid gap survives semantic compilation and portable save',async()=>{
 const input=source(false,false);input.relations[0].label='alpha beta gamma delta epsilon zeta eta theta';
 const {model,chain}=compileDiagramSource(input);assert.equal(model.layout.grid.gap,undefined);
 const projected=projectedModel(model,chain.views[0]),scene=sceneFor(projected),viewId=chain.views[0].id;
 assert.ok(label(scene).text.includes('\n'));
 const loaded=await loadChainBundle(await saveChainBundle({model,chain,scenes:{[viewId]:scene},assets:{}}));
 assert.equal(loaded.model.layout.grid.gap,undefined);
 assert.equal(label(loaded.scenes[viewId]).text,label(scene).text);
});

for(const profile of ['editorial-v1','editorial-v2'])test(`${profile} preserves its card anatomy and caption geometry through Map save and cold reopen`,async()=>{
 const input={...source(),profile,accent:'receiver'};
 input.nodes=input.nodes.map(node=>({...node,tag:'STAGE',technology:'parcel.api',body:'Process the accepted parcel'}));
 input.relations[0].label='Preauthorization request';
 input.layout.gap=[144,100];
 const {model,chain}=storedDiagram(input),projection=projectedModel(model,chain.views[0]);
 const scene=sceneFor(projection),viewId=chain.rootViewId;
 const parts=role=>scene.elements.filter(e=>e.customData?.locusMap?.role===role);
 const arrow=parts('arrow')[0],caption=label(scene);
 assert.equal(parts('tag').length,2);
 assert.equal(parts('tag-shape').length,profile==='editorial-v1'?2:0);
 assert.equal(inspectSavedSemanticScene(projection,scene).valid,true);
 if(profile==='editorial-v2'){
  assert.equal(arrow.points.length,2);
  assert.equal(arrow.points[0][1],arrow.points[1][1]);
  assert.equal(caption.text,'Preauthorization\nrequest');
  const mask=parts('label-mask')[0],frames=parts('shape').sort((a,b)=>a.x-b.x);
  assert.ok(mask.x>=frames[0].x+frames[0].width);
  assert.ok(mask.x+mask.width<=frames[1].x);
  assert.ok(parts('name')[0].fontSize>parts('tag')[0].fontSize);
  assert.ok(parts('shape').every(e=>e.roughness===0));
 }else{
  assert.ok(arrow.points.length>2,'The saved v1 profile retains its existing label-fit policy');
 }
 assert.equal(model.edges[0].label,'Preauthorization request');
 assert.deepEqual(model.layout.grid.gap,[144,100]);
 const bytes=await saveChainBundle({model,chain,scenes:{[viewId]:scene},assets:{}});
 const reopened=await loadChainBundle(bytes);
 assert.deepEqual(reopened.model,model);
 assert.deepEqual(reopened.scenes[viewId].elements,scene.elements);
 const changed=structuredClone(scene);
 label(changed).text='Different\nrequest';label(changed).originalText=label(changed).text;
 await assert.rejects(saveChainBundle({model,chain,scenes:{[viewId]:changed},assets:{}}),{code:'SEMANTIC_DRIFT'});
});

test('extra-wide editorial cards retain their Draw size through portable Map Save and Open', async () => {
  const input = { ...source(), profile: 'editorial-v2', accent: 'receiver' };
  input.nodes[0].size = 'extra-wide';
  const { model, chain } = storedDiagram(input);
  const view = chain.views[0];
  const scene = sceneFor(projectedModel(model, view));
  const saved = await loadChainBundle(await saveChainBundle({ model, chain, scenes: { [view.id]: scene } }));
  const widths = Object.fromEntries(saved.scenes[view.id].elements
    .filter(element => element.customData?.locusMap?.role === 'shape')
    .map(element => [element.customData.locusMap.semanticId, element.width]));
  assert.deepEqual(widths, { sender: 420, receiver: 320 });
  assert.equal(saved.model.layout.presentation.nodeSizes.sender, 'extra-wide');
});
