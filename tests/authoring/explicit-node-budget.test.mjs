import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { composeDslChain } from '../../src/authoring/viewTree.js';
import { STRUCTURED_CHAIN_LIMITS, validateChain } from '../../src/chain/index.js';
import { projectView } from '../../src/adapter/chain.js';
import { createChainBundle, loadChainBundle } from '../../src/bundle/chain.js';
import { sceneFor } from '../adapter/helpers.js';
import { buildAcceptedPacket } from '../research/fixtures.mjs';
import { admitResearchStage, researchStageInputs, validateResearchContract } from '../../src/research/contract.js';
const contract=JSON.parse(await readFile(new URL('../../skills/locus-map-research/references/stages.json',import.meta.url)));
function model(count=14){return {schemaVersion:1,id:'workflow',title:'Individual workflow stages',nodes:Array.from({length:count},(_,i)=>({id:`stage-${i}`,label:`Stage ${i}`,body:'A separately requested workflow stage.',kind:'component',status:'current',evidence:[],technical:{presentation:'explained-v4',type:'Component',responsibility:'Retain individual stage identity.'}})),edges:[],layout:{family:'semantic'},evidence:{}};}
function definition(m,maxNodes){return {question:'What are the individual stages?',root:{id:'workflow',title:'Workflow',question:'Which stages are individually represented?',family:'semantic',nodeIds:m.nodes.map(n=>n.id),...(maxNodes===undefined?{}:{maxNodes}),arrange:({nodes,layout})=>layout.column(nodes,{gap:120})}};}
const has=code=>e=>e.diagnostics?.some(d=>d.code===code);

test('selected membership supplies the default budget and explicit14 permits fourteen without changing file shape',()=>{
 assert.equal(STRUCTURED_CHAIN_LIMITS.nodes,500);
 const small=model(8),normal=composeDslChain(small,definition(small));assert.equal(normal.views[0].maxNodes,8);
 const m=model();assert.equal(composeDslChain(m,definition(m)).views[0].maxNodes,14);
 const c=composeDslChain(m,definition(m,14));assert.equal(c.schemaVersion,2);assert.equal(c.views.length,1);assert.deepEqual(c.links,[]);assert.equal(c.views[0].nodeIds.length,14);assert.ok(validateChain(c,m).valid);
});

test('declared budget is binding and malformed or resource-overflow budgets remain refused',()=>{
 const m=model(15);assert.throws(()=>composeDslChain(m,definition(m,14)),has('VIEW_BUDGET_EXCEEDED'));
 for(const limit of [0,1.5,'14',501,null])assert.throws(()=>composeDslChain(m,definition(m,limit)),has('VIEW_BUDGET'));
 const c=composeDslChain(m,definition(m,15));for(const limit of [undefined,0,1.5,'14',501]){const bad=structuredClone(c);bad.views[0].maxNodes=limit;assert.ok(!validateChain(bad,m).valid);}
 const huge=model(501);assert.throws(()=>composeDslChain(huge,definition(huge,501)));
});

test('fourteen-stage chain and native scene survive bundle save/reopen with identities intact',async()=>{
 const m=model(),chain=composeDslChain(m,definition(m,14));const scenes={workflow:sceneFor(projectView(m,chain,'workflow'))};
 const loaded=await loadChainBundle(JSON.stringify(await createChainBundle({model:m,chain,scenes})));
 assert.deepEqual(loaded.model.nodes,m.nodes);assert.deepEqual(loaded.chain,chain);assert.equal(loaded.scenes.workflow.elements.length,scenes.workflow.elements.length);
 const invalid=structuredClone(chain);invalid.views[0].presentationProfile='unknown-profile';assert.ok(!validateChain(invalid,m).valid);
});
