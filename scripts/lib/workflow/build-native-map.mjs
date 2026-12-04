import { sourceBindings } from './source-bindings.mjs';
import { compactAttemptDirectory } from './compact-route.mjs';
import { compactCallDirectory, writeCompactJsonOnce, assertCompactCallPaths } from './compact-handoff.mjs';
import { observedTools } from './native-calls.mjs';
import { buildMap } from '../../../src/authoring/buildMap.mjs';
import { isDeepStrictEqual as equal } from 'node:util';
import { reserveCompactBuild, compactAuthorStamp, observedCompactBuilds, publishCompactBuildRecord } from './compact-builds.mjs';
const fail = (code, message) => {
  throw Object.assign(new Error(message), { code });
};
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { checkMapInput, checkMapSources } from './route.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readNativeArtifact } from './native-artifacts.mjs';
const exec = promisify(execFile);
export async function buildNativeMap({ input, ref, outputDir }) {
  const { bytes } = await readNativeArtifact(input.projectRoot, ref);
  checkMapSources(input, JSON.parse(bytes.toString('utf8')).sources);
  const researchPath = resolve(input.artifactRoot, 'native', `${ref.artifactId}.json`);
  const bindingsPath = resolve(input.artifactRoot, 'native', `${ref.artifactId}.bindings.json`);
  await mkdir(resolve(input.artifactRoot, 'native'), { recursive: true });
  await writeFile(researchPath, bytes, { flag: 'wx' });
  await writeFile(bindingsPath, JSON.stringify(sourceBindings(input)), { flag: 'wx' });
  const args = [
    resolve(input.productRoot, 'scripts/build-map.mjs'),
    '--author',
    resolve(input.artifactRoot, 'author/map.mjs'),
    '--research',
    researchPath,
    '--source-bindings',
    bindingsPath,
    '--out-dir',
    outputDir,
    '--chromium',
    input.chromiumPath,
    '--timeout-ms',
    '120000',
  ];
  const result = await exec(process.execPath, args, {
    cwd: input.productRoot,
    timeout: input.childLimits.timeoutMs,
    maxBuffer: 8 * 1024 * 1024,
  });
  return JSON.parse(result.stdout);
}

async function main() {
  const { values } = parseArgs({
    options: {
      'project-root': { type: 'string' },
      'input-ref': { type: 'string' },
      'research-ref': { type: 'string' },
      'out-dir': { type: 'string' },
    },
  });
  if (!values['project-root'] || !values['input-ref'] || !values['research-ref'] || !values['out-dir'])
    throw new Error('Provide --project-root, --input-ref, --research-ref and --out-dir.');
  const inputRef = JSON.parse(values['input-ref']),
    researchRef = JSON.parse(values['research-ref']);
  if (inputRef.runId !== researchRef.runId) throw new Error('Input and research must come from the same native run.');
  const input = JSON.parse((await readNativeArtifact(values['project-root'], inputRef)).bytes.toString('utf8'));
  const contract = JSON.parse(
    await readFile(new URL('../../../skills/locus-map-research/references/stages.json', import.meta.url), 'utf8'),
  );
  checkMapInput(input, contract);
  if (
    input.projectRoot !== values['project-root'] ||
    !/^build-r[1-4]-o[0-4]$/u.test(relative(input.artifactRoot, values['out-dir']))
  )
    throw new Error('Output must be an assigned attempt directory for this input.');
  console.log(JSON.stringify(await buildNativeMap({ input, ref: researchRef, outputDir: values['out-dir'] }), null, 2));
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await main();
  } catch (error) {
    console.error(`build-native-map: ${error.message}`);
    process.exitCode = 2;
  }
}

export async function buildCompactNativeMap(prefix, { builder = buildMap } = {}) {
  const { native, state, active, sourceAccess } = prefix;
  if (state.route.stage !== 'authorBuild' || !sourceAccess?.evidence.complete)
    fail('SOURCE_REVIEW_REQUIRED', 'A complete native R7 with actual source coverage must precede geometry.');
  const dir = compactCallDirectory(native.input, active.callId),
    attempt = compactAttemptDirectory(native.input, state.route);
  await assertCompactCallPaths(native, active.callId);
  const invocation = await reserveCompactBuild(native.input, state.route, dir);
  const researchPath = resolve(dir, 'build-packet.json'),
    bindingsPath = resolve(dir, 'source-bindings.json');
  await writeCompactJsonOnce(researchPath, state.packet);
  await writeCompactJsonOnce(bindingsPath, sourceBindings(native.input));
  const authorPath = resolve(attempt, 'author/map.mjs');
  const authorStamp = await compactAuthorStamp(authorPath);
  const result = await builder({
    authorPath,
    singleDiagram: native.input.schemaVersion === 5 && [2, 3, 4].includes(native.input.instructions.schemaVersion),
    researchPath,
    bindingsPath,
    outputDir: invocation.outputDir,
    chromiumPath: native.input.chromiumPath,
    timeoutMs: Math.min(120000, native.input.childLimits.timeoutMs),
  });
  if (!equal(authorStamp, await compactAuthorStamp(authorPath)))
    fail('BUILD_AUTHOR_CHANGED', 'The author module changed during the build.');
  const value = {
    authorPath,
    buildPath: resolve(invocation.outputDir, 'build.json'),
    bundlePath: result.bundlePath,
  };
  await publishCompactBuildRecord(invocation.resultPath, { value, authorStamp });
  return value;
}

export function auditCompactBuildInvocation(native, state, call, context) {
  const latest = observedCompactBuilds(native, state, call, context).at(-1);
  if (!latest) fail('BUILD_INVOCATION', 'A successful assigned guarded build command is required.');
  if (observedTools(call).some(row => ['write', 'edit'].includes(row.call.name) &&
      row.call.arguments.path === state.author.authorPath && row.resultOrder >= latest.callOrder))
    fail('BUILD_AUTHOR_CHANGED', 'The author module was written or edited after the last successful build began.');
  if (
    !equal(latest.value, {
      authorPath: state.author.authorPath,
      buildPath: state.build.buildPath,
      bundlePath: state.build.bundlePath,
    })
  )
    fail('BUILD_INVOCATION', 'The final files differ from the actual guarded build result.');
}
