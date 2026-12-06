import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readlink, realpath, rm, symlink, writeFile } from 'node:fs/promises';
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
  const v2 = {
    ...legacy,
    '.agents/skills/locus-map-primitives': '../../.local/share/locus-map/current/skills/locus-map-primitives',
  };
  const v3 = {
    ...v2,
    '.agents/skills/locus-map-draft': '../../.local/share/locus-map/current/skills/locus-map-draft',
  };
  const { ['.agents/skills/locus-map-research']: research, ...incomplete } = legacy;
  for (const [schemaVersion, links, message] of [
    [2, legacy, /Installation record is invalid/],
    [3, v2, /Installation record is invalid/],
    [4, v3, /Installation record is invalid/],
    [1, { ...incomplete, 'foreign-name': research }, /Installation record is invalid/],
    [1, legacy, /An owned installation link has changed/],
    [2, v2, /An owned installation link has changed/],
    [3, v3, /An owned installation link has changed/],
  ]) {
    await writeFile(manifest, JSON.stringify({ schemaVersion, generation, hosts: ['codex'], links }));
    await assert.rejects(exec(process.execPath, [installer, '--codex', '--home', home]),
      error => error.code === 2 && message.test(error.stderr));
    assert.equal(await readlink(join(store, 'current')), generation);
  }
});

test('installer upgrades a valid v2 multi-host record by targeting locus-map-draft for both codex and claude', async t => {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'map-skill-v2-upgrade-')));
  t.after(() => rm(home, { recursive: true, force: true }));
  const store = join(home, '.local/share/locus-map');
  const generation = 'release-v2';
  const manifest = join(store, generation, 'installation.json');
  await mkdir(join(store, generation), { recursive: true });
  await symlink(generation, join(store, 'current'));

  const v2Links = {
    '.local/bin/locus-map': '../share/locus-map/current/scripts/locus-map.mjs',
    '.agents/skills/locus-map': '../../.local/share/locus-map/current/skills/locus-map',
    '.agents/skills/locus-map-research': '../../.local/share/locus-map/current/skills/locus-map-research',
    '.agents/skills/locus-map-primitives': '../../.local/share/locus-map/current/skills/locus-map-primitives',
    '.claude/skills/locus-map': '../../.local/share/locus-map/current/skills/locus-map',
    '.claude/skills/locus-map-research': '../../.local/share/locus-map/current/skills/locus-map-research',
    '.claude/skills/locus-map-primitives': '../../.local/share/locus-map/current/skills/locus-map-primitives',
  };
  for (const [name, target] of Object.entries(v2Links)) {
    await mkdir(join(home, name, '..'), { recursive: true });
    await symlink(target, join(home, name));
  }
  await writeFile(manifest, JSON.stringify({
    schemaVersion: 2,
    generation,
    hosts: ['codex', 'claude'],
    links: v2Links,
  }));

  for (const draftLink of ['.agents/skills/locus-map-draft', '.claude/skills/locus-map-draft']) {
    const occupied = join(home, draftLink);
    await writeFile(occupied, 'occupied');
    await assert.rejects(exec(process.execPath, [installer, '--home', home]),
      error => error.code === 2 && error.stderr.includes(`Installation will not replace an existing path: ${occupied}`));
    assert.equal(await readlink(join(store, 'current')), generation);
    await rm(occupied);
  }
});
