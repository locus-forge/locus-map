import { randomUUID } from 'node:crypto';
import { lstat, mkdir, open, readFile, realpath, rmdir, unlink } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { parse as parseToml } from 'smol-toml';
import { openStableDocumentFile } from '../../src/bundle/localDocument.mjs';
import { sketchFilename, sketchTopicPath } from '../../src/bundle/sketch.js';
import { captureDirectory, checkLibraryDirectory } from './library-directory.mjs';
import { publishSketch } from './sketch-publication.mjs';
import { cleanupPublication, installPreparedFile } from './file-publication.mjs';

const usage = `Usage:
  locus-map sketch publish DRAWING --from GENERATED [--source AUTHOR]
  locus-map sketch history DRAWING
  locus-map sketch restore DRAWING --version N --out NEW-DRAWING
  locus-map sketch candidate DRAWING --candidate GENERATED --review-dir NEW-DIRECTORY [--base GENERATED-BASE] [--source AUTHOR]
  locus-map sketch promote DRAWING --review-dir DIRECTORY

Generate into a new build directory. Publish creates a new drawing and records its
generated base. Candidate compares the working drawing with a new generated file
without replacing it. Supply --base for a drawing without a known generated ancestor.
Inspect the review before promotion. Restore writes a separate, editable namesake
drawing (<name>/<name>.excalidraw).`;

const flags = {
  publish: ['from', 'source'],
  history: [],
  restore: ['version', 'out'],
  candidate: ['candidate', 'review-dir', 'base', 'source'],
  promote: ['review-dir'],
};

function required(values, name) {
  if (!values[name]) throw new Error(`Missing --${name}.\n${usage}`);
  return values[name];
}

function enclosingDotLocusMapDir(targetPath) {
  let cursor = path.dirname(targetPath);
  while (true) {
    if (path.basename(cursor) === '.locus-map') return cursor;
    const parent = path.dirname(cursor);
    if (parent === cursor) return null;
    cursor = parent;
  }
}

async function collectEnclosingLibraryRoots(targetPath, registeredFolders, { includeSelf = false } = {}) {
  const roots = new Set();
  const home = await canonicalOrResolved(os.homedir());
  const homeDotLocus = path.join(home, '.locus-map');
  const homePersonalMaps = path.join(homeDotLocus, 'maps');

  let cursor = includeSelf ? targetPath : path.dirname(targetPath);
  while (true) {
    if (path.basename(cursor) === '.locus-map') {
      if (cursor === homeDotLocus && (targetPath === homePersonalMaps || relativeInside(homePersonalMaps, targetPath))) {
        roots.add(homePersonalMaps);
      } else {
        roots.add(cursor);
      }
    }
    const manifestStat = await lstat(path.join(cursor, 'locus-map.toml')).catch(() => null);
    if (manifestStat?.isFile()) roots.add(cursor);
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }
  for (const folder of registeredFolders) {
    if ((includeSelf && folder === targetPath) || relativeInside(folder, targetPath)) roots.add(folder);
  }
  return [...roots];
}

async function registeredLibraryFolders() {
  const home = os.homedir();
  const override = process.env.LOCUS_MAP_PROJECTS_FILE;
  const candidate = override ? path.resolve(override) : path.join(home, '.locus-map', 'projects.toml');
  try {
    const text = await readFile(candidate, 'utf8');
    const parsed = parseToml(text);
    if (!Array.isArray(parsed?.projects)) return [];
    const base = path.dirname(candidate);
    const folders = [];
    for (const entry of parsed.projects) {
      if (typeof entry?.folder !== 'string' || !entry.folder.trim() || entry.folder.includes('\0')) continue;
      const resolved = entry.folder.startsWith('~/')
        ? path.resolve(home, entry.folder.slice(2))
        : path.resolve(base, entry.folder);
      folders.push(await canonicalOrResolved(resolved));
    }
    return folders;
  } catch {
    return [];
  }
}

function relativeInside(rootDir, targetPath) {
  const rel = path.relative(rootDir, targetPath).split(path.sep).join('/');
  if (!rel || rel === '..' || rel.startsWith('../') || path.isAbsolute(rel)) return null;
  return rel;
}

