import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { isPortablePath } from '../contract/safety.js';
import { BUNDLE_LIMITS } from './safety.js';
import { isSketchPath, loadSketch } from './sketch.js';
import { fail, identity, stamp, openStableDocumentFile } from './stableDocumentFile.mjs';

const entryName = /^([1-9]\d*)\.(observed|saved|generated)(?:-from-([1-9]\d*))?(\.pending)?$/u;
const sceneName = 'scene.excalidraw';
const sourceName = 'source.json';
const validVersion = number => Number.isSafeInteger(number) && number > 0;
export const isSketchRevisionSource = source => typeof source === 'string' && source.length <= 512
  && isPortablePath(source.replace(/^(?:\.\.\/)+/u, ''));
const missingFile = error => {
  if (error.code !== 'ENOENT') throw error;
  return null;
};

async function captureDirectory(io, directory, checkAbove) {
  await checkAbove?.();
  const initial = await io.lstat(directory);
  if (!initial.isDirectory() || await io.realpath(directory) !== directory) {
    fail('INVALID_PATH', 'Sketch history must be in a regular directory reached without symbolic links.');
  }
  const expected = identity(initial);
  return {
    path: directory, identity: expected,
    async check() {
      await checkAbove?.();
      const current = await io.lstat(directory);
      if (!current.isDirectory() || identity(current) !== expected || await io.realpath(directory) !== directory) {
        fail('DOCUMENT_CHANGED', 'The sketch history directory was replaced.');
      }
    },
  };
}

async function syncDirectory(io, directory) {
  await directory.check();
  const handle = await io.open(directory.path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_DIRECTORY);
  try {
    if (identity(await handle.stat()) !== directory.identity) fail('DOCUMENT_CHANGED', 'The sketch history directory was replaced.');
    await handle.sync();
  } finally { await handle.close(); }
  await directory.check();
}

