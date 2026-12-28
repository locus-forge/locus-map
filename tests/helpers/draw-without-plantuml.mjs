// Exercise the real Map entry points with the installed Draw minus its legacy exports.
import { registerHooks } from 'node:module';
import * as source from '@locus-forge/locus-draw/source';

const entry = import.meta.resolve('@locus-forge/locus-draw/source');
const names = Object.keys(source).filter(name => !name.includes('Plantuml'));
const url = 'data:text/javascript,' + encodeURIComponent(`export { ${names.join(', ')} } from ${JSON.stringify(entry)};`);
registerHooks({
  resolve(specifier, context, nextResolve) {
    // Keep require.resolve on the real package path for the installed-tree check.
    if (specifier === '@locus-forge/locus-draw/source' && Array.from(context.conditions).includes('import')) {
      return { url, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});
