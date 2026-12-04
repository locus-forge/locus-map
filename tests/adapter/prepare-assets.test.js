import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cp, link, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import test from 'node:test';

const exec = promisify(execFile);
const sourceRoot = fileURLToPath(new URL('../../', import.meta.url));

// Run the real entrypoint against an isolated project, not a replacement helper.
async function projectFixture(t) {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'map-prepare-assets-')));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const project = join(directory, 'project');
  await mkdir(join(project, 'scripts'), { recursive: true });
  await cp(join(sourceRoot, 'scripts/prepare-assets.mjs'), join(project, 'scripts/prepare-assets.mjs'));
  await cp(join(sourceRoot, 'licenses'), join(project, 'licenses'), { recursive: true });
  // Existing installed packages are read inputs, never the output destination.
  await symlink(join(sourceRoot, 'node_modules'), join(project, 'node_modules'));
  const run = (root = project) => exec(process.execPath, ['--preserve-symlinks-main', join(root, 'scripts/prepare-assets.mjs')], { cwd: directory });
  return { directory, project, publicRoot: join(project, 'public'), run };
}

test('full asset preparation creates absent public and repeats without losing user files', async t => {
  const { publicRoot, run } = await projectFixture(t);
  await assert.rejects(lstat(publicRoot), { code: 'ENOENT' });
  await run();
  assert.ok((await lstat(publicRoot)).isDirectory());
  assert.equal(await realpath(publicRoot), publicRoot);
  const runtime = join(publicRoot, 'layout-runtime');
  assert.deepEqual((await readdir(runtime)).sort(), ['libavoid-js-LICENSE.txt', 'libavoid.wasm', 'wasm-graphviz-LICENSE.txt']);
  assert.deepEqual([...(await readFile(join(runtime, 'libavoid.wasm'))).subarray(0, 4)], [0, 97, 115, 109]);
  const expectedFonts = await readdir(join(sourceRoot, 'node_modules/@excalidraw/excalidraw/dist/prod/fonts'), { recursive: true });
  assert.deepEqual((await readdir(join(publicRoot, 'fonts'), { recursive: true })).sort(), expectedFonts.sort());
  for (const name of ['libavoid-js-LGPL-2.1.txt', 'wasm-graphviz-Apache-2.0.txt', 'locus-draw-MIT.txt',
    'commonmark-BSD-2-Clause.txt', 'entities-BSD-2-Clause.txt', 'mdurl-MIT.txt', 'markdown-reading-notices.txt']) {
    assert.deepEqual(await readFile(join(publicRoot, 'licenses', name)), await readFile(join(sourceRoot, 'licenses', name)));
  }
  const retained = new Map([
    ['user.txt', 'User-owned content.\n'],
    ['layout-runtime/user-note.txt', 'User runtime note.\n'],
    ['fonts/user-font-note.txt', 'User font note.\n'],
    ['licenses/user-license-note.txt', 'User license note.\n'],
  ]);
  for (const [path, content] of retained) await writeFile(join(publicRoot, path), content);
  await run();
  for (const [path, content] of retained) assert.equal(await readFile(join(publicRoot, path), 'utf8'), content);
});

// Every Vite server start in one checkout runs this entrypoint, so parallel test files and builds overlap.
const stagingLeftovers = async project => (await readdir(project)).filter(name => name.startsWith('.locus-map-public-staging-'));

