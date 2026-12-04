import { realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { DocumentError } from '../../src/bundle/localDocument.mjs';
import { isPortablePath } from '../../src/contract/safety.js';
import { captureLocalTasks } from '../../src/tasks/locus.mjs';
import { readLocalBytes } from '../../src/freshness/local.js';
import { loadChainBundle } from '../../src/bundle/chain.js';
import { BUNDLE_LIMITS, BundleError } from '../../src/bundle/safety.js';
import { projectView } from '../../src/adapter/chain.js';
import { directoryIdentity } from './library-directory.mjs';
import { bindTaskIndex } from '../../src/tasks/taskIndex.js';

export const MAP_BYTES = 8 * 1024 * 1024;
export const builtMapPath = module => module.slice(0, -4) + '.locus-map.json';

export function parseTaskSources(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 32) throw new Error('Expected at most 32 taskSources.');
  const names = new Set(), paths = new Set();
  return value.map((entry, index) => {
    const name = entry?.name?.trim?.();
    const map = entry?.map === undefined ? 'map.mjs' : entry.map;
    if (!isPortablePath(map) || !map.endsWith('.mjs') || !name || name.length > 128 || !isPortablePath(entry.path) || names.has(name) || paths.has(entry.path + '/' + map)
      || Object.keys(entry).some(key => !['name', 'path', 'map', 'includeArchived'].includes(key))
      || (entry.includeArchived !== undefined && typeof entry.includeArchived !== 'boolean')) {
      throw new Error('Each task source needs a unique name and portable relative directory.');
    }
    names.add(name);
    paths.add(entry.path + '/' + map);
    return { id: String(index), name, path: entry.path, map, includeArchived: entry.includeArchived === true };
  });
}

async function inspectDirectory(path) {
  try {
    if (await realpath(path) === path) return { identity: await directoryIdentity(path) };
  } catch (error) {
    if (error.code === 'ENOENT') return { status: 'missing' };
  }
  return { status: 'unavailable' };
}

export async function bindTaskSources(projectRoot, repository, sources) {
  const bindings = await Promise.all(sources.map(source => inspectDirectory(join(repository.path, source.path))));
  return async query => {
    if (!sources.length) return { status: 'unconfigured' };
    const source = sources.find(item => item.id === query.source);
    if (!source) throw new DocumentError('PROJECT_ADDRESS_NOT_FOUND', 'Unknown task source.');
    const bound = bindings[Number(source.id)];
    const check = async () => {
      for (const root of new Set([projectRoot, repository])) {
        if (!root.identity || (await inspectDirectory(root.path)).identity !== root.identity) return 'unavailable';
      }
      const current = await inspectDirectory(join(repository.path, source.path));
      return current.status || (current.identity !== bound.identity ? 'unavailable' : undefined);
    };
    const status = await check();
    if (status) return { status };
    let snapshot, inputProblem;
    try { snapshot = await captureLocalTasks(repository.path, source); }
    catch (error) {
      inputProblem = error.code === 'TASK_CAPTURE_LIMIT' ? { status: 'too-large', message: error.message } : { status: 'unavailable' };
    }
    const changed = await check();
    if (changed) return { status: changed };
    if (query.task != null) {
      if (inputProblem) return inputProblem;
      const task = snapshot.tasks.find(item => item.id === query.task);
      if (!task) throw new DocumentError('PROJECT_ADDRESS_NOT_FOUND', 'The task is absent from this source.');
      return { status: 'original', id: task.id, path: task.locator, title: task.title, description: task.description, body: task.body, text: task.raw };
    }
    const dir = join(repository.path, source.path);
    try {
      let moduleTime, buildTime, revision;
      try { await readLocalBytes(dir, source.map, MAP_BYTES, { singleLink: true, onStat: st => { moduleTime = st.mtimeMs; } }); }
      catch { inputProblem ??= { status: 'unavailable' }; }
      const bytes = await readLocalBytes(dir, builtMapPath(source.map), BUNDLE_LIMITS.bundleBytes, { singleLink: true, onStat: st => {
        buildTime = st.mtimeMs;
        revision = [st.dev, st.ino, st.size, st.mtimeMs, st.ctimeMs].join(':');
      } });
      if (!bytes) {
        if (inputProblem) return inputProblem;
        if (!snapshot.tasks.length) return { status: 'empty' };
        return { status: moduleTime === undefined ? 'unauthored' : 'unbuilt', workingDirectory: repository.path };
      }
      if (await check()) return { status: 'unavailable' };
      const loaded = await loadChainBundle(bytes);
      const view = projectView(loaded.model, loaded.chain, loaded.chain.rootViewId);
      const index = snapshot && bindTaskIndex(view, snapshot);
      if (await check()) return { status: 'unavailable' };
      if (inputProblem) return { ...inputProblem, revision, bundle: loaded.bundle, tasks: [] };
      if (moduleTime === undefined) return { status: 'unauthored', revision, bundle: loaded.bundle, tasks: index.tasks ?? [] };
      const outdated = moduleTime > buildTime || snapshot.modified > buildTime || index.status !== 'ready';
      return { status: outdated ? 'outdated' : 'ready', count: index.count ?? 0, tasks: index.tasks ?? [],
        revision, bundle: loaded.bundle, workingDirectory: repository.path };
    } catch (error) {
      return { status: error instanceof BundleError ? 'invalid' : 'unavailable' };
    }
  };
}
