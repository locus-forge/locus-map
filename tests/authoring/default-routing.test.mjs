import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { printPlantumlSource } from '../../src/authoring/printPlantumlSource.js';
import { loadChainBundle, saveChainBundle } from '../../src/bundle/chain.js';
import { compileDiagramSource } from '../../src/authoring/diagramSource.js';
import { buildInstalledScene } from '../helpers/route-refusal-browser.mjs';

const source = () => ({schemaVersion:1,id:'default-routing',title:'Delivery',question:'Can the parcel leave?',profile:'c4-reference-v1',
  nodes:[{id:'sender',label:'Sender'},{id:'receiver',label:'Receiver'},{id:'obstacle',label:'Obstacle'},{id:'a',label:'A'},{id:'b',label:'B'}],
  relations:[{id:'parcel-transfer',from:'sender',to:'receiver',label:'carries parcels',ports:{from:{side:'right'},to:{side:'right'}},route:{waypoints:[{x:1050,y:100},{x:1050,y:700}]}},
    {id:'explicit-curve',from:'a',to:'b',shape:'curved'}],
  layout:{mode:'explicit',positions:{sender:{x:0,y:0},receiver:{x:700,y:600},obstacle:{x:1100,y:160},a:{x:0,y:1100},b:{x:700,y:1200}}},page:{legend:false}});
