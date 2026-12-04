const addressKey = ({ map, view, node }) => JSON.stringify([map, view, node]);
const visibleTitle = title => title.trim().replace(/\s+/gu, ' ');
const folderOf = path => path?.includes('/') ? path.split('/')[0] : '';

function defaultEntry(members, folder) {
  const available = members.filter(doc => doc.views.length);
  const direct = available.filter(doc => doc.relativePath?.split('/').length === 2);
  const doc = direct.find(doc => doc.relativePath === folder + '/' + folder + '.locus-map.json') ?? direct[0] ?? available[0];
  return doc && { map: doc.id, view: doc.views[0].id };
}

function sectionRows(members, navigation, entry, folder, location) {
  const documents = new Map(members.map(doc => [doc.id, doc]));
  const member = documents.get(entry?.map);
  const root = folder && member?.views.some(view => view.id === entry.view)
    ? { ...entry, title: member.title?.trim() || folder, available: true } : null;
  const seen = new Set(root ? [addressKey(root)] : []);
  function visit(item) {
    if (item.children) {
      const children = item.children.flatMap(visit);
      const first = children.find(child => child.available);
      return children.length ? [{ title: item.title, children, ...(first && { available: true,
        map: first.map, view: first.view, ...(first.node && { node: first.node }) }) }] : [];
    }
    const key = addressKey(item);
    if (!documents.has(item.map) || seen.has(key)) return [];
    seen.add(key);
    return [item];
  }

  const children = (navigation ?? []).flatMap(visit);
  for (const doc of members) {
    if (doc.status !== 'available') children.push({ title: doc.title, diagnostic: doc.diagnostic?.message ?? doc.message ?? 'Document unavailable' });
    for (const view of doc.views) {
      const target = { map: doc.id, view: view.id };
      if (!seen.has(addressKey(target))) children.push({ ...target, title: view.title, available: true, depth: view.depth });
    }
  }
  return folder ? [{ ...root, title: root?.title || folder, children, folder: location }] : children;
}

// Derive the rail and header together from the same admitted catalog. Folder
// manifests describe named routes; every other saved view also gets one row.
export function projectContents(catalog) {
  const locations = new Map();
  const rows = [];
  if (catalog.library || catalog.folder === '.locus-map') {
    const groups = Map.groupBy(catalog.documents, doc => folderOf(doc.relativePath));
    for (const [folder, members] of groups) {
      const authored = catalog.sections?.find(group => group.folder === folder);
      const explicitEntry = !catalog.library && members.some(doc => doc.id === catalog.entry?.map) && catalog.entry;
      const root = authored?.entry || explicitEntry || defaultEntry(members, folder);
      const location = [catalog.library?.folder ?? '.locus-map', folder].filter(Boolean).join('/');
      for (const doc of members) locations.set(doc.id, location);
      const section = sectionRows(members, authored?.navigation ?? catalog.navigation, authored?.rootUnavailable ? null : root, folder, location);
      const notice = catalog.diagnostics?.find(item => item.folder === folder);
      if (notice && section[0]) section[0].notice = notice.message;
      rows.push(...section);
    }
  } else {
    for (const doc of catalog.documents) locations.set(doc.id, catalog.folder);
    const folder = catalog.folder?.split('/').at(-1) ?? (catalog.navigation && catalog.project);
    rows.push(...sectionRows(catalog.documents, catalog.navigation, catalog.entry, folder, catalog.folder));
  }

  const destinations = new Map(), counts = new Map(), initiallyCollapsed = new Set();
  let maxDepth = 1;
  function index(items, ancestors = []) {
    items.forEach((item, i) => {
      const path = [...ancestors, i];
      maxDepth = Math.max(maxDepth, ancestors.length + (item.depth || 0));
      if (item.map && (!item.children || item.folder)) {
        const key = visibleTitle(item.title);
        counts.set(key, (counts.get(key) || 0) + 1);
        destinations.set(addressKey(item), { item, ancestors });
      }
      if (item.children) {
        if (catalog.library && !item.folder) initiallyCollapsed.add(path.join('/'));
        index(item.children, path);
      }
    });
  }
  index(rows);
  function describe(item) {
    if (counts.get(visibleTitle(item.title)) > 1) {
      return item.folder || `Document: ${item.map} (view: ${item.view}${item.node ? ', card: ' + item.node : ''})`;
    }
  }
  function destination(route) {
    return destinations.get(addressKey(route)) ?? destinations.get(addressKey({ map: route.map, view: route.view }));
  }
  return { rows, locations, describe, destination, initiallyCollapsed, maxDepth };
}
