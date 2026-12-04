globalThis.fetch = () => { throw new Error('Family authoring fetched a resource'); };
for (const method of ['compile', 'compileStreaming', 'instantiate', 'instantiateStreaming']) {
  WebAssembly[method] = () => { throw new Error(`Family authoring used WebAssembly.${method}`); };
}
