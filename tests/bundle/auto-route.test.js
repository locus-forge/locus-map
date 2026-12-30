import test from 'node:test';
import assert from 'node:assert/strict';
import {compileDiagramSource} from '../../src/authoring/diagramSource.js';
import {projectedModel} from '../../src/chain/projection.js';
import {sceneFor} from '../adapter/helpers.js';
import {createChainBundle,saveChainBundle,loadChainBundle} from '../../src/bundle/chain.js';
import {canonicalJson} from '../../src/bundle/safety.js';
import {sanitizeChainScene} from '../../src/bundle/scene.js';
import {admitDiagramRepairGeometry,reconcileMapPresentation} from '../../src/adapter/editGeometry.js';
import {inspectSavedSemanticScene} from '../../src/adapter/semanticAdmission.js';

function fixture(shape='orthogonal') {
 const source={schemaVersion:1,id:'parcel-routing',title:'Parcel route',question:'Which route is clear?',profile:'c4-reference-v1',
  nodes:[{id:'sender',label:'Sender'},{id:'receiver',label:'Receiver'},{id:'obstacle',label:'Obstacle'}],
  relations:[{id:'transfer',from:'sender',to:'receiver',label:'sends parcels',shape,ports:{from:{side:'right'},to:{side:'left'}}}],
  layout:{mode:'explicit',positions:{sender:{x:80,y:100},receiver:{x:1000,y:100},obstacle:{x:500,y:70}}},page:{legend:false}};
 const {model,chain}=compileDiagramSource(source),viewId=chain.rootViewId,projection=projectedModel(model,chain.views[0]);
 return {model,chain,viewId,projection,scene:sceneFor(projection)};
}
const arrow=scene=>scene.elements.find(e=>e.id==='lm:edge:transfer:arrow');
function move(scene,id,dx,dy) {
 for(const e of scene.elements)if(e.customData?.locusMap?.kind==='node'&&e.customData.locusMap.semanticId===id){e.x+=dx;e.y+=dy;}
}
for(const shape of ['orthogonal','rounded','curved'])test(`saved automatic ${shape} detour returns to direct after reopening and an unrelated card move`,async()=>{
 const f=fixture(shape),bundle=await createChainBundle({model:f.model,chain:f.chain,scenes:{[f.viewId]:f.scene}});
 const loaded=await loadChainBundle(canonicalJson(bundle)),before=loaded.scenes[f.viewId],current=structuredClone(before);
 assert.ok(arrow(before).points.length>2);
 assert.deepEqual(arrow(before).customData.locusMapAutoRoute,arrow(f.scene).customData.locusMapAutoRoute);
 move(current,'obstacle',0,400);
 current.elements=reconcileMapPresentation(f.projection,before.elements,current.elements);
 assert.equal(arrow(current).points.length,2);
 assert.deepEqual(arrow(current).customData.locusMapAutoRoute,[]);
 const saved=await saveChainBundle({model:loaded.model,chain:loaded.chain,scenes:{[f.viewId]:current},baselineScenes:{[f.viewId]:before}});
 const reopened=await loadChainBundle(saved);
 assert.deepEqual(reopened.scenes[f.viewId].elements,current.elements);
 assert.equal(inspectSavedSemanticScene(f.projection,reopened.scenes[f.viewId]).valid,true);
});
test('a saved manual bend retains stale auto metadata and survives a later card move',async()=>{
 const f=fixture(),edited=structuredClone(f.scene),main=arrow(edited);
 for(const p of main.points.slice(2,-2))p[1]-=80;
 main.height=Math.max(...main.points.map(p=>p[1]))-Math.min(...main.points.map(p=>p[1]));
 // Reanchor native geometry through the actual viewer adapter, preserving the stale route value.
 edited.elements=reconcileMapPresentation(f.projection,f.scene.elements,edited.elements);
 const check=inspectSavedSemanticScene(f.projection,edited);assert.equal(check.valid,true,JSON.stringify(check.diagnostics));
 const bundle=await createChainBundle({model:f.model,chain:f.chain,scenes:{[f.viewId]:edited}});
 const loaded=await loadChainBundle(canonicalJson(bundle)),before=loaded.scenes[f.viewId],moved=structuredClone(before);
 move(moved,'obstacle',0,400);moved.elements=reconcileMapPresentation(f.projection,before.elements,moved.elements);
 assert.deepEqual(arrow(moved).points,arrow(before).points);
 const saved=await saveChainBundle({model:loaded.model,chain:loaded.chain,scenes:{[f.viewId]:moved},baselineScenes:{[f.viewId]:before}});
 assert.deepEqual(arrow((await loadChainBundle(saved)).scenes[f.viewId]).points,arrow(before).points);
});
test('legacy files without a value cold-open without adding provenance',async()=>{
 const f=fixture();for(const e of f.scene.elements)if(e.customData)delete e.customData.locusMapAutoRoute;
 const bundle=await createChainBundle({model:f.model,chain:f.chain,scenes:{[f.viewId]:f.scene}});
 const loaded=await loadChainBundle(canonicalJson(bundle));
 assert.equal(Object.hasOwn(arrow(loaded.scenes[f.viewId]).customData,'locusMapAutoRoute'),false);
});
for(const value of [null,{},[[1]],[[1,2,3]],[[1,Infinity]]])test(`portable scene rejects malformed auto-route value ${JSON.stringify(value)}`,()=>{
 const f=fixture();arrow(f.scene).customData.locusMapAutoRoute=value;
 assert.throws(()=>sanitizeChainScene(f.scene),error=>['INVALID_SCENE','INVALID_JSON'].includes(error.code));
});
test('provenance on a node is rejected before allowlisting metadata',()=>{
 const f=fixture();f.scene.elements.find(e=>e.id==='lm:node:sender:shape').customData.locusMapAutoRoute=[];
 assert.throws(()=>sanitizeChainScene(f.scene),error=>['INVALID_SCENE','INVALID_JSON'].includes(error.code));
 assert.equal(inspectSavedSemanticScene(f.projection,f.scene).valid,false);
});

