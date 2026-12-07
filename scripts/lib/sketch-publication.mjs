import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DocumentError, acquireDocumentLock, openStableDocumentFile, openSketchWriter } from '../../src/bundle/localDocument.mjs';
import { canonicalJson } from '../../src/bundle/safety.js';
import { isSketchPath, loadSketch } from '../../src/bundle/sketch.js';
import { beginSketchRevision } from '../../src/bundle/sketchRevisions.mjs';

const collision = () => new DocumentError('NAME_CONFLICT', 'A drawing with that name already exists. Choose a different name.');
const unconfirmed = cause => new DocumentError('SKETCH_CREATE_UNCONFIRMED',
  'The drawing may have been created. Check the saved drawing before retrying. Your edits are still open.', 'unknown', { cause });

/** Publish once, then transfer the file and its lock only with matching readback. */
export async function publishSketch({ library, map, text, check, io = fs, kind = 'saved', source }) {
  if (!isSketchPath(map) || path.basename(map) !== map) {
    throw new DocumentError('INVALID_PATH', 'Choose a portable sketch filename in the library directory.');
  }
  const serialized = canonicalJson(loadSketch(text));
  await check(true);
  if (!((await io.stat(library.path)).mode & 0o222)) throw new DocumentError('READ_ONLY', 'The library is read-only.');
  await io.access(library.path, constants.W_OK);
  const filename = path.join(library.path, map);
  const parentCheck = () => check(false);
  const lock = await acquireDocumentLock(filename, { io, checkParents: parentCheck, role: 'sketch-create' }).catch(error => {
    if (error.code === 'DOCUMENT_LOCKED') throw collision();
    throw error;
  });
  const temp = path.join(library.path, '.sketch-' + randomUUID() + '.tmp');
  let staged = false;
  let mayBePublished = false;
  let writer;
  let transferred = false;
  let archived;
  try {
    try {
      await lock.check();
      const existing = await io.lstat(filename).catch(error => {
        if (error.code !== 'ENOENT') throw error;
        return null;
      });
      if (existing) throw collision();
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
      await parentCheck();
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
            await parentCheck();
            await io.unlink(temp);
          }
        }
      } finally {
        if (!transferred) {
          if (writer) await writer.close();
          else await lock.release();
        }
      }
    }
  } catch (error) {
    if (mayBePublished) throw unconfirmed(error);
    throw error;
  }
}
