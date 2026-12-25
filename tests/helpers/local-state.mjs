import { mkdtemp, realpath, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after } from 'node:test';

let suiteStatePromise;

export function installSuiteStateDir(prefix = 'locus-map-test-state-') {
  suiteStatePromise ??= (async () => {
    const previous = process.env.LOCUS_MAP_STATE_DIR;
    const stateDir = await realpath(await mkdtemp(path.join(os.tmpdir(), prefix)));
    process.env.LOCUS_MAP_STATE_DIR = stateDir;
    after(async () => {
      if (previous === undefined) delete process.env.LOCUS_MAP_STATE_DIR;
      else process.env.LOCUS_MAP_STATE_DIR = previous;
      await rm(stateDir, { recursive: true, force: true });
    });
    return stateDir;
  })();
  return suiteStatePromise;
}

export async function isolateStateDir(t, prefix = 'locus-map-state-') {
  const previous = process.env.LOCUS_MAP_STATE_DIR;
  const stateDir = await realpath(await mkdtemp(path.join(os.tmpdir(), prefix)));
  process.env.LOCUS_MAP_STATE_DIR = stateDir;
  t.after(async () => {
    if (previous === undefined) delete process.env.LOCUS_MAP_STATE_DIR;
    else process.env.LOCUS_MAP_STATE_DIR = previous;
    await rm(stateDir, { recursive: true, force: true });
  });
  return stateDir;
}
