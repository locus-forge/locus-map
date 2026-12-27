import { createServer as createNetServer } from 'node:net';
import { execFileBounded } from './boundedProcess.mjs';
import { describeProcessFailure } from './browserBuild.mjs';
import { MapAuthoringError } from './mapAuthoring.js';

export async function availablePort() {
  const server = createNetServer();
  await new Promise((resolvePromise, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolvePromise));
  const port = server.address().port;
  await new Promise(resolvePromise => server.close(resolvePromise));
  return port;
}


/** Keep asynchronous pages alive through debugging and wait for their explicit result.
 * The caller owns result admission and its HTTP server; this operation owns Chromium. */
export async function runBrowserUntilResult({ executable, profile, viewport, timeoutMs, maxBuffer,
  url, completed, forceDeviceScale = false, extraArgs = [], redactions = [] }) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) throw new TypeError('Browser waiting requires a finite positive timeout.');
  const cancellation = new AbortController();
  const execution = execFileBounded(executable, [
    // A throwaway profile needs no OS secret store: a mock macOS keychain and Linux's basic store avoid items and prompts.
    '--headless', '--disable-gpu', '--disable-dev-shm-usage', '--no-first-run', '--no-default-browser-check',
    '--use-mock-keychain', '--password-store=basic',
    ...extraArgs, ...(forceDeviceScale ? ['--force-device-scale-factor=1'] : []),
    `--screen-info={${viewport.width}x${viewport.height}}`, '--start-fullscreen',
    `--window-size=${viewport.width},${viewport.height}`, '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0',
    `--user-data-dir=${profile}`, url,
  ], { timeoutMs, maxBuffer, signal: cancellation.signal, ownProcessGroup: false });
  const failure = (code, outcome) => new MapAuthoringError([{ code, path: '/browser',
    message: describeProcessFailure(outcome, 'chromium', 'run', redactions) }]);
  const exited = execution.then(
    outcome => { throw failure('BROWSER_EARLY_EXIT', { ...outcome, code: 0, signal: null }); },
    error => { throw failure(error.timedOut ? 'BROWSER_TIMEOUT' : 'BROWSER_BUILD_FAILED', error); },
  );
  try { return await Promise.race([completed, exited]); }
  finally { cancellation.abort(); await execution.catch(() => {}); }
}
