import test from 'node:test';
import assert from 'node:assert/strict';
import { readLaunch } from '../../src/viewer/launch.js';
import { pageKey, projectContents, unbuiltView } from '../../src/viewer/projectContents.js';
import {
  activeTabEntry,
  createProjectHistory,
  originModelMismatch,
  qualifiedDetailTargets,
  projectReturnTarget,
  readProjectRoute,
  refreshedSlotEntry,
  sectionEntry,
  unbuiltBuildCommand,
  unbuiltSourceDisplayPath,
} from '../../src/viewer/projectNavigation.js';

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

test('only links to the return view or its originating card get a return marker', () => {
  const origin = { ...overview, node: 'start' };
  const destinations = {
    page: overview, card: origin, otherCard: { ...origin, node: 'elsewhere' },
    otherView: { ...origin, view: 'leaf' }, otherMap: { ...origin, map: 'third' },
  };
  const links = Object.entries(destinations).map(([trigger, to]) => ({ from: { ...details, trigger }, to }));
  const documents = ['overview', 'third'].map(id => ({ id, status: 'available', views: [{ id: 'root' }, { id: 'leaf' }] }));
  const installation = {
    projected: new Map([['root', { nodes: Object.keys(destinations).map(id => ({ id })), edges: [] }]]),
    chain: { links: [] },
  };
  const returns = route => [...qualifiedDetailTargets({ documents, links }, details, installation, route)]
    .filter(([, target]) => target.isReturn).map(([id]) => id);
  assert.deepEqual(returns(origin), ['page', 'card']);
  assert.deepEqual(returns(undefined), []);
  links.push(links[0]);
  assert.deepEqual(returns(origin), ['card'], 'an ambiguous target cannot take the reader back');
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


test('misconfigured parents preserve reachable pages and diagnose cycles, missing targets and excessive depth', () => {
  const page = folder => ({
    id: `${folder}/${folder.split('/').at(-1)}.locus-map.json`, title: folder,
    status: 'available', views: [{ id: 'root' }],
  });
  const documents = ['a', 'a/b', 'c', 'group/d', 'main', 'a/drafts/v1'].map(page);
  const original = projectContents({ documents });
  for (const [folder, parent, reason] of [
    ['a', 'a', /cycle/], ['a', 'a/b', /cycle/], ['c', 'absent', /available topic/],
    ['c', 'group', /available topic/], ['main', 'c', /available topic/], ['a/drafts/v1', 'c', /available topic/],
  ]) {
    const contents = projectContents({ documents, sections: [{ folder, parent }] });
    assert.deepEqual(contents.rows, original.rows);
    assert.match(contents.diagnostics[0].message, reason);
  }
  const chain = Array.from({ length: 9 }, (_, i) => page(String(i)));
  const sections = chain.slice(1).map((doc, i) => ({ folder: doc.title, parent: String(i) }));
  const deep = projectContents({ documents: chain, sections });
  assert.equal(deep.rows.length, 9);
  assert.match(deep.diagnostics[0].message, /more than 8 levels/);
  const valid = projectContents({ documents: chain, sections: sections.slice(0, 7) });
  assert.equal(valid.maxDepth, 1, 'declared parents must not create indentation');
  assert.equal(valid.rowByKey.size, 9);
});

test('declared parents keep their return target without moving pages out of their physical folders', () => {
  const documents = ['a', 'a/api', 'b/api', 'b/api/drafts/new'].map(folder => ({
    id: `${folder}/${folder.split('/').at(-1)}.locus-map.json`, title: folder.split('/').at(-1),
    status: 'available', views: [{ id: 'root' }],
  }));
  const sections = [{ folder: 'b/api', parent: 'a' }];
  const tree = projectContents({ documents, sections });
  assert.deepEqual(tree.rows.map(row => row.map), [documents[0].id, documents[2].id]);
  assert.deepEqual(tree.rows[0].children.map(row => row.map), [documents[1].id]);
  assert.equal(tree.rows[1].children[0].isDraft, true);
  assert.deepEqual(projectReturnTarget({ documents, sections }, tree.rows[1], null, tree),
    { route: { map: documents[0].id, view: 'root' }, title: 'a' });
  assert.equal(tree.rowByKey.size, 4);
  const rejected = projectContents({ documents: [{ ...documents[0], pinUnavailable: true }, ...documents.slice(1)], sections });
  assert.equal(rejected.rows.length, 2);
  assert.equal(rejected.diagnostics[0].code, 'INVALID_TOPIC_PARENT');
});

test('folder captions use the real root, physical depth and own folder even for unique titles', () => {
  const docs = ['now-containers', 'now-containers/now-components', 'next-components', 'team/api/flow']
    .map((dir, i) => ({
      id: `${dir}/${dir.split('/').at(-1)}.locus-map.json`,
      title: ['Containers', 'Components', 'Components', 'Flow'][i],
      status: 'available', views: [{ id: 'root' }],
    }));
  const contents = projectContents({
    library: { folder: 'architecture' }, documents: docs,
    sections: [{ folder: 'next-components', parent: 'now-containers' }],
  });
  assert.deepEqual(docs.map(doc => {
    const { item } = contents.destination({ map: doc.id, view: 'root' });
    return [item.folderLabel, item.depth];
  }), [['now-containers/', 0], ['now-components/', 1], ['next-components/', 0], ['flow/', 2]]);
  assert.equal(contents.locations.get(docs[3].id), 'architecture/team/api/flow');
  assert.equal(contents.maxDepth, 2);
  const scoped = projectContents({
    library: { folder: 'billing', scoped: true },
    documents: [{ ...docs[0], id: 'billing.locus-map.json', sourcePath: 'billing.mjs' }, { ...docs[1], id: 'child/child.locus-map.json' }],
  });
  assert.equal(scoped.rows[0].folderLabel, 'billing/');
  assert.equal(scoped.rows[0].caption, 'billing/billing.mjs');
  assert.equal(scoped.rows[0].children[0].depth, 1);
});

test('a scoped root and namesake child keep distinct captions with or without sources', () => {
  for (const source of ['', 'api.mjs']) {
    const contents = projectContents({
      library: { folder: 'api', scoped: true },
      documents: ['', 'api/'].map(dir => ({
        id: dir + 'api.locus-map.json', status: 'available', title: 'API', views: [{ id: 'root' }],
        ...(source && { sourcePath: dir + source }),
      })),
    });
    const [root] = contents.rows;
    assert.equal(root.disambiguator, 'api/' + source);
    assert.equal(root.children[0].disambiguator, 'api/api/' + source);
  }
});

test('matching views identify the author source and view without changing the map address', () => {
  const map = 'docs/api/api.locus-map.json';
  const api = {
    id: map, sourcePath: 'docs/api/api.puml', status: 'available', title: 'API',
    views: [{ id: 'first', title: 'API' }, { id: 'second', title: 'API' }],
  };
  const contents = projectContents({ library: { folder: 'maps' }, documents: [api] });
  for (const view of ['first', 'second']) {
    const { item } = contents.destination({ map, view });
    assert.equal(item.disambiguator, `api/api.puml · ${view}`);
    assert.equal(contents.describe(item), `Document: docs/api/api.puml (view: ${view})`);
  }
  assert.equal(contents.locations.get(map), 'maps/docs/api');

  const sibling = 'other/api/api.locus-map.json';
  const mixed = projectContents({
    library: { folder: 'maps' },
    documents: [
      api,
      { id: sibling, status: 'available', title: 'API', views: [{ id: 'first', title: 'API' }] },
    ],
  });
  const { item } = mixed.destination({ map: sibling, view: 'first' });
  assert.equal(item.disambiguator, 'other/api/');
  assert.equal(mixed.describe(item), 'maps/other/api');
  assert.equal(mixed.destination({ map, view: 'second' }).item.disambiguator, 'docs/api/api.puml · second');
});

test('1-row = 1-page Contents flattens cardless folders, inlines DRAFTs, ignores legacy section.navigation, and shows visible disambiguators', () => {
  const single = (rel, title, views = [{ id: 'root', title }]) => ({
    id: rel,
    relativePath: rel,
    status: 'available',
    title,
    views,
  });

  // Acceptance control case: a/api, b/api, a/api/drafts/v1
  const control = projectContents({
    library: { folder: '.locus-map' },
    documents: [
      single('a/api/api.locus-map.json', 'API'),
      single('b/api/api.locus-map.json', 'API'),
      single('a/api/drafts/v1/v1.locus-map.json', 'V1'),
    ],
    sections: [
      // Legacy section.navigation must be ignored completely (no authored groups or groupFallback).
      {
        folder: 'a',
        title: 'Cardless A',
        navigation: [{ title: 'Legacy Authored Group', children: [{ map: 'a/api/api.locus-map.json', view: 'root' }] }],
      },
    ],
  });
  assert.equal(control.rows.length, 2, 'empty cardless folders a/ and b/ must be flattened');
  assert.deepEqual(control.rows.map(row => row.title), ['API', 'API']);
  assert.deepEqual(control.rows.map(row => row.disambiguator), ['a/api/', 'b/api/']);
  assert.deepEqual(control.rows.map(row => control.describe(row)), ['.locus-map/a/api', '.locus-map/b/api']);
  assert.equal(control.rows[0].groupFallback, undefined);
  assert.equal(control.rows[1].groupFallback, undefined);
  assert.equal(control.rows[0].children.length, 1, 'drafts/ wrapper must be flattened directly under a/api');
  assert.equal(control.rows[0].children[0].title, 'V1');
  assert.equal(control.rows[0].children[0].isDraft, true);
  assert.equal(control.rows[0].children[0].draftGroup, undefined);
  assert.equal(control.rows[1].children, undefined);
  // Breadcrumbs strictly use real ancestor pages (never cardless a/ or Drafts wrapper).
  assert.equal(control.breadcrumbs.get('a/api/api.locus-map.json'), 'API');
  assert.equal(control.breadcrumbs.get('b/api/api.locus-map.json'), 'API');
  assert.equal(control.breadcrumbs.get('a/api/drafts/v1/v1.locus-map.json'), 'API › V1');
  assert.equal(control.isDraft.has('a/api/drafts/v1/v1.locus-map.json'), true);

  // Compound sortKey keeps flattened siblings grouped (payments/* before shipping/*) and respects subfolder order.
  const grouped = projectContents({
    library: { folder: '.locus-map' },
    documents: [
      single('shipping/tracking/tracking.locus-map.json', 'Tracking'),
      single('payments/retry/retry.locus-map.json', 'Retry'),
      single('shipping/auth/auth.locus-map.json', 'Auth'),
      single('payments/auth/auth.locus-map.json', 'Auth'),
    ],
  });
  assert.deepEqual(
    grouped.rows.map(row => [row.title, row.disambiguator || row.caption]),
    [
      ['Auth', 'payments/auth/'],
      ['Retry', 'retry/'],
      ['Auth', 'shipping/auth/'],
      ['Tracking', 'tracking/'],
    ],
  );

  // Subfolder order is preserved after flattening cardless folders.
  const orderedCardless = projectContents({
    library: { folder: '.locus-map' },
    documents: [
      single('payments/auth/auth.locus-map.json', 'Auth'),
      single('payments/retry/retry.locus-map.json', 'Retry'),
      single('shipping/auth/auth.locus-map.json', 'Auth'),
    ],
    sections: [
      { folder: 'payments', order: ['retry', 'auth'] },
    ],
  });
  assert.deepEqual(
    orderedCardless.rows.map(row => row.map),
    [
      'payments/retry/retry.locus-map.json',
      'payments/auth/auth.locus-map.json',
      'shipping/auth/auth.locus-map.json',
    ],
  );

  // Drafts with no final parent lift to top level, preserve [topics."exp/drafts"] order, sort after non-drafts,
  // and never include the cardless parent title in breadcrumbs.
  const draftsOnly = projectContents({
    library: { folder: '.locus-map' },
    documents: [
      single('zebra/zebra.locus-map.json', 'Zebra'),
      single('exp/drafts/t2/t2.locus-map.json', 'Variant 2'),
      single('exp/drafts/t1/t1.locus-map.json', 'Variant 1'),
      single('alpha/alpha.locus-map.json', 'Alpha'),
    ],
    sections: [
      { folder: 'exp', title: 'Experiments Overview' },
      { folder: 'exp/drafts', order: ['t1', 't2'] },
    ],
  });
  assert.deepEqual(
    draftsOnly.rows.map(row => [row.title, Boolean(row.isDraft)]),
    [
      ['Alpha', false],
      ['Zebra', false],
      ['Variant 1', true],
      ['Variant 2', true],
    ],
  );
  assert.equal(draftsOnly.breadcrumbs.get('exp/drafts/t1/t1.locus-map.json'), 'Variant 1');
  assert.equal(draftsOnly.isDraft.has('exp/drafts/t1/t1.locus-map.json'), true);

  // Drafts beneath a real parent page inline directly at the end of siblings (no Drafts wrapper),
  // even when manifest order explicitly lists "drafts" ahead of ordinary children.
  const withFinal = projectContents({
    library: { folder: '.locus-map' },
    documents: [
      single('exp/exp.locus-map.json', 'Experiments Overview'),
      single('exp/subtopic/subtopic.locus-map.json', 'Subtopic A'),
      single('exp/drafts/t1/t1.locus-map.json', 'Variant 1'),
    ],
    sections: [
      { folder: 'exp', order: ['drafts', 'subtopic'] },
    ],
  });
  assert.equal(withFinal.rows.length, 1);
  assert.equal(withFinal.rows[0].title, 'Experiments Overview');
  assert.deepEqual(
    withFinal.rows[0].children.map(child => [child.title, Boolean(child.isDraft)]),
    [['Subtopic A', false], ['Variant 1', true]],
  );
  assert.equal(withFinal.breadcrumbs.get('exp/drafts/t1/t1.locus-map.json'), 'Experiments Overview › Variant 1');
});

test('scoped root topics own their children and cardless folders with descendant entry do not reparent siblings', () => {
  const single = (rel, title) => ({
    id: rel,
    relativePath: rel,
    status: 'available',
    title,
    views: [{ id: 'root', title }],
  });

  // Scoped topic root (e.g. locus-map view .locus-map/billing): billing.locus-map.json owns child and drafts/v1.
  const scoped = projectContents({
    library: { folder: 'billing', scoped: true },
    documents: [
      single('billing.locus-map.json', 'Billing'),
      single('child/child.locus-map.json', 'Child Topic'),
      single('drafts/v1/v1.locus-map.json', 'Draft V1'),
    ],
  });
  assert.equal(scoped.rows.length, 1);
  assert.equal(scoped.rows[0].map, 'billing.locus-map.json');
  assert.deepEqual(
    scoped.rows[0].children.map(child => [child.title, Boolean(child.isDraft)]),
    [['Child Topic', false], ['Draft V1', true]],
  );
  assert.equal(scoped.breadcrumbs.get('child/child.locus-map.json'), 'Billing › Child Topic');
  assert.equal(scoped.breadcrumbs.get('drafts/v1/v1.locus-map.json'), 'Billing › Draft V1');

  // Cardless folder with [topics."group"] entry pointing to a descendant must keep siblings side-by-side.
  const cardlessWithEntry = projectContents({
    library: { folder: '.locus-map' },
    documents: [
      single('group/api/api.locus-map.json', 'API'),
      single('group/other/other.locus-map.json', 'Other'),
    ],
    sections: [
      { folder: 'group', entry: { map: 'group/api/api.locus-map.json', view: 'root' } },
    ],
  });
  assert.equal(cardlessWithEntry.rows.length, 2, 'group/other must stay a sibling of group/api');
  assert.deepEqual(cardlessWithEntry.rows.map(row => row.title), ['API', 'Other']);
  assert.equal(cardlessWithEntry.rows[0].children, undefined);
});

test('direct links to flattened leaves preserve authored Return targets while declared roots stay suppressed', () => {
  const single = (rel, title) => ({
    id: rel,
    relativePath: rel,
    status: 'available',
    title,
    views: [{ id: 'root', title }],
  });
  const catalog = {
    library: { folder: '.locus-map' },
    documents: [
      single('a/api/api.locus-map.json', 'API A'),
      single('b/api/api.locus-map.json', 'API B'),
    ],
    links: [
      {
        from: { map: 'a/api/api.locus-map.json', view: 'root', trigger: 'gateway' },
        to: { map: 'b/api/api.locus-map.json', view: 'root' },
        sourceNodeLabel: 'Gateway',
      },
    ],
  };
  const contents = projectContents(catalog);
  assert.equal(sectionEntry(catalog, { map: 'b/api/api.locus-map.json', view: 'root' }, contents), null);
  assert.deepEqual(
    projectReturnTarget(catalog, { map: 'b/api/api.locus-map.json', view: 'root' }, null, contents),
    { route: { map: 'a/api/api.locus-map.json', view: 'root', node: 'gateway' }, title: 'Gateway' },
  );
  // A leaf without an incoming link still returns null.
  assert.equal(projectReturnTarget(catalog, { map: 'a/api/api.locus-map.json', view: 'root' }, null, contents), null);

  // When b/api IS the declared root entry, Return is suppressed unless crossed via explicit origin.
  const declaredRootCatalog = {
    ...catalog,
    sections: [{ folder: '', entry: { map: 'b/api/api.locus-map.json', view: 'root' } }],
  };
  assert.equal(
    projectReturnTarget(declaredRootCatalog, { map: 'b/api/api.locus-map.json', view: 'root' }, null, contents),
    null,
  );
});

test('stable page-address collapse keys survive sibling additions and expand deep-linked ancestors with Return to', () => {
  const doc = (rel, title, views) => ({
    id: rel,
    relativePath: rel,
    status: 'available',
    title,
    views: views.map((v, i) => ({ id: v.id, title: v.title, depth: v.depth ?? (i === 0 ? 0 : 1) })),
  });
  const baseCatalog = {
    library: { folder: '.locus-map' },
    documents: [
      doc('a/api/api.locus-map.json', 'API', [{ id: 'root', title: 'API' }]),
      doc('a/api/sub/sub.locus-map.json', 'Subtopic', [
        { id: 'main', title: 'Subtopic' },
        { id: 'deep', title: 'Deep View' },
      ]),
      doc('a/api/sub/drafts/v1/v1.locus-map.json', 'Draft V1', [{ id: 'main', title: 'Draft V1' }]),
    ],
    links: [],
  };
  const before = projectContents(baseCatalog);
  const subKey = pageKey({ map: 'a/api/sub/sub.locus-map.json', view: 'main' });
  const apiKey = pageKey({ map: 'a/api/api.locus-map.json', view: 'root' });
  assert.equal(before.initiallyCollapsed.has(subKey), true, 'nested branch should use stable map\\0view key');
  assert.equal(before.initiallyCollapsed.has(apiKey), false, 'top-level branch starts expanded');
  assert.deepEqual(
    before.destination({ map: 'a/api/sub/drafts/v1/v1.locus-map.json', view: 'main' }).ancestors,
    [apiKey, subKey],
  );
  assert.deepEqual(
    before.destination({ map: 'a/api/sub/sub.locus-map.json', view: 'deep' }).ancestors,
    [apiKey, subKey],
  );

  // Adding a new earlier sibling page must NOT alter existing collapse keys or ancestor keys.
  const after = projectContents({
    ...baseCatalog,
    documents: [
      doc('0-intro/0-intro.locus-map.json', 'Intro', [{ id: 'root', title: 'Intro' }]),
      ...baseCatalog.documents,
    ],
  });
  assert.equal(after.initiallyCollapsed.has(subKey), true);
  assert.deepEqual(
    after.destination({ map: 'a/api/sub/drafts/v1/v1.locus-map.json', view: 'main' }).ancestors,
    [apiKey, subKey],
  );

  // sectionEntry & projectReturnTarget resolve without relying on wrapper folderPath nodes.
  const nestedDraftRoute = { map: 'a/api/sub/drafts/v1/v1.locus-map.json', view: 'main' };
  assert.deepEqual(sectionEntry(baseCatalog, nestedDraftRoute, before), {
    map: 'a/api/api.locus-map.json',
    view: 'root',
  });
  assert.deepEqual(projectReturnTarget(baseCatalog, nestedDraftRoute, null, before), {
    route: { map: 'a/api/api.locus-map.json', view: 'root' },
    title: 'API',
  });
  // Top-level flattened page does not emit a redundant Return target to itself.
  assert.equal(projectReturnTarget(baseCatalog, { map: 'a/api/api.locus-map.json', view: 'root' }, null, before), null);
});

test('projectContents surfaces root, missing-folder, competing, and unavailable diagnostics without overwriting per folder', () => {
  const emptyWithRootDiagnostics = projectContents({
    library: { folder: '.locus-map' },
    documents: [],
    diagnostics: [
      { code: 'SOURCE_ROOT_REQUIRED', folder: '', message: 'taskSources require source_root.' },
      { code: 'FOLDER_CATALOG_UNAVAILABLE', folder: '', message: 'Invalid locus-map.toml syntax.' },
      { code: 'FOLDER_CONTENTS_INCOMPLETE', folder: 'missing-topic', message: 'Missing declared model.' },
    ],
  });
  assert.equal(emptyWithRootDiagnostics.rows.length, 0);
  assert.equal(emptyWithRootDiagnostics.diagnostics.length, 3);
  assert.deepEqual(
    emptyWithRootDiagnostics.diagnostics.map(item => [item.code, item.root, item.folder ?? '']),
    [
      ['SOURCE_ROOT_REQUIRED', true, ''],
      ['FOLDER_CATALOG_UNAVAILABLE', true, ''],
      ['FOLDER_CONTENTS_INCOMPLETE', false, 'missing-topic'],
    ],
  );

  // Competing primary files and broken JSON stay visible in diagnostics, never as non-clickable rows in Contents.
  const withConflicts = projectContents({
    library: { folder: '.locus-map' },
    documents: [
      {
        id: 'conflict/conflict.locus-map.json',
        relativePath: 'conflict/conflict.locus-map.json',
        status: 'unavailable',
        title: 'conflict',
        views: [],
        diagnostic: { code: 'COMPETING_PRIMARY_FILES', message: 'Competing primary files in "conflict".' },
      },
      {
        id: 'broken/broken.locus-map.json',
        relativePath: 'broken/broken.locus-map.json',
        status: 'unavailable',
        title: 'broken',
        views: [],
        diagnostic: { code: 'INVALID_PROJECT_DOCUMENT', message: 'Invalid JSON.' },
      },
    ],
    diagnostics: [
      { code: 'COMPETING_PRIMARY_FILES', folder: 'conflict', message: 'Competing primary files in "conflict".' },
    ],
  });
  assert.equal(withConflicts.rows.length, 0, 'unavailable/competing docs must not render as non-clickable nav rows');
  assert.equal(withConflicts.diagnostics.length, 2, 'duplicate competing diagnostic must be deduplicated while keeping broken doc');
  assert.deepEqual(
    withConflicts.diagnostics.map(item => [item.code, item.folder]),
    [
      ['COMPETING_PRIMARY_FILES', 'conflict'],
      ['INVALID_PROJECT_DOCUMENT', 'broken'],
    ],
  );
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

test('projectContents preserves a document sharing a stem with a subfolder and indexes multi-view subtopic roots', () => {
  const catalog = {
    library: { folder: '.locus-map' },
    documents: [
      {
        id: 'billing/overview.locus-map.json',
        relativePath: 'billing/overview.locus-map.json',
        status: 'available',
        title: 'Billing Overview',
        views: [{ id: 'root', title: 'Overview', depth: 0 }],
      },
      {
        id: 'billing/overview/details.locus-map.json',
        relativePath: 'billing/overview/details.locus-map.json',
        status: 'available',
        title: 'Billing Details',
        views: [
          { id: 'root', title: 'Details Root', depth: 0 },
          { id: 'deep', title: 'Details Deep', depth: 1 },
        ],
      },
      {
        id: 'billing/extra.locus-map.json',
        relativePath: 'billing/extra.locus-map.json',
        status: 'available',
        title: 'Extra Multi-View',
        views: [
          { id: 'v1', title: 'Extra Root', depth: 0 },
          { id: 'v2', title: 'Extra Sub', depth: 1 },
        ],
      },
    ],
    sections: [
      {
        folder: 'billing',
        title: 'Billing',
        entry: { map: 'billing/overview.locus-map.json', view: 'root' },
      },
    ],
    links: [],
  };
  const contents = projectContents(catalog);
  assert(contents.destination({ map: 'billing/overview.locus-map.json', view: 'root' }), 'folder entry is indexed');
  assert(contents.destination({ map: 'billing/overview/details.locus-map.json', view: 'root' }), 'nested multi-view root is indexed');
  assert(contents.destination({ map: 'billing/overview/details.locus-map.json', view: 'deep' }), 'nested multi-view subview is indexed');
  assert(contents.destination({ map: 'billing/extra.locus-map.json', view: 'v1' }), 'sibling multi-view root is indexed');
  assert(contents.destination({ map: 'billing/extra.locus-map.json', view: 'v2' }), 'sibling multi-view subview is indexed');

  // Also test when the shared-stem document is NOT the folder entry.
  const siblingCollision = projectContents({
    library: { folder: '.locus-map' },
    documents: [
      {
        id: 'billing/billing.locus-map.json',
        relativePath: 'billing/billing.locus-map.json',
        status: 'available',
        title: 'Billing Home',
        views: [{ id: 'root', title: 'Home', depth: 0 }],
      },
      {
        id: 'billing/topic.locus-map.json',
        relativePath: 'billing/topic.locus-map.json',
        status: 'available',
        title: 'Topic Doc',
        views: [{ id: 'root', title: 'Topic Doc', depth: 0 }],
      },
      {
        id: 'billing/topic/child.locus-map.json',
        relativePath: 'billing/topic/child.locus-map.json',
        status: 'available',
        title: 'Topic Child',
        views: [{ id: 'root', title: 'Topic Child', depth: 0 }],
      },
    ],
    sections: [],
    links: [],
  });
  assert(siblingCollision.destination({ map: 'billing/topic.locus-map.json', view: 'root' }), 'sibling doc sharing subfolder stem must not be dropped');
  assert(siblingCollision.destination({ map: 'billing/topic/child.locus-map.json', view: 'root' }), 'subfolder sharing sibling doc stem must remain');
});

test('projectReturnTarget resolves root locus-map.toml entry and incoming link for collapsed subtopic leaves', () => {
  const intakeRoute = { map: 'intake/intake.locus-map.json', view: 'intake' };
  const rulesRoute = { map: 'rules/rules.locus-map.json', view: 'rules', node: 'unique' };
  const scopedCatalog = {
    library: { folder: 'batch', scoped: true },
    entry: intakeRoute,
    documents: [
      {
        id: 'intake/intake.locus-map.json',
        relativePath: 'intake/intake.locus-map.json',
        status: 'available',
        title: 'Batch intake',
        views: [{ id: 'intake', title: 'Batch intake', depth: 0 }],
      },
      {
        id: 'rules/rules.locus-map.json',
        relativePath: 'rules/rules.locus-map.json',
        status: 'available',
        title: 'Batch rules',
        views: [{ id: 'rules', title: 'Batch rules', depth: 0 }],
      },
    ],
    sections: [
      { folder: '', title: 'Batch library', entry: intakeRoute, order: ['intake', 'rules'] },
    ],
    links: [
      {
        from: { map: 'intake/intake.locus-map.json', view: 'intake', trigger: 'store' },
        to: { map: 'rules/rules.locus-map.json', view: 'rules', node: 'unique' },
        sourceNodeLabel: 'Store unique rows',
      },
    ],
  };
  const scopedContents = projectContents(scopedCatalog);
  assert.deepEqual(projectReturnTarget(scopedCatalog, rulesRoute, null, scopedContents), {
    route: { map: 'intake/intake.locus-map.json', view: 'intake', node: 'store' },
    title: 'Store unique rows',
  });
  assert.equal(projectReturnTarget(scopedCatalog, intakeRoute, null, scopedContents), null);
});

test('projectContents makes unbuilt .mjs/.puml topics routable pages with build commands and real parent nesting', () => {
  const catalog = {
    library: { folder: '.locus-map' },
    documents: [
      {
        id: 'pending/pending.locus-map.json',
        relativePath: 'pending/pending.locus-map.json',
        sourcePath: 'pending/pending.mjs',
        status: 'unbuilt',
        title: 'pending',
        views: [],
        diagnostic: { code: 'TOPIC_UNBUILT', message: 'Topic source has not been built yet. Run: locus-map build --source .locus-map/pending/pending.mjs' },
      },
      {
        id: 'pending/drafts/v1/v1.locus-map.json',
        relativePath: 'pending/drafts/v1/v1.locus-map.json',
        status: 'available',
        title: 'Draft V1',
        views: [{ id: 'root', title: 'Draft V1', depth: 0 }],
      },
      {
        id: 'my topic/my topic.locus-map.json',
        relativePath: 'my topic/my topic.locus-map.json',
        sourcePath: 'my topic/my topic.puml',
        status: 'unbuilt',
        title: 'My Topic',
        views: [],
        diagnostic: { code: 'TOPIC_UNBUILT', message: 'Topic source has not been built yet.' },
      },
    ],
    links: [],
  };
  const result = projectContents(catalog);
  assert.equal(result.rows.length, 2);
  const mjsRow = result.rows.find(row => row.map === 'pending/pending.locus-map.json');
  assert.equal(mjsRow.unbuilt, true);
  assert.equal(mjsRow.available, true);
  assert.equal(mjsRow.view, unbuiltView);
  assert.equal(mjsRow.sourcePath, 'pending/pending.mjs');
  assert.equal(result.rows.find(row => row.title === 'My Topic').caption, 'my topic/my topic.puml');
  assert.equal(mjsRow.children.length, 1);
  assert.equal(mjsRow.children[0].title, 'Draft V1');
  assert.equal(mjsRow.children[0].isDraft, true);
  assert.equal(result.destination({ map: 'pending/pending.locus-map.json', view: unbuiltView }).item, mjsRow);
  assert.deepEqual(
    readProjectRoute('http://localhost/?project=demo&map=pending%2Fpending.locus-map.json&view=unbuilt', 'demo', overview),
    { map: 'pending/pending.locus-map.json', view: unbuiltView },
  );
  assert.deepEqual(
    projectReturnTarget(catalog, { map: 'pending/drafts/v1/v1.locus-map.json', view: 'root' }, null, result),
    { route: { map: 'pending/pending.locus-map.json', view: unbuiltView }, title: 'pending' },
  );
  assert.equal(
    unbuiltBuildCommand(catalog.documents[0], catalog),
    'locus-map build --source .locus-map/pending/pending.mjs',
  );
  // Catalog-owned Run: command wins verbatim even on scoped/custom paths.
  assert.equal(
    unbuiltBuildCommand(
      {
        sourcePath: 'pending/pending.mjs',
        diagnostic: { message: 'Topic source has not been built yet. Run: locus-map build --source .locus-map/billing/pending/pending.mjs' },
      },
      { library: { folder: 'billing', path: '/repo/.locus-map/billing' }, workspace: { projectPath: '/repo' } },
    ),
    'locus-map build --source .locus-map/billing/pending/pending.mjs',
  );
  // Fallback derives scoped and external/Personal paths accurately and uses shell-safe --out-dir for .puml.
  assert.equal(
    unbuiltSourceDisplayPath(
      { sourcePath: 'pending/pending.mjs' },
      { library: { folder: 'billing', path: '/repo/.locus-map/billing' }, workspace: { projectPath: '/repo' } },
    ),
    '.locus-map/billing/pending/pending.mjs',
  );
  assert.equal(
    unbuiltSourceDisplayPath(
      { sourcePath: 'pending/pending.mjs' },
      { library: { folder: 'maps', path: '/Users/me/.locus-map/maps' }, workspace: { projectPath: '/Users/me/.locus-map/maps' } },
    ),
    '/Users/me/.locus-map/maps/pending/pending.mjs',
  );
  assert.equal(
    unbuiltBuildCommand(catalog.documents[2], catalog),
    "locus-map build --source '.locus-map/my topic/my topic.puml' --out-dir '.locus-map/my topic/artifacts/builds/1'",
  );
});

test('nested declared section root takes precedence over parent and root entries while siblings return to it', () => {
  const catalog = {
    project: 'demo',
    library: { folder: '.locus-map', name: 'demo', scoped: false },
    entry: { map: 'overview/overview.locus-map.json', view: 'root' },
    sections: [
      {
        folder: '',
        title: 'Library Root',
        entry: { map: 'overview/overview.locus-map.json', view: 'root' },
      },
      {
        folder: 'team',
        title: 'Team',
        entry: { map: 'team/index/index.locus-map.json', view: 'root' },
      },
      {
        folder: 'team/payments',
        title: 'Payments',
        entry: { map: 'team/payments/main/main.locus-map.json', view: 'root' },
      },
    ],
    documents: [
      {
        id: 'overview/overview.locus-map.json',
        relativePath: 'overview/overview.locus-map.json',
        title: 'Overview',
        status: 'available',
        views: [{ id: 'root', title: 'Overview', family: 'semantic', depth: 0 }],
      },
      {
        id: 'team/index/index.locus-map.json',
        relativePath: 'team/index/index.locus-map.json',
        title: 'Team Index',
        status: 'available',
        views: [{ id: 'root', title: 'Team Index', family: 'semantic', depth: 0 }],
      },
      {
        id: 'team/other/other.locus-map.json',
        relativePath: 'team/other/other.locus-map.json',
        title: 'Team Other',
        status: 'available',
        views: [{ id: 'root', title: 'Team Other', family: 'semantic', depth: 0 }],
      },
      {
        id: 'team/payments/main/main.locus-map.json',
        relativePath: 'team/payments/main/main.locus-map.json',
        title: 'Payments Main',
        status: 'available',
        views: [{ id: 'root', title: 'Payments Main', family: 'semantic', depth: 0 }],
      },
      {
        id: 'team/payments/retry/retry.locus-map.json',
        relativePath: 'team/payments/retry/retry.locus-map.json',
        title: 'Retry Flow',
        status: 'available',
        views: [{ id: 'root', title: 'Retry Flow', family: 'semantic', depth: 0 }],
      },
      {
        id: 'misc/leaf/leaf.locus-map.json',
        relativePath: 'misc/leaf/leaf.locus-map.json',
        title: 'Misc Leaf',
        status: 'available',
        views: [{ id: 'root', title: 'Misc Leaf', family: 'semantic', depth: 0 }],
      },
    ],
    links: [
      {
        from: { map: 'overview/overview.locus-map.json', view: 'root', trigger: 'pay' },
        to: { map: 'team/payments/main/main.locus-map.json', view: 'root' },
        sourceNodeLabel: 'Payments Card',
      },
      {
        from: { map: 'overview/overview.locus-map.json', view: 'root', trigger: 'team' },
        to: { map: 'team/index/index.locus-map.json', view: 'root' },
        sourceNodeLabel: 'Team Card',
      },
    ],
    diagnostics: [],
  };
  const contents = projectContents(catalog);
  const rootRoute = { map: 'overview/overview.locus-map.json', view: 'root' };
  const teamRoot = { map: 'team/index/index.locus-map.json', view: 'root' };
  const teamOther = { map: 'team/other/other.locus-map.json', view: 'root' };
  const nestedRoot = { map: 'team/payments/main/main.locus-map.json', view: 'root' };
  const nestedSibling = { map: 'team/payments/retry/retry.locus-map.json', view: 'root' };
  const outsideLeaf = { map: 'misc/leaf/leaf.locus-map.json', view: 'root' };

  assert.deepEqual(sectionEntry(catalog, nestedRoot, contents), nestedRoot);
  assert.equal(projectReturnTarget(catalog, nestedRoot, null, contents), null);
  assert.deepEqual(projectReturnTarget(catalog, nestedSibling, null, contents), {
    route: nestedRoot,
    title: 'Payments Main',
  });
  assert.deepEqual(sectionEntry(catalog, teamRoot, contents), teamRoot);
  assert.equal(projectReturnTarget(catalog, teamRoot, null, contents), null);
  assert.deepEqual(sectionEntry(catalog, teamOther, contents), teamRoot);
  assert.deepEqual(projectReturnTarget(catalog, teamOther, null, contents), {
    route: teamRoot,
    title: 'Team Index',
  });
  assert.deepEqual(sectionEntry(catalog, outsideLeaf, contents), rootRoute);
  assert.deepEqual(projectReturnTarget(catalog, outsideLeaf, null, contents), {
    route: rootRoute,
    title: 'Overview',
  });

  // A pin-rejected nested section entry must fall back to the enclosing team entry.
  const pinRejectedCatalog = {
    ...catalog,
    documents: catalog.documents.map(doc => (
      doc.id === nestedRoot.map ? { ...doc, pinUnavailable: true } : doc
    )),
  };
  assert.deepEqual(sectionEntry(pinRejectedCatalog, nestedSibling, projectContents(pinRejectedCatalog)), teamRoot);
});

test('stale manifest entry.view falls back to valid namesake parent while keeping diagnostic', () => {
  const catalog = {
    project: 'demo',
    library: { folder: '.locus-map', name: 'demo', scoped: false },
    entry: { map: 'billing/billing.locus-map.json', view: 'overview' },
    sections: [
      {
        folder: 'billing',
        title: 'Billing',
        entry: { map: 'billing/billing.locus-map.json', view: 'retired' },
        rootUnavailable: true,
      },
    ],
    documents: [
      {
        id: 'billing/billing.locus-map.json',
        relativePath: 'billing/billing.locus-map.json',
        title: 'Billing',
        status: 'available',
        views: [{ id: 'overview', title: 'Billing Overview', family: 'semantic', depth: 0 }],
      },
      {
        id: 'billing/child/child.locus-map.json',
        relativePath: 'billing/child/child.locus-map.json',
        title: 'Child',
        status: 'available',
        views: [{ id: 'overview', title: 'Child Overview', family: 'semantic', depth: 0 }],
      },
      {
        id: 'billing/drafts/v1/v1.locus-map.json',
        relativePath: 'billing/drafts/v1/v1.locus-map.json',
        title: 'V1',
        status: 'available',
        views: [{ id: 'overview', title: 'V1', family: 'semantic', depth: 0 }],
      },
    ],
    links: [],
    diagnostics: [
      {
        code: 'FOLDER_CONTENTS_INCOMPLETE',
        folder: 'billing',
        message: '"billing/billing.locus-map.json" has no view named "retired". Update the entry view in locus-map.toml.',
      },
    ],
  };
  const contents = projectContents(catalog);
  assert.equal(contents.rows.length, 1);
  assert.equal(contents.rows[0].map, 'billing/billing.locus-map.json');
  assert.equal(contents.rows[0].view, 'overview');
  assert.deepEqual(
    contents.rows[0].children.map(child => [child.map, Boolean(child.isDraft)]),
    [
      ['billing/child/child.locus-map.json', false],
      ['billing/drafts/v1/v1.locus-map.json', true],
    ],
  );
  assert.ok(
    contents.diagnostics.some(item => item.code === 'FOLDER_CONTENTS_INCOMPLETE' && item.folder === 'billing'),
    JSON.stringify(contents.diagnostics),
  );
});

test('reserved main pins as the first depth-0 sidebar row using model.title without wrapping siblings or attaching Return to', () => {
  const single = (rel, title, view = 'overview') => ({
    id: rel,
    relativePath: rel,
    status: 'available',
    title,
    views: [{ id: view, title, family: 'semantic', depth: 0 }],
  });

  const catalog = {
    library: { folder: '.locus-map', scoped: false },
    entry: { map: 'main/main.locus-map.json', view: 'main' },
    documents: [
      single('alpha/alpha.locus-map.json', 'Alpha Service'),
      single('main/main.locus-map.json', 'Architecture Overview', 'main'),
      single('main/drafts/v2/v2.locus-map.json', 'Overview Draft', 'main'),
      single('zebra/zebra.locus-map.json', 'Zebra Pipeline'),
    ],
    sections: [
      { folder: '', order: ['zebra', 'alpha'] },
    ],
    links: [
      {
        from: { map: 'main/main.locus-map.json', view: 'main', trigger: 'alpha' },
        to: { map: 'alpha/alpha.locus-map.json', view: 'overview' },
        sourceNodeLabel: 'Alpha Service',
        inferred: true,
      },
      {
        from: { map: 'alpha/alpha.locus-map.json', view: 'overview', trigger: 'pipe' },
        to: { map: 'zebra/zebra.locus-map.json', view: 'overview' },
        sourceNodeLabel: 'Pipeline Handoff',
      },
    ],
  };

  const contents = projectContents(catalog);
  // main is pinned first at depth 0, followed by zebra then alpha per locus-map.toml#order.
  assert.deepEqual(
    contents.rows.map(row => [row.map, row.title, row.depth, Boolean(row.isMain)]),
    [
      ['main/main.locus-map.json', 'Architecture Overview', 0, true],
      ['zebra/zebra.locus-map.json', 'Zebra Pipeline', 0, false],
      ['alpha/alpha.locus-map.json', 'Alpha Service', 0, false],
    ],
  );
  // main only owns its own drafts, never wrapping sibling root topics.
  assert.deepEqual(contents.rows[0].children.map(child => child.map), ['main/drafts/v2/v2.locus-map.json']);
  assert.equal(contents.destination({ map: 'alpha/alpha.locus-map.json', view: 'overview' }).ancestors.length, 0);

  // Direct visit to alpha (inferred link only) does NOT attach a permanent Return to pill.
  assert.equal(projectReturnTarget(catalog, { map: 'alpha/alpha.locus-map.json', view: 'overview' }, null, contents), null);
  // Drilling down from main passes explicit origin and DOES show Return to.
  const drilldownOrigin = { route: { map: 'main/main.locus-map.json', view: 'main', node: 'alpha' }, title: 'Alpha Service' };
  assert.deepEqual(
    projectReturnTarget(catalog, { map: 'alpha/alpha.locus-map.json', view: 'overview' }, drilldownOrigin, contents),
    drilldownOrigin,
  );
  // Manual non-inferred [[links]] still provide Return to on direct visit.
  assert.deepEqual(
    projectReturnTarget(catalog, { map: 'zebra/zebra.locus-map.json', view: 'overview' }, null, contents),
    { route: { map: 'alpha/alpha.locus-map.json', view: 'overview', node: 'pipe' }, title: 'Pipeline Handoff' },
  );

  // main/drafts alone (no main/main.*) is NOT pinned first, and nested a/main is NOT pinned at root.
  const edgeCases = projectContents({
    library: { folder: '.locus-map', scoped: false },
    documents: [
      single('beta/beta.locus-map.json', 'Beta'),
      single('a/main/main.locus-map.json', 'Nested Main'),
      single('main/drafts/v1/v1.locus-map.json', 'Main Draft Only'),
    ],
    links: [],
  });
  assert.deepEqual(
    edgeCases.rows.map(row => [row.map, Boolean(row.isMain), Boolean(row.isDraft)]),
    [
      ['a/main/main.locus-map.json', false, false],
      ['beta/beta.locus-map.json', false, false],
      ['main/drafts/v1/v1.locus-map.json', false, true],
    ],
  );

  // Built reserved main prefers admitted model.title over raw "main" in [topics.main].title,
  // while respecting explicit non-"main" section titles and retaining unbuilt fallback.
  const rawMainSection = projectContents({
    library: { folder: '.locus-map', scoped: false },
    documents: [
      single('main/main.locus-map.json', 'System Atlas', 'main'),
      single('alpha/alpha.locus-map.json', 'Alpha'),
    ],
    sections: [{ folder: 'main', title: 'main' }],
    links: [],
  });
  assert.equal(rawMainSection.rows[0].title, 'System Atlas');

  const customMainSection = projectContents({
    library: { folder: '.locus-map', scoped: false },
    documents: [
      single('main/main.locus-map.json', 'System Atlas', 'main'),
    ],
    sections: [{ folder: 'main', title: 'Custom Overview' }],
    links: [],
  });
  assert.equal(customMainSection.rows[0].title, 'Custom Overview');

  const unbuiltMainFallback = projectContents({
    library: { folder: '.locus-map', scoped: false },
    documents: [
      {
        id: 'main/main.locus-map.json',
        relativePath: 'main/main.locus-map.json',
        sourcePath: 'main/main.mjs',
        status: 'unbuilt',
        title: 'main',
        views: [],
      },
    ],
    sections: [{ folder: 'main', title: 'main' }],
    links: [],
  });
  assert.equal(unbuiltMainFallback.rows[0].title, 'main');
  assert.equal(unbuiltMainFallback.rows[0].isMain, true);
});

test('readLaunch restores workspace credential before creating initial projectClient so reload refresh is authenticated', async () => {
  const requests = [];
  const fetcher = async (url, options = {}) => {
    requests.push({ url, headers: options.headers ?? {} });
    return {
      ok: true,
      async json() {
        return {
          project: 'atlas',
          entry: { map: 'main/main.locus-map.json', view: 'main' },
          documents: [{
            id: 'main/main.locus-map.json',
            relativePath: 'main/main.locus-map.json',
            modelId: 'main',
            title: 'Atlas',
            status: 'available',
            views: [{ id: 'main', title: 'Atlas', family: 'semantic', depth: 0 }],
          }],
          links: [],
          library: { name: 'Atlas', zedAvailable: false },
          mainFreshness: { status: 'project-changed', added: ['gamma'], removed: [], changed: [] },
        };
      },
    };
  };

  // On reload with stripped hash, history.state workspace credential must authenticate the initial projectClient.
  const reloadLaunch = readLaunch({
    location: { href: 'http://127.0.0.1:8181/?project=atlas' },
    history: {
      state: { locusMapVisit: { project: 'atlas', workspace: 'ws-token-reload' } },
      replaceState() {},
    },
    performance: { getEntriesByType: () => [{ type: 'reload' }] },
    fetcher,
  });
  assert.equal(reloadLaunch.workspace?.credential, 'ws-token-reload');
  const refreshed = await reloadLaunch.projectClient.readCatalog({ refresh: true });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].headers['X-Locus-Workspace'], 'ws-token-reload');
  assert.equal(refreshed.mainFreshness?.status, 'project-changed');

  // Fresh navigation (non-reload) with no hash must NOT inherit history.state workspace credential.
  requests.length = 0;
  const freshLaunch = readLaunch({
    location: { href: 'http://127.0.0.1:8181/?project=atlas' },
    history: {
      state: { locusMapVisit: { project: 'atlas', workspace: 'ws-token-reload' } },
      replaceState() {},
    },
    performance: { getEntriesByType: () => [{ type: 'navigate' }] },
    fetcher,
  });
  assert.equal(freshLaunch.workspace.credential, null);
  assert.equal(freshLaunch.workspace.client('atlas'), freshLaunch.projectClient);
  assert.equal(freshLaunch.workspace.client('other').canWrite, false);
  assert.equal(freshLaunch.workspace.client('other').workspaceCredential, undefined);
  await freshLaunch.projectClient.readCatalog({ refresh: true });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].headers['X-Locus-Workspace'], undefined);
});

