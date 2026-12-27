import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DocumentError } from '../../src/bundle/localDocument.mjs';
import { parse as parseToml } from 'smol-toml';
import { openProjectLibrary, RESERVED_MAIN_DOC_ID } from './project-catalog.mjs';
import { bindPersonalLibrary, captureDirectory, checkLibraryDirectory, inferLibraryOriginalsRoot } from './library-directory.mjs';
import { readLibraryManifest } from './library-manifest.mjs';
import { bindTaskSources } from './project-tasks.mjs';
import { bindMapInputs } from './project-map-inputs.mjs';
import { findHostApps } from './host-apps.mjs';
import { originalMaterials } from './original-materials.mjs';

function parse(text, file, home) {
  if (path.extname(file).toLowerCase() !== '.toml') {
    throw new Error('Legacy projects.json registries are no longer supported. Migrate to ~/.locus-map/projects.toml.');
  }
  const config = parseToml(text);
  if (Object.keys(config).some(key => !['port', 'html_port', 'projects'].includes(key))) {
    throw new Error('Expected port, html_port, and projects settings.');
  }
  const { port, html_port: htmlPort } = config;
  if (port !== undefined && (!Number.isInteger(port) || port < 0 || port > 65535)) {
    throw new Error('Port must be an integer from 0 to 65535.');
  }
  if (htmlPort !== undefined && (!Number.isInteger(htmlPort) || htmlPort < 0 || htmlPort > 65535)) {
    throw new Error('html_port must be an integer from 0 to 65535.');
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
      return value.startsWith('~/') ? path.resolve(home, value.slice(2)) : path.resolve(path.dirname(file), value);
    }
    if (Object.hasOwn(entry, 'mapSources') || Object.hasOwn(entry, 'taskSources')) {
      throw new Error(`Move mapSources and taskSources for "${name}" from projects.toml to <folder>/locus-map.toml.`);
    }
    if (Object.keys(entry).some(key => !['name', 'folder', 'source_root'].includes(key))) {
      throw new Error(`Unexpected setting for "${name}".`);
    }
    const sourceRoot = Object.hasOwn(entry, 'source_root') ? directory('source_root') : undefined;
    return { name, registered: true, folder: directory('folder'), sourceRoot, sourceRootAuthorized: Boolean(sourceRoot) };
  });
  return { projects, port, htmlPort };
}

function directoryMatchDepth(candidate, root) {
  if (!root || !candidate) return -1;
  if (candidate === root) return root.length + 1_000_000;
  const relative = path.relative(root, candidate);
  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return -1;
  return root.length;
}

function matchProject(all, resolvedDir, resolvedLib) {
  let best = null;
  let bestScore = -1;
  for (const item of all) {
    const libExact = item.library.path === resolvedDir || item.library.path === resolvedLib;
    if (libExact) return item;
    const score = Math.max(
      directoryMatchDepth(resolvedDir, item.library.path),
      directoryMatchDepth(resolvedDir, item.source?.path),
    );
    if (score > bestScore) {
      bestScore = score;
      best = item;
    }
  }
  return bestScore >= 0 ? best : null;
}

async function inspectDirectoryStatus(dir) {
  if (!dir) return null;
  if (dir.identity) {
    const current = await captureDirectory(dir.path, false);
    if (!current.identity) return current.missing ? 'missing' : 'inaccessible';
    return current.identity === dir.identity ? 'available' : 'replaced';
  }
  if (dir.missing && dir.admitMissing) return 'creatable';
  return dir.missing ? 'missing' : 'inaccessible';
}

/** Read the selected config. A launch without configured tabs adds its own defaults. */
export async function readProjectRegistry(cwd, file) {
  return loadRegistry(cwd, file, false);
}

export async function readWorkspaceRegistry(cwd, file) {
  return loadRegistry(cwd, file, true);
}

