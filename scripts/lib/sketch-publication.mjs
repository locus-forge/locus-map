import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DocumentError, acquireDocumentLock, openStableDocumentFile, openSketchWriter } from '../../src/bundle/localDocument.mjs';
import { canonicalJson } from '../../src/bundle/safety.js';
import { isSketchPath, loadSketch } from '../../src/bundle/sketch.js';
import { beginSketchRevision } from '../../src/bundle/sketchRevisions.mjs';

const collision = () => new DocumentError('NAME_CONFLICT', 'A drawing or topic with that name already exists. Choose a different name.');
const unconfirmed = cause => new DocumentError('SKETCH_CREATE_UNCONFIRMED',
  'The drawing may have been created. Check the saved drawing before retrying. Your edits are still open.', 'unknown', { cause });
const RESERVED_DIRS = new Set([
  'archive', 'artifacts', 'builds', 'materials', 'source', 'helpers', 'data',
  'preflight', 'viewer-check',
]);
const isReservedDir = segment => RESERVED_DIRS.has(segment.toLowerCase()) || /^build-\d+$/iu.test(segment);

async function ensureNestedParents({ library, dirParts, check, io }) {
  const created = [];
  const verified = [];
  let current = library.path;
  try {
    for (const segment of dirParts) {
      if (!segment || segment.startsWith('.') || segment === '.' || segment === '..' || isReservedDir(segment)) {
        throw new DocumentError('INVALID_PATH', 'Choose a portable drawing topic path in the library directory.');
      }
      await check(false);
      current = path.join(current, segment);
      const stat = await io.lstat(current).catch(error => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
      if (!stat) {
        try {
          await io.mkdir(current, { mode: 0o700 });
          created.push(current);
        } catch (error) {
          if (error.code !== 'EEXIST') throw error;
        }
        const createdStat = await io.lstat(current);
        if (!createdStat.isDirectory()) throw new DocumentError('INVALID_PATH', 'The drawing topic path must be a regular directory.');
        verified.push({ path: current, identity: `${createdStat.dev}:${createdStat.ino}` });
      } else {
        if (!stat.isDirectory()) throw new DocumentError('INVALID_PATH', 'The drawing topic path must be a regular directory.');
        verified.push({ path: current, identity: `${stat.dev}:${stat.ino}` });
      }
    }
  } catch (error) {
    for (let i = created.length - 1; i >= 0; i--) await io.rmdir(created[i]).catch(() => {});
    throw error;
  }
  const verifyParents = async () => {
    await check(false);
    for (const item of verified) {
      const stat = await io.lstat(item.path);
      if (!stat.isDirectory() || `${stat.dev}:${stat.ino}` !== item.identity) {
        throw new DocumentError('DOCUMENT_CHANGED', 'The drawing topic directory changed during creation.');
      }
    }
  };
  return { targetDir: current, created, verifyParents };
}

/** Publish once, then transfer the file and its lock only with matching readback. */
export async function publishSketch({ library, map, text, check, io = fs, kind = 'saved', source }) {
  const parts = typeof map === 'string' ? map.split('/') : [];
  const leaf = parts.at(-1) ?? '';
  const stem = leaf.endsWith('.excalidraw') ? leaf.slice(0, -'.excalidraw'.length) : '';
  const dirParts = parts.slice(0, -1);
  if (!isSketchPath(map) || parts.length > 8 || (dirParts.length > 0 && dirParts.at(-1) !== stem)) {
    throw new DocumentError('INVALID_PATH', 'Choose a portable namesake drawing path in the library directory.');
  }
  const serialized = canonicalJson(loadSketch(text));
  await check(true);
  if (!((await io.stat(library.path)).mode & 0o222)) throw new DocumentError('READ_ONLY', 'The library is read-only.');
  await io.access(library.path, constants.W_OK);

  const { targetDir, created, verifyParents } = dirParts.length
    ? await ensureNestedParents({ library, dirParts, check, io })
    : { targetDir: library.path, created: [], verifyParents: () => check(false) };

  const cleanupCreatedDirs = async () => {
    for (let i = created.length - 1; i >= 0; i--) {
      await io.rmdir(created[i]).catch(() => {});
    }
  };

  if (dirParts.length) {
    if (!((await io.stat(targetDir)).mode & 0o222)) {
      await cleanupCreatedDirs();
      throw new DocumentError('READ_ONLY', 'The drawing directory is read-only.');
    }
    await io.access(targetDir, constants.W_OK);
  }

  const filename = path.join(targetDir, leaf);
  let lock;
  try {
    lock = await acquireDocumentLock(filename, { io, checkParents: verifyParents, role: 'sketch-create' }).catch(error => {
      if (error.code === 'DOCUMENT_LOCKED') throw collision();
      throw error;
    });
  } catch (error) {
    await cleanupCreatedDirs();
    throw error;
  }

  const temp = path.join(targetDir, '.sketch-' + randomUUID() + '.tmp');
  let staged = false;
  let mayBePublished = false;
  let writer;
  let transferred = false;
  let archived;
  try {
    try {
      await lock.check();
      for (const candidate of [leaf, `${stem}.locus-map.json`, `${stem}.mjs`, `${stem}.puml`]) {
        const existing = await io.lstat(path.join(targetDir, candidate)).catch(error => {
          if (error.code !== 'ENOENT') throw error;
          return null;
        });
        if (existing) throw collision();
      }
      const handle = await io.open(temp, 'wx', 0o600);
      staged = true;
      try { await handle.writeFile(serialized); await handle.sync(); }
      finally { await handle.close(); }
      archived = await beginSketchRevision({ filePath: filename, text: serialized, kind, source, io, checkParents: lock.check });
      await archived.check();
      await lock.check();
      mayBePublished = true;
      await io.link(temp, filename).catch(error => {
        if (error.code === 'EEXIST') {
          mayBePublished = false;
          throw collision();
        }
        throw error;
      });
      await verifyParents();
      await io.unlink(temp);
      staged = false;
      const file = await openStableDocumentFile({ filePath: filename, projectRoot: library, io });
      writer = await openSketchWriter(file, lock, io);
      const saved = await writer.read({ requireWrite: true });
      if (canonicalJson(saved.bundle) !== serialized) throw new Error('The published drawing changed before acknowledgement.');
      await archived.confirm();
      transferred = true;
      return { file, writer, saved };
    } finally {
      try {
        try {
          if (!mayBePublished) await archived?.discard();
        } finally {
          if (staged) {
            await verifyParents();
            await io.unlink(temp);
          }
        }
      } finally {
        if (!transferred) {
          if (writer) await writer.close();
          else await lock.release();
          if (!mayBePublished) await cleanupCreatedDirs();
        }
      }
    }
  } catch (error) {
    if (mayBePublished) throw unconfirmed(error);
    throw error;
  }
}
