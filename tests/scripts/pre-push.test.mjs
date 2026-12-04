import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { prePush, withoutRepositoryEnv } from '../../scripts/pre-push.mjs';

const checkout = fileURLToPath(new URL('../../', import.meta.url));
// Tests create their own repositories: inherited GIT_DIR and similar variables, and user or system
// configuration, must not reach them.
const gitEnv = (base = process.env) => ({ ...withoutRepositoryEnv(base), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' });
const gitIn = (cwd, env) => (...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

function repository(t, base = process.env) {
  const env = gitEnv(base);
  const root = mkdtempSync(join(tmpdir(), 'locus-map-pre-push-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const cwd = join(root, 'checkout');
  mkdirSync(cwd);
  const git = gitIn(cwd, env);
  git('init', '-q', '--initial-branch=dev');
  git('config', 'user.name', 'Hook test');
  git('config', 'user.email', 'hook-test@example.invalid');
  git('config', 'commit.gpgsign', 'false');
  git('config', 'tag.gpgsign', 'false');
  writeFileSync(join(cwd, '.gitignore'), 'ignored/\n');
  writeFileSync(join(cwd, 'tracked.txt'), 'original\n');
  git('add', '.');
  git('commit', '-qm', 'Initial fixture');
  const previous = git('rev-parse', 'HEAD');
  const remote = join(root, 'remote.git');
  git('init', '--bare', '-q', remote);
  git('remote', 'add', 'origin', remote);
  git('push', '-q', 'origin', 'HEAD:refs/heads/dev');
  writeFileSync(join(cwd, 'tracked.txt'), 'current\n');
  git('commit', '-qam', 'Current fixture');
  const head = git('rev-parse', 'HEAD');
  const update = (revision = head, ref = 'refs/heads/dev') => `${ref} ${revision} ${ref} ${previous}\n`;
  let calls = 0;
  const run = (updates = update(), exitCode = 0) => prePush({
    cwd, env, updates, runValidation: () => { calls++; return exitCode; },
  });
  return { root, cwd, env, git, previous, head, remote, update, run, calls: () => calls };
}

test('pre-push validates clean HEAD once, allowing ignored files', t => {
  const repo = repository(t);
  mkdirSync(join(repo.cwd, 'ignored'));
  writeFileSync(join(repo.cwd, 'ignored', 'generated.txt'), 'ignored output\n');
  assert.equal(repo.run(), 0);
  assert.equal(repo.calls(), 1);
});

test('pre-push refuses tracked changes before validation', async t => {
  for (const kind of ['unstaged', 'staged', 'deleted', 'staged-and-restored']) {
    await t.test(kind, t => {
      const repo = repository(t);
      const path = join(repo.cwd, 'tracked.txt');
      if (kind === 'deleted') unlinkSync(path);
      else writeFileSync(path, 'changed\n');
      if (kind.startsWith('staged')) repo.git('add', 'tracked.txt');
      if (kind === 'staged-and-restored') writeFileSync(path, 'current\n');
      assert.throws(() => repo.run(), /Tracked files differ from HEAD/);
      assert.equal(repo.calls(), 0);
    });
  }
});

test('pre-push refuses an untracked test before validation', t => {
  const repo = repository(t);
  writeFileSync(join(repo.cwd, 'untracked.test.mjs'), "throw new Error('untracked');\n");
  assert.throws(() => repo.run(), /Untracked non-ignored files exist/);
  assert.equal(repo.calls(), 0);
});

test('pre-push refuses revisions that do not point to HEAD, including mixed pushes and tags', async t => {
  for (const kind of ['previous', 'mixed', 'annotated-tag-on-previous']) {
    await t.test(kind, t => {
      const repo = repository(t);
      let updates = repo.update(repo.previous);
      if (kind === 'mixed') updates = repo.update() + repo.update(repo.previous, 'refs/heads/old');
      if (kind === 'annotated-tag-on-previous') {
        repo.git('tag', '-a', 'fixture', '-m', 'Annotated fixture', repo.previous);
        updates = repo.update(repo.git('rev-parse', 'refs/tags/fixture'), 'refs/tags/fixture');
      }
      assert.throws(() => repo.run(updates), /Pushed revision .* does not point to HEAD/);
      assert.equal(repo.calls(), 0);
    });
  }
});

test('pre-push validates an annotated tag on HEAD through its commit', t => {
  const repo = repository(t);
  repo.git('tag', '-a', 'fixture', '-m', 'Annotated fixture');
  assert.equal(repo.run(repo.update(repo.git('rev-parse', 'refs/tags/fixture'), 'refs/tags/fixture')), 0);
  assert.equal(repo.calls(), 1);
});

test('pre-push permits ref deletion alongside HEAD and validates once', t => {
  const repo = repository(t);
  const deletion = `(delete) ${'0'.repeat(repo.head.length)} refs/heads/old ${repo.previous}\n`;
  assert.equal(repo.run(deletion + repo.update()), 0);
  assert.equal(repo.calls(), 1);
});

test('pre-push skips validation when nothing is sent, even with local changes', t => {
  const repo = repository(t);
  writeFileSync(join(repo.cwd, 'tracked.txt'), 'uncommitted\n');
  const deletion = `(delete) ${'0'.repeat(repo.head.length)} refs/heads/old ${repo.previous}\n`;
  for (const updates of ['', deletion]) assert.equal(repo.run(updates), 0);
  assert.equal(repo.calls(), 0);
});

test('pre-push refuses malformed ref updates before validation', t => {
  const repo = repository(t);
  assert.throws(() => repo.run('refs/heads/dev missing-fields\n'), /Invalid pre-push ref update/);
  assert.equal(repo.calls(), 0);
});

test('pre-push returns validation failure to Git', t => {
  const repo = repository(t);
  assert.equal(repo.run(repo.update(), 17), 17);
  assert.equal(repo.calls(), 1);
});

test('an inherited GIT_DIR does not let the fixture act on another repository', t => {
  const decoyRoot = mkdtempSync(join(tmpdir(), 'locus-map-pre-push-decoy-'));
  t.after(() => rmSync(decoyRoot, { recursive: true, force: true }));
  const decoy = gitIn(decoyRoot, gitEnv());
  decoy('init', '-q', '--initial-branch=main');
  const before = decoy('config', '--local', '--list');
  const repo = repository(t, { ...process.env, GIT_DIR: join(decoyRoot, '.git'), GIT_WORK_TREE: decoyRoot });
  assert.equal(repo.run(), 0);
  assert.equal(decoy('config', '--local', '--list'), before);
  assert.equal(spawnSync('git', ['rev-parse', '--verify', '--quiet', 'HEAD'], { cwd: decoyRoot, env: gitEnv() }).status, 1, 'the decoy repository gained no commit');
});

test('the tracked hook runs validation through npm only for pushed commits and without repository variables', t => {
  const repo = repository(t);
  mkdirSync(join(repo.cwd, '.githooks'));
  mkdirSync(join(repo.cwd, 'scripts'));
  copyFileSync(join(checkout, '.githooks/pre-push'), join(repo.cwd, '.githooks/pre-push'));
  chmodSync(join(repo.cwd, '.githooks/pre-push'), 0o755);
  copyFileSync(join(checkout, 'scripts/pre-push.mjs'), join(repo.cwd, 'scripts/pre-push.mjs'));
  repo.git('add', '.');
  repo.git('commit', '-qm', 'Hook fixture');
  repo.git('config', 'core.hooksPath', '.githooks');
  // A stub npm records each call and the repository variable it received.
  const bin = join(repo.root, 'bin'), marker = join(repo.root, 'npm-calls.txt');
  mkdirSync(bin);
  writeFileSync(join(bin, 'npm'), '#!/bin/sh\necho "$*|${GIT_DIR:-}" >> "$LOCUS_MAP_HOOK_MARKER"\nexit "${LOCUS_MAP_HOOK_EXIT:-0}"\n');
  chmodSync(join(bin, 'npm'), 0o755);
  const push = (cwd, args, exit = '0') => spawnSync('git', ['push', '-q', ...args], { cwd, encoding: 'utf8',
    env: { ...repo.env, PATH: [bin, dirname(process.execPath), process.env.PATH].join(':'), LOCUS_MAP_HOOK_MARKER: marker, LOCUS_MAP_HOOK_EXIT: exit } });
  const calls = () => existsSync(marker) ? readFileSync(marker, 'utf8').split('\n').filter(Boolean) : [];

  assert.equal(push(repo.cwd, ['origin', 'HEAD:refs/heads/dev'], '1').status, 1, 'a failed validation refuses the push');
  assert.notEqual(repo.git('--git-dir', repo.remote, 'rev-parse', 'refs/heads/dev'), repo.git('rev-parse', 'HEAD'));
  assert.equal(push(repo.cwd, ['origin', 'HEAD:refs/heads/dev']).status, 0);
  assert.equal(repo.git('--git-dir', repo.remote, 'rev-parse', 'refs/heads/dev'), repo.git('rev-parse', 'HEAD'));
  assert.deepEqual(calls(), ['run validate|', 'run validate|']);

  assert.equal(push(repo.cwd, ['origin', 'HEAD:refs/heads/dev']).status, 0, 'an up-to-date push succeeds');
  assert.equal(push(repo.cwd, ['origin', 'HEAD:refs/heads/side']).status, 0);
  assert.equal(push(repo.cwd, ['origin', ':refs/heads/side']).status, 0, 'a deletion-only push succeeds');
  assert.equal(calls().length, 3, 'only the push that sent a new ref ran validation');

  // A linked worktree passes GIT_DIR to its hooks; the hook must not hand it to validation.
  const linked = join(repo.root, 'linked');
  repo.git('worktree', 'add', '-q', '--detach', linked, 'HEAD');
  writeFileSync(join(repo.cwd, 'tracked.txt'), 'other work in the main checkout\n');
  assert.equal(push(linked, ['origin', 'HEAD:refs/heads/linked']).status, 0);
  assert.equal(calls().at(-1), 'run validate|');
});
