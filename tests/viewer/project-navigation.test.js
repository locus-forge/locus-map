import test from 'node:test';
import assert from 'node:assert/strict';
import { projectContents } from '../../src/viewer/projectContents.js';
import { createProjectHistory, qualifiedDetailTargets, projectReturnTarget, readProjectRoute } from '../../src/viewer/projectNavigation.js';

const overview = { map: 'overview', view: 'root' };
const details = { map: 'details', view: 'root' };

function testBrowser() {
  const initialUrl = 'http://127.0.0.1:4180/?project=demo&map=overview&view=root';
  const entries = [{ url: initialUrl, state: null }];
  const browser = new EventTarget();
  let cursor = 0;
  browser.location = { get href() { return entries[cursor].url; } };
  const entry = (state, _title, address) => ({ state, url: String(address) });
  const go = delta => {
    const index = cursor + delta;
    if (index < 0 || index >= entries.length) return;
    cursor = index;
    browser.dispatchEvent(Object.assign(new Event('popstate'), { state: entries[cursor].state }));
  };
  browser.history = {
    get state() { return entries[cursor].state; },
    get length() { return entries.length; },
    replaceState(...args) { entries[cursor] = entry(...args); },
    pushState(...args) { entries.splice(++cursor, entries.length, entry(...args)); },
    go,
    back() { go(-1); },
    forward() { go(1); },
  };
  return browser;
}

test('project startup requires exactly one qualified map and view, with an entry default', () => {
  const route = query => readProjectRoute(`http://localhost/?project=demo${query}`, 'demo', overview);
  assert.deepEqual(route(''), overview);
  assert.deepEqual(route('&map=details&view=root'), details);
  assert.deepEqual(route('&map=details&view=root&node=gate'), { ...details, node: 'gate' });
  assert.throws(() => route('&node=gate'));
  assert.throws(() => route('&map=details&view=root&node=a&node=b'));
  for (const query of ['&map=details', '&view=root', '&map=a&map=b&view=root',
    '&map=details&view=__proto__', '&map=..%2Fdetails&view=root', '&project=other']) {
    assert.throws(() => route(query), /one project, map, and diagram/u);
  }
});

test('cancelling a Back traversal restores the confirmed entry and keeps Forward', async () => {
  const browser = testBrowser();
  const history = createProjectHistory(browser, 'demo');
  const events = [];
  history.start();
  history.listen((entry, position) => events.push({ entry, position }));
  assert(history.commit({ route: overview }));
  assert.equal(browser.history.length, 1);
  assert(history.commit({ route: details }));
  assert(history.commit({ route: { ...details, view: 'leaf' } }));
  history.back();
  assert.deepEqual(events.at(-1).entry.route, details);
  await history.restore();
  assert.equal(new URL(browser.location.href).searchParams.get('view'), 'leaf');
  assert.equal(events.length, 1, 'rollback popstate must not be interpreted as another visit');
  history.back();
  const back = events.at(-1);
  assert(history.commit(back.entry, back.position));
  browser.history.forward();
  assert.equal(events.at(-1).entry.route.view, 'leaf');
  assert.equal(browser.history.length, 3);
});

test('project cameras and Inspector actions are qualified by both map and view', () => {
  const history = createProjectHistory(testBrowser(), 'demo');
  const first = { zoom: { value: .6 }, scrollX: 8, scrollY: 10 };
  const second = { zoom: { value: .8 }, scrollX: 18, scrollY: 20 };
  history.rememberCamera(overview, first);
  history.rememberCamera(details, second);
  assert.deepEqual(history.cameraFor(overview), first);
  assert.deepEqual(history.cameraFor({ ...overview, node: 'other-card' }), first);
  assert.equal(history.cameraFor(overview, 'another-project'), null);
  assert.deepEqual(history.cameraFor(details), second);

  const external = (trigger, to = details) => ({ from: { ...overview, trigger }, to });
  const catalog = { documents: [{ id: 'details', status: 'unavailable', views: [] }], links: [
    external('ghost'), external('local'), external('external'),
    { ...external('ambiguous'), diagnostic: { code: 'AMBIGUOUS_PROJECT_LINK', message: 'Competing destinations.' } },
  ] };
  const installation = {
    chain: {
      views: [{ id: 'inside', title: 'Inside' }],
      links: [{ fromViewId: 'root', toViewId: 'inside', trigger: 'local' }],
    },
    projected: new Map([['root', { nodes: [{ id: 'local' }], edges: [{ id: 'external' }, { id: 'ambiguous' }] }]]),
  };
  const targets = qualifiedDetailTargets(catalog, overview, installation);
  assert.equal(targets.has('ghost'), false);
  assert.deepEqual(targets.get('local').destination.to, { map: 'overview', view: 'inside' });
  assert.deepEqual(targets.get('external').destination, external('external'));
  assert.match(targets.get('external').diagnostic, /details\/root/u);
  assert.equal(targets.get('ambiguous').disabled, true);
});

