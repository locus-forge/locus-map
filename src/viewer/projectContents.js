import { topicFolders } from '../bundle/topicFolders.js';
import { pageKey, unbuiltView } from './projectNavigation.js';

export { pageKey, unbuiltView };

const addressKey = ({ map, view, node }) => JSON.stringify([map, view, node]);
const visibleTitle = title => title.trim().replace(/\s+/gu, ' ');
const docDir = relativePath => {
  const index = (relativePath ?? '').lastIndexOf('/');
  return index === -1 ? '' : relativePath.slice(0, index);
};
const docStem = relativePath => {
  const base = relativePath.split('/').at(-1) ?? relativePath;
  if (base.endsWith('.locus-map.json')) return base.slice(0, -'.locus-map.json'.length);
  if (base.toLowerCase().endsWith('.excalidraw')) return base.slice(0, -'.excalidraw'.length);
  return base;
};
const isDraftPath = relativePath => /(?:^|\/)drafts\//i.test(relativePath ?? '');
const isReservedMainMap = map => map === 'main/main.locus-map.json' || map === 'main/main.excalidraw';
const isPageDoc = doc => doc.status === 'unbuilt' || (doc.status === 'available' && Boolean(doc.views?.length));

function defaultFolderEntry(node, folderName = node.name) {
  const pages = node.docs.filter(isPageDoc);
  if (!pages.length) return null;
  const namesake = folderName ? pages.find(doc => docStem(doc.relativePath ?? doc.id) === folderName) : null;
  const preferred = namesake
    ?? pages.find(doc => doc.status === 'available' && doc.kind !== 'sketch')
    ?? pages.find(doc => doc.status === 'available')
    ?? pages[0];
  if (!preferred) return null;
  return preferred.status === 'unbuilt'
    ? { map: preferred.id, view: unbuiltView }
    : { map: preferred.id, view: preferred.views[0].id };
}

function sortChildEntries(entries, order) {
  const rank = new Map((order ?? []).map((name, index) => [name, index]));
  const explicitRank = entry => {
    if (rank.has(entry.sortKey)) return rank.get(entry.sortKey);
    if (rank.has(entry.originSegment)) return rank.get(entry.originSegment);
    return Infinity;
  };
  return [...entries].sort((a, b) => {
    if (Boolean(a.isPinnedMain) !== Boolean(b.isPinnedMain)) return a.isPinnedMain ? -1 : 1;
    if (a.isDraft !== b.isDraft) return a.isDraft ? 1 : -1;
    const aRank = explicitRank(a);
    const bRank = explicitRank(b);
    if (aRank !== bRank) return aRank - bRank;
    if (a.originSegment !== b.originSegment) return a.originSegment < b.originSegment ? -1 : 1;
    if (a.kind !== b.kind) return a.kind === 'doc' ? -1 : 1;
    if (a.subIndex !== b.subIndex) return a.subIndex - b.subIndex;
    if (a.sortKey !== b.sortKey) return a.sortKey < b.sortKey ? -1 : 1;
    if (a.row.map !== b.row.map) return a.row.map < b.row.map ? -1 : 1;
    return a.row.view < b.row.view ? -1 : Number(a.row.view > b.row.view);
  });
}

function documentRows(doc, seen, { includeRoot = true, isDraft = false } = {}) {
  const out = [];
  if (doc.status === 'unbuilt') {
    const target = { map: doc.id, view: unbuiltView };
    const key = addressKey(target);
    if (seen.has(key)) return out;
    seen.add(key);
    const row = {
      ...target,
      title: doc.title?.trim() || docStem(doc.relativePath ?? doc.id),
      available: true,
      unbuilt: true,
      depth: 0,
      ...(isDraft && { isDraft: true }),
      diagnostic: doc.diagnostic?.message ?? doc.message ?? 'Topic source has not been built yet.',
    };
    out.push(row);
    return out;
  }
  if (doc.status !== 'available') return out;
  const views = doc.views ?? [];
  if (!views.length) return out;
  const first = views[0];
  const firstTarget = { map: doc.id, view: first.id };
  const firstKey = addressKey(firstTarget);
  const extraViews = views.slice(1).filter(view => !seen.has(addressKey({ map: doc.id, view: view.id })));

  if (includeRoot && !seen.has(firstKey)) {
    seen.add(firstKey);
    const rootItem = {
      ...firstTarget,
      title: doc.title?.trim() || first.title,
      available: true,
      depth: 0,
      ...(isDraft && { isDraft: true }),
    };
    if (extraViews.length) {
      rootItem.children = extraViews.map(view => {
        const target = { map: doc.id, view: view.id };
        seen.add(addressKey(target));
        return {
          ...target,
          title: view.title,
          available: true,
          depth: Math.max(0, (view.depth || 1) - 1),
          ...(isDraft && { isDraft: true }),
        };
      });
    }
    out.push(rootItem);
  } else {
    for (const view of views) {
      const target = { map: doc.id, view: view.id };
      const key = addressKey(target);
      if (!seen.has(key)) {
        seen.add(key);
        out.push({
          ...target,
          title: view.title,
          available: true,
          depth: Math.max(0, (view.depth || 1) - 1),
          ...(isDraft && { isDraft: true }),
        });
      }
    }
  }
  return out;
}

