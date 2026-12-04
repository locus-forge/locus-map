import { isPortablePath, isSafeUrl } from '../contract/index.js';
import { inspectWorktree, isCommit, isRegularBlob, prepareRepository, readTree, readSourceBlob, listSourcePaths } from '../freshness/git.js';
import { hashLocalFile, localRoot, readLocalSource } from '../freshness/local.js';
import { MapAuthoringError } from './mapAuthoring.js';
import { copyFile, mkdir, realpath, rm, lstat } from 'node:fs/promises';
import { constants } from 'node:fs';
import { dirname, resolve, relative, isAbsolute } from 'node:path';

const refusal = (code, path, message) => new MapAuthoringError([{ code, path, message }]);

function repositoryUrl(source) {
  const suffix = `#L${source.lines.start}-L${source.lines.end}`;
  return `${source.repository}/blob/${source.revision}/${source.path}${suffix}`;
}

export async function materializeSourceEvidence(sources, bindings) {
  const evidence = {};
  for (const source of sources) {
    const path = `/sources/${source.id}`;
    if (!isPortablePath(source.path)) throw refusal('UNSAFE_SOURCE_PATH', `${path}/path`, 'Source path must be portable.');
    if (source.type === 'repository') {
      if (!isSafeUrl(source.repository, { repository: true })) throw refusal('UNSAFE_REPOSITORY', `${path}/repository`, 'Repository identity must be credential-free HTTPS.');
      const binding = bindings.repositories?.[source.repository];
      if (!binding) throw refusal('REPOSITORY_BINDING_REQUIRED', path, `No local binding was supplied for ${source.repository}.`);
      const repo = await prepareRepository({ root: binding.root, targetRevision: source.revision });
      if (!(await isCommit(repo, source.revision))) throw refusal('REVISION_UNAVAILABLE', `${path}/revision`, 'The exact cited revision is not available locally.');
      const tree = await readTree(repo, source.revision, [source.path]);
      const entry = tree.get(source.path);
      if (!isRegularBlob(entry)) throw refusal('SOURCE_BLOB_REQUIRED', `${path}/path`, 'The cited path must be a regular Git blob at the exact revision.');
      if (repo.head === source.revision) {
        const worktree = await inspectWorktree(repo, [source.path], tree);
        const dirty = worktree.get(source.path);
        if (dirty) throw refusal(dirty.code ?? 'DIRTY_CITED_PATH', `${path}/path`, 'A local change cannot be cited as HEAD; use a committed revision or an explicit document snapshot.');
      }
      await readSourceRange({ type: source.type, identity: source.repository, revision: source.revision, root: binding.root, path: '' }, source.path, source.lines);
      evidence[source.id] = {
        state: 'available',
        source: { type: 'repository', repository: source.repository, revision: source.revision, path: source.path, lineRange: source.lines, contentHash: `git-${repo.algorithm}:${entry.hash}` },
        freshness: { status: 'unknown' }, url: repositoryUrl(source),
      };
    } else if (source.type === 'document') {
      const binding = bindings.documents?.[source.path];
      if (!binding) throw refusal('DOCUMENT_BINDING_REQUIRED', path, `No local snapshot binding was supplied for ${source.path}.`);
      const root = await localRoot(binding.root);
      const hash = await hashLocalFile(root, binding.path, 'sha256');
      if (!hash) throw refusal('DOCUMENT_SNAPSHOT_REQUIRED', path, 'The designated local document snapshot is unavailable.');
      if (binding.revision !== source.revision || source.revision !== `sha256:${hash.hash}`) throw refusal('DOCUMENT_SNAPSHOT_CHANGED', path, 'The accepted document copy changed or belongs to a different revision.');
      await readSourceRange({ type: source.type, identity: source.path, revision: source.revision, root, path: binding.path }, source.path, source.lines);
      evidence[source.id] = {
        state: 'available',
        source: { type: 'document', path: source.path, contentHash: `sha256:${hash.hash}`, lineRange: source.lines },
        freshness: { status: 'unknown' },
      };
    } else throw refusal('SOURCE_TYPE_UNSUPPORTED', `${path}/type`, 'Source type must be repository or document.');
  }
  return evidence;
}

/** Observation of the original, separate from the unchanged semantic model of the accepted copy. */
export async function observeDocumentOrigins(sources, bindings) {
  const observations = [];
  for (const source of sources.filter(item => item.type === 'document')) {
    const binding = bindings.documents?.[source.path];
    if (!binding?.origin || !isPortablePath(binding.origin.path)) throw refusal('DOCUMENT_ORIGIN_REQUIRED', `/sources/${source.id}`, 'The accepted copy must keep a separate pointer to the external original.');
    const base = { sourceId: source.id, snapshotRevision: source.revision };
    try {
      const current = await hashLocalFile(await localRoot(binding.origin.root), binding.origin.path, 'sha256');
      if (!current) throw new Error('The original is unavailable.');
      const observedRevision = `sha256:${current.hash}`;
      observations.push({ ...base, status: observedRevision === source.revision ? 'unchanged' : 'changed', observedRevision });
    } catch (error) {
      observations.push({ ...base, status: 'unavailable', reason: 'The original is unavailable during the local binding check.' });
    }
  }
  return observations;
}

