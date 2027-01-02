import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { buildProjectCatalogSnapshot, openProjectLibrary, parseLibraryManifest } from '../../scripts/lib/project-catalog.mjs';
import { projectContents } from '../../src/viewer/projectContents.js';
import { projectReturnTarget } from '../../src/viewer/projectNavigation.js';
import { readProjectRegistry, readWorkspaceRegistry } from '../../scripts/lib/project-registry.mjs';
import { startMapViewer } from '../../scripts/lib/map-viewer-server.mjs';
import { projectView } from '../../src/adapter/chain.js';
import { loadChainBundle, saveChainBundle } from '../../src/bundle/chain.js';
import { openLocalDocument, openStableDocumentFile } from '../../src/bundle/localDocument.mjs';
import { createProjectClient } from '../../src/bundle/projectClient.js';
import { localFileVersion } from '../../src/freshness/local.js';
import { sceneFor } from '../adapter/helpers.js';
import { documentInput, documentText, styledDocument } from '../fixtures/document.mjs';
import { installSuiteStateDir, isolateStateDir } from '../helpers/local-state.mjs';

await installSuiteStateDir();

const overviewMap = 'overview/overview.locus-map.json';
const detailMap = 'overview/nested/nested.locus-map.json';
const link = (trigger, map = detailMap, view = 'overview') => ({
  from: { map: overviewMap, view: 'overview', trigger }, to: { map, view },
});
const lock = file => path.join(path.dirname(file), `.${path.basename(file)}.locus-map.lock`);

