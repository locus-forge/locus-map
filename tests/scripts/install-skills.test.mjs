import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod, lstat, mkdir, mkdtemp, readFile, readlink, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const installer = join(repoRoot, 'scripts/install-map.mjs');
const activeSkills = ['locus-map', 'locus-map-research'];
const v2Skills = [...activeSkills, 'locus-map-primitives'];
const v3Skills = [...v2Skills, 'locus-map-draft'];

function linksFor(hosts, skills) {
  const map = { '.local/bin/locus-map': '../share/locus-map/current/scripts/locus-map.mjs' };
  for (const host of hosts) {
    const dir = host === 'codex' ? '.agents/skills' : '.claude/skills';
    for (const skill of skills) map[`${dir}/${skill}`] = `../../.local/share/locus-map/current/skills/${skill}`;
  }
  return map;
}

async function seedRelease(home, { schemaVersion, generation, hosts, links, createLinks = true }) {
  const store = join(home, '.local/share/locus-map');
  await mkdir(join(store, generation), { recursive: true });
  await symlink(generation, join(store, 'current'));
  if (createLinks) {
    for (const [name, target] of Object.entries(links)) {
      await mkdir(dirname(join(home, name)), { recursive: true });
      await symlink(target, join(home, name));
    }
  }
  await writeFile(join(store, generation, 'installation.json'), JSON.stringify({ schemaVersion, generation, hosts, links }));
  return store;
}

// Stub git/npm on PATH so the real installer CLI runs offline and exercises real check-installed-draw.mjs.
async function createStubBin(t) {
  const bin = await realpath(await mkdtemp(join(tmpdir(), 'map-install-bin-')));
  t.after(() => rm(bin, { recursive: true, force: true }));
  const files = [
    'package.json', 'scripts/locus-map.mjs', 'scripts/check-installed-draw.mjs',
    'src/authoring/runtimeIdentity.mjs', 'src/authoring/boundedProcess.mjs',
    'skills/locus-map/SKILL.md', 'skills/locus-map-research/SKILL.md',
  ];
  await writeFile(join(bin, 'git'), [
    '#!/bin/sh',
    '[ "$1" = "rev-parse" ] && exit 0',
    'case " $* " in *" skills/locus-map/ "*) ;; *) exit 1 ;; esac',
    'case " $* " in *" skills/locus-map-research/ "*) ;; *) exit 1 ;; esac',
    'case " $* " in *locus-map-draft*|*locus-map-primitives*) exit 1 ;; esac',
    `printf '%s\\0' ${files.map(f => `'${f}'`).join(' ')}`,
  ].join('\n') + '\n');
  await writeFile(join(bin, 'npm'), [
    '#!/bin/sh',
    '[ "${TEST_FAIL_PREPARE:-}" = "1" ] && exit 1',
    `case " $* " in *" ci "*) ln -s ${JSON.stringify(join(repoRoot, 'node_modules'))} node_modules ;; esac`,
  ].join('\n') + '\n');
  await Promise.all([chmod(join(bin, 'git'), 0o755), chmod(join(bin, 'npm'), 0o755)]);
  return { PATH: `${bin}:/bin:/usr/bin` };
}

test('installer validates prior records, detects changed links, and checks empty PATH segments against cwd', async t => {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'map-install-validate-')));
  t.after(() => rm(home, { recursive: true, force: true }));
  const generation = 'release-legacy';
  const two = linksFor(['codex'], activeSkills);
  const v2 = linksFor(['codex'], v2Skills);
  const v3 = linksFor(['codex'], v3Skills);
  const store = await seedRelease(home, { schemaVersion: 1, generation, hosts: ['codex'], links: two, createLinks: false });
  const manifest = join(store, generation, 'installation.json');
  const { ['.agents/skills/locus-map-research']: research, ...incomplete } = two;
  const tamperedTarget = join(home, '.agents/skills/locus-map-draft');
  await mkdir(dirname(tamperedTarget), { recursive: true });
  await symlink('../../user-owned/draft', tamperedTarget);

  for (const [schemaVersion, links, message] of [
    [2, two, /Installation record is invalid/],
    [3, v2, /Installation record is invalid/],
    [4, v3, /Installation record is invalid/],
    [5, two, /Installation record is invalid/],
    [1, { ...incomplete, 'foreign-name': research }, /Installation record is invalid/],
    [3, { ...v3, '.agents/skills/locus-map-draft': '../../user-owned/draft' }, /Installation record is invalid/],
    [1, two, /An owned installation link has changed/],
    [2, v2, /An owned installation link has changed/],
    [3, v3, /An owned installation link has changed/],
    [4, two, /An owned installation link has changed/],
  ]) {
    await writeFile(manifest, JSON.stringify({ schemaVersion, generation, hosts: ['codex'], links }));
    await assert.rejects(exec(process.execPath, [installer, '--codex', '--home', home]),
      err => err.code === 2 && message.test(err.stderr));
    assert.equal(await readlink(join(store, 'current')), generation);
  }
  assert.equal(await readlink(tamperedTarget), '../../user-owned/draft');

  // Empty PATH segment means cwd in POSIX and must still flag a conflicting locus-map command.
  const cwd = await realpath(await mkdtemp(join(tmpdir(), 'map-install-cwd-')));
  const freshHome = await realpath(await mkdtemp(join(tmpdir(), 'map-install-path-')));
  t.after(() => Promise.all([rm(cwd, { recursive: true, force: true }), rm(freshHome, { recursive: true, force: true })]));
  const conflict = join(cwd, 'locus-map');
  await writeFile(conflict, '#!/bin/sh\nexit 0\n');
  await chmod(conflict, 0o755);
  await assert.rejects(
    exec(process.execPath, [installer, '--codex', '--home', freshHome], { cwd, env: { PATH: ':/bin:/usr/bin' } }),
    err => err.code === 2 && err.stderr.includes(`Another locus-map command is already on PATH: ${conflict}`),
  );
});

