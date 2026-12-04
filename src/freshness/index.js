import { isPortablePath, isSafeUrl, parseAndValidate } from '../contract/index.js';
import { copyJson } from '../contract/safety.js';
import { absoluteRoot, failure, fullRevision, hashLocalFile, localRoot, ObservationError } from './local.js';
import { inspectWorktree, isCommit, isRegularBlob, prepareRepository, readTree } from './git.js';

export class FreshnessOptionsError extends Error {
  constructor() {
    super('Expected explicit HTTPS repository bindings with absolute roots and full target commits, or portable document bindings with absolute roots and snapshot paths.');
    this.name = 'FreshnessOptionsError';
    this.code = 'INVALID_FRESHNESS_OPTIONS';
  }
}

function readOptions(input) {
  let invalid = false;
  const options = copyJson(input, () => { invalid = true; });
  const record = (value) => value && typeof value === 'object' && !Array.isArray(value);
  const only = (value, keys) => record(value) && Object.keys(value).every((key) => keys.includes(key));
  if (invalid || !only(options, ['repositories', 'documents'])) throw new FreshnessOptionsError();
  for (const [kind, bindings] of Object.entries(options)) {
    if (!record(bindings)) throw new FreshnessOptionsError();
    for (const [identity, binding] of Object.entries(bindings)) {
      const valid = kind === 'repositories'
        ? isSafeUrl(identity, { repository: true }) && only(binding, ['root', 'targetRevision']) && fullRevision(binding.targetRevision)
        : isPortablePath(identity) && only(binding, ['root', 'path']) && isPortablePath(binding.path);
      if (!valid || !absoluteRoot(binding.root)) throw new FreshnessOptionsError();
    }
  }
  return { repositories: options.repositories ?? {}, documents: options.documents ?? {} };
}

function observeError(error) {
  return error instanceof ObservationError ? error : failure('LOCAL_READ_FAILED', 'A required local observation could not be completed.');
}

function reject(result, error) {
  const observation = observeError(error);
  Object.assign(result, { status: observation.status, reasonCode: observation.code, reason: observation.message, error: { code: observation.code, message: observation.message } });
}

async function checkRepository(results, binding) {
  if (!binding) {
    for (const result of results) reject(result, failure('REPOSITORY_NOT_CONFIGURED', 'No exact local binding was supplied for this repository identity.'));
    return;
  }
  let repo;
  try { repo = await prepareRepository(binding); }
  catch (error) { for (const result of results) reject(result, error); return; }
  const paths = [...new Set(results.map((result) => result.source.path))];
  const treeCache = new Map();
  const revisions = new Map();
  for (const result of results) {
    const revision = result.source.revision;
    if (!revisions.has(revision)) revisions.set(revision, new Set());
    revisions.get(revision).add(result.source.path);
  }
  revisions.set(repo.targetRevision, new Set([...(revisions.get(repo.targetRevision) ?? []), ...paths]));
  revisions.set(repo.head, new Set([...(revisions.get(repo.head) ?? []), ...paths]));
  // One tree query per unique revision, chunked by cited paths only. No walk of
  // all repository files and no object contents need to be read from Git.
  for (const [revision, citedPaths] of revisions) {
    try {
      if (!(await isCommit(repo, revision))) throw failure('REVISION_UNAVAILABLE', 'The requested full commit is not available in the supplied local repository.');
      treeCache.set(revision, await readTree(repo, revision, [...citedPaths]));
    } catch (error) { treeCache.set(revision, observeError(error)); }
  }
  let worktree;
  try {
    const head = treeCache.get(repo.head);
    if (head instanceof ObservationError) throw head;
    worktree = await inspectWorktree(repo, paths, head);
  } catch (error) { worktree = new Map(paths.map((path) => [path, observeError(error)])); }
  for (const result of results) {
    try {
      const source = result.source;
      const baseTree = treeCache.get(source.revision);
      if (baseTree instanceof ObservationError) throw baseTree;
      const base = baseTree.get(source.path);
      if (!base) throw failure('BASE_PATH_UNAVAILABLE', 'The cited path does not exist at the pinned base commit.');
      if (!isRegularBlob(base)) throw failure('UNSUPPORTED_SOURCE_OBJECT', 'The pinned source is not a regular Git file.', 'unknown');
      if (source.contentHash !== `git-${repo.algorithm}:${base.hash}`) {
        throw failure('SOURCE_IDENTITY_MISMATCH', 'The declared source hash does not match the cited path at the pinned base commit.', 'unknown');
      }
      const worktreeError = worktree.get(source.path);
      result.workingTree = { status: worktreeError ? 'excluded' : 'clean' };
      if (worktreeError) throw worktreeError;
      const targetTree = treeCache.get(repo.targetRevision);
      if (targetTree instanceof ObservationError) throw targetTree;
      const target = targetTree.get(source.path);
      if (!target) {
        Object.assign(result, { status: 'changed', targetMissing: true, reasonCode: 'SOURCE_PATH_REMOVED', reason: 'The cited path is absent at the target commit; deletion or rename requires review.' });
      } else {
        if (!isRegularBlob(target)) throw failure('UNSUPPORTED_TARGET_OBJECT', 'The target source is not a regular Git file.', 'unknown');
        result.checkedContentHash = `git-${repo.algorithm}:${target.hash}`;
        result.status = target.hash === base.hash ? 'unchanged' : 'changed';
        result.reasonCode = result.status === 'unchanged' ? 'SOURCE_BYTES_UNCHANGED' : 'SOURCE_BYTES_CHANGED';
        result.reason = result.status === 'unchanged' ? 'The cited file has the same Git blob identity at the explicit target commit.' : 'The cited file has a different Git blob identity at the explicit target commit.';
      }
    } catch (error) { reject(result, error); }
  }
}

