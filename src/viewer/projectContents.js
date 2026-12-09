const addressKey = ({ map, view, node }) => JSON.stringify([map, view, node]);
const visibleTitle = title => title.trim().replace(/\s+/gu, ' ');
const docStem = relativePath => {
  const base = relativePath.split('/').at(-1) ?? relativePath;
  if (base.endsWith('.locus-map.json')) return base.slice(0, -'.locus-map.json'.length);
  if (base.toLowerCase().endsWith('.excalidraw')) return base.slice(0, -'.excalidraw'.length);
  return base;
};
const isDraftPath = relativePath => /(?:^|\/)drafts\//i.test(relativePath ?? '');

function createFolderNode(name, fullPath) {
  return {
    name,
    fullPath,
    docs: [],
    subfolders: new Map(),
  };
}

function defaultFolderEntry(node) {
  const available = node.docs.filter(doc => doc.views?.length);
  if (!available.length) return null;
  const namesake = available.find(doc => docStem(doc.relativePath ?? doc.id) === node.name);
  const preferred = namesake ?? available.find(doc => doc.kind !== 'sketch') ?? available[0];
  return preferred ? { map: preferred.id, view: preferred.views[0].id } : null;
}

function sortChildEntries(entries, order) {
  const rank = new Map((order ?? []).map((name, index) => [name, index]));
  return [...entries].sort((a, b) => {
    const aRank = rank.has(a.sortKey) ? rank.get(a.sortKey) : Infinity;
    const bRank = rank.has(b.sortKey) ? rank.get(b.sortKey) : Infinity;
    if (aRank !== bRank) return aRank - bRank;
    const aDraft = a.sortKey.toLowerCase() === 'drafts';
    const bDraft = b.sortKey.toLowerCase() === 'drafts';
    if (aDraft !== bDraft) return aDraft ? 1 : -1;
    if (a.sortKey !== b.sortKey) return a.sortKey < b.sortKey ? -1 : 1;
    if (a.kind !== b.kind) return a.kind === 'doc' ? -1 : 1;
    const aId = a.kind === 'doc' ? a.doc.id : a.node.fullPath;
    const bId = b.kind === 'doc' ? b.doc.id : b.node.fullPath;
    return aId < bId ? -1 : Number(aId > bId);
  });
}

function documentRows(doc, seen, { includeRoot = true } = {}) {
  const out = [];
  if (doc.status === 'unbuilt') {
    out.push({
      title: doc.title,
      unbuilt: true,
      ...(doc.sourcePath && { sourcePath: doc.sourcePath }),
      diagnostic: doc.diagnostic?.message ?? doc.message ?? 'Topic source has not been built yet.',
    });
    return out;
  }
  if (doc.status !== 'available') {
    out.push({ title: doc.title, diagnostic: doc.diagnostic?.message ?? doc.message ?? 'Document unavailable' });
    return out;
  }
  const views = doc.views ?? [];
  if (!views.length) return out;
  const first = views[0];
  const firstTarget = { map: doc.id, view: first.id };
  const firstKey = addressKey(firstTarget);
  const extraViews = views.slice(1).filter(view => !seen.has(addressKey({ map: doc.id, view: view.id })));

  if (includeRoot && !seen.has(firstKey)) {
    seen.add(firstKey);
    const rootItem = { ...firstTarget, title: doc.title?.trim() || first.title, available: true, depth: 0 };
    if (extraViews.length) {
      rootItem.children = extraViews.map(view => {
        const target = { map: doc.id, view: view.id };
        seen.add(addressKey(target));
        return { ...target, title: view.title, available: true, depth: Math.max(0, (view.depth || 1) - 1) };
      });
    }
    out.push(rootItem);
  } else {
    for (const view of views) {
      const target = { map: doc.id, view: view.id };
      const key = addressKey(target);
      if (!seen.has(key)) {
        seen.add(key);
        out.push({ ...target, title: view.title, available: true, depth: view.depth });
      }
    }
  }
  return out;
}

