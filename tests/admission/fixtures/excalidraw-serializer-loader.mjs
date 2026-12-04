const excalidrawStub = `
  export const serializeAsJSON = (elements, appState, files, source) => JSON.stringify({
    type: 'excalidraw', version: 2, source, elements, appState, files,
  });
`;

export async function resolve(specifier, context, nextResolve) {
  if (specifier === '@excalidraw/excalidraw') {
    return { url: `data:text/javascript,${encodeURIComponent(excalidrawStub)}`, shortCircuit: true };
  }
  return nextResolve(specifier, context);
}
