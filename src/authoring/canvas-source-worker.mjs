// Build-time .mjs sources run as trusted code in a Node subprocess with the builder's permissions.
import { writeSync } from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { PlacedBlock } from '@locus-forge/locus-draw';
import { BUNDLE_LIMITS } from '../bundle/safety.js';
import { deepFreeze } from '../contract/safety.js';
import { isDrawSceneSource, prepareDrawSceneExport } from './drawSceneSource.js';
import { sourcePrimitives } from './sourceView.js';

const workerRequire = createRequire(import.meta.url);
// Pre-resolve the main Draw entry before registerHooks so Node 24's CJS hook
// pipeline never recurses back into our resolve hook via require.resolve().
const mapC4SceneUrl = pathToFileURL(fileURLToPath(new URL('./c4ScenePrimitives.js', import.meta.url))).href;
const mapMindMapUrl = pathToFileURL(fileURLToPath(new URL('./mindMapPrimitive.js', import.meta.url))).href;
const resolvedDrawUrls = new Map([
  ['@locus-forge/locus-draw', pathToFileURL(workerRequire.resolve('@locus-forge/locus-draw')).href],
]);
let resolvingDraw = false;

// Track PlacedBlock.withSemanticId(...) calls via the public PlacedBlock prototype
// so Draw Scene sources can bind clickable blocks without touching private Draw internals.
const trackedBlockMeta = new WeakMap();
const trackedBlocksByElement = new WeakMap();
const originalWithSemanticId = PlacedBlock.prototype.withSemanticId;
PlacedBlock.prototype.withSemanticId = function withSemanticIdTracked(meta) {
  trackedBlockMeta.set(this, meta && typeof meta === 'object' ? { ...meta } : meta);
  if (Array.isArray(this.elements)) {
    for (const element of this.elements) {
      if (!element || typeof element !== 'object') continue;
      let blocks = trackedBlocksByElement.get(element);
      if (!blocks) {
        blocks = new Set();
        trackedBlocksByElement.set(element, blocks);
      }
      blocks.add(this);
    }
  }
  return originalWithSemanticId.call(this, meta);
};

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
const { source, project, generator } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
const filePath = process.argv[2];
const url = pathToFileURL(filePath).href;
process.argv = [process.execPath, filePath];
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === url) return { url, shortCircuit: true };
    if (specifier === '@locus-forge/locus-map/c4-scene') return { url: mapC4SceneUrl, shortCircuit: true };
    if (specifier === '@locus-forge/locus-map/mind-map') return { url: mapMindMapUrl, shortCircuit: true };
    if (!resolvingDraw && (specifier === '@locus-forge/locus-draw' || specifier.startsWith('@locus-forge/locus-draw/'))) {
      let resolved = resolvedDrawUrls.get(specifier);
      if (!resolved) {
        resolvingDraw = true;
        try {
          resolved = pathToFileURL(workerRequire.resolve(specifier)).href;
          resolvedDrawUrls.set(specifier, resolved);
        } finally {
          resolvingDraw = false;
        }
      }
      return { url: resolved, shortCircuit: true };
    }
    return next(specifier, context);
  },
  load(target, context, next) {
    return target === url ? { format: 'module', source, shortCircuit: true } : next(target, context);
  },
});
const pauseBuffer = new Int32Array(new SharedArrayBuffer(4));
const output = [];
let stdoutBytes = 0;
let overflowed = false;
let emitted = false;
let hasExport = false;
let exportResult;
const limitError = () => {
  overflowed = true;
  return new Error('Canvas source stdout exceeds the size limit.');
};
function writeAllSync(fd, data) {
  let offset = 0;
  while (offset < data.length) {
    try { offset += writeSync(fd, data, offset, data.length - offset); }
    catch (error) {
      if (error.code === 'EAGAIN') { Atomics.wait(pauseBuffer, 0, 0, 1); continue; }
      throw error;
    }
  }
}
const emitSync = payload => writeAllSync(1, Buffer.from(JSON.stringify(payload), 'utf8'));
const writeStderrSync = text => writeAllSync(2, Buffer.from(text, 'utf8'));
process.stdout.write = (chunk, encoding, cb) => {
  const callback = typeof encoding === 'function' ? encoding : cb;
  const charset = typeof encoding === 'string' ? encoding : undefined;
  const bytes = typeof chunk === 'string' ? Buffer.from(chunk, charset) : Buffer.from(chunk);
  stdoutBytes += bytes.byteLength;
  if (stdoutBytes > BUNDLE_LIMITS.bundleBytes) throw limitError();
  if (bytes.byteLength && !generator) output.push(bytes);
  callback?.();
  return true;
};
function finalize(code) {
  const effectiveCode = process.exitCode !== undefined ? Number(process.exitCode) : code;
  if (emitted || code !== 0 || effectiveCode !== 0) return;
  if (overflowed) {
    writeStderrSync('Canvas source stdout exceeds the size limit.\n');
    process.exitCode = 1;
    return;
  }
  if (generator) return;
  try {
    if (hasExport) {
      emitted = true;
      emitSync(exportResult);
      return;
    }
    const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(output));
    if (!text.trim()) {
      writeStderrSync('Canvas source module must export a diagram source or write schema-v1 JSON to stdout.\n');
      process.exitCode = 1;
      return;
    }
    emitted = true;
    emitSync({ mode: 'cli', text });
  } catch (error) {
    writeStderrSync(`${error?.message || error}\n`);
    process.exitCode = 1;
  }
}
const rawEmit = process.emit.bind(process);
process.emit = (event, ...args) => {
  const result = rawEmit(event, ...args);
  if (event === 'exit') finalize(args[0]);
  return result;
};

const mod = await import(url);
const plain = value => value && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const author = typeof mod.default === 'function' || plain(mod.default) ? mod.default : mod.diagram ?? mod.source;
if (!generator && author !== undefined) {
  const authorContext = project !== undefined
    ? Object.freeze({ ...sourcePrimitives, project: deepFreeze(project) })
    : sourcePrimitives;
  const evaluated = typeof author === 'function' ? await author(authorContext) : author;
  const exportedMaterials = mod.materials !== undefined
    ? (typeof mod.materials === 'function' ? await mod.materials(authorContext) : mod.materials)
    : undefined;
  const prepared = isDrawSceneSource(evaluated)
    ? prepareDrawSceneExport(evaluated, {
      blockMetaOf: block => trackedBlockMeta.get(block),
      blocksForElement: element => trackedBlocksByElement.get(element),
    })
    : { source: evaluated, drawBindings: null };
  exportResult = {
    mode: 'export',
    source: prepared.source,
    ...(prepared.drawBindings !== null && { drawBindings: prepared.drawBindings }),
    ...(exportedMaterials !== undefined && { materials: exportedMaterials }),
  };
  hasExport = true;
}
if (stdoutBytes > BUNDLE_LIMITS.bundleBytes) throw limitError();
