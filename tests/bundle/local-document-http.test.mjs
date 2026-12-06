import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { startMapViewer } from '../../scripts/lib/map-viewer-server.mjs';
import { createLocalDocumentClient } from '../../src/bundle/localDocumentClient.js';
import { documentText, styledDocument } from '../fixtures/document.mjs';

async function setup(t, readOnly = false, withPrevious = false) {
  const folder = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'map-http-')));
  const distDir = path.join(folder, 'dist');
  await fs.mkdir(distDir);
  await fs.writeFile(path.join(distDir, 'index.html'), '<!doctype html><title>Статический тест маршрута</title>');
  await fs.writeFile(path.join(folder, 'answer-key.json'), 'private');
  const filePath = path.join(folder, 'настоящая карта.json');
  await fs.writeFile(filePath, await documentText());
  const previousDocumentPath = withPrevious ? path.join(folder, 'previous.json') : undefined;
  if (previousDocumentPath) await fs.writeFile(previousDocumentPath, await styledDocument());
  const server = await startMapViewer({ filePath, previousDocumentPath, readOnly, distDir });
  t.after(async () => { await server.close(); await fs.rm(folder, { recursive: true, force: true }); });
  const url = new URL(server.url);
  const endpoint = `${url.origin}/api/document?document=${encodeURIComponent(filePath)}`;
  return { ...server, filePath, previousDocumentPath, distDir, endpoint, address: url, token: new URLSearchParams(url.hash.slice(1)).get('write') };
}

function rawRequest(address, requestPath, headers = {}, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request({ hostname: address.hostname, port: address.port, path: requestPath, method, headers }, res => {
      res.resume(); res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject); req.end();
  });
}

test('HTTP связан с единственным путём; закрытые материалы, обходы и чужие права недоступны', async t => {
  const server = await setup(t);
  assert.equal(server.address.searchParams.get('document'), server.filePath);
  const initial = await (await fetch(server.endpoint)).json();
  assert.equal(initial.path, server.filePath);
  for (const requestPath of ['/answer-key.json', '/private/answer-key.json', '/@fs/etc/passwd', '/../index.html', '/%2e%2e/index.html', '/%252e%252e/index.html', '/assets%2fanything']) {
    assert.equal(await rawRequest(server.address, requestPath), 404, requestPath);
  }
  assert.equal(await rawRequest(server.address, '/', { Host: 'evil.invalid' }), 403);
  assert.equal(await rawRequest(server.address, '/', { Origin: 'https://evil.invalid' }), 403);
  assert.equal((await fetch(server.endpoint.replace(encodeURIComponent(server.filePath), encodeURIComponent('/tmp/other.json')))).status, 404);
  assert.equal((await fetch(server.endpoint, { method: 'PUT' })).status, 405);
  const text = await styledDocument();
  assert.equal((await fetch(server.endpoint, { method: 'POST', body: text })).status, 403);
  const response = await fetch(server.endpoint, { method: 'POST', body: text, headers: {
    Origin: server.address.origin, 'Content-Type': 'application/json', 'X-Locus-Write': server.token, 'X-Locus-Revision': initial.revision,
  } });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).outcome, 'confirmed');
  assert.equal(await fs.readFile(server.filePath, 'utf8'), text);
  const oversized = await rawRequest(server.address, new URL(server.endpoint).pathname + new URL(server.endpoint).search, {
    Origin: server.address.origin, 'Content-Type': 'application/json', 'X-Locus-Write': server.token, 'X-Locus-Revision': initial.revision,
    'Content-Length': 25 * 1024 * 1024,
  }, 'POST');
  assert.equal(oversized, 413);
});

test('режим чтения не выдаёт право записи', async t => {
  const server = await setup(t, true);
  assert.equal(server.address.hash, '');
  assert.equal((await (await fetch(server.endpoint)).json()).readOnly, true);
  assert.equal((await fetch(server.endpoint, { method: 'POST', headers: { Origin: server.address.origin }, body: await styledDocument() })).status, 403);
});

