import { randomUUID } from 'node:crypto';
import { lstat, mkdir, open, readFile, realpath, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { identity as fileIdentity } from '../../src/bundle/stableDocumentFile.mjs';
import { directoryIdentity } from './library-directory.mjs';

const TEMPLATE_PATH = fileURLToPath(new URL('../../skills/locus-map/assets/main-page.mjs', import.meta.url));
const SHELL_SAFE = /^[a-zA-Z0-9_./:=-]+$/;
const shellArg = value => (SHELL_SAFE.test(value) ? value : "'" + value.replaceAll("'", "'\"'\"'") + "'");
const DARWIN_SYSTEM_LINKS = new Set(['/var', '/tmp', '/etc']);

const INIT_HELP = `Usage:
  locus-map init [main] [--dir DIR] [--force]

Create the default editable project main page template at <library>/main/main.mjs.
By default, targets <cwd>/.locus-map/main/main.mjs. Pass --dir DIR to target an
explicit library folder (such as ~/.locus-map/maps for Personal).
Refuses to overwrite an existing main/main.mjs unless --force is passed.`;

async function assertNoSymlinkAncestors(existingDir) {
  for (let current = existingDir; ; current = path.dirname(current)) {
    const stat = await lstat(current);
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
async function ensureSafeDirectoryTree(targetPath) {
  let cursor = path.resolve(targetPath);
  const missing = [];
  while (true) {
    const stat = await lstat(cursor).catch(error => (error.code === 'ENOENT' ? null : Promise.reject(error)));
    if (stat) {
      if (stat.isSymbolicLink() || !stat.isDirectory()) {
        throw new Error(`Target directory "${cursor}" must be a regular directory without symbolic links.`);
      }
      await assertNoSymlinkAncestors(cursor);
      break;
    }
    const parent = path.dirname(cursor);
    if (parent === cursor) {
      throw new Error(`Target directory "${targetPath}" has no existing ancestor directory.`);
    }
    missing.push(path.basename(cursor));
    cursor = parent;
  }

  let current = await realpath(cursor);
  let currentId = await directoryIdentity(current);
  for (const segment of missing.reverse()) {
    const next = path.join(current, segment);
    if (await realpath(current) !== current || await directoryIdentity(current) !== currentId) {
      throw new Error(`Target directory "${current}" changed while preparing "${targetPath}".`);
    }
    try {
      await mkdir(next);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    const stat = await lstat(next);
    if (stat.isSymbolicLink() || !stat.isDirectory() || await realpath(next) !== next) {
      throw new Error(`Target directory "${next}" must be a regular directory without symbolic links.`);
    }
    current = next;
    currentId = await directoryIdentity(current);
  }
  return { path: current, identity: currentId };
}

export async function initMainPage({ cwd = process.cwd(), dir, force = false } = {}) {
  const realCwd = await realpath(path.resolve(cwd));
  const rawLibrary = dir ? path.resolve(realCwd, dir) : path.join(realCwd, '.locus-map');
  const library = await ensureSafeDirectoryTree(rawLibrary);
  const main = await ensureSafeDirectoryTree(path.join(library.path, 'main'));
  const targetFile = path.join(main.path, 'main.mjs');

  const checkDirectories = async () => {
    if (
      await realpath(library.path).catch(() => null) !== library.path
      || await directoryIdentity(library.path).catch(() => null) !== library.identity
      || await realpath(main.path).catch(() => null) !== main.path
      || await directoryIdentity(main.path).catch(() => null) !== main.identity
    ) {
      throw new Error('The target main directory changed during initialization.');
    }
  };

  await checkDirectories();
  const existing = await lstat(targetFile).catch(error => {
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

  const template = await readFile(TEMPLATE_PATH, 'utf8');
  if (!existing) {
    await checkDirectories();
    const handle = await open(targetFile, 'wx', 0o644);
    try {
      await handle.writeFile(template, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
  } else {
    const temp = path.join(main.path, `.main-init-${randomUUID()}.tmp`);
    const handle = await open(temp, 'wx', 0o644);
    try {
      try {
        await handle.writeFile(template, 'utf8');
        await handle.sync();
      } finally {
        await handle.close();
      }
      await checkDirectories();
      const latest = await lstat(targetFile);
      if (!latest.isFile() || latest.isSymbolicLink() || latest.nlink !== 1 || fileIdentity(latest) !== existingId) {
        throw new Error(`Target "${targetFile}" changed before replacement.`);
      }
      await rename(temp, targetFile);
    } finally {
      await rm(temp, { force: true }).catch(() => {});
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
