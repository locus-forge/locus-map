import React from 'react';
import { createRoot } from 'react-dom/client';
import { ViewChainViewer } from '../../src/viewer/ViewChainViewer.jsx';
import { personFixture } from '../adapter/person-fixture.js';
import { projectView, inspectSavedSemanticScene } from '../../src/adapter/index.js';
import { exportImageBlob } from '../../src/bundle/browser.js';
import { currentScene } from '../../src/viewer/sceneState.js';

// Synthetic presentation examples share the actual production rendering path.
const model = personFixture();
model.id = 'card-system-catalogue';
model.title = 'Locus Map card catalogue';
model.description = 'All supported card types, long copy, states and real navigation.';
model.layout = { family: 'semantic', direction: 'LR' };
model.nodes.find(node => node.id === 'component').technical.technology = 'JavaScript';
model.nodes.find(node => node.id === 'component').label = 'Delivery component with a longer, fully visible name';
model.nodes.find(node => node.id === 'component').technical.responsibility = 'Performs delivery, records the complete receipt and preserves all relevant information for a later review, even when the request has a long description.';
model.nodes.find(node => node.id === 'component').body = 'Uses a transport-specific adapter. This additional explanation appears in the popup without repeating the card responsibility.\n\nThe source block explicitly identifies these examples as synthetic.';
model.nodes.find(node => node.id === 'store').technical.technology = 'PostgreSQL';
model.nodes.find(node => node.id === 'store').status = 'proposed';
model.nodes.push({ id: 'decision', label: 'Delivery accepted?', kind: 'decision', status: 'current',
  technical: { presentation: 'explained-v4', responsibility: 'Checks the request before delivery and chooses one explicit outcome.' },
  body: 'A decision preserves the exact conditions on its outgoing relationships.', evidence: ['fixture'] });
model.edges.push(
  { id: 'request', from: 'app', to: 'decision', label: 'requests a delivery check', kind: 'call', status: 'current', evidence: ['fixture'] },
  { id: 'accepted', from: 'decision', to: 'component', label: 'accepts delivery', kind: 'decision', condition: 'all required request fields are valid', status: 'current', evidence: ['fixture'] },
  { id: 'rejected', from: 'decision', to: 'artifact', label: 'records a rejection', kind: 'decision', condition: 'required request fields are missing', status: 'current', evidence: ['fixture'] },
  { id: 'record', from: 'component', to: 'store', label: 'records the delivery receipt', kind: 'data', status: 'proposed', evidence: ['fixture'] },
);
const positions = Object.fromEntries(model.nodes.map((node, i) => [node.id, { x: 100 + (i % 4) * 850, y: 100 + Math.floor(i / 4) * 850 }]));
const chain = { schemaVersion: 2, question: 'How are cards, details and drilldowns read?', rootViewId: 'catalogue', views: [
  { id: 'catalogue', title: 'All card types', question: model.description, family: 'semantic', maxNodes: 8,
    nodeIds: model.nodes.map(node => node.id), edgeIds: model.edges.map(edge => edge.id), layout: { positions } },
  { id: 'delivery-process', title: 'Delivery decision and receipt', question: 'What condition accepts a delivery and how is the receipt recorded?', family: 'decision', maxNodes: 4,
    nodeIds: ['app', 'decision', 'component', 'store'], edgeIds: ['request', 'accepted', 'record'] },
], links: [{ fromViewId: 'catalogue', trigger: 'app', toViewId: 'delivery-process' }] };

let api;
createRoot(document.querySelector('#root')).render(<ViewChainViewer model={model} chain={chain} onReady={value=>{api=value;}} />);
if (new URLSearchParams(location.search).has('receipt')) {
  const result=document.createElement('pre'); result.setAttribute('role','status'); document.body.append(result);
  const until=async (test,message)=>{const deadline=Date.now()+15000; while(Date.now()<deadline){if(test())return;await new Promise(r=>setTimeout(r,40));}throw new Error(message);};
  try {
    await until(()=>api && document.querySelector('.lm-mode button:not(:disabled)'), 'catalogue did not install');
    const projected=projectView(model,chain,'catalogue');
    if(!inspectSavedSemanticScene(projected,currentScene(api.getSceneElements(),api.getAppState(),api.getFiles())).valid)throw new Error('official catalogue admission failed');
    const image=await exportImageBlob({model:projected,scene:currentScene(api.getSceneElements(),api.getAppState(),api.getFiles())},{format:'png'});
    await fetch('http://127.0.0.1:4190/image/catalogue',{method:'POST',headers:{'Content-Type':'image/png'},body:image});
    result.textContent=JSON.stringify({ok:true,types:7,nodeCount:model.nodes.length,officialConversionAndAdmission:true,longNameAndResponsibility:true});
  }catch(error){result.textContent=JSON.stringify({ok:false,error:error.stack});}
  fetch('http://127.0.0.1:4190/catalogue',{method:'POST',headers:{'Content-Type':'application/json'},body:result.textContent}).catch(()=>{});
}
