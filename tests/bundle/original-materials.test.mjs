import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  ORIGINAL_HTML_CSP,
  ORIGINAL_HTML_FRAME_PREFIX,
  ORIGINAL_HTML_PREFIX,
  createOriginalHtmlHandler,
  originalHtmlCsp,
  originalHtmlShellCsp,
  projectSlug,
  startOriginalHtmlServer,
} from '../../scripts/lib/original-html-server.mjs';
import { originalMaterials } from '../../scripts/lib/original-materials.mjs';
import { startMapViewer } from '../../scripts/lib/map-viewer-server.mjs';
import { readWorkspaceRegistry } from '../../scripts/lib/project-registry.mjs';
import { readDetailsFiles, readInlineMaterials } from '../../src/authoring/readDetailsFiles.mjs';
import { loadChainBundle, saveChainBundle } from '../../src/bundle/chain.js';
import { BUNDLE_LIMITS } from '../../src/bundle/safety.js';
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

test('only packaged paths relative to the active document match their original, even with identical suffixes', async t => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'map-original-path-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const documentPath = path.join(root, '.locus-map', 'plan', 'plan.locus-map.json');
  const note = { kind: 'markdown', name: 'summary.md', text: 'Summary', images: {} };
  const files = {
    same: { ...note, sourcePath: '.locus-map/plan/summary.md' },
    docs: { ...note, sourcePath: 'docs/summary.md' },
    sibling: { ...note, sourcePath: '.locus-map/other/summary.md' },
    nested: { ...note, name: 'team/summary.md', sourcePath: '.locus-map/plan/team/summary.md' },
    offline: note,
    linked: { kind: 'original', sourcePath: '.locus-map/plan/live.md' },
  };
  const bundle = { model: { reading: { files } } };
  const service = await originalMaterials(root);
  for (const snapshot of [{ bundle, documentPath }, { bundle, path: documentPath }]) {
    const description = await service.describe(snapshot);
    assert.deepEqual(description.colocatedMaterialIds, ['same', 'nested']);
  }
  const nonDirectory = path.join(root, 'file.txt');
  await fs.writeFile(nonDirectory, 'Not a source directory');
  for (const unavailable of [await originalMaterials(nonDirectory), await originalMaterials(root, 'replaced')]) {
    const description = await unavailable.describe({ bundle, documentPath });
    assert.equal(description.colocatedMaterialIds, undefined);
    assert.match(description.originals.same, /source root is unavailable/i);
  }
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
  const { originalHtmlUrls, originalHtmlFrameUrls } = await service.describe(snapshot, server, 'Prediction Strategy');
  assert.deepEqual((await service.describe(snapshot, server, 'Prediction Strategy')).originalHtmlUrls, originalHtmlUrls);
  assert.deepEqual((await service.describe(snapshot, server, 'Prediction Strategy')).originalHtmlFrameUrls, originalHtmlFrameUrls);
  assert.equal(projectSlug('Prediction Strategy'), 'prediction-strategy');
  for (const key of ['file:embedded', 'file:original', `source:${relPath}`, 'evidence:ev1']) {
    const url = originalHtmlUrls[key];
    const frameUrl = originalHtmlFrameUrls[key];
    assert.ok(url, `expected shell URL for ${key}`);
    assert.ok(frameUrl, `expected frame URL for ${key}`);
    const parsed = new URL(url);
    const parsedFrame = new URL(frameUrl);
    assert.equal(parsed.pathname, `${ORIGINAL_HTML_PREFIX}/prediction-strategy/${relPath}`);
    assert.equal(parsedFrame.pathname, `${ORIGINAL_HTML_FRAME_PREFIX}/prediction-strategy/${relPath}`);
    assert.deepEqual([...parsed.searchParams.keys()], ['t']);

    const shellResponse = await fetch(url);
    assert.equal(shellResponse.status, 200);
    const shellBody = await shellResponse.text();
    assert.match(shellBody, /<title>Measurements<\/title>/);
    assert.match(shellBody, /sandbox="allow-scripts" referrerpolicy="no-referrer"/);
    assert.ok(shellBody.includes(`src="${parsedFrame.pathname}${parsedFrame.search}"`));
    assert.equal(shellResponse.headers.get('content-security-policy'), originalHtmlShellCsp(parsed.origin));
    assert.equal(shellResponse.headers.get('x-frame-options'), 'DENY');
    assert.equal(shellResponse.headers.get('cross-origin-opener-policy'), 'same-origin');
    assert.equal(shellResponse.headers.get('cross-origin-resource-policy'), 'same-origin');
    assert.equal(shellResponse.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(shellResponse.headers.get('cache-control'), 'no-store');
    assert.equal(shellResponse.headers.get('x-content-type-options'), 'nosniff');

    const frameHeaders = { 'Sec-Fetch-Dest': 'iframe', 'Sec-Fetch-Site': 'same-origin' };
    const frameResponse = await fetch(frameUrl, { headers: frameHeaders });
    assert.equal(frameResponse.status, 200);
    assert.equal(await frameResponse.text(), text);
    assert.equal(frameResponse.headers.get('content-security-policy'), originalHtmlCsp("'self'"));
    assert.equal(frameResponse.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.equal(frameResponse.headers.get('cross-origin-opener-policy'), 'same-origin');
    assert.equal(frameResponse.headers.get('cross-origin-resource-policy'), 'same-origin');
    assert.equal(frameResponse.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(frameResponse.headers.get('cache-control'), 'no-store');
    assert.equal(frameResponse.headers.get('x-content-type-options'), 'nosniff');
    // Missing required Sec-Fetch-* headers on /html-frame/ must fail with 404.
    assert.equal((await fetch(frameUrl)).status, 404);
  }

  // Replaying a shell token on /html-frame/ or a frame token on /html/ must fail with 404.
  const frameHeaders = { 'Sec-Fetch-Dest': 'iframe', 'Sec-Fetch-Site': 'same-origin' };
  const validUrl = new URL(originalHtmlUrls['file:embedded']);
  const validFrameUrl = new URL(originalHtmlFrameUrls['file:embedded']);
  const shellTokOnFrame = new URL(validFrameUrl.href);
  shellTokOnFrame.searchParams.set('t', validUrl.searchParams.get('t'));
  assert.equal((await fetch(shellTokOnFrame, { headers: frameHeaders })).status, 404);
  const frameTokOnShell = new URL(validUrl.href);
  frameTokOnShell.searchParams.set('t', validFrameUrl.searchParams.get('t'));
  assert.equal((await fetch(frameTokOnShell)).status, 404);

  // Tampered path, slug, token, query, method, or Host must fail with 404.
  const tamperedSlug = new URL(validUrl.href);
  tamperedSlug.pathname = `${ORIGINAL_HTML_PREFIX}/other-project/${relPath}`;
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
  assert.equal((await fetch(validFrameUrl, { method: 'POST' })).status, 404);

  // Encoded traversal, missing prefix, and wrong Host over raw HTTP must fail with 404.
  const rawRequest = (rawPath, hostHeader = validUrl.host) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: server.port, method: 'GET', path: rawPath, headers: { Host: hostHeader } }, res => {
      let body = '';
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.on('error', reject);
    req.end();
  });
  assert.equal((await rawRequest(`/prediction-strategy/${relPath}?t=${tok}`)).status, 404);
  assert.equal((await rawRequest(`/html/prediction-strategy/${relPath}?t=${tok}`, `localhost:${server.port}`)).status, 404);
  assert.equal((await rawRequest(`/html/prediction-strategy/%2e%2e/${relPath}?t=${tok}`)).status, 404);
  assert.equal((await rawRequest(`/html/prediction-strategy/a%2fb.html?t=${tok}`)).status, 404);
  assert.equal((await rawRequest(`/html/prediction-strategy/a%5cb.html?t=${tok}`)).status, 404);
  assert.equal((await rawRequest(`/html/prediction-strategy/a%25.html?t=${tok}`)).status, 404);

  // A late description from the previous document cannot invalidate a URL
  // already sent for the current, still assigned original.
  await service.describe({ ...snapshot, bundle: { model: { reading: { files: {} } } } }, server, 'Prediction Strategy');
  assert.equal(await (await fetch(originalHtmlFrameUrls['file:embedded'], { headers: frameHeaders })).text(), text);
  delete files.embedded;
  const revoked = await fetch(originalHtmlUrls['file:embedded']);
  assert.equal(revoked.status, 404, 'removing a saved assignment revokes shell route');
  assert.equal((await fetch(originalHtmlFrameUrls['file:embedded'], { headers: frameHeaders })).status, 404, 'removing a saved assignment revokes frame route');
  assert.equal(await revoked.text(), 'This original HTML file is no longer available.');

  // Removing the last node/edge reference to an evidence record revokes its HTML URL even while the record stays in model.evidence.
  snapshot.bundle.model.nodes[0].sources = [];
  assert.equal((await fetch(originalHtmlUrls[`source:${relPath}`])).status, 404);
  assert.equal((await fetch(originalHtmlFrameUrls[`source:${relPath}`], { headers: frameHeaders })).status, 404);
  snapshot.bundle.model.nodes[0].evidence = [];
  assert.equal((await fetch(originalHtmlUrls['evidence:ev1'])).status, 404, 'removing last node/edge reference revokes evidence HTML URL');
  assert.equal((await fetch(originalHtmlFrameUrls['evidence:ev1'], { headers: frameHeaders })).status, 404);

  const refreshed = await service.describe(snapshot, server, 'Prediction Strategy');
  assert.deepEqual(Object.keys(refreshed.originalHtmlUrls), ['file:original']);
  assert.equal(await (await fetch(refreshed.originalHtmlFrameUrls['file:original'], { headers: frameHeaders })).text(), text);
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

  const { originalHtmlUrls, originalHtmlFrameUrls } = await service.describe(snapshot, server, 'Namespace');
  assert.ok(originalHtmlUrls['file:evidence:summary']);
  assert.ok(originalHtmlUrls['evidence:summary']);
  assert.ok(originalHtmlUrls[`file:source:${fileC}`]);
  assert.ok(originalHtmlUrls[`source:${fileC}`]);
  assert.notEqual(originalHtmlUrls['file:evidence:summary'], originalHtmlUrls['evidence:summary']);

  const frameHeaders = { 'Sec-Fetch-Dest': 'iframe', 'Sec-Fetch-Site': 'same-origin' };
  assert.equal(await (await fetch(originalHtmlFrameUrls['file:evidence:summary'], { headers: frameHeaders })).text(), '<!doctype html><p>READING-FILE</p>');
  assert.equal(await (await fetch(originalHtmlFrameUrls['evidence:summary'], { headers: frameHeaders })).text(), '<!doctype html><p>EVIDENCE-FILE</p>');
  assert.equal(await (await fetch(originalHtmlFrameUrls[`file:source:${fileC}`], { headers: frameHeaders })).text(), '<!doctype html><p>READING-FILE</p>');
  assert.equal(await (await fetch(originalHtmlFrameUrls[`source:${fileC}`], { headers: frameHeaders })).text(), '<!doctype html><p>CITED-SOURCE</p>');

  // Removing the reading file revokes only file:evidence:summary, leaving evidence:summary active.
  delete snapshot.bundle.model.reading.files['evidence:summary'];
  assert.equal((await fetch(originalHtmlUrls['file:evidence:summary'])).status, 404);
  assert.equal((await fetch(originalHtmlFrameUrls['file:evidence:summary'], { headers: frameHeaders })).status, 404);
  assert.equal((await fetch(originalHtmlUrls['evidence:summary'])).status, 200);
  assert.equal((await fetch(originalHtmlFrameUrls['evidence:summary'], { headers: frameHeaders })).status, 200);
});

