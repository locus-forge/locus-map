import { constants } from 'node:fs';
import { open, mkdir, writeFile, lstat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { BUNDLE_LIMITS, rejectDuplicateJsonKeys } from '../bundle/safety.js';
import { openLocalDocumentForComparison } from '../bundle/localDocument.mjs';
import { compareMapDocuments } from './sceneComparison.mjs';

export const REGENERATION_ARTIFACTS = Object.freeze({
  schemaVersion: 1,
  previousSnapshot: 'regeneration/previous.locus-map.json',
  report: 'regeneration/comparison.json',
});
const maxReportBytes = 4 * BUNDLE_LIMITS.bundleBytes;
const fail = (code, message) => {
  throw Object.assign(new Error(message), { code });
};

export async function writeRegenerationArtifacts({ directory, previous, candidate }) {
  const report = compareMapDocuments({ previous: previous.loaded, candidate });
  const text = JSON.stringify(report, null, 2) + '\n';
  if (Buffer.byteLength(text) > maxReportBytes)
    fail('COMPARISON_LIMIT', 'The comparison report is too large.');
  await mkdir(resolve(directory, 'regeneration'));
  await writeFile(resolve(directory, REGENERATION_ARTIFACTS.previousSnapshot), previous.text, { flag: 'wx' });
  await writeFile(resolve(directory, REGENERATION_ARTIFACTS.report), text, { flag: 'wx' });
  return REGENERATION_ARTIFACTS;
}

async function readReport(filename) {
  const handle = await open(filename, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const before = await handle.stat();
    if (!before.isFile() || before.size > maxReportBytes)
      fail('COMPARISON_LIMIT', 'Invalid report file or size exceeded.');
    const buffer = Buffer.alloc(before.size);
    let offset = 0;
    while (offset < buffer.length) {
      const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, offset);
      if (!bytesRead) break;
      offset += bytesRead;
    }
    const after = await handle.stat(),
      named = await lstat(filename);
    if (
      offset !== before.size ||
      [after, named].some(
        (stat) =>
          stat.isSymbolicLink() ||
          stat.dev !== before.dev ||
          stat.ino !== before.ino ||
          stat.size !== before.size ||
          stat.mtimeMs !== before.mtimeMs ||
          stat.ctimeMs !== before.ctimeMs,
      )
    ) {
      fail('COMPARISON_CHANGED', 'The report changed while being read.');
    }
    const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    const report = JSON.parse(text);
    rejectDuplicateJsonKeys(text);
    return report;
  } finally {
    await handle.close();
  }
}

/** Metadata names only the fixed result files, not paths from an arbitrary report. */
export async function verifyRegenerationArtifacts({ directory, metadata, candidate }) {
  if (!isDeepStrictEqual(metadata, REGENERATION_ARTIFACTS))
    fail('COMPARISON_METADATA', 'Unsupported comparison version or paths.');
  const folder = await lstat(resolve(directory, 'regeneration'));
  if (!folder.isDirectory() || folder.isSymbolicLink())
    fail(
      'COMPARISON_METADATA',
      'The comparison directory must belong to the result, without a symbolic link.',
    );
  const owner = await openLocalDocumentForComparison({
    filePath: resolve(directory, REGENERATION_ARTIFACTS.previousSnapshot),
  });
  try {
    const previous = await owner.read();
    const report = await readReport(resolve(directory, REGENERATION_ARTIFACTS.report));
    if (!isDeepStrictEqual(report, compareMapDocuments({ previous: previous.loaded, candidate }))) {
      fail('COMPARISON_MISMATCH', 'The report does not match the two saved documents.');
    }
    return report;
  } finally {
    await owner.close();
  }
}
