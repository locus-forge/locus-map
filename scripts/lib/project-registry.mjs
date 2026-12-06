import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DocumentError } from '../../src/bundle/localDocument.mjs';
import { parse as parseToml } from 'smol-toml';
import { openProjectLibrary } from './project-catalog.mjs';
import { bindPersonalLibrary, captureDirectory, checkLibraryDirectory } from './library-directory.mjs';
import { bindTaskSources, parseTaskSources } from './project-tasks.mjs';
import { bindMapInputs, parseMapSources } from './project-map-inputs.mjs';
import { originalMaterials } from './original-materials.mjs';

function parse(text, file, home) {
  const legacy = path.extname(file).toLowerCase() !== '.toml';
  const config = legacy ? JSON.parse(text) : parseToml(text);
  if (legacy && (config?.version !== 1 || !Array.isArray(config.projects))) {
    throw new Error('Expected version 1 and a projects array.');
  }
  if (!legacy && Object.keys(config).some(key => !['port', 'projects'].includes(key))) {
    throw new Error('Expected port and projects settings.');
  }
  const { port } = legacy ? {} : config;
  if (port !== undefined && (!Number.isInteger(port) || port < 0 || port > 65535)) {
    throw new Error('Port must be an integer from 0 to 65535.');
  }
  const entries = config.projects ?? [];
  if (!Array.isArray(entries)) throw new Error('Expected an array of project entries.');
  const names = new Set();
  const projects = entries.map((entry, index) => {
    const name = typeof entry?.name === 'string' && entry.name.trim();
    if (!name || names.has(name)) throw new Error(`Project ${index + 1} needs a unique, nonblank name.`);
    names.add(name);
    function directory(key) {
      const value = entry[key];
      if (typeof value !== 'string' || !value.trim() || value.includes('\0')) throw new Error(`Invalid ${key} for "${name}".`);
      return !legacy && value.startsWith('~/') ? path.resolve(home, value.slice(2)) : path.resolve(path.dirname(file), value);
    }
    const sourceKey = legacy ? 'sourceRoot' : 'source_root';
    if (!legacy && Object.keys(entry).some(key => !['name', 'folder', sourceKey, 'mapSources', 'taskSources'].includes(key))) {
      throw new Error(`Unexpected setting for "${name}".`);
    }
    const mapSources = parseMapSources(entry.mapSources);
    const taskSources = parseTaskSources(entry.taskSources);
    const sourceRoot = Object.hasOwn(entry, sourceKey) ? directory(sourceKey) : undefined;
    if (!legacy && (mapSources.length || taskSources.length) && !sourceRoot) {
      throw new Error(`Set source_root for "${name}" before registering source inputs or tasks.`);
    }
    return { name, ...(legacy ? { root: directory('root') } : { folder: directory('folder') }), sourceRoot, mapSources, taskSources };
  });
  return { projects, port };
}

/** Read the selected config. A launch without configured tabs adds its own defaults. */
export async function readProjectRegistry(cwd, file) {
  return loadRegistry(cwd, file, false);
}

export async function readWorkspaceRegistry(cwd) {
  return loadRegistry(cwd, undefined, true);
}

