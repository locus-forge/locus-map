import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const script = fileURLToPath(new URL('../scripts/pack-npm.mjs', import.meta.url));

test('npm pack admission rejects wrong identity, private archives, lifecycle hooks and non-package roots before staging', async t => {
  const root = await mkdtemp(join(tmpdir(), 'map-pack-admission-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'package'));
  const valid = { name: '@locus-forge/locus-draw', version: '0.1.0', private: false,
    bin: { 'locus-draw': 'dist/bin/locus-draw.js' }, exports: { './skill': './skills/locus-draw/SKILL.md' } };
  for (const [name, metadata, extra, message] of [
    ['wrong-name', { ...valid, name: 'another-library' }, false, /publishable Draw/u],
    ['private', { ...valid, private: true }, false, /private must not be true/u],
    ['install-hook', { ...valid, scripts: { preinstall: 'exit 99' } }, false, /without consumer build hooks/u],
    ['archive-root', valid, true, /portable package\/ paths/u],
  ]) {
    await writeFile(join(root, 'package/package.json'), JSON.stringify(metadata));
    await writeFile(join(root, 'outside.txt'), 'not a package input');
    const archive = join(root, name + '.tgz'), out = join(root, name);
    await exec('tar', ['-czf', archive, '-C', root, 'package', ...(extra ? ['outside.txt'] : [])]);
    await assert.rejects(exec(process.execPath, [script, '--draw-tarball', archive, '--draw-version', '0.1.0', '--out-dir', out]), error => error.code === 1 && message.test(error.stderr));
    await assert.rejects(stat(out), { code: 'ENOENT' });
  }
});

test('npm pack requires an explicit exact Draw version before reading inputs', async () => {
  await assert.rejects(exec(process.execPath, [script, '--draw-tarball', 'absent.tgz', '--draw-version', '^0.1.0', '--out-dir', 'unused-output']),
    error => error.code === 1 && error.stderr.includes('Usage:'));
});
