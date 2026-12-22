import { constants } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { access, mkdir, rm, readFile, writeFile, lstat, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { decodeBrowserResult, admitBrowserResult, admitBrowserWorkerInput, describeProcessFailure } from './browserBuild.mjs';
import { dirname, basename, resolve, join } from 'node:path';
import { MapAuthoringError } from './mapAuthoring.js';
import { availablePort, runBrowserUntilResult } from './browserSession.mjs';

const MAX_RESULT_BYTES = 64 * 1024 * 1024;
// Excalidraw registers its fonts from a CDN unless the asset path is set, and keeps that CDN as a fallback after it.
// The page policy refuses every other host, so a missing local asset fails the build instead of reaching the network.
// The layout runtime's generated bindings need eval; the policy limits hosts, not local code.
const BUILD_PAGE_POLICY = ["default-src 'self'", "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:", "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:", "font-src 'self' data: blob:", "connect-src 'self' data: blob:", "worker-src 'self' blob:"].join('; ');
const BUILD_PAGE = '<!doctype html><html><meta charset="utf-8"><title>Locus Map build</title><script>window.EXCALIDRAW_ASSET_PATH = "/";</script>'
  + '<body><pre id="result">pending</pre><script type="module" src="/src/authoring/browserBuildClient.js"></script></body></html>';
const failure = (code, message) => new MapAuthoringError([{ code, path: '/browser', message }]);
function browserResult(encoded) {
  return admitBrowserResult(decodeBrowserResult(`<pre id="result">${encoded}</pre>`));
}

const ownershipFile = profile => join(profile, '.locus-map-owner.json');
async function cleanupOwnedProfile(profile, ownerToken) {
  let directory;
  try { directory = await lstat(profile); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  if (!directory.isDirectory() || directory.isSymbolicLink()) throw failure('BROWSER_PROFILE_OWNERSHIP', 'The temporary path is not a directory owned by the operation.');
  try {
    const marker = await lstat(ownershipFile(profile));
    if (!marker.isFile() || marker.isSymbolicLink() || marker.size > 256) throw new Error('Ownership record is not a bounded regular file.');
    const owner = admitBrowserWorkerInput(JSON.parse(await readFile(ownershipFile(profile), 'utf8')), '--cleanup');
    if (owner.ownerToken !== ownerToken) throw new Error('Ownership token differs.');
  } catch { throw failure('BROWSER_PROFILE_OWNERSHIP', 'Ownership of the temporary directory by this operation is not confirmed; the directory has been preserved.'); }
  await rm(profile, { recursive: true, force: true });
}

function inputPlugin(input, resultPath, accept, refuse) {
  let claimed = false;
  return {
    name: 'locus-map-build-input',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        if (request.url === resultPath) {
          if (request.method !== 'POST') { response.statusCode = 405; response.end(); return; }
          if (claimed) { response.statusCode = 409; response.end(); return; }
          claimed = true;
          const chunks = []; let size = 0, rejected = false;
          const reject = (code, message, status = 400) => {
            if (rejected) return;
            rejected = true; response.statusCode = status; response.end(); refuse(failure(code, message));
          };
          request.on('data', chunk => {
            size += chunk.length;
            if (size > MAX_RESULT_BYTES) { reject('BROWSER_RESULT_LIMIT', 'The browser result exceeded 64 MiB.', 413); return; }
            if (!rejected) chunks.push(chunk);
          });
          request.on('error', () => reject('BROWSER_TRANSFER_FAILED', 'The browser result transfer was interrupted.'));
          request.on('aborted', () => reject('BROWSER_TRANSFER_FAILED', 'The browser result transfer was interrupted.'));
          if (Number(request.headers['content-length']) > MAX_RESULT_BYTES) reject('BROWSER_RESULT_LIMIT', 'The browser result exceeded 64 MiB.', 413);
          request.on('end', () => {
            if (rejected) return;
            try { const result = browserResult(Buffer.concat(chunks).toString('utf8')); response.end('ok'); accept(result); }
            catch (error) { rejected = true; response.statusCode = 400; response.end(); refuse(error); }
          });
          return;
        }
        if (request.url === '/__locus-map-build-input.json') {
          response.statusCode = 200; response.setHeader('Content-Type', 'application/json'); response.end(JSON.stringify(input)); return;
        }
        if (request.url?.split('?')[0] === '/__locus-map-build.html') {
          response.statusCode = 200; response.setHeader('Content-Type', 'text/html; charset=utf-8');
          response.setHeader('Content-Security-Policy', BUILD_PAGE_POLICY);
          response.end(BUILD_PAGE); return;
        }
        next();
      });
    },
  };
}