test('потерянный ответ POST сверяется GET, не повторяет запись и даёт рабочую следующую редакцию', async t => {
  const server = await setup(t);
  let writes = 0;
  const client = createLocalDocumentClient({ url: server.url, fetcher: async (url, options = {}) => {
    const response = await fetch(url, { ...options, headers: { ...options.headers, Origin: server.address.origin } });
    if (options.method === 'POST') {
      writes++;
      if (writes === 1) { await response.arrayBuffer(); throw new Error('connection lost after write'); }
    }
    return response;
  } });
  const initial = await client.read();
  const text = await styledDocument();
  const confirmed = await client.save({ revision: initial.revision, text });
  assert.equal(confirmed.reconciled, true);
  assert.equal(writes, 1);
  assert.equal(await fs.readFile(server.filePath, 'utf8'), text);
  const second = await styledDocument(undefined, '#00ff00');
  await client.save({ revision: confirmed.revision, text: second });
  assert.equal(writes, 2);
  assert.equal(await fs.readFile(server.filePath, 'utf8'), second);
});

test('неопределённый ответ с другим файлом и недоступное чтение остаются ошибкой без повторной записи', async t => {
  const server = await setup(t);
  let writes = 0;
  let unavailable = false;
  const client = createLocalDocumentClient({ url: server.url, fetcher: async (url, options = {}) => {
    if (options.method === 'POST') { writes++; throw new Error('network interrupted'); }
    if (unavailable) throw new Error('offline');
    return fetch(url, options);
  } });
  const initial = await client.read();
  await assert.rejects(client.save({ revision: initial.revision, text: await styledDocument() }), { code: 'SAVE_CONFLICT', outcome: 'unknown' });
  assert.equal(writes, 1);
  unavailable = true;
  await assert.rejects(client.save({ revision: initial.revision, text: await styledDocument() }), { code: 'SAVE_UNCONFIRMED', outcome: 'unknown' });
  assert.equal(writes, 2);
});

test('одинаковые имена документов в разных каталогах не смешиваются', async t => {
  const one=await setup(t),two=await setup(t);
  assert.notEqual(one.filePath,two.filePath);
  const before=await fs.readFile(two.filePath,'utf8');
  const first=await(await fetch(one.endpoint)).json();
  const response=await fetch(one.endpoint,{method:'POST',body:await styledDocument(),headers:{Origin:one.address.origin,'Content-Type':'application/json','X-Locus-Write':one.token,'X-Locus-Revision':first.revision}});
  assert.equal(response.status,200);
  assert.equal(await fs.readFile(two.filePath,'utf8'),before);
  assert.notEqual(await fs.readFile(one.filePath,'utf8'),before);
});

test('противоречивый HTTP 200 не подтверждает запись без пригодной редакции и права записи', async () => {
  const text = await styledDocument();
  const valid = { path: '/tmp/map.json', revision: 'next-revision', readOnly: false,
    bundle: JSON.parse(text), outcome: 'confirmed' };
  for (const delta of [{ revision: '' }, { revision: ' ' }, { revision: 'x'.repeat(65) },
    { revision: 'line\nbreak' }, { revision: 'редакция' }, { readOnly: true }]) {
    const calls = [];
    const client = createLocalDocumentClient({ url: 'http://127.0.0.1:1234/?document=%2Ftmp%2Fmap.json#write=token',
      fetcher: async (_url, options = {}) => {
        calls.push(options.method ?? 'GET');
        return { ok: true, json: async () => ({ ...valid, ...delta }) };
      } });
    await assert.rejects(client.save({ revision: 'old', text }), { code: 'SAVE_UNCONFIRMED', outcome: 'unknown' });
    assert.deepEqual(calls, ['POST', 'GET']);
    if (Object.hasOwn(delta, 'revision')) await assert.rejects(client.read(), { code: 'INVALID_RESPONSE' });
  }
});

test('неверный ответ POST можно подтвердить только отдельным корректным чтением', async () => {
  const text = await styledDocument();
  const valid = { path: '/tmp/map.json', revision: 'next-revision', readOnly: false, bundle: JSON.parse(text) };
  const calls = [];
  const client = createLocalDocumentClient({ url: 'http://127.0.0.1:1234/?document=%2Ftmp%2Fmap.json#write=token',
    fetcher: async (_url, options = {}) => {
      calls.push(options.method ?? 'GET');
      return { ok: true, json: async () => options.method === 'POST'
        ? { ...valid, revision: '', readOnly: true, outcome: 'confirmed' } : valid };
    } });
  const confirmed = await client.save({ revision: 'old', text });
  assert.equal(confirmed.reconciled, true);
  assert.equal(confirmed.revision, 'next-revision');
  assert.equal(confirmed.readOnly, false);
  assert.deepEqual(calls, ['POST', 'GET']);
});