async function checkDocument(result, binding, cache) {
  if (!binding) { reject(result, failure('DOCUMENT_NOT_CONFIGURED', 'No local snapshot binding was supplied for this document path.')); return; }
  const key = JSON.stringify([binding.root, binding.path]);
  if (!cache.has(key)) cache.set(key, (async () => {
    const local = await hashLocalFile(await localRoot(binding.root), binding.path, 'sha256');
    if (local === null) throw failure('DOCUMENT_UNAVAILABLE', 'The supplied document snapshot does not exist.');
    return `sha256:${local.hash}`;
  })());
  try {
    result.checkedContentHash = await cache.get(key);
    result.status = result.checkedContentHash === result.source.contentHash ? 'unchanged' : 'changed';
    result.reasonCode = result.status === 'unchanged' ? 'SOURCE_BYTES_UNCHANGED' : 'SOURCE_BYTES_CHANGED';
    result.reason = 'Compared the whole caller-supplied local document snapshot using SHA-256.';
  } catch (error) { reject(result, error); }
}

/** Observe cited source identity only; never fetch, rewrite the model or infer truth. */
export async function checkFreshness(input, inputOptions = {}) {
  const model = parseAndValidate(input);
  const options = readOptions(inputOptions);
  const references = new Map(Object.keys(model.evidence).map((id) => [id, { nodeIds: [], edgeIds: [] }]));
  for (const node of model.nodes) for (const id of node.evidence) references.get(id).nodeIds.push(node.id);
  for (const edge of model.edges) for (const id of edge.evidence) references.get(id).edgeIds.push(edge.id);
  const evidence = Object.entries(model.evidence).map(([evidenceId, item]) => ({
    evidenceId, state: item.state, status: 'unknown',
    ...(item.source ? { source: item.source } : {}),
    ...(item.source?.type === 'repository' ? { targetRevision: options.repositories[item.source.repository]?.targetRevision ?? null } : {}),
    ...references.get(evidenceId),
  }));
  const repositories = new Map(), documents = [], documentCache = new Map();
  for (const result of evidence) {
    if (result.state === 'missing') {
      reject(result, failure('EVIDENCE_MISSING', 'The model explicitly records missing evidence; there is no pinned identity to compare.', 'unknown'));
    } else if (result.source.type === 'repository') {
      const identity = result.source.repository;
      if (!repositories.has(identity)) repositories.set(identity, []);
      repositories.get(identity).push(result);
    } else documents.push(result);
  }
  for (const [identity, results] of repositories) await checkRepository(results, options.repositories[identity]);
  for (const result of documents) await checkDocument(result, options.documents[result.source.path], documentCache);
  const summary = { unchanged: 0, changed: 0, unavailable: 0, unknown: 0 };
  for (const result of evidence) summary[result.status] += 1;
  const impacted = evidence.filter((result) => result.status !== 'unchanged');
  const impactedNodes = new Set(impacted.flatMap((result) => result.nodeIds));
  const impactedEdges = new Set(impacted.flatMap((result) => result.edgeIds));
  return {
    schemaVersion: 1, modelId: model.id, evidence, summary,
    impactedNodeIds: model.nodes.filter((node) => impactedNodes.has(node.id)).map((node) => node.id),
    impactedEdgeIds: model.edges.filter((edge) => impactedEdges.has(edge.id)).map((edge) => edge.id),
    errors: evidence.filter((result) => result.error).map((result) => ({ evidenceId: result.evidenceId, ...result.error })),
  };
}
