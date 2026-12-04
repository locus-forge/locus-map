#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const usage = 'Usage: node scripts/check-locus-map-workflow-pi.mjs [--pi-root PATH] [--workflow PATH]. Set --pi-root or LOCUS_MAP_PI_ROOT to a Locus Pi checkout with its dependencies (including tsx) installed. Relative arguments resolve from cwd.';

try {
  const options = {};
  const args = process.argv.slice(2);
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index];
    if (!['--pi-root', '--workflow'].includes(flag) || !args[index + 1] || args[index + 1].startsWith('--') || Object.hasOwn(options, flag))
      throw new Error(usage);
    options[flag] = args[index + 1];
  }
  const requestedRoot = options['--pi-root'] ?? process.env.LOCUS_MAP_PI_ROOT;
  if (!requestedRoot) throw new Error(usage);
  const piRoot = resolve(requestedRoot);
  const packagePath = resolve(piRoot, 'package.json');
  const piPackage = JSON.parse(await readFile(packagePath, 'utf8'));
  if (piPackage.name !== '@locus-forge/locus-pi') throw new Error('--pi-root must name a Locus Pi package root.');
  const require = createRequire(pathToFileURL(packagePath));
  const { tsImport } = await import(pathToFileURL(require.resolve('tsx/esm/api')).href);
  const checkerPath = resolve(piRoot, 'extensions/workflows/source/profiles/workflow-source-dataflow.ts');
  const { assertDataflowWorkflowSource } = await tsImport(pathToFileURL(checkerPath).href, import.meta.url);
  if (typeof assertDataflowWorkflowSource !== 'function') throw new Error('Locus Pi dataflow-v1 admission API is unavailable.');
  const workflowPath = options['--workflow']
    ? resolve(options['--workflow'])
    : fileURLToPath(new URL('../.locus-pi/workflows/locus-map-compact/locus-map-compact.workflow.mjs', import.meta.url));
  // Import the installed static checker only; workflow bytes are never imported or executed.
  const source = await readFile(workflowPath, 'utf8');
  if (assertDataflowWorkflowSource(source) !== true) throw new Error('Workflow must declare literal meta.profile dataflow-v1.');
  console.log(`Pi dataflow-v1 admission passed: ${workflowPath} (Locus Pi ${piPackage.version}; ${piRoot}). Static source only; workflow not imported or run.`);
} catch (error) {
  console.error(`check:workflow:pi: ${error.message}`);
  process.exitCode = 2;
}
