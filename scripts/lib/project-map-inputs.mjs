import { createHash, randomUUID } from 'node:crypto';
import { lstat, mkdir, open, realpath, rename, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { isPortablePath } from '../../src/contract/safety.js';
import { localFileVersion, readLocalBytes } from '../../src/freshness/local.js';
import { BUNDLE_LIMITS } from '../../src/bundle/safety.js';
import { acquireDocumentLock } from '../../src/bundle/localDocument.mjs';
import { rebuildCommand, recordedInvocation } from './map-build-invocation.mjs';
import { captureDirectory, directoryIdentity } from './library-directory.mjs';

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

const legacyReceiptName = document => path.posix.join(path.posix.dirname(document), '.' + path.posix.basename(document) + '.build-inputs.json');
const stateReceiptFileName = (libraryPath, document) => `${createHash('sha256').update(`${libraryPath}\0${document}`).digest('hex')}.build-inputs.json`;
const mainCatalogReceiptFileName = (libraryPath, document) => `${createHash('sha256').update(`${libraryPath}\0${document}\0project-catalog`).digest('hex')}.build-inputs.json`;

const SHELL_SAFE = /^[a-zA-Z0-9_./:=-]+$/;
const shellArg = value => (SHELL_SAFE.test(value) ? value : "'" + value.replaceAll("'", "'\"'\"'") + "'");

function formatMainRebuildCommand({ libraryPath, sourcePath = 'main/main.mjs', displayBase }) {
  const fullSource = path.join(libraryPath, ...sourcePath.split('/'));
  let sourceArg = fullSource;
  if (displayBase) {
    const rel = path.relative(displayBase, fullSource);
    if (rel && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel)) {
      sourceArg = rel.split(path.sep).join('/');
    }
  }
  return `locus-map build --source ${shellArg(sourceArg)}`;
}

function normalizeMainTopicEntry(topic) {
  if (!topic || typeof topic !== 'object' || Array.isArray(topic)) return null;
  if (typeof topic.slug !== 'string' || !topic.slug || typeof topic.title !== 'string'
    || typeof topic.mapPath !== 'string' || !topic.mapPath
    || !['map', 'sketch'].includes(topic.kind)
    || !['available', 'unbuilt', 'unavailable'].includes(topic.status)
    || (topic.question !== null && topic.question !== undefined && typeof topic.question !== 'string')
    || (topic.rootViewId !== null && topic.rootViewId !== undefined && typeof topic.rootViewId !== 'string')) {
    return null;
  }
  const rawChildren = topic.children ?? [];
  if (!Array.isArray(rawChildren)) return null;
  const children = [];
  for (const child of rawChildren) {
    const normalized = normalizeMainTopicEntry(child);
    if (!normalized) return null;
    children.push(normalized);
  }
  return {
    slug: topic.slug,
    title: topic.title,
    question: topic.question ?? null,
    mapPath: topic.mapPath,
    rootViewId: topic.rootViewId ?? null,
    kind: topic.kind,
    status: topic.status,
    children,
  };
}

function normalizeMainTopics(topics) {
  if (!Array.isArray(topics) || topics.length > 128) return null;
  const out = [];
  for (const topic of topics) {
    const normalized = normalizeMainTopicEntry(topic);
    if (!normalized) return null;
    out.push(normalized);
  }
  return out;
}

function flattenTopicMap(topics, map = new Map()) {
  for (const topic of topics ?? []) {
    map.set(topic.slug, topic);
    if (topic.children?.length) flattenTopicMap(topic.children, map);
  }
  return map;
}

function diffMainTopics(previousTopics, currentTopics) {
  const prev = flattenTopicMap(previousTopics);
  const curr = flattenTopicMap(currentTopics);
  const added = [];
  const removed = [];
  const changed = [];
  for (const [slug, topic] of curr) {
    const prior = prev.get(slug);
    if (!prior) added.push(slug);
    else if (
      prior.title !== topic.title
      || prior.question !== topic.question
      || prior.mapPath !== topic.mapPath
      || prior.rootViewId !== topic.rootViewId
      || prior.kind !== topic.kind
      || prior.status !== topic.status
    ) {
      changed.push(slug);
    }
  }
  for (const slug of prev.keys()) {
    if (!curr.has(slug)) removed.push(slug);
  }
  return { added, removed, changed };
}

