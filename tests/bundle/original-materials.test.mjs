import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { projectSlug, startOriginalHtmlServer } from '../../scripts/lib/original-html-server.mjs';
import { originalMaterials } from '../../scripts/lib/original-materials.mjs';
import { startMapViewer } from '../../scripts/lib/map-viewer-server.mjs';
import { readWorkspaceRegistry } from '../../scripts/lib/project-registry.mjs';
import { loadChainBundle, saveChainBundle } from '../../src/bundle/chain.js';
import { createLocalDocumentClient } from '../../src/bundle/localDocumentClient.js';
import { createProjectClient } from '../../src/bundle/projectClient.js';
import { documentText } from '../fixtures/document.mjs';

test('a saved material opens the declared original and reports a missing file independently of its packaged text', {
  skip: process.platform === 'win32' && 'The fixture uses a POSIX executable.',
}, async t => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'map-original-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const original = path.join(root, 'Original README'), receipt = path.join(root, 'requested');
  await fs.writeFile(original, 'Original text');
  await fs.writeFile(path.join(root, 'zed'), '#!/bin/sh\nprintf "%s" "$2" > "$MAP_TEST_OPEN_RECEIPT"\n', { mode: 0o700 });
  const env = { PATH: process.env.PATH, receipt: process.env.MAP_TEST_OPEN_RECEIPT };
  process.env.PATH = root;
  process.env.MAP_TEST_OPEN_RECEIPT = receipt;
  t.after(() => {
    process.env.PATH = env.PATH;
    if (env.receipt === undefined) delete process.env.MAP_TEST_OPEN_RECEIPT;
    else process.env.MAP_TEST_OPEN_RECEIPT = env.receipt;
  });
  const material = { kind: 'markdown', name: 'note.md', sourcePath: 'Original README', text: 'Packaged text', images: {} };
  const snapshot = { bundle: { model: { reading: { files: { note: material } } } } };
  assert.equal(await originalMaterials(), null);
  const service = await originalMaterials(root);
  assert.equal((await service.describe(snapshot)).originals.note, 'available');
  assert.equal((await service.open(snapshot, 'note', material.sourcePath)).opened, true);
  assert.equal(await fs.readFile(receipt, 'utf8'), original);
  snapshot.bundle.model.reading.files.note = { kind: 'original', sourcePath: material.sourcePath };
  assert.equal((await service.open(snapshot, 'note', material.sourcePath)).opened, true);
  assert.equal(await fs.readFile(receipt, 'utf8'), original);
  await fs.unlink(original);
  const missingDescription = (await service.describe(snapshot)).originals.note;
  assert.match(missingDescription, /File not found.*unavailable/);
  const missingOpen = await service.open(snapshot, 'note', material.sourcePath);
  assert.equal(missingOpen.code, 'FILE_NOT_FOUND');
  assert.match(missingOpen.reason, /File not found.*unavailable/);
  assert.equal(material.text, 'Packaged text');
});

