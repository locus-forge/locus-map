import { randomUUID } from 'node:crypto';
import { open, unlink } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { openStableDocumentFile } from '../../src/bundle/localDocument.mjs';
import { sketchFilename } from '../../src/bundle/sketch.js';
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
Inspect the review before promotion. Restore writes a separate, editable copy.`;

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

async function publishGenerated(targetPath, input, sourcePath) {
  const generated = await openStableDocumentFile({ filePath: path.resolve(input) });
  const { text } = await generated.read();
  const map = path.basename(targetPath);
  if (sketchFilename(map) !== map) throw new Error('Choose a visible .excalidraw drawing name for publication.');
  const library = await captureDirectory(path.dirname(targetPath));
  const { sketchSourceReference } = await import('./sketch-candidate.mjs');
  const source = sourcePath && await sketchSourceReference(sourcePath, path.join(library.path, map));
  const { writer, file } = await publishSketch({ library, map, text, kind: 'generated', source,
    check: () => checkLibraryDirectory(library) });
  const result = { drawing: file.path, publication: 'created', source };
  await cleanupPublication(result, 'Could not close the drawing writer', () => writer.close());
  return result;
}

async function restoreCopy(targetPath, versionText, output) {
  const version = Number(versionText);
  if (!/^[1-9]\d*$/.test(versionText) || !Number.isSafeInteger(version)) throw new Error('Choose a positive revision number from sketch history.');
  const name = path.basename(output);
  const directory = await captureDirectory(path.dirname(path.resolve(output)));
  const destination = path.join(directory.path, name);
  if (sketchFilename(name) !== name || destination === targetPath) throw new Error('Restore to a separate new visible .excalidraw file.');
  const { readSketchRevision } = await import('../../src/bundle/sketchRevisions.mjs');
  const revision = await readSketchRevision({ filePath: targetPath, version });
  await checkLibraryDirectory(directory);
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
