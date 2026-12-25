import assert from 'node:assert/strict';
import fs, { chmod, copyFile, link, lstat, mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, symlink, unlink, writeFile } from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { generatedBaselineFileName, legacyBaselinePath } from '../../scripts/lib/generated-map-baseline.mjs';
import { buildTaskDocument } from '../../scripts/lib/task-map-build.mjs';
import { buildTopicModule } from '../../scripts/lib/topic-map-build.mjs';
import { projectView } from '../../src/adapter/chain.js';
import { runMjsDiagramSource } from '../../src/authoring/canvasSource.mjs';
import { compileDiagramSource } from '../../src/authoring/diagramSource.js';
import { extractInlineMaterials } from '../../src/authoring/readDetailsFiles.mjs';
import { loadChainBundle, saveChainBundle } from '../../src/bundle/chain.js';
import { openLocalDocument } from '../../src/bundle/localDocument.mjs';
import { identity } from '../../src/bundle/stableDocumentFile.mjs';
import { sceneFor } from '../adapter/helpers.js';
import { installSuiteStateDir, isolateStateDir } from '../helpers/local-state.mjs';
import { fixtureBuild as deterministicTaskBuild } from '../tasks/authored-map.js';

await installSuiteStateDir();

const taskStarter = fileURLToPath(new URL('../../skills/locus-map/assets/task-map.mjs', import.meta.url));

async function deterministicTopicBuild({ sourcePath, outputDir }, { publishVerified }) {
  const bytes = await readFile(sourcePath);
  const { source } = await runMjsDiagramSource({
    filePath: sourcePath,
    bytes,
    extractMaterials: extractInlineMaterials,
  });
  const { model, chain } = compileDiagramSource(source);
  const viewId = chain.rootViewId;
  const scene = sceneFor(projectView(model, chain, viewId));
  const bundleText = await saveChainBundle({
    model,
    chain,
    scenes: { [viewId]: scene },
    assets: new Map(),
  });
  const stageDir = await mkdtemp(join(tmpdir(), 'baseline-stage-'));
  const bundleName = `${source.id}.locus-map.json`;
  await writeFile(join(stageDir, bundleName), `${bundleText}\n`);
  await writeFile(join(stageDir, 'check.json'), '{"status":"draft","render":"passed"}\n');
  try {
    await publishVerified(stageDir, outputDir, { last: 'check.json', bundleName });
  } finally {
    await rm(stageDir, { recursive: true, force: true });
  }
  return {
    outputDir,
    bundlePath: join(outputDir, bundleName),
    status: 'draft',
    claims: 'unverified',
    render: 'passed',
    diagnostics: [],
    citationChecks: [],
  };
}

function topicModuleSource(id, title) {
  return `export default {
  schemaVersion: 1,
  id: ${JSON.stringify(id)},
  title: ${JSON.stringify(title)},
  profile: 'editorial-v5',
  layout: { mode: 'auto' },
  nodes: [{ id: 'svc', label: ${JSON.stringify(title)}, kind: 'component' }],
  relations: [],
};
`;
}

