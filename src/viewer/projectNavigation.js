import { validProjectRouteMap } from '../bundle/projectClient.js';
import { cameraFromAppState, createViewChainState } from './viewChainState.js';
import { MIN_ZOOM, MAX_ZOOM } from './fit.js';
import { isReservedKey } from '../contract/safety.js';

const validId = id => /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(id) && !isReservedKey(id);
const isReservedMainMap = map => map === 'main/main.locus-map.json' || map === 'main/main.excalidraw';
export const unbuiltView = 'unbuilt';
export const pageKey = ({ map, view }) => `${map}\0${view}`;

const SHELL_SAFE = /^[A-Za-z0-9._/@:+-]+$/u;
const shellQuote = value => (SHELL_SAFE.test(value) ? value : `'${value.replace(/'/gu, "'\\''")}'`);
const trimSlashes = value => value.replace(/\/+$/u, '');

function posixRelative(fromDir, toPath) {
  const from = trimSlashes(fromDir).split('/').filter(Boolean);
  const to = toPath.split('/').filter(Boolean);
  if (!from.length || !to.length) return null;
  let shared = 0;
  while (shared < from.length && shared < to.length && from[shared] === to[shared]) shared++;
  if (shared !== from.length) return null;
  const rest = to.slice(shared);
  return rest.length ? rest.join('/') : null;
}

export function unbuiltSourceDisplayPath(doc, catalog) {
  const rel = doc?.sourcePath;
  if (!rel) return null;
  const libraryPath = catalog?.library?.path;
  if (libraryPath) {
    const normalizedLib = trimSlashes(libraryPath.replace(/\\/gu, '/'));
    const full = `${normalizedLib}/${rel}`;
    const projectPath = catalog?.workspace?.projectPath;
    if (projectPath) {
      const normalizedProject = trimSlashes(projectPath.replace(/\\/gu, '/'));
      if (normalizedLib !== normalizedProject) {
        const relative = posixRelative(normalizedProject, full);
        if (relative) return relative;
      }
    }
    return full;
  }
  const folder = catalog?.library?.folder || '.locus-map';
  return `${folder}/${rel}`;
}

export function unbuiltBuildCommand(doc, catalog) {
  if (doc?.diagnostic?.code === 'TOPIC_UNSUPPORTED' || catalog?.workspace?.shared) return null;
  const message = doc?.diagnostic?.message ?? '';
  const match = /\bRun:\s*(.+)$/u.exec(message);
  if (match) return match[1].trim();
  const displayPath = unbuiltSourceDisplayPath(doc, catalog);
  if (!displayPath?.endsWith('.puml')) return null;
  const target = shellQuote(displayPath);
  const slash = displayPath.lastIndexOf('/');
  const outDir = slash === -1 ? 'artifacts/builds/1' : `${displayPath.slice(0, slash)}/artifacts/builds/1`;
  return `locus-map build --source ${target} --out-dir ${shellQuote(outDir)}`;
}