function gestureFixture(shape='orthogonal') {
 const source={schemaVersion:1,id:'parcel-gesture',title:'Parcel route',question:'Which route is clear?',profile:'c4-reference-v1',
  nodes:[{id:'sender',label:'Sender'},{id:'receiver',label:'Receiver'},{id:'obstacle',label:'Obstacle'},{id:'journal',label:'Journal'}],
  relations:[{id:'transfer',from:'sender',to:'receiver',label:'sends parcels',shape:'orthogonal',ports:{from:{side:'right'},to:{side:'left'}}},
   {id:'journal-entry',from:'obstacle',to:'journal',label:'records',shape}],
  layout:{mode:'explicit',positions:{sender:{x:80,y:200},receiver:{x:920,y:200},obstacle:{x:500,y:200},journal:{x:500,y:560}}},page:{legend:false}};
 const {model,chain}=compileDiagramSource(source),projection=projectedModel(model,chain.views[0]);
 return {model,chain,projection,scene:sceneFor(projection),viewId:chain.rootViewId};
}
function nativeFrame(scene,id,dx,dy) {
 move(scene,id,dx,dy);
 for(const e of scene.elements)if(e.type==='arrow') {
  const points=e.points.map(p=>[e.x+p[0],e.y+p[1]]);
  if(e.startBinding?.elementId===`lm:node:${id}:shape`) {points[0][0]+=dx;points[0][1]+=dy;}
  if(e.endBinding?.elementId===`lm:node:${id}:shape`) {points.at(-1)[0]+=dx;points.at(-1)[1]+=dy;}
  e.x=points[0][0];e.y=points[0][1];e.points=points.map(p=>[p[0]-e.x,p[1]-e.y]);
  e.width=Math.max(...e.points.map(p=>p[0]))-Math.min(...e.points.map(p=>p[0]));
  e.height=Math.max(...e.points.map(p=>p[1]))-Math.min(...e.points.map(p=>p[1]));
 }
}
function assertAutomatic(scene) {
 for(const e of scene.elements.filter(e=>e.customData?.locusMap?.role==='arrow')) {
  assert.deepEqual(e.customData.locusMapAutoRoute,e.points.slice(1,-1).map(p=>[p[0]-e.points[0][0],p[1]-e.points[0][1]]));
 }
}
for(const id of ['obstacle','journal'])test(`native ${id} drag frames keep automatic routes through Save/reopen`,async()=>{
 const f=gestureFixture();let before=structuredClone(f.scene);
 for(let frame=0;frame<8;frame++) {
  const current=structuredClone(before);nativeFrame(current,id,-8,16);
  current.elements=reconcileMapPresentation(f.projection,before.elements,current.elements);
  assertAutomatic(current);
  const check=inspectSavedSemanticScene(f.projection,current);assert.equal(check.valid,true,JSON.stringify(check.diagnostics));
  before=current;
 }
 const saved=await saveChainBundle({model:f.model,chain:f.chain,scenes:{[f.viewId]:before},baselineScenes:{[f.viewId]:f.scene}});
 const loaded=await loadChainBundle(saved);assertAutomatic(loaded.scenes[f.viewId]);
 assert.deepEqual(loaded.scenes[f.viewId].elements,before.elements);
});
test('Undo history restores attached customData while unrelated NEVER routes reroute and remain saveable',async()=>{
 const f=gestureFixture();
 f.scene.elements.find(e=>e.id==='lm:edge:journal-entry:arrow').customData.locusMapLabelAnchor={at:0.4,side:'below',gap:12};
 f.scene.elements=reconcileMapPresentation(f.projection,f.scene.elements,f.scene.elements);
 let before=structuredClone(f.scene);
 for(let frame=0;frame<8;frame++) {
  const current=structuredClone(before);nativeFrame(current,'obstacle',-40,24);
  current.elements=reconcileMapPresentation(f.projection,before.elements,current.elements);before=current;
 }
 assert.equal(arrow(before).points.length,2);assertAutomatic(before);
 // NEVER repairs are absent from the native history delta: Undo restores the card,
 // and its bound end, leaving the unrelated direct arrow untouched until onChange.
 const undo=structuredClone(before);nativeFrame(undo,'obstacle',320,-192);
 const attachedId='lm:edge:journal-entry:arrow';
 undo.elements[undo.elements.findIndex(e=>e.id===attachedId)]=structuredClone(f.scene.elements.find(e=>e.id===attachedId));
 assert.notDeepEqual(undo.elements.find(e=>e.id===attachedId).customData,before.elements.find(e=>e.id===attachedId).customData);
 assert.equal(arrow(undo).points.length,2);
 undo.elements=reconcileMapPresentation(f.projection,before.elements,undo.elements);
 assert.ok(arrow(undo).points.length>2);assertAutomatic(undo);
 const redo=structuredClone(undo);nativeFrame(redo,'obstacle',-320,192);
 redo.elements[redo.elements.findIndex(e=>e.id===attachedId)]=structuredClone(before.elements.find(e=>e.id===attachedId));
 redo.elements=reconcileMapPresentation(f.projection,undo.elements,redo.elements);
 assert.equal(arrow(redo).points.length,2);assertAutomatic(redo);
 for(const scene of [undo,redo]) {
  const check=inspectSavedSemanticScene(f.projection,scene);assert.equal(check.valid,true,JSON.stringify(check.diagnostics));
  const saved=await saveChainBundle({model:f.model,chain:f.chain,scenes:{[f.viewId]:scene},baselineScenes:{[f.viewId]:f.scene}});
  const loaded=await loadChainBundle(saved);assert.deepEqual(loaded.scenes[f.viewId].elements,scene.elements);
 }
});

