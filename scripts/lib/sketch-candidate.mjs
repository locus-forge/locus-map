import fs from 'node:fs/promises';
import { cleanupPublication } from './file-publication.mjs';
import path from 'node:path';
import { compareSketches } from '../../src/authoring/sketchComparison.mjs';
import { DocumentError, acquireDocumentLock, openSketchWriter, openStableDocumentFile } from '../../src/bundle/localDocument.mjs';
import { isSketchPath, loadSketch } from '../../src/bundle/sketch.js';
import { findSketchGeneratedBase, isSketchRevisionSource } from '../../src/bundle/sketchRevisions.mjs';
import { identity, stamp } from '../../src/bundle/stableDocumentFile.mjs';

const snapshots = { base: '.base.excalidraw', edited: '.edited.excalidraw', candidate: '.candidate.excalidraw' };
const receiptName = '.review-receipt.json';
const reportName = 'review.json';
const fail = (code, message) => { throw new DocumentError(code, message); };

async function openDrawing(filePath, label) {
  try {
    const file = await openStableDocumentFile({ filePath: path.resolve(filePath) });
    const state = await file.read();
    return { file, ...state, drawing: loadSketch(state.text) };
  } catch (error) {
    fail(error.code ?? 'INVALID_DOCUMENT', `${label} drawing (${filePath}): ${error.message}`);
  }
}

function drawingTarget(filename) {
  if (typeof filename !== 'string' || !isSketchPath(path.basename(filename))) {
    fail('INVALID_PATH', 'Select an existing .excalidraw drawing as the edited target.');
  }
  return path.resolve(filename);
}

export async function sketchSourceReference(sourcePath, targetPath) {
  const absolute = path.resolve(sourcePath);
  const stat = await fs.lstat(absolute).catch(error => {
    fail(error.code, `Cannot read the declared author path (${sourcePath}): ${error.message}`);
  });
  if (!stat.isFile()) fail('INVALID_PATH', `The declared author path must be a regular file: ${sourcePath}`);
  const source = path.relative(path.dirname(targetPath), await fs.realpath(absolute)).split(path.sep).join('/');
  if (!isSketchRevisionSource(source)) {
    fail('INVALID_PATH', 'The author path must be usable relative to the drawing directory.');
  }
  return source;
}

async function createReviewDirectory(reviewDir) {
  if (typeof reviewDir !== 'string' || !reviewDir) fail('INVALID_PATH', 'Supply a new directory with --review-dir.');
  const requested = path.resolve(reviewDir);
  const directory = path.join(await fs.realpath(path.dirname(requested)), path.basename(requested));
  try { await fs.mkdir(directory, { mode: 0o700 }); }
  catch (error) {
    if (error.code === 'EEXIST') fail('REVIEW_EXISTS', `Review directory already exists. Choose a new --review-dir: ${directory}`);
    throw error;
  }
  return { directory, identity: identity(await fs.lstat(directory)) };
}

async function writeReviewFile(directory, name, text) {
  const handle = await fs.open(path.join(directory, name), 'wx', 0o400);
  try {
    await handle.writeFile(text, 'utf8');
    await handle.sync();
    return stamp(await handle.stat());
  } finally { await handle.close(); }
}

