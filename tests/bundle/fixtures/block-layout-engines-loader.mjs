const excalidrawStub = `
  export const serializeAsJSON = (elements, appState, files, source) => JSON.stringify({
    type: 'excalidraw', version: 2, source, elements, appState, files,
  });
`;

export async function resolve(specifier, context, nextResolve) {
  if (specifier === '@hpcc-js/wasm-graphviz'
    || specifier === 'libavoid-js'
    || specifier.startsWith('@locus-forge/locus-draw/graph-layout/engines')
    || (specifier.includes('/graph-layout/engines') && context.parentURL?.includes('/locus-draw/'))
    || (specifier.startsWith('./engines') && context.parentURL?.includes('/locus-draw/'))
    || (specifier === './avoid.js' && context.parentURL?.endsWith('/src/adapter/autoLayout/engines.js'))) {
    const error = new Error(`Blocked layout engine import: ${specifier}`);
    error.code = 'ENGINE_IMPORT_BLOCKED';
    throw error;
  }
  if (specifier === '@excalidraw/excalidraw') {
    return { url: `data:text/javascript,${encodeURIComponent(excalidrawStub)}`, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
