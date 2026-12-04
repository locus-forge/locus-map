let loadPromise;

export { LayoutEngineError } from '@locus-forge/locus-draw/scene';

/** Load the two pinned WASM engines only for fresh scene generation. */
export async function initLayoutEngines() {
  if (!loadPromise) loadPromise = import('@locus-forge/locus-draw/graph-layout/engines')
    .then(({ createLayoutRuntime }) => createLayoutRuntime(typeof window === 'undefined' ? {} : {
      avoidWasmUrl: new URL(`${import.meta.env?.BASE_URL ?? '/'}layout-runtime/libavoid.wasm`, window.location.href).href,
    })).catch(error => {
    loadPromise = undefined;
    throw error;
  });
  return loadPromise;
}