async function loadRegistry(cwd, file, workspace) {
  const home = os.homedir();
  const override = process.env.LOCUS_MAP_PROJECTS_FILE;
  const candidates = file ? [path.resolve(cwd, file)]
    : override ? [path.resolve(cwd, override)]
      : ['projects.toml', 'projects.json'].map(name => path.join(home, '.locus-map', name));
  let config = { projects: [] };
  let selectedFile;
  for (const candidate of candidates) {
    let text;
    try { text = await fs.readFile(candidate, 'utf8'); }
    catch (error) {
      if (error.code === 'ENOENT' && !(override && !file)) continue;
      throw new Error(`Cannot read ${candidate}. Use locus-map view --local for the current project.`, { cause: error });
    }
    try { config = parse(text, candidate, home); }
    catch (error) {
      throw new Error(`Invalid project registry ${candidate}: ${error.message} Use locus-map view --local for the current project.`, { cause: error });
    }
    selectedFile = candidate;
    break;
  }
  if (!workspace && !config.projects.length) return null;
  try {
    const realHome = await fs.realpath(home).catch(() => path.resolve(home));
    const current = await fs.realpath(cwd);
    const conventional = path.join(current, '.locus-map');
    const currentLibrary = await fs.realpath(conventional).catch(() => conventional);
    const entries = config.projects;
    const personalMaps = path.join(realHome, '.locus-map', 'maps');
    const homePersonalMaps = path.join(home, '.locus-map', 'maps');
    if (!entries.length) {
      entries.push({ name: 'Personal', folder: personalMaps, mapSources: [], taskSources: [] });
      if (current !== realHome) {
        const present = await captureDirectory(conventional, false);
        if (present.identity) {
          const name = path.basename(current) || current;
          entries.push({ name: name === 'Personal' ? 'Personal (.locus-map)' : name, folder: currentLibrary, mapSources: [], taskSources: [] });
        }
      }
    }
    const libraries = new Set(), identities = new Set();
    const projects = new Map();
    for (const entry of entries) {
      const root = entry.root && await captureDirectory(entry.root);
      const isPersonalFolder = entry.folder === personalMaps || entry.folder === homePersonalMaps;
      const library = root ? await captureDirectory(path.join(root.path, '.locus-map'), false)
        : isPersonalFolder ? await bindPersonalLibrary(home) : await captureDirectory(entry.folder);
      if (libraries.has(library.path) || (library.identity && identities.has(library.identity))) throw new Error(`Duplicate ${root ? 'root' : 'folder'} for "${entry.name}".`);
      libraries.add(library.path);
      if (library.identity) identities.add(library.identity);
      const source = entry.sourceRoot ? await captureDirectory(entry.sourceRoot) : null;
      const repository = source ?? root ?? library;
      const id = 'library-' + randomUUID();
      const readTasks = await bindTaskSources(root ?? repository, repository, entry.taskSources);
      const mapInputs = await bindMapInputs(repository, library, entry.mapSources, selectedFile);
      projects.set(id, { id, name: entry.name, root, library, source, taskSources: entry.taskSources, inputMaps: entry.mapSources.map(row => row.document), mapInputs, readTasks });
    }
    const all = [...projects.values()];
    const direct = all.find(item => item.root?.path === current || item.library.path === current || item.library.path === currentLibrary);
    const selected = direct ?? all.find(item => item.source?.path === current) ?? all[0];
    let closing = false;
    return {
      file: selectedFile, port: config.port,
      entry: selected.id,
      async resolveEntry({ cwd: requestedCwd, tab } = {}) {
        if (typeof tab === 'string' && tab.trim()) {
          const normalized = tab.trim();
          const byName = all.find(item => item.name === normalized)
            ?? all.find(item => item.name.toLowerCase() === normalized.toLowerCase());
          if (byName) return byName.id;
        }
        if (typeof requestedCwd === 'string' && requestedCwd.trim() && !requestedCwd.includes('\0') && path.isAbsolute(requestedCwd)) {
          const resolved = await fs.realpath(requestedCwd).catch(() => path.resolve(requestedCwd));
          const requestedConventional = path.join(resolved, '.locus-map');
          const resolvedLib = await fs.realpath(requestedConventional).catch(() => requestedConventional);
          const directMatch = all.find(item => item.root?.path === resolved || item.library.path === resolved || item.library.path === resolvedLib);
          const matched = directMatch ?? all.find(item => item.source?.path === resolved);
          if (matched) return matched.id;
        }
        return selected.id;
      },
      get list() {
        return all.map(({ id, name, root, library, taskSources, inputMaps }) => ({ id, name, ...(root && { legacy: true }), ...(inputMaps.length && { inputMaps }), ...(taskSources.length && { taskSources }),
          available: Boolean((!root || root.identity) && (library.identity || (library.missing && (root || library.admitMissing)))) }));
      },
      hasOriginals: all.some(item => item.source?.identity),
      async startMapInputRecord(document, options) {
        const matches = all.filter(item => (item.root?.path === current || item.source?.path === current) && item.inputMaps.includes(document));
        if (matches.length !== 1) throw new Error('Run from the project root or its declared source directory with one matching mapSources entry.');
        return matches[0].mapInputs.startRecording(document, options, matches[0].root?.path === current ? 'project' : 'source');
      },
      async readMapInputs(id, document) {
        const item = projects.get(id);
        if (!item) throw new DocumentError('PROJECT_ADDRESS_NOT_FOUND', 'Unknown project for this launch.');
        const result = await item.mapInputs.inspect(document);
        if (result.status !== 'unchanged-since-build' || !item.opening) return result;
        const { project } = await item.opening;
        const observed = await project.observedVersion(document);
        if (!observed?.stamp) return result;
        if (result.diskVersion === observed.stamp) return { ...result, admittedRevision: observed.revision };
        const identity = stamp => stamp.split(':', 2).join(':');
        return { status: identity(result.diskVersion) === identity(observed.stamp) ? 'published' : 'reconnect' };
      },
      async readTasks(id, query) {
        const item = projects.get(id);
        if (!item) throw new DocumentError('PROJECT_ADDRESS_NOT_FOUND', 'Unknown project for this launch.');
        return item.readTasks(query);
      },
      async get(id) {
        const item = projects.get(id);
        if (!item) throw new DocumentError('PROJECT_ADDRESS_NOT_FOUND', 'Unknown project for this launch.');
        const check = () => checkLibraryDirectory(item.library, item.root);
        await check();
        if (closing) throw new DocumentError('OWNER_CLOSED', 'The viewer is closing.');
        item.opening ??= (async () => {
          const project = await openProjectLibrary({ id, binding: { root: item.root, library: item.library }, name: item.name, sourceRoot: item.source?.path,
            workspaceIdentity: item.source?.identity, sketches: true });
          try {
            const originals = item.source && await originalMaterials(item.source.path, item.source.identity);
            await check();
            return { project, originals };
          } catch (error) {
            await project.close();
            throw error;
          }
        })();
        const context = await item.opening;
        await check();
        return context;
      },
      async close() {
        closing = true;
        await Promise.all(all.map(async item => {
          const context = await item.opening?.catch(() => null);
          await context?.project.close();
        }));
      },
    };
  } catch (error) {
    throw new Error(`Invalid project registry ${selectedFile ?? "defaults"}: ${error.message} Use locus-map view --local for the current project.`, { cause: error });
  }
}
