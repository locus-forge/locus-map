import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { parse as parseToml } from 'smol-toml';
import { plantumlUnavailableMessage } from '../../src/authoring/plantumlSyntax.js';
import { loadChainBundle } from '../../src/bundle/chain.js';
import { isIgnoredLibraryDirectory, MAX_TOPIC_DEPTH, topicFolders } from '../../src/bundle/topicFolders.js';
import { DocumentError, openLocalDocument, openStableDocumentFile, openSketchWriter } from '../../src/bundle/localDocument.mjs';
import { stamp as fileStatStamp } from '../../src/bundle/stableDocumentFile.mjs';
import { deepFreeze, isPortablePath } from '../../src/contract/safety.js';
import { isSketchPath, loadSketch, sketchNameError, sketchTopicPath, sketchView } from '../../src/bundle/sketch.js';
import { captureDirectory, directoryIdentity, checkLibraryDirectory } from './library-directory.mjs';
import { readLibraryManifest } from './library-manifest.mjs';
import { bindMapInputs, inspectMainCatalogFreshness } from './project-map-inputs.mjs';
import { bindTaskSources } from './project-tasks.mjs';
import { localFileVersion } from '../../src/freshness/local.js';
import { existingTopicOutputs, inspectUnbuiltSource, primaryNames, unconfirmedBuild } from './unbuilt-topic.mjs';
import { publishSketch } from './sketch-publication.mjs';

export { parseLibraryManifest } from './library-manifest.mjs';

export const RESERVED_MAIN_DOC_ID = 'main/main.locus-map.json';
export const RESERVED_MAIN_SKETCH_ID = 'main/main.excalidraw';
export const RESERVED_MAIN_SOURCE_PATH = 'main/main.mjs';
export const isReservedMainDocId = id => id === RESERVED_MAIN_DOC_ID || id === RESERVED_MAIN_SKETCH_ID;

const limits = { bytes: 256 * 1024, documents: 128, links: 512, libraryEntries: 10_000, maxDepth: MAX_TOPIC_DEPTH };
const linkKey = ({ map, view, trigger }) => `${map}\0${view}\0${trigger}`;

export { isIgnoredLibraryDirectory };

const missingFileMessage = 'The file or its folder is missing. Check the path, then select Refresh library.';
const diagnostic = (code, message) => ({ code, message });
const writeLimit = error => {
  if (error.code === 'DOCUMENT_LOCKED') {
    const reason = diagnostic('DOCUMENT_LOCKED', 'The document is open for writing in another viewer.');
    if (error.lock) {
      const { pid, role, createdAt, stale } = error.lock;
      reason.lock = { pid, role, createdAt, stale };
    }
    return reason;
  }
  if (['READ_ONLY', 'EACCES', 'EPERM', 'EROFS'].includes(error.code)) {
    return diagnostic('READ_ONLY', 'The document or its directory is read-only.');
  }
  return null;
};

// Messages from filesystem and bundle validation can include unassigned paths.
export function projectDiagnostic(error) {
  switch (error.code) {
    case 'BUILD_IN_PROGRESS': case 'TOPIC_NOT_BUILDABLE': case 'BUILD_UNCONFIRMED':
      return diagnostic(error.code, error.message);
    case 'TOPIC_SCRIPT_FAILED':
      return diagnostic('BUILD_FAILED', error.message);
    case 'MAP_AUTHORING_FAILED': {
      const code = error.diagnostics?.[0]?.code;
      if (code === 'PLANTUML_UNAVAILABLE') return diagnostic('BUILD_FAILED', plantumlUnavailableMessage);
      if (code === 'PLANTUML_TRANSFER_UNAVAILABLE') return diagnostic('BUILD_FAILED',
        'Set LOCUS_PUML_CLI to a trusted local Draw PUML transfer CLI before starting Map, or open a saved .locus-map.json.');
      if (code === 'UNSUPPORTED_SCENE_ASSETS') return diagnostic('BUILD_FAILED',
        'Use vector shapes in the diagram or attach the image as a material.');
      if (code?.startsWith('PLANTUML_')) return diagnostic('BUILD_FAILED',
        'Check the local PlantUML source, includes and named bindings. Run locus-map build --source on the module for details.');
      const message = code === 'SOURCE_EXECUTION_FAILED'
        ? 'The source module failed. Check its code and imports, then refresh the library.'
        : code?.startsWith('BROWSER_')
          ? 'The browser check failed. Check the installed browser and retry.'
          : 'The source did not produce a valid map. Check the diagram and its materials, then refresh the library.';
      return diagnostic('BUILD_FAILED', message);
    }
    case 'PROJECT_UNAVAILABLE': case 'PROJECT_ADDRESS_NOT_FOUND': return diagnostic(error.code, error.message);
    case 'SKETCH_CREATE_UNCONFIRMED': case 'NAME_CONFLICT': case 'DOCUMENT_MISSING': return diagnostic(error.code, error.message);
    case 'ENOENT': return diagnostic('DOCUMENT_MISSING', missingFileMessage);
    case 'DOCUMENT_CHANGED': return diagnostic(error.code, 'The file or its folder changed on disk. Select Refresh library or reopen the project.');
    case 'UNSAFE_LOCAL_PATH': case 'INVALID_PATH': case 'ELOOP': case 'ENOTDIR':
      return diagnostic('INVALID_PATH', 'The assigned path must be a regular project file with no symbolic or hard links.');
    case 'EACCES': case 'EPERM': return diagnostic('DOCUMENT_INACCESSIBLE', 'The viewer cannot access the file or its folder. Check the permissions for both.');
    case 'MODEL_ID_MISMATCH': return diagnostic(error.code, 'This file now contains a different model. Check that you opened the intended map, then reopen the project.');
    case 'DOCUMENT_SCOPE': case 'BODY_LIMIT': case 'CONTENT_TYPE':
    case 'OWNER_CLOSED': case 'INVALID_DOCUMENT': return diagnostic(error.code, error.message);
    case 'SAVE_UNCONFIRMED': case 'CLEANUP_FAILED':
      return diagnostic(error.code, 'The viewer could not complete the file operation. Read the assigned document again to check its state.');
    case 'UNSUPPORTED_FORMAT': case 'UNSUPPORTED_VERSION': case 'UNSUPPORTED_MAPPING_VERSION':
      return diagnostic(error.code, 'The assigned document version or scene mapping is unsupported.');
    case 'SEMANTIC_DRIFT':
      return diagnostic(error.code, 'The saved scene changes the meaning or required elements of the assigned document.');
    default:
      return writeLimit(error) ?? diagnostic('INVALID_PROJECT_DOCUMENT', 'The viewer could not process this file. Check its format and contents.');
  }
}

function admitLinks(links, summaries) {
  const groups = Map.groupBy(links, link => linkKey(link.from));
  const effective = [], diagnostics = [];
  for (const group of groups.values()) {
    const link = group[0];
    const { from, to } = link;
    const source = summaries.get(from.map);
    let problem;
    if (source?.internal.has(linkKey(from))) {
      problem = diagnostic('INTERNAL_LINK_WINS', 'The trigger already links to a view in its own document.');
    } else if (!source?.triggers.get(from.view)?.has(from.trigger)) {
      problem = diagnostic('PROJECT_SOURCE_UNAVAILABLE', 'The project link trigger is absent from the admitted source view.');
    } else {
      const target = summaries.get(to.map);
      if (group.length > 1) problem = diagnostic('AMBIGUOUS_PROJECT_LINK', 'Multiple project links use this trigger.');
      else if (from.map === to.map) problem = diagnostic('PROJECT_LINK_SAME_DOCUMENT', 'Project links must connect different documents.');
      else if (!target?.triggers.has(to.view)) {
        problem = diagnostic('PROJECT_TARGET_UNAVAILABLE', target?.row.diagnostic?.message ?? 'The destination view is unavailable.');
      } else if (to.node && !target.nodes?.get(to.view)?.has(to.node)) {
        problem = diagnostic('PROJECT_TARGET_UNAVAILABLE', `The destination card "${to.node}" is unavailable in this diagram.`);
      }
      const sourceNodeLabel = source.nodes.get(from.view).has(from.trigger) && source.labels.get(from.trigger);
      effective.push(problem ? { ...link, status: 'unavailable', diagnostic: problem } : {
        ...link, ...(sourceNodeLabel && { sourceNodeLabel }),
        ...(to.node && { targetNodeLabel: target.labels.get(to.node) }),
      });
    }
    if (problem) diagnostics.push({ from, ...problem });
  }
  return { links: effective, diagnostics };
}