function commonAncestor(firstPath, secondPath) {
  const firstParts = path.resolve(firstPath).split(path.sep);
  const secondParts = path.resolve(secondPath).split(path.sep);
  const shared = [];
  const limit = Math.min(firstParts.length, secondParts.length);
  for (let index = 0; index < limit; index++) {
    if (firstParts[index] !== secondParts[index]) break;
    shared.push(firstParts[index]);
  }
  if (!shared.length) return null;
  if (shared.length === 1 && shared[0] === '') return path.sep;
  return shared.join(path.sep);
}

async function canonicalOrResolved(targetPath) {
  let cursor = path.resolve(targetPath);
  const suffix = [];
  while (true) {
    try {
      const resolved = await realpath(cursor);
      return suffix.length ? path.join(resolved, ...suffix.reverse()) : resolved;
    } catch (error) {
      if (error.code !== 'ENOENT') return path.resolve(targetPath);
      const parent = path.dirname(cursor);
      if (parent === cursor) return path.resolve(targetPath);
      suffix.push(path.basename(cursor));
      cursor = parent;
    }
  }
}

async function validateTopicSegments(topicDir, output, targetPath) {
  const error = () => new Error('Restore to a separate new visible .excalidraw file outside reserved or hidden folders.');
  const canonicalTopicDir = await canonicalOrResolved(topicDir);
  const registered = await registeredLibraryFolders();
  const enclosingRoots = await collectEnclosingLibraryRoots(canonicalTopicDir, registered);
  if (enclosingRoots.length > 0) {
    for (const root of enclosingRoots) {
      const rel = relativeInside(root, canonicalTopicDir);
      if (!rel || !sketchTopicPath(rel)) throw error();
    }
    return;
  }
  const home = await canonicalOrResolved(os.homedir());
  const tmp = await canonicalOrResolved(os.tmpdir());
  const genericRoots = new Set([
    path.parse(canonicalTopicDir).root,
    home,
    path.dirname(home),
    tmp,
    path.resolve(os.tmpdir()),
    '/tmp',
    '/private/tmp',
    '/var',
    '/private',
    '/private/var',
  ]);
  if (typeof output === 'string' && !path.isAbsolute(output)) {
    const canonicalCwd = await canonicalOrResolved(process.cwd());
    const cwdRel = relativeInside(canonicalCwd, canonicalTopicDir);
    if (cwdRel) {
      if (!sketchTopicPath(cwdRel)) throw error();
    } else {
      const cwdShared = commonAncestor(canonicalCwd, canonicalTopicDir);
      const cwdLibRoots = await collectEnclosingLibraryRoots(canonicalCwd, registered, { includeSelf: true });
      const climbsAboveCwdLib = cwdLibRoots.length > 0
        && (!cwdShared || !cwdLibRoots.some(root => cwdShared === root || Boolean(relativeInside(root, cwdShared))));
      if (!climbsAboveCwdLib) {
        const normalizedPosix = path.posix.normalize(output.replaceAll('\\', '/'));
        const parts = normalizedPosix.split('/').filter(part => part && part !== '.');
        let start = 0;
        while (start < parts.length && parts[start] === '..') start++;
        const rawTail = parts.slice(start);
        if (rawTail.length) {
          const last = rawTail.at(-1);
          const stem = path.basename(canonicalTopicDir);
          const tailSegments = last.toLowerCase().endsWith('.excalidraw')
            ? (rawTail.length >= 2 && rawTail.at(-2) === stem ? rawTail.slice(0, -1) : [...rawTail.slice(0, -1), stem])
            : rawTail;
          if (tailSegments.length && !sketchTopicPath(tailSegments.join('/'))) throw error();
        }
        if (cwdShared && !genericRoots.has(cwdShared)) {
          const cwdSharedRel = relativeInside(cwdShared, canonicalTopicDir);
          if (cwdSharedRel && !sketchTopicPath(cwdSharedRel)) throw error();
        }
      }
    }
  }
  if (targetPath) {
    const canonicalTarget = await canonicalOrResolved(targetPath);
    const targetParent = path.dirname(canonicalTarget);
    const targetStem = path.basename(canonicalTarget, '.excalidraw');
    const sourceRoot = path.basename(targetParent) === targetStem ? path.dirname(targetParent) : targetParent;
    const siblingRel = relativeInside(sourceRoot, canonicalTopicDir);
    if (siblingRel) {
      if (!sketchTopicPath(siblingRel)) throw error();
    } else {
      const shared = commonAncestor(sourceRoot, canonicalTopicDir);
      if (shared && !genericRoots.has(shared)) {
        const targetLibRoots = await collectEnclosingLibraryRoots(canonicalTarget, registered);
        const climbsAboveTargetLib = targetLibRoots.length > 0
          && !targetLibRoots.some(root => shared === root || Boolean(relativeInside(root, shared)));
        if (!climbsAboveTargetLib) {
          const sharedRel = relativeInside(shared, canonicalTopicDir);
          if (sharedRel && !sketchTopicPath(sharedRel)) throw error();
        }
      }
    }
  }
  const baseName = path.basename(path.dirname(canonicalTopicDir));
  if (baseName && baseName !== '.locus-map' && !sketchTopicPath(`${baseName}/${path.basename(canonicalTopicDir)}`)) {
    throw error();
  }
}

