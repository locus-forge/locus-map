import fs from 'node:fs/promises';
import { DocumentError, identity, openStableDocumentFile } from '../../src/bundle/stableDocumentFile.mjs';

/** Return false only for a new-file collision. Reconcile a lost link/rename reply by reading the destination. */
export async function installPreparedFile(from, to, bytes, previousStamp = null, io = fs) {
  const sourceId = identity(await io.lstat(from));
  try {
    if (previousStamp === null) await io.link(from, to);
    else await io.rename(from, to);
    return true;
  } catch (error) {
    if (previousStamp === null && error.code === 'EEXIST') return false;
    let state;
    try {
      const file = await openStableDocumentFile({ filePath: to, io });
      state = await file.read();
    } catch (readError) {
      if (readError.code === 'ENOENT') state = null;
    }
    if (state?.identity === sourceId && state.text === bytes.toString('utf8')) return true;
    if ((state === null && previousStamp === null) || (state && state.stamp === previousStamp)) {
      error.outcome = 'rejected';
      throw error;
    }
    throw new DocumentError('PUBLICATION_UNCONFIRMED', `Inspect ${to} before retrying. Publication could not be confirmed: ${error.message}`, 'unknown', { cause: error });
  }
}

// A cleanup failure does not reverse the preceding write or rejection.
export async function cleanupPublication(outcome, description, cleanup) {
  try { await cleanup(); }
  catch (error) {
    if (!outcome) throw error;
    (outcome.cleanupWarnings ??= []).push(`${description}: ${error.message}`);
  }
}
