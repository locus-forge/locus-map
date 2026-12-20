import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { automaticLayout, automaticLayoutOptions } from '../../src/authoring/automaticLayout.js';
import { selectAutomaticLayout, nondominatedCandidates } from '../../src/authoring/selectAutomaticLayout.mjs';
import { collectMapAuthoring, authoringSnapshot, assertSameAuthoringSnapshot, applyMapLayouts } from '../../src/authoring/mapAuthoring.js';
import { buildSceneSkeleton } from '../../src/adapter/skeleton.js';
import { measureElements } from '../../scripts/traceability/view.mjs';
import { composeDslModel } from '../../src/authoring/excalidrawDsl.js';
import { overviewAuthor } from '../research/fixtures.mjs';
import { layoutEngines } from '../setup.mjs';
const base = JSON.parse(await readFile(new URL('../fixtures/layouts/semantic.json', import.meta.url), 'utf8'));
const model = () => structuredClone(base);
const seed = ({nodes,layout}) => layout.row(nodes,{gap:240});
const config = ids => ({seed,movableIds:ids});
const definition = options => collectMapAuthoring(map => overviewAuthor({ ...map, view: value => map.view({ ...value, arrange: automaticLayout(options) }) }));
const chainFor = m => ({schemaVersion:2,question:'How do these components interact?',rootViewId:'overview',links:[],views:[{id:'overview',title:'Overview',question:'How do these components interact?',family:'semantic',nodeIds:m.nodes.map(n=>n.id),edgeIds:m.edges.map(e=>e.id),maxNodes:m.nodes.length}]});
const context = limit => ({viewId:'overview',readerTasks:[{id:'purpose',kind:'distinction',question:'What is connected?'}],thresholds:{schemaVersion:1,views:{overview:{lengthTotal:limit}},exceptions:[]}});

test('fresh helper is closed, inert and snapshots movable ownership without invoking seed', () => {
  for(const options of [{},{seed,movableIds:[]},{seed,movableIds:['a','a']},{seed,movableIds:['a'],positions:{}},{seed:123,movableIds:['a']}]) assert.throws(()=>automaticLayout(options),e=>e.code==='AUTOMATIC_LAYOUT_OPTIONS');
  let calls=0;const ids=['z','a'],arrange=automaticLayout({seed:()=>{calls++;},movableIds:ids});ids.push('x');
  assert.deepEqual(automaticLayoutOptions(arrange),{mode:'fresh-seed-v1',movableIds:['a','z']});
  assert.throws(()=>arrange(),e=>e.code==='AUTOMATIC_LAYOUT_PHASE');assert.equal(calls,0);
  const snapshot=authoringSnapshot(definition(config(['reader'])));
  assert.throws(()=>assertSameAuthoringSnapshot(snapshot,authoringSnapshot(definition(config(['author'])))),e=>e.diagnostics.some(d=>d.code==='AUTHOR_CHANGED_BETWEEN_PHASES'));
  assert.throws(()=>collectMapAuthoring(map=>overviewAuthor({...map,view:v=>map.view({...v,family:'sequence',arrange:automaticLayout(config(['reader']))})})),e=>e.diagnostics.some(d=>d.code==='AUTOMATIC_LAYOUT_FAMILY'));
});

test('ordinary arrange stays synchronous and preserves manual routes without selector', () => {
  const m=model(),chain=chainFor(m),ordinary={views:[{id:'overview',arrange:seed}]};
  const route={sourceSide:'bottom',targetSide:'top',waypoints:[{x:123,y:456}]};chain.views[0].layout={routes:{[m.edges[0].id]:route}};
  const a=applyMapLayouts(ordinary,m,chain),b=applyMapLayouts(ordinary,m,chain,{automaticSelector:()=>{throw Error('must not run');}});
  assert.deepEqual(a,b);assert.equal(typeof a.then,'undefined');assert.deepEqual(a.views[0].layout.routes[base.edges[0].id],route);
});

test('fresh opt-in refuses inherited geometry and unknown ownership before seed executes', () => {
  let calls=0;const m=model(),chain=chainFor(m),def={views:[{id:'overview',arrange:automaticLayout({seed:()=>{calls++;},movableIds:['client']})}]};
  for(const fields of [{positions:{}},{positions:{client:{x:1,y:2}}},{routes:{}}]){
    const c=structuredClone(chain);c.views[0].layout=fields;
    assert.throws(()=>applyMapLayouts(def,m,c,{automaticSelector:()=>{throw Error('unexpected');}}),e=>e.diagnostics.some(d=>d.code==='AUTOMATIC_LAYOUT_PINNED'));
  }
  def.views[0].arrange=automaticLayout({seed:()=>{calls++;},movableIds:['missing']});
  assert.throws(()=>applyMapLayouts(def,m,chain,{automaticSelector:()=>{}}),e=>e.diagnostics.some(d=>d.code==='AUTOMATIC_LAYOUT_MOVABLE'));assert.equal(calls,0);
});