test('multi-project HTML URLs distinguish tabs with identical relative paths on the single viewer port', async t => {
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

  const registry = await readWorkspaceRegistry(alphaRoot, registryFile);
  const viewer = await startMapViewer({ registry, port: basePort, distDir });
  t.after(() => viewer.close({ force: true }));
  const viewerUrl = new URL(viewer.url);
  assert.equal(Number(viewerUrl.port), basePort);
  assert.equal(viewer.htmlPort, basePort);
  const runtimeInfo = await (await fetch(`${viewerUrl.origin}/api/runtime`)).json();
  assert.equal(runtimeInfo.htmlPort, basePort);

  const workspaceToken = new URLSearchParams(viewerUrl.hash.slice(1)).get('workspace');
  const projectsRes = await (await fetch(`${viewerUrl.origin}/api/projects`, {
    headers: { 'X-Locus-Workspace': workspaceToken },
  })).json();
  const alpha = projectsRes.projects.find(item => item.name === 'Alpha');
  const beta = projectsRes.projects.find(item => item.name === 'Beta');

  const alphaDoc = await (await fetch(`${viewerUrl.origin}/api/project/document?project=${alpha.id}&map=${encodeURIComponent('plan/plan.locus-map.json')}`)).json();
  const betaDoc = await (await fetch(`${viewerUrl.origin}/api/project/document?project=${beta.id}&map=${encodeURIComponent('plan/plan.locus-map.json')}`)).json();

  assert.ok(alphaDoc.originalHtmlUrls['file:r1'].startsWith(`${ORIGINAL_HTML_PREFIX}/alpha/`));
  assert.ok(betaDoc.originalHtmlUrls['file:r1'].startsWith(`${ORIGINAL_HTML_PREFIX}/beta/`));
  assert.ok(alphaDoc.originalHtmlFrameUrls['file:r1'].startsWith(`${ORIGINAL_HTML_FRAME_PREFIX}/alpha/`));
  assert.ok(betaDoc.originalHtmlFrameUrls['file:r1'].startsWith(`${ORIGINAL_HTML_FRAME_PREFIX}/beta/`));
  const alphaHtmlUrl = new URL(alphaDoc.originalHtmlUrls['file:r1'], viewerUrl.origin);
  const betaHtmlUrl = new URL(betaDoc.originalHtmlUrls['file:r1'], viewerUrl.origin);
  const alphaFrameUrl = new URL(alphaDoc.originalHtmlFrameUrls['file:r1'], viewerUrl.origin);
  const betaFrameUrl = new URL(betaDoc.originalHtmlFrameUrls['file:r1'], viewerUrl.origin);
  assert.equal(alphaHtmlUrl.port, String(basePort));
  assert.equal(betaHtmlUrl.port, String(basePort));
  assert.equal(alphaHtmlUrl.pathname, `${ORIGINAL_HTML_PREFIX}/alpha/${sharedRel}`);
  assert.equal(betaHtmlUrl.pathname, `${ORIGINAL_HTML_PREFIX}/beta/${sharedRel}`);
  const frameHeaders = { 'Sec-Fetch-Dest': 'iframe', 'Sec-Fetch-Site': 'same-origin' };
  assert.equal(await (await fetch(alphaFrameUrl, { headers: frameHeaders })).text(), '<!doctype html><p>ALPHA-HTML</p>');
  assert.equal(await (await fetch(betaFrameUrl, { headers: frameHeaders })).text(), '<!doctype html><p>BETA-HTML</p>');

  // Replaying Alpha's token on Beta's path fails with 404.
  const crossReplay = new URL(betaHtmlUrl.href);
  crossReplay.searchParams.set('t', alphaHtmlUrl.searchParams.get('t'));
  assert.equal((await fetch(crossReplay)).status, 404);

  // Isolated launch with --port 0 reports htmlPort equal to the viewer's bound port.
  const isolated = await startMapViewer({ libraryRoot: alphaRoot, sourceRoot: alphaRoot, port: 0, distDir });
  t.after(() => isolated.close({ force: true }));
  assert.equal(isolated.htmlPort, Number(new URL(isolated.url).port));

  // Invalid htmlPort arguments remain rejected for backwards compatibility.
  await assert.rejects(
    startMapViewer({ libraryRoot: alphaRoot, sourceRoot: alphaRoot, port: 0, htmlPort: 70000, distDir }),
    { code: 'INVALID_PATH' },
  );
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
  assert.equal(described.sourceFiles['docs/direction.md'].editor, 'available');
  assert.equal(described.sourceFiles['docs/direction.md'].reveal, 'available');
  assert.equal(described.sourceFiles['docs/evidence.md'].editor, 'available');
  assert.equal(described.sourceFiles['docs/evidence.md'].reveal, 'available');
  assert.equal(described.sourceFiles['docs/unreferenced.md'], undefined, 'unreferenced evidence must not be exposed in sourceFiles');
  assert.equal(described.sourceFiles['../outside.md'], undefined, 'traversal paths must not be exposed in sourceFiles');
  assert.match(described.sourceFiles['docs/missing.md'].editor, /unavailable/);
  assert.match(described.sourceFiles['docs/link.md'].editor, /unavailable/);
  assert.match(described.sourceFiles['docs/hardlink.md'].editor, /unavailable/);
  assert.equal(typeof described.originalHtmlUrls['source:docs/summary.html'], 'string');
  assert.equal(await (await fetch(described.originalHtmlFrameUrls['source:docs/summary.html'], {
    headers: { 'Sec-Fetch-Dest': 'iframe', 'Sec-Fetch-Site': 'same-origin' },
  })).text(), '<!doctype html><p>Summary</p>');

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
  assert.deepEqual(described.sourceActions, { editor: 'available', reveal: 'available' });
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
  assert.deepEqual(described.sourceFiles['docs/plain.md'], { editor: 'available', reveal: 'available' });
  assert.deepEqual(described.sourceFiles['src/authoring/buildDiagram.mjs'], { editor: 'available', reveal: 'available' });
  assert.deepEqual(described.sourceFiles['reports/summary.html'], { editor: 'available', reveal: 'available' });
  assert.equal(described.sourceFiles['src/authoring/buildDiagram.mjs:60-82'], undefined);
  assert.ok(described.originalHtmlUrls['source:reports/summary.html']);
  assert.equal(await (await fetch(described.originalHtmlFrameUrls['source:reports/summary.html'], {
    headers: { 'Sec-Fetch-Dest': 'iframe', 'Sec-Fetch-Site': 'same-origin' },
  })).text(), '<!doctype html><p>Summary</p>');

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

test('single-port viewer serves interactive sandboxed /html responses and path-scoped parent frame-src CSP', async t => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'map-single-port-html-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const distDir = path.join(root, 'dist');
  const repo = path.join(root, 'repo');
  await fs.mkdir(distDir, { recursive: true });
  await fs.mkdir(path.join(repo, 'reports'), { recursive: true });
  await fs.writeFile(path.join(distDir, 'index.html'), '<!doctype html><title>Viewer</title>');
  await fs.writeFile(path.join(distDir, 'app.js'), 'console.log("viewer");\n');
  const interactiveHtml = '<!doctype html><div id="chart"></div><script>document.getElementById("chart").textContent="ok";</script>';
  await fs.writeFile(path.join(repo, 'reports', 'dashboard.html'), interactiveHtml);

  const loaded = await loadChainBundle(await documentText());
  const firstNodeId = loaded.model.nodes[0].id;
  const docPath = path.join(repo, 'map.locus-map.json');
  await fs.writeFile(docPath, await saveChainBundle({
    model: {
      ...loaded.model,
      reading: {
        files: { dash: { kind: 'original', sourcePath: 'reports/dashboard.html' } },
        items: { [firstNodeId]: ['dash'] },
      },
    },
    chain: loaded.chain,
    scenes: loaded.scenes,
    assets: loaded.assets,
  }));

  const viewer = await startMapViewer({ filePath: docPath, sourceRoot: repo, readOnly: true, distDir });
  t.after(() => viewer.close({ force: true }));
  const viewerUrl = new URL(viewer.url);
  assert.equal(viewer.htmlPort, Number(viewerUrl.port));
  const runtime = await (await fetch(`${viewerUrl.origin}/api/runtime`)).json();
  assert.equal(runtime.htmlPort, Number(viewerUrl.port));

  // Parent index.html gets path-scoped frame-src CSP pointing strictly to /html-frame/ without restricting script/style/worker.
  const expectedParentCsp = `frame-src ${viewerUrl.origin}${ORIGINAL_HTML_FRAME_PREFIX}/;`;
  for (const pathname of ['/', '/index.html']) {
    const res = await fetch(`${viewerUrl.origin}${pathname}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-security-policy'), expectedParentCsp);
  }
  const jsAsset = await fetch(`${viewerUrl.origin}/app.js`);
  assert.equal(jsAsset.status, 200);
  assert.equal(jsAsset.headers.get('content-security-policy'), null);

  // Requesting index.html via Host: localhost:<port> scopes frame-src to http://localhost:<port>/html-frame/.
  const rawHttp = (reqPath, { method = 'GET', headers = {} } = {}) => new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1',
      port: Number(viewerUrl.port),
      method,
      path: reqPath,
      headers: { Host: viewerUrl.host, ...headers },
    }, res => {
      let body = '';
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
  const localhostIndex = await rawHttp('/', { headers: { Host: `localhost:${viewerUrl.port}` } });
  assert.equal(localhostIndex.status, 200);
  assert.equal(localhostIndex.headers['content-security-policy'], `frame-src http://localhost:${viewerUrl.port}${ORIGINAL_HTML_FRAME_PREFIX}/;`);

  // Fetch /html/... wrapper shell and /html-frame/... sandboxed payload; verify CSP, Origin, and Sec-Fetch-* gates.
  const doc = await (await fetch(`${viewerUrl.origin}/api/document?document=${encodeURIComponent(docPath)}`)).json();
  const relShellHref = doc.originalHtmlUrls['file:dash'];
  const relFrameHref = doc.originalHtmlFrameUrls['file:dash'];
  assert.ok(relShellHref.startsWith('/html/repo/reports/dashboard.html?t='));
  assert.ok(relFrameHref.startsWith('/html-frame/repo/reports/dashboard.html?t='));

  const expectedSandboxCsp = "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; worker-src blob:; connect-src 'none'; media-src 'none'; object-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";
  assert.equal(ORIGINAL_HTML_CSP, expectedSandboxCsp);

  // Wrapper shell (/html/) serves zero-JS HTML constrained to frame-src <origin>/html-frame/.
  for (const extraHeaders of [
    {},
    { 'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-Dest': 'document' },
    { 'Sec-Fetch-Site': 'none', 'Sec-Fetch-Dest': 'document' },
    { Host: `LOCALHOST:${viewerUrl.port}` },
  ]) {
    const res = await rawHttp(relShellHref, { headers: extraHeaders });
    const reqOrigin = extraHeaders.Host ? `http://${extraHeaders.Host.toLowerCase()}` : viewerUrl.origin;
    assert.equal(res.status, 200);
    assert.equal(res.headers['content-type'], 'text/html; charset=utf-8');
    assert.equal(res.headers['content-security-policy'], originalHtmlShellCsp(reqOrigin));
    assert.equal(res.headers['x-frame-options'], 'DENY');
    assert.equal(res.headers['cross-origin-opener-policy'], 'same-origin');
    assert.equal(res.headers['cross-origin-resource-policy'], 'same-origin');
    assert.equal(res.headers['referrer-policy'], 'no-referrer');
    assert.equal(res.headers['cache-control'], 'no-store');
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.ok(res.body.includes(`src="${relFrameHref}"`));
    assert.ok(res.body.includes('sandbox="allow-scripts" referrerpolicy="no-referrer"'));
    assert.ok(!res.body.includes('<script'));
  }

  // Frame payload (/html-frame/) serves raw HTML inside opaque sandbox strictly for same-origin iframe requests.
  for (const extraHeaders of [
    { 'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-Dest': 'iframe' },
    { Origin: 'null', 'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-Dest': 'iframe' },
    { Host: `LOCALHOST:${viewerUrl.port}`, 'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-Dest': 'iframe' },
  ]) {
    const res = await rawHttp(relFrameHref, { headers: extraHeaders });
    assert.equal(res.status, 200);
    assert.equal(res.body, interactiveHtml);
    assert.equal(res.headers['content-type'], 'text/html; charset=utf-8');
    assert.equal(res.headers['content-security-policy'], expectedSandboxCsp);
    assert.equal(res.headers['x-frame-options'], 'SAMEORIGIN');
    assert.equal(res.headers['cross-origin-opener-policy'], 'same-origin');
    assert.equal(res.headers['cross-origin-resource-policy'], 'same-origin');
    assert.equal(res.headers['referrer-policy'], 'no-referrer');
    assert.equal(res.headers['cache-control'], 'no-store');
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
  }

  // Foreign Origin, cross-site/same-site Sec-Fetch-Site, missing required iframe Sec-Fetch-*, and wrong Sec-Fetch-Dest are rejected.
  for (const badHeaders of [
    { Origin: 'https://evil.invalid' },
    { Origin: 'http://127.0.0.1:3000' },
    { Origin: 'null' },
    { 'Sec-Fetch-Site': 'cross-site' },
    { 'Sec-Fetch-Site': 'same-site' },
    { 'Sec-Fetch-Dest': 'iframe', 'Sec-Fetch-Site': 'same-origin' },
    { 'Sec-Fetch-Dest': 'empty', 'Sec-Fetch-Site': 'same-origin' },
  ]) {
    const res = await rawHttp(relShellHref, { headers: badHeaders });
    assert.equal(res.status, 404, `shell route must reject ${JSON.stringify(badHeaders)}`);
  }
  for (const badHeaders of [
    {},
    { 'Sec-Fetch-Dest': 'iframe' },
    { 'Sec-Fetch-Site': 'same-origin' },
    { Origin: 'https://evil.invalid', 'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-Dest': 'iframe' },
    { Origin: 'http://127.0.0.1:3000', 'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-Dest': 'iframe' },
    { Origin: 'null' },
    { Origin: 'null', 'Sec-Fetch-Dest': 'document', 'Sec-Fetch-Site': 'same-origin' },
    { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Dest': 'iframe' },
    { 'Sec-Fetch-Site': 'same-site', 'Sec-Fetch-Dest': 'iframe' },
    { 'Sec-Fetch-Site': 'none', 'Sec-Fetch-Dest': 'document' },
    { 'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-Dest': 'document' },
    { 'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-Dest': 'empty' },
  ]) {
    const res = await rawHttp(relFrameHref, { headers: badHeaders });
    assert.equal(res.status, 404, `frame route must reject ${JSON.stringify(badHeaders)}`);
  }

  // 404 responses on /html/... and /html-frame/... also carry full security headers.
  const missingShell = await rawHttp('/html/repo/reports/unknown.html?t=bad.token');
  assert.equal(missingShell.status, 404);
  assert.equal(missingShell.headers['content-security-policy'], originalHtmlShellCsp(viewerUrl.origin));
  assert.equal(missingShell.headers['x-frame-options'], 'DENY');
  const missingFrame = await rawHttp('/html-frame/repo/reports/unknown.html?t=bad.token');
  assert.equal(missingFrame.status, 404);
  assert.equal(missingFrame.headers['content-security-policy'], expectedSandboxCsp);
  assert.equal(missingFrame.headers['x-frame-options'], 'SAMEORIGIN');
  assert.equal(missingFrame.headers['cross-origin-opener-policy'], 'same-origin');
  assert.equal(missingFrame.headers['cross-origin-resource-policy'], 'same-origin');

  // Without sourceRoot, htmlPort is null and parent index.html emits frame-src 'none';.
  const noSourceViewer = await startMapViewer({ filePath: docPath, readOnly: true, distDir });
  t.after(() => noSourceViewer.close({ force: true }));
  const noSourceUrl = new URL(noSourceViewer.url);
  assert.equal(noSourceViewer.htmlPort, null);
  assert.equal((await (await fetch(`${noSourceUrl.origin}/api/runtime`)).json()).htmlPort, null);
  for (const pathname of ['/', '/index.html']) {
    const res = await fetch(`${noSourceUrl.origin}${pathname}`);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-security-policy'), "frame-src 'none';");
  }
});

test('percent-encoded portable HTML filenames succeed while traversal, encoded separators, bad host, tampered tokens, and non-GET fail', async t => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'map-encoded-html-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const distDir = path.join(root, 'dist');
  const repo = path.join(root, 'repo');
  await fs.mkdir(distDir, { recursive: true });
  await fs.mkdir(path.join(repo, 'reports'), { recursive: true });
  await fs.writeFile(path.join(distDir, 'index.html'), '<!doctype html><title>Viewer</title>');

  const asciiRel = 'reports/recall [95] & summary (v2).html';
  const unicodeRel = 'reports/summary — 95°.html';
  const asciiBody = '<!doctype html><h1>Recall [95] &amp; Summary</h1>';
  const unicodeBody = '<!doctype html><h1>Summary — 95°</h1>';
  await fs.writeFile(path.join(repo, asciiRel), asciiBody);
  await fs.writeFile(path.join(repo, unicodeRel), unicodeBody);

  const loaded = await loadChainBundle(await documentText());
  const firstNodeId = loaded.model.nodes[0].id;
  const docPath = path.join(repo, 'map.locus-map.json');
  await fs.writeFile(docPath, await saveChainBundle({
    model: {
      ...loaded.model,
      reading: {
        files: {
          encoded: { kind: 'original', sourcePath: asciiRel },
          unicode: { kind: 'original', sourcePath: unicodeRel },
        },
        items: { [firstNodeId]: ['encoded', 'unicode'] },
      },
    },
    chain: loaded.chain,
    scenes: loaded.scenes,
    assets: loaded.assets,
  }));

  const viewer = await startMapViewer({ filePath: docPath, sourceRoot: repo, readOnly: true, distDir });
  t.after(() => viewer.close({ force: true }));
  const viewerUrl = new URL(viewer.url);
  const doc = await (await fetch(`${viewerUrl.origin}/api/document?document=${encodeURIComponent(docPath)}`)).json();

  const asciiHref = doc.originalHtmlUrls['file:encoded'];
  const unicodeHref = doc.originalHtmlUrls['file:unicode'];
  const asciiFrameHref = doc.originalHtmlFrameUrls['file:encoded'];
  const unicodeFrameHref = doc.originalHtmlFrameUrls['file:unicode'];
  assert.ok(asciiHref.startsWith('/html/repo/reports/recall%20%5B95%5D%20%26%20summary%20(v2).html?t='));
  assert.ok(unicodeHref.startsWith(`/html/repo/reports/${encodeURIComponent('summary — 95°.html')}?t=`));

  const frameHeaders = { 'Sec-Fetch-Dest': 'iframe', 'Sec-Fetch-Site': 'same-origin' };
  const asciiRes = await fetch(new URL(asciiFrameHref, viewerUrl.origin), { headers: frameHeaders });
  assert.equal(asciiRes.status, 200);
  assert.equal(await asciiRes.text(), asciiBody);

  const unicodeRes = await fetch(new URL(unicodeFrameHref, viewerUrl.origin), { headers: frameHeaders });
  assert.equal(unicodeRes.status, 200);
  assert.equal(await unicodeRes.text(), unicodeBody);

  const tok = new URL(asciiHref, viewerUrl.origin).searchParams.get('t');
  const rawHttp = (reqPath, { method = 'GET', headers = {} } = {}) => new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1',
      port: Number(viewerUrl.port),
      method,
      path: reqPath,
      headers: { Host: viewerUrl.host, ...headers },
    }, res => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.end();
  });

  // Traversal and encoded separators/percent-escape still fail with 404.
  assert.equal(await rawHttp(`/html/repo/%2e%2e/reports/recall%20%5B95%5D%20%26%20summary%20(v2).html?t=${tok}`), 404);
  assert.equal(await rawHttp(`/html/repo/reports/a%2fb.html?t=${tok}`), 404);
  assert.equal(await rawHttp(`/html/repo/reports/a%5cb.html?t=${tok}`), 404);
  assert.equal(await rawHttp(`/html/repo/reports/a%25.html?t=${tok}`), 404);
  assert.equal(await rawHttp(`/html/repo/reports/../reports/recall%20%5B95%5D%20%26%20summary%20(v2).html?t=${tok}`), 404);

  // Wrong Host fails with 403; tampered token and non-GET fail with 404.
  assert.equal(await rawHttp(asciiHref, { headers: { Host: 'evil.invalid' } }), 403);
  const badTok = tok.slice(0, -1) + (tok.endsWith('a') ? 'b' : 'a');
  assert.equal(await rawHttp(`/html/repo/reports/recall%20%5B95%5D%20%26%20summary%20(v2).html?t=${badTok}`), 404);
  assert.equal(await rawHttp(asciiHref, { method: 'POST' }), 404);
  assert.equal(await rawHttp(asciiHref, { method: 'POST', headers: { Origin: 'null' } }), 404);
  assert.equal(await rawHttp(asciiHref, { method: 'HEAD' }), 404);
});

