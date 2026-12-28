export const MAX_TOPIC_DEPTH = 8;

const IGNORED_LIBRARY_DIRECTORIES = new Set([
  'archive', 'artifacts', 'builds', 'materials', 'source', 'helpers', 'data',
  'preflight', 'viewer-check', '__pycache__', 'node_modules',
]);

/** Directories skipped before recursing during library discovery and refused as sketch path segments. */
export const isIgnoredLibraryDirectory = name => typeof name === 'string'
  && (IGNORED_LIBRARY_DIRECTORIES.has(name.toLowerCase()) || /^build-\d+$/iu.test(name));

const isReserved = path => /^main(?:\/|$)/u.test(path) || /(?:^|\/)drafts(?:\/|$)/iu.test(path);

// Validate parent relationships once. Contents follows the disk, while
// the main-page author can organize the snapshot by the declared parents.
export function topicFolders(documents, sections, isPage, { diagnostics = [], groupByParent = false } = {}) {
  const root = { name: '', fullPath: '', docs: [], subfolders: [] };
  const folders = new Map([['', root]]);
  const physicalParents = new Map();
  for (const doc of documents) {
    const parts = (doc.relativePath ?? doc.path ?? doc.id).split('/');
    parts.pop();
    let folder = root;
    for (const name of parts) {
      const fullPath = folder === root ? name : `${folder.fullPath}/${name}`;
      if (!folders.has(fullPath)) {
        const child = { name, fullPath, docs: [], subfolders: [] };
        folders.set(fullPath, child);
        physicalParents.set(child, folder);
      }
      folder = folders.get(fullPath);
    }
    folder.docs.push(doc);
  }

  const parents = new Map();
  const eligible = node => node?.docs.some(isPage) && !isReserved(node.fullPath);
  for (const { folder, parent } of sections) {
    if (!parent) continue;
    const child = folders.get(folder);
    const target = folders.get(parent);
    if (eligible(child) && eligible(target)) {
      parents.set(child, target);
    } else {
      diagnostics.push({ code: 'INVALID_TOPIC_PARENT', folder,
        message: `Cannot group "${folder}" under "${parent}". Both folders need an available topic page outside main and drafts.` });
    }
  }

  // Check the complete graph first. A declared edge can form a cycle with
  // normal folder nesting, even when no other section declares a parent.
  if (parents.size) {
    for (const folder of folders.values()) {
      // Draft variants follow their topic and are absent from author snapshots.
      if (isReserved(folder.fullPath)) continue;
      const seen = new Set();
      let cursor = folder;
      while (cursor !== root && !seen.has(cursor)) {
        seen.add(cursor);
        cursor = parents.get(cursor) ?? physicalParents.get(cursor);
      }
      if (cursor !== root || seen.size > MAX_TOPIC_DEPTH) {
        const reason = cursor !== root ? 'a cycle' : `more than ${MAX_TOPIC_DEPTH} levels`;
        diagnostics.push({ code: 'INVALID_TOPIC_PARENT', folder: folder.fullPath,
          message: `Topic parents create ${reason} at "${folder.fullPath}". Using the folder hierarchy.` });
        parents.clear();
        break;
      }
    }
  }
  for (const [folder, physicalParent] of physicalParents) {
    const declared = parents.get(folder);
    if (declared) folder.declaredParent = declared.fullPath;
    const parent = groupByParent && declared ? declared : physicalParent;
    parent.subfolders.push(folder);
  }
  return root;
}
