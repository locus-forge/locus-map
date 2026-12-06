import { randomUUID } from 'node:crypto';
import { lstat, open, realpath, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { isPortablePath } from '../../src/contract/safety.js';
import { localFileVersion, readLocalBytes } from '../../src/freshness/local.js';
import { BUNDLE_LIMITS } from '../../src/bundle/safety.js';
import { acquireDocumentLock } from '../../src/bundle/localDocument.mjs';
import { rebuildCommand, recordedInvocation } from './map-build-invocation.mjs';
import { directoryIdentity } from './library-directory.mjs';

export function parseMapSources(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 128) throw new Error('Expected at most 128 mapSources.');
  const documents = new Set();
  return value.map(entry => {
    if (!entry || !isPortablePath(entry.document) || !entry.document.endsWith('.locus-map.json')
      || documents.has(entry.document) || Object.keys(entry).some(key => !['document', 'inputs'].includes(key))
      || !Array.isArray(entry.inputs) || !entry.inputs.length || entry.inputs.length > 64
      || entry.inputs.some(input => !isPortablePath(input)) || new Set(entry.inputs).size !== entry.inputs.length) {
      throw new Error('Each mapSources entry needs a unique library document and 1–64 distinct repository-relative input files.');
    }
    documents.add(entry.document);
    return { document: entry.document, inputs: entry.inputs };
  });
}

async function checkDirectory(directory) {
  if (!directory.identity || await realpath(directory.path) !== directory.path
    || await directoryIdentity(directory.path) !== directory.identity) throw new Error('The configured project directory changed.');
}

const receiptName = document => path.posix.join(path.posix.dirname(document), '.' + path.posix.basename(document) + '.build-inputs.json');

function artifactPath(document, file) {
  return isPortablePath(file) && file.endsWith('.locus-map.json')
    && file.startsWith(path.posix.join(path.posix.dirname(document), 'artifacts') + '/');
}

async function readReceipt(library, document) {
  const bytes = await readLocalBytes(library.path, receiptName(document), 128 * 1024, { singleLink: true });
  if (!bytes) return null;
  const data = JSON.parse(bytes);
  if (data.format !== 'locus-map.build-inputs' || data.version !== 1 || data.document !== document || !['source', 'project'].includes(data.workingRoot) || !artifactPath(document, data.artifact) || typeof data.artifactVersion !== 'string'
    || !Array.isArray(data.inputs) || !Array.isArray(data.versions) || data.inputs.length !== data.versions.length
    || data.inputs.length > 64 || !data.inputs.every(input => isPortablePath(input)) || !data.versions.every(s => typeof s === 'string')) {
    throw new Error('Invalid local build input record.');
  }
  return data;
}

