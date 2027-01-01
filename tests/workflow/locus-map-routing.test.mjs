/** Generator drift checks and direct checks of the staged route automaton; they do not prove a model run or image review. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile, mkdtemp, mkdir, cp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { buildMapWorkflow } from '../../scripts/build-locus-map-workflow.mjs';
import { admitMapResponse, startMapRoute, checkMapInput, checkMapBudget } from '../../scripts/lib/workflow/route.mjs';
import { sufficientPayloads } from '../fixtures/authoring/sufficient.mjs';
import { installDrawSourceFixture } from '../helpers/installed-draw-source.mjs';
import { contract, inputFixture, budgetFixture, responseFixture } from './fixtures.mjs';
const exec = promisify(execFile);
test('generated source and all mechanical Node wrappers are current', async () => { await buildMapWorkflow({ check: true }); });
test('generator --check rejects deliberate output drift in an isolated copy', async () => {
  const dir = await mkdtemp(resolve(tmpdir(), 'map-generator-'));
  try {
    await installDrawSourceFixture(dir);
    for (const file of ['package.json', 'src/contract/archimateNotation.js', 'src/contract/c4VisualContract.js', 'src/contract/diagramType.js', 'src/contract/adrs.js', 'src/contract/presentationProfile.js', 'src/contract/safety.js', 'src/contract/relationshipBody.js', 'scripts/build-locus-map-workflow.mjs', 'src/research/admission-body.js', 'src/research/schemas.mjs', 'src/research/contract.js', 'skills/locus-map-research/references/stages.json', '.locus-pi/workflows/locus-map-compact/locus-map-compact.workflow.mjs']) { await mkdir(resolve(dir, file, '..'), { recursive: true }); await cp(new URL('../../' + file, import.meta.url), resolve(dir, file)); }
    await cp(new URL('../../scripts/lib/workflow', import.meta.url), resolve(dir, 'scripts/lib/workflow'), { recursive: true });
    const compactPath = resolve(dir, '.locus-pi/workflows/locus-map-compact/locus-map-compact.workflow.mjs');
    const compactOriginal = await readFile(compactPath, 'utf8');
    await writeFile(compactPath, compactOriginal + '\n// Deliberate generated drift.\n');
    await assert.rejects(exec(process.execPath, ['scripts/build-locus-map-workflow.mjs', '--check'], { cwd: dir }), error => error.code === 2 && error.stderr.includes('Generated output drift'));
    await writeFile(compactPath, compactOriginal);
    const owner = resolve(dir, 'src/contract/presentationProfile.js');
    await writeFile(owner, (await readFile(owner, 'utf8')).replace("['action', 'artifact'", "['extra-test-role', 'action', 'artifact'"));
    await assert.rejects(exec(process.execPath, ['scripts/build-locus-map-workflow.mjs', '--check'], { cwd: dir }), error => error.code === 2 && error.stderr.includes('Generated output drift'));
    await exec(process.execPath, ['scripts/build-locus-map-workflow.mjs'], { cwd: dir });
    await exec(process.execPath, ['scripts/build-locus-map-workflow.mjs', '--check'], { cwd: dir });
    const renamedProfile = 'compact-b-structure-owner-test';
    await writeFile(owner, (await readFile(owner, 'utf8')).replace('compact-b-structure-v1', renamedProfile));
    await assert.rejects(exec(process.execPath, ['scripts/build-locus-map-workflow.mjs', '--check'], { cwd: dir }), error => error.code === 2 && error.stderr.includes('Generated output drift'));
    await exec(process.execPath, ['scripts/build-locus-map-workflow.mjs'], { cwd: dir });
    const payloads = sufficientPayloads({ presentationProfile: renamedProfile });
    payloads.R2.components[0].kind = 'action';
    payloads.R6.projection.components[0].kind = 'action';
    await writeFile(resolve(dir, 'payloads.json'), JSON.stringify(payloads));
    await writeFile(resolve(dir, 'owner-probe.mjs'), `import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createResearchPacket,researchStageInputs,admitResearchStage} from './src/research/contract.js';
const contract=JSON.parse(await readFile('skills/locus-map-research/references/stages.json','utf8'));
const payloads=JSON.parse(await readFile('payloads.json','utf8'));
let packet=createResearchPacket(contract);
for(const stageId of ['R0','R1','R2','R3','R4','R5','R6']) {
 const result=admitResearchStage(contract,packet,{schemaVersion:2,contractVersion:2,stageId,attempt:1,inputs:researchStageInputs(packet,stageId),status:'accepted',payload:payloads[stageId],gaps:[]});
 if(stageId==='R6') {assert.equal(result.accepted,false);assert.ok(result.diagnostics.some(row=>row.code==='STRUCTURE_ROLE_CONFLICT'));}
 else {assert.equal(result.accepted,true,JSON.stringify(result.diagnostics));packet=result.packet;}
}
`);
    await exec(process.execPath, ['owner-probe.mjs'], { cwd: dir });
  } finally { await rm(dir, { recursive: true, force: true }); }
});
test('staged input keeps role, selector and full budget checks', () => {
  assert.throws(() => checkMapInput('legacy request', contract), /INPUT_V3_REQUIRED/);
  for (const modify of [x => { delete x.models.builder; }, x => { x.models.extra = x.models.builder; }, x => { x.models.builder = 'automatic'; }, x => { x.request = ' '; }, x => { x.audience = 'x'.repeat(16385); }, x => { x.extra = true; }, x => { x.schemaVersion = 1; }]) { const input = inputFixture(); modify(input); assert.throws(() => checkMapInput(input, contract)); }
  for (const axis of Object.keys(budgetFixture())) { const budget = budgetFixture(); delete budget[axis]; assert.throws(() => checkMapBudget(inputFixture(), budget)); }
  assert.doesNotThrow(() => checkMapBudget(inputFixture(), budgetFixture()));
});

test('R0 preserves the requested audience, language and scope and R1 binds exact allowed sources', () => {
  const input = inputFixture();
  for (const field of ['audience', 'language', 'scopeIn', 'scopeOut']) {
    const state = startMapRoute(contract), response = responseFixture('R0', input, state);
    response.payload.request[field] = Array.isArray(response.payload.request[field]) ? ['changed'] : 'changed';
    assert.throws(() => admitMapResponse(contract, input, state, 'R0', response), /FRAME_MISMATCH/);
  }
  const initial = startMapRoute(contract), state = admitMapResponse(contract, input, initial, 'R0', responseFixture('R0', input, initial));
  for (const mutate of [s => { s.revision = 'a'.repeat(40); }, s => { s.repository = 'https://github.com/foreign/source'; }, s => { s.path = 'outside/file.js'; }]) {
    const limited = structuredClone(input); limited.sources[0].path = 'src/authoring';
    const response = responseFixture('R1', input, state); mutate(response.payload.sources[0]);
    assert.throws(() => admitMapResponse(contract, limited, state, 'R1', response), /SOURCE_SCOPE_MISMATCH/);
  }
  const duplicate = structuredClone(input); duplicate.sources.push({...duplicate.sources[0], root: '/tmp/other'});
  assert.throws(() => checkMapInput(duplicate, contract), /DUPLICATE_SOURCE_BINDING/);
});

test('input refuses paths with empty segments before any model call', () => {
  const input = inputFixture(); input.artifactRoot = '/tmp/map//result';
  assert.throws(() => checkMapInput(input, contract), /INPUT_PATH/);
});
