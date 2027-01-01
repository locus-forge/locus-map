import { constants, promises as fs } from 'node:fs';
import path from 'node:path';
import { BUNDLE_LIMITS } from '../../src/bundle/safety.js';
import { openStableDocumentFile } from '../../src/bundle/localDocument.mjs';
import { hasHtmlOriginal, isLinkedMarkdown, readingLimits } from '../../src/contract/readingMaterials.js';
import { citationFilePath, isPortablePath } from '../../src/contract/safety.js';

import { findHostApps, openInEditor, openInFileManager } from './host-apps.mjs';
const unavailable = 'The original file is unavailable under the declared source root.';
const notFound = 'File not found under the declared source root (unavailable).';
const unreadable = 'Permission denied reading the original file under the declared source root (unavailable).';
const isHtmlPath = value => isPortablePath(value) && /\.html?$/iu.test(value);

async function verifyRootIdentity(projectRoot) {
  if (!projectRoot) return false;
  try {
    const stat = await fs.lstat(projectRoot.path);
    return !stat.isSymbolicLink() && stat.isDirectory() && `${stat.dev}:${stat.ino}` === projectRoot.identity;
  } catch {
    return false;
  }
}

async function isInsideRegularParents(projectRoot, candidate) {
  if (!await verifyRootIdentity(projectRoot)) return false;
  const root = projectRoot.path;
  let current = path.dirname(candidate);
  while (current !== root) {
    const relative = path.relative(root, current);
    if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
      return false;
    }
    try {
      const stat = await fs.lstat(current);
      if (stat.isSymbolicLink() || !stat.isDirectory()) return false;
    } catch (error) {
      if (error?.code !== 'ENOENT' && error?.code !== 'ENOTDIR') return false;
    }
    current = path.dirname(current);
  }
  return true;
}

function assigned(snapshot, id, expectedPath) {
  const files = snapshot.bundle.model.reading?.files;
  return files && Object.hasOwn(files, id) && files[id].sourcePath === expectedPath ? files[id] : null;
}

function referencedEvidenceIds(model) {
  const ids = new Set();
  for (const element of [...(model.nodes ?? []), ...(model.edges ?? [])]) {
    for (const id of element?.evidence ?? []) {
      if (typeof id === 'string' && id) ids.add(id);
    }
  }
  return ids;
}

function declaredSourcePaths(snapshot, limit = 512) {
  const model = snapshot?.bundle?.model;
  const paths = new Set();
  if (!model) return paths;
  const add = value => {
    const filePath = citationFilePath(value);
    if (filePath && paths.size < limit) paths.add(filePath);
  };
  for (const node of model.nodes ?? []) {
    if (Array.isArray(node?.sources)) for (const source of node.sources) add(source);
    if (Array.isArray(node?.adrs)) {
      for (const adr of node.adrs) {
        if (typeof adr?.sourcePath === 'string' && isPortablePath(adr.sourcePath) && paths.size < limit) {
          paths.add(adr.sourcePath);
        }
      }
    }
  }
  for (const edge of model.edges ?? []) {
    if (Array.isArray(edge?.sources)) for (const source of edge.sources) add(source);
  }
  const referenced = referencedEvidenceIds(model);
  for (const id of referenced) {
    const record = model.evidence && Object.hasOwn(model.evidence, id) ? model.evidence[id] : null;
    if (record?.state === 'available') add(record.source?.path);
  }
  return paths;
}

function isDeclaredSourcePath(snapshot, expectedPath) {
  const model = snapshot?.bundle?.model;
  const resolved = citationFilePath(expectedPath);
  if (!model || !resolved) return false;
  for (const element of [...(model.nodes ?? []), ...(model.edges ?? [])]) {
    if (Array.isArray(element?.sources) && element.sources.some(source => citationFilePath(source) === resolved)) {
      return true;
    }
    if (Array.isArray(element?.adrs) && element.adrs.some(adr => adr?.sourcePath === resolved)) {
      return true;
    }
  }
  const referenced = referencedEvidenceIds(model);
  for (const id of referenced) {
    const record = model.evidence && Object.hasOwn(model.evidence, id) ? model.evidence[id] : null;
    if (record?.state === 'available' && record.source?.path === resolved) return true;
  }
  return false;
}