async function publishGenerated(targetPath, input, sourcePath) {
  const generated = await openStableDocumentFile({ filePath: path.resolve(input) });
  const { text } = await generated.read();
  const baseName = path.basename(targetPath);
  if (sketchFilename(baseName) !== baseName) throw new Error('Choose a visible .excalidraw drawing name for publication.');
  const stem = baseName.slice(0, -'.excalidraw'.length);
  if (!sketchTopicPath(stem)) throw new Error('Choose a visible .excalidraw drawing name for publication.');
  const targetDir = path.dirname(targetPath);
  if (path.basename(targetDir) === '.locus-map') {
    throw new Error(`Publish drawings into a namesake topic folder (${path.join(targetDir, stem, baseName)}), not directly under .locus-map/.`);
  }
  const locusMapDir = enclosingDotLocusMapDir(targetPath);
  if (locusMapDir) {
    const relDir = relativeInside(locusMapDir, targetDir);
    if (!relDir || path.basename(targetDir) !== stem || !sketchTopicPath(relDir)) {
      throw new Error(`Publish drawings into a visible namesake topic folder under .locus-map/ (${stem}/${baseName}).`);
    }
  }
  let library;
  let map;
  if (path.basename(targetDir) === stem) {
    const dirExists = await lstat(targetDir).then(stat => stat.isDirectory(), () => false);
    if (!dirExists) {
      library = await captureDirectory(path.dirname(targetDir));
      map = `${stem}/${baseName}`;
    } else {
      library = await captureDirectory(targetDir);
      map = baseName;
    }
  } else {
    library = await captureDirectory(targetDir);
    map = baseName;
  }
  const { sketchSourceReference } = await import('./sketch-candidate.mjs');
  const source = sourcePath && await sketchSourceReference(sourcePath, path.join(library.path, map));
  const { writer, file } = await publishSketch({
    library, map, text, kind: 'generated', source,
    check: () => checkLibraryDirectory(library),
  });
  const result = { drawing: file.path, publication: 'created', source };
  await cleanupPublication(result, 'Could not close the drawing writer', () => writer.close());
  return result;
}

async function resolveRestoreTarget(output, targetPath) {
  const resolved = path.resolve(output);
  const rawBase = path.basename(resolved);
  let target;
  if (rawBase.toLowerCase().endsWith('.excalidraw')) {
    if (sketchFilename(rawBase) !== rawBase) {
      throw new Error('Restore to a separate new visible .excalidraw file.');
    }
    const stem = rawBase.slice(0, -'.excalidraw'.length);
    if (!sketchTopicPath(stem)) {
      throw new Error('Restore to a separate new visible .excalidraw file.');
    }
    const parent = path.dirname(resolved);
    target = path.basename(parent) === stem
      ? { baseDir: path.dirname(parent), topicDir: parent, fileName: rawBase, stem }
      : { baseDir: parent, topicDir: path.join(parent, stem), fileName: rawBase, stem };
  } else {
    const topicRel = sketchTopicPath(rawBase);
    if (!topicRel) {
      throw new Error('Restore to a separate new visible .excalidraw file.');
    }
    const fileName = path.posix.basename(topicRel);
    const stem = fileName.slice(0, -'.excalidraw'.length);
    target = { baseDir: path.dirname(resolved), topicDir: resolved, fileName, stem };
  }
  await validateTopicSegments(target.topicDir, output, targetPath);
  return target;
}