test('originalHtmlMeta reports sizes and 24 MiB overflow without leaking host paths or file-existence oracles when includeHostActions is false', async t => {
  const outer = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'map-html-meta-')));
  t.after(() => fs.rm(outer, { recursive: true, force: true }));
  const root = path.join(outer, 'repo');
  const outsideHtml = path.join(outer, 'outside.html');
  await fs.mkdir(path.join(root, 'reports'), { recursive: true });
  await fs.writeFile(outsideHtml, '<!doctype html><p>Outside</p>');

  const smallRel = 'reports/small.html';
  const smallText = '<!doctype html><p>Small interactive</p>';
  await fs.writeFile(path.join(root, smallRel), smallText);
  const smallSize = Buffer.byteLength(smallText, 'utf8');

  const hugeRel = 'reports/huge.html';
  const hugePath = path.join(root, hugeRel);
  const hugeSize = BUNDLE_LIMITS.bundleBytes + 1;
  await fs.writeFile(hugePath, '');
  await fs.truncate(hugePath, hugeSize);

  const missingRel = 'reports/missing.html';
  const linkedRel = 'reports/linked.html';
  if (process.platform !== 'win32') {
    await fs.symlink(outsideHtml, path.join(root, linkedRel));
  }

  const snapshot = {
    project: 'proj-meta',
    map: 'overview/overview.locus-map.json',
    bundle: {
      model: {
        nodes: [{
          id: 'n1',
          sources: [smallRel, hugeRel, missingRel],
          evidence: ['ev-small', 'ev-huge', 'ev-missing'],
        }],
        edges: [],
        evidence: {
          'ev-small': { state: 'available', source: { type: 'document', path: smallRel } },
          'ev-huge': { state: 'available', source: { type: 'document', path: hugeRel } },
          'ev-missing': { state: 'available', source: { type: 'document', path: missingRel } },
        },
        reading: {
          files: {
            small: { kind: 'original', sourcePath: smallRel },
            huge: { kind: 'original', sourcePath: hugeRel },
            missing: { kind: 'original', sourcePath: missingRel },
            ...(process.platform !== 'win32' ? { linked: { kind: 'original', sourcePath: linkedRel } } : {}),
          },
        },
      },
    },
  };

  const service = await originalMaterials(root);
  const handler = createOriginalHtmlHandler((_map, kind, id, sourcePath) =>
    service.readHtml(snapshot, kind, id, sourcePath));

  const operatorDesc = await service.describe(snapshot, handler, 'Meta', { includeHostActions: true });
  assert.deepEqual(Object.keys(operatorDesc.originalHtmlUrls).sort(), [
    'evidence:ev-small',
    'file:small',
    `source:${smallRel}`,
  ]);
  assert.deepEqual(operatorDesc.originalHtmlMeta['file:small'], { size: smallSize });
  assert.deepEqual(operatorDesc.originalHtmlMeta[`source:${smallRel}`], { size: smallSize });
  assert.deepEqual(operatorDesc.originalHtmlMeta['evidence:ev-small'], { size: smallSize });

  for (const key of ['file:huge', `source:${hugeRel}`, 'evidence:ev-huge']) {
    assert.equal(operatorDesc.originalHtmlMeta[key].size, hugeSize);
    assert.match(operatorDesc.originalHtmlMeta[key].reason, /24 MiB/);
  }
  assert.match(operatorDesc.originalHtmlMeta['file:missing'].reason, /File not found.*unavailable/);
  if (process.platform !== 'win32') {
    assert.equal(
      operatorDesc.originalHtmlMeta['file:linked'].reason,
      'The original file is unavailable under the declared source root.',
    );
  }

  // Public (shared) description must never expose host paths or distinguish oversized, missing, or symlinked unavailable files.
  const publicDesc = await service.describe(snapshot, handler, 'Meta', { includeHostActions: false });
  assert.equal(publicDesc.originals, undefined);
  assert.equal(publicDesc.sourceFiles, undefined);
  assert.deepEqual(publicDesc.originalHtmlMeta['file:small'], { size: smallSize });
  const genericUnavailable = 'The original file is unavailable under the declared source root.';
  for (const key of [
    'file:huge', `source:${hugeRel}`, 'evidence:ev-huge',
    'file:missing', `source:${missingRel}`, 'evidence:ev-missing',
    ...(process.platform !== 'win32' ? ['file:linked'] : []),
  ]) {
    assert.deepEqual(publicDesc.originalHtmlMeta[key], { reason: genericUnavailable }, `shared meta for ${key} must not leak size or cause`);
  }
  assert.equal(JSON.stringify(publicDesc.originalHtmlMeta).includes(root), false);
});