async function runOwnedBrowser({ mode, projectRoot, model, chain, scenes, provenance, bundle, style, handwrittenCardFill, staticDelivery = false, frameToViewport = false, readingPng, chromiumPath, viewport, timeoutMs, ownerToken }, profile) {
  if (!chromiumPath) throw failure('BROWSER_REQUIRED', 'No resolved browser executable was supplied. Pass --chromium PATH or set CHROMIUM_PATH; the build does not download a browser.');
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) throw failure('BROWSER_TIMEOUT_REQUIRED', 'Waiting for the browser requires a finite positive timeout.');
  const executable = resolve(chromiumPath);
  try { await access(executable, constants.X_OK); }
  catch { throw failure('BROWSER_REQUIRED', 'The resolved browser executable is unavailable.'); }
  const port = await availablePort(), token = randomUUID();
  await mkdir(profile, { mode: 0o700 });
  await writeFile(ownershipFile(profile), JSON.stringify({ ownerToken }), { flag: 'wx', mode: 0o600 });
  const { createServer: createViteServer } = await import('vite');
  let server, accept, refuse, initialError;
  const completed = new Promise((resolveResult, rejectResult) => { accept = resolveResult; refuse = rejectResult; });
  // An early HTTP request error must not become an unhandled rejection before the process starts.
  completed.catch(() => {});
  try {
    // The build writes nothing into the checkout: the config is imported without a bundled temporary copy,
    // and the dependency cache and prepared public assets live in the owned temporary directory.
    const owned = await realpath(profile);
    server = await createViteServer({ root: projectRoot, configLoader: 'native', cacheDir: join(owned, 'vite-cache'), publicDir: join(owned, 'public'),
      logLevel: 'error', plugins: [inputPlugin({ mode, model, chain, ...(scenes !== undefined && { scenes }), ...(provenance !== undefined && { provenance }), bundle, ...(mode === 'build' ? { staticDelivery, frameToViewport, readingPng, style, handwrittenCardFill } : {}), viewport }, `/__locus-map-build-result/${token}`, accept, refuse)], server: { host: '127.0.0.1', port, strictPort: true } });
    await server.listen();
    const result = await runBrowserUntilResult({ executable, profile, viewport, timeoutMs,
      maxBuffer: MAX_RESULT_BYTES, frameToViewport, completed,
      url: `http://127.0.0.1:${port}/__locus-map-build.html?build=${token}`, redactions: [ownerToken, token, executable, profile] });
    if (!result.ok) throw new MapAuthoringError(result.diagnostics.length ? result.diagnostics : [{ code: result.code ?? 'BROWSER_BUILD_FAILED', path: '/browser', message: result.message }]);
    return result;
  } catch (error) {
    initialError = error instanceof MapAuthoringError ? error : failure('BROWSER_BUILD_FAILED',
      describeProcessFailure({ code: error.code, stderr: error.message }, 'node-worker', 'run', [executable, projectRoot, profile]));
    throw initialError;
  } finally {
    try {
      server?.httpServer?.closeAllConnections();
      await server?.close();
    } catch (error) {
      throw new MapAuthoringError([...(initialError?.diagnostics ?? []), ...(error.diagnostics ?? []),
        { code: 'BROWSER_CLEANUP_FAILED', path: '/browser', message: `Vite server cleanup failed. ${error.message}` }]);
    }
  }
}

// Internal process entry point. The directory is chosen by the external owner, not by the Vite configuration.
const profile = process.argv[3];
if (process.argv.length !== 4 || !profile || dirname(resolve(profile)) !== resolve(tmpdir()) || !/^locus-map-build-browser-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/u.test(basename(profile))) throw new Error('Unknown browser worker profile.');
try {
  const chunks = []; let bytes = 0;
  for await (const chunk of process.stdin) { bytes += chunk.length; if (bytes > MAX_RESULT_BYTES) throw failure('BROWSER_INPUT_LIMIT', 'The browser input exceeded 64 MiB.'); chunks.push(chunk); }
  const input = admitBrowserWorkerInput(JSON.parse(Buffer.concat(chunks).toString('utf8')), process.argv[2]);
  if (process.argv[2] === '--cleanup') {
    await cleanupOwnedProfile(profile, input.ownerToken);
    process.stdout.write(JSON.stringify({ ok: true, operation: 'cleanup' }));
  } else {
    const result = await runOwnedBrowser(input, profile);
    process.stdout.write(JSON.stringify({ ok: true, result }));
  }
} catch (error) {
  process.stdout.write(JSON.stringify({ ok: false, message: error.message, diagnostics: error.diagnostics ?? [{ code: 'BROWSER_BUILD_FAILED', path: '/browser', message: error.message }] }));
}
