import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prepareViteCache, VITE_CACHE_OWNER } from '../scripts/vite-cache.mjs';

test('cache cleanup removes only a dead local owner in a real UUID-v4 directory', async t => {
  const root = await mkdtemp(join(tmpdir(), 'locus-map-vite-cache-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const host = 'fixture-host', names = {};
  async function fixture(label, owner, name = `server-${randomUUID()}`) {
    names[label] = name;
    const directory = join(root, name);
    await mkdir(directory);
    if (owner !== undefined) await writeFile(join(directory, VITE_CACHE_OWNER), JSON.stringify(owner));
    return directory;
  }
  await fixture('dead', { pid: 101, host });
  await fixture('live', { pid: 102, host });
  await fixture('denied', { pid: 103, host });
  await fixture('unknown', { pid: 104, host });
  await fixture('foreign', { pid: 101, host: 'another-host' });
  await fixture('unowned');
  const malformed = await fixture('malformed');
  await writeFile(join(malformed, VITE_CACHE_OWNER), '{');
  await fixture('invalid-pid', { pid: 0, host });
  await fixture('wrong-name', { pid: 101, host }, 'server-not-a-uuid');
  await fixture('wrong-prefix', { pid: 101, host }, `SERVER-${randomUUID()}`);
  await fixture('wrong-version', { pid: 101, host }, 'server-00000000-0000-1000-8000-000000000000');
  await fixture('trailing-newline', { pid: 101, host }, `server-${randomUUID()}\n`);
  const target = await fixture('link-target', { pid: 101, host }, 'link-target');
  names.symlink = `server-${randomUUID()}`;
  await symlink(target, join(root, names.symlink));
  names.file = `server-${randomUUID()}`;
  await writeFile(join(root, names.file), 'not a directory');
  const name = `server-${randomUUID()}`, checked = [];
  const directory = await prepareViteCache({
    root, name, host, pid: 105, clock: () => 1234,
    checkAlive(pid) {
      checked.push(pid);
      if (pid !== 102) throw Object.assign(new Error('fixture'), { code: { 101: 'ESRCH', 103: 'EPERM', 104: 'EIO' }[pid] });
    },
  });
  assert.equal(directory, join(root, name));
  assert.deepEqual(JSON.parse(await readFile(join(directory, VITE_CACHE_OWNER))), { pid: 105, host, createdAt: 1234 });
  assert.deepEqual(checked.sort(), [101, 102, 103, 104]);
  assert.deepEqual((await readdir(root)).sort(), [name, ...Object.entries(names).filter(([label]) => label !== 'dead').map(([, value]) => value)].sort());
  assert.ok((await lstat(join(root, names.symlink))).isSymbolicLink());
});

test('a dead owner cache that cannot be removed does not block server start', async t => {
  const root = await mkdtemp(join(tmpdir(), 'locus-map-vite-cache-blocked-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const host = 'fixture-host', stale = `server-${randomUUID()}`, name = `server-${randomUUID()}`;
  await mkdir(join(root, stale));
  await writeFile(join(root, stale, VITE_CACHE_OWNER), JSON.stringify({ pid: 201, host }));
  const removed = [];
  const directory = await prepareViteCache({
    root, name, host, pid: 202,
    checkAlive() { throw Object.assign(new Error('fixture'), { code: 'ESRCH' }); },
    async remove(path) { removed.push(path); throw Object.assign(new Error('fixture'), { code: 'EACCES' }); },
  });
  assert.equal(directory, join(root, name));
  assert.deepEqual(removed, [join(root, stale)]);
  assert.deepEqual((await readdir(root)).sort(), [name, stale].sort());
});
