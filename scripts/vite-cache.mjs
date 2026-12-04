import { mkdir, lstat, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { hostname } from 'node:os';
import { join } from 'node:path';

export const VITE_CACHE_OWNER = '.locus-map-owner.json';
const serverName = /^server-[\da-fA-F]{8}-[\da-fA-F]{4}-4[\da-fA-F]{3}-[89abAB][\da-fA-F]{3}-[\da-fA-F]{12}$/u;

/** Claim this server's cache before pruning only provably dead local owners. */
export async function prepareViteCache({
  root, name, pid = process.pid, host = hostname(),
  checkAlive = pid => process.kill(pid, 0), clock = Date.now,
  remove = directory => rm(directory, { recursive: true, force: true }),
}) {
  if (name.length !== 43 || !serverName.test(name)) throw new Error('Invalid Vite server cache name.');
  const ownDirectory = join(root, name);
  await mkdir(root, { recursive: true });
  await mkdir(ownDirectory);
  await writeFile(join(ownDirectory, VITE_CACHE_OWNER), JSON.stringify({ pid, host, createdAt: clock() }), { flag: 'wx' });

  for (const sibling of await readdir(root)) {
    if (sibling === name || sibling.length !== 43 || !serverName.test(sibling)) continue;
    const directory = join(root, sibling);
    let owner;
    try {
      if (!(await lstat(directory)).isDirectory()) continue;
      owner = JSON.parse(await readFile(join(directory, VITE_CACHE_OWNER), 'utf8'));
    } catch {
      // Another server may be starting or closing; unreadable records stay put.
      continue;
    }
    if (owner?.host !== host || !Number.isSafeInteger(owner.pid) || owner.pid <= 0) continue;
    let exited = false;
    try {
      checkAlive(owner.pid);
    } catch (error) {
      // EPERM and unknown errors do not prove that the owner has exited.
      exited = error.code === 'ESRCH';
    }
    if (!exited) continue;
    try {
      await remove(directory);
    } catch {
      // A stale cache this user cannot remove (e.g. created by root) must not block this server.
    }
  }
  // Unowned and foreign-host caches are deliberately retained, regardless of age.
  return ownDirectory;
}