test('readProjectRoute allowMissingView accepts view-less bookmarks while keeping default strict, and history preserves view-less missing routes', () => {
  const url = 'http://127.0.0.1:8181/?project=demo&map=target%2Ftarget.locus-map.json';
  const urlWithNode = `${url}&node=core`;
  assert.throws(() => readProjectRoute(url, 'demo', overview), /one project, map, and diagram/u);
  assert.deepEqual(readProjectRoute(url, 'demo', overview, { allowMissingView: true }), {
    map: 'target/target.locus-map.json',
  });
  assert.deepEqual(readProjectRoute(urlWithNode, 'demo', overview, { allowMissingView: true }), {
    map: 'target/target.locus-map.json',
    node: 'core',
  });
  assert.throws(() => readProjectRoute('http://127.0.0.1:8181/?project=demo&map=..%2Fescape.locus-map.json', 'demo', overview, { allowMissingView: true }));

  const browser = testBrowser();
  const history = createProjectHistory(browser, 'demo');
  history.start();
  assert(history.commit({ project: 'demo', route: { map: 'target/target.locus-map.json', node: 'core' } }));
  const committed = new URL(browser.location.href);
  assert.equal(committed.searchParams.get('project'), 'demo');
  assert.equal(committed.searchParams.get('map'), 'target/target.locus-map.json');
  assert.equal(committed.searchParams.get('view'), null);
  assert.equal(committed.searchParams.get('node'), 'core');
  assert.equal(committed.hash, '');
});

