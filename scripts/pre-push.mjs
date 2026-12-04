#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Git exports these to hooks of a linked worktree; children must locate their own repositories. */
export function withoutRepositoryEnv(env = process.env) {
  const names = execFileSync('git', ['rev-parse', '--local-env-vars'], { encoding: 'utf8', env }).split('\n').filter(Boolean);
  const result = { ...env };
  for (const name of names) delete result[name];
  return result;
}

const validate = (cwd, env) => {
  const result = spawnSync('npm', ['run', 'validate'], { cwd, env: withoutRepositoryEnv(env), stdio: ['ignore', 'inherit', 'inherit'] });
  if (result.error) throw result.error;
  return result.status ?? 1;
};

/** The working tree must equal HEAD and every pushed revision must resolve to it, so validation checks the pushed commit. */
export function prePush({ cwd = process.cwd(), env = process.env, updates, runValidation = () => validate(cwd, env) }) {
  const pushed = [];
  for (const line of updates.split(/\r?\n/).filter(Boolean)) {
    const fields = line.split(/\s+/);
    if (fields.length !== 4) throw new Error('Invalid pre-push ref update; expected four fields from Git.');
    const [localRef, localRevision] = fields;
    // Deleting a remote ref sends no local revision to validate.
    if (!/^0+$/.test(localRevision)) pushed.push({ localRef, localRevision });
  }
  // An up-to-date or deletion-only push sends no commit, so there is nothing to validate.
  if (!pushed.length) return 0;
  const git = (...args) => execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const head = git('rev-parse', '--verify', 'HEAD').trim();
  const status = git('status', '--porcelain=v1', '--untracked-files=all', '--ignore-submodules=none')
    .split('\n').filter(Boolean);
  if (status.some(line => !line.startsWith('?? '))) {
    throw new Error('Tracked files differ from HEAD. Commit or restore them before pushing; validation must check the pushed commit.');
  }
  if (status.length) {
    throw new Error('Untracked non-ignored files exist. Commit, remove, or ignore them before pushing; validation must check the pushed commit.');
  }
  for (const { localRef, localRevision } of pushed) {
    let commit;
    // An annotated tag is checked through the commit it points to.
    try { commit = git('rev-parse', '--verify', '--quiet', `${localRevision}^{commit}`).trim(); } catch { commit = ''; }
    if (commit !== head) {
      throw new Error(`Pushed revision for ${localRef} does not point to HEAD. Push HEAD separately so validation checks the pushed commit.`);
    }
  }
  return runValidation();
}

// Compare real paths: a checkout reached through a symbolic link must not skip the check.
const invoked = process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
if (invoked) {
  try {
    process.exitCode = prePush({ updates: readFileSync(0, 'utf8') });
  } catch (error) {
    console.error(`pre-push: ${error.message}`);
    process.exitCode = 1;
  }
}
