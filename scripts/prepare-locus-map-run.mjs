#!/usr/bin/env node
import { readFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, isDeepStrictEqual } from 'node:util';
import { checkMapInput, checkMapBudget } from './lib/workflow/route.mjs';
import { captureCompactMethods } from './lib/workflow/compact-methods.mjs';
import { emptyCompactReuse } from './lib/workflow/compact-reuse.mjs';
import { prepareCompactReuse } from './lib/workflow/compact-prefix.mjs';
import { assertMapLaunchPaths } from './lib/workflow/compact-native-evidence.mjs';
import { inspectDocumentSnapshots, materializeDocumentSnapshots } from '../src/authoring/sourceEvidence.mjs';
const contract = JSON.parse(
  await readFile(new URL('../skills/locus-map-research/references/stages.json', import.meta.url), 'utf8'),
);
function requireCurrentLaunch(request) {
  if (request?.inputValue?.schemaVersion !== 5)
    throw Object.assign(
      new Error('A new run requires v5 input; v3/v4 are kept only for checking previous journals.'),
      { code: 'CURRENT_LAUNCH_REQUIRED' },
    );
}
export async function prepareMapRun(request, { checkPaths = true } = {}) {
  requireCurrentLaunch(request);
  if (
    !request ||
    Object.keys(request).some(
      (key) =>
        !['inputValue', 'budget', 'methodFiles', 'reuse'].includes(key),
    ) ||
    !request.inputValue ||
    !request.budget
  )
    throw new Error(
      'Pass the closed launch request with inputValue/budget and explicit v5 methodFiles/reuse selection.',
    );
  if (['methods', 'instructions', 'reuse'].some((key) => Object.hasOwn(request.inputValue, key)))
    throw new Error(
      'PREPARED_INPUT: Pre-filled methods or imports are not accepted; specify a separate preparation choice.',
    );
  const methodFiles = Object.hasOwn(request, 'methodFiles') ? request.methodFiles : [];
  if (!Array.isArray(methodFiles))
    throw Object.assign(new Error('Additional methods must be an explicit list.'), {
      code: 'METHOD_DECLARATION',
    });
  const budget = request.budget;
  const childLimits = { timeoutMs: budget.timeoutMs, maxToolCalls: budget.toolCalls, maxTurns: budget.turns };
  if (Object.hasOwn(request.inputValue, 'childLimits') && !isDeepStrictEqual(request.inputValue.childLimits, childLimits))
    throw new Error('BUDGET_MISMATCH: input child limits disagree with the launch budget.');
  let input = { ...request.inputValue, childLimits };
  if (input.models && typeof input.models === 'object' && !Array.isArray(input.models)
      && !Object.hasOwn(input.models, 'researchUnitAuthor'))
    input = { ...input, models: { ...input.models, researchUnitAuthor: 'openai-codex/gpt-6-luna:medium' } };
  const reuse = emptyCompactReuse();
  if (Object.hasOwn(request, 'reuse')) reuse.selection = structuredClone(request.reuse);
  input = { ...input, ...(await captureCompactMethods(input, methodFiles)), reuse };
  checkMapInput(input, contract);
  input = { ...input, reuse: await prepareCompactReuse(input) };
  checkMapInput(input, contract);
  checkMapBudget(input, budget);
  if (checkPaths) await assertMapLaunchPaths(input, { newArtifactRoot: true });
  return { inputValue: input, budget: { ...budget } };
}
async function main() {
  const { values } = parseArgs({
    options: {
      input: { type: 'string' },
      'snapshot-documents': { type: 'string' },
      help: { type: 'boolean' },
    },
  });
  if (values.help || !values.input) {
    console.log(
      'Usage: node scripts/prepare-locus-map-run.mjs --input launch.json [--snapshot-documents NEW-DIRECTORY]\nPrepares a new closed v5 run. v3/v4 inputs are rejected before any work with subject files. The explicit flag creates new document copies before research; without it the command writes no files and requires already prepared inputs. Pi is not launched.',
    );
    return values.help ? 0 : 2;
  }
  let request = JSON.parse(await readFile(resolve(values.input), 'utf8'));
  requireCurrentLaunch(request);
  if (values['snapshot-documents']) {
    const plan = await inspectDocumentSnapshots(request.inputValue.sources, values['snapshot-documents']);
    const candidate = { ...request, inputValue: { ...request.inputValue, sources: plan.sources } };
    await prepareMapRun(candidate, { checkPaths: false });
    await materializeDocumentSnapshots(plan);
    try {
      console.log(JSON.stringify(await prepareMapRun(candidate), null, 2));
      return 0;
    } catch (error) {
      if (plan.copies.length) await rm(plan.root, { recursive: true, force: true });
      throw error;
    }
  }
  console.log(JSON.stringify(await prepareMapRun(request), null, 2));
  return 0;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = await main();
  } catch (error) {
    console.error(`prepare-locus-map-run: ${error.code ? error.code + ': ' : ''}${error.message}`);
    process.exitCode = 2;
  }
}
