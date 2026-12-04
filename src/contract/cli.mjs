#!/usr/bin/env node
import { readFile, stat } from 'node:fs/promises';
import { assertModelByteLength, decodeModelBytes, ModelValidationError, parseAndValidate } from './index.js';

const args = process.argv.slice(2);
let result;
if (args.length !== 1) {
  result = { valid: false, diagnostics: [{ code: 'CLI_USAGE', path: '', message: 'Usage: node src/contract/cli.mjs <model.json>' }] };
} else {
  try {
    const info = await stat(args[0]);
    assertModelByteLength(info.isFile() ? info.size : undefined);
    parseAndValidate(decodeModelBytes(await readFile(args[0])));
    result = { valid: true, diagnostics: [] };
  } catch (error) {
    result = { valid: false, diagnostics: error instanceof ModelValidationError ? error.diagnostics : [{ code: 'FILE_READ_FAILED', path: '', message: 'Could not read the model file.' }] };
  }
}
console.log(JSON.stringify(result, null, 2));
process.exitCode = result.valid ? 0 : 1;