const worldPoints=e=>e.points.map(p=>[e.x+p[0],e.y+p[1]]);
function releaseBoundEnds(current) {
 for(const e of current.elements.filter((e)=>e.type==='arrow'&&e.startBinding)) {
  const p=worldPoints(e),prior=structuredClone(p);
  for(const [binding,index,adjacent] of [[e.startBinding,0,1],[e.endBinding,p.length-1,p.length-2]]) {
   const box=current.elements.find((node)=>node.id===binding.elementId);
   const center=[box.x+box.width/2,box.y+box.height/2];
   const v=[prior[adjacent][0]-center[0],prior[adjacent][1]-center[1]];
   const t=Math.min((box.width/2+binding.gap)/Math.abs(v[0]),(box.height/2+binding.gap)/Math.abs(v[1]));
   p[index]=[center[0]+t*v[0],center[1]+t*v[1]];
  }
  e.x=p[0][0];e.y=p[0][1];e.points=p.map(point=>[point[0]-e.x,point[1]-e.y]);
  e.width=Math.max(...p.map(p=>p[0]))-Math.min(...p.map(p=>p[0]));
  e.height=Math.max(...p.map(p=>p[1]))-Math.min(...p.map(p=>p[1]));
 }
}

for(const shape of ['orthogonal','rounded','curved'])test(`release-only ${shape} bound ends restore before port admission and remain automatic after Save`,async()=>{
 const f=fixture(shape);let before=structuredClone(f.scene);
 for(let frame=0;frame<4;frame++) {
  const current=structuredClone(before);nativeFrame(current,'sender',-8,16);
  current.elements=reconcileMapPresentation(f.projection,before.elements,current.elements);before=current;
 }
 const released=structuredClone(before);releaseBoundEnds(released);
 assert.ok(arrow(before).points.length>2);
 assert.deepEqual(worldPoints(arrow(released)).slice(1,-1),worldPoints(arrow(before)).slice(1,-1));
 assert.notDeepEqual(worldPoints(arrow(released))[0],worldPoints(arrow(before))[0]);
 const options={restoreBoundEndpoints:true};
 assert.equal(admitDiagramRepairGeometry(f.projection,before.elements,released.elements,options),true);
 const settled={...released,elements:reconcileMapPresentation(f.projection,before.elements,released.elements,undefined,options)};
 assert.deepEqual(worldPoints(arrow(settled)),worldPoints(arrow(before)));assertAutomatic(settled);
 // The same native signature is an endpoint gesture while an arrow is selected.
 const selected={...released,elements:reconcileMapPresentation(f.projection,before.elements,released.elements,undefined,{restoreBoundEndpoints:false})};
 assert.deepEqual(worldPoints(arrow(selected)),worldPoints(arrow(released)));
 const next=structuredClone(settled);nativeFrame(next,'sender',-8,16);
 next.elements=reconcileMapPresentation(f.projection,settled.elements,next.elements);assertAutomatic(next);
 const saved=await saveChainBundle({model:f.model,chain:f.chain,scenes:{[f.viewId]:next},baselineScenes:{[f.viewId]:f.scene}});
 const loaded=await loadChainBundle(saved);assertAutomatic(loaded.scenes[f.viewId]);
 assert.deepEqual(loaded.scenes[f.viewId].elements,next.elements);
});

test('allowing label-placement history never admits changed label text, identity or other customData',()=>{
 const f=fixture(),current=structuredClone(f.scene);
 arrow(current).customData.locusMapLabelAnchor={at:0.4,side:'below',gap:12};
 assert.equal(admitDiagramRepairGeometry(f.projection,f.scene.elements,current.elements),true);
 for(const mutate of [
  s=>{s.elements.find(e=>e.id==='lm:edge:transfer:label').text='forged meaning';},
  s=>{arrow(s).customData.locusMap.semanticId='other';},
  s=>{arrow(s).customData.other='extra';},
  s=>{arrow(s).customData.locusMapGroupGeometry={version:1,dx:0,dy:0,width:20,height:20};},
 ]) {
  const forged=structuredClone(current);mutate(forged);
  assert.equal(admitDiagramRepairGeometry(f.projection,f.scene.elements,forged.elements),false);
  assert.strictEqual(reconcileMapPresentation(f.projection,f.scene.elements,forged.elements),forged.elements);
 }
 const invalid=structuredClone(current);arrow(invalid).customData.locusMapLabelAnchor={at:2,side:'below',gap:12};
 assert.strictEqual(reconcileMapPresentation(f.projection,f.scene.elements,invalid.elements),invalid.elements);
 assert.equal(inspectSavedSemanticScene(f.projection,invalid).valid,false);
 for(const corruptPrevious of [false,true]) {
  const malformed=structuredClone(f.scene);arrow(malformed).customData.locusMapAutoRoute=[null];
  const previous=corruptPrevious?malformed.elements:f.scene.elements,elements=corruptPrevious?f.scene.elements:malformed.elements;
  assert.equal(admitDiagramRepairGeometry(f.projection,previous,elements,{restoreBoundEndpoints:true}),false);
  assert.strictEqual(reconcileMapPresentation(f.projection,previous,elements,undefined,{restoreBoundEndpoints:true}),elements);
 }
});