const simpleSource=(profile='c4-reference-v1')=>{const s=source();s.profile=profile;s.nodes=s.nodes.slice(3);s.relations=[{id:'ab',from:'a',to:'b',label:'sends'}];s.layout.positions={a:{x:0,y:0},b:{x:700,y:300}};return s;};
const exec = promisify(execFile);
async function run(t, value, format='json', env={}, expectFailure=false, extraArgs=[]) {
  const directory=await mkdtemp(join(tmpdir(),'map-default-routing-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  const path=join(directory,`source.${format==='puml'?'puml':'map.json'}`),out=join(directory,'output');
  await writeFile(path,format==='puml'?printPlantumlSource(value):JSON.stringify(value));
  const result=await exec(process.execPath,['--loader',new URL('../helpers/default-routing-loader.mjs',import.meta.url).pathname,'scripts/build-map.mjs','--source',path,'--out-dir',out,...extraArgs],
    {cwd:new URL('../../',import.meta.url).pathname,env:{...process.env,...env},timeout:30000,maxBuffer:2*1024*1024}).catch(error=>{if(!expectFailure)throw error;return error;});
  return { ...result,out,report:JSON.parse(await readFile(join(out,'check.json'),'utf8')),
    loaded:expectFailure?null:await loadChainBundle(await readFile(join(out,`${value.id}.locus-map.json`),'utf8')) };
}
for(const format of ['json','puml'])test(`Map ${format} defaults compile and build a native curve`,async t=>{
  const {loaded,report}=await run(t,simpleSource(),format);
  assert.equal(loaded.model.layout.presentation.routing,'curved');assert.equal(report.render,'passed');
  assert.deepEqual(loaded.scenes[loaded.chain.rootViewId].elements.find(e=>e.type==='arrow'&&e.id.includes(':edge:ab:')).roundness,{type:2});
});
for (const format of ['puml', 'json']) test(`Map ${format} refuses an unreadable default curve without publishing a square replacement`, async t => {
  const {report, out, stderr} = await run(t, source(), format, {}, true);
  assert.equal(report.status, 'failed');
  const refusal = report.diagnostics.find(d => d.code === 'CURVE_UNREADABLE');
  assert.ok(refusal && stderr.includes(refusal.message));
  assert.equal(refusal.message.includes('LM_LineShape(rounded)'), format === 'puml');
  await assert.rejects(readFile(join(out, 'default-routing.locus-map.json')), {code:'ENOENT'});
});
test('an explicitly authored orthogonal default keeps its explicit curved override', async t => {
  const s = source(); s.layout.routing = 'orthogonal';
  const {loaded,report} = await run(t,s);
  assert.equal(report.render, 'passed');
  assert.equal(loaded.model.layout.presentation.routing, 'orthogonal');
  const arrow = id => loaded.scenes[loaded.chain.rootViewId].elements.find(e=>e.type==='arrow' && e.id.includes(`:edge:${id}:`));
  assert.equal(arrow('parcel-transfer').roundness ?? null, null);
  assert.deepEqual(arrow('explicit-curve').roundness, {type:2});
});
test('a routing-dependent reader check reports the original curve failure', async t => {
  const {report} = await run(t,simpleSource(),'json',{T15_TEST_READER_REFUSAL:'1'},true,['--single-screen']);
  assert.equal(report.status,'failed');
  assert.ok(report.diagnostics.some(d=>d.code==='FIT_ZOOM_MIN'));
  assert(!report.diagnostics.some(d=>d.code==='DEFAULT_ROUTING_FALLBACK'));
});
for (const extraArgs of [[], ['--multi-screen']]) test(`interactive mode omits Fit check rows at low Fit zoom (${extraArgs.join(' ') || 'default'})`, async t => {
  const {report} = await run(t,simpleSource(),'json',{T15_TEST_READER_REFUSAL:'1'},false,extraArgs);
  assert.equal(report.status,'draft');
  assert.equal(report.render,'passed');
  assert.equal(report.readingMode,'interactive');
  assert.equal(report.readingZoom,1);
  for (const code of ['FIT_ZOOM_MIN','FIT_ZOOM_WARNING','RENDERED_TEXT_MIN']) {
    assert.equal(report.checks.find(row=>row.code===code),undefined);
  }
  assert.deepEqual(report.fit,{zoom:0.4,minTextPxByRole:{}});
});
test('explicit curves retain their original refusal',async()=>{
  const s=source();s.layout.routing='curved';
  await assert.rejects(buildInstalledScene(compileDiagramSource(s)),error=>error.diagnostics?.[0]?.code==='CURVE_UNREADABLE');
});

const noPrefix=report=>report.diagnostics.forEach(d=>assert.doesNotMatch(d.message,/(Default curved|Orthogonal fallback) attempt:/));
for (const format of ['puml', 'json']) test(`Map publishes the original ${format} routing refusal once`,async t=>{
  const value=simpleSource();value.layout.positions.b={x:50,y:0};
  value.relations[0].ports={from:{side:'right'},to:{side:'left'}};
  const {report,stderr}=await run(t,value,format,{},true);
  assert.equal(report.status,'failed');
  assert.deepEqual(report.diagnostics.map(d=>[d.code,d.path]),[['DECLARED_ROUTE_OBSTRUCTED','/relations/ab']]);
  noPrefix(report);assert.ok(stderr.includes(report.diagnostics[0].message));
  assert.equal(report.diagnostics[0].message.includes('LM_Shape("ab", rounded)'), format === 'puml');
});
test('Map publishes the original reader refusal once',async t=>{
  const {report,stderr}=await run(t,simpleSource('editorial-v5'),'json',{T15_TEST_READER_REFUSAL:'both'},true,['--single-screen']);
  assert.equal(report.status,'failed');
  // The undeclared path is reported once at the final boundary.
  assert.deepEqual(report.diagnostics.map(d=>d.code),['DIAGRAM_CHECK_FAILED','FIT_ZOOM_MIN','MAIN_PATH_MISSING']);
  assert.equal(stderr.match(/MAIN_PATH_MISSING/g).length,1);
  noPrefix(report);assert.doesNotMatch(stderr,/attempt:/);
});
test('card overflow refuses without a routing retry',async t=>{
  const {report}=await run(t,simpleSource('editorial-v5'),'json',{T15_TEST_READER_REFUSAL:'card'},true);
  assert.equal(report.status,'failed');
  assert.deepEqual(report.diagnostics.map(d=>d.code),['DIAGRAM_CHECK_FAILED','CARD_TEXT_OVERFLOW','MAIN_PATH_MISSING']);
  noPrefix(report);
});
test('saved legacy documents without routing retain their geometry through open and save',async()=>{
  const {syntheticModel,syntheticChain}=await import('../chain/fixtures.js');
  const {parseAndValidate}=await import('../../src/contract/index.js');
  const {parseAndValidateChain}=await import('../../src/chain/index.js');
  const {projectedModel}=await import('../../src/chain/projection.js');
  const {sceneFor}=await import('../adapter/helpers.js');
  const model=parseAndValidate(syntheticModel()), value=syntheticChain();
  const chain=parseAndValidateChain(value,model);
  assert.equal(model.layout.presentation?.routing,undefined);
  const scenes=Object.fromEntries(chain.views.map(view=>[view.id,sceneFor(projectedModel(model,view))]));
  const saved=await saveChainBundle({model,chain,scenes});
  const loaded=await loadChainBundle(saved);
  const reopened=await loadChainBundle(await saveChainBundle({model:loaded.model,chain:loaded.chain,scenes:loaded.scenes,baselineScenes:loaded.scenes}));
  assert.deepEqual(reopened.scenes,loaded.scenes);
  assert.equal(reopened.model.layout.presentation?.routing,undefined);
});