function contains(parent, child) {
  const path = relative(parent, child);
  return path === '' || path === '.' || (!path.startsWith('../') && path !== '..' && !isAbsolute(path));
}

/** Read-only. Prepared paths are not yet materialized run inputs. */
export async function inspectDocumentSnapshots(sources, snapshotDirectory) {
  const root = resolve(snapshotDirectory);
  if (root !== resolve(await realpath(dirname(root)), root.split('/').at(-1))) throw refusal('SNAPSHOT_ROOT', '/snapshotDirectory', 'The parent of the copy directory must be an accessible real path.');
  try { await lstat(root); throw refusal('SNAPSHOT_EXISTS', '/snapshotDirectory', 'Copies require a new directory; existing inputs are preserved.'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const prepared = [], copies = [];
  for (const [index, source] of sources.entries()) {
    if (source.type === 'repository') { prepared.push({ ...source, originRoot: '', originPath: '' }); continue; }
    if (source.type !== 'document' || !isPortablePath(source.path)) throw refusal('DOCUMENT_SOURCE', '/sources', 'Expected a document with a portable path.');
    const originRoot = await localRoot(source.root);
    if (contains(root, originRoot) || contains(root, resolve(originRoot, source.path))) throw refusal('SNAPSHOT_OVERLAP', '/snapshotDirectory', 'The copy directory cannot contain the original input.');
    const original = await hashLocalFile(originRoot, source.path, 'sha256');
    if (!original) throw refusal('DOCUMENT_UNAVAILABLE', '/sources', 'The original document is unavailable before research.');
    // Narrow exact-byte boundary of a deliberately frozen external document.
    const revision = `sha256:${original.hash}`;
    if (source.revision !== 'snapshot' && source.revision !== revision) throw refusal('DOCUMENT_REVISION', '/sources/revision', 'The original does not match the explicitly selected revision; for a new copy, set snapshot.');
    const path = `document-${index + 1}.source`;
    prepared.push({ ...source, root, path, revision, originRoot, originPath: source.path });
    copies.push({ originRoot, originPath: source.path, path, revision });
  }
  return { root, sources: prepared, copies };
}

/** Explicit materialization of new inputs; does not overwrite originals or prior directories. */
export async function materializeDocumentSnapshots(plan) {
  if (!plan.copies.length) return plan.sources;
  await mkdir(plan.root);
  try {
    for (const copy of plan.copies) {
      if (!isPortablePath(copy.path) || !isPortablePath(copy.originPath)) throw refusal('SNAPSHOT_PATH', '/copies', 'Non-portable copy path.');
      await copyFile(resolve(copy.originRoot, copy.originPath), resolve(plan.root, copy.path), constants.COPYFILE_EXCL);
      const actual = await hashLocalFile(plan.root, copy.path, 'sha256');
      if (!actual || `sha256:${actual.hash}` !== copy.revision) throw refusal('DOCUMENT_CHANGED_DURING_SNAPSHOT', '/copies', 'The document changed between selection and copying; the input was not accepted.');
    }
    return plan.sources;
  } catch (error) {
    await rm(plan.root, { recursive: true, force: true });
    throw error;
  }
}

export const SOURCE_READ_BYTES = 16384;
const closedQuery = (value, fields) => value && typeof value === 'object' && !Array.isArray(value)
  && Object.keys(value).length === fields.length && fields.every(key => Object.hasOwn(value, key));
const byteSize = value => Buffer.byteLength(JSON.stringify(value), 'utf8');
const sourceReadError = (code, message) => refusal(code, '/source-read', message);
const safeSourcePath = value => isPortablePath(value) && !/[\u0000-\u001f\u007f]/u.test(value);
function sourceText(bytes) {
  try {
    const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text)) throw new Error();
    return text;
  } catch { throw sourceReadError('SOURCE_TEXT_REQUIRED', 'Only supported UTF-8 text can be read through this interface.'); }
}

/** A bounded observation, never an accepted fact or proof that the model understood it. */
export async function readSourceObservation(bindings, sources, query) {
  return observeSource(bindings, sources, query, {});
}

