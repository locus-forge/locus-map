import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MapAuthoringError } from './mapAuthoring.js';
import { validateBundleProvenanceAgainstChain } from '../contract/provenance.js';
import { execFileBounded } from './boundedProcess.mjs';
import { resolveBrowserExecutable, describeBrowser } from './browserExecutable.mjs';

export function decodeBrowserResult(html) {
  const encoded = html.match(/<pre id="result">([A-Za-z0-9+/=]+)<\/pre>/u)?.[1];
  if (!encoded) return null;
  try { return JSON.parse(Buffer.from(encoded, 'base64').toString('utf8')); }
  catch { return null; }
}


const worker = fileURLToPath(new URL('./browser-build-worker.mjs', import.meta.url));
const failure = (code, message) => new MapAuthoringError([{ code, path: '/browser', message }]);
// Only direct child-process outcomes belong here. Do not include argv, input or stdout.
export function describeProcessFailure(outcome, role, operation, tokens = []) {
  let stderr = typeof outcome.stderr === 'string' ? outcome.stderr : '';
  for (const token of tokens) if (token) stderr = stderr.split(token).join('[redacted]');
  stderr = stderr.replace(/(?:https?|wss?):\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::[0-9]+)?[^\s"'<>]*/giu, '[loopback URL redacted]');
  let excerpt = '', bytes = 0;
  for (const character of stderr) {
    const size = Buffer.byteLength(character, 'utf8');
    if (bytes + size > 8192) break;
    excerpt += character; bytes += size;
  }
  const truncated = bytes < Buffer.byteLength(stderr, 'utf8');
  return `Process role=${role} operation=${operation} code=${outcome.code ?? 'null'} signal=${outcome.signal ?? 'null'} timeout=${outcome.timedOut === true} cancelled=${outcome.code === 'ABORT_ERR'}; stderr excerpt (${bytes} UTF-8 bytes, ${truncated ? 'truncated' : 'complete'}${bytes === 0 ? ', empty' : ''}): ${excerpt}`;
}

const CLEANUP_TIMEOUT_MS = 3000;
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const closed = (value, required, optional = []) => record(value) && required.every(key => Object.hasOwn(value, key)) && Object.keys(value).every(key => required.includes(key) || optional.includes(key));
const text = value => typeof value === 'string' && value.trim().length > 0;
const positive = value => Number.isSafeInteger(value) && value > 0;
const boolean = value => value === true || value === false;
const viewportShape = value => closed(value, ['width', 'height']) && positive(value.width) && positive(value.height);
const diagnosticsShape = value => Array.isArray(value) && value.every(row => closed(row, ['code', 'path', 'message']) && Object.values(row).every(text));
const tokenShape = value => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(value);
const finite = value => typeof value === 'number' && Number.isFinite(value);
const textMetricShape = value => closed(value, ['count', 'minSceneUnits', 'minRenderedPx']) && Number.isSafeInteger(value.count)
  && value.count > 0 && finite(value.minSceneUnits) && value.minSceneUnits > 0 && finite(value.minRenderedPx) && value.minRenderedPx > 0;
const overflowShape = value => closed(value, ['id', 'role', 'measuredWidth', 'measuredHeight', 'allocatedWidth', 'allocatedHeight'])
  && text(value.id) && text(value.role) && ['measuredWidth', 'measuredHeight', 'allocatedWidth', 'allocatedHeight'].every(key => finite(value[key]) && value[key] >= 0);
const diagramMeasurementShape = value => closed(value, ['viewport', 'deviceScaleFactor', 'fitZoom', 'png', 'fontsAvailable', 'text', 'overflows'])
  && viewportShape(value.viewport) && finite(value.deviceScaleFactor) && value.deviceScaleFactor > 0
  && finite(value.fitZoom) && value.fitZoom > 0 && viewportShape(value.png)
  && boolean(value.fontsAvailable) && record(value.text) && Object.values(value.text).every(textMetricShape)
  && Array.isArray(value.overflows) && value.overflows.every(overflowShape);

/** Private single-owner protocol: the same checks are used on both sides of the process. */
export function admitBrowserWorkerInput(value, operation) {
  const valid = operation === '--cleanup'
    ? closed(value, ['ownerToken']) && tokenShape(value.ownerToken)
    : operation === '--run' && ['build', 'restore'].includes(value?.mode)
      && closed(value, ['mode', 'projectRoot', 'chromiumPath', 'viewport', 'timeoutMs', 'ownerToken', value.mode === 'build' ? 'model' : 'bundle'], value.mode === 'build' ? ['chain', 'scenes', 'provenance', 'staticDelivery', 'frameToViewport', 'readingPng', 'style', 'handwrittenCardFill'] : [])
      && text(value.projectRoot) && text(value.chromiumPath) && viewportShape(value.viewport)
      && positive(value.timeoutMs) && tokenShape(value.ownerToken)
      && (value.mode === 'build' ? record(value.model) && (!Object.hasOwn(value, 'chain') || record(value.chain))
        && (!Object.hasOwn(value, 'scenes') || (record(value.scenes) && Object.values(value.scenes).every(record)))
        && (!Object.hasOwn(value, 'provenance') || (record(value.provenance) && record(value.chain)))
        && (!Object.hasOwn(value, 'staticDelivery') || boolean(value.staticDelivery))
        && (!Object.hasOwn(value, 'style') || ['default', 'handwritten'].includes(value.style))
        && (!Object.hasOwn(value, 'handwrittenCardFill') || (value.style === 'handwritten' && ['solid', 'hachure'].includes(value.handwrittenCardFill)))
        && (!Object.hasOwn(value, 'frameToViewport') || boolean(value.frameToViewport))
        && (!Object.hasOwn(value, 'readingPng') || (boolean(value.readingPng) && (!value.readingPng || value.frameToViewport === true)))
        && !(value.staticDelivery === true && value.frameToViewport === true)
        && !(value.staticDelivery === true && Object.hasOwn(value, 'scenes')) : text(value.bundle));
  if (!valid) throw failure('BROWSER_PROTOCOL', 'Unknown or incomplete browser process input shape.');
  if (Object.hasOwn(value, 'provenance')) {
    try { validateBundleProvenanceAgainstChain(value.provenance, value.chain); }
    catch { throw failure('BROWSER_PROTOCOL', 'Invalid build versions or mismatched view information.'); }
  }
  return value;
}

export function admitBrowserResult(value) {
  const common = value?.ok === true && viewportShape(value.viewport) && record(value.scenes) && Object.values(value.scenes).every(record)
    && Array.isArray(value.checks);
  const success = common && (value.mode === 'build'
    ? closed(value, ['ok', 'mode', 'viewport', 'staticDelivery', 'scenes', 'images', 'checks', 'layoutDiagnostics'], ['bundle', ...(value.staticDelivery ? ['exportScenes'] : []), 'diagramMeasurements', 'readingImages'])
      && boolean(value.staticDelivery)
      && record(value.images) && Object.values(value.images).every(text) && (!Object.hasOwn(value, 'bundle') || text(value.bundle))
      && (value.staticDelivery ? record(value.exportScenes) && Object.values(value.exportScenes).every(record) : !Object.hasOwn(value, 'exportScenes'))
      && (!Object.hasOwn(value, 'diagramMeasurements') || (record(value.diagramMeasurements) && Object.values(value.diagramMeasurements).every(diagramMeasurementShape)))
      && (!Object.hasOwn(value, 'readingImages') || (!value.staticDelivery && record(value.diagramMeasurements)
        && record(value.readingImages) && Object.values(value.readingImages).every(text)))
      && Array.isArray(value.layoutDiagnostics) && value.layoutDiagnostics.every(row => closed(row, ['viewId', 'diagnostics'])
        && text(row.viewId) && Array.isArray(row.diagnostics) && row.diagnostics.every(item => record(item) && ['code', 'path', 'message'].every(key => text(item[key]))))
      && value.checks.every(row => closed(row, ['viewId', 'officialScene', 'officialRestore', 'pngBytes', ...(value.staticDelivery ? ['officialStaticDelivery'] : [])], ['viewportFramed', 'readingPngBytes'])
        && text(row.viewId) && row.officialScene === true && row.officialRestore === true && positive(row.pngBytes)
        && (value.readingImages ? row.viewportFramed === true && positive(row.readingPngBytes) && text(value.readingImages[row.viewId])
          : !Object.hasOwn(row, 'readingPngBytes'))
        && (!value.staticDelivery || row.officialStaticDelivery === true)
        && (!Object.hasOwn(row, 'viewportFramed') || row.viewportFramed === true))
    : value.mode === 'restore' && closed(value, ['ok', 'mode', 'viewport', 'scenes', 'checks'])
      && value.checks.every(row => closed(row, ['viewId', 'officialRestore']) && text(row.viewId) && row.officialRestore === true));
  const refusal = closed(value, ['ok', 'message', 'diagnostics'], ['code']) && value.ok === false
    && text(value.message) && diagnosticsShape(value.diagnostics) && (!Object.hasOwn(value, 'code') || text(value.code));
  if (!success && !refusal) throw failure('BROWSER_RESULT_SHAPE', 'The browser returned an unknown or incomplete result shape.');
  return value;
}

export function admitBrowserWorkerReply(value, operation) {
  if (closed(value, ['ok', 'message', 'diagnostics']) && value.ok === false && text(value.message) && diagnosticsShape(value.diagnostics) && value.diagnostics.length) {
    throw new MapAuthoringError(value.diagnostics);
  }
  const valid = value?.ok === true && (operation === '--cleanup'
    ? closed(value, ['ok', 'operation']) && value.operation === 'cleanup'
    : operation === '--run' && closed(value, ['ok', 'result']) && admitBrowserResult(value.result).ok === true);
  if (!valid) throw failure('BROWSER_PROTOCOL', 'The child process did not deliver the closed result of its operation.');
  return value.result;
}

/** One deadline for startup/render/close; after a forced abort, up to 3 s to clean up its own directory. */
export function runBrowserBuild(options) { return runBrowserOperation({ ...options, mode: 'build' }); }
// Injected browser builders own their runtime and do not discover host executables.
runBrowserBuild.resolveExecutable = resolveBrowserExecutable;
export function runBrowserRestore(options) { return runBrowserOperation({ ...options, mode: 'restore' }); }

async function runBrowserOperation({ mode, projectRoot, model, chain, scenes, provenance, bundle, chromiumPath, browser, viewport = { width: 1440, height: 900 }, timeoutMs = 90000, staticDelivery = false, frameToViewport = false, readingPng, style, handwrittenCardFill }) {
  if (process.platform === 'win32') throw failure('BROWSER_PLATFORM_UNSUPPORTED', 'The CLI build supports macOS/Linux with POSIX process ownership; viewing maps in the browser is not restricted.');
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) throw failure('BROWSER_TIMEOUT_REQUIRED', 'Waiting for the browser requires a finite positive timeout.');
  if (!viewportShape(viewport)) throw failure('BROWSER_VIEWPORT_REQUIRED', 'Positive integer CSS width/height are required.');
  const selected = browser ?? await resolveBrowserExecutable({ chromiumPath });
  chromiumPath = selected.path;
  const profile = join(tmpdir(), `locus-map-build-browser-${randomUUID()}`);
  const ownerToken = randomUUID();
  let initialError;
  try {
    const { stdout } = await execFileBounded(process.execPath, [worker, '--run', profile], {
      input: JSON.stringify({ mode, projectRoot, ...(mode === 'build' ? { model, chain, ...(scenes !== undefined && { scenes }), ...(provenance !== undefined && { provenance }), staticDelivery, frameToViewport, readingPng, style, handwrittenCardFill } : { bundle }), chromiumPath, viewport, timeoutMs, ownerToken }), timeoutMs, maxBuffer: 64 * 1024 * 1024,
    }).catch(error => { throw failure(error.timedOut ? 'BROWSER_TIMEOUT' : 'BROWSER_BUILD_FAILED', describeProcessFailure(error, 'node-worker', 'run', [ownerToken])); });
    let envelope;
    try { envelope = JSON.parse(stdout); } catch { throw failure('BROWSER_PROTOCOL', 'The child process did not deliver the complete build result.'); }
    const result = admitBrowserWorkerReply(envelope, '--run');
    if (result.mode !== mode) throw failure('BROWSER_RESULT_MODE', 'The browser response belongs to a different operation.');
    if (result.viewport.width !== viewport.width || result.viewport.height !== viewport.height) throw failure('BROWSER_VIEWPORT_MISMATCH', `The actual Chromium viewport ${result.viewport.width}x${result.viewport.height} differs from the requested ${viewport.width}x${viewport.height}.`);
    return result;
  } catch (error) {
    initialError = error instanceof MapAuthoringError ? error : failure(error.timedOut ? 'BROWSER_TIMEOUT' : 'BROWSER_BUILD_FAILED', error.timedOut ? `The whole Vite/Chromium run did not finish within ${timeoutMs} ms.` : error.message);
    initialError = new MapAuthoringError(initialError.diagnostics.map(row =>
      // Name the selected browser only where the browser itself failed or the whole run hung; Vite/worker failures keep their own text.
      (['BROWSER_EARLY_EXIT', 'BROWSER_TIMEOUT', 'BROWSER_BUILD_FAILED'].includes(row.code) && row.message.startsWith('Process role=chromium '))
        || row.code === 'BROWSER_TIMEOUT' && row.message.startsWith('Process role=')
        || row.code === 'BROWSER_REQUIRED' && row.message === 'The resolved browser executable is unavailable.'
        ? { ...row, message: `${describeBrowser(selected, row.message)} ${row.message.split(selected.path).join('[browser executable]')}` } : row));
    throw initialError;
  } finally {
    try {
      const { stdout } = await execFileBounded(process.execPath, [worker, '--cleanup', profile], { input: JSON.stringify({ ownerToken }), timeoutMs: CLEANUP_TIMEOUT_MS, maxBuffer: 16384 })
        .catch(error => { throw failure('BROWSER_CLEANUP_FAILED', describeProcessFailure(error, 'node-worker', 'cleanup', [ownerToken])); });
      admitBrowserWorkerReply(JSON.parse(stdout), '--cleanup');
    }
    catch (error) {
      throw new MapAuthoringError([...(initialError?.diagnostics ?? []), ...(error.diagnostics ?? []),
        ...(error.diagnostics?.some(row => row.code === 'BROWSER_CLEANUP_FAILED') ? [] : [{ code: 'BROWSER_CLEANUP_FAILED', path: '/browser', message: `Cleanup of the owned temporary directory failed; build refused. ${error.message}` }])]);
    }
  }
}