function summarize(document, bundle) {
  const { model, chain } = bundle;
  const views = new Map(chain.views.map(view => [view.id, view]));
  const children = new Map(chain.views.map(view => [view.id, []]));
  const pending = [chain.rootViewId], discovered = new Set(pending);
  const outgoing = Map.groupBy(chain.links, link => link.fromViewId);
  // Choose the shortest parent path and break ties in declared chain link order.
  for (const source of pending) {
    for (const { toViewId } of outgoing.get(source) ?? []) {
      if (discovered.has(toViewId)) continue;
      discovered.add(toViewId);
      pending.push(toViewId);
      children.get(source).push(toViewId);
    }
  }
  const rows = [];
  const visit = (id, depth) => {
    const { title, family } = views.get(id);
    rows.push({ id, title, family, depth });
    for (const child of children.get(id)) visit(child, depth + 1);
  };
  visit(chain.rootViewId, 0);
  const rootView = views.get(chain.rootViewId);
  return {
    row: { ...document, status: 'available', title: model.title, views: rows },
    question: chain.question ?? rootView?.question ?? model.description ?? null,
    nodeSources: new Map(
      model.nodes
        .filter(node => Array.isArray(node.sources) && node.sources.length > 0)
        .map(node => [node.id, node.sources]),
    ),
    nodes: new Map(chain.views.map(view => [view.id, new Set(view.nodeIds)])),
    labels: new Map(model.nodes.map(node => [node.id, node.label])),
    triggers: new Map(chain.views.map(view => [view.id, new Set([...view.nodeIds, ...view.edgeIds])])),
    internal: new Set(chain.links.map(link => linkKey({ map: document.id, view: link.fromViewId, trigger: link.trigger }))),
  };
}

async function editorWorkspace(directory, sourceDeclared, expectedIdentity) {
  const requested = path.resolve(directory);
  const projectPath = expectedIdentity === undefined ? await fs.realpath(requested).catch(() => requested) : requested;
  const currentIdentity = await directoryIdentity(projectPath).catch(() => null);
  const identity = expectedIdentity === undefined || currentIdentity === expectedIdentity ? currentIdentity : null;
  return {
    info: { sourceDeclared, name: path.basename(projectPath) || projectPath, projectPath, projectAvailable: identity !== null },
    async openProjectPath() {
      if (!identity || await fs.realpath(projectPath).catch(() => null) !== projectPath || await directoryIdentity(projectPath).catch(() => null) !== identity) {
        throw new DocumentError('DOCUMENT_CHANGED', 'The source project directory is unavailable or changed. Reopen the viewer.');
      }
      return projectPath;
    },
  };
}

async function resolveSafeSourceFile(libraryPath, relativeSourcePath) {
  if (!isPortablePath(relativeSourcePath)) return null;
  const fullPath = path.join(libraryPath, ...relativeSourcePath.split('/'));
  try {
    const stat = await fs.lstat(fullPath);
    if (!stat.isFile() || stat.nlink !== 1) return null;
    const real = await fs.realpath(fullPath);
    if (real !== fullPath) return null;
    const rel = path.relative(libraryPath, real);
    if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) return null;
    return real;
  } catch {
    return null;
  }
}

export async function openProjectLibrary({ directory, libraryDirectory, sourceRoot, sourceRootAuthorized = Boolean(sourceRoot), workspaceIdentity, binding, name, sketches = true, scoped = false, id = `library-${randomUUID()}` }) {
  if (!binding && !libraryDirectory && !path.isAbsolute(directory)) {
    throw new DocumentError('INVALID_PROJECT', 'An absolute project directory is required.');
  }
  if (libraryDirectory && !path.isAbsolute(libraryDirectory)) {
    throw new DocumentError('INVALID_PROJECT', 'An absolute library directory is required.');
  }
  const root = binding ? binding.root : libraryDirectory ? null : await captureDirectory(directory);
  const library = binding?.library
    ?? (libraryDirectory ? await captureDirectory(libraryDirectory) : await captureDirectory(path.join(root.path, '.locus-map'), false));
  if (!binding && !library.identity && !library.missing) {
    throw new DocumentError('INVALID_PROJECT', 'The project library must be a regular directory.');
  }
  const check = create => checkLibraryDirectory(library, root, create);
  await check();
  const isScoped = Boolean(scoped || libraryDirectory);
  const authorizedSourceRoot = Boolean(sourceRoot && sourceRootAuthorized);
  const workspacePath = sourceRoot ?? root?.path ?? library.path;
  const displayBase = root?.path ?? sourceRoot ?? null;
  const sourceWorkspace = sourceRoot && await editorWorkspace(workspacePath, true, workspaceIdentity);
  const workspace = async () => sourceWorkspace || await editorWorkspace(workspacePath, false, (root ?? library).identity);

  let taskSources = [];
  let inputMaps = [];
  let readTasks = null;
  let mapInputs = null;
  const sourceBindingErrors = [];
  if (authorizedSourceRoot && library.identity) {
    const manifestResult = await readLibraryManifest(library);
    if (manifestResult.manifest && (manifestResult.manifest.taskSources.length || manifestResult.manifest.mapSources.length)) {
      const sourceDir = await captureDirectory(sourceRoot);
      if (sourceDir.identity && (workspaceIdentity === undefined || sourceDir.identity === workspaceIdentity)) {
        if (manifestResult.manifest.taskSources.length) {
          try {
            readTasks = await bindTaskSources(library, sourceDir, manifestResult.manifest.taskSources);
            taskSources = manifestResult.manifest.taskSources;
          } catch (error) {
            sourceBindingErrors.push(error.message || 'Could not bind taskSources from locus-map.toml.');
          }
        }
        if (manifestResult.manifest.mapSources.length) {
          try {
            mapInputs = await bindMapInputs(sourceDir, library, manifestResult.manifest.mapSources);
            inputMaps = manifestResult.manifest.mapSources.map(row => row.document);
          } catch (error) {
            sourceBindingErrors.push(error.message || 'Could not bind mapSources from locus-map.toml.');
          }
        }
      }
    }
  }

  const scan = async () => {
    await check();
    const result = await discoverLibrary(library, {
      sketches,
      scoped: isScoped,
      hasAuthorizedSourceRoot: authorizedSourceRoot,
      sourceBindingErrors,
    });
    for (const doc of result.documents) {
      if (!doc.unbuilt) continue;
      const { version, message, generator } = await inspectUnbuiltSource(library.path, doc.sourcePath);
      doc.buildVersion = version;
      if (generator) doc.diagnostic = diagnostic('TOPIC_GENERATOR', 'This script has no map export. Build runs it to generate files in this project.');
      else if (version) doc.diagnostic = diagnostic('TOPIC_UNBUILT', unbuiltInstructions(library.path, doc.sourcePath, doc.path, displayBase));
      else doc.diagnostic = diagnostic('TOPIC_UNSUPPORTED', message);
    }
    await check();
    return result;
  };
  const freshnessBoundaries = [];
  const seenBoundaryPaths = new Set();
  const addBoundary = async dirOrPath => {
    if (!dirOrPath) return;
    if (typeof dirOrPath === 'string') {
      const raw = path.resolve(dirOrPath);
      const captured = await captureDirectory(raw, true);
      if (captured?.path && !seenBoundaryPaths.has(captured.path)) {
        seenBoundaryPaths.add(captured.path);
        freshnessBoundaries.push(captured);
      }
      if (!seenBoundaryPaths.has(raw)) {
        seenBoundaryPaths.add(raw);
        freshnessBoundaries.push({ path: raw, identity: null });
      }
      return;
    }
    if (!dirOrPath?.path || seenBoundaryPaths.has(dirOrPath.path)) return;
    seenBoundaryPaths.add(dirOrPath.path);
    freshnessBoundaries.push(dirOrPath);
  };
  await addBoundary(root);
  if (sourceRoot) await addBoundary(sourceRoot);
  if (path.basename(library.path) === '.locus-map' && path.dirname(library.path) !== library.path) {
    await addBoundary(path.dirname(library.path));
  }
  const project = await openProject({
    projectRoot: library,
    authorizedSourceRoot,
    allowOriginalsInference: binding?.allowOriginalsInference ?? true,
    freshnessRepo: freshnessBoundaries[0] ?? null,
    freshnessExtraBoundaries: freshnessBoundaries.slice(1),
    displayBase,
    catalog: { id, documents: [], links: [] },
    library: {
      name: name ?? path.basename(root?.path ?? library.path),
      folder: path.basename(library.path),
      path: library.path,
      sketches,
      scoped: isScoped,
      ...(taskSources.length && { taskSources }),
      ...(inputMaps.length && { inputMaps }),
    },
    workspace,
    scan,
    check,
    publish: sketches ? (map, text) => publishSketch({ library, map, text, check }) : undefined,
  });
  return {
    ...project,
    taskSources,
    inputMaps,
    readTasks,
    mapInputs,
  };
}

function docRel(folderRel, filename) {
  return folderRel ? `${folderRel}/${filename}` : filename;
}

function shellArg(value) {
  return /^[a-zA-Z0-9_./:=-]+$/.test(value) ? value : "'" + value.replaceAll("'", "'\"'\"'") + "'";
}