export async function bindMapInputs(repository, library, entries, registryFile) {
  const versions = source => Promise.all(source.inputs.map(input => localFileVersion(repository.path, input)));
  const sources = new Map();
  for (const entry of entries) {
    const document = path.join(library.path, entry.document);
    if (entry.inputs.some(input => [document, path.join(library.path, receiptName(entry.document))].includes(path.join(repository.path, input)))) {
      throw new Error('A diagram and its build record cannot be declared as their own inputs.');
    }
    const baseline = await checkDirectory(repository).then(() => versions(entry)).catch(() => null);
    sources.set(entry.document, { ...entry, baseline });
  }
  async function inspect(document) {
    const source = sources.get(document);
    if (!source) return { status: 'unconfigured' };
    try {
      await Promise.all([checkDirectory(repository), checkDirectory(library)]);
      const [current, receipt] = await Promise.all([versions(source), readReceipt(library, document)]);
      const recorded = receipt && isDeepStrictEqual(receipt.inputs, source.inputs);
      const baseline = recorded ? receipt.versions : source.baseline;
      if (!baseline || (receipt && !recorded)) return { status: 'unknown' };
      let command;
      if (recorded && receipt.recipe) {
        const attempt = path.dirname(path.join(library.path, receipt.artifact));
        const parent = path.dirname(attempt);
        if (!source.next || source.next.artifact !== receipt.artifact || await lstat(source.next.out).catch(error => {
          if (error.code !== 'ENOENT') throw error;
          return null;
        })) {
          source.next = { artifact: receipt.artifact, out: path.join(parent, 'build-' + randomUUID()) };
        }
        command = rebuildCommand(receipt, repository.path, path.join(library.path, document), source.next.out, registryFile, receipt.workingRoot === 'project' ? path.dirname(library.path) : repository.path) ?? undefined;
      }
      const changed = source.inputs.filter((input, index) => current[index] !== baseline[index]);
      if (changed.length) return { status: 'changed', inputs: changed, sinceBuild: Boolean(recorded), ...(command && { command }) };
      if (current.includes(null)) return { status: 'unknown' };
      if (!recorded) return { status: 'unchanged-since-open' };
      const [saved, built] = await Promise.all([document, receipt.artifact].map(file => localFileVersion(library.path, file)));
      if (!saved || !built || built !== receipt.artifactVersion) return { status: 'unknown' };
      if (source.comparison?.saved !== saved || source.comparison?.built !== built || source.comparison?.file !== receipt.artifact) {
        const [a, b] = await Promise.all([document, receipt.artifact].map(file =>
          readLocalBytes(library.path, file, BUNDLE_LIMITS.bundleBytes, { singleLink: true })));
        if (!a || !b) return { status: 'unknown' };
        source.comparison = { saved, built, file: receipt.artifact, same: a.equals(b) };
      }
      return source.comparison.same ? { status: 'unchanged-since-build', diskVersion: saved }
        : { status: 'different-from-build', artifact: receipt.artifact };
    } catch { return { status: 'unknown' }; }
  }
  async function startRecording(document, options, workingRoot) {
    const source = sources.get(document);
    if (!source) throw new Error('The document has no mapSources entry in this project.');
    await Promise.all([checkDirectory(repository), checkDirectory(library)]);
    const outputDir = options['out-dir'];
    const output = path.relative(library.path, path.resolve(outputDir)).split(path.sep).join('/');
    if (!output.startsWith(path.posix.join(path.posix.dirname(document), 'artifacts') + '/') || !artifactPath(document, output + '/candidate.locus-map.json')) {
      throw new Error('--record-for requires an output directory within the registered diagram folder’s artifacts directory.');
    }
    const recipe = recordedInvocation(options, repository.path, source.inputs, path.join(library.path, document));
    const record = path.join(library.path, receiptName(document));
    const directory = { path: path.dirname(record), identity: await directoryIdentity(path.dirname(record)) };
    const guard = async () => {
      await Promise.all([checkDirectory(library), checkDirectory(repository), checkDirectory(directory)]);
    };
    await guard();
    if (await realpath(path.dirname(path.resolve(outputDir))) !== path.dirname(path.resolve(outputDir))) {
      throw new Error('The candidate output directory must have a regular parent.');
    }
    const relativeRecord = receiptName(document);
    const recordVersion = await localFileVersion(library.path, relativeRecord);
    let corrupt;
    if (recordVersion) {
      // Preserve an unrecognized regular sidecar if the operator records a new successful build.
      const bytes = await readLocalBytes(library.path, relativeRecord, 128 * 1024, { singleLink: true });
      try { await readReceipt(library, document); } catch { corrupt = bytes; }
    }
    const before = await versions(source);
    if (before.includes(null)) throw new Error('A declared map input is missing.');
    return async bundlePath => {
      const artifact = path.relative(library.path, path.resolve(bundlePath)).split(path.sep).join('/');
      if (!artifactPath(document, artifact) || path.dirname(path.resolve(bundlePath)) !== path.resolve(outputDir)) throw new Error('Unexpected candidate for the build input record.');
      const artifactVersion = await localFileVersion(library.path, artifact);
      if (!artifactVersion) throw new Error('The verified build output is missing.');
      const lock = await acquireDocumentLock(record, { checkParents: guard, role: 'build' });
      try {
        const data = { format: 'locus-map.build-inputs', version: 1, document, artifact, artifactVersion, workingRoot, recipe, inputs: source.inputs, versions: before };
        const text = JSON.stringify(data) + '\n';
        if (Buffer.byteLength(text) > 128 * 1024) throw new Error('Build input record exceeds the size limit.');
        const temp = path.join(directory.path, '.build-inputs-' + randomUUID() + '.tmp');
        const handle = await open(temp, 'wx', 0o600);
        try {
          try { await handle.writeFile(text); await handle.sync(); }
          finally { await handle.close(); }
          if (!isDeepStrictEqual(await versions(source), before)) throw new Error('Declared inputs changed during the build.');
          if (await localFileVersion(library.path, relativeRecord) !== recordVersion) throw new Error('Another build changed the input record.');
          if (await localFileVersion(library.path, artifact) !== artifactVersion) throw new Error('The verified build output changed.');
          await lock.check();
          if (corrupt) {
            const backup = await open(record + '.recovered-' + randomUUID(), 'wx', 0o600);
            try { await backup.writeFile(corrupt); } finally { await backup.close(); }
          }
          await rename(temp, record);
        } finally {
          await guard();
          await rm(temp, { force: true });
        }
      } finally { await lock.release(); }
    };
  }
  return { inspect, startRecording };
}