test('both assigned HTML material kinds open repeatably on the read-only HTML origin with readable URLs', async t => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'map-report-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const text = '<!doctype html><title>Measurements</title><table><tr><td>17</td></tr></table>';
  await fs.mkdir(path.join(root, '.locus-map', 'strategy', 'materials'), { recursive: true });
  const relPath = '.locus-map/strategy/materials/report.html';
  await fs.writeFile(path.join(root, relPath), text);
  const service = await originalMaterials(root);
  const files = { embedded: { kind: 'report', sourcePath: relPath }, original: { kind: 'original', sourcePath: relPath } };
  const snapshot = {
    project: 'library-1',
    map: 'strategy/strategy.locus-map.json',
    bundle: {
      model: {
        nodes: [{ id: 'n1', sources: [relPath], evidence: ['ev1'] }],
        edges: [],
        evidence: { ev1: { state: 'available', source: { type: 'document', path: relPath } } },
        reading: { files },
      },
    },
  };
  const server = await startOriginalHtmlServer((map, kind, id, source, project) => {
    assert.equal(map, snapshot.map);
    assert.equal(project, snapshot.project);
    return service.readHtml(snapshot, kind, id, source);
  });
  t.after(() => server.close());
  const { originalHtmlUrls } = await service.describe(snapshot, server, 'Prediction Strategy');
  assert.deepEqual((await service.describe(snapshot, server, 'Prediction Strategy')).originalHtmlUrls, originalHtmlUrls);
  assert.equal(projectSlug('Prediction Strategy'), 'prediction-strategy');
  for (const key of ['file:embedded', 'file:original', `source:${relPath}`, 'evidence:ev1']) {
    const url = originalHtmlUrls[key];
    assert.ok(url, `expected URL for ${key}`);
    const parsed = new URL(url);
    assert.equal(parsed.pathname, `/prediction-strategy/${relPath}`);
    assert.deepEqual([...parsed.searchParams.keys()], ['t']);
    const response = await fetch(url);
    assert.equal(response.status, 200);
    assert.equal(await response.text(), text);
    assert.match(response.headers.get('content-security-policy'), /^sandbox; default-src 'none';/);
    assert.equal(response.headers.get('cross-origin-opener-policy'), 'same-origin');
    assert.equal(response.headers.get('cross-origin-resource-policy'), 'same-origin');
    assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  }

  // Tampered path, slug, token, query, method, or Host must fail with 404.
  const validUrl = new URL(originalHtmlUrls['file:embedded']);
  const tamperedSlug = new URL(validUrl.href);
  tamperedSlug.pathname = `/other-project/${relPath}`;
  const tamperedSlugRes = await fetch(tamperedSlug);
  assert.equal(tamperedSlugRes.status, 404);
  assert.equal(await tamperedSlugRes.text(), 'This original HTML file is no longer available.');

  const tamperedQuery = new URL(validUrl.href);
  tamperedQuery.searchParams.set('extra', '1');
  assert.equal((await fetch(tamperedQuery)).status, 404);

  const tamperedToken = new URL(validUrl.href);
  const tok = tamperedToken.searchParams.get('t');
  tamperedToken.searchParams.set('t', tok.slice(0, -1) + (tok.endsWith('a') ? 'b' : 'a'));
  assert.equal((await fetch(tamperedToken)).status, 404);

  assert.equal((await fetch(validUrl, { method: 'POST' })).status, 404);
  assert.equal((await fetch(validUrl, { method: 'HEAD' })).status, 404);

  // Encoded traversal and wrong Host over raw HTTP must fail with 404.
  const rawRequest = (rawPath, hostHeader = validUrl.host) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: server.port, method: 'GET', path: rawPath, headers: { Host: hostHeader } }, res => {
      let body = '';
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.on('error', reject);
    req.end();
  });
  assert.equal((await rawRequest(`/prediction-strategy/${relPath}?t=${tok}`, `localhost:${server.port}`)).status, 404);
  assert.equal((await rawRequest(`/prediction-strategy/%2e%2e/${relPath}?t=${tok}`)).status, 404);
  assert.equal((await rawRequest(`/prediction-strategy/a%2fb.html?t=${tok}`)).status, 404);
  assert.equal((await rawRequest(`/prediction-strategy/a%5cb.html?t=${tok}`)).status, 404);
  assert.equal((await rawRequest(`/prediction-strategy/a%25.html?t=${tok}`)).status, 404);

  // A late description from the previous document cannot invalidate a URL
  // already sent for the current, still assigned original.
  await service.describe({ ...snapshot, bundle: { model: { reading: { files: {} } } } }, server, 'Prediction Strategy');
  assert.equal(await (await fetch(originalHtmlUrls['file:embedded'])).text(), text);
  delete files.embedded;
  const revoked = await fetch(originalHtmlUrls['file:embedded']);
  assert.equal(revoked.status, 404, 'removing a saved assignment revokes reading');
  assert.equal(await revoked.text(), 'This original HTML file is no longer available.');

  // Removing the last node/edge reference to an evidence record revokes its HTML URL even while the record stays in model.evidence.
  snapshot.bundle.model.nodes[0].sources = [];
  assert.equal((await fetch(originalHtmlUrls[`source:${relPath}`])).status, 404);
  snapshot.bundle.model.nodes[0].evidence = [];
  assert.equal((await fetch(originalHtmlUrls['evidence:ev1'])).status, 404, 'removing last node/edge reference revokes evidence HTML URL');

  const refreshed = await service.describe(snapshot, server, 'Prediction Strategy');
  assert.deepEqual(Object.keys(refreshed.originalHtmlUrls), ['file:original']);
  assert.equal(await (await fetch(refreshed.originalHtmlUrls['file:original'])).text(), text);
});

test('reading.files, sources, and evidence use separate non-colliding key spaces and HMAC contexts', async t => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'map-html-ns-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const fileA = 'reports/reading.html';
  const fileB = 'reports/evidence.html';
  const fileC = 'reports/cited.html';
  await fs.mkdir(path.join(root, 'reports'), { recursive: true });
  await fs.writeFile(path.join(root, fileA), '<!doctype html><p>READING-FILE</p>');
  await fs.writeFile(path.join(root, fileB), '<!doctype html><p>EVIDENCE-FILE</p>');
  await fs.writeFile(path.join(root, fileC), '<!doctype html><p>CITED-SOURCE</p>');

  const service = await originalMaterials(root);
  const snapshot = {
    project: 'library-ns',
    map: 'ns/ns.locus-map.json',
    bundle: {
      model: {
        nodes: [{ id: 'n1', sources: [fileC], evidence: ['summary'] }],
        edges: [],
        evidence: {
          summary: { state: 'available', source: { type: 'document', path: fileB } },
        },
        reading: {
          files: {
            'evidence:summary': { kind: 'original', sourcePath: fileA },
            [`source:${fileC}`]: { kind: 'original', sourcePath: fileA },
          },
        },
      },
    },
  };
  const server = await startOriginalHtmlServer((map, kind, id, source, project) => {
    assert.equal(map, snapshot.map);
    assert.equal(project, snapshot.project);
    return service.readHtml(snapshot, kind, id, source);
  });
  t.after(() => server.close());

  const { originalHtmlUrls } = await service.describe(snapshot, server, 'Namespace');
  assert.ok(originalHtmlUrls['file:evidence:summary']);
  assert.ok(originalHtmlUrls['evidence:summary']);
  assert.ok(originalHtmlUrls[`file:source:${fileC}`]);
  assert.ok(originalHtmlUrls[`source:${fileC}`]);
  assert.notEqual(originalHtmlUrls['file:evidence:summary'], originalHtmlUrls['evidence:summary']);

  assert.equal(await (await fetch(originalHtmlUrls['file:evidence:summary'])).text(), '<!doctype html><p>READING-FILE</p>');
  assert.equal(await (await fetch(originalHtmlUrls['evidence:summary'])).text(), '<!doctype html><p>EVIDENCE-FILE</p>');
  assert.equal(await (await fetch(originalHtmlUrls[`file:source:${fileC}`])).text(), '<!doctype html><p>READING-FILE</p>');
  assert.equal(await (await fetch(originalHtmlUrls[`source:${fileC}`])).text(), '<!doctype html><p>CITED-SOURCE</p>');

  // Removing the reading file revokes only file:evidence:summary, leaving evidence:summary active.
  delete snapshot.bundle.model.reading.files['evidence:summary'];
  assert.equal((await fetch(originalHtmlUrls['file:evidence:summary'])).status, 404);
  assert.equal((await fetch(originalHtmlUrls['evidence:summary'])).status, 200);
});