function unbuiltInstructions(libraryPath, sourceRel, mapRel, displayBase) {
  const fullSource = path.join(libraryPath, ...sourceRel.split('/'));
  const fullMap = path.join(libraryPath, ...mapRel.split('/'));
  const fullTopicDir = path.dirname(fullMap);
  const fullArtifactsDir = path.join(fullTopicDir, 'artifacts');
  const fullBuildsDir = path.join(fullArtifactsDir, 'builds');
  const fullOutDir = path.join(fullBuildsDir, '1');
  const formatPath = target => {
    if (displayBase) {
      const rel = path.relative(displayBase, target);
      if (rel && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel)) {
        return rel.split(path.sep).join('/');
      }
    }
    return target;
  };
  const sourceArg = formatPath(fullSource);
  if (sourceRel.endsWith('.mjs')) {
    return `Topic source has not been built yet. Run: locus-map build --source ${shellArg(sourceArg)}`;
  }
  const topicDirArg = formatPath(fullTopicDir);
  const artifactsArg = formatPath(fullArtifactsDir);
  const buildsArg = formatPath(fullBuildsDir);
  const outArg = formatPath(fullOutDir);
  const mapArg = formatPath(fullMap);
  const tmpTemplateArg = `${buildsArg}/.publish.XXXXXX`;
  return `Topic source has not been built yet. Run: [ ! -L ${shellArg(topicDirArg)} ] && [ ! -L ${shellArg(artifactsArg)} ] && [ ! -L ${shellArg(buildsArg)} ] && mkdir -p ${shellArg(buildsArg)} && locus-map build --source ${shellArg(sourceArg)} --out-dir ${shellArg(outArg)} && [ ! -e ${shellArg(mapArg)} ] && [ ! -L ${shellArg(mapArg)} ] && (tmp=$(mktemp ${shellArg(tmpTemplateArg)}) && trap 'rm -f "$tmp"' EXIT && cat ${shellArg(outArg)}/*.locus-map.json > "$tmp" && ln "$tmp" ${shellArg(mapArg)})`;
}

export async function discoverLibrary(projectRoot, { sketches, scoped, hasAuthorizedSourceRoot, sourceBindingErrors = [] }) {
  const { path: libraryPath, identity } = projectRoot;
  const documents = [];
  const diagnostics = [];
  let entriesSeen = 0;

  function addDocument(doc) {
    if (documents.length === limits.documents) {
      throw new DocumentError('INVALID_PROJECT', `Expected at most ${limits.documents} library documents.`);
    }
    documents.push(doc);
  }

  async function discover(parts = []) {
    if (parts.length > limits.maxDepth) return;
    const folder = path.join(libraryPath, ...parts);
    if (await fs.realpath(folder) !== folder) return;
    const entries = await fs.readdir(folder, { withFileTypes: true });
    entriesSeen += entries.length;
    if (entriesSeen > limits.libraryEntries) throw new DocumentError('INVALID_PROJECT', 'The diagram library has too many entries to scan.');
    // Sort in filesystem-independent order, so discovery and the default entry are repeatable.
    entries.sort((a, b) => a.name < b.name ? -1 : Number(a.name > b.name));

    const folderRel = parts.join('/');
    const inspectTopicFiles = parts.length > 0 || scoped;
    if (inspectTopicFiles) {
      const folderName = parts.length > 0 ? parts[parts.length - 1] : path.basename(libraryPath);
      const regularFiles = new Set(
        entries
          .filter(item => !item.name.startsWith('.') && !item.isSymbolicLink() && item.isFile())
          .map(item => item.name),
      );
      const { mapName, mjsName, pumlName, sketchName } = primaryNames(folderName);

      const hasMap = regularFiles.has(mapName) && isPortablePath(docRel(folderRel, mapName));
      const hasMjs = regularFiles.has(mjsName) && isPortablePath(docRel(folderRel, mjsName));
      const hasPuml = regularFiles.has(pumlName) && isPortablePath(docRel(folderRel, pumlName));
      const hasSketch = sketches && regularFiles.has(sketchName) && isSketchPath(docRel(folderRel, sketchName));

      const competingSources = hasMjs && hasPuml;
      const competingSketch = hasSketch && (hasMap || hasMjs || hasPuml);

      if (competingSketch) {
        const present = [hasMap && mapName, hasSketch && sketchName, hasMjs && mjsName, hasPuml && pumlName].filter(Boolean);
        const message = `Competing primary files in "${folderRel || folderName}": ${present.join(', ')}. Keep one primary format per topic folder.`;
        diagnostics.push({ code: 'COMPETING_PRIMARY_FILES', folder: folderRel, message });
        const mapRel = docRel(folderRel, mapName);
        addDocument({
          id: mapRel, path: mapRel, title: folderName, competing: true,
          diagnostic: { code: 'COMPETING_PRIMARY_FILES', message },
        });
      } else if (hasMap) {
        const mapRel = docRel(folderRel, mapName);
        let sourcePath;
        if (competingSources) {
          diagnostics.push({
            code: 'COMPETING_PRIMARY_FILES',
            folder: folderRel,
            message: `Competing topic sources in "${folderRel || folderName}": ${mjsName} and ${pumlName}. Keep one source format per topic folder.`,
          });
        } else if (hasMjs) {
          sourcePath = docRel(folderRel, mjsName);
        } else if (hasPuml) {
          sourcePath = docRel(folderRel, pumlName);
        }
        addDocument({ id: mapRel, path: mapRel, sketch: false, ...(sourcePath && { sourcePath }) });
      } else if (hasSketch) {
        const sketchRel = docRel(folderRel, sketchName);
        addDocument({ id: sketchRel, path: sketchRel, sketch: true });
      } else if (competingSources) {
        const message = `Competing topic sources in "${folderRel || folderName}": ${mjsName} and ${pumlName}. Keep one source format per topic folder.`;
        diagnostics.push({ code: 'COMPETING_PRIMARY_FILES', folder: folderRel, message });
        const mapRel = docRel(folderRel, mapName);
        addDocument({
          id: mapRel, path: mapRel, title: folderName, competing: true,
          diagnostic: { code: 'COMPETING_PRIMARY_FILES', message },
        });
      } else if (hasMjs || hasPuml) {
        // Never execute .mjs automatically during discovery/refresh; show as an unbuilt row.
        const mapRel = docRel(folderRel, mapName);
        const sourceRel = docRel(folderRel, hasMjs ? mjsName : pumlName);
        addDocument({
          id: mapRel,
          path: mapRel,
          title: folderName,
          unbuilt: true,
          sourcePath: sourceRel,
        });
      }
    }

    for (const item of entries) {
      if (item.name.startsWith('.') || item.isSymbolicLink()) continue;
      if (!item.isDirectory() || isIgnoredLibraryDirectory(item.name)) continue;
      const child = [...parts, item.name];
      const relativePath = child.join('/');
      if (!isPortablePath(relativePath)) continue;
      await discover(child);
    }
  }

  if (identity !== null) await discover();

  const sections = [];
  let manifestState = 'absent';
  let manifestBytes = null;
  if (identity !== null) {
    const manifestResult = await readLibraryManifest(projectRoot);
    if (manifestResult.exists && manifestResult.error) {
      manifestState = 'unavailable';
      diagnostics.push({
        code: 'FOLDER_CATALOG_UNAVAILABLE',
        message: manifestResult.error.message || 'Could not use locus-map.toml.',
        folder: '',
      });
    } else if (manifestResult.manifest) {
      manifestState = 'valid';
      manifestBytes = manifestResult.bytes;
      const manifest = manifestResult.manifest;
      if ((manifest.taskSources.length || manifest.mapSources.length) && !hasAuthorizedSourceRoot) {
        diagnostics.push({
          code: 'SOURCE_ROOT_REQUIRED',
          folder: '',
          message: 'taskSources and mapSources in locus-map.toml require a locally authorized source_root (set source_root in projects.toml or pass --source-root).',
        });
      }
      for (const message of sourceBindingErrors) {
        diagnostics.push({
          code: 'FOLDER_CATALOG_UNAVAILABLE',
          folder: '',
          message,
        });
      }
      const docIds = new Set(documents.map(doc => doc.id));
      const rootHasSectionData = Boolean(
        manifest.title || manifest.entry || manifest.order
        || manifest.models.size || manifest.links.length,
      );
      if (rootHasSectionData) {
        sections.push({
          folder: '',
          ...(manifest.title && { title: manifest.title }),
          ...(manifest.entry && { entry: manifest.entry }),
          ...(manifest.order && { order: manifest.order }),
          identities: [...manifest.models.entries()],
          links: manifest.links,
        });
      }
      for (const [folder, topicSection] of manifest.topics.entries()) {
        const prefix = `${folder}/`;
        const qualifyPath = rel => (
          rel.startsWith(prefix) && !docIds.has(`${prefix}${rel}`) ? rel : `${prefix}${rel}`
        );
        const qualify = address => ({ ...address, map: qualifyPath(address.map) });
        sections.push({
          folder,
          ...(topicSection.title && { title: topicSection.title }),
          ...(topicSection.parent && { parent: topicSection.parent }),
          ...(topicSection.entry && { entry: qualify(topicSection.entry) }),
          ...(topicSection.order && { order: topicSection.order }),
          identities: [...topicSection.models.entries()].map(([rel, modelId]) => [qualifyPath(rel), modelId]),
          links: [],
        });
      }
    }
  }

  return { documents, sections, diagnostics, manifestState, manifestBytes };
}

const isDraftRelativePath = rel => /(?:^|\/)drafts\//i.test(rel ?? '');
const isMainFolderPath = rel => rel === 'main' || rel.startsWith('main/');

function docStemName(relativePath) {
  const base = relativePath.split('/').at(-1) ?? relativePath;
  if (base.endsWith('.locus-map.json')) return base.slice(0, -'.locus-map.json'.length);
  if (base.toLowerCase().endsWith('.excalidraw')) return base.slice(0, -'.excalidraw'.length);
  return base;
}