test('default machine-local baseline storage uses ~/.locus-map/generated with private permissions and leaves no in-topic .generated copy', async t => {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'baseline-fake-home-')));
  t.after(() => rm(base, { recursive: true, force: true }));
  const fakeHome = join(base, 'home');
  const repo = join(base, 'repo');
  await mkdir(fakeHome, { recursive: true });

  const prevHome = process.env.HOME;
  const prevState = process.env.LOCUS_MAP_STATE_DIR;
  const prevUserFlag = process.env.LOCUS_MAP_USER_SETTINGS;
  process.env.HOME = fakeHome;
  delete process.env.LOCUS_MAP_STATE_DIR;
  process.env.LOCUS_MAP_USER_SETTINGS = '0';
  t.after(() => {
    if (prevHome === undefined) delete process.env.HOME;
    else process.env.HOME = prevHome;
    if (prevState === undefined) delete process.env.LOCUS_MAP_STATE_DIR;
    else process.env.LOCUS_MAP_STATE_DIR = prevState;
    if (prevUserFlag === undefined) delete process.env.LOCUS_MAP_USER_SETTINGS;
    else process.env.LOCUS_MAP_USER_SETTINGS = prevUserFlag;
  });

  // 1. Standard repository topic under <repo>/.locus-map/<topic>/
  const repoTopic = join(repo, '.locus-map', 'billing');
  await mkdir(repoTopic, { recursive: true });
  const repoMjs = join(repoTopic, 'billing.mjs');
  const repoDest = join(repoTopic, 'billing.locus-map.json');
  await writeFile(repoMjs, topicModuleSource('billing', 'Billing v1'));
  const firstRepo = await buildTopicModule({ sourcePath: repoMjs }, { build: deterministicTopicBuild });
  assert.equal(firstRepo.publication, 'published');
  assert.equal(firstRepo.publicationWarning, undefined);
  assert.deepEqual((await readdir(repoTopic)).filter(name => name.endsWith('.generated')), []);

  // 2. Personal library topic under ~/.locus-map/maps/<topic>/
  const personalTopic = join(fakeHome, '.locus-map', 'maps', 'journal');
  await mkdir(personalTopic, { recursive: true });
  const personalMjs = join(personalTopic, 'journal.mjs');
  const personalDest = join(personalTopic, 'journal.locus-map.json');
  await writeFile(personalMjs, topicModuleSource('journal', 'Journal v1'));
  const firstPersonal = await buildTopicModule({ sourcePath: personalMjs }, { build: deterministicTopicBuild });
  assert.equal(firstPersonal.publication, 'published');
  assert.equal(firstPersonal.publicationWarning, undefined);
  assert.deepEqual((await readdir(personalTopic)).filter(name => name.endsWith('.generated')), []);

  const generatedDir = join(fakeHome, '.locus-map', 'generated');
  const dirStat = await lstat(generatedDir);
  assert.equal(dirStat.isDirectory(), true);
  if (process.platform !== 'win32') {
    assert.equal(dirStat.mode & 0o777, 0o700);
  }
  const repoStateFile = join(generatedDir, generatedBaselineFileName('topic', repoDest));
  const personalStateFile = join(generatedDir, generatedBaselineFileName('topic', personalDest));
  for (const [stateFile, destPath] of [[repoStateFile, repoDest], [personalStateFile, personalDest]]) {
    const fileStat = await lstat(stateFile);
    assert.equal(fileStat.isFile(), true);
    if (process.platform !== 'win32') {
      assert.equal(fileStat.mode & 0o777, 0o600);
    }
    const raw = await readFile(stateFile);
    const nl = raw.indexOf(10);
    assert.equal(raw.toString('utf8', 0, nl), `locus-map.topic-generated.v2 - ${JSON.stringify(destPath)}`);
    assert.deepEqual(raw.subarray(nl + 1), await readFile(destPath));
  }
});