const DARWIN_SYSTEM_LINKS = new Set(['/var', '/tmp', '/etc']);

export class LocalStateDirectoryError extends Error {
  constructor(message) {
    super(message);
    this.name = 'LocalStateDirectoryError';
  }
}

async function mkdirOnce(directory) {
  try { await mkdir(directory, { mode: 0o700 }); }
  catch (error) { if (error.code !== 'EEXIST') throw error; }
}

async function canonicalTarget(targetPath) {
  let cursor = path.resolve(targetPath);
  const suffix = [];
  while (true) {
    try {
      const resolved = await realpath(cursor);
      return suffix.length ? path.join(resolved, ...suffix.reverse()) : resolved;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      const parent = path.dirname(cursor);
      if (parent === cursor) return path.resolve(targetPath);
      suffix.push(path.basename(cursor));
      cursor = parent;
    }
  }
}

function isSameOrInside(candidate, root) {
  if (!candidate || !root) return false;
  const rel = path.relative(root, candidate);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

async function assertNoSymlinkAncestors(targetPath, label) {
  let cursor = path.resolve(targetPath);
  while (true) {
    const stat = await lstat(cursor).catch(error => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (stat) break;
    const parent = path.dirname(cursor);
    if (parent === cursor) return;
    cursor = parent;
  }
  for (let current = cursor; ; current = path.dirname(current)) {
    const stat = await lstat(current);
    if (stat.isSymbolicLink()) {
      if (process.platform === 'darwin' && DARWIN_SYSTEM_LINKS.has(current)) {
        if (current === path.dirname(current)) break;
        continue;
      }
      throw new LocalStateDirectoryError(`The local ${label} state directory must be a regular directory.`);
    }
    if (!stat.isDirectory()) {
      throw new LocalStateDirectoryError(`The local ${label} state directory must be a regular directory.`);
    }
    if (current === path.dirname(current)) break;
  }
}

export async function resolveLocalStateDirectory(create, {
  subdir = 'build-inputs',
  label = 'build-input',
  library,
  repository,
  extraBoundaries = [],
} = {}) {
  const home = await realpath(os.homedir()).catch(() => null);
  const expandedBoundaries = [];
  const seenExpanded = new Set();
  const addBoundaryPath = async raw => {
    const rawPath = typeof raw === 'string' ? raw : raw?.path;
    if (!rawPath) return;
    const resolvedRaw = path.resolve(rawPath);
    if (!seenExpanded.has(resolvedRaw)) {
      seenExpanded.add(resolvedRaw);
      expandedBoundaries.push(resolvedRaw);
    }
    const canon = await canonicalTarget(resolvedRaw);
    if (!seenExpanded.has(canon)) {
      seenExpanded.add(canon);
      expandedBoundaries.push(canon);
    }
  };
  await addBoundaryPath(library);
  await addBoundaryPath(repository);
  const rawLibraryPath = typeof library === 'string' ? library : library?.path;
  if (rawLibraryPath) {
    for (const lib of [path.resolve(rawLibraryPath), await canonicalTarget(rawLibraryPath)]) {
      const parent = path.dirname(lib);
      if (path.basename(lib) === '.locus-map' && parent !== lib && (!home || parent !== home)) {
        await addBoundaryPath(parent);
      }
    }
  }
  for (const boundary of extraBoundaries) await addBoundaryPath(boundary);

  const assertOutside = candidate => {
    if (expandedBoundaries.some(root => isSameOrInside(candidate, root))) {
      throw new LocalStateDirectoryError(`The local ${label} state directory must be outside the repository and diagram library.`);
    }
  };

  const override = process.env.LOCUS_MAP_STATE_DIR;
  if (override) {
    const rawTarget = path.resolve(override);
    assertOutside(rawTarget);
    const target = await canonicalTarget(rawTarget);
    assertOutside(target);
    await assertNoSymlinkAncestors(rawTarget, label);
    if (create) await mkdir(target, { recursive: true, mode: 0o700 });
    const stat = await lstat(target).catch(error => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (!stat) return null;
    await assertNoSymlinkAncestors(rawTarget, label);
    const resolved = await realpath(target);
    assertOutside(resolved);
    if (!stat.isDirectory() || resolved !== target) {
      throw new LocalStateDirectoryError(`The local ${label} state directory must be a regular directory.`);
    }
    return { path: target, identity: await directoryIdentity(target) };
  }

  if (!home) {
    throw new LocalStateDirectoryError(`The local ${label} state directory is unavailable.`);
  }
  const locusDir = path.join(home, '.locus-map');
  const stateDir = path.join(locusDir, subdir);
  assertOutside(stateDir);
  for (const dir of [locusDir, stateDir]) {
    if (create) await mkdirOnce(dir);
    const stat = await lstat(dir).catch(error => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (!stat) return null;
    if (!stat.isDirectory() || await realpath(dir) !== dir) {
      throw new LocalStateDirectoryError(`The local ${label} state directory must be a regular directory.`);
    }
  }
  assertOutside(stateDir);
  return { path: stateDir, identity: await directoryIdentity(stateDir) };
}

function artifactPath(document, file) {
  return isPortablePath(file) && file.endsWith('.locus-map.json')
    && file.startsWith(path.posix.join(path.posix.dirname(document), 'artifacts') + '/');
}

async function readReceipt(library, repository, document) {
  // Security invariant: build-input receipts (which carry rebuild command recipes)
  // are read exclusively from machine-local state outside the repository checkout.
  const stateDir = await resolveLocalStateDirectory(false, { library, repository });
  if (!stateDir) return null;
  const bytes = await readLocalBytes(stateDir.path, stateReceiptFileName(library.path, document), 128 * 1024, { singleLink: true });
  if (!bytes) return null;
  const data = JSON.parse(bytes);
  if (data.format !== 'locus-map.build-inputs' || data.version !== 1
    || data.libraryPath !== library.path || data.repositoryPath !== repository.path
    || data.document !== document || !['source', 'project'].includes(data.workingRoot)
    || !artifactPath(document, data.artifact) || typeof data.artifactVersion !== 'string'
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
    if (entry.inputs.some(input => [document, path.join(library.path, legacyReceiptName(entry.document))].includes(path.join(repository.path, input)))) {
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
      const [current, receipt] = await Promise.all([versions(source), readReceipt(library, repository, document)]);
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
    const stateDir = await resolveLocalStateDirectory(true, { library, repository });
    const relativeRecord = stateReceiptFileName(library.path, document);
    const record = path.join(stateDir.path, relativeRecord);
    const guard = async () => {
      await Promise.all([checkDirectory(library), checkDirectory(repository), checkDirectory(stateDir)]);
    };
    await guard();
    if (await realpath(path.dirname(path.resolve(outputDir))) !== path.dirname(path.resolve(outputDir))) {
      throw new Error('The candidate output directory must have a regular parent.');
    }
    const recordVersion = await localFileVersion(stateDir.path, relativeRecord);
    let corrupt;
    if (recordVersion) {
      // Preserve an unrecognized regular sidecar if the operator records a new successful build.
      const bytes = await readLocalBytes(stateDir.path, relativeRecord, 128 * 1024, { singleLink: true });
      try { await readReceipt(library, repository, document); } catch { corrupt = bytes; }
    }
    const before = await versions(source);
    if (before.includes(null)) throw new Error('A declared map input is missing.');
    const recordBuild = async bundlePath => {
      const artifact = path.relative(library.path, path.resolve(bundlePath)).split(path.sep).join('/');
      if (!artifactPath(document, artifact) || path.dirname(path.resolve(bundlePath)) !== path.resolve(outputDir)) throw new Error('Unexpected candidate for the build input record.');
      const artifactVersion = await localFileVersion(library.path, artifact);
      if (!artifactVersion) throw new Error('The verified build output is missing.');
      const lock = await acquireDocumentLock(record, { checkParents: guard, role: 'build' });
      try {
        const data = {
          format: 'locus-map.build-inputs',
          version: 1,
          libraryPath: library.path,
          repositoryPath: repository.path,
          document,
          artifact,
          artifactVersion,
          workingRoot,
          recipe,
          inputs: source.inputs,
          versions: before,
        };
        const text = JSON.stringify(data) + '\n';
        if (Buffer.byteLength(text) > 128 * 1024) throw new Error('Build input record exceeds the size limit.');
        const temp = path.join(stateDir.path, '.build-inputs-' + randomUUID() + '.tmp');
        const handle = await open(temp, 'wx', 0o600);
        try {
          try { await handle.writeFile(text); await handle.sync(); }
          finally { await handle.close(); }
          if (!isDeepStrictEqual(await versions(source), before)) throw new Error('Declared inputs changed during the build.');
          if (await localFileVersion(stateDir.path, relativeRecord) !== recordVersion) throw new Error('Another build changed the input record.');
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
    // A successful recording must cover the native source, its includes and
    // all packaged materials. Check before publication, while we can still stop.
    recordBuild.checkInputs = async (files, originals, sourceRoot) => {
      // The viewer resolves the portable references from the registered root.
      // Rebasing just the receipt could track a different file from the one shown.
      if (sourceRoot && await realpath(sourceRoot) !== repository.path) {
        throw new Error('For a recorded PlantUML build, use the registered source_root as --source-root and make original paths relative to it.');
      }
      const names = files.map(file => path.relative(repository.path, file).split(path.sep).join('/')).concat(originals);
      const missing = [...new Set(names)].filter(file => !source.inputs.includes(file));
      if (missing.length) throw new Error('Declare these PlantUML inputs in mapSources: ' + missing.join(', '));
    };
    return recordBuild;
  }
  return { inspect, startRecording };
}

/**
 * Prepare a build-input recorder for `locus-map build --record-for`.
 * Uses the matching registered project when `cwd` is an authorized `source_root`,
 * and falls back to the local `<cwd>/.locus-map/locus-map.toml` for unregistered repos.
 */
export async function prepareBuildInputRecord({ cwd = process.cwd(), document, options, registryFile }) {
  const { readProjectRegistry } = await import('./project-registry.mjs');
  const registry = await readProjectRegistry(cwd, registryFile);
  if (registry) {
    try {
      if (registry.hasSourceRootMatch) {
        return await registry.startMapInputRecord(document, options);
      }
    } finally {
      await registry.close();
    }
  }
  const { readLibraryManifest } = await import('./library-manifest.mjs');
  const repo = await captureDirectory(cwd);
  const lib = await captureDirectory(path.join(repo.path, '.locus-map'), false);
  const manifestResult = await readLibraryManifest(lib);
  if (!manifestResult.manifest?.mapSources?.length) {
    throw new Error('--record-for requires a mapSources entry in .locus-map/locus-map.toml.');
  }
  const mapInputs = await bindMapInputs(repo, lib, manifestResult.manifest.mapSources);
  return mapInputs.startRecording(document, options, 'source');
}

async function readMainCatalogReceipt(library, repository, document, extraBoundaries = []) {
  // Security invariant: main-page build receipts are read strictly from machine-local state
  // outside the repository checkout and diagram library, with single-link checks.
  const stateDir = await resolveLocalStateDirectory(false, { library, repository, extraBoundaries });
  if (!stateDir) return null;
  const bytes = await readLocalBytes(stateDir.path, mainCatalogReceiptFileName(library.path, document), 128 * 1024, { singleLink: true });
  if (!bytes) return null;
  const data = JSON.parse(bytes);
  const topics = normalizeMainTopics(data?.topics);
  if (
    data?.format !== 'locus-map.main-build-inputs'
    || data.version !== 1
    || data.libraryPath !== library.path
    || data.document !== document
    || !isPortablePath(data.sourcePath)
    || !topics
  ) {
    throw new Error('Invalid local main-page build-input record.');
  }
  return { ...data, topics };
}

/**
 * Record the built `project.topics` snapshot for `<library>/main/main.locus-map.json`
 * in machine-local state outside git (preserving symlink, single-link, lock, and atomic publish guards).
 */
export async function recordMainCatalogSnapshot({
  libraryPath,
  repositoryPath,
  extraBoundaryPaths = [],
  document = 'main/main.locus-map.json',
  sourcePath = 'main/main.mjs',
  topics,
}) {
  if (!isPortablePath(document) || !isPortablePath(sourcePath)) {
    throw new Error('Invalid main-page document or source path.');
  }
  const normalizedTopics = normalizeMainTopics(topics);
  if (!normalizedTopics) throw new Error('Invalid project topics snapshot for main-page receipt.');
  const library = await captureDirectory(libraryPath);
  if (!library.identity) throw new Error('The diagram library directory is unavailable.');
  const repository = repositoryPath ? await captureDirectory(repositoryPath, true) : null;
  const seenBoundaries = new Set([library.path, ...(repository?.path ? [repository.path] : [])]);
  const extraBoundaries = [];
  const pushAlias = raw => {
    const resolvedRaw = path.resolve(raw);
    if (!seenBoundaries.has(resolvedRaw)) {
      seenBoundaries.add(resolvedRaw);
      extraBoundaries.push({ path: resolvedRaw, identity: null });
    }
  };
  if (repositoryPath) pushAlias(repositoryPath);
  for (const rawBoundary of extraBoundaryPaths) {
    if (!rawBoundary) continue;
    const captured = await captureDirectory(rawBoundary, true);
    if (captured?.path && !seenBoundaries.has(captured.path)) {
      seenBoundaries.add(captured.path);
      extraBoundaries.push(captured);
    }
    pushAlias(rawBoundary);
  }
  const stateDir = await resolveLocalStateDirectory(true, {
    library,
    repository,
    extraBoundaries,
  });
  const relativeRecord = mainCatalogReceiptFileName(library.path, document);
  const record = path.join(stateDir.path, relativeRecord);
  const guard = async () => {
    await Promise.all([
      checkDirectory(library),
      checkDirectory(stateDir),
      ...(repository?.identity ? [checkDirectory(repository)] : []),
      ...extraBoundaries.filter(boundary => boundary.identity).map(boundary => checkDirectory(boundary)),
    ]);
  };
  await guard();
  const lock = await acquireDocumentLock(record, { checkParents: guard, role: 'build' });
  try {
    const data = {
      format: 'locus-map.main-build-inputs',
      version: 1,
      libraryPath: library.path,
      document,
      sourcePath,
      topics: normalizedTopics,
    };
    const text = JSON.stringify(data) + '\n';
    if (Buffer.byteLength(text) > 128 * 1024) throw new Error('Main-page build-input record exceeds the size limit.');
    const temp = path.join(stateDir.path, '.main-build-inputs-' + randomUUID() + '.tmp');
    const handle = await open(temp, 'wx', 0o600);
    try {
      try { await handle.writeFile(text); await handle.sync(); }
      finally { await handle.close(); }
      await lock.check();
      await rename(temp, record);
    } finally {
      await guard();
      await rm(temp, { force: true });
    }
  } finally {
    await lock.release();
  }
}

/**
 * Inspect whether the library's discovered `project.topics` changed since `main/main.mjs`
 * was last built (from machine-local state outside git) or since the viewer opened.
 * Never executes `main.mjs`.
 */
export async function inspectMainCatalogFreshness({
  library,
  repository = null,
  extraBoundaries = [],
  document = 'main/main.locus-map.json',
  sourcePath = 'main/main.mjs',
  currentTopics,
  openBaseline = null,
  displayBase = null,
}) {
  const normalizedCurrent = normalizeMainTopics(currentTopics);
  if (!normalizedCurrent) return { status: 'unknown' };
  try {
    await checkDirectory(library);
    const repoGuard = repository?.identity ? repository : null;
    if (repoGuard) await checkDirectory(repoGuard);
    const extraGuards = extraBoundaries.filter(Boolean);
    for (const boundary of extraGuards) {
      if (boundary?.identity) await checkDirectory(boundary);
    }
    const receipt = await readMainCatalogReceipt(library, repository, document, extraGuards);
    const baseline = receipt ? receipt.topics : normalizeMainTopics(openBaseline);
    if (!baseline) return { status: 'unchanged', sinceBuild: false };
    if (isDeepStrictEqual(baseline, normalizedCurrent)) {
      return { status: 'unchanged', sinceBuild: Boolean(receipt) };
    }
    const { added, removed, changed } = diffMainTopics(baseline, normalizedCurrent);
    return {
      status: 'project-changed',
      sinceBuild: Boolean(receipt),
      added,
      removed,
      changed,
      command: formatMainRebuildCommand({ libraryPath: library.path, sourcePath, displayBase }),
    };
  } catch {
    return { status: 'unknown' };
  }
}
