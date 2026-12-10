import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';

async function statKind(filePath) {
  try {
    const info = await stat(filePath);
    if (info.isFile()) return 'file';
    if (info.isDirectory()) return 'dir';
    return null;
  } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes(error.code)) return null;
    throw error;
  }
}

async function canonicalPath(filePath) {
  let current = path.resolve(filePath);
  const suffix = [];
  while (true) {
    try {
      const resolved = await realpath(current);
      return suffix.length ? path.join(resolved, ...suffix.reverse()) : resolved;
    } catch (error) {
      if (!['ENOENT', 'ENOTDIR'].includes(error.code)) throw error;
      const parent = path.dirname(current);
      if (parent === current) return path.resolve(filePath);
      suffix.push(path.basename(current));
      current = parent;
    }
  }
}

function isBareTopicName(value) {
  return typeof value === 'string' && value.length > 0
    && !value.includes('/') && !value.includes('\\') && !value.includes('\0')
    && value !== '.' && value !== '..' && path.basename(value) === value;
}

function enclosingLibraryRoot(targetPath) {
  let directory = path.dirname(targetPath);
  while (true) {
    const parent = path.dirname(directory);
    if (path.basename(directory) === '.locus-map' && parent !== directory) return parent;
    if (parent === directory) return undefined;
    directory = parent;
  }
}

function isInsideDirectory(candidate, directory) {
  const relative = path.relative(directory, candidate);
  return Boolean(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

async function inferSourceRoot(mode, targetPath, cwd) {
  const [realTarget, realCwd] = await Promise.all([canonicalPath(targetPath), canonicalPath(cwd)]);
  if (mode === 'library') return realTarget;
  const fromLibrary = enclosingLibraryRoot(realTarget);
  if (fromLibrary) return fromLibrary;
  if (isInsideDirectory(realTarget, realCwd)) return realCwd;
  return undefined;
}

async function resolveTopicTarget(target, cwd) {
  const direct = path.resolve(cwd, target);
  const directKind = await statKind(direct);
  if (directKind === 'file') {
    const base = path.basename(direct);
    if (base === 'locus-map.toml') {
      const parent = path.dirname(direct);
      if (path.basename(parent) === '.locus-map') {
        return { mode: 'library', targetPath: path.dirname(parent) };
      }
      return { mode: 'topic', targetPath: parent };
    }
    if (base.toLowerCase().endsWith('.excalidraw')) {
      const stem = base.slice(0, -'.excalidraw'.length);
      const parent = path.dirname(direct);
      if (!base.endsWith('.excalidraw') || !stem || path.basename(parent) !== stem) {
        throw new Error(
          `Drawing "${base}" must live in a namesake topic folder (${stem || '<name>'}/${stem || '<name>'}.excalidraw) to open with locus-map view.`,
        );
      }
      return { mode: 'topic', targetPath: parent };
    }
    return { mode: 'document', targetPath: direct };
  }
  if (directKind === 'dir') {
    if (path.basename(direct) === '.locus-map') {
      return { mode: 'library', targetPath: path.dirname(direct) };
    }
    return { mode: 'topic', targetPath: direct };
  }
  if (isBareTopicName(target)) {
    const topicDir = path.resolve(cwd, '.locus-map', target);
    const topicDirKind = await statKind(topicDir);
    if (topicDirKind === 'dir') {
      return { mode: 'topic', targetPath: topicDir };
    }
    throw new Error(
      `Cannot find topic or diagram "${target}". `
      + `Checked "${target}" and ".locus-map/${target}/".`,
    );
  }
  return { mode: 'document', targetPath: direct };
}

/**
 * Parse `locus-map view` CLI arguments, resolve topic/document shorthands relative
 * to `cwd`, and return the canonical `open-map.mjs` argument list.
 */
export async function resolveViewArgs(args, { cwd = process.cwd(), usage }) {
  const resolvedCwd = path.resolve(cwd);
  const seen = new Set();
  let local = false;
  let positional;
  let sourceRoot;
  let noSourceRoot = false;
  let readOnly = false;
  let port;
  let htmlPort;
  let previousDocument;

  for (let index = 0; index < args.length; index++) {
    const token = args[index];
    if (token === '--document') throw new Error('Pass the document as the first argument to view.');
    if (token === '--project') throw new Error('The --project flag was removed. Pass a topic directory, locus-map.toml, or use "locus-map view --local".');
    if (!token.startsWith('-')) {
      if (positional !== undefined) throw new Error(usage);
      positional = token;
      continue;
    }
    if (seen.has(token)) throw new Error(usage);
    seen.add(token);
    if (token === '--local') { local = true; continue; }
    if (token === '--read-only') { readOnly = true; continue; }
    if (token === '--no-source-root') { noSourceRoot = true; continue; }
    const value = args[++index];
    if (!value || value.startsWith('-')) throw new Error(usage);
    if (token === '--source-root') sourceRoot = path.resolve(resolvedCwd, value);
    else if (token === '--previous-document') previousDocument = path.resolve(resolvedCwd, value);
    else if (token === '--port' || token === '--html-port') {
      if (!/^[0-9]+$/.test(value)) throw new Error(usage);
      const parsed = Number(value);
      if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65535) throw new Error(usage);
      if (token === '--port') port = value;
      else htmlPort = value;
    } else throw new Error(usage);
  }

  if (sourceRoot !== undefined && noSourceRoot) throw new Error(usage);
  if (local && positional !== undefined) throw new Error(usage);

  let mode;
  let targetPath;
  if (positional !== undefined) {
    ({ mode, targetPath } = await resolveTopicTarget(positional, resolvedCwd));
  } else {
    const isolated = local || sourceRoot !== undefined || noSourceRoot;
    mode = isolated ? 'library' : 'user-projects';
    targetPath = resolvedCwd;
  }

  if (previousDocument !== undefined && mode !== 'document') throw new Error(usage);

  const explicitSourceRoot = mode === 'user-projects' ? undefined : sourceRoot;
  const inferredSourceRoot = mode === 'user-projects' || explicitSourceRoot !== undefined || noSourceRoot
    ? undefined
    : await inferSourceRoot(mode, targetPath, resolvedCwd);
  const effectiveSourceRoot = explicitSourceRoot ?? inferredSourceRoot;
  const sourceRootAuthorized = explicitSourceRoot !== undefined;

  const openArgs = [`--${mode}`, targetPath];
  if (previousDocument !== undefined) openArgs.push('--previous-document', previousDocument);
  if (explicitSourceRoot !== undefined) openArgs.push('--source-root', explicitSourceRoot);
  else if (inferredSourceRoot !== undefined) openArgs.push('--inferred-source-root', inferredSourceRoot);
  if (readOnly) openArgs.push('--read-only');
  if (port !== undefined) openArgs.push('--port', port);
  if (htmlPort !== undefined) openArgs.push('--html-port', htmlPort);
  return { mode, targetPath, sourceRoot: effectiveSourceRoot, sourceRootAuthorized, openArgs };
}
