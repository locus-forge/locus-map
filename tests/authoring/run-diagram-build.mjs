#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { buildDiagram } from '../../src/authoring/buildDiagram.mjs';

const { values } = parseArgs({ options: {
  source: { type: 'string' },
  'out-dir': { type: 'string' },
  chromium: { type: 'string' },
  'timeout-ms': { type: 'string' },
} });
if (!values.source || !values['out-dir']) throw new Error('--source and --out-dir are required.');
const timeoutMs = values['timeout-ms'] === undefined ? 90_000 : Number(values['timeout-ms']);
if (!Number.isInteger(timeoutMs) || timeoutMs < 1_000 || timeoutMs > 300_000) throw new Error('--timeout-ms must be an integer from 1000 to 300000.');

try {
  const result = await buildDiagram({
    sourcePath: values.source,
    outputDir: values['out-dir'],
    chromiumPath: values.chromium, chromiumSource: 'flag',
    timeoutMs,
  });
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
} catch (error) {
  process.stderr.write(`test-diagram-build: ${error.code ?? 'BUILD_FAILED'}: ${error.message}\n`);
  for (const item of error.diagnostics ?? []) process.stderr.write(`  ${item.code} ${item.path}: ${item.message}\n`);
  process.exitCode = 2;
}
