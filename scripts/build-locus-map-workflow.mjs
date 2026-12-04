#!/usr/bin/env node
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { generatedCompactSource } from './lib/workflow/compact-source.mjs';
import { fileURLToPath } from 'node:url';
import { readResearchBody, renderResearchModule, readRouteBody, renderRouteModule } from './lib/workflow/source-bodies.mjs';
const root = new URL('../', import.meta.url);
const contract = JSON.parse(await readFile(new URL('skills/locus-map-research/references/stages.json', root), 'utf8'));
export async function generatedMapSources() {
  const research = await readResearchBody(), route = await readRouteBody();
  return new Map([
    ['.locus-pi/workflows/locus-map-compact/locus-map-compact.workflow.mjs', await generatedCompactSource(contract)],
    ['src/research/contract.js', renderResearchModule(research)],
    ['scripts/lib/workflow/route.mjs', renderRouteModule(route)],
  ]);
}
export async function buildMapWorkflow({ check = false } = {}) {
  for (const [name, value] of await generatedMapSources()) {
    const path = new URL(name, root);
    if (check) { if (await readFile(path, 'utf8') !== value) throw new Error(`Generated output drift: ${name}. Run node scripts/build-locus-map-workflow.mjs.`); }
    else { await mkdir(dirname(fileURLToPath(path)), { recursive: true }); await writeFile(path, value); }
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.slice(2).some(value => value !== '--check')) throw new Error('Usage: node scripts/build-locus-map-workflow.mjs [--check]');
    await buildMapWorkflow({ check: process.argv.includes('--check') }); console.log('Locus Map generated sources are current.');
  } catch (error) { console.error(error.message); process.exitCode = 2; }
}