test('multi-project HTML URLs distinguish tabs with identical relative paths and obey port binding order', async t => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'map-html-multi-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const distDir = path.join(root, 'dist');
  await fs.mkdir(distDir);
  await fs.writeFile(path.join(distDir, 'index.html'), '<!doctype html><title>Viewer</title>');

  const alphaRoot = path.join(root, 'alpha');
  const betaRoot = path.join(root, 'beta');
  const sharedRel = '.locus-map/plan/materials/exec.html';
  const loaded = await loadChainBundle(await documentText());
  const firstNodeId = loaded.model.nodes[0].id;
  const mapJson = await saveChainBundle({
    model: {
      ...loaded.model,
      reading: {
        files: { r1: { kind: 'original', sourcePath: sharedRel } },
        items: { [firstNodeId]: ['r1'] },
      },
    },
    chain: loaded.chain,
    scenes: loaded.scenes,
    assets: loaded.assets,
  });

  for (const [projRoot, label] of [[alphaRoot, 'ALPHA-HTML'], [betaRoot, 'BETA-HTML']]) {
    await fs.mkdir(path.join(projRoot, '.locus-map', 'plan', 'materials'), { recursive: true });
    await fs.writeFile(path.join(projRoot, '.locus-map', 'plan', 'plan.locus-map.json'), mapJson);
    await fs.writeFile(path.join(projRoot, sharedRel), `<!doctype html><p>${label}</p>`);
  }

  // Pick a free base port pair (basePort, basePort + 1) to test default boundPort + 1 and EADDRINUSE fallback.
  const probe = net.createServer();
  await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
  const basePort = probe.address().port;
  await new Promise(resolve => probe.close(resolve));

  const registryFile = path.join(root, 'projects.toml');
  await fs.writeFile(registryFile, [
    `port = ${basePort}`,
    '[[projects]]',
    'name = "Alpha"',
    `folder = ${JSON.stringify(path.join(alphaRoot, '.locus-map'))}`,
    `source_root = ${JSON.stringify(alphaRoot)}`,
    '[[projects]]',
    'name = "Beta"',
    `folder = ${JSON.stringify(path.join(betaRoot, '.locus-map'))}`,
    `source_root = ${JSON.stringify(betaRoot)}`,
  ].join('\n'));

  // Occupy basePort + 1 to verify EADDRINUSE fallback to 0.
  const blocker = net.createServer();
  let blockedPortPlusOne = false;
  try {
    await new Promise((resolve, reject) => {
      blocker.once('error', reject);
      blocker.listen(basePort + 1, '127.0.0.1', resolve);
    });
    blockedPortPlusOne = true;
    t.after(() => new Promise(resolve => blocker.close(resolve)));
  } catch { /* Another process already holds basePort + 1; fallback test still applies. */ }

  const registry = await readWorkspaceRegistry(alphaRoot, registryFile);
  const viewer = await startMapViewer({ registry, port: basePort, distDir });
  t.after(() => viewer.close({ force: true }));
  const viewerUrl = new URL(viewer.url);
  assert.equal(Number(viewerUrl.port), basePort);
  assert.ok(viewer.htmlPort && viewer.htmlPort !== basePort && viewer.htmlPort !== basePort + 1,
    `expected fallback htmlPort when ${basePort + 1} is busy (blocked=${blockedPortPlusOne}), got ${viewer.htmlPort}`);

  const workspaceToken = new URLSearchParams(viewerUrl.hash.slice(1)).get('workspace');
  const projectsRes = await (await fetch(`${viewerUrl.origin}/api/projects`, {
    headers: { 'X-Locus-Workspace': workspaceToken },
  })).json();
  const alpha = projectsRes.projects.find(item => item.name === 'Alpha');
  const beta = projectsRes.projects.find(item => item.name === 'Beta');

  const alphaDoc = await (await fetch(`${viewerUrl.origin}/api/project/document?project=${alpha.id}&map=${encodeURIComponent('plan/plan.locus-map.json')}`)).json();
  const betaDoc = await (await fetch(`${viewerUrl.origin}/api/project/document?project=${beta.id}&map=${encodeURIComponent('plan/plan.locus-map.json')}`)).json();

  const alphaHtmlUrl = new URL(alphaDoc.originalHtmlUrls['file:r1']);
  const betaHtmlUrl = new URL(betaDoc.originalHtmlUrls['file:r1']);
  assert.equal(alphaHtmlUrl.port, String(viewer.htmlPort));
  assert.equal(betaHtmlUrl.port, String(viewer.htmlPort));
  assert.equal(alphaHtmlUrl.pathname, `/alpha/${sharedRel}`);
  assert.equal(betaHtmlUrl.pathname, `/beta/${sharedRel}`);
  assert.equal(await (await fetch(alphaHtmlUrl)).text(), '<!doctype html><p>ALPHA-HTML</p>');
  assert.equal(await (await fetch(betaHtmlUrl)).text(), '<!doctype html><p>BETA-HTML</p>');

  // Replaying Alpha's token on Beta's path fails with 404.
  const crossReplay = new URL(betaHtmlUrl.href);
  crossReplay.searchParams.set('t', alphaHtmlUrl.searchParams.get('t'));
  assert.equal((await fetch(crossReplay)).status, 404);

  // Isolated launch with --port 0 binds HTML server directly to an ephemeral port (not port + 1).
  const isolated = await startMapViewer({ libraryRoot: alphaRoot, sourceRoot: alphaRoot, port: 0, distDir });
  t.after(() => isolated.close({ force: true }));
  assert.ok(isolated.htmlPort > 0 && isolated.htmlPort !== Number(new URL(isolated.url).port));
});

