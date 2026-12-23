import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  ALLOWED_DRAW_POSTINSTALL_COMMAND,
  ALLOWED_DRAW_POSTINSTALL_MODULE,
  STAGING_NPM_INSTALL_ARGS,
  validateDrawArchive,
} from '../scripts/pack-npm.mjs';

const exec = promisify(execFile);
const script = fileURLToPath(new URL('../scripts/pack-npm.mjs', import.meta.url));
const valid = {
  name: '@locus-forge/locus-draw',
  version: '0.1.0',
  private: false,
  bin: { 'locus-draw': 'dist/bin/locus-draw.js' },
  exports: { './skill': './skills/locus-draw/SKILL.md' },
};

async function buildArchive(baseDir, name, metadata, { extraOutside = false, setupPackage } = {}) {
  const workDir = join(baseDir, `stage-${name}`);
  const pkgDir = join(workDir, 'package');
  await mkdir(pkgDir, { recursive: true });
  await writeFile(join(pkgDir, 'package.json'), JSON.stringify(metadata));
  if (setupPackage) await setupPackage(pkgDir);
  if (extraOutside) await writeFile(join(workDir, 'outside.txt'), 'not a package input');
  const archive = join(baseDir, `${name}.tgz`);
  await exec('tar', ['-czf', archive, '-C', workDir, 'package', ...(extraOutside ? ['outside.txt'] : [])]);
  return archive;
}

test('npm pack admission rejects wrong identity, private archives, unexpected lifecycle hooks, missing postinstall module and non-package roots before staging', async t => {
  const root = await mkdtemp(join(tmpdir(), 'map-pack-admission-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const cases = [
    ['wrong-name', { ...valid, name: 'another-library' }, {}, /publishable Draw/u],
    ['private', { ...valid, private: true }, {}, /private must not be true/u],
    ['preinstall-hook', { ...valid, scripts: { preinstall: 'exit 99' } }, {}, /without consumer build hooks/u],
    ['install-hook', { ...valid, scripts: { install: 'exit 99' } }, {}, /without consumer build hooks/u],
    ['prepare-hook', { ...valid, scripts: { prepare: 'npm run build' } }, {}, /without consumer build hooks/u],
    ['unexpected-postinstall', { ...valid, scripts: { postinstall: 'node dist/package/other.js' } }, {}, /without consumer build hooks/u],
    ['chained-postinstall', { ...valid, scripts: { postinstall: `${ALLOWED_DRAW_POSTINSTALL_COMMAND} && exit 1` } }, {}, /without consumer build hooks/u],
    ['empty-postinstall', { ...valid, scripts: { postinstall: '' } }, {}, /without consumer build hooks/u],
    ['missing-postinstall-module', { ...valid, scripts: { postinstall: ALLOWED_DRAW_POSTINSTALL_COMMAND } }, {}, /dist\/package\/postinstall\.js/u],
    ['directory-postinstall-module', { ...valid, scripts: { postinstall: ALLOWED_DRAW_POSTINSTALL_COMMAND } }, {
      setupPackage: async pkgDir => {
        await mkdir(join(pkgDir, ALLOWED_DRAW_POSTINSTALL_MODULE), { recursive: true });
      },
    }, /dist\/package\/postinstall\.js/u],
    ['empty-postinstall-module', { ...valid, scripts: { postinstall: ALLOWED_DRAW_POSTINSTALL_COMMAND } }, {
      setupPackage: async pkgDir => {
        await mkdir(join(pkgDir, 'dist/package'), { recursive: true });
        await writeFile(join(pkgDir, ALLOWED_DRAW_POSTINSTALL_MODULE), '   \n');
      },
    }, /dist\/package\/postinstall\.js/u],
    ['symlink-postinstall-module', { ...valid, scripts: { postinstall: ALLOWED_DRAW_POSTINSTALL_COMMAND } }, {
      setupPackage: async pkgDir => {
        await mkdir(join(pkgDir, 'dist/package'), { recursive: true });
        await symlink('../../package.json', join(pkgDir, ALLOWED_DRAW_POSTINSTALL_MODULE));
      },
    }, /dist\/package\/postinstall\.js/u],
    ['archive-root', valid, { extraOutside: true }, /portable package\/ paths/u],
  ];
  for (const [name, metadata, options, message] of cases) {
    const archive = await buildArchive(root, name, metadata, options);
    const out = join(root, name);
    await assert.rejects(
      exec(process.execPath, [script, '--draw-tarball', archive, '--draw-version', '0.1.0', '--out-dir', out]),
      error => error.code === 1 && message.test(error.stderr),
      name
    );
    await assert.rejects(stat(out), { code: 'ENOENT' }, name);
  }
});

test('npm pack admits a Draw archive with no postinstall hook or with the exact prebuilt postinstall module, and disables install scripts in staging', async t => {
  const root = await mkdtemp(join(tmpdir(), 'map-pack-valid-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  assert.ok(STAGING_NPM_INSTALL_ARGS.includes('--ignore-scripts'), 'Staging install must pass --ignore-scripts');

  const noHookArchive = await buildArchive(root, 'no-hook', valid);
  const noHookDraw = await validateDrawArchive(noHookArchive, '0.1.0');
  assert.equal(noHookDraw.version, '0.1.0');

  const postinstallArchive = await buildArchive(root, 'prebuilt-postinstall', {
    ...valid,
    scripts: { postinstall: ALLOWED_DRAW_POSTINSTALL_COMMAND },
  }, {
    setupPackage: async pkgDir => {
      await mkdir(join(pkgDir, 'dist/package'), { recursive: true });
      await writeFile(join(pkgDir, ALLOWED_DRAW_POSTINSTALL_MODULE), 'export {};\n');
    },
  });
  const postinstallDraw = await validateDrawArchive(postinstallArchive, '0.1.0');
  assert.equal(postinstallDraw.scripts.postinstall, ALLOWED_DRAW_POSTINSTALL_COMMAND);
});

test('npm pack requires an explicit exact Draw version before reading inputs', async () => {
  await assert.rejects(exec(process.execPath, [script, '--draw-tarball', 'absent.tgz', '--draw-version', '^0.1.0', '--out-dir', 'unused-output']),
    error => error.code === 1 && error.stderr.includes('Usage:'));
  await assert.rejects(exec(process.execPath, [script, '--draw-tarball', 'absent.tgz', '--draw-version', '~0.1.0', '--out-dir', 'unused-output']),
    error => error.code === 1 && error.stderr.includes('Usage:'));
});

test('drawDependencyRangeForVersion widens stable Draw releases to patch ranges and keeps prereleases exact', async () => {
  const { drawDependencyRangeForVersion } = await import('../src/authoring/runtimeIdentity.mjs');
  assert.equal(drawDependencyRangeForVersion('0.9.8'), '~0.9.8');
  assert.equal(drawDependencyRangeForVersion('1.2.3'), '~1.2.3');
  assert.equal(drawDependencyRangeForVersion('0.9.8-dev.20261223.g1234567'), '0.9.8-dev.20261223.g1234567');
  assert.throws(() => drawDependencyRangeForVersion('~0.9.8'));
});
