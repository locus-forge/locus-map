import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveConfig } from 'vite';

// A map build passes its own temporary cacheDir and removes it itself; the root config must then
// create nothing under the project's node_modules/.vite. A plain server owns one cache of its own.
const configFile = fileURLToPath(new URL('../vite.config.js', import.meta.url));
const entries = async path => {
  try { return await readdir(path); } catch (error) { if (error.code === 'ENOENT') return []; throw error; }
};

test('a caller-supplied Vite cacheDir leaves the project cache untouched; the default cache is owned per server', { timeout: 60_000 }, async t => {
  // Asset preparation refuses symbolic links in the public path, as a build's own profile does (macOS $TMPDIR is one).
  const base = await realpath(await mkdtemp(join(tmpdir(), 'locus-map-vite-config-')));
  t.after(() => rm(base, { recursive: true, force: true }));
  const root = join(base, 'project');
  await mkdir(root);
  const projectCache = join(root, 'node_modules/.vite');
  const common = { root, configFile, configLoader: 'native', logLevel: 'error', publicDir: join(base, 'public') };
  for (const [cacheDir, expected] of [[join(base, 'build-cache'), join(base, 'build-cache')], ['relative-cache', join(root, 'relative-cache')]]) {
    const config = await resolveConfig({ ...common, cacheDir }, 'serve');
    assert.equal(config.cacheDir, expected);
    assert.deepEqual(await entries(projectCache), [], `cacheDir ${cacheDir} must not create a project cache`);
  }
  const config = await resolveConfig(common, 'serve');
  const owned = await entries(projectCache);
  assert.equal(owned.length, 1, owned.join(', '));
  assert.match(owned[0], /^server-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u);
  assert.equal(config.cacheDir, join(projectCache, owned[0]));
  assert.deepEqual(await entries(join(projectCache, owned[0])), ['.locus-map-owner.json']);
});
