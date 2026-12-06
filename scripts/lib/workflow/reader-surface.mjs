import { fork } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { open, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startMapViewer } from '../map-viewer-server.mjs';
const self = fileURLToPath(import.meta.url);
const fail = (code, message) => Object.assign(new Error(message), { code });

async function publishSurface(recordPath, record, temporary = recordPath + '.' + randomUUID() + '.tmp') {
  const file = await open(temporary, 'wx', 0o600);
  let closed = false;
  try {
    await file.writeFile(JSON.stringify(record) + '\n');
    closed = true;
    await file.close();
    await rename(temporary, recordPath);
  } finally {
    if (!closed) await file.close().catch(() => {});
    await rm(temporary, { force: true });
  }
}

/** Caller admission supplies only this run's public document and private lifecycle record. */
export async function startReaderSurface(config) {
  if (!Number.isSafeInteger(config.timeoutMs) || config.timeoutMs < 1 || !Number.isSafeInteger(config.timeoutMs + 5000))
    throw fail('READER_DEADLINE', 'A finite child deadline is required.');
  const record = {
    schemaVersion: 1,
    runId: config.runId,
    callId: config.callId,
    state: 'starting',
    startedAt: new Date().toISOString(),
  };
  await writeFile(config.recordPath, JSON.stringify(record) + '\n', { flag: 'wx' }).catch((error) => {
    if (error.code === 'EEXIST')
      throw fail('READER_ALREADY_STARTED', 'This reader call already owns a surface attempt.');
    throw error;
  });
  const runningTempPath = config.recordPath + '.' + randomUUID() + '.tmp';
  return new Promise((resolveReady, reject) => {
    const child = fork(self, ['--worker', JSON.stringify({ ...config, runningTempPath })], {
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      execArgv: [],
    });
    let settled = false;
    const rejectStart = async (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      // The worker cannot publish after the parent takes over failure reporting.
      const stopped = child.exitCode !== null || child.signalCode !== null
        ? Promise.resolve() : new Promise(resolve => child.once('close', resolve));
      child.kill('SIGKILL');
      await stopped;
      await rm(runningTempPath, { force: true }).catch(() => {});
      let failure = error;
      try {
        await publishSurface(
          config.recordPath,
          { ...record, state: 'failed', reason: error.message },
        );
      } catch (publicationError) {
        failure = publicationError;
        failure.cause = error;
        failure.message += '; reader startup failed: ' + error.message;
      }
      reject(failure);
    };
    const timer = setTimeout(
      () => void rejectStart(fail('READER_START_TIMEOUT', 'Reader surface did not start within five seconds.')),
      5000,
    );
    child.once('error', (error) => void rejectStart(error));
    child.once('exit', () => {
      if (!settled) void rejectStart(fail('READER_START_FAILED', 'Reader surface exited before readiness.'));
    });
    child.on('message', (message) => {
      if (settled) return;
      if (message?.kind === 'error') {
        void rejectStart(fail('READER_START_FAILED', message.message));
        return;
      }
      if (message?.kind !== 'ready' || typeof message.url !== 'string' || message.pid !== child.pid) {
        void rejectStart(fail('READER_PROTOCOL', 'Unrecognized reader worker response.'));
        return;
      }
      settled = true;
      clearTimeout(timer);
      child.disconnect();
      child.unref();
      resolveReady(message);
    });
  });
}
async function worker(config) {
  const began = Date.now();
  let viewer,
    closing = false,
    ready = false,
    watcher,
    deadline,
    hardStop;
  let writing = Promise.resolve();
  const write = (value, temporary) => {
    const next = writing.then(() => publishSurface(config.recordPath, {
        schemaVersion: 1,
        runId: config.runId,
        callId: config.callId,
        pid: process.pid,
        startedAt: new Date(began).toISOString(),
        expiresAt: new Date(began + config.timeoutMs + 5000).toISOString(),
        ...value,
      }, temporary));
    writing = next.catch(() => {});
    return next;
  };
  const stop = async (reason) => {
    if (closing) return;
    closing = true;
    clearInterval(watcher);
    clearTimeout(deadline);
    try {
      await viewer?.close({ force: true });
      if (ready) await write({ state: 'closed', reason, url: viewer?.url ?? null });
      else await writing;
      clearTimeout(hardStop);
      process.exitCode = 0;
    } catch (error) {
      if (ready) await write({ state: 'failed', reason: error.message }).catch(() => {});
      clearTimeout(hardStop);
      process.exitCode = 1;
    }
  };
  // This timer survives the parent or missing terminal metadata. It owns only this worker.
  hardStop = setTimeout(() => process.exit(2), config.timeoutMs + 5000);
  deadline = setTimeout(() => void stop('child_deadline'), config.timeoutMs);
  process.once('SIGTERM', () => void stop('cancelled'));
  try {
    viewer = await startMapViewer({ filePath: config.filePath, distDir: config.distDir, readOnly: true });
    if (closing) {
      await viewer.close({ force: true });
      return;
    }
    await write({ state: 'running', url: viewer.url }, config.runningTempPath);
    if (closing) return;
    process.send?.({ kind: 'ready', url: viewer.url, pid: process.pid });
    ready = true;
    let inspecting = false;
    watcher = setInterval(async () => {
      if (inspecting || closing) return;
      inspecting = true;
      try {
        try {
          await readFile(resolve(config.runDir, 'runtime/result.json'));
          await stop('run_terminal');
          return;
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
        }
        const text = await readFile(resolve(config.runDir, 'runtime/journal.ndjson'), 'utf8');
        // A writer may be appending the final line; only complete records are observations.
        const rows = text
          .slice(0, text.lastIndexOf('\n') + 1)
          .split('\n')
          .filter(Boolean)
          .map(JSON.parse);
        if (rows.some((row) => row.runId !== config.runId)) throw new Error('Foreign lifecycle journal.');
        if (rows.some((row) => row.callId === config.callId && (row.kind === 'agent_end' || row.kind === 'error')))
          await stop('reader_finished');
        else if (
          rows.some(
            (row) =>
              row.kind === 'log' && row.source === 'runtime' && row.message?.startsWith('[workflow:cancelled] reason='),
          )
        )
          await stop('run_cancelled');
      } catch (error) {
        await stop('lifecycle_unavailable');
      } finally {
        inspecting = false;
      }
    }, 250);
  } catch (error) {
    // Before readiness, the parent owns failure publication and immediately SIGKILLs the worker.
    closing = true;
    clearInterval(watcher);
    clearTimeout(deadline);
    clearTimeout(hardStop);
    await viewer?.close({ force: true }).catch(() => {});
    await writing;
    if (process.connected) {
      try {
        process.send?.({ kind: 'error', message: error.message });
      } catch {}
    }
    process.exitCode = 1;
  }
}
if (process.argv[1] && resolve(process.argv[1]) === self && process.argv[2] === '--worker')
  await worker(JSON.parse(process.argv[3]));
