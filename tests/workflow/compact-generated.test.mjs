/** Deterministic agent/DSL doubles. Positive routing is not native/model/context/browser proof. */
import test from 'node:test';
import assert from 'node:assert/strict';
import run from '../../.locus-pi/workflows/locus-map-compact/locus-map-compact.workflow.mjs';
import {
  preparedCompactInput,
  physical,
  researchResponse,
  reviewResponse,
  buildResponse,
  readerResponse,
  assessmentResponse,
} from './compact-fixtures.mjs';
import { contract, unitFixtures } from './fixtures.mjs';
import {
  startCompactAdmission,
  admitCompactResponse,
  admitCompactUnits,
  inspectCompactUnit,
  compactFinishDecision,
} from '../../scripts/lib/workflow/compact-admission.mjs';
import { compactCallResult, compactMaterializedReceipt } from '../../scripts/lib/workflow/compact-route.mjs';
import { applyCompactReuse, selectCompactReuse } from '../../scripts/lib/workflow/compact-reuse.mjs';
import { domainReuseOrigin, reuseCandidate } from './compact-reuse-fixtures.mjs';
async function execute({ mode = 'single', researchRounds = 2, outputCorrections = 1, change, reuse, models } = {}) {
  let input = preparedCompactInput(mode);
  if (reuse) {
    const origin = domainReuseOrigin(mode);
    const ids = reuse.indices
      ? reuse.indices.map((index) => origin.state.route.units[index].id)
      : origin.state.route.units.map((unit) => unit.id).slice(0, reuse.count ?? 0);
    input = reuseCandidate(origin, reuse.through, ids);
    input.reuse = selectCompactReuse(contract, input, origin);
  }
  input.limits.maxResearchRounds = researchRounds;
  input.limits.maxOutputCorrections = outputCorrections;
  if (models) input.models = { ...models };
  let admitted = applyCompactReuse(contract, input).state,
    unitResults = [],
    active = 0,
    peak = 0;
  const calls = [],
    publications = [];
  const dsl = {
    async pipeline(items, ...stages) {
      const out = [];
      for (const item of items) {
        let state = item;
        for (const stage of stages) state = await stage(state);
        out.push(state);
      }
      return out;
    },
    async parallel(thunks, options) {
      const imports = admitted.route.revision === 1 ? input.reuse.units : [];
      assert.equal(options.concurrency, input.unitConcurrency);
      assert.deepEqual(
        options.keys,
        admitted.route.units
          .filter((unit) => !imports.some((row) => row.unitId === unit.id))
          .map((x) => x.id),
      );
      unitResults = imports.map((row) => ({
        unitId: row.unitId,
        response: { ...row.proposal, researchRevision: 1 },
      }));
      const results = new Array(thunks.length);
      let next = 0;
      await Promise.all(
        Array.from({ length: Math.min(options.concurrency, thunks.length) }, async () => {
          while (next < thunks.length) {
            const index = next++;
            results[index] = await thunks[index]();
          }
        }),
      );
      admitted = admitCompactUnits(contract, input, admitted, unitResults);
      return results;
    },
    phase() {},
    async agent(prompt, options) {
      if (
        admitted.route.stage === 'units' &&
        admitted.route.revision === 1 &&
        input.reuse.units.length === admitted.route.units.length
      )
        admitted = admitCompactUnits(
          contract,
          input,
          admitted,
          input.reuse.units.map((row) => ({
            unitId: row.unitId,
            response: { ...row.proposal, researchRevision: 1 },
          })),
        );
      const duty = options.label.slice(options.label.indexOf('-') + 1);
      assert.equal(options.attempts, 1);
      assert.equal(options.timeoutMs, input.childLimits.timeoutMs);
      const before = admitted;
      let response,
        unitId = '';
      if (duty === 'research' || duty === 'synthesis') response = researchResponse(input, before);
      else if (duty === 'sourceReviewer') response = reviewResponse(input, before);
      else if (duty === 'authorBuild') response = buildResponse(input, before);
      else if (duty === 'reader') response = readerResponse(input, before);
      else if (duty === 'assessor') response = assessmentResponse(before);
      else {
        const value = unitFixtures(input, {
          packet: before.packet,
          researchRevision: before.route.revision,
        }).find((row) => prompt.includes('"unitId":"' + row.unitId + '"'));
        unitId = value.unitId;
        response = physical(before, 'R4', {
          ...value.response.payload,
          answers: value.answers,
        });
      }
      calls.push({ duty, label: options.label, unitId, model: options.model });
      active++;
      peak = Math.max(peak, active);
      try {
        await new Promise((resolve) => setImmediate(resolve));
        response = change?.({ duty, before, response, calls, input, unitId }) ?? response;
        let decision;
        if (duty === 'units') {
          const repeated = inspectCompactUnit(contract, input, before, unitId, response);
          unitResults.push({ unitId, response });
          decision = compactFinishDecision(response, null, null, repeated);
        } else {
          admitted = admitCompactResponse(contract, input, before, duty, response, {
            observedBuild: { nodes: [{ x: calls.length }] },
          });
          decision = compactFinishDecision(response, admitted, {
            reason: '',
            gaps: [],
          });
        }
        return compactMaterializedReceipt(compactCallResult(response, decision), input.artifactRoot + '/calls/call-' + String(calls.length).padStart(4, '0') + '/final-response.json');
      } finally {
        active--;
      }
    },
    publishArtifact(name, text) {
      publications.push({ name, value: JSON.parse(text) });
      return {
        runId: 'deterministic-double',
        artifactId: String(publications.length),
        name,
        sha256: 'not-a-native-artifact',
      };
    },
    publishPrimaryArtifact(name, text) {
      return dsl.publishArtifact(name, text);
    },
  };
  try {
    const result = await run(dsl, input);
    return {
      result,
      calls,
      peak,
      admitted: admitted.route,
      factIds: admitted.packet.facts.map((row) => row.id),
      publications: publications.length,
    };
  } catch (error) {
    return {
      error: error.message,
      calls,
      peak,
      admitted: admitted.route,
      factIds: admitted.packet.facts.map((row) => row.id),
      publications: publications.length,
    };
  }
}