test('fresh seed selection preserves semantics, nonmovables and input; reports deterministic bounded evidence', () => {
  const m=composeDslModel(model(),seed),before=structuredClone(m),options={movableIds:['store']};
  const a=selectAutomaticLayout(m,options,layoutEngines),b=selectAutomaticLayout(m,options,layoutEngines);
  assert.deepEqual(a,b);assert.deepEqual(m,before);assert.ok(a.report.attempted<=8);assert.equal(a.report.actualViewportVerified,false);
  assert.deepEqual(a.model.nodes,m.nodes);assert.deepEqual(a.model.edges,m.edges);
  for(const n of m.nodes.filter(n=>n.id!=='store'))assert.deepEqual(a.model.layout.positions[n.id],m.layout.positions[n.id]);
  assert.ok(a.report.candidates.filter(c=>c.metrics).every(c=>Object.hasOwn(c,'fitComparison')&&Array.isArray(c.warnings)));
});

test('accepted budget exhaustion preserves exact limits, available metrics and warning evidence', () => {
  const m=composeDslModel(model(),seed),accepted=context(1),before=structuredClone(accepted);
  assert.throws(()=>selectAutomaticLayout(m,{movableIds:['store']},layoutEngines,accepted),e=>{
    assert.equal(e.code,'AUTOMATIC_LAYOUT_EXHAUSTED');assert.match(e.message,/seed: AUTOMATIC_LAYOUT_TASK_BUDGET/);assert.match(e.selectionReport.selectionReason,/feasibility checks/);const failed=e.selectionReport.candidates.filter(c=>c.code==='AUTOMATIC_LAYOUT_TASK_BUDGET');
    assert.ok(failed.length);assert.ok(failed.every(c=>c.metrics&&c.taskEvaluation.failed.length&&Array.isArray(c.warnings)));
    assert.deepEqual(e.selectionReport.acceptedThresholds,accepted.thresholds);return true;
  });assert.deepEqual(accepted,before);
});

test('fresh author phase composes seed once then emits only ordinary geometry and separate receipt', () => {
  const m=model(),chain=chainFor(m);let calls=0;const def={views:[{id:'overview',arrange:automaticLayout({seed:args=>{calls++;return seed(args);},movableIds:['store']})}]},receipts=[];
  const result=applyMapLayouts(def,m,chain,{automaticSelector:(s,o)=>selectAutomaticLayout(s,o,layoutEngines),onSelection:r=>receipts.push(r)});
  assert.equal(calls,1);assert.ok(result.views[0].layout.positions);assert.equal(result.views[0].automaticLayout,undefined);assert.equal(receipts[0].mode,'fresh-seed-v1');
});

test('unsupported family and explicit routes are rejected, never reinterpreted', () => {
  const m=composeDslModel(model(),seed);
  assert.throws(()=>selectAutomaticLayout({...m,layout:{...m.layout,routes:{}}},{movableIds:['store']},layoutEngines),e=>e.code==='AUTOMATIC_LAYOUT_PINNED');
  assert.throws(()=>selectAutomaticLayout({...m,layout:{family:'sequence'}},{movableIds:['store']},layoutEngines),e=>e.code==='AUTOMATIC_LAYOUT_FAMILY');
});

test('Pareto retains genuine tradeoffs without imposing universal zero crossings or bend minima', () => {
  const a={id:'a',metrics:{fit:1,area:10,detour:1,pathLength:10,crossings:1}},b={id:'b',metrics:{fit:.9,area:9,detour:1,pathLength:9,crossings:0}},c={id:'c',metrics:{fit:.8,area:11,detour:2,pathLength:11,crossings:2}};
  assert.deepEqual(nondominatedCandidates([a,b,c]),[a,b]);
});

test('original ordered row and area ownership survive selection without loosening constraints', () => {
  const m=structuredClone(composeDslModel(model(),({nodes,layout})=>layout.area({id:'system',title:'System'},layout.row(nodes,{gap:240,align:'center'}))));
  m.layout.hints=[{row:m.nodes.map(n=>n.id)}];
  const before=structuredClone(m),result=selectAutomaticLayout(m,{movableIds:['api']},layoutEngines);
  assert.deepEqual(m,before);assert.deepEqual(result.model.layout.areas,m.layout.areas);assert.deepEqual(result.model.layout.hints,m.layout.hints);
  assert.ok(result.report.candidates.some(c=>c.code==='AUTOMATIC_LAYOUT_CONSTRAINT'));
});

