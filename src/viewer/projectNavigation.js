import { validProjectDocumentId } from '../bundle/projectClient.js';
import { cameraFromAppState, createViewChainState } from './viewChainState.js';
import { MIN_ZOOM, MAX_ZOOM } from './fit.js';
import { isReservedKey } from '../contract/safety.js';

const validId = id => /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(id) && !isReservedKey(id);

export function readProjectRoute(url, project, entry) {
  const { searchParams } = new URL(url);
  const projects = searchParams.getAll('project');
  const maps = searchParams.getAll('map');
  const views = searchParams.getAll('view');
  const nodes = searchParams.getAll('node');
  if (projects.length === 1 && projects[0] === project) {
    if (maps.length === 0 && views.length === 0 && nodes.length === 0) return entry;
    if (maps.length === 1 && views.length === 1 && validProjectDocumentId(maps[0]) && validId(views[0]) && (nodes.length === 0 || nodes.length === 1 && validId(nodes[0]))) {
      return { map: maps[0], view: views[0], ...(nodes.length && { node: nodes[0] }) };
    }
  }
  throw new Error('The address must identify one project, map, and diagram.');
}

export const sameProjectRoute = (a, b) => Boolean(a && b && a.map === b.map && a.view === b.view);

export function chainDetailTargets(chain, viewId) {
  const targets = new Map();
  for (const link of chain.links) {
    if (link.fromViewId !== viewId) continue;
    const view = chain.views.find(item => item.id === link.toViewId);
    targets.set(link.trigger, { viewId: view.id, title: view.title, question: view.question });
  }
  return targets;
}

/** Keep the document name visible when two files use the same card label. */
export function destinationTitle(member, view, cardTitle) {
  const viewTitle = member?.views?.find(item => item.id === view)?.title;
  return [...new Set([member?.title, viewTitle, cardTitle].filter(Boolean))].join(' › ');
}

export function qualifiedDetailTargets(catalog, route, installation) {
  const projection = installation.projected.get(route.view);
  const triggers = new Set([...projection.nodes, ...projection.edges].map(item => item.id));
  const targets = new Map();
  for (const link of catalog.links) {
    const { map, view, trigger } = link.from;
    if (map !== route.map || view !== route.view || !triggers.has(trigger)) continue;
    const member = catalog.documents.find(item => item.id === link.to.map);
    const diagram = member?.views.find(item => item.id === link.to.view);
    const address = [link.to.map, link.to.view, link.to.node].filter(Boolean).join('/');
    const disabled = targets.has(trigger) || map === link.to.map
      || ['AMBIGUOUS_PROJECT_LINK', 'PROJECT_LINK_SAME_DOCUMENT'].includes(link.diagnostic?.code);
    targets.set(trigger, {
      disabled,
      title: destinationTitle(member, link.to.view, link.targetNodeLabel) || address,
      diagnostic: disabled ? link.diagnostic?.message ?? 'The project link is ambiguous or invalid.'
        : link.to.node && link.diagnostic ? link.diagnostic.message
          : diagram && member?.status === 'available' ? undefined : `Unavailable diagram: ${address}`,
      destination: { from: link.from, to: link.to },
    });
  }
  for (const [trigger, target] of chainDetailTargets(installation.chain, route.view)) targets.set(trigger, {
    ...target, destination: { from: { ...route, trigger }, to: { map: route.map, view: target.viewId } },
  });
  return targets;
}