// Captured neutral browser frames exercise the same projected model and save gate.
async function blockedFixture() {
 const {readFile}=await import('node:fs/promises');
 const data=JSON.parse(await readFile(new URL('../fixtures/blocked-neighbor.json',import.meta.url),'utf8'));
 return {...data,projection:projectedModel(data.model,data.chain.views[0]),viewId:data.chain.rootViewId};
}
async function drawRepair(f,before,current) {
 const {reconcilePresentation}=await import('@locus-forge/locus-draw/geometry');
 const {toDrawInput,decodeDrawSnapshot}=await import('../../src/adapter/drawProjection.js');
 const {protectedSceneParts}=await import('../../src/adapter/page.js');
 const parts=protectedSceneParts(f.projection);
 return reconcilePresentation(toDrawInput(f.projection),decodeDrawSnapshot(f.projection,before.elements,parts).snapshot,
  decodeDrawSnapshot(f.projection,current.elements,parts).snapshot);
}
test('blocked neighboring automatic corridor refuses the actual Save gate with repair diagnostics and no write',async()=>{
 const f=await blockedFixture(),before=structuredClone(f.before),blocked=structuredClone(f.blocked);
 const result=await drawRepair(f,before,blocked);
 assert.equal(result.status,'refused');assert.deepEqual(result.patches,[]);
 const inspected=inspectSavedSemanticScene(f.projection,blocked,{baselineScene:before,sourceDescription:f.model.description});
 assert.equal(inspected.valid,false,JSON.stringify(inspected.diagnostics));
 assert.deepEqual(inspected.diagnostics.filter(d=>d.code==='DECLARED_ROUTE_OBSTRUCTED'),result.diagnostics);
 assert.equal(inspectSavedSemanticScene(f.projection,blocked).valid,true);
 const original=JSON.stringify(f);let output='existing file';
 await assert.rejects(async()=>{output=await saveChainBundle({model:f.model,chain:f.chain,scenes:{[f.viewId]:blocked},baselineScenes:{[f.viewId]:before}});},
  e=>e.code==='SEMANTIC_DRIFT'&&e.diagnostics.some(d=>d.code==='DECLARED_ROUTE_OBSTRUCTED'));
 assert.equal(output,'existing file');assert.equal(JSON.stringify(f),original);
 // The actual adapter must retain the blocked scene for the export refusal.
 const repaired=reconcileMapPresentation(f.projection,before.elements,blocked.elements);
 assert.deepEqual(repaired.map(({customData,...e})=>e),blocked.elements.map(({customData,...e})=>e));
});
for(const shape of ['orthogonal','curved'])test(`free ${shape} moved route compares other sides and avoids the page-sized loop`,async()=>{
 const f=gestureFixture(shape),before=structuredClone(f.scene),current=structuredClone(before);
 nativeFrame(current,'obstacle',-223.10684053992225,238.89270189887895);
 assert.equal(admitDiagramRepairGeometry(f.projection,before.elements,current.elements),true);
 current.elements=reconcileMapPresentation(f.projection,before.elements,current.elements);
 const log=current.elements.find(e=>e.id==='lm:edge:journal-entry:arrow');
 const {measureRoute}=await import('@locus-forge/locus-draw/geometry');
 assert.ok(measureRoute(log).length<200,JSON.stringify(worldPoints(log)));
 const block=current.elements.find(e=>e.id==='lm:node:obstacle:shape'),side=current.elements.find(e=>e.id==='lm:node:journal:shape');
 assert.equal(worldPoints(log)[0][0],block.x+block.width);
 assert.equal(worldPoints(log).at(-1)[1],side.y);
 assert.deepEqual(log.customData.locusMapAutoRoute,log.points.slice(1,-1));
 const repeated=structuredClone(before);nativeFrame(repeated,'obstacle',-223.10684053992225,238.89270189887895);
 assert.deepEqual(reconcileMapPresentation(f.projection,before.elements,repeated.elements),current.elements);
 assert.equal(inspectSavedSemanticScene(f.projection,current,{baselineScene:before}).valid,true);
});

for(const manual of [false,true])test(`blocked native source frame retains interior provenance and recovers through Map (manual=${manual})`,async()=>{
 const f=gestureFixture(),before=structuredClone(f.scene);
 const id='lm:edge:journal-entry:arrow',log=before.elements.find(e=>e.id===id);
 const p=[[632,312],[632,360],[820,360],[820,480],[632,480],[632,560]];
 log.x=p[0][0];log.y=p[0][1];log.points=p.map(point=>[point[0]-log.x,point[1]-log.y]);log.width=188;log.height=248;
 log.customData.locusMapAutoRoute=structuredClone(log.points.slice(1,-1));
 if(manual)log.customData.locusMapAutoRoute[2][0]-=80;
 const blocked=structuredClone(before);nativeFrame(blocked,'obstacle',400,0);
 const decision=await drawRepair(f,before,blocked);assert.equal(decision.status,'refused');assert.deepEqual(decision.patches,[]);
 const input=structuredClone(blocked.elements);
 blocked.elements=reconcileMapPresentation(f.projection,before.elements,blocked.elements);
 assert.deepEqual(blocked.elements.map(({customData,...e})=>e),input.map(({customData,...e})=>e));
 const interior=a=>a.points.slice(1,-1).map(p=>[p[0]-a.points[0][0],p[1]-a.points[0][1]]);
 const failed=blocked.elements.find(e=>e.id===id);
 if(manual)assert.deepEqual(failed.customData.locusMapAutoRoute,log.customData.locusMapAutoRoute);
 else assert.deepEqual(failed.customData.locusMapAutoRoute,interior(failed));
 const inspected=inspectSavedSemanticScene(f.projection,blocked,{baselineScene:before});
 assert.equal(inspected.valid,false);assert.ok(inspected.diagnostics.some(d=>d.code==='DECLARED_ROUTE_OBSTRUCTED'));
 const cleared=structuredClone(blocked);nativeFrame(cleared,'obstacle',-400,400);
 cleared.elements=reconcileMapPresentation(f.projection,blocked.elements,cleared.elements);
 const after=cleared.elements.find(e=>e.id===id);
 if(manual) {
  assert.deepEqual(after.customData.locusMapAutoRoute,log.customData.locusMapAutoRoute);
  assert.notDeepEqual(after.customData.locusMapAutoRoute,interior(after));assert.ok(worldPoints(after).some(point=>JSON.stringify(point)===JSON.stringify(p[3])));
 } else assert.deepEqual(after.customData.locusMapAutoRoute,interior(after));
 const saved=await saveChainBundle({model:f.model,chain:f.chain,scenes:{[f.viewId]:cleared},baselineScenes:{[f.viewId]:before}});
 const loaded=await loadChainBundle(saved);assert.deepEqual(loaded.scenes[f.viewId].elements,cleared.elements);
});

