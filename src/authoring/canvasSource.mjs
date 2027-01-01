import { fileURLToPath } from 'node:url';
import { duplicateJsonKeys } from '@locus-forge/locus-draw/source';
import { execFileBounded } from './boundedProcess.mjs';
import { compileDiagramSource, parseDiagramSourceText, validateDiagramSource } from './diagramSource.js';
import { compileDrawSceneSource, isDrawSceneSource, validateDrawSceneSource } from './drawSceneSource.js';
import { compileSequenceSource, isSequenceSource, validateSequenceSource } from './sequenceSource.js';
import { parsePlantumlSource } from './plantumlSource.js';
import { locatePlantumlDiagnostics } from './plantumlSyntax.js';
import { MapAuthoringError } from './mapAuthoring.js';
import { BUNDLE_LIMITS } from '../bundle/safety.js';

const worker = fileURLToPath(new URL('./canvas-source-worker.mjs', import.meta.url));
const bounds = { timeoutMs: 20_000, maxBuffer: 16 * 1024 * 1024 };

// Use the same admitted bytes, module resolution and process limits as a map build.
// The script owns its files. Its stdout is not a diagram or a viewer response.
export async function runTopicGenerator(filePath, bytes, cwd) {
  const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  await execFileBounded(process.execPath, [worker, filePath], {
    ...bounds, cwd, input: JSON.stringify({ source, generator: true }),
  });
}

function parseJsonDiagramOrDrawScene(text, filePath, extractMaterials, { duplicateChecked = false } = {}) {
  if (!duplicateChecked && duplicateJsonKeys(text).length) {
    throw new MapAuthoringError([{ code: 'DUPLICATE_JSON_KEY', path: filePath, message: 'Diagram source JSON contains duplicate keys.' }]);
  }
  let parsed;
  try { parsed = JSON.parse(text); }
  catch { return { source: parseDiagramSourceText(text), materials: null, drawBindings: null }; }
  const extracted = extractMaterials ? extractMaterials(parsed) : { source: parsed, materials: null };
  if (isDrawSceneSource(extracted.source)) {
    return {
      source: validateDrawSceneSource(extracted.source),
      materials: extracted.materials,
      drawBindings: null,
    };
  }
  if (isSequenceSource(extracted.source)) {
    return {
      source: validateSequenceSource(extracted.source),
      materials: extracted.materials,
      drawBindings: null,
    };
  }
  return { source: validateDiagramSource(extracted.source), materials: extracted.materials, drawBindings: null };
}

/**
 * Execute a trusted local `.mjs` diagram source once inside the isolated worker
 * subprocess and return its raw diagram object plus any exported `materials`.
 */
export async function runMjsDiagramSource({ filePath, bytes, extractMaterials, project, transferOptions }) {
  if (bytes.byteLength > BUNDLE_LIMITS.bundleBytes) {
    throw new MapAuthoringError([{ code: 'SOURCE_SIZE_LIMIT', path: filePath, message: 'Diagram source exceeds the size limit.' }]);
  }
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  const { stdout } = await execFileBounded(process.execPath, [worker, filePath], {
    ...bounds, input: JSON.stringify({ source: text, ...(project !== undefined && { project }) }),
  }).catch(error => {
    throw new MapAuthoringError([{ code: 'SOURCE_EXECUTION_FAILED', path: filePath, message: error.stderr?.trim() || error.message }]);
  });
  if (!stdout.trim()) {
    throw new MapAuthoringError([{ code: 'INVALID_SOURCE', path: filePath, message: 'Diagram source module must export a diagram source or write schema-v1 JSON to stdout.' }]);
  }
  const result = JSON.parse(stdout);
  if (result?.mode === 'cli') {
    return parseJsonDiagramOrDrawScene(result.text, filePath, extractMaterials);
  }
  if (result?.mode === 'export') {
    let transfer;
    if (result.source && Object.hasOwn(result.source, 'plantuml')) {
      // Run a separate, bounded transfer only after the trusted worker exits.
      const { transferPlantuml } = await import('./plantumlTransfer.mjs');
      transfer = await transferPlantuml(result.source, { ...transferOptions, filePath });
    }
    const source = transfer?.source ?? result.source;
    const extracted = extractMaterials ? extractMaterials(source, result.materials) : { source, materials: null };
    if (isDrawSceneSource(extracted.source)) {
      const drawBindings = transfer?.drawBindings ?? result.drawBindings ?? null;
      return {
        source: validateDrawSceneSource(extracted.source, drawBindings),
        materials: extracted.materials,
        drawBindings,
        ...(transfer && { diagnostics: transfer.diagnostics, inputs: transfer.inputs }),
      };
    }
    if (isSequenceSource(extracted.source)) {
      return {
        source: validateSequenceSource(extracted.source),
        materials: extracted.materials,
        drawBindings: null,
      };
    }
    return { source: validateDiagramSource(extracted.source), materials: extracted.materials, drawBindings: null };
  }
  throw new MapAuthoringError([{ code: 'INVALID_SOURCE', path: filePath, message: 'Invalid canvas source worker result.' }]);
}

