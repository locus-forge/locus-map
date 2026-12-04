import { readFile, writeFile, lstat, realpath, mkdir, stat, mkdtemp, link, rm, readdir } from 'node:fs/promises';
import { resolve, dirname, basename } from 'node:path';
import { isDeepStrictEqual as equal } from 'node:util';
import { compactAttemptDirectory } from './compact-route.mjs';
import { compactCommand } from './compact-prompts.mjs';
import { observedTools } from './native-calls.mjs';

export const compactBuildLimit = 3;
const fail = (code, message) => { throw Object.assign(new Error(message), { code }); };
const closed = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));

function isBuildDirectory(root, directory) {
  if (typeof directory !== 'string') return false;
  const number = basename(directory);
  return dirname(directory) === root && directory === resolve(root, number) &&
    /^\d{2,}$/u.test(number) && Number.isSafeInteger(Number(number)) &&
    Number(number) > 0 && String(Number(number)).padStart(2, '0') === number;
}

export function isCompactBuildPayload(input, route, value) {
  return isBuildPayload(compactAttemptDirectory(input, route), value);
}
function isBuildPayload(attempt, value) {
  if (!value || value.authorPath !== resolve(attempt, 'author/map.mjs') || typeof value.buildPath !== 'string' ||
      typeof value.bundlePath !== 'string') return false;
  const directory = dirname(value.buildPath);
  return isBuildDirectory(resolve(attempt, 'builds'), directory) &&
    value.buildPath === resolve(directory, 'build.json') && dirname(value.bundlePath) === directory &&
    value.bundlePath === resolve(directory, basename(value.bundlePath)) &&
    !basename(value.bundlePath).startsWith('.') && value.bundlePath.endsWith('.locus-map.json');
}

async function readRecord(path) {
  try {
    if (!(await lstat(path)).isFile() || await realpath(path) !== path)
      return null;
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    if (error instanceof SyntaxError || ['EACCES', 'EPERM'].includes(error.code)) return null;
    throw error;
  }
}
const invocationPath = (dir, index) => resolve(dir, `build-${String(index).padStart(2, '0')}.json`);
const isReservation = (record, root) => closed(record, ['outputDir']) && isBuildDirectory(root, record.outputDir);

/** An exclusive atomic link publishes complete records without replacing existing names. */
export async function publishCompactBuildRecord(path, record) {
  const temporary = await mkdtemp(resolve(dirname(path), '.build-record-'));
  try {
    const staged = resolve(temporary, 'record.json');
    await writeFile(staged, JSON.stringify(record), { flag: 'wx' });
    await link(staged, path);
  } finally { await rm(temporary, { recursive: true, force: true }); }
}

/** Claim the slot before preparation: an interrupted owner spends it even without a complete record. */
export async function reserveCompactBuild(input, route, callDir) {
  const root = resolve(compactAttemptDirectory(input, route), 'builds');
  for (let index = 1; index <= compactBuildLimit; index++) {
    const record = await readRecord(invocationPath(callDir, index));
    if (record !== undefined) continue;
    const path = invocationPath(callDir, index);
    try { await mkdir(path.replace(/\.json$/u, '.claim')); }
    catch (error) { if (error.code === 'EEXIST') continue; throw error; }
    await mkdir(root, { recursive: true });
    if (await realpath(root) !== root) fail('HANDOFF_PATH', 'Build outputs must have a real parent without symbolic links.');
    const claims = resolve(root, '.claims');
    await mkdir(claims, { recursive: true });
    if (await realpath(claims) !== claims) fail('HANDOFF_PATH', 'Build number claims must have a real parent without symbolic links.');
    // Published reservations from earlier calls may predate the shared number markers.
    const callsRoot = resolve(input.artifactRoot, 'calls');
    const records = [];
    for (const call of await readdir(callsRoot, { withFileTypes: true })) {
      if (!call.isDirectory() || !/^call-\d+$/u.test(call.name)) continue;
      for (let slot = 1; slot <= compactBuildLimit; slot++) {
        const prior = await readRecord(invocationPath(resolve(callsRoot, call.name), slot));
        if (isReservation(prior, root)) records.push(prior);
      }
    }
    let number = index, outputDir;
    for (;;) {
      outputDir = resolve(root, String(number).padStart(2, '0'));
      let exists = true;
      try { await lstat(outputDir); } catch (error) { if (error.code !== 'ENOENT') throw error; exists = false; }
      if (!exists && !records.some(row => row.outputDir === outputDir)) {
        // Shared by every call in this attempt; a dead owner never releases its output number.
        try { await mkdir(resolve(claims, String(number).padStart(2, '0'))); break; }
        catch (error) { if (error.code !== 'EEXIST') throw error; }
      }
      number++;
    }
    await publishCompactBuildRecord(path, { outputDir });
    return { outputDir, resultPath: path.replace(/\.json$/u, '-result.json') };
  }
  fail('BUILD_LIMIT', `At most ${compactBuildLimit} build invocations, including failures, are allowed per author call.`);
}