test('сравнение открывает ровно прежнюю версию только на чтение и сохраняет лишь кандидат', async t => {
  const server = await setup(t, false, true);
  const oldText = await fs.readFile(server.previousDocumentPath, 'utf8');
  const initial = await (await fetch(server.endpoint)).json();
  assert.equal(initial.comparison.status, 'available');
  assert.equal(initial.comparison.report.semantic.equal, true);
  assert.equal(initial.comparison.report.presentation.equal, false);
  assert.equal(new URL(initial.comparison.previous.url).hash, '');
  const oldClient = createLocalDocumentClient({ url: initial.comparison.previous.url });
  assert.equal(oldClient.canWrite, false);
  assert.equal((await oldClient.read()).readOnly, true);
  const oldEndpoint = server.address.origin + '/api/document?document=' + encodeURIComponent(server.previousDocumentPath);
  const refused = await fetch(oldEndpoint, { method: 'POST', body: await documentText(), headers: {
    Origin: server.address.origin, 'Content-Type': 'application/json', 'X-Locus-Write': server.token, 'X-Locus-Revision': initial.revision,
  } });
  assert.equal(refused.status, 403);
  const client = createLocalDocumentClient({ url: server.url, fetcher: (url, options = {}) => fetch(url, { ...options, headers: { ...options.headers, Origin: server.address.origin } }) });
  const text = await styledDocument(undefined, '#00ff00');
  const saved = await client.save({ revision: initial.revision, text });
  assert.equal(saved.outcome, 'confirmed');
  assert.equal(saved.comparison.status, 'available');
  assert.equal(await fs.readFile(server.filePath, 'utf8'), text);
  assert.equal(await fs.readFile(server.previousDocumentPath, 'utf8'), oldText);
});

test('подтверждённый Save и сверка потерянного POST работают при отказе сравнения', async t => {
  const server = await setup(t, false, true);
  let writes = 0;
  const client = createLocalDocumentClient({ url: server.url, fetcher: async (url, options = {}) => {
    const response = await fetch(url, { ...options, headers: { ...options.headers, Origin: server.address.origin } });
    if (options.method === 'POST' && ++writes === 1) { await response.arrayBuffer(); throw new Error('lost confirmed response'); }
    return response;
  } });
  const initial = await client.read();
  const external = await styledDocument(undefined, '#0000ff');
  await fs.writeFile(server.previousDocumentPath, external);
  const text = await styledDocument(undefined, '#00ff00');
  const saved = await client.save({ revision: initial.revision, text });
  assert.equal(saved.outcome, 'confirmed');
  assert.equal(saved.reconciled, true);
  assert.equal(saved.comparison.status, 'unavailable');
  assert.notEqual(saved.revision, initial.revision);
  assert.equal(writes, 1);
  assert.equal(await fs.readFile(server.filePath, 'utf8'), text);
  const next = await client.save({ revision: saved.revision, text: await documentText() });
  assert.equal(next.outcome, 'confirmed');
  assert.equal(next.comparison.status, 'unavailable');
  assert.equal(writes, 2);
  assert.equal(await fs.readFile(server.previousDocumentPath, 'utf8'), external);
});

test('недопустимая ссылка сравнения не меняет подтверждённый исход основного файла', async () => {
  const text = await documentText();
  const body = { path: '/tmp/candidate.json', revision: 'saved', readOnly: false, outcome: 'confirmed', bundle: JSON.parse(text),
    comparison: { status: 'available', scope: 'saved-documents', previous: { path: '/tmp/old.json', url: 'javascript:alert(1)' } } };
  let calls = 0;
  const client = createLocalDocumentClient({ url: 'http://127.0.0.1:1234/?document=%2Ftmp%2Fcandidate.json#write=token',
    fetcher: async () => { calls++; return { ok: true, json: async () => body }; } });
  const saved = await client.save({ revision: 'before', text });
  assert.equal(saved.outcome, 'confirmed');
  assert.equal(saved.comparison.status, 'unavailable');
  assert.equal(calls, 1);
});

test('сравнение того же файла и hardlink отклоняется без оставленной блокировки', async t => {
  const server = await setup(t, true);
  const link = path.join(path.dirname(server.filePath), 'hardlink.json');
  await fs.link(server.filePath, link);
  for (const previousDocumentPath of [server.filePath, link]) {
    await assert.rejects(startMapViewer({ filePath: server.filePath, previousDocumentPath, distDir: server.distDir }), { code: 'SAME_COMPARISON_DOCUMENT' });
  }
  assert.equal((await fs.readdir(path.dirname(server.filePath))).some(name => name.endsWith('.lock')), false);
});