// Keep the immediate folder visible. Extend only captions that would still
// identify more than one page, including repeated views inside a single file.
function distinguishPages(group, directories) {
  if (group.length < 2) return;
  const byFolder = new Map();
  for (const item of group) {
    item.disambiguator = item.caption;
    if (!byFolder.has(item.folderLabel)) byFolder.set(item.folderLabel, []);
    byFolder.get(item.folderLabel).push(item);
  }
  for (const matches of byFolder.values()) {
    if (matches.length < 2) continue;
    const viewsPerMap = new Map();
    for (const { map } of matches) viewsPerMap.set(map, (viewsPerMap.get(map) ?? 0) + 1);
    const folders = new Set([...viewsPerMap.keys()].map(map => directories.get(map)));
    const needsId = folders.size < viewsPerMap.size;
    // A scoped root has no relative directory. Include it on both sides of a name collision.
    const prefix = folders.has('') ? matches[0].folderLabel ?? '' : '';
    for (const item of matches) {
      const dir = directories.get(item.map);
      const folder = dir ? `${dir}/` : '';
      const path = prefix + (item.sourcePath || (needsId ? docStem(item.map) : folder));
      const label = viewsPerMap.size === 1 ? item.caption : path;
      if (viewsPerMap.get(item.map) > 1 || needsId) {
        item.disambiguator = [label, item.view].filter(Boolean).join(' · ');
        item.viewDescription = `Document: ${path || item.map} (view: ${item.view})`;
      } else {
        item.disambiguator = label;
      }
    }
  }
}

function collectDiagnostics(catalog) {
  const diagnostics = [];
  const seen = new Set();
  const add = ({ code, folder = '', title, path, message, root = false }) => {
    const text = message?.trim();
    if (!text) return;
    const key = JSON.stringify([code ?? '', folder, text]);
    if (seen.has(key)) return;
    seen.add(key);
    diagnostics.push({
      ...(code && { code }),
      ...(folder && { folder }),
      ...(title && { title }),
      ...(path && { path }),
      root,
      message: text,
    });
  };

  // Root-level and unscoped non-link catalog diagnostics first (e.g. SOURCE_ROOT_REQUIRED, manifest errors).
  for (const item of catalog.diagnostics ?? []) {
    if (item.folder === '' || (item.folder === undefined && !item.from)) {
      add({ code: item.code, folder: '', message: item.message, root: true });
    }
  }
  // Folder-scoped catalog diagnostics, including missing [topics."..."] folders and competing primary files.
  for (const item of catalog.diagnostics ?? []) {
    if (item.folder) {
      add({ code: item.code, folder: item.folder, message: item.message, root: false });
    }
  }
  // Unavailable documents (broken JSON, competing primary files not already listed above).
  for (const doc of catalog.documents ?? []) {
    if (doc.status !== 'unavailable') continue;
    const rel = doc.relativePath ?? doc.id;
    const folder = docDir(rel);
    add({
      code: doc.diagnostic?.code,
      folder,
      title: doc.title?.trim() || docStem(rel),
      path: rel,
      message: doc.diagnostic?.message ?? doc.message ?? 'Document unavailable',
      root: false,
    });
  }
  return diagnostics;
}

