export async function resolve(specifier, context, nextResolve) {
  if (specifier === './browserBuild.mjs' && /\/buildDiagram\.mjs$/.test(context.parentURL ?? ''))
    return { url: new URL('./default-routing-browser.mjs', import.meta.url).href, shortCircuit: true };
  return nextResolve(specifier, context);
}