test('generated single and parallel routes spend five or u+6 physical calls', async () => {
  const single = await execute();
  assert.equal(single.result.status, 'candidate');
  assert.equal(single.calls.length, 5);
  assert.deepEqual(
    single.calls.map((row) => row.duty),
    ['research', 'sourceReviewer', 'authorBuild', 'reader', 'assessor'],
  );
  const parallel = await execute({ mode: 'parallel' });
  assert.equal(parallel.result.status, 'candidate');
  assert.equal(parallel.calls.length, 9);
  assert.equal(parallel.peak, 2);
});
test('generated dispatch assigns only parallel R4 units to the dedicated model', async () => {
  const models = {
    researchAuthor: 'openai-codex/gpt-6.1-sol:high',
    researchUnitAuthor: 'openai-codex/gpt-6-luna:medium',
    sourceReviewer: 'openai-codex/gpt-5.6-sol:xhigh',
    mapAuthor: 'openai-codex/gpt-6.1-sol:medium',
    reader: 'openai-codex/gpt-6.1-sol:low',
    assessor: 'openai-codex/gpt-5.6-sol:high',
  };
  const roles = { research: 'researchAuthor', units: 'researchUnitAuthor', synthesis: 'researchAuthor',
    sourceReviewer: 'sourceReviewer', authorBuild: 'mapAuthor', reader: 'reader', assessor: 'assessor' };
  for (const mode of ['single', 'parallel']) {
    const value = await execute({ mode, models });
    assert.equal(value.result.status, 'candidate');
    assert.equal(value.calls.filter(row => row.duty === 'units').length, mode === 'parallel' ? 3 : 0);
    for (const call of value.calls) assert.equal(call.model, models[roles[call.duty]], call.duty);
  }
});
test('generated imported prefixes and partial/all R4 imports launch only the remaining physical duties', async () => {
  const r6 = await execute({ reuse: { through: 'R6' } });
  assert.equal(r6.result.status, 'candidate');
  assert.deepEqual(
    r6.calls.map((row) => row.duty),
    ['sourceReviewer', 'authorBuild', 'reader', 'assessor'],
  );
  const r4 = await execute({ reuse: { through: 'R4' } });
  assert.deepEqual(
    r4.calls.map((row) => row.duty),
    ['synthesis', 'sourceReviewer', 'authorBuild', 'reader', 'assessor'],
  );
  const partial = await execute({
    mode: 'parallel',
    reuse: { through: 'R3', count: 1 },
  });
  assert.equal(partial.result.status, 'candidate');
  assert.equal(partial.calls.filter((row) => row.duty === 'units').length, 2);
  const all = await execute({
    mode: 'parallel',
    reuse: { through: 'R3', count: 3 },
  });
  assert.equal(all.result.status, 'candidate');
  assert.equal(
    all.calls.some((row) => row.duty === 'units'),
    false,
  );
  assert.equal(all.calls[0].duty, 'synthesis');
});
test('a later return does not resurrect the initial import', async () => {
  const value = await execute({
    reuse: { through: 'R6' },
    change: ({ duty, before, response, calls }) =>
      duty === 'assessor' && calls.length === 4 ? physical(before, 'assessor', {}, 'revise', 'R0') : response,
  });
  assert.equal(value.result.status, 'candidate');
  assert.deepEqual(
    value.calls.map((row) => row.duty),
    [
      'sourceReviewer',
      'authorBuild',
      'reader',
      'assessor',
      'research',
      'sourceReviewer',
      'authorBuild',
      'reader',
      'assessor',
    ],
  );
  assert.equal(value.result.researchRounds, 2);
});
test('generated early/late research returns and output correction use their declared budgets', async () => {
  const early = await execute({
    change: ({ duty, before, response, calls }) =>
      duty === 'research' && calls.length === 1
        ? physical(before, 'R0', { stages: [] }, 'revise', 'R0')
        : response,
  });
  assert.equal(early.calls.length, 6);
  assert.equal(early.result.researchRounds, 2);
  const late = await execute({
    change: ({ duty, before, response, calls }) =>
      duty === 'assessor' && calls.length === 5 ? physical(before, 'assessor', {}, 'revise', 'R0') : response,
  });
  assert.equal(late.calls.length, 10);
  assert.equal(late.result.researchRounds, 2);
  const output = await execute({
    change: ({ duty, before, response, calls }) =>
      duty === 'assessor' && calls.length === 5
        ? physical(before, 'assessor', {}, 'revise', 'authorBuild')
        : response,
  });
  assert.equal(output.calls.length, 8);
  assert.equal(output.result.outputCorrections, 1);
});
test('generated R/O exhaustion and physical group failure stop dependent calls', async () => {
  const research = await execute({
    researchRounds: 1,
    change: ({ duty, before, response }) =>
      duty === 'assessor' ? physical(before, 'assessor', {}, 'revise', 'R6') : response,
  });
  assert.equal(research.result.reason, 'research_round_limit');
  assert.equal(research.calls.length, 5);
  const output = await execute({
    outputCorrections: 0,
    change: ({ duty, before, response }) =>
      duty === 'assessor' ? physical(before, 'assessor', {}, 'revise', 'authorBuild') : response,
  });
  assert.equal(output.result.reason, 'output_correction_limit');
  assert.equal(output.calls.length, 5);
  const failed = await execute({
    mode: 'parallel',
    change: ({ duty, response, calls }) => {
      if (duty === 'units' && calls.filter((row) => row.duty === 'units').length === 2)
        throw new Error('Synthetic physical group failure');
      return response;
    },
  });
  assert.match(failed.error, /physical group failure/);
  assert.equal(
    failed.calls.some((row) => row.duty === 'sourceReviewer'),
    false,
  );
});
test('generated maximum R=4/O=4 fits eight passes and 32 calls', async () => {
  const result = await execute({
    researchRounds: 4,
    outputCorrections: 4,
    change: ({ duty, before, response }) => {
      if (duty !== 'assessor') return response;
      if (before.route.outputCorrections < 4)
        return physical(before, 'assessor', {}, 'revise', 'authorBuild');
      if (before.route.researchRounds < 4) {
        const value = physical(before, 'assessor', {}, 'revise', 'R0');
        value.gaps[0].id = 'distinct-finding-' + before.route.researchRounds;
        return value;
      }
      return response;
    },
  });
  assert.equal(result.result.status, 'candidate');
  assert.equal(result.calls.length, 32);
});
test('generated route preserves Node no_progress and stops without another child', async () => {
  const result = await execute({
    researchRounds: 4,
    change: ({ duty, before, response, calls }) => {
      if (duty !== 'assessor') return response;
      const value = physical(before, 'assessor', {}, 'revise', 'R6');
      value.gaps[0].reason = 'Same required distinction, phrasing ' + calls.length;
      return value;
    },
  });
  assert.equal(result.result.reason, 'no_progress');
  assert.equal(result.calls.length, 10);
  assert.equal(result.admitted.revision, result.result.researchRevision);
  assert.equal(result.admitted.researchRounds, result.result.researchRounds);
});
test('parallel no_progress is detected per assigned unit before the full barrier result', async () => {
  const result = await execute({
    mode: 'parallel',
    researchRounds: 4,
    change: ({ duty, before, response, calls }) => {
      if (duty !== 'units') return response;
      const value = physical(before, 'R4', {}, 'revise', 'R4');
      value.gaps[0].reason = 'Same unit requirement, phrasing ' + calls.length;
      return value;
    },
  });
  assert.equal(result.result.reason, 'no_progress');
  assert.equal(result.calls.length, 7);
  assert.equal(result.admitted.revision, result.result.researchRevision);
  assert.equal(result.admitted.researchRounds, result.result.researchRounds);
  assert.equal(
    result.calls.some((row) => row.duty === 'synthesis'),
    false,
  );
});