function declaredHtmlCitations(model) {
  const entries = [];
  const seenSources = new Set();
  for (const element of [...(model.nodes ?? []), ...(model.edges ?? [])]) {
    for (const source of element?.sources ?? []) {
      const filePath = citationFilePath(source);
      if (filePath && isHtmlPath(filePath) && !seenSources.has(filePath)) {
        seenSources.add(filePath);
        entries.push(['source', filePath, filePath]);
      }
    }
  }
  const referenced = referencedEvidenceIds(model);
  for (const id of referenced) {
    const record = model.evidence && Object.hasOwn(model.evidence, id) ? model.evidence[id] : null;
    if (record?.state === 'available' && isHtmlPath(record.source?.path)) {
      entries.push(['evidence', id, record.source.path]);
    }
  }
  return entries;
}

function isAssignedHtml(snapshot, kind, id, expectedPath) {
  if (kind === 'file') {
    const file = assigned(snapshot, id, expectedPath);
    return Boolean(file && hasHtmlOriginal(file));
  }
  if (!isHtmlPath(expectedPath)) return false;
  const model = snapshot.bundle.model;
  if (kind === 'source') {
    return id === expectedPath && [...(model.nodes ?? []), ...(model.edges ?? [])].some(element =>
      Array.isArray(element?.sources) && element.sources.some(source => citationFilePath(source) === expectedPath));
  }
  if (kind === 'evidence') {
    if (!referencedEvidenceIds(model).has(id)) return false;
    const record = model.evidence && Object.hasOwn(model.evidence, id) ? model.evidence[id] : null;
    return Boolean(record?.state === 'available' && record.source?.path === expectedPath);
  }
  return false;
}

