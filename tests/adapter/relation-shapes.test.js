import {validateDiagramPresentation} from '../../src/contract/diagramPresentation.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import {compileDiagramSource} from '../../src/authoring/diagramSource.js';
import {projectedModel} from '../../src/chain/projection.js';
import {inspectSavedSemanticScene} from '../../src/adapter/semanticAdmission.js';
import {reconcileMapPresentation, admitDiagramRepairGeometry} from '../../src/adapter/editGeometry.js';
import {createChainBundle,saveChainBundle,loadChainBundle} from '../../src/bundle/chain.js';
import {evaluateDiagramChecks} from '../../src/authoring/diagramChecks.js';
import {sceneFor} from './helpers.js';
import {setSketch} from '../../src/adapter/drawingStyle.js';
const prepared=(shape='curved')=>{
 const source={schemaVersion:1,id:'parcels',title:'Parcel delivery',question:'Who receives the parcel?',profile:'c4-reference-v1',nodes:[{id:'a',label:'Sender'},{id:'b',label:'Receiver'}],relations:[{id:'a-b',from:'a',to:'b',label:'sends',shape,ports:{from:{side:'right'},to:{side:'left'}}}],layout:{mode:'explicit',routing:'orthogonal',positions:{a:{x:80,y:120},b:{x:800,y:320}}},page:{legend:{mode:'auto'}}};
 const {model,chain}=compileDiagramSource(source), projection=projectedModel(model,chain.views[0]),viewId=chain.rootViewId;
 return {source,model,chain,projection,viewId,scene:sceneFor(projection)};
};
const arrow=scene=>scene.elements.find(e=>e.customData?.locusMap?.kind==='edge' && e.customData.locusMap.role==='arrow');
for(const shape of ['orthogonal','rounded','straight','curved'])test(`portable ${shape} survives save, cold load and catalog projection`,async()=>{
 const x=prepared(shape), before=structuredClone(x.scene);
 assert.equal(inspectSavedSemanticScene(x.projection,x.scene).valid,true);
 const bundle=await createChainBundle({model:x.model,chain:x.chain,scenes:{[x.viewId]:x.scene}});
 const loaded=await loadChainBundle(JSON.stringify(bundle));
 assert.deepEqual(loaded.scenes[x.viewId].elements,before.elements);
 assert.equal(loaded.model.layout.presentation.relations['a-b'].shape,shape);
 assert.equal(loaded.chain.views[0].layout.presentation.relations['a-b'].shape,shape);
 assert.deepEqual(x.scene,before);
 const measurement=evaluateDiagramChecks({model:x.projection,scene:x.scene,officialBrowser:false});
 assert.equal(measurement.checks.find(c=>c.code==='MEASUREMENT_COMPLETE').passed,true);
});
for(const shape of ['straight','curved'])test(`Map preserves ${shape} through sequential endpoint edits and refuses semantic or sample changes`,async()=>{
 const x=prepared(shape);let previous=x.scene;
 for(const node of ['a','b']) {
  const incoming=structuredClone(previous);
  for(const e of incoming.elements)if(e.customData?.locusMap?.kind==='node' && e.customData.locusMap.semanticId===node)e.y+=40;
  const elements=reconcileMapPresentation(x.projection,previous.elements,incoming.elements,(e,changes)=>({...e,...changes}));
  const next={...incoming,elements};
  assert.equal(inspectSavedSemanticScene(x.projection,next,{baselineScene:previous}).valid,true);
  const bundle=await saveChainBundle({model:x.model,chain:x.chain,scenes:{[x.viewId]:next},baselineScenes:{[x.viewId]:previous}});
  const loaded=await loadChainBundle(bundle);assert.deepEqual(loaded.scenes[x.viewId].elements,next.elements);
  previous=next;
 }
 for(const mutate of [
  s=>{arrow(s).points.reverse();},
  s=>{arrow(s).roundness=shape==='curved'?null:{type:2};},
  s=>{[arrow(s).startBinding,arrow(s).endBinding]=[arrow(s).endBinding,arrow(s).startBinding];},
  s=>{arrow(s).startArrowhead=arrow(s).endArrowhead;arrow(s).endArrowhead=null;},
  s=>{s.elements.find(e=>e.id.includes(':legend:') && e.type==='arrow').roundness=shape==='curved'?null:{type:2};},
  s=>{s.elements.find(e=>e.customData?.locusMap?.kind==='edge' && e.type==='text').originalText='Changed';},
 ]){
  const changed=structuredClone(previous);mutate(changed);
  assert.equal(admitDiagramRepairGeometry(x.projection,previous.elements,changed.elements),false);
  await assert.rejects(saveChainBundle({model:x.model,chain:x.chain,scenes:{[x.viewId]:changed},baselineScenes:{[x.viewId]:previous}}),e=>e.code==='SEMANTIC_DRIFT');
 }
});
test('mixed shape overrides and absent/empty relations keep their global mode',()=>{
 for(const relations of [undefined,[]]){
  const x=prepared();if(relations===undefined)delete x.source.relations;else x.source.relations=relations;x.source.layout.routing='curved';
  const compiled=compileDiagramSource(x.source);assert.equal(compiled.model.layout.presentation.routing,'curved');assert.deepEqual(compiled.model.edges,[]);
 }
 const x=prepared();x.source.relations.push({...x.source.relations[0],id:'straight',label:'returns',from:'b',to:'a',shape:'straight',ports:{from:{side:'left'},to:{side:'right'}}});
 const compiled=compileDiagramSource(x.source);
 assert.equal(compiled.model.layout.presentation.relations['a-b'].shape,'curved');assert.equal(compiled.model.layout.presentation.relations.straight.shape,'straight');
});

