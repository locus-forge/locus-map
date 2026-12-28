// Exercise the real Map entry points with a broken or incomplete legacy provider.
import { registerHooks } from 'node:module';
import * as source from '@locus-forge/locus-draw-legacy/source';

const entry = import.meta.resolve('@locus-forge/locus-draw-legacy/source');
const names = Object.keys(source).filter(name => name !== 'printPlantumlSource');
const body = new URL(import.meta.url).searchParams.has('broken')
  ? 'throw new SyntaxError("Damaged converter");'
  : `export { ${names.join(', ')} } from ${JSON.stringify(entry)};`;
const url = 'data:text/javascript,' + encodeURIComponent(body);
registerHooks({
  resolve(specifier, context, nextResolve) {
    // Keep require.resolve on the real package path for the installed-tree check.
    if (specifier === '@locus-forge/locus-draw-legacy/source' && Array.from(context.conditions).includes('import')) {
      return { url, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});