test('readDetailsFiles and readInlineMaterials emit actionable hints for > 4 MiB and script-only HTML reports', async t => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'map-html-hints-')));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  await fs.mkdir(path.join(root, 'materials'), { recursive: true });

  const largePath = path.join(root, 'materials', 'large.html');
  await fs.writeFile(largePath, '');
  await fs.truncate(largePath, 4 * 1024 * 1024 + 1);

  const scriptOnlyPath = path.join(root, 'materials', 'interactive.html');
  await fs.writeFile(
    scriptOnlyPath,
    '<!doctype html><html><head><title>Dashboard</title></head><body><div id="app"></div><script>document.getElementById("app").textContent="rendered";</script></body></html>',
  );

  const loaded = await loadChainBundle(await documentText());
  const nodeId = loaded.model.nodes[0].id;

  await assert.rejects(
    readInlineMaterials(
      { items: { [nodeId]: ['materials/large.html'] } },
      { baseDir: root, sourceRoot: root, model: loaded.model },
    ),
    error => {
      const diag = error.diagnostics?.[0];
      return diag?.code === 'INVALID_DETAILS_FILE'
        && /4 MiB/.test(diag.message)
        && diag.message.includes("{ original: 'materials/large.html' }")
        && diag.message.includes("{ sourcePath: '...' }");
    },
  );

  await assert.rejects(
    readInlineMaterials(
      { items: { [nodeId]: ['materials/interactive.html'] } },
      { baseDir: root, sourceRoot: root, model: loaded.model },
    ),
    error => {
      const diag = error.diagnostics?.[0];
      return diag?.code === 'INVALID_DETAILS_FILE'
        && diag.message.includes('The report has no static reading content.')
        && diag.message.includes("{ original: 'materials/interactive.html' }")
        && diag.message.includes("{ sourcePath: '...' }");
    },
  );

  const indexPath = path.join(root, 'materials.json');
  await fs.writeFile(indexPath, JSON.stringify({ version: 1, items: { [nodeId]: ['materials/large.html'] } }));
  await assert.rejects(
    readDetailsFiles(indexPath, loaded.model),
    error => {
      const diag = error.diagnostics?.[0];
      return diag?.code === 'INVALID_DETAILS_FILE'
        && /4 MiB/.test(diag.message)
        && diag.message.includes('{"sourcePath":"..."}')
        && !diag.message.includes('{ original:');
    },
  );

  // Following the hint with { original } and { sourcePath } succeeds cleanly.
  const linked = await readInlineMaterials(
    { items: { [nodeId]: [{ original: 'materials/large.html' }, { sourcePath: 'materials/interactive.html' }] } },
    { baseDir: root, sourceRoot: root, model: loaded.model },
  );
  assert.deepEqual(
    Object.values(linked.reading.files).map(file => [file.kind, file.sourcePath]),
    [['original', 'materials/large.html'], ['original', 'materials/interactive.html']],
  );
});