function tomlValue(value) {
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(tomlValue).join(', ')}]`;
  return `{ ${Object.entries(value).map(([k, v]) => `${JSON.stringify(k)} = ${tomlValue(v)}`).join(', ')} }`;
}

function serializeManifest(manifest) {
  const lines = [];
  if (manifest.version !== undefined) lines.push(`version = ${manifest.version}`);
  if (manifest.title !== undefined) lines.push(`title = ${JSON.stringify(manifest.title)}`);
  if (manifest.entry !== undefined) lines.push(`entry = ${tomlValue(manifest.entry)}`);
  if (manifest.order !== undefined) lines.push(`order = ${tomlValue(manifest.order)}`);
  if (manifest.navigation !== undefined) lines.push(`navigation = ${tomlValue(manifest.navigation)}`);
  if (manifest.models && Object.keys(manifest.models).length) {
    lines.push('[models]');
    for (const [k, v] of Object.entries(manifest.models)) lines.push(`${JSON.stringify(k)} = ${JSON.stringify(v)}`);
  }
  for (const item of manifest.links ?? []) {
    lines.push('[[links]]');
    lines.push(`from = ${tomlValue(item.from)}`);
    lines.push(`to = ${tomlValue(item.to)}`);
  }
  for (const [folder, section] of Object.entries(manifest.topics ?? {})) {
    lines.push(`[topics.${JSON.stringify(folder)}]`);
    if (section.title !== undefined) lines.push(`title = ${JSON.stringify(section.title)}`);
    if (section.parent !== undefined) lines.push(`parent = ${JSON.stringify(section.parent)}`);
    if (section.entry !== undefined) lines.push(`entry = ${tomlValue(section.entry)}`);
    if (section.order !== undefined) lines.push(`order = ${tomlValue(section.order)}`);
    if (section.navigation !== undefined) lines.push(`navigation = ${tomlValue(section.navigation)}`);
    if (section.models !== undefined) lines.push(`models = ${tomlValue(section.models)}`);
  }
  for (const item of manifest.taskSources ?? []) {
    lines.push('[[taskSources]]');
    for (const [k, v] of Object.entries(item)) lines.push(`${k} = ${tomlValue(v)}`);
  }
  for (const item of manifest.mapSources ?? []) {
    lines.push('[[mapSources]]');
    for (const [k, v] of Object.entries(item)) lines.push(`${k} = ${tomlValue(v)}`);
  }
  return lines.join('\n') + '\n';
}

async function setup(t) {
  const folder = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'map-project-')));
  const distDir = path.join(folder, 'dist'), root = path.join(folder, '.locus-map');
  const manifestFile = path.join(root, 'locus-map.toml');
  const overview = path.join(root, overviewMap);
  const detail = path.join(root, detailMap);
  const manifest = {
    version: 1,
    title: 'Architecture',
    entry: { map: overviewMap, view: 'overview' },
    models: {
      [overviewMap]: documentInput().model.id,
      [detailMap]: documentInput().model.id,
    },
    links: [link('gate')],
  };
  const viewers = [];
  t.after(async () => {
    try { for (const viewer of viewers) await viewer.close(); }
    finally { await fs.rm(folder, { recursive: true, force: true }); }
  });
  await fs.mkdir(path.dirname(overview), { recursive: true });
  await fs.mkdir(path.dirname(detail), { recursive: true });
  await fs.mkdir(distDir);
  await fs.writeFile(path.join(distDir, 'index.html'), '<!doctype html><title>Project route test</title>');
  const initialText = await documentText();
  await Promise.all([fs.writeFile(overview, initialText), fs.writeFile(detail, initialText)]);
  return {
    folder, root, manifest, manifestFile, initialText, overview, detail,
    async start(options = {}) {
      const useLibrary = Boolean(options.libraryRoot);
      if (!useLibrary && options.writeManifest !== false) {
        await fs.writeFile(manifestFile, serializeManifest(manifest));
      }
      const { writeManifest: _ignore, ...viewerOpts } = options;
      const viewer = await startMapViewer({ topicPath: useLibrary ? undefined : root, distDir, ...viewerOpts });
      viewers.push(viewer);
      const address = new URL(viewer.url);
      const token = new URLSearchParams(address.hash.slice(1)).get('write');
      const url = (suffix = '', map) => `${address.origin}/api/project${suffix}?${new URLSearchParams({
        project: address.searchParams.get('project'), ...(map && { map }),
      })}`;
      const fetcher = (request, options = {}) => fetch(request, { ...options, headers: { Origin: address.origin, ...options.headers } });
      return { ...viewer, address, token, fetcher, endpoint: url, client: createProjectClient({ url: viewer.url, fetcher }) };
    },
  };
}

test('topic parents guide returns and the author snapshot while Contents follows folders', async t => {
  const fixture = await setup(t);
  const delivery = 'delivery/delivery.locus-map.json';
  const gates = 'gates/gates.locus-map.json';
  for (const file of [delivery, gates]) {
    await fs.mkdir(path.dirname(path.join(fixture.root, file)));
    await fs.writeFile(path.join(fixture.root, file), fixture.initialText);
  }
  fixture.manifest.topics = {
    delivery: { parent: 'gates', title: 'Delivery' },
    gates: { parent: 'overview', title: 'Gates' },
    overview: { title: 'Lifecycle', order: ['nested', 'gates'] },
  };
  fixture.manifest.links = [link('gate', delivery)];
  const viewer = await fixture.start({ readOnly: true });
  const catalog = await viewer.client.readCatalog();
  const contents = projectContents(catalog);
  const route = { map: delivery, view: 'overview' };
  assert.deepEqual(contents.rows.map(row => row.map).sort(), [delivery, gates, overviewMap].sort());
  assert.deepEqual(contents.rows.find(row => row.map === overviewMap).children.map(row => row.map), [detailMap]);
  assert.equal(contents.breadcrumbs.get(delivery), 'Delivery');
  assert.equal(contents.locations.get(delivery), '.locus-map/delivery');
  assert.deepEqual(contents.destination(route).ancestors, []);
  assert.equal(contents.initiallyCollapsed.size, 0);
  assert.deepEqual(projectReturnTarget(catalog, route, null, contents),
    { route: { map: gates, view: 'overview' }, title: 'Gates' });
  const origin = { route: { map: overviewMap, view: 'overview', node: 'gate' }, title: 'Source card' };
  assert.deepEqual(projectReturnTarget(catalog, route, origin, contents), origin);
  assert.deepEqual(catalog.links[0].to, route);
  const snapshot = await buildProjectCatalogSnapshot(fixture.root);
  assert.deepEqual(snapshot.topics[0].children.map(item => item.slug), ['overview/nested', 'gates']);
  assert.equal(snapshot.topics[0].children[1].children[0].mapPath, '.locus-map/' + delivery);

  // Removing the parent changes only the return target on refresh.
  delete fixture.manifest.topics.delivery.parent;
  await fs.writeFile(fixture.manifestFile, serializeManifest(fixture.manifest));
  const refreshed = await viewer.client.readCatalog({ refresh: true });
  const flat = projectContents(refreshed);
  assert.deepEqual(flat.destination(route).ancestors, []);
  assert.deepEqual(projectReturnTarget(refreshed, route, null, flat).route, origin.route);
});

test('locus-map.toml resolves card labels in links and rejects navigation key', async t => {
  const fixture = await setup(t);
  const destination = { map: detailMap, view: 'overview', node: 'gate' };
  const missing = { ...destination, node: 'absent' };
  fixture.manifest.links[0].to = destination;
  fixture.manifest.links.push({ from: { map: overviewMap, view: 'overview', trigger: documentInput().model.edges[0].id }, to: destination });
  const viewer = await fixture.start({ readOnly: true });
  const catalog = await viewer.client.readCatalog();
  const gateLabel = documentInput().model.nodes.find(node => node.id === 'gate').label;
  assert.deepEqual(catalog.links[0].to, destination);
  assert.equal(catalog.links[0].sourceNodeLabel, gateLabel);
  assert.equal(catalog.links[0].targetNodeLabel, gateLabel);
  assert.equal(Object.hasOwn(catalog.links[1], 'sourceNodeLabel'), false);
  assert.equal(catalog.links[1].targetNodeLabel, gateLabel);
  for (const field of ['sourceNodeLabel', 'targetNodeLabel']) {
    const malformed = { ...catalog, links: [{ ...catalog.links[0], [field]: [] }] };
    const client = createProjectClient({ url: viewer.address.href, fetcher: () => Response.json(malformed) });
    await assert.rejects(client.readCatalog(), error => error.code === 'INVALID_RESPONSE');
  }
  fixture.manifest.links[0].to = missing;
  const staleViewer = await fixture.start({ readOnly: true });
  const stale = await staleViewer.client.readCatalog();
  assert.match(stale.links[0].diagnostic.message, /destination card "absent"/);

  assert.throws(
    () => parseLibraryManifest(serializeManifest({ ...fixture.manifest, navigation: [destination] })),
    /Unexpected setting in locus-map\.toml: navigation/,
  );
  assert.throws(
    () => parseLibraryManifest(serializeManifest({
      version: 1,
      topics: { overview: { navigation: [{ map: 'overview.locus-map.json', view: 'overview' }] } },
    })),
    /Unexpected setting in topic section "overview": navigation/,
  );
});

test('locus-map.toml admits [[links]] targeting .excalidraw sketches without node anchors', async t => {
  const fixture = await setup(t);
  const sketchMap = 'notes/notes.excalidraw';
  await fs.mkdir(path.join(fixture.root, 'notes'), { recursive: true });
  await fs.writeFile(
    path.join(fixture.root, sketchMap),
    JSON.stringify({ type: 'excalidraw', version: 2, elements: [], appState: {}, files: {} }),
  );
  const sketchLink = {
    from: { map: overviewMap, view: 'overview', trigger: 'gate' },
    to: { map: sketchMap, view: 'sketch' },
  };
  const badViewLink = {
    from: { map: overviewMap, view: 'overview', trigger: documentInput().model.edges[0].id },
    to: { map: sketchMap, view: 'overview' },
  };
  fixture.manifest.links = [sketchLink, badViewLink];

  const viewer = await fixture.start({ readOnly: true });
  const catalog = await viewer.client.readCatalog();
  const admittedSketchLink = catalog.links.find(item => item.from.trigger === 'gate');
  assert.deepEqual(admittedSketchLink.to, { map: sketchMap, view: 'sketch' });
  assert.equal(admittedSketchLink.status, undefined);
  assert.equal(admittedSketchLink.diagnostic, undefined);

  const rejectedViewLink = catalog.links.find(item => item.from.trigger === documentInput().model.edges[0].id);
  assert.equal(rejectedViewLink.status, 'unavailable');
  assert.equal(rejectedViewLink.diagnostic.code, 'PROJECT_TARGET_UNAVAILABLE');

  const preview = await viewer.client.previewDocument(sketchMap);
  assert.equal(preview.kind, 'sketch');
  assert.equal(preview.path, sketchMap);

  // Sketches have no node anchors: node on a .excalidraw target must be rejected in both manifest and client.
  assert.throws(
    () => parseLibraryManifest(serializeManifest({
      version: 1,
      links: [{
        from: { map: overviewMap, view: 'overview', trigger: 'gate' },
        to: { map: sketchMap, view: 'sketch', node: 'gate' },
      }],
    })),
    /portable relative document path/,
  );
  const malformedCatalog = {
    ...catalog,
    links: [{ ...admittedSketchLink, to: { map: sketchMap, view: 'sketch', node: 'gate' } }],
  };
  const strictClient = createProjectClient({ url: viewer.address.href, fetcher: () => Response.json(malformedCatalog) });
  await assert.rejects(strictClient.readCatalog(), error => error.code === 'INVALID_RESPONSE');
});

test('library public catalog and reads create no file locks and expose isolated /api/runtime', async t => {
  const fixture = await setup(t);
  const viewer = await fixture.start({ readOnly: true });
  const hashParams = new URLSearchParams(viewer.address.hash.slice(1));
  assert.equal(hashParams.has('write'), false);
  const workspaceToken = hashParams.get('workspace');
  assert.ok(workspaceToken, 'standalone library launch must issue an operator workspace token for host actions');
  const catalog = await viewer.client.readCatalog();
  assert.deepEqual(catalog.documents.map(({ id, status, views }) => [id, status, views.map(view => [view.id, view.depth])]),
    [[overviewMap, 'available', [['overview', 0]]], [detailMap, 'available', [['overview', 0]]]]);
  assert.deepEqual(catalog.links.map(({ from, to }) => ({ from, to })), fixture.manifest.links);
  const first = await viewer.client.document(detailMap).read();
  assert.equal(first.path, detailMap);
  assert.equal(first.readOnly, true);
  assert.equal((await viewer.client.document(detailMap).read()).revision, first.revision);
  for (const file of [fixture.overview, fixture.detail]) await assert.rejects(fs.stat(lock(file)), { code: 'ENOENT' });

  const sharedRuntime = await (await fetch(viewer.address.origin + '/api/runtime')).json();
  assert.equal(sharedRuntime.launchMode, 'topic');
  assert.equal(sharedRuntime.target, null);
  const runtime = await (await fetch(viewer.address.origin + '/api/runtime', {
    headers: { 'X-Locus-Workspace': workspaceToken },
  })).json();
  assert.equal(runtime.launchMode, 'topic');
  assert.equal(runtime.serverReadOnly, true);
  assert.equal(runtime.target, fixture.root);

  for (const endpoint of [
    viewer.endpoint('/document', 'unlisted/unlisted.locus-map.json'),
    `${viewer.endpoint('/document', detailMap)}&map=${overviewMap}`,
    `${viewer.endpoint('/document', detailMap)}&file=${encodeURIComponent(fixture.overview)}`,
    `${viewer.address.origin}/api/document?document=${encodeURIComponent(fixture.detail)}`,
  ]) {
    const response = await fetch(endpoint);
    assert.equal(response.status, 404);
    assert.equal((await response.text()).includes(fixture.folder), false);
  }
  await assert.rejects(viewer.client.document(detailMap).save({ revision: first.revision, text: fixture.initialText }), { code: 'READ_ONLY' });
});

test('lazy writer coordinates concurrent opens, confirms only its file, and reconciles a lost response by GET', async t => {
  const fixture = await setup(t);
  const viewer = await fixture.start();
  assert.equal(viewer.client.canWrite, true);
  await viewer.client.readCatalog();
  for (const file of [fixture.overview, fixture.detail]) await assert.rejects(fs.stat(lock(file)), { code: 'ENOENT' });
  for (const headers of [{ 'X-Locus-Write': viewer.token }, { Origin: viewer.address.origin, 'X-Locus-Write': 'wrong' }]) {
    assert.equal((await fetch(viewer.endpoint('/open', detailMap), { method: 'POST', headers })).status, 403);
  }
  const [first, second] = await Promise.all([viewer.client.document(detailMap).read(), viewer.client.document(detailMap).read()]);
  assert.equal(first.readOnly, false);
  assert.equal(first.revision, second.revision);
  assert.equal((await fs.stat(lock(fixture.detail))).isFile(), true);
  await assert.rejects(fs.stat(lock(fixture.overview)), { code: 'ENOENT' });
  const projectId = viewer.address.searchParams.get('project');
  const publicClient = createProjectClient({ url: `${viewer.address.origin}/?project=${encodeURIComponent(projectId)}` });
  const publicRead = await publicClient.document(detailMap).read();
  assert.equal(publicRead.readOnly, true);
  assert.equal(publicRead.revision, first.revision);
  assert.equal((await (await fetch(viewer.endpoint('/document', detailMap), { headers: { 'X-Locus-Write': viewer.token } })).json()).readOnly, false);

  const competitor = await fixture.start();
  const competingRead = await competitor.client.document(detailMap).read();
  assert.equal(competingRead.readOnly, true);
  const { createdAt } = JSON.parse(await fs.readFile(lock(fixture.detail), 'utf8'));
  assert.deepEqual(competingRead.readOnlyReason, {
    code: 'DOCUMENT_LOCKED', message: 'The document is open for writing in another viewer.',
    lock: { pid: process.pid, role: 'viewer', createdAt, stale: false },
  });
  const calls = [];
  const reconnectingClient = createProjectClient({
    url: viewer.url,
    fetcher: async (url, options) => {
      const result = await viewer.fetcher(url, options);
      const request = new URL(url);
      calls.push([options.method ?? 'GET', request.pathname, request.searchParams.get('map'), request.hash]);
      if (calls.length === 1) { await result.arrayBuffer(); throw new Error('Lost connection after save'); }
      return result;
    },
  });
  const edited = await styledDocument();
  const different = documentInput();
  different.model.title = 'Another document with the same model ID';
  await assert.rejects(viewer.client.document(detailMap).save({ revision: first.revision, text: await saveChainBundle(different) }), { code: 'DOCUMENT_SCOPE' });
  const saved = await reconnectingClient.document(detailMap).save({ revision: first.revision, text: edited });
  assert.deepEqual(calls, [['POST', '/api/project/document', detailMap, ''], ['GET', '/api/project/document', detailMap, '']]);
  assert.equal(saved.outcome, 'confirmed');
  assert.equal(saved.reconciled, true);
  assert.notEqual(saved.revision, first.revision);
  assert.equal(saved.path, first.path);
  assert.equal(saved.backupPath, undefined);
  assert.equal(await fs.readFile(fixture.detail, 'utf8'), edited);
  assert.equal(await fs.readFile(fixture.overview, 'utf8'), fixture.initialText);
  const editedAgain = await styledDocument(undefined, '#00ff00');
  await assert.rejects(viewer.client.document(detailMap).save({ revision: second.revision, text: editedAgain }), { code: 'DOCUMENT_CHANGED' });
  const overview = await viewer.client.document(overviewMap).read();
  await assert.rejects(viewer.client.document(overviewMap).save({ revision: saved.revision, text: editedAgain }), { code: 'DOCUMENT_CHANGED' });
  const secondSave = await viewer.client.document(detailMap).save({ revision: saved.revision, text: editedAgain });
  assert.equal((await viewer.client.document(detailMap).read()).revision, secondSave.revision);
  assert.equal(await fs.readFile(fixture.detail, 'utf8'), editedAgain);
  assert.equal((await viewer.client.document(overviewMap).read()).revision, overview.revision);
  await viewer.close();
  for (const file of [fixture.overview, fixture.detail]) await assert.rejects(fs.stat(lock(file)), { code: 'ENOENT' });
  await assert.rejects(competitor.client.document(detailMap).read(), { code: 'DOCUMENT_CHANGED' });
  const restarted = await fixture.start();
  assert.equal((await restarted.client.document(detailMap).read()).readOnly, false);
});

test('read-only file falls back without a lock, and a lost lock invalidates authenticated readback', async t => {
  const fixture = await setup(t);
  await fs.chmod(fixture.detail, 0o444);
  const viewer = await fixture.start();
  const document = viewer.client.document(detailMap);
  const readOnly = await document.read();
  assert.equal(readOnly.readOnly, true);
  assert.equal(readOnly.readOnlyReason.code, 'READ_ONLY');
  await assert.rejects(fs.stat(lock(fixture.detail)), { code: 'ENOENT' });
  await fs.chmod(fixture.detail, 0o644);
  const writable = await document.read();
  assert.equal(writable.readOnly, false);
  await fs.unlink(lock(fixture.detail));
  const response = await fetch(viewer.endpoint('/document', detailMap), { headers: { 'X-Locus-Write': viewer.token } });
  assert.equal((await response.json()).code, 'DOCUMENT_LOCKED');
  const fallback = await document.read();
  assert.equal(fallback.readOnly, true);
  assert.equal(fallback.readOnlyReason.code, 'DOCUMENT_LOCKED');
  assert.equal((await document.read()).readOnly, false);
});

test('the writable project client can retry contention without restarting the viewer', async t => {
  const fixture = await setup(t);
  const owner = await fixture.start();
  await owner.client.document(detailMap).read();
  const competitor = await fixture.start();
  const requests = [];
  const client = createProjectClient({
    url: competitor.url,
    fetcher: (url, options) => {
      requests.push([options.method, new URL(url).pathname]);
      return competitor.fetcher(url, options);
    },
  });
  const document = client.document(detailMap);
  const locked = await document.read();
  assert.equal(locked.readOnly, true);
  assert.equal(locked.readOnlyReason.lock.role, 'viewer');
  const edited = await styledDocument();
  await fs.writeFile(fixture.detail, edited);
  await owner.close();
  const opened = await document.read();
  assert.equal(opened.readOnly, false);
  assert.equal(opened.readOnlyReason, undefined);
  assert.notEqual(opened.revision, locked.revision);
  assert.deepEqual(opened.bundle, JSON.parse(edited));
  assert.deepEqual(requests, [['POST', '/api/project/open'], ['POST', '/api/project/open']]);
  const saved = await document.save({ revision: opened.revision, text: await styledDocument(undefined, '#00ff00') });
  assert.equal(saved.outcome, 'confirmed');
});

test('projectClient validates and sanitizes structured readOnlyReason and lock metadata', async t => {
  const fixture = await setup(t);
  const viewer = await fixture.start();
  const basePayload = await viewer.client.document(detailMap).read();
  const makeClient = override => createProjectClient({
    url: viewer.url,
    fetcher: async (url, options) => {
      if (new URL(url).pathname === '/api/project/open') return Response.json({ ...basePayload, ...override });
      return viewer.fetcher(url, options);
    },
  });

  await assert.rejects(makeClient({ readOnly: false, readOnlyReason: { code: 'DOCUMENT_LOCKED', message: 'Locked' } }).document(detailMap).read(), { code: 'INVALID_RESPONSE' });
  await assert.rejects(makeClient({ readOnly: true, readOnlyReason: { code: 'DOCUMENT_LOCKED' } }).document(detailMap).read(), { code: 'INVALID_RESPONSE' });
  await assert.rejects(makeClient({ readOnly: true, readOnlyReason: { code: 'DOCUMENT_LOCKED', message: null } }).document(detailMap).read(), { code: 'INVALID_RESPONSE' });

  const sanitized = await makeClient({
    readOnly: true,
    readOnlyReason: {
      code: 'DOCUMENT_LOCKED',
      message: 'The document is open for writing in another viewer.',
      lock: { pid: -1, role: { bad: true }, createdAt: null, stale: 'false' },
    },
  }).document(detailMap).read();
  assert.equal(sanitized.readOnlyReason.code, 'DOCUMENT_LOCKED');
  assert.equal(sanitized.readOnlyReason.lock, undefined);

  const partial = await makeClient({
    readOnly: true,
    readOnlyReason: {
      code: 'DOCUMENT_LOCKED',
      message: 'The document is open for writing in another viewer.',
      lock: { pid: 4242, role: 'unknown', createdAt: 0, stale: true },
    },
  }).document(detailMap).read();
  assert.deepEqual(partial.readOnlyReason.lock, { pid: 4242, stale: true });
});

test('the scoped file can read back its new identity after rename succeeds without acknowledgement', async t => {
  const fixture = await setup(t);
  const stat = await fs.stat(fixture.root);
  const io = {
    ...fs,
    async rename(from, to) {
      await fs.rename(from, to);
      throw new Error('Lost acknowledgement after rename');
    },
  };
  const projectFile = await openStableDocumentFile({
    filePath: fixture.detail, io,
    projectRoot: { path: fixture.root, identity: `${stat.dev}:${stat.ino}` },
  });
  const writer = await openLocalDocument({ projectFile, modelId: documentInput().model.id, io });
  try {
    const original = await writer.read();
    const text = await styledDocument();
    await assert.rejects(writer.save({ revision: original.revision, text }), { code: 'SAVE_UNCONFIRMED', outcome: 'unknown' });
    const actual = await writer.read({ requireWrite: true });
    assert.notEqual(actual.revision, original.revision);
    assert.deepEqual(actual.bundle, JSON.parse(text));
    assert.equal((await writer.read()).revision, actual.revision);
  } finally { await writer.close(); }
});

test('unavailable destinations keep diagnostics while admitted internal links take precedence', async t => {
  const fixture = await setup(t);
  const input = documentInput();
  input.chain.views.push({ ...input.chain.views[0], id: 'subview', title: 'Subordinate view' });
  input.chain.links.push({ fromViewId: 'overview', trigger: 'gate', toViewId: 'subview' });
  input.scenes.subview = sceneFor(projectView(input.model, input.chain, 'subview'));
  await fs.writeFile(fixture.overview, await saveChainBundle(input));
  fixture.manifest.links.push(link('gate-no', detailMap, 'missing'), link('input'), link('input', 'absent/absent.locus-map.json'), link('not-a-trigger'));
  const viewer = await fixture.start();
  const catalog = await viewer.client.readCatalog();
  assert.deepEqual(catalog.documents[0].views.map(({ id, depth }) => [id, depth]), [['overview', 0], ['subview', 1]]);
  assert.deepEqual(catalog.links.map(({ from, status, diagnostic }) => [from.trigger, status, diagnostic.code]),
    [['gate-no', 'unavailable', 'PROJECT_TARGET_UNAVAILABLE'], ['input', 'unavailable', 'AMBIGUOUS_PROJECT_LINK']]);
  assert.deepEqual(catalog.diagnostics.map(problem => problem.code),
    ['INTERNAL_LINK_WINS', 'PROJECT_TARGET_UNAVAILABLE', 'AMBIGUOUS_PROJECT_LINK', 'PROJECT_SOURCE_UNAVAILABLE']);
  assert.deepEqual((await viewer.client.document(overviewMap).read()).bundle.chain.links, input.chain.links);
});

test('locus-map.toml validation rejects traversal, duplicate order names, mixed modes and oversized links', async t => {
  const fixture = await setup(t);
  assert.throws(() => parseLibraryManifest('entry = { map = "../outside.locus-map.json", view = "overview" }\n'), { code: 'INVALID_PROJECT' });
  assert.throws(() => parseLibraryManifest('order = ["a", "a"]\n'), { code: 'INVALID_PROJECT' });
  for (const parent of ['../outside', '/absolute', '.hidden/topic', 'a/b/c/d/e/f/g/h/i', 42]) {
    assert.throws(() => parseLibraryManifest(serializeManifest({ topics: { gate: { parent } } })), { code: 'INVALID_PROJECT' });
  }
  assert.throws(() => parseLibraryManifest(serializeManifest({ links: Array.from({ length: 513 }, () => link('gate')) })), { code: 'INVALID_PROJECT' });
  await assert.rejects(fixture.start({ filePath: fixture.overview }), { code: 'INVALID_PATH' });
  await assert.rejects(fixture.start({ previousDocumentPath: fixture.overview }), { code: 'INVALID_PATH' });
});

test('project confirmations refuse another project, map, path, or model even for matching scenes', async () => {
  const text = await styledDocument();
  const packet = { project: 'sample', map: detailMap, relativePath: detailMap, revision: 'initial', readOnly: false, bundle: JSON.parse(text) };
  for (const mismatch of [{ project: 'different' }, { map: overviewMap }, { relativePath: 'wrong.locus-map.json' },
    { relativePath: '../wrong.locus-map.json' }, { bundle: { ...packet.bundle, model: { ...packet.bundle.model, id: 'other' } } }]) {
    const calls = [];
    const client = createProjectClient({
      url: 'http://127.0.0.1:4180/?project=sample#write=capability',
      fetcher: async (url, options) => {
        const request = new URL(url);
        calls.push([options.method ?? 'GET', request.pathname, request.searchParams.get('map')]);
        const value = request.pathname.endsWith('/open') ? packet : { ...packet, revision: 'next', outcome: 'confirmed', ...mismatch };
        return { ok: true, json: async () => value };
      },
    });
    const document = client.document(detailMap);
    const initial = await document.read();
    await assert.rejects(document.save({ revision: initial.revision, text }), { code: 'SAVE_UNCONFIRMED' });
    assert.deepEqual(calls, [['POST', '/api/project/open', detailMap], ['POST', '/api/project/document', detailMap], ['GET', '/api/project/document', detailMap]]);
  }
});

test('a rebuilt registered file establishes a fresh revision for reads, with old writes rejected', async t => {
  const fixture = await setup(t);
  const viewer = await fixture.start();
  await viewer.client.readCatalog();
  const client = viewer.client.document(detailMap);
  const old = await client.read();
  const rebuilt = documentInput();
  rebuilt.model.title = 'Rebuilt explanation';
  const bytes = await saveChainBundle(rebuilt);
  await fs.writeFile(fixture.detail, bytes);
  await assert.rejects(client.save({ revision: old.revision, text: fixture.initialText }), { code: 'DOCUMENT_CHANGED' });
  const fresh = await client.read();
  assert.notEqual(fresh.revision, old.revision);
  assert.equal(fresh.bundle.model.title, rebuilt.model.title);
  await assert.rejects(client.save({ revision: old.revision, text: fixture.initialText }), { code: 'DOCUMENT_CHANGED' });
  await assert.rejects(client.save({ revision: fresh.revision, text: fixture.initialText }), { code: 'DOCUMENT_SCOPE' });
  assert.equal((await client.save({ revision: fresh.revision, text: bytes })).outcome, 'confirmed');
  const foreign = documentInput();
  foreign.model.id = 'other-registered-identity';
  await fs.writeFile(fixture.detail, await saveChainBundle(foreign));
  await assert.rejects(client.read(), { code: 'MODEL_ID_MISMATCH' });
});

test('namesake scanner discovers topics, unbuilt sources without executing .mjs, drafts, competing diagnostics, and ignores reserved dirs before recursion', async t => {
  const fixture = await setup(t);
  const validPath = 'workspace components/workspace components.locus-map.json';
  const brokenPath = 'a-broken/a-broken.locus-map.json';
  const draftPath = 'overview/drafts/v1/v1.locus-map.json';
  const unbuiltMjs = 'pending-code/pending-code.mjs';
  const competingDir = path.join(fixture.root, 'conflict');

  // Loose files at root, non-namesake files, and files inside reserved dirs must be excluded.
  for (const name of [
    validPath,
    draftPath,
    'loose-root.locus-map.json',
    'overview/not-namesake.locus-map.json',
    'archive/drafts/old/old.locus-map.json',
    'overview/artifacts/builds/1/1.locus-map.json',
    'overview/builds/b1/b1.locus-map.json',
    'overview/materials/embed/embed.locus-map.json',
    'overview/source/foo/foo.mjs',
    'overview/helpers/h/h.mjs',
    'overview/data/d/d.locus-map.json',
    'overview/build-03/b3/b3.locus-map.json',
    '.work/working/working.locus-map.json',
  ]) {
    await fs.mkdir(path.dirname(path.join(fixture.root, name)), { recursive: true });
    await fs.writeFile(path.join(fixture.root, name), name.endsWith('.mjs') ? 'throw new Error("NEVER EXECUTE");\n' : fixture.initialText);
  }
  await fs.mkdir(path.dirname(path.join(fixture.root, brokenPath)), { recursive: true });
  await fs.writeFile(path.join(fixture.root, brokenPath), '{}');

  // Unbuilt .mjs topic MUST NOT be executed during discovery or refresh.
  await fs.mkdir(path.dirname(path.join(fixture.root, unbuiltMjs)), { recursive: true });
  await fs.writeFile(path.join(fixture.root, unbuiltMjs), 'import fs from "node:fs"; fs.writeFileSync("pwned.txt", "bad"); throw new Error("NEVER EXECUTE");\n');

  // Competing primary files in one folder produce an explicit diagnostic.
  await fs.mkdir(competingDir, { recursive: true });
  await fs.writeFile(path.join(competingDir, 'conflict.locus-map.json'), fixture.initialText);
  await fs.writeFile(path.join(competingDir, 'conflict.excalidraw'), JSON.stringify({ type: 'excalidraw', version: 2, elements: [], appState: {}, files: {} }));

  await fs.symlink(fixture.detail, path.join(fixture.root, 'linked.locus-map.json'));
  await fs.symlink(path.dirname(fixture.detail), path.join(fixture.root, 'linked-directory'));

  const viewer = await fixture.start({ libraryRoot: fixture.folder });
  assert.match(viewer.address.searchParams.get('project'), /^library-/);
  assert.equal(viewer.address.searchParams.size, 1);
  const catalog = await viewer.client.readCatalog();
  assert.equal(catalog.library.name, path.basename(fixture.folder));
  assert.deepEqual(catalog.entry, { map: overviewMap, view: 'overview' });
  assert.deepEqual(catalog.documents.map(({ id, relativePath, status }) => [id, relativePath, status]), [
    [brokenPath, brokenPath, 'unavailable'],
    ['conflict/conflict.locus-map.json', 'conflict/conflict.locus-map.json', 'unavailable'],
    [overviewMap, overviewMap, 'available'],
    [draftPath, draftPath, 'available'],
    [detailMap, detailMap, 'available'],
    ['pending-code/pending-code.locus-map.json', 'pending-code/pending-code.locus-map.json', 'unbuilt'],
    [validPath, validPath, 'available'],
  ]);
  const unbuiltRow = catalog.documents.find(doc => doc.id === 'pending-code/pending-code.locus-map.json');
  assert.equal(unbuiltRow.sourcePath, unbuiltMjs);
  assert.equal(unbuiltRow.diagnostic.code, 'TOPIC_GENERATOR');
  assert.equal(unbuiltRow.buildVersion, undefined);
  assert.doesNotMatch(unbuiltRow.diagnostic.message, /locus-map build/);
  assert.ok(catalog.diagnostics.some(item => item.code === 'COMPETING_PRIMARY_FILES' && item.folder === 'conflict'));

  const map = viewer.client.document(validPath);
  const opened = await map.read();
  assert.equal(opened.path, validPath);
  assert.equal(opened.readOnly, false);
  const text = await styledDocument();
  assert.equal((await map.save({ revision: opened.revision, text })).outcome, 'confirmed');
  assert.equal(await fs.readFile(path.join(fixture.root, validPath), 'utf8'), text);
  assert.equal(await fs.readFile(fixture.detail, 'utf8'), fixture.initialText);
  await assert.rejects(viewer.client.document('archive/drafts/old/old.locus-map.json').read(), { code: 'PROJECT_ADDRESS_NOT_FOUND' });
  await assert.rejects(viewer.client.document('overview/materials/embed/embed.locus-map.json').read(), { code: 'PROJECT_ADDRESS_NOT_FOUND' });
});

test('locus-map.toml [topics."..."] binds entry, cards, links, and modelId pins, and gates taskSources/mapSources on source_root', async t => {
  const fixture = await setup(t);
  const sectionFolder = path.join(fixture.root, 'section');
  await fs.mkdir(path.join(sectionFolder, 'nested'), { recursive: true });
  const secMain = 'section/section.locus-map.json';
  const secNested = 'section/nested/nested.locus-map.json';
  await fs.writeFile(path.join(fixture.root, secMain), fixture.initialText);
  await fs.writeFile(path.join(fixture.root, secNested), fixture.initialText);
  await fs.writeFile(path.join(fixture.folder, 'input.txt'), 'v1');

  const manifestObj = {
    version: 1,
    topics: {
      section: {
        title: 'Section Topic',
        entry: { map: 'section.locus-map.json', view: 'overview' },
        models: {
          'section.locus-map.json': documentInput().model.id,
          'nested/nested.locus-map.json': documentInput().model.id,
        },
      },
    },
    links: [{ from: { map: secMain, view: 'overview', trigger: 'gate' }, to: { map: secNested, view: 'overview' } }],
    mapSources: [{ document: secMain, inputs: ['input.txt'] }],
  };
  await fs.writeFile(fixture.manifestFile, serializeManifest(manifestObj));

  // Without sourceRoot, mapSources/taskSources are NOT activated and emit SOURCE_ROOT_REQUIRED diagnostic.
  const withoutSource = await fixture.start({ libraryRoot: fixture.folder, readOnly: true });
  const noSourceCatalog = await withoutSource.client.readCatalog();
  assert.ok(noSourceCatalog.diagnostics.some(item => item.code === 'SOURCE_ROOT_REQUIRED'));
  assert.equal(noSourceCatalog.library.inputMaps, undefined);

  // Inferred (unauthorized) sourceRoot (e.g. bare `locus-map view --local`) also keeps mapSources/taskSources inactive.
  const inferredOnly = await fixture.start({ libraryRoot: fixture.folder, sourceRoot: fixture.folder, sourceRootAuthorized: false, readOnly: true });
  const inferredCatalog = await inferredOnly.client.readCatalog();
  assert.ok(inferredCatalog.diagnostics.some(item => item.code === 'SOURCE_ROOT_REQUIRED'));
  assert.equal(inferredCatalog.library.inputMaps, undefined);
  assert.equal(
    (await fetch(`${inferredOnly.address.origin}/api/project/map-inputs?project=${encodeURIComponent(inferredCatalog.project)}&map=${encodeURIComponent(secMain)}`, {
      headers: { 'X-Locus-Workspace': new URLSearchParams(inferredOnly.address.hash.slice(1)).get('workspace') },
    })).status,
    404,
  );

  // With locally authorized sourceRoot (e.g. `locus-map view --local --source-root .`), mapSources/taskSources activate
  // and require the operator workspace token (even on --read-only launches), while shared URLs cannot read them.
  const tasksDir = path.join(fixture.folder, '.tasks');
  await fs.mkdir(tasksDir, { recursive: true });
  await fs.writeFile(path.join(tasksDir, 'map.mjs'), 'export default {};\n');
  manifestObj.taskSources = [{ name: 'Local tasks', path: '.tasks', map: 'map.mjs' }];
  await fs.writeFile(fixture.manifestFile, serializeManifest(manifestObj));

  const withSource = await fixture.start({ libraryRoot: fixture.folder, sourceRoot: fixture.folder, readOnly: true });
  const operatorToken = new URLSearchParams(withSource.address.hash.slice(1)).get('workspace');
  assert.ok(operatorToken, 'read-only single-project launch with active sources must issue an operator workspace token');
  const catalog = await withSource.client.readCatalog();
  assert.equal(catalog.diagnostics.some(item => item.code === 'SOURCE_ROOT_REQUIRED'), false);
  assert.deepEqual(catalog.library.inputMaps, [secMain]);
  assert.equal(catalog.library.taskSources.length, 1);

  // Shared URL (no #workspace= token) sees the map catalog without source configuration and gets 403 on operator routes.
  const sharedUrl = `${withSource.address.origin}/?project=${encodeURIComponent(catalog.project)}`;
  const sharedClient = createProjectClient({ url: sharedUrl });
  const sharedCatalog = await sharedClient.readCatalog();
  assert.equal(sharedCatalog.library.inputMaps, undefined);
  assert.equal(sharedCatalog.library.taskSources, undefined);
  const mapInputsUrl = `${withSource.address.origin}/api/project/map-inputs?project=${encodeURIComponent(catalog.project)}&map=${encodeURIComponent(secMain)}`;
  const tasksUrl = `${withSource.address.origin}/api/project/tasks?project=${encodeURIComponent(catalog.project)}&source=${encodeURIComponent(catalog.library.taskSources[0].id)}`;
  assert.equal((await fetch(mapInputsUrl)).status, 403);
  assert.equal((await fetch(tasksUrl)).status, 403);
  const linkedProjects = await (await fetch(`${withSource.address.origin}/api/projects`)).json();
  assert.deepEqual(linkedProjects.projects, [{ id: catalog.project, name: catalog.library.name, available: true }]);
  assert.equal((await (await fetch(`${withSource.address.origin}/api/runtime`)).json()).launchMode, 'local-library');

  const operatorHeaders = { headers: { 'X-Locus-Workspace': operatorToken } };
  const mapInputStatus = await (await fetch(mapInputsUrl, operatorHeaders)).json();
  assert.equal(mapInputStatus.status, 'unchanged-since-open');
  const tasksResponse = await fetch(tasksUrl, operatorHeaders);
  assert.equal(tasksResponse.status, 200);
  const projectsResponse = await (await fetch(`${withSource.address.origin}/api/projects`, operatorHeaders)).json();
  assert.equal(projectsResponse.projects.length, 1);
  assert.deepEqual(projectsResponse.projects[0].inputMaps, [secMain]);
  assert.equal((await (await fetch(`${withSource.address.origin}/api/runtime`, operatorHeaders)).json()).launchMode, 'local-library');

  const section = catalog.sections.find(s => s.folder === 'section');
  assert.equal(section.title, 'Section Topic');
  assert.deepEqual(section.entry, { map: secMain, view: 'overview' });
  assert.equal(section.navigation, undefined);
  assert.equal(catalog.links[0].to.map, secNested);

  await fs.rm(path.join(fixture.root, secNested));
  const refreshed = await fixture.start({ libraryRoot: fixture.folder, sourceRoot: fixture.folder, readOnly: true });
  const partial = await refreshed.client.readCatalog();
  assert.equal(partial.links[0].status, 'unavailable');
  assert(partial.diagnostics.some(item => item.folder === 'section'));

  manifestObj.topics.section.entry.view = 'retired';
  await fs.writeFile(fixture.manifestFile, serializeManifest(manifestObj));
  const retired = await fixture.start({ libraryRoot: fixture.folder, sourceRoot: fixture.folder, readOnly: true });
  const stale = await retired.client.readCatalog();
  const staleSection = stale.sections.find(s => s.folder === 'section');
  assert.equal(staleSection.rootUnavailable, true);

  // Symlinked locus-map.toml is rejected via openStableDocumentFile.
  const externalManifest = path.join(fixture.folder, 'external.toml');
  await fs.writeFile(externalManifest, 'title = "Sneaky"\n');
  await fs.rm(fixture.manifestFile);
  await fs.symlink(externalManifest, fixture.manifestFile);
  const symlinked = await fixture.start({ libraryRoot: fixture.folder, sourceRoot: fixture.folder, readOnly: true });
  const symCatalog = await symlinked.client.readCatalog();
  assert.ok(symCatalog.diagnostics.some(item => item.code === 'FOLDER_CATALOG_UNAVAILABLE'));
});

test('a project with no library has an empty catalog and a linked library root is rejected', async t => {
  const fixture = await setup(t);
  const empty = path.join(fixture.folder, 'empty');
  await fs.mkdir(empty);
  const viewer = await fixture.start({ libraryRoot: empty, readOnly: true });
  const catalog = await viewer.client.readCatalog();
  assert.equal(catalog.entry, null);
  assert.deepEqual(catalog.documents, []);
  assert.equal(catalog.library.name, 'empty');
  await fs.symlink(fixture.root, path.join(empty, '.locus-map'));
  await assert.rejects(fixture.start({ libraryRoot: empty }), { code: 'INVALID_PROJECT' });
});

test('closing a library while its first map opens does not leave a new file owner', async t => {
  const fixture = await setup(t);
  const project = await openProjectLibrary({ directory: fixture.folder });
  const opening = assert.rejects(project.open(overviewMap), { code: 'OWNER_CLOSED' });
  await project.close();
  await opening;
  await assert.rejects(fs.access(lock(fixture.overview)), { code: 'ENOENT' });
});

test('Zed opens the selected source directory, saved document, and namesake authored source file', {
  skip: process.platform === 'win32' ? 'The command stub uses a Unix shebang.' : false,
}, async t => {
  const fixture = await setup(t);
  const capture = path.join(fixture.folder, 'zed-args.txt');
  const executable = path.join(fixture.folder, 'zed');
  const pathBefore = process.env.PATH;
  t.after(() => {
    if (pathBefore === undefined) delete process.env.PATH;
    else process.env.PATH = pathBefore;
  });
  process.env.PATH = [fixture.folder, pathBefore].filter(Boolean).join(path.delimiter);
  await fs.writeFile(executable, `#!/bin/sh
