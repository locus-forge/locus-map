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
    rootCatalog: path.join(project, '.locus-map', 'project.json'),
    rootView: path.join(project, '.locus-map', 'overview.locus-map.json'),
    multiCatalog: path.join(project, '.locus-map', 'multi', 'project.json'),
    multiDoc: path.join(project, '.locus-map', 'multi', 'multi.locus-map.json'),
    singleDoc: path.join(project, '.locus-map', 'single', 'single.locus-map.json'),
    billingCatalog: path.join(project, '.locus-map', 'billing', 'project.json'),
    billingCode: path.join(project, 'billing', 'index.js'),
    dotDotNotesDoc: path.join(project, '..notes', 'map.locus-map.json'),
    taskDoc: path.join(project, '.tasks', 'map.locus-map.json'),
    customCatalog: path.join(project, 'custom-catalog.json'),
    externalDoc: path.join(external, 'downloaded.locus-map.json'),
  };
  await Promise.all(Object.values(files).map(file => writeFile(file, '{}\n')));
  return { root, project, other, external, files };
}

test('resolves root catalog, topic catalogs, single-canvas topics and root views from cwd', async t => {
  const { project, files } = await workspace(t);
  const run = args => resolveViewArgs(args, { cwd: project, usage });

  // Root .locus-map/project.json via --project (no arg), explicit path, directory, or bare "project"
  for (const args of [['--project'], ['--project', '--read-only'], ['.locus-map/project.json'], ['.locus-map'], ['project'], ['--project', 'project']]) {
    const resolved = await run(args);
    assert.equal(resolved.mode, 'project', JSON.stringify(args));
    assert.equal(resolved.targetPath, files.rootCatalog, JSON.stringify(args));
    assert.equal(resolved.sourceRoot, project, JSON.stringify(args));
  }

  // Multi-canvas topic (.locus-map/multi/project.json wins over multi.locus-map.json), in any flag order
  for (const args of [
    ['multi'],
    ['--project', 'multi'],
    ['--project', '--read-only', 'multi'],
    ['multi', '--project'],
    ['.locus-map/multi'],
    ['--read-only', '--port', '8181', 'multi'],
  ]) {
    const resolved = await run(args);
    assert.equal(resolved.mode, 'project', JSON.stringify(args));
    assert.equal(resolved.targetPath, files.multiCatalog, JSON.stringify(args));
    assert.equal(resolved.sourceRoot, project, JSON.stringify(args));
  }

  // Ordinary source directory matching a topic name does not hide .locus-map/<topic>/project.json;
  // explicit ./billing remains the directory form and fails when missing catalog/diagram files.
  for (const args of [['billing'], ['--project', 'billing']]) {
    const resolved = await run(args);
    assert.equal(resolved.mode, 'project', JSON.stringify(args));
    assert.equal(resolved.targetPath, files.billingCatalog, JSON.stringify(args));
    assert.equal(resolved.sourceRoot, project, JSON.stringify(args));
  }
  await assert.rejects(run(['./billing']), /Cannot find "project\.json" or "billing\.locus-map\.json" in "\.\/billing"/);

  // Standard single-canvas topic (.locus-map/single/single.locus-map.json)
  for (const args of [['single'], ['--project', 'single'], ['.locus-map/single'], ['--local', 'single']]) {
    const resolved = await run(args);
    assert.equal(resolved.mode, 'document', JSON.stringify(args));
    assert.equal(resolved.targetPath, files.singleDoc, JSON.stringify(args));
    assert.equal(resolved.sourceRoot, project, JSON.stringify(args));
  }

  // Root-level view (.locus-map/overview.locus-map.json)
  for (const args of [['overview'], ['--project', 'overview']]) {
    const resolved = await run(args);
    assert.equal(resolved.mode, 'document', JSON.stringify(args));
    assert.equal(resolved.targetPath, files.rootView, JSON.stringify(args));
    assert.equal(resolved.sourceRoot, project, JSON.stringify(args));
  }

  // Explicit custom catalog filename with --project
  const custom = await run(['--project', 'custom-catalog.json']);
  assert.equal(custom.mode, 'project');
  assert.equal(custom.targetPath, files.customCatalog);
  assert.equal(custom.sourceRoot, project);

  // Isolated --local library opens entire .locus-map with inferred sourceRoot
  const local = await run(['--local', '--port', '0']);
  assert.equal(local.mode, 'library');
  assert.equal(local.targetPath, project);
  assert.equal(local.sourceRoot, project);
  assert.deepEqual(local.openArgs, ['--library', project, '--source-root', project, '--port', '0']);

  // Without a root project.json, passing .locus-map falls back to library mode
  await rm(files.rootCatalog);
  const dirLibrary = await run(['.locus-map']);
  assert.equal(dirLibrary.mode, 'library');
  assert.equal(dirLibrary.targetPath, project);
  assert.equal(dirLibrary.sourceRoot, project);
  await assert.rejects(run(['--project']), /Cannot find root project catalog/);
  await assert.rejects(run(['--project', '.locus-map']), /Cannot find "project\.json" in "\.locus-map"/);
});

test('infers --source-root safely across canonical paths, symlinks, overrides and --no-source-root', async t => {
  const { root, project, other, external, files } = await workspace(t);

  // Target under <project>/.locus-map/ launched from another cwd still infers <project>
  const crossCwd = await resolveViewArgs([files.multiCatalog], { cwd: other, usage });
  assert.equal(crossCwd.mode, 'project');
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
  assert.deepEqual(disabled.openArgs, ['--project', files.multiCatalog]);

  // Default workspace launch keeps --user-projects with no injected --source-root
  const workspaceLaunch = await resolveViewArgs(['--read-only', '--port', '8181'], { cwd: project, usage });
  assert.equal(workspaceLaunch.mode, 'user-projects');
  assert.equal(workspaceLaunch.sourceRoot, undefined);
  assert.deepEqual(workspaceLaunch.openArgs, ['--user-projects', project, '--read-only', '--port', '8181']);
});

test('rejects invalid combinations, missing topics, and misplaced flags cleanly', async t => {
  const { project } = await workspace(t);
  const run = args => resolveViewArgs(args, { cwd: project, usage });

  await assert.rejects(run(['missing-topic']), /Checked "missing-topic".*\.locus-map\/missing-topic\/project\.json/);
  await assert.rejects(run(['--document', 'single']), /Pass the document as the first argument/);
  await assert.rejects(run(['-r']), /Usage:/);
  await assert.rejects(run(['--local', '-h']), /Usage:/);
  await assert.rejects(run(['--source-root', '-x', 'multi']), /Usage:/);
  await assert.rejects(run(['--port', '--local', '4180']), /Usage:/);
  await assert.rejects(run(['--source-root', '.', '--no-source-root']), /Usage:/);
  await assert.rejects(run(['--project', 'multi', 'single']), /Usage:/);
  await assert.rejects(run(['--project', 'multi', '--local']), /Usage:/);
  await assert.rejects(run(['--project', 'multi', '--previous-document', '.tasks/map.locus-map.json']), /Usage:/);
  await assert.rejects(run(['single', '--port', '99999']), /Usage:/);
  await assert.rejects(run(['single', '--read-only', '--read-only']), /Usage:/);
});
