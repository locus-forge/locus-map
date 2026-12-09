import { randomUUID } from 'node:crypto';
import { lstat, mkdir, open, rmdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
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

function enclosingLibraryDir(targetPath) {
  let cursor = path.dirname(targetPath);
  while (true) {
    if (path.basename(cursor) === '.locus-map') return cursor;
    const parent = path.dirname(cursor);
    if (parent === cursor) return null;
    cursor = parent;
  }
}

function relativeInside(rootDir, targetPath) {
  const rel = path.relative(rootDir, targetPath).split(path.sep).join('/');
  if (!rel || rel === '..' || rel.startsWith('../') || path.isAbsolute(rel)) return null;
  return rel;
}

function validateTopicSegments(topicDir, output, targetPath) {
  const error = () => new Error('Restore to a separate new visible .excalidraw file outside reserved or hidden folders.');
  const locusMapDir = enclosingLibraryDir(topicDir);
  if (locusMapDir) {
    const rel = relativeInside(locusMapDir, topicDir);
    if (!rel || !sketchTopicPath(rel)) throw error();
    return;
  }
  if (typeof output === 'string' && !path.isAbsolute(output)) {
    const cwdRel = relativeInside(process.cwd(), topicDir);
    if (cwdRel) {
      if (!sketchTopicPath(cwdRel)) throw error();
      return;
    }
  }
  if (targetPath) {
    const targetParent = path.dirname(targetPath);
    const targetStem = path.basename(targetPath, '.excalidraw');
    const sourceRoot = path.basename(targetParent) === targetStem ? path.dirname(targetParent) : targetParent;
    const siblingRel = relativeInside(sourceRoot, topicDir);
    if (siblingRel) {
      if (!sketchTopicPath(siblingRel)) throw error();
      return;
    }
  }
  const baseName = path.basename(path.dirname(topicDir));
  if (baseName && baseName !== '.locus-map' && !sketchTopicPath(`${baseName}/${path.basename(topicDir)}`)) {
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
  const locusMapDir = enclosingLibraryDir(targetPath);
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

function resolveRestoreTarget(output, targetPath) {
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
  validateTopicSegments(target.topicDir, output, targetPath);
  return target;
}

async function restoreCopy(targetPath, versionText, output) {
  const version = Number(versionText);
  if (!/^[1-9]\d*$/.test(versionText) || !Number.isSafeInteger(version)) throw new Error('Choose a positive revision number from sketch history.');
  const { baseDir, topicDir, fileName, stem } = resolveRestoreTarget(output, targetPath);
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
