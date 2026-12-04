#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { admitResearchStage, createResearchPacket, restartResearchAt, validateAcceptedResearchPacket } from './contract.js';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const defaultContractPath = resolve(projectRoot, 'skills/locus-map-research/references/stages.json');

async function readJson(path, label) {
  try { return JSON.parse(await readFile(resolve(path), 'utf8')); }
  catch (error) { throw Object.assign(new Error(`${label} could not be read as JSON: ${error.message}`), { code: 'INVALID_INPUT' }); }
}

async function main() {
  const { values } = parseArgs({
    options: {
      contract: { type: 'string', default: defaultContractPath },
      init: { type: 'string' },
      packet: { type: 'string' },
      result: { type: 'string' },
      out: { type: 'string' },
      validate: { type: 'string' },
      restart: { type: 'string' },
      help: { type: 'boolean' },
      'source-read': { type: 'string' },
      'workflow-context': { type: 'string' },
    },
  });
  if (values['source-read'] || values['workflow-context']) {
    if (!values['source-read'] || !values['workflow-context'] || values.contract !== defaultContractPath || ['init','packet','result','out','validate','restart','help'].some(key => values[key] !== undefined)) throw new Error('Source reading requires only --workflow-context and --source-read.');
    const { sourceReadFromCurrentCall } = await import('../../scripts/lib/workflow/compact-prefix.mjs');
    process.stdout.write(JSON.stringify(await sourceReadFromCurrentCall(JSON.parse(values['workflow-context']), JSON.parse(values['source-read']))));
    return 0;
  }
  if (values.help) {
    console.log('Usage: node src/research/cli.mjs --init PACKET.json\n'
      + '   or: node src/research/cli.mjs --packet PACKET.json --result STAGE-RESULT.json --out NEXT-PACKET.json\n'
      + '   or: node src/research/cli.mjs --validate PACKET.json\n'
      + '   or: node src/research/cli.mjs --packet PACKET.json --restart R4 --out REVISED-PACKET.json');
    return 0;
  }
  const contract = await readJson(values.contract, 'Research contract');
  if (values.validate) {
    if (values.init || values.packet || values.result || values.out || values.restart) throw new Error('--validate cannot be combined with changing the packet.');
    const packet = await readJson(values.validate, 'Research packet');
    const result = { mode: 'authoring-v2', finalAcceptance: 'unverified', ...validateAcceptedResearchPacket(contract, packet) };
    console.log(JSON.stringify(result, null, 2));
    return result.valid ? 0 : 1;
  }
  if (values.init) {
    if (values.packet || values.result || values.out || values.restart) throw Object.assign(new Error('--init cannot be combined with stage admission options.'), { code: 'INVALID_INVOCATION' });
    await writeFile(resolve(values.init), `${JSON.stringify(createResearchPacket(contract), null, 2)}\n`, { flag: 'wx' });
    console.log(`Initialized ${resolve(values.init)}`);
    return 0;
  }
  if (values.restart) {
    if (!values.packet || !values.out || values.result) throw new Error('--restart requires --packet and --out without --result.');
    const packet = await readJson(values.packet, 'Research packet');
    if (packet.schemaVersion !== 2 || packet.contractVersion !== 2) throw new Error('Restart requires a schemaVersion 2 research packet.');
    await writeFile(resolve(values.out), `${JSON.stringify(restartResearchAt(contract, packet, values.restart), null, 2)}\n`, { flag: 'wx' });
    console.log(`Created a new revision for ${values.restart}: ${resolve(values.out)}`);
    return 0;
  }
  if (!values.packet || !values.result || !values.out) throw Object.assign(new Error('--packet, --result, and --out are required together.'), { code: 'INVALID_INVOCATION' });
  const packet = await readJson(values.packet, 'Research packet');
  if (packet.schemaVersion !== 2 || packet.contractVersion !== 2) throw new Error('Stage admission requires a schemaVersion 2 research packet.');
  const admitted = admitResearchStage(contract, packet, await readJson(values.result, 'Stage result'));
  await writeFile(resolve(values.out), `${JSON.stringify(admitted.packet, null, 2)}\n`, { flag: 'wx' });
  if (!admitted.accepted) {
    for (const item of admitted.diagnostics) console.error(`${item.code} ${item.path} owner=${item.owner}: ${item.message}`);
    return 1;
  }
  console.log(`Admitted ${admitted.packet.completedStages.at(-1)} -> ${resolve(values.out)}`);
  return 0;
}

try { process.exitCode = await main(); }
catch (error) {
  console.error(`research-admission: ${error.code ?? 'ERROR'}: ${error.message}`);
  process.exitCode = 2;
}