test('legacy v1 sidecars retire only when recognized and after successful central write; unknown or failed-write .generated files survive', async t => {
  const stateDir = await isolateStateDir(t);
  const base = await realpath(await mkdtemp(join(tmpdir(), 'baseline-v1-migrate-')));
  t.after(() => rm(base, { recursive: true, force: true }));

  // 1. Unedited legacy v1 topic rebuilds seamlessly in place and deletes legacy .generated.
  const topicDir = join(base, 'repo', '.locus-map', 'orders');
  await mkdir(topicDir, { recursive: true });
  const mjsPath = join(topicDir, 'orders.mjs');
  const destPath = join(topicDir, 'orders.locus-map.json');
  await writeFile(mjsPath, topicModuleSource('orders', 'Orders v1'));
  await buildTopicModule({ sourcePath: mjsPath }, { build: deterministicTopicBuild });
  const v1Bytes = await readFile(destPath);
  const centralTopicFile = join(stateDir, generatedBaselineFileName('topic', destPath));
  const legacyTopicFile = legacyBaselinePath(destPath);

  await unlink(centralTopicFile);
  await writeFile(legacyTopicFile, Buffer.concat([Buffer.from('locus-map.topic-generated.v1 -\n'), v1Bytes]));

  await writeFile(mjsPath, topicModuleSource('orders', 'Orders v2'));
  const upgraded = await buildTopicModule({ sourcePath: mjsPath }, { build: deterministicTopicBuild });
  assert.equal(upgraded.publication, 'published');
  assert.equal(upgraded.publicationWarning, undefined);
  assert.equal((await loadChainBundle(await readFile(destPath, 'utf8'))).model.title, 'Orders v2');
  await assert.rejects(lstat(legacyTopicFile), { code: 'ENOENT' });
  assert.equal((await lstat(centralTopicFile)).isFile(), true);

  // 2. Preserved legacy v1 topic (even with identical bytes in legacy baseline!) refuses replacement,
  //    migrates the preserved inode guard to central v2 state, and removes the recognized legacy v1 file.
  const writer = await openLocalDocument({ filePath: destPath });
  try {
    const opened = await writer.read();
    const cloned = structuredClone(opened.bundle);
    const viewId = cloned.chain.rootViewId;
    cloned.scenes[viewId].elements.find(el => el.type === 'rectangle').backgroundColor = '#ffe0b2';
    const savedText = await saveChainBundle({
      model: cloned.model,
      chain: cloned.chain,
      scenes: cloned.scenes,
      assets: new Map(),
    });
    await writer.save({ revision: opened.revision, text: savedText });
  } finally {
    await writer.close();
  }
  const manuallyEditedBytes = await readFile(destPath);
  const editedIdentity = identity(await lstat(destPath));

  await unlink(centralTopicFile);
  await writeFile(
    legacyTopicFile,
    Buffer.concat([Buffer.from(`locus-map.topic-generated.v1 ${editedIdentity}\n`), manuallyEditedBytes]),
  );

  await writeFile(mjsPath, topicModuleSource('orders', 'Orders v3'));
  const preservedRebuild = await buildTopicModule({ sourcePath: mjsPath }, { build: deterministicTopicBuild });
  assert.equal(preservedRebuild.publication, 'candidate');
  assert.ok(preservedRebuild.candidateBundlePath.startsWith(join(topicDir, 'artifacts')));
  assert.deepEqual(await readFile(destPath), manuallyEditedBytes);
  await assert.rejects(lstat(legacyTopicFile), { code: 'ENOENT' });

  const stillCandidate = await buildTopicModule({ sourcePath: mjsPath }, { build: deterministicTopicBuild });
  assert.equal(stillCandidate.publication, 'candidate');
  assert.deepEqual(await readFile(destPath), manuallyEditedBytes);

  // Negative adoption check: writing candidate bytes in-place keeps the preserved file identity, so replacement stays denied.
  const candidateBytes = await readFile(stillCandidate.candidateBundlePath);
  await writeFile(destPath, candidateBytes);
  assert.equal(identity(await lstat(destPath)), editedIdentity);
  await writeFile(mjsPath, topicModuleSource('orders', 'Orders v4'));
  const inPlaceBlocked = await buildTopicModule({ sourcePath: mjsPath }, { build: deterministicTopicBuild });
  assert.equal(inPlaceBlocked.publication, 'candidate');
  assert.deepEqual(await readFile(destPath), candidateBytes);

  // Positive adoption check: moving the preserved file aside and promoting the candidate via rename installs a new identity.
  await rename(destPath, `${destPath}.archived`);
  await rename(inPlaceBlocked.candidateBundlePath, destPath);
  assert.notEqual(identity(await lstat(destPath)), editedIdentity);
  await writeFile(mjsPath, topicModuleSource('orders', 'Orders v5'));
  const resumed = await buildTopicModule({ sourcePath: mjsPath }, { build: deterministicTopicBuild });
  assert.equal(resumed.publication, 'published');
  assert.equal((await loadChainBundle(await readFile(destPath, 'utf8'))).model.title, 'Orders v5');

  // 3. Unknown / corrupt / wrong-kind .generated files are NEVER deleted (neither without nor alongside central baseline).
  const resumedBytes = await readFile(destPath);
  const foreignPayloads = [
    'foreign user or tool content\n',
    'locus-map.topic-generated.v99 -\n{}',
    `locus-map.task-generated.v1 -\n${resumedBytes.toString('utf8')}`,
  ];
  for (let i = 0; i < foreignPayloads.length; i += 1) {
    const foreignPayload = foreignPayloads[i];
    // (a) Without central baseline: foreign .generated neither authorizes replacement nor gets unlinked.
    await unlink(centralTopicFile);
    await writeFile(legacyTopicFile, foreignPayload);
    const withForeignNoCentral = await buildTopicModule({ sourcePath: mjsPath }, { build: deterministicTopicBuild });
    assert.equal(withForeignNoCentral.publication, 'candidate');
    assert.equal(withForeignNoCentral.publicationWarning, undefined);
    assert.equal(await readFile(legacyTopicFile, 'utf8'), foreignPayload, 'unrecognized .generated must never be deleted');

    // (b) Alongside a valid central baseline after rename adoption: central baseline publishes and foreign .generated still survives.
    await rename(destPath, `${destPath}.archived-foreign-${i}`);
    await rename(withForeignNoCentral.candidateBundlePath, destPath);
    const withForeignAndCentral = await buildTopicModule({ sourcePath: mjsPath }, { build: deterministicTopicBuild });
    assert.equal(withForeignAndCentral.publication, 'published');
    assert.equal(withForeignAndCentral.publicationWarning, undefined);
    assert.equal(await readFile(legacyTopicFile, 'utf8'), foreignPayload, 'foreign .generated must survive central rebuilds');
    await unlink(legacyTopicFile);
  }

  // 4. Recognized v1 legacy baseline MUST survive if central directory validation or central write fails!
  const latestBytes = await readFile(destPath);
  const validLegacyPayload = Buffer.concat([Buffer.from('locus-map.topic-generated.v1 -\n'), latestBytes]);
  await unlink(centralTopicFile);
  await writeFile(legacyTopicFile, validLegacyPayload);

  // (a) Unsafe LOCUS_MAP_STATE_DIR failure -> legacy v1 is NOT deleted.
  process.env.LOCUS_MAP_STATE_DIR = join(topicDir, '.unsafe-state');
  const failedDirOutcome = await buildTopicModule({ sourcePath: mjsPath }, { build: deterministicTopicBuild });
  assert.equal(failedDirOutcome.publication, 'candidate');
  assert.match(failedDirOutcome.publicationWarning ?? '', /Could not record the generated topic map baseline/);
  assert.deepEqual(await readFile(legacyTopicFile), validLegacyPayload, 'recognized v1 must survive state-dir rejection');

  // (b) Read-only stateDir write failure (EACCES) -> central write fails and recognized v1 is NOT deleted.
  process.env.LOCUS_MAP_STATE_DIR = stateDir;
  if (process.platform !== 'win32' && process.getuid?.() !== 0) {
    await chmod(stateDir, 0o500);
    try {
      await writeFile(mjsPath, topicModuleSource('orders', 'Orders v6'));
      const failedWriteOutcome = await buildTopicModule({ sourcePath: mjsPath }, { build: deterministicTopicBuild });
      assert.equal(failedWriteOutcome.publication, 'published');
      assert.match(failedWriteOutcome.publicationWarning ?? '', /Could not record the generated topic map baseline/);
      assert.deepEqual(await readFile(legacyTopicFile), validLegacyPayload, 'recognized v1 must survive central write failure');
    } finally {
      await chmod(stateDir, 0o700);
    }
  }

  // 5. Legacy v1 task baseline (`locus-map.task-generated.v1`) migrates and cleans up in-directory copy.
  const taskRepo = join(base, 'task-repo');
  const tasksDir = join(taskRepo, 'work');
  await mkdir(join(tasksDir, 'T-1'), { recursive: true });
  await writeFile(join(tasksDir, 'T-1', 'task.md'), '---\nschema: task.v3\nid: T-1\ntitle: "Task 1"\nstatus: doing\n---\n\nBody\n');
  const starterText = await readFile(taskStarter, 'utf8');
  const taskAuthor = join(tasksDir, 'map.mjs');
  const taskDest = join(tasksDir, 'map.locus-map.json');
  await writeFile(taskAuthor, starterText);
  await buildTaskDocument({ root: taskRepo, tasksDir: 'work' }, { build: deterministicTaskBuild });
  const taskV1Bytes = await readFile(taskDest);
  const centralTaskFile = join(stateDir, generatedBaselineFileName('task', taskDest));
  const legacyTaskFile = legacyBaselinePath(taskDest);

  await unlink(centralTaskFile);
  await writeFile(legacyTaskFile, Buffer.concat([Buffer.from('locus-map.task-generated.v1 -\n'), taskV1Bytes]));
  await writeFile(taskAuthor, starterText.replace("title: 'Tasks'", "title: 'Migrated tasks'"));
  const upgradedTask = await buildTaskDocument({ root: taskRepo, tasksDir: 'work' }, { build: deterministicTaskBuild });
  assert.equal(upgradedTask.publication, 'published');
  assert.equal(JSON.parse(await readFile(taskDest, 'utf8')).model.title, 'Migrated tasks');
  await assert.rejects(lstat(legacyTaskFile), { code: 'ENOENT' });
  assert.equal((await lstat(centralTaskFile)).isFile(), true);
});

