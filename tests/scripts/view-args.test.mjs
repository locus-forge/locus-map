import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { resolveViewArgs } from '../../scripts/lib/view-args.mjs';

const usage = 'Usage: locus-map view';

async function workspace(t) {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'locus-map-view-args-')));
  t.after(() => rm(root, { recursive: true, force: true }));
  const project = path.join(root, 'repo');
  const other = path.join(root, 'other');
  const external = path.join(root, 'downloads');
  await mkdir(path.join(project, '.locus-map', 'multi'), { recursive: true });
  await mkdir(path.join(project, '.locus-map', 'single'), { recursive: true });
  await mkdir(path.join(project, '.locus-map', 'billing'), { recursive: true });
  await mkdir(path.join(project, 'billing'), { recursive: true });
  await mkdir(path.join(project, '..notes'), { recursive: true });
  await mkdir(path.join(project, '.tasks'), { recursive: true });
  await mkdir(other, { recursive: true });
  await mkdir(external, { recursive: true });

  const files = {
    rootTopic: path.join(project, '.locus-map', 'topic.json'),
    rootView: path.join(project, '.locus-map', 'overview.locus-map.json'),
    multiTopic: path.join(project, '.locus-map', 'multi', 'topic.json'),
    multiDoc: path.join(project, '.locus-map', 'multi', 'multi.locus-map.json'),
    singleDoc: path.join(project, '.locus-map', 'single', 'single.locus-map.json'),
    billingTopic: path.join(project, '.locus-map', 'billing', 'topic.json'),
    billingCode: path.join(project, 'billing', 'index.js'),
    dotDotNotesDoc: path.join(project, '..notes', 'map.locus-map.json'),
    taskDoc: path.join(project, '.tasks', 'map.locus-map.json'),
    externalDoc: path.join(external, 'downloaded.locus-map.json'),
  };
  await Promise.all(Object.values(files).map(file => writeFile(file, '{}\n')));
  return { root, project, other, external, files };
}

test('resolves topic folders, topic.json, library dirs, and single documents from cwd', async t => {
  const { project, files } = await workspace(t);
  const run = args => resolveViewArgs(args, { cwd: project, usage });

  // Passing .locus-map opens library mode rooted at checkout
  const dirLibrary = await run(['.locus-map']);
  assert.equal(dirLibrary.mode, 'library');
  assert.equal(dirLibrary.targetPath, project);
  assert.equal(dirLibrary.sourceRoot, project);

  // Passing .locus-map/topic.json opens the .locus-map directory as a topic
  const rootTopicRes = await run(['.locus-map/topic.json']);
  assert.equal(rootTopicRes.mode, 'topic');
  assert.equal(rootTopicRes.targetPath, path.join(project, '.locus-map'));
  assert.equal(rootTopicRes.sourceRoot, project);

  // Multi-canvas topic (.locus-map/multi) opens as a topic directory in any flag order
  const multiDir = path.join(project, '.locus-map', 'multi');
  for (const args of [
    ['multi'],
    ['.locus-map/multi'],
    ['.locus-map/multi/topic.json'],
    ['--read-only', '--port', '8181', 'multi'],
  ]) {
    const resolved = await run(args);
    assert.equal(resolved.mode, 'topic', JSON.stringify(args));
    assert.equal(resolved.targetPath, multiDir, JSON.stringify(args));
    assert.equal(resolved.sourceRoot, project, JSON.stringify(args));
  }

  // Single-canvas topic folder (.locus-map/single/) opens as topic directory; explicit file opens document
  const singleDir = path.join(project, '.locus-map', 'single');
  for (const args of [['single'], ['.locus-map/single']]) {
    const resolved = await run(args);
    assert.equal(resolved.mode, 'topic', JSON.stringify(args));
    assert.equal(resolved.targetPath, singleDir, JSON.stringify(args));
    assert.equal(resolved.sourceRoot, project, JSON.stringify(args));
  }
  const explicitSingle = await run(['.locus-map/single/single.locus-map.json']);
  assert.equal(explicitSingle.mode, 'document');
  assert.equal(explicitSingle.targetPath, files.singleDoc);
  assert.equal(explicitSingle.sourceRoot, project);

  // Root-level view (.locus-map/overview.locus-map.json)
  const rootView = await run(['overview']);
  assert.equal(rootView.mode, 'document');
  assert.equal(rootView.targetPath, files.rootView);
  assert.equal(rootView.sourceRoot, project);

  // Isolated --local library opens entire .locus-map with inferred sourceRoot
  const local = await run(['--local', '--port', '0']);
  assert.equal(local.mode, 'library');
  assert.equal(local.targetPath, project);
  assert.equal(local.sourceRoot, project);
  assert.deepEqual(local.openArgs, ['--library', project, '--source-root', project, '--port', '0']);
});

