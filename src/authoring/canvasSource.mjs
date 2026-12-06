import { fileURLToPath } from 'node:url';
import { execFileBounded } from './boundedProcess.mjs';
import { compileDiagramSource, parseDiagramSourceText, validateDiagramSource } from './diagramSource.js';
import { parsePlantumlSource } from './plantumlSource.js';
import { locatePlantumlDiagnostics } from './plantumlSyntax.js';
import { MapAuthoringError } from './mapAuthoring.js';
import { BUNDLE_LIMITS } from '../bundle/safety.js';

const worker = fileURLToPath(new URL('./canvas-source-worker.mjs', import.meta.url));
const bounds = { timeoutMs: 20_000, maxBuffer: 16 * 1024 * 1024 };

export async function compileCanvasSourceFile({ filePath, bytes, sourceFormat }) {
  let imported;
  try {
    if (bytes.byteLength > BUNDLE_LIMITS.bundleBytes) throw new Error('Canvas source exceeds the size limit.');
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    let source;
    if (sourceFormat === 'mjs') {
      // Execute the admitted bytes once as trusted code in a Node subprocess with the builder's permissions.
      const { stdout } = await execFileBounded(process.execPath, [worker, filePath], {
        ...bounds, input: JSON.stringify({ source: text }),
      });
      if (!stdout.trim()) throw new Error('Canvas source module must export a diagram source or write schema-v1 JSON to stdout.');
      const result = JSON.parse(stdout);
      if (result?.mode === 'cli') source = parseDiagramSourceText(result.text);
      else if (result?.mode === 'export') source = validateDiagramSource(result.source);
      else throw new Error('Invalid canvas source worker result.');
    } else if (sourceFormat === 'puml') {
      imported = parsePlantumlSource(text, { sourcePath: filePath });
      source = imported.source;
    } else if (sourceFormat === 'map-json') {
      source = parseDiagramSourceText(text);
    } else throw new Error('Unsupported canvas source format.');
    const { model, chain } = compileDiagramSource(source);
    return { sourceFormat, source, model, chain, title: source.title || model.title };
  } catch (error) {
    if (imported && error.diagnostics) throw new MapAuthoringError(locatePlantumlDiagnostics(error.diagnostics, imported.locations, filePath));
    if (error instanceof MapAuthoringError) throw error;
    throw new MapAuthoringError([{ code: 'INVALID_DETAILS_FILE', path: filePath, message: error.stderr?.trim() || error.message }]);
  }
}