async function observeSource(bindings, sources, query, snapshot) {
  if (!Array.isArray(bindings) || !bindings.length) throw sourceReadError('SOURCE_SCOPE_REQUIRED', 'Explicit coordinator source bindings are required.');
  const byId = closedQuery(query, ['kind', 'sourceId', 'start']) && query.kind === 'excerpt';
  const byScope = closedQuery(query, ['kind', 'scopeIndex', 'path', 'start', 'end']) && query.kind === 'excerpt';
  const discovery = closedQuery(query, ['kind', 'scopeIndex', 'after']) && query.kind === 'paths';
  if (!byId && !byScope && !discovery) throw sourceReadError('SOURCE_QUERY_SHAPE', 'Use one closed source excerpt or path-discovery query.');
  const source = byId ? sources.find(row => row.id === query.sourceId) : null;
  if (byId && !source) throw sourceReadError('UNKNOWN_SOURCE', 'The source ID is absent from this admitted prefix.');
  const scopeIndex = byId ? bindings.findIndex(row => row.type === source.type && row.revision === source.revision
    && row.identity === (source.type === 'repository' ? source.repository : source.path)
    && (row.type === 'document' || row.path === '' || source.path === row.path || source.path.startsWith(row.path + '/'))) : query.scopeIndex;
  if (!Number.isSafeInteger(scopeIndex) || scopeIndex < 0 || scopeIndex >= bindings.length) throw sourceReadError('SOURCE_SCOPE_MISMATCH', 'The selected source scope is unavailable.');
  const binding = bindings[scopeIndex];
  const scope = { type: binding.type, identity: binding.identity, revision: binding.revision, path: binding.type === 'repository' ? binding.path : '' };
  const repo = binding.type === 'repository' ? snapshot.repo ??= await prepareRepository({ root: binding.root, targetRevision: binding.revision }) : null;
  if (discovery) {
    if (typeof query.after !== 'string' || query.after && !safeSourcePath(query.after)) throw sourceReadError('SOURCE_CURSOR', 'A portable previous path or the empty initial cursor is required.');
    const paths = repo ? await listSourcePaths(repo, binding.revision, binding.path) : [binding.identity];
    if (paths.some(path => !safeSourcePath(path))) throw sourceReadError('SOURCE_PATH_UNSUPPORTED', 'The source tree contains a path unsupported by this text interface.');
    const start = query.after === '' ? 0 : paths.indexOf(query.after) + 1;
    if (query.after && start === 0) throw sourceReadError('SOURCE_CURSOR', 'The previous path does not belong to this exact source tree.');
    let count = Math.min(200, paths.length - start), result;
    do {
      result = { schemaVersion: 1, request: query, scope, paths: paths.slice(start, start + count), nextAfter: start + count < paths.length ? paths[start + count - 1] : null };
      if (byteSize(result) <= SOURCE_READ_BYTES) return result;
      count--;
    } while (count > 0);
    throw sourceReadError('SOURCE_PATH_LIMIT', 'One path and its metadata exceed the response byte limit.');
  }
  const path = byId ? source.path : query.path;
  if (!safeSourcePath(path) || (repo ? !(binding.path === '' || path === binding.path || path.startsWith(binding.path + '/')) : path !== binding.identity)) throw sourceReadError('SOURCE_SCOPE_MISMATCH', 'The path is outside the coordinator source scope.');
  if (!snapshot.lines) {
    let bytes;
    if (repo) bytes = await readSourceBlob(repo, binding.revision, path);
    else {
      const document = await readLocalSource(await localRoot(binding.root), binding.path);
      if (!document || document.revision !== binding.revision) throw sourceReadError('DOCUMENT_SNAPSHOT_CHANGED', 'The accepted document copy is unavailable or changed.');
      bytes = document.bytes;
    }
    snapshot.lines = sourceText(bytes).split(/\r?\n/u);
    if (snapshot.lines.at(-1) === '') snapshot.lines.pop();
  }
  const lines = snapshot.lines;
  const start = byId && query.start === null ? source.lines.start : query.start, wantedEnd = byId ? source.lines.end : query.end === null ? lines.length : query.end;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(wantedEnd) || start < 1 || wantedEnd < start || wantedEnd > lines.length
      || byId && start < source.lines.start) {
    const error = sourceReadError('SOURCE_RANGE', 'The exact requested line range is unavailable.');
    error.emptySource = lines.length === 0;
    throw error;
  }
  let end = Math.min(wantedEnd, start + 199);
  while (end >= start) {
    const result = { schemaVersion: 1, request: query, scope, path, sourceId: source?.id ?? '', lines: { start, end }, text: lines.slice(start - 1, end).join('\n'), nextStart: end < wantedEnd ? end + 1 : null };
    if (byteSize(result) <= SOURCE_READ_BYTES) return result;
    end--;
  }
  throw sourceReadError('SOURCE_LINE_LIMIT', 'One source line and its metadata exceed the response byte limit.');
}

/** Consume every bounded page; an admitted first excerpt is not a completed range check. */
export async function readSourceRange(binding, path, lines) {
  const snapshot = {};
  let start = lines?.start ?? 1;
  do {
    try {
      const observation = await observeSource([binding], [], {
        kind: 'excerpt', scopeIndex: 0, path, start, end: lines?.end ?? null,
      }, snapshot);
      start = observation.nextStart;
    } catch (error) {
      // Empty text is an available whole file, but cannot produce an excerpt's line range.
      if (lines === undefined && error.emptySource === true) return;
      throw error;
    }
  } while (start !== null);
}