test('a hand-edited neighboring route adds no new repair or Save refusal when a card covers its port',async()=>{
 const f=await blockedFixture(),before=structuredClone(f.before),blocked=structuredClone(f.blocked);
 const unedited=structuredClone(before);
 const manual=before.elements.find(e=>e.id==='lm:edge:order-flow:arrow');
 manual.points[2][1]-=40;manual.points[3][1]-=40;manual.height+=40;
 before.elements=reconcileMapPresentation(f.projection,unedited.elements,before.elements);
 assert.equal(inspectSavedSemanticScene(f.projection,before).valid,true);
 for(const e of before.elements.filter(e=>e.customData?.locusMap?.semanticId==='order-flow'))
  blocked.elements[blocked.elements.findIndex(current=>current.id===e.id)]=structuredClone(e);
 assert.notDeepEqual(manual.customData.locusMapAutoRoute,manual.points.slice(1,-1));
 const repaired=await drawRepair(f,before,blocked);
 blocked.elements=reconcileMapPresentation(f.projection,before.elements,blocked.elements);
 assert.deepEqual(blocked.elements.find(e=>e.id===manual.id).points,manual.points);
 const inspected=inspectSavedSemanticScene(f.projection,blocked,{baselineScene:before});
 assert.notEqual(repaired.status,'refused',JSON.stringify(repaired.diagnostics));
 assert.equal(inspected.valid,true,JSON.stringify(inspected.diagnostics));
 assert.equal(inspected.diagnostics.some(d=>d.code==='DECLARED_ROUTE_OBSTRUCTED'),false);
});

function neighborLimitFixture(count,northY=60) {
 const source={schemaVersion:1,id:'neighbor-limit',title:'Neighbor limit',question:'Which corridors are checked?',profile:'c4-reference-v1',
  nodes:[{id:'sender',label:'Sender'},{id:'receiver',label:'Receiver'},{id:'obstacle',label:'Obstacle'},
   {id:'north-source',label:'North source'},{id:'north-target',label:'North target'}],
  relations:[{id:'safe',from:'north-source',to:'north-target',ports:{from:{side:'right'},to:{side:'left'}}},
   {id:'transfer',from:'sender',to:'receiver',ports:{from:{side:'right'},to:{side:'left'}}}],
  layout:{mode:'explicit',routing:'orthogonal',positions:{sender:{x:80,y:200},receiver:{x:920,y:200},obstacle:{x:500,y:200},
   'north-source':{x:80,y:northY},'north-target':{x:920,y:northY}}},page:{legend:false}};
 const base=compileDiagramSource(source),scene=sceneFor(projectedModel(base.model,base.chain.views[0]));
 const safe=scene.elements.find(e=>e.id==='lm:edge:safe:arrow');
 source.relations=[...Array.from({length:count},(_,i)=>({...source.relations[0],id:`safe-${i}`})),source.relations[1]];
 const {model,chain}=compileDiagramSource(source),projection=projectedModel(model,chain.views[0]);
 scene.elements=scene.elements.filter(e=>e.id!==safe.id);
 for(let i=0;i<count;i++) {
  const copy=structuredClone(safe);copy.id=`lm:edge:safe-${i}:arrow`;copy.customData.locusMap.semanticId=`safe-${i}`;
  copy.groupIds=copy.groupIds.map(id=>id.replace('safe',`safe-${i}`));scene.elements.push(copy);
 }
 for(const e of scene.elements)if(e.id==='lm:node:north-source:shape'||e.id==='lm:node:north-target:shape')
  e.boundElements=Array.from({length:count},(_,i)=>({id:`lm:edge:safe-${i}:arrow`,type:'arrow'}));
 return {model,chain,projection,scene,viewId:chain.rootViewId};
}
for(const count of [63,64,80])test(`blocked automatic neighbors are checked after ${count} safe neighbors`,async()=>{
 const f=neighborLimitFixture(count),blocked=structuredClone(f.scene);nativeFrame(blocked,'obstacle',400,0);
 assert.equal(inspectSavedSemanticScene(f.projection,f.scene).valid,true);
 const result=await drawRepair(f,f.scene,blocked);
 const inspected=inspectSavedSemanticScene(f.projection,blocked,{baselineScene:f.scene});
 assert.equal(result.status,'refused',JSON.stringify(result.diagnostics));
 assert.equal(inspected.valid,false,JSON.stringify(inspected.diagnostics));
 assert.deepEqual(inspected.diagnostics.filter(d=>d.code==='DECLARED_ROUTE_OBSTRUCTED'),
  result.diagnostics.filter(d=>d.code==='DECLARED_ROUTE_OBSTRUCTED'));
 await assert.rejects(saveChainBundle({model:f.model,chain:f.chain,scenes:{[f.viewId]:blocked},baselineScenes:{[f.viewId]:f.scene}}),
  error=>error.code==='SEMANTIC_DRIFT'&&error.diagnostics.some(d=>d.code==='DECLARED_ROUTE_OBSTRUCTED'));
});

for(const northY of [11,13,-1000])test(`safe neighbors outside the improvement region do not hide a blocked route (north y=${northY})`,async()=>{
 const f=neighborLimitFixture(64,northY),blocked=structuredClone(f.scene);nativeFrame(blocked,'obstacle',400,0);
 const result=await drawRepair(f,f.scene,blocked),inspected=inspectSavedSemanticScene(f.projection,blocked,{baselineScene:f.scene});
 assert.equal(result.status,'refused',JSON.stringify(result.diagnostics));
 assert.equal(inspected.valid,false,JSON.stringify(inspected.diagnostics));
 assert.deepEqual(inspected.diagnostics.filter(d=>d.code==='DECLARED_ROUTE_OBSTRUCTED'),
  result.diagnostics.filter(d=>d.code==='DECLARED_ROUTE_OBSTRUCTED'));
});

test('a repairable 65th automatic neighbor is repaired and can pass actual Save',async()=>{
 const f=neighborLimitFixture(64),clear=structuredClone(f.scene);nativeFrame(clear,'obstacle',0,400);
 const direct=arrow(clear),last=direct.points.at(-1);
 direct.points=[[0,0],[...last]];direct.width=Math.abs(last[0]);direct.height=Math.abs(last[1]);direct.customData.locusMapAutoRoute=[];
 assert.equal(inspectSavedSemanticScene(f.projection,clear).valid,true);
 const blocked=structuredClone(clear);nativeFrame(blocked,'obstacle',0,-400);
 const repaired=await drawRepair(f,clear,blocked);
 assert.equal(repaired.status,'repaired',JSON.stringify(repaired.diagnostics));
 blocked.elements=reconcileMapPresentation(f.projection,clear.elements,blocked.elements);
 assert.ok(arrow(blocked).points.length>2);
 const live=inspectSavedSemanticScene(f.projection,blocked,{baselineScene:clear});
 assert.equal(live.valid,true,JSON.stringify(live.diagnostics));
 const reopened=await loadChainBundle(await saveChainBundle({model:f.model,chain:f.chain,scenes:{[f.viewId]:blocked},baselineScenes:{[f.viewId]:clear}}));
 assert.deepEqual(arrow(reopened.scenes[f.viewId]).points,arrow(blocked).points);
});