test('concurrent asset preparations all succeed and leave only complete files', async t => {
  const { project, publicRoot, run } = await projectFixture(t);
  for (let round = 0; round < 3; round += 1) await Promise.all(Array.from({ length: 6 }, () => run()));
  assert.deepEqual(await stagingLeftovers(project), []);
  const runtime = join(publicRoot, 'layout-runtime');
  assert.deepEqual((await readdir(runtime)).sort(), ['libavoid-js-LICENSE.txt', 'libavoid.wasm', 'wasm-graphviz-LICENSE.txt']);
  assert.deepEqual([...(await readFile(join(runtime, 'libavoid.wasm'))).subarray(0, 4)], [0, 97, 115, 109]);
  const fontRoot = join(sourceRoot, 'node_modules/@excalidraw/excalidraw/dist/prod/fonts');
  const expectedFonts = await readdir(fontRoot, { recursive: true });
  assert.deepEqual((await readdir(join(publicRoot, 'fonts'), { recursive: true })).sort(), expectedFonts.sort());
  for (const name of expectedFonts) {
    if ((await lstat(join(fontRoot, name))).isFile()) assert.deepEqual(await readFile(join(publicRoot, 'fonts', name)), await readFile(join(fontRoot, name)), name);
  }
  assert.deepEqual((await readdir(join(publicRoot, 'licenses'))).sort(), [
    'commonmark-BSD-2-Clause.txt', 'entities-BSD-2-Clause.txt', 'libavoid-js-LGPL-2.1.txt', 'locus-draw-MIT.txt', 'markdown-reading-notices.txt', 'mdurl-MIT.txt', 'wasm-graphviz-Apache-2.0.txt',
  ]);
});

test('repeated asset preparation leaves unchanged files in place and atomically replaces stale ones', async t => {
  const { publicRoot, run } = await projectFixture(t);
  await run();
  const paths = ['layout-runtime/libavoid.wasm', 'licenses/libavoid-js-LGPL-2.1.txt', 'fonts/Assistant/Assistant-Regular.woff2'].map(path => join(publicRoot, path));
  const before = await Promise.all(paths.map(async path => ({ ino: (await lstat(path)).ino, bytes: await readFile(path) })));
  await run();
  for (const [index, path] of paths.entries()) assert.equal((await lstat(path)).ino, before[index].ino, path);
  for (const path of paths) await writeFile(path, 'Stale generated bytes.');
  await run();
  for (const [index, path] of paths.entries()) {
    assert.notEqual((await lstat(path)).ino, before[index].ino, path);
    assert.deepEqual(await readFile(path), before[index].bytes, path);
  }
});

test('a publication failure after staging leaves the obstruction and no staging directory', async t => {
  const { project, publicRoot, run } = await projectFixture(t);
  const obstruction = join(publicRoot, 'fonts/Assistant/Assistant-Regular.woff2');
  await mkdir(join(obstruction, 'user-directory'), { recursive: true });
  await assert.rejects(run());
  assert.deepEqual(await readdir(obstruction), ['user-directory']);
  assert.deepEqual(await stagingLeftovers(project), []);
});

for (const linked of ['fonts', 'fonts/Assistant', 'licenses']) {
  test(`full asset preparation refuses a linked ${linked} directory without writing through it`, async t => {
    const { directory, project, publicRoot, run } = await projectFixture(t);
    const external = join(directory, 'external'), sentinel = join(external, 'sentinel.txt'), content = 'External sentinel.\n';
    await mkdir(external);
    await writeFile(sentinel, content);
    await mkdir(dirname(join(publicRoot, linked)), { recursive: true });
    await symlink(external, join(publicRoot, linked));
    await assert.rejects(run(), error => {
      assert.match(error.stderr, /Refusing a linked or non-directory generated destination/);
      return true;
    });
    assert.deepEqual(await readdir(external), ['sentinel.txt']);
    assert.equal(await readFile(sentinel, 'utf8'), content);
    assert.ok((await lstat(join(publicRoot, linked))).isSymbolicLink());
    assert.deepEqual(await stagingLeftovers(project), []);
  });
}

