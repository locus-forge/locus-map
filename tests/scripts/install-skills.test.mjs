import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readlink, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const installer = fileURLToPath(new URL('../../scripts/install-map.mjs', import.meta.url));

test('installer checks prior link ownership against the recorded generation format', async t => {
  const home = await mkdtemp(join(tmpdir(), 'map-skill-upgrade-'));
  t.after(() => rm(home, { recursive: true, force: true }));
  const store = join(home, '.local/share/locus-map');
  const generation = 'release-legacy';
  const manifest = join(store, generation, 'installation.json');
  await mkdir(join(store, generation), { recursive: true });
  await symlink(generation, join(store, 'current'));
  const legacy = {
    '.local/bin/locus-map': '../share/locus-map/current/scripts/locus-map.mjs',
    '.agents/skills/locus-map': '../../.local/share/locus-map/current/skills/locus-map',
    '.agents/skills/locus-map-research': '../../.local/share/locus-map/current/skills/locus-map-research',
  };
  const { ['.agents/skills/locus-map-research']: research, ...incomplete } = legacy;
  for (const [schemaVersion, links, message] of [
    [2, legacy, /Installation record is invalid/],
    [1, { ...incomplete, 'foreign-name': research }, /Installation record is invalid/],
    [1, legacy, /An owned installation link has changed/],
  ]) {
    await writeFile(manifest, JSON.stringify({ schemaVersion, generation, hosts: ['codex'], links }));
    await assert.rejects(exec(process.execPath, [installer, '--codex', '--home', home]),
      error => error.code === 2 && message.test(error.stderr));
    assert.equal(await readlink(join(store, 'current')), generation);
  }
});
