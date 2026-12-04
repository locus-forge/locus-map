// Run only by the local build command for a trusted project module.
import { pathToFileURL } from 'node:url';
import { registerHooks } from 'node:module';
import { sourcePrimitives } from '../../src/authoring/sourceView.js';
const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const { facts, source } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
const url = pathToFileURL(process.argv[2]).href;
// Execute the admitted bytes with the real module URL for relative ESM imports.
registerHooks({
  resolve(specifier, context, next) {
    return specifier === url ? { url, shortCircuit: true } : next(specifier, context);
  },
  load(target, context, next) {
    return target === url ? { format: 'module', source, shortCircuit: true } : next(target, context);
  },
});
const { default: author } = await import(url);
if (typeof author !== 'function') throw new Error('The project .mjs must export a default author function.');
process.stdout.write(JSON.stringify(await author(facts, sourcePrimitives)));