export function readProjectRoute(url, project, entry, { allowMissingView = false } = {}) {
  const { searchParams } = new URL(url);
  if (searchParams.has('invalidRoute')) throw new Error('This map address is invalid. Open a page in Contents.');
  const projects = searchParams.getAll('project');
  const maps = searchParams.getAll('map');
  const views = searchParams.getAll('view');
  const nodes = searchParams.getAll('node');
  if (projects.length === 1 && projects[0] === project) {
    if (maps.length === 0 && views.length === 0 && nodes.length === 0) return entry;
    const hasValidView = views.length === 1 && validId(views[0]);
    const missingViewAllowed = allowMissingView && views.length === 0;
    if (
      maps.length === 1
      && validProjectRouteMap(maps[0])
      && (hasValidView || missingViewAllowed)
      && (nodes.length === 0 || (nodes.length === 1 && validId(nodes[0])))
    ) {
      return {
        map: maps[0],
        ...(hasValidView && { view: views[0] }),
        ...(nodes.length && { node: nodes[0] }),
      };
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
  const viewTitle = member?.status === 'unbuilt' ? undefined : member?.views?.find(item => item.id === view)?.title;
  return [...new Set([member?.title, viewTitle, cardTitle].filter(Boolean))].join(' › ');
}

export function qualifiedDetailTargets(catalog, route, installation, returnRoute) {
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
  if (returnRoute) {
    for (const target of targets.values()) {
      const { to } = target.destination;
      if (!target.disabled && sameProjectRoute(to, returnRoute) && (!to.node || to.node === returnRoute.node)) {
        target.isReturn = true;
      }
    }
  }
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
  if (catalog?.library && !catalog.library.scoped && route?.map?.includes('/')) {
    const sectionsByFolder = new Map(
      (catalog?.sections ?? [])
        .filter(section => section.folder && !section.rootUnavailable && isAdmissible(section.entry))
        .map(section => [section.folder, section.entry]),
    );
    let declaredFolder = null;
    let declaredEntry = null;
    const parts = route.map.split('/').slice(0, -1);
    for (let i = parts.length; i > 0; i--) {
      const folder = parts.slice(0, i).join('/');
      if (sectionsByFolder.has(folder)) {
        declaredFolder = folder;
        declaredEntry = sectionsByFolder.get(folder);
        break;
      }
    }
    let ancestorFolder = null;
    let ancestorEntry = null;
    const dest = contents?.destination?.(route);
    if (dest?.ancestors?.length) {
      for (const ancestorKey of dest.ancestors) {
        const ancestor = contents.rowByKey?.get(ancestorKey);
        const folder = ancestor?.map?.includes('/') ? ancestor.map.slice(0, ancestor.map.lastIndexOf('/')) : '';
        if (ancestor?.available && ancestor.map && ancestor.view && !unavailableFolders.has(folder) && !pinRejected.has(ancestor.map)) {
          ancestorFolder = folder;
          ancestorEntry = { map: ancestor.map, view: ancestor.view };
          break;
        }
      }
    }
    if (declaredEntry && ancestorEntry) {
      return declaredFolder.length >= ancestorFolder.length ? declaredEntry : ancestorEntry;
    }
    if (declaredEntry || ancestorEntry) return declaredEntry ?? ancestorEntry;
  }
  const rootSection = catalog?.sections?.find(section => section.folder === '' && !section.rootUnavailable && isAdmissible(section.entry));
  if (rootSection) return rootSection.entry;
  if (!catalog?.library || catalog.library.scoped) return isAdmissible(catalog?.entry) ? catalog.entry : null;
  return null;
}

export function originModelMismatch(doc, origin) {
  if (!doc || !origin) return false;
  if (doc.pinUnavailable || doc.pinConflict) return true;
  return Boolean(origin.modelId && doc.modelId && doc.modelId !== origin.modelId);
}

/** Retain click-origin metadata only across in-place refreshes of the same project and map. */
export function refreshedSlotEntry(entry, project, route) {
  const retainReturn = Boolean(
    entry?.returnTo
    && (entry.project == null || entry.project === project)
    && entry.route?.map
    && route?.map
    && entry.route.map === route.map,
  );
  return {
    project,
    route,
    ...(retainReturn && { returnTo: entry.returnTo }),
  };
}

/** Preserve all active entry fields when re-selecting the already-active project tab. */
export function activeTabEntry(entry, project) {
  if (entry && (entry.project == null || entry.project === project)) {
    return entry.project === project ? entry : { ...entry, project };
  }
  return { project, route: undefined };
}

export function projectReturnTarget(catalog, route, origin, contents, installation) {
  if (!route || !catalog) return null;
  if (origin && !sameProjectRoute(origin.route, route)) {
    const originDoc = catalog.documents?.find(member => member.id === origin.route.map);
    if (originModelMismatch(originDoc, origin)) {
      return { ...origin, modelMismatch: true };
    }
    const missingOriginView = Boolean(
      originDoc?.status === 'available'
      && Array.isArray(originDoc.views)
      && originDoc.views.length > 0
      && origin.route.view
      && !originDoc.views.some(view => view.id === origin.route.view),
    );
    if (!missingOriginView) return origin;
    const fallbackRoute = { map: originDoc.id, view: originDoc.views[0].id };
    if (!sameProjectRoute(fallbackRoute, route)) {
      return {
        route: fallbackRoute,
        title: originDoc.title || fallbackRoute.view,
        ...(origin.modelId && { modelId: origin.modelId }),
      };
    }
  }

  const chain = installation?.chain;
  if (chain && route.view !== chain.rootViewId && chain.views?.some(view => view.id === route.view)) {
    const parent = createViewChainState(chain, route.view).breadcrumbViewIds.at(-2);
    const from = chain.links.find(item => item.fromViewId === parent && item.toViewId === route.view);
    if (from) {
      const node = installation.model?.nodes?.find(item => item.id === from.trigger);
      return {
        route: { map: route.map, view: parent, ...(node && { node: node.id }) },
        title: node?.label || chain.views.find(view => view.id === parent)?.title || parent,
      };
    }
  }

  const destination = contents?.destination?.(route);
  if (destination?.item.declaredParent) {
    const parent = contents.pagesByFolder.get(destination.item.declaredParent);
    if (parent) return { route: { map: parent.map, view: parent.view }, title: parent.title };
  }

  const pinRejected = new Set(
    (catalog.documents ?? []).filter(doc => doc?.pinUnavailable || doc?.pinConflict).map(doc => doc.id),
  );
  const admittedDoc = target => {
    if (!target || pinRejected.has(target.map)) return null;
    const doc = catalog.documents?.find(member => member.id === target.map);
    if (!doc) return null;
    if (doc.status === 'available' && doc.views?.some(view => view.id === target.view)) return doc;
    if (doc.status === 'unbuilt' && target.view === unbuiltView) return doc;
    return null;
  };
  const allIncoming = (catalog.links ?? []).filter(
    link => !link.diagnostic && !pinRejected.has(link.from?.map) && sameProjectRoute(link.to, route),
  );
  const formatLink = link => {
    const { map, view, trigger } = link.from;
    return link.sourceNodeLabel
      ? { route: { map, view, node: trigger }, title: link.sourceNodeLabel }
      : { route: { map, view }, title: catalog.documents?.find(member => member.id === map)?.title || view };
  };
  const matchFromSource = sourceRoute => {
    if (!sourceRoute || sameProjectRoute(sourceRoute, route)) return null;
    const candidates = allIncoming.filter(link => sameProjectRoute(link.from, sourceRoute));
    if (!candidates.length) return null;
    const pick = (node, inferred) => candidates.find(link => link.to.node === node && Boolean(link.inferred) === inferred);
    return (
      (route.node !== undefined && (pick(route.node, false) || pick(route.node, true)))
      || pick(undefined, false)
      || pick(undefined, true)
      || null
    );
  };

  const root = sectionEntry(catalog, route, contents);
  if (sameProjectRoute(root, route)) return null;
  if (root) {
    const rootLink = matchFromSource(root);
    if (rootLink) return formatLink(rootLink);
    const doc = admittedDoc(root);
    if (doc) return { route: root, title: doc.title };
  }

  const autoMainEntry = !root
    && catalog.library
    && !catalog.library.scoped
    && isReservedMainMap(catalog.entry?.map)
    && admittedDoc(catalog.entry)
    ? catalog.entry
    : null;
  if (sameProjectRoute(autoMainEntry, route)) return null;
  const explicitIncoming = allIncoming.filter(link => !link.inferred);
  const matchedExplicit = (route.node !== undefined && explicitIncoming.find(item => item.to.node === route.node))
    || explicitIncoming.find(item => item.to.node === undefined)
    || null;
  if (matchedExplicit) {
    const entryLink = autoMainEntry ? matchFromSource(autoMainEntry) : null;
    const preferred = entryLink && (matchedExplicit.to.node === undefined || entryLink.to.node === matchedExplicit.to.node)
      ? entryLink
      : matchedExplicit;
    return formatLink(preferred);
  }
  return null;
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
    if (route) for (const [key, value] of Object.entries({ project: selected, map: route.map, ...(route.view && { view: route.view }), ...(route.node && { node: route.node }) })) {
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
      if (!route?.view) return;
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
      if (!route?.view) return null;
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
