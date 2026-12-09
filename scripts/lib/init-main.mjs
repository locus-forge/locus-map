import { randomUUID } from 'node:crypto';
import { link, lstat, mkdir, open, readFile, realpath, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { identity as fileIdentity } from '../../src/bundle/stableDocumentFile.mjs';
import { directoryIdentity } from './library-directory.mjs';

const TEMPLATE_PATH = fileURLToPath(new URL('../../skills/locus-map/assets/main-page.mjs', import.meta.url));
const SHELL_SAFE = /^[a-zA-Z0-9_./:=-]+$/;
const shellArg = value => (SHELL_SAFE.test(value) ? value : "'" + value.replaceAll("'", "'\"'\"'") + "'");
const DARWIN_SYSTEM_LINKS = new Set(['/var', '/tmp', '/etc']);
const DEFAULT_IO = { link, lstat, mkdir, open, readFile, realpath, rename, unlink };

const INIT_HELP = `Usage:
  locus-map init [main] [--dir DIR] [--force]

Create the default editable project main page template at <library>/main/main.mjs.
By default, targets <cwd>/.locus-map/main/main.mjs. Pass --dir DIR to target an
explicit library folder (such as ~/.locus-map/maps for Personal).
Refuses to overwrite an existing main/main.mjs unless --force is passed.`;

async function assertNoSymlinkAncestors(existingDir, io) {
  for (let current = existingDir; ; current = path.dirname(current)) {
    const stat = await io.lstat(current);
    if (stat.isSymbolicLink()) {
      if (process.platform === 'darwin' && DARWIN_SYSTEM_LINKS.has(current)) {
        if (current === path.dirname(current)) break;
        continue;
      }
      throw new Error(`Target directory "${existingDir}" must not traverse symbolic links.`);
    }
    if (!stat.isDirectory()) {
      throw new Error(`Target directory "${existingDir}" must be a regular directory without symbolic links.`);
    }
    if (current === path.dirname(current)) break;
  }
}

/**
 * Validate every existing ancestor along `targetPath` before creating any missing
 * descendant segments one by one, refusing symbolic links at every step.
 */
async function ensureSafeDirectoryTree(targetPath, io) {
  let cursor = path.resolve(targetPath);
  const missing = [];
  while (true) {
    const stat = await io.lstat(cursor).catch(error => (error.code === 'ENOENT' ? null : Promise.reject(error)));
    if (stat) {
      await assertNoSymlinkAncestors(cursor, io);
      break;
    }
    const parent = path.dirname(cursor);
    if (parent === cursor) {
      throw new Error(`Target directory "${targetPath}" has no existing ancestor directory.`);
    }
    missing.push(path.basename(cursor));
    cursor = parent;
  }

  let current = await io.realpath(cursor);
  const currentStat = await io.lstat(current);
  if (currentStat.isSymbolicLink() || !currentStat.isDirectory()) {
    throw new Error(`Target directory "${current}" must be a regular directory without symbolic links.`);
  }
  let currentId = await directoryIdentity(current);
  for (const segment of missing.reverse()) {
    const next = path.join(current, segment);
    if (await io.realpath(current) !== current || await directoryIdentity(current) !== currentId) {
      throw new Error(`Target directory "${current}" changed while preparing "${targetPath}".`);
    }
    try {
      await io.mkdir(next);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    const stat = await io.lstat(next);
    if (stat.isSymbolicLink() || !stat.isDirectory() || await io.realpath(next) !== next) {
      throw new Error(`Target directory "${next}" must be a regular directory without symbolic links.`);
    }
    current = next;
    currentId = await directoryIdentity(current);
  }
  return { path: current, identity: currentId };
}

export async function initMainPage({ cwd = process.cwd(), dir, force = false, io: customIo } = {}) {
  const io = customIo ? { ...DEFAULT_IO, ...customIo } : DEFAULT_IO;
  const realCwd = await io.realpath(path.resolve(cwd));
  const rawLibrary = dir ? path.resolve(realCwd, dir) : path.join(realCwd, '.locus-map');
  const library = await ensureSafeDirectoryTree(rawLibrary, io);
  const main = await ensureSafeDirectoryTree(path.join(library.path, 'main'), io);
  const targetFile = path.join(main.path, 'main.mjs');

  const checkDirectories = async () => {
    if (
      await io.realpath(library.path).catch(() => null) !== library.path
      || await directoryIdentity(library.path).catch(() => null) !== library.identity
      || await io.realpath(main.path).catch(() => null) !== main.path
      || await directoryIdentity(main.path).catch(() => null) !== main.identity
    ) {
      throw new Error('The target main directory changed during initialization.');
    }
  };

  await checkDirectories();
  const existing = await io.lstat(targetFile).catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  let existingId = null;
  if (existing) {
    if (!force) {
      throw new Error(`Refusing to overwrite existing "${targetFile}". Pass --force to replace it.`);
    }
    if (!existing.isFile() || existing.isSymbolicLink() || existing.nlink !== 1) {
      throw new Error(`Target "${targetFile}" must be a single-link regular file.`);
    }
    existingId = fileIdentity(existing);
  }

  const template = await io.readFile(TEMPLATE_PATH, 'utf8');
  const temp = path.join(main.path, `.main-init-${randomUUID()}.tmp`);
  let staged = false;
  let linked = false;
  await checkDirectories();
  const handle = await io.open(temp, 'wx', 0o644);
  staged = true;
  let stagedId = null;
  try {
    stagedId = fileIdentity(await handle.stat());
    await handle.writeFile(template, 'utf8');
    await handle.sync();
    await checkDirectories();
    const stagedStat = await io.lstat(temp);
    if (!stagedStat.isFile() || stagedStat.isSymbolicLink() || stagedStat.nlink !== 1 || fileIdentity(stagedStat) !== stagedId) {
      throw new Error(`Staged file "${temp}" changed before publication.`);
    }
    if (!existing) {
      try {
        await io.link(temp, targetFile);
      } catch (error) {
        if (error.code === 'EEXIST') {
          throw new Error(`Refusing to overwrite existing "${targetFile}". Pass --force to replace it.`);
        }
        throw error;
      }
      linked = true;
      await checkDirectories();
      await io.unlink(temp);
      staged = false;
    } else {
      const latest = await io.lstat(targetFile);
      if (!latest.isFile() || latest.isSymbolicLink() || latest.nlink !== 1 || fileIdentity(latest) !== existingId) {
        throw new Error(`Target "${targetFile}" changed before replacement.`);
      }
      await io.rename(temp, targetFile);
      staged = false;
    }
  } finally {
    try {
      if (staged && stagedId) {
        await checkDirectories().then(async () => {
          const currentTemp = await io.lstat(temp);
          const expectedLinks = linked ? 2 : 1;
          if (
            currentTemp.isFile()
            && !currentTemp.isSymbolicLink()
            && currentTemp.nlink === expectedLinks
            && fileIdentity(currentTemp) === stagedId
          ) {
            await io.unlink(temp);
          }
        }).catch(() => {});
      }
    } finally {
      await handle.close().catch(() => {});
    }
  }

  const rel = path.relative(realCwd, targetFile);
  const displayPath = rel && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel)
    ? rel.split(path.sep).join('/')
    : targetFile;
  return {
    path: targetFile,
    displayPath,
    buildCommand: `locus-map build --source ${shellArg(displayPath)}`,
  };
}

export async function initCommand(args, { cwd = process.cwd() } = {}) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      dir: { type: 'string' },
      force: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) return INIT_HELP;
  if (positionals.length > 1 || (positionals.length === 1 && positionals[0] !== 'main')) {
    throw new Error(INIT_HELP);
  }
  const result = await initMainPage({ cwd, dir: values.dir, force: Boolean(values.force) });
  return `Created ${result.displayPath}\nBuild with: ${result.buildCommand}`;
}
