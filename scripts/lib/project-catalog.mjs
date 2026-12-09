import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { loadChainBundle } from '../../src/bundle/chain.js';
import { DocumentError, openLocalDocument, openStableDocumentFile, openSketchWriter } from '../../src/bundle/localDocument.mjs';
import { isPortablePath } from '../../src/contract/safety.js';
import { isSketchPath, loadSketch, sketchNameError, sketchTopicPath, sketchView } from '../../src/bundle/sketch.js';
import { captureDirectory, directoryIdentity, checkLibraryDirectory } from './library-directory.mjs';
import { readLibraryManifest } from './library-manifest.mjs';
import { bindMapInputs } from './project-map-inputs.mjs';
import { bindTaskSources } from './project-tasks.mjs';
import { publishSketch } from './sketch-publication.mjs';

export { parseLibraryManifest } from './library-manifest.mjs';

const limits = { bytes: 256 * 1024, documents: 128, links: 512, libraryEntries: 10_000, maxDepth: 8 };
const linkKey = ({ map, view, trigger }) => `${map}\0${view}\0${trigger}`;

const excludedLibraryDirectories = new Set([
  'archive', 'artifacts', 'builds', 'materials', 'source', 'helpers', 'data',
  'preflight', 'viewer-check',
]);
export const isIgnoredLibraryDirectory = name => excludedLibraryDirectories.has(name.toLowerCase()) || /^build-\d+$/i.test(name);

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
    case 'PROJECT_UNAVAILABLE': case 'PROJECT_ADDRESS_NOT_FOUND': return diagnostic(error.code, error.message);
    case 'SKETCH_CREATE_UNCONFIRMED': case 'NAME_CONFLICT': case 'DOCUMENT_MISSING': return diagnostic(error.code, error.message);
    case 'ENOENT': return diagnostic('DOCUMENT_MISSING', 'The assigned document or its directory is missing.');
    case 'DOCUMENT_CHANGED': return diagnostic(error.code, 'The assigned document changed. Open it again, or restart the project if it was replaced.');
    case 'INVALID_PATH': case 'ELOOP': case 'ENOTDIR':
      return diagnostic('INVALID_PATH', 'The assigned path must be a regular project file with no symbolic or hard links.');
    case 'EACCES': case 'EPERM': return diagnostic('DOCUMENT_INACCESSIBLE', 'The assigned document cannot be accessed.');
    case 'DOCUMENT_SCOPE': case 'MODEL_ID_MISMATCH': case 'BODY_LIMIT': case 'CONTENT_TYPE':
    case 'OWNER_CLOSED': case 'INVALID_DOCUMENT': return diagnostic(error.code, error.message);
    case 'SAVE_UNCONFIRMED': case 'CLEANUP_FAILED':
      return diagnostic(error.code, 'The viewer could not complete the file operation. Read the assigned document again to check its state.');
    case 'UNSUPPORTED_FORMAT': case 'UNSUPPORTED_VERSION': case 'UNSUPPORTED_MAPPING_VERSION':
      return diagnostic(error.code, 'The assigned document version or scene mapping is unsupported.');
    case 'SEMANTIC_DRIFT':
      return diagnostic(error.code, 'The saved scene changes the meaning or required elements of the assigned document.');
    default:
      return writeLimit(error) ?? diagnostic('INVALID_PROJECT_DOCUMENT', 'The assigned file could not be admitted as a Locus Map document.');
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
  return {
    row: { ...document, status: 'available', title: model.title, views: rows },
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
      displayBase,
      sourceBindingErrors,
    });
    await check();
    return result;
  };
  const project = await openProject({
    projectRoot: library,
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

async function discoverLibrary(projectRoot, { sketches, scoped, hasAuthorizedSourceRoot, displayBase, sourceBindingErrors = [] }) {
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
      const mapName = `${folderName}.locus-map.json`;
      const mjsName = `${folderName}.mjs`;
      const pumlName = `${folderName}.puml`;
      const sketchName = `${folderName}.excalidraw`;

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
          diagnostic: { code: 'TOPIC_UNBUILT', message: unbuiltInstructions(libraryPath, sourceRel, mapRel, displayBase) },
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
  if (identity !== null) {
    const manifestResult = await readLibraryManifest(projectRoot);
    if (manifestResult.exists && manifestResult.error) {
      diagnostics.push({
        code: 'FOLDER_CATALOG_UNAVAILABLE',
        message: manifestResult.error.message || 'Could not use locus-map.toml.',
        folder: '',
      });
    } else if (manifestResult.manifest) {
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
          ...(topicSection.entry && { entry: qualify(topicSection.entry) }),
          ...(topicSection.order && { order: topicSection.order }),
          identities: [...topicSection.models.entries()].map(([rel, modelId]) => [qualifyPath(rel), modelId]),
          links: [],
        });
      }
    }
  }

  return { documents, sections, diagnostics };
}