export async function originalMaterials(sourceRoot, expectedIdentity, hostApps) {
  if (!sourceRoot) return null;
  const root = expectedIdentity === undefined ? await fs.realpath(sourceRoot).catch(() => null) : sourceRoot;
  const stat = root && await fs.lstat(root).catch(() => null);
  const identity = stat?.isDirectory() && `${stat.dev}:${stat.ino}`;
  const projectRoot = identity && (expectedIdentity === undefined || identity === expectedIdentity) && { path: root, identity };
  const apps = hostApps ?? await findHostApps();
  const { fileManager } = apps;
  const noEditor = 'The editor is unavailable on the viewer host.';
  const editorStatus = apps.choices.some(choice => choice.available) ? 'available' : noEditor;
  const noFileManager = 'The file manager command is unavailable on the viewer host.';
  const noSourceRoot = 'The declared source root is unavailable. Restart the viewer with its repository directory.';

  async function locatePath(sourcePath) {
    if (!await verifyRootIdentity(projectRoot)) return { code: 'SOURCE_ROOT_UNAVAILABLE', reason: noSourceRoot };
    if (!isPortablePath(sourcePath)) return { reason: unavailable };
    const candidate = path.join(root, sourcePath);
    try {
      // Only an ordinary original beneath the declared root can leave the viewer.
      const info = await fs.lstat(candidate);
      if (!info.isFile() || info.nlink !== 1) return { reason: unavailable };
      if (await fs.realpath(candidate) !== candidate) return { reason: unavailable };
      await fs.access(candidate, constants.R_OK);
      if (!await verifyRootIdentity(projectRoot)) return { code: 'SOURCE_ROOT_UNAVAILABLE', reason: noSourceRoot };
      const browserReadable = info.size <= BUNDLE_LIMITS.bundleBytes;
      return {
        path: candidate,
        size: info.size,
        browserReadable,
        ...(!browserReadable ? { htmlUnavailableReason: 'This HTML file exceeds the 24 MiB viewer limit.' } : {}),
      };
    } catch (error) {
      if (!await verifyRootIdentity(projectRoot)) return { code: 'SOURCE_ROOT_UNAVAILABLE', reason: noSourceRoot };
      if ((error?.code === 'ENOENT' || error?.code === 'ENOTDIR') && await isInsideRegularParents(projectRoot, candidate)) {
        return { code: 'FILE_NOT_FOUND', reason: notFound };
      }
      if ((error?.code === 'EACCES' || error?.code === 'EPERM') && await isInsideRegularParents(projectRoot, candidate)) {
        return { code: 'FILE_UNREADABLE', reason: unreadable };
      }
      return { reason: unavailable };
    }
  }

  async function locate(file) {
    if (!projectRoot) return { code: 'SOURCE_ROOT_UNAVAILABLE', reason: noSourceRoot };
    if (!isPortablePath(file?.sourcePath) || !['markdown', 'report', 'original', 'canvas'].includes(file.kind)) {
      return { reason: unavailable };
    }
    return locatePath(file.sourcePath);
  }

  async function readMarkdownText(candidate) {
    try {
      const original = await openStableDocumentFile({
        filePath: candidate, projectRoot, maxBytes: readingLimits.text * 4,
      });
      const { text } = await original.read();
      return text.length <= readingLimits.text
        ? { text }
        : { code: 'INVALID_DOCUMENT', reason: 'This Markdown exceeds the reader size limit.' };
    } catch (error) {
      if (!await verifyRootIdentity(projectRoot)) return { code: 'SOURCE_ROOT_UNAVAILABLE', reason: noSourceRoot };
      if (error?.code === 'INVALID_DOCUMENT') return { code: 'INVALID_DOCUMENT', reason: error.message };
      if (error?.code === 'DOCUMENT_CHANGED') return { code: 'DOCUMENT_CHANGED', reason: error.message };
      if ((error?.code === 'ENOENT' || error?.code === 'ENOTDIR') && await isInsideRegularParents(projectRoot, candidate)) {
        return { code: 'FILE_NOT_FOUND', reason: notFound };
      }
      if ((error?.code === 'EACCES' || error?.code === 'EPERM') && await isInsideRegularParents(projectRoot, candidate)) {
        return { code: 'FILE_UNREADABLE', reason: unreadable };
      }
      return { reason: unavailable };
    }
  }

  async function launchTarget(target, mode, line) {
    if (mode === 'reveal') {
      if (!fileManager) return { reason: noFileManager };
      if (target.reason) return target;
      try {
        await openInFileManager(fileManager, target.path, { kind: 'file' });
        return { opened: true };
      } catch { return { reason: `${fileManager.name} could not open the file folder.` }; }
    }
    const editor = apps.editor(mode);
    if (!editor) return { reason: noEditor };
    if (target.reason) return target;
    try {
      await openInEditor(editor, [target.path], { line });
      return { opened: true };
    } catch { return { reason: `${editor.name} could not open the original file.` }; }
  }

  return {
    async describe(snapshot, htmlServer, projectName, { includeHostActions = true } = {}) {
      const files = Object.entries(snapshot.bundle.model.reading?.files ?? {}).filter(([, file]) => file.sourcePath);
      const located = await Promise.all(files.map(async ([id, file]) => ({ id, file, target: await locate(file) })));
      const htmlEntries = [];
      const htmlMetaEntries = [];
      const htmlMetaFor = target => {
        if (target.browserReadable) return { size: target.size };
        if (!includeHostActions) return { reason: unavailable };
        if (target.htmlUnavailableReason) return { size: target.size, reason: target.htmlUnavailableReason };
        return { reason: target.reason || unavailable };
      };
      if (htmlServer) {
        for (const { id, file, target } of located) {
          if (!hasHtmlOriginal(file)) continue;
          if (target.browserReadable) htmlEntries.push(['file', id, file.sourcePath]);
          htmlMetaEntries.push([`file:${id}`, htmlMetaFor(target)]);
        }
      }
      const sourceLocateCache = new Map();
      const cachedLocatePath = sourcePath => {
        if (!sourceLocateCache.has(sourcePath)) {
          sourceLocateCache.set(sourcePath, locatePath(sourcePath));
        }
        return sourceLocateCache.get(sourcePath);
      };
      if (htmlServer) {
        for (const [kind, id, sourcePath] of declaredHtmlCitations(snapshot.bundle.model)) {
          const target = await cachedLocatePath(sourcePath);
          if (target.browserReadable) htmlEntries.push([kind, id, sourcePath]);
          htmlMetaEntries.push([`${kind}:${id}`, htmlMetaFor(target)]);
        }
      }
      const originalHtmlMeta = Object.fromEntries(htmlMetaEntries);
      const originalHtmlFrameUrls = typeof htmlServer?.frameLinks === 'function'
        ? htmlServer.frameLinks(snapshot.map, htmlEntries, snapshot.project, projectName)
        : undefined;
      const htmlFields = htmlServer
        ? {
          originalHtmlUrls: htmlServer.links(snapshot.map, htmlEntries, snapshot.project, projectName),
          ...(originalHtmlFrameUrls ? { originalHtmlFrameUrls } : {}),
          ...(htmlMetaEntries.length ? { originalHtmlMeta } : {}),
        }
        : {};
      if (!includeHostActions) {
        return { ...snapshot, ...htmlFields };
      }
      // A suffix match would also hide aliases in other topics. Compare the two
      // path bases here, where the source root and the saved document are known.
      const documentPath = snapshot.documentPath ?? snapshot.path;
      const topicDir = projectRoot && documentPath ? path.dirname(documentPath) : undefined;
      const colocatedMaterialIds = topicDir && files
        .filter(([, file]) => file.kind !== 'original' && file.name
          && path.join(topicDir, file.name) === path.join(projectRoot.path, file.sourcePath))
        .map(([id]) => id);
      const originals = Object.fromEntries(located.map(({ id, target }) => [id, target.reason || editorStatus]));
      const originalReveals = Object.fromEntries(located.map(({ id, target }) => [id, target.reason || (fileManager ? 'available' : noFileManager)]));
      const sources = [...declaredSourcePaths(snapshot)];
      const locatedSources = await Promise.all(sources.map(async sourcePath => ({ sourcePath, target: await cachedLocatePath(sourcePath) })));
      const sourceFiles = Object.fromEntries(locatedSources.map(({ sourcePath, target }) => [sourcePath, {
        editor: target.reason || editorStatus,
        reveal: target.reason || (fileManager ? 'available' : noFileManager),
      }]));
      const sourceActions = sources.length
        ? {
          editor: !projectRoot ? noSourceRoot : editorStatus,
          reveal: !projectRoot ? noSourceRoot : (fileManager ? 'available' : noFileManager),
        }
        : undefined;
      return {
        ...snapshot,
        originals,
        ...((files.length || sources.length) && { editors: apps.choices }),
        ...(files.length ? { originalReveals, colocatedMaterialIds } : {}),
        ...(sources.length ? { sourceFiles, sourceActions } : {}),
        ...((files.length || sources.length) && fileManager ? { fileManagerName: fileManager.name } : {}),
        ...htmlFields,
      };
    },
    async readHtml(snapshot, kind, id, expectedPath) {
      if (!projectRoot || !isPortablePath(expectedPath) || !isAssignedHtml(snapshot, kind, id, expectedPath)) return null;
      const original = await openStableDocumentFile({ filePath: path.join(root, expectedPath), projectRoot });
      return (await original.read()).text;
    },
    async readMarkdown(snapshot, id, expectedPath) {
      if (!await verifyRootIdentity(projectRoot)) return { code: 'SOURCE_ROOT_UNAVAILABLE', reason: noSourceRoot };
      if (!isLinkedMarkdown(assigned(snapshot, id, expectedPath))) return { reason: unavailable };
      return readMarkdownText(path.join(root, expectedPath));
    },
    async open(snapshot, id, expectedPath, { mode = 'zed', line } = {}) {
      const file = assigned(snapshot, id, expectedPath);
      if (!file) return { reason: unavailable };
      if (mode === 'reveal' && !fileManager) return { reason: noFileManager };
      if (mode !== 'reveal' && !apps.editor(mode)) return { reason: noEditor };
      const target = await locate(file);
      if (target.reason) return target;
      if (line !== undefined) {
        if (mode === 'reveal' || (file.kind !== 'markdown' && !isLinkedMarkdown(file))
          || !Number.isSafeInteger(line) || line < 1) return { reason: 'Invalid Markdown line.' };
        const original = await readMarkdownText(target.path);
        if (original.reason) return original;
        if (line > original.text.split(/\r\n?|\n/u).length) {
          return { reason: 'The selected line is outside the original Markdown file. Reload the document.' };
        }
      }
      return launchTarget(target, mode, line);
    },
    async openSource(snapshot, expectedPath, { mode = 'zed' } = {}) {
      const resolvedPath = citationFilePath(expectedPath);
      if (!resolvedPath || !isDeclaredSourcePath(snapshot, resolvedPath)) return { reason: unavailable };
      if (mode === 'reveal' && !fileManager) return { reason: noFileManager };
      if (mode !== 'reveal' && !apps.editor(mode)) return { reason: noEditor };
      const target = await locatePath(resolvedPath);
      return launchTarget(target, mode);
    },
  };
}
