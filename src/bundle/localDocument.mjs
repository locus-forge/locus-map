import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { deriveSavedChain, loadChainBundle, loadChainBundleForRebuild } from './chain.js';
import { BUNDLE_LIMITS, canonicalJson } from './safety.js';
import { loadSketch } from './sketch.js';

export class DocumentError extends Error {
  constructor(code, message, outcome = 'rejected', options) {
    super(message, options);
    this.name = 'DocumentError';
    this.code = code;
    this.outcome = outcome;
  }
}

const fail = (code, message) => { throw new DocumentError(code, message); };
const identity = stat => `${stat.dev}:${stat.ino}`;
const stamp = stat => `${identity(stat)}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`;

function authoredChain(chain) {
  const copy = structuredClone(chain);
  for (const { page } of copy.views) {
    if (!page) continue;
    delete page.geometry;
    for (const note of page.notes ?? []) delete note.groupOffset;
  }
  return copy;
}

async function requireSameDocument(original, candidate) {
  if (canonicalJson(original.model) !== canonicalJson(candidate.model)
    || canonicalJson(authoredChain(original.chain)) !== canonicalJson(authoredChain(candidate.chain))
    || original.canvases.size !== candidate.canvases.size
    || original.assets.size !== candidate.assets.size) {
    fail('DOCUMENT_SCOPE', 'The model and the view set must belong to the open document.');
  }
  for (const [id, canvas] of original.canvases) {
    const next = candidate.canvases.get(id);
    if (!next || next.format !== canvas.format) fail('DOCUMENT_SCOPE', 'The embedded canvases must belong to the open document.');
    if (canvas.format === 'locus-map') await requireSameDocument(canvas.loaded, next.loaded);
  }
  for (const [key, asset] of original.assets) {
    const next = candidate.assets.get(key);
    if (!next || asset.mimeType !== next.mimeType || asset.path !== next.path
      || !Buffer.from(asset.bytes).equals(Buffer.from(next.bytes))) {
      fail('DOCUMENT_SCOPE', 'The asset content of the open document must not be changed.');
    }
  }
  let expected;
  try { expected = await deriveSavedChain(original.model, original.chain, candidate.scenes, original.scenes); }
  catch (error) {
    if (error.code === 'SEMANTIC_DRIFT') fail(error.code, error.message);
    throw error;
  }
  if (canonicalJson(expected) !== canonicalJson(candidate.chain)) {
    fail('DOCUMENT_SCOPE', 'The page geometry and note offsets must match the saved scenes.');
  }
}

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
      return { text, identity: identity(after), stamp: stamp(after), mode: after.mode };
    } finally { await handle.close(); }
  };
  return {
    path: filename, directory, identity: expectedFile, read: readStable, checkParents,
    acceptReplacement(next, confirmed) {
      if (confirmed) expectedFile = next;
      uncertainReplacement = confirmed ? undefined : next;
    },
  };
}

/** Immutable input of the prior version: no file writing or locking. */
export async function openLocalDocumentForComparison({ filePath, io = fs }) {
  const file = await openStableDocumentFile({ filePath, io });
  const initial = await file.read();
  let loaded;
  try { loaded = await loadChainBundle(initial.text); }
  catch (error) {
    if (error.code !== 'UNSUPPORTED_MAPPING_VERSION') throw error;
    loaded = await loadChainBundleForRebuild(initial.text);
  }
  let closed = false;
  return {
    path: file.path,
    identity: initial.stamp.split(':').slice(0, 2).join(':'),
    read: async () => {
      if (closed) fail('OWNER_CLOSED', 'Comparison of the prior document is closed.');
      const current = await file.read();
      if (current.stamp !== initial.stamp || current.text !== initial.text) {
        fail('DOCUMENT_CHANGED', 'The prior version changed; open the comparison again.');
      }
      return { path: file.path, text: initial.text, loaded };
    },
    close: async () => { closed = true; },
  };
}

const lockRoles = new Set(['writer', 'viewer', 'build', 'task-build', 'sketch-create']);
const maxLockBytes = 4096;
const lockGraceMs = 5000;
const isoTimestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u;

async function readLockInfo(io, lockPath, checkParents) {
  await checkParents?.();
  const link = await io.lstat(lockPath);
  if (!link.isFile() || link.isSymbolicLink() || link.nlink !== 1 || link.size > maxLockBytes) return;
  const handle = await io.open(lockPath, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.nlink !== 1 || stamp(stat) !== stamp(link)) return;
    const bytes = Buffer.alloc(stat.size);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) return;
      offset += bytesRead;
    }
    const named = await io.lstat(lockPath);
    if (named.nlink !== 1 || stamp(named) !== stamp(stat)) return;
    await checkParents?.();

    let parsed;
    try { parsed = JSON.parse(bytes.toString('utf8')); }
    catch { /* Unreadable metadata still leaves the document locked. */ }
    const pid = Number.isInteger(parsed?.pid) && parsed.pid > 0 && parsed.pid <= 0x7fffffff ? parsed.pid : undefined;
    const role = lockRoles.has(parsed?.role) ? parsed.role : undefined;
    const timestamp = parsed?.createdAt;
    const time = typeof timestamp === 'string' && isoTimestamp.test(timestamp) ? Date.parse(timestamp) : NaN;
    const createdAt = Number.isFinite(time) ? new Date(time).toISOString() : stat.mtime.toISOString();
    const host = parsed?.host;
    const local = host === undefined || host === '' || host === os.hostname();
    let stale = false;
    if (pid !== undefined && local && Date.now() - stat.mtimeMs >= lockGraceMs) {
      try { process.kill(pid, 0); }
      catch (error) { stale = error.code === 'ESRCH'; }
    }
    return { pid, role, createdAt, stale };
  } finally { await handle.close(); }
}

