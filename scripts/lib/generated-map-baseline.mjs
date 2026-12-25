import { createHash, randomUUID } from 'node:crypto';
import { link, lstat, open, realpath, rename, rm, unlink } from 'node:fs/promises';
import path from 'node:path';
import { loadChainBundle } from '../../src/bundle/chain.js';
import { DocumentError } from '../../src/bundle/localDocument.mjs';
import { BUNDLE_LIMITS, BundleError } from '../../src/bundle/safety.js';
import { identity, stamp } from '../../src/bundle/stableDocumentFile.mjs';
import { readLocalBytes } from '../../src/freshness/local.js';
import { directoryIdentity } from './library-directory.mjs';
import { LocalStateDirectoryError, resolveLocalStateDirectory } from './project-map-inputs.mjs';

const legacyHeaderLimit = 128;
const stateHeaderLimit = 16 * 1024;
const preservedPattern = /^(?:-|\d+:\d+)$/u;
const legacyHeader = kind => `locus-map.${kind}-generated.v1`;
const stateHeader = kind => `locus-map.${kind}-generated.v2`;
const nounFor = kind => (kind === 'task' ? 'task map' : 'topic map');

export function generatedBaselineFileName(kind, destPath) {
  return `${createHash('sha256').update(`${kind}\0${destPath}`).digest('hex')}.generated`;
}

export function legacyBaselinePath(destPath) {
  return path.join(path.dirname(destPath), `.${path.basename(destPath)}.generated`);
}

export async function inspectMapFile(filePath, kind = 'topic') {
  const stat = await lstat(filePath).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  if (!stat) return { version: null };
  if (!stat.isFile() || stat.nlink !== 1) {
    throw new DocumentError('UNSAFE_LOCAL_PATH', `A ${nounFor(kind)} and its generated baseline must be single-link regular files.`);
  }
  return { version: stamp(stat), identity: identity(stat) };
}

export async function readMapSnapshot(filePath, { kind = 'topic', maxBytes = BUNDLE_LIMITS.bundleBytes } = {}) {
  const file = await inspectMapFile(filePath, kind);
  if (file.version === null) return file;
  let observed;
  const bytes = await readLocalBytes(path.dirname(filePath), path.basename(filePath), maxBytes, {
    singleLink: true,
    onStat: stat => { observed = stamp(stat); },
  }).catch(error => {
    if (error.code === 'UNSAFE_LOCAL_PATH') {
      throw new DocumentError('UNSAFE_LOCAL_PATH', `A ${nounFor(kind)} and its generated baseline must be single-link regular files.`);
    }
    if (error.code === 'LOCAL_FILE_CHANGED') {
      throw new DocumentError('DOCUMENT_CHANGED', `The ${nounFor(kind)} changed while being read. Retry the build.`);
    }
    if (error.code !== 'SOURCE_SIZE_LIMIT' && error.code !== 'LOCAL_FILE_UNAVAILABLE') throw error;
  });
  if ((observed !== undefined && observed !== file.version) || (await inspectMapFile(filePath, kind)).version !== file.version) {
    throw new DocumentError('DOCUMENT_CHANGED', `The ${nounFor(kind)} changed while being read. Retry the build.`);
  }
  return { ...file, bytes };
}

export async function writePreparedFile(filePath, bytes) {
  const handle = await open(filePath, 'wx', 0o600);
  try {
    await handle.writeFile(bytes);
    await handle.sync();
  } catch (error) {
    await handle.close().catch(() => {});
    await rm(filePath, { force: true }).catch(() => {});
    throw error;
  }
  try {
    await handle.close();
  } catch (error) {
    await rm(filePath, { force: true }).catch(() => {});
    throw error;
  }
}

async function linkNewFile(from, to) {
  try {
    await link(from, to);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    return false;
  }
  await rm(from, { force: true }).catch(() => {});
  return true;
}