test('truncating improvement of safe neighbors warns without refusing actual Save',async()=>{
 const f=neighborLimitFixture(80),clear=structuredClone(f.scene);nativeFrame(clear,'obstacle',0,400);
 const result=await drawRepair(f,f.scene,clear);
 assert.notEqual(result.status,'refused',JSON.stringify(result.diagnostics));
 assert.ok(result.diagnostics.some(d=>d.code==='ROUTE_COMPARISON_LIMIT'&&d.severity==='warning'));
 clear.elements=reconcileMapPresentation(f.projection,f.scene.elements,clear.elements);
 const check=inspectSavedSemanticScene(f.projection,clear,{baselineScene:f.scene});
 assert.equal(check.valid,true,JSON.stringify(check.diagnostics));
 await saveChainBundle({model:f.model,chain:f.chain,scenes:{[f.viewId]:clear},baselineScenes:{[f.viewId]:f.scene}});
});

test('refused provenance is explicit and independent of diagnostic names',async()=>{
 const {applyDrawGeometry}=await import('../../src/adapter/drawProjection.js');
 const f=fixture(),id=arrow(f.scene).id,before=structuredClone(f.scene.elements);
 const untouched=applyDrawGeometry(before,{status:'refused',patches:[],geometry:{autoRoutes:{[id]:[[88,0]]}},diagnostics:[{code:'DECLARED_ROUTE_OBSTRUCTED'}]});
 assert.equal(untouched,before);
 const next=applyDrawGeometry(before,{status:'refused',patches:[{elementId:id,changes:{x:123456}}],geometry:{labelAnchors:{[id]:{at:0.1}},autoRoutes:{[id]:[[88,0]]}},retainedAutoRoutes:{[id]:[[24,0]]},diagnostics:[{code:'OTHER_REFUSAL'}]});
 assert.deepEqual(next.find(e=>e.id===id).customData.locusMapAutoRoute,[[24,0]]);
 assert.equal(next.find(e=>e.id===id).x,arrow(f.scene).x);
 assert.deepEqual(next.find(e=>e.id===id).customData.locusMapLabelAnchor,arrow(f.scene).customData.locusMapLabelAnchor);
});

function drawnNeighborFixture(count, label) {
 const source={schemaVersion:1,id:'drawn-neighbors',title:'Drawn neighbors',question:'Which parts stay clear?',profile:'c4-reference-v1',
  nodes:[{id:'sender',label:'Sender'},{id:'receiver',label:'Receiver'},{id:'obstacle',label:'Obstacle'},
   {id:'north-source',label:'North source'},{id:'north-target',label:'North target'}],
  relations:[...Array.from({length:count},(_,i)=>({id:`safe-${i}`,from:'north-source',to:'north-target',shape:'straight',ports:{from:{side:'right'},to:{side:'left'}}})),
   {id:'transfer',from:'sender',to:'receiver',...(label?{label:'sends parcels'}:{}),ports:{from:{side:'right'},to:{side:'left'}}}],
  layout:{mode:'explicit',positions:{sender:{x:80,y:200},receiver:{x:920,y:200},obstacle:{x:500,y:600},
   'north-source':{x:80,y:60},'north-target':{x:920,y:60}}},page:{legend:false}};
 const {model,chain}=compileDiagramSource(source),projection=projectedModel(model,chain.views[0]);
 return {model,chain,projection,scene:sceneFor(projection),viewId:chain.rootViewId};
}
for(const count of [65,80])for(const part of ['label','head','mask'])test(`Save checks drawn ${part} after ${count} safe neighbors`,async()=>{
 const f=drawnNeighborFixture(count,part!=='head'),blocked=structuredClone(f.scene);
 const shape=blocked.elements.find(e=>e.id==='lm:node:obstacle:shape');
 const target=arrow(blocked),p=worldPoints(target),lineY=p.at(-1)[1];
 const label=blocked.elements.find(e=>e.id==='lm:edge:transfer:label');
 const mask=blocked.elements.find(e=>e.id==='lm:edge:transfer:label-mask');
 // Keep the card more than four units from the central line. Only the
 // actually drawn label/mask or triangle enters the new card frame.
 const right=part==='head'?p.at(-1)[0]-12:(part==='mask'?mask.x+2:label.x+label.width/2);
 const bottom=part==='head'?lineY-5:part==='mask'?mask.y+2:label.y+label.height/2;
 move(blocked,'obstacle',right-shape.width-shape.x,bottom-shape.height-shape.y);
 assert.ok(lineY-(shape.y+shape.height)>4);
 assert.equal(inspectSavedSemanticScene(f.projection,f.scene).valid,true);
 const inspected=inspectSavedSemanticScene(f.projection,blocked,{baselineScene:f.scene});
 await assert.rejects(saveChainBundle({model:f.model,chain:f.chain,scenes:{[f.viewId]:blocked},baselineScenes:{[f.viewId]:f.scene}}),
  error=>error.code==='SEMANTIC_DRIFT'&&error.diagnostics.some(d=>d.code==='DECLARED_ROUTE_OBSTRUCTED'));
 assert.equal(inspected.valid,false,'An unrepaired drawn overlap must not pass inspection');
 const repaired=structuredClone(blocked);repaired.elements=reconcileMapPresentation(f.projection,f.scene.elements,repaired.elements);
 const check=inspectSavedSemanticScene(f.projection,repaired,{baselineScene:f.scene});
 if(check.valid) {
  const saved=await saveChainBundle({model:f.model,chain:f.chain,scenes:{[f.viewId]:repaired},baselineScenes:{[f.viewId]:f.scene}});
  assert.deepEqual((await loadChainBundle(saved)).scenes[f.viewId].elements,repaired.elements);
 } else await assert.rejects(saveChainBundle({model:f.model,chain:f.chain,scenes:{[f.viewId]:repaired},baselineScenes:{[f.viewId]:f.scene}}),
  error=>error.code==='SEMANTIC_DRIFT');
});

