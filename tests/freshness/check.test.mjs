import { withoutRepositoryEnv } from '../../scripts/pre-push.mjs';
import { repositoryEnv } from '../helpers/repository-env.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, mkdtemp, mkdir, readFile, readdir, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkFreshness, FreshnessOptionsError } from '../../src/freshness/index.js';

const identity = 'https://example.test/team/repo';
const gitIn = (root, env) => (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', env }).trim();
const fixtureEnv = (base = process.env) => ({ ...repositoryEnv(base), GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z', GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z' });
const git = (root, ...args) => gitIn(root, fixtureEnv())(...args);
const sha = (data) => `sha256:${createHash('sha256').update(data).digest('hex')}`;
async function fixture(t, format = 'sha1', base = process.env) {
  const env = fixtureEnv(base);
  const root = await mkdtemp(join(tmpdir(), 'locus-freshness-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const git = (root, ...args) => gitIn(root, env)(...args);
  git(root, 'init', '-q', `--object-format=${format}`);
  git(root, 'config', 'user.name', 'Local Fixture');
  git(root, 'config', 'user.email', 'fixture@example.test');
  await mkdir(join(root, 'src'));
  await writeFile(join(root, 'src/cited.js'), 'export const value = 1;\n');
  await writeFile(join(root, 'unrelated.txt'), 'initial\n');
  git(root, 'add', '.');
  git(root, 'commit', '-qm', 'Base fixture');
  const revision = git(root, 'rev-parse', 'HEAD');
  const source = { type: 'repository', repository: identity, revision, path: 'src/cited.js', lineRange: { start: 1, end: 1 }, contentHash: `git-${format}:${git(root, 'rev-parse', `${revision}:src/cited.js`)}` };
  const model = { schemaVersion: 1, id: 'diagram', title: 'Local test', nodes: [{ id: 'a', label: 'A', body: '', kind: 'module', status: 'unknown', evidence: ['source'], technical: { presentation: 'explained-v4', type: 'Component', responsibility: 'Provides the cited fixture input.' } }, { id: 'b', label: 'B', body: '', kind: 'module', status: 'proposed', evidence: [], technical: { presentation: 'explained-v4', type: 'Component', responsibility: 'Consumes the cited fixture input.' } }], edges: [{ id: 'edge', from: 'a', to: 'b', label: 'Uses', kind: 'dependency', status: 'unknown', evidence: ['source'] }], layout: { family: 'semantic' }, evidence: { source: { state: 'available', source, freshness: { status: 'unknown' } } } };
  const options = { repositories: { [identity]: { root, targetRevision: revision } } };
  const commit = (message = 'Next fixture') => { git(root, 'add', '-A'); git(root, 'commit', '-qm', message); options.repositories[identity].targetRevision = git(root, 'rev-parse', 'HEAD'); };
  return { root, model, options, source, revision, commit, env };
}
const observation = async (f) => (await checkFreshness(f.model, f.options)).evidence[0];

test('new commit with unchanged cited blob is unchanged and does not rewrite model', async (t) => {
  const f = await fixture(t);
  const original = JSON.stringify(f.model);
  await writeFile(join(f.root, 'unrelated.txt'), 'next commit\n'); f.commit();
  const result = await checkFreshness(f.model, f.options);
  assert.notEqual(result.evidence[0].targetRevision, f.revision);
  assert.equal(result.evidence[0].status, 'unchanged');
  assert.equal(result.evidence[0].checkedContentHash, f.source.contentHash);
  assert.equal(JSON.stringify(f.model), original);
  assert.deepEqual(result.impactedNodeIds, []);
  assert.deepEqual(result.errors, []);
});

test('changed bytes report impacted citing nodes and edges only', async (t) => {
  const f = await fixture(t);
  await writeFile(join(f.root, 'src/cited.js'), 'export const value = 2;\n'); f.commit();
  const result = await checkFreshness(f.model, f.options);
  assert.equal(result.evidence[0].status, 'changed');
  assert.deepEqual(result.impactedNodeIds, ['a']);
  assert.deepEqual(result.impactedEdgeIds, ['edge']);
  assert.deepEqual(result.summary, { unchanged: 0, changed: 1, unavailable: 0, unknown: 0 });
  assert.notEqual(result.evidence[0].checkedContentHash, f.source.contentHash);
});

for (const operation of ['delete', 'rename']) test(`${operation} away from cited path is changed without inventing a hash`, async (t) => {
  const f = await fixture(t);
  if (operation === 'delete') await rm(join(f.root, 'src/cited.js'));
  else await rename(join(f.root, 'src/cited.js'), join(f.root, 'src/moved.js'));
  f.commit();
  const result = await observation(f);
  assert.equal(result.status, 'changed');
  assert.equal(result.targetMissing, true);
  assert.equal(Object.hasOwn(result, 'checkedContentHash'), false);
});

test('target must be explicit, present, and a full commit rather than a blob', async (t) => {
  const f = await fixture(t);
  f.options.repositories[identity].targetRevision = 'f'.repeat(40);
  assert.equal((await observation(f)).status, 'unavailable');
  f.options.repositories[identity].targetRevision = f.source.contentHash.slice(9);
  assert.equal((await observation(f)).reasonCode, 'REVISION_UNAVAILABLE');
  delete f.options.repositories[identity].targetRevision;
  await assert.rejects(checkFreshness(f.model, f.options), FreshnessOptionsError);
});

test('missing base revision or base path is unavailable', async (t) => {
  const f = await fixture(t);
  f.source.revision = 'f'.repeat(40);
  assert.equal((await observation(f)).reasonCode, 'REVISION_UNAVAILABLE');
  f.source.revision = f.revision; f.source.path = 'src/never-existed.js';
  assert.equal((await observation(f)).reasonCode, 'BASE_PATH_UNAVAILABLE');
});

test('declared hash must match actual pinned base, even if it equals target', async (t) => {
  const f = await fixture(t);
  await writeFile(join(f.root, 'src/cited.js'), 'target content\n'); f.commit();
  f.source.contentHash = `git-sha1:${git(f.root, 'rev-parse', 'HEAD:src/cited.js')}`;
  const result = await observation(f);
  assert.equal(result.status, 'unknown');
  assert.equal(result.reasonCode, 'SOURCE_IDENTITY_MISMATCH');
  assert.equal(Object.hasOwn(result, 'checkedContentHash'), false);
});

test('unrelated dirty files do not invalidate cited bytes; dirty and staged cited files are excluded', async (t) => {
  const f = await fixture(t);
  await writeFile(join(f.root, 'unrelated.txt'), 'dirty unrelated\n');
  assert.equal((await observation(f)).status, 'unchanged');
  await writeFile(join(f.root, 'src/cited.js'), 'dirty cited\n');
  let result = await observation(f);
  assert.equal(result.status, 'unknown');
  assert.equal(result.workingTree.status, 'excluded');
  git(f.root, 'add', 'src/cited.js');
  await writeFile(join(f.root, 'src/cited.js'), 'export const value = 1;\n');
  result = await observation(f);
  assert.equal(result.status, 'unknown');
  assert.equal(result.reasonCode, 'DIRTY_CITED_PATH');
});

test('worktree changes are detected even when Git assume-unchanged hides them', async (t) => {
  const f = await fixture(t);
  git(f.root, 'update-index', '--assume-unchanged', 'src/cited.js');
  await writeFile(join(f.root, 'src/cited.js'), 'hidden dirty\n');
  assert.equal((await observation(f)).status, 'unknown');
});

test('dirty executable mode is excluded but committed mode-only change preserves blob identity', async (t) => {
  if (process.platform === 'win32') { t.skip('POSIX executable mode assertion'); return; }
  const f = await fixture(t);
  await chmod(join(f.root, 'src/cited.js'), 0o755);
  assert.equal((await observation(f)).reasonCode, 'DIRTY_CITED_PATH');
  f.commit();
  assert.equal((await observation(f)).status, 'unchanged');
});

test('explicit target commit is independent of checked-out HEAD', async (t) => {
  const f = await fixture(t);
  await writeFile(join(f.root, 'src/cited.js'), 'new head bytes\n'); f.commit();
  f.options.repositories[identity].targetRevision = f.revision;
  assert.equal((await observation(f)).status, 'unchanged');
});

test('duplicate citations share observations while preserving exact reference lists', async (t) => {
  const f = await fixture(t);
  f.model.evidence.second = structuredClone(f.model.evidence.source);
  f.model.nodes[1].evidence = ['second'];
  const result = await checkFreshness(f.model, f.options);
  assert.equal(result.summary.unchanged, 2);
  assert.deepEqual(result.evidence[0].nodeIds, ['a']);
  assert.deepEqual(result.evidence[1].nodeIds, ['b']);
  assert.deepEqual(result.evidence[1].edgeIds, []);
});

test('repository identity is exact and supplied root must be actual repository root', async (t) => {
  const f = await fixture(t);
  f.source.repository = `${identity}-other`;
  let result = await observation(f);
  assert.equal(result.reasonCode, 'REPOSITORY_NOT_CONFIGURED');
  assert.equal(result.targetRevision, null);
  f.source.repository = identity; f.options.repositories[identity].root = join(f.root, 'src');
  assert.equal((await observation(f)).reasonCode, 'ROOT_IDENTITY_MISMATCH');
  f.options.repositories[identity].root = join(f.root, 'nonexistent');
  assert.equal((await observation(f)).status, 'unavailable');
});

test('document identity compares supplied local snapshot SHA256 and ignores URL reachability', async (t) => {
  const f = await fixture(t);
  f.model.evidence.source.source = { type: 'document', path: 'docs/design.md', contentHash: sha('snapshot one\n') };
  f.model.evidence.source.url = 'https://does-not-exist.invalid/design';
  await writeFile(join(f.root, 'snapshot.txt'), 'snapshot one\n');
  f.options = { documents: { 'docs/design.md': { root: f.root, path: 'snapshot.txt' } } };
  assert.equal((await observation(f)).status, 'unchanged');
  await writeFile(join(f.root, 'snapshot.txt'), 'snapshot two\n');
  assert.equal((await observation(f)).status, 'changed');
  await rm(join(f.root, 'snapshot.txt'));
  assert.equal((await observation(f)).status, 'unavailable');
  delete f.options.documents['docs/design.md'];
  assert.equal((await observation(f)).reasonCode, 'DOCUMENT_NOT_CONFIGURED');
});

test('symlink snapshots and symlink cited worktree paths are excluded', async (t) => {
  const f = await fixture(t);
  await rm(join(f.root, 'src/cited.js'));
  await symlink('../unrelated.txt', join(f.root, 'src/cited.js'));
  assert.equal((await observation(f)).status, 'unknown');
  f.model.evidence.source.source = { type: 'document', path: 'docs/design.md', contentHash: sha('initial\n') };
  f.options = { documents: { 'docs/design.md': { root: f.root, path: 'src/cited.js' } } };
  assert.equal((await observation(f)).reasonCode, 'UNSAFE_LOCAL_PATH');
  await symlink(f.root, join(f.root, 'alias'));
  f.options.documents['docs/design.md'].path = 'alias/unrelated.txt';
  assert.equal((await observation(f)).reasonCode, 'UNSAFE_LOCAL_PATH');
});

test('missing evidence is explicit unknown with impacted IDs', async (t) => {
  const f = await fixture(t);
  f.model.evidence.source = { state: 'missing', reason: 'Not found.' };
  const result = await checkFreshness(f.model);
  assert.equal(result.evidence[0].state, 'missing');
  assert.equal(result.evidence[0].status, 'unknown');
  assert.deepEqual(result.impactedNodeIds, ['a']);
});

test('unsafe options fail closed without invoking getters or accepting CLI fragments', async (t) => {
  const f = await fixture(t);
  for (const targetRevision of ['HEAD', 'main', '-h', `${f.revision}:src/cited.js`, f.revision.slice(0, 8)]) {
    await assert.rejects(checkFreshness(f.model, { repositories: { [identity]: { root: f.root, targetRevision } } }), FreshnessOptionsError);
  }
  for (const root of ['relative', '/tmp/with\nnewline']) {
    await assert.rejects(checkFreshness(f.model, { repositories: { [identity]: { root, targetRevision: f.revision } } }), FreshnessOptionsError);
  }
  for (const path of ['../escape', '/absolute', 'dir\\file', 'dir/%2e%2e/file']) {
    await assert.rejects(checkFreshness(f.model, { documents: { 'docs/a.md': { root: f.root, path } } }), FreshnessOptionsError);
  }
  await assert.rejects(checkFreshness(f.model, { repositories: { 'https://user:secret@example.test/repo': { root: f.root, targetRevision: f.revision } } }), FreshnessOptionsError);
  let calls = 0;
  await assert.rejects(checkFreshness(f.model, { get repositories() { calls += 1; return {}; } }), FreshnessOptionsError);
  assert.equal(calls, 0);
});

test('partial clones excluded before object reads, and credential remotes never enter report', async (t) => {
  const f = await fixture(t);
  git(f.root, 'config', 'remote.origin.url', 'https://name:topsecret@example.test/repo');
  assert.equal((await observation(f)).status, 'unchanged');
  git(f.root, 'config', 'remote.origin.promisor', 'true');
  const report = await checkFreshness(f.model, f.options);
  assert.equal(report.evidence[0].reasonCode, 'PARTIAL_REPOSITORY_UNSUPPORTED');
  assert.equal(JSON.stringify(report).includes('topsecret'), false);
  assert.equal(JSON.stringify(report).includes(f.root), false);
});

test('full sha256 Git revisions and blob hashes are supported', async (t) => {
  const f = await fixture(t, 'sha256');
  assert.equal(f.revision.length, 64);
  assert.equal((await observation(f)).status, 'unchanged');
});

test('CLI produces real report JSON and exit codes without changing input', async (t) => {
  const f = await fixture(t);
  const modelPath = join(f.root, 'model.json'), optionsPath = join(f.root, 'options.json');
  await writeFile(modelPath, JSON.stringify(f.model)); await writeFile(optionsPath, JSON.stringify(f.options));
  const cli = fileURLToPath(new URL('../../src/freshness/cli.mjs', import.meta.url));
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', env: repositoryEnv() });
  let child = run(modelPath, optionsPath);
  assert.equal(child.status, 0, child.stderr);
  assert.equal(JSON.parse(child.stdout).evidence[0].status, 'unchanged');
  assert.deepEqual(JSON.parse(await readFile(modelPath, 'utf8')), f.model);
  await writeFile(join(f.root, 'src/cited.js'), 'dirty\n');
  child = run(modelPath, optionsPath);
  assert.equal(child.status, 1); assert.equal(JSON.parse(child.stdout).evidence[0].status, 'unknown');
  child = run('--invalid');
  assert.equal(child.status, 2); assert.equal(JSON.parse(child.stdout).error.code, 'USAGE');
});

// Read the control repository independently of the environment under test.
async function decoySnapshot(root, env) {
  const files = {};
  async function walk(directory, prefix = '') {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (!prefix && entry.name === '.git') continue;
      const relative = prefix + entry.name;
      if (entry.isDirectory()) await walk(join(directory, entry.name), relative + '/');
      else files[relative] = await readFile(join(directory, entry.name));
    }
  }
  await walk(root);
  const read = gitIn(root, env);
  return {
    config: await readFile(join(root, '.git/config')),
    configValues: read('config', '--local', '--list'),
    refs: read('show-ref', '--head'),
    index: await readFile(join(root, '.git/index')),
    files,
  };
}

for (const pollution of ['repository', 'index', 'count', 'parameters', 'combined']) {
  test(`fixture isolates inherited Git environment: ${pollution}`, async t => {
    const controlEnv = { ...withoutRepositoryEnv(process.env), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
    const decoy = await fixture(t, 'sha1', controlEnv);
    const control = gitIn(decoy.root, controlEnv);
    await writeFile(join(decoy.root, 'unrelated.txt'), 'staged decoy marker\n');
    control('add', 'unrelated.txt');
    control('commit', '-qm', 'Decoy marker');
    await writeFile(join(decoy.root, 'unrelated.txt'), 'staged after commit\n');
    control('add', 'unrelated.txt');
    await writeFile(join(decoy.root, 'unrelated.txt'), 'unstaged decoy marker\n');
    await writeFile(join(decoy.root, 'untracked.txt'), 'untracked decoy marker\n');
    control('config', 'user.name', 'Decoy marker');
    const decoyHead = control('rev-parse', 'HEAD');
    const before = await decoySnapshot(decoy.root, controlEnv);
    const names = control('rev-parse', '--local-env-vars').split('\n');
    for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_CONFIG_COUNT', 'GIT_CONFIG_PARAMETERS']) assert.ok(names.includes(name), name);
    const polluted = { ...controlEnv };
    if (['repository', 'combined'].includes(pollution)) Object.assign(polluted, { GIT_DIR: join(decoy.root, '.git'), GIT_WORK_TREE: decoy.root });
    if (['index', 'combined'].includes(pollution)) polluted.GIT_INDEX_FILE = join(decoy.root, '.git/index');
    if (['count', 'combined'].includes(pollution)) Object.assign(polluted, { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'remote.count.url', GIT_CONFIG_VALUE_0: 'count-marker' });
    if (['parameters', 'combined'].includes(pollution)) polluted.GIT_CONFIG_PARAMETERS = "'remote.parameters.url'='parameters-marker'";
    try {
      const f = await fixture(t, 'sha1', polluted);
      const own = gitIn(f.root, controlEnv);
      assert.equal(own('rev-parse', '--show-toplevel'), await realpath(f.root));
      assert.equal(own('rev-parse', 'HEAD'), f.revision);
      assert.equal(own('log', '-1', '--format=%s'), 'Base fixture');
      assert.equal(own('show', 'HEAD:src/cited.js'), 'export const value = 1;');
      assert.notEqual(f.revision, decoyHead, 'fixture has its own commit');
      const effectiveConfig = gitIn(f.root, f.env)('config', '--list');
      assert.doesNotMatch(effectiveConfig, /count-marker|parameters-marker/);
      assert.equal((await observation(f)).status, 'unchanged');
    } finally {
      const after = await decoySnapshot(decoy.root, controlEnv);
      const changed = Object.keys(before).filter(key => { try { assert.deepEqual(after[key], before[key]); return false; } catch { return true; } });
      t.diagnostic(`decoy comparison (${pollution}): changed=${changed.join(',') || 'none'}; config, configValues, refs, index, files compared`);
      assert.deepEqual(after, before, 'decoy config, refs, index and working files must remain unchanged');
    }
  });
}