async function openHistory({ filePath, io, create = false, checkParents }) {
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath)
    || path.resolve(filePath) !== filePath || !isSketchPath(path.basename(filePath))) {
    fail('INVALID_PATH', 'An absolute native sketch file path is required.');
  }
  const parent = await captureDirectory(io, path.dirname(filePath), checkParents);
  const directory = path.join(parent.path, `.${path.basename(filePath)}.locus-map-revisions`);
  if (create) {
    await parent.check();
    const published = await io.lstat(filePath).catch(missingFile);
    if (published && (!published.isFile() || published.nlink !== 1)) {
      fail('INVALID_PATH', 'A native sketch must be a regular file, not a link.');
    }
    try { await io.mkdir(directory, { mode: 0o700 }); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  const root = await captureDirectory(io, directory, parent.check).catch(error => {
    if (create) throw error;
    return missingFile(error);
  });
  if (create) await syncDirectory(io, parent);
  return root && { root, parent, io };
}

async function list(history) {
  const { io, root } = history;
  await root.check();
  const rows = [];
  for (const name of await io.readdir(root.path)) {
    const match = entryName.exec(name);
    if (!match) continue;
    const [, number, kind, parent, pending] = match;
    const version = Number(number);
    const parentVersion = parent ? Number(parent) : null;
    if (!validVersion(version) || (parent && (!validVersion(parentVersion) || parentVersion >= version))
      || (kind === 'observed' && (parent || pending))) {
      fail('INVALID_REVISION', 'The sketch history contains an invalid revision name.');
    }
    const directory = path.join(root.path, name);
    rows.push({ version, parent: parentVersion, kind, status: pending ? 'pending' : 'confirmed', path: path.join(directory, sceneName) });
  }
  rows.sort((a, b) => a.version - b.version);
  for (const [index, row] of rows.entries()) {
    if (row.version !== index + 1) fail('INVALID_REVISION', 'The sketch history contains missing or duplicate revisions.');
    const directory = await captureDirectory(io, path.dirname(row.path), root.check);
    await checkFile(io, row.path);
    await directory.check();
    if (row.kind !== 'generated') continue;
    const source = await readHistoryFile(io, directory, sourceName, 4096).catch(missingFile);
    if (source === null) continue;
    try { row.source = JSON.parse(source); }
    catch { fail('INVALID_REVISION', 'Invalid sketch source reference.'); }
    if (!isSketchRevisionSource(row.source)) fail('INVALID_REVISION', 'Invalid sketch source reference.');
  }
  await root.check();
  return rows;
}

async function readHistoryFile(io, directory, name, maxBytes) {
  await directory.check();
  const file = await openStableDocumentFile({
    filePath: path.join(directory.path, name), projectRoot: directory, io, maxBytes,
  });
  const { text } = await file.read();
  await directory.check();
  return text;
}

async function readSnapshot(history, row) {
  const { io, root } = history;
  const directory = await captureDirectory(io, path.dirname(row.path), root.check);
  const text = await readHistoryFile(io, directory, sceneName);
  loadSketch(text);
  return text;
}

// A read-only caller can race the rename or discard of a pending revision.
async function inspectHistory(filePath, io, inspect) {
  const history = await openHistory({ filePath, io });
  try { return await inspect(history); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return inspect(history);
  }
}

/** Ordered immutable snapshots, including any save with an uncertain outcome. */
export async function listSketchRevisions({ filePath, io = fs }) {
  return inspectHistory(filePath, io, history => history ? list(history) : []);
}

/** Read exact UTF-8 scene bytes by revision number, even if the publication is gone. */
export async function readSketchRevision({ filePath, version, io = fs }) {
  if (!validVersion(version)) fail('INVALID_REVISION', 'A positive sketch revision number is required.');
  return inspectHistory(filePath, io, async history => {
    const row = history && (await list(history))[version - 1];
    if (!row) fail('REVISION_NOT_FOUND', `Sketch revision ${version} was not found.`);
    return { ...row, text: await readSnapshot(history, row) };
  });
}

async function checkFile(io, filename, expected) {
  const current = await io.lstat(filename);
  if (!current.isFile() || current.nlink !== 1 || current.size > BUNDLE_LIMITS.bundleBytes
    || (expected && stamp(current) !== expected)) {
    fail('INVALID_REVISION', 'A sketch revision must be a bounded regular file, not a link or replacement.');
  }
}

async function currentRevision(history, rows, text) {
  // Any save after the last confirmed publication could have reached disk.
  for (let index = rows.length - 1; index >= 0; index--) {
    const row = rows[index];
    if (await readSnapshot(history, row) === text) return row;
    if (row.status === 'confirmed') break;
  }
  return null;
}

/** Follow actual revision links to a confirmed generation, if the selected version is known. */
export async function findSketchGeneratedBase({ filePath, text, version, io = fs }) {
  if (version !== undefined && !validVersion(version)) fail('INVALID_REVISION', 'A positive sketch revision number is required.');
  return inspectHistory(filePath, io, async history => {
    if (!history) return null;
    const rows = await list(history);
    let row;
    if (version === undefined) row = await currentRevision(history, rows, text);
    else {
      row = rows[version - 1];
      if (row && text !== undefined && await readSnapshot(history, row) !== text) return null;
    }
    while (row && (row.kind !== 'generated' || row.status !== 'confirmed')) {
      row = row.parent === null ? null : rows[row.parent - 1];
    }
    return row ?? null;
  });
}

async function checkSnapshot(history, filename, expected) {
  const { io, root } = history;
  const directory = await captureDirectory(io, filename, root.check);
  if (directory.identity !== expected.identity) fail('DOCUMENT_CHANGED', 'The prepared sketch revision was replaced.');
  for (const [name, value] of Object.entries(expected.files)) await checkFile(io, path.join(filename, name), value);
  await directory.check();
}

async function moveSnapshot(history, from, to, expected) {
  const { io, root } = history;
  await checkSnapshot(history, from, expected);
  if (await io.lstat(to).catch(missingFile)) fail('DOCUMENT_CHANGED', 'The sketch revision already exists.');
  await io.rename(from, to);
  await checkSnapshot(history, to, expected);
  await syncDirectory(io, root);
}

async function writeFile(io, filename, text) {
  const handle = await io.open(filename, 'wx', 0o600);
  try {
    await handle.writeFile(text);
    await handle.sync();
    return stamp(await handle.stat());
  } finally { await handle.close(); }
}

async function removeSnapshot(history, directory, expectedIdentity) {
  const { io, root } = history;
  const current = await captureDirectory(io, directory, root.check).catch(missingFile);
  if (!current) return;
  if (current.identity !== expectedIdentity) fail('DOCUMENT_CHANGED', 'The temporary sketch revision was replaced.');
  for (const name of [sceneName, sourceName]) {
    await current.check();
    await io.unlink(path.join(directory, name)).catch(missingFile);
  }
  await current.check();
  await io.rmdir(directory);
}

async function writeSnapshot(history, filename, text, source) {
  const { io, root } = history;
  if (Buffer.byteLength(text) > BUNDLE_LIMITS.bundleBytes) fail('INVALID_DOCUMENT', 'Document size exceeded.');
  const temporary = path.join(root.path, `.revision-${randomUUID()}`);
  await root.check();
  await io.mkdir(temporary, { mode: 0o700 });
  const directory = await captureDirectory(io, temporary, root.check);
  try {
    const files = { [sceneName]: await writeFile(io, path.join(temporary, sceneName), text) };
    if (source !== undefined) {
      await directory.check();
      files[sourceName] = await writeFile(io, path.join(temporary, sourceName), JSON.stringify(source));
    }
    await syncDirectory(io, directory);
    const expected = { identity: directory.identity, files };
    try {
      await moveSnapshot(history, temporary, filename, expected);
    } catch (error) {
      // A directory sync can fail after rename. Publication has not started yet.
      const staged = await io.lstat(filename).catch(missingFile);
      if (staged && identity(staged) === directory.identity) {
        await removeSnapshot(history, filename, directory.identity);
      }
      throw error;
    }
    return expected;
  } finally {
    await removeSnapshot(history, temporary, directory.identity);
  }
}

/** Called under the publication lock. Make the editable copy durable before touching the live file. */
export async function beginSketchRevision({ filePath, before, text, kind = 'saved', source, io = fs, checkParents }) {
  if (kind !== 'saved' && kind !== 'generated') throw new TypeError('Unsupported published sketch revision kind.');
  if (source !== undefined && (kind !== 'generated' || !isSketchRevisionSource(source))) {
    fail('INVALID_PATH', 'An explicit generated source must use a portable path relative to the sketch.');
  }
  const history = await openHistory({ filePath, io, create: true, checkParents });
  const rows = await list(history);
  let version = rows.at(-1)?.version ?? 0;
  let parent;
  if (before !== undefined) {
    parent = (await currentRevision(history, rows, before))?.version;
    if (parent === undefined) {
      parent = ++version;
      await writeSnapshot(history, path.join(history.root.path, `${parent}.observed`), before);
    }
  }
  const stem = `${version + 1}.${kind}${parent ? `-from-${parent}` : ''}`;
  const saved = path.join(history.root.path, stem);
  const pending = saved + '.pending';
  const expected = await writeSnapshot(history, pending, text, source);
  return {
    check: () => checkSnapshot(history, pending, expected),
    async confirm() {
      await syncDirectory(io, history.parent);
      await moveSnapshot(history, pending, saved, expected);
    },
    async discard() {
      const temporary = path.join(history.root.path, `.revision-${randomUUID()}`);
      await moveSnapshot(history, pending, temporary, expected);
      await removeSnapshot(history, temporary, expected.identity);
    },
  };
}
