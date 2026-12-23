import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DocumentError } from '../../src/bundle/localDocument.mjs';

export async function directoryIdentity(directory) {
  const stat = await fs.lstat(directory);
  if (!stat.isDirectory()) throw new DocumentError('INVALID_PROJECT', 'The project directory must be a regular directory.');
  return `${stat.dev}:${stat.ino}`;
}

export async function captureDirectory(directory, resolveAlias = true) {
  const canonical = resolveAlias ? await fs.realpath(directory).catch(() => directory) : directory;
  try { return { path: canonical, identity: await directoryIdentity(canonical) }; }
  catch (error) { return { path: canonical, identity: null, missing: error.code === 'ENOENT' }; }
}

// Use the parent for original files only. Resolve parent aliases such as macOS
// /var, but never follow a link in place of the .locus-map directory itself.
export async function inferLibraryOriginalsRoot(folder, registeredLibrary) {
  if (path.basename(folder) !== '.locus-map') return null;
  const parent = await fs.realpath(path.dirname(folder)).catch(() => null);
  if (!parent || path.dirname(parent) === parent) return null;
  const home = await fs.realpath(os.homedir()).catch(() => null);
  if (!home || parent === home) return null;
  const personalPath = path.join(home, '.locus-map', 'maps');
  const personal = await fs.realpath(personalPath).catch(() => personalPath);
  const library = await captureDirectory(path.join(parent, '.locus-map'), false);
  if (!library.identity || library.path === personal || library.path.startsWith(personal + path.sep)) return null;
  if (registeredLibrary && (registeredLibrary.path !== library.path || registeredLibrary.identity !== library.identity)) return null;
  const root = await captureDirectory(parent, false);
  return root.identity ? root : null;
}

export async function bindPersonalLibrary(home) {
  const root = await fs.realpath(home);
  const filename = path.join(root, '.locus-map', 'maps');
  const library = await captureDirectory(filename, false);
  if (library.identity) return library;
  const parent = await captureDirectory(path.dirname(filename), false);
  if (!library.missing || (!parent.identity && !parent.missing)) return library;
  const rootIdentity = await directoryIdentity(root);
  let opening = Promise.resolve();
  async function admit(create) {
    if (!library.missing) return;
    await checkIdentity(root, rootIdentity);
    if (parent.missing) {
      if (create) await mkdirOnce(parent.path);
      const current = await captureDirectory(parent.path, false);
      if (current.missing && !create) return;
      if (!current.identity) throw unavailable();
      Object.assign(parent, current, { missing: false });
    }
    await checkIdentity(parent.path, parent.identity);
    if (create) await mkdirOnce(library.path);
    const current = await captureDirectory(library.path, false);
    if (current.missing && !create) return;
    if (!current.identity || (library.identity && current.identity !== library.identity)) throw unavailable();
    await checkIdentity(parent.path, parent.identity);
    Object.assign(library, current, { missing: false });
  }
  library.admitMissing = create => {
    const next = opening.then(() => admit(create));
    opening = next.catch(() => {});
    return next;
  };
  return library;
}

async function mkdirOnce(directory) {
  try { await fs.mkdir(directory, { mode: 0o700 }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
}

const unavailable = () => new DocumentError('PROJECT_UNAVAILABLE', 'This project directory is unavailable or changed. Restart the viewer to reconnect it.');

async function checkIdentity(directory, expected) {
  if (!expected || await fs.realpath(directory).catch(() => null) !== directory
    || await directoryIdentity(directory).catch(() => null) !== expected) throw unavailable();
}

export async function checkLibraryDirectory(library, root, create = false) {
  if (root) await checkIdentity(root.path, root.identity);
  if (library.missing && library.admitMissing) await library.admitMissing(create);
  if (library.missing && !create) {
    if ((root || library.admitMissing) && (await captureDirectory(library.path, false)).missing) return;
    throw unavailable();
  }
  if (library.missing) throw new DocumentError('DOCUMENT_MISSING', 'Create the registered library folder and restart the viewer before saving here.');
  await checkIdentity(library.path, library.identity);
}