export async function compileCanvasSourceFile({ filePath, bytes, sourceFormat }) {
  let imported;
  try {
    if (bytes.byteLength > BUNDLE_LIMITS.bundleBytes) throw new Error('Canvas source exceeds the size limit.');
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    let source;
    let drawBindings = null;
    if (sourceFormat === 'mjs') {
      // Execute the admitted bytes once as trusted code in a Node subprocess with the builder's permissions.
      const { stdout } = await execFileBounded(process.execPath, [worker, filePath], {
        ...bounds, input: JSON.stringify({ source: text }),
      });
      if (!stdout.trim()) throw new Error('Canvas source module must export a diagram source or write schema-v1 JSON to stdout.');
      const result = JSON.parse(stdout);
      if (result?.mode === 'cli') {
        ({ source, drawBindings } = parseJsonDiagramOrDrawScene(result.text, filePath));
      } else if (result?.mode === 'export') {
        if (result.source && Object.hasOwn(result.source, 'plantuml')) {
          throw new Error('Build the PlantUML module as its own topic, then attach the saved .locus-map.json.');
        }
        drawBindings = result.drawBindings ?? null;
        source = isDrawSceneSource(result.source)
          ? validateDrawSceneSource(result.source, drawBindings)
          : isSequenceSource(result.source)
            ? validateSequenceSource(result.source)
            : validateDiagramSource(result.source);
      } else throw new Error('Invalid canvas source worker result.');
    } else if (sourceFormat === 'puml') {
      imported = parsePlantumlSource(text, { sourcePath: filePath });
      source = imported.source;
    } else if (sourceFormat === 'map-json') {
      if (duplicateJsonKeys(text).length) {
        throw new MapAuthoringError([{ code: 'DUPLICATE_JSON_KEY', path: filePath, message: 'Diagram source JSON contains duplicate keys.' }]);
      }
      let parsed;
      try { parsed = JSON.parse(text); } catch { parsed = null; }
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && Object.hasOwn(parsed, 'plantuml')) {
        throw new Error('Build the PlantUML companion as its own topic, then attach the saved .locus-map.json.');
      }
      ({ source, drawBindings } = parseJsonDiagramOrDrawScene(text, filePath, undefined, { duplicateChecked: true }));
    } else throw new Error('Unsupported canvas source format.');
    if (isDrawSceneSource(source)) {
      const { model, chain, scene, diagramType } = compileDrawSceneSource(source, drawBindings, { validated: true });
      return {
        sourceFormat, source, model, chain, scene, title: source.title || model.title,
        ...(diagramType !== undefined ? { diagramType } : {}),
      };
    }
    if (isSequenceSource(source)) {
      const { model, chain, scene, diagramType, requestedProfile } = compileSequenceSource(source, { validated: true });
      return {
        sourceFormat, source, model, chain, scene, title: source.title || model.title,
        ...(diagramType !== undefined ? { diagramType } : {}),
        ...(requestedProfile !== undefined ? { requestedProfile } : {}),
      };
    }
    const { model, chain, diagramType, requestedProfile } = compileDiagramSource(source);
    return {
      sourceFormat, source, model, chain, title: source.title || model.title,
      ...(diagramType !== undefined ? { diagramType } : {}),
      ...(requestedProfile !== undefined ? { requestedProfile } : {}),
    };
  } catch (error) {
    if (imported && error.diagnostics) throw new MapAuthoringError(locatePlantumlDiagnostics(error.diagnostics, imported.locations, filePath));
    if (error instanceof MapAuthoringError) throw error;
    throw new MapAuthoringError([{ code: 'INVALID_DETAILS_FILE', path: filePath, message: error.stderr?.trim() || error.message }]);
  }
}