// Derive the rail, locations, and readable breadcrumbs from the admitted catalog.
// Nested folders directly form the Contents hierarchy; optional locus-map.toml
// manifests overlay titles, entries, sibling ordering, links, and opt-in navigation groups.
export function projectContents(catalog) {
  const locations = new Map();
  const breadcrumbs = new Map();
  const isDraft = new Set();
  const documents = new Map((catalog.documents ?? []).map(doc => [doc.id, doc]));
  const sectionsByFolder = new Map((catalog.sections ?? []).map(section => [section.folder ?? '', section]));
  const noticesByFolder = new Map((catalog.diagnostics ?? []).filter(item => item.folder !== undefined).map(item => [item.folder, item.message]));
  const rootLabel = catalog.library?.folder ?? catalog.folder ?? '.locus-map';

  const tree = createFolderNode('', '');
  for (const doc of catalog.documents ?? []) {
    const rel = doc.relativePath ?? doc.id;
    if (isDraftPath(rel)) isDraft.add(doc.id);
    const parts = rel.split('/');
    let cursor = tree;
    for (let i = 0; i < parts.length - 1; i++) {
      const seg = parts[i];
      const nextPath = cursor.fullPath ? `${cursor.fullPath}/${seg}` : seg;
      if (!cursor.subfolders.has(seg)) cursor.subfolders.set(seg, createFolderNode(seg, nextPath));
      cursor = cursor.subfolders.get(seg);
    }
    cursor.docs.push(doc);
    locations.set(doc.id, cursor.fullPath ? `${rootLabel}/${cursor.fullPath}` : rootLabel);
  }

  function buildNavigationRows(navigation, seen, scopeDocs) {
    function visit(item) {
      if (item.children) {
        const children = item.children.flatMap(visit);
        const first = children.find(child => child.available);
        return children.length ? [{
          title: item.title,
          children,
          ...(first && { available: true, map: first.map, view: first.view, ...(first.node && { node: first.node }), groupFallback: true }),
        }] : [];
      }
      const key = addressKey(item);
      if (!scopeDocs.has(item.map) || seen.has(key)) return [];
      seen.add(key);
      return [item];
    }
    return (navigation ?? []).flatMap(visit);
  }

  function collectScopeDocs(node, set = new Set()) {
    for (const doc of node.docs) set.add(doc.id);
    for (const sub of node.subfolders.values()) collectScopeDocs(sub, set);
    return set;
  }

  function hasNonDraftDocs(node) {
    if (node.docs.some(doc => doc.status === 'available' && !isDraftPath(doc.relativePath ?? doc.id))) return true;
    for (const [name, sub] of node.subfolders) {
      if (name.toLowerCase() === 'drafts') continue;
      if (hasNonDraftDocs(sub)) return true;
    }
    return false;
  }

  function buildFolder(node, depth, parentHasFinal, ancestorTitles) {
    const section = sectionsByFolder.get(node.fullPath);
    const notice = noticesByFolder.get(node.fullPath);
    const isDraftGroup = node.name.toLowerCase() === 'drafts';
    const location = node.fullPath ? `${rootLabel}/${node.fullPath}` : rootLabel;

    // Namesake leaf collapse: `<slug>/<slug>.locus-map.json` with no subfolders,
    // no custom navigation, and no notice collapses into one clean leaf row.
    if (node.fullPath && node.subfolders.size === 0 && node.docs.length === 1 && !section?.navigation && !notice && !isDraftGroup) {
      const only = node.docs[0];
      const stem = docStem(only.relativePath ?? only.id);
      if (stem === node.name || depth > 0) {
        const seen = new Set();
        const leafRows = documentRows(only, seen, { includeRoot: true });
        if (leafRows.length === 1) {
          const leaf = leafRows[0];
          const displayTitle = section?.title || leaf.title;
          const trail = [...ancestorTitles, displayTitle].filter(Boolean);
          breadcrumbs.set(only.id, trail.join(' › '));
          if (depth === 0) {
            return [{ ...leaf, title: displayTitle, folder: location }];
          }
          return [{ ...leaf, title: displayTitle }];
        }
      }
    }

    const scopeDocs = collectScopeDocs(node);
    const entryCandidate = !node.fullPath ? null : (section?.rootUnavailable ? null : (section?.entry ?? defaultFolderEntry(node)));
    const entryMember = entryCandidate && documents.get(entryCandidate.map);
    const validEntry = entryCandidate && entryMember?.views?.some(view => view.id === entryCandidate.view) ? entryCandidate : null;
    const seen = new Set(validEntry ? [addressKey(validEntry)] : []);

    const folderTitle = section?.title
      || (isDraftGroup ? 'Drafts' : null)
      || (validEntry ? entryMember.title?.trim() : null)
      || node.name;

    const nextAncestors = node.fullPath
      ? [...ancestorTitles, ...(isDraftGroup ? [] : [folderTitle])]
      : ancestorTitles;

    if (validEntry) {
      breadcrumbs.set(validEntry.map, nextAncestors.join(' › ') || folderTitle);
    }

    const children = [];
    if (section?.navigation) {
      children.push(...buildNavigationRows(section.navigation, seen, scopeDocs));
    }

    // Order immediate docs (by stem) and immediate subfolders together without collisions when a doc and subfolder share a stem.
    const itemEntries = [];
    for (const doc of node.docs) {
      itemEntries.push({ sortKey: docStem(doc.relativePath ?? doc.id), kind: 'doc', doc });
    }
    for (const [subName, subNode] of node.subfolders) {
      itemEntries.push({ sortKey: subName, kind: 'folder', node: subNode });
    }

    const thisHasFinal = hasNonDraftDocs(node);
    const orderedEntries = sortChildEntries(itemEntries, section?.order);
    for (const entry of orderedEntries) {
      if (entry.kind === 'doc') {
        const doc = entry.doc;
        const isEntryDoc = validEntry && doc.id === validEntry.map;
        const rows = documentRows(doc, seen, { includeRoot: !isEntryDoc });
        if (!breadcrumbs.has(doc.id)) {
          const docTitle = doc.title?.trim() || docStem(doc.relativePath ?? doc.id);
          breadcrumbs.set(doc.id, [...nextAncestors, docTitle].filter(Boolean).join(' › '));
        }
        children.push(...rows);
      } else {
        children.push(...buildFolder(entry.node, depth + 1, thisHasFinal, nextAncestors));
      }
    }

    // If the folder has no direct entry map (pure grouping folder like `drafts/` or
    // a drafting-phase topic), bind its click target to its first available descendant.
    const firstDescendant = !validEntry ? children.find(child => child.available && child.map) : null;
    const navTarget = validEntry
      ? { map: validEntry.map, view: validEntry.view, available: true }
      : firstDescendant
        ? { map: firstDescendant.map, view: firstDescendant.view, ...(firstDescendant.node && { node: firstDescendant.node }), available: true, groupFallback: true }
        : {};

    if (!node.fullPath) return children;
    return [{
      ...navTarget,
      title: folderTitle,
      children,
      folderPath: node.fullPath,
      ...(depth === 0 && { folder: location }),
      ...(isDraftGroup && { draftGroup: true, collapseByDefault: parentHasFinal }),
      ...(notice && { notice }),
    }];
  }

  const rows = buildFolder(tree, -1, false, []);

  // Ensure every document has a readable breadcrumb fallback.
  for (const doc of catalog.documents ?? []) {
    if (!breadcrumbs.has(doc.id)) {
      breadcrumbs.set(doc.id, doc.title?.trim() || docStem(doc.relativePath ?? doc.id));
    }
  }

  const destinations = new Map(), counts = new Map(), initiallyCollapsed = new Set();
  let maxDepth = 1;
  function index(items, ancestors = []) {
    items.forEach((item, i) => {
      const path = [...ancestors, i];
      const key = path.join('/');
      maxDepth = Math.max(maxDepth, ancestors.length + (item.depth || 0));
      if (item.map && !item.groupFallback) {
        const titleKey = visibleTitle(item.title);
        counts.set(titleKey, (counts.get(titleKey) || 0) + 1);
        if (!destinations.has(addressKey(item))) {
          destinations.set(addressKey(item), { item, ancestors });
        }
      }
      if (item.children) {
        if (item.draftGroup) {
          if (item.collapseByDefault) initiallyCollapsed.add(key);
        } else if (catalog.library && !item.folder && !item.folderPath) {
          initiallyCollapsed.add(key);
        }
        index(item.children, path);
      }
    });
  }
  index(rows);

  function describe(item) {
    if (counts.get(visibleTitle(item.title)) > 1) {
      return item.folder || item.folderPath || `Document: ${item.map} (view: ${item.view}${item.node ? ', card: ' + item.node : ''})`;
    }
  }
  function destination(route) {
    return destinations.get(addressKey(route)) ?? destinations.get(addressKey({ map: route.map, view: route.view }));
  }
  return { rows, locations, breadcrumbs, isDraft, describe, destination, initiallyCollapsed, maxDepth };
}