test('missing baseline and identical candidate never authorize replacing a pre-existing topic map', async t => {
  const stateDir = await isolateStateDir(t);
  const base = await realpath(await mkdtemp(join(tmpdir(), 'baseline-missing-')));
  t.after(() => rm(base, { recursive: true, force: true }));

  const topicDir = join(base, '.locus-map', 'catalog');
  await mkdir(topicDir, { recursive: true });
  const mjsPath = join(topicDir, 'catalog.mjs');
  const destPath = join(topicDir, 'catalog.locus-map.json');
  await writeFile(mjsPath, topicModuleSource('catalog', 'Catalog v1'));

  await buildTopicModule({ sourcePath: mjsPath }, { build: deterministicTopicBuild });
  const existingBytes = await readFile(destPath);
  await unlink(join(stateDir, generatedBaselineFileName('topic', destPath)));

  const identicalAttempt = await buildTopicModule({ sourcePath: mjsPath }, { build: deterministicTopicBuild });
  assert.equal(identicalAttempt.publication, 'candidate');
  assert.ok(identicalAttempt.candidateBundlePath.startsWith(join(topicDir, 'artifacts')));
  assert.deepEqual(await readFile(identicalAttempt.candidateBundlePath), existingBytes);

  await writeFile(mjsPath, topicModuleSource('catalog', 'Catalog v2'));
  const nextAttempt = await buildTopicModule({ sourcePath: mjsPath }, { build: deterministicTopicBuild });
  assert.equal(nextAttempt.publication, 'candidate');
  assert.deepEqual(await readFile(destPath), existingBytes);
});

