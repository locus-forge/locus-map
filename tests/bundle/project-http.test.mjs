import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { openProjectLibrary } from '../../scripts/lib/project-catalog.mjs';
import { startMapViewer } from '../../scripts/lib/map-viewer-server.mjs';
import { projectView } from '../../src/adapter/chain.js';
import { saveChainBundle } from '../../src/bundle/chain.js';
import { openLocalDocument, openStableDocumentFile } from '../../src/bundle/localDocument.mjs';
import { createProjectClient } from '../../src/bundle/projectClient.js';
import { sceneFor } from '../adapter/helpers.js';
import { documentInput, documentText, styledDocument } from '../fixtures/document.mjs';

const link = (trigger, map = 'detail', view = 'overview') => ({
  from: { map: 'overview', view: 'overview', trigger }, to: { map, view },
});
const lock = file => path.join(path.dirname(file), `.${path.basename(file)}.locus-map.lock`);

async function setup(t) {
  const folder = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'map-project-')));
  const distDir = path.join(folder, 'dist'), root = path.join(folder, '.locus-map');
  const projectPath = path.join(root, 'project.json');
  const documents = [
    { id: 'overview', modelId: documentInput().model.id, path: 'map.locus-map.json' },
    { id: 'detail', modelId: documentInput().model.id, path: 'nested/map.locus-map.json' },
  ];
  const [overview, detail] = documents.map(document => path.join(root, document.path));
  const project = { version: 1, id: 'local:architecture', entry: { map: 'overview', view: 'overview' }, documents, links: [link('gate')] };
  const viewers = [];
  t.after(async () => {
    try { for (const viewer of viewers) await viewer.close(); }
    finally { await fs.rm(folder, { recursive: true, force: true }); }
  });
  await fs.mkdir(path.dirname(detail), { recursive: true });
  await fs.mkdir(distDir);
  await fs.writeFile(path.join(distDir, 'index.html'), '<!doctype html><title>Project route test</title>');
  const initialText = await documentText();
  await Promise.all([fs.writeFile(overview, initialText), fs.writeFile(detail, initialText)]);
  return { folder, root, project, projectPath, initialText, overview, detail,
    async start(options = {}) {
      if (!options.libraryRoot) await fs.writeFile(projectPath, JSON.stringify(project));
      const viewer = await startMapViewer({ projectPath: options.libraryRoot ? undefined : projectPath, distDir, ...options });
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

test('project contents resolve card labels and reject repeated destinations', async t => {
  const fixture = await setup(t);
  const destination = { map: 'detail', view: 'overview', node: 'gate' };
  const missing = { ...destination, node: 'absent' };
  fixture.project.navigation = [{ title: 'Checks', children: [destination, missing] }];
  fixture.project.links[0].to = destination;
  fixture.project.links.push({ from: { map: 'overview', view: 'overview', trigger: documentInput().model.edges[0].id }, to: destination });
  const viewer = await fixture.start({ readOnly: true });
  const catalog = await viewer.client.readCatalog();
  const [card, unavailable] = catalog.navigation[0].children;
  assert.equal(card.title, documentInput().model.nodes.find(node => node.id === 'gate').label);
  assert.equal(card.available, true);
  assert.equal(unavailable.available, false);
  assert.deepEqual(catalog.links[0].to, destination);
  assert.equal(catalog.links[0].sourceNodeLabel, card.title);
  assert.equal(catalog.links[0].targetNodeLabel, card.title);
  assert.equal(Object.hasOwn(catalog.links[1], 'sourceNodeLabel'), false);
  assert.equal(catalog.links[1].targetNodeLabel, card.title);
  for (const field of ['sourceNodeLabel', 'targetNodeLabel']) {
    const malformed = { ...catalog, links: [{ ...catalog.links[0], [field]: [] }] };
    const client = createProjectClient({ url: viewer.address.href, fetcher: () => Response.json(malformed) });
    await assert.rejects(client.readCatalog(), error => error.code === 'INVALID_RESPONSE');
  }
  fixture.project.links[0].to = missing;
  const staleViewer = await fixture.start({ readOnly: true });
  const stale = await staleViewer.client.readCatalog();
  assert.match(stale.links[0].diagnostic.message, /destination card "absent"/);
  fixture.project.navigation.push(destination);
  await assert.rejects(fixture.start({ readOnly: true }), /one location/);
});

test('project public catalog and reads use logical addresses and create no file locks', async t => {
  const fixture = await setup(t);
  await fs.writeFile(path.join(fixture.root, 'unlisted.locus-map.json'), fixture.initialText);
  const viewer = await fixture.start({ readOnly: true });
  assert.deepEqual(Object.fromEntries(viewer.address.searchParams), { project: fixture.project.id, map: 'overview', view: 'overview' });
  assert.equal(viewer.address.hash, '');
  const catalog = await viewer.client.readCatalog();
  assert.deepEqual(catalog.documents.map(({ id, status, views }) => [id, status, views.map(view => [view.id, view.depth])]),
    [['overview', 'available', [['overview', 0]]], ['detail', 'available', [['overview', 0]]]]);
  assert.deepEqual(catalog.links.map(({from, to}) => ({from, to})), fixture.project.links);
  assert.equal(JSON.stringify(catalog).includes(fixture.folder), false);
  const first = await viewer.client.document('detail').read();
  assert.equal(first.path, 'nested/map.locus-map.json');
  assert.equal(first.readOnly, true);
  assert.equal((await viewer.client.document('detail').read()).revision, first.revision);
  for (const file of [fixture.overview, fixture.detail]) await assert.rejects(fs.stat(lock(file)), { code: 'ENOENT' });
  for (const endpoint of [viewer.endpoint('/document', 'unlisted'), `${viewer.endpoint('/document', 'detail')}&map=overview`,
    `${viewer.endpoint('/document', 'detail')}&file=${encodeURIComponent(fixture.overview)}`, `${viewer.address.origin}/api/document?document=${encodeURIComponent(fixture.detail)}`]) {
    const response = await fetch(endpoint);
    assert.equal(response.status, 404);
    assert.equal((await response.text()).includes(fixture.folder), false);
  }
  await assert.rejects(viewer.client.document('detail').save({ revision: first.revision, text: fixture.initialText }), { code: 'READ_ONLY' });
});

test('lazy writer coordinates concurrent opens, confirms only its file, and reconciles a lost response by GET', async t => {
  const fixture = await setup(t);
  const viewer = await fixture.start();
  assert.equal(viewer.client.canWrite, true);
  await viewer.client.readCatalog();
  for (const file of [fixture.overview, fixture.detail]) await assert.rejects(fs.stat(lock(file)), { code: 'ENOENT' });
  for (const headers of [{ 'X-Locus-Write': viewer.token }, { Origin: viewer.address.origin, 'X-Locus-Write': 'wrong' }]) {
    assert.equal((await fetch(viewer.endpoint('/open', 'detail'), { method: 'POST', headers })).status, 403);
  }
  const [first, second] = await Promise.all([viewer.client.document('detail').read(), viewer.client.document('detail').read()]);
  assert.equal(first.readOnly, false);
  assert.equal(first.revision, second.revision);
  assert.equal((await fs.stat(lock(fixture.detail))).isFile(), true);
  await assert.rejects(fs.stat(lock(fixture.overview)), { code: 'ENOENT' });
  const publicClient = createProjectClient({ url: `${viewer.address.origin}/?project=${encodeURIComponent(fixture.project.id)}` });
  const publicRead = await publicClient.document('detail').read();
  assert.equal(publicRead.readOnly, true);
  assert.equal(publicRead.revision, first.revision);
  assert.equal((await (await fetch(viewer.endpoint('/document', 'detail'), { headers: { 'X-Locus-Write': viewer.token } })).json()).readOnly, false);

  const competitor = await fixture.start();
  const competingRead = await competitor.client.document('detail').read();
  assert.equal(competingRead.readOnly, true);
  const { createdAt } = JSON.parse(await fs.readFile(lock(fixture.detail), 'utf8'));
  assert.deepEqual(competingRead.readOnlyReason, {
    code: 'DOCUMENT_LOCKED', message: 'The document is open for writing in another viewer.',
    lock: { pid: process.pid, role: 'viewer', createdAt, stale: false },
  });
  assert.equal(JSON.stringify(competingRead).includes(fixture.root), false);
  const calls = [];
  const reconnectingClient = createProjectClient({ url: viewer.url, fetcher: async (url, options) => {
    const result = await viewer.fetcher(url, options);
    const request = new URL(url);
    calls.push([options.method ?? 'GET', request.pathname, request.searchParams.get('map'), request.hash]);
    if (calls.length === 1) { await result.arrayBuffer(); throw new Error('Lost connection after save'); }
    return result;
  } });
  const edited = await styledDocument();
  const different = documentInput();
  different.model.title = 'Another document with the same model ID';
  await assert.rejects(viewer.client.document('detail').save({ revision: first.revision, text: await saveChainBundle(different) }), { code: 'DOCUMENT_SCOPE' });
  const saved = await reconnectingClient.document('detail').save({ revision: first.revision, text: edited });
  assert.deepEqual(calls, [['POST', '/api/project/document', 'detail', ''], ['GET', '/api/project/document', 'detail', '']]);
  assert.equal(saved.outcome, 'confirmed');
  assert.equal(saved.reconciled, true);
  assert.notEqual(saved.revision, first.revision);
  assert.equal(saved.path, first.path);
  assert.equal(saved.backupPath, undefined);
  assert.equal(await fs.readFile(fixture.detail, 'utf8'), edited);
  assert.equal(await fs.readFile(fixture.overview, 'utf8'), fixture.initialText);
  const editedAgain = await styledDocument(undefined, '#00ff00');
  await assert.rejects(viewer.client.document('detail').save({ revision: second.revision, text: editedAgain }), { code: 'DOCUMENT_CHANGED' });
  const overview = await viewer.client.document('overview').read();
  await assert.rejects(viewer.client.document('overview').save({ revision: saved.revision, text: editedAgain }), { code: 'DOCUMENT_CHANGED' });
  const secondSave = await viewer.client.document('detail').save({ revision: saved.revision, text: editedAgain });
  assert.equal((await viewer.client.document('detail').read()).revision, secondSave.revision);
  assert.equal(await fs.readFile(fixture.detail, 'utf8'), editedAgain);
  assert.equal((await viewer.client.document('overview').read()).revision, overview.revision);
  await viewer.close();
  for (const file of [fixture.overview, fixture.detail]) await assert.rejects(fs.stat(lock(file)), { code: 'ENOENT' });
  await assert.rejects(competitor.client.document('detail').read(), { code: 'DOCUMENT_CHANGED' });
  const restarted = await fixture.start();
  assert.equal((await restarted.client.document('detail').read()).readOnly, false);
});

test('read-only file falls back without a lock, and a lost lock invalidates authenticated readback', async t => {
  const fixture = await setup(t);
  await fs.chmod(fixture.detail, 0o444);
  const viewer = await fixture.start();
  const document = viewer.client.document('detail');
  const readOnly = await document.read();
  assert.equal(readOnly.readOnly, true);
  assert.equal(readOnly.readOnlyReason.code, 'READ_ONLY');
  await assert.rejects(fs.stat(lock(fixture.detail)), { code: 'ENOENT' });
  await fs.chmod(fixture.detail, 0o644);
  const writable = await document.read();
  assert.equal(writable.readOnly, false);
  await fs.unlink(lock(fixture.detail));
  const response = await fetch(viewer.endpoint('/document', 'detail'), { headers: { 'X-Locus-Write': viewer.token } });
  assert.equal((await response.json()).code, 'DOCUMENT_LOCKED');
  const fallback = await document.read();
  assert.equal(fallback.readOnly, true);
  assert.equal(fallback.readOnlyReason.code, 'DOCUMENT_LOCKED');
  assert.equal((await document.read()).readOnly, false);
});

test('the writable project client can retry contention without restarting the viewer', async t => {
  const fixture = await setup(t);
  const owner = await fixture.start();
  await owner.client.document('detail').read();
  const competitor = await fixture.start();
  const requests = [];
  const client = createProjectClient({ url: competitor.url, fetcher: (url, options) => {
    requests.push([options.method, new URL(url).pathname]);
    return competitor.fetcher(url, options);
  } });
  const document = client.document('detail');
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
  const basePayload = await viewer.client.document('detail').read();
  const makeClient = override => createProjectClient({
    url: viewer.url,
    fetcher: async (url, options) => {
      if (new URL(url).pathname === '/api/project/open') return Response.json({ ...basePayload, ...override });
      return viewer.fetcher(url, options);
    },
  });

  // Malformed readOnlyReason payloads are rejected cleanly instead of crashing React.
  await assert.rejects(makeClient({ readOnly: false, readOnlyReason: { code: 'DOCUMENT_LOCKED', message: 'Locked' } }).document('detail').read(), { code: 'INVALID_RESPONSE' });
  await assert.rejects(makeClient({ readOnly: true, readOnlyReason: { code: 'DOCUMENT_LOCKED' } }).document('detail').read(), { code: 'INVALID_RESPONSE' });
  await assert.rejects(makeClient({ readOnly: true, readOnlyReason: { code: 'DOCUMENT_LOCKED', message: null } }).document('detail').read(), { code: 'INVALID_RESPONSE' });

  // Malformed lock subfields degrade cleanly without breaking reads or fabricating epoch timestamps.
  const sanitized = await makeClient({
    readOnly: true,
    readOnlyReason: {
      code: 'DOCUMENT_LOCKED',
      message: 'The document is open for writing in another viewer.',
      lock: { pid: -1, role: { bad: true }, createdAt: null, stale: 'false' },
    },
  }).document('detail').read();
  assert.equal(sanitized.readOnlyReason.code, 'DOCUMENT_LOCKED');
  assert.equal(sanitized.readOnlyReason.lock, undefined);

  const partial = await makeClient({
    readOnly: true,
    readOnlyReason: {
      code: 'DOCUMENT_LOCKED',
      message: 'The document is open for writing in another viewer.',
      lock: { pid: 4242, role: 'unknown', createdAt: 0, stale: true },
    },
  }).document('detail').read();
  assert.deepEqual(partial.readOnlyReason.lock, { pid: 4242, stale: true });
});

test('the scoped file can read back its new identity after rename succeeds without acknowledgement', async t => {
  const fixture = await setup(t);
  const stat = await fs.stat(fixture.root);
  const io = { ...fs, async rename(from, to) {
    await fs.rename(from, to);
    throw new Error('Lost acknowledgement after rename');
  } };
  const projectFile = await openStableDocumentFile({ filePath: fixture.detail, io,
    projectRoot: { path: fixture.root, identity: `${stat.dev}:${stat.ino}` } });
  const writer = await openLocalDocument({ projectFile, modelId: fixture.project.documents[1].modelId, io });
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
  fixture.project.links.push(link('gate-no', 'detail', 'missing'), link('input'), link('input', 'absent'), link('not-a-trigger'));
  const viewer = await fixture.start();
  const catalog = await viewer.client.readCatalog();
  assert.deepEqual(catalog.documents[0].views.map(({ id, depth }) => [id, depth]), [['overview', 0], ['subview', 1]]);
  assert.deepEqual(catalog.links.map(({ from, status, diagnostic }) => [from.trigger, status, diagnostic.code]),
    [['gate-no', 'unavailable', 'PROJECT_TARGET_UNAVAILABLE'], ['input', 'unavailable', 'AMBIGUOUS_PROJECT_LINK']]);
  assert.deepEqual(catalog.diagnostics.map(problem => problem.code),
    ['INTERNAL_LINK_WINS', 'PROJECT_TARGET_UNAVAILABLE', 'AMBIGUOUS_PROJECT_LINK', 'PROJECT_SOURCE_UNAVAILABLE']);
  assert.deepEqual((await viewer.client.document('overview').read()).bundle.chain.links, input.chain.links);
});

test('missing, changed and out-of-scope members never disclose paths or block an admitted source', async t => {
  const fixture = await setup(t);
  const privatePath = path.join(fixture.folder, 'private.locus-map.json');
  await fs.writeFile(privatePath, fixture.initialText);
  for (const [id, relative] of [['missing', 'missing.locus-map.json'], ['linked', 'linked.locus-map.json'],
    ['hard', 'hard.locus-map.json'], ['outside', 'redirect/private.locus-map.json']]) {
    fixture.project.documents.push({ id, modelId: fixture.project.documents[0].modelId, path: relative });
  }
  await fs.symlink(privatePath, path.join(fixture.root, 'linked.locus-map.json'));
  await fs.link(privatePath, path.join(fixture.root, 'hard.locus-map.json'));
  await fs.symlink(fixture.folder, path.join(fixture.root, 'redirect'));
  const viewer = await fixture.start();
  const first = await viewer.client.readCatalog();
  assert.deepEqual(first.documents.slice(2).map(item => item.diagnostic.code), ['DOCUMENT_MISSING', 'INVALID_PATH', 'INVALID_PATH', 'INVALID_PATH']);
  for (const item of first.documents.slice(2)) {
    await assert.rejects(viewer.client.document(item.id).read(), error => error.code === item.diagnostic.code && !error.message.includes(fixture.folder));
  }
  const source = await viewer.client.document('overview').read();
  await fs.writeFile(fixture.detail, '{ broken JSON');
  const corrupt = await viewer.client.readCatalog();
  assert.equal(corrupt.documents[1].status, 'unavailable');
  assert.equal(corrupt.links[0].diagnostic.code, 'PROJECT_TARGET_UNAVAILABLE');
  await fs.writeFile(fixture.detail, fixture.initialText);
  assert.equal((await viewer.client.readCatalog()).documents[1].status, 'available');
  await fs.rename(fixture.detail, `${fixture.detail}.saved`);
  await fs.copyFile(privatePath, fixture.detail);
  await assert.rejects(viewer.client.document('detail').read(), { code: 'DOCUMENT_CHANGED' });
  assert.equal((await viewer.client.document('overview').read()).revision, source.revision);
  await assert.rejects(fs.stat(lock(fixture.detail)), { code: 'ENOENT' });
});

test('catalog rejects traversal, duplicate identifiers, mixed modes and oversized input', async t => {
  const fixture = await setup(t);
  const document = fixture.project.documents[1];
  const relative = document.path;
  document.path = '../outside.locus-map.json';
  await assert.rejects(fixture.start(), { code: 'INVALID_PROJECT' });
  document.path = relative;
  document.id = 'overview';
  await assert.rejects(fixture.start(), { code: 'INVALID_PROJECT' });
  document.id = 'detail';
  await assert.rejects(fixture.start({ filePath: fixture.overview }), { code: 'INVALID_PATH' });
  await assert.rejects(fixture.start({ previousDocumentPath: fixture.overview }), { code: 'INVALID_PATH' });
  fixture.project.links = Array.from({ length: 513 }, () => link('gate'));
  await assert.rejects(fixture.start(), { code: 'INVALID_PROJECT' });
});

test('project confirmations refuse another project, map, path, or model even for matching scenes', async () => {
  const text = await styledDocument();
  const packet = { project: 'sample', map: 'detail', relativePath: 'nested/map.locus-map.json', revision: 'initial', readOnly: false, bundle: JSON.parse(text) };
  for (const mismatch of [{ project: 'different' }, { map: 'overview' }, { relativePath: 'wrong.locus-map.json' },
    { relativePath: '../wrong.locus-map.json' }, { bundle: { ...packet.bundle, model: { ...packet.bundle.model, id: 'other' } } }]) {
    const calls = [];
    const client = createProjectClient({ url: 'http://127.0.0.1:4180/?project=sample#write=capability', fetcher: async (url, options) => {
      const request = new URL(url);
      calls.push([options.method ?? 'GET', request.pathname, request.searchParams.get('map')]);
      const value = request.pathname.endsWith('/open') ? packet : { ...packet, revision: 'next', outcome: 'confirmed', ...mismatch };
      return { ok: true, json: async () => value };
    } });
    const document = client.document('detail');
    const initial = await document.read();
    await assert.rejects(document.save({ revision: initial.revision, text }), { code: 'SAVE_UNCONFIRMED' });
    assert.deepEqual(calls, [['POST', '/api/project/open', 'detail'], ['POST', '/api/project/document', 'detail'], ['GET', '/api/project/document', 'detail']]);
  }
});

test('a rebuilt registered file establishes a fresh revision for reads, with old writes rejected', async t => {
  const fixture = await setup(t);
  const viewer = await fixture.start();
  await viewer.client.readCatalog();
  const client = viewer.client.document('detail');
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

test('a library discovers nested finished maps and gives each file a stable route', async t => {
  const fixture = await setup(t);
  const validPath = 'workspace components/card.locus-map.json';
  const brokenPath = 'a-broken.locus-map.json';
  for (const name of [validPath, 'archive/archive.locus-map.json', 'nested/artifacts/builds/1/duplicate.locus-map.json',
    'nested/build-03/previous.locus-map.json', 'nested/preflight/check.locus-map.json',
    'nested/viewer-check/check.locus-map.json', '.work/working.locus-map.json', 'nested/drawing.puml']) {
    await fs.mkdir(path.dirname(path.join(fixture.root, name)), { recursive: true });
    await fs.writeFile(path.join(fixture.root, name), fixture.initialText);
  }
  await fs.writeFile(path.join(fixture.root, brokenPath), '{}');
  await fs.symlink(fixture.detail, path.join(fixture.root, 'linked.locus-map.json'));
  await fs.symlink(path.dirname(fixture.detail), path.join(fixture.root, 'linked-directory'));
  const viewer = await fixture.start({ libraryRoot: fixture.folder });
  assert.match(viewer.address.searchParams.get('project'), /^library-/);
  assert.equal(viewer.address.searchParams.size, 1);
  await assert.rejects(fs.access(fixture.projectPath), { code: 'ENOENT' });
  const catalog = await viewer.client.readCatalog();
  assert.equal(catalog.library.name, path.basename(fixture.folder));
  assert.deepEqual(catalog.entry, { map: 'map.locus-map.json', view: 'overview' });
  assert.deepEqual(catalog.documents.map(({ id, relativePath, status }) => [id, relativePath, status]), [
    [brokenPath, brokenPath, 'unavailable'],
    ['map.locus-map.json', 'map.locus-map.json', 'available'],
    ['nested/map.locus-map.json', 'nested/map.locus-map.json', 'available'],
    [validPath, validPath, 'available'],
  ]);
  const map = viewer.client.document(validPath);
  const opened = await map.read();
  assert.equal(opened.path, validPath);
  assert.equal(opened.readOnly, false);
  const text = await styledDocument();
  assert.equal((await map.save({ revision: opened.revision, text })).outcome, 'confirmed');
  assert.equal(await fs.readFile(path.join(fixture.root, validPath), 'utf8'), text);
  assert.equal(await fs.readFile(fixture.detail, 'utf8'), fixture.initialText);
  await assert.rejects(viewer.client.document('archive/archive.locus-map.json').read(), { code: 'PROJECT_ADDRESS_NOT_FOUND' });
});

test('a library folder catalog binds entry, cards and links to its own discovered documents', async t => {
  const fixture = await setup(t);
  const folder = path.join(fixture.root, 'section');
  await fs.mkdir(path.join(folder, 'nested'), { recursive: true });
  for (const member of fixture.project.documents) await fs.writeFile(path.join(folder, member.path), fixture.initialText);
  fixture.project.navigation = [{ map: 'detail', view: 'overview', node: 'gate' }];
  await fs.writeFile(path.join(folder, 'project.json'), JSON.stringify(fixture.project));
  const viewer = await fixture.start({ libraryRoot: fixture.folder, readOnly: true });
  const catalog = await viewer.client.readCatalog();
  const [section] = catalog.sections;
  assert.deepEqual(section.entry, { map: 'section/map.locus-map.json', view: 'overview' });
  assert.equal(section.navigation[0].map, 'section/nested/map.locus-map.json');
  assert.equal(section.navigation[0].available, true);
  assert.equal(catalog.links[0].to.map, section.navigation[0].map);
  assert.equal(catalog.documents.length, 4);
  await fs.rm(path.join(folder, 'nested/map.locus-map.json'));
  fixture.project.navigation.unshift({ map: 'overview', view: 'overview', node: 'gate' });
  await fs.writeFile(path.join(folder, 'project.json'), JSON.stringify(fixture.project));
  const refreshed = await fixture.start({ libraryRoot: fixture.folder, readOnly: true });
  const partial = await refreshed.client.readCatalog();
  assert.equal(partial.sections[0].navigation.length, 1);
  assert.equal(partial.sections[0].navigation[0].available, true);
  assert.equal(partial.links[0].status, 'unavailable');
  assert(partial.diagnostics.some(item => item.folder === 'section'));
  fixture.project.entry.view = 'retired';
  await fs.writeFile(path.join(folder, 'project.json'), JSON.stringify(fixture.project));
  const retired = await fixture.start({ libraryRoot: fixture.folder, readOnly: true });
  const stale = await retired.client.readCatalog();
  assert.equal(stale.sections[0].rootUnavailable, true);
  assert.equal(stale.sections[0].navigation[0].available, true);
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
  const opening = assert.rejects(project.open('map.locus-map.json'), { code: 'OWNER_CLOSED' });
  await project.close();
  await opening;
  await assert.rejects(fs.access(lock(fixture.overview)), { code: 'ENOENT' });
});

test('Zed opens the selected source directory and the exact registered release document', {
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
  const viewer = await fixture.start({ libraryRoot: fixture.folder, sourceRoot, readOnly: true });
  const catalog = await viewer.client.readCatalog();
  assert.equal(catalog.workspace.projectPath, sourceRoot);
  assert.equal(catalog.workspace.projectAvailable, true);
  assert.equal(catalog.workspace.zedAvailable, true);
  const map = 'nested/map.locus-map.json';
  assert.equal((await viewer.client.document(map).read()).documentPath, fixture.detail);
  await viewer.client.openInZed();
  await viewer.client.openInZed(map);
  await viewer.client.openInZed('map.locus-map.json');
  const expected = ['--', sourceRoot, '--', fixture.detail, '--', fixture.overview];
  const args = () => fs.readFile(capture, 'utf8').then(value => value.trimEnd().split('\n'));
  assert.deepEqual(await args(), expected);

  const action = viewer.endpoint('/zed', map);
  assert.equal((await fetch(action)).status, 403);
  assert.equal((await fetch(action, { method: 'POST', headers: { 'X-Locus-Action': 'open-in-zed' } })).status, 403);
  assert.equal((await viewer.fetcher(action, { method: 'POST' })).status, 403);
  assert.equal((await viewer.fetcher(`${action}&file=${encodeURIComponent(fixture.overview)}`, {
    method: 'POST', headers: { 'X-Locus-Action': 'open-in-zed' },
  })).status, 404);
  await fs.rename(fixture.detail, fixture.detail + '.original');
  await fs.symlink(fixture.overview, fixture.detail);
  await assert.rejects(viewer.client.openInZed(map));
  assert.deepEqual(await args(), expected);

  await viewer.close();
  const differentProject = await setup(t);
  const replacement = await differentProject.start({
    libraryRoot: differentProject.folder, port: Number(viewer.address.port), readOnly: true,
  });
  assert.equal(replacement.address.origin, viewer.address.origin);
  await assert.rejects(viewer.client.openInZed(), { code: 'OPEN_FAILED' });
  await assert.rejects(viewer.client.openInZed('map.locus-map.json'), { code: 'OPEN_FAILED' });
  assert.deepEqual(await args(), expected);

  assert.equal((await replacement.client.readCatalog()).workspace.projectPath, differentProject.folder);
  const missing = await fixture.start({ libraryRoot: fixture.folder, sourceRoot: path.join(fixture.folder, 'absent'), readOnly: true });
  assert.equal((await missing.client.readCatalog()).workspace.projectAvailable, false);
  await assert.rejects(missing.client.openInZed());
  const explicit = await fixture.start({ readOnly: true });
  assert.equal((await explicit.client.readCatalog()).library, undefined);
  await assert.rejects(explicit.client.openInZed('overview'));
  assert.deepEqual(await args(), expected);
});

test('an explicit Map ID ending in .excalidraw still reads its registered original HTML', async t => {
  const fixture = await setup(t);
  const map = 'legacy.excalidraw';
  fixture.project.documents[0].id = map;
  fixture.project.entry.map = map;
  fixture.project.links[0].from.map = map;
  const input = documentInput();
  input.model.reading = { items: { [input.model.nodes[0].id]: ['source'] },
    files: { source: { kind: 'original', sourcePath: 'original.html' } } };
  const html = '<!doctype html><title>Original evidence</title>';
  await fs.writeFile(path.join(fixture.folder, 'original.html'), html);
  await fs.writeFile(fixture.overview, await saveChainBundle(input));
  const viewer = await fixture.start({ sourceRoot: fixture.folder });
  assert.equal((await viewer.client.readCatalog()).entry.map, map);
  const saved = await viewer.client.document(map).read();
  assert.equal(saved.bundle.model.id, input.model.id);
  assert.equal(saved.readOnly, false);
  assert.match(saved.originalReports.source, /^http:\/\/127\.0\.0\.1:/);
  const report = await fetch(saved.originalReports.source);
  assert.equal(report.status, 200);
  assert.equal(await report.text(), html);
});