function sortSnapshotEntries(entries, order) {
  const rank = new Map((order ?? []).map((name, index) => [name, index]));
  const explicitRank = entry => {
    if (rank.has(entry.sortKey)) return rank.get(entry.sortKey);
    if (rank.has(entry.originSegment)) return rank.get(entry.originSegment);
    return Infinity;
  };
  return [...entries].sort((a, b) => {
    const aRank = explicitRank(a);
    const bRank = explicitRank(b);
    if (aRank !== bRank) return aRank - bRank;
    if (a.originSegment !== b.originSegment) return a.originSegment < b.originSegment ? -1 : 1;
    if (a.subIndex !== b.subIndex) return a.subIndex - b.subIndex;
    if (a.sortKey !== b.sortKey) return a.sortKey < b.sortKey ? -1 : 1;
    return a.topic.slug < b.topic.slug ? -1 : Number(a.topic.slug > b.topic.slug);
  });
}

function portableTopicMapPath(docId, libraryFolder) {
  return libraryFolder === '.locus-map' ? `.locus-map/${docId}` : docId;
}

/**
 * Derive the deterministic, portable `project.topics` tree from `discoverLibrary` results
 * and admitted summaries — excluding `main/`, `drafts/`, and ignored directories, sorted by
 * `locus-map.toml#order`, and flattening cardless grouping folders to match `Contents`.
 */
export function buildProjectTopicsTree({ documents, sections = [], summaries, globalUnavailable = new Set(), libraryFolder = '.locus-map' }) {
  const sectionsByFolder = new Map(sections.map(section => [section.folder ?? '', section]));
  const included = (documents ?? []).filter(doc => {
    const rel = doc.relativePath ?? doc.path ?? doc.id;
    return rel && !isMainFolderPath(rel) && !isDraftRelativePath(rel);
  });
  const rootNode = topicFolders(included, sections, doc => !globalUnavailable.has(doc.id)
    && (doc.unbuilt || summaries.get(doc.id)?.row.status === 'available'), { groupByParent: true });

  function topicFromDoc(doc, folderPath, section) {
    const docId = doc.id;
    const summary = summaries.get(docId);
    const row = summary?.row;
    const pinBlocked = globalUnavailable.has(docId);
    const kind = (row?.kind === 'sketch' || doc.sketch) ? 'sketch' : 'map';
    const rawStatus = row?.status ?? (doc.unbuilt ? 'unbuilt' : doc.competing ? 'unavailable' : 'unavailable');
    const status = pinBlocked ? 'unavailable' : rawStatus;
    const rootViewId = status === 'available'
      ? (row?.views?.[0]?.id ?? (kind === 'sketch' ? sketchView : null))
      : null;
    const title = section?.title?.trim()
      || row?.title?.trim()
      || doc.title?.trim()
      || docStemName(docId);
    const question = status === 'available' ? (summary?.question ?? null) : null;
    return {
      slug: folderPath || docStemName(docId),
      title,
      question,
      mapPath: portableTopicMapPath(docId, libraryFolder),
      rootViewId,
      kind,
      status,
      children: [],
    };
  }

  function buildFolder(node) {
    const section = sectionsByFolder.get(node.fullPath);
    const isRoot = !node.fullPath;
    const primaryDoc = isRoot
      ? null
      : (node.docs.find(doc => docStemName(doc.relativePath ?? doc.path ?? doc.id) === node.name) ?? node.docs[0] ?? null);

    const childEntries = [];
    for (const subNode of node.subfolders) {
      const subName = subNode.name;
      const subEntries = buildFolder(subNode);
      subEntries.forEach((entry, idx) => {
        const liftedSortKey = entry.wasFlattened ? `${subName}/${entry.sortKey}` : subName;
        childEntries.push({
          topic: entry.topic,
          sortKey: liftedSortKey,
          originSegment: subName,
          subIndex: idx,
        });
      });
    }
    const sorted = sortSnapshotEntries(childEntries, section?.order);
    if (isRoot) return sorted.map(entry => entry.topic);
    if (primaryDoc) {
      const topic = topicFromDoc(primaryDoc, node.fullPath, section);
      if (sorted.length) topic.children = sorted.map(entry => entry.topic);
      return [{
        topic,
        sortKey: node.name,
        originSegment: node.name,
        subIndex: 0,
        wasFlattened: false,
      }];
    }
    return sorted.map(entry => ({ ...entry, wasFlattened: true }));
  }

  return buildFolder(rootNode);
}

function normalizeDiagramSourceRef(source, libraryFolder, summaries) {
  if (typeof source !== 'string' || !isPortablePath(source)) return null;
  const isDiagram = value => isPortablePath(value) && (value.endsWith('.locus-map.json') || isSketchPath(value));
  if (summaries.has(source) && isDiagram(source)) return source;
  if (source.startsWith('.locus-map/')) {
    const stripped = source.slice('.locus-map/'.length);
    return isDiagram(stripped) ? stripped : null;
  }
  if (libraryFolder && libraryFolder !== '.locus-map' && source.startsWith(`${libraryFolder}/`)) {
    const stripped = source.slice(libraryFolder.length + 1);
    if (isDiagram(stripped)) return stripped;
  }
  return isDiagram(source) ? source : null;
}

function inferMainSourceLinks({ summaries, manualLinkKeys, globalUnavailable, conflictingPins, libraryFolder }) {
  if (globalUnavailable.has(RESERVED_MAIN_DOC_ID) || conflictingPins.has(RESERVED_MAIN_DOC_ID)) return [];
  const mainSummary = summaries.get(RESERVED_MAIN_DOC_ID);
  if (!mainSummary || mainSummary.row.status !== 'available' || !mainSummary.nodeSources?.size) return [];
  const inferred = [];
  for (const view of mainSummary.row.views ?? []) {
    const viewNodes = mainSummary.nodes?.get(view.id);
    if (!viewNodes) continue;
    for (const nodeId of viewNodes) {
      const from = { map: RESERVED_MAIN_DOC_ID, view: view.id, trigger: nodeId };
      const key = linkKey(from);
      if (mainSummary.internal.has(key) || manualLinkKeys.has(key)) continue;
      const sources = mainSummary.nodeSources.get(nodeId);
      if (!sources?.length) continue;
      const candidates = new Set();
      for (const source of sources) {
        const ref = normalizeDiagramSourceRef(source, libraryFolder, summaries);
        if (ref) candidates.add(ref);
      }
      if (candidates.size !== 1) continue;
      const [targetId] = candidates;
      if (targetId === RESERVED_MAIN_DOC_ID) continue;
      if (globalUnavailable.has(targetId) || conflictingPins.has(targetId)) continue;
      const target = summaries.get(targetId);
      if (!target || target.row.status !== 'available' || !target.row.views?.length) continue;
      inferred.push({
        from,
        to: { map: targetId, view: target.row.views[0].id },
        inferred: true,
      });
    }
  }
  return inferred;
}

