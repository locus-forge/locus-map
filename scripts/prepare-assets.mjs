import { constants } from 'node:fs';
import { copyFile, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, stat } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { basename, dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { prepareLayoutAssets } from '@locus-forge/locus-draw/graph-layout/prepare-assets';
const root = new URL('../', import.meta.url);

async function existingPath(path) {
  try { return await lstat(path); }
  catch (error) { if (error.code === 'ENOENT') return undefined; throw error; }
}

// Every Vite start in one checkout prepares the same public files, so parallel servers and builds overlap here.
function acceptConcurrentCreation(error) { if (error.code !== 'EEXIST') throw error; }

/** Copies wait beside public: same filesystem for rename, but outside what Vite serves and copies into dist. */
function publicStaging(publicRoot) {
  let created;
  return {
    path: () => created ??= mkdtemp(join(dirname(publicRoot), '.locus-map-public-staging-')),
    remove: async () => {
      const path = await created?.catch(() => undefined);
      if (path) await rm(path, { recursive: true, force: true });
    },
  };
}

/** Leave identical bytes untouched; otherwise rename a complete copy over the target, never unlink it first. */
async function publishFile(source, target, staging) {
  const current = await existingPath(target);
  if (current?.isFile() && current.size === (await stat(source)).size
    && (await readFile(source)).equals(await readFile(target))) return;
  const staged = join(await staging.path(), randomUUID());
  await copyFile(source, staged, constants.COPYFILE_EXCL);
  await rename(staged, target);
}

async function generatedDirectory(path) {
  await mkdir(path).catch(acceptConcurrentCreation);
  if (!(await lstat(path)).isDirectory()) throw new Error(`Refusing a linked or non-directory generated destination: ${basename(path)}`);
}

async function publishTree(source, target, staging) {
  await generatedDirectory(target);
  // Settle every sibling before failing, so staging is never removed under an unfinished copy.
  const outcomes = await Promise.allSettled((await readdir(source, { withFileTypes: true })).map(entry => (entry.isDirectory() ? publishTree : publishFile)(
    join(source, entry.name), join(target, entry.name), staging)));
  const failure = outcomes.find(outcome => outcome.status === 'rejected');
  if (failure) throw failure.reason;
}

/** Refresh only ordinary generated files inside an unlinked public directory. */
export async function refreshLayoutAssets(publicDirectory) {
  const publicRoot = resolve(publicDirectory);
  const publicState = await existingPath(publicRoot);
  if (!publicState?.isDirectory() || publicState.isSymbolicLink()
    || await realpath(publicRoot) !== publicRoot) {
    throw new Error('Layout assets require an existing public directory without symbolic links.');
  }
  const destination = join(publicRoot, 'layout-runtime');
  const state = await existingPath(destination);
  if (state && (!state.isDirectory() || state.isSymbolicLink())) {
    throw new Error('Refusing a linked or non-directory layout-runtime destination.');
  }
  const staging = await mkdtemp(join(tmpdir(), 'locus-map-layout-assets-')), publication = publicStaging(publicRoot);
  try {
    const prepared = await prepareLayoutAssets(join(staging, 'runtime'));
    for (const name of prepared.assets) {
      const target = await existingPath(join(destination, name));
      if (target && (!target.isFile() || target.isSymbolicLink() || target.nlink !== 1)) {
        throw new Error(`Refusing a linked or non-file layout asset: ${name}`);
      }
    }
    if (!state) await mkdir(destination).catch(acceptConcurrentCreation);
    if (await realpath(destination) !== destination) throw new Error('Layout asset destination changed to a symbolic link.');
    for (const name of prepared.assets) await publishFile(join(prepared.destination, name), join(destination, name), publication);
  } finally {
    try { await rm(staging, { recursive: true, force: true }); }
    finally { await publication.remove(); }
  }
}

/** Map owns deployment destinations; the library owns peer asset resolution.
 * The default destination is the checkout's ignored public/; a map build passes its own temporary directory. */
export async function prepareAssets(destination = fileURLToPath(new URL('public/', root))) {
  const publicDirectory = resolve(destination);
  if (!await existingPath(publicDirectory)) {
    const parent = dirname(publicDirectory);
    const state = await existingPath(parent);
    if (!state?.isDirectory() || state.isSymbolicLink() || await realpath(parent) !== parent) {
      throw new Error('Creating public requires an existing parent directory without symbolic links.');
    }
    // Create only this generated directory, after checking its entire parent path.
    await mkdir(publicDirectory).catch(acceptConcurrentCreation);
  }
  await refreshLayoutAssets(publicDirectory);
  const publication = publicStaging(publicDirectory);
  try {
    // Follow the package Node actually resolves, including a hoisted npm install.
    const rendererEntry = fileURLToPath(import.meta.resolve('@excalidraw/excalidraw'));
    await publishTree(join(dirname(rendererEntry), '../prod/fonts'), join(publicDirectory, 'fonts'), publication);
    await generatedDirectory(join(publicDirectory, 'licenses'));
    for (const name of ['libavoid-js-LGPL-2.1.txt', 'wasm-graphviz-Apache-2.0.txt', 'locus-draw-MIT.txt',
      'commonmark-BSD-2-Clause.txt', 'entities-BSD-2-Clause.txt', 'mdurl-MIT.txt', 'markdown-reading-notices.txt']) {
      await publishFile(fileURLToPath(new URL(`licenses/${name}`, root)), join(publicDirectory, 'licenses', name), publication);
    }
  } finally {
    await publication.remove();
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) await prepareAssets();