test('readLaunch captures validated unmatched tab bookmarks safely and strips unsafe/traversal parameters and hashes', () => {
  const replaced = [];
  const validMissing = readLaunch({
    location: new URL('http://127.0.0.1:8181/?tab=MissingProj&map=target%2Ftarget.locus-map.json&view=overview&node=core#workspace=secret'),
    history: { state: null, replaceState(_state, _title, url) { replaced.push(String(url)); } },
  });
  assert.equal(validMissing.projectClient, undefined);
  assert.equal(validMissing.workspace, undefined);
  assert.deepEqual(validMissing.missingProject, {
    tab: 'MissingProj',
    map: 'target/target.locus-map.json',
    view: 'overview',
    node: 'core',
  });
  assert.equal(replaced.length, 1);
  assert.equal(new URL(replaced[0]).hash, '');

  const unsafeMissing = readLaunch({
    location: new URL(`http://127.0.0.1:8181/?tab=${'x'.repeat(200)}&map=..%2Fescape.locus-map.json&view=__proto__`),
    history: { state: null, replaceState() {} },
  });
  assert.deepEqual(unsafeMissing.missingProject, { tab: null });

  // Raw tab validation rejects control characters (e.g. %0A) and raw length > 128 even if trimmed length <= 128.
  const controlTab = readLaunch({
    location: new URL('http://127.0.0.1:8181/?tab=B%0A'),
    history: { state: null, replaceState() {} },
  });
  assert.deepEqual(controlTab.missingProject, { tab: null });
  const paddedOversizedTab = readLaunch({
    location: new URL(`http://127.0.0.1:8181/?tab=${encodeURIComponent(' '.repeat(128) + 'B')}`),
    history: { state: null, replaceState() {} },
  });
  assert.deepEqual(paddedOversizedTab.missingProject, { tab: null });

  // Conflicting ?tab= + ?project= or ?document= must NOT construct a client or leak tokens.
  const replacedConflicting = [];
  const conflictingProject = readLaunch({
    location: new URL('http://127.0.0.1:8181/?tab=Retired&project=demo#workspace=secret&write=secret'),
    history: { state: null, replaceState(_state, _title, url) { replacedConflicting.push(String(url)); } },
  });
  assert.equal(conflictingProject.projectClient, undefined);
  assert.equal(conflictingProject.documentClient, undefined);
  assert.equal(conflictingProject.workspace, undefined);
  assert.equal(conflictingProject.initialError, undefined);
  assert.deepEqual(conflictingProject.missingProject, { tab: 'Retired', conflicting: true });
  assert.equal(replacedConflicting.length, 1);
  assert.equal(new URL(replacedConflicting[0]).hash, '');

  const replacedConflictingDoc = [];
  const conflictingDocument = readLaunch({
    location: new URL('http://127.0.0.1:8181/?tab=Retired&document=%2Ftmp%2Fa.locus-map.json#write=secret'),
    history: { state: null, replaceState(_state, _title, url) { replacedConflictingDoc.push(String(url)); } },
  });
  assert.equal(conflictingDocument.projectClient, undefined);
  assert.equal(conflictingDocument.documentClient, undefined);
  assert.equal(conflictingDocument.workspace, undefined);
  assert.equal(conflictingDocument.initialError, undefined);
  assert.deepEqual(conflictingDocument.missingProject, { tab: 'Retired', conflicting: true });
  assert.equal(replacedConflictingDoc.length, 1);
  assert.equal(new URL(replacedConflictingDoc[0]).hash, '');
});