test('a bound viewer reads the current contents of its assigned path-only Markdown across operator and shared loopback links', async t => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'map-linked-markdown-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const distDir = path.join(root, 'dist');
  const libraryRoot = path.join(root, '.locus-map');
  const filePath = path.join(libraryRoot, 'plan', 'plan.locus-map.json');
  const sourcePath = 'docs/guide.md';
  await Promise.all([distDir, path.dirname(filePath), path.join(root, 'docs')].map(dir => fs.mkdir(dir, { recursive: true })));
  await fs.writeFile(path.join(distDir, 'index.html'), '<!doctype html><title>Viewer</title>');
  const loaded = await loadChainBundle(await documentText());
  const model = { ...loaded.model, reading: {
    files: { guide: { kind: 'original', sourcePath } },
    items: { [loaded.model.nodes[0].id]: ['guide'] },
  } };
  await fs.writeFile(filePath, await saveChainBundle({ ...loaded, model }));
  const original = path.join(root, sourcePath);
  const first = '\uFEFF---\r\nowner: local\r\n---\r\n# Original heading\r\n\r\nFinal section.\r\n';
  const second = '# Updated heading\n';
  await fs.writeFile(original, first);
  const registryFile = path.join(root, 'projects.toml');
  await fs.writeFile(registryFile, [
    '[[projects]]',
    'name = "Prediction"',
    `folder = ${JSON.stringify(libraryRoot)}`,
    `source_root = ${JSON.stringify(root)}`,
    '[[projects]]',
    'name = "NoSource"',
    `folder = ${JSON.stringify(path.join(root, 'no-source-lib'))}`,
  ].join('\n'));
  const noSourceFile = path.join(root, 'no-source-lib', 'plan', 'plan.locus-map.json');
  await fs.mkdir(path.dirname(noSourceFile), { recursive: true });
  await fs.writeFile(noSourceFile, await saveChainBundle({ ...loaded, model }));

  const registry = await readWorkspaceRegistry(root, registryFile);
  const workspace = await startMapViewer({ registry, distDir, readOnly: true });
  t.after(() => workspace.close({ force: true }));
  const project = await startMapViewer({ libraryRoot: root, sourceRoot: root, distDir, readOnly: true });
  t.after(() => project.close({ force: true }));
  const single = await startMapViewer({ filePath, sourceRoot: root, distDir, readOnly: true });
  t.after(() => single.close({ force: true }));

  const projectClient = createProjectClient({ url: project.url });
  const map = (await projectClient.readCatalog()).documents[0].id;
  const bound = projectClient.document(map);
  const local = createLocalDocumentClient({ url: single.url });
  const sharedUrl = new URL(project.url);
  sharedUrl.hash = '';
  const sharedDocClient = createProjectClient({ url: sharedUrl.href }).document(map);
  const sharedDoc = await sharedDocClient.read();
  assert.equal(sharedDoc.shared, true);
  assert.equal(sharedDoc.linkedMarkdownAvailable, undefined);
  assert.equal(await bound.readOriginalMarkdown('guide', sourcePath), first);
  assert.equal(await local.readOriginalMarkdown('guide', sourcePath), first);
  assert.equal(await sharedDocClient.readOriginalMarkdown('guide', sourcePath), first);

  // Standard local workspace URL /?tab=Prediction redirects to /?project=<id> without #workspace= and reads linked Markdown.
  const wsOrigin = new URL(workspace.url).origin;
  const tabRes = await fetch(`${wsOrigin}/?tab=Prediction`, { redirect: 'manual' });
  assert.equal(tabRes.status, 302);
  const redirectedUrl = new URL(tabRes.headers.get('location'), wsOrigin);
  assert.equal(redirectedUrl.hash, '');
  const tabClient = createProjectClient({ url: redirectedUrl.href }).document(map);
  assert.equal(await tabClient.readOriginalMarkdown('guide', sourcePath), first);

  // Cross-site, cross-port (same-site), and direct-navigation (none) browser fetches are rejected.
  const mdQuery = `${redirectedUrl.origin}/api/original/markdown?project=${encodeURIComponent(redirectedUrl.searchParams.get('project'))}&map=${encodeURIComponent(map)}&file=guide&source=${encodeURIComponent(sourcePath)}`;
  assert.equal((await fetch(mdQuery, { headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
  assert.equal((await fetch(mdQuery, { headers: { 'Sec-Fetch-Site': 'same-site' } })).status, 403);
  assert.equal((await fetch(mdQuery, { headers: { 'Sec-Fetch-Site': 'none' } })).status, 403);
  assert.equal((await fetch(mdQuery, { headers: { 'Sec-Fetch-Site': 'same-origin' } })).status, 200);

  // A project tab without source_root marks linkedMarkdownAvailable: false and refuses disk reads.
  const noSourceRes = await fetch(`${wsOrigin}/?tab=NoSource`, { redirect: 'manual' });
  assert.equal(noSourceRes.status, 302);
  const noSourceClient = createProjectClient({ url: new URL(noSourceRes.headers.get('location'), wsOrigin).href }).document(map);
  const noSourceDoc = await noSourceClient.read();
  assert.equal(noSourceDoc.linkedMarkdownAvailable, false);
  await assert.rejects(noSourceClient.readOriginalMarkdown('guide', sourcePath), /source_root/);

  await fs.writeFile(path.join(root, 'docs', 'other.md'), '# Unassigned');
  await assert.rejects(bound.readOriginalMarkdown('guide', 'docs/other.md'), /unavailable/);
  await assert.rejects(sharedDocClient.readOriginalMarkdown('guide', 'docs/other.md'), /unavailable/);
  await assert.rejects(bound.readOriginalMarkdown('other', sourcePath), /unavailable/);
  await fs.writeFile(original, second);
  assert.equal(await sharedDocClient.readOriginalMarkdown('guide', sourcePath), second);
  await fs.unlink(original);
  await assert.rejects(bound.readOriginalMarkdown('guide', sourcePath), err => (
    err?.code === 'FILE_NOT_FOUND' && /File not found.*unavailable/.test(err.message)
  ));
  const runtimeInfo = await (await fetch(`${wsOrigin}/api/runtime`)).json();
  assert.match(runtimeInfo.appVersion, /^\d+\.\d+\.\d+/);
});

test('originalMaterials reveals reading files, opens declared referenced sources, and enforces symlink, hardlink, and revocation boundaries', {
  skip: process.platform === 'win32' && 'The fixture uses a POSIX executable.',
}, async t => {
  const outer = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'map-sources-')));
  t.after(() => fs.rm(outer, { recursive: true, force: true }));
  const root = path.join(outer, 'repo');
  const outsideFile = path.join(outer, 'outside.md');
  await fs.mkdir(path.join(root, 'docs'), { recursive: true });
  await fs.writeFile(outsideFile, '# Outside');
  const docFile = path.join(root, 'docs', 'direction.md');
  const htmlFile = path.join(root, 'docs', 'summary.html');
  const evFile = path.join(root, 'docs', 'evidence.md');
  const unrefFile = path.join(root, 'docs', 'unreferenced.md');
  const symlinkFile = path.join(root, 'docs', 'link.md');
  const hardlinkFile = path.join(root, 'docs', 'hardlink.md');
  await fs.writeFile(docFile, '# Direction');
  await fs.writeFile(htmlFile, '<!doctype html><p>Summary</p>');
  await fs.writeFile(evFile, '# Evidence');
  await fs.writeFile(unrefFile, '# Unreferenced');
  await fs.symlink(outsideFile, symlinkFile);
  await fs.link(outsideFile, hardlinkFile);

  const binDir = path.join(outer, 'bin');
  await fs.mkdir(binDir, { recursive: true });
  const zedReceipt = path.join(outer, 'zed-receipt');
  const fmReceipt = path.join(outer, 'fm-receipt');
  const stubName = process.platform === 'darwin' ? 'open' : 'xdg-open';
  await fs.writeFile(path.join(binDir, 'zed'), '#!/bin/sh\nprintf "%s" "$2" > "$MAP_TEST_ZED_RECEIPT"\n', { mode: 0o700 });
  await fs.writeFile(path.join(binDir, stubName), '#!/bin/sh\nprintf "%s\\n" "$@" > "$MAP_TEST_FM_RECEIPT"\n', { mode: 0o700 });
  const prev = { PATH: process.env.PATH, z: process.env.MAP_TEST_ZED_RECEIPT, f: process.env.MAP_TEST_FM_RECEIPT };
  process.env.PATH = binDir;
  process.env.MAP_TEST_ZED_RECEIPT = zedReceipt;
  process.env.MAP_TEST_FM_RECEIPT = fmReceipt;
  t.after(() => {
    process.env.PATH = prev.PATH;
    if (prev.z === undefined) delete process.env.MAP_TEST_ZED_RECEIPT; else process.env.MAP_TEST_ZED_RECEIPT = prev.z;
    if (prev.f === undefined) delete process.env.MAP_TEST_FM_RECEIPT; else process.env.MAP_TEST_FM_RECEIPT = prev.f;
  });

  const snapshot = {
    project: 'proj-1',
    map: 'strategy/strategy.locus-map.json',
    bundle: {
      model: {
        nodes: [{
          id: 'goal',
          sources: ['docs/direction.md', 'docs/summary.html', 'docs/missing.md', 'docs/link.md', 'docs/hardlink.md', '../outside.md'],
          evidence: ['ev-used'],
        }],
        edges: [],
        evidence: {
          'ev-used': { state: 'available', source: { type: 'document', path: 'docs/evidence.md' } },
          'ev-unused': { state: 'available', source: { type: 'document', path: 'docs/unreferenced.md' } },
        },
        reading: { files: { primary: { kind: 'markdown', name: 'direction.md', sourcePath: 'docs/direction.md', text: '# Direction', images: {} } } },
      },
    },
  };
  const service = await originalMaterials(root);
  const server = await startOriginalHtmlServer((map, kind, id, source) => service.readHtml(snapshot, kind, id, source));
  t.after(() => server.close());
  const described = await service.describe(snapshot, server, 'Strategy');
  assert.equal(described.originalReveals.primary, 'available');
  assert.equal(described.fileManagerName, process.platform === 'darwin' ? 'Finder' : 'File Manager');
  assert.equal(described.sourceFiles['docs/direction.md'].zed, 'available');
  assert.equal(described.sourceFiles['docs/direction.md'].reveal, 'available');
  assert.equal(described.sourceFiles['docs/evidence.md'].zed, 'available');
  assert.equal(described.sourceFiles['docs/evidence.md'].reveal, 'available');
  assert.equal(described.sourceFiles['docs/unreferenced.md'], undefined, 'unreferenced evidence must not be exposed in sourceFiles');
  assert.equal(described.sourceFiles['../outside.md'], undefined, 'traversal paths must not be exposed in sourceFiles');
  assert.match(described.sourceFiles['docs/missing.md'].zed, /unavailable/);
  assert.match(described.sourceFiles['docs/link.md'].zed, /unavailable/);
  assert.match(described.sourceFiles['docs/hardlink.md'].zed, /unavailable/);
  assert.equal(typeof described.originalHtmlUrls['source:docs/summary.html'], 'string');
  assert.equal(await (await fetch(described.originalHtmlUrls['source:docs/summary.html'])).text(), '<!doctype html><p>Summary</p>');

  // Shared-link description omits host action capabilities and file probes while keeping read-only sandboxed HTML URLs.
  const publicDescribed = await service.describe(snapshot, server, 'Strategy', { includeHostActions: false });
  assert.equal(publicDescribed.originals, undefined);
  assert.equal(publicDescribed.originalReveals, undefined);
  assert.equal(publicDescribed.sourceFiles, undefined);
  assert.equal(publicDescribed.fileManagerName, undefined);
  assert.equal(typeof publicDescribed.originalHtmlUrls['source:docs/summary.html'], 'string');

  assert.equal((await service.open(snapshot, 'primary', 'docs/direction.md', { mode: 'reveal' })).opened, true);
  const expectedFm = process.platform === 'darwin' ? `-R\n${docFile}\n` : `${path.dirname(docFile)}\n`;
  assert.equal(await fs.readFile(fmReceipt, 'utf8'), expectedFm);

  assert.equal((await service.openSource(snapshot, 'docs/direction.md', { mode: 'zed' })).opened, true);
  assert.equal(await fs.readFile(zedReceipt, 'utf8'), docFile);

  assert.equal((await service.openSource(snapshot, 'docs/direction.md', { mode: 'reveal' })).opened, true);
  assert.equal(await fs.readFile(fmReceipt, 'utf8'), expectedFm);

  assert.equal((await service.openSource(snapshot, 'docs/evidence.md', { mode: 'zed' })).opened, true);
  assert.equal(await fs.readFile(zedReceipt, 'utf8'), evFile);

  // Undeclared, unreferenced, symlinked, hardlinked, and traversal files are refused.
  await fs.writeFile(path.join(root, 'secret.txt'), 'nope');
  for (const blocked of ['secret.txt', 'docs/unreferenced.md', 'docs/link.md', 'docs/hardlink.md', '../outside.md']) {
    assert.match((await service.openSource(snapshot, blocked, { mode: 'zed' })).reason, /unavailable/, `expected zed refusal for ${blocked}`);
    assert.match((await service.openSource(snapshot, blocked, { mode: 'reveal' })).reason, /unavailable/, `expected reveal refusal for ${blocked}`);
  }

  // Removing the last node reference revokes openSource for that evidence record too.
  snapshot.bundle.model.nodes[0].evidence = [];
  assert.match((await service.openSource(snapshot, 'docs/evidence.md', { mode: 'zed' })).reason, /unavailable/);
});

