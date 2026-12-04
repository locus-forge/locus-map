const cloneCamera = camera => camera ? structuredClone(camera) : null;

export function cameraFromAppState(appState) {
  const zoom = appState?.zoom?.value;
  if (![appState?.scrollX, appState?.scrollY, zoom].every(Number.isFinite) || zoom <= 0) return null;
  return { scrollX: appState.scrollX, scrollY: appState.scrollY, zoom: { value: zoom } };
}

// Linked diagrams form a DAG, not necessarily a tree. Use the shortest root
// path, breaking ties by declared link order, for one stable navigation tree.
function createViewHierarchy(chain) {
  const paths = new Map([[chain.rootViewId, [chain.rootViewId]]]);
  const children = new Map(chain.views.map(view => [view.id, []]));
  const pending = [chain.rootViewId];
  for (let index = 0; index < pending.length; index++) {
    const source = pending[index];
    for (const link of chain.links) {
      if (link.fromViewId !== source || paths.has(link.toViewId)) continue;
      paths.set(link.toViewId, [...paths.get(source), link.toViewId]);
      children.get(source).push(link.toViewId);
      pending.push(link.toViewId);
    }
  }
  const rows = [];
  const walk = (viewId, depth) => {
    rows.push({ viewId, depth });
    for (const child of children.get(viewId)) walk(child, depth + 1);
  };
  walk(chain.rootViewId, 0);
  return { paths, rows };
}

/** Session-only navigation state. Chain data remains immutable and cameras never enter it. */
export function createViewChainState(chain, initialViewId = chain.rootViewId) {
  let currentViewId = initialViewId;
  let stack = [];
  const cameras = new Map();
  const views = new Set(chain.views.map(view => view.id));
  const hierarchy = createViewHierarchy(chain);
  const saveCamera = camera => {
    const snapshot = cloneCamera(camera);
    if (snapshot) cameras.set(currentViewId, snapshot);
  };
  const visit = (targetViewId, camera) => {
    if (!views.has(targetViewId) || targetViewId === currentViewId) return false;
    saveCamera(camera);
    stack = [...stack, currentViewId];
    currentViewId = targetViewId;
    return true;
  };
  return {
    // Drilldown still requires a real admitted link from the current diagram.
    navigate(targetViewId, camera) {
      return chain.links.some(link => link.fromViewId === currentViewId && link.toViewId === targetViewId)
        && visit(targetViewId, camera);
    },
    // The sidebar selects any admitted view, using the same history and cameras.
    selectView: visit,
    back(camera) {
      const previous = stack.at(-1);
      if (!previous) return false;
      saveCamera(camera);
      currentViewId = previous;
      stack = stack.slice(0, -1);
      return true;
    },
    resetToRoot(camera) {
      saveCamera(camera);
      currentViewId = chain.rootViewId;
      stack = [];
      return true;
    },
    cameraFor(viewId) { return cloneCamera(cameras.get(viewId)); },
    get currentViewId() { return currentViewId; },
    get previousViewId() { return stack.at(-1) ?? null; },
    get breadcrumbViewIds() { return [...hierarchy.paths.get(currentViewId)]; },
    get navigationRows() { return hierarchy.rows.map(row => ({ ...row })); },
    get snapshot() {
      return {
        currentViewId,
        stack: [...stack],
        cameras: Object.fromEntries([...cameras].map(([id, camera]) => [id, cloneCamera(camera)])),
      };
    },
  };
}