test('projectReturnTarget prefers Contents hierarchy, library entry, and internal view chains ahead of unrelated sibling [[links]] (#154)', () => {
  const single = (rel, title, view = rel.split('/').at(-2) || 'overview') => ({
    id: rel,
    relativePath: rel,
    status: 'available',
    title,
    views: [{ id: view, title, family: 'semantic', depth: 0 }],
  });

  // 1. Issue #154 Reproduction #3:
  //    Library declares entry = { map: "main/main.locus-map.json", view: "main" },
  //    topic `engine` has an explicit [[links]] from sibling `connections` PLUS an inferred link from `main`.
  const mainRoute = { map: 'main/main.locus-map.json', view: 'main' };
  const engineRoute = { map: 'engine/engine.locus-map.json', view: 'engine' };
  const connectionsRoute = { map: 'connections/connections.locus-map.json', view: 'connections' };
  const reproCatalog = {
    library: { folder: '.locus-map', scoped: false },
    entry: mainRoute,
    sections: [
      { folder: '', entry: mainRoute, order: ['main', 'connections', 'engine'] },
    ],
    documents: [
      single('main/main.locus-map.json', 'System Atlas', 'main'),
      single('connections/connections.locus-map.json', 'Connections', 'connections'),
      single('engine/engine.locus-map.json', 'Engine Architecture', 'engine'),
    ],
    links: [
      {
        from: { ...connectionsRoute, trigger: 'eng-handoff' },
        to: engineRoute,
        sourceNodeLabel: 'Engine Handoff',
      },
      {
        from: { ...mainRoute, trigger: 'card-engine' },
        to: engineRoute,
        sourceNodeLabel: 'Engine Overview Card',
        inferred: true,
      },
    ],
  };
  const reproContents = projectContents(reproCatalog);

  // Direct open (no origin) resolves to main's inferred trigger card rather than sibling `connections`.
  assert.deepEqual(projectReturnTarget(reproCatalog, engineRoute, null, reproContents), {
    route: { ...mainRoute, node: 'card-engine' },
    title: 'Engine Overview Card',
  });

  // Even when `main` has no link to `engine` at all, direct open resolves to declared root `main` ahead of sibling `connections`.
  const noMainLinkCatalog = {
    ...reproCatalog,
    links: reproCatalog.links.filter(item => !item.inferred),
  };
  assert.deepEqual(projectReturnTarget(noMainLinkCatalog, engineRoute, null, projectContents(noMainLinkCatalog)), {
    route: mainRoute,
    title: 'System Atlas',
  });

  // Explicit navigation `origin` from `connections` still wins over `main`.
  const fromConnectionsOrigin = { route: { ...connectionsRoute, node: 'eng-handoff' }, title: 'Engine Handoff' };
  assert.deepEqual(
    projectReturnTarget(reproCatalog, engineRoute, fromConnectionsOrigin, reproContents),
    fromConnectionsOrigin,
  );

  // 2. Auto-discovered `main/main.mjs` without explicit `entry` in `locus-map.toml`:
  //    - Topic with ONLY an inferred link from `main` stays `null` (flat Contents rule).
  //    - Topic targeted by BOTH an explicit sibling [[links]] AND an inferred link from `main` prefers `main`.
  //    - Direct open of `main` itself stays `null` even if a child topic has an explicit back-link to `main`.
  const implicitMainCatalog = {
    library: { folder: '.locus-map', scoped: false },
    entry: mainRoute,
    sections: [{ folder: '', order: ['connections', 'engine', 'solo'] }],
    documents: [
      ...reproCatalog.documents,
      single('solo/solo.locus-map.json', 'Solo Topic', 'solo'),
    ],
    links: [
      ...reproCatalog.links,
      {
        from: { ...mainRoute, trigger: 'card-solo' },
        to: { map: 'solo/solo.locus-map.json', view: 'solo' },
        sourceNodeLabel: 'Solo Card',
        inferred: true,
      },
      {
        from: { ...engineRoute, trigger: 'back-home' },
        to: mainRoute,
        sourceNodeLabel: 'Back to Atlas',
      },
    ],
  };
  const implicitMainContents = projectContents(implicitMainCatalog);
  assert.equal(
    projectReturnTarget(implicitMainCatalog, { map: 'solo/solo.locus-map.json', view: 'solo' }, null, implicitMainContents),
    null,
  );
  assert.deepEqual(
    projectReturnTarget(implicitMainCatalog, engineRoute, null, implicitMainContents),
    { route: { ...mainRoute, node: 'card-engine' }, title: 'Engine Overview Card' },
  );
  assert.equal(
    projectReturnTarget(implicitMainCatalog, mainRoute, null, implicitMainContents),
    null,
  );

  // 2b. Unscoped library WITHOUT `main/` and WITHOUT valid root `entry` (so `catalog.entry` is alphabetical `firstEntry` `alpha`):
  //     `alpha` must NOT be treated as reserved `main` — explicit `[[links]]` targeting `alpha` still provide `Return to`,
  //     and links from `alpha` do NOT hijack earlier or card-specific `[[links]]` on other topics (F-1 regression).
  const alphaRoute = { map: 'alpha/alpha.locus-map.json', view: 'alpha' };
  const detailRoute = { map: 'detail/detail.locus-map.json', view: 'detail' };
  const overviewRoute = { map: 'overview/overview.locus-map.json', view: 'overview' };
  for (const rootSection of [
    { folder: '', order: ['overview', 'alpha', 'detail'] },
    { folder: '', entry: { map: 'missing/missing.locus-map.json', view: 'missing' }, rootUnavailable: true, order: ['overview', 'alpha', 'detail'] },
  ]) {
    const firstEntryCatalog = {
      library: { folder: '.locus-map', scoped: false },
      entry: alphaRoute,
      sections: [rootSection],
      documents: [
        single('alpha/alpha.locus-map.json', 'Alpha', 'alpha'),
        single('detail/detail.locus-map.json', 'Detail', 'detail'),
        single('overview/overview.locus-map.json', 'Overview', 'overview'),
      ],
      links: [
        {
          from: { ...overviewRoute, trigger: 'go-alpha' },
          to: alphaRoute,
          sourceNodeLabel: 'Open Alpha',
        },
        {
          from: { ...overviewRoute, trigger: 'go-detail-card' },
          to: { ...detailRoute, node: 'target-card' },
          sourceNodeLabel: 'Open Detail Card',
        },
        {
          from: { ...alphaRoute, trigger: 'see-detail' },
          to: detailRoute,
          sourceNodeLabel: 'See Detail from Alpha',
        },
      ],
    };
    const firstEntryContents = projectContents(firstEntryCatalog);
    assert.deepEqual(projectReturnTarget(firstEntryCatalog, alphaRoute, null, firstEntryContents), {
      route: { ...overviewRoute, node: 'go-alpha' },
      title: 'Open Alpha',
    });
    assert.deepEqual(
      projectReturnTarget(firstEntryCatalog, { ...detailRoute, node: 'target-card' }, null, firstEntryContents),
      { route: { ...overviewRoute, node: 'go-detail-card' }, title: 'Open Detail Card' },
    );
  }

  // 3. Physical Contents folder nesting (`checkout` -> `checkout/orders`) wins over both root `entry` (`main`)
  //    and unrelated sibling `[[links]]` (`billing` -> `checkout/orders`).
  const checkoutRoute = { map: 'checkout/checkout.locus-map.json', view: 'checkout' };
  const ordersRoute = { map: 'checkout/orders/orders.locus-map.json', view: 'orders' };
  const billingRoute = { map: 'billing/billing.locus-map.json', view: 'billing' };
  const nestedCatalog = {
    library: { folder: '.locus-map', scoped: false },
    entry: mainRoute,
    sections: [{ folder: '', entry: mainRoute }],
    documents: [
      single('main/main.locus-map.json', 'System Atlas', 'main'),
      single('billing/billing.locus-map.json', 'Billing', 'billing'),
      single('checkout/checkout.locus-map.json', 'Checkout', 'checkout'),
      single('checkout/orders/orders.locus-map.json', 'Orders', 'orders'),
    ],
    links: [
      {
        from: { ...billingRoute, trigger: 'settle' },
        to: ordersRoute,
        sourceNodeLabel: 'Settle Order',
      },
    ],
  };
  const nestedContents = projectContents(nestedCatalog);
  assert.deepEqual(sectionEntry(nestedCatalog, ordersRoute, nestedContents), checkoutRoute);
  assert.deepEqual(projectReturnTarget(nestedCatalog, ordersRoute, null, nestedContents), {
    route: checkoutRoute,
    title: 'Checkout',
  });
  assert.deepEqual(projectReturnTarget(nestedCatalog, checkoutRoute, null, nestedContents), {
    route: mainRoute,
    title: 'System Atlas',
  });

  // 4. Multi-view chain child view returns to its internal parent view ahead of map-level declaredParent and sibling [[links]].
  const multiViewDoc = {
    id: 'engine/engine.locus-map.json',
    relativePath: 'engine/engine.locus-map.json',
    status: 'available',
    title: 'Engine Architecture',
    views: [
      { id: 'overview', title: 'Engine Overview', family: 'semantic', depth: 0 },
      { id: 'pipeline', title: 'Scoring Pipeline', family: 'semantic', depth: 1 },
    ],
  };
  const chainCatalog = {
    library: { folder: '.locus-map', scoped: false },
    entry: mainRoute,
    sections: [
      { folder: '', entry: mainRoute },
      { folder: 'engine', parent: 'connections' },
    ],
    documents: [
      single('main/main.locus-map.json', 'System Atlas', 'main'),
      single('connections/connections.locus-map.json', 'Connections', 'connections'),
      multiViewDoc,
    ],
    links: [
      {
        from: { ...connectionsRoute, trigger: 'deep-pipe' },
        to: { map: 'engine/engine.locus-map.json', view: 'pipeline' },
        sourceNodeLabel: 'Direct Pipeline Link',
      },
    ],
  };
  const chainContents = projectContents(chainCatalog);
  const installation = {
    chain: {
      rootViewId: 'overview',
      views: [
        { id: 'overview', title: 'Engine Overview' },
        { id: 'pipeline', title: 'Scoring Pipeline' },
      ],
      links: [{ fromViewId: 'overview', trigger: 'scorer', toViewId: 'pipeline' }],
    },
    model: { nodes: [{ id: 'scorer', label: 'Scorer Subsystem' }] },
  };
  assert.deepEqual(
    projectReturnTarget(chainCatalog, { map: 'engine/engine.locus-map.json', view: 'pipeline' }, null, chainContents, installation),
    { route: { map: 'engine/engine.locus-map.json', view: 'overview', node: 'scorer' }, title: 'Scorer Subsystem' },
  );
  assert.deepEqual(
    projectReturnTarget(chainCatalog, { map: 'engine/engine.locus-map.json', view: 'overview' }, null, chainContents, installation),
    { route: connectionsRoute, title: 'Connections' },
  );
});

