export async function resolve(specifier, context, nextResolve) {
  if (specifier === './browserBuild.mjs' && /\/(buildDiagram|buildMap)\.mjs$/.test(context.parentURL ?? '')) {
    return { url: new URL('./route-refusal-browser.mjs', import.meta.url).href, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
