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

async function resolveTopicTarget(target, cwd, { projectFlag }) {
  const direct = path.resolve(cwd, target);
  const directKind = await statKind(direct);
  if (directKind === 'file') {
    const isCatalog = projectFlag || path.basename(direct) === 'project.json';
    return { mode: isCatalog ? 'project' : 'document', targetPath: direct };
  }
  if (directKind === 'dir') {
    const catalog = path.join(direct, 'project.json');
    if (await statKind(catalog) === 'file') return { mode: 'project', targetPath: catalog };
    const name = path.basename(direct);
    if (!projectFlag && name === '.locus-map') return { mode: 'library', targetPath: path.dirname(direct) };
    if (name !== '.locus-map') {
      const namesake = path.join(direct, `${name}.locus-map.json`);
      if (await statKind(namesake) === 'file') return { mode: 'document', targetPath: namesake };
    }
    if (!isBareTopicName(target) || name === '.locus-map') {
      throw new Error(name === '.locus-map'
        ? `Cannot find "project.json" in "${target}".`
        : `Cannot find "project.json" or "${name}.locus-map.json" in "${target}".`);
    }
  }
  if (isBareTopicName(target)) {
    const candidates = [
      { mode: 'project', targetPath: path.resolve(cwd, '.locus-map', target, 'project.json') },
      { mode: 'document', targetPath: path.resolve(cwd, '.locus-map', target, `${target}.locus-map.json`) },
      { mode: 'document', targetPath: path.resolve(cwd, '.locus-map', `${target}.locus-map.json`) },
      ...(target === 'project'
        ? [{ mode: 'project', targetPath: path.resolve(cwd, '.locus-map', 'project.json') }]
        : []),
    ];
    for (const candidate of candidates) {
      if (await statKind(candidate.targetPath) === 'file') return candidate;
    }
    throw new Error(
      `Cannot find ${projectFlag ? 'project or diagram' : 'diagram or project'} "${target}". `
      + `Checked "${target}", ".locus-map/${target}/project.json", ".locus-map/${target}/${target}.locus-map.json", and ".locus-map/${target}.locus-map.json".`,
    );
  }
  return { mode: projectFlag ? 'project' : 'document', targetPath: direct };
}

/**
 * Parse `locus-map view` CLI arguments, resolve topic/project shorthands relative
 * to `cwd`, and return the canonical `open-map.mjs` argument list.
 */
export async function resolveViewArgs(args, { cwd = process.cwd(), usage }) {
  const resolvedCwd = path.resolve(cwd);
  const seen = new Set();
  let local = false;
  let hasProject = false;
  let positional;
  let sourceRoot;
  let noSourceRoot = false;
  let readOnly = false;
  let port;
  let previousDocument;

  for (let index = 0; index < args.length; index++) {
    const token = args[index];
    if (token === '--document') throw new Error('Pass the document as the first argument to view.');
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
    if (token === '--project') { hasProject = true; continue; }
    const value = args[++index];
    if (!value || value.startsWith('-')) throw new Error(usage);
    if (token === '--source-root') sourceRoot = path.resolve(resolvedCwd, value);
    else if (token === '--previous-document') previousDocument = path.resolve(resolvedCwd, value);
    else if (token === '--port') {
      if (!/^[0-9]+$/.test(value)) throw new Error(usage);
      const parsed = Number(value);
      if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65535) throw new Error(usage);
      port = value;
    } else throw new Error(usage);
  }

  if (sourceRoot !== undefined && noSourceRoot) throw new Error(usage);
  if (hasProject && local) throw new Error(usage);

  let mode;
  let targetPath;
  if (hasProject) {
    if (positional === undefined) {
      const rootCatalog = path.resolve(resolvedCwd, '.locus-map', 'project.json');
      if (await statKind(rootCatalog) !== 'file') {
        throw new Error('Cannot find root project catalog ".locus-map/project.json". Pass a catalog file, topic name, or use "locus-map view --local".');
      }
      mode = 'project';
      targetPath = rootCatalog;
    } else {
      ({ mode, targetPath } = await resolveTopicTarget(positional, resolvedCwd, { projectFlag: true }));
    }
  } else if (positional !== undefined) {
    ({ mode, targetPath } = await resolveTopicTarget(positional, resolvedCwd, { projectFlag: false }));
  } else {
    const isolated = local || sourceRoot !== undefined || noSourceRoot;
    mode = isolated ? 'library' : 'user-projects';
    targetPath = resolvedCwd;
  }

  if (previousDocument !== undefined && mode !== 'document') throw new Error(usage);

  const effectiveSourceRoot = mode === 'user-projects'
    ? undefined
    : sourceRoot ?? (noSourceRoot ? undefined : await inferSourceRoot(mode, targetPath, resolvedCwd));

  const openArgs = [`--${mode}`, targetPath];
  if (previousDocument !== undefined) openArgs.push('--previous-document', previousDocument);
  if (effectiveSourceRoot !== undefined) openArgs.push('--source-root', effectiveSourceRoot);
  if (readOnly) openArgs.push('--read-only');
  if (port !== undefined) openArgs.push('--port', port);
  return { mode, targetPath, sourceRoot: effectiveSourceRoot, openArgs };
}
