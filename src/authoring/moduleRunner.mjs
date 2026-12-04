import { access, realpath } from 'node:fs/promises';
import { constants } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MapAuthoringError } from './mapAuthoring.js';
import { execFileBounded } from './boundedProcess.mjs';

const worker = resolve(dirname(fileURLToPath(import.meta.url)), 'author-worker.mjs');

export async function runAuthorModule(authorPath, phase, input, { timeoutMs = 20000 } = {}) {
  const path = await realpath(resolve(authorPath));
  if (!path.endsWith('.mjs')) throw new MapAuthoringError([{ code: 'AUTHOR_EXTENSION', path: '/author', message: 'The first release executes trusted local .mjs author modules only.' }]);
  await access(path, constants.R_OK);
  try {
    const { stdout } = await execFileBounded(process.execPath, [worker, phase, path], { input: JSON.stringify(input), timeoutMs, maxBuffer: 32 * 1024 * 1024 });
    return JSON.parse(stdout);
  } catch (error) {
    let detail;
    try { detail = JSON.parse(String(error.stderr).trim().split('\n').at(-1)); } catch {}
    if (error.timedOut) throw new MapAuthoringError([{ code: 'AUTHOR_TIMEOUT', path: '/author', message: `The trusted author process exceeded ${timeoutMs} ms.` }]);
    throw Object.assign(new MapAuthoringError(detail?.diagnostics?.length ? detail.diagnostics : [{ code: detail?.code ?? 'AUTHOR_PROCESS_FAILED', path: '/author', message: detail?.message ?? 'The trusted author process failed.' }]),
      detail?.selectionReport ? { selectionReport: detail.selectionReport } : {});
  }
}