// Derive the rail, diagnostics, locations, and real-ancestor breadcrumbs from the admitted catalog.
// Every Contents row maps 1:1 to a real page (built map view, sketch, or unbuilt source topic).
// Cardless folders and drafts/ wrappers are flattened while preserving sibling grouping order;
// manifest titles, entries and sibling ordering do not change physical folder placement.
export function projectContents(catalog) {
  const locations = new Map();
  const breadcrumbs = new Map();
  const isDraft = new Set();
  const documents = new Map((catalog.documents ?? []).map(doc => [doc.id, doc]));
  const sectionsByFolder = new Map((catalog.sections ?? []).map(section => [section.folder ?? '', section]));
  const rootLabel = catalog.library?.folder ?? catalog.folder ?? '.locus-map';
  const diagnostics = collectDiagnostics(catalog);
  const seen = new Set();
  const pagesByFolder = new Map();
  const directories = new Map();

  const tree = topicFolders(catalog.documents ?? [], catalog.sections ?? [],
    doc => isPageDoc(doc) && !doc.pinUnavailable && !doc.pinConflict, { diagnostics });
  for (const doc of catalog.documents ?? []) {
    const rel = doc.relativePath ?? doc.id;
    if (isDraftPath(rel)) isDraft.add(doc.id);
    const folder = docDir(rel);
    directories.set(doc.id, folder);
    locations.set(doc.id, folder ? `${rootLabel}/${folder}` : rootLabel);
  }

  const scopedRoot = Boolean(catalog.library?.scoped);

  function buildFolder(node, inDrafts) {
    const section = sectionsByFolder.get(node.fullPath);
    const isRoot = !node.fullPath;
    const isDraftFolder = node.name.toLowerCase() === 'drafts';
    const draftScope = inDrafts || isDraftFolder;
    const folderName = isRoot ? (scopedRoot ? rootLabel : '') : node.name;
    const ownedDocIds = new Set(node.docs.map(doc => doc.id));

    // Tree parent ownership comes strictly from a page physically owned by this directory
    // (including a scoped topic root). A manifest entry pointing at a descendant remains a
    // navigation destination without reparenting unrelated sibling folders beneath it, and a
    // stale manifest entry.view falls back to the directory's valid namesake page while
    // retaining the manifest diagnostic.
    const isValidOwnedEntry = candidate => {
      if (!candidate || !ownedDocIds.has(candidate.map) || seen.has(addressKey(candidate))) return false;
      const member = documents.get(candidate.map);
      if (!member) return false;
      return (member.status === 'available' && Boolean(member.views?.some(view => view.id === candidate.view)))
        || (member.status === 'unbuilt' && candidate.view === unbuiltView);
    };
    const declaredOwnedEntry = !section?.rootUnavailable && isValidOwnedEntry(section?.entry)
      ? section.entry
      : null;
    const fallbackOwnedEntry = defaultFolderEntry(node, folderName);
    const validEntry = (isRoot && !scopedRoot) || isDraftFolder
      ? null
      : (declaredOwnedEntry ?? (isValidOwnedEntry(fallbackOwnedEntry) ? fallbackOwnedEntry : null));
    const entryMember = validEntry ? documents.get(validEntry.map) : null;

    let primaryRow = null;
    let extraViewRows = [];
    if (validEntry) {
      seen.add(addressKey(validEntry));
      const isEntryUnbuilt = entryMember.status === 'unbuilt';
      const entryView = !isEntryUnbuilt && entryMember.views.find(view => view.id === validEntry.view);
      const isBuiltReservedMain = !scopedRoot && !draftScope && node.fullPath === 'main'
        && !isEntryUnbuilt && isReservedMainMap(validEntry.map);
      const sectionTitle = section?.title?.trim();
      const modelTitle = entryMember.title?.trim() || entryView?.title?.trim();
      const rowTitle = (isBuiltReservedMain && sectionTitle?.toLowerCase() === 'main' && modelTitle)
        ? modelTitle
        : (sectionTitle || modelTitle || folderName);
      primaryRow = {
        map: validEntry.map,
        view: validEntry.view,
        ...(node.declaredParent && { declaredParent: node.declaredParent }),
        title: rowTitle,
        available: true,
        depth: 0,
        ...(draftScope && { isDraft: true }),
        ...(isEntryUnbuilt && {
          unbuilt: true,
          diagnostic: entryMember.diagnostic?.message ?? entryMember.message ?? 'Topic source has not been built yet.',
        }),
      };
      pagesByFolder.set(node.fullPath, primaryRow);
      if (!isEntryUnbuilt) {
        extraViewRows = documentRows(entryMember, seen, { includeRoot: false, isDraft: draftScope });
      }
    }

    const childEntries = [];
    for (const doc of node.docs) {
      if (validEntry && doc.id === validEntry.map) continue;
      const docIsDraft = draftScope || isDraftPath(doc.relativePath ?? doc.id);
      const docRows = documentRows(doc, seen, { includeRoot: true, isDraft: docIsDraft });
      const stem = docStem(doc.relativePath ?? doc.id);
      docRows.forEach((row, idx) => {
        childEntries.push({
          row,
          sortKey: stem,
          originSegment: stem,
          subIndex: idx,
          isDraft: docIsDraft,
          kind: 'doc',
        });
      });
    }
    for (const subNode of node.subfolders) {
      const subName = subNode.name;
      const subEntries = buildFolder(subNode, draftScope);
      const subIsDraftDir = subName.toLowerCase() === 'drafts';
      subEntries.forEach((entry, idx) => {
        const liftedSortKey = entry.wasFlattened || subIsDraftDir
          ? `${subName}/${entry.sortKey}`
          : subName;
        const entryIsDraft = entry.isDraft || subIsDraftDir;
        const isPinnedMain = isRoot && !scopedRoot && !entryIsDraft && subName === 'main' && isReservedMainMap(entry.row.map);
        childEntries.push({
          row: isPinnedMain ? { ...entry.row, isMain: true } : entry.row,
          sortKey: liftedSortKey,
          originSegment: subName,
          subIndex: idx,
          isDraft: entryIsDraft,
          ...(isPinnedMain && { isPinnedMain: true }),
          kind: 'folder',
        });
      });
    }

    const sorted = sortChildEntries(childEntries, section?.order);
    if (isRoot) {
      if (primaryRow) {
        const children = [...extraViewRows, ...sorted.map(entry => entry.row)];
        if (children.length) primaryRow.children = children;
        return [primaryRow];
      }
      return sorted.map(entry => entry.row);
    }
    if (primaryRow) {
      const children = [...extraViewRows, ...sorted.map(entry => entry.row)];
      if (children.length) primaryRow.children = children;
      return [{
        row: primaryRow,
        sortKey: node.name,
        originSegment: node.name,
        subIndex: 0,
        isDraft: draftScope,
        kind: 'folder',
        wasFlattened: false,
      }];
    }
    return sorted.map(entry => ({ ...entry, wasFlattened: true }));
  }

  const rows = buildFolder(tree, false);

  const destinations = new Map();
  const rowByKey = new Map();
  const titleGroups = new Map();
  const initiallyCollapsed = new Set();
  let maxDepth = 1;

  function index(items, ancestors = [], ancestorTitles = []) {
    for (const item of items) {
      const key = pageKey(item);
      const dir = directories.get(item.map);
      const parts = dir ? dir.split('/') : [];
      const folder = parts.at(-1) || (catalog.library && rootLabel);
      if (folder) item.folderLabel = `${folder}/`;
      const sourcePath = documents.get(item.map).sourcePath;
      if (sourcePath) item.sourcePath = sourcePath;
      item.caption = (item.folderLabel ?? '') + (sourcePath?.split('/').at(-1) ?? '');
      // A directory without a page still contributes to the physical indent.
      // A view chain within one document retains its own relative levels.
      const parent = rowByKey.get(ancestors.at(-1));
      if (parent?.map === item.map) item.depth += parent.depth + 1;
      else item.depth = Math.max(0, parts.length - (scopedRoot ? 0 : 1));
      maxDepth = Math.max(maxDepth, item.depth);
      const trail = [...ancestorTitles, item.title];
      if (!breadcrumbs.has(item.map)) {
        breadcrumbs.set(item.map, trail.join(' › '));
      }
      rowByKey.set(key, item);
      const titleKey = visibleTitle(item.title);
      if (!titleGroups.has(titleKey)) titleGroups.set(titleKey, []);
      titleGroups.get(titleKey).push(item);
      if (!destinations.has(addressKey(item))) {
        destinations.set(addressKey(item), { item, ancestors });
      }
      if (item.children?.length) {
        if (catalog.library && ancestors.length > 0) {
          initiallyCollapsed.add(key);
        }
        index(item.children, [...ancestors, key], trail);
      }
    }
  }
  index(rows);
  for (const group of titleGroups.values()) distinguishPages(group, directories);

  // Ensure every document has a readable breadcrumb fallback.
  for (const doc of catalog.documents ?? []) {
    if (!breadcrumbs.has(doc.id)) {
      breadcrumbs.set(doc.id, doc.title?.trim() || docStem(doc.relativePath ?? doc.id));
    }
  }

  function describe(item) {
    if (item.viewDescription) return item.viewDescription;
    if (item.sourcePath) return `${rootLabel}/${item.sourcePath}`;
    if (item.folderLabel) return locations.get(item.map);
  }
  function destination(route) {
    return destinations.get(addressKey(route)) ?? destinations.get(addressKey({ map: route.map, view: route.view }));
  }
  return { rows, diagnostics, locations, breadcrumbs, isDraft, describe, destination, rowByKey, pagesByFolder, initiallyCollapsed, maxDepth };
}
