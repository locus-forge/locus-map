import { constants, promises as fs } from 'node:fs';
import path from 'node:path';
import { BUNDLE_LIMITS } from '../../src/bundle/safety.js';
import { openStableDocumentFile } from '../../src/bundle/localDocument.mjs';
import { hasHtmlOriginal } from '../../src/contract/readingMaterials.js';
import { isPortablePath } from '../../src/contract/safety.js';

import { findZed, openInZed } from './zed.mjs';
const unavailable = 'The original file is unavailable under the declared source root.';
const isHtmlPath = value => isPortablePath(value) && /\.html?$/iu.test(value);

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

function declaredHtmlCitations(model) {
  const entries = [];
  const seenSources = new Set();
  for (const element of [...(model.nodes ?? []), ...(model.edges ?? [])]) {
    for (const source of element?.sources ?? []) {
      if (isHtmlPath(source) && !seenSources.has(source)) {
        seenSources.add(source);
        entries.push(['source', source, source]);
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
      Array.isArray(element?.sources) && element.sources.includes(expectedPath));
  }
  if (kind === 'evidence') {
    if (!referencedEvidenceIds(model).has(id)) return false;
    const record = model.evidence && Object.hasOwn(model.evidence, id) ? model.evidence[id] : null;
    return Boolean(record?.state === 'available' && record.source?.path === expectedPath);
  }
  return false;
}

export async function originalMaterials(sourceRoot, expectedIdentity) {
  if (!sourceRoot) return null;
  const root = expectedIdentity === undefined ? await fs.realpath(sourceRoot).catch(() => null) : sourceRoot;
  const stat = root && await fs.lstat(root).catch(() => null);
  const identity = stat?.isDirectory() && `${stat.dev}:${stat.ino}`;
  const projectRoot = identity && (expectedIdentity === undefined || identity === expectedIdentity) && { path: root, identity };
  const editor = await findZed();
  const noEditor = 'The Zed command is unavailable on the viewer host.';

  async function locate(file) {
    if (!projectRoot) return { reason: 'The declared source root is unavailable. Restart the viewer with its repository directory.' };
    if (!isPortablePath(file?.sourcePath) || !['markdown', 'report', 'original', 'canvas'].includes(file.kind)) {
      return { reason: unavailable };
    }
    const candidate = path.join(root, file.sourcePath);
    try {
      // Only an ordinary original beneath the declared root can leave the viewer.
      const current = await fs.stat(root);
      if (`${current.dev}:${current.ino}` !== projectRoot.identity || await fs.realpath(candidate) !== candidate) return { reason: unavailable };
      const info = await fs.stat(candidate);
      if (!info.isFile()) return { reason: unavailable };
      await fs.access(candidate, constants.R_OK);
      return { path: candidate, browserReadable: info.nlink === 1 && info.size <= BUNDLE_LIMITS.bundleBytes };
    } catch { return { reason: unavailable }; }
  }

  return {
    async describe(snapshot, htmlServer, projectName) {
      const files = Object.entries(snapshot.bundle.model.reading?.files ?? {}).filter(([, file]) => file.sourcePath);
      const located = await Promise.all(files.map(async ([id, file]) => ({ id, file, target: await locate(file) })));
      const originals = Object.fromEntries(located.map(({ id, target }) => [id, target.reason || (editor ? 'available' : noEditor)]));
      const htmlEntries = located
        .filter(({ file, target }) => target.browserReadable && hasHtmlOriginal(file))
        .map(({ id, file }) => ['file', id, file.sourcePath]);
      if (htmlServer) {
        const citationLocateCache = new Map();
        const locateHtmlPath = sourcePath => {
          if (!citationLocateCache.has(sourcePath)) {
            citationLocateCache.set(sourcePath, locate({ kind: 'original', sourcePath }));
          }
          return citationLocateCache.get(sourcePath);
        };
        for (const [kind, id, sourcePath] of declaredHtmlCitations(snapshot.bundle.model)) {
          const target = await locateHtmlPath(sourcePath);
          if (target.browserReadable) htmlEntries.push([kind, id, sourcePath]);
        }
      }
      return { ...snapshot, originals, ...(htmlServer && {
        originalHtmlUrls: htmlServer.links(snapshot.map, htmlEntries, snapshot.project, projectName),
      }) };
    },
    async readHtml(snapshot, kind, id, expectedPath) {
      if (!projectRoot || !isPortablePath(expectedPath) || !isAssignedHtml(snapshot, kind, id, expectedPath)) return null;
      const original = await openStableDocumentFile({ filePath: path.join(root, expectedPath), projectRoot });
      return (await original.read()).text;
    },
    async open(snapshot, id, expectedPath) {
      const file = assigned(snapshot, id, expectedPath);
      if (!file) return { reason: unavailable };
      if (!editor) return { reason: noEditor };
      const target = await locate(file);
      if (target.reason) return target;
      try {
        await openInZed(editor, [target.path]);
        return { opened: true };
      } catch { return { reason: 'Zed could not open the original file.' }; }
    },
  };
}