function readLegacyCopy(bytes, kind) {
  const end = bytes?.indexOf(10);
  if (!(end > 0 && end < legacyHeaderLimit)) return {};
  const [schema, preserved, extra] = bytes.toString('utf8', 0, end).split(' ');
  if (schema !== legacyHeader(kind) || extra !== undefined || !preservedPattern.test(preserved)) return {};
  return { preserved, document: bytes.subarray(end + 1) };
}

function readStateCopy(bytes, kind, expectedTarget) {
  const end = bytes?.indexOf(10);
  if (!(end > 0 && end < stateHeaderLimit)) return {};
  const header = bytes.toString('utf8', 0, end);
  const first = header.indexOf(' ');
  const second = first === -1 ? -1 : header.indexOf(' ', first + 1);
  if (second === -1) return {};
  const preserved = header.slice(first + 1, second);
  if (header.slice(0, first) !== stateHeader(kind) || !preservedPattern.test(preserved)) return {};
  try {
    if (JSON.parse(header.slice(second + 1)) !== expectedTarget) return {};
  } catch {
    return {};
  }
  return { preserved, document: bytes.subarray(end + 1) };
}

async function isValidBaselineDocument(bytes) {
  if (!bytes?.length || bytes.byteLength > BUNDLE_LIMITS.bundleBytes) return false;
  try {
    await loadChainBundle(bytes);
    return true;
  } catch (error) {
    if (error instanceof BundleError || error?.code === 'INVALID_DOCUMENT' || error?.code === 'UNSUPPORTED_VERSION') {
      return false;
    }
    throw error;
  }
}

/**
 * Capture the machine-local generated baseline (and optional legacy in-directory v1 baseline)
 * for a topic or task map destination, without trusting spoofed or symlinked state paths.
 */
