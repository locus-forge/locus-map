import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import test from 'node:test';
import { admitPiR0, admitResearchStage, createResearchPacket, researchStageInputs, restartResearchAt, validateAcceptedResearchPacket, validateResearchContract } from '../../src/research/contract.js';
import { renderPiAdmissionWorkflow } from '../../src/research/generate-pi-admission.mjs';
import { buildAcceptedPacket, beforeResearchStage, researchPayload, fixtureRevision } from './fixtures.mjs';
const exec = promisify(execFile);
const contract = JSON.parse(await readFile(new URL('../../skills/locus-map-research/references/stages.json', import.meta.url), 'utf8'));
const revision = fixtureRevision;
const full = () => buildAcceptedPacket(contract, revision);
const before = stage => beforeResearchStage(contract, revision, stage);
const result = (packet, stageId, payload, overrides = {}) => ({ schemaVersion: 2, contractVersion: 2, stageId, attempt: 1, inputs: researchStageInputs(packet, stageId), status: 'accepted', payload, gaps: [], ...overrides });
const admit = (packet, stage, payload, rules = contract) => admitResearchStage(rules, packet, result(packet, stage, payload));
const has = (value, code) => value.diagnostics.some(row => row.code === code);
const finding = (packet, fields = {}) => ({ id: 'missing-guard', targets: [{ kind: 'relation', id: 'research-admits' }], required: true, severity: 'blocking', status: 'open', owner: 'map-planner', requiredChange: 'Restore the required condition.', closure: null, ...fields });

function renameView(value, from, to) {
  if (value === from) return to;
  if (Array.isArray(value)) return value.map(row => renameView(row, from, to));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, row]) => [key === from ? to : key, renameView(row, from, to)]));
  return value;
}
test('R6 and complete packets refuse unsafe view IDs before assigning image paths', () => {
  for (const id of ['../../../../private/secret', '/private/secret', 'a/b', 'a\\b', '.', '..', '_a', 'a\n', 'é', 'a'.repeat(129), '']) {
    const source = full(), changed = renameView(source, source.projection.views[0].id, id);
    const stage = admit(before('R6'), 'R6', { projection: changed.projection });
    assert.equal(stage.accepted, false, JSON.stringify(id));
    assert.ok(has(stage, 'INVALID_STABLE_ID'), JSON.stringify(stage.diagnostics));
    const complete = validateAcceptedResearchPacket(contract, changed);
    assert.equal(complete.valid, false, JSON.stringify(id));
    assert.ok(has(complete, 'INVALID_STABLE_ID') || has(complete, 'INVALID_PACKET'), JSON.stringify(complete.diagnostics));
  }
  for (const id of ['A0._:-', 'a'.repeat(128)]) {
    const source = full(), changed = renameView(source, source.projection.views[0].id, id);
    assert.equal(admit(before('R6'), 'R6', { projection: changed.projection }).accepted, true);
    const complete = validateAcceptedResearchPacket(contract, changed);
    assert.equal(complete.valid, true, JSON.stringify(complete.diagnostics));
  }
});