async function restoreCopy(targetPath, versionText, output) {
  const version = Number(versionText);
  if (!/^[1-9]\d*$/.test(versionText) || !Number.isSafeInteger(version)) throw new Error('Choose a positive revision number from sketch history.');
  const { baseDir, topicDir, fileName, stem } = await resolveRestoreTarget(output, targetPath);
  const parentDirectory = await captureDirectory(baseDir);
  await checkLibraryDirectory(parentDirectory);
  const canonicalTopicDir = path.join(parentDirectory.path, stem);
  const destination = path.join(canonicalTopicDir, fileName);
  if (destination === targetPath || path.resolve(topicDir, fileName) === targetPath) {
    throw new Error('Restore to a separate new visible .excalidraw file.');
  }
  const { readSketchRevision } = await import('../../src/bundle/sketchRevisions.mjs');
  const revision = await readSketchRevision({ filePath: targetPath, version });
  await checkLibraryDirectory(parentDirectory);

  let createdTopicDir = false;
  const existingDir = await lstat(canonicalTopicDir).catch(error => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (!existingDir) {
    await mkdir(canonicalTopicDir, { mode: 0o700 });
    createdTopicDir = true;
  } else if (!existingDir.isDirectory()) {
    throw new Error(`Restore destination is not a directory: ${canonicalTopicDir}`);
  }

  let directory;
  try {
    directory = await captureDirectory(canonicalTopicDir);
    await checkLibraryDirectory(directory);
    for (const candidate of [fileName, `${stem}.locus-map.json`, `${stem}.mjs`, `${stem}.puml`]) {
      const exists = await lstat(path.join(directory.path, candidate)).catch(error => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
      if (exists) throw new Error(`Restore destination already exists: ${destination}`);
    }
    const temp = path.join(directory.path, '.sketch-restore-' + randomUUID());
    const handle = await open(temp, 'wx', 0o600);
    let outcome;
    try {
      try { await handle.writeFile(revision.text); await handle.sync(); }
      finally { await handle.close(); }
      await checkLibraryDirectory(directory);
      if (!await installPreparedFile(temp, destination, revision.text)) throw new Error(`Restore destination already exists: ${destination}`);
      outcome = { restored: version, drawing: destination };
      return outcome;
    } catch (error) { outcome = error; throw error; }
    finally {
      await cleanupPublication(outcome, `Remove the temporary link ${temp} to finish restoring ${destination}`, async () => {
        await checkLibraryDirectory(directory);
        await unlink(temp);
      });
    }
  } catch (error) {
    if (createdTopicDir) await rmdir(canonicalTopicDir).catch(() => {});
    throw error;
  }
}

export async function sketchCommand([action, ...args]) {
  if (!action || ['--help', '-h'].includes(action) || args.includes('--help')) return usage;
  if (!Object.hasOwn(flags, action)) throw new Error(usage);
  const options = Object.fromEntries(flags[action].map(flag => [flag, { type: 'string' }]));
  const { values, positionals } = parseArgs({ args, options, allowPositionals: true });
  if (positionals.length !== 1 || !positionals[0].endsWith('.excalidraw')) throw new Error(usage);
  const targetPath = path.resolve(positionals[0]);
  if (action === 'publish') return publishGenerated(targetPath, required(values, 'from'), values.source);
  if (action === 'restore') return restoreCopy(targetPath, required(values, 'version'), required(values, 'out'));
  if (action === 'history') {
    const { listSketchRevisions } = await import('../../src/bundle/sketchRevisions.mjs');
    return { drawing: targetPath, revisions: await listSketchRevisions({ filePath: targetPath }) };
  }
  const reviewDir = path.resolve(required(values, 'review-dir'));
  const { inspectSketchCandidate, promoteSketchCandidate } = await import('./sketch-candidate.mjs');
  if (action === 'promote') return promoteSketchCandidate({ targetPath, reviewDir });
  return inspectSketchCandidate({ targetPath, reviewDir, candidatePath: path.resolve(required(values, 'candidate')),
    basePath: values.base && path.resolve(values.base), sourcePath: values.source && path.resolve(values.source) });
}
