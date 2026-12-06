import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { loadChainBundle } from '../../src/bundle/chain.js';
import { DocumentError, openLocalDocument, openStableDocumentFile, openSketchWriter } from '../../src/bundle/localDocument.mjs';
import { exactKeys, rejectDuplicateJsonKeys } from '../../src/bundle/safety.js';
import { isPortablePath, isReservedKey } from '../../src/contract/safety.js';
import { isSketchPath, loadSketch, sketchFilename, sketchNameError, sketchView } from '../../src/bundle/sketch.js';
import { captureDirectory, directoryIdentity, checkLibraryDirectory } from './library-directory.mjs';
import { publishSketch } from './sketch-publication.mjs';

const limits = { bytes: 256 * 1024, documents: 128, links: 512, libraryEntries: 10_000, maxDepth: 8 };
const validId = value => typeof value === 'string' && value.length <= 128
  && /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u.test(value) && !isReservedKey(value);
const isMapPath = value => isPortablePath(value) && value.endsWith('.locus-map.json');
const isTopicDocPath = value => isMapPath(value) || isSketchPath(value);
const isChildName = value => typeof value === 'string' && value.length > 0 && value.length <= 128
  && !value.includes('/') && !value.includes('\\') && !value.startsWith('.') && value !== '.' && value !== '..' && !isReservedKey(value);
const linkKey = ({ map, view, trigger }) => `${map}\0${view}\0${trigger}`;

const allowedTopicKeys = ['version', 'title', 'entry', 'order', 'models', 'sources', 'links', 'navigation'];

export function parseTopicManifest(text) {
  const requireManifest = (condition, message) => {
    if (!condition) throw new DocumentError('INVALID_PROJECT', message);
  };
  const manifest = JSON.parse(text);
  rejectDuplicateJsonKeys(text);
  requireManifest(manifest && typeof manifest === 'object' && !Array.isArray(manifest), 'Topic manifest must be a JSON object.');
  const presentKeys = allowedTopicKeys.filter(key => Object.hasOwn(manifest, key));
  exactKeys(manifest, ['version', ...presentKeys.filter(key => key !== 'version')], 'Topic manifest');
  requireManifest(manifest.version === 1, 'Expected a version 1 topic manifest.');

  let title;
  if (Object.hasOwn(manifest, 'title')) {
    requireManifest(typeof manifest.title === 'string' && manifest.title.trim() && manifest.title.length <= 256, 'Topic title must be a non-empty string.');
    title = manifest.title.trim();
  }

  const checkAddress = (address, fields, label, pathCheck = isMapPath) => {
    requireManifest(address && typeof address === 'object' && !Array.isArray(address), `${label} must be an object.`);
    exactKeys(address, fields, label);
    for (const field of fields) {
      if (field === 'map') requireManifest(pathCheck(address.map), `${label} must use a portable relative document path.`);
      else requireManifest(validId(address[field]), `${label} must use stable IDs.`);
    }
  };

  let entry;
  if (Object.hasOwn(manifest, 'entry')) {
    checkAddress(manifest.entry, ['map', 'view'], 'Topic entry', isTopicDocPath);
    entry = manifest.entry;
  }

  let order;
  if (Object.hasOwn(manifest, 'order')) {
    requireManifest(Array.isArray(manifest.order) && manifest.order.length > 0 && manifest.order.length <= limits.documents,
      'Topic order must be a non-empty list of child names.');
    const seen = new Set();
    for (const name of manifest.order) {
      requireManifest(isChildName(name) && !seen.has(name), 'Topic order entries must be unique child folder or file names.');
      seen.add(name);
    }
    order = manifest.order;
  }

  const models = new Map();
  if (Object.hasOwn(manifest, 'models')) {
    requireManifest(manifest.models && typeof manifest.models === 'object' && !Array.isArray(manifest.models),
      'Topic models must map relative map paths to model IDs.');
    const entries = Object.entries(manifest.models);
    requireManifest(entries.length <= limits.documents, `Expected at most ${limits.documents} model pins.`);
    for (const [docPath, modelId] of entries) {
      requireManifest(isMapPath(docPath) && validId(modelId), 'Topic models must map portable .locus-map.json paths to stable model IDs.');
      models.set(docPath, modelId);
    }
  }

  const sources = new Map();
  if (Object.hasOwn(manifest, 'sources')) {
    requireManifest(manifest.sources && typeof manifest.sources === 'object' && !Array.isArray(manifest.sources),
      'Topic sources must map relative map paths to relative source files.');
    const entries = Object.entries(manifest.sources);
    requireManifest(entries.length <= limits.documents, `Expected at most ${limits.documents} source bindings.`);
    for (const [docPath, sourcePath] of entries) {
      requireManifest(isMapPath(docPath) && isPortablePath(sourcePath), 'Topic sources must use portable relative paths.');
      sources.set(docPath, sourcePath);
    }
  }

  const links = [];
  if (Object.hasOwn(manifest, 'links')) {
    requireManifest(Array.isArray(manifest.links) && manifest.links.length <= limits.links, `Expected at most ${limits.links} topic links.`);
    for (const link of manifest.links) {
      exactKeys(link, ['from', 'to'], 'Topic link');
      checkAddress(link.from, ['map', 'view', 'trigger'], 'Topic link source', isMapPath);
      checkAddress(link.to, Object.hasOwn(link.to ?? {}, 'node') ? ['map', 'view', 'node'] : ['map', 'view'], 'Topic link target', isMapPath);
      links.push(link);
    }
  }

  let navigation;
  if (Object.hasOwn(manifest, 'navigation')) {
    const targets = new Set();
    let count = 0;
    const visit = (items, depth) => {
      requireManifest(Array.isArray(items) && items.length && depth <= limits.maxDepth, 'Navigation needs nonempty groups within eight levels.');
      for (const item of items) {
        requireManifest(++count <= 2048 && item && typeof item === 'object', 'Invalid or oversized topic navigation.');
        if (Object.hasOwn(item, 'children')) {
          exactKeys(item, ['title', 'children'], 'Navigation group');
          requireManifest(typeof item.title === 'string' && item.title.trim() && item.title.length <= 256, 'Navigation groups need a title.');
          visit(item.children, depth + 1);
        } else {
          checkAddress(item, Object.hasOwn(item, 'node') ? ['map', 'view', 'node'] : ['map', 'view'], 'Navigation destination', isTopicDocPath);
          const key = JSON.stringify([item.map, item.view, item.node]);
          requireManifest(!targets.has(key), 'Navigation needs one location per destination.');
          targets.add(key);
        }
      }
    };
    visit(manifest.navigation, 1);
    navigation = manifest.navigation;
  }

  return { version: 1, title, entry, order, models, sources, links, navigation };
}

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
      } else if (to.node && !target.nodes.get(to.view).has(to.node)) {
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
    if (!stat.isFile()) return null;
    const real = await fs.realpath(fullPath);
    const rel = path.relative(libraryPath, real);
    if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) return null;
    return real;
  } catch {
    return null;
  }
}