// Geometry regression from the reviewed source/scene/file case. The fixture is
// semantic test input, not current repository research evidence or a saved scene.
const sourceScene = JSON.parse(await readFile(new URL('../fixtures/authoring/automatic-layout-source-scene.json', import.meta.url), 'utf8'));
const sourceSceneSeed = ({nodes:n,layout:l}) => {
  const main=l.row({author:n.author,builder:n.builder,adapter:n.adapter,viewer:n.viewer},{gap:240,y:340,align:'center'});
  const supportY=main.bounds.bottom+140;
  n.library.translated(n.adapter.bounds.x,0);n.admission.translated(n.viewer.bounds.x,supportY);
  const artifactY=Math.max(n.library.bounds.bottom,n.admission.bounds.bottom)+240;
  n.model.translated(n.adapter.bounds.x,artifactY);n.file.translated(n.viewer.bounds.x,artifactY);
  return l.group({processing:l.group({main,library:n.library,admission:n.admission}),artifacts:l.group({model:n.model,file:n.file})});
};

test('same semantic source/scene case improves two crossings to one from a freshly generated seed', () => {
  const m=composeDslModel(sourceScene,sourceSceneSeed,{allowRetiredProfile:true}),before=structuredClone(m);
  const accepted={...context(5000),thresholds:{schemaVersion:1,views:{overview:{crossingPairs:2,labelOnCard:0,labelOnLabel:0,labelOnForeignEdge:0,labelNoSlot:0,edgeForeignCard:0,cardOverlaps:0}},exceptions:[]}};
  const result=selectAutomaticLayout(m,{movableIds:['model','file']},layoutEngines,accepted);
  const selected=result.report.candidates.find(c=>c.id===result.report.selected);
  assert.equal(result.report.seedMetrics.crossings,2);assert.equal(selected.metrics.crossings,1);
  assert.ok(selected.metrics.fit>=result.report.seedMetrics.fit);assert.ok(selected.metrics.area<=result.report.seedMetrics.area);
  assert.equal(selected.move.nodeId,'model');assert.ok(selected.taskEvaluation.passed);
  assert.deepEqual(m,before);assert.deepEqual(result.model.nodes,m.nodes);assert.deepEqual(result.model.edges,m.edges);
  for(const node of m.nodes.filter(n=>n.id!=='model'))assert.deepEqual(result.model.layout.positions[node.id],m.layout.positions[node.id]);
  const zeroCrossing=result.report.candidates.find(c=>c.metrics?.crossings===0);
  assert.equal(zeroCrossing.status,'rejected'); // Fewer crossings never excuses label collisions.
});

test('accepted cap rejects the feasible two-crossing seed and selects the one-crossing candidate', () => {
  const m=composeDslModel(sourceScene,sourceSceneSeed,{allowRetiredProfile:true}),accepted={...context(5000),thresholds:{schemaVersion:1,views:{overview:{crossingPairs:1}},exceptions:[]}},before=structuredClone(accepted);
  const result=selectAutomaticLayout(m,{movableIds:['model','file']},layoutEngines,accepted);
  const seedRecord=result.report.candidates.find(c=>c.id==='seed');assert.equal(seedRecord.code,'AUTOMATIC_LAYOUT_TASK_BUDGET');assert.equal(seedRecord.taskEvaluation.failed[0].value,2);
  assert.equal(result.report.candidates.find(c=>c.id===result.report.selected).metrics.crossings,1);assert.deepEqual(accepted,before);
});

test('a hard ordered-row conflict is refused rather than silently rewriting its block order', () => {
  const m=structuredClone(composeDslModel(model(),({nodes,layout})=>layout.row(nodes,{gap:240,align:'center'})));
  m.layout.hints=[{row:m.nodes.map(n=>n.id).reverse()}];
  const before=structuredClone(m);
  assert.throws(()=>selectAutomaticLayout(m,{movableIds:['api']},layoutEngines),e=>e.code==='SEED_CANDIDATE_BASELINE'&&e.diagnostics.some(d=>d.code==='PLACEMENT_HINT_UNMET'));
  assert.deepEqual(m,before);
});


test('selection metrics use the same built Draw scene and effective route as fresh author construction', () => {
  const result = selectAutomaticLayout(composeDslModel(model(),seed), {movableIds:['store']}, layoutEngines);
  const {layout, elements} = buildSceneSkeleton(result.model, layoutEngines);
  const measured = measureElements(result.model, elements, {source:'fresh',layout});
  const selected = result.report.candidates.find(row => row.id === result.report.selected);
  assert.equal(result.report.routing, 'orthogonal');
  assert.equal(result.report.measurementBasis, 'draw-scene-skeleton');
  assert.equal(selected.metrics.fit, measured.c4.fit);
  assert.equal(selected.metrics.area, measured.fit.width * measured.fit.height);
  assert.equal(selected.metrics.pathLength, measured.metrics.lengthTotal);
  assert.equal(selected.metrics.crossings, measured.metrics.crossingPairs);
  assert.ok(result.report.selectionReason);
  assert.deepEqual(result.report.candidates.map(row=>row.id), result.report.candidateOrder);
});