// Builders and editors must reserve the same file, including its first publication.
export async function acquireDocumentLock(filename, { io = fs, checkParents, role = 'writer' } = {}) {
  if (!lockRoles.has(role)) throw new TypeError(`Unsupported document lock role: ${String(role)}`);
  await checkParents?.();
  const lockPath = path.join(path.dirname(filename), `.${path.basename(filename)}.locus-map.lock`);
  let handle;
  try { handle = await io.open(lockPath, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o600); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    const failure = new DocumentError('DOCUMENT_LOCKED', `The document is already open for writing. Close its view or finish the active build: ${lockPath}`);
    failure.lock = await readLockInfo(io, lockPath, checkParents).catch(() => undefined);
    throw failure;
  }
  let token;
  const owned = async () => {
    await checkParents?.();
    const current = await io.lstat(lockPath).catch(error => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    return current?.isFile() && identity(current) === token;
  };
  const release = async () => { if (await owned()) await io.unlink(lockPath); };
  try {
    try {
      token = identity(await handle.stat());
      await handle.writeFile(JSON.stringify({
        pid: process.pid, owner: randomUUID(), path: filename, host: os.hostname(), role, createdAt: new Date().toISOString(),
      }));
    }
    finally { await handle.close(); }
  } catch (error) { if (token) await release(); throw error; }
  return { release, async check() {
    if (!await owned()) fail('DOCUMENT_LOCKED', 'This writer has lost its document lock.');
  } };
}

export async function openLocalDocument({ filePath, readOnly = false, io = fs, projectFile, modelId, role = 'viewer' }) {
  const file = projectFile ?? await openStableDocumentFile({ filePath, io });
  let original;
  function checkModel(loaded) {
    if (modelId !== undefined && loaded.model.id !== modelId) fail('MODEL_ID_MISMATCH', 'The document model does not match the project catalog.');
  }
  return openDocumentWriter(file, {
    readOnly, io, projectFile, role,
    async load(text, { opening, identity: nextIdentity, previousIdentity }) {
      const loaded = await loadChainBundle(text);
      if (opening || (projectFile && modelId !== undefined)) {
        checkModel(loaded);
        original = loaded;
      } else if (!projectFile && nextIdentity === previousIdentity
        && loaded.model.id === original.model.id && loaded.chain.rootViewId === original.chain.rootViewId) {
        original = loaded;
      } else await requireSameDocument(original, loaded);
      return loaded.bundle;
    },
    async prepare(text) {
      const candidate = await loadChainBundle(text);
      await requireSameDocument(original, candidate);
      return candidate.bundle;
    },
  });
}

export function openSketchWriter(file, lock, io = fs) {
  return openDocumentWriter(file, {
    projectFile: file, io, readOnly: false, load: loadSketch, prepare: loadSketch, lock, role: 'viewer',
  });
}

/** One file owner. The queue and revisions protect its clients;
 * rename does not isolate from an uncoordinated external writer. */
async function openDocumentWriter(file, { readOnly, io, projectFile, load, prepare, lock, role }) {
  const filename = file.path, directory = file.directory, readStable = file.read;
  let closed = false;
  let closing = false;
  let queue = Promise.resolve();
  let currentState;

  const serial = operation => {
    if (closing) return Promise.reject(new DocumentError('OWNER_CLOSED', 'The document view is closing.'));
    const next = queue.then(() => {
      if (closed) fail('OWNER_CLOSED', 'The document view is already closed.');
      return operation();
    });
    queue = next.catch(() => {});
    return next;
  };
  const checkPermissions = async state => {
    const parent = await io.stat(directory);
    if (!(state.mode & 0o222) || !(parent.mode & 0o222)) fail('READ_ONLY', 'The file or directory is read-only.');
    await io.access(filename, constants.W_OK);
    await io.access(directory, constants.W_OK);
  };
  const checkWritable = async state => {
    await checkPermissions(state);
    if (!lock) fail('DOCUMENT_LOCKED', 'This view has no write permission.');
    await lock.check();
  };
  const packet = () => ({ path: filename, revision: currentState.revision, readOnly, bundle: currentState.bundle });

  try {
    if (!readOnly) {
      if (projectFile) {
        await checkPermissions(await readStable());
        await file.checkParents();
      }
      lock ??= await acquireDocumentLock(filename, { io, checkParents: projectFile && file.checkParents, role });
    }
    const initial = await readStable();
    const bundle = await load(initial.text, { opening: true });
    currentState = { ...initial, bundle, revision: randomUUID() };
  } catch (error) {
    await lock?.release();
    throw error;
  }

  return {
    path: filename,
    readOnly,
    observedVersion: () => ({ stamp: currentState.stamp, revision: currentState.revision }),
    read: ({ requireWrite = false } = {}) => serial(async () => {
      const next = await readStable();
      if (requireWrite) await checkWritable(next);
      if (next.stamp !== currentState.stamp || next.text !== currentState.text) {
        // Explicit disk reads may adopt an admitted rebuild. Save still checks its acknowledged revision.
        const bundle = await load(next.text, { identity: next.identity, previousIdentity: currentState.identity });
        currentState = { ...next, bundle, revision: randomUUID() };
      }
      return packet();
    }),
    save: ({ revision, text }) => serial(async () => {
      if (readOnly) fail('READ_ONLY', 'The view is open read-only.');
      if (revision !== currentState.revision) fail('DOCUMENT_CHANGED', 'The file has already been changed by another window; open it again.');
      const before = await readStable();
      if (before.stamp !== currentState.stamp || before.text !== currentState.text) fail('DOCUMENT_CHANGED', 'The file was changed outside this window; open it again.');
      if (typeof text !== 'string' || Buffer.byteLength(text) > BUNDLE_LIMITS.bundleBytes) fail('INVALID_DOCUMENT', 'Document size exceeded.');
      const candidate = await prepare(text);
      const serialized = canonicalJson(candidate);
      const operationId = randomUUID();
      const temp = path.join(directory, `.${path.basename(filename)}.${operationId}.tmp`);
      const backup = path.join(directory, `.${path.basename(filename)}.previous-${operationId}`);
      let replaced = false;
      let replacementAttempted = false;
      let uncertain = false;
      let tempCreated = false;
      let backupCreated = false;
      let replacementIdentity;
      try {
        await checkWritable(before);
        const handle = await io.open(temp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, before.mode & 0o777);
        tempCreated = true;
        try {
          if (projectFile) replacementIdentity = identity(await handle.stat());
          await handle.writeFile(serialized);
          await handle.chmod(before.mode & 0o777);
          await handle.sync();
        }
        finally { await handle.close(); }
        if (projectFile) await file.checkParents();
        const previous = await io.open(backup, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o600);
        backupCreated = true;
        try { await previous.writeFile(before.text); await previous.sync(); }
        finally { await previous.close(); }
        const final = await readStable();
        if (final.stamp !== before.stamp || final.text !== before.text) fail('DOCUMENT_CHANGED', 'The file was changed before writing; open it again.');
        await checkWritable(final);
        if (projectFile) {
          const staged = await io.lstat(temp);
          if (!staged.isFile() || staged.nlink !== 1 || identity(staged) !== replacementIdentity) {
            fail('DOCUMENT_CHANGED', 'The prepared replacement changed before writing.');
          }
          await file.checkParents();
        }
        replacementAttempted = true;
        await io.rename(temp, filename);
        replaced = true;
        tempCreated = false;
        if (projectFile) file.acceptReplacement(replacementIdentity, true);
        const saved = await readStable();
        if (saved.text !== serialized) throw new Error('The file content after writing did not match the sent snapshot.');
        currentState = { ...saved, bundle: candidate, revision: randomUUID() };
        return { ...packet(), outcome: 'confirmed', backupPath: backup };
      } catch (error) {
        uncertain = replaced;
        if (replacementAttempted && !replaced) {
          // Some file transports can lose the confirmation of the replacement
          // itself. Only rereading the prior state proves failure.
          if (projectFile) file.acceptReplacement(replacementIdentity, false);
          const observed = await readStable().catch(() => null);
          uncertain = !observed || observed.stamp !== before.stamp || observed.text !== before.text;
          if (!uncertain && projectFile) file.acceptReplacement(undefined, false);
        }
        if (uncertain) throw new DocumentError('SAVE_UNCONFIRMED', `Write confirmation not received: ${error.message}`, 'unknown');
        if (!error.outcome) error.outcome = 'rejected';
        throw error;
      } finally {
        try {
          if (projectFile && (tempCreated || (backupCreated && !replaced && !uncertain))) await file.checkParents();
          if (tempCreated) await io.unlink(temp).catch(error => { if (error.code !== 'ENOENT') throw error; });
          if (backupCreated && !replaced && !uncertain) await io.unlink(backup);
        } catch (error) {
          throw new DocumentError('CLEANUP_FAILED', `Could not remove the temporary resource: ${error.message}`,
            replaced || uncertain ? 'unknown' : 'rejected');
        }
      }
    }),
    close: async () => {
      closing = true;
      await queue;
      closed = true;
      await lock?.release();
    },
  };
}
