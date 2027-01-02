import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { mkdtemp, writeFile, access, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { preparedCompactInput, compactInput } from './compact-fixtures.mjs';
import { contract, budgetFixture, inputFixture } from './fixtures.mjs';
import { checkMapInput } from '../../scripts/lib/workflow/route.mjs';
import { mapInputSchema } from '../../scripts/lib/workflow/schemas.mjs';
import { prepareMapRun } from '../../scripts/prepare-locus-map-run.mjs';
import { compactMethodDeclarations } from '../../scripts/lib/workflow/compact-methods.mjs';
import { researchFrameSchema } from '../../src/research/schemas.mjs';

test('prepared requests and their R0 schema preserve long questions without a field ceiling', () => {
  const input = preparedCompactInput();
  input.request = 'The complete original question.\n'.repeat(700);
  assert.equal(checkMapInput(input, contract).request, input.request);
  assert.equal(Object.hasOwn(mapInputSchema(contract, { compact: true }).properties.request, 'maxLength'), false);
  assert.equal(Object.hasOwn(researchFrameSchema(contract).properties.verbatim, 'maxLength'), false);
  for (const request of ['', '   ', 42, null]) {
    assert.throws(() => checkMapInput({ ...input, request }, contract), /INPUT_TEXT/);
  }
});

test('launch5 is closed, reader cannot receive methods, and legacy4 remains explicit history', () => {
  const input = preparedCompactInput();
  assert.equal(checkMapInput(input, contract), input);
  assert.equal(mapInputSchema(contract, { compact: true }).properties.schemaVersion.enum[0], 5);
  assert.equal(mapInputSchema(contract, { compact: true, version: 4 }).properties.methods, undefined);
  checkMapInput(compactInput(), contract);
  for (const mutate of [
    (x) => {
      x.unrecognized = true;
    },
    (x) => {
      x.instructions.roles.unrecognized = 'x';
    },
    (x) => {
      x.methods[0].duties = ['reader'];
    },
    (x) => {
      x.reuse.units = [{}];
    },
    (x) => {
      x.reuse.selection.edit = {
        target: 'R6',
        unitIds: ['unit'],
        instruction: 'Edit the text.',
      };
    },
    (x) => {
      x.reuse.selection.origin.runId = 'injected';
    },
  ]) {
    const value = structuredClone(input);
    mutate(value);
    assert.throws(() => checkMapInput(value, contract));
  }
});

test('the complete typed launch is bounded by UTF-8 bytes, including imports and method declarations', () => {
  const input = preparedCompactInput();
  input.methods = Array.from({ length: 4 }, (_, index) => ({
    id: 'large-' + index,
    path: '/methods/' + index,
    duties: ['research'],
    text: index < 3 ? 'Δ'.repeat(524288) : '',
  }));
  const remaining = 4194304 - Buffer.byteLength(JSON.stringify(input));
  assert.ok(remaining > 0 && remaining < 1048576);
  input.methods[3].text = 'x'.repeat(remaining);
  assert.equal(Buffer.byteLength(JSON.stringify(input)), 4194304);
  checkMapInput(input, contract);
  input.methods[3].text += 'x';
  assert.throws(() => checkMapInput(input, contract), /INPUT_SIZE/);
});

test('preparer captures real method inputs and refuses pre-materialized values', async () => {
  const inputValue = compactInput();
  inputValue.schemaVersion = 5;
  inputValue.executionMode = 'fresh';
  inputValue.productRoot = fileURLToPath(new URL('../../', import.meta.url)).replace(/\/$/u, '');
  const request = { inputValue, budget: budgetFixture(), methodFiles: [] };
  const prepared = await prepareMapRun(request, { checkPaths: false });
  assert.equal(prepared.inputValue.methods.length, compactMethodDeclarations(inputValue).length);
  const guide = prepared.inputValue.methods.find(method =>
    method.path === resolve(inputValue.productRoot, 'skills/locus-map-research/references/explanation-design.md'));
  for (const duty of ['research', 'units', 'synthesis', 'sourceReviewer'])
    assert.ok(guide.duties.includes(duty), duty);
  assert.ok(!guide.duties.includes('reader'));
  assert.equal(prepared.inputValue.reuse.prefix.through, '');
  assert.equal(prepared.inputValue.executionMode, 'fresh');
  assert.deepEqual(Object.keys(prepared).sort(), ['budget', 'inputValue']);
  await assert.rejects(prepareMapRun(prepared, { checkPaths: false }), /PREPARED_INPUT/);
  await assert.rejects(prepareMapRun({ ...request, unknown: true }, { checkPaths: false }));
  await assert.rejects(prepareMapRun({ ...request, reuse: null }, { checkPaths: false }), /REUSE_INPUT/u);
});

function launchRequest() {
  return { inputValue: { ...compactInput(), schemaVersion: 5, executionMode: 'fresh',
    productRoot: fileURLToPath(new URL('../../', import.meta.url)).replace(/\/$/u, '') }, budget: budgetFixture() };
}

test('preparation defaults only the omitted unit role and preserves all earlier model choices', async () => {
  for (const mode of ['single', 'parallel']) {
    const request = launchRequest();
    request.inputValue.researchMode = mode;
    request.inputValue.unitConcurrency = mode === 'parallel' ? 2 : 1;
    request.budget.concurrency = request.inputValue.unitConcurrency;
    delete request.inputValue.models.researchUnitAuthor;
    const original = structuredClone(request);
    const prepared = await prepareMapRun(request, { checkPaths: false });
    assert.deepEqual(prepared.inputValue.models, {
      ...original.inputValue.models, researchUnitAuthor: 'openai-codex/gpt-6-luna:medium',
    });
    assert.deepEqual(prepared.budget, original.budget);
    assert.deepEqual(request, original, 'preparation must not rewrite the launch request');
    checkMapInput(prepared.inputValue, contract);
  }
  const request = launchRequest();
  request.inputValue.models.researchUnitAuthor = 'openai-codex/gpt-6.1-sol:low';
  const prepared = await prepareMapRun(request, { checkPaths: false });
  assert.deepEqual(prepared.inputValue.models, request.inputValue.models);
  for (const selector of [null, undefined, false, '', 'model', 'openai-codex/gpt-6-luna:unsupported']) {
    request.inputValue.models.researchUnitAuthor = selector;
    await assert.rejects(prepareMapRun(request, { checkPaths: false }), /MODEL_ROLES/u);
  }
});

test('historical compact inputs keep five-role selectors and the current schema declares six roles', () => {
  for (const input of [compactInput('parallel'), preparedCompactInput('parallel')]) {
    delete input.models.researchUnitAuthor;
    const original = structuredClone(input);
    assert.equal(checkMapInput(input, contract), input);
    assert.deepEqual(input, original);
    input.models.unknownRole = 'openai-codex/gpt-6-luna:medium';
    assert.throws(() => checkMapInput(input, contract), /MODEL_ROLES/u);
  }
  const models = mapInputSchema(contract, { compact: true }).properties.models;
  assert.ok(models.required.includes('researchUnitAuthor'));
  assert.equal(models.additionalProperties, false);
});

test('new preparation rejects v3 and v4 before reading methods, provenance or sources', async () => {
  for (const schemaVersion of [3, 4]) {
    const inputValue = schemaVersion === 3 ? inputFixture() : compactInput();
    await assert.rejects(prepareMapRun({inputValue, budget: budgetFixture(), methodFiles: ['/missing/method.md']}, {checkPaths:false}), error => error.code === 'CURRENT_LAUNCH_REQUIRED');
    checkMapInput(inputValue, contract); // Historical consumers still accept their own input.
  }
});

test('CLI rejects old runs before checking or creating document snapshots', async () => {
  const dir = await mkdtemp(resolve(tmpdir(), 'map-retired-launch-'));
  const exec = promisify(execFile);
  try {
    for (const schemaVersion of [3, 4]) {
      const inputValue = schemaVersion === 3 ? inputFixture() : compactInput();
      inputValue.sources = [{ type:'document', identity:'original.md', root:resolve(dir,'missing-original'),
        path:'original.md', revision:'snapshot', originRoot:'', originPath:'' }];
      const input = resolve(dir, 'v'+schemaVersion+'.json'), snapshot = resolve(dir,'snapshot-'+schemaVersion);
      await writeFile(input, JSON.stringify({inputValue,budget:budgetFixture()}));
      await assert.rejects(exec(process.execPath, ['scripts/prepare-locus-map-run.mjs','--input',input,'--snapshot-documents',snapshot],
        {cwd:fileURLToPath(new URL('../../',import.meta.url))}), error => error.code === 2 && error.stderr.includes('CURRENT_LAUNCH_REQUIRED') && !error.stderr.includes('DOCUMENT_UNAVAILABLE'));
      await assert.rejects(access(snapshot),error=>error.code==='ENOENT');
    }
  } finally { await rm(dir,{recursive:true,force:true}); }
});

test('current preparation checks missing budgets, each dimension, capacity and time limits separately', async () => {
  for (const budget of [undefined, null, false, 0, '']) {
    const request = launchRequest(); request.budget = budget;
    await assert.rejects(prepareMapRun(request,{checkPaths:false}),/Pass the closed launch request/u);
  }
  for (const axis of Object.keys(budgetFixture())) {
    const request = launchRequest(); delete request.budget[axis];
    const expected = ['timeoutMs','toolCalls','turns'].includes(axis) ? /BUDGET_MISMATCH/u : /FINITE_BUDGET_REQUIRED/u;
    await assert.rejects(prepareMapRun(request,{checkPaths:false}),expected);
  }
  for (const change of [{totalAgents:1},{concurrency:2}]) {
    const request = launchRequest(); Object.assign(request.budget,change);
    await assert.rejects(prepareMapRun(request,{checkPaths:false}),/BUDGET_CAPACITY/u);
  }
  const request = launchRequest(); request.budget.runtimeMs = request.budget.timeoutMs - 1;
  await assert.rejects(prepareMapRun(request,{checkPaths:false}),/BUDGET_TIMEOUT/u);
});

test('additional methods use defaults only when the field is absent', async () => {
  for (const value of [null, false, 0, '', undefined, {}]) {
    const request = launchRequest(); request.methodFiles = value;
    await assert.rejects(prepareMapRun(request,{checkPaths:false}),error=>error.code==='METHOD_DECLARATION');
  }
  const absent = await prepareMapRun(launchRequest(),{checkPaths:false});
  const request = launchRequest(); request.methodFiles = [];
  const explicit = await prepareMapRun(request,{checkPaths:false});
  assert.deepEqual(explicit,absent);
});

test('child limits are inferred only for absent fields and invalid values are rejected', async () => {
  for (const value of [null, false, 0, '', undefined, [], {}]) {
    const request = launchRequest(); request.inputValue.childLimits = value;
    await assert.rejects(prepareMapRun(request,{checkPaths:false}),/BUDGET_MISMATCH/u);
  }
  const request = launchRequest(), budget = request.budget;
  delete request.inputValue.childLimits;
  const derived = (await prepareMapRun(request,{checkPaths:false})).inputValue.childLimits;
  assert.deepEqual(derived,{timeoutMs:budget.timeoutMs,maxToolCalls:budget.toolCalls,maxTurns:budget.turns});
  request.inputValue.childLimits = {maxTurns:budget.turns,maxToolCalls:budget.toolCalls,timeoutMs:budget.timeoutMs};
  assert.deepEqual((await prepareMapRun(request,{checkPaths:false})).inputValue.childLimits,derived);
  request.inputValue.childLimits.extra = 1;
  await assert.rejects(prepareMapRun(request,{checkPaths:false}),/BUDGET_MISMATCH/u);
});

test('current prepared instructions5 admit single and overview-to-child chains while v4 preserves SINGLE_DIAGRAM_REQUIRED and v1 remains history', async () => {
  const { startCompactAdmission, admitCompactResponse } = await import('../../scripts/lib/workflow/compact-admission.mjs');
  const { currentCompactInstructions } = await import('../../scripts/lib/workflow/compact-instructions.mjs');
  const { researchResponse, reviewResponse } = await import('./compact-fixtures.mjs');
  const current = preparedCompactInput(), initial = startCompactAdmission(contract);
  assert.equal(current.instructions.schemaVersion, 5);
  const one = admitCompactResponse(contract, current, initial, 'research', researchResponse(current, initial));
  assert.equal(one.packet.projection.views.length, 1);
  assert.deepEqual(one.packet.projection.links, []);
  const acceptedOne = admitCompactResponse(contract, current, one, 'sourceReviewer', reviewResponse(current, one));
  assert.equal(acceptedOne.route.stage, 'authorBuild');
  const historical = structuredClone(current); historical.instructions = currentCompactInstructions(1);
  checkMapInput(historical, contract);
  const multiResponse = researchResponse(historical, initial);
  const old = admitCompactResponse(contract, historical, initial, 'research', multiResponse);
  assert.equal(old.packet.projection.views.length, 2);
  const linked = admitCompactResponse(contract, current, initial, 'research', multiResponse);
  assert.equal(linked.packet.projection.views.length, 2);
  assert.deepEqual(linked.packet.projection.links, [{ fromViewId: 'authoring-path', trigger: 'research', toViewId: 'admission-detail' }]);
  const acceptedLinked = admitCompactResponse(contract, current, linked, 'sourceReviewer', reviewResponse(current, linked));
  assert.equal(acceptedLinked.route.stage, 'authorBuild');
  const historicalV4 = structuredClone(current); historicalV4.instructions = currentCompactInstructions(4);
  checkMapInput(historicalV4, contract);
  const singleRefusal = error => error.code === 'SINGLE_DIAGRAM_REQUIRED' && error.diagnostics?.some(row => row.code === 'SINGLE_DIAGRAM_REQUIRED');
  assert.throws(() => admitCompactResponse(contract, historicalV4, initial, 'research', multiResponse), singleRefusal);
  // A reused R6 cannot bypass historical v4 single-diagram policy at the source-review boundary.
  assert.throws(() => admitCompactResponse(contract, historicalV4, old, 'sourceReviewer', reviewResponse(historicalV4, old)), singleRefusal);
});