test('infers --source-root safely across canonical paths, symlinks, overrides and --no-source-root', async t => {
  const { root, project, other, external, files } = await workspace(t);

  // Target under <project>/.locus-map/ launched from another cwd still infers <project>
  const crossCwd = await resolveViewArgs([files.multiTopic], { cwd: other, usage });
  assert.equal(crossCwd.mode, 'topic');
  assert.equal(crossCwd.sourceRoot, project);

  // Target inside cwd outside .locus-map (including directories starting with "..") infers cwd
  const inCwd = await resolveViewArgs(['.tasks/map.locus-map.json'], { cwd: project, usage });
  assert.equal(inCwd.mode, 'document');
  assert.equal(inCwd.sourceRoot, project);

  const dotDotDir = await resolveViewArgs(['..notes/map.locus-map.json'], { cwd: project, usage });
  assert.equal(dotDotDir.mode, 'document');
  assert.equal(dotDotDir.sourceRoot, project);

  // Parent-directory relative path outside cwd does NOT bind cwd
  const parentRel = await resolveViewArgs(['../downloads/downloaded.locus-map.json'], { cwd: project, usage });
  assert.equal(parentRel.mode, 'document');
  assert.equal(parentRel.sourceRoot, undefined);

  // Symlinked directory inside cwd pointing outside the checkout does NOT bind cwd as sourceRoot
  const linkedExternal = path.join(project, 'linked-downloads');
  await symlink(external, linkedExternal);
  const viaSymlinkDir = await resolveViewArgs(['linked-downloads/downloaded.locus-map.json'], { cwd: project, usage });
  assert.equal(viaSymlinkDir.mode, 'document');
  assert.equal(viaSymlinkDir.targetPath, path.join(linkedExternal, 'downloaded.locus-map.json'));
  assert.equal(viaSymlinkDir.sourceRoot, undefined);
  assert.deepEqual(viaSymlinkDir.openArgs, ['--document', path.join(linkedExternal, 'downloaded.locus-map.json')]);

  // Symlinked cwd alias still infers the canonical checkout root for canonical target paths
  const cwdAlias = path.join(root, 'repo-alias');
  await symlink(project, cwdAlias);
  const viaCwdAlias = await resolveViewArgs([files.taskDoc], { cwd: cwdAlias, usage });
  assert.equal(viaCwdAlias.mode, 'document');
  assert.equal(viaCwdAlias.sourceRoot, project);

  // External file outside cwd with no .locus-map ancestor does NOT bind cwd
  const externalRes = await resolveViewArgs([files.externalDoc], { cwd: project, usage });
  assert.equal(externalRes.mode, 'document');
  assert.equal(externalRes.sourceRoot, undefined);
  assert.deepEqual(externalRes.openArgs, ['--document', files.externalDoc]);

  // Explicit --source-root overrides inferred root
  const overridden = await resolveViewArgs(['multi', '--source-root', other], { cwd: project, usage });
  assert.equal(overridden.sourceRoot, other);

  // --no-source-root disables automatic inference
  const disabled = await resolveViewArgs(['multi', '--no-source-root'], { cwd: project, usage });
  assert.equal(disabled.sourceRoot, undefined);
  assert.deepEqual(disabled.openArgs, ['--topic', path.join(project, '.locus-map', 'multi')]);

  // Default workspace launch keeps --user-projects with no injected --source-root
  const workspaceLaunch = await resolveViewArgs(['--read-only', '--port', '8181'], { cwd: project, usage });
  assert.equal(workspaceLaunch.mode, 'user-projects');
  assert.equal(workspaceLaunch.sourceRoot, undefined);
  assert.deepEqual(workspaceLaunch.openArgs, ['--user-projects', project, '--read-only', '--port', '8181']);
});

test('rejects invalid combinations, removed --project flag, missing topics, and misplaced flags cleanly', async t => {
  const { project } = await workspace(t);
  const run = args => resolveViewArgs(args, { cwd: project, usage });

  await assert.rejects(run(['missing-topic']), /Checked "missing-topic".*\.locus-map\/missing-topic\//);
  await assert.rejects(run(['--document', 'single']), /Pass the document as the first argument/);
  await assert.rejects(run(['--project']), /--project flag was removed/);
  await assert.rejects(run(['--project', 'multi']), /--project flag was removed/);
  await assert.rejects(run(['-r']), /Usage:/);
  await assert.rejects(run(['--local', '-h']), /Usage:/);
  await assert.rejects(run(['--local', 'single']), /Usage:/);
  await assert.rejects(run(['--source-root', '-x', 'multi']), /Usage:/);
  await assert.rejects(run(['--port', '--local', '4180']), /Usage:/);
  await assert.rejects(run(['--source-root', '.', '--no-source-root']), /Usage:/);
  await assert.rejects(run(['multi', '--previous-document', '.tasks/map.locus-map.json']), /Usage:/);
  await assert.rejects(run(['single', '--port', '99999']), /Usage:/);
  await assert.rejects(run(['single', '--read-only', '--read-only']), /Usage:/);
});