test('openSource admits declared citations beyond the 512 eager describe cap while keeping describe bounded', {
  skip: process.platform === 'win32' && 'The fixture uses a POSIX executable.',
}, async t => {
  const outer = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'map-sources-512-')));
  t.after(() => fs.rm(outer, { recursive: true, force: true }));
  const root = path.join(outer, 'repo');
  await fs.mkdir(path.join(root, 'docs'), { recursive: true });
  const tailRel = 'docs/source-520.md';
  const tailFile = path.join(root, tailRel);
  await fs.writeFile(tailFile, '# Source 520');

  const binDir = path.join(outer, 'bin');
  await fs.mkdir(binDir, { recursive: true });
  const zedReceipt = path.join(outer, 'zed-receipt');
  const fmReceipt = path.join(outer, 'fm-receipt');
  const stubName = process.platform === 'darwin' ? 'open' : 'xdg-open';
  await fs.writeFile(path.join(binDir, 'zed'), '#!/bin/sh\nprintf "%s" "$2" > "$MAP_TEST_ZED_RECEIPT"\n', { mode: 0o700 });
  await fs.writeFile(path.join(binDir, stubName), '#!/bin/sh\nprintf "%s\\n" "$@" > "$MAP_TEST_FM_RECEIPT"\n', { mode: 0o700 });
  const prev = { PATH: process.env.PATH, z: process.env.MAP_TEST_ZED_RECEIPT, f: process.env.MAP_TEST_FM_RECEIPT };
  process.env.PATH = binDir;
  process.env.MAP_TEST_ZED_RECEIPT = zedReceipt;
  process.env.MAP_TEST_FM_RECEIPT = fmReceipt;
  t.after(() => {
    process.env.PATH = prev.PATH;
    if (prev.z === undefined) delete process.env.MAP_TEST_ZED_RECEIPT; else process.env.MAP_TEST_ZED_RECEIPT = prev.z;
    if (prev.f === undefined) delete process.env.MAP_TEST_FM_RECEIPT; else process.env.MAP_TEST_FM_RECEIPT = prev.f;
  });

  const manySources = Array.from({ length: 525 }, (_, i) => `docs/source-${i}.md`);
  const snapshot = {
    bundle: {
      model: {
        nodes: [{ id: 'goal', sources: manySources, evidence: [] }],
        edges: [],
      },
    },
  };
  const service = await originalMaterials(root);
  const described = await service.describe(snapshot);
  assert.equal(Object.keys(described.sourceFiles).length, 512, 'describe must keep eager source probes capped at 512');
  assert.equal(described.sourceFiles[tailRel], undefined);
  assert.deepEqual(described.sourceActions, { zed: 'available', reveal: 'available' });
  const sharedDescribed = await service.describe(snapshot, null, 'demo', { includeHostActions: false });
  assert.equal(sharedDescribed.sourceActions, undefined);

  assert.equal((await service.openSource(snapshot, tailRel, { mode: 'zed' })).opened, true);
  assert.equal(await fs.readFile(zedReceipt, 'utf8'), tailFile);
  assert.equal((await service.openSource(snapshot, tailRel, { mode: 'reveal' })).opened, true);
  const expectedFm = process.platform === 'darwin' ? `-R\n${tailFile}\n` : `${path.dirname(tailFile)}\n`;
  assert.equal(await fs.readFile(fmReceipt, 'utf8'), expectedFm);
  assert.match((await service.openSource(snapshot, 'docs/undeclared.md', { mode: 'zed' })).reason, /unavailable/);
});