async function loadRegistry(cwd, file, workspace) {
  const home = os.homedir();
  const override = process.env.LOCUS_MAP_PROJECTS_FILE;
  const defaultToml = path.join(home, '.locus-map', 'projects.toml');
  const candidate = file ? path.resolve(cwd, file)
    : override ? path.resolve(cwd, override)
      : defaultToml;
  let config = { projects: [] };
  let selectedFile;
  let text;
  try { text = await fs.readFile(candidate, 'utf8'); }
  catch (error) {
    if (error.code === 'ENOENT' && !file && !override) {
      const legacyJson = path.join(home, '.locus-map', 'projects.json');
      const hasLegacy = await fs.access(legacyJson).then(() => true, () => false);
      if (hasLegacy) {
        throw new Error(`Found legacy ${legacyJson} without ${defaultToml}. Migrate your entries to ~/.locus-map/projects.toml.`);
      }
    } else {
      throw new Error(`Cannot read ${candidate}. Use locus-map view --local for the current project.`, { cause: error });
    }
  }
  if (text !== undefined) {
    try { config = parse(text, candidate, home); }
    catch (error) {
      throw new Error(`Invalid project registry ${candidate}: ${error.message} Use locus-map view --local for the current project.`, { cause: error });
    }
    selectedFile = candidate;
  }
  if (!workspace && !config.projects.length) return null;
  const configSource = file ? 'explicit-file' : override ? 'env-override' : selectedFile ? 'home-toml' : 'defaults';
  try {
    const realHome = await fs.realpath(home).catch(() => path.resolve(home));
    const current = await fs.realpath(cwd);
    const conventional = path.join(current, '.locus-map');
    const currentLibrary = await fs.realpath(conventional).catch(() => conventional);
    const entries = [...config.projects];
    const personalMaps = path.join(realHome, '.locus-map', 'maps');
    const homePersonalMaps = path.join(home, '.locus-map', 'maps');
    if (!entries.length) {
      entries.push({ name: 'Personal', folder: personalMaps, sourceRootAuthorized: false });
      if (current !== realHome) {
        const present = await captureDirectory(conventional, false);
        if (present.identity) {
          const name = path.basename(current) || current;
          entries.push({
            name: name === 'Personal' ? 'Personal (.locus-map)' : name,
            folder: currentLibrary,
            sourceRoot: current,
            sourceRootAuthorized: false,
          });
        }
      }
    }
    const libraries = new Set(), identities = new Set();
    const projects = new Map();
    for (const entry of entries) {
      const isPersonalFolder = entry.folder === personalMaps || entry.folder === homePersonalMaps;
      const library = isPersonalFolder ? await bindPersonalLibrary(home) : await captureDirectory(entry.folder);
      if (libraries.has(library.path) || (library.identity && identities.has(library.identity))) {
        throw new Error(`Duplicate folder for "${entry.name}".`);
      }
      libraries.add(library.path);
      if (library.identity) identities.add(library.identity);
      const source = entry.sourceRoot ? await captureDirectory(entry.sourceRoot) : null;
      const originalsSource = source ?? await inferLibraryOriginalsRoot(entry.folder, library);
      const sourceRootAuthorized = Boolean(entry.sourceRootAuthorized && source?.identity);
      const id = 'library-' + randomUUID();
      const repository = source ?? library;
      let taskSources = [];
      let mapSources = [];
      let readTasks;
      let mapInputs;
      // Security invariant: taskSources and mapSources from git-tracked locus-map.toml
      // activate only when the tab has a locally authorized source_root.
      // Per-library binding errors degrade only that library's sources rather than crashing the workspace.
      if (sourceRootAuthorized && library.identity) {
        const manifestResult = await readLibraryManifest(library);
        if (manifestResult.manifest) {
          try {
            readTasks = await bindTaskSources(library, repository, manifestResult.manifest.taskSources);
            taskSources = manifestResult.manifest.taskSources;
          } catch {
            readTasks = await bindTaskSources(library, repository, []);
          }
          try {
            mapInputs = await bindMapInputs(repository, library, manifestResult.manifest.mapSources, selectedFile);
            mapSources = manifestResult.manifest.mapSources;
          } catch {
            mapInputs = await bindMapInputs(repository, library, [], selectedFile);
          }
        }
      }
      readTasks ??= await bindTaskSources(library, repository, []);
      mapInputs ??= await bindMapInputs(repository, library, [], selectedFile);
      projects.set(id, { id, name: entry.name, registered: entry.registered === true, library, source, originalsSource, sourceRootAuthorized, taskSources, inputMaps: mapSources.map(row => row.document), mapInputs, readTasks });
    }
    const all = [...projects.values()];
    const matched = matchProject(all, current, currentLibrary);
    const selected = matched ?? all[0];
    const currentHasLibrary = !matched && current !== realHome && Boolean((await captureDirectory(conventional, false)).identity);
    let closing = false;
    let apps;
    const hostApps = () => apps ??= findHostApps();
    return {
      hostApps,
      file: selectedFile,
      configSource,
      configPath: selectedFile ?? defaultToml,
      configExists: Boolean(selectedFile),
      port: config.port,
      htmlPort: config.htmlPort,
      entry: selected.id,
      // Only the same-user resume socket compares these bindings. IDs change with every process.
      resumeBindings: all.map(item => ({
        name: item.name, folder: item.library.path, sourceRoot: item.source?.path ?? null,
        authorized: item.sourceRootAuthorized,
      })),
      matchedCurrent: Boolean(matched),
      unregisteredHint: currentHasLibrary ? {
        name: path.basename(current) || current,
        folder: conventional,
        sourceRoot: current,
      } : null,
      resolveTab(tab, { exact = false } = {}) {
        if (typeof tab !== 'string' || tab.length === 0 || tab.length > 128 || /[\u0000-\u001f\u007f]/u.test(tab)) return null;
        if (exact) return all.find(item => item.name === tab)?.id ?? null;
        const normalized = tab.trim();
        if (!normalized) return null;
        const byName = all.find(item => item.name === normalized)
          ?? all.find(item => item.name.toLowerCase() === normalized.toLowerCase());
        return byName ? byName.id : null;
      },
      async resolveEntry({ cwd: requestedCwd, tab } = {}) {
        const matchedTab = this.resolveTab(tab);
        if (matchedTab) return matchedTab;
        if (typeof requestedCwd === 'string' && requestedCwd.trim() && !requestedCwd.includes('\0') && path.isAbsolute(requestedCwd)) {
          const resolved = await fs.realpath(requestedCwd).catch(() => path.resolve(requestedCwd));
          const requestedConventional = path.join(resolved, '.locus-map');
          const resolvedLib = await fs.realpath(requestedConventional).catch(() => requestedConventional);
          const found = matchProject(all, resolved, resolvedLib);
          if (found) return found.id;
        }
        return selected.id;
      },
      get list() {
        return all.map(({ id, name, library, taskSources, inputMaps }) => ({
          id, name,
          ...(inputMaps.length && { inputMaps }),
          ...(taskSources.length && { taskSources }),
          available: Boolean(library.identity || (library.missing && library.admitMissing)),
        }));
      },
      async runtimeDirectory(id, target) {
        const item = projects.get(id);
        const directory = target === 'folder' ? item?.library : target === 'source' ? item?.source : null;
        return await inspectDirectoryStatus(directory) === 'available' ? directory.path : null;
      },
      async runtimeProjects() {
        return Promise.all(all.map(async item => {
          const folderStatus = await inspectDirectoryStatus(item.library);
          const sourceStatus = item.source ? await inspectDirectoryStatus(item.source) : null;
          return {
            id: item.id,
            name: item.name,
            tab: this.resolveTab(item.name, { exact: true }) === item.id ? item.name : null,
            folder: item.library.path,
            folderStatus,
            sourceRoot: item.source?.path ?? null,
            sourceStatus,
            available: folderStatus === 'available' || folderStatus === 'creatable',
            mapSourcesCount: item.inputMaps.length,
            taskSourcesCount: item.taskSources.length,
          };
        }));
      },
      hasOriginals: all.some(item => item.originalsSource?.identity),
      hasSourceRootMatch: all.some(item => item.sourceRootAuthorized && item.source?.path === current),
      async startMapInputRecord(document, options) {
        const matches = all.filter(item => item.sourceRootAuthorized && item.source?.path === current && item.inputMaps.includes(document));
        if (matches.length !== 1) throw new Error('Run from the declared source_root directory with one matching mapSources entry.');
        return matches[0].mapInputs.startRecording(document, options, 'source');
      },
      async readMapInputs(id, document) {
        const item = projects.get(id);
        if (!item) throw new DocumentError('PROJECT_ADDRESS_NOT_FOUND', 'Unknown project for this launch.');
        let result = await item.mapInputs.inspect(document);
        if (result.status === 'unchanged-since-build' && item.opening) {
          try {
            const { project } = await item.opening;
            const observed = await project.observedVersion(document);
            if (observed?.stamp) {
              if (result.diskVersion === observed.stamp) {
                result = { ...result, admittedRevision: observed.revision };
              } else {
                const identity = stamp => stamp.split(':', 2).join(':');
                result = { status: identity(result.diskVersion) === identity(observed.stamp) ? 'published' : 'reconnect' };
              }
            }
          } catch {
            // Preserve the declared mapInputs observation if opening or reading the project fails.
          }
        }
        if (document === RESERVED_MAIN_DOC_ID) {
          let mainFreshness;
          try {
            const context = await (item.opening ?? this.get(id));
            mainFreshness = context?.project?.inspectMainFreshness
              ? await context.project.inspectMainFreshness()
              : { status: 'unconfigured' };
          } catch {
            mainFreshness = { status: 'unknown' };
          }
          if (result.status === 'unconfigured') return mainFreshness;
          if (mainFreshness.status === 'project-changed' || mainFreshness.status === 'unknown') {
            return { ...result, mainFreshness };
          }
        }
        return result;
      },
      async readTasks(id, query) {
        const item = projects.get(id);
        if (!item) throw new DocumentError('PROJECT_ADDRESS_NOT_FOUND', 'Unknown project for this launch.');
        return item.readTasks(query);
      },
      async get(id) {
        const item = projects.get(id);
        if (!item) throw new DocumentError('PROJECT_ADDRESS_NOT_FOUND', 'Unknown project for this launch.');
        const check = () => checkLibraryDirectory(item.library, null);
        await check();
        if (closing) throw new DocumentError('OWNER_CLOSED', 'The viewer is closing.');
        item.opening ??= (async () => {
          const project = await openProjectLibrary({
            id,
            binding: { root: null, library: item.library, allowOriginalsInference: Boolean(item.originalsSource) },
            name: item.name,
            sourceRoot: item.source?.path,
            sourceRootAuthorized: item.sourceRootAuthorized,
            workspaceIdentity: item.source?.identity,
            sketches: true,
          });
          try {
            const originals = item.originalsSource && await originalMaterials(item.originalsSource.path, item.originalsSource.identity, await hostApps());
            await check();
            return { project, originals, name: item.name, registered: item.registered };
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
    throw new Error(`Invalid project registry ${selectedFile ?? 'defaults'}: ${error.message} Use locus-map view --local for the current project.`, { cause: error });
  }
}