test('v2 имеет один закрытый договор и сохраняет четыре семейства', () => {
  assert.deepEqual(validateResearchContract(contract), { valid: true, diagnostics: [] });
  assert.equal(contract.methodVersion, 'question-map-authoring-v2');
  assert.deepEqual(contract.stages.map(row => row.id), ['R0','R1','R2','R3','R4','R5','R6','R7']);
  for (const family of ['semantic','decision','component','sequence']) assert.equal(validateAcceptedResearchPacket(contract, buildAcceptedPacket(contract, revision, { family })).valid, true);
  for (const profile of ['c4-2b']) assert.equal(validateAcceptedResearchPacket(contract, buildAcceptedPacket(contract, revision, { presentationProfile: profile })).valid, true);
  const retired = structuredClone(full().projection);
  retired.views.forEach(view => { view.presentationProfile = 'compact-b-structure-v1'; });
  assert.equal(has(admit(before('R6'), 'R6', { projection: retired }), 'PROFILE_RETIRED'), true);
});
test('узкий и обзорный запросы сохраняют собственные границы; исследование не требует финальной карточки', () => {
  const overview = full(), narrow = buildAcceptedPacket(contract, revision, { overview: false });
  assert.equal(validateAcceptedResearchPacket(contract, narrow).valid, true);
  assert.notEqual(overview.request.verbatim, narrow.request.verbatim);
  assert.notDeepEqual(overview.request.scopeIn, narrow.request.scopeIn);
  assert.notDeepEqual(overview.projection.components.map(row => row.id), narrow.projection.components.map(row => row.id));
  assert.deepEqual(Object.keys(overview.components[0]), ['id','kind','description','status','sourceIds']);
  assert.ok(overview.projection.components[0].technical);
  assert.ok(!JSON.stringify(overview.readerTasks).includes('The reader asks; research is admitted'));
  const packet = before('R2'), payload = researchPayload(overview, 'R2');
  payload.components[0].label = 'Too early';
  assert.ok(has(admit(packet,'R2',payload),'INVALID_ROW_FIELDS'));
});
test('активные пакеты отделены от архивов и generated-каталогов в исследовании', () => {
  const packet = full();
  const start = createResearchPacket(contract);
  const request = { ...packet.request, scopeIn: ['packages/api','packages/web'], scopeOut: ['_archive','dist'] };
  const r0 = admit(start,'R0',{ request, readerTasks: packet.readerTasks });
  assert.equal(r0.accepted,true);
  const r1 = admit(r0.packet,'R1',{ project: { ...packet.project, repositoryType:'workspace', exclusions:['_archive/**','dist/**'] }, sources:packet.sources });
  assert.equal(r1.accepted,true);
  const r2 = admit(r1.packet,'R2',{ components:['api','web'].map(id=>({id,kind:'component',description:'Active package '+id,status:'current',sourceIds:['dsl-source']})) });
  assert.equal(r2.accepted,true);
  assert.deepEqual(r2.packet.components.map(row=>row.id),['api','web']);
  assert.deepEqual(r2.packet.project.exclusions,['_archive/**','dist/**']);
});
test('чужая стадия, версия, неизвестные поля и изменённые предметные входы отказывают', () => {
  const packet=before('R0'), base=result(packet,'R0',researchPayload(full(),'R0'));
  for(const mutate of [row=>{row.stageId='R1';},row=>{row.contractVersion=1;},row=>{row.inputs={foreign:true};},row=>{row.extra=true;}]) {
    const changed=structuredClone(base);mutate(changed);assert.equal(admitResearchStage(contract,packet,changed).accepted,false);
  }
  assert.equal(validateAcceptedResearchPacket(contract,packet).valid,false);
  const initial=before('R2'), incoming=result(initial,'R2',researchPayload(full(),'R2'));
  initial.sources[0].lines.end++;
  assert.ok(has(admitResearchStage(contract,initial,incoming),'INPUT_CHANGED'));
});
test('пределы глубины, попыток и размера остаются явными', () => {
  const packet=before('R3'), payload=researchPayload(full(),'R3');
  const limited=structuredClone(contract);limited.limits.maxR4Units=1;
  assert.ok(has(admit(packet,'R3',payload,limited),'R4_UNIT_LIMIT'));
  const tiny=structuredClone(contract);tiny.limits.maxSerializedCharacters=10;
  assert.ok(has(admit(packet,'R3',payload,tiny),'PACKET_LIMIT'));
  const start=before('R0'), base=result(start,'R0',{}, {status:'revise',gaps:[{id:'need-scope',owner:'coordinator',reason:'Need a source scope.'}]});
  const first=admitResearchStage(contract,start,base);assert.equal(first.accepted,false);
  const second=admitResearchStage(contract,first.packet,{...base,attempt:2});assert.equal(second.accepted,false);
  assert.ok(has(admitResearchStage(contract,second.packet,{...base,attempt:3}),'ATTEMPT_LIMIT'));
  const one=structuredClone(contract);one.limits.maxResearchRounds=1;
  assert.ok(has(admitResearchStage(one,first.packet,{...base,attempt:2}),'RESEARCH_ROUND_LIMIT'));
});
test('проба R0 сохраняет точный первый запрос, CLI допускает исправленную вторую попытку', () => {
  const packet=before('R0'), payload=researchPayload(full(),'R0'), incoming=result(packet,'R0',payload);
  assert.equal(admitPiR0(contract,incoming,1,payload.request.verbatim).accepted,true);
  assert.equal(admitPiR0(contract,incoming,1,'A narrowed replacement').accepted,false);
  const first=admitResearchStage(contract,packet,{...incoming,status:'revise',payload:{},gaps:[{id:'missing',owner:'coordinator',reason:'Missing decision.'}]});
  assert.equal(admitResearchStage(contract,first.packet,{...incoming,attempt:2}).accepted,true);
  const long=structuredClone(incoming);long.payload.request.verbatim='x'.repeat(contract.limits.maxTextCharacters+1);
  const accepted=admitPiR0(contract,long,1,long.payload.request.verbatim);
  assert.equal(accepted.accepted,true);
  assert.equal(accepted.packet.request.verbatim,long.payload.request.verbatim);
  assert.equal(admitPiR0(contract,long,1,'A shortened request').accepted,false);
});