/** Assumes local write-updated mtime/ctime; metadata-only changes such as chmod safely refuse. */
export async function compactAuthorStamp(path) {
  const value = await stat(path, { bigint: true });
  return Object.fromEntries(['dev', 'ino', 'size', 'mtimeNs', 'ctimeNs'].map(key => [key, String(value[key])]));
}
export async function assertCompactBuildCurrent(callDir, value) {
  const attempt = dirname(dirname(value.authorPath)), root = resolve(attempt, 'builds');
  let latest;
  for (let index = 1; index <= compactBuildLimit; index++) {
    const reservation = await readRecord(invocationPath(callDir, index));
    const result = await readRecord(invocationPath(callDir, index).replace(/\.json$/u, '-result.json'));
    if (result === undefined) continue;
    if (!isReservation(reservation, root) || !closed(result, ['value', 'authorStamp']) ||
        !closed(result.value, ['authorPath', 'buildPath', 'bundlePath']) || !isBuildPayload(attempt, result.value) ||
        dirname(result.value.buildPath) !== reservation.outputDir ||
        !closed(result.authorStamp, ['dev', 'ino', 'size', 'mtimeNs', 'ctimeNs']) ||
        Object.values(result.authorStamp).some(field => typeof field !== 'string' || !/^-?\d+$/u.test(field)))
      fail('BUILD_INVOCATION', 'A successful build requires a closed reservation/result pair for the same slot and output.');
    latest = result;
  }
  // Same-user files cannot prove provenance against a hostile author module. Next-prepare native replay is
  // authoritative; this live pair check fails early and consistently with the actual-command binding.
  if (!latest || !equal(latest.value, value))
    fail('BUILD_INVOCATION', 'The payload must name the last successful build in this author call.');
  if (!equal(latest.authorStamp, await compactAuthorStamp(value.authorPath)))
    fail('BUILD_AUTHOR_CHANGED', 'The author module changed after the last successful build; rebuild before handoff.');
}

/** Actual successful command results extend author reads; assignment materials stay immutable. */
export function observedCompactBuilds(native, state, call, context) {
  const matches = observedTools(call).filter(row => row.call.name === 'bash' &&
    row.call.arguments.command === compactCommand(native.input, context, 'build'));
  const successes = [];
  let previousEnd = -1;
  for (const [index, row] of matches.entries()) {
    if (row.callOrder <= previousEnd || typeof row.result.isError !== 'boolean')
      fail('BUILD_INVOCATION', 'Build invocations must be sequential with known outcomes.');
    previousEnd = row.resultOrder;
    if (index >= compactBuildLimit && (!row.result.isError ||
        !row.result.content?.some(item => item.type === 'text' && item.text.includes('BUILD_LIMIT:'))))
      fail('BUILD_LIMIT', 'A build after the call limit must be refused by the guard.');
    if (row.result.isError) continue;
    if (row.result.details?.truncation?.truncated || row.result.content?.length !== 1 || row.result.content[0].type !== 'text')
      fail('BUILD_INVOCATION', 'The guarded build result is incomplete.');
    let value;
    try { value = JSON.parse(row.result.content[0].text); }
    catch { fail('BUILD_INVOCATION', 'The guarded build result is not its declared JSON.'); }
    if (!isCompactBuildPayload(native.input, state.route, value) ||
        successes.some(prior => prior.value.buildPath === value.buildPath))
      fail('BUILD_INVOCATION', 'Each successful build must name its own numbered attempt output.');
    successes.push({ ...row, value });
  }
  return successes;
}