test('wrapper shell title extraction stays linear on pathological input and direct handler calls reject non-loopback Host headers', async () => {
  const payloads = new Map([
    ['reports/unclosed-open.html', '<title '.repeat(25_000)],
    ['reports/unclosed-close.html', '<title>'.repeat(25_000)],
    ['reports/late-svg.html', `<!doctype html><body>${'x'.repeat(70_000)}<svg><title>Chart Tooltip</title></svg></body>`],
    ['reports/escaped.html', '<!doctype html><title lang="en">A &amp; &lt;B&gt;</title><p>ok</p>'],
  ]);
  const handler = createOriginalHtmlHandler((_map, _kind, _id, sourcePath) => payloads.get(sourcePath));
  const files = [...payloads.keys()].map((sourcePath, index) => ['file', `f${index}`, sourcePath]);
  const links = handler.links('map.locus-map.json', files, 'proj', 'demo');

  const invoke = async (url, host = '127.0.0.1:8181') => {
    const headers = {};
    let status = 0;
    let body = '';
    const response = {
      destroyed: false,
      setHeader(name, value) { headers[name.toLowerCase()] = value; },
      writeHead(code, extra = {}) {
        status = code;
        for (const [k, v] of Object.entries(extra)) headers[k.toLowerCase()] = v;
      },
      end(chunk = '') { body += String(chunk); },
    };
    await handler.handle({ method: 'GET', url, headers: { host } }, response);
    return { status, headers, body };
  };

  for (const [index, expectedTitle] of [
    [0, 'unclosed-open.html'],
    [1, 'unclosed-close.html'],
    [2, 'late-svg.html'],
    [3, 'A &amp; &lt;B&gt;'],
  ]) {
    const start = performance.now();
    const res = await invoke(links[`file:f${index}`]);
    const elapsedMs = performance.now() - start;
    assert.equal(res.status, 200);
    assert.ok(elapsedMs < 250, `title extraction for f${index} took ${elapsedMs.toFixed(1)} ms`);
    assert.ok(res.body.includes(`<title>${expectedTitle}</title>`), `expected <title>${expectedTitle}</title> in shell`);
  }

  // Direct handler call without allowedHosts refuses non-loopback Host and never reflects it into CSP.
  const injected = await invoke(links['file:f3'], "evil.invalid; script-src 'unsafe-inline'");
  assert.equal(injected.status, 404);
  assert.ok(!injected.headers['content-security-policy'].includes('evil.invalid'));
  assert.ok(injected.headers['content-security-policy'].includes("frame-src 'none'"));
});
