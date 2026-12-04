import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { realpath } from 'node:fs/promises';
import { failure, fullRevision, hashLocalFile, localRoot } from './local.js';

const exec = promisify(execFile);
const FILE_MODES = new Set(['100644', '100755']);

async function git(root, args, options = {}) {
  // Ignore inherited Git redirections/config, replacements, optional writes and
  // lazy fetching. Never invoke a shell, diff driver, filter, hook or fsmonitor.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
  Object.assign(env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' });
  try {
    const result = await exec('git', ['--no-optional-locks', '--literal-pathspecs', '-C', root, '-c', 'core.fsmonitor=false', ...args], { env, encoding: 'utf8', timeout: 15000, maxBuffer: 8 * 1024 * 1024, ...options });
    return result.stdout;
  } catch {
    throw failure('GIT_READ_FAILED', 'A required local Git read could not be completed.');
  }
}

function chunks(paths) {
  const batches = [];
  let batch = [], size = 0;
  for (const path of paths) {
    if (size + Buffer.byteLength(path) > 24000) { batches.push(batch); batch = []; size = 0; }
    batch.push(path);
    size += Buffer.byteLength(path) + 1;
  }
  if (batch.length) batches.push(batch);
  return batches;
}

export async function prepareRepository(binding) {
  const root = await localRoot(binding.root);
  const top = (await git(root, ['rev-parse', '--show-toplevel'])).trimEnd();
  if (await realpath(top) !== root) throw failure('ROOT_IDENTITY_MISMATCH', 'The supplied root is not the repository worktree root.');
  // Older Git versions do not honor GIT_NO_LAZY_FETCH. Reject partial clones
  // before any object lookup, rather than risking an implicit network fetch.
  const config = await git(root, ['config', '--list', '--includes']);
  if (/^(?:extensions\.partialclone|remote\..*\.promisor)=/im.test(config)) {
    throw failure('PARTIAL_REPOSITORY_UNSUPPORTED', 'Partial repositories are excluded to guarantee local-only reads.');
  }
  const algorithm = (await git(root, ['rev-parse', '--show-object-format'])).trim();
  if (!['sha1', 'sha256'].includes(algorithm)) throw failure('UNSUPPORTED_OBJECT_FORMAT', 'The repository object format is not supported.');
  const head = (await git(root, ['rev-parse', '--verify', 'HEAD'])).trim();
  if (!fullRevision(head)) throw failure('WORKTREE_HEAD_UNAVAILABLE', 'The worktree HEAD cannot be established.');
  return { root, algorithm, head, targetRevision: binding.targetRevision };
}

export async function isCommit(repo, revision) {
  if (revision.length !== (repo.algorithm === 'sha1' ? 40 : 64)) return false;
  try { return (await git(repo.root, ['cat-file', '-t', revision])).trim() === 'commit'; }
  catch { return false; }
}

export async function readTree(repo, revision, paths) {
  const entries = new Map();
  for (const batch of chunks(paths)) {
    const output = await git(repo.root, ['ls-tree', '-z', revision, '--', ...batch]);
    for (const record of output.split('\0').filter(Boolean)) {
      const [header, path] = record.split('\t');
      const [mode, type, hash] = header.split(' ');
      entries.set(path, { mode, type, hash });
    }
  }
  return entries;
}

export const isRegularBlob = (entry) => entry?.type === 'blob' && FILE_MODES.has(entry.mode);

export async function inspectWorktree(repo, paths, headEntries) {
  const index = new Map();
  for (const batch of chunks(paths)) {
    const output = await git(repo.root, ['ls-files', '--stage', '-z', '--', ...batch]);
    for (const record of output.split('\0').filter(Boolean)) {
      const [header, path] = record.split('\t');
      const [mode, hash, stage] = header.split(' ');
      const entries = index.get(path) ?? [];
      entries.push({ mode, hash, stage });
      index.set(path, entries);
    }
  }
  const result = new Map();
  for (const path of paths) {
    try {
      const head = headEntries.get(path);
      const staged = index.get(path) ?? [];
      const cleanIndex = head ? staged.length === 1 && staged[0].stage === '0' && staged[0].hash === head.hash && staged[0].mode === head.mode : staged.length === 0;
      if (!cleanIndex || (head && !isRegularBlob(head))) throw failure('DIRTY_CITED_PATH', 'The cited working-tree path is staged, conflicted or not a regular file; it is excluded.', 'unknown');
      const local = await hashLocalFile(repo.root, path, repo.algorithm, true);
      const modeChanged = local && head && process.platform !== 'win32' && local.executable !== (head.mode === '100755');
      if ((local?.hash ?? null) !== (head?.hash ?? null) || modeChanged) throw failure('DIRTY_CITED_PATH', 'The cited working-tree bytes or executable mode differ from HEAD; they are excluded.', 'unknown');
      result.set(path, null);
    } catch (error) { result.set(path, error); }
  }
  return result;
}

/** Local regular blobs only; this shares the hardened Git transport above. */
export async function readSourceBlob(repo, revision, path, maxBytes = 8 * 1024 * 1024) {
  if (!(await isCommit(repo, revision))) throw failure('REVISION_UNAVAILABLE', 'The exact source commit is unavailable.');
  const entry = (await readTree(repo, revision, [path])).get(path);
  if (!isRegularBlob(entry)) throw failure('SOURCE_BLOB_REQUIRED', 'Only a regular committed blob can be read.');
  const size = Number((await git(repo.root, ['cat-file', '-s', entry.hash])).trim());
  if (!Number.isSafeInteger(size) || size < 0 || size > maxBytes) throw failure('SOURCE_SIZE_LIMIT', 'Source exceeds the bounded text interface.');
  const bytes = await git(repo.root, ['cat-file', 'blob', entry.hash], { encoding: null, maxBuffer: maxBytes + 1 });
  if (bytes.length !== size) throw failure('SOURCE_SIZE_CHANGED', 'Blob read did not match its declared size.');
  return bytes;
}

export async function listSourcePaths(repo, revision, path = '') {
  if (!(await isCommit(repo, revision))) throw failure('REVISION_UNAVAILABLE', 'The exact source commit is unavailable.');
  const output = await git(repo.root, ['ls-tree', '-r', '-z', '--full-tree', revision, '--', ...(path ? [path] : [])]);
  return output.split('\0').filter(Boolean).flatMap(row => {
    const tab = row.indexOf('\t'), [mode, type] = row.slice(0, tab).split(' ');
    return FILE_MODES.has(mode) && type === 'blob' ? [row.slice(tab + 1)] : [];
  });
}