test('document admission refuses new shapes outside the supported profile/family',()=>{
 for(const presentation of [{routing:'curved'},{routing:'orthogonal',relations:{e:{shape:'straight'}}}]){
  const diagnostics=[];validateDiagramPresentation({presentationProfile:'legacy',layout:{presentation}},(code,path)=>diagnostics.push({code,path}));
  assert(diagnostics.some(item=>item.code==='UNSUPPORTED_ROUTE_STYLE'));
 }
 const model=structuredClone(prepared().model);model.layout.family='sequence';const diagnostics=[];
 validateDiagramPresentation(model,(code,path)=>diagnostics.push({code,path}));assert(diagnostics.some(item=>item.code==='UNSUPPORTED_ROUTE_STYLE'));
});

test('handwritten C4 text and curved links survive portable save without changing model or endpoints', async () => {
  const {source} = prepared();
  source.page.legend = false;
  const {model, chain} = compileDiagramSource(source);
  const projection = projectedModel(model, chain.views[0]);
  const plain = sceneFor(projection);
  const styled = sceneFor(projection, {style: 'handwritten', handwrittenCardFill: 'hachure'});
  const scenes = { [chain.rootViewId]: styled };
  const restored = await loadChainBundle(await saveChainBundle({model, chain, scenes}));
  const actual = restored.scenes[chain.rootViewId];
  assert.deepEqual(restored.model, model);
  assert(actual.elements.filter(e => e.type === 'text').every(e => e.fontFamily === 5));
  assert(actual.elements.some(e => e.fillStyle === 'hachure'));
  assert.deepEqual(arrow(actual).points, arrow(plain).points);
  assert.deepEqual(arrow(actual).endBinding, arrow(plain).endBinding);
  const sketched = {...styled, elements: setSketch(styled.elements, true, (e, patch) => ({...e, ...patch}))};
  assert.deepEqual(arrow(sketched), arrow(styled));
  await loadChainBundle(await saveChainBundle({model, chain, scenes: {[chain.rootViewId]: sketched}}));
  const label = styled.elements.find(e => e.customData?.locusMap?.kind === 'edge' && e.type === 'text');
  label.originalText = label.text = 'reversed';
  await assert.rejects(saveChainBundle({model, chain, scenes}), {code: 'SEMANTIC_DRIFT'});
});

test('a handwritten C4 store keeps the cylinder geometry of its wrapped description', async () => {
  const { source } = prepared('orthogonal');
  source.nodes[1] = { id: 'b', kind: 'store', label: 'Archive', body: 'Stores the approved document.' };
  const { model, chain } = compileDiagramSource(source);
  const projection = projectedModel(model, chain.views[0]);
  const scene = sceneFor(projection, { style: 'handwritten', handwrittenCardFill: 'hachure' });
  const restored = await loadChainBundle(await saveChainBundle({ model, chain, scenes: { [chain.rootViewId]: scene } }));
  const cap = scene.elements.find(element => element.customData?.locusMap?.role === 'card-cap');
  const savedCap = restored.scenes[chain.rootViewId].elements.find(element => element.id === cap.id);
  assert.deepEqual([savedCap.x, savedCap.y, savedCap.width, savedCap.height], [cap.x, cap.y, cap.width, cap.height]);
  cap.height += 10;
  assert(inspectSavedSemanticScene(projection, scene).diagnostics.some(item => item.code === 'ICON_GEOMETRY_CHANGED'));
});
