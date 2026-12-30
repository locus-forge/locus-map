import assert from 'node:assert/strict';
import test from 'node:test';
import { syntheticModel } from '../chain/fixtures.js';
import { projectedModel } from '../../src/chain/projection.js';
import { layoutModel } from '../../src/adapter/layout.js';
import { containsBox } from '../../src/adapter/layoutDiagnostics.js';
import { composeDslChain } from '../../src/authoring/viewTree.js';

for (const edited of [false,true]) test(`shared component and message records, edited=${edited}`, () => {
  const model=syntheticModel();
  model.nodes=model.nodes.filter(n=>n.id!=='actor');model.edges=model.edges.filter(e=>e.id!=='message-api');
  if(edited){model.nodes.find(n=>n.id==='api').label='Validated input';model.edges.find(e=>e.id==='message-store').label='Writes after validation';}
  const root={id:'structure',title:'Structure',question:'Who owns the elements?',family:'component',nodeIds:['system','api','store'],maxNodes:3,
    children:[{trigger:'api',view:{id:'messages',title:'Exchange',question:'In what order does the data flow?',family:'sequence',nodeIds:['api','store'],edgeIds:['message-store'],maxNodes:2}}]};
  const chain=composeDslChain(model,{question:'Shared records',root});
  const [structure,messages]=chain.views.map(view=>projectedModel({...model,assets:{}},view));
  assert.equal(structure.nodes.find(n=>n.id==='api'),messages.nodes.find(n=>n.id==='api'));
  assert.equal(structure.edges.find(e=>e.id==='message-store'),messages.edges[0]);
  assert.equal(messages.edges[0].label,edited?'Writes after validation':'record request');
  const component=layoutModel(structure),sequence=layoutModel(messages);
  for(const id of ['api','store'])assert(containsBox(component.boxes.get('system'),component.boxes.get(id)));
  assert.deepEqual(sequence.orderedEdges.map(e=>[e.id,e.from,e.to,e.order]),[['message-store','api','store',2]]);
  assert.equal(sequence.lifelines.size,2);
  const single=composeDslChain(model,{question:'One view',root:{...root,children:[],maxNodes:18}});
  assert.equal(single.views.length,1);assert.equal(single.views[0].maxNodes,18);assert.deepEqual(single.links,[]);
  assert.throws(()=>composeDslChain(model,{question:'Small budget',root:{...root,maxNodes:2}}),e=>e.diagnostics?.some(d=>d.code==='VIEW_BUDGET_EXCEEDED'));
});