test('originalMaterials resolves line-range citations consistently across describe, openSource, and HTML links', {
  skip: process.platform === 'win32' && 'The fixture uses a POSIX executable.',
}, async t => {
  const outer = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'map-sources-range-')));
  t.after(() => fs.rm(outer, { recursive: true, force: true }));
  const root = path.join(outer, 'repo');
  await fs.mkdir(path.join(root, 'docs'), { recursive: true });
  await fs.mkdir(path.join(root, 'src', 'authoring'), { recursive: true });
  await fs.mkdir(path.join(root, 'reports'), { recursive: true });
  const plainFile = path.join(root, 'docs', 'plain.md');
  const rangeFile = path.join(root, 'src', 'authoring', 'buildDiagram.mjs');
  const htmlFile = path.join(root, 'reports', 'summary.html');
  await fs.writeFile(plainFile, '# Plain');
  await fs.writeFile(rangeFile, 'export const build = true;\n');
  await fs.writeFile(htmlFile, '<!doctype html><p>Summary</p>');

  const binDir = path.join(outer, 'bin');
  await fs.mkdir(binDir, { recursive: true });
  const zedReceipt = path.join(outer, 'zed-receipt');
  const fmReceipt = path.join(outer, 'fm-receipt');
  const stubName = process.platform === 'darwin' ? 'open' : 'xdg-open';
  await fs.writeFile(path.join(binDir, 'zed'), '#!/bin/sh\nprintf "%s" "$2" > "$MAP_TEST_ZED_RECEIPT"\n', { mode: 0o700 });
  await fs.writeFile(path.join(binDir, stubName), '#!/bin/sh\nprintf "%s\\n" "$@" > "$MAP_TEST_FM_RECEIPT"\n', { mode: 0o700 });
  const prev = { PATH: process.env.PATH, z: process.env.MAP_TEST_ZED_RECEIPT, f: process.env.MAP_TEST_FM_RECEIPT };
  process.env.PATH = binDir;
  process.env.MAP_TEST_ZED_RECEIPT = zedReceipt;
  process.env.MAP_TEST_FM_RECEIPT = fmReceipt;
  t.after(() => {
    process.env.PATH = prev.PATH;
    if (prev.z === undefined) delete process.env.MAP_TEST_ZED_RECEIPT; else process.env.MAP_TEST_ZED_RECEIPT = prev.z;
    if (prev.f === undefined) delete process.env.MAP_TEST_FM_RECEIPT; else process.env.MAP_TEST_FM_RECEIPT = prev.f;
  });

  const snapshot = {
    project: 'proj-range',
    map: 'overview/overview.locus-map.json',
    bundle: {
      model: {
        nodes: [{
          id: 'author',
          sources: [
            'docs/plain.md',
            'src/authoring/buildDiagram.mjs:60-82',
            'reports/summary.html:10-20',
          ],
          evidence: [],
        }],
        edges: [],
      },
    },
  };
  const service = await originalMaterials(root);
  const htmlServer = await startOriginalHtmlServer((_map, kind, id, sourcePath) =>
    service.readHtml(snapshot, kind, id, sourcePath));
  t.after(() => htmlServer.close());

  const described = await service.describe(snapshot, htmlServer, 'demo');
  assert.deepEqual(described.sourceFiles['docs/plain.md'], { zed: 'available', reveal: 'available' });
  assert.deepEqual(described.sourceFiles['src/authoring/buildDiagram.mjs'], { zed: 'available', reveal: 'available' });
  assert.deepEqual(described.sourceFiles['reports/summary.html'], { zed: 'available', reveal: 'available' });
  assert.equal(described.sourceFiles['src/authoring/buildDiagram.mjs:60-82'], undefined);
  assert.ok(described.originalHtmlUrls['source:reports/summary.html']);
  assert.equal(await (await fetch(described.originalHtmlUrls['source:reports/summary.html'])).text(), '<!doctype html><p>Summary</p>');

  // Opening/revealing by base path and by full line-range citation both target the underlying file.
  assert.equal((await service.openSource(snapshot, 'src/authoring/buildDiagram.mjs', { mode: 'zed' })).opened, true);
  assert.equal(await fs.readFile(zedReceipt, 'utf8'), rangeFile);
  assert.equal((await service.openSource(snapshot, 'src/authoring/buildDiagram.mjs:60-82', { mode: 'reveal' })).opened, true);
  const expectedFm = process.platform === 'darwin' ? `-R\n${rangeFile}\n` : `${path.dirname(rangeFile)}\n`;
  assert.equal(await fs.readFile(fmReceipt, 'utf8'), expectedFm);

  // Invalid ranges, URLs, absolute paths, and undeclared files remain rejected.
  for (const bad of [
    'src/authoring/buildDiagram.mjs:82-60',
    'https://example.com/buildDiagram.mjs',
    '/etc/passwd',
    '../outside.md:1-5',
    'docs/undeclared.md:1-2',
  ]) {
    assert.match((await service.openSource(snapshot, bad, { mode: 'zed' })).reason, /unavailable/);
  }
});

