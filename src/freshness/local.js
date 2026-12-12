import { constants, createReadStream } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { isAbsolute, join, relative, sep } from 'node:path';

export class ObservationError extends Error {
  constructor(code, message, status = 'unavailable') {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export const failure = (code, message, status) => new ObservationError(code, message, status);
export const fullRevision = (value) => typeof value === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(value);
export const absoluteRoot = (value) => typeof value === 'string' && isAbsolute(value) && !/[\u0000-\u001f\u007f]/u.test(value);

export async function localRoot(root) {
  try {
    const resolved = await realpath(root);
    if (!(await lstat(resolved)).isDirectory()) throw new Error();
    return resolved;
  } catch {
    throw failure('LOCAL_ROOT_UNAVAILABLE', 'The explicitly supplied local root is not an accessible directory.');
  }
}

// Do not follow any symlink below the explicitly supplied root. Check the opened
// inode before reading so a path swap cannot cause us to read a different file.
async function withLocalFile(root, portablePath, consume) {
  let cursor = root;
  let expected;
  try {
    for (const part of portablePath.split('/')) {
      cursor = join(cursor, part);
      expected = await lstat(cursor);
      if (expected.isSymbolicLink()) throw failure('UNSAFE_LOCAL_PATH', 'The cited local path contains a symbolic link.', 'unknown');
    }
  } catch (error) {
    if (error instanceof ObservationError) throw error;
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw failure('LOCAL_FILE_UNAVAILABLE', 'The cited local file cannot be inspected.');
  }
  if (!expected.isFile()) throw failure('UNSUPPORTED_LOCAL_FILE', 'The cited local path is not a regular file.', 'unknown');
  let handle;
  try {
    const resolved = await realpath(cursor);
    const contained = relative(root, resolved);
    if (contained === '..' || contained.startsWith(`..${sep}`) || isAbsolute(contained)) {
      throw failure('UNSAFE_LOCAL_PATH', 'The cited local path escapes the supplied root.', 'unknown');
    }
    handle = await open(cursor, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const before = await handle.stat();
    if (!before.isFile() || before.dev !== expected.dev || before.ino !== expected.ino) {
      throw failure('LOCAL_FILE_CHANGED', 'The cited local file changed while being inspected.', 'unknown');
    }
    const result = await consume(handle, before);
    const after = await handle.stat();
    if (before.size !== after.size || before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs) {
      throw failure('LOCAL_FILE_CHANGED', 'The cited local file changed while being inspected.', 'unknown');
    }
    return result;
  } catch (error) {
    if (error instanceof ObservationError) throw error;
    throw failure('LOCAL_FILE_UNAVAILABLE', 'The cited local file cannot be read.');
  } finally {
    await handle?.close();
  }
}

export async function hashLocalFile(root, portablePath, algorithm, gitBlob = false) {
  return withLocalFile(root, portablePath, async (handle, before) => {
    const hash = createHash(algorithm);
    if (gitBlob) hash.update(`blob ${before.size}\0`);
    for await (const chunk of createReadStream(null, { fd: handle.fd, autoClose: false })) hash.update(chunk);
    return { hash: hash.digest('hex'), executable: Boolean(before.mode & 0o111) };
  });
}

/** Observe a declared regular file without reading or executing its contents. */
export async function localFileVersion(root, portablePath, maxBytes = Infinity) {
  return withLocalFile(root, portablePath, async (handle, stat) => {
    if (stat.nlink !== 1) throw failure('UNSAFE_LOCAL_PATH', 'Use a single-link build input.');
    if (stat.size > maxBytes) throw failure('SOURCE_SIZE_LIMIT', 'Build input exceeds the size limit.');
    return [stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(':');
  });
}

/** Read the same inspected inode; size and read time are bounded before decoding. */
export async function readLocalBytes(root, portablePath, maxBytes, { singleLink = false, onStat } = {}) {
  return withLocalFile(root, portablePath, async (handle, before) => {
    onStat?.(before);
    if (singleLink && before.nlink !== 1) throw failure('UNSAFE_LOCAL_PATH', 'Use a single-link material file.');
    if (before.size > maxBytes) throw failure('SOURCE_SIZE_LIMIT', 'Source exceeds the bounded text interface.');
    const chunks = []; let bytes = 0;
    for await (const chunk of createReadStream(null, { fd: handle.fd, autoClose: false, signal: AbortSignal.timeout(15000) })) {
      bytes += chunk.length;
      if (bytes > maxBytes) throw failure('SOURCE_SIZE_LIMIT', 'Source grew beyond the bounded text interface.');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  });
}

export async function readLocalSource(root, portablePath, maxBytes = 8 * 1024 * 1024) {
  const bytes = await readLocalBytes(root, portablePath, maxBytes);
  return bytes && { bytes, revision: 'sha256:' + createHash('sha256').update(bytes).digest('hex') };
}
