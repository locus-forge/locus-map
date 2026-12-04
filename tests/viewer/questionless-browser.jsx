import React from 'react';
import { createRoot } from 'react-dom/client';
import { compileDiagramSource } from '../../src/authoring/diagramSource.js';
import { parseAndValidateChain } from '../../src/chain/index.js';
import { ViewChainViewer } from '../../src/viewer/ViewChainViewer.jsx';

const output = document.querySelector('#result');
const assert = (value, message) => { if (!value) throw new Error(message); };
async function until(test, message) {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) { if (test()) return; await new Promise(resolve => setTimeout(resolve, 30)); }
  throw new Error(message);
}
try {
  const { model, chain: compiled } = compileDiagramSource({ schemaVersion: 1, id: 'questionless', title: 'Parcel dispatch', profile: 'c4-reference-v1',
    nodes: [{id:'sender',label:'Sender',kind:'component'},{id:'receiver',label:'Receiver',kind:'component'}],
    relations: [{id:'send',from:'sender',to:'receiver',label:'sends'}], layout:{mode:'grid',cells:{sender:[0,0],receiver:[0,1]}} });
  const input = JSON.parse(JSON.stringify(compiled)), overview = input.views[0];
  delete overview.page;
  input.views.push({...overview,id:'detail',title:'Detailed dispatch'});
  input.links=[{fromViewId:overview.id,trigger:'sender',toViewId:'detail'}];
  const chain = parseAndValidateChain(input, model);
  let api;
  createRoot(document.querySelector('#root')).render(<ViewChainViewer model={model} chain={chain} onReady={value=>{api=value;}} />);
  await until(()=>api && document.querySelector('.lm-mode button:not(:disabled)'), 'view did not install');
  const heading=document.querySelector('.lm-chain-heading'), title=heading.querySelector('h1'), style=getComputedStyle(heading);
  assert(!heading.querySelector('p'), 'absent question created an empty heading paragraph');
  const expected=title.getBoundingClientRect().height+parseFloat(style.paddingTop)+parseFloat(style.paddingBottom);
  assert(Math.abs(heading.getBoundingClientRect().height-expected)<1.5, 'absent question retained heading spacing');
  await until(()=>document.querySelector('.lm-drilldown button'), 'linked view drilldown missing');
  document.querySelector('.lm-drilldown button').focus();
  await until(()=>document.querySelector('[role="tooltip"]'), 'linked view tooltip missing');
  const tooltip=document.querySelector('[role="tooltip"]');
  assert(tooltip.querySelector('strong').textContent==='Detailed dispatch','tooltip lost the target title');
  assert(!tooltip.querySelector('span'), 'absent target question created an empty tooltip span');
  assert(tooltip.children.length===2,'tooltip retained an extra spacing track');
  output.textContent=JSON.stringify({ok:true,pageLessHeading:true,noQuestionGap:true,linkedTooltip:true,noEmptyTooltipTrack:true});
} catch(error) { output.textContent=JSON.stringify({ok:false,error:error.stack}); }
