#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { readResearchBody } from '../../scripts/lib/workflow/source-bodies.mjs';
import { researchFrameSchema, visualContractSchema } from './schemas.mjs';

const contractPath = new URL('../../skills/locus-map-research/references/stages.json', import.meta.url);
const closed = (properties, optional = {}) => ({
  type: 'object',
  additionalProperties: false,
  required: Object.keys(properties),
  properties: { ...properties, ...optional },
});
function admissionSchemas(contract) {
  const frame = researchFrameSchema(contract).properties;
  const text = frame.verbatim;
  const optional = { visualContract: visualContractSchema(contract) };
  return { frame: closed(frame, optional), result: closed({
    schemaVersion: { type: 'integer', enum: [2] }, contractVersion: { type: 'integer', enum: [2] }, stageId: { type: 'string', enum: ['R0'] }, attempt: { type: 'integer', enum: [1] },
    inputs: closed({ stageId: { type: 'string', enum: ['R0'] }, revision: { type: 'integer', enum: [1] } }), status: { type: 'string', enum: ['accepted'] },
    payload: closed({ request: closed({ ...frame, decision: text, sourceAccess: { type: 'array', maxItems: contract.limits.maxArrayItems, items: text } }, optional),
      readerTasks: { type: 'array', minItems: contract.limits.minReaderTasks, maxItems: contract.limits.maxReaderTasks, items: closed({ id: text, kind: { type: 'string', enum: ['trace', 'distinction'] }, question: text }) } }),
    gaps: { type: 'array', maxItems: 0, items: { type: 'object' } },
  }) };
}

/** R0 compatibility probe. Does not replace the production workflow or proof of a native run. */
export async function renderPiAdmissionWorkflow() {
  const contract = JSON.parse(await readFile(contractPath, 'utf8'));
  const schemas = admissionSchemas(contract);
  return '// R0 v2 probe generated from the current contract.\n'
    + `export const meta = ${JSON.stringify({ name: 'locus-map-research-admission', profile: 'dataflow-v1', inputSchema: schemas.frame }, null, 2)};\n`
    + `const RESEARCH_CONTRACT = ${JSON.stringify(contract, null, 2)};\nconst R0_RESULT_SCHEMA = ${JSON.stringify(schemas.result, null, 2)};\n`
    + await readResearchBody()
    + `\nexport default async function run({ agent }, input) {
  const result = await agent('Preserve the coordinator request and surfaces unchanged: ' + JSON.stringify(input), { label: 'research-r0', schema: R0_RESULT_SCHEMA });
  const admitted = admitPiR0(RESEARCH_CONTRACT, result, 1, input.verbatim);
  if (!admitted.accepted) throw new Error(JSON.stringify(admitted.diagnostics));
  if (!['verbatim', 'audience', 'language', 'scopeIn', 'scopeOut', 'delivery', 'sourceScope', 'visualContract'].every(field => sameValues(admitted.packet.request[field], input[field]))) throw new Error('R0_FRAME_MISMATCH');
  return JSON.stringify(admitted.packet);
}
`;
}
async function main() {
  const { values } = parseArgs({ options: { out: { type: 'string' }, help: { type: 'boolean' } } });
  if (values.help || !values.out) { console.log('Usage: node src/research/generate-pi-admission.mjs --out PATH.workflow.mjs'); return values.help ? 0 : 2; }
  await writeFile(resolve(values.out), await renderPiAdmissionWorkflow(), { flag: 'wx' });
  console.log(resolve(values.out)); return 0;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exitCode = await main(); }
  catch (error) { console.error(`generate-pi-admission: ${error.message}`); process.exitCode = 2; }
}