test('research questions have no field length ceiling while other text stays bounded', () => {
  const question='Вопрос без сокращения. '.repeat(1_000);
  for (const stage of ['R0','R3','R6']) {
    const packet=before(stage), payload=researchPayload(full(),stage);
    if(stage==='R0') payload.readerTasks[0].question=question;
    if(stage==='R3') payload.questions[0].question=question;
    if(stage==='R6') payload.projection.views[0].question=question;
    assert.equal(admit(packet,stage,payload).accepted,true,stage);
  }
  const payload=researchPayload(full(),'R0');
  payload.request.audience=question;
  assert.ok(has(admit(before('R0'),'R0',payload),'INVALID_TEXT'));
});
test('research admission still requires the original request, reader questions and projected view questions', () => {
  const accepted = full();
  for (const [stage, field] of [['R0', 'request'], ['R0', 'readerTasks'], ['R3', 'questions'], ['R6', 'views']]) {
    const payload = researchPayload(accepted, stage);
    if (field === 'request') delete payload.request.verbatim;
    else if (field === 'views') delete payload.projection.views[0].question;
    else delete payload[field][0].question;
    assert.equal(admit(before(stage), stage, payload).accepted, false, `${stage}/${field}`);
  }
});
test('история отказа не подменяет действующие пробелы исследования', () => {
  const packet=before('R4'), change=result(packet,'R4',{}, {status:'revise',gaps:[{id:'retry',owner:'researcher',reason:'Inspect another source.'}]});
  const first=admitResearchStage(contract,packet,change);
  assert.deepEqual(first.packet.gaps,[]);assert.deepEqual(first.packet.attempts.at(-1).gaps,change.gaps);
  const current={id:'unknown',owner:'researcher',reason:'A bounded unresolved fact.'};
  const second=admitResearchStage(contract,first.packet,result(first.packet,'R4',{sources:[],facts:full().facts,gaps:[current]},{attempt:2}));
  assert.equal(second.accepted,true);assert.deepEqual(second.packet.gaps,[current]);
});
test('пополнение источника сохраняет факты; конфликт, чужая область и ревизия не сливаются', () => {
  const accepted=full(), packet=restartResearchAt(contract,accepted,'R4');
  const source={...accepted.sources[0],id:'new-source',path:'src/authoring/mapAuthoring.js'};
  const fact={id:'additional',claim:'Additional inspected fact.',sourceIds:[source.id],componentIds:['research']};
  const payload={sources:[source],facts:[fact],gaps:[]};
  const next=admit(packet,'R4',payload);assert.equal(next.accepted,true,JSON.stringify(next.diagnostics));
  assert.deepEqual(next.packet.facts.slice(0,accepted.facts.length),accepted.facts);
  assert.equal(next.packet.sources.length,accepted.sources.length+1);
  for(const edit of [row=>{row.revision='f'.repeat(40);},row=>{row.repository='https://example.com/other';}]) {
    const changed=structuredClone(payload);edit(changed.sources[0]);assert.ok(has(admit(packet,'R4',changed),'SOURCE_SCOPE_MISMATCH'));
  }
  assert.ok(has(admit(packet,'R4',{...payload,sources:[{...source,id:accepted.sources[0].id}]}),'CATALOG_CONFLICT'));
  assert.ok(has(admit(packet,'R4',{sources:[],facts:[{...accepted.facts[0],claim:'Conflicting fact.'}],gaps:[]}),'CATALOG_CONFLICT'));
});
test('a return to R3 or earlier withdraws the whole R4 catalog, while a return to R4 keeps it', () => {
  const packet=before('R4'), source={...packet.sources[0],id:'r4-source',path:'src/authoring/mapAuthoring.js'};
  const gap={id:'r4-gap',owner:'researcher',reason:'A bounded fact the round left open.'};
  const round=admit(packet,'R4',{sources:[source],facts:full().facts,gaps:[gap]});
  assert.equal(round.accepted,true,JSON.stringify(round.diagnostics));
  for(const stage of ['R2','R3']) {
    const returned=restartResearchAt(contract,round.packet,stage);
    assert.deepEqual(returned.sources,packet.sources,stage);
    assert.deepEqual(returned.gaps,[],stage);assert.deepEqual(returned.facts,[],stage);assert.deepEqual(returned.unitResults,[],stage);
    // The next admission consumes only the R1 catalog, never the withdrawn R4 additions.
    if(stage==='R2') assert.deepEqual(researchStageInputs(returned,'R2').sources,packet.sources);
  }
  assert.deepEqual(restartResearchAt(contract,round.packet,'R1').sources,[]);
  const incremental=restartResearchAt(contract,round.packet,'R4');
  assert.deepEqual(incremental.sources,round.packet.sources);assert.deepEqual(incremental.gaps,[gap]);assert.deepEqual(incremental.facts,round.packet.facts);
  // A second return keeps the restored catalog; without an admitted R2 nothing was added after R1.
  const twice=restartResearchAt(contract,restartResearchAt(contract,round.packet,'R2'),'R2');
  assert.deepEqual(twice.sources,packet.sources);
});
test('поздние смысловые и презентационные изменения лишают решение R7 применимости', () => {
  for(const mutate of [p=>{p.projection.links[0].trigger='reader';},p=>{p.projection.components[0].label='Different label';},p=>{p.request.scopeIn=['narrowed'];},p=>{p.facts[0].claim='Changed fact';},p=>{p.review.reviewerId=p.review.authorIds[0];},p=>{p.request.delivery.viewport.width=1920;},p=>{p.request.delivery.cards=false;},p=>{p.request.delivery.assistance='recorded-help';}]) {
    const packet=full();mutate(packet);assert.equal(validateAcceptedResearchPacket(contract,packet).valid,false);
  }
  const packet=full();packet.projection.components[0].technical=Object.fromEntries(Object.entries(packet.projection.components[0].technical).reverse());
  assert.equal(validateAcceptedResearchPacket(contract,packet).valid,true,'key ordering is not meaning');
  const revised=restartResearchAt(contract,full(),'R6');
  assert.deepEqual(revised.facts,full().facts);assert.equal(revised.review,null);assert.equal(revised.attempts.some(row=>row.stageId==='R7'),false);
  const projection=structuredClone(full().projection);projection.revision=revised.revision;projection.components[0].label='Clearer reader title';
  const accepted=admit(revised,'R6',{projection});assert.equal(accepted.accepted,true);
  assert.equal(validateAcceptedResearchPacket(contract,accepted.packet).valid,false);
});
test('обязательное замечание требует независимого закрытия на текущей редакции', () => {
  const packet=before('R7'), base=researchPayload(full(),'R7');
  const closed=finding(packet,{status:'closed',closure:{reviewerId:base.review.reviewerId,revision:packet.revision,reason:'The condition was reopened and confirmed.'}});
  const success=admit(packet,'R7',{review:{...base.review,findings:[closed]}});assert.equal(success.accepted,true,JSON.stringify(success.diagnostics));
  assert.equal(validateAcceptedResearchPacket(contract,success.packet).valid,true);
  const failures=[finding(packet),{...closed,closure:{...closed.closure,reviewerId:base.review.authorIds[0]}},{...closed,closure:{...closed.closure,revision:99}},{...closed,targets:[{kind:'relation',id:'absent'}]}];
  for(const entry of failures) assert.equal(admit(packet,'R7',{review:{...base.review,findings:[entry]}}).accepted,false);
  assert.equal(admit(packet,'R7',{review:{...base.review,checkedSourceIds:[]}}).accepted,false);
});
test('основания, противоречия и переносимость полей проверяются до R7', () => {
  const source=full();
  for(const mutate of [p=>{p.components[0].sourceIds=[];},p=>{p.facts[0].sourceIds=[];},p=>{p.relations[0].sourceIds=[];},p=>{p.claims[0].sourceIds=[];},p=>{p.answerKey[0].sourceIds=[];}]) {const packet=full();mutate(packet);assert.equal(validateAcceptedResearchPacket(contract,packet).valid,false);}
  const before5=before('R5'), payload=researchPayload(source,'R5');
  const conflict={...source.claims[0],id:'conflict',statement:'A contradictory current claim.'};
  assert.ok(has(admit(before5,'R5',{...payload,claims:source.claims.concat(conflict)}),'CONTRADICTORY_CLAIMS'));
  for(const edit of [row=>{row.kind='mystery';},row=>{row.kind='decision';delete row.condition;},row=>{row.kind='sequence';delete row.order;},row=>{row.action='x'.repeat(257);},row=>{row.condition='x'.repeat(2049);},row=>{row.data='unsupported';}]) {
    const changed=structuredClone(payload);edit(changed.relations[0]);assert.equal(admit(before5,'R5',changed).accepted,false);
  }
  const before6=before('R6'), projection=structuredClone(source.projection);projection.components[0].technical.type='Unrecognized';
  assert.equal(admit(before6,'R6',{projection}).accepted,false);
});
test('неверные строки и ссылки дают диагностируемый отказ', () => {
  for(const field of ['readerTasks','sources','components','questions','depth','facts','gaps','relations','claims','answerKey']) {
    const packet=full();packet[field][0]=null;
    let checked;assert.doesNotThrow(()=>{checked=validateAcceptedResearchPacket(contract,packet);});assert.equal(checked.valid,false);
    assert.ok(checked.diagnostics.every(row=>row.owner));
  }
  const packet=full();delete packet.questions[0].componentIds;
  assert.equal(validateAcceptedResearchPacket(contract,packet).valid,false);
  const start=before('R0');const payload=researchPayload(full(),'R0');payload.readerTasks=[null];
  assert.ok(has(admit(start,'R0',payload),'INVALID_ROW'));
});
test('покрытие не теряет условие, задание, связь или доступную поверхность', () => {
  for(const mutate of [p=>{delete p.relations[1].condition;},p=>{p.views[0].claimIds=[];},p=>{p.readerTasks[0].question='A narrower question';},p=>{p.readerTasks[0].edges=['absent'];},p=>{p.links=[];},p=>{p.coverage[0].relationIds=[];},p=>{p.coverage[0].surfaces=p.coverage[0].surfaces.filter(row=>row.kind!=='edge');}]) {
    const projection=structuredClone(full().projection);mutate(projection);assert.equal(admit(before('R6'),'R6',{projection}).accepted,false);
  }
  const packet=before('R6');packet.request.delivery={...packet.request.delivery,surfaces:['static-images'],cards:false,navigation:false};
  const projection=structuredClone(full().projection);
  projection.coverage.forEach(row=>row.surfaces.forEach(surface=>{surface.access='card';}));
  const refused=admit(packet,'R6',{projection});assert.equal(refused.accepted,false);assert.ok(has(refused,'COVERAGE_ACCESS'));
});
test('обоснованное исключение исследованной сущности не требует карточки', () => {
  const packet=before('R6');packet.components.push({id:'auxiliary',kind:'component',description:'An irrelevant helper.',status:'current',sourceIds:['dsl-source']});
  packet.depth.push({componentId:'auxiliary',decision:'exclude',reason:'Not needed by the question.',stopWhen:'Scope recorded.'});
  const projection=structuredClone(full().projection);projection.dispositions.push({kind:'component',id:'auxiliary',decision:'exclude',reason:'No required answer depends on this helper.'});
  const accepted=admit(packet,'R6',{projection});assert.equal(accepted.accepted,true,JSON.stringify(accepted.diagnostics));
  assert.ok(accepted.packet.components.some(row=>row.id==='auxiliary'));assert.ok(!accepted.packet.projection.components.some(row=>row.id==='auxiliary'));
});
test('сгенерированная проба R0 самодостаточна и синтаксически корректна', async t => {
  const directory=await mkdtemp(join(tmpdir(),'map-v2-r0-'));
  try {
    const path=join(directory,'admission.workflow.mjs');await writeFile(path,await renderPiAdmissionWorkflow());
    await exec(process.execPath,['--check',path]);
    const {default:run,meta}=await import(path);assert.equal(meta.profile,'dataflow-v1');assert.equal(meta.inputSchema.additionalProperties,false);
    const payload=researchPayload(full(),'R0'), request=payload.request;
    const frame=Object.fromEntries(['verbatim','audience','language','scopeIn','scopeOut','delivery','sourceScope'].map(field=>[field,request[field]]));
    const returned=JSON.parse(await run({agent:async()=>result(createResearchPacket(contract),'R0',payload)},frame));
    assert.equal(returned.schemaVersion,2);assert.deepEqual(returned.request.delivery,frame.delivery);
    if(!process.env.LOCUS_PI_ROOT) {t.diagnostic('Настоящий Pi checker не запускался: LOCUS_PI_ROOT отсутствует.');return;}
    await exec(resolve(process.env.LOCUS_PI_ROOT,'node_modules/.bin/tsx'),[resolve(process.env.LOCUS_PI_ROOT,'scripts/check-workflow-source-shape.ts'),'--mode','dataflow-v1',path],{cwd:process.env.LOCUS_PI_ROOT,timeout:900000,maxBuffer:4*1024*1024});
  } finally {await rm(directory,{recursive:true,force:true});}
});