export async function inspectSketchCandidate({ targetPath, basePath, candidatePath, sourcePath, reviewDir }) {
  const edited = await openDrawing(drawingTarget(targetPath), 'Edited');
  const ancestor = basePath ? null : await findSketchGeneratedBase({ filePath: edited.file.path, text: edited.text });
  if (!basePath && !ancestor) {
    fail('BASE_REQUIRED', 'No confirmed generated ancestor is recorded for this drawing. Supply its original generated drawing with --base.');
  }
  const [base, candidate] = await Promise.all([
    openDrawing(basePath ?? ancestor.path, 'Base'),
    openDrawing(candidatePath, 'Candidate'),
  ]);
  if (candidate.identity === edited.identity || candidate.identity === base.identity) {
    fail('CANDIDATE_NOT_SEPARATE', 'Generate the candidate to a separate file and pass that file with --candidate.');
  }
  const source = sourcePath ? await sketchSourceReference(sourcePath, edited.file.path) : ancestor?.source;
  const comparison = compareSketches({ base: base.drawing, edited: edited.drawing, candidate: candidate.drawing });
  const review = await createReviewDirectory(reviewDir);
  const { directory } = review;
  const report = {
    schemaVersion: 1,
    kind: 'sketch-candidate-review',
    reviewDir: directory,
    reportPath: path.join(directory, reportName),
    targetPath: edited.file.path,
    ...(source ? { sourcePath: path.resolve(edited.file.directory, source) } : {}),
    inputs: { base: base.file.path, edited: edited.file.path, candidate: candidate.file.path },
    snapshots: Object.fromEntries(Object.entries(snapshots).map(([role, name]) => [role, path.join(directory, name)])),
    comparison,
  };
  const captured = { base, edited, candidate };
  const stamps = {};
  for (const [role, name] of Object.entries(snapshots)) {
    stamps[role] = await writeReviewFile(directory, name, captured[role].text);
  }
  stamps.report = await writeReviewFile(directory, reportName, `${JSON.stringify(report)}\n`);
  // This directory is a local review handoff. A replaced or rewritten file
  // invalidates its receipt even when it still admits as an Excalidraw scene.
  await writeReviewFile(directory, receiptName, JSON.stringify({
    schemaVersion: 1, reviewDir: directory, reviewIdentity: review.identity,
    targetPath: edited.file.path, editedStamp: edited.stamp, stamps, ...(source ? { source } : {}),
  }));
  return report;
}

async function readReview(reviewDir) {
  try {
    const marker = await openStableDocumentFile({ filePath: path.resolve(reviewDir, receiptName), maxBytes: 32 * 1024 });
    const receipt = JSON.parse((await marker.read()).text);
    if (receipt?.schemaVersion !== 1 || typeof receipt.editedStamp !== 'string'
      || typeof receipt.targetPath !== 'string' || !receipt.stamps
      || (receipt.source !== undefined && !isSketchRevisionSource(receipt.source))) {
      throw new Error('Invalid review receipt.');
    }
    if (receipt.reviewDir !== marker.directory || receipt.reviewIdentity !== identity(await fs.lstat(marker.directory))) {
      throw new Error('The review directory was moved or replaced.');
    }
    const report = await fs.lstat(path.join(marker.directory, reportName));
    if (!report.isFile() || stamp(report) !== receipt.stamps.report) throw new Error('The comparison report changed.');
    const captured = {};
    for (const [role, name] of Object.entries(snapshots)) {
      captured[role] = await openDrawing(path.join(marker.directory, name), role);
      if (captured[role].stamp !== receipt.stamps[role]) throw new Error(`The ${role} snapshot changed.`);
    }
    return { receipt, captured, reviewDir: marker.directory };
  } catch (error) {
    fail('REVIEW_CHANGED', `The candidate review is incomplete or changed. Run sketch candidate again in a fresh directory. ${error.message}`);
  }
}

export async function promoteSketchCandidate({ targetPath, reviewDir }) {
  const file = await openStableDocumentFile({ filePath: drawingTarget(targetPath) });
  const review = await readReview(reviewDir);
  const { receipt, captured } = review;
  if (receipt.targetPath !== file.path) fail('REVIEW_TARGET_MISMATCH', 'This review belongs to a different target drawing.');
  const lock = await acquireDocumentLock(file.path, { checkParents: file.checkParents });
  const writer = await openSketchWriter(file, lock, fs, { kind: 'generated', source: receipt.source });
  let outcome;
  try {
    const current = await writer.read({ requireWrite: true });
    const disk = await file.read();
    if (disk.stamp !== receipt.editedStamp || disk.stamp !== writer.observedVersion().stamp || disk.text !== captured.edited.text) {
      fail('DOCUMENT_CHANGED', 'The target has changed since inspection. Run sketch candidate again against the current drawing.');
    }
    const saved = await writer.save({ revision: current.revision, text: captured.candidate.text });
    outcome = { kind: 'sketch-candidate-promotion', targetPath: saved.path,
      outcome: saved.outcome, reviewDir: review.reviewDir, backupPath: saved.backupPath };
    return outcome;
  } catch (error) { outcome = error; throw error; }
  finally { await cleanupPublication(outcome, 'Could not close the drawing writer', () => writer.close()); }
}
