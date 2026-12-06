import { constants, promises as fs } from 'node:fs';
import path from 'node:path';
import { BUNDLE_LIMITS } from '../../src/bundle/safety.js';
import { openStableDocumentFile } from '../../src/bundle/localDocument.mjs';
import { hasHtmlOriginal } from '../../src/contract/readingMaterials.js';
import { isPortablePath } from '../../src/contract/safety.js';

import { findZed, openInZed } from './zed.mjs';
const unavailable = 'The original file is unavailable under the declared source root.';

function assigned(snapshot, id, expectedPath) {
  const files = snapshot.bundle.model.reading?.files;
  return files && Object.hasOwn(files, id) && files[id].sourcePath === expectedPath ? files[id] : null;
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
    async describe(snapshot, reports) {
      const files = Object.entries(snapshot.bundle.model.reading?.files ?? {}).filter(([, file]) => file.sourcePath);
      const located = await Promise.all(files.map(async ([id, file]) => ({ id, file, target: await locate(file) })));
      const originals = Object.fromEntries(located.map(({ id, target }) => [id, target.reason || (editor ? 'available' : noEditor)]));
      const html = located.filter(({ file, target }) => target.browserReadable && hasHtmlOriginal(file));
      return { ...snapshot, originals, ...(reports && {
        originalReports: reports.links(snapshot.map, html.map(({ id, file }) => [id, file.sourcePath]), snapshot.project),
      }) };
    },
    async readHtml(snapshot, id, expectedPath) {
      const file = assigned(snapshot, id, expectedPath);
      if (!projectRoot || !hasHtmlOriginal(file) || !isPortablePath(expectedPath)) return null;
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