test('fresh install and managed upgrades remove only owned retired symlinks, preserve user paths, and roll back on failure', async t => {
  const env = await createStubBin(t);
  const mkHome = async prefix => {
    const dir = await realpath(await mkdtemp(join(tmpdir(), prefix)));
    t.after(() => rm(dir, { recursive: true, force: true }));
    return dir;
  };

  // Fresh install: installs 2 skills and ignores unmanaged paths with retired names.
  const fresh = await mkHome('map-install-fresh-');
  const unmanagedDraft = join(fresh, '.agents/skills/locus-map-draft');
  const unmanagedPrim = join(fresh, '.agents/skills/locus-map-primitives');
  await mkdir(unmanagedDraft, { recursive: true });
  await writeFile(join(unmanagedDraft, 'SKILL.md'), '# User draft\n');
  await symlink('../../.local/share/locus-map/current/skills/locus-map-primitives', unmanagedPrim);
  await exec(process.execPath, [installer, '--codex', '--home', fresh], { env });
  const freshStore = join(fresh, '.local/share/locus-map');
  const freshRec = JSON.parse(await readFile(join(freshStore, await readlink(join(freshStore, 'current')), 'installation.json'), 'utf8'));
  assert.equal(freshRec.schemaVersion, 4);
  assert.deepEqual(freshRec.links, linksFor(['codex'], activeSkills));
  assert.equal(await readFile(join(unmanagedDraft, 'SKILL.md'), 'utf8'), '# User draft\n');
  assert.equal(await readlink(unmanagedPrim), '../../.local/share/locus-map/current/skills/locus-map-primitives');

  // v3 multi-host upgrade: removes owned link, preserves user dir/file/custom symlink, keeps prior release.
  const v3Home = await mkHome('map-install-v3-');
  const v3Store = await seedRelease(v3Home, { schemaVersion: 3, generation: 'release-v3', hosts: ['codex', 'claude'], links: linksFor(['codex', 'claude'], v3Skills) });
  const userDir = join(v3Home, '.agents/skills/locus-map-draft');
  const customLink = join(v3Home, '.agents/skills/locus-map-primitives');
  const userFile = join(v3Home, '.claude/skills/locus-map-draft');
  await rm(userDir); await mkdir(userDir); await writeFile(join(userDir, 'SKILL.md'), '# Custom\n');
  await rm(customLink); await symlink('../my-primitives', customLink);
  await rm(userFile); await writeFile(userFile, 'notes\n');
  await exec(process.execPath, [installer, '--home', v3Home], { env });
  const v4Gen = await readlink(join(v3Store, 'current'));
  assert.notEqual(v4Gen, 'release-v3');
  assert.ok((await lstat(join(v3Store, 'release-v3'))).isDirectory());
  await assert.rejects(lstat(join(v3Home, '.claude/skills/locus-map-primitives')), { code: 'ENOENT' });
  assert.equal(await readFile(join(userDir, 'SKILL.md'), 'utf8'), '# Custom\n');
  assert.equal(await readlink(customLink), '../my-primitives');
  assert.equal(await readFile(userFile, 'utf8'), 'notes\n');
  assert.deepEqual(JSON.parse(await readFile(join(v3Store, v4Gen, 'installation.json'), 'utf8')).links, linksFor(['codex', 'claude'], activeSkills));

  // v3 codex adding claude: tolerates already-deleted retired link, rolls back on failure, removes owned link, ignores unmanaged claude dir.
  const migHome = await mkHome('map-install-mig-');
  const migLinks = linksFor(['codex'], v3Skills);
  const migStore = await seedRelease(migHome, { schemaVersion: 3, generation: 'release-v3b', hosts: ['codex'], links: migLinks });
  await rm(join(migHome, '.agents/skills/locus-map-draft'));
  const claudeUserDir = join(migHome, '.claude/skills/locus-map-primitives');
  await mkdir(claudeUserDir, { recursive: true });
  await writeFile(join(claudeUserDir, 'notes.md'), 'keep\n');

  await assert.rejects(
    exec(process.execPath, [installer, '--claude', '--home', migHome], { env: { ...env, TEST_FAIL_PREPARE: '1' } }),
    err => err.code === 2,
  );
  assert.equal(await readlink(join(migStore, 'current')), 'release-v3b');
  assert.equal(await readlink(join(migHome, '.agents/skills/locus-map-primitives')), migLinks['.agents/skills/locus-map-primitives']);
  await assert.rejects(lstat(join(migHome, '.claude/skills/locus-map')), { code: 'ENOENT' });
  await assert.rejects(lstat(join(migStore, '.install-lock')), { code: 'ENOENT' });

  await exec(process.execPath, [installer, '--claude', '--home', migHome], { env });
  await assert.rejects(lstat(join(migHome, '.agents/skills/locus-map-primitives')), { code: 'ENOENT' });
  assert.equal(await readlink(join(migHome, '.claude/skills/locus-map')), '../../.local/share/locus-map/current/skills/locus-map');
  assert.equal(await readFile(join(claudeUserDir, 'notes.md'), 'utf8'), 'keep\n');
});