test('неподдержанный previous mapping не выдаётся за открытую прежнюю сцену', async t => {
  const server = await setup(t, true, true);
  const old = JSON.parse(await fs.readFile(server.previousDocumentPath, 'utf8'));
  old.manifest.semanticMappingVersion = 42;
  await fs.writeFile(server.previousDocumentPath, JSON.stringify(old));
  const viewer = await startMapViewer({ filePath: server.filePath, previousDocumentPath: server.previousDocumentPath, readOnly: true, distDir: server.distDir });
  t.after(() => viewer.close());
  const address = new URL(viewer.url);
  const response = await fetch(address.origin + '/api/document?document=' + encodeURIComponent(server.filePath));
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.comparison.status, 'available');
  assert.equal(body.comparison.report.presentation.status, 'unverified');
  assert.equal(body.comparison.previous.url, null);
  const previous = await fetch(address.origin + '/api/document?document=' + encodeURIComponent(server.previousDocumentPath));
  assert.equal(previous.status, 400);
  assert.equal((await previous.json()).code, 'UNSUPPORTED_MAPPING_VERSION');
});

test('a shared file address identifies its saved view and grants read access', () => {
  const url = new URL('http://127.0.0.1:1234/?document=%2Ftmp%2Fmanual.json&view=detail');
  const client = createLocalDocumentClient({ url });
  assert.equal(client.path, '/tmp/manual.json');
  assert.equal(client.viewId, 'detail');
  assert.equal(client.canWrite, false);
  url.searchParams.append('view', 'index');
  assert.throws(() => createLocalDocumentClient({ url }), { code: 'INVALID_VIEW' });
  url.searchParams.set('view', '');
  assert.throws(() => createLocalDocumentClient({ url }), { code: 'INVALID_VIEW' });
});

test('localhost on the same loopback port is accepted while cross-origin loopback and subdomains are refused', async t => {
  const server = await setup(t, false, true);
  const port = server.address.port;
  const localhostHost = `localhost:${port}`;
  const localhostOrigin = `http://${localhostHost}`;
  const documentQuery = `/api/document?document=${encodeURIComponent(server.filePath)}`;

  // Subdomain of localhost, wrong port, and cross-origin between localhost and 127.0.0.1 are refused.
  assert.equal(await rawRequest(server.address, '/', { Host: `evil.localhost:${port}` }), 403);
  const wrongPort = Number(port) === 65535 ? 65534 : Number(port) + 1;
  assert.equal(await rawRequest(server.address, '/', { Host: `localhost:${wrongPort}` }), 403);
  assert.equal(await rawRequest(server.address, '/', { Host: localhostHost, Origin: server.address.origin }), 403);
  assert.equal(await rawRequest(server.address, '/', { Host: server.address.host, Origin: localhostOrigin }), 403);

  // GET over Host: LOCALHOST:<port> (case-insensitive) succeeds and emits a matching lowercase localhost comparison URL.
  const readRes = await new Promise((resolve, reject) => {
    const req = http.request({ hostname: server.address.hostname, port, path: documentQuery, headers: { Host: `LOCALHOST:${port}` } }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(body) }));
    });
    req.on('error', reject); req.end();
  });
  assert.equal(readRes.status, 200);
  assert.equal(new URL(readRes.body.comparison.previous.url).origin, localhostOrigin);

  // POST save with mismatched loopback Origin is refused.
  assert.equal(await rawRequest(server.address, documentQuery, {
    Host: localhostHost, Origin: server.address.origin, 'Content-Type': 'application/json',
    'X-Locus-Write': server.token, 'X-Locus-Revision': readRes.body.revision,
  }, 'POST'), 403);

  // POST save with matching Host: localhost:<port> and Origin: http://localhost:<port> succeeds.
  const nextText = await styledDocument();
  const saveRes = await new Promise((resolve, reject) => {
    const req = http.request({
      hostname: server.address.hostname, port, path: documentQuery, method: 'POST',
      headers: {
        Host: localhostHost, Origin: localhostOrigin, 'Content-Type': 'application/json',
        'X-Locus-Write': server.token, 'X-Locus-Revision': readRes.body.revision,
      },
    }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(body) }));
    });
    req.on('error', reject);
    req.end(nextText);
  });
  assert.equal(saveRes.status, 200);
  assert.equal(saveRes.body.outcome, 'confirmed');
  assert.equal(new URL(saveRes.body.comparison.previous.url).origin, localhostOrigin);
});