test('R5 and persisted model use the same relationship body contract', async () => {
  const { beforeResearchStage, buildAcceptedPacket, researchPayload } = await import('./fixtures.mjs');
  const { parseRelationshipBody } = await import('../../src/contract/relationshipBody.js');
  const { relationshipBody } = await import('../fixtures/relationship-body.mjs');
  const rules = JSON.parse(await (await import('node:fs/promises')).readFile(new URL('../../skills/locus-map-research/references/stages.json', import.meta.url), 'utf8'));
  const rev = fixtureRevision;
  const source = beforeResearchStage(rules, rev, 'R5');
  const { admitResearchStage, researchStageInputs } = await import('../../src/research/contract.js');
  for (const body of [relationshipBody, 'x'.repeat(16384), null, {}, '', 'x'.repeat(16385), '<b>hidden</b>', 'bad\u0000text', '```sh\ncommand', '```js\ncommand\n```']) {
    const payload = researchPayload(buildAcceptedPacket(rules, rev), 'R5');
    payload.relations[0].body = body;
    const result = admitResearchStage(rules, source, { schemaVersion: 2, contractVersion: 2, stageId: 'R5', attempt: 1, inputs: researchStageInputs(source, 'R5'), status: 'accepted', payload, gaps: [] });
    assert.equal(result.accepted, !parseRelationshipBody(body).error, JSON.stringify(result.diagnostics));
  }
});