test('projectReturnTarget adapts click origin on same-model view changes and flags foreign models without falling through to direct-entry parents', () => {
  const payGw = 'payments/gateway/gateway.locus-map.json';
  const ordGw = 'orders/gateway/gateway.locus-map.json';
  const audit = 'payments/gateway/audit/audit.locus-map.json';
  const pay = 'payments/payments.locus-map.json';
  const main = 'main/main.locus-map.json';
  const auditRoute = { map: audit, view: 'audit' };
  const payOrigin = {
    route: { map: payGw, view: 'overview', node: 'payment-ledger' },
    title: 'Payment Ledger',
    modelId: 'payments-gateway',
  };
  const ordOrigin = {
    route: { map: ordGw, view: 'orders-gateway', node: 'payment-ledger' },
    title: 'Orders Same-ID',
    modelId: 'orders-gateway',
  };

  const makeCatalog = (
    payDoc,
    ordDoc = {
      id: ordGw,
      modelId: 'orders-gateway',
      title: 'Orders Gateway',
      status: 'available',
      views: [{ id: 'orders-gateway', title: 'Orders Gateway' }],
    },
  ) => ({
    library: { folder: '.locus-map', scoped: false },
    entry: { map: main, view: 'main' },
    sections: [
      { folder: '', entry: { map: main, view: 'main' } },
      { folder: 'payments', title: 'Payments' },
      { folder: 'payments/gateway', parent: 'payments' },
      { folder: 'payments/gateway/audit', parent: 'payments/gateway' },
    ],
    documents: [
      { id: main, modelId: 'atlas-main', title: 'Atlas Main', status: 'available', views: [{ id: 'main', title: 'Main' }] },
      { id: pay, modelId: 'payments', title: 'Payments', status: 'available', views: [{ id: 'payments', title: 'Payments' }] },
      ...(payDoc ? [payDoc] : []),
      { id: audit, modelId: 'payments-audit', title: 'Audit', status: 'available', views: [{ id: 'audit', title: 'Audit' }] },
      ...(ordDoc ? [ordDoc] : []),
    ],
    links: [],
  });

  // Same view & modelId (card removed on disk triggers missing-card notice on transition): preserve exact origin.
  const sameViewCat = makeCatalog({
    id: payGw,
    modelId: 'payments-gateway',
    title: 'Payments Gateway',
    status: 'available',
    views: [{ id: 'overview', title: 'Overview' }],
  });
  assert.deepEqual(projectReturnTarget(sameViewCat, auditRoute, payOrigin, projectContents(sameViewCat)), payOrigin);

  // Renamed view on same modelId: adapt to current root view of the SAME source map and preserve modelId.
  const renamedViewCat = makeCatalog({
    id: payGw,
    modelId: 'payments-gateway',
    title: 'Payments Gateway',
    status: 'available',
    views: [{ id: 'overview-v2', title: 'Overview v2' }],
  });
  assert.deepEqual(projectReturnTarget(renamedViewCat, auditRoute, payOrigin, projectContents(renamedViewCat)), {
    route: { map: payGw, view: 'overview-v2' },
    title: 'Payments Gateway',
    modelId: 'payments-gateway',
  });

  // Multi-view source removes origin view leaving 'summary' (same modelId): stays on same source map.
  const removedViewCat = makeCatalog({
    id: payGw,
    modelId: 'payments-gateway',
    title: 'Payments Gateway',
    status: 'available',
    views: [{ id: 'summary', title: 'Summary' }],
  });
  assert.deepEqual(projectReturnTarget(removedViewCat, auditRoute, payOrigin, projectContents(removedViewCat)), {
    route: { map: payGw, view: 'summary' },
    title: 'Payments Gateway',
    modelId: 'payments-gateway',
  });

  // Non-parent sibling origin with renamed view stays on sibling map (never jumps to declared parent).
  const siblingRenamedCat = makeCatalog(
    {
      id: payGw,
      modelId: 'payments-gateway',
      title: 'Payments Gateway',
      status: 'available',
      views: [{ id: 'overview', title: 'Overview' }],
    },
    {
      id: ordGw,
      modelId: 'orders-gateway',
      title: 'Orders Gateway',
      status: 'available',
      views: [{ id: 'orders-gateway-v2', title: 'Orders Gateway v2' }],
    },
  );
  assert.deepEqual(projectReturnTarget(siblingRenamedCat, auditRoute, ordOrigin, projectContents(siblingRenamedCat)), {
    route: { map: ordGw, view: 'orders-gateway-v2' },
    title: 'Orders Gateway',
    modelId: 'orders-gateway',
  });

  // Deleted or unavailable source map keeps origin so transition reports explicit unavailability without redirect.
  const deletedCat = makeCatalog(null);
  assert.deepEqual(projectReturnTarget(deletedCat, auditRoute, payOrigin, projectContents(deletedCat)), payOrigin);
  const unavailableCat = makeCatalog({
    id: payGw,
    modelId: 'payments-gateway',
    title: 'Payments Gateway',
    status: 'unavailable',
    views: [],
  });
  assert.deepEqual(projectReturnTarget(unavailableCat, auditRoute, payOrigin, projectContents(unavailableCat)), payOrigin);

  // Valid manifest where path was recreated with a DIFFERENT modelId (reusing parent, view, and card ID):
  // click origin stays bound and flagged modelMismatch (never falls through to declaredParent impostor or redirects),
  // while direct entry (origin = null) still follows the valid recreated parent unchanged.
  const recreatedForeignDoc = {
    id: payGw,
    modelId: 'impostor-pay-gw',
    title: 'Impostor Gateway',
    status: 'available',
    views: [{ id: 'overview', title: 'Overview' }],
  };
  const recreatedForeignCat = makeCatalog(recreatedForeignDoc);
  const recreatedContents = projectContents(recreatedForeignCat);
  assert.equal(originModelMismatch(recreatedForeignDoc, payOrigin), true);
  assert.deepEqual(projectReturnTarget(recreatedForeignCat, auditRoute, payOrigin, recreatedContents), {
    ...payOrigin,
    modelMismatch: true,
  });
  assert.deepEqual(projectReturnTarget(recreatedForeignCat, auditRoute, null, recreatedContents), {
    route: { map: payGw, view: 'overview' },
    title: 'Impostor Gateway',
  });

  // Broken TOML pinUnavailable foreign modelId: click origin flags modelMismatch (no silent redirect to payments),
  // while direct entry skips pinUnavailable impostor and uses surviving ancestor payments.
  const pinnedImpostorDoc = { ...recreatedForeignDoc, pinUnavailable: true };
  const pinnedImpostorCat = makeCatalog(pinnedImpostorDoc);
  const pinnedImpostorContents = projectContents(pinnedImpostorCat);
  assert.equal(originModelMismatch(pinnedImpostorDoc, payOrigin), true);
  assert.deepEqual(projectReturnTarget(pinnedImpostorCat, auditRoute, payOrigin, pinnedImpostorContents), {
    ...payOrigin,
    modelMismatch: true,
  });
  assert.deepEqual(projectReturnTarget(pinnedImpostorCat, auditRoute, null, pinnedImpostorContents), {
    route: { map: pay, view: 'payments' },
    title: 'Payments',
  });

  // Same-map multi-view click where renamed view collapses to current route does not self-loop.
  const sameMapOrigin = {
    route: { map: payGw, view: 'old-overview', node: 'payment-ledger' },
    title: 'Payment Ledger',
    modelId: 'payments-gateway',
  };
  const collapsedCat = makeCatalog({
    id: payGw,
    modelId: 'payments-gateway',
    title: 'Payments Gateway',
    status: 'available',
    views: [{ id: 'detail', title: 'Detail' }],
  });
  assert.deepEqual(
    projectReturnTarget(collapsedCat, { map: payGw, view: 'detail' }, sameMapOrigin, projectContents(collapsedCat)),
    { route: { map: pay, view: 'payments' }, title: 'Payments' },
  );
});