for (const boundary of ['public file', 'linked public', 'linked parent', 'linked ancestor', 'linked runtime', 'linked asset', 'hard-linked asset']) {
  test(`full asset preparation refuses ${boundary} before touching existing or external files`, async t => {
    const { directory, project, publicRoot, run } = await projectFixture(t);
    const external = join(directory, 'external');
    await mkdir(external);
    const sentinel = join(external, 'wasm-graphviz-LICENSE.txt'), content = 'External sentinel.\n';
    await writeFile(sentinel, content);
    const runtime = join(publicRoot, 'layout-runtime');
    const retained = new Map();
    let entryRoot = project;
    if (boundary === 'public file') await writeFile(publicRoot, content);
    else if (boundary === 'linked public') await symlink(external, publicRoot);
    else if (boundary === 'linked parent') {
      entryRoot = join(directory, 'alias');
      await symlink(project, entryRoot);
    } else if (boundary === 'linked ancestor') {
      const alias = join(directory, 'ancestor');
      await symlink(directory, alias);
      entryRoot = join(alias, 'project');
    } else {
      await mkdir(publicRoot);
      retained.set(join(publicRoot, 'user.txt'), 'Retain public file.');
      if (boundary === 'linked runtime') await symlink(external, runtime);
      else {
        await mkdir(runtime);
        retained.set(join(runtime, 'libavoid.wasm'), 'Retain WASM.');
        retained.set(join(runtime, 'libavoid-js-LICENSE.txt'), 'Retain license.');
        if (boundary === 'linked asset') await symlink(sentinel, join(runtime, 'wasm-graphviz-LICENSE.txt'));
        else await link(sentinel, join(runtime, 'wasm-graphviz-LICENSE.txt'));
      }
      for (const [path, bytes] of retained) await writeFile(path, bytes);
    }
    await assert.rejects(run(entryRoot), error => {
      assert.notEqual(error.code, 0);
      assert.match(error.stderr, /without symbolic links|Refusing a linked/);
      return true;
    });
    assert.equal(await readFile(sentinel, 'utf8'), content);
    assert.deepEqual(await readdir(external), ['wasm-graphviz-LICENSE.txt']);
    for (const [path, bytes] of retained) assert.equal(await readFile(path, 'utf8'), bytes);
    if (boundary === 'public file') assert.equal(await readFile(publicRoot, 'utf8'), content);
    if (boundary === 'linked public') assert.ok((await lstat(publicRoot)).isSymbolicLink());
    if (boundary === 'linked parent' || boundary === 'linked ancestor') await assert.rejects(lstat(publicRoot), { code: 'ENOENT' });
    else if (boundary !== 'public file') {
      await assert.rejects(lstat(join(publicRoot, 'fonts')), { code: 'ENOENT' });
      await assert.rejects(lstat(join(publicRoot, 'licenses')), { code: 'ENOENT' });
    }
  });
}

// A map build prepares its assets in its own temporary directory, so the checkout receives no writes.
test('asset preparation into an explicit destination leaves the project untouched', async t => {
  const { directory, project, publicRoot } = await projectFixture(t);
  const owned = join(directory, 'owned');
  await mkdir(owned);
  const destination = join(owned, 'public');
  const entry = pathToFileURL(join(project, 'scripts/prepare-assets.mjs')).href;
  await exec(process.execPath, ['--preserve-symlinks', '--input-type=module', '-e',
    `const { prepareAssets } = await import(${JSON.stringify(entry)}); await prepareAssets(${JSON.stringify(destination)});`], { cwd: directory });
  assert.deepEqual((await readdir(destination)).sort(), ['fonts', 'layout-runtime', 'licenses']);
  assert.deepEqual((await readdir(join(destination, 'layout-runtime'))).sort(), ['libavoid-js-LICENSE.txt', 'libavoid.wasm', 'wasm-graphviz-LICENSE.txt']);
  const expectedFonts = await readdir(join(sourceRoot, 'node_modules/@excalidraw/excalidraw/dist/prod/fonts'), { recursive: true });
  assert.deepEqual((await readdir(join(destination, 'fonts'), { recursive: true })).sort(), expectedFonts.sort());
  assert.deepEqual(await readdir(owned), ['public']);
  await assert.rejects(lstat(publicRoot), { code: 'ENOENT' });
  assert.deepEqual((await readdir(project)).sort(), ['licenses', 'node_modules', 'scripts']);
});