test('originalMaterials refuses symlink-parent oracles and reports SOURCE_ROOT_UNAVAILABLE when root disappears or is swapped', {
  skip: process.platform === 'win32' && 'The fixture uses POSIX symlinks.',
}, async t => {
  const outer = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'map-root-swap-')));
  t.after(() => fs.rm(outer, { recursive: true, force: true }));
  const root = path.join(outer, 'repo');
  const outside = path.join(outer, 'outside');
  await fs.mkdir(path.join(root, 'docs'), { recursive: true });
  await fs.mkdir(outside, { recursive: true });
  await fs.symlink(outside, path.join(root, 'linked-dir'));
  await fs.symlink(path.join(outside, 'does-not-exist.md'), path.join(root, 'docs', 'dangling.md'));
  await fs.writeFile(path.join(root, 'docs', 'real.md'), '# Real');

  const snapshot = {
    bundle: {
      model: {
        reading: {
          files: {
            viaLinkDir: { kind: 'original', sourcePath: 'linked-dir/missing.md' },
            dangling: { kind: 'original', sourcePath: 'docs/dangling.md' },
            real: { kind: 'original', sourcePath: 'docs/real.md' },
            missing: { kind: 'original', sourcePath: 'docs/missing.md' },
          },
        },
      },
    },
  };

  const service = await originalMaterials(root);

  // Genuine missing file inside regular parents reports FILE_NOT_FOUND.
  const genuineMissing = await service.readMarkdown(snapshot, 'missing', 'docs/missing.md');
  assert.equal(genuineMissing.code, 'FILE_NOT_FOUND');

  // Missing file through a symlinked directory and dangling symlinks never leak FILE_NOT_FOUND.
  const viaLink = await service.readMarkdown(snapshot, 'viaLinkDir', 'linked-dir/missing.md');
  assert.equal(viaLink.code, undefined);
  assert.match(viaLink.reason, /unavailable/);
  const dangling = await service.readMarkdown(snapshot, 'dangling', 'docs/dangling.md');
  assert.equal(dangling.code, undefined);
  assert.match(dangling.reason, /unavailable/);

  // Swapping source_root for a symlink to an outside directory fails closed with SOURCE_ROOT_UNAVAILABLE.
  await fs.rm(root, { recursive: true, force: true });
  await fs.symlink(outside, root);
  const swappedRead = await service.readMarkdown(snapshot, 'real', 'docs/real.md');
  assert.equal(swappedRead.code, 'SOURCE_ROOT_UNAVAILABLE');
  const swappedDescribe = await service.describe(snapshot);
  assert.match(swappedDescribe.originals.real, /source root is unavailable/i);

  // Deleting source_root entirely also reports SOURCE_ROOT_UNAVAILABLE, not FILE_NOT_FOUND.
  await fs.unlink(root);
  const deletedRead = await service.readMarkdown(snapshot, 'real', 'docs/real.md');
  assert.equal(deletedRead.code, 'SOURCE_ROOT_UNAVAILABLE');
});