test('refreshedSlotEntry retains returnTo only for the same project and map without leaking stale entry fields', () => {
  const origin = {
    route: { map: 'payments/gateway/gateway.locus-map.json', view: 'overview', node: 'payment-ledger' },
    title: 'Payment Ledger',
    modelId: 'payments-gateway',
  };
  const auditRoute = { map: 'payments/gateway/audit/audit.locus-map.json', view: 'audit' };
  const renamedAuditRoute = { map: 'payments/gateway/audit/audit.locus-map.json', view: 'audit-v2' };

  assert.deepEqual(
    refreshedSlotEntry(
      {
        project: 'atlas',
        route: auditRoute,
        returnTo: origin,
        empty: true,
        sketchDraft: true,
        rebuild: true,
        file: { name: 'stale.json' },
        unavailableRoute: { map: 'stale/map.locus-map.json', view: 'stale' },
      },
      'atlas',
      renamedAuditRoute,
    ),
    { project: 'atlas', route: renamedAuditRoute, returnTo: origin },
  );

  assert.deepEqual(
    refreshedSlotEntry({ project: 'atlas', route: auditRoute, returnTo: origin }, 'other-project', auditRoute),
    { project: 'other-project', route: auditRoute },
  );
  assert.deepEqual(
    refreshedSlotEntry(
      { project: 'atlas', route: auditRoute, returnTo: origin },
      'atlas',
      { map: 'orders/gateway/gateway.locus-map.json', view: 'orders-gateway' },
    ),
    { project: 'atlas', route: { map: 'orders/gateway/gateway.locus-map.json', view: 'orders-gateway' } },
  );
  assert.deepEqual(
    refreshedSlotEntry({ project: 'atlas', route: auditRoute }, 'atlas', auditRoute),
    { project: 'atlas', route: auditRoute },
  );
});