test('a reload can traverse a pre-reload visit using its public address', () => {
  const browser = testBrowser();
  const first = createProjectHistory(browser, 'demo');
  first.start();
  first.commit({ route: overview });
  first.commit({ route: details });

  const reload = createProjectHistory(browser, 'demo');
  reload.start();
  reload.commit({ route: readProjectRoute(browser.location.href, 'demo', overview) });
  assert.equal(reload.canBack, true);
  reload.listen((entry, index, url) => {
    assert(reload.commit(entry ?? { route: readProjectRoute(url, 'demo', overview) }, index));
  });
  browser.history.back();
  assert.deepEqual(readProjectRoute(browser.location.href, 'demo', overview), overview);
  browser.history.forward();
  assert.deepEqual(readProjectRoute(browser.location.href, 'demo', overview), details);
  assert.equal(browser.history.length, 2);
});

test('a new traversal can supersede the rollback of a refused traversal', async () => {
  const browser = testBrowser();
  const history = createProjectHistory(browser, 'demo');
  const events = [];
  history.start();
  history.listen((entry, position) => events.push({ entry, position }));
  history.commit({ route: overview });
  history.commit({ route: details });
  history.commit({ route: { ...details, view: 'leaf' } });
  history.back();

  const go = browser.history.go;
  let rollback;
  browser.history.go = delta => { rollback = delta; };
  const restoring = history.restore();
  assert.equal(rollback, 1);
  // The browser delivered an additional Back before the rollback settled.
  go(-1);
  await restoring;
  const visited = events.at(-1);
  assert.deepEqual(visited.entry.route, overview);
  assert(history.commit(visited.entry, visited.position));
  await history.restore();
  assert.equal(browser.history.length, 3);
});


test('folder contents preserve repeated titles, authored groups and unlisted views at their registered locations', () => {
  const doc = (id, relativePath) => ({ id, relativePath, status: 'available', title: 'Same root',
    views: [{ id: 'root', title: 'Diagram' }, { id: 'leaf', title: 'Appendix' }] });
  const leaf = { map: 'a', view: 'leaf', available: true, title: 'Appendix' };
  const card = { ...leaf, node: 'result', title: 'Finding' };
  const contents = projectContents({ folder: '.locus-map', entry: { map: 'a', view: 'root' },
    documents: [doc('a', 'first/a.locus-map.json'), doc('b', 'second/b.locus-map.json')],
    navigation: [{ title: 'Authored group', children: [leaf, card] }] });
  assert.equal(contents.rows.length, 2);
  assert.deepEqual(contents.rows.map(item => contents.describe(item)), ['.locus-map/first', '.locus-map/second']);
  assert.equal(contents.locations.get('b'), '.locus-map/second');
  assert.equal(contents.rows[0].children[0].title, 'Authored group');
  assert.equal(contents.rows[0].children[0].map, leaf.map);
  assert.equal(contents.rows[0].children[0].view, leaf.view);
  assert.equal(contents.destination(leaf).item.title, 'Appendix');
  assert.deepEqual(contents.destination(card).ancestors, [0, 0]);
  assert.equal(contents.destination({ ...leaf, node: 'another-card' }).item, leaf);
  assert.equal(contents.describe(contents.destination(leaf).item), 'Document: a (view: leaf)');
  assert.equal(contents.destination({ map: 'b', view: 'leaf' }).item.title, 'Appendix');
  assert.equal(contents.rows[0].children.length, 1);
});

