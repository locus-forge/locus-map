/** Synthetic persisted native shapes test refusals; they are not evidence of a native run. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, rm, readFile, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { mapInputSchema, mapResponseSchema, mapUnitSchema } from '../../scripts/lib/workflow/schemas.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { loadChainBundle, saveChainBundle } from '../../src/bundle/chain.js';
import { projectView } from '../../src/adapter/chain.js';
import { sceneFor } from '../adapter/helpers.js';
import { auditNativeCall } from '../../scripts/lib/workflow/native-calls.mjs';
import { outputFixture } from './output-fixture.mjs';
import { verifyMapRun } from '../../scripts/verify-locus-map-workflow-run.mjs';
import { readNativeArtifact } from '../../scripts/lib/workflow/native-artifacts.mjs';
import { startMapRoute, admitMapResponse, admitMapUnits } from '../../scripts/lib/workflow/route.mjs';
import { contract, inputFixture, budgetFixture, responseFixture, unitFixtures } from './fixtures.mjs';
const snapshotBytes = '// Synthetic persisted shape, not native execution.\n';
const snapshotDigest = createHash('sha256').update(snapshotBytes).digest('hex');
function callFixture(input = inputFixture(), stage = 'R0', value = responseFixture('R0', input, startMapRoute(contract))) {
  const authority = {runId:'synthetic-prefix', sourceIdentity:snapshotDigest, inputIdentity:'b'.repeat(64), schema:stage === 'R4' ? mapUnitSchema(contract) : mapResponseSchema(contract)};
  const start = { runId:'synthetic-prefix', phase:stage, kind:'agent_start', callId:'call-0001', label:'p1-'+stage, attempt:1, attempts:1, requestedModel:'openai-codex/gpt-6.1-sol', model:'openai-codex/gpt-6.1-sol', thinking:'high' };
  const end = { ...start, kind:'agent_end', status:'completed', replayed:false, executedModel:start.model, childSessionId:'child-1', outputAcceptance:{ source:'tool', contractVersion:4, toolName:'workflow_return', attempts:1 } };
  const child = { version:'locus.agent.run-result.v2', status:'completed', childSessionId:'child-1', executedModel:start.model, executedThinking:'high', text:JSON.stringify(value),
    outputAcceptance:{ structuredReceipt:{ version:4, contract:{ version:4, dialect:'locus-json-subset-v1', maxAttempts:2, schema:authority.schema }, sourceIdentity:authority.sourceIdentity, inputIdentity:authority.inputIdentity, schemaSha256:'c'.repeat(64), observerRevision:'codex-responses-v3', validation:'accepted', customValidation:'absent', value,
      allowances:{ outputAttempts:2, assistantTurns:input.childLimits.maxTurns, toolCalls:input.childLimits.maxToolCalls, timeoutMs:input.childLimits.timeoutMs },
      spent:{ outputAttempts:1, assistantTurns:1, toolCalls:1, elapsedMs:100 },
      rawTurns:[{ responseId:'response-1', terminal:'completed', workTools:false, calls:[{ callId:'return-1', arguments:JSON.stringify({ value }), validation:'accepted' }] }] } } };
  if (['R1','R4','R7','author','build','mapReviewer'].includes(stage)) { const receipt=child.outputAcceptance.structuredReceipt; receipt.rawTurns.unshift({responseId:'response-work',terminal:'completed',workTools:true,calls:[]}); receipt.spent.assistantTurns++;receipt.spent.toolCalls++; }
  return { authority, input, start, end, child, answer:JSON.stringify(value), value };
}
test('native call audit binds actual model/effort, typed value, raw return and finite child ledger', () => {
  const x=callFixture(); assert.deepEqual(auditNativeCall(x.input,x.start,x.end,x.child,x.answer,x.authority).value,x.value);
});
for (const [name, mutate] of [
  ['foreign call run', x=>{x.start.runId='foreign';}],
  ['foreign call phase', x=>{x.end.phase='R7';}],
  ['mixed unavailable source', x=>{x.child.outputAcceptance.structuredReceipt.sourceIdentity='unavailable';}],
  ['mixed unavailable input', x=>{x.child.outputAcceptance.structuredReceipt.inputIdentity='unavailable';}],
  ['missing source identity', x=>{delete x.child.outputAcceptance.structuredReceipt.sourceIdentity;}],
  ['foreign input identity', x=>{x.child.outputAcceptance.structuredReceipt.inputIdentity='d'.repeat(64);}],
  ['missing schema identity', x=>{delete x.child.outputAcceptance.structuredReceipt.schemaSha256;}],
  ['wrong schema', x=>{x.child.outputAcceptance.structuredReceipt.contract.schema={type:'string'};}],
  ['false output count', x=>{x.child.outputAcceptance.structuredReceipt.spent.outputAttempts=2;}],
  ['review without tools', x=>{x.start.label=x.end.label='p1-mapReviewer';}],
  ['missing output attempts', x=>{delete x.end.outputAcceptance.attempts;}],
  ['wrong output attempts', x=>{x.end.outputAcceptance.attempts=2;}],
  ['extra duplicate envelope field', x=>{x.child.outputAcceptance.structuredReceipt.rawTurns[0].calls.push({callId:'duplicate',arguments:JSON.stringify({value:x.value,extra:true}),validation:'duplicate'});}],
  ['old receipt', x=>{x.child.outputAcceptance.structuredReceipt.version=3;}],
  ['unknown child result', x=>{x.child.version='future';}],
  ['missing structured receipt', x=>{delete x.child.outputAcceptance.structuredReceipt;}],
  ['different effective effort', x=>{x.child.executedThinking='low';}],
  ['different executed model', x=>{x.end.executedModel='other/model';}],
  ['replayed child', x=>{x.end.replayed=true;}],
  ['retry beyond one physical attempt', x=>{x.start.attempt=2;}],
  ['unbounded child limit', x=>{x.child.outputAcceptance.structuredReceipt.allowances.toolCalls='unbounded';}],
  ['exhausted tool budget', x=>{x.child.outputAcceptance.structuredReceipt.spent.toolCalls=10000;}],
  ['different accepted value', x=>{x.child.outputAcceptance.structuredReceipt.value={status:'accepted'};}],
  ['unknown observer', x=>{x.child.outputAcceptance.structuredReceipt.observerRevision='future';}],
  ['mixed raw batch', x=>{x.child.outputAcceptance.structuredReceipt.rawTurns[0].workTools=true;}],
  ['unproven terminal', x=>{x.child.outputAcceptance.structuredReceipt.rawTurns[0].terminal='failed';}],
]) test(`native call audit refuses ${name}`,()=>{const x=callFixture();mutate(x);assert.throws(()=>auditNativeCall(x.input,x.start,x.end,x.child,x.answer,x.authority));});
async function persistedPrefix(complete = false, files = false, refused = false) {
  const root=await realpath(await mkdtemp(resolve(tmpdir(),'map-native-fixture-'))),runId='synthetic-prefix';
  const runDir=resolve(root,'.locus-pi/runs',runId); await mkdir(resolve(runDir,'runtime/artifacts/published'),{recursive:true});
  const input=inputFixture();input.projectRoot=root;input.artifactRoot=resolve(root,'map-output');input.productRoot=new URL('../../',import.meta.url).pathname.replace(/\/$/u,'');input.sources[0].root=input.productRoot;
  const first=responseFixture('R0',input,startMapRoute(contract));
  if(refused) first.payload.request.verbatim='changed request';
  const x=callFixture(input,'R0',first), artifacts=[];
  async function publish(name,value,kind='published',childContext={}) {
    const bytes=Buffer.from(typeof value==='string'?value:JSON.stringify(value)),artifactId=`fixture-${artifacts.length+1}`;
    const record={runId,artifactId,name,sha256:createHash('sha256').update(bytes).digest('hex'),kind,mediaType:kind==='result'?'application/json':kind==='transcript'?'application/x-ndjson':'text/markdown; charset=utf-8',size:bytes.length,relativePath:`published/${artifactId}.json`,provenance:['published','primary'].includes(kind)?'published':'fresh',createdAt:'2026-10-23T00:00:00Z',...childContext};
    await writeFile(resolve(runDir,'runtime/artifacts',record.relativePath),bytes);artifacts.push(record);
    return {runId,artifactId,name,sha256:record.sha256};
  }
  const inputRef=await publish('run-input.json',input);
  const journal=[], replay=[];
  const recordAdmission = call => {
    const occurrence=replay.filter(row=>JSON.parse(row.node)[1]===call.start.label).length;
    replay.push({v:4,seq:replay.length,kind:'agent',rcv:4,key:'a'.repeat(64),node:JSON.stringify([call.start.phase,call.start.label,occurrence]),ok:true,text:call.answer,structuredReceipt:call.child.outputAcceptance.structuredReceipt});
  };
  x.end.resultEnvelopeArtifact=await publish('child-result',{content:JSON.stringify(x.child)},'result',{callId:x.start.callId,stage:'R0',childSessionId:x.child.childSessionId});
  x.end.answerArtifact=await publish('child-answer',x.answer,'answer',{callId:x.start.callId,stage:'R0'});
  x.end.transcriptArtifact=await publish('child-transcript',JSON.stringify({type:'session',version:3,id:x.child.childSessionId}),'transcript',{callId:x.start.callId,stage:'R0',childSessionId:x.child.childSessionId});
  await publish('route-event.json',{schemaVersion:2,stage:'R0',researchRevision:1,response:x.value});
  journal.push(x.start,x.end);
  recordAdmission(x);
  const terminal={runId,ok:false,error:refused?'Workflow failed: '+JSON.stringify({code:'FRAME_MISMATCH',owner:'workflow',detail:'Frame differs'}):'Synthetic later model unavailable',scriptIdentity:{schemaVersion:2,identityCoverage:'self-contained-static',executionSource:'snapshot',scriptSha256:x.authority.sourceIdentity, identityPolicy:'static-node-only-v1',sourcePath:resolve(root,'.locus-pi/workflows/locus-map/locus-map.workflow.mjs'),snapshotPath:resolve(runDir,`runtime/script-${x.authority.sourceIdentity}.workflow.mjs`),nodeVersion:process.version,platform:process.platform,arch:process.arch,builtinImports:[],unboundDependencies:[]},target:{kind:'name',source:'project',ref:'locus-map',path:resolve(root,'.locus-pi/workflows/locus-map/locus-map.workflow.mjs')},lineage:{depth:0,rootRunId:runId},storageRootRunId:runId,replay:{recorded:true,replayed:false,replayedCalls:0,freshCalls:1},budget:budgetFixture()};
  if (complete) {
    let state=admitMapResponse(contract,input,startMapRoute(contract),'R0',x.value), serial=1;
    while (state.status === 'running') {
      const stage=state.route, values=stage==='R4'?unitFixtures(input,state):[responseFixture(stage,input,state)];
      for (const value of values) {
        const call=callFixture(input,stage,value);serial++;
        call.start.callId=call.end.callId=`call-${serial}`;call.end.childSessionId=call.child.childSessionId=`child-${serial}`;
        call.end.resultEnvelopeArtifact=await publish('child-result',{content:JSON.stringify(call.child)},'result',{callId:call.start.callId,stage,childSessionId:call.child.childSessionId});
        call.end.answerArtifact=await publish('child-answer',call.answer,'answer',{callId:call.start.callId,stage});
        call.end.transcriptArtifact=await publish('child-transcript',JSON.stringify({type:'session',version:3,id:call.child.childSessionId}),'transcript',{callId:call.start.callId,stage,childSessionId:call.child.childSessionId});
        journal.push(call.start,call.end);
        recordAdmission(call);
      }
      await publish('route-event.json',{schemaVersion:2,stage,researchRevision:state.researchRevision,...(stage==='R4'?{units:values}:{response:values[0]})});
      state=stage==='R4'?admitMapUnits(contract,input,state,values):admitMapResponse(contract,input,state,stage,values[0]);
    }
    terminal.ok=true;delete terminal.error;terminal.disposition={status:'completed'};
    terminal.result={schemaVersion:2,status:state.status,researchRevision:state.researchRevision,researchRounds:state.researchRounds,outputCorrections:state.outputCorrections,reason:state.reason,gaps:state.gaps,build:state.build,inputRef};
    await publish('map-result.json',terminal.result,'primary');
    if(files) await outputFixture(input,state);
  }
  terminal.replay.freshCalls=journal.filter(row=>row.kind==='agent_start').length;
  terminal.typedInput={kind:'json',dialect:'locus-json-subset-v1',valueSha256:'d'.repeat(64),schemaSha256:'e'.repeat(64)};
  await writeFile(terminal.scriptIdentity.snapshotPath,snapshotBytes);
  await writeFile(resolve(runDir,'runtime/result.json'),JSON.stringify(terminal));
  await writeFile(resolve(runDir,'runtime/launch-binding.json'),JSON.stringify({schema:'locus-pi.workflow-launch-binding.v4',runId,rootLineageId:runId,scriptIdentity:terminal.scriptIdentity,target:{kind:terminal.target.kind,ref:terminal.target.ref,source:terminal.target.source},recoveryInputSha256:x.authority.inputIdentity,typedInput:{identity:terminal.typedInput,schema:mapInputSchema(contract),value:input}}));
  await writeFile(resolve(runDir,'runtime/journal.ndjson'),journal.map(row=>JSON.stringify({...row,runId})).join('\n')+'\n');
  await writeFile(resolve(runDir,'runtime/replay.ndjson'),replay.map(JSON.stringify).join('\n')+'\n');
  await writeFile(resolve(runDir,'runtime/artifacts/index.json'),JSON.stringify({version:'locus.workflow.artifacts.v1',runId,artifacts}));
  return {root,runId,runDir,terminal,inputRef};
}
async function rewriteChildArtifact(x, kind, ordinal, transform) {
  const indexPath=resolve(x.runDir,'runtime/artifacts/index.json'),index=JSON.parse(await readFile(indexPath,'utf8'));
  const row=index.artifacts.filter(record=>record.kind===kind)[ordinal],path=resolve(x.runDir,'runtime/artifacts',row.relativePath);
  const bytes=Buffer.from(transform(await readFile(path,'utf8')));await writeFile(path,bytes);
  row.size=bytes.length;row.sha256=createHash('sha256').update(bytes).digest('hex');await writeFile(indexPath,JSON.stringify(index));
  const journalPath=resolve(x.runDir,'runtime/journal.ndjson'),journal=(await readFile(journalPath,'utf8')).trim().split('\n').map(JSON.parse);
  for(const event of journal) for(const key of ['resultEnvelopeArtifact','answerArtifact','transcriptArtifact']) if(event[key]?.artifactId===row.artifactId) event[key].sha256=row.sha256;
  await writeFile(journalPath,journal.map(JSON.stringify).join('\n')+'\n');
}
async function unavailableReceipt(x, ordinal) {
  await rewriteChildArtifact(x,'result',ordinal,text=>{
    const envelope=JSON.parse(text),child=JSON.parse(envelope.content);
    child.outputAcceptance.structuredReceipt.sourceIdentity='unavailable';child.outputAcceptance.structuredReceipt.inputIdentity='unavailable';
    envelope.content=JSON.stringify(child);return JSON.stringify(envelope);
  });
}
test('official fresh unavailable receipts retain full positive output verification',async()=>{
  const x=await persistedPrefix(true,true);
  try {
    const index=JSON.parse(await readFile(resolve(x.runDir,'runtime/artifacts/index.json'),'utf8'));
    for(let ordinal=0;ordinal<index.artifacts.filter(row=>row.kind==='result').length;ordinal++) await unavailableReceipt(x,ordinal);
    const result=await verifyMapRun({projectRoot:x.root,runId:x.runId});
    assert.equal(result.accepted,false);assert.equal(result.status,'candidate');assert.equal(result.output.semanticRecompile,true);assert.equal(result.receiptIdentity,'fresh-unavailable');
  }finally{await rm(x.root,{recursive:true,force:true});}
});
test('one native run cannot mix bound and unavailable receipts',async()=>{
  const x=await persistedPrefix(true);
  try {await unavailableReceipt(x,0);await assert.rejects(verifyMapRun({projectRoot:x.root,runId:x.runId}),error=>error.code==='MIXED_RECEIPT_IDENTITY');}
  finally{await rm(x.root,{recursive:true,force:true});}
});
test('synthetic stopped-prefix evidence preserves admitted stages without claiming completion',async()=>{
  const x=await persistedPrefix();
  try {const r=await verifyMapRun({projectRoot:x.root,runId:x.runId});assert.equal(r.accepted,false);assert.equal(r.status,'incomplete');assert.deepEqual(r.completedStages,['R0']);assert.equal(r.calls.length,1);}
  finally{await rm(x.root,{recursive:true,force:true});}
});
async function persistedBudgetStop(queued = false, axis = 'runtimeMs') {
  const x=await persistedPrefix(),path=name=>resolve(x.runDir,'runtime',name);
  const journal=(await readFile(path('journal.ndjson'),'utf8')).trim().split('\n').map(JSON.parse);
  const replay=(await readFile(path('replay.ndjson'),'utf8')).trim().split('\n').map(JSON.parse);
  const detail=axis==='runtimeMs'?'Workflow runtime deadline exceeded':'Workflow total agent invocation limit exceeded';
  replay.push({v:4,seq:1,kind:'agent',rcv:4,key:'a'.repeat(64),node:JSON.stringify(['R1','p1-R1',0]),ok:false});
  if(queued) journal.push({runId:x.runId,kind:'agent_queued',callId:'call-0002',phase:'R1',label:'p1-R1'},
    {runId:x.runId,kind:'error',callId:'call-0002',phase:'R1',label:'p1-R1',replayed:false,message:detail});
  journal.push({runId:x.runId,kind:'log',source:'runtime',phase:'R1',message:`[workflow:budget] stopped by budget ${axis}: ${detail}. Data received so far is kept.`});
  x.terminal.replay.freshCalls=2;x.terminal.error=detail;
  const save=async()=>{
    await writeFile(path('journal.ndjson'),journal.map(JSON.stringify).join('\n')+'\n');
    await writeFile(path('replay.ndjson'),replay.map(JSON.stringify).join('\n')+'\n');
    await writeFile(path('result.json'),JSON.stringify(x.terminal));
  };
  await save();return {...x,journal,replay,save};
}
for(const [queued,axis] of [[false,'runtimeMs'],[true,'runtimeMs'],[true,'totalAgents']]) test(`native budget stop preserves the prefix: ${axis}, queued=${queued}`,async()=>{
  const x=await persistedBudgetStop(queued,axis);
  try {
    const result=await verifyMapRun({projectRoot:x.root,runId:x.runId});
    assert.equal(result.accepted,false);assert.deepEqual(result.completedStages,['R0']);assert.equal(result.calls.length,1);
    assert.deepEqual(result.preDispatchStop,{stage:'R1',label:'p1-R1',axis});
  }finally{await rm(x.root,{recursive:true,force:true});}
});
for(const [name,mutate] of [
  ['unknown replay version',x=>{x.replay[1].v=3;}],
  ['repeated admission ordinal',x=>{x.replay[1].seq=0;}],
  ['wrong node occurrence',x=>{x.replay[1].node='["R1","p1-R1",1]';}],
  ['false completed prefix',x=>{x.replay[0].ok=false;delete x.replay[0].text;delete x.replay[0].structuredReceipt;}],
  ['missing failed row',x=>{x.replay.pop();}],
  ['extra admission',x=>{x.replay.push({...x.replay[1],seq:2,node:'["R1","p1-R1",1]'});x.terminal.replay.freshCalls=3;}],
  ['pretend successful run',x=>{x.terminal.ok=true;}],
  ['missing budget log',x=>{x.journal.pop();}],
  ['foreign budget source',x=>{x.journal.at(-1).source='agent';}],
  ['wrong budget axis',x=>{x.journal.at(-1).message=x.journal.at(-1).message.replace('runtimeMs','toolCalls');}],
  ['foreign budget phase',x=>{x.journal.at(-1).phase='R7';}],
  ['different terminal failure',x=>{x.terminal.error='another failure';}],
  ['terminal failure with foreign affixes',x=>{x.terminal.error='prefix '+x.terminal.error+' suffix';}],
  ['wrong next stage',x=>{x.replay[1].node='["R7","p1-R7",0]';for(const row of x.journal.slice(2)) {row.phase='R7';if(row.label) row.label='p1-R7';}}],
  ['missing queued error',x=>{x.journal.splice(3,1);}],
  ['foreign queued call error',x=>{x.journal[3].callId='foreign';}],
  ['different queued error',x=>{x.journal[3].message='other error';}],
  ['late child start',x=>{x.journal.push({...x.journal[0],callId:'late'});}],
  ['late child error',x=>{x.journal.push({...x.journal[3]});}],
  ['orphan child artifact',async x=>{
    const path=resolve(x.runDir,'runtime/artifacts/index.json'),index=JSON.parse(await readFile(path,'utf8'));
    index.artifacts.find(row=>row.kind==='result').callId='call-0002';await writeFile(path,JSON.stringify(index));
  }],
]) test(`native pre-dispatch stop refuses ${name}`,async()=>{
  const x=await persistedBudgetStop(true);
  try{await mutate(x);await x.save();await assert.rejects(verifyMapRun({projectRoot:x.root,runId:x.runId}));}
  finally{await rm(x.root,{recursive:true,force:true});}
});
test('a thrown final physical call preserves only the completed native prefix',async()=>{
  const x=await persistedBudgetStop(true);
  try{
    x.journal[2].kind='agent_start';await x.save();
    const result=await verifyMapRun({projectRoot:x.root,runId:x.runId});
    assert.equal(result.accepted,false);assert.deepEqual(result.completedStages,['R0']);assert.equal(result.calls.length,1);
    assert.equal(result.preDispatchStop,undefined);
    x.journal.splice(3,1);await x.save();
    await assert.rejects(verifyMapRun({projectRoot:x.root,runId:x.runId}),error=>error.code==='ADMISSION_LOG');
  }finally{await rm(x.root,{recursive:true,force:true});}
});
test('native index reader refuses foreign refs, unsafe paths, byte changes and unknown versions',async()=>{
  const x=await persistedPrefix();
  try {
    await readNativeArtifact(x.root,x.inputRef);
    await assert.rejects(readNativeArtifact(x.root,{...x.inputRef,runId:'foreign'}));
    await assert.rejects(readNativeArtifact(x.root,{...x.inputRef,artifactId:'../escape'}));
    const indexPath=resolve(x.runDir,'runtime/artifacts/index.json'),index=JSON.parse(await readFile(indexPath,'utf8'));
    const record=index.artifacts[0];await writeFile(resolve(x.runDir,'runtime/artifacts',record.relativePath),'changed');
    await assert.rejects(readNativeArtifact(x.root,x.inputRef),/bytes differ/);
    index.version='future';await writeFile(indexPath,JSON.stringify(index));
    await assert.rejects(readNativeArtifact(x.root,x.inputRef),/Unsupported/);
  }finally{await rm(x.root,{recursive:true,force:true});}
});
test('post-run verifier rejects manually bypassed budget and native replay',async()=>{
  const x=await persistedPrefix();
  try {
    x.terminal.budget.concurrency=2;await writeFile(resolve(x.runDir,'runtime/result.json'),JSON.stringify(x.terminal));
    await assert.rejects(verifyMapRun({projectRoot:x.root,runId:x.runId}),/BUDGET_CAPACITY/);
    x.terminal.budget.concurrency=1;x.terminal.replay.replayed=true;await writeFile(resolve(x.runDir,'runtime/result.json'),JSON.stringify(x.terminal));
    await assert.rejects(verifyMapRun({projectRoot:x.root,runId:x.runId}),/fresh root/);
  }finally{await rm(x.root,{recursive:true,force:true});}
});

for (const [name, mutate] of [
  ['foreign storage root', (terminal)=>{terminal.storageRootRunId='other';}],
  ['foreign parent lineage', (terminal)=>{terminal.lineage.parentRunId='other';}],
  ['wrong fresh count', (terminal)=>{terminal.replay.freshCalls=2;}],
  ...['sourceRunId','refusedReason','notRecordedReason','divergedAtCall','divergedAtNode'].map(key=>['unexpected replay '+key,(terminal)=>{terminal.replay[key]='unexpected';}]),
  ['missing resolved target path', (terminal)=>{delete terminal.target.path;}],
  ['foreign resolved target path', (terminal)=>{terminal.target.path='/tmp/foreign.workflow.mjs';}],
  ['unexpected target field', (terminal)=>{terminal.target.extra=true;}],
  ['unexpected binding target path', (terminal,binding)=>{binding.target.path=terminal.target.path;}],
  ['missing target kind', (terminal,binding)=>{delete terminal.target.kind;delete binding.target.kind;}],
  ['foreign target source', (terminal,binding)=>{terminal.target.source=binding.target.source='personal';}],
  ['foreign source path', (terminal,binding)=>{terminal.scriptIdentity.sourcePath=binding.scriptIdentity.sourcePath='/tmp/foreign/locus-map/locus-map.workflow.mjs';}],
  ['missing identity policy', (terminal,binding)=>{delete terminal.scriptIdentity.identityPolicy;delete binding.scriptIdentity.identityPolicy;}],
  ['escaped snapshot', (terminal,binding)=>{terminal.scriptIdentity.snapshotPath=binding.scriptIdentity.snapshotPath='/etc/hosts';}],
  ['absent replay', (terminal,binding) => {delete terminal.replay;}],
  ['foreign source projection', (terminal,binding) => {binding.scriptIdentity.scriptSha256='f'.repeat(64);}],
  ['foreign input projection', (terminal,binding) => {terminal.typedInput.valueSha256='f'.repeat(64);}],
  ['foreign input schema', (terminal,binding) => {binding.typedInput.schema={type:'string'};}],
  ['foreign receipt input authority', (terminal,binding) => {binding.recoveryInputSha256='f'.repeat(64);}],
]) test(`native verifier refuses ${name}`,async()=>{
  const x=await persistedPrefix();
  try {
    const bindingPath=resolve(x.runDir,'runtime/launch-binding.json'),binding=JSON.parse(await readFile(bindingPath,'utf8'));
    mutate(x.terminal,binding);await writeFile(bindingPath,JSON.stringify(binding));await writeFile(resolve(x.runDir,'runtime/result.json'),JSON.stringify(x.terminal));
    await assert.rejects(verifyMapRun({projectRoot:x.root,runId:x.runId}));
  } finally {await rm(x.root,{recursive:true,force:true});}
});
test('native verifier refuses orphan end and duplicate start', async()=>{
  const x=await persistedPrefix();
  try {
    const p=resolve(x.runDir,'runtime/journal.ndjson'),lines=(await readFile(p,'utf8')).trim().split('\n'),rows=lines.map(JSON.parse);
    for (const extra of [{...rows[1],callId:'foreign'},rows[0]]) {
      await writeFile(p,lines.concat(JSON.stringify(extra)).join('\n'));
      await assert.rejects(verifyMapRun({projectRoot:x.root,runId:x.runId}),/Duplicate starts or orphan/);
    }
  } finally {await rm(x.root,{recursive:true,force:true});}
});
for (const [name, kind, field, value] of [
  ['foreign call', 'result', 'callId', 'call-foreign'],
  ['foreign stage', 'answer', 'stage', 'R7'],
  ['foreign session', 'transcript', 'childSessionId', 'other-child'],
  ['wrong result media', 'result', 'mediaType', 'text/markdown; charset=utf-8'],
  ['wrong transcript media', 'transcript', 'mediaType', 'application/json'],
  ['replayed result', 'result', 'provenance', 'replay'],
]) test(`native child evidence refuses ${name}`, async()=>{
  const x=await persistedPrefix();
  try {
    const path=resolve(x.runDir,'runtime/artifacts/index.json'),index=JSON.parse(await readFile(path,'utf8'));
    index.artifacts.find(row=>row.kind===kind)[field]=value;await writeFile(path,JSON.stringify(index));
    await assert.rejects(verifyMapRun({projectRoot:x.root,runId:x.runId}),error=>name==='foreign call'
      ? error.code==='CHILD_ARTIFACT_IDENTITY' : /identity, kind, stage or provenance mismatch/.test(error.message));
  } finally {await rm(x.root,{recursive:true,force:true});}
});
test('native child evidence cannot point to a different run',async()=>{
  const x=await persistedPrefix();
  try {
    const path=resolve(x.runDir,'runtime/journal.ndjson'),rows=(await readFile(path,'utf8')).trim().split('\n').map(JSON.parse);
    rows[1].resultEnvelopeArtifact.runId='another-run';await writeFile(path,rows.map(JSON.stringify).join('\n'));
    await assert.rejects(verifyMapRun({projectRoot:x.root,runId:x.runId}),error=>error.code==='CHILD_ARTIFACT_IDENTITY');
  }finally{await rm(x.root,{recursive:true,force:true});}
});
for(const [name,patch] of [['session',{id:'foreign'}],['version',{version:4}],['type',{type:'message'}]]) test(`native transcript refuses different ${name}`,async()=>{
  const x=await persistedPrefix();
  try {
    await rewriteChildArtifact(x,'transcript',0,text=>JSON.stringify({...JSON.parse(text),...patch}));
    await assert.rejects(verifyMapRun({projectRoot:x.root,runId:x.runId}),error=>error.code==='CHILD_TRANSCRIPT');
  }finally{await rm(x.root,{recursive:true,force:true});}
});
test('native child refuses a second indexed result for the same call',async()=>{
  const x=await persistedPrefix();
  try {
    const path=resolve(x.runDir,'runtime/artifacts/index.json'),index=JSON.parse(await readFile(path,'utf8'));
    const row=index.artifacts.find(row=>row.kind==='result'),duplicate={...row,artifactId:'extra-result',relativePath:'published/extra-result.json'};
    await writeFile(resolve(x.runDir,'runtime/artifacts',duplicate.relativePath),await readFile(resolve(x.runDir,'runtime/artifacts',row.relativePath)));
    index.artifacts.push(duplicate);await writeFile(path,JSON.stringify(index));
    await assert.rejects(verifyMapRun({projectRoot:x.root,runId:x.runId}),error=>error.code==='CHILD_ARTIFACT_IDENTITY');
  }finally{await rm(x.root,{recursive:true,force:true});}
});
test('complete synthetic evidence reaches file verification and refuses altered terminal or primary values',async()=>{
  const x=await persistedPrefix(true);
  try {
    await assert.rejects(verifyMapRun({projectRoot:x.root,runId:x.runId}),error=>error.code==='ENOENT');
    const p=resolve(x.runDir,'runtime/result.json'),original=structuredClone(x.terminal.result);
    for (const field of ['build','inputRef','reason','gaps']) {
      x.terminal.result={...original,[field]:null};await writeFile(p,JSON.stringify(x.terminal));
      await assert.rejects(verifyMapRun({projectRoot:x.root,runId:x.runId}),/Native final result differs/);
    }
    x.terminal.result=original;await writeFile(p,JSON.stringify(x.terminal));
    const ip=resolve(x.runDir,'runtime/artifacts/index.json'),index=JSON.parse(await readFile(ip,'utf8')),record=index.artifacts.find(row=>row.kind==='primary');
    const bytes=Buffer.from(JSON.stringify({...original,reason:'changed'}));
    await writeFile(resolve(x.runDir,'runtime/artifacts',record.relativePath),bytes);record.size=bytes.length;record.sha256=createHash('sha256').update(bytes).digest('hex');await writeFile(ip,JSON.stringify(index));
    await assert.rejects(verifyMapRun({projectRoot:x.root,runId:x.runId}),/Published primary result differs/);
  } finally {await rm(x.root,{recursive:true,force:true});}
});

test('native execution snapshot must have canonical protocol name and exact native bytes',async()=>{
 const x=await persistedPrefix();
 try {
   const snapshot=x.terminal.scriptIdentity.snapshotPath;
   await writeFile(snapshot,'changed frozen snapshot');
   await assert.rejects(verifyMapRun({projectRoot:x.root,runId:x.runId}),/frozen source snapshot/);
   await writeFile(snapshot,snapshotBytes);
   const bp=resolve(x.runDir,'runtime/launch-binding.json'),binding=JSON.parse(await readFile(bp,'utf8'));
   const other=resolve(x.runDir,'runtime/other.workflow.mjs');await writeFile(other,snapshotBytes);
   binding.scriptIdentity.snapshotPath=x.terminal.scriptIdentity.snapshotPath=other;
   await writeFile(bp,JSON.stringify(binding));await writeFile(resolve(x.runDir,'runtime/result.json'),JSON.stringify(x.terminal));
   await assert.rejects(verifyMapRun({projectRoot:x.root,runId:x.runId}),/frozen source snapshot/);
 }finally{await rm(x.root,{recursive:true,force:true});}
});

test('complete synthetic native graph with real semantic compilation remains a candidate and refuses output substitutions',async()=>{
 const x=await persistedPrefix(true,true);
 try {
   const run=()=>verifyMapRun({projectRoot:x.root,runId:x.runId});
   const candidate = await run();
   assert.equal(candidate.accepted, false); assert.equal(candidate.status, 'candidate');
   assert.equal(candidate.output.semanticRecompile, true);
   assert.deepEqual(candidate.missingEvidence, ['source-review-access', 'cold-reader', 'reader-assessment']);
   const dir=resolve(x.terminal.result.build.buildPath,'..');
   const mutations=[
    ['private/research-packet.json',value=>({...value,request:{...value.request,verbatim:'changed'}}),'BUILDER_PACKET_CHANGED'],
    ['build.json',value=>({...value,status:'test-double'}),'BUILD_PROOF'],
    ['build.json',value=>({...value,schemaVersion:2}),'LEGACY_BUILD_PROOF'],
    ['build.json',value=>({...value,schemaVersion:99}),'BUILD_PROOF'],
    ['metrics.json',value=>({...value,views:value.views.map((row,i)=>i?row:{...row,metrics:{...row.metrics,crossingPairs:999}})}),'BUILT_MEASUREMENT_CHANGED'],
    ['thresholds.json',value=>({...value,views:{...value.views,'authoring-path':{crossingPairs:999}}}),'BUILD_CRITERIA_CHANGED'],
    ['layout-diagnostics.json',value=>value.map((row,i)=>i?row:{...row,diagnostics:[{code:'EXTRA_WARNING',path:'/layout',message:'Changed diagnostic'}]}),'BUILT_MEASUREMENT_CHANGED'],
    ['scenes/authoring-path.excalidraw',value=>({...value,elements:value.elements.map(row=>row.customData?.locusMap?.kind==='node'&&row.customData.locusMap.role==='shape'?{...row,strokeColor:'#ff0000'}:row)}),'SAVED_BUILT_COMPARISON'],
    ['build.json',value=>({...value,viewport:{width:800,height:600}}),'BUILD_VIEWPORT'],
    ['metrics.json',value=>({...value,input:{viewport:{width:800,height:600}}}),'MEASURE_VIEWPORT'],
    ['build.json',value=>({...value,checks:{...value.checks,browserChecks:value.checks.browserChecks.map(row=>({...row,pngBytes:999}))}}),'BROWSER_VIEW_PROOF'],
    ['saved-vs-built.json',value=>({...value,passed:false}),'SAVED_BUILT_COMPARISON'],
   ];
   for(const [file,mutate,code] of mutations){const path=resolve(dir,file),before=await readFile(path);await writeFile(path,JSON.stringify(mutate(JSON.parse(before))));await assert.rejects(run(),error=>error.code===code);await writeFile(path,before);}
   const image=resolve(dir,'images/authoring-path.png'),before=await readFile(image);await writeFile(image,'not a PNG');await assert.rejects(run(),error=>error.code==='OFFICIAL_IMAGE_MISSING');await rm(image);await assert.rejects(run(),error=>error.code==='BUILD_IMAGE_SET');await writeFile(image,before);
   const bundlePath=x.terminal.result.build.bundlePath,originalBundle=await readFile(bundlePath,'utf8'),bundle=await loadChainBundle(originalBundle);
   await writeFile(bundlePath,await saveChainBundle({...bundle,model:{...bundle.model,title:'Changed model title'}}));
   await assert.rejects(run(),error=>error.code==='SEMANTIC_MODEL_CHANGED');await writeFile(bundlePath,originalBundle);
   const chain=structuredClone(bundle.chain);chain.views[0].question='Changed semantic question';
   const scenes=Object.fromEntries(chain.views.map(view=>[view.id,sceneFor(projectView(bundle.model,chain,view.id))]));
   await writeFile(bundlePath,await saveChainBundle({...bundle,chain,scenes}));
   await assert.rejects(run(),error=>error.code==='SEMANTIC_CHAIN_CHANGED');await writeFile(bundlePath,originalBundle);
   const moved=structuredClone(bundle.scenes);moved['authoring-path'].elements.find(row=>row.type==='text'&&row.customData?.locusMap?.kind==='edge').x+=3;
   await writeFile(bundlePath,await saveChainBundle({...bundle,scenes:moved}));
   await assert.rejects(run(),error=>error.code==='SAVED_BUILT_COMPARISON');await writeFile(bundlePath,originalBundle);
   const author=resolve(dir,'../author/map.mjs'),source=await readFile(author,'utf8');
   await writeFile(author,source.replace('export default overviewAuthor;',"export default map => overviewAuthor({...map,diagram: value => map.diagram({...value,title:'Changed title'})});"));
   await assert.rejects(run(),error=>error.code==='SEMANTIC_MODEL_CHANGED');await writeFile(author,source);
 } finally {await rm(x.root,{recursive:true,force:true});}
});

test('a genuine last-stage admission refusal preserves the confirmed prefix and exits 1',async()=>{
 const x=await persistedPrefix(false,false,true);
 try {
   const result=await verifyMapRun({projectRoot:x.root,runId:x.runId});
   assert.equal(result.accepted,false);assert.equal(result.reason,'FRAME_MISMATCH');assert.equal(result.routeRefusal.owner,'workflow');assert.deepEqual(result.completedStages,[]);
   await assert.rejects(promisify(execFile)(process.execPath,[new URL('../../scripts/verify-locus-map-workflow-run.mjs',import.meta.url).pathname,'--project-root',x.root,'--run-id',x.runId]),error=>error.code===1 && JSON.parse(error.stdout).reason==='FRAME_MISMATCH');
   x.terminal.error='different failure';await writeFile(resolve(x.runDir,'runtime/result.json'),JSON.stringify(x.terminal));
   await assert.rejects(verifyMapRun({projectRoot:x.root,runId:x.runId}),/FRAME_MISMATCH/);
   x.terminal.ok=true;await writeFile(resolve(x.runDir,'runtime/result.json'),JSON.stringify(x.terminal));
   await assert.rejects(verifyMapRun({projectRoot:x.root,runId:x.runId}),/FRAME_MISMATCH/);
 }finally{await rm(x.root,{recursive:true,force:true});}
});
