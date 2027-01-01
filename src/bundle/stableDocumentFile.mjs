import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { BUNDLE_LIMITS } from './safety.js';

export class DocumentError extends Error {
  constructor(code, message, outcome = 'rejected', options) {
    super(message, options);
    this.name = 'DocumentError';
    this.code = code;
    this.outcome = outcome;
  }
}

export const fail = (code, message) => { throw new DocumentError(code, message); };
export const identity = stat => `${stat.dev}:${stat.ino}`;
export const stamp = stat => `${identity(stat)}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`;

/** Bounded read and file identity checks shared by the local file owners. */
export async function openStableDocumentFile({ filePath, io = fs, projectRoot, maxBytes = BUNDLE_LIMITS.bundleBytes }) {
  if (!path.isAbsolute(filePath)) fail('INVALID_PATH', 'An absolute result file path is required.');
  const requested = path.resolve(filePath);
  if (projectRoot) {
    const relative = path.relative(projectRoot.path, requested);
    if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
      fail('INVALID_PATH', 'The file must be inside the project directory.');
    }
  }
  const initialLink = await io.lstat(requested);
  if (!initialLink.isFile() || initialLink.isSymbolicLink() || (projectRoot && initialLink.nlink !== 1)) {
    fail('INVALID_PATH', 'Select a regular file, not a link.');
  }
  const filename = path.join(await io.realpath(path.dirname(requested)), path.basename(requested));
  if (projectRoot && filename !== requested) fail('INVALID_PATH', 'Project paths must not pass through symbolic links.');
  const canonicalLink = await io.lstat(filename);
  if (!canonicalLink.isFile() || canonicalLink.isSymbolicLink() || identity(canonicalLink) !== identity(initialLink)
    || (projectRoot && canonicalLink.nlink !== 1)) {
    fail('DOCUMENT_CHANGED', 'The selected file was replaced while opening.');
  }
  let expectedFile = identity(canonicalLink);
  let uncertainReplacement;
  const directory = path.dirname(filename);
  const parents = [];
  for (let current = directory;; current = path.dirname(current)) {
    const stat = await io.lstat(current);
    if (!stat.isDirectory() || stat.isSymbolicLink()) fail('INVALID_PATH', 'The result directory must be a regular directory.');
    if (current === projectRoot?.path && identity(stat) !== projectRoot.identity) {
      fail('DOCUMENT_CHANGED', 'The project directory was replaced; open the project again.');
    }
    parents.push([current, identity(stat)]);
    if (current === path.dirname(current)) break;
  }
  const checkParents = async () => {
    for (const [parent, expected] of parents) {
      const stat = await io.lstat(parent);
      if (!stat.isDirectory() || stat.isSymbolicLink() || identity(stat) !== expected) {
        fail('DOCUMENT_CHANGED', 'The result directory was replaced; open the file again.');
      }
    }
  };
  const readStable = async () => {
    await checkParents();
    const handle = await io.open(filename, constants.O_RDONLY | constants.O_NOFOLLOW | (projectRoot ? constants.O_NONBLOCK : 0));
    try {
      const before = await handle.stat();
      if (!before.isFile() || before.size > maxBytes) fail('INVALID_DOCUMENT', 'Invalid file or document size exceeded.');
      if (projectRoot && (before.nlink !== 1 || (identity(before) !== expectedFile && identity(before) !== uncertainReplacement))) {
        fail('DOCUMENT_CHANGED', 'The assigned file was replaced or linked; open the project again.');
      }
      const bytes = Buffer.alloc(before.size);
      let offset = 0;
      while (offset < bytes.length) {
        const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
        if (!bytesRead) break;
        offset += bytesRead;
      }
      let text;
      try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, offset)); }
      catch { fail('INVALID_DOCUMENT', 'The document must be valid UTF-8 text.'); }
      const after = await handle.stat();
      const named = await io.lstat(filename);
      if (offset !== before.size || stamp(before) !== stamp(after) || named.isSymbolicLink() || stamp(named) !== stamp(after)
        || (projectRoot && (after.nlink !== 1 || named.nlink !== 1))) {
        fail('DOCUMENT_CHANGED', 'The file changed while being read; retry opening it.');
      }
      if (Buffer.byteLength(text) > maxBytes) fail('INVALID_DOCUMENT', 'Document size exceeded.');
      await checkParents();
      if (uncertainReplacement && identity(after) === uncertainReplacement) {
        expectedFile = uncertainReplacement;
        uncertainReplacement = undefined;
      }
      return { text, bytes, identity: identity(after), stamp: stamp(after), mode: after.mode };
    } finally { await handle.close(); }
  };
  const revalidate = async () => {
    await checkParents();
    const link = await io.lstat(filename);
    if (!link.isFile() || link.isSymbolicLink() || (projectRoot && link.nlink !== 1)) {
      fail('INVALID_PATH', 'Select a regular file, not a link.');
    }
    const resolved = path.join(await io.realpath(directory), path.basename(filename));
    if (projectRoot && resolved !== filename) {
      fail('INVALID_PATH', 'Project paths must not pass through symbolic links.');
    }
    const canonical = await io.lstat(resolved);
    if (!canonical.isFile() || canonical.isSymbolicLink() || identity(canonical) !== identity(link)
      || (projectRoot && canonical.nlink !== 1)) {
      fail('DOCUMENT_CHANGED', 'The selected file was replaced while revalidating.');
    }
    await checkParents();
    const nextIdentity = identity(canonical);
    const changed = nextIdentity !== expectedFile;
    if (changed) {
      expectedFile = nextIdentity;
      uncertainReplacement = undefined;
    }
    return { identity: expectedFile, changed };
  };
  return {
    path: filename, directory,
    get identity() { return expectedFile; },
    read: readStable, checkParents, revalidate,
    acceptReplacement(next, confirmed) {
      if (confirmed) expectedFile = next;
      uncertainReplacement = confirmed ? undefined : next;
    },
  };
}
