import { randomUUID } from 'node:crypto';
import { lstat, mkdir, open, readFile, realpath, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';

const TEMPLATE_PATH = fileURLToPath(new URL('../../skills/locus-map/assets/main-page.mjs', import.meta.url));
const SHELL_SAFE = /^[a-zA-Z0-9_./:=-]+$/;
const shellArg = value => (SHELL_SAFE.test(value) ? value : "'" + value.replaceAll("'", "'\"'\"'") + "'");

const INIT_HELP = `Usage:
  locus-map init [main] [--dir DIR] [--force]

Create the default editable project main page template at <library>/main/main.mjs.
By default, targets <cwd>/.locus-map/main/main.mjs. Pass --dir DIR to target an
explicit library folder (such as ~/.locus-map/maps for Personal).
Refuses to overwrite an existing main/main.mjs unless --force is passed.`;

async function ensureRegularDir(dirPath, expectedParentReal = null) {
  const pre = await lstat(dirPath).catch(error => (error.code === 'ENOENT' ? null : Promise.reject(error)));
  if (pre && (!pre.isDirectory() || pre.isSymbolicLink())) {
    throw new Error(`Target directory "${dirPath}" must be a regular directory without symbolic links.`);
  }
  if (!pre) await mkdir(dirPath, { recursive: true });
  const stat = await lstat(dirPath);
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new Error(`Target directory "${dirPath}" must be a regular directory without symbolic links.`);
  }
  const resolved = await realpath(dirPath);
  if (expectedParentReal && resolved !== path.join(expectedParentReal, path.basename(dirPath))) {
    throw new Error(`Target directory "${dirPath}" must not traverse symbolic links.`);
  }
  return resolved;
}

export async function initMainPage({ cwd = process.cwd(), dir, force = false } = {}) {
  const realCwd = await realpath(path.resolve(cwd));
  const rawLibrary = dir ? path.resolve(realCwd, dir) : path.join(realCwd, '.locus-map');
  const libraryDir = await ensureRegularDir(rawLibrary, dir ? null : realCwd);
  const mainDir = await ensureRegularDir(path.join(libraryDir, 'main'), libraryDir);
  const targetFile = path.join(mainDir, 'main.mjs');

  const existing = await lstat(targetFile).catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (existing) {
    if (!force) {
      throw new Error(`Refusing to overwrite existing "${targetFile}". Pass --force to replace it.`);
    }
    if (!existing.isFile() || existing.isSymbolicLink() || existing.nlink !== 1) {
      throw new Error(`Target "${targetFile}" must be a single-link regular file.`);
    }
  }

  const template = await readFile(TEMPLATE_PATH, 'utf8');
  if (!existing) {
    const handle = await open(targetFile, 'wx', 0o644);
    try {
      await handle.writeFile(template, 'utf8');
      await handle.sync();
    } finally {
      await handle.close();
    }
  } else {
    const temp = path.join(mainDir, `.main-init-${randomUUID()}.tmp`);
    const handle = await open(temp, 'wx', 0o644);
    try {
      try {
        await handle.writeFile(template, 'utf8');
        await handle.sync();
      } finally {
        await handle.close();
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