async function findSiblingSource(libraryPath, docRelativePath) {
  const dir = path.posix.dirname(docRelativePath);
  const stem = path.posix.basename(docRelativePath, '.locus-map.json');
  const candidates = [`${stem}.mjs`, `${stem}.puml`, `${stem}.map.json`, 'gen.mjs', 'build.mjs'];
  for (const name of candidates) {
    const rel = dir === '.' ? name : `${dir}/${name}`;
    const full = await resolveSafeSourceFile(libraryPath, rel);
    if (full) return rel;
  }
  return null;
}

const excludedLibraryDirectories = new Set(['archive', 'artifacts', 'builds', 'materials', 'preflight', 'viewer-check']);
const libraryWorkDirectory = name => excludedLibraryDirectories.has(name.toLowerCase()) || /^build-\d+$/i.test(name);

export async function openProjectLibrary({ directory, libraryDirectory, sourceRoot, workspaceIdentity, binding, name, sketches = true, scoped = false, id = `library-${randomUUID()}` }) {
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
  const workspacePath = sourceRoot ?? root?.path ?? library.path;
  const sourceWorkspace = sourceRoot && await editorWorkspace(workspacePath, true, workspaceIdentity);
  const workspace = async () => sourceWorkspace || await editorWorkspace(workspacePath, false, (root ?? library).identity);
  const scan = async () => {
    await check();
    const result = await discoverLibrary(library, sketches);
    await check();
    return result;
  };
  return openProject({
    projectRoot: library,
    catalog: { id, documents: [], links: [] },
    library: {
      name: name ?? path.basename(root?.path ?? library.path),
      folder: path.basename(library.path),
      path: library.path,
      sketches,
      scoped: Boolean(scoped || libraryDirectory),
    },
    workspace,
    scan,
    check,
    publish: sketches ? (map, text) => publishSketch({ library, map, text, check }) : undefined,
  });
}