test('untrusted or spoofed LOCUS_MAP_STATE_DIR paths and target-mismatched state records never authorize replacement or write outside safe directories', async t => {
  const validState = await isolateStateDir(t);
  const base = await realpath(await mkdtemp(join(tmpdir(), 'baseline-spoof-')));
  t.after(() => rm(base, { recursive: true, force: true }));

  const repo = join(base, 'repo');
  const sourceRoot = join(base, 'src-root');
  const externalTarget = join(base, 'external-real');
  const existingExternalSubdir = join(externalTarget, 'existing-child');
  const topicDir = join(repo, '.locus-map', 'alpha');
  const otherTopicDir = join(repo, '.locus-map', 'beta');
  await mkdir(topicDir, { recursive: true });
  await mkdir(otherTopicDir, { recursive: true });
  await mkdir(sourceRoot, { recursive: true });
  await mkdir(existingExternalSubdir, { recursive: true });

  const alphaMjs = join(topicDir, 'alpha.mjs');
  const alphaDest = join(topicDir, 'alpha.locus-map.json');
  await writeFile(alphaMjs, topicModuleSource('alpha', 'Alpha v1'));
  await buildTopicModule({ sourcePath: alphaMjs }, { build: deterministicTopicBuild });
  const alphaV1Bytes = await readFile(alphaDest);

  const forgedPayload = Buffer.concat([
    Buffer.from(`locus-map.topic-generated.v2 - ${JSON.stringify(alphaDest)}\n`),
    alphaV1Bytes,
  ]);
  const stateFileName = generatedBaselineFileName('topic', alphaDest);

  const inRepo = join(repo, '.forged-state');
  const inLib = join(repo, '.locus-map', '.forged-state');
  const inTopic = join(topicDir, '.forged-state');
  const inSourceRoot = join(sourceRoot, '.forged-state');
  for (const dir of [inRepo, inLib, inTopic, inSourceRoot, externalTarget, existingExternalSubdir]) {
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, stateFileName), forgedPayload);
  }
  const symlinkToRepo = join(base, 'link-to-repo-state');
  await symlink(inRepo, symlinkToRepo);
  const symlinkToExternal = join(base, 'link-to-external');
  await symlink(externalTarget, symlinkToExternal);
  const existingChildUnderSymlink = join(symlinkToExternal, 'existing-child');
  const newChildUnderSymlink = join(symlinkToExternal, 'nested-new');
  const fileInsteadOfDir = join(base, 'not-a-directory');
  await writeFile(fileInsteadOfDir, 'regular file');

  await writeFile(alphaMjs, topicModuleSource('alpha', 'Alpha v2'));
  for (const unsafeState of [
    inRepo,
    inLib,
    inTopic,
    inSourceRoot,
    symlinkToRepo,
    symlinkToExternal,
    existingChildUnderSymlink,
    newChildUnderSymlink,
    fileInsteadOfDir,
  ]) {
    process.env.LOCUS_MAP_STATE_DIR = unsafeState;
    const outcome = await buildTopicModule(
      { sourcePath: alphaMjs, sourceRoot },
      { build: deterministicTopicBuild },
    );
    assert.equal(outcome.publication, 'candidate', `must never trust baseline from ${unsafeState}`);
    assert.deepEqual(await readFile(alphaDest), alphaV1Bytes, `existing map must remain untouched for ${unsafeState}`);
    assert.match(outcome.publicationWarning ?? '', /Could not record the generated topic map baseline/);
  }
  await assert.rejects(lstat(join(externalTarget, 'nested-new')), { code: 'ENOENT' });

  process.env.LOCUS_MAP_STATE_DIR = validState;
  const betaMjs = join(otherTopicDir, 'beta.mjs');
  const betaDest = join(otherTopicDir, 'beta.locus-map.json');
  await writeFile(betaMjs, topicModuleSource('alpha', 'Alpha v1'));
  await copyFile(alphaDest, betaDest);
  await copyFile(
    join(validState, generatedBaselineFileName('topic', alphaDest)),
    join(validState, generatedBaselineFileName('topic', betaDest)),
  );
  await writeFile(betaMjs, topicModuleSource('alpha', 'Alpha v2'));
  const mismatched = await buildTopicModule({ sourcePath: betaMjs }, { build: deterministicTopicBuild });
  assert.equal(mismatched.publication, 'candidate');
  assert.deepEqual(await readFile(betaDest), alphaV1Bytes);
});

