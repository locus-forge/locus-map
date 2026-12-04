/** Deterministic compact build lifecycle and transcript checks; no models or Pi runs. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, readdir, rm, realpath, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCompactNativeMap, auditCompactBuildInvocation } from '../../scripts/lib/workflow/build-native-map.mjs';
import { admitCompactResponse } from '../../scripts/lib/workflow/compact-admission.mjs';
import { compactCallReads, publicCompactHandoff } from '../../scripts/lib/workflow/compact-handoff.mjs';
import { compactCommand } from '../../scripts/lib/workflow/compact-prompts.mjs';
import { currentCompactInstructions } from '../../scripts/lib/workflow/compact-instructions.mjs';
import { compactInput, throughReview, physical } from './compact-fixtures.mjs';
import { contract, accepted } from './fixtures.mjs';
import { outputFixture } from './output-fixture.mjs';
import { verifyMapOutput } from '../../scripts/verify-locus-map-workflow-run.mjs';
import { prepareOutput } from '../../src/authoring/buildDelivery.mjs';
import { researchStageInputs } from '../../src/research/contract.js';

const context = { projectRoot: '/tmp/project', inputRef: {}, label: 'p1-authorBuild', unitId: '' };
const input = compactInput();
const reviewed = throughReview(input);
const attempt = resolve(input.artifactRoot, 'r1-o0');
const payload = number => ({
  authorPath: resolve(attempt, 'author/map.mjs'),
  buildPath: resolve(attempt, 'builds', number, 'build.json'),
  bundlePath: resolve(attempt, 'builds', number, 'map.locus-map.json'),
});
function transcript(input, operations) {
  const rows = operations.flatMap(([name, args, value, isError = false], index) => [
    { type: 'message', message: { role: 'assistant', content: [{ type: 'toolCall', id: 'op-' + index, name, arguments: args }] } },
    { type: 'message', message: { role: 'toolResult', toolCallId: 'op-' + index, toolName: name, isError,
      content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }] } },
  ]);
  return { callId: 'call-0003', transcript: rows, spent: { toolCalls: operations.length } };
}
const buildOp = (value, isError = false) => ['bash', { command: compactCommand(input, context, 'build') }, value, isError];
const stateFor = value => ({ ...reviewed, author: { authorPath: value.authorPath }, build: value });

test('two successful guarded builds select the second and refuse earlier payload paths', async () => {
  const first = payload('01'), second = payload('02');
  const call = transcript(input, [buildOp(first), buildOp(second)]);
  await auditCompactBuildInvocation({ input }, stateFor(second), call, context);
  await assert.rejects(async () => auditCompactBuildInvocation({ input }, stateFor(first), call, context), { code: 'BUILD_INVOCATION' });
  const next = admitCompactResponse(contract, input, reviewed, 'authorBuild', physical(reviewed, 'authorBuild', second));
  assert.equal(next.build.buildPath, second.buildPath);
});

test('a failed build followed by a success admits the successful numbered output', async () => {
  const second = payload('02');
  const call = transcript(input, [buildOp('compiler failed', true), buildOp(second)]);
  await auditCompactBuildInvocation({ input }, stateFor(second), call, context);
  const next = admitCompactResponse(contract, input, reviewed, 'authorBuild', physical(reviewed, 'authorBuild', second));
  assert.equal(next.build.bundlePath, second.bundlePath);
});

test('numbered build admission refuses foreign, noncanonical, and escaping paths', () => {
  const valid = payload('01');
  const invalid = [
    { ...valid, buildPath: resolve(attempt, 'build/build.json') },
    { ...valid, buildPath: resolve(attempt, 'builds/00/build.json') },
    { ...valid, buildPath: resolve(attempt, 'builds/1/build.json') },
    { ...valid, buildPath: resolve(attempt, 'builds/001/build.json') },
    { ...valid, bundlePath: resolve(attempt, 'builds/02/map.locus-map.json') },
    { ...valid, bundlePath: dirname(valid.buildPath) + '/../secret.locus-map.json' },
    { ...valid, bundlePath: resolve(dirname(valid.buildPath), '.hidden.locus-map.json') },
    { ...valid, authorPath: resolve(attempt, '../r1-o1/author/map.mjs') },
  ];
  for (const value of invalid) assert.throws(() =>
    admitCompactResponse(contract, input, reviewed, 'authorBuild', physical(reviewed, 'authorBuild', value)), /COMPACT_BUILD_PATH/u);
});

for (const name of ['write', 'edit']) test(`an author ${name} after the last success refuses handoff even with equal paths`, async () => {
  const first = payload('01');
  const call = transcript(input, [buildOp(first), [name, { path: first.authorPath, content: 'changed', oldText: 'a', newText: 'b' }, 'done']]);
  await assert.rejects(async () => auditCompactBuildInvocation({ input }, stateFor(first), call, context), { code: 'BUILD_AUTHOR_CHANGED' });
});

test('author reads include the reports and PNGs of every successful own build only', () => {
  const builds = [payload('01'), payload('02')];
  const reads = compactCallReads(input, 'call-0003', reviewed, builds);
  for (const build of builds) {
    for (const name of ['build.json', 'metrics.json', 'layout-diagnostics.json', 'saved-vs-built.json'])
      assert.ok(reads.includes(resolve(dirname(build.buildPath), name)));
    for (const view of reviewed.packet.projection.views)
      assert.ok(reads.includes(resolve(dirname(build.buildPath), 'images', view.id + '.png')));
  }
  for (const path of [payload('03').buildPath, resolve(input.artifactRoot, 'r1-o1/builds/01/build.json'), '/private/foreign.png'])
    assert.ok(!reads.includes(path));
});

test('author instruction describes the guarded rebuild behavior', () => {
  const instruction = currentCompactInstructions().roles.authorBuild;
  for (const pattern of [/at most 3/iu, /including fail/iu, /numbered/iu, /last successful/iu, /after the last successful/iu])
    assert.match(instruction, pattern);
});

async function buildFixture(t) {
  const root = await realpath(await mkdtemp(resolve(tmpdir(), 'map-compact-build-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const input = { ...compactInput(), artifactRoot: root };
  const state = throughReview(input);
  const callDir = resolve(root, 'calls/call-0003');
  await mkdir(callDir, { recursive: true });
  const author = resolve(root, 'r1-o0/author/map.mjs');
  await mkdir(dirname(author), { recursive: true });
  await writeFile(author, 'initial geometry');
  const prefix = { native: { input }, state, active: { callId: 'call-0003' }, sourceAccess: { evidence: { complete: true } } };
  const outputs = [];
  const builder = async ({ outputDir }) => {
    await prepareOutput(outputDir, [author]);
    await mkdir(outputDir);
    const text = await readFile(author, 'utf8');
    await writeFile(resolve(outputDir, 'build.json'), text);
    await writeFile(resolve(outputDir, 'map.locus-map.json'), text);
    outputs.push(outputDir);
    return { bundlePath: resolve(outputDir, 'map.locus-map.json') };
  };
  return { prefix, root, author, builder, outputs, callDir };
}

test('build command preserves every prior output and prints its own next unused numbered paths', async t => {
  const f = await buildFixture(t);
  const first = await buildCompactNativeMap(f.prefix, { builder: f.builder });
  assert.equal(first.buildPath, resolve(f.root, 'r1-o0/builds/01/build.json'));
  await writeFile(f.author, 'corrected geometry');
  const second = await buildCompactNativeMap(f.prefix, { builder: f.builder });
  assert.equal(second.buildPath, resolve(f.root, 'r1-o0/builds/02/build.json'));
  assert.equal(await readFile(first.buildPath, 'utf8'), 'initial geometry');
  assert.equal(await readFile(second.buildPath, 'utf8'), 'corrected geometry');
  assert.equal(first.bundlePath, resolve(dirname(first.buildPath), 'map.locus-map.json'));
  assert.equal(second.bundlePath, resolve(dirname(second.buildPath), 'map.locus-map.json'));
});

test('failed invocations consume slots and the fourth refuses before any file or builder effect', async t => {
  const f = await buildFixture(t);
  const error = Object.assign(new Error('synthetic compiler failure'), { code: 'COMPILER_FAILED' });
  await assert.rejects(buildCompactNativeMap(f.prefix, { builder: async () => { throw error; } }), error);
  const second = await buildCompactNativeMap(f.prefix, { builder: f.builder });
  assert.equal(second.buildPath, resolve(f.root, 'r1-o0/builds/02/build.json'));
  await assert.rejects(buildCompactNativeMap(f.prefix, { builder: async () => { throw error; } }), error);
  const before = await readdir(f.root, { recursive: true });
  await assert.rejects(buildCompactNativeMap(f.prefix, { builder: f.builder }), { code: 'BUILD_LIMIT' });
  assert.deepEqual(await readdir(f.root, { recursive: true }), before);
  assert.equal(f.outputs.length, 1);
  assert.equal(await readFile(second.buildPath, 'utf8'), 'initial geometry');
});

test('three real failed builds exhaust the call before the fourth can reach the builder', async t => {
  const f = await buildFixture(t);
  // Invalid module/source inputs stop before any browser execution.
  for (let index = 0; index < 3; index++) await assert.rejects(buildCompactNativeMap(f.prefix));
  const before = await readdir(f.root, { recursive: true });
  await assert.rejects(buildCompactNativeMap(f.prefix), { code: 'BUILD_LIMIT' });
  assert.deepEqual(await readdir(f.root, { recursive: true }), before);
});

test('finish checks last success, counts later failures, and refuses a later same-text author write', async t => {
  const { assertCompactBuildCurrent } = await import('../../scripts/lib/workflow/compact-builds.mjs');
  const f = await buildFixture(t);
  const first = await buildCompactNativeMap(f.prefix, { builder: f.builder });
  const second = await buildCompactNativeMap(f.prefix, { builder: f.builder });
  await assert.rejects(assertCompactBuildCurrent(f.callDir, first), { code: 'BUILD_INVOCATION' });
  await assertCompactBuildCurrent(f.callDir, second);
  await assert.rejects(buildCompactNativeMap(f.prefix, { builder: async () => { throw new Error('failed'); } }));
  await assertCompactBuildCurrent(f.callDir, second);
  await writeFile(f.author, await readFile(f.author));
  // Make the change deterministic even on filesystems with coarse timestamp resolution.
  await utimes(f.author, new Date(0), new Date(0));
  await assert.rejects(assertCompactBuildCurrent(f.callDir, second), { code: 'BUILD_AUTHOR_CHANGED' });
});

test('a write while building refuses success and still consumes an invocation', async t => {
  const { assertCompactBuildCurrent } = await import('../../scripts/lib/workflow/compact-builds.mjs');
  const f = await buildFixture(t);
  await assert.rejects(buildCompactNativeMap(f.prefix, { builder: async options => {
    const result = await f.builder(options);
    await writeFile(f.author, 'concurrent correction');
    return result;
  } }), { code: 'BUILD_AUTHOR_CHANGED' });
  const second = await buildCompactNativeMap(f.prefix, { builder: f.builder });
  assert.equal(second.buildPath, resolve(f.root, 'r1-o0/builds/02/build.json'));
  await assertCompactBuildCurrent(f.callDir, second);
});

test('native audit refuses a fourth successful build but retains the last success after a limit refusal', async () => {
  const first = payload('01'), second = payload('02'), third = payload('03'), fourth = payload('04');
  const builds = [first, second, third].map(value => buildOp(value));
  const refused = transcript(input, [...builds, buildOp('compact-native: BUILD_LIMIT: at most 3', true)]);
  await auditCompactBuildInvocation({ input }, stateFor(third), refused, context);
  const unguarded = transcript(input, [...builds, buildOp(fourth)]);
  await assert.rejects(async () => auditCompactBuildInvocation({ input }, stateFor(fourth), unguarded, context), { code: 'BUILD_LIMIT' });
});

test('number allocation skips occupied outputs and never changes foreign files', async t => {
  const f = await buildFixture(t);
  const occupied = resolve(f.root, 'r1-o0/builds/01');
  await mkdir(occupied, { recursive: true });
  await writeFile(resolve(occupied, 'keep.txt'), 'preserve');
  const result = await buildCompactNativeMap(f.prefix, { builder: f.builder });
  assert.equal(result.buildPath, resolve(f.root, 'r1-o0/builds/02/build.json'));
  assert.equal(await readFile(resolve(occupied, 'keep.txt'), 'utf8'), 'preserve');
});

// The output verifier exported by the external run verifier and reader-start's public handoff
// must consume the selected numbered directory, without a fixed attempt/build fallback.
test('external output verification and the reader-start handoff use selected build paths', async t => {
  const root = await realpath(await mkdtemp(resolve(tmpdir(), 'map-selected-build-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const productRoot = fileURLToPath(new URL('../../', import.meta.url)).replace(/\/$/u, '');
  const input = { ...compactInput(), artifactRoot: root, productRoot, projectRoot: productRoot };
  input.sources[0].root = productRoot;
  input.delivery.surfaces = ['interactive-bundle', 'static-images'];
  const attempt = resolve(root, 'r1-o0');
  const buildDir = resolve(attempt, 'builds/02');
  const state = { route: { revision: 1, outputCorrections: 0 }, packet: structuredClone(accepted),
    author: { authorPath: resolve(attempt, 'author/map.mjs') },
    build: { buildPath: resolve(buildDir, 'build.json'), bundlePath: resolve(buildDir, 'map.locus-map.json') } };
  state.packet.request.delivery.surfaces = input.delivery.surfaces;
  const reviewInputs = researchStageInputs(state.packet, 'R7');
  state.packet.review.inputs = reviewInputs;
  state.packet.attempts.find(row => row.stageId === 'R7').inputs = reviewInputs;
  await outputFixture(input, state);
  await mkdir(dirname(state.author.authorPath), { recursive: true });
  await writeFile(state.author.authorPath, await readFile(resolve(root, 'author/map.mjs')));
  await mkdir(resolve(attempt, 'builds/01'), { recursive: true });
  await writeFile(resolve(attempt, 'builds/01/build.json'), 'earlier output is not selected');
  const result = await verifyMapOutput(input, state);
  assert.equal(result.bundlePath, state.build.bundlePath);
  const handoff = await publicCompactHandoff({ input }, state);
  assert.deepEqual(await readFile(handoff.documentPath), await readFile(state.build.bundlePath));
  for (const image of handoff.images)
    assert.deepEqual(await readFile(image.path), await readFile(resolve(buildDir, 'images', image.viewId + '.png')));
});

for (const [name, contents] of [['empty', ''], ['truncated', '{"outputDir":']])
  test(`${name} reservation consumes its slot and preserves the remaining allowance`, async t => {
    const { reserveCompactBuild } = await import('../../scripts/lib/workflow/compact-builds.mjs');
    const f = await buildFixture(t);
    const interrupted = resolve(f.callDir, 'build-01.json');
    await writeFile(interrupted, contents);
    const next = await reserveCompactBuild(f.prefix.native.input, f.prefix.state.route, f.callDir);
    assert.equal(next.outputDir, resolve(f.root, 'r1-o0/builds/02'));
    assert.equal(next.resultPath, resolve(f.callDir, 'build-02-result.json'));
    assert.equal(await readFile(interrupted, 'utf8'), contents);
  });

test('parallel reservations do not expose an unfinished slot or allocate the same output', async t => {
  const { reserveCompactBuild } = await import('../../scripts/lib/workflow/compact-builds.mjs');
  const fs = (await import('node:fs/promises')).default;
  const { syncBuiltinESMExports } = await import('node:module');
  const f = await buildFixture(t);
  const ready = Promise.withResolvers(), release = Promise.withResolvers();
  const original = fs.writeFile.bind(fs);
  let paused = false, first, second;
  t.mock.method(fs, 'writeFile', async (path, contents, options) => {
    if (!paused && typeof contents === 'string' && contents.startsWith('{"outputDir":')) {
      paused = true;
      const file = await fs.open(path, 'wx');
      try {
        ready.resolve();
        await release.promise;
        await file.writeFile(contents);
      } finally { await file.close(); }
    } else await original(path, contents, options);
  });
  syncBuiltinESMExports();
  try {
    first = reserveCompactBuild(f.prefix.native.input, f.prefix.state.route, f.callDir);
    await ready.promise;
    second = reserveCompactBuild(f.prefix.native.input, f.prefix.state.route, f.callDir);
    const outcome = await Promise.allSettled([second]);
    release.resolve();
    const left = await first;
    assert.equal(outcome[0].status, 'fulfilled', String(outcome[0].reason));
    const right = outcome[0].value;
    assert.notEqual(left.outputDir, right.outputDir);
    assert.notEqual(left.resultPath, right.resultPath);
    for (const result of [left, right]) {
      const reservation = JSON.parse(await readFile(result.resultPath.replace('-result.json', '.json'), 'utf8'));
      assert.deepEqual(reservation, { outputDir: result.outputDir });
    }
  } finally {
    release.resolve();
    await Promise.allSettled([first, second]);
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
});

async function liveFinishFixture(t, { selfModify = false } = {}) {
  const { compactNativeFixture } = await import('./compact-native-fixture.mjs');
  const { loadCompactPrefix } = await import('../../scripts/lib/workflow/compact-prefix.mjs');
  const { prepareCompactCall } = await import('../../scripts/lib/workflow/compact-handoff.mjs');
  const { finishCompactCurrent } = await import('../../scripts/lib/workflow/compact-native.mjs');
  const f = await compactNativeFixture({ version: 5, activeAuthorBuild: true });
  t.after(f.dispose);
  const context = { projectRoot: f.projectRoot, inputRef: f.inputRef, label: 'p1-authorBuild', unitId: '' };
  const prefix = await loadCompactPrefix(context);
  await prepareCompactCall(prefix);
  const callDir = resolve(f.input.artifactRoot, 'calls', prefix.active.callId);
  const authorPath = resolve(f.input.artifactRoot, 'r1-o0/author/map.mjs');
  const trigger = resolve(f.projectRoot, 'modify-during-verify');
  const authorText = `import {overviewAuthor} from ${JSON.stringify(new URL('../research/fixtures.mjs', import.meta.url).href)};\n` +
    (selfModify ? `import {existsSync,unlinkSync,appendFileSync} from 'node:fs';\nif (existsSync(${JSON.stringify(trigger)})) { unlinkSync(${JSON.stringify(trigger)}); appendFileSync(import.meta.filename, '\\n// Changed during verification.\\n'); }\n` : '') +
    'export default map => overviewAuthor(map, {singleDiagram:true});\n';
  await mkdir(dirname(authorPath), { recursive: true });
  await writeFile(authorPath, authorText);
  const value = await buildCompactNativeMap(prefix, { builder: async ({ outputDir }) => {
    const build = { buildPath: resolve(outputDir, 'build.json'), bundlePath: resolve(outputDir, 'map.locus-map.json') };
    await outputFixture(f.input, { ...prefix.state, author: { authorPath }, build }, { authorText });
    return { bundlePath: build.bundlePath };
  } });
  const proposalPath = resolve(callDir, 'proposal.json');
  await writeFile(proposalPath, JSON.stringify(physical(prefix.state, 'authorBuild', value)));
  return { ...f, callDir, value, trigger, authorPath,
    finish: () => finishCompactCurrent(context, proposalPath) };
}

for (const [name, mutate] of [
  ['orphan result', async f => { await rm(resolve(f.callDir, 'build-01.json')); }],
  ['mismatched slot', async f => {
    const { rename } = await import('node:fs/promises');
    await rename(resolve(f.callDir, 'build-01.json'), resolve(f.callDir, 'build-02.json'));
  }],
  ['another output directory', async f => {
    await writeFile(resolve(f.callDir, 'build-01.json'), JSON.stringify({ outputDir: resolve(dirname(f.value.buildPath), '../02') }));
  }],
  ['open reservation schema', async f => {
    await writeFile(resolve(f.callDir, 'build-01.json'), JSON.stringify({ outputDir: dirname(f.value.buildPath), extra: true }));
  }],
  ['open result schema', async f => {
    const path = resolve(f.callDir, 'build-01-result.json');
    const result = JSON.parse(await readFile(path, 'utf8'));
    await writeFile(path, JSON.stringify({ ...result, extra: true }));
  }],
  ['open stamp schema', async f => {
    const path = resolve(f.callDir, 'build-01-result.json');
    const result = JSON.parse(await readFile(path, 'utf8'));
    result.authorStamp.extra = true;
    await writeFile(path, JSON.stringify(result));
  }],
]) test(`live finish refuses ${name} before publishing a successful receipt`, async t => {
  const f = await liveFinishFixture(t);
  const reservationPath = resolve(f.callDir, 'build-01.json'), resultPath = resolve(f.callDir, 'build-01-result.json');
  const reservation = await readFile(reservationPath), result = await readFile(resultPath);
  await mutate(f);
  await assert.rejects(f.finish(), { code: 'BUILD_INVOCATION' });
  await assert.rejects(readFile(resolve(f.callDir, 'final-response.json')), { code: 'ENOENT' });
  await writeFile(reservationPath, reservation);
  await writeFile(resultPath, result);
  assert.equal((await f.finish()).status, 'accepted');
});

test('live finish rechecks the author after output verification executes it', async t => {
  const f = await liveFinishFixture(t, { selfModify: true });
  await writeFile(f.trigger, 'armed only after the build');
  await assert.rejects(f.finish(), { code: 'BUILD_AUTHOR_CHANGED' });
  assert.match(await readFile(f.authorPath, 'utf8'), /Changed during verification/u);
  await assert.rejects(readFile(resolve(f.callDir, 'final-response.json')), { code: 'ENOENT' });
});

// Kill the actual wrapper after its temporary record is complete, before its exclusive link.
async function interruptBuildBeforePublication(f) {
  const { spawn } = await import('node:child_process');
  const script = `
    import fs from 'node:fs/promises';
    import {syncBuiltinESMExports} from 'node:module';
    const original = fs.link;
    fs.link = async (staged, target) => {
      if (/build-\\d+\\.json$/.test(target)) {
        process.send({kind:'before-publication',staged,target});
        setInterval(() => {}, 1000);
        await new Promise(() => {});
      }
      return original(staged, target);
    };
    syncBuiltinESMExports();
    const {buildCompactNativeMap} = await import(${JSON.stringify(new URL('../../scripts/lib/workflow/build-native-map.mjs', import.meta.url).href)});
    await buildCompactNativeMap(${JSON.stringify(f.prefix)}, {builder:async () => {
      process.send({kind:'builder'});
      throw new Error('The interrupted invocation must not reach the builder.');
    }});
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script],
    { stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
  const exited = new Promise(resolve => {
    child.once('exit', (code, signal) => resolve({ code, signal }));
    child.once('error', error => resolve({ error }));
  });
  let stderr = '', timer;
  child.stderr.on('data', bytes => { stderr = (stderr + bytes.toString()).slice(-4000); });
  try {
    const stopped = await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('No publication boundary observed: ' + stderr)), 15000);
      child.once('error', reject);
      child.once('exit', () => reject(new Error('Interrupted build exited before the boundary: ' + stderr)));
      child.once('message', value => value.kind === 'before-publication'
        ? resolve(value) : reject(new Error('Builder reached before the interruption boundary.')));
    });
    clearTimeout(timer);
    child.kill('SIGKILL');
    assert.equal((await exited).signal, 'SIGKILL');
    const reservation = JSON.parse(await readFile(stopped.staged, 'utf8'));
    await assert.rejects(readFile(stopped.target), { code: 'ENOENT' });
    return { ...stopped, outputDir: reservation.outputDir };
  } finally {
    clearTimeout(timer);
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL');
      await exited;
    }
  }
}

test('three interrupted publications spend all slots before a fourth build can have effects', async t => {
  const f = await buildFixture(t);
  const interrupted = [];
  for (let index = 0; index < 3; index++) interrupted.push(await interruptBuildBeforePublication(f));
  const before = await readdir(f.root, { recursive: true });
  await assert.rejects(buildCompactNativeMap(f.prefix, { builder: f.builder }), { code: 'BUILD_LIMIT' });
  assert.equal(f.outputs.length, 0);
  assert.deepEqual(await readdir(f.root, { recursive: true }), before);
  const { lstat } = await import('node:fs/promises');
  for (const call of interrupted) {
    await assert.rejects(lstat(call.outputDir), { code: 'ENOENT' });
    assert.equal(JSON.parse(await readFile(call.staged, 'utf8')).outputDir, call.outputDir);
  }
  assert.equal(new Set(interrupted.map(call => call.outputDir)).size, 3);
});

test('one interrupted publication is followed by the next slot and a fresh output number', async t => {
  const f = await buildFixture(t);
  const interrupted = await interruptBuildBeforePublication(f);
  const next = await buildCompactNativeMap(f.prefix, { builder: f.builder });
  assert.equal(next.buildPath, resolve(f.root, 'r1-o0/builds/02/build.json'));
  assert.notEqual(dirname(next.buildPath), interrupted.outputDir);
  assert.deepEqual(JSON.parse(await readFile(resolve(f.callDir, 'build-02.json'), 'utf8')),
    { outputDir: dirname(next.buildPath) });
  assert.equal(JSON.parse(await readFile(interrupted.staged, 'utf8')).outputDir, interrupted.outputDir);
});

test('parallel owners in different calls of one attempt claim different output numbers', async t => {
  const { reserveCompactBuild } = await import('../../scripts/lib/workflow/compact-builds.mjs');
  const f = await buildFixture(t);
  const otherCall = resolve(f.root, 'calls/call-0004');
  await mkdir(otherCall);
  const priorCall = resolve(f.root, 'calls/call-0002'), priorOutput = resolve(f.root, 'r1-o0/builds/01');
  await mkdir(priorCall);
  await writeFile(resolve(priorCall, 'build-01.json'), JSON.stringify({ outputDir: priorOutput }));
  const [left, right] = await Promise.all([f.callDir, otherCall].map(callDir =>
    reserveCompactBuild(f.prefix.native.input, f.prefix.state.route, callDir)));
  assert.notEqual(left.outputDir, right.outputDir);
  assert.notEqual(left.outputDir, priorOutput);
  assert.notEqual(right.outputDir, priorOutput);
});

test('another call never reuses the output number of an interrupted claim', async t => {
  const f = await buildFixture(t);
  const interrupted = await interruptBuildBeforePublication(f);
  await mkdir(resolve(f.root, 'calls/call-0004'));
  const other = { ...f.prefix, active: { callId: 'call-0004' } };
  const next = await buildCompactNativeMap(other, { builder: f.builder });
  assert.equal(next.buildPath, resolve(f.root, 'r1-o0/builds/02/build.json'));
  assert.notEqual(dirname(next.buildPath), interrupted.outputDir);
});