async function discoverLibrary(projectRoot, sketches) {
  const { path: libraryPath, identity } = projectRoot;
  const documents = [];
  const manifests = [];
  let entriesSeen = 0;

  async function discover(parts = []) {
    if (parts.length > limits.maxDepth) return;
    const folder = path.join(libraryPath, ...parts);
    if (await fs.realpath(folder) !== folder) return;
    const entries = await fs.readdir(folder, { withFileTypes: true });
    entriesSeen += entries.length;
    if (entriesSeen > limits.libraryEntries) throw new DocumentError('INVALID_PROJECT', 'The diagram library has too many entries to scan.');
    // Sort in filesystem-independent order, so discovery and the default entry are repeatable.
    entries.sort((a, b) => a.name < b.name ? -1 : Number(a.name > b.name));
    for (const item of entries) {
      if (item.name.startsWith('.')) continue;
      const child = [...parts, item.name];
      const relativePath = child.join('/');
      if (!isPortablePath(relativePath)) continue;
      if (item.isDirectory() && !libraryWorkDirectory(item.name)) await discover(child);
      else if (item.isFile() && item.name === 'topic.json') manifests.push({ folder: parts.join('/'), relativePath });
      else if (item.isFile() && (item.name.endsWith('.locus-map.json') || (sketches && isSketchPath(relativePath)))) {
        if (documents.length === limits.documents) throw new DocumentError('INVALID_PROJECT', `Expected at most ${limits.documents} library documents.`);
        documents.push({ id: relativePath, path: relativePath, sketch: isSketchPath(relativePath) });
      }
    }
  }
  if (identity !== null) await discover();

  const sections = [];
  const diagnostics = [];
  const explicitSources = new Map();
  const folderDepth = folder => (folder ? folder.split('/').length : 0);
  // Process shallower manifests first so deeper (more specific) topic.json overrides source bindings cleanly.
  manifests.sort((a, b) => folderDepth(a.folder) - folderDepth(b.folder));

  for (const { folder, relativePath } of manifests) {
    const prefix = folder ? folder + '/' : '';
    const hasMembers = documents.some(doc => !folder || doc.path.startsWith(prefix));
    if (!hasMembers) continue;
    try {
      const file = await openStableDocumentFile({ filePath: path.join(libraryPath, relativePath), projectRoot, maxBytes: limits.bytes });
      const authored = parseTopicManifest((await file.read()).text);
      const qualifyPath = rel => prefix + rel;
      const qualify = address => ({ ...address, map: qualifyPath(address.map) });
      const qualifyItem = item => item.children ? { ...item, children: item.children.map(qualifyItem) } : qualify(item);

      const identities = [...authored.models.entries()].map(([rel, modelId]) => [qualifyPath(rel), modelId]);
      for (const [docRel, sourceRel] of authored.sources.entries()) {
        explicitSources.set(qualifyPath(docRel), qualifyPath(sourceRel));
      }
      sections.push({
        folder,
        ...(authored.title && { title: authored.title }),
        ...(authored.entry && { entry: qualify(authored.entry) }),
        ...(authored.order && { order: authored.order }),
        ...(authored.navigation && { navigation: authored.navigation.map(qualifyItem) }),
        identities,
        links: authored.links.map(link => ({ from: qualify(link.from), to: qualify(link.to) })),
      });
    } catch {
      diagnostics.push({ code: 'FOLDER_CATALOG_UNAVAILABLE', message: 'Could not use the topic manifest.', folder });
    }
  }

  for (const doc of documents) {
    if (doc.sketch) continue;
    const declared = explicitSources.get(doc.path);
    if (declared) {
      const full = await resolveSafeSourceFile(libraryPath, declared);
      if (full) { doc.sourcePath = declared; continue; }
    }
    const sibling = await findSiblingSource(libraryPath, doc.path);
    if (sibling) doc.sourcePath = sibling;
  }

  return { documents, sections, diagnostics };
}