printf '%s\\n' "$@" >> '${capture}'
`, { mode: 0o755 });
  const sourceRoot = path.join(fixture.folder, 'source project');
  await fs.mkdir(sourceRoot);
  const siblingSource = path.join(fixture.root, 'overview', 'nested', 'nested.mjs');
  await fs.writeFile(siblingSource, 'export default {};\n');

  const viewer = await fixture.start({ libraryRoot: fixture.folder, sourceRoot, readOnly: true });
  const catalog = await viewer.client.readCatalog();
  assert.equal(catalog.workspace.projectPath, sourceRoot);
  assert.equal(catalog.workspace.projectAvailable, true);
  assert.equal(catalog.workspace.zedAvailable, true);
  const detailRow = catalog.documents.find(doc => doc.id === detailMap);
  assert.equal(detailRow.sourcePath, 'overview/nested/nested.mjs');
  assert.equal((await viewer.client.document(detailMap).read()).documentPath, fixture.detail);

  await viewer.client.openInEditor();
  await viewer.client.openInEditor(detailMap);
  await viewer.client.openInEditor(detailMap, 'source');
  await viewer.client.openInEditor(overviewMap);
  const expected = ['--', sourceRoot, '--', fixture.detail, '--', siblingSource, '--', fixture.overview];
  const args = () => fs.readFile(capture, 'utf8').then(value => value.trimEnd().split('\n'));
  assert.deepEqual(await args(), expected);

  const action = viewer.endpoint('/zed', detailMap);
  assert.equal((await fetch(action)).status, 403);
  assert.equal((await fetch(action, { method: 'POST', headers: { 'X-Locus-Action': 'open-in-zed' } })).status, 403);
  assert.equal((await viewer.fetcher(action, { method: 'POST' })).status, 403);
  assert.equal((await viewer.fetcher(`${action}&file=${encodeURIComponent(fixture.overview)}`, {
    method: 'POST', headers: {
      'X-Locus-Action': 'open-in-zed',
      'X-Locus-Workspace': new URLSearchParams(viewer.address.hash.slice(1)).get('workspace'),
    },
  })).status, 404);
  await fs.rename(fixture.detail, fixture.detail + '.original');
  await fs.symlink(fixture.overview, fixture.detail);
  await assert.rejects(viewer.client.openInEditor(detailMap));
  assert.deepEqual(await args(), expected);

  await viewer.close();
  const differentProject = await setup(t);
  const replacement = await differentProject.start({
    libraryRoot: differentProject.folder, port: Number(viewer.address.port), readOnly: true,
  });
  assert.equal(replacement.address.origin, viewer.address.origin);
  await assert.rejects(viewer.client.openInEditor(), { code: 'WORKSPACE_REFUSED' });
  await assert.rejects(viewer.client.openInEditor(overviewMap), { code: 'WORKSPACE_REFUSED' });
  assert.deepEqual(await args(), expected);

  assert.equal((await replacement.client.readCatalog()).workspace.projectPath, differentProject.folder);
  const missing = await fixture.start({ libraryRoot: fixture.folder, sourceRoot: path.join(fixture.folder, 'absent'), readOnly: true });
  assert.equal((await missing.client.readCatalog()).workspace.projectAvailable, false);
  await assert.rejects(missing.client.openInEditor());
});

test('local build needs a registered writable operator and an unchanged unbuilt topic, without command input', async t => {
  const fixture = await setup(t);
  const folder = path.join(fixture.root, 'drafts', 'demo');
  await fs.mkdir(folder, { recursive: true });
  const source = path.join(folder, 'demo.mjs');
  const map = 'drafts/demo/demo.locus-map.json';
  const destination = path.join(fixture.root, map);
  const marker = path.join(folder, 'started');
  const script = `
    import { appendFileSync } from 'node:fs';
    appendFileSync(new URL('./started', import.meta.url), 'run');
    export const diagram = () => { throw new Error('private failure'); };
  `;
  await fs.writeFile(source, script);
  const config = path.join(fixture.folder, 'projects.toml');
  await fs.writeFile(config, '[[projects]]\nname = "Demo"\nfolder = ".locus-map"\n');
  const start = async (readOnly = false) => fixture.start({
    registry: await readWorkspaceRegistry(fixture.folder, config), topicPath: undefined, readOnly, writeManifest: false,
  });
  const viewer = await start();
  const catalog = await viewer.client.readCatalog();
  const version = catalog.documents.find(doc => doc.id === map).buildVersion;
  assert.ok(catalog.workspace.buildAvailable && version);
  const headers = current => ({
    Origin: current.address.origin,
    'X-Locus-Workspace': current.client.workspaceCredential,
    'X-Locus-Write': current.token ?? 'invalid',
    'X-Locus-Action': 'build-topic',
    'X-Locus-Source-Version': version,
  });
  const refuse = async (current, status, { url = current.endpoint('/build', map), ...options } = {}) => {
    const response = await fetch(url, { method: 'POST', headers: headers(current), ...options });
    assert.equal(response.status, status, await response.text());
  };
  const shared = createProjectClient({ url: viewer.address.href.split('#')[0] });
  const publicCatalog = await shared.readCatalog();
  assert.ok(!publicCatalog.workspace.buildAvailable);
  assert.equal(publicCatalog.documents.find(doc => doc.id === map).buildVersion, undefined);
  await assert.rejects(shared.buildTopic(map), { code: 'TOPIC_NOT_BUILDABLE' });
  await refuse(viewer, 403, { headers: {} });
  for (const key of Object.keys(headers(viewer))) {
    const partial = headers(viewer);
    delete partial[key];
    await refuse(viewer, key === 'X-Locus-Source-Version' ? 400 : 403, { headers: partial });
  }
  await refuse(viewer, 403, { method: 'GET' });
  await refuse(viewer, 403, { headers: { ...headers(viewer), Origin: 'https://example.org' } });
  await refuse(viewer, 403, { headers: { ...headers(viewer), 'X-Locus-Action': 'open-in-zed' } });
  await refuse(viewer, 400, { body: '{"command":"ignored"}' });
  for (const extra of ['&map=extra', '&command=ignored', '&source=other.mjs']) {
    await refuse(viewer, 400, { url: viewer.endpoint('/build', map) + extra });
  }
  await refuse(viewer, 404, { url: viewer.endpoint('/build', map).replace(viewer.client.id, 'unknown') });
  for (const id of [overviewMap, '../other.locus-map.json', 'missing/missing.locus-map.json', source]) {
    await refuse(viewer, 409, { url: viewer.endpoint('/build', id) });
  }
  const readOnly = await start(true);
  const standalone = await fixture.start({ writeManifest: false });
  await fs.writeFile(config, 'port = 0\n');
  const implicit = await start();
  for (const current of [readOnly, standalone, implicit]) {
    assert.equal((await current.client.readCatalog()).workspace.buildAvailable, false);
    await refuse(current, 403);
  }

  await fs.writeFile(destination, 'existing edits');
  await refuse(viewer, 409);
  assert.equal(await fs.readFile(destination, 'utf8'), 'existing edits');
  await fs.unlink(destination);
  await fs.writeFile(path.join(folder, 'demo.puml'), '@startuml\n@enduml');
  await refuse(viewer, 409);
  await fs.unlink(path.join(folder, 'demo.puml'));
  await fs.writeFile(source, script + '\n// changed');
  await refuse(viewer, 409);
  const outside = path.join(fixture.folder, 'other.mjs');
  await fs.rename(source, outside);
  await fs.symlink(outside, source);
  await refuse(viewer, 409);
  await fs.unlink(source);
  await fs.link(outside, source);
  await refuse(viewer, 409);
  await assert.rejects(fs.stat(marker), { code: 'ENOENT' });

  await fs.unlink(source);
  await fs.writeFile(source, script);
  await viewer.client.readCatalog({ refresh: true });
  // The worker must still be refused if the competing file arrives during the project snapshot.
  const readdir = fs.readdir;
  let scans = 0;
  const competing = path.join(folder, 'demo.puml');
  const scanHook = t.mock.method(fs, 'readdir', async (file, ...args) => {
    if (file === folder && ++scans === 2) await fs.writeFile(competing, '@startuml\n@enduml');
    return readdir(file, ...args);
  });
  await assert.rejects(viewer.client.buildTopic(map), { code: 'DOCUMENT_CHANGED' });
  scanHook.mock.restore();
  await assert.rejects(fs.stat(marker), { code: 'ENOENT' });
  await fs.unlink(competing);
  await viewer.client.readCatalog({ refresh: true });
  const attempts = await Promise.allSettled([viewer.client.buildTopic(map), viewer.client.buildTopic(map)]);
  assert.deepEqual(attempts.map(item => item.reason.code).sort(), ['BUILD_FAILED', 'BUILD_IN_PROGRESS']);
  assert.match(attempts.find(item => item.reason.code === 'BUILD_FAILED').reason.message, /Check its code/);
  assert.doesNotMatch(attempts.map(item => item.reason.message).join(' '), /private failure/);
  assert.equal(await fs.readFile(marker, 'utf8'), 'run');
  await assert.rejects(fs.stat(lock(destination)), { code: 'ENOENT' });
  await assert.rejects(fs.stat(destination), { code: 'ENOENT' });
});

test('unexported generators run only on an explicit authorized build and expose safe local paths', async t => {
  const fixture = await setup(t);
  const dir = path.join(fixture.root, 'experiment-reader');
  const materials = path.join(dir, 'materials');
  await fs.mkdir(materials, { recursive: true });
  const map = 'experiment-reader/experiment-reader.locus-map.json';
  const source = path.join(dir, 'experiment-reader.mjs');
  await fs.writeFile(source, `
    // export const diagram = {};
    import { writeFileSync } from 'node:fs';
    writeFileSync(new URL('./ran', import.meta.url), 'ran');
    console.log({ stats: 1, message: 'export default {}' });
  `);
  await fs.writeFile(path.join(materials, 'experiments.html'), '<h1>Private output</h1>');
  await fs.writeFile(path.join(materials, 'experiment-reader.excalidraw'), '{}');
  await fs.symlink(source, path.join(materials, 'linked.html'));
  await fs.link(path.join(fixture.root, overviewMap), path.join(materials, 'hardlink.html'));
  const registryFile = path.join(fixture.folder, 'workspace.toml');
  await fs.writeFile(registryFile, '[[projects]]\nname = "Demo"\nfolder = ".locus-map"\n');
  const viewer = await fixture.start({
    registry: await readProjectRegistry(fixture.folder, registryFile), topicPath: undefined, writeManifest: false,
  });
  const topic = async client => (await client.readCatalog({ refresh: true })).documents.find(row => row.id === map);
  const row = await topic(viewer.client);
  assert.equal(row.diagnostic.code, 'TOPIC_GENERATOR');
  assert.ok(row.buildVersion);
  assert.deepEqual(row.existingOutputs, ['experiment-reader/materials/experiment-reader.excalidraw', 'experiment-reader/materials/experiments.html']);
  const shared = createProjectClient({ url: viewer.address.href.split('#')[0] });
  assert.equal((await topic(shared)).existingOutputs, undefined);
  const response = await viewer.fetcher(viewer.endpoint('/build', map), {
    method: 'POST', headers: { 'X-Locus-Workspace': viewer.client.workspaceCredential, 'X-Locus-Write': viewer.token,
      'X-Locus-Action': 'build-topic', 'X-Locus-Source-Version': '1' },
  });
  assert.equal(response.status, 409);
  assert.equal((await fetch(new URL(row.existingOutputs[1], viewer.url))).status, 404);
  await assert.rejects(fs.stat(path.join(dir, 'ran')), { code: 'ENOENT' });
  await assert.rejects(shared.buildTopic(map, row.buildVersion), { code: 'TOPIC_NOT_BUILDABLE' });
  const result = await viewer.client.buildTopic(map, row.buildVersion);
  assert.equal(result.kind, 'script');
  assert.equal(result.view, undefined);
  assert.equal(await fs.readFile(path.join(dir, 'ran'), 'utf8'), 'ran');
  await assert.rejects(fs.stat(path.join(fixture.root, map)), { code: 'ENOENT' });
  await fs.writeFile(source, 'throw new Error("private script failure");');
  await assert.rejects(viewer.client.buildTopic(map, row.buildVersion), { code: 'DOCUMENT_CHANGED' });
  const broken = await topic(viewer.client);
  await assert.rejects(viewer.client.buildTopic(map, broken.buildVersion), error =>
    error.code === 'BUILD_FAILED' && /script failed/i.test(error.message) && !error.message.includes('private script'));
  await fs.writeFile(source, `
    import { writeFileSync } from 'node:fs';
    writeFileSync(new URL('./materials/extra.html', import.meta.url), 'finished');
    writeFileSync(new URL('./experiment-reader.excalidraw', import.meta.url), '{}');
  `);
  const competing = await topic(viewer.client);
  await assert.rejects(viewer.client.buildTopic(map, competing.buildVersion), error =>
    error.code === 'BUILD_UNCONFIRMED' && error.outcome === 'unknown' && /script finished/i.test(error.message));
  assert.equal(await fs.readFile(path.join(materials, 'extra.html'), 'utf8'), 'finished');
  await fs.unlink(path.join(dir, 'experiment-reader.excalidraw'));
  await fs.writeFile(source, 'export default {');
  assert.equal((await topic(viewer.client)).diagnostic.code, 'TOPIC_UNSUPPORTED');
  for (const script of ['const map = {}; export { map as source };', 'export const {diagram} = {diagram: {}};',
    'export const [{key: source = {}}] = [{}];', 'export * as "diagram" from "./missing.mjs";']) {
    await fs.writeFile(source, script);
    assert.ok((await topic(viewer.client)).buildVersion);
  }
  await fs.writeFile(source, 'export const {diagram: other} = {diagram: {}};');
  assert.equal((await topic(viewer.client)).diagnostic.code, 'TOPIC_GENERATOR');
  const puml = path.join(dir, 'experiment-reader.puml');
  await fs.rename(source, puml);
  await fs.utimes(puml, new Date(0), new Date('1969-01-01T00:00:00Z'));
  assert.ok((await topic(viewer.client)).buildVersion);
  await fs.truncate(puml, 25 * 1024 * 1024);
  const oversized = await topic(viewer.client);
  assert.equal(oversized.buildVersion, undefined);
  assert.match(oversized.diagnostic.message, /24 MiB/);
  assert.doesNotMatch(oversized.diagnostic.message, /locus-map build/);
});

test('a failed lock release after a build mismatch permits refresh and a later writable open', async t => {
  const fixture = await setup(t);
  const project = await openProjectLibrary({ directory: fixture.folder });
  t.after(() => project.close());
  await project.catalog(true);
  const version = await localFileVersion(fixture.root, overviewMap);
  const edited = await styledDocument();
  await fs.writeFile(fixture.overview, edited);
  const unlink = fs.unlink;
  let denied = false;
  const release = t.mock.method(fs, 'unlink', async file => {
    if (file !== lock(fixture.overview)) return unlink(file);
    denied = true;
    throw Object.assign(new Error('temporarily denied'), { code: 'EACCES' });
  });
  await assert.rejects(project.open(overviewMap, version), { code: 'BUILD_UNCONFIRMED', outcome: 'unknown' });
  assert.ok(denied);
  const row = (await project.catalog(true)).documents.find(doc => doc.id === overviewMap);
  assert.equal(row.status, 'available');
  const folder = path.dirname(fixture.overview);
  const parked = path.join(fixture.folder, 'parked');
  await fs.rename(folder, parked);
  assert.ok(!(await project.catalog(true)).documents.some(doc => doc.id === overviewMap));
  await fs.rename(parked, folder);
  release.mock.restore();
  await project.catalog(true);
  assert.equal((await project.open(overviewMap)).readOnly, false);
  assert.equal(await fs.readFile(fixture.overview, 'utf8'), edited);
  await project.close();
  await assert.rejects(fs.stat(lock(fixture.overview)), { code: 'ENOENT' });
});

test('build HTTP reconciles a late replacement, failed readmission and generated baseline warnings', {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' && 'Requires the official Chromium builder.',
  timeout: 180_000,
}, async t => {
  const { generatedBaselineFileName } = await import('../../scripts/lib/generated-map-baseline.mjs');
  const stateDir = await isolateStateDir(t, 'map-project-state-');
  const fixture = await setup(t);
  const config = path.join(fixture.folder, 'projects.toml');
  await fs.writeFile(config, '[[projects]]\nname = "Demo"\nfolder = ".locus-map"\n');
  const viewer = await fixture.start({
    registry: await readProjectRegistry(fixture.folder, config), topicPath: undefined, writeManifest: false,
  });
  const script = `export default {
    schemaVersion: 1, id: 'overview', title: 'Built overview', profile: 'editorial-v5',
    nodes: [{ id: 'ledger', label: 'Ledger', kind: 'component', body: 'Records settlements' }],
    relations: [], layout: { mode: 'auto' },
  };`;
  const replacement = await styledDocument();
  const { link, readdir } = fs;
  for (const name of ['replaced', 'inaccessible', 'warning']) {
    const map = `${name}/${name}.locus-map.json`;
    const output = path.join(fixture.root, map);
    const topic = path.dirname(output);
    const baselinePath = path.join(stateDir, generatedBaselineFileName('topic', output));
    await fs.mkdir(topic);
    await fs.writeFile(path.join(topic, name + '.mjs'), script);
    await viewer.client.readCatalog({ refresh: true });
    let installed = false;
    const install = t.mock.method(fs, 'link', async (from, to) => {
      await link(from, to);
      if (to !== output) return;
      installed = true;
      if (name === 'warning') await fs.writeFile(baselinePath, 'other baseline');
    });
    const rescan = t.mock.method(fs, 'readdir', async (file, ...args) => {
      if (file === fixture.root && installed) {
        if (name === 'inaccessible') throw Object.assign(new Error('private path'), { code: 'EACCES' });
        if (name === 'replaced') {
          await fs.writeFile(path.join(fixture.folder, 'replacement'), replacement);
          await fs.rename(path.join(fixture.folder, 'replacement'), output);
        }
      }
      return readdir(file, ...args);
    });
    if (name === 'warning') {
      const result = await viewer.client.buildTopic(map);
      assert.equal(result.warning, true);
      assert.equal(result.view, 'overview');
      assert.equal(await fs.readFile(baselinePath, 'utf8'), 'other baseline');
      await assert.rejects(fs.stat(path.join(topic, '.warning.locus-map.json.generated')), { code: 'ENOENT' });
    } else {
      await assert.rejects(viewer.client.buildTopic(map), {
        code: 'BUILD_UNCONFIRMED', outcome: 'unknown', message: /Refresh the library/,
      });
    }
    install.mock.restore();
    rescan.mock.restore();
    assert.equal(installed, true);
    const saved = await fs.readFile(output, 'utf8');
    assert.equal(JSON.parse(saved).chain.rootViewId, 'overview');
    if (name === 'replaced') assert.equal(saved, replacement);
    await assert.rejects(fs.stat(lock(output)), { code: 'ENOENT' });
  }
});

test('unbuilt topic instructions shell-quote names, ground in bound/scoped library path, and include PlantUML publication', async t => {
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'project-unbuilt-')));
  t.after(() => fs.rm(base, { recursive: true, force: true }));

  // 1. Standard repo .locus-map with spaces and shell metacharacters in topic names (.mjs and .puml).
  const repo = path.join(base, 'repo');
  const mjsTopic = "Quarterly Review $(id)";
  const pumlTopic = "Plan 'v1'; echo bad";
  await fs.mkdir(path.join(repo, '.locus-map', mjsTopic), { recursive: true });
  await fs.mkdir(path.join(repo, '.locus-map', pumlTopic), { recursive: true });
  await fs.writeFile(path.join(repo, '.locus-map', mjsTopic, `${mjsTopic}.mjs`), 'export default {};\n');
  await fs.writeFile(path.join(repo, '.locus-map', pumlTopic, `${pumlTopic}.puml`), '@startuml\n@enduml\n');

  const project = await openProjectLibrary({ directory: repo });
  t.after(() => project.close());
  const catalog = await project.catalog();
  const mjsRow = catalog.documents.find(doc => doc.id === `${mjsTopic}/${mjsTopic}.locus-map.json`);
  const pumlRow = catalog.documents.find(doc => doc.id === `${pumlTopic}/${pumlTopic}.locus-map.json`);
  assert.equal(mjsRow.status, 'unbuilt');
  assert.equal(pumlRow.status, 'unbuilt');
  assert.equal(
    mjsRow.diagnostic.message,
    `Topic source has not been built yet. Run: locus-map build --source '.locus-map/${mjsTopic}/${mjsTopic}.mjs'`,
  );
  const quotedPumlDir = `.locus-map/Plan '"'"'v1'"'"'; echo bad`;
  assert.equal(
    pumlRow.diagnostic.message,
    `Topic source has not been built yet. Run: [ ! -L '${quotedPumlDir}' ] && [ ! -L '${quotedPumlDir}/artifacts' ] && [ ! -L '${quotedPumlDir}/artifacts/builds' ] && mkdir -p '${quotedPumlDir}/artifacts/builds' && locus-map build --source '${quotedPumlDir}/Plan '"'"'v1'"'"'; echo bad.puml' --out-dir '${quotedPumlDir}/artifacts/builds/1' && [ ! -e '${quotedPumlDir}/Plan '"'"'v1'"'"'; echo bad.locus-map.json' ] && [ ! -L '${quotedPumlDir}/Plan '"'"'v1'"'"'; echo bad.locus-map.json' ] && (tmp=$(mktemp '${quotedPumlDir}/artifacts/builds/.publish.XXXXXX') && trap 'rm -f "$tmp"' EXIT && cat '${quotedPumlDir}/artifacts/builds/1'/*.locus-map.json > "$tmp" && ln "$tmp" '${quotedPumlDir}/Plan '"'"'v1'"'"'; echo bad.locus-map.json')`,
  );

  // Execute the generated PlantUML command on a fresh topic, symlinked parent, and symlink/existing-file targets.
  if (process.platform !== 'win32') {
    const { execFile } = await import('node:child_process');
    const { promisify } = await import('node:util');
    const runShell = promisify(execFile);
    const binDir = path.join(base, 'stub-bin');
    await fs.mkdir(binDir, { recursive: true });
    await fs.writeFile(
      path.join(binDir, 'locus-map'),
      `#!/bin/sh
out=""
while [ $# -gt 0 ]; do
  if [ "$1" = "--out-dir" ]; then out="$2"; shift 2; continue; fi
  shift
done
mkdir "$out" || exit 1
printf '{"built":true}\\n' > "$out/diagram.locus-map.json"
printf '{"outputs":{"bundle":"diagram.locus-map.json"}}\\n' > "$out/check.json"
`,
      { mode: 0o700 },
    );
    const pumlCommand = pumlRow.diagnostic.message.replace(/^Topic source has not been built yet\. Run: /, '');
    const env = { ...process.env, PATH: `${binDir}${path.delimiter}${process.env.PATH}` };
    const topicRoot = path.join(repo, '.locus-map', pumlTopic);
    const destMap = path.join(topicRoot, `${pumlTopic}.locus-map.json`);
    const artifactsDir = path.join(topicRoot, 'artifacts');
    const buildsDir = path.join(artifactsDir, 'builds');
    const noLeftoverTemps = async () => {
      const entries = await fs.readdir(buildsDir).catch(() => []);
      assert.deepEqual(entries.filter(name => name.startsWith('.publish.')), [], 'no temporary publish file may remain');
    };

    // (a) Fresh topic without artifacts/builds creates parent dir, builds, publishes atomically,
    // preserves check.json's bundlePath, leaves nlink === 1 on both files, and cleans up temp files.
    await runShell('/bin/sh', ['-c', pumlCommand], { cwd: repo, env });
    const check = JSON.parse(await fs.readFile(path.join(buildsDir, '1', 'check.json'), 'utf8'));
    const bundlePath = path.join(buildsDir, '1', check.outputs.bundle);
    assert.equal(await fs.readFile(bundlePath, 'utf8'), '{"built":true}\n');
    assert.equal(await fs.readFile(destMap, 'utf8'), '{"built":true}\n');
    assert.equal((await fs.lstat(bundlePath)).nlink, 1, 'build bundlePath must remain intact with nlink === 1');
    assert.equal((await fs.lstat(destMap)).nlink, 1, 'published file must have nlink === 1 for openStableDocumentFile');
    await noLeftoverTemps();

    // (b) Symlinked parent directory (artifacts -> external dir) is refused before mkdir -p or build.
    const externalDir = path.join(base, 'external-artifacts');
    await fs.mkdir(externalDir, { recursive: true });
    await fs.rm(artifactsDir, { recursive: true, force: true });
    await fs.rm(destMap);
    await fs.symlink(externalDir, artifactsDir);
    await assert.rejects(runShell('/bin/sh', ['-c', pumlCommand], { cwd: repo, env }));
    assert.deepEqual(await fs.readdir(externalDir), [], 'symlinked artifacts target must remain untouched');
    await fs.rm(artifactsDir);

    // (c) Existing regular file is preserved, command exits non-zero, and no temp file remains.
    await fs.rm(artifactsDir, { recursive: true, force: true });
    await fs.writeFile(destMap, '{"preserved":true}\n');
    await assert.rejects(runShell('/bin/sh', ['-c', pumlCommand], { cwd: repo, env }));
    assert.equal(await fs.readFile(destMap, 'utf8'), '{"preserved":true}\n');
    await noLeftoverTemps();

    // Even if ln itself races against an existing destination inside the publish subshell, trap cleans up "$tmp".
    const publishSubshell = pumlCommand.slice(pumlCommand.indexOf('(tmp='));
    await assert.rejects(runShell('/bin/sh', ['-c', publishSubshell], { cwd: repo, env }));
    assert.equal(await fs.readFile(destMap, 'utf8'), '{"preserved":true}\n');
    await noLeftoverTemps();

    // (d) Live symlink at destination is never followed or clobbered, and no temp file remains.
    const victim = path.join(base, 'victim.txt');
    await fs.writeFile(victim, 'DO-NOT-OVERWRITE\n');
    await fs.rm(buildsDir, { recursive: true, force: true });
    await fs.rm(destMap);
    await fs.symlink(victim, destMap);
    await assert.rejects(runShell('/bin/sh', ['-c', pumlCommand], { cwd: repo, env }));
    assert.equal(await fs.readFile(victim, 'utf8'), 'DO-NOT-OVERWRITE\n');
    await noLeftoverTemps();

    // (e) Dangling symlink at destination does not create target file, and no temp file remains.
    const danglingTarget = path.join(base, 'dangling-target.txt');
    await fs.rm(buildsDir, { recursive: true, force: true });
    await fs.rm(destMap);
    await fs.symlink(danglingTarget, destMap);
    await assert.rejects(runShell('/bin/sh', ['-c', pumlCommand], { cwd: repo, env }));
    await assert.rejects(fs.lstat(danglingTarget), { code: 'ENOENT' });
    await noLeftoverTemps();
  }

  // 2. Scoped --topic launch preserves the scoped topic folder name in the command.
  const scopedDir = path.join(repo, '.locus-map', mjsTopic);
  const scopedProject = await openProjectLibrary({ libraryDirectory: scopedDir, sourceRoot: repo, scoped: true });
  t.after(() => scopedProject.close());
  const scopedCatalog = await scopedProject.catalog();
  assert.equal(
    scopedCatalog.documents[0].diagnostic.message,
    `Topic source has not been built yet. Run: locus-map build --source '.locus-map/${mjsTopic}/${mjsTopic}.mjs'`,
  );

  // 3. Custom library directory outside .locus-map/ grounds the command in its real bound directory.
  const customLib = path.join(base, 'Custom Diagrams');
  await fs.mkdir(path.join(customLib, 'billing'), { recursive: true });
  await fs.writeFile(path.join(customLib, 'billing', 'billing.puml'), '@startuml\n@enduml\n');
  const customProject = await openProjectLibrary({ libraryDirectory: customLib });
  t.after(() => customProject.close());
  const customCatalog = await customProject.catalog();
  const customMsg = customCatalog.documents[0].diagnostic.message;
  assert.equal(customMsg.includes('.locus-map/'), false, 'must not hard-code .locus-map/ for custom library paths');
  assert.ok(customMsg.includes(`[ ! -L '${path.join(customLib, 'billing', 'artifacts')}' ]`));
  assert.ok(customMsg.includes(`mkdir -p '${path.join(customLib, 'billing', 'artifacts', 'builds')}'`));
  assert.ok(customMsg.includes(`'${path.join(customLib, 'billing', 'billing.puml')}'`));
  assert.ok(customMsg.includes(`(tmp=$(mktemp '${path.join(customLib, 'billing', 'artifacts', 'builds', '.publish.XXXXXX')}') && trap 'rm -f "$tmp"' EXIT && cat '${path.join(customLib, 'billing', 'artifacts', 'builds', '1')}'/*.locus-map.json > "$tmp" && ln "$tmp" '${path.join(customLib, 'billing', 'billing.locus-map.json')}')`));
});

test('conflicting model pins suppress links, omit rejected section.entry, and skip conflicted default-entry fallback', async t => {
  const { sectionEntry } = await import('../../src/viewer/projectNavigation.js');
  const { projectContents } = await import('../../src/viewer/projectContents.js');
  const fixture = await setup(t);
  await fs.rm(path.join(fixture.root, 'overview'), { recursive: true, force: true });
  const actualModelId = documentInput().model.id;
  // Place the conflicted map FIRST alphabetically ("aaa") along with a nested child ("aaa/sub")
  // so both default-entry fallback and 3-arg sectionEntry(catalog, route, projectContents(catalog)) are exercised.
  const conflictedMap = 'aaa/aaa.locus-map.json';
  const nestedMap = 'aaa/sub/sub.locus-map.json';
  const cleanMap = 'zzz/zzz.locus-map.json';
  await fs.mkdir(path.join(fixture.root, 'aaa', 'sub'), { recursive: true });
  await fs.mkdir(path.join(fixture.root, 'zzz'), { recursive: true });
  await fs.writeFile(path.join(fixture.root, conflictedMap), fixture.initialText);
  await fs.writeFile(path.join(fixture.root, nestedMap), fixture.initialText);
  await fs.writeFile(path.join(fixture.root, cleanMap), fixture.initialText);

  // Root [models] pins conflictedMap to a wrong ID while [topics."aaa".models] pins it to the actual ID.
  // The conflict must reject the pin, omit section.entry, suppress cross-map links, and skip conflictedMap in defaults.
  const manifestObj = {
    version: 1,
    entry: { map: conflictedMap, view: 'overview' },
    models: {
      [conflictedMap]: 'other-model-id',
    },
    topics: {
      aaa: {
        title: 'Conflicted Topic',
        entry: { map: 'aaa.locus-map.json', view: 'overview' },
        models: {
          'aaa.locus-map.json': actualModelId,
        },
      },
    },
    links: [{ from: { map: cleanMap, view: 'overview', trigger: 'gate' }, to: { map: conflictedMap, view: 'overview' } }],
  };
  await fs.writeFile(fixture.manifestFile, serializeManifest(manifestObj));

  const project = await openProjectLibrary({ directory: fixture.folder });
  t.after(() => project.close());
  const catalog = await project.catalog();
  assert.ok(catalog.diagnostics.some(item => item.code === 'CONFLICTING_MODEL_PINS'));
  assert.equal(catalog.links.length, 0, 'conflicting model pins must suppress cross-map links');
  const rootSection = catalog.sections.find(item => item.folder === '');
  const topicSection = catalog.sections.find(item => item.folder === 'aaa');
  assert.equal(rootSection.rootUnavailable, true);
  assert.equal(rootSection.entry, undefined, 'rejected root section.entry must be omitted');
  assert.equal(topicSection.rootUnavailable, true);
  assert.equal(topicSection.entry, undefined, 'rejected topic section.entry must be omitted');
  assert.equal(catalog.entry?.map, nestedMap, 'default-entry fallback must skip conflicted maps');

  // Exercise the real 3-argument sectionEntry(catalog, route, projectContents(catalog)) call.
  const fullCatalog = { ...catalog, library: project.library };
  const contents = projectContents(fullCatalog);
  assert.equal(sectionEntry(fullCatalog, { map: conflictedMap, view: 'overview' }, contents), null);
  assert.notEqual(sectionEntry(fullCatalog, { map: nestedMap, view: 'overview' }, contents)?.map, conflictedMap);

  // Even when [topics."aaa"] declares NO explicit entry (so projectContents picks defaultFolderEntry(aaa) = conflictedMap),
  // 3-arg sectionEntry must still refuse the conflicted map as the folder entry.
  delete manifestObj.topics.aaa.entry;
  await fs.writeFile(fixture.manifestFile, serializeManifest(manifestObj));
  const noEntryCatalog = { ...await project.catalog(true), library: project.library };
  const noEntryContents = projectContents(noEntryCatalog);
  assert.equal(sectionEntry(noEntryCatalog, { map: conflictedMap, view: 'overview' }, noEntryContents), null);
  assert.notEqual(sectionEntry(noEntryCatalog, { map: nestedMap, view: 'overview' }, noEntryContents)?.map, conflictedMap);

  // When every available map is conflicted, catalog.entry must be null.
  await fs.rm(path.join(fixture.root, 'aaa', 'sub'), { recursive: true, force: true });
  await fs.rm(path.join(fixture.root, 'zzz'), { recursive: true, force: true });
  const allConflicted = await project.catalog(true);
  assert.equal(allConflicted.entry, null);

  // Topic paths deeper than MANIFEST_LIMITS.maxDepth (8) are rejected by parseLibraryManifest.
  assert.throws(
    () => parseLibraryManifest('[topics."a/b/c/d/e/f/g/h/i"]\ntitle = "Too Deep"\n'),
    /at most 8 levels/,
  );
});

test('self-referential mapSources degrades cleanly in openProjectLibrary and hardlinked source files are refused', async t => {
  const fixture = await setup(t);
  await fs.writeFile(fixture.manifestFile, [
    '[[mapSources]]',
    `document = ${JSON.stringify(overviewMap)}`,
    `inputs = [${JSON.stringify(`.locus-map/${overviewMap}`)}]`,
  ].join('\n') + '\n');

  const project = await openProjectLibrary({ directory: fixture.folder, sourceRoot: fixture.folder, sourceRootAuthorized: true });
  t.after(() => project.close());
  assert.deepEqual(project.inputMaps, []);
  assert.equal(project.mapInputs, null);
  const catalog = await project.catalog();
  assert.ok(catalog.diagnostics.some(item => item.code === 'FOLDER_CATALOG_UNAVAILABLE' && /own inputs/.test(item.message)));

  // Hardlinked namesake source file must be refused by editorPaths(..., 'source').
  const hardlinkSource = path.join(fixture.folder, 'external-source.mjs');
  const namesakeSource = path.join(fixture.root, 'overview', 'overview.mjs');
  await fs.writeFile(hardlinkSource, 'export default {};\n');
  await fs.link(hardlinkSource, namesakeSource);
  await project.catalog(true);
  await assert.rejects(project.editorPaths(overviewMap, 'source'), { code: 'DOCUMENT_MISSING' });
});

test('Zed opens unbuilt topic source without executing .mjs while rejecting document reads on unbuilt maps', {
  skip: process.platform === 'win32' ? 'The command stub uses a Unix shebang.' : false,
}, async t => {
  const fixture = await setup(t);
  const capture = path.join(fixture.folder, 'zed-unbuilt-args.txt');
  const executable = path.join(fixture.folder, 'zed');
  const pathBefore = process.env.PATH;
  t.after(() => {
    if (pathBefore === undefined) delete process.env.PATH;
    else process.env.PATH = pathBefore;
  });
  process.env.PATH = [fixture.folder, pathBefore].filter(Boolean).join(path.delimiter);
  await fs.writeFile(executable, `#!/bin/sh
printf '%s\\n' "$@" >> '${capture}'
`, { mode: 0o755 });

  const unbuiltMap = 'pending/pending.locus-map.json';
  const unbuiltSource = path.join(fixture.root, 'pending', 'pending.mjs');
  await fs.mkdir(path.dirname(unbuiltSource), { recursive: true });
  await fs.writeFile(unbuiltSource, 'throw new Error("NEVER EXECUTE UNBUILT MJS");\n');

  const viewer = await fixture.start({ libraryRoot: fixture.folder });
  const catalog = await viewer.client.readCatalog();
  const unbuiltRow = catalog.documents.find(doc => doc.id === unbuiltMap);
  assert.equal(unbuiltRow.status, 'unbuilt');
  assert.equal(unbuiltRow.sourcePath, 'pending/pending.mjs');

  await viewer.client.openInEditor(unbuiltMap, 'source');
  const args = (await fs.readFile(capture, 'utf8')).trimEnd().split('\n');
  assert.deepEqual(args, ['--', unbuiltSource]);

  // Document target, document reads, and authenticated POST /api/project/open must stay rejected for unbuilt maps.
  await assert.rejects(viewer.client.openInEditor(unbuiltMap), { code: 'OPEN_FAILED' });
  await assert.rejects(viewer.client.document(unbuiltMap).read(), { code: 'PROJECT_ADDRESS_NOT_FOUND' });
  const writeToken = new URLSearchParams(viewer.address.hash.slice(1)).get('write');
  const openResponse = await viewer.fetcher(viewer.endpoint('/open', unbuiltMap), {
    method: 'POST',
    headers: { 'X-Locus-Write': writeToken },
  });
  assert.equal(openResponse.status, 404);

  // Hardlinked unbuilt source must be refused without invoking Zed.
  const hardlinkedAlias = path.join(fixture.folder, 'hardlinked-pending.mjs');
  await fs.link(unbuiltSource, hardlinkedAlias);
  await assert.rejects(viewer.client.openInEditor(unbuiltMap, 'source'), { code: 'DOCUMENT_MISSING' });
  assert.deepEqual((await fs.readFile(capture, 'utf8')).trimEnd().split('\n'), ['--', unbuiltSource]);
  await fs.rm(hardlinkedAlias);

  // Intra-library intermediate symlink must be refused without invoking Zed.
  const realDir = path.join(fixture.root, 'real-pending');
  await fs.mkdir(realDir, { recursive: true });
  await fs.writeFile(path.join(realDir, 'pending.mjs'), 'throw new Error("NEVER EXECUTE SYMLINKED MJS");\n');
  await fs.rm(path.dirname(unbuiltSource), { recursive: true });
  await fs.symlink(realDir, path.dirname(unbuiltSource));
  await assert.rejects(viewer.client.openInEditor(unbuiltMap, 'source'), { code: 'DOCUMENT_MISSING' });
  assert.deepEqual((await fs.readFile(capture, 'utf8')).trimEnd().split('\n'), ['--', unbuiltSource]);
});

test('empty library reports missing [topics."ghost"] folder diagnostic and unbuilt-only library selects unbuilt entry', async t => {
  const fixture = await setup(t);
  const emptyProject = path.join(fixture.folder, 'empty-with-ghost');
  await fs.mkdir(path.join(emptyProject, '.locus-map'), { recursive: true });
  await fs.writeFile(
    path.join(emptyProject, '.locus-map', 'locus-map.toml'),
    'version = 1\n\n[topics."ghost"]\ntitle = "Ghost"\norder = ["a", "b"]\n',
  );
  const emptyViewer = await fixture.start({ libraryRoot: emptyProject, readOnly: true });
  const emptyCatalog = await emptyViewer.client.readCatalog();
  assert.equal(emptyCatalog.entry, null);
  assert.deepEqual(emptyCatalog.documents, []);
  assert.ok(
    emptyCatalog.diagnostics.some(item => item.code === 'FOLDER_CONTENTS_INCOMPLETE' && item.folder === 'ghost'),
    JSON.stringify(emptyCatalog.diagnostics),
  );

  // A library with only unbuilt topics falls back to the unbuilt topic as catalog.entry
  // and emits shell-safe catalog-owned build commands (no <out-dir> redirection).
  const unbuiltOnly = path.join(fixture.folder, 'unbuilt-only');
  await fs.mkdir(path.join(unbuiltOnly, '.locus-map', 'solo'), { recursive: true });
  await fs.writeFile(path.join(unbuiltOnly, '.locus-map', 'solo', 'solo.puml'), '@startuml\n@enduml\n');
  const unbuiltViewer = await fixture.start({ libraryRoot: unbuiltOnly, readOnly: true });
  const unbuiltCatalog = await unbuiltViewer.client.readCatalog();
  assert.deepEqual(unbuiltCatalog.entry, { map: 'solo/solo.locus-map.json', view: 'unbuilt' });
  assert.doesNotMatch(unbuiltCatalog.documents[0].diagnostic.message, /<out-dir>/);
  assert.match(unbuiltCatalog.documents[0].diagnostic.message, /locus-map build --source \.locus-map\/solo\/solo\.puml --out-dir \.locus-map\/solo\/artifacts\/builds\/1/);
  assert.match(unbuiltCatalog.documents[0].diagnostic.message, /mktemp .* && .* && ln "\$tmp" \.locus-map\/solo\/solo\.locus-map\.json/);

  // Standalone /api/entry returns only the project ID (never an operator token) and project-less ?map=...&view=unbuilt redirects cleanly.
  const entryRes = await fetch(`${unbuiltViewer.address.origin}/api/entry`);
  assert.equal(entryRes.status, 200);
  const entryBody = await entryRes.json();
  assert.deepEqual(entryBody, { project: unbuiltViewer.address.searchParams.get('project') });
  assert.equal((await fetch(`${unbuiltViewer.address.origin}/api/entry`, { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);

  const directUnbuilt = `${unbuiltViewer.address.origin}/?map=${encodeURIComponent('solo/solo.locus-map.json')}&view=unbuilt`;
  const beforeBuild = await fetch(directUnbuilt, { redirect: 'manual' });
  assert.equal(beforeBuild.status, 302);
  const beforeLoc = new URL(beforeBuild.headers.get('location'), unbuiltViewer.address.origin);
  assert.equal(beforeLoc.hash, '', 'standalone redirect must not include any fragment');
  assert.equal(beforeLoc.searchParams.get('project'), entryBody.project);
  assert.equal(beforeLoc.searchParams.get('map'), 'solo/solo.locus-map.json');
  assert.equal(beforeLoc.searchParams.get('view'), 'unbuilt');

  await fs.writeFile(path.join(unbuiltOnly, '.locus-map', 'solo', 'solo.locus-map.json'), fixture.initialText);
  const afterBuild = await fetch(directUnbuilt, { redirect: 'manual' });
  assert.equal(afterBuild.status, 302);
  const afterLoc = new URL(afterBuild.headers.get('location'), unbuiltViewer.address.origin);
  assert.equal(afterLoc.hash, '', 'standalone redirect must not include any fragment after build');
  assert.equal(afterLoc.searchParams.get('project'), entryBody.project);
  assert.equal(afterLoc.searchParams.get('map'), 'solo/solo.locus-map.json');
  assert.equal(afterLoc.searchParams.get('view'), 'overview');

  // Standalone viewer with authorized operator sources (taskSources + source_root) must NEVER leak #workspace= in Location or /api/entry.
  const operatorProject = path.join(fixture.folder, 'operator-standalone');
  await fs.mkdir(path.join(operatorProject, '.locus-map', 'pending'), { recursive: true });
  await fs.mkdir(path.join(operatorProject, '.tasks'), { recursive: true });
  await fs.writeFile(path.join(operatorProject, '.tasks', 'map.mjs'), 'export default {};\n');
  await fs.writeFile(path.join(operatorProject, '.locus-map', 'pending', 'pending.mjs'), 'export default {};\n');
  await fs.writeFile(
    path.join(operatorProject, '.locus-map', 'locus-map.toml'),
    'version = 1\n\n[[taskSources]]\nname = "Local tasks"\npath = ".tasks"\nmap = "map.mjs"\n',
  );
  const operatorViewer = await fixture.start({
    libraryRoot: operatorProject,
    sourceRoot: operatorProject,
    sourceRootAuthorized: true,
    readOnly: true,
  });
  const opToken = new URLSearchParams(operatorViewer.address.hash.slice(1)).get('workspace');
  assert.ok(opToken, 'operator launch URL should carry a workspace token');
  const opEntry = await (await fetch(`${operatorViewer.address.origin}/api/entry`)).json();
  assert.deepEqual(opEntry, { project: operatorViewer.address.searchParams.get('project') });
  const opDirect = `${operatorViewer.address.origin}/?map=${encodeURIComponent('pending/pending.locus-map.json')}&view=unbuilt`;
  const opBefore = await fetch(opDirect, { redirect: 'manual' });
  assert.equal(opBefore.status, 302);
  const opBeforeHeader = opBefore.headers.get('location');
  assert.equal(new URL(opBeforeHeader, operatorViewer.address.origin).hash, '');
  assert.ok(!opBeforeHeader.includes(opToken), 'redirect Location must never leak operator workspace token');
  await fs.writeFile(path.join(operatorProject, '.locus-map', 'pending', 'pending.locus-map.json'), fixture.initialText);
  const opAfter = await fetch(opDirect, { redirect: 'manual' });
  assert.equal(opAfter.status, 302);
  const opAfterHeader = opAfter.headers.get('location');
  const opAfterLoc = new URL(opAfterHeader, operatorViewer.address.origin);
  assert.equal(opAfterLoc.hash, '');
  assert.equal(opAfterLoc.searchParams.get('view'), 'overview');
  assert.ok(!opAfterHeader.includes(opToken), 'post-build redirect Location must never leak operator workspace token');

  // Unbuilt fallback for catalog.entry must skip maps with CONFLICTING_MODEL_PINS and select the next eligible unbuilt map.
  const conflictingUnbuilt = path.join(fixture.folder, 'conflicting-unbuilt');
  await fs.mkdir(path.join(conflictingUnbuilt, '.locus-map', 'alpha'), { recursive: true });
  await fs.mkdir(path.join(conflictingUnbuilt, '.locus-map', 'beta'), { recursive: true });
  await fs.writeFile(path.join(conflictingUnbuilt, '.locus-map', 'alpha', 'alpha.mjs'), 'export default {};\n');
  await fs.writeFile(path.join(conflictingUnbuilt, '.locus-map', 'beta', 'beta.mjs'), 'export default {};\n');
  await fs.writeFile(
    path.join(conflictingUnbuilt, '.locus-map', 'locus-map.toml'),
    [
      'version = 1',
      '',
      '[models]',
      '"alpha/alpha.locus-map.json" = "model-a"',
      '',
      '[topics."alpha"]',
      'models = { "alpha.locus-map.json" = "model-b" }',
      '',
    ].join('\n'),
  );
  const conflictViewer = await fixture.start({ libraryRoot: conflictingUnbuilt, readOnly: true });
  const conflictCatalog = await conflictViewer.client.readCatalog();
  assert.ok(
    conflictCatalog.diagnostics.some(item => item.code === 'CONFLICTING_MODEL_PINS'),
    JSON.stringify(conflictCatalog.diagnostics),
  );
  assert.deepEqual(conflictCatalog.entry, { map: 'beta/beta.locus-map.json', view: 'unbuilt' });

  // When ALL unbuilt topics (including drafts) have conflicting model pins, catalog.entry must be null.
  const allConflictingUnbuilt = path.join(fixture.folder, 'all-conflicting-unbuilt');
  await fs.mkdir(path.join(allConflictingUnbuilt, '.locus-map', 'alpha', 'drafts', 'v1'), { recursive: true });
  await fs.writeFile(path.join(allConflictingUnbuilt, '.locus-map', 'alpha', 'alpha.mjs'), 'export default {};\n');
  await fs.writeFile(path.join(allConflictingUnbuilt, '.locus-map', 'alpha', 'drafts', 'v1', 'v1.mjs'), 'export default {};\n');
  await fs.writeFile(
    path.join(allConflictingUnbuilt, '.locus-map', 'locus-map.toml'),
    [
      'version = 1',
      '',
      '[models]',
      '"alpha/alpha.locus-map.json" = "model-a"',
      '"alpha/drafts/v1/v1.locus-map.json" = "draft-a"',
      '',
      '[topics."alpha"]',
      'models = { "alpha.locus-map.json" = "model-b", "drafts/v1/v1.locus-map.json" = "draft-b" }',
      '',
    ].join('\n'),
  );
  const allConflictViewer = await fixture.start({ libraryRoot: allConflictingUnbuilt, readOnly: true });
  const allConflictCatalog = await allConflictViewer.client.readCatalog();
  assert.equal(
    allConflictCatalog.diagnostics.filter(item => item.code === 'CONFLICTING_MODEL_PINS').length,
    2,
    JSON.stringify(allConflictCatalog.diagnostics),
  );
  assert.equal(allConflictCatalog.entry, null);
});

test('file manager reveals source directory, saved document, bound source, and unbuilt source while enforcing origin, action, and link safety', {
  skip: process.platform === 'win32' ? 'The command stub uses a Unix shebang.' : false,
}, async t => {
  const fixture = await setup(t);
  const capture = path.join(fixture.folder, 'fm-args.txt');
  const stubName = process.platform === 'darwin' ? 'open' : 'xdg-open';
  const executable = path.join(fixture.folder, stubName);
  const pathBefore = process.env.PATH;
  t.after(() => {
    if (pathBefore === undefined) delete process.env.PATH;
    else process.env.PATH = pathBefore;
  });
  process.env.PATH = [fixture.folder, pathBefore].filter(Boolean).join(path.delimiter);
  await fs.writeFile(executable, `#!/bin/sh
printf '%s\\n' "$@" >> '${capture}'
`, { mode: 0o755 });
  const sourceRoot = path.join(fixture.folder, 'source project');
  await fs.mkdir(sourceRoot);
  const siblingSource = path.join(fixture.root, 'overview', 'nested', 'nested.mjs');
  await fs.writeFile(siblingSource, 'export default {};\n');
  const unbuiltMap = 'pending/pending.locus-map.json';
  const unbuiltSource = path.join(fixture.root, 'pending', 'pending.mjs');
  await fs.mkdir(path.dirname(unbuiltSource), { recursive: true });
  await fs.writeFile(unbuiltSource, 'throw new Error("NEVER EXECUTE");\n');

  const viewer = await fixture.start({ libraryRoot: fixture.folder, sourceRoot, readOnly: true });
  const catalog = await viewer.client.readCatalog();
  assert.equal(catalog.workspace.fileManagerAvailable, true);
  assert.equal(catalog.workspace.fileManagerName, process.platform === 'darwin' ? 'Finder' : 'File Manager');

  await viewer.client.revealInFileManager();
  await viewer.client.revealInFileManager(detailMap);
  await viewer.client.revealInFileManager(detailMap, 'source');
  await viewer.client.revealInFileManager(unbuiltMap, 'source');
  const expected = process.platform === 'darwin'
    ? ['-a', 'Finder', sourceRoot, '-R', fixture.detail, '-R', siblingSource, '-R', unbuiltSource]
    : [sourceRoot, path.dirname(fixture.detail), path.dirname(siblingSource), path.dirname(unbuiltSource)];
  const args = () => fs.readFile(capture, 'utf8').then(value => value.trimEnd().split('\n'));
  assert.deepEqual(await args(), expected);

  // Unbuilt document target, wrong method/action, and extra query parameters are rejected.
  await assert.rejects(viewer.client.revealInFileManager(unbuiltMap), { code: 'OPEN_FAILED' });
  const action = viewer.endpoint('/reveal', detailMap);
  assert.equal((await fetch(action)).status, 403);
  assert.equal((await viewer.fetcher(action, { method: 'POST', headers: { 'X-Locus-Action': 'open-in-zed' } })).status, 403);
  assert.equal((await viewer.fetcher(`${action}&extra=1`, {
    method: 'POST', headers: {
      'X-Locus-Action': 'open-in-file-manager',
      'X-Locus-Workspace': new URLSearchParams(viewer.address.hash.slice(1)).get('workspace'),
    },
  })).status, 404);
  assert.deepEqual(await args(), expected);
});

test('direct HTTP clients without workspace access cannot probe host paths or start host actions', {
  skip: process.platform === 'win32' ? 'The command stub uses a Unix shebang.' : false,
}, async t => {
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'project-shared-guard-')));
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const distDir = path.join(base, 'dist');
  await fs.mkdir(distDir);
  await fs.writeFile(path.join(distDir, 'index.html'), '<!doctype html><title>Viewer</title>');

  const binDir = path.join(base, 'bin');
  await fs.mkdir(binDir);
  const logFile = path.join(base, 'actions.log');
  const stubName = process.platform === 'darwin' ? 'open' : 'xdg-open';
  await fs.writeFile(path.join(binDir, 'zed'), `#!/bin/sh\nprintf 'zed:%s\\n' "$*" >> '${logFile}'\n`, { mode: 0o755 });
  await fs.writeFile(path.join(binDir, 'code'), `#!/bin/sh\nprintf 'code:%s\\n' "$*" >> '${logFile}'\n`, { mode: 0o755 });
  await fs.writeFile(path.join(binDir, stubName), `#!/bin/sh\nprintf 'fm:%s\\n' "$*" >> '${logFile}'\n`, { mode: 0o755 });
  const pathBefore = process.env.PATH;
  t.after(() => {
    if (pathBefore === undefined) delete process.env.PATH;
    else process.env.PATH = pathBefore;
  });
  process.env.PATH = [binDir, pathBefore].filter(Boolean).join(path.delimiter);

  const repo = path.join(base, 'repo');
  await fs.mkdir(path.join(repo, '.locus-map', 'overview'), { recursive: true });
  await fs.mkdir(path.join(repo, 'docs'), { recursive: true });
  const notes = '---\r\ntitle: Draft\r\n---\r\n# Guide\r\n## Notes\r\nFirst\r\n\r\n## Notes\r\nLast';
  const notesPath = 'docs/field notes.md';
  await fs.writeFile(path.join(repo, notesPath), notes);
  await fs.writeFile(path.join(repo, 'docs', 'guide.md'), '# Guide\n');
  await fs.writeFile(path.join(repo, 'docs', 'report.html'), '<!doctype html><p>Report</p>');
  const loaded = await loadChainBundle(await documentText());
  const firstNodeId = loaded.model.nodes[0].id;
  const mapJson = await saveChainBundle({
    model: {
      ...loaded.model,
      nodes: loaded.model.nodes.map(node => node.id === firstNodeId
        ? { ...node, sources: ['docs/guide.md', 'docs/report.html'] }
        : node),
      reading: {
        files: {
          guide: { kind: 'markdown', name: 'guide.md', sourcePath: 'docs/guide.md', text: '# Guide', images: {} },
          notes: { kind: 'original', sourcePath: notesPath },
          report: { kind: 'original', sourcePath: 'docs/report.html' },
        },
        items: { [firstNodeId]: ['guide', 'notes', 'report'] },
      },
    },
    chain: loaded.chain,
    scenes: loaded.scenes,
    assets: loaded.assets,
  });
  await fs.writeFile(path.join(repo, '.locus-map', overviewMap), mapJson);

  const projectsFile = path.join(base, 'projects.toml');
  await fs.writeFile(projectsFile, [
    '[[projects]]',
    'name = "Repo"',
    `folder = ${JSON.stringify(path.join(repo, '.locus-map'))}`,
    `source_root = ${JSON.stringify(repo)}`,
  ].join('\n') + '\n');

  const registry = await readProjectRegistry(repo, projectsFile);
  const viewer = await startMapViewer({ registry, readOnly: true, distDir });
  t.after(() => viewer.close({ force: true }));

  const launch = new URL(viewer.url);
  const projectId = launch.searchParams.get('project');
  const workspaceToken = new URLSearchParams(launch.hash.slice(1)).get('workspace');
  assert.ok(workspaceToken);

  const sameOriginFetch = (targetUrl, options = {}) => fetch(targetUrl, {
    ...options,
    headers: { Origin: launch.origin, ...options.headers },
  });

  // Direct HTTP reads without browser fetch metadata or a workspace credential omit host paths.
  const sharedRuntime = await (await fetch(`${launch.origin}/api/runtime`)).json();
  assert.equal(sharedRuntime.launchMode, 'workspace');
  assert.equal(sharedRuntime.editors, undefined);
  assert.equal(sharedRuntime.zedAvailable, false);
  assert.equal(sharedRuntime.fileManagerAvailable, false);
  assert.equal(sharedRuntime.fileManagerName, null);
  assert.equal(sharedRuntime.config, null);

  const sharedClient = createProjectClient({
    url: `${launch.origin}/?project=${encodeURIComponent(projectId)}`,
    fetcher: sameOriginFetch,
  });
  const sharedCatalog = await sharedClient.readCatalog();
  assert.equal(sharedCatalog.library.zedAvailable, false);
  assert.equal(sharedCatalog.library.fileManagerAvailable, false);
  assert.equal(sharedCatalog.library.fileManagerName, null);
  assert.equal(sharedCatalog.library.path, undefined, 'shared catalog must not leak library host path');
  assert.equal(sharedCatalog.workspace.projectPath, undefined, 'shared catalog must not leak workspace host path');
  assert.equal(sharedCatalog.workspace.editors, undefined);
  assert.equal(sharedCatalog.workspace.zedAvailable, false);
  assert.equal(sharedCatalog.workspace.fileManagerAvailable, false);

  const sharedDoc = await sharedClient.document(overviewMap).read();
  assert.equal(sharedDoc.documentPath, undefined, 'shared document read must not leak host documentPath');
  assert.equal(sharedDoc.originals, undefined, 'shared document read must not expose host originals status');
  assert.equal(sharedDoc.editors, undefined);
  assert.equal(sharedDoc.originalReveals, undefined);
  assert.equal(sharedDoc.sourceFiles, undefined, 'shared document read must not probe host sourceFiles');
  assert.equal(sharedDoc.fileManagerName, undefined);
  assert.equal(typeof sharedDoc.originalHtmlUrls['file:report'], 'string', 'read-only sandboxed HTML URL stays available');

  const sharedPost = (pathname, search, action) => sameOriginFetch(`${launch.origin}${pathname}${search}`, {
    method: 'POST',
    headers: { 'X-Locus-Action': action },
  });
  const projQuery = `?project=${encodeURIComponent(projectId)}&map=${encodeURIComponent(overviewMap)}`;
  const notesQuery = `${projQuery}&file=notes&source=${encodeURIComponent(notesPath)}`;
  for (const [pathname, search, action] of [
    ['/api/original', `${notesQuery}&line=8`, 'open-in-zed'],
    ['/api/runtime/zed', '', 'open-in-zed'],
    ['/api/runtime/reveal', '', 'open-in-file-manager'],
    ['/api/project/zed', projQuery, 'open-in-zed'],
    ['/api/project/reveal', projQuery, 'open-in-file-manager'],
    ['/api/original', `${projQuery}&file=guide&source=${encodeURIComponent('docs/guide.md')}`, 'open-in-zed'],
    ['/api/original', `${projQuery}&file=guide&source=${encodeURIComponent('docs/guide.md')}`, 'open-in-file-manager'],
    ['/api/original/source', `${projQuery}&source=${encodeURIComponent('docs/guide.md')}`, 'open-in-zed'],
    ['/api/original/source', `${projQuery}&source=${encodeURIComponent('docs/guide.md')}`, 'open-in-file-manager'],
  ]) {
    const res = await sharedPost(pathname, search, action);
    assert.equal(res.status, 403, `direct request must be refused for ${pathname} (${action})`);
    const body = await res.json();
    assert.equal(body.code, 'WORKSPACE_REFUSED');
  }
  await assert.rejects(fs.access(logFile), { code: 'ENOENT' }, 'direct requests must never launch host commands');

  // Operator session: full access through createProjectClient (which sends X-Locus-Workspace) and runtime endpoints.
  const operatorRuntime = await (await fetch(`${launch.origin}/api/runtime`, {
    headers: { 'X-Locus-Workspace': workspaceToken },
  })).json();
  assert.equal(operatorRuntime.launchMode, 'workspace');
  assert.equal(operatorRuntime.zedAvailable, true);
  assert.equal(operatorRuntime.fileManagerAvailable, true);

  const operatorClient = createProjectClient({ url: launch.href, fetcher: sameOriginFetch });
  const operatorCatalog = await operatorClient.readCatalog();
  assert.equal(operatorCatalog.workspace.projectPath, repo);
  assert.equal(operatorCatalog.workspace.zedAvailable, true);
  assert.equal(operatorCatalog.workspace.fileManagerAvailable, true);

  const operatorDocClient = operatorClient.document(overviewMap);
  const operatorDoc = await operatorDocClient.read();
  assert.equal(operatorDoc.documentPath, path.join(repo, '.locus-map', overviewMap));
  assert.equal(operatorDoc.originals.guide, 'available');
  assert.equal(operatorDoc.originalReveals.guide, 'available');
  assert.equal(operatorDoc.sourceFiles['docs/guide.md'].editor, 'available');
  assert.equal(operatorDoc.sourceFiles['docs/guide.md'].reveal, 'available');

  assert.deepEqual(operatorCatalog.workspace.editors, operatorRuntime.editors);
  assert.deepEqual(operatorDoc.editors, operatorRuntime.editors);
  assert.deepEqual(operatorRuntime.editors.find(item => item.id === 'vscode'),
    { id: 'vscode', name: 'VS Code', available: true });
  assert.ok(operatorRuntime.editors.every(item => !Object.hasOwn(item, 'command')));
  for (const editor of ['constructor', 'reveal', path.join(binDir, 'code'), 'code --wait']) {
    await assert.rejects(operatorClient.openInEditor(overviewMap, 'document', editor));
    await assert.rejects(operatorDocClient.openSourceFile('docs/guide.md', editor));
    await assert.rejects(operatorDocClient.openOriginal('notes', notesPath, 5, editor));
  }
  await assert.rejects(sharedClient.openInEditor(overviewMap, 'document', 'vscode'), { code: 'WORKSPACE_REFUSED' });
  await assert.rejects(operatorDocClient.openOriginal('notes', notesPath, 10, 'vscode'), /outside the original/);

  const post = (route, query, action = 'open-in-zed') => sameOriginFetch(`${launch.origin}${route}${query}`, {
    method: 'POST', headers: { 'X-Locus-Action': action, 'X-Locus-Workspace': workspaceToken },
  });
  for (const invalid of ['', '0', '-1', '1.5', '01', '2e0', '1:7', '9007199254740992', '5&line=8']) {
    assert.equal((await post('/api/original', `${notesQuery}&line=${invalid}`)).status, 400, invalid);
  }
  assert.equal((await post('/api/original', `${notesQuery}&line=8`, 'open-in-file-manager')).status, 404);
  assert.equal((await post('/api/original/source', `${projQuery}&source=docs/guide.md&line=1`)).status, 404);
  assert.equal((await sameOriginFetch(`${launch.origin}/api/original/markdown${notesQuery}&line=8`)).status, 404);
  await assert.rejects(operatorDocClient.openOriginal('notes', notesPath, 10), /outside the original/);
  await assert.rejects(operatorDocClient.openOriginal('notes', 'docs/guide.md', 1), /unavailable/);
  await assert.rejects(operatorDocClient.openOriginal('report', 'docs/report.html', 1), /Invalid Markdown line/);
  await assert.rejects(fs.access(logFile), { code: 'ENOENT' }, 'rejected requests must not launch any editor');

  assert.equal(await operatorDocClient.readOriginalMarkdown('notes', notesPath), notes);
  await operatorDocClient.openOriginal('notes', notesPath, 5);
  await operatorDocClient.openOriginal('notes', notesPath, 8);
  await operatorDocClient.openOriginal('guide', 'docs/guide.md');
  await operatorDocClient.openOriginal('guide', 'docs/guide.md', 1);
  assert.deepEqual((await fs.readFile(logFile, 'utf8')).trimEnd().split('\n'), [
    `zed:-- ${path.join(repo, notesPath)}:5`,
    `zed:-- ${path.join(repo, notesPath)}:8`,
    `zed:-- ${path.join(repo, 'docs/guide.md')}`,
    `zed:-- ${path.join(repo, 'docs/guide.md')}:1`,
  ]);

  await operatorClient.openInEditor(overviewMap);
  await operatorClient.revealInFileManager(overviewMap);
  await operatorDocClient.openOriginal('guide', 'docs/guide.md');
  await operatorDocClient.revealOriginal('guide', 'docs/guide.md');
  await operatorDocClient.openSourceFile('docs/guide.md');
  await operatorDocClient.revealSourceFile('docs/guide.md');
  const runtimeReveal = await sameOriginFetch(`${launch.origin}/api/runtime/reveal`, {
    method: 'POST',
    headers: { 'X-Locus-Action': 'open-in-file-manager', 'X-Locus-Workspace': workspaceToken },
  });
  assert.equal(runtimeReveal.status, 200);
  const loggedLines = (await fs.readFile(logFile, 'utf8')).trimEnd().split('\n');
  assert.equal(loggedLines.length, 11);
  await operatorClient.openInEditor(undefined, undefined, 'vscode');
  await operatorClient.openInEditor(overviewMap, 'document', 'vscode');
  await operatorDocClient.openSourceFile('docs/guide.md', 'vscode');
  await operatorDocClient.openOriginal('notes', notesPath, 5, 'vscode');
  const runtimeEditor = await sameOriginFetch(`${launch.origin}/api/runtime/editor`, {
    method: 'POST',
    headers: { 'X-Locus-Action': 'open-in-editor', 'X-Locus-Editor': 'vscode', 'X-Locus-Workspace': workspaceToken },
  });
  assert.equal(runtimeEditor.status, 200);
  assert.deepEqual((await fs.readFile(logFile, 'utf8')).trimEnd().split('\n').slice(11), [
    `code:${repo}`, `code:${operatorDoc.documentPath}`, `code:${path.join(repo, 'docs/guide.md')}`,
    `code:--goto ${path.join(repo, notesPath)}:5`, `code:${projectsFile}`,
  ]);
});

test('standalone libraries sanitize direct HTTP requests for external unbuilt diagnostics, omit documentPath on write-only saves/sketches, and preserve workspace on detached reload', {
  skip: process.platform === 'win32' ? 'The command stub uses a Unix shebang.' : false,
}, async t => {
  const { readLaunch } = await import('../../src/viewer/launch.js');
  const fixture = await setup(t);
  const binDir = path.join(fixture.folder, 'bin');
  await fs.mkdir(binDir);
  const logFile = path.join(fixture.folder, 'standalone-actions.log');
  const stubName = process.platform === 'darwin' ? 'open' : 'xdg-open';
  await fs.writeFile(path.join(binDir, 'zed'), `#!/bin/sh\nprintf 'zed:%s\\n' "$*" >> '${logFile}'\n`, { mode: 0o755 });
  await fs.writeFile(path.join(binDir, stubName), `#!/bin/sh\nprintf 'fm:%s\\n' "$*" >> '${logFile}'\n`, { mode: 0o755 });
  const pathBefore = process.env.PATH;
  t.after(() => {
    if (pathBefore === undefined) delete process.env.PATH;
    else process.env.PATH = pathBefore;
  });
  process.env.PATH = [binDir, pathBefore].filter(Boolean).join(path.delimiter);

  // 1. Standalone --local library (no mapSources/taskSources): shared link is refused on host actions & host paths.
  const viewer = await fixture.start({ libraryRoot: fixture.folder });
  const projectId = viewer.address.searchParams.get('project');
  const writeToken = new URLSearchParams(viewer.address.hash.slice(1)).get('write');
  const workspaceToken = new URLSearchParams(viewer.address.hash.slice(1)).get('workspace');
  assert.ok(writeToken && workspaceToken);

  const sharedUrl = `${viewer.address.origin}/?project=${encodeURIComponent(projectId)}`;
  const sharedClient = createProjectClient({ url: sharedUrl, fetcher: viewer.fetcher });
  const sharedCatalog = await sharedClient.readCatalog();
  assert.equal(sharedCatalog.workspace.shared, true);
  assert.equal(sharedCatalog.workspace.projectPath, undefined);
  assert.equal(sharedCatalog.library.path, undefined);
  assert.equal((await sharedClient.document(overviewMap).read()).documentPath, undefined);
  await assert.rejects(sharedClient.openInEditor(overviewMap), { code: 'WORKSPACE_REFUSED' });
  await assert.rejects(sharedClient.revealInFileManager(overviewMap), { code: 'WORKSPACE_REFUSED' });
  await assert.rejects(fs.access(logFile), { code: 'ENOENT' });

  // Operator session on the same standalone library succeeds.
  await viewer.client.openInEditor(overviewMap);
  await viewer.client.revealInFileManager(overviewMap);
  assert.equal((await fs.readFile(logFile, 'utf8')).trimEnd().split('\n').length, 2);

  // 2. Write-only session (#write= without #workspace=): sketch creation and document save omit documentPath.
  const writeOnlyClient = createProjectClient({
    url: `${sharedUrl}#write=${encodeURIComponent(writeToken)}`,
    fetcher: viewer.fetcher,
  });
  const drawing = JSON.stringify({ type: 'excalidraw', version: 2, elements: [], appState: {}, files: {} });
  const createdSketch = await writeOnlyClient.createSketch('Write Only Sketch', drawing);
  assert.equal(createdSketch.documentPath, undefined, 'write-only sketch creation must not disclose host documentPath');
  const openedMap = await writeOnlyClient.document(detailMap).read();
  assert.equal(openedMap.documentPath, undefined);
  const savedMap = await writeOnlyClient.document(detailMap).save({
    revision: openedMap.revision,
    text: await styledDocument(),
  });
  assert.equal(savedMap.outcome, 'confirmed');
  assert.equal(savedMap.documentPath, undefined, 'write-only document save must not disclose host documentPath');

  // 3. External library with unbuilt topic: operator sees host-grounded build command, shared catalog hides absolute host path.
  const externalLib = path.join(fixture.folder, 'External Diagrams');
  await fs.mkdir(path.join(externalLib, 'billing'), { recursive: true });
  await fs.writeFile(path.join(externalLib, 'billing', 'billing.puml'), '@startuml\n@enduml\n');
  const extViewer = await fixture.start({ topicPath: externalLib, writeManifest: false, readOnly: true });
  const extProjectId = extViewer.address.searchParams.get('project');
  const opExtCatalog = await extViewer.client.readCatalog();
  assert.ok(opExtCatalog.documents[0].diagnostic.message.includes(externalLib));
  const sharedExtClient = createProjectClient({
    url: `${extViewer.address.origin}/?project=${encodeURIComponent(extProjectId)}`,
    fetcher: extViewer.fetcher,
  });
  const sharedExtCatalog = await sharedExtClient.readCatalog();
  assert.equal(sharedExtCatalog.documents[0].diagnostic.code, 'TOPIC_UNBUILT');
  assert.equal(JSON.stringify(sharedExtCatalog).includes(externalLib), false, 'shared catalog must not leak external library host path');

  // 4. Detached-import reload preserves X-Locus-Workspace on both projectClient and workspace.client(id).
  const seenHeaders = [];
  const launched = readLaunch({
    location: new URL(`${viewer.address.origin}/`),
    history: { state: { locusMapVisit: { project: projectId, workspace: workspaceToken } }, replaceState() {} },
    performance: { getEntriesByType: () => [{ type: 'reload' }] },
    fetcher: async (resource, options = {}) => {
      seenHeaders.push({ resource, workspace: options.headers?.['X-Locus-Workspace'] });
      return viewer.fetcher(resource, options);
    },
  });
  assert.equal(launched.projectClient.workspaceCredential, workspaceToken);
  assert.equal(launched.workspace.client(projectId), launched.projectClient);
  await launched.workspace.client(projectId).revealInFileManager(overviewMap);
  assert.equal(seenHeaders.at(-1).workspace, workspaceToken, 'reloaded detached-import client must send X-Locus-Workspace');
});

test('replaced maps give one actionable warning per file until the library is refreshed', async t => {
  const fixture = await setup(t);
  const viewer = await fixture.start({ readOnly: true });
  const warnings = async (refresh = false) => projectContents(await viewer.client.readCatalog({ refresh })).diagnostics;
  assert.deepEqual(await warnings(), []);

  // The same paths and model IDs still exist, but the viewer holds the original files.
  for (const file of [fixture.overview, fixture.detail]) {
    await fs.writeFile(file + '.tmp', fixture.initialText);
    await fs.rename(file + '.tmp', file);
  }
  const changed = await warnings();
  assert.deepEqual(changed.map(item => item.path).sort(), [detailMap, overviewMap]);
  for (const item of changed) {
    assert.equal(item.code, 'DOCUMENT_CHANGED');
    assert.match(item.message, /changed on disk.*Refresh library/u);
    assert.doesNotMatch(item.message, /missing|model/iu);
  }
  assert.deepEqual(await warnings(true), []);

  // A deleted file first fails the read. After a scan, only the configuration still refers to it.
  await fs.unlink(fixture.overview);
  const [missing] = await warnings();
  assert.equal(missing.code, 'DOCUMENT_MISSING');
  assert.equal(missing.path, overviewMap);
  assert.match(missing.message, /missing.*Refresh library/u);
  const rescanned = await warnings(true);
  assert.equal(rescanned.length, 1, 'entry and models reference the same missing map');
  assert.ok(rescanned[0].message.includes(overviewMap));
  assert.match(rescanned[0].message, /locus-map\.toml.*restore the file/u);
});

test('library warnings distinguish a missing map, an unbuilt source, a different model and a missing view', async t => {
  const fixture = await setup(t);
  const missing = 'retired/retired.locus-map.json';
  const unbuilt = 'pending/pending.locus-map.json';
  await fs.mkdir(path.join(fixture.root, 'pending'));
  await fs.writeFile(path.join(fixture.root, 'pending/pending.mjs'), 'export default {};');
  fixture.manifest.models[missing] = 'retired';
  fixture.manifest.models[unbuilt] = 'pending';
  fixture.manifest.models[detailMap] = 'other-model';
  fixture.manifest.entry = { map: detailMap, view: 'retired-view' };
  const viewer = await fixture.start({ readOnly: true });
  const catalog = await viewer.client.readCatalog();
  const warnings = projectContents(catalog).diagnostics;
  assert.equal(warnings.length, 4);
  const messageFor = map => warnings.filter(item => item.message.includes(map)).map(item => item.message).join(' ');
  assert.match(messageFor(missing), /locus-map\.toml.*could not find.*path/u);
  assert.match(messageFor(unbuilt), /source.*Build the map/u);
  assert.match(messageFor(detailMap), /expects model "other-model"/u);
  assert.ok(messageFor(detailMap).includes(documentInput().model.id));
  assert.match(messageFor(detailMap), /no view named "retired-view".*entry.*locus-map\.toml/u);
  assert.equal(catalog.sections[0].rootUnavailable, true);
  assert.equal(catalog.documents.find(doc => doc.id === detailMap).pinUnavailable, true);
});

test('refresh revalidates atomically replaced maps, preserves write locks, and still rejects symlinks, hardlinks, and foreign model IDs', async t => {
  const fixture = await setup(t);
  const atomicReplace = async (targetPath, content) => {
    const tmp = path.join(path.dirname(targetPath), `.atomic-${Date.now()}-${Math.random().toString(16).slice(2)}.tmp`);
    await fs.writeFile(tmp, content);
    await fs.rename(tmp, targetPath);
  };
  const bundleWithBody = async (body, modelIdOverride) => {
    const next = documentInput();
    if (modelIdOverride) next.model.id = modelIdOverride;
    next.model.nodes[0].body = body;
    return saveChainBundle(next);
  };

  // 1. Read-only viewer: unrefreshed read still gets 409 DOCUMENT_CHANGED; refresh=1 revalidates cleanly.
  const roViewer = await fixture.start({ libraryRoot: fixture.folder, readOnly: true });
  const roBefore = await roViewer.client.readCatalog();
  assert.equal(roBefore.documents.find(doc => doc.id === detailMap)?.status, 'available');
  const roInitialDoc = await roViewer.client.document(detailMap).read();
  const statBefore = await fs.lstat(fixture.detail);
  const v2Text = await bundleWithBody('Rebuilt v2 body');
  await atomicReplace(fixture.detail, v2Text);
  const statAfter = await fs.lstat(fixture.detail);
  assert.notEqual(`${statAfter.dev}:${statAfter.ino}`, `${statBefore.dev}:${statBefore.ino}`, 'atomic rename must change file inode');

  // Direct read before refresh still enforces original file identity (409 DOCUMENT_CHANGED).
  await assert.rejects(roViewer.client.document(detailMap).read(), { code: 'DOCUMENT_CHANGED' });

  // Refresh library (refresh=1) revalidates the replacement and exposes the new revision and body.
  const roRefreshed = await roViewer.client.readCatalog({ refresh: true });
  assert.equal(roRefreshed.documents.find(doc => doc.id === detailMap)?.status, 'available');
  const roUpdatedDoc = await roViewer.client.document(detailMap).read();
  assert.notEqual(roUpdatedDoc.revision, roInitialDoc.revision);
  assert.equal(roUpdatedDoc.bundle.model.nodes[0].body, 'Rebuilt v2 body');

  // Security invariants on refresh: hardlink (nlink > 1), symlink, and foreign modelId must all be rejected.
  const hardlinkAlias = path.join(fixture.folder, 'hardlink-alias.json');
  await fs.link(fixture.detail, hardlinkAlias);
  const hardlinkCatalog = await roViewer.client.readCatalog({ refresh: true });
  assert.equal(hardlinkCatalog.documents.find(doc => doc.id === detailMap)?.status, 'unavailable');
  assert.equal(hardlinkCatalog.documents.find(doc => doc.id === detailMap)?.diagnostic?.code, 'INVALID_PATH');
  await assert.rejects(roViewer.client.document(detailMap).read(), { code: 'INVALID_PATH' });
  await fs.rm(hardlinkAlias);
  const afterUnlink = await roViewer.client.readCatalog({ refresh: true });
  assert.equal(afterUnlink.documents.find(doc => doc.id === detailMap)?.status, 'available');

  const outsideFile = path.join(fixture.folder, 'outside.locus-map.json');
  await fs.writeFile(outsideFile, v2Text);
  await fs.rm(fixture.detail);
  await fs.symlink(outsideFile, fixture.detail);
  const symlinkCatalog = await roViewer.client.readCatalog({ refresh: true });
  assert.equal(symlinkCatalog.documents.find(doc => doc.id === detailMap), undefined, 'symlinked map must not be admitted');
  await fs.rm(fixture.detail);
  await atomicReplace(fixture.detail, v2Text);
  assert.equal((await roViewer.client.readCatalog({ refresh: true })).documents.find(doc => doc.id === detailMap)?.status, 'available');

  await atomicReplace(fixture.detail, await bundleWithBody('Foreign model body', 'foreign-model-id'));
  const foreignCatalog = await roViewer.client.readCatalog({ refresh: true });
  assert.equal(foreignCatalog.documents.find(doc => doc.id === detailMap)?.status, 'unavailable');
  assert.equal(foreignCatalog.documents.find(doc => doc.id === detailMap)?.diagnostic?.code, 'MODEL_ID_MISMATCH');
  await assert.rejects(roViewer.client.document(detailMap).read(), { code: 'MODEL_ID_MISMATCH' });

  await atomicReplace(fixture.detail, v2Text);
  assert.equal((await roViewer.client.readCatalog({ refresh: true })).documents.find(doc => doc.id === detailMap)?.status, 'available');
  await roViewer.close();

  // 2. Writable viewer: atomic replacement + refresh preserves the held write lock, rotates revision, and rejects stale saves.
  const rwViewer = await fixture.start({ libraryRoot: fixture.folder, readOnly: false });
  await rwViewer.client.readCatalog();
  const rwClient = rwViewer.client.document(detailMap);
  const opened = await rwClient.read();
  assert.equal(opened.readOnly, false);
  const lockPath = lock(fixture.detail);
  const lockBefore = await fs.lstat(lockPath);

  const v3Text = await bundleWithBody('Rebuilt v3 body');
  await atomicReplace(fixture.detail, v3Text);

  const rwRefreshed = await rwViewer.client.readCatalog({ refresh: true });
  assert.equal(rwRefreshed.documents.find(doc => doc.id === detailMap)?.status, 'available');
  const lockAfter = await fs.lstat(lockPath);
  assert.equal(`${lockAfter.dev}:${lockAfter.ino}`, `${lockBefore.dev}:${lockBefore.ino}`, 'refresh must preserve the held write lock');

  // Stale-revision save (e.g. from a dirty editor) MUST be rejected with DOCUMENT_CHANGED without clobbering disk.
  await assert.rejects(rwClient.save({ revision: opened.revision, text: v2Text }), { code: 'DOCUMENT_CHANGED' });
  assert.equal(JSON.parse(await fs.readFile(fixture.detail, 'utf8')).model.nodes[0].body, 'Rebuilt v3 body');

  // Reading again returns the refreshed bundle with a fresh revision and keeps write access.
  const reread = await rwClient.read();
  assert.equal(reread.readOnly, false);
  assert.notEqual(reread.revision, opened.revision);
  assert.equal(reread.bundle.model.nodes[0].body, 'Rebuilt v3 body');

  // Hardlink while writer holds lock must keep lock intact, record registrationError consistently until next successful refresh, and block reads/writes.
  await fs.link(fixture.detail, hardlinkAlias);
  const rwHardlinkCatalog = await rwViewer.client.readCatalog({ refresh: true });
  const rwHardlinkRow = rwHardlinkCatalog.documents.find(doc => doc.id === detailMap);
  assert.equal(rwHardlinkRow?.status, 'unavailable');
  assert.equal(rwHardlinkRow?.diagnostic?.code, 'INVALID_PATH');
  assert.equal((await fs.lstat(lockPath)).isFile(), true, 'write lock must stay intact on failed revalidation');
  await assert.rejects(rwClient.read(), { code: 'INVALID_PATH' });
  await assert.rejects(rwClient.save({ revision: reread.revision, text: v3Text }), { code: 'INVALID_PATH' });
  // Removing the hardlink alone must NOT clear the recorded writable registrationError before a subsequent refresh.
  await fs.rm(hardlinkAlias);
  await assert.rejects(rwClient.read(), { code: 'INVALID_PATH' });
  await assert.rejects(rwClient.save({ revision: reread.revision, text: v3Text }), { code: 'INVALID_PATH' });
  // A subsequent refresh revalidates cleanly, clears registrationError, and restores reads/writes on the same lock.
  assert.equal((await rwViewer.client.readCatalog({ refresh: true })).documents.find(doc => doc.id === detailMap)?.status, 'available');
  const lockRecovered = await fs.lstat(lockPath);
  assert.equal(`${lockRecovered.dev}:${lockRecovered.ino}`, `${lockBefore.dev}:${lockBefore.ino}`);
  // Unlinking the hardlink changes ctime, rotating the revision; a fresh read admits it and save succeeds.
  const recovered = await rwClient.read();
  assert.equal(recovered.readOnly, false);
  const savedAfterRecovery = await rwClient.save({ revision: recovered.revision, text: v3Text });
  assert.equal(savedAfterRecovery.outcome, 'confirmed');
});

test('refresh retains active write lock when built JSON disappears while namesake .mjs remains and releases lock on close', async t => {
  const fixture = await setup(t);
  const topicDir = path.dirname(fixture.detail);
  const sourceFile = path.join(topicDir, 'nested.mjs');
  await fs.writeFile(sourceFile, 'export const map = {};\n');

  const viewer = await fixture.start({ libraryRoot: fixture.folder, readOnly: false });
  await viewer.client.readCatalog();
  const rwClient = viewer.client.document(detailMap);
  const opened = await rwClient.read();
  assert.equal(opened.readOnly, false);

  const lockPath = lock(fixture.detail);
  const lockBefore = await fs.lstat(lockPath);
  assert.equal(lockBefore.isFile(), true);

  // Remove the built JSON while keeping its namesake .mjs -> refresh reports unbuilt, retains lock, and blocks saves.
  await fs.rm(fixture.detail);
  const unbuiltCatalog = await viewer.client.readCatalog({ refresh: true });
  const unbuiltRow = unbuiltCatalog.documents.find(doc => doc.id === detailMap);
  assert.equal(unbuiltRow?.status, 'unbuilt');
  const lockWhileUnbuilt = await fs.lstat(lockPath);
  assert.equal(`${lockWhileUnbuilt.dev}:${lockWhileUnbuilt.ino}`, `${lockBefore.dev}:${lockBefore.ino}`,
    'refresh must retain the held write lock when built JSON temporarily disappears with .mjs remaining');
  await assert.rejects(rwClient.save({ revision: opened.revision, text: fixture.initialText }), { code: 'DOCUMENT_MISSING' });
  await assert.rejects(rwClient.read(), { code: 'PROJECT_ADDRESS_NOT_FOUND' });

  // Restore the built JSON and refresh -> revalidates on the same lock, rejects stale saves, and permits fresh reads/saves.
  const tmpRestore = path.join(topicDir, '.restore-detail.tmp');
  await fs.writeFile(tmpRestore, fixture.initialText);
  await fs.rename(tmpRestore, fixture.detail);
  const restoredCatalog = await viewer.client.readCatalog({ refresh: true });
  assert.equal(restoredCatalog.documents.find(doc => doc.id === detailMap)?.status, 'available');
  const lockAfterRestore = await fs.lstat(lockPath);
  assert.equal(`${lockAfterRestore.dev}:${lockAfterRestore.ino}`, `${lockBefore.dev}:${lockBefore.ino}`,
    'restoring built JSON + refresh must keep the original held write lock');
  await assert.rejects(rwClient.save({ revision: opened.revision, text: fixture.initialText }), { code: 'DOCUMENT_CHANGED' });
  const reread = await rwClient.read();
  assert.equal(reread.readOnly, false);
  const saved = await rwClient.save({ revision: reread.revision, text: fixture.initialText });
  assert.equal(saved.outcome, 'confirmed');

  // Remove built JSON again, refresh (still holding lock), then close viewer -> lock must be cleanly released without leaking.
  await fs.rm(fixture.detail);
  assert.equal((await viewer.client.readCatalog({ refresh: true })).documents.find(doc => doc.id === detailMap)?.status, 'unbuilt');
  assert.equal((await fs.lstat(lockPath)).isFile(), true);
  await viewer.close();
  await assert.rejects(fs.lstat(lockPath), { code: 'ENOENT' });
});

test('close rejects instead of dropping a held write lock when the topic directory moved, and retrying close releases it cleanly', async t => {
  const fixture = await setup(t);
  const topicDir = path.dirname(fixture.detail);
  const movedDir = path.join(path.dirname(topicDir), 'nested-moved-away');
  const lockPath = lock(fixture.detail);
  const movedLockPath = path.join(movedDir, path.basename(lockPath));

  const project = await openProjectLibrary({ directory: fixture.folder });
  let closed = false;
  t.after(async () => { if (!closed) await project.close().catch(() => {}); });

  const opened = await project.open(detailMap);
  assert.equal(opened.readOnly, false);
  assert.equal((await fs.lstat(lockPath)).isFile(), true);

  // Remove built JSON and refresh so the active writer moves to heldWriters while retaining the lock.
  await fs.rm(fixture.detail);
  await project.catalog(true);
  assert.equal((await fs.lstat(lockPath)).isFile(), true);

  // Move the topic directory before close(): close() must reject (preserving parent-identity safety) and keep the held writer retryable.
  await fs.rename(topicDir, movedDir);
  await assert.rejects(project.close(), error => ['ENOENT', 'DOCUMENT_MISSING', 'DOCUMENT_CHANGED'].includes(error?.code));
  assert.equal((await fs.lstat(movedLockPath)).isFile(), true, 'lock inside moved directory must not be unlinked without verified parents');

  // Move the topic directory back and restore JSON, then retry close(): lock is released cleanly and next writable open succeeds.
  await fs.rename(movedDir, topicDir);
  await fs.writeFile(fixture.detail, fixture.initialText);
  await project.close();
  closed = true;
  await assert.rejects(fs.lstat(lockPath), { code: 'ENOENT' });

  const reopenedProject = await openProjectLibrary({ directory: fixture.folder });
  try {
    const reopened = await reopenedProject.open(detailMap);
    assert.equal(reopened.readOnly, false, 'next writable open must succeed without DOCUMENT_LOCKED after retried close');
  } finally {
    await reopenedProject.close();
  }
  await assert.rejects(fs.lstat(lockPath), { code: 'ENOENT' });
});

test('replacing a topic parent directory fails refresh with DOCUMENT_CHANGED and never adopts the replacement directory', async t => {
  const fixture = await setup(t);
  const topicDir = path.dirname(fixture.detail);
  const movedDir = path.join(path.dirname(topicDir), 'nested-original');

  // 1. Read-only viewer: replacing the topic parent directory marks the member unavailable across repeated refreshes.
  const roViewer = await fixture.start({ libraryRoot: fixture.folder, readOnly: true });
  assert.equal((await roViewer.client.readCatalog()).documents.find(doc => doc.id === detailMap)?.status, 'available');
  await fs.rename(topicDir, movedDir);
  await fs.mkdir(topicDir);
  await fs.writeFile(fixture.detail, fixture.initialText);

  const firstRefresh = await roViewer.client.readCatalog({ refresh: true });
  const firstRow = firstRefresh.documents.find(doc => doc.id === detailMap);
  assert.equal(firstRow?.status, 'unavailable');
  assert.equal(firstRow?.diagnostic?.code, 'DOCUMENT_CHANGED');
  await assert.rejects(roViewer.client.document(detailMap).read(), { code: 'DOCUMENT_CHANGED' });

  // A second refresh MUST still reject the replaced parent directory (never adopting its new dev:ino).
  const secondRefresh = await roViewer.client.readCatalog({ refresh: true });
  const secondRow = secondRefresh.documents.find(doc => doc.id === detailMap);
  assert.equal(secondRow?.status, 'unavailable');
  assert.equal(secondRow?.diagnostic?.code, 'DOCUMENT_CHANGED');
  await assert.rejects(roViewer.client.document(detailMap).read(), { code: 'DOCUMENT_CHANGED' });
  await roViewer.close();

  // Restore original directory before checking writable viewer.
  await fs.rm(topicDir, { recursive: true, force: true });
  await fs.rename(movedDir, topicDir);

  // 2. Writable viewer: replacing the topic parent directory fails refresh and keeps the writer/lock state intact without adopting the new dir.
  const rwViewer = await fixture.start({ libraryRoot: fixture.folder, readOnly: false });
  await rwViewer.client.readCatalog();
  const opened = await rwViewer.client.document(detailMap).read();
  assert.equal(opened.readOnly, false);
  await fs.rename(topicDir, movedDir);
  await fs.mkdir(topicDir);
  await fs.writeFile(fixture.detail, fixture.initialText);

  const rwRefresh = await rwViewer.client.readCatalog({ refresh: true });
  assert.equal(rwRefresh.documents.find(doc => doc.id === detailMap)?.status, 'unavailable');
  assert.equal(rwRefresh.documents.find(doc => doc.id === detailMap)?.diagnostic?.code, 'DOCUMENT_CHANGED');
  await assert.rejects(rwViewer.client.document(detailMap).save({ revision: opened.revision, text: fixture.initialText }), { code: 'DOCUMENT_CHANGED' });
  assert.equal((await fs.lstat(path.join(movedDir, `.${path.basename(fixture.detail)}.locus-map.lock`))).isFile(), true);
  // Restore original directory so viewer.close() can release the lock cleanly.
  await fs.rm(topicDir, { recursive: true, force: true });
  await fs.rename(movedDir, topicDir);
  await rwViewer.close();
});

test('standalone deep links preserve missing map addresses without leaking operator tokens and revalidate atomically replaced targets', async t => {
  const fixture = await setup(t);
  const viewer = await fixture.start({ libraryRoot: fixture.folder, sourceRoot: fixture.folder, sourceRootAuthorized: true, readOnly: true });
  const projectId = viewer.address.searchParams.get('project');
  const workspaceToken = new URLSearchParams(viewer.address.hash.slice(1)).get('workspace');
  assert.ok(workspaceToken);

  await viewer.client.readCatalog();

  // Atomically replace detailMap -> project-less deep link revalidates and redirects to its view without leaking tokens.
  const next = documentInput();
  next.model.nodes[0].body = 'Deep-linked atomic rebuild';
  const tmp = path.join(path.dirname(fixture.detail), '.replace-deep-link.tmp');
  await fs.writeFile(tmp, await saveChainBundle(next));
  await fs.rename(tmp, fixture.detail);
  const replacedRes = await fetch(`${viewer.address.origin}/?map=${encodeURIComponent(detailMap)}`, { redirect: 'manual' });
  assert.equal(replacedRes.status, 302);
  const replacedHeader = replacedRes.headers.get('location');
  assert.ok(!replacedHeader.includes(workspaceToken), 'redirect Location must never leak workspace token');
  const replacedLoc = new URL(replacedHeader, viewer.address.origin);
  assert.equal(replacedLoc.hash, '');
  assert.equal(replacedLoc.searchParams.get('project'), projectId);
  assert.equal(replacedLoc.searchParams.get('map'), detailMap);
  assert.equal(replacedLoc.searchParams.get('view'), 'overview');

  // Move detailMap out -> deep link keeps the requested map (and view/node) visible instead of silently dropping to entry.
  const movedAway = path.join(fixture.folder, 'moved-detail.locus-map.json');
  await fs.rename(fixture.detail, movedAway);
  const missingRes = await fetch(`${viewer.address.origin}/?map=${encodeURIComponent(detailMap)}&view=overview&node=gate`, { redirect: 'manual' });
  assert.equal(missingRes.status, 302);
  const missingHeader = missingRes.headers.get('location');
  assert.ok(!missingHeader.includes(workspaceToken), 'missing-map redirect must never leak workspace token');
  const missingLoc = new URL(missingHeader, viewer.address.origin);
  assert.equal(missingLoc.hash, '');
  assert.equal(missingLoc.searchParams.get('project'), projectId);
  assert.equal(missingLoc.searchParams.get('map'), detailMap);
  assert.equal(missingLoc.searchParams.get('view'), 'overview');
  assert.equal(missingLoc.searchParams.get('node'), 'gate');

  // Traversal paths must never be reflected in missing-map redirects.
  const traversalRes = await fetch(`${viewer.address.origin}/?map=${encodeURIComponent('../escape.locus-map.json')}`, { redirect: 'manual' });
  assert.equal(traversalRes.status, 302);
  const traversalLoc = new URL(traversalRes.headers.get('location'), viewer.address.origin);
  assert.equal(traversalLoc.searchParams.get('map'), null);
  assert.equal(traversalLoc.hash, '');
});

test('library catalog and projectReturnTarget resolve direct topic open to main entry card ahead of sibling [[links]] (#154)', async t => {
  const { compileDiagramSource } = await import('../../src/authoring/diagramSource.js');
  const buildNamedBundle = async ({ id, title, nodes }) => {
    const { model, chain } = compileDiagramSource({
      schemaVersion: 1,
      id,
      title,
      profile: 'editorial-v5',
      nodes,
      relations: [],
      layout: { mode: 'auto' },
    });
    const viewId = chain.rootViewId;
    return saveChainBundle({ model, chain, scenes: { [viewId]: sceneFor(projectView(model, chain, viewId)) } });
  };

  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'locus-issue-154-return-')));
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const repo = path.join(base, 'repo');
  const lib = path.join(repo, '.locus-map');
  const distDir = path.join(base, 'dist');
  await fs.mkdir(distDir, { recursive: true });
  await fs.writeFile(path.join(distDir, 'index.html'), '<!doctype html><title>Viewer</title>');

  for (const dir of ['main', 'connections', 'engine']) {
    await fs.mkdir(path.join(lib, dir), { recursive: true });
  }
  await fs.writeFile(path.join(lib, 'main', 'main.mjs'), 'export default () => ({});\n');
  await fs.writeFile(path.join(lib, 'main', 'main.locus-map.json'), await buildNamedBundle({
    id: 'main',
    title: 'System Atlas',
    nodes: [
      { id: 'card-connections', label: 'Connections', kind: 'component', sources: ['.locus-map/connections/connections.locus-map.json'] },
      { id: 'card-engine', label: 'Engine Overview', kind: 'component', sources: ['.locus-map/engine/engine.locus-map.json'] },
    ],
  }));
  await fs.writeFile(path.join(lib, 'connections', 'connections.locus-map.json'), await buildNamedBundle({
    id: 'connections',
    title: 'Connections',
    nodes: [{ id: 'eng-peer', label: 'Engine Peer Link', kind: 'component' }],
  }));
  await fs.writeFile(path.join(lib, 'engine', 'engine.locus-map.json'), await buildNamedBundle({
    id: 'engine',
    title: 'Engine',
    nodes: [{ id: 'core', label: 'Engine Core', kind: 'component' }],
  }));
  await fs.writeFile(path.join(lib, 'locus-map.toml'), serializeManifest({
    version: 1,
    entry: { map: 'main/main.locus-map.json', view: 'main' },
    links: [
      {
        from: { map: 'connections/connections.locus-map.json', view: 'connections', trigger: 'eng-peer' },
        to: { map: 'engine/engine.locus-map.json', view: 'engine' },
      },
    ],
  }));

  const viewer = await startMapViewer({ libraryRoot: repo, distDir, readOnly: true });
  t.after(() => viewer.close({ force: true }));
  const catalog = await createProjectClient({ url: viewer.url }).readCatalog();
  const contents = projectContents(catalog);
  const engineRoute = { map: 'engine/engine.locus-map.json', view: 'engine' };

  // Direct open without navigation history resolves Return to main's inferred card, not sibling `connections`.
  assert.deepEqual(projectReturnTarget(catalog, engineRoute, null, contents), {
    route: { map: 'main/main.locus-map.json', view: 'main', node: 'card-engine' },
    title: 'Engine Overview',
  });

  // Explicit navigation origin from `connections` still wins when navigating from that card.
  const peerOrigin = {
    route: { map: 'connections/connections.locus-map.json', view: 'connections', node: 'eng-peer' },
    title: 'Engine Peer Link',
  };
  assert.deepEqual(projectReturnTarget(catalog, engineRoute, peerOrigin, contents), peerOrigin);

  // Unscoped library without `main/` and without valid root `entry` (where `catalog.entry` falls back to alphabetical `firstEntry` `alpha`)
  // must preserve explicit `[[links]]` Return targets on `alpha` and card-specific `[[links]]` on `detail` (F-1 regression).
  const noMainRepo = path.join(base, 'no-main-repo');
  const noMainLib = path.join(noMainRepo, '.locus-map');
  for (const dir of ['alpha', 'detail', 'overview']) {
    await fs.mkdir(path.join(noMainLib, dir), { recursive: true });
  }
  await fs.writeFile(path.join(noMainLib, 'alpha', 'alpha.locus-map.json'), await buildNamedBundle({
    id: 'alpha',
    title: 'Alpha',
    nodes: [{ id: 'see-detail', label: 'See Detail from Alpha', kind: 'component' }],
  }));
  await fs.writeFile(path.join(noMainLib, 'detail', 'detail.locus-map.json'), await buildNamedBundle({
    id: 'detail',
    title: 'Detail',
    nodes: [{ id: 'target-card', label: 'Target Card', kind: 'component' }],
  }));
  await fs.writeFile(path.join(noMainLib, 'overview', 'overview.locus-map.json'), await buildNamedBundle({
    id: 'overview',
    title: 'Overview',
    nodes: [
      { id: 'go-alpha', label: 'Open Alpha', kind: 'component' },
      { id: 'go-detail-card', label: 'Open Detail Card', kind: 'component' },
    ],
  }));
  for (const extraManifest of [
    {},
    { entry: { map: 'missing/missing.locus-map.json', view: 'missing' } },
  ]) {
    await fs.writeFile(path.join(noMainLib, 'locus-map.toml'), serializeManifest({
      version: 1,
      ...extraManifest,
      order: ['overview', 'alpha', 'detail'],
      links: [
        {
          from: { map: 'overview/overview.locus-map.json', view: 'overview', trigger: 'go-alpha' },
          to: { map: 'alpha/alpha.locus-map.json', view: 'alpha' },
        },
        {
          from: { map: 'overview/overview.locus-map.json', view: 'overview', trigger: 'go-detail-card' },
          to: { map: 'detail/detail.locus-map.json', view: 'detail', node: 'target-card' },
        },
        {
          from: { map: 'alpha/alpha.locus-map.json', view: 'alpha', trigger: 'see-detail' },
          to: { map: 'detail/detail.locus-map.json', view: 'detail' },
        },
      ],
    }));
    const noMainProject = await openProjectLibrary({ directory: noMainRepo });
    t.after(() => noMainProject.close());
    const noMainCatalog = { ...await noMainProject.catalog(), library: noMainProject.library };
    assert.deepEqual(noMainCatalog.entry, { map: 'alpha/alpha.locus-map.json', view: 'alpha' });
    const noMainContents = projectContents(noMainCatalog);
    assert.deepEqual(
      projectReturnTarget(noMainCatalog, { map: 'alpha/alpha.locus-map.json', view: 'alpha' }, null, noMainContents),
      { route: { map: 'overview/overview.locus-map.json', view: 'overview', node: 'go-alpha' }, title: 'Open Alpha' },
    );
    assert.deepEqual(
      projectReturnTarget(
        noMainCatalog,
        { map: 'detail/detail.locus-map.json', view: 'detail', node: 'target-card' },
        null,
        noMainContents,
      ),
      { route: { map: 'overview/overview.locus-map.json', view: 'overview', node: 'go-detail-card' }, title: 'Open Detail Card' },
    );
  }
});

test('refresh retains last valid manifest settings on transient TOML corruption while validating current files and recovering cleanly', async t => {
  const { compileDiagramSource } = await import('../../src/authoring/diagramSource.js');
  const base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'locus-map-manifest-refresh-')));
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const repo = path.join(base, 'atlas');
  const lib = path.join(repo, '.locus-map');
  for (const dir of ['main', 'payments', 'payments/gateway', 'payments/gateway/audit', 'orders', 'orders/gateway']) {
    await fs.mkdir(path.join(lib, dir), { recursive: true });
  }

  const distDir = path.join(base, 'dist');
  await fs.mkdir(distDir, { recursive: true });
  await fs.writeFile(path.join(distDir, 'index.html'), '<!doctype html><title>test</title>');

  const buildNamedBundle = async ({ id, title, viewId = id, nodes }) => {
    const compiled = compileDiagramSource({
      schemaVersion: 1,
      id: viewId,
      title,
      profile: 'editorial-v5',
      nodes: nodes.map(node => ({ kind: 'component', ...node })),
      relations: [],
      layout: { mode: 'auto' },
    });
    const model = { ...compiled.model, id };
    const chain = compiled.chain;
    return saveChainBundle({ model, chain, scenes: { [viewId]: sceneFor(projectView(model, chain, viewId)) } });
  };

  const mainJson = await buildNamedBundle({
    id: 'main',
    title: 'Atlas',
    nodes: [
      { id: 'payments', label: 'Payments', sources: ['.locus-map/payments/payments.locus-map.json'] },
      { id: 'orders', label: 'Orders', sources: ['.locus-map/orders/orders.locus-map.json'] },
    ],
  });
  const payJson = await buildNamedBundle({
    id: 'payments',
    title: 'Payments',
    nodes: [{ id: 'pay-gw', label: 'Payments Gateway' }],
  });
  const payGwJson = await buildNamedBundle({
    id: 'payments-gateway',
    title: 'Payments Gateway',
    viewId: 'overview',
    nodes: [{ id: 'payment-ledger', label: 'Payment Ledger' }],
  });
  const auditJson = await buildNamedBundle({
    id: 'audit',
    title: 'Ledger Audit',
    nodes: [{ id: 'reconciler', label: 'Balance Reconciler' }],
  });
  const ordJson = await buildNamedBundle({
    id: 'orders',
    title: 'Orders',
    nodes: [{ id: 'ord-gw', label: 'Orders Gateway' }],
  });
  const ordGwJson = await buildNamedBundle({
    id: 'orders-gateway',
    title: 'Orders Gateway',
    viewId: 'orders-gateway',
    nodes: [{ id: 'intake', label: 'Order Intake' }],
  });
  // Foreign models deliberately reuse the old view & node IDs to prove modelId mismatch blocks retained links/parents.
  const impostorPayGwJson = await buildNamedBundle({
    id: 'impostor-pay-gw',
    title: 'Unrelated Service',
    viewId: 'overview',
    nodes: [{ id: 'payment-ledger', label: 'Unrelated Card' }],
  });
  const impostorOrdGwJson = await buildNamedBundle({
    id: 'impostor-ord-gw',
    title: 'Unrelated Orders',
    viewId: 'orders-gateway',
    nodes: [{ id: 'intake', label: 'Unrelated Intake' }],
  });

  const files = {
    'main/main.locus-map.json': mainJson,
    'payments/payments.locus-map.json': payJson,
    'payments/gateway/gateway.locus-map.json': payGwJson,
    'payments/gateway/audit/audit.locus-map.json': auditJson,
    'orders/orders.locus-map.json': ordJson,
    'orders/gateway/gateway.locus-map.json': ordGwJson,
  };
  for (const [rel, content] of Object.entries(files)) {
    await fs.writeFile(path.join(lib, rel), content);
  }
  await fs.writeFile(path.join(lib, 'main/main.mjs'), 'export default () => ({});\n');

  const manifestFor = (auditParent, { ordersPin = 'orders-gateway' } = {}) => [
    'version = 1',
    'title = "Atlas"',
    'entry = { map = "main/main.locus-map.json", view = "main" }',
    '',
    '[models]',
    `"orders/gateway/gateway.locus-map.json" = "${ordersPin}"`,
    '',
    '[topics."payments"]',
    'title = "Payments"',
    '',
    '[topics."payments/gateway"]',
    'title = "Payments Gateway"',
    'parent = "payments"',
    '',
    '[topics."payments/gateway/audit"]',
    'title = "Ledger Audit"',
    `parent = "${auditParent}"`,
    '',
    '[topics."orders"]',
    'title = "Orders"',
    '',
    '[topics."orders/gateway"]',
    'title = "Orders Gateway"',
    'parent = "orders"',
    '',
    '[[links]]',
    'from = { map = "payments/payments.locus-map.json", view = "payments", trigger = "pay-gw" }',
    'to = { map = "payments/gateway/gateway.locus-map.json", view = "overview" }',
    '',
    '[[links]]',
    'from = { map = "payments/gateway/gateway.locus-map.json", view = "overview", trigger = "payment-ledger" }',
    'to = { map = "payments/gateway/audit/audit.locus-map.json", view = "audit" }',
    '',
    '[[links]]',
    'from = { map = "orders/orders.locus-map.json", view = "orders", trigger = "ord-gw" }',
    'to = { map = "orders/gateway/gateway.locus-map.json", view = "orders-gateway" }',
    '',
  ].join('\n');

  const tomlPath = path.join(lib, 'locus-map.toml');
  const atomicReplace = async (targetPath, content) => {
    const tmp = `${targetPath}.tmp-${process.pid}-${Math.random().toString(16).slice(2)}`;
    await fs.writeFile(tmp, content);
    await fs.rename(tmp, targetPath);
  };

  await fs.writeFile(tomlPath, manifestFor('payments/gateway'));
  const viewer = await startMapViewer({ libraryRoot: repo, distDir, readOnly: true });
  t.after(() => viewer.close({ force: true }));
  const client = createProjectClient({ url: viewer.url });

  const auditRoute = { map: 'payments/gateway/audit/audit.locus-map.json', view: 'audit', node: 'reconciler' };
  const payRoute = { map: 'payments/payments.locus-map.json', view: 'payments' };
  const clickOrigin = {
    route: { map: 'payments/gateway/gateway.locus-map.json', view: 'overview', node: 'payment-ledger' },
    title: 'Payment Ledger',
  };

  // 1. Valid initial state.
  const cat1 = await client.readCatalog();
  const con1 = projectContents(cat1);
  assert.deepEqual(con1.diagnostics, []);
  assert.deepEqual(projectReturnTarget(cat1, auditRoute, null, con1), {
    route: { map: 'payments/gateway/gateway.locus-map.json', view: 'overview' },
    title: 'Payments Gateway',
  });
  assert.deepEqual(projectReturnTarget(cat1, payRoute, null, con1), {
    route: { map: 'main/main.locus-map.json', view: 'main', node: 'payments' },
    title: 'Payments',
  });

  // 1b. A non-refresh read from another tab during file removal/replacement must not erase
  //     retained model identities, resurrect removed files, or block restoring the same model.
  const payMapId = 'payments/gateway/gateway.locus-map.json';
  const ordMapId = 'orders/gateway/gateway.locus-map.json';
  for (const ordinaryRead of [false, true]) {
    const other = path.join(base, ordinaryRead ? 'with-reader' : 'no-reader');
    await fs.cp(repo, other, { recursive: true });
    const otherLib = path.join(other, '.locus-map');
    const service = await startMapViewer({ libraryRoot: other, distDir, readOnly: true });
    try {
      const reader = createProjectClient({ url: service.url });
      const secondTab = createProjectClient({ url: service.url });
      const before = await reader.readCatalog();
      assert.equal(before.documents.find(row => row.id === payMapId)?.modelId, 'payments-gateway');
      await fs.writeFile(path.join(otherLib, 'locus-map.toml'), 'version = [\n');
      await fs.rm(path.join(otherLib, payMapId));
      await fs.rm(path.join(otherLib, ordMapId));
      if (ordinaryRead) {
        const partial = await secondTab.readCatalog();
        assert.equal(partial.documents.find(row => row.id === payMapId)?.status, 'unavailable');
      }
      const removed = await reader.readCatalog({ refresh: true });
      assert.ok(removed.diagnostics.some(d => d.message.includes('Keeping the last valid')));
      assert.equal(removed.documents.some(row => row.id === payMapId || row.id === ordMapId), false);
      await atomicReplace(path.join(otherLib, payMapId), impostorPayGwJson);
      await atomicReplace(path.join(otherLib, ordMapId), impostorOrdGwJson);
      const suspect = await reader.readCatalog({ refresh: true });
      assert.equal(suspect.documents.find(d => d.id === ordMapId)?.pinUnavailable, true);
      assert.equal(
        suspect.documents.find(d => d.id === payMapId)?.pinUnavailable,
        true,
        `unrelated model received a retained route after ordinaryRead=${ordinaryRead}`,
      );
      assert.ok(suspect.diagnostics.some(d => d.code === 'MODEL_ID_MISMATCH' && d.folder === 'payments/gateway'));
      assert.equal(suspect.links.some(link => [payMapId, ordMapId].includes(link.to.map)), false);
      assert.notEqual(projectReturnTarget(suspect, auditRoute, null, projectContents(suspect))?.route?.map, payMapId);

      // Restoring the original models while locus-map.toml stays broken recovers cleanly.
      if (ordinaryRead) {
        await fs.rm(path.join(otherLib, payMapId));
        await fs.rm(path.join(otherLib, ordMapId));
        await reader.readCatalog({ refresh: true });
        await atomicReplace(path.join(otherLib, payMapId), payGwJson);
        await atomicReplace(path.join(otherLib, ordMapId), ordGwJson);
        const restored = await reader.readCatalog({ refresh: true });
        assert.equal(restored.documents.find(d => d.id === payMapId)?.status, 'available');
        assert.equal(restored.documents.find(d => d.id === payMapId)?.pinUnavailable, undefined);
        assert.equal(restored.diagnostics.some(d => d.code === 'MODEL_ID_MISMATCH'), false);
        assert.deepEqual(projectReturnTarget(restored, auditRoute, null, projectContents(restored)), {
          route: { map: payMapId, view: 'overview' },
          title: 'Payments Gateway',
        });
      }
    } finally {
      await service.close({ force: true });
    }
  }

  // 1c. A transient read failure during a valid refresh must keep the admitted model identity
  //     for that path so recovering the same model works while a later broken-manifest foreign
  //     replacement is still rejected.
  {
    const transientDir = path.join(base, 'transient-read-failure');
    await fs.cp(repo, transientDir, { recursive: true });
    const transientLib = path.join(transientDir, '.locus-map');
    const service = await startMapViewer({ libraryRoot: transientDir, distDir, readOnly: true });
    try {
      const reader = createProjectClient({ url: service.url });
      await reader.readCatalog();
      await atomicReplace(path.join(transientLib, payMapId), '{"truncated"');
      const failedRead = await reader.readCatalog({ refresh: true });
      assert.equal(failedRead.documents.find(d => d.id === payMapId)?.status, 'unavailable');
      await fs.writeFile(path.join(transientLib, 'locus-map.toml'), 'version = [\n');
      const stillUnavailable = await reader.readCatalog({ refresh: true });
      assert.ok(stillUnavailable.diagnostics.some(d => d.message.includes('Keeping the last valid')));
      assert.equal(stillUnavailable.documents.find(d => d.id === payMapId)?.status, 'unavailable');
      assert.equal(stillUnavailable.diagnostics.some(d => d.code === 'MODEL_ID_MISMATCH'), false);
      await atomicReplace(path.join(transientLib, payMapId), payGwJson);
      const sameModelRecovered = await reader.readCatalog({ refresh: true });
      assert.equal(sameModelRecovered.documents.find(d => d.id === payMapId)?.status, 'available');
      assert.equal(sameModelRecovered.documents.find(d => d.id === payMapId)?.pinUnavailable, undefined);
      assert.deepEqual(projectReturnTarget(sameModelRecovered, auditRoute, null, projectContents(sameModelRecovered)), {
        route: { map: payMapId, view: 'overview' },
        title: 'Payments Gateway',
      });
      await fs.rm(path.join(transientLib, payMapId));
      const absent = await reader.readCatalog({ refresh: true });
      assert.equal(absent.documents.some(d => d.id === payMapId), false);
      await atomicReplace(path.join(transientLib, payMapId), impostorPayGwJson);
      const foreign = await reader.readCatalog({ refresh: true });
      assert.equal(foreign.documents.find(d => d.id === payMapId)?.pinUnavailable, true);
      assert.ok(foreign.diagnostics.some(d => d.code === 'MODEL_ID_MISMATCH' && d.folder === 'payments/gateway'));
      assert.notEqual(projectReturnTarget(foreign, auditRoute, null, projectContents(foreign))?.route?.map, payMapId);
      await fs.rm(path.join(transientLib, payMapId));
      await reader.readCatalog({ refresh: true });
      await atomicReplace(path.join(transientLib, payMapId), payGwJson);
      const recovered = await reader.readCatalog({ refresh: true });
      assert.equal(recovered.documents.find(d => d.id === payMapId)?.status, 'available');
      assert.equal(recovered.documents.find(d => d.id === payMapId)?.pinUnavailable, undefined);
      assert.deepEqual(projectReturnTarget(recovered, auditRoute, null, projectContents(recovered)), {
        route: { map: payMapId, view: 'overview' },
        title: 'Payments Gateway',
      });
    } finally {
      await service.close({ force: true });
    }
  }

  // 2. Truncated TOML during refresh retains THIS library's last valid settings with an explicit warning.
  await fs.writeFile(tomlPath, manifestFor('payments/gateway').replace('parent = "payments/gateway"', 'parent = "orders/gate'));
  const cat2 = await client.readCatalog({ refresh: true });
  const con2 = projectContents(cat2);
  const retainedDiag = con2.diagnostics.find(item => item.code === 'FOLDER_CATALOG_UNAVAILABLE');
  assert.ok(retainedDiag, 'must surface FOLDER_CATALOG_UNAVAILABLE');
  assert.equal(retainedDiag.root, true);
  assert.match(retainedDiag.message, /Keeping the last valid locus-map\.toml settings/u);
  assert.deepEqual(projectReturnTarget(cat2, auditRoute, null, con2), {
    route: { map: 'payments/gateway/gateway.locus-map.json', view: 'overview' },
    title: 'Payments Gateway',
  });
  assert.deepEqual(projectReturnTarget(cat2, payRoute, null, con2), {
    route: { map: 'main/main.locus-map.json', view: 'main', node: 'payments' },
    title: 'Payments',
  });
  assert.deepEqual(projectReturnTarget(cat2, auditRoute, clickOrigin, con2), clickOrigin);

  // Repeated error keeps last valid settings without duplicating the warning notice.
  await fs.writeFile(tomlPath, 'version = [\n');
  const cat2Repeat = await client.readCatalog({ refresh: true });
  const repeatDiag = cat2Repeat.diagnostics.find(item => item.code === 'FOLDER_CATALOG_UNAVAILABLE');
  assert.ok(repeatDiag);
  assert.equal((repeatDiag.message.match(/Keeping the last valid locus-map\.toml settings/gu) ?? []).length, 1);
  assert.deepEqual(projectReturnTarget(cat2Repeat, auditRoute, null, projectContents(cat2Repeat)), {
    route: { map: 'payments/gateway/gateway.locus-map.json', view: 'overview' },
    title: 'Payments Gateway',
  });

  // Cold start (first open) on the same broken manifest stays distinct: no retention notice, empty sections.
  const coldBroken = await openProjectLibrary({ directory: repo });
  t.after(() => coldBroken.close());
  const coldBrokenCat = { ...await coldBroken.catalog(), library: coldBroken.library };
  const coldBrokenDiag = coldBrokenCat.diagnostics.find(item => item.code === 'FOLDER_CATALOG_UNAVAILABLE');
  assert.ok(coldBrokenDiag);
  assert.doesNotMatch(coldBrokenDiag.message, /Keeping the last valid/u);
  assert.deepEqual(coldBrokenCat.sections, []);

  // 3. While TOML stays broken, deleting a target map does NOT resurrect it and fails retained parent/link checks.
  const payGwPath = path.join(lib, 'payments/gateway/gateway.locus-map.json');
  const ordGwPath = path.join(lib, 'orders/gateway/gateway.locus-map.json');
  await fs.rm(payGwPath);
  const catDeletedTarget = await client.readCatalog({ refresh: true });
  const conDeletedTarget = projectContents(catDeletedTarget);
  assert.equal(catDeletedTarget.documents.some(doc => doc.id === 'payments/gateway/gateway.locus-map.json'), false);
  const brokenPayGwLink = catDeletedTarget.links.find(
    link => link.from.map === 'payments/payments.locus-map.json' && link.from.trigger === 'pay-gw',
  );
  assert.equal(brokenPayGwLink?.status, 'unavailable');
  assert.ok(conDeletedTarget.diagnostics.some(item => item.code === 'INVALID_TOPIC_PARENT' && item.folder === 'payments/gateway/audit'));

  // 4. Recreating the deleted unpinned path AND a pinned path with DIFFERENT model IDs while TOML is broken
  //    must NOT inherit retained links or parent bindings.
  await fs.writeFile(payGwPath, impostorPayGwJson);
  await fs.rm(ordGwPath);
  await client.readCatalog({ refresh: true });
  await fs.writeFile(ordGwPath, impostorOrdGwJson);
  const catSubstituted = await client.readCatalog({ refresh: true });
  const conSubstituted = projectContents(catSubstituted);
  assert.equal(catSubstituted.documents.find(doc => doc.id === 'payments/gateway/gateway.locus-map.json')?.pinUnavailable, true);
  assert.equal(catSubstituted.documents.find(doc => doc.id === 'orders/gateway/gateway.locus-map.json')?.pinUnavailable, true);
  assert.ok(catSubstituted.diagnostics.some(item => item.code === 'MODEL_ID_MISMATCH' && item.folder === 'payments/gateway'));
  assert.equal(
    catSubstituted.links.some(link => !link.inferred && link.to.map === 'payments/gateway/gateway.locus-map.json'),
    false,
  );
  assert.equal(
    catSubstituted.links.some(link => !link.inferred && link.to.map === 'orders/gateway/gateway.locus-map.json'),
    false,
  );
  assert.ok(conSubstituted.diagnostics.some(item => item.code === 'INVALID_TOPIC_PARENT' && item.folder === 'payments/gateway/audit'));

  // Restore original maps before testing clean atomic recovery.
  await fs.rm(payGwPath);
  await fs.rm(ordGwPath);
  await client.readCatalog({ refresh: true });
  await fs.writeFile(payGwPath, payGwJson);
  await fs.writeFile(ordGwPath, ordGwJson);

  // 5. Atomic replacement with a valid manifest switching parent -> orders/gateway recovers cleanly without restart.
  await atomicReplace(tomlPath, manifestFor('orders/gateway'));
  const cat3 = await client.readCatalog({ refresh: true });
  const con3 = projectContents(cat3);
  assert.deepEqual(con3.diagnostics, []);
  assert.deepEqual(projectReturnTarget(cat3, auditRoute, null, con3), {
    route: { map: 'orders/gateway/gateway.locus-map.json', view: 'orders-gateway' },
    title: 'Orders Gateway',
  });
  assert.deepEqual(projectReturnTarget(cat3, payRoute, null, con3), {
    route: { map: 'main/main.locus-map.json', view: 'main', node: 'payments' },
    title: 'Payments',
  });
  assert.deepEqual(projectReturnTarget(cat3, auditRoute, clickOrigin, con3), clickOrigin);

  const cleanRecovered = await startMapViewer({ libraryRoot: repo, distDir, readOnly: true });
  t.after(() => cleanRecovered.close({ force: true }));
  const cleanRecoveredCat = await createProjectClient({ url: cleanRecovered.url }).readCatalog();
  assert.deepEqual(cat3.sections, cleanRecoveredCat.sections);
  assert.deepEqual(cat3.entry, cleanRecoveredCat.entry);
  assert.deepEqual(cat3.links, cleanRecoveredCat.links);
  assert.deepEqual(cat3.diagnostics, cleanRecoveredCat.diagnostics);

  // Separate library isolation: a different library with a broken manifest must never inherit this library's retained settings.
  const otherRepo = path.join(base, 'other-atlas');
  const otherLib = path.join(otherRepo, '.locus-map');
  await fs.mkdir(path.join(otherLib, 'solo'), { recursive: true });
  await fs.writeFile(path.join(otherLib, 'solo/solo.locus-map.json'), auditJson);
  await fs.writeFile(path.join(otherLib, 'locus-map.toml'), 'title = "unterminated\n');
  const otherProject = await openProjectLibrary({ directory: otherRepo });
  t.after(() => otherProject.close());
  const otherCat = { ...await otherProject.catalog(), library: otherProject.library };
  assert.deepEqual(otherCat.sections, []);
  const otherDiag = otherCat.diagnostics.find(item => item.code === 'FOLDER_CATALOG_UNAVAILABLE');
  assert.ok(otherDiag);
  assert.doesNotMatch(otherDiag.message, /Keeping the last valid/u);

  // 6. Control: syntactically valid manifest with missing parent emits folder-scoped INVALID_TOPIC_PARENT (no FOLDER_CATALOG_UNAVAILABLE).
  await atomicReplace(tomlPath, manifestFor('missing-branch'));
  const catMissingParent = await client.readCatalog({ refresh: true });
  const conMissingParent = projectContents(catMissingParent);
  assert.equal(catMissingParent.diagnostics.some(item => item.code === 'FOLDER_CATALOG_UNAVAILABLE'), false);
  assert.ok(conMissingParent.diagnostics.some(item => item.code === 'INVALID_TOPIC_PARENT' && item.folder === 'payments/gateway/audit'));
  assert.deepEqual(projectReturnTarget(catMissingParent, payRoute, null, conMissingParent), {
    route: { map: 'main/main.locus-map.json', view: 'main', node: 'payments' },
    title: 'Payments',
  });

  // 7. Control: deleting locus-map.toml consciously clears retained settings, and a later broken file does NOT resurrect old ones.
  await fs.rm(tomlPath);
  const catDeletedManifest = await client.readCatalog({ refresh: true });
  assert.deepEqual(catDeletedManifest.sections, []);
  assert.equal(catDeletedManifest.diagnostics.some(item => item.code === 'FOLDER_CATALOG_UNAVAILABLE'), false);
  await fs.writeFile(tomlPath, 'parent = "unterminated\n');
  const catBrokenAfterDelete = await client.readCatalog({ refresh: true });
  const afterDeleteDiag = catBrokenAfterDelete.diagnostics.find(item => item.code === 'FOLDER_CATALOG_UNAVAILABLE');
  assert.ok(afterDeleteDiag);
  assert.doesNotMatch(afterDeleteDiag.message, /Keeping the last valid/u);
  assert.deepEqual(catBrokenAfterDelete.sections, []);

  // 8. Additional edge cases: version-only manifest clearing, symlinked manifest replacement,
  //    in-place foreign model overwrite, same-model rebuild & brand-new map while TOML is broken,
  //    mainFreshness alignment, startup window (F1), and post-create() window (F1).
  await atomicReplace(tomlPath, manifestFor('payments/gateway'));
  await client.readCatalog({ refresh: true });

  // 8a. Symlinked locus-map.toml replacement during refresh retains last valid settings and rejects symlink.
  const externalToml = path.join(base, 'external.toml');
  await fs.writeFile(externalToml, manifestFor('orders/gateway'));
  await fs.rm(tomlPath);
  await fs.symlink(externalToml, tomlPath);
  const catSymlinked = await client.readCatalog({ refresh: true });
  const symlinkDiag = catSymlinked.diagnostics.find(item => item.code === 'FOLDER_CATALOG_UNAVAILABLE');
  assert.ok(symlinkDiag);
  assert.match(symlinkDiag.message, /Keeping the last valid locus-map\.toml settings/u);
  assert.deepEqual(projectReturnTarget(catSymlinked, auditRoute, null, projectContents(catSymlinked)), {
    route: { map: 'payments/gateway/gateway.locus-map.json', view: 'overview' },
    title: 'Payments Gateway',
  });

  // 8b. Same-modelId atomic rebuild + brand-new map discovery work while TOML is broken;
  //     in-place overwrite with foreign modelId is rejected (MODEL_ID_MISMATCH).
  const updatedPayGwJson = await buildNamedBundle({
    id: 'payments-gateway',
    title: 'Payments Gateway v2',
    viewId: 'overview',
    nodes: [{ id: 'payment-ledger', label: 'Payment Ledger' }],
  });
  await atomicReplace(payGwPath, updatedPayGwJson);
  await fs.mkdir(path.join(lib, 'billing'), { recursive: true });
  const billingJson = await buildNamedBundle({
    id: 'billing',
    title: 'Billing',
    nodes: [{ id: 'invoice', label: 'Invoice' }],
  });
  await fs.writeFile(path.join(lib, 'billing/billing.locus-map.json'), billingJson);
  const catSameModelAndNew = await client.readCatalog({ refresh: true });
  assert.equal(catSameModelAndNew.documents.find(doc => doc.id === 'payments/gateway/gateway.locus-map.json')?.title, 'Payments Gateway v2');
  assert.equal(catSameModelAndNew.documents.find(doc => doc.id === 'billing/billing.locus-map.json')?.status, 'available');

  await atomicReplace(payGwPath, impostorPayGwJson);
  const catInPlaceForeign = await client.readCatalog({ refresh: true });
  const inPlaceDoc = catInPlaceForeign.documents.find(doc => doc.id === 'payments/gateway/gateway.locus-map.json');
  assert.equal(inPlaceDoc?.status, 'unavailable');
  assert.equal(inPlaceDoc?.diagnostic?.code, 'MODEL_ID_MISMATCH');

  // Restore clean files & manifest and verify mainFreshness alignment on broken TOML (NB1).
  await fs.rm(tomlPath);
  await fs.writeFile(tomlPath, manifestFor('payments/gateway'));
  await fs.rm(payGwPath);
  await client.readCatalog({ refresh: true });
  await fs.writeFile(payGwPath, payGwJson);
  const freshProj = await openProjectLibrary({ directory: repo });
  t.after(() => freshProj.close());
  await freshProj.catalog();
  await fs.writeFile(tomlPath, 'parent = "broken\n');
  const brokenMainCat = await freshProj.catalog(true);
  assert.deepEqual(brokenMainCat.mainFreshness, { status: 'unknown' });
  assert.deepEqual(await freshProj.inspectMainFreshness(), { status: 'unknown' });

  // 8c. Valid `version = 1`-only manifest clears prior retained sections (no resurrection on later corruption).
  await atomicReplace(tomlPath, 'version = 1\n');
  const catVersionOnly = await freshProj.catalog(true);
  assert.deepEqual(catVersionOnly.sections, []);
  await fs.writeFile(tomlPath, 'version = [\n');
  const catBrokenAfterVersionOnly = await freshProj.catalog(true);
  assert.deepEqual(catBrokenAfterVersionOnly.sections, []);
  assert.doesNotMatch(
    catBrokenAfterVersionOnly.diagnostics.find(item => item.code === 'FOLDER_CATALOG_UNAVAILABLE')?.message ?? '',
    /Keeping the last valid/u,
  );

  // 8d. Startup window (F1): if locus-map.toml breaks and an unpinned map is replaced with a foreign model
  //     BEFORE the first catalog() call, unverified startup sections/paths must never grant retained routes
  //     on either direct catalog(true) or the real viewer catalog(false) -> catalog(true) sequence.
  await atomicReplace(tomlPath, manifestFor('payments/gateway'));
  const startupProj = await openProjectLibrary({ directory: repo });
  t.after(() => startupProj.close());
  await fs.writeFile(tomlPath, 'parent = "unterminated\n');
  await atomicReplace(payGwPath, impostorPayGwJson);
  const startupCat = await startupProj.catalog(true);
  assert.deepEqual(startupCat.sections, []);
  assert.doesNotMatch(
    startupCat.diagnostics.find(item => item.code === 'FOLDER_CATALOG_UNAVAILABLE')?.message ?? '',
    /Keeping the last valid/u,
  );
  assert.equal(startupCat.links.some(link => !link.inferred && link.to.map === payMapId), false);

  for (const sameInode of [false, true]) {
    await atomicReplace(payGwPath, payGwJson);
    await atomicReplace(tomlPath, manifestFor('payments/gateway'));
    const startupViewer = await startMapViewer({ libraryRoot: repo, distDir, readOnly: true });
    try {
      const startupClient = createProjectClient({ url: startupViewer.url });
      await fs.writeFile(tomlPath, 'parent = "unterminated\n');
      if (sameInode) await fs.writeFile(payGwPath, impostorPayGwJson);
      else await atomicReplace(payGwPath, impostorPayGwJson);
      await startupClient.readCatalog();
      const startupRefreshed = await startupClient.readCatalog({ refresh: true });
      assert.deepEqual(startupRefreshed.sections, [], `startup sameInode=${sameInode} must stay cold-broken`);
      assert.doesNotMatch(
        startupRefreshed.diagnostics.find(item => item.code === 'FOLDER_CATALOG_UNAVAILABLE')?.message ?? '',
        /Keeping the last valid/u,
      );
      assert.equal(startupRefreshed.links.some(link => !link.inferred && link.to.map === payMapId), false);
      assert.notEqual(
        projectReturnTarget(startupRefreshed, auditRoute, null, projectContents(startupRefreshed))?.route?.map,
        payMapId,
      );
    } finally {
      await startupViewer.close({ force: true });
    }
  }

  // 8e. Post-create() window (F1): project.create() calling admit() on a newly added manifest v2 + brand-new map
  //     must NOT promote unverified v2 sections before catalog(true), even if another tab calls catalog(false)
  //     with either an atomic replacement or a same-inode overwrite.
  await atomicReplace(payGwPath, payGwJson);
  await atomicReplace(tomlPath, manifestFor('payments/gateway'));
  const createProj = await openProjectLibrary({ directory: repo });
  try {
    await createProj.catalog();
    const settlementDir = path.join(lib, 'settlement');
    const settlementPath = path.join(settlementDir, 'settlement.locus-map.json');
    await fs.mkdir(settlementDir, { recursive: true });
    await fs.writeFile(settlementPath, await buildNamedBundle({
      id: 'settlement-v2',
      title: 'Settlement',
      viewId: 'settlement',
      nodes: [{ id: 'batch', label: 'Settlement Batch' }],
    }));
    const settlementLinkManifest = `${manifestFor('payments/gateway')}\n[[links]]\nfrom = { map = "payments/payments.locus-map.json", view = "payments", trigger = "pay-gw" }\nto = { map = "settlement/settlement.locus-map.json", view = "settlement" }\n`.replace(
      '[[links]]\nfrom = { map = "payments/payments.locus-map.json", view = "payments", trigger = "pay-gw" }\nto = { map = "payments/gateway/gateway.locus-map.json", view = "overview" }\n',
      '',
    );
    const settlementImpostorJson = await buildNamedBundle({
      id: 'impostor-settlement',
      title: 'Impostor Settlement',
      viewId: 'settlement',
      nodes: [{ id: 'batch', label: 'Impostor Batch' }],
    });
    await atomicReplace(tomlPath, settlementLinkManifest);
    const minimalSketch = JSON.stringify({ type: 'excalidraw', version: 2, source: 'test', elements: [], appState: {}, files: {} });
    await createProj.create('notes/draft-sketch', minimalSketch);
    // Break TOML and replace newly added settlement map (same-inode overwrite AND non-refresh catalog(false)):
    // retained manifest must remain at verified v1 (not unverified v2).
    await fs.writeFile(tomlPath, 'parent = "unterminated\n');
    await fs.writeFile(settlementPath, settlementImpostorJson);
    await createProj.catalog();
    const postCreateCat = await createProj.catalog(true);
    assert.equal(postCreateCat.links.some(link => !link.inferred && link.to.map === 'settlement/settlement.locus-map.json'), false);
    assert.equal(postCreateCat.links.some(link => !link.inferred && link.to.map === payMapId), true);
  } finally {
    await createProj.close();
  }

  // 8f. Unverified manifest-referenced paths on a valid refresh (never-read truncated JSON, unbuilt .mjs,
  //     or absent/deleted file) must NOT inherit retained links or parent Return targets if a foreign model
  //     appears at that path after locus-map.toml breaks, and must recover once locus-map.toml is fixed.
  for (const mode of ['truncated', 'unbuilt', 'deleted']) {
    const unverifiedDir = path.join(base, `unverified-${mode}`);
    await fs.cp(repo, unverifiedDir, { recursive: true });
    const unverifiedLib = path.join(unverifiedDir, '.locus-map');
    const targetPath = path.join(unverifiedLib, payMapId);
    const targetSourcePath = path.join(unverifiedLib, 'payments/gateway/gateway.mjs');
    await atomicReplace(path.join(unverifiedLib, 'locus-map.toml'), manifestFor('payments/gateway'));
    await atomicReplace(targetPath, payGwJson);
    if (mode === 'truncated') {
      await fs.writeFile(targetPath, '{"truncated"');
    } else if (mode === 'unbuilt') {
      await fs.rm(targetPath);
      await fs.writeFile(targetSourcePath, 'export default {};\n');
    }
    const proj = await openProjectLibrary({ directory: unverifiedDir });
    try {
      await proj.catalog();
      if (mode === 'deleted') {
        await fs.rm(targetPath);
        const deletedOnValid = await proj.catalog(true);
        assert.equal(deletedOnValid.documents.some(doc => doc.id === payMapId), false);
      }
      await fs.writeFile(path.join(unverifiedLib, 'locus-map.toml'), 'version = [\n');
      if (mode === 'unbuilt') await fs.rm(targetSourcePath);
      if (mode === 'truncated') {
        // Also exercise same-inode overwrite + second-tab non-refresh catalog(false) (F1a).
        await fs.writeFile(targetPath, impostorPayGwJson);
        await proj.catalog();
      } else {
        await atomicReplace(targetPath, impostorPayGwJson);
      }
      const retainedCat = { ...await proj.catalog(true), library: proj.library };
      assert.equal(
        retainedCat.documents.find(doc => doc.id === payMapId)?.pinUnavailable,
        true,
        `unverified ${mode} path must not inherit retained manifest settings`,
      );
      assert.ok(retainedCat.diagnostics.some(d => d.code === 'MODEL_ID_MISMATCH' && d.folder === 'payments/gateway'));
      assert.equal(retainedCat.links.some(link => !link.inferred && link.to.map === payMapId), false);
      assert.notEqual(
        projectReturnTarget(retainedCat, auditRoute, null, projectContents(retainedCat))?.route?.map,
        payMapId,
      );
      // Fixing locus-map.toml and refreshing admits the current file cleanly.
      await atomicReplace(path.join(unverifiedLib, 'locus-map.toml'), manifestFor('payments/gateway'));
      const fixedCat = { ...await proj.catalog(true), library: proj.library };
      assert.equal(fixedCat.documents.find(doc => doc.id === payMapId)?.pinUnavailable, undefined);
      assert.equal(fixedCat.diagnostics.some(d => d.code === 'MODEL_ID_MISMATCH'), false);
    } finally {
      await proj.close();
    }
  }
});
