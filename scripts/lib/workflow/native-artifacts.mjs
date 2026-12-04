import { createHash } from 'node:crypto';
import { readFile, realpath, lstat } from 'node:fs/promises';
import { resolve, relative, isAbsolute, sep } from 'node:path';

// Consumer of the documented Pi persisted artifact-index v1. No Pi internals are imported.
// Existing native sha256 authenticates this exact transport reference; it is not Map acceptance.
const REF_FIELDS = ['runId', 'artifactId', 'name', 'sha256'];
function component(value) { return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/u.test(value) && value !== '.' && value !== '..'; }
export function nativeRunDirectory(projectRoot, runId) {
  if (!component(runId)) throw new Error('Invalid native run ID.');
  return resolve(projectRoot, '.locus-pi/runs', runId);
}
export async function confinedNativeFile(runDir, relativePath) {
  if (typeof relativePath !== 'string' || !relativePath || isAbsolute(relativePath) || relativePath.split(/[\\/]/u).some(part => part === '..' || part === '.')) throw new Error('Unsafe native relative path.');
  const root = await realpath(runDir), path = resolve(root, relativePath);
  const local = relative(root, path);
  if (!local || local.startsWith(`..${sep}`) || isAbsolute(local)) throw new Error('Native path escapes the run.');
  const actual = await realpath(path);
  if (actual !== path || !(await lstat(path)).isFile()) throw new Error('Native artifact path must remain a regular file inside the run.');
  return path;
}
export async function readNativeIndex(runDir, runId) {
  const path = await confinedNativeFile(runDir, 'runtime/artifacts/index.json');
  const index = JSON.parse(await readFile(path, 'utf8'));
  if (index.version !== 'locus.workflow.artifacts.v1' || index.runId !== runId || !Array.isArray(index.artifacts)
      || Object.keys(index).some(key => !['version', 'runId', 'artifacts'].includes(key))) throw new Error('Unsupported native artifact index.');
  const ids = new Set(), paths = new Set();
  for (const record of index.artifacts) {
    if (!record || record.runId !== runId || !component(record.artifactId) || typeof record.relativePath !== 'string' || !record.relativePath || isAbsolute(record.relativePath) || record.relativePath.includes('\\') || record.relativePath.split('/').some(part => part === '..' || part === '.') || ids.has(record.artifactId) || paths.has(record.relativePath)) throw new Error('Invalid or duplicate native artifact identity.');
    ids.add(record.artifactId); paths.add(record.relativePath);
  }
  return index;
}
export async function readNativeArtifact(projectRoot, ref, { kind = 'published', stage, callId, childSessionId, maxBytes } = {}) {
  if (!ref || Object.keys(ref).length !== REF_FIELDS.length || !REF_FIELDS.every(key => typeof ref[key] === 'string') || !component(ref.artifactId)) throw new Error('A complete native artifact reference is required.');
  const runDir = nativeRunDirectory(projectRoot, ref.runId);
  const index = await readNativeIndex(runDir, ref.runId);
  const record = index.artifacts.find(row => row.artifactId === ref.artifactId);
  const mediaTypes = kind === 'result' ? ['application/json'] : kind === 'transcript' ? ['application/x-ndjson']
    : ['text/markdown; charset=utf-8', 'text/plain; charset=utf-8', 'application/json; charset=utf-8'];
  if (!record || !REF_FIELDS.every(key => record[key] === ref[key]) || record.kind !== kind
      || (stage !== undefined && record.stage !== stage) || (callId !== undefined && record.callId !== callId)
      || (childSessionId !== undefined && record.childSessionId !== childSessionId)
      || record.provenance !== (['published', 'primary'].includes(kind) ? 'published' : 'fresh')
      || !mediaTypes.includes(record.mediaType)) throw new Error('Native artifact identity, kind, stage or provenance mismatch.');
  const path = await confinedNativeFile(runDir, 'runtime/artifacts/' + record.relativePath);
  const size = (await lstat(path)).size;
  if (size !== record.size) throw new Error('Native artifact bytes differ from the published reference.');
  if (maxBytes !== undefined && size > maxBytes) throw new Error('Native artifact exceeds the bounded consumer limit.');
  const bytes = await readFile(path);
  if (bytes.length !== record.size || createHash('sha256').update(bytes).digest('hex') !== ref.sha256) throw new Error('Native artifact bytes differ from the published reference.');
  return { record, bytes, runDir };
}