async function openProject({ projectRoot, catalog: { id: project, entry, documents, links }, manifestIdentity,
  library, workspace, folder, scan, check, publish }) {
  let members = new Map();
  let unbuiltSources = new Map();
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
  const closeWriter = member => member.writer?.close();
  async function register({ id, modelId, path: relativePath, sketch, sourcePath }) {
    const retained = members.get(id);
    if (retained?.file) {
      retained.document.sourcePath = sourcePath;
      return retained;
    }
    const member = {
      document: { id, modelId, relativePath, ...(sketch && { kind: 'sketch' }), ...(sourcePath && { sourcePath }) },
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
  async function admit(next) {
    const registered = new Map();
    const nextUnbuiltSources = new Map();
    for (const document of next.documents) {
      if (document.unbuilt) {
        if (document.sourcePath) nextUnbuiltSources.set(document.id, document.sourcePath);
        continue;
      }
      if (document.competing) continue;
      registered.set(document.id, await register(document));
    }
    const retired = [...members].filter(([map]) => !registered.has(map));
    members = registered;
    unbuiltSources = nextUnbuiltSources;
    discovered = next;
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

  async function index(refresh) {
    if (refresh && scan) await admit(await scan());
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
            ...(doc.sourcePath && { sourcePath: doc.sourcePath }),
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
    const conflictingPins = new Set();
    const globalUnavailable = new Set();
    for (const [map, pins] of allPinnedIdentities.entries()) {
      if (pins.size > 1) {
        conflictingPins.add(map);
        globalUnavailable.add(map);
        sectionDiagnostics.push({
          code: 'CONFLICTING_MODEL_PINS',
          folder: '',
          message: `Conflicting model pins declared for "${map}": ${[...pins].join(', ')}.`,
        });
        continue;
      }
      const [modelId] = pins;
      const row = summaries.get(map)?.row;
      if (!row || row.status !== 'available' || row.modelId !== modelId) {
        globalUnavailable.add(map);
      }
    }

    const isEligibleDefault = row => row.status === 'available' && !globalUnavailable.has(row.id) && !conflictingPins.has(row.id);
    const isEligibleUnbuiltDefault = row => row.status === 'unbuilt' && !globalUnavailable.has(row.id) && !conflictingPins.has(row.id);
    const first = library && (
      rows.find(row => isEligibleDefault(row) && row.kind !== 'sketch' && !isDraftDoc(row))
      ?? rows.find(row => isEligibleDefault(row) && row.kind !== 'sketch')
      ?? rows.find(isEligibleDefault)
      ?? rows.find(row => isEligibleUnbuiltDefault(row) && !isDraftDoc(row))
      ?? rows.find(isEligibleUnbuiltDefault)
    );
    const firstEntry = first
      ? { map: first.id, view: first.status === 'unbuilt' ? 'unbuilt' : first.views[0].id }
      : null;

    let rootEntry = null;
    const qualified = sections?.map(section => {
      const unavailable = new Set(section.identities.filter(([map, modelId]) => {
        if (conflictingPins.has(map)) return true;
        const row = summaries.get(map)?.row;
        return !row || row.status !== 'available' || row.modelId !== modelId;
      }).map(([map]) => map));
      const rootUnavailable = Boolean(section.entry && (
        unavailable.has(section.entry.map)
        || globalUnavailable.has(section.entry.map)
        || !summaries.get(section.entry.map)?.row.views.some(view => view.id === section.entry.view)
      ));
      const missingFolder = Boolean(section.folder && !discoveredTopicFolders.has(section.folder));
      if (unavailable.size || rootUnavailable || missingFolder) {
        sectionDiagnostics.push({
          code: 'FOLDER_CONTENTS_INCOMPLETE',
          message: missingFolder && !unavailable.size && !rootUnavailable
            ? `Declared topic folder "${section.folder}" is missing or has no discovered topics.`
            : 'Some topic destinations are missing or no longer match their declared model.',
          folder: section.folder,
        });
      }
      for (const link of section.links) {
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
        ...(rootUnavailable && { rootUnavailable }),
      };
    });
    const annotatedRows = rows.map(row => (
      globalUnavailable.has(row.id)
        ? { ...row, pinUnavailable: true, ...(conflictingPins.has(row.id) && { pinConflict: true }) }
        : row
    ));
    const admitted = admitLinks(qualifiedLinks, summaries);
    return {
      ...(folder && { folder }),
      ...(workspace && { workspace: (await workspace()).info }),
      ...(qualified && { sections: qualified }),
      project,
      entry: entry ?? rootEntry ?? firstEntry,
      documents: annotatedRows,
      links: admitted.links,
      diagnostics: [...admitted.diagnostics, ...sectionDiagnostics],
    };
  }

  return {
    id: project, entry, includes: map => members.has(map),
    hasSource: map => members.has(map) || unbuiltSources.has(map),
    read: (map, authorized) => serial(() => read(map, authorized)),
    observedVersion: map => serial(() => {
      const member = members.get(map);
      if (!member) return null;
      return member.writer?.observedVersion() ?? { stamp: member.stamp, revision: member.revision };
    }),
    catalog: (refresh = false) => serial(() => index(refresh)),
    library,
    ...(publish && {
      create: (name, text) => serial(async () => {
        const map = sketchTopicPath(name);
        if (!map) throw new DocumentError('INVALID_DOCUMENT', sketchNameError);
        await admit(await scan());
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
          const sourcePath = hasMember ? members.get(map).document.sourcePath : unbuiltSources.get(map);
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
    open: map => serial(async () => {
      const member = memberFor(map);
      const sketch = member.document.kind === 'sketch';
      if (!sketch && !member.document.modelId) await read(map);
      if (closing) throw new DocumentError('OWNER_CLOSED', 'The project viewer is closing.');
      try {
        member.writer ??= await (sketch ? openSketchWriter(member.file)
          : openLocalDocument({ projectFile: member.file, modelId: member.document.modelId, role: 'viewer' }));
        return scoped(map, member, await member.writer.read({ requireWrite: true }));
      } catch (error) {
        const readOnlyReason = writeLimit(error);
        if (!readOnlyReason) throw error;
        if (error.code === 'DOCUMENT_LOCKED' && member.writer) {
          await closeWriter(member);
          member.writer = undefined;
        }
        return { ...await read(map), readOnlyReason };
      }
    }),
    save: (map, input) => serial(async () => {
      const member = memberFor(map);
      if (!member.writer) throw new DocumentError('READ_ONLY', 'Open the assigned document for writing before saving.');
      return scoped(map, member, await member.writer.save(input));
    }),
    async close() {
      closing = true;
      await queue;
      const results = await Promise.allSettled([...members.values()].map(closeWriter));
      const failure = results.find(result => result.status === 'rejected');
      if (failure) throw failure.reason;
    },
  };
}