for (const imported of [0, 1, 2])
  test('generated partial reuse keeps complete R4 order with imported index ' + imported, async () => {
    const origin = domainReuseOrigin('parallel'),
      ids = origin.state.route.units.map((row) => row.id);
    const value = await execute({ mode: 'parallel', reuse: { through: 'R3', indices: [imported] } });
    assert.equal(value.result.status, 'candidate');
    assert.deepEqual(
      value.calls.filter((row) => row.duty === 'units').map((row) => row.unitId),
      ids.filter((_, index) => index !== imported),
    );
    assert.deepEqual(
      value.factIds,
      origin.state.packet.facts.map((row) => row.id),
    );
  });
test('mixed imported R4 waits for every fresh revise and blocked result before stopping', async () => {
  const ids = domainReuseOrigin('parallel').state.route.units.map((row) => row.id);
  const value = await execute({
    mode: 'parallel',
    reuse: { through: 'R3', indices: [1] },
    change: ({ duty, before, response, unitId }) =>
      duty === 'units'
        ? physical(before, 'R4', {}, unitId === ids[0] ? 'revise' : 'blocked', unitId === ids[0] ? 'R4' : '')
        : response,
  });
  assert.equal(value.result.reason, 'unit_blocked');
  assert.equal(value.calls.filter((row) => row.duty === 'units').length, 2);
  assert.equal(
    value.calls.some((row) => ['synthesis', 'sourceReviewer'].includes(row.duty)),
    false,
  );
});