test('activeTabEntry preserves all active entry fields for the selected project and drops foreign project entries', () => {
  const origin = {
    route: { map: 'payments/gateway/gateway.locus-map.json', view: 'overview', node: 'payment-ledger' },
    title: 'Alpha Payment Ledger',
    modelId: 'alpha-payments-gateway',
  };
  const routedEntry = {
    project: 'alpha',
    route: { map: 'payments/gateway/audit/audit.locus-map.json', view: 'audit', node: 'reconciler' },
    returnTo: origin,
    empty: false,
  };
  assert.strictEqual(activeTabEntry(routedEntry, 'alpha'), routedEntry);

  const sketchEntry = { project: 'alpha', route: null, sketchDraft: true, empty: false };
  assert.strictEqual(activeTabEntry(sketchEntry, 'alpha'), sketchEntry);

  const importedFile = { name: 'detached.locus-map.json' };
  const fileEntry = { project: 'alpha', route: undefined, file: importedFile, rebuild: true, empty: false };
  assert.strictEqual(activeTabEntry(fileEntry, 'alpha'), fileEntry);

  assert.deepEqual(
    activeTabEntry({ route: routedEntry.route, returnTo: origin }, 'alpha'),
    { project: 'alpha', route: routedEntry.route, returnTo: origin },
  );
  assert.deepEqual(activeTabEntry(routedEntry, 'beta'), { project: 'beta', route: undefined });
  assert.deepEqual(activeTabEntry(null, 'alpha'), { project: 'alpha', route: undefined });
});