test('symlink/hardlink baselines fail with UNSAFE_LOCAL_PATH, mid-build races reject with DOCUMENT_CHANGED, and out-dir hint names a temporary directory', async t => {
  const stateDir = await isolateStateDir(t);
  const base = await realpath(await mkdtemp(join(tmpdir(), 'baseline-races-')));
  t.after(() => rm(base, { recursive: true, force: true }));

  const topicDir = join(base, '.locus-map', 'payments');
  await mkdir(topicDir, { recursive: true });
  const mjsPath = join(topicDir, 'payments.mjs');
  const destPath = join(topicDir, 'payments.locus-map.json');
  await writeFile(mjsPath, topicModuleSource('payments', 'Payments v1'));

  // 1. --out-dir pointing at topicDir or its parent recommends a temporary directory instead of <topic>/artifacts/build-1.
  for (const badOut of [topicDir, dirname(topicDir)]) {
    await assert.rejects(
      () => buildTopicModule({ sourcePath: mjsPath, outputDir: badOut }, { build: deterministicTopicBuild }),
      error => error.code === 'INVALID_INVOCATION'
        && /temporary directory/i.test(error.message)
        && !error.message.includes('artifacts/build-1'),
    );
  }

  await buildTopicModule({ sourcePath: mjsPath }, { build: deterministicTopicBuild });
  const initialBytes = await readFile(destPath);
  const centralPath = join(stateDir, generatedBaselineFileName('topic', destPath));
  const savedBaseline = await readFile(centralPath);
  const outsideTarget = join(base, 'outside-baseline');
  await writeFile(outsideTarget, savedBaseline);

  // 2. Symlink or hardlink at central baseline path is rejected with UNSAFE_LOCAL_PATH.
  await unlink(centralPath);
  for (const makeLink of [symlink, link]) {
    await makeLink(outsideTarget, centralPath);
    await assert.rejects(
      () => buildTopicModule({ sourcePath: mjsPath }, { build: deterministicTopicBuild }),
      { code: 'UNSAFE_LOCAL_PATH' },
    );
    await unlink(centralPath);
  }

  // 3. Symlink or hardlink at legacy in-topic .generated path is ALSO rejected with UNSAFE_LOCAL_PATH.
  const legacyPath = legacyBaselinePath(destPath);
  for (const makeLink of [symlink, link]) {
    await makeLink(outsideTarget, legacyPath);
    await assert.rejects(
      () => buildTopicModule({ sourcePath: mjsPath }, { build: deterministicTopicBuild }),
      { code: 'UNSAFE_LOCAL_PATH' },
    );
    await unlink(legacyPath);
  }

  // 4. Mid-build modification of central baseline before prepareCommit rejects with DOCUMENT_CHANGED.
  await writeFile(centralPath, savedBaseline);
  await writeFile(mjsPath, topicModuleSource('payments', 'Payments v2'));
  await assert.rejects(
    () => buildTopicModule({ sourcePath: mjsPath }, {
      async build(args, deps) {
        await writeFile(centralPath, Buffer.concat([savedBaseline, Buffer.from('\n')]));
        return deterministicTopicBuild(args, deps);
      },
    }),
    { code: 'DOCUMENT_CHANGED' },
  );
  assert.deepEqual(await readFile(destPath), initialBytes);

  // 5. Concurrent baseline creation during publication commit preserves the published document and warns.
  await unlink(destPath);
  await unlink(centralPath);
  const origLink = fs.link;
  t.mock.method(fs, 'link', async (from, to) => {
    await origLink(from, to);
    if (to === destPath) await writeFile(centralPath, 'raced foreign baseline');
  });
  syncBuiltinESMExports();
  try {
    const raced = await buildTopicModule({ sourcePath: mjsPath }, { build: deterministicTopicBuild });
    assert.equal(raced.publication, 'published');
    assert.match(raced.publicationWarning ?? '', /Could not record the generated topic map baseline \(DOCUMENT_CHANGED\)/);
    assert.equal(await readFile(centralPath, 'utf8'), 'raced foreign baseline');
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }

  // 6. Late modification of a recognized legacy v1 baseline right after central write preserves the modified file and warns.
  const currentBytes = await readFile(destPath);
  await unlink(centralPath);
  await writeFile(legacyPath, Buffer.concat([Buffer.from('locus-map.topic-generated.v1 -\n'), currentBytes]));
  t.mock.method(fs, 'link', async (from, to) => {
    await origLink(from, to);
    if (to === centralPath) await writeFile(legacyPath, 'late foreign edit');
  });
  syncBuiltinESMExports();
  try {
    await writeFile(mjsPath, topicModuleSource('payments', 'Payments v3'));
    const lateLegacyRace = await buildTopicModule({ sourcePath: mjsPath }, { build: deterministicTopicBuild });
    assert.equal(lateLegacyRace.publication, 'published');
    assert.match(lateLegacyRace.publicationWarning ?? '', /Could not remove the legacy generated topic map baseline \(DOCUMENT_CHANGED\)/);
    assert.equal(await readFile(legacyPath, 'utf8'), 'late foreign edit');
    assert.equal((await lstat(centralPath)).isFile(), true);
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
});

test('corrupt v1 and central v2 payloads under valid headers never authorize replacement or delete legacy files, and record cleans up staged tmp on write error', async t => {
  const stateDir = await isolateStateDir(t);
  const base = await realpath(await mkdtemp(join(tmpdir(), 'baseline-corrupt-')));
  t.after(() => rm(base, { recursive: true, force: true }));

  const topicDir = join(base, 'repo', '.locus-map', 'ledger');
  await mkdir(topicDir, { recursive: true });
  const mjsPath = join(topicDir, 'ledger.mjs');
  const destPath = join(topicDir, 'ledger.locus-map.json');
  const centralPath = join(stateDir, generatedBaselineFileName('topic', destPath));
  const legacyPath = legacyBaselinePath(destPath);

  await writeFile(mjsPath, topicModuleSource('ledger', 'Ledger v1'));
  await buildTopicModule({ sourcePath: mjsPath }, { build: deterministicTopicBuild });
  const validBundle = await readFile(destPath);
  const tamperedBundle = JSON.parse(validBundle.toString('utf8'));
  tamperedBundle.model.title = 'Tampered without rehash';
  const corruptPayloads = [
    Buffer.alloc(0),
    Buffer.from('partial'),
    validBundle.subarray(0, 64),
    Buffer.from('{"foreign":true}\n'),
    Buffer.from(JSON.stringify(tamperedBundle)),
  ];

  await writeFile(mjsPath, topicModuleSource('ledger', 'Ledger v2'));

  // 1. Corrupt legacy v1 with a valid header neither authorizes replacement nor gets unlinked,
  //    even when the destination contains the exact same corrupt bytes.
  for (const payload of corruptPayloads) {
    const legacyBytes = Buffer.concat([Buffer.from('locus-map.topic-generated.v1 -\n'), payload]);
    await rm(centralPath, { force: true });
    await writeFile(destPath, payload);
    await writeFile(legacyPath, legacyBytes);

    const first = await buildTopicModule({ sourcePath: mjsPath }, { build: deterministicTopicBuild });
    assert.equal(first.publication, 'candidate');
    assert.equal(first.publicationWarning, undefined);
    assert.deepEqual(await readFile(destPath), payload);
    assert.deepEqual(await readFile(legacyPath), legacyBytes, 'corrupt legacy v1 must never be deleted');

    // A subsequent rebuild with the newly recorded central v2 still keeps both dest and corrupt legacy intact.
    const second = await buildTopicModule({ sourcePath: mjsPath }, { build: deterministicTopicBuild });
    assert.equal(second.publication, 'candidate');
    assert.equal(second.publicationWarning, undefined);
    assert.deepEqual(await readFile(destPath), payload);
    assert.deepEqual(await readFile(legacyPath), legacyBytes);
  }
  await unlink(legacyPath);

  // 2. Corrupt central v2 with a valid header and matching target never authorizes replacement.
  for (const payload of corruptPayloads) {
    const centralBytes = Buffer.concat([
      Buffer.from(`locus-map.topic-generated.v2 - ${JSON.stringify(destPath)}\n`),
      payload,
    ]);
    await writeFile(destPath, payload);
    await writeFile(centralPath, centralBytes);

    const first = await buildTopicModule({ sourcePath: mjsPath }, { build: deterministicTopicBuild });
    assert.equal(first.publication, 'candidate');
    assert.equal(first.publicationWarning, undefined);
    assert.deepEqual(await readFile(destPath), payload);

    const second = await buildTopicModule({ sourcePath: mjsPath }, { build: deterministicTopicBuild });
    assert.equal(second.publication, 'candidate');
    assert.deepEqual(await readFile(destPath), payload);
  }

  // 3. Corrupt task legacy v1 with matching truncated destination also preserves both files.
  const taskRepo = join(base, 'task-repo');
  const tasksDir = join(taskRepo, 'work');
  await mkdir(join(tasksDir, 'T-1'), { recursive: true });
  await writeFile(join(tasksDir, 'T-1', 'task.md'), '---\nschema: task.v3\nid: T-1\ntitle: "Task 1"\nstatus: doing\n---\n\nBody\n');
  const taskAuthor = join(tasksDir, 'map.mjs');
  const taskDest = join(tasksDir, 'map.locus-map.json');
  await writeFile(taskAuthor, await readFile(taskStarter, 'utf8'));
  const taskLegacyPath = legacyBaselinePath(taskDest);
  const corruptTaskLegacy = Buffer.from('locus-map.task-generated.v1 -\npartial');
  await writeFile(taskDest, 'partial');
  await writeFile(taskLegacyPath, corruptTaskLegacy);
  const taskOutcome = await buildTaskDocument({ root: taskRepo, tasksDir: 'work' }, { build: deterministicTaskBuild });
  assert.equal(taskOutcome.publication, 'candidate');
  assert.equal(taskOutcome.publicationWarning, undefined);
  assert.equal(await readFile(taskDest, 'utf8'), 'partial');
  assert.deepEqual(await readFile(taskLegacyPath), corruptTaskLegacy);

  // 4. Write failure while staging the central v2 tmp file cleans up `.generated-*.tmp`
  //    and leaves any recognized legacy v1 file intact.
  await rm(centralPath, { force: true });
  await writeFile(destPath, validBundle);
  const validLegacy = Buffer.concat([Buffer.from('locus-map.topic-generated.v1 -\n'), validBundle]);
  await writeFile(legacyPath, validLegacy);

  const origOpen = fs.open;
  t.mock.method(fs, 'open', async (filePath, flags, mode) => {
    const handle = await origOpen(filePath, flags, mode);
    if (typeof filePath === 'string' && filePath.startsWith(stateDir) && filePath.endsWith('.tmp')) {
      return new Proxy(handle, {
        get(target, prop, receiver) {
          if (prop === 'writeFile') {
            return async () => {
              await target.writeFile(Buffer.from('partial'));
              throw Object.assign(new Error('no space left on device'), { code: 'ENOSPC' });
            };
          }
          const value = Reflect.get(target, prop, receiver);
          return typeof value === 'function' ? value.bind(target) : value;
        },
      });
    }
    return handle;
  });
  syncBuiltinESMExports();
  try {
    const writeFailed = await buildTopicModule({ sourcePath: mjsPath }, { build: deterministicTopicBuild });
    assert.equal(writeFailed.publication, 'published');
    assert.match(writeFailed.publicationWarning ?? '', /Could not record the generated topic map baseline \(ENOSPC\)/);
    assert.deepEqual((await readdir(stateDir)).filter(name => name.endsWith('.tmp')), []);
    assert.deepEqual(await readFile(legacyPath), validLegacy);
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  }
});