test('viewer warning text keeps ROUTE_COMPARISON_LIMIT nonblocking for an admitted Save',async()=>{
 const {sceneWarningMessages}=await import('../../src/viewer/sceneWarnings.js');
 const f=neighborLimitFixture(80),clear=structuredClone(f.scene);move(clear,'obstacle',0,400);
 const checked=inspectSavedSemanticScene(f.projection,clear,{baselineScene:f.scene});
 assert.equal(checked.valid,true);
 const messages=sceneWarningMessages(checked);
 assert.ok(messages.some(item=>item.code==='ROUTE_COMPARISON_LIMIT'&&/safe route/.test(item.message)&&/save this diagram/.test(item.message)));
 assert.deepEqual(sceneWarningMessages({valid:true,diagnostics:[]}),[]);
 assert.deepEqual(sceneWarningMessages({valid:false,diagnostics:checked.diagnostics}),[]);
 await saveChainBundle({model:f.model,chain:f.chain,scenes:{[f.viewId]:clear},baselineScenes:{[f.viewId]:f.scene}});
});

test('a normal move in a two-relation diagram retains diagnostics without a viewer message',async()=>{
 const {sceneWarningMessages}=await import('../../src/viewer/sceneWarnings.js');
 const {reconcilePresentation}=await import('@locus-forge/locus-draw/geometry');
 const {toDrawInput,decodeDrawSnapshot}=await import('../../src/adapter/drawProjection.js');
 const {protectedSceneParts}=await import('../../src/adapter/page.js');
 const f=gestureFixture(),moved=structuredClone(f.scene);nativeFrame(moved,'receiver',0,24);
 const parts=protectedSceneParts(f.projection);
 const repair=reconcilePresentation(toDrawInput(f.projection),decodeDrawSnapshot(f.projection,f.scene.elements,parts).snapshot,
  decodeDrawSnapshot(f.projection,moved.elements,parts).snapshot);
 assert.ok(repair.diagnostics.some(d=>d.code==='ROUTE_COMPARISON_LIMIT'&&d.searchReduced===false),JSON.stringify(repair.diagnostics));
 assert.deepEqual(sceneWarningMessages(repair),[]);
 moved.elements=reconcileMapPresentation(f.projection,f.scene.elements,moved.elements);
 const checked=inspectSavedSemanticScene(f.projection,moved,{baselineScene:f.scene});
 assert.equal(checked.valid,true,JSON.stringify(checked.diagnostics));
 assert.equal(f.projection.edges.length,2);
 assert.deepEqual(sceneWarningMessages(checked),[]);
});

test('viewer shows only reduced route limits and keeps other warnings unchanged',async()=>{
 const {sceneWarningMessages}=await import('../../src/viewer/sceneWarnings.js');
 const ordinary={code:'ROUTE_COMPARISON_LIMIT',severity:'warning',searchReduced:false,path:'/ordinary'};
 const reduced={...ordinary,searchReduced:true,path:'/reduced'};
 const other={code:'OTHER',severity:'warning',path:'/other',message:'Another warning'};
 assert.deepEqual(sceneWarningMessages({valid:true,diagnostics:[ordinary,{...ordinary,searchReduced:undefined},reduced,other]}).map(d=>d.path),['/reduced','/other']);
 assert.equal(sceneWarningMessages({valid:true,diagnostics:[other]})[0].message,other.message);
});

test('one repair upgrades an ordinary first limit when later neighbors are truncated',async()=>{
 const ordinary=neighborLimitFixture(0),one=structuredClone(ordinary.scene);nativeFrame(one,'receiver',0,24);
 const control=await drawRepair(ordinary,ordinary.scene,one);
 assert.notEqual(control.status,'refused',JSON.stringify(control.diagnostics));
 assert.equal(control.diagnostics.length,1);
 assert.equal(control.diagnostics[0].code,'ROUTE_COMPARISON_LIMIT');
 assert.equal(control.diagnostics[0].searchReduced,false);
 assert.equal(control.diagnostics[0].path,'/inspection/labels/transfer');
 const crowded=neighborLimitFixture(80),moved=structuredClone(crowded.scene);nativeFrame(moved,'receiver',0,24);
 const result=await drawRepair(crowded,crowded.scene,moved);
 assert.notEqual(result.status,'refused',JSON.stringify(result.diagnostics));
 const limits=result.diagnostics.filter(d=>d.code==='ROUTE_COMPARISON_LIMIT');
 assert.equal(limits.length,1);assert.equal(limits[0].searchReduced,true);
 assert.match(limits[0].path,/safe-\d+$/);
});

