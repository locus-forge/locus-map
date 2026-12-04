import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {reconcilePresentation,measureRoute} from '@locus-forge/locus-draw/geometry';
import {projectedModel} from '../../src/chain/projection.js';
import {toDrawInput,decodeDrawSnapshot} from '../../src/adapter/drawProjection.js';
import {protectedSceneParts} from '../../src/adapter/page.js';
import {reconcileMapPresentation} from '../../src/adapter/editGeometry.js';
import {saveChainBundle,loadChainBundle} from '../../src/bundle/chain.js';
import {inspectSavedSemanticScene} from '../../src/adapter/semanticAdmission.js';

const fixture=JSON.parse(await readFile(new URL('../fixtures/native-endpoint-refusal.json',import.meta.url),'utf8'));
const id='lm:edge:order-flow:arrow';
const arrow=s=>s.elements.find(e=>e.id===id);
const world=a=>a.points.map(p=>[a.x+p[0],a.y+p[1]]);
const interior=a=>a.points.slice(1,-1).map(p=>[p[0]-a.points[0][0],p[1]-a.points[0][1]]);
function setPoints(a,points) {
 a.x=points[0][0];a.y=points[0][1];a.points=points.map(p=>[p[0]-a.x,p[1]-a.y]);
 a.width=Math.max(...points.map(p=>p[0]))-Math.min(...points.map(p=>p[0]));
 a.height=Math.max(...points.map(p=>p[1]))-Math.min(...points.map(p=>p[1]));
}
function moveTarget(s,x,y,drift=0) {
 const shape=s.elements.find(e=>e.id==='lm:node:target:shape'),dx=x-shape.x,dy=y-shape.y;
 for(const e of s.elements)if(e.customData?.locusMap?.kind==='node'&&e.customData.locusMap.semanticId==='target'){e.x+=dx;e.y+=dy;}
 const a=arrow(s),points=world(a);points.at(-1)[0]+=dx;points.at(-1)[1]+=dy;points[0][0]+=drift;setPoints(a,points);
}
function setup() {
 const f=structuredClone(fixture);f.projection=projectedModel(f.model,f.chain.views[0]);f.viewId=f.chain.rootViewId;
 const parts=protectedSceneParts(f.projection);
 f.repair=(before,current)=>reconcilePresentation(toDrawInput(f.projection),decodeDrawSnapshot(f.projection,before.elements,parts).snapshot,
  decodeDrawSnapshot(f.projection,current.elements,parts).snapshot,{restoreBoundEndpoints:true});
 f.apply=(before,current)=>({...current,elements:reconcileMapPresentation(f.projection,before.elements,current.elements,undefined,{restoreBoundEndpoints:true})});
 return f;
}
for(const frames of [1,3])for(const at of [0.3,0.5])test(`fractional native target sequence (${frames} refusals, at=${at}) recovers and saves an automatic simple route`,async()=>{
 const f=setup();let before=f.before,current=f.blocked;
 arrow(before).customData.locusMapLabelAnchor.at=at;arrow(current).customData.locusMapLabelAnchor.at=at;
 for(let frame=0;frame<frames;frame++) {
  if(frame){current=structuredClone(before);moveTarget(current,645+frame,361.7+frame*0.5,0.413);}
  const result=f.repair(before,current);
  assert.equal(result.status,'refused',JSON.stringify(result.diagnostics));assert.deepEqual(result.patches,[]);
  assert.deepEqual(result.geometry.autoRoutes[id],arrow(before).customData.locusMapAutoRoute);
  assert.deepEqual(result.retainedAutoRoutes?.[id],interior(arrow(current)));
  const applied=f.apply(before,current);
  assert.deepEqual(applied.elements.map(({customData,...e})=>e),current.elements.map(({customData,...e})=>e));
  before=applied;
 }
 current=structuredClone(before);moveTarget(current,829.4944591081489,421.0020590253946);
 const settled=f.apply(before,current),a=arrow(settled),points=world(a);
 assert.deepEqual(a.customData.locusMapAutoRoute,interior(a));assert.ok(points.length<=6,JSON.stringify(points));
 assert.ok(points.slice(1).every((p,i)=>p[0]>=points[i][0]-1e-6),JSON.stringify(points));
 assert.ok(measureRoute(a).length<=708);assert.equal(a.customData.locusMapLabelAnchor.at,0.4);
 const inspected=inspectSavedSemanticScene(f.projection,settled,{baselineScene:f.before});
 assert.equal(inspected.valid,true,JSON.stringify(inspected.diagnostics));
 const saved=await saveChainBundle({model:f.model,chain:f.chain,scenes:{[f.viewId]:settled},baselineScenes:{[f.viewId]:f.before}});
 const reopened=await loadChainBundle(saved),scene=reopened.scenes[f.viewId];
 assert.deepEqual(scene.elements,settled.elements);assert.deepEqual(arrow(scene).customData.locusMapAutoRoute,interior(arrow(scene)));
});
for(const count of [1,3])test(`a manual neighbor with ${count} interior points stays manual through refusal, Save and reopening`,async()=>{
 const f=setup(),manualId='lm:edge:log:arrow',manual=s=>s.elements.find(e=>e.id===manualId);
 const points=world(manual(f.before)),authored=count===1?[[632,420]]:[[632,380],[620,420],[632,480]];
 for(const s of [f.before,f.blocked]){
  setPoints(manual(s),[points[0],...authored,points.at(-1)]);
  manual(s).customData.locusMapAutoRoute=authored.map(p=>[p[0]-points[0][0]-10,p[1]-points[0][1]]);
 }
 let before=f.before,current=f.blocked;
 for(let frame=0;frame<3;frame++) {
  if(frame){current=structuredClone(before);moveTarget(current,645+frame,361.7+frame*0.5,0.413);}
  const result=f.repair(before,current);assert.equal(result.status,'refused');assert.equal(result.retainedAutoRoutes?.[manualId],undefined);
  before=f.apply(before,current);
 }
 current=structuredClone(before);moveTarget(current,829.4944591081489,421.0020590253946);
 const settled=f.apply(before,current);
 assert.deepEqual(world(manual(settled)),[points[0],...authored,points.at(-1)]);
 assert.deepEqual(manual(settled).customData.locusMapAutoRoute,manual(f.before).customData.locusMapAutoRoute);
 assert.notDeepEqual(manual(settled).customData.locusMapAutoRoute,interior(manual(settled)));
 const saved=await saveChainBundle({model:f.model,chain:f.chain,scenes:{[f.viewId]:settled},baselineScenes:{[f.viewId]:f.before}});
 assert.deepEqual((await loadChainBundle(saved)).scenes[f.viewId].elements,settled.elements);
});