export function sectionEntry(catalog, route, contents) {
  const pinRejected = new Set(
    (catalog?.documents ?? []).filter(doc => doc?.pinUnavailable || doc?.pinConflict).map(doc => doc.id),
  );
  const unavailableFolders = new Set(
    (catalog?.sections ?? []).filter(section => section?.rootUnavailable).map(section => section.folder),
  );
  const isAdmissible = candidate => Boolean(candidate?.map && !pinRejected.has(candidate.map));
  const rootSection = catalog?.sections?.find(section => section.folder === '' && !section.rootUnavailable && isAdmissible(section.entry));
  if (rootSection) return rootSection.entry;
  if (!catalog?.library || catalog.library.scoped) return isAdmissible(catalog?.entry) ? catalog.entry : null;
  if (!route.map.includes('/')) return null;
  const topFolder = route.map.split('/')[0];
  const topSection = catalog?.sections?.find(section => section.folder === topFolder && !section.rootUnavailable && isAdmissible(section.entry));
  if (topSection) return topSection.entry;
  if (contents?.rows?.length) {
    const mapDir = route.map.slice(0, route.map.lastIndexOf('/'));
    let shallowest = null;
    const visit = items => {
      for (const item of items) {
        if (item.folderPath && (mapDir === item.folderPath || mapDir.startsWith(item.folderPath + '/'))) {
          if (!unavailableFolders.has(item.folderPath) && item.available && item.map && !item.groupFallback && !pinRejected.has(item.map)) {
            shallowest = { map: item.map, view: item.view };
            return;
          }
          if (item.children) visit(item.children);
          if (shallowest) return;
        }
      }
    };
    visit(contents.rows);
    if (shallowest) return shallowest;
  }
  const folder = contents?.locations.get(route.map);
  const row = folder && contents.rows.find(item => item.folder === folder);
  if (row) {
    const rowFolder = row.folderPath ?? (route.map.includes('/') ? route.map.slice(0, route.map.lastIndexOf('/')) : '');
    return row.available && !row.groupFallback && !unavailableFolders.has(rowFolder) && !pinRejected.has(row.map)
      ? { map: row.map, view: row.view } : null;
  }
  return null;
}

export function projectReturnTarget(catalog, route, origin, contents, installation) {
  if (!route || !catalog) return null;
  if (origin && !sameProjectRoute(origin.route, route)) return origin;
  const root = sectionEntry(catalog, route, contents);
  if (sameProjectRoute(root, route)) return null;
  const doc = catalog.documents.find(member => member.id === root?.map);
  const incoming = catalog.links.filter(link => !link.diagnostic && sameProjectRoute(link.to, route));
  const matching = (node, fromRoot) => incoming.find(link => link.to.node === node && (!fromRoot || sameProjectRoute(link.from, root)));
  const link = matching(route.node, true) || matching(route.node, false) || matching(undefined, true) || matching(undefined, false);
  if (link) {
    const { map, view, trigger } = link.from;
    return link.sourceNodeLabel ? { route: { map, view, node: trigger }, title: link.sourceNodeLabel }
      : { route: { map, view }, title: catalog.documents.find(member => member.id === map)?.title || view };
  }
  const chain = installation?.chain;
  if (chain && route.view !== chain.rootViewId) {
    const parent = createViewChainState(chain, route.view).breadcrumbViewIds.at(-2);
    const from = chain.links.find(item => item.fromViewId === parent && item.toViewId === route.view);
    if (from) {
      const node = installation.model.nodes.find(item => item.id === from.trigger);
      return { route: { map: route.map, view: parent, ...(node && { node: node.id }) },
        title: node?.label || chain.views.find(view => view.id === parent).title };
    }
  }
  return doc?.status === 'available' && doc.views?.some(view => view.id === root.view)
    ? { route: root, title: doc.title } : null;
}

