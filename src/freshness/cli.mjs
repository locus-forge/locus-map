import { readFile } from 'node:fs/promises';
import { checkFreshness } from './index.js';

try {
  const args = process.argv.slice(2);
  if (args.length !== 2 || args.some((arg) => arg.startsWith('-'))) {
    throw Object.assign(new Error(), { code: 'USAGE' });
  }
  const model = await readFile(args[0], 'utf8');
  let options;
  try { options = JSON.parse(await readFile(args[1], 'utf8')); }
  catch { throw Object.assign(new Error(), { code: 'OPTIONS_READ_FAILED' }); }
  const report = await checkFreshness(model, options);
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  process.exitCode = report.evidence.some((item) => item.status !== 'unchanged') ? 1 : 0;
} catch (error) {
  const known = ['USAGE', 'OPTIONS_READ_FAILED', 'INVALID_FRESHNESS_OPTIONS', 'MODEL_VALIDATION_FAILED'];
  const code = known.includes(error.code) ? error.code : 'INPUT_READ_FAILED';
  process.stdout.write(`${JSON.stringify({ error: { code, message: 'Freshness check could not start. Usage: node src/freshness/cli.mjs MODEL.json OPTIONS.json', ...(error.diagnostics ? { diagnostics: error.diagnostics } : {}) } }, null, 2)}\n`);
  process.exitCode = 2;
}