for (const shape of ['orthogonal', 'curved']) test(`opposite ${shape} routes and anchors return exactly on native-shaped Undo and Redo after framed card moves`, async () => {
 const source={schemaVersion:1,id:'opposite-parcels',title:'Parcel exchange',question:'Which parcel returns?',profile:'c4-reference-v1',
  nodes:[{id:'sender',label:'Orders',technology:'OrderService',body:'Accepts the order and tracks its state.'},
   {id:'receiver',label:'Warehouse',technology:'StockAdapter',body:'Reserves stock and confirms shipment.'}],
  relations:[{id:'outbound',from:'sender',to:'receiver',label:'snapshot of accepted requests'},
   {id:'inbound',from:'receiver',to:'sender',label:'events and acknowledgments'}],
  layout:{mode:'grid',routing:shape,cells:{sender:[0,0],receiver:[0,1]},gap:[128,96]},page:{legend:false}};
 const {model,chain}=compileDiagramSource(source),projection=projectedModel(model,chain.views[0]),viewId=chain.rootViewId;
 const built=sceneFor(projection);
 const routeHistory=new Map();
 const reconcile=(before,current)=>({...current,elements:reconcileMapPresentation(projection,before.elements,current.elements,undefined,{routeHistory})});
 const check=scene=>{const result=inspectSavedSemanticScene(projection,scene);assert.equal(result.valid,true,JSON.stringify(result.diagnostics));};
 const routes=scene=>scene.elements.filter(e=>e.customData?.locusMap?.role==='arrow').map(e=>({id:e.id,x:e.x,y:e.y,points:e.points,
  autoRoute:e.customData.locusMapAutoRoute,labelAnchor:e.customData.locusMapLabelAnchor}));
 let prior=built;
 for(let frame=0;frame<8;frame++) {
  const current=structuredClone(prior);nativeFrame(current,'receiver',27,9);
  prior=reconcile(prior,current);check(prior);
 }
 assert.notDeepEqual(routes(prior),routes(built));
 const reopened=(await loadChainBundle(await saveChainBundle({model,chain,scenes:{[viewId]:prior}}))).scenes[viewId];
 let dragged=reopened;
 for(let frame=0;frame<8;frame++) {
  const current=structuredClone(dragged);nativeFrame(current,'receiver',-34,0);
  dragged=reconcile(dragged,current);check(dragged);
 }
 assert.notDeepEqual(routes(dragged),routes(reopened));
 // NEVER repairs are absent from history: move only the card and bound ends.
 const undoInput=structuredClone(dragged);nativeFrame(undoInput,'receiver',272,0);
 for(const e of undoInput.elements.filter(e=>e.type==='arrow')) {
  const prior=dragged.elements.find(old=>old.id===e.id);
  assert.deepEqual(e.customData,prior.customData);
  worldPoints(e).slice(1,-1).forEach((point,i)=>point.forEach((v,axis)=>assert.ok(Math.abs(v-worldPoints(prior)[i+1][axis])<1e-8)));
 }
 const undone=reconcile(dragged,undoInput);check(undone);
 assert.deepEqual(routes(undone),routes(reopened));
 const redoInput=structuredClone(undone);nativeFrame(redoInput,'receiver',-272,0);
 const redone=reconcile(undone,redoInput);check(redone);
 assert.deepEqual(routes(redone),routes(dragged));
 for(const scene of [undone,redone]) {
  const loaded=await loadChainBundle(await saveChainBundle({model,chain,scenes:{[viewId]:scene}}));
  assert.deepEqual(routes(loaded.scenes[viewId]),routes(scene));
 }
});

test('manual route provenance stays stale through attached card move, Undo and Redo', async () => {
 const routeHistory=new Map();
 const f=fixture(),manual=structuredClone(f.scene),main=arrow(manual);
 for(const point of main.points.slice(2,-2))point[1]-=80;
 main.height=Math.max(...main.points.map(p=>p[1]))-Math.min(...main.points.map(p=>p[1]));
 manual.elements=reconcileMapPresentation(f.projection,f.scene.elements,manual.elements,undefined,{routeHistory});
 const value=structuredClone(arrow(manual).customData.locusMapAutoRoute);
 assert.notDeepEqual(arrow(manual).points.slice(1,-1),value);
 let moved=manual;
 for(let frame=0;frame<4;frame++) {
  const current=structuredClone(moved);nativeFrame(current,'sender',-8,8);
  current.elements=reconcileMapPresentation(f.projection,moved.elements,current.elements,undefined,{routeHistory});moved=current;
  assert.deepEqual(arrow(moved).customData.locusMapAutoRoute,value);
 }
 const undone={...manual,elements:reconcileMapPresentation(f.projection,moved.elements,structuredClone(manual.elements),undefined,{routeHistory})};
 assert.deepEqual(arrow(undone).points,arrow(manual).points);
 const redone={...moved,elements:reconcileMapPresentation(f.projection,undone.elements,structuredClone(moved.elements),undefined,{routeHistory})};
 assert.deepEqual(arrow(redone).points,arrow(moved).points);
 assert.equal(routeHistory.size,0);
 for(const scene of [undone,redone]) {
  assert.deepEqual(arrow(scene).customData.locusMapAutoRoute,value);
  assert.notDeepEqual(arrow(scene).points.slice(1,-1),value);
  const check=inspectSavedSemanticScene(f.projection,scene);assert.equal(check.valid,true,JSON.stringify(check.diagnostics));
  await loadChainBundle(await saveChainBundle({model:f.model,chain:f.chain,scenes:{[f.viewId]:scene}}));
 }
});

test('remembered automatic routes never replace a later manual bend at the same card layout',()=>{
 const f=fixture(),routeHistory=new Map(),away=structuredClone(f.scene);
 nativeFrame(away,'obstacle',0,400);
 away.elements=reconcileMapPresentation(f.projection,f.scene.elements,away.elements,undefined,{routeHistory});
 const back=structuredClone(away);nativeFrame(back,'obstacle',0,-400);
 back.elements=reconcileMapPresentation(f.projection,away.elements,back.elements,undefined,{routeHistory});
 assert.ok(routeHistory.size>0);
 const manual=structuredClone(back),main=arrow(manual);
 for(const point of main.points.slice(2,-2))point[1]-=80;
 main.height=Math.max(...main.points.map(p=>p[1]))-Math.min(...main.points.map(p=>p[1]));
 manual.elements=reconcileMapPresentation(f.projection,back.elements,manual.elements,undefined,{routeHistory});
 const manualPoints=structuredClone(arrow(manual).points),stale=structuredClone(arrow(manual).customData.locusMapAutoRoute);
 let previous=manual;
 for(const dy of [400,-400]) {
  const current=structuredClone(previous);nativeFrame(current,'obstacle',0,dy);
  current.elements=reconcileMapPresentation(f.projection,previous.elements,current.elements,undefined,{routeHistory});
  assert.deepEqual(arrow(current).points,manualPoints);
  assert.deepEqual(arrow(current).customData.locusMapAutoRoute,stale);
  assert.equal(inspectSavedSemanticScene(f.projection,current).valid,true);
  previous=current;
 }
});