/** Browser entries represent visits; only an admitted editor advances the confirmed position. */
export function createProjectHistory(browser, project, workspace, initialTasks = false) {
  const previous = browser.history.state?.locusMapVisit;
  const resume = previous?.project === project && typeof previous.session === 'string'
    && Number.isSafeInteger(previous.index) && previous.index >= 0;
  const session = resume ? previous.session : String(Math.random());
  const entries = new Map();
  const cameras = new Map();
  const pendingAddresses = new Set();
  let confirmed = resume ? previous.index : 0;
  let restoration;
  let tasksOpen = Boolean(workspace && initialTasks);
  const stamp = (index, selected = project) => ({ locusMapVisit: { project: selected, session, index, ...(workspace && { workspace }), ...(tasksOpen && { section: 'tasks' }) } });
  const position = state => state?.locusMapVisit?.session === session ? state.locusMapVisit.index : null;
  const address = entry => {
    const selected = entry.project ?? project;
    const route = entry.route ?? entry.unavailableRoute;
    const url = new URL(browser.location.href);
    url.search = '';
    url.hash = '';
    if (entry.empty || entry.sketchDraft) url.searchParams.set('project', selected);
    if (route) for (const [key, value] of Object.entries({ project: selected, map: route.map, view: route.view, ...(route.node && { node: route.node }) })) {
      url.searchParams.set(key, value);
    }
    return url;
  };
  const syncAddress = (index, selected) => {
    if (pendingAddresses.delete(index)) {
      browser.history.replaceState(stamp(index, selected), '', address(entries.get(index)));
    } else if (workspace) browser.history.replaceState(stamp(index, selected), '', browser.location.href);
  };
  const visit = (entry, index, replace) => {
    browser.history[replace ? 'replaceState' : 'pushState'](stamp(index, entry.project), '', address(entry));
    for (const key of entries.keys()) if (key > index) {
      entries.delete(key);
      pendingAddresses.delete(key);
    }
    entries.set(index, entry);
    confirmed = index;
  };
  const cameraKey = (route, selected) => JSON.stringify([selected, route.map, route.view]);

  return {
    selectSection(open) {
      if (!workspace) return;
      tasksOpen = open;
      const current = browser.history.state?.locusMapVisit;
      if (current?.session === session) browser.history.replaceState(stamp(current.index, current.project), '', browser.location.href);
    },
    start() { browser.history.replaceState(stamp(confirmed), '', browser.location.href); },
    listen(onPop) {
      const handler = event => {
        const index = position(event.state);
        if (restoration) {
          const { resolve } = restoration;
          restoration = undefined;
          resolve();
          if (index === confirmed) {
            syncAddress(confirmed, event.state.locusMapVisit.project);
            return;
          }
        }
        if (index !== null) onPop(entries.get(index), index === confirmed ? null : index, browser.location.href);
      };
      browser.addEventListener('popstate', handler);
      return () => {
        browser.removeEventListener('popstate', handler);
        restoration?.resolve();
        restoration = undefined;
      };
    },
    restore() {
      const index = position(browser.history.state);
      if (index === null || index === confirmed) return Promise.resolve();
      if (restoration) return restoration.promise;
      let resolve;
      const promise = new Promise(complete => { resolve = complete; });
      restoration = { resolve, promise };
      browser.history.go(confirmed - index);
      return promise;
    },
    commit(entry, index) {
      if (index !== undefined) {
        if (position(browser.history.state) !== index) return false;
        syncAddress(index, entry.project ?? project);
        confirmed = index;
        entries.set(index, entry);
      } else if (position(browser.history.state) === confirmed) {
        visit(entry, entries.has(confirmed) ? confirmed + 1 : confirmed, !entries.has(confirmed));
      } else return false;
      return true;
    },
    replaceCurrent(entry) {
      entries.set(confirmed, entry);
      if (position(browser.history.state) === confirmed) {
        browser.history.replaceState(stamp(confirmed, entry.project ?? project), '', address(entry));
      } else pendingAddresses.add(confirmed);
    },
    get canBack() { return confirmed > 0; },
    get currentIndex() { return confirmed; },
    back() { if (confirmed > 0) browser.history.back(); },
    rememberCamera(route, camera, selected = project) {
      if (!route) return;
      const key = cameraKey(route, selected);
      if (!camera) {
        cameras.delete(key);
        try { browser.sessionStorage?.removeItem('locus-map:camera:' + session + key); } catch { /* Storage is optional. */ }
        return;
      }
      cameras.set(key, camera);
      try { browser.sessionStorage?.setItem('locus-map:camera:' + session + key, JSON.stringify(camera)); } catch { /* Storage is optional. */ }
    },
    cameraFor(route, selected = project) {
      if (!route) return null;
      const key = cameraKey(route, selected);
      if (cameras.has(key)) return cameras.get(key);
      try {
        const saved = cameraFromAppState(JSON.parse(browser.sessionStorage?.getItem('locus-map:camera:' + session + key) ?? 'null'));
        if (saved && saved.zoom.value >= MIN_ZOOM && saved.zoom.value <= MAX_ZOOM) return saved;
      } catch { /* A fresh or restricted tab starts in Fit. */ }
      return null;
    },
  };
}