export async function openGeneratedBaseline({ kind, destPath, boundaries = {} }) {
  const noun = nounFor(kind);
  const stateOpts = {
    subdir: 'generated',
    label: 'generated-map',
    library: boundaries.libraryPath,
    repository: boundaries.repositoryPath,
    extraBoundaries: [boundaries.targetDir ?? path.dirname(destPath), ...(boundaries.extraPaths ?? [])],
  };
  const legacyPath = legacyBaselinePath(destPath);
  const legacy = await readMapSnapshot(legacyPath, {
    kind,
    maxBytes: BUNDLE_LIMITS.bundleBytes + legacyHeaderLimit,
  });

  const centralName = generatedBaselineFileName(kind, destPath);
  let stateDir = null;
  let stateUnavailable = false;
  let central = { version: null };
  let centralCandidate = {};
  let centralParsed = {};
  try {
    stateDir = await resolveLocalStateDirectory(false, stateOpts);
  } catch (error) {
    if (!(error instanceof LocalStateDirectoryError)) throw error;
    stateUnavailable = true;
  }
  if (stateDir) {
    central = await readMapSnapshot(path.join(stateDir.path, centralName), {
      kind,
      maxBytes: BUNDLE_LIMITS.bundleBytes + stateHeaderLimit,
    });
    centralCandidate = readStateCopy(central.bytes, kind, destPath);
    if (await isValidBaselineDocument(centralCandidate.document)) {
      centralParsed = centralCandidate;
    }
  }

  let legacyParsed = {};
  if (!stateUnavailable && legacy.version !== null) {
    const legacyCandidate = readLegacyCopy(legacy.bytes, kind);
    if (legacyCandidate.document !== undefined) {
      const valid = centralCandidate.document?.equals(legacyCandidate.document)
        ? centralParsed.document !== undefined
        : await isValidBaselineDocument(legacyCandidate.document);
      if (valid) legacyParsed = legacyCandidate;
    }
  }
  const legacyRecognized = legacy.version !== null && legacyParsed.document !== undefined;

  const active = stateUnavailable
    ? {}
    : central.version !== null
      ? centralParsed
      : legacyRecognized
        ? legacyParsed
        : {};

  return {
    canPublish(current) {
      if (current.version === null) return true;
      if (stateUnavailable) return false;
      if (legacyRecognized && legacyParsed.preserved === current.identity) return false;
      return current.identity !== active.preserved && Boolean(current.bytes) && Boolean(active.document?.equals(current.bytes));
    },

    async checkUnchanged() {
      if ((await inspectMapFile(legacyPath, kind)).version !== legacy.version) {
        throw new DocumentError('DOCUMENT_CHANGED', `The generated ${noun} baseline changed during the build.`);
      }
      if (stateUnavailable) return;
      const currentStateDir = await resolveLocalStateDirectory(false, stateOpts).catch(error => {
        if (error instanceof LocalStateDirectoryError) {
          throw new DocumentError('DOCUMENT_CHANGED', `The generated ${noun} baseline changed during the build.`);
        }
        throw error;
      });
      if (stateDir) {
        if (
          !currentStateDir
          || currentStateDir.path !== stateDir.path
          || currentStateDir.identity !== stateDir.identity
          || (await inspectMapFile(path.join(stateDir.path, centralName), kind)).version !== central.version
        ) {
          throw new DocumentError('DOCUMENT_CHANGED', `The generated ${noun} baseline changed during the build.`);
        }
      } else if (
        currentStateDir
        && (await inspectMapFile(path.join(currentStateDir.path, centralName), kind)).version !== null
      ) {
        throw new DocumentError('DOCUMENT_CHANGED', `The generated ${noun} baseline changed during the build.`);
      }
    },

    async record({ published, currentIdentity, bytes, checkParent }) {
      if ((await inspectMapFile(legacyPath, kind)).version !== legacy.version) {
        throw new DocumentError('DOCUMENT_CHANGED', `The generated ${noun} baseline changed during publication.`);
      }
      const writeStateDir = await resolveLocalStateDirectory(true, stateOpts);
      if (stateDir && (writeStateDir.path !== stateDir.path || writeStateDir.identity !== stateDir.identity)) {
        throw new DocumentError('DOCUMENT_CHANGED', `The generated ${noun} baseline changed during publication.`);
      }
      const centralPath = path.join(writeStateDir.path, centralName);
      if ((await inspectMapFile(centralPath, kind)).version !== central.version) {
        throw new DocumentError('DOCUMENT_CHANGED', `The generated ${noun} baseline changed during publication.`);
      }
      const preservedIdentity = published
        ? '-'
        : (await inspectMapFile(destPath, kind)).identity ?? currentIdentity ?? '-';
      const header = Buffer.from(`${stateHeader(kind)} ${preservedIdentity} ${JSON.stringify(destPath)}\n`);
      const staged = path.join(writeStateDir.path, `.generated-${randomUUID()}.tmp`);
      await writePreparedFile(staged, Buffer.concat([header, bytes]));
      try {
        if (
          await realpath(writeStateDir.path) !== writeStateDir.path
          || await directoryIdentity(writeStateDir.path) !== writeStateDir.identity
          || (await inspectMapFile(centralPath, kind)).version !== central.version
        ) {
          throw new DocumentError('DOCUMENT_CHANGED', `The generated ${noun} baseline changed during publication.`);
        }
        if (central.version === null) {
          if (!await linkNewFile(staged, centralPath)) {
            throw new DocumentError('DOCUMENT_CHANGED', `The generated ${noun} baseline appeared during publication.`);
          }
        } else {
          await rename(staged, centralPath);
        }
      } finally {
        await rm(staged, { force: true }).catch(() => {});
      }

      if (!legacyRecognized) return undefined;
      try {
        await checkParent?.();
        if ((await inspectMapFile(legacyPath, kind)).version !== legacy.version) {
          throw new DocumentError('DOCUMENT_CHANGED', `The legacy generated ${noun} baseline changed before cleanup.`);
        }
        await unlink(legacyPath);
      } catch (error) {
        return `Could not remove the legacy generated ${noun} baseline (${error.code ?? error.message ?? 'unlink failed'}).`;
      }
      return undefined;
    },
  };
}