test('direct links return to their authored source while only an actual crossing adds a return on the root', () => {
  const route = { ...details, node: 'item' };
  const link = { from: { ...overview, trigger: 'source' }, to: route, sourceNodeLabel: 'Source block' };
  const catalog = { entry: overview, documents: [{ id: overview.map, status: 'available', title: 'Root' }], links: [link] };
  const source = { route: { ...overview, node: 'source' }, title: 'Source block' };
  assert.deepEqual(projectReturnTarget(catalog, route), source);
  assert.equal(projectReturnTarget(catalog, source.route), null);
  const origin = { route, title: 'Item' };
  assert.equal(projectReturnTarget(catalog, source.route, origin), origin);
});

test('a reloaded tab retains the camera per canvas, while a fresh launch starts in Fit', () => {
  const storage = new Map();
  const browser = testBrowser();
  browser.sessionStorage = { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) };
  const first = createProjectHistory(browser, 'demo');
  first.start();
  const camera = { scrollX: 2, scrollY: 3, zoom: { value: .42 } };
  first.rememberCamera({ ...overview, node: 'alpha' }, camera);
  const reload = createProjectHistory(browser, 'demo');
  assert.deepEqual(reload.cameraFor({ ...overview, node: 'beta' }), camera);
  const fresh = testBrowser();
  fresh.sessionStorage = browser.sessionStorage;
  assert.equal(createProjectHistory(fresh, 'demo').cameraFor(overview), null);
  first.rememberCamera(overview, null);
  assert.equal(first.cameraFor(overview), null);
  assert.equal(createProjectHistory(browser, 'demo').cameraFor(overview), null);
});

test('standalone library files do not inherit another folder, and direct internal views return to a real trigger', () => {
  const lone = { map: 'loose.locus-map.json', view: 'main' };
  const root = { map: 'alpha/a.locus-map.json', view: 'main' };
  const catalog = { library: {}, entry: root, documents: [{ id: root.map, status: 'available', title: 'Other', views: [{ id: 'main' }] }], links: [] };
  assert.equal(projectReturnTarget(catalog, lone), null);
  const node = { id: 'source', label: 'Origin' };
  const chain = { rootViewId: 'main', views: [{ id: 'main' }, { id: 'details' }],
    links: [{ fromViewId: 'main', toViewId: 'details', trigger: node.id }] };
  assert.deepEqual(projectReturnTarget(catalog, { ...lone, view: 'details' }, null, null, { chain, model: { nodes: [node] } }),
    { route: { ...lone, node: node.id }, title: node.label });
  assert.equal(projectReturnTarget({ ...catalog, entry: { ...root, view: 'missing' }, library: undefined }, lone), null);
  const linked = { from: { ...root, trigger: 'source' }, to: lone, sourceNodeLabel: 'Origin' };
  assert.deepEqual(projectReturnTarget({ ...catalog, entry: null, links: [linked] }, lone),
    { route: { ...root, node: 'source' }, title: 'Origin' });
});

test('operator section selection survives a replace and a project transition without exposing it in a map address', async () => {
  const browser = testBrowser();
  const history = createProjectHistory(browser, 'demo', 'operator', true);
  history.start();
  assert.equal(browser.history.state.locusMapVisit.section, 'tasks');
  const address = browser.location.href;
  history.selectSection(false);
  assert.equal(browser.history.state.locusMapVisit.section, undefined);
  assert.equal(browser.location.href, address);
  assert(history.commit({ project: 'demo', route: overview }));
  assert(history.commit({ project: 'another', route: overview }));
  history.selectSection(true);
  assert.equal(browser.history.state.locusMapVisit.section, 'tasks');
  assert.equal(browser.history.state.locusMapVisit.project, 'another');
  assert(!browser.location.href.includes('tasks'));
  let previous;
  history.listen((entry, index) => { previous = { entry, index }; });
  history.back();
  assert(history.commit(previous.entry, previous.index));
  assert.equal(browser.history.state.locusMapVisit.project, 'demo');
  assert.equal(browser.history.state.locusMapVisit.section, 'tasks');
  browser.history.forward();
  history.selectSection(false);
  await history.restore();
  assert.equal(browser.history.state.locusMapVisit.project, 'demo');
  assert.equal(browser.history.state.locusMapVisit.section, undefined);
  const shared = createProjectHistory(browser, 'demo', undefined, true);
  shared.start();
  shared.selectSection(true);
  assert.equal(browser.history.state.locusMapVisit.section, undefined);
  assert.equal(browser.history.state.locusMapVisit.workspace, undefined);
});