async function openProject({ projectRoot, catalog: { id: project, entry, documents, links, navigation }, manifestIdentity,
  library, workspace, folder, scan, check, publish }) {
  let members = new Map();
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
    for (const document of next.documents) registered.set(document.id, await register(document));
    const retired = [...members].filter(([map]) => !registered.has(map));
    members = registered;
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
    for (const [map, member] of members) {
      const sketch = member.document.kind === 'sketch';
      const title = path.posix.basename(map, sketch ? '.excalidraw' : '.locus-map.json');
      try {
        const { bundle } = await read(map);
        summaries.set(map, sketch ? {
          row: { ...member.document, title, status: 'available', views: [{ id: sketchView, title, family: sketchView, depth: 0 }] },
          triggers: new Map(), internal: new Set(),
        } : summarize(member.document, bundle));
      } catch (error) {
        summaries.set(map, {
          row: { ...member.document, title: library ? title : map, status: 'unavailable', views: [], diagnostic: projectDiagnostic(error) },
          triggers: new Map(), internal: new Set(),
        });
      }
    }
    const resolveNavigation = item => {
      if (item.children) return { title: item.title, children: item.children.map(resolveNavigation) };
      const member = summaries.get(item.map);
      const view = member?.row.views.find(candidate => candidate.id === item.view);
      const title = item.node
        ? member?.nodes?.get(item.view)?.has(item.node) && member.labels.get(item.node)
        : view?.title;
      return { ...item, title: title || item.node || item.view, available: Boolean(title) };
    };
    const rows = [...summaries.values()].map(summary => summary.row);
    const isDraftDoc = row => /(?:^|\/)drafts\//i.test(row.relativePath ?? '');
    const first = library && (
      rows.find(row => row.status === 'available' && row.kind !== 'sketch' && !isDraftDoc(row))
      ?? rows.find(row => row.status === 'available' && row.kind !== 'sketch')
      ?? rows.find(row => row.status === 'available')
    );
    const sectionDiagnostics = [...diagnostics];
    const qualifiedLinks = [...links];
    let rootEntry = null;
    const qualified = sections?.map(section => {
      const unavailable = new Set(section.identities.filter(([map, modelId]) => {
        const row = summaries.get(map)?.row;
        return !row || row.status !== 'available' || row.modelId !== modelId;
      }).map(([map]) => map));
      const rootUnavailable = Boolean(section.entry && (
        unavailable.has(section.entry.map)
        || !summaries.get(section.entry.map)?.row.views.some(view => view.id === section.entry.view)
      ));
      if (unavailable.size || rootUnavailable) {
        sectionDiagnostics.push({
          code: 'FOLDER_CONTENTS_INCOMPLETE',
          message: 'Some topic destinations are missing or no longer match their declared model.',
          folder: section.folder,
        });
      }
      const retain = item => {
        if (item.children) {
          const children = item.children.flatMap(retain);
          return children.length ? [{ ...item, children }] : [];
        }
        return unavailable.has(item.map) ? [] : [resolveNavigation(item)];
      };
      for (const link of section.links) {
        // Missing targets can be described by admitLinks. An existing unrelated
        // model at that address must never receive the original link.
        if (unavailable.has(link.from.map) || (unavailable.has(link.to.map) && summaries.has(link.to.map))) continue;
        qualifiedLinks.push(link);
      }
      if (section.folder === '' && section.entry && !rootUnavailable) rootEntry = section.entry;
      return {
        folder: section.folder,
        ...(section.title && { title: section.title }),
        ...(section.entry && { entry: section.entry }),
        ...(section.order && { order: section.order }),
        ...(section.navigation && { navigation: section.navigation.flatMap(retain) }),
        ...(rootUnavailable && { rootUnavailable }),
      };
    });
    const admitted = admitLinks(qualifiedLinks, summaries);
    return {
      ...(folder && { folder }),
      ...(workspace && { workspace: (await workspace()).info }),
      ...(qualified && { sections: qualified }),
      project,
      entry: entry ?? rootEntry ?? (first ? { map: first.id, view: first.views[0].id } : null),
      ...(navigation && { navigation: navigation.map(resolveNavigation) }),
      documents: rows,
      links: admitted.links,
      diagnostics: [...admitted.diagnostics, ...sectionDiagnostics],
    };
  }

  return {
    id: project, entry, includes: map => members.has(map),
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
        const map = sketchFilename(name);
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
        const member = memberFor(map);
        if (target === 'source') {
          if (check) await check();
          if (!member.document.sourcePath) throw new DocumentError('DOCUMENT_MISSING', 'No authored source file is bound to this map.');
          const verified = await resolveSafeSourceFile(projectRoot.path, member.document.sourcePath);
          if (!verified) throw new DocumentError('DOCUMENT_MISSING', 'The authored source file is unavailable.');
          return [verified];
        }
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
