import React from 'react';
import {createRoot} from 'react-dom/client';
import {createScene,inspectSavedSemanticScene} from '../../src/adapter/index.js';
import {compileDiagramSource} from '../../src/authoring/diagramSource.js';
import {projectedModel} from '../../src/chain/projection.js';
import {loadChainBundle,saveChainBundle} from '../../src/bundle/chain.js';
import {DiagramViewer} from '../../src/viewer/DiagramViewer.jsx';

// Pointer gestures drive the official drag and history actions. The detour makes the landing
// route depend on the path, so only route memory, not a fresh repair, can return it exactly.
const output=document.querySelector('#result'),root=createRoot(document.querySelector('#root'));
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const assert=(value,message)=>{if(!value)throw new Error(message);};
async function until(predicate,message) {
 const deadline=Date.now()+15000;
 while(Date.now()<deadline){if(predicate())return;await sleep(30);}
 throw new Error(message);
}
const routes=scene=>JSON.stringify(scene.elements.filter(e=>e.customData?.locusMap?.role==='arrow')
 .map(e=>[e.id,e.x,e.y,e.points,e.customData.locusMapAutoRoute,e.customData.locusMapLabelAnchor]));
function assertNoRetracing(scene) {
 for(const arrow of scene.elements.filter(e=>e.customData?.locusMap?.role==='arrow')) {
  const steps=arrow.points.slice(1).map((point,index)=>[point[0]-arrow.points[index][0],point[1]-arrow.points[index][1]]);
  for(const [index,step] of steps.entries()) {
   assert(Math.hypot(...step)>.01,`Zero segment in ${arrow.id}`);
   const next=steps[index+1];
   if(next) assert(Math.abs(step[0]*next[1]-step[1]*next[0])>.01 || step[0]*next[0]+step[1]*next[1]>=0,
    `Retraced segment in ${arrow.id}`);
  }
 }
}
let api,latest;
try {
 const {model,chain}=compileDiagramSource({schemaVersion:1,id:'history-pair',title:'Parcel exchange',question:'Which parcel returns?',profile:'c4-reference-v1',
  nodes:[{id:'sender',label:'Orders',technology:'OrderService',body:'Accepts the order and tracks its state.'},
  {id:'receiver',label:'Warehouse',technology:'StockAdapter',body:'Reserves stock and confirms shipment.'}],
  relations:[{id:'outbound',from:'sender',to:'receiver',label:'snapshot of accepted requests'},
   {id:'inbound',from:'receiver',to:'sender',label:'events and acknowledgments'}],
  layout:{mode:'grid',routing:'orthogonal',cells:{sender:[0,0],receiver:[0,1]},gap:[128,96]},page:{legend:false}});
 const projection=projectedModel(model,chain.views[0]),viewId=chain.rootViewId;
 root.render(<DiagramViewer model={projection} scene={await createScene(projection)}
  inspectScene={inspectSavedSemanticScene} onReady={value=>{api=value;}} onSceneChange={value=>{latest=value;}}/>);
 await until(()=>api&&latest&&!document.querySelector('.lm-mode button')?.disabled,'Viewer did not install');
 document.querySelectorAll('.lm-mode button')[1].click();await sleep(100);
 const canvas=document.querySelector('canvas.interactive');
 const pointer=(type,x,y,button,buttons)=>canvas.dispatchEvent(new PointerEvent(type,{bubbles:true,cancelable:true,composed:true,
  pointerId:1,pointerType:'mouse',isPrimary:true,button,buttons,clientX:x,clientY:y}));
 const receiver=()=>api.getSceneElements().find(e=>e.id==='lm:node:receiver:shape');
 // Each stop is a card offset from the gesture start; the card lands on the last one.
 async function move(...stops) {
  const {scrollX,scrollY,zoom,offsetLeft,offsetTop}=api.getAppState(),shape=receiver(),{x:startX,y:startY}=shape;
  const x=(shape.x+shape.width/2+scrollX)*zoom.value+offsetLeft,y=(shape.y+shape.height/2+scrollY)*zoom.value+offsetTop;
  pointer('pointermove',x,y,-1,0);await sleep(40);
  pointer('pointerdown',x,y,0,1);await sleep(40);
  let from=[0,0];
  for(const stop of stops) {
   for(let step=1;step<=6;step++) {
    const dx=from[0]+(stop[0]-from[0])*step/6,dy=from[1]+(stop[1]-from[1])*step/6;
    pointer('pointermove',x+dx*zoom.value,y+dy*zoom.value,-1,1);await sleep(40);
   }
   from=stop;
  }
  pointer('pointerup',x+from[0]*zoom.value,y+from[1]*zoom.value,0,0);await sleep(200);
  assert(Math.abs(receiver().x-startX-from[0])<.5&&Math.abs(receiver().y-startY-from[1])<.5,'Drag did not move the card');
  assert(inspectSavedSemanticScene(projection,latest).valid,'Move produced drift');
  assertNoRetracing(latest);
 }
 await move([216,72]);
 const before=structuredClone(latest),beforeRoutes=routes(before);
 await move([-272,160],[-272,0]);
 const after=structuredClone(latest),afterRoutes=routes(after);
 assert(beforeRoutes!==afterRoutes,'Move did not change the pair');
 const editor=document.querySelector('.excalidraw');editor.focus();
 // Excalidraw binds history to Cmd on Apple platforms and Ctrl elsewhere.
 const shortcut=/Mac|iPod|iPhone|iPad/.test(navigator.platform)?{metaKey:true}:{ctrlKey:true};
 editor.dispatchEvent(new KeyboardEvent('keydown',{key:'z',code:'KeyZ',...shortcut,bubbles:true,cancelable:true}));
 await until(()=>routes(latest)===beforeRoutes,'Official Undo did not restore the exact pair');
 await sleep(100);
 editor.dispatchEvent(new KeyboardEvent('keydown',{key:'z',code:'KeyZ',...shortcut,shiftKey:true,bubbles:true,cancelable:true}));
 await until(()=>routes(latest)===afterRoutes,'Official Redo did not restore the exact pair');
 assert(inspectSavedSemanticScene(projection,latest).valid,'Redo produced drift');
 for(const scene of [before,after,latest]) {
  assertNoRetracing(scene);
  const reopened=await loadChainBundle(await saveChainBundle({model,chain,scenes:{[viewId]:scene}}));
  assert(routes(reopened.scenes[viewId])===routes(scene),'Save/reopen changed routes');
 }
 output.textContent=JSON.stringify({ok:true,officialUndo:true,officialRedo:true,saveReopen:true});
} catch(error){output.textContent=JSON.stringify({ok:false,error:error.stack,diagnostics:error.diagnostics??[]});}