function isInsideDir(candidate, root) {
  const rel = path.relative(root, candidate);
  return Boolean(rel) && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

async function readRegisteredProjectEntries(projectsFile) {
  const home = os.homedir();
  const override = projectsFile ?? process.env.LOCUS_MAP_PROJECTS_FILE;
  const candidate = override ? path.resolve(override) : path.join(home, '.locus-map', 'projects.toml');
  let text;
  try {
    text = await fs.readFile(candidate, 'utf8');
  } catch {
    return [];
  }
  let config;
  try {
    config = parseToml(text);
  } catch {
    return [];
  }
  if (!Array.isArray(config?.projects)) return [];
  const baseDir = path.dirname(candidate);
  const resolveDir = raw => {
    if (typeof raw !== 'string' || !raw.trim() || raw.includes('\0')) return null;
    return raw.startsWith('~/') ? path.resolve(home, raw.slice(2)) : path.resolve(baseDir, raw);
  };
  const entries = [];
  for (const item of config.projects) {
    const rawFolder = resolveDir(item?.folder);
    if (!rawFolder) continue;
    const folder = await fs.realpath(rawFolder).catch(() => rawFolder);
    const rawSourceRoot = Object.hasOwn(item, 'source_root') ? resolveDir(item.source_root) : null;
    const sourceRoot = rawSourceRoot ? await fs.realpath(rawSourceRoot).catch(() => rawSourceRoot) : null;
    const name = typeof item?.name === 'string' && item.name.trim() ? item.name.trim() : path.basename(folder);
    entries.push({ name, folder, sourceRoot });
  }
  return entries;
}

/**
 * Infer the enclosing Locus Map library root for a `.mjs` topic source file.
 * Handles Personal (`~/.locus-map/maps/`), registered `[[projects]]` folders from
 * `projects.toml` / `LOCUS_MAP_PROJECTS_FILE`, standard repo `.locus-map/`, and
 * explicit `locus-map.toml` libraries. Never guesses unanchored parent directories.
 */
export async function inferLibraryContext(sourceFilePath, { projectsFile } = {}) {
  const resolved = await fs.realpath(path.resolve(sourceFilePath)).catch(() => path.resolve(sourceFilePath));
  const toPosixRel = (base, target) => path.relative(base, target).split(path.sep).join('/');
  const pathDepth = dir => path.resolve(dir).split(path.sep).filter(Boolean).length;

  const realHome = await fs.realpath(os.homedir()).catch(() => path.resolve(os.homedir()));
  const personalMaps = path.join(realHome, '.locus-map', 'maps');
  const realPersonalMaps = await fs.realpath(personalMaps).catch(() => personalMaps);

  // Compare Personal and explicitly registered [[projects]] folders by path depth:
  // deepest enclosing folder wins, with explicit registration winning on a tie.
  const candidates = [];
  if (isInsideDir(resolved, realPersonalMaps)) {
    candidates.push({
      folder: realPersonalMaps,
      name: 'Personal',
      sourceRoot: null,
      explicit: false,
    });
  }
  const registered = await readRegisteredProjectEntries(projectsFile);
  for (const entry of registered) {
    if (!isInsideDir(resolved, entry.folder)) continue;
    candidates.push({
      folder: entry.folder,
      name: entry.name,
      sourceRoot: entry.sourceRoot,
      explicit: true,
    });
  }
  let best = null;
  for (const candidate of candidates) {
    if (!best) {
      best = candidate;
      continue;
    }
    const candDepth = pathDepth(candidate.folder);
    const bestDepth = pathDepth(best.folder);
    if (candDepth > bestDepth || (candDepth === bestDepth && candidate.explicit && !best.explicit)) {
      best = candidate;
    }
  }
  if (best) {
    const rel = toPosixRel(best.folder, resolved);
    if (!best.explicit) {
      return {
        libraryRoot: best.folder,
        repositoryRoot: null,
        folder: 'maps',
        name: 'Personal',
        isReservedMain: rel === RESERVED_MAIN_SOURCE_PATH,
      };
    }
    const folderName = path.basename(best.folder) || best.folder;
    const inferredRepo = best.sourceRoot
      ?? (folderName === '.locus-map' && path.dirname(best.folder) !== best.folder
        ? path.dirname(best.folder)
        : null);
    return {
      libraryRoot: best.folder,
      repositoryRoot: inferredRepo,
      folder: folderName,
      name: best.name,
      isReservedMain: rel === RESERVED_MAIN_SOURCE_PATH,
    };
  }

  // Walk upward to find an enclosing `.locus-map` directory.
  let cursor = path.dirname(resolved);
  for (let depth = 0; depth <= limits.maxDepth + 1; depth++) {
    const parent = path.dirname(cursor);
    if (path.basename(cursor) === '.locus-map' && parent !== cursor) {
      const rel = toPosixRel(cursor, resolved);
      return {
        libraryRoot: cursor,
        repositoryRoot: parent,
        folder: '.locus-map',
        name: path.basename(parent) || '.locus-map',
        isReservedMain: rel === RESERVED_MAIN_SOURCE_PATH,
      };
    }
    if (parent === cursor) break;
    cursor = parent;
  }

  // Otherwise check ancestors (above the topic folder) for a regular locus-map.toml manifest.
  cursor = path.dirname(path.dirname(resolved));
  for (let depth = 0; depth < limits.maxDepth; depth++) {
    const manifestStat = await fs.lstat(path.join(cursor, 'locus-map.toml')).catch(() => null);
    if (manifestStat?.isFile() && !manifestStat.isSymbolicLink()) {
      const rel = toPosixRel(cursor, resolved);
      const folderName = path.basename(cursor) || cursor;
      return {
        libraryRoot: cursor,
        repositoryRoot: null,
        folder: folderName,
        name: folderName,
        isReservedMain: rel === RESERVED_MAIN_SOURCE_PATH,
      };
    }
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    cursor = parent;
  }

  return null;
}

/**
 * Scan a library with `discoverLibrary` and return a deterministic, deeply frozen,
 * portable `project` snapshot for `.mjs` build injection (`await author({ ...sourcePrimitives, project })`).
 * An optional `cache` Map caches per-file parsed summaries keyed by file stat stamp.
 */
export async function buildProjectCatalogSnapshot(libraryPath, { name, folder, cache, onRead } = {}) {
  const library = await captureDirectory(libraryPath, false);
  const libraryFolder = folder ?? path.basename(library.path);
  const fallbackName = name ?? (libraryFolder === '.locus-map'
    ? (path.basename(path.dirname(library.path)) || '.locus-map')
    : libraryFolder);
  if (!library.identity) {
    cache?.clear();
    return deepFreeze({ name: fallbackName, title: null, folder: libraryFolder, topics: [] });
  }
  const { documents, sections } = await discoverLibrary(library, {
    sketches: true,
    scoped: false,
    hasAuthorizedSourceRoot: false,
  });
  const summaries = new Map();
  const activeIds = new Set();
  for (const doc of documents) {
    const rel = doc.path ?? doc.id;
    if (isMainFolderPath(rel) || isDraftRelativePath(rel)) continue;
    activeIds.add(doc.id);
    if (doc.unbuilt) {
      cache?.delete(doc.id);
      summaries.set(doc.id, {
        row: { id: doc.id, relativePath: rel, title: doc.title, status: 'unbuilt', views: [] },
      });
      continue;
    }
    if (doc.competing) {
      cache?.delete(doc.id);
      summaries.set(doc.id, {
        row: { id: doc.id, relativePath: rel, title: doc.title, status: 'unavailable', views: [] },
      });
      continue;
    }
    const sketch = Boolean(doc.sketch);
    const stem = path.posix.basename(doc.id, sketch ? '.excalidraw' : '.locus-map.json');
    const filePath = path.join(library.path, rel);
    let currentStamp = null;
    if (cache) {
      const stat = await fs.lstat(filePath).catch(() => null);
      if (stat?.isFile() && !stat.isSymbolicLink() && stat.nlink === 1) {
        const real = await fs.realpath(filePath).catch(() => null);
        if (real === filePath) currentStamp = fileStatStamp(stat);
      }
      const cached = currentStamp !== null ? cache.get(doc.id) : null;
      if (cached && cached.stamp === currentStamp && cached.sketch === sketch) {
        summaries.set(doc.id, cached.summary);
        continue;
      }
    }
    try {
      const file = await openStableDocumentFile({ filePath, projectRoot: library });
      const { text, stamp: readStamp } = await file.read();
      onRead?.(doc.id);
      let summary;
      if (sketch) {
        loadSketch(text);
        summary = {
          row: { id: doc.id, relativePath: rel, kind: 'sketch', title: stem, status: 'available', views: [{ id: sketchView, title: stem, family: sketchView, depth: 0 }] },
          question: null,
        };
      } else {
        const loaded = await loadChainBundle(text);
        summary = summarize({ id: doc.id, relativePath: rel, modelId: loaded.model.id }, loaded.bundle);
      }
      summaries.set(doc.id, summary);
      cache?.set(doc.id, { stamp: readStamp ?? currentStamp, sketch, summary });
    } catch {
      const summary = {
        row: { id: doc.id, relativePath: rel, ...(sketch && { kind: 'sketch' }), title: stem, status: 'unavailable', views: [] },
        question: null,
      };
      summaries.set(doc.id, summary);
      if (currentStamp !== null) cache?.set(doc.id, { stamp: currentStamp, sketch, summary });
      else cache?.delete(doc.id);
    }
  }
  if (cache) {
    for (const key of cache.keys()) {
      if (!activeIds.has(key)) cache.delete(key);
    }
  }
  const allPinnedIdentities = new Map();
  for (const section of sections ?? []) {
    for (const [map, modelId] of section.identities ?? []) {
      let pins = allPinnedIdentities.get(map);
      if (!pins) {
        pins = new Set();
        allPinnedIdentities.set(map, pins);
      }
      pins.add(modelId);
    }
  }
  const globalUnavailable = new Set();
  for (const [map, pins] of allPinnedIdentities.entries()) {
    if (pins.size > 1) {
      globalUnavailable.add(map);
      continue;
    }
    const [modelId] = pins;
    const row = summaries.get(map)?.row;
    if (!row || row.status !== 'available' || row.modelId !== modelId) {
      globalUnavailable.add(map);
    }
  }
  const rootSection = sections.find(section => section.folder === '');
  const topics = buildProjectTopicsTree({
    documents,
    sections,
    summaries,
    globalUnavailable,
    libraryFolder,
  });
  return deepFreeze({
    name: rootSection?.title ?? fallbackName,
    title: rootSection?.title ?? null,
    folder: libraryFolder,
    topics,
  });
}

async function openProject({ projectRoot, allowOriginalsInference, authorizedSourceRoot, freshnessRepo = null, freshnessExtraBoundaries = [], displayBase = null, catalog: { id: project, entry, documents, links }, manifestIdentity,
  library, workspace, folder, scan, check, publish }) {
  let members = new Map();
  const heldWriters = new Map();
  let unbuiltSources = new Map();
  const building = new Set();
  let initialMainTopics = null;
  const freshnessCache = new Map();
  let pendingFreshness = null;
  const identities = new Set(manifestIdentity ? [manifestIdentity] : []);
  let closing = false;
  let queue = Promise.resolve();

  // Discovery and publication commit membership on the same queue as open/save.
  // A disappearing address loses its assignment and any writer before it can be reused.
  function serial(operation) {
    if (closing) return Promise.reject(new DocumentError('OWNER_CLOSED', 'The project viewer is closing.'));
    const next = queue.then(operation);
    queue = next.catch(() => {});
    return next;
  }
  async function closeWriter(member) {
    // close() disables reads even when unlink fails. Only retry the original owner's release.
    const writer = member.writer ?? member.pendingRelease;
    if (!writer) return;
    member.writer = undefined;
    member.pendingRelease = writer;
    await writer.close();
    member.pendingRelease = undefined;
  }
  async function register({ id, modelId, path: relativePath, sketch, sourcePath }, { revalidate = false } = {}) {
    const retained = members.get(id) ?? heldWriters.get(id);
    if (retained?.file && retained.document.relativePath === relativePath) {
      heldWriters.delete(id);
      retained.document.sourcePath = sourcePath;
      if (revalidate) {
        try {
          const { changed } = await retained.file.revalidate();
          if (changed && !retained.writer) retained.stamp = undefined;
          retained.registrationError = undefined;
        } catch (error) {
          // Keep retained.file bound (preserving original parents[]) and any active writer/lock;
          // record registrationError consistently in both read-only and writable modes until revalidated.
          retained.registrationError = error;
          return retained;
        }
      }
      return retained;
    }
    const preservedModelId = modelId ?? retained?.document?.modelId;
    const member = {
      document: { id, modelId: preservedModelId, relativePath, ...(sketch && { kind: 'sketch' }), ...(sourcePath && { sourcePath }) },
    };
    try {
      member.file = await openStableDocumentFile({ filePath: path.join(projectRoot.path, relativePath), projectRoot });
    } catch (error) { member.registrationError = error; return member; }
    if (!library) {
      if (identities.has(member.file.identity)) throw new DocumentError('INVALID_PROJECT', 'Project documents must be distinct files.');
      identities.add(member.file.identity);
    }
    return member;
  }
  let discovered;
  let lastValidManifest = null;
  const retainedManifestNotice = 'Keeping the last valid locus-map.toml settings until the file is fixed and refreshed.';
  async function admit(next, { revalidate = false, retainCandidate = true } = {}) {
    const registered = new Map();
    const nextUnbuiltSources = new Map();
    for (const document of next.documents) {
      if (document.unbuilt) {
        if (document.sourcePath) nextUnbuiltSources.set(document.id, document);
        continue;
      }
      if (document.competing) continue;
      registered.set(document.id, await register(document, { revalidate }));
    }
    const retired = [];
    for (const [map, member] of members) {
      if (registered.get(map) === member) continue;
      if ((member.writer || member.pendingRelease) && member.document.kind !== 'sketch' && !registered.has(map)) {
        // Keep the original lock owner for active writes or a pending release until the topic returns.
        member.registrationError = new DocumentError('DOCUMENT_MISSING', missingFileMessage);
        heldWriters.set(map, member);
      } else {
        retired.push([map, member]);
      }
    }
    for (const [map, member] of [...heldWriters]) {
      if (!registered.has(map)) continue;
      heldWriters.delete(map);
      if (registered.get(map) !== member) retired.push([map, member]);
    }
    members = registered;
    unbuiltSources = nextUnbuiltSources;
    if (next.manifestState === 'unavailable' && lastValidManifest) {
      const retainedDiagnostics = next.diagnostics.map(item => {
        if (item.code !== 'FOLDER_CATALOG_UNAVAILABLE' || item.folder !== '') return item;
        const baseMessage = item.message.trimEnd();
        return { ...item, message: `${baseMessage}${baseMessage.includes('\n') ? '\n' : ' '}${retainedManifestNotice}` };
      });
      discovered = {
        ...next,
        sections: lastValidManifest.sections,
        diagnostics: retainedDiagnostics,
        retainedManifest: true,
        retainCandidate: false,
      };
    } else {
      if (next.manifestState === 'absent' || (next.manifestState === 'valid' && !next.sections?.length)) {
        lastValidManifest = null;
      }
      discovered = { ...next, retainedManifest: false, retainCandidate };
    }
    for (const [, member] of retired) {
      try { await closeWriter(member); }
      catch (error) {
        // An absent or replaced directory cannot be used to release its old lock.
        if (!['ENOENT', 'DOCUMENT_CHANGED'].includes(error.code)) {
          discovered.diagnostics.push(diagnostic('CLEANUP_FAILED', 'A retired document lock could not be released.'));
        }
      }
    }
  }
  await admit(scan ? await scan() : { documents, diagnostics: [] });

  function memberFor(map) {
    const member = members.get(map);
    if (!member) throw new DocumentError('PROJECT_ADDRESS_NOT_FOUND', 'This document is no longer assigned to the viewer.');
    if (member.registrationError) throw member.registrationError;
    return member;
  }
  function scoped(map, member, { revision, readOnly, bundle, outcome }) {
    const { document: { relativePath, kind, sourcePath }, file } = member;
    return {
      project, map, relativePath,
      ...(kind && { kind }),
      ...(sourcePath && { sourcePath }),
      ...(workspace && { documentPath: file.path }),
      revision, readOnly, bundle,
      ...(outcome && { outcome }),
    };
  }
  async function read(map, authorized = false) {
    const member = memberFor(map);
    if (member.writer) return scoped(map, member, { ...await member.writer.read({ requireWrite: authorized }), readOnly: !authorized });
    const { text, stamp } = await member.file.read();
    let bundle;
    if (member.document.kind === 'sketch') bundle = loadSketch(text);
    else {
      const loaded = await loadChainBundle(text);
      bundle = loaded.bundle;
      member.document.modelId ??= loaded.model.id;
      if (loaded.model.id !== member.document.modelId) throw new DocumentError('MODEL_ID_MISMATCH', 'The document model does not match the project catalog.');
    }
    if (member.stamp !== stamp) {
      member.stamp = stamp;
      member.revision = randomUUID();
    }
    return scoped(map, member, { bundle, revision: member.revision, readOnly: true });
  }

  async function index(refresh, { buildAvailable, includeOutputs } = {}) {
    if (refresh && scan) await admit(await scan(), { revalidate: true });
    const { sections, diagnostics } = discovered;
    const summaries = new Map();
    for (const doc of discovered.documents) {
      if (doc.unbuilt) {
        summaries.set(doc.id, {
          row: {
            id: doc.id,
            relativePath: doc.path,
            title: doc.title,
            status: 'unbuilt',
            views: [],
            sourcePath: doc.sourcePath,
            ...(buildAvailable && doc.buildVersion && !heldWriters.has(doc.id) && { buildVersion: doc.buildVersion }),
            ...(includeOutputs && doc.diagnostic.code !== 'TOPIC_UNBUILT' && { existingOutputs: await existingTopicOutputs(projectRoot.path, doc.sourcePath) }),
            diagnostic: doc.diagnostic,
          },
          triggers: new Map(), internal: new Set(),
        });
        continue;
      }
      if (doc.competing) {
        summaries.set(doc.id, {
          row: {
            id: doc.id,
            relativePath: doc.path,
            title: doc.title,
            status: 'unavailable',
            views: [],
            diagnostic: doc.diagnostic,
          },
          triggers: new Map(), internal: new Set(),
        });
        continue;
      }
      const member = members.get(doc.id);
      if (!member) continue;
      const map = doc.id;
      const sketch = member.document.kind === 'sketch';
      const title = path.posix.basename(map, sketch ? '.excalidraw' : '.locus-map.json');
      try {
        const { bundle } = await read(map);
        summaries.set(map, sketch ? {
          row: { ...member.document, title, status: 'available', views: [{ id: sketchView, title, family: sketchView, depth: 0 }] },
          nodes: new Map([[sketchView, new Set()]]),
          triggers: new Map([[sketchView, new Set()]]),
          internal: new Set(),
        } : summarize(member.document, bundle));
      } catch (error) {
        summaries.set(map, {
          row: { ...member.document, title: library ? title : map, status: 'unavailable', views: [], diagnostic: projectDiagnostic(error) },
          triggers: new Map(), internal: new Set(),
        });
      }
    }
    // Include any freshly created member (e.g. publishSketch) that isn't in discovered.documents yet.
    for (const [map, member] of members) {
      if (summaries.has(map)) continue;
      const sketch = member.document.kind === 'sketch';
      const title = path.posix.basename(map, sketch ? '.excalidraw' : '.locus-map.json');
      try {
        const { bundle } = await read(map);
        summaries.set(map, sketch ? {
          row: { ...member.document, title, status: 'available', views: [{ id: sketchView, title, family: sketchView, depth: 0 }] },
          nodes: new Map([[sketchView, new Set()]]),
          triggers: new Map([[sketchView, new Set()]]),
          internal: new Set(),
        } : summarize(member.document, bundle));
      } catch (error) {
        summaries.set(map, {
          row: { ...member.document, title: library ? title : map, status: 'unavailable', views: [], diagnostic: projectDiagnostic(error) },
          triggers: new Map(), internal: new Set(),
        });
      }
    }
    const rows = [...summaries.values()].map(summary => summary.row);
    const isDraftDoc = row => /(?:^|\/)drafts\//i.test(row.relativePath ?? '');
    const discoveredTopicFolders = new Set();
    for (const row of rows) {
      const rel = row.relativePath ?? row.id;
      const parts = rel.split('/');
      for (let i = 1; i < parts.length; i++) {
        discoveredTopicFolders.add(parts.slice(0, i).join('/'));
      }
    }
    const sectionDiagnostics = [...diagnostics];
    const qualifiedLinks = [...links];
    // A failed read already explains why this file is unavailable. Report only
    // problems specific to the library configuration here.
    function reportReference(folder, map, row, { modelId, view }) {
      if (row?.status === 'unavailable') return;
      let message;
      if (!row) {
        message = `locus-map.toml points to "${map}", but the library could not find it. Check the path or restore the file.`;
      } else if (row.status === 'unbuilt') {
        message = `locus-map.toml points to "${map}". Only the source is available. Build the map or update the path.`;
      } else if (modelId) {
        message = `locus-map.toml expects model "${modelId}" in "${map}". The file contains "${row.modelId}". Check the file and the model ID.`;
      } else {
        message = `"${map}" has no view named "${view}". Update the entry view in locus-map.toml.`;
      }
      sectionDiagnostics.push({ code: 'FOLDER_CONTENTS_INCOMPLETE', folder, message });
    }

    const allPinnedIdentities = new Map();
    for (const section of sections ?? []) {
      for (const [map, modelId] of section.identities ?? []) {
        if (!allPinnedIdentities.has(map)) {
          allPinnedIdentities.set(map, { folder: section.folder, pins: new Set() });
        }
        allPinnedIdentities.get(map).pins.add(modelId);
      }
    }
    const conflictingPins = new Set();
    const globalUnavailable = new Set();
    for (const [map, { folder, pins }] of allPinnedIdentities) {
      if (pins.size > 1) {
        conflictingPins.add(map);
        globalUnavailable.add(map);
        sectionDiagnostics.push({
          code: 'CONFLICTING_MODEL_PINS',
          folder: '',
          message: `locus-map.toml lists conflicting model IDs for "${map}" (${[...pins].join(', ')}). Use the ID in the file.`,
        });
        continue;
      }
      const [modelId] = pins;
      const row = summaries.get(map)?.row;
      if (!row || row.status !== 'available' || row.modelId !== modelId) {
        globalUnavailable.add(map);
        reportReference(folder, map, row, { modelId });
      }
    }
    if (discovered.retainedManifest && lastValidManifest) {
      const governedMaps = new Set();
      const governedFolders = new Set();
      for (const section of lastValidManifest.sections) {
        if (section.folder) governedFolders.add(section.folder);
        if (section.parent) governedFolders.add(section.parent);
        if (section.entry?.map) governedMaps.add(section.entry.map);
        for (const link of section.links ?? []) {
          governedMaps.add(link.from.map);
          governedMaps.add(link.to.map);
        }
      }
      for (const [map, summary] of summaries) {
        if (allPinnedIdentities.has(map)) continue;
        const row = summary.row;
        if (!row || row.status !== 'available' || row.kind === 'sketch') continue;
        const previousModelId = lastValidManifest.modelIds.get(map);
        const dir = path.posix.dirname(map);
        const folder = dir === '.' ? '' : dir;
        if (previousModelId !== undefined) {
          if (row.modelId === previousModelId) continue;
          globalUnavailable.add(map);
          sectionDiagnostics.push({
            code: 'MODEL_ID_MISMATCH',
            folder,
            message: `"${map}" now contains model "${row.modelId}" instead of "${previousModelId}". Fix locus-map.toml and refresh before using retained manifest settings for this path.`,
          });
        } else if (governedMaps.has(map) || (folder && governedFolders.has(folder))) {
          globalUnavailable.add(map);
          sectionDiagnostics.push({
            code: 'MODEL_ID_MISMATCH',
            folder,
            message: `"${map}" was not verified under the last valid locus-map.toml (found model "${row.modelId}"). Fix locus-map.toml and refresh before using retained manifest settings for this path.`,
          });
        }
      }
    } else if (discovered.manifestState === 'valid' && discovered.retainCandidate) {
      discovered.retainCandidate = false;
      const currentManifest = discovered.manifestBytes ? await readLibraryManifest(projectRoot) : null;
      if (currentManifest?.manifest && currentManifest.bytes?.equals(discovered.manifestBytes) && discovered.sections?.length) {
        const modelIds = new Map();
        for (const [id, summary] of summaries) {
          if (summary.row.modelId && (summary.row.status === 'available' || summary.row.status === 'unavailable')) {
            modelIds.set(id, summary.row.modelId);
          }
        }
        lastValidManifest = { sections: discovered.sections, modelIds };
      }
    }

    const isEligibleDefault = row => row.status === 'available' && !globalUnavailable.has(row.id) && !conflictingPins.has(row.id);
    const isEligibleUnbuiltDefault = row => row.status === 'unbuilt' && !globalUnavailable.has(row.id) && !conflictingPins.has(row.id);
    const eligibleMain = library && !library.scoped
      ? rows.find(row => isReservedMainDocId(row.relativePath) && (isEligibleDefault(row) || isEligibleUnbuiltDefault(row)))
      : undefined;
    const first = library
      ? (
        eligibleMain
        ?? rows.find(row => isEligibleDefault(row) && row.kind !== 'sketch' && !isDraftDoc(row))
        ?? rows.find(row => isEligibleDefault(row) && row.kind !== 'sketch')
        ?? rows.find(isEligibleDefault)
        ?? rows.find(row => isEligibleUnbuiltDefault(row) && !isDraftDoc(row))
        ?? rows.find(isEligibleUnbuiltDefault)
      )
      : undefined;
    const firstEntry = first
      ? { map: first.id, view: first.status === 'unbuilt' ? 'unbuilt' : first.views[0].id }
      : null;

    let rootEntry = null;
    const manualLinkKeys = new Set(links.map(link => linkKey(link.from)));
    const qualified = sections?.map(section => {
      const entryRow = section.entry && summaries.get(section.entry.map)?.row;
      const blockedByModel = section.entry && globalUnavailable.has(section.entry.map);
      const missingView = section.entry && !entryRow?.views.some(view => view.id === section.entry.view);
      const rootUnavailable = Boolean(blockedByModel || missingView);
      // A readable file can have both the wrong model and a missing entry view.
      if (missingView && (!blockedByModel || entryRow?.status === 'available')) {
        reportReference(section.folder, section.entry.map, entryRow, section.entry);
      }
      if (section.folder && !discoveredTopicFolders.has(section.folder) && !section.identities.length && !section.entry) {
        sectionDiagnostics.push({
          code: 'FOLDER_CONTENTS_INCOMPLETE',
          message: `The library found no pages in "${section.folder}". Check the folder name in locus-map.toml and the files inside it.`,
          folder: section.folder,
        });
      }
      for (const link of section.links) {
        manualLinkKeys.add(linkKey(link.from));
        // Missing targets can be described by admitLinks. An existing unrelated
        // model at that address must never receive the original link.
        if (globalUnavailable.has(link.from.map) || (globalUnavailable.has(link.to.map) && summaries.has(link.to.map))) continue;
        qualifiedLinks.push(link);
      }
      if (section.folder === '' && section.entry && !rootUnavailable) rootEntry = section.entry;
      return {
        folder: section.folder,
        ...(section.title && { title: section.title }),
        ...(section.entry && !rootUnavailable && { entry: section.entry }),
        ...(section.order && { order: section.order }),
        ...(section.parent && { parent: section.parent }),
        ...(rootUnavailable && { rootUnavailable }),
      };
    });
    if (library && !library.scoped) {
      for (const link of inferMainSourceLinks({
        summaries,
        manualLinkKeys,
        globalUnavailable,
        conflictingPins,
        libraryFolder: library.folder,
      })) {
        qualifiedLinks.push(link);
      }
    }
    const annotatedRows = rows.map(row => (
      globalUnavailable.has(row.id)
        ? { ...row, pinUnavailable: true, ...(conflictingPins.has(row.id) && { pinConflict: true }) }
        : row
    ));
    const admitted = admitLinks(qualifiedLinks, summaries);
    let mainFreshness;
    if (library && !library.scoped) {
      const mainRow = summaries.get(RESERVED_MAIN_DOC_ID)?.row;
      if (
        mainRow?.status === 'available'
        && mainRow.sourcePath === RESERVED_MAIN_SOURCE_PATH
        && !globalUnavailable.has(RESERVED_MAIN_DOC_ID)
        && !conflictingPins.has(RESERVED_MAIN_DOC_ID)
      ) {
        if (discovered.manifestState === 'unavailable') {
          mainFreshness = { status: 'unknown' };
        } else {
          const currentTopics = buildProjectTopicsTree({
            documents: discovered.documents,
            sections,
            summaries,
            globalUnavailable,
            libraryFolder: library.folder,
          });
          if (initialMainTopics === null) initialMainTopics = currentTopics;
          mainFreshness = await inspectMainCatalogFreshness({
            library: projectRoot,
            repository: freshnessRepo,
            extraBoundaries: freshnessExtraBoundaries,
            document: RESERVED_MAIN_DOC_ID,
            sourcePath: RESERVED_MAIN_SOURCE_PATH,
            currentTopics,
            openBaseline: initialMainTopics,
            displayBase,
          });
        }
      }
    }
    return {
      ...(folder && { folder }),
      ...(workspace && { workspace: (await workspace()).info }),
      ...(qualified && { sections: qualified }),
      ...(mainFreshness && { mainFreshness }),
      project,
      entry: entry ?? rootEntry ?? firstEntry,
      documents: annotatedRows,
      links: admitted.links,
      diagnostics: [...admitted.diagnostics, ...sectionDiagnostics],
    };
  }

  const hasMainSource = () => Boolean(
    library && !library.scoped && (
      members.get(RESERVED_MAIN_DOC_ID)?.document?.sourcePath === RESERVED_MAIN_SOURCE_PATH
      || unbuiltSources.get(RESERVED_MAIN_DOC_ID)?.sourcePath === RESERVED_MAIN_SOURCE_PATH
    ),
  );

  return {
    id: project, entry, includes: map => members.has(map),
    hasHeldWriter: map => heldWriters.has(map),
    hasSource: map => members.has(map) || unbuiltSources.has(map),
    hasMainSource,
    read: (map, authorized) => serial(() => read(map, authorized)),
    observedVersion: map => serial(() => {
      const member = members.get(map);
      if (!member) return null;
      return member.writer?.observedVersion() ?? { stamp: member.stamp, revision: member.revision };
    }),
    inspectMainFreshness: () => {
      if (closing) return Promise.reject(new DocumentError('OWNER_CLOSED', 'The project viewer is closing.'));
      if (!library || library.scoped) return Promise.resolve({ status: 'unconfigured' });
      const member = members.get(RESERVED_MAIN_DOC_ID);
      if (!member || member.document.sourcePath !== RESERVED_MAIN_SOURCE_PATH) {
        return Promise.resolve({ status: 'unconfigured' });
      }
      if (!pendingFreshness) {
        pendingFreshness = (async () => {
          if (check) await check();
          if (discovered?.manifestState === 'unavailable') return { status: 'unknown' };
          const manifestResult = await readLibraryManifest(projectRoot);
          if (manifestResult.exists && manifestResult.error) return { status: 'unknown' };
          const snapshot = await buildProjectCatalogSnapshot(projectRoot.path, {
            name: library.name,
            folder: library.folder,
            cache: freshnessCache,
          });
          if (initialMainTopics === null) initialMainTopics = snapshot.topics;
          return inspectMainCatalogFreshness({
            library: projectRoot,
            repository: freshnessRepo,
            extraBoundaries: freshnessExtraBoundaries,
            document: RESERVED_MAIN_DOC_ID,
            sourcePath: RESERVED_MAIN_SOURCE_PATH,
            currentTopics: snapshot.topics,
            openBaseline: initialMainTopics,
            displayBase,
          });
        })().finally(() => { pendingFreshness = null; });
      }
      return pendingFreshness;
    },
    catalog: (refresh = false, options) => serial(() => index(refresh, options)),
    async buildTopic(map, version) {
      if (building.has(map)) throw new DocumentError('BUILD_IN_PROGRESS', 'This map is already building. Refresh the library when it finishes.');
      building.add(map);
      try {
        return await serial(async () => {
          const assigned = unbuiltSources.get(map);
          if (!assigned?.buildVersion || assigned.buildVersion !== version || heldWriters.has(map)) {
            throw new DocumentError('TOPIC_NOT_BUILDABLE', 'Select a supported unbuilt topic after refreshing the library.');
          }
          const fresh = await scan();
          const target = fresh.documents.find(doc => doc.id === map);
          if (target?.sourcePath !== assigned.sourcePath || target.buildVersion !== version
            || target.diagnostic.code !== assigned.diagnostic.code) {
            throw new DocumentError('DOCUMENT_CHANGED', 'The topic changed before the build.');
          }
          const sourceWorkspace = await workspace();
          const sourceRoot = sourceWorkspace.info.sourceDeclared ? await sourceWorkspace.openProjectPath() : undefined;
          const { buildTopicModule } = await import('./topic-map-build.mjs');
          const result = await buildTopicModule({
            sourcePath: path.join(projectRoot.path, assigned.sourcePath),
            sourceRoot,
            unbuilt: { version, library, check, allowOriginalsInference, authorizedSourceRoot, generator: target.diagnostic.code === 'TOPIC_GENERATOR' },
          });
          if (result.publication === 'script') {
            return { project, map, kind: 'script', version, warning: Boolean(result.cleanupWarnings?.length) };
          }
          let row, latestSource;
          try {
            const catalog = await index(true);
            row = catalog.documents.find(doc => doc.id === map);
            latestSource = await localFileVersion(projectRoot.path, assigned.sourcePath);
          } catch (cause) { throw unconfirmedBuild(cause); }
          if (result.publication !== 'published' || !result.installedVersion || members.get(map)?.stamp !== result.installedVersion
            || latestSource !== version || row?.status !== 'available' || row.pinUnavailable
            || row.sourcePath !== assigned.sourcePath || !row.views.length) throw unconfirmedBuild();
          const warning = Boolean(result.publicationWarning || result.cleanupWarnings?.length);
          return { project, map, view: row.views[0].id, version: result.installedVersion, warning };
        });
      } finally { building.delete(map); }
    },
    library,
    ...(publish && {
      create: (name, text) => serial(async () => {
        const map = sketchTopicPath(name);
        if (!map) throw new DocumentError('INVALID_DOCUMENT', sketchNameError);
        await admit(await scan(), { retainCandidate: false });
        if (members.size === limits.documents && !members.has(map)) {
          throw new DocumentError('INVALID_DOCUMENT', `This library already contains ${limits.documents} documents.`);
        }
        const { file, writer, saved } = await publish(map, text);
        const member = { file, document: { id: map, relativePath: map, kind: 'sketch' }, writer };
        members.set(map, member);
        return scoped(map, member, { ...saved, outcome: 'confirmed' });
      }),
    }),
    ...(workspace && {
      workspace: (await workspace()).info,
      editorPaths: (map, target = 'document') => serial(async () => {
        if (map === null) return [await (await workspace()).openProjectPath()];
        if (target === 'source') {
          if (check) await check();
          const hasMember = members.has(map);
          const sourcePath = hasMember ? members.get(map).document.sourcePath : unbuiltSources.get(map)?.sourcePath;
          if (!hasMember && !unbuiltSources.has(map)) {
            throw new DocumentError('PROJECT_ADDRESS_NOT_FOUND', 'This document is no longer assigned to the viewer.');
          }
          if (!sourcePath) throw new DocumentError('DOCUMENT_MISSING', 'No authored source file is bound to this map.');
          const verified = await resolveSafeSourceFile(projectRoot.path, sourcePath);
          if (!verified) throw new DocumentError('DOCUMENT_MISSING', 'The authored source file is unavailable.');
          return [verified];
        }
        const member = memberFor(map);
        await member.file.read();
        return [member.file.path];
      }),
    }),
    open: (map, builtVersion) => serial(async () => {
      const member = memberFor(map);
      const previousWriter = member.writer;
      const sketch = member.document.kind === 'sketch';
      if (!sketch && !member.document.modelId) await read(map);
      if (closing) throw new DocumentError('OWNER_CLOSED', 'The project viewer is closing.');
      if (builtVersion !== undefined && member.stamp !== builtVersion) throw unconfirmedBuild();
      try {
        let snapshot;
        try {
          if (member.pendingRelease) await closeWriter(member);
          member.writer ??= await (sketch ? openSketchWriter(member.file)
            : openLocalDocument({ projectFile: member.file, modelId: member.document.modelId, role: 'viewer' }));
          snapshot = scoped(map, member, await member.writer.read({ requireWrite: true }));
        } catch (error) {
          const readOnlyReason = writeLimit(error);
          if (!readOnlyReason) throw error;
          if (error.code === 'DOCUMENT_LOCKED' && member.writer) {
            await closeWriter(member);
          }
          snapshot = { ...await read(map), readOnlyReason };
        }
        if (builtVersion !== undefined && (member.writer?.observedVersion().stamp ?? member.stamp) !== builtVersion) {
          throw unconfirmedBuild();
        }
        return snapshot;
      } catch (error) {
        if (builtVersion === undefined) throw error;
        if (!previousWriter && member.writer) {
          try { await closeWriter(member); }
          catch (cause) { throw unconfirmedBuild(cause); }
        }
        throw unconfirmedBuild(error);
      }
    }),
    save: (map, input) => serial(async () => {
      if (heldWriters.has(map)) {
        throw new DocumentError('DOCUMENT_MISSING', missingFileMessage);
      }
      const member = memberFor(map);
      if (!member.writer) throw new DocumentError('READ_ONLY', 'Open the assigned document for writing before saving.');
      return scoped(map, member, await member.writer.save(input));
    }),
    async close() {
      closing = true;
      await queue;
      const activeResults = await Promise.allSettled([...members.values()].map(closeWriter));
      const heldResults = await Promise.allSettled([...heldWriters.entries()].map(async ([map, member]) => {
        await closeWriter(member);
        heldWriters.delete(map);
      }));
      const failure = [...activeResults, ...heldResults].find(result => result.status === 'rejected');
      if (failure) throw failure.reason;
    },
  };
}
