import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { acquireDocumentLock, openLocalDocument } from '../../src/bundle/localDocument.mjs';
import { documentInput, documentText, styledDocument } from '../fixtures/document.mjs';
import { saveChainBundle } from '../../src/bundle/chain.js';

async function setup(t) {
  const folder = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'map-document-')));
  t.after(() => fs.rm(folder, { recursive: true, force: true }));
  const filename = path.join(folder, 'карта с пробелом.json');
  const text = await documentText();
  await fs.writeFile(filename, text);
  return { filename, folder, text };
}

test('один писатель, две редакции и точное чтение сохранённой сцены', async t => {
  const { filename, folder, text } = await setup(t);
  const owner = await openLocalDocument({ filePath: filename });
  t.after(() => owner.close());
  const first = await owner.read();
  assert.equal(JSON.stringify(first.bundle), JSON.stringify(JSON.parse(text)));
  const lockPath = path.join(folder, `.${path.basename(filename)}.locus-map.lock`);
  const payload = JSON.parse(await fs.readFile(lockPath, 'utf8'));
  assert.deepEqual(payload, { pid: process.pid, owner: payload.owner, path: filename, host: os.hostname(), role: 'viewer', createdAt: payload.createdAt });
  assert.match(payload.owner, /^[a-f0-9-]{36}$/u);
  assert.equal(new Date(payload.createdAt).toISOString(), payload.createdAt);
  await assert.rejects(openLocalDocument({ filePath: filename }), {
    code: 'DOCUMENT_LOCKED', lock: { pid: process.pid, role: 'viewer', createdAt: payload.createdAt, stale: false },
  });
  const reader = await openLocalDocument({ filePath: filename, readOnly: true });
  t.after(() => reader.close());
  await assert.rejects(reader.save({ revision: first.revision, text }), { code: 'READ_ONLY' });
  const changed = await styledDocument();
  const saved = await owner.save({ revision: first.revision, text: changed });
  assert.equal(saved.outcome, 'confirmed');
  assert.equal(await fs.readFile(filename, 'utf8'), changed);
  assert.equal(await fs.readFile(saved.backupPath, 'utf8'), text);
  assert.notEqual(saved.revision, first.revision);
  await assert.rejects(owner.save({ revision: first.revision, text }), { code: 'DOCUMENT_CHANGED' });
  const second = await styledDocument(undefined, '#00ff00');
  await owner.save({ revision: saved.revision, text: second });
  assert.equal(await fs.readFile(filename, 'utf8'), second);
  assert.ok(!(await fs.readdir(folder)).some(name => name.endsWith('.tmp')));
});

test('lock staleness requires a missing local process and an elapsed grace period', async t => {
  const { filename, folder } = await setup(t);
  const lockPath = path.join(folder, `.${path.basename(filename)}.locus-map.lock`);
  const pid = 51854;
  let probeError = 'ESRCH';
  const probe = t.mock.method(process, 'kill', (recordedPid, signal) => {
    assert.equal(recordedPid, pid);
    assert.equal(signal, 0);
    throw Object.assign(new Error(probeError), { code: probeError });
  });
  const legacy = { pid, owner: 'legacy', path: filename };
  const old = new Date(Date.now() - 60_000);
  const expectLock = async (text, time, expected, probeCount) => {
    await fs.writeFile(lockPath, text);
    await fs.utimes(lockPath, time, time);
    const { mtime } = await fs.stat(lockPath);
    await assert.rejects(acquireDocumentLock(filename), error => {
      assert.equal(error.code, 'DOCUMENT_LOCKED');
      assert.ok(error.message.endsWith(lockPath));
      assert.deepEqual(error.lock, { pid: undefined, role: undefined, createdAt: mtime.toISOString(), ...expected });
      return true;
    });
    assert.equal(probe.mock.callCount(), probeCount);
    assert.equal(await fs.readFile(lockPath, 'utf8'), text);
  };
  await expectLock('', new Date(), { stale: false }, 0);
  await expectLock(JSON.stringify(legacy), new Date(), { pid, stale: false }, 0);
  await expectLock(JSON.stringify(legacy), old, { pid, stale: true }, 1);
  const createdAt = new Date().toISOString();
  const current = { ...legacy, host: os.hostname(), role: 'task-build', createdAt };
  await expectLock(JSON.stringify(current), old, { pid, role: 'task-build', createdAt, stale: true }, 2);
  probeError = 'EPERM';
  await expectLock(JSON.stringify(current), old, { pid, role: 'task-build', createdAt, stale: false }, 3);
  probeError = 'ESRCH';
  await expectLock(JSON.stringify({ ...current, host: `${os.hostname()}-remote` }), old, { pid, role: 'task-build', createdAt, stale: false }, 3);
  await expectLock(JSON.stringify({ ...current, pid: -1, role: filename, createdAt: filename }), old, { stale: false }, 3);
  await expectLock('{', old, { stale: false }, 3);
});

test('symlink, hard link, and oversized lock files block writes without being read', async t => {
  const { filename, folder } = await setup(t);
  const lockPath = path.join(folder, `.${path.basename(filename)}.locus-map.lock`);
  const target = path.join(folder, 'owner.json');
  const text = JSON.stringify({ pid: process.pid, role: 'viewer' });
  await fs.writeFile(target, text);
  const io = { ...fs, open: t.mock.fn(fs.open) };
  for (const create of [() => fs.symlink(target, lockPath), () => fs.link(target, lockPath),
    () => fs.writeFile(lockPath, text.padEnd(4097, ' '))]) {
    await create();
    await assert.rejects(acquireDocumentLock(filename, { io }), { code: 'DOCUMENT_LOCKED', lock: undefined });
    await fs.unlink(lockPath);
  }
  assert.equal(io.open.mock.callCount(), 3, 'only the exclusive acquisition attempts opened the lock path');
  assert.equal(await fs.readFile(target, 'utf8'), text);
});

test('внешняя правка требует повторного чтения и не перезаписывается старой редакцией', async t => {
  const { filename } = await setup(t);
  const owner = await openLocalDocument({ filePath: filename });
  t.after(() => owner.close());
  const first = await owner.read();
  const external = await styledDocument();
  await fs.writeFile(filename, external);
  await assert.rejects(owner.save({ revision: first.revision, text: await styledDocument(undefined, '#00ff00') }), { code: 'DOCUMENT_CHANGED' });
  assert.equal(await fs.readFile(filename, 'utf8'), external);
  assert.notEqual((await owner.read()).revision, first.revision);
});

test('подмена смысла, ресурса, версии и неверный JSON не заменяют файл', async t => {
  const { filename, text } = await setup(t);
  const owner = await openLocalDocument({ filePath: filename });
  t.after(() => owner.close());
  const { revision } = await owner.read();
  const different = documentInput();
  different.model.description = 'Другой документ';
  await assert.rejects(owner.save({ revision, text: await saveChainBundle(different) }), { code: 'DOCUMENT_SCOPE' });
  for (const invalid of ['{', JSON.stringify({ ...JSON.parse(text), manifest: { version: 99, format: 'locus-map' } })]) {
    await assert.rejects(owner.save({ revision, text: invalid }));
  }
  assert.equal(await fs.readFile(filename, 'utf8'), text);
});

test('readonly, symlink и ошибка rename сохраняют прежний документ и убирают временные файлы', async t => {
  const { filename, folder, text } = await setup(t);
  const io = { ...fs, rename: async () => { throw Object.assign(new Error('disk failure'), { code: 'EIO' }); } };
  const owner = await openLocalDocument({ filePath: filename, io });
  t.after(() => owner.close());
  const { revision } = await owner.read();
  await assert.rejects(owner.save({ revision, text: await styledDocument() }), { code: 'EIO', outcome: 'rejected' });
  assert.equal(await fs.readFile(filename, 'utf8'), text);
  assert.equal((await fs.readdir(folder)).filter(name => name.endsWith('.tmp') || name.includes('.previous-')).length, 0);
  await fs.chmod(filename, 0o444);
  // chmod меняет файловую редакцию, поэтому сначала читается новое состояние.
  const next = await owner.read();
  await assert.rejects(owner.save({ revision: next.revision, text: await styledDocument() }), { code: 'READ_ONLY' });
  await fs.chmod(filename, 0o644);
  const target = path.join(folder, 'other.json');
  await fs.rename(filename, target);
  await fs.symlink(target, filename);
  await assert.rejects(owner.read());
  assert.equal(await fs.readFile(target, 'utf8'), text);
});

test('ошибка чтения после rename означает неизвестный исход; только чтение подтверждает уже сделанную запись', async t => {
  const { filename } = await setup(t);
  let replacements = 0;
  let unreadable = false;
  const io = { ...fs,
    rename: async (...args) => { await fs.rename(...args); replacements++; unreadable = true; },
    open: async (...args) => {
      if (args[0] === filename && unreadable) throw Object.assign(new Error('readback unavailable'), { code: 'EIO' });
      return fs.open(...args);
    },
  };
  const owner = await openLocalDocument({ filePath: filename, io });
  t.after(() => owner.close());
  const { revision } = await owner.read();
  const changed = await styledDocument();
  await assert.rejects(owner.save({ revision, text: changed }), { code: 'SAVE_UNCONFIRMED', outcome: 'unknown' });
  assert.equal(await fs.readFile(filename, 'utf8'), changed);
  unreadable = false;
  assert.deepEqual((await owner.read()).bundle, JSON.parse(changed));
  assert.equal(replacements, 1);
});

test('изменённые байты ресурса и смысловой дрейф отказывают при неизменной модели', async t => {
  const { filename } = await setup(t);
  const input=documentInput();
  const bytes=new Uint8Array(await fs.readFile(new URL('../fixtures/contract/assets/request-flow.png',import.meta.url)));
  input.model.assets={image:{path:'assets/image.png',mimeType:'image/png',alt:'Технический ресурс'}};
  input.assets={image:bytes};
  const original=await saveChainBundle(input);await fs.writeFile(filename,original);
  const owner=await openLocalDocument({filePath:filename});t.after(()=>owner.close());
  const {revision}=await owner.read();
  const data=Buffer.from('Note\0changed');const chunk=Buffer.alloc(12+data.length);
  chunk.writeUInt32BE(data.length);chunk.write('tEXt',4);data.copy(chunk,8);
  let crc=0xffffffff;for(const byte of chunk.subarray(4,8+data.length)){crc^=byte;for(let bit=0;bit<8;bit++)crc=crc>>>1^(crc&1?0xedb88320:0);}
  chunk.writeUInt32BE((crc^0xffffffff)>>>0,8+data.length);
  input.assets.image=new Uint8Array(Buffer.concat([bytes.subarray(0,-12),chunk,bytes.subarray(-12)]));
  await assert.rejects(owner.save({revision,text:await saveChainBundle(input)}),{code:'DOCUMENT_SCOPE'});
  const forged=JSON.parse(original);const label=forged.scenes.overview.elements.find(e=>e.customData?.locusMap?.role==='name');
  label.text=label.originalText='Подменённый смысл';
  const {jsonHash}=await import('../../src/bundle/safety.js');
  forged.manifest.scenes[0].sha256=await jsonHash(forged.scenes.overview);
  await assert.rejects(owner.save({revision,text:JSON.stringify(forged)}),{code:'SEMANTIC_DRIFT'});
  assert.equal(await fs.readFile(filename,'utf8'),original);
});

test('каталог без права записи отказывает без создания временного файла', async t => {
  const {filename,folder,text}=await setup(t);const owner=await openLocalDocument({filePath:filename});t.after(()=>owner.close());
  const {revision}=await owner.read();await fs.chmod(folder,0o555);
  try {await assert.rejects(owner.save({revision,text:await styledDocument()}),{code:'READ_ONLY'});}
  finally{await fs.chmod(folder,0o755);}
  assert.equal(await fs.readFile(filename,'utf8'),text);
  assert(!(await fs.readdir(folder)).some(name=>name.endsWith('.tmp')));
});

test('потеря подтверждения самого rename не выдаётся за доказанный отказ до эффекта', async t => {
  const {filename,folder,text}=await setup(t);let replacements=0;
  const io={...fs,rename:async(...args)=>{await fs.rename(...args);replacements++;throw Object.assign(new Error('confirmation lost'),{code:'EIO'});}};
  const owner=await openLocalDocument({filePath:filename,io});t.after(()=>owner.close());
  const {revision}=await owner.read();const changed=await styledDocument();
  await assert.rejects(owner.save({revision,text:changed}),{code:'SAVE_UNCONFIRMED',outcome:'unknown'});
  assert.equal(await fs.readFile(filename,'utf8'),changed);assert.equal(replacements,1);
  const files=await fs.readdir(folder);assert(!files.some(name=>name.endsWith('.tmp')));
  const backup=files.find(name=>name.includes('.previous-'));assert(backup);assert.equal(await fs.readFile(path.join(folder,backup),'utf8'),text);
  assert.deepEqual((await owner.read()).bundle,JSON.parse(changed));
});

test('ошибка очистки не превращает возможную запись в доказанный отказ', async t => {
  const { filename } = await setup(t);
  const io = { ...fs,
    rename: async (...args) => { await fs.rename(...args); throw new Error('confirmation lost'); },
    unlink: async name => {
      if (name.endsWith('.tmp')) throw new Error('cleanup unavailable');
      return fs.unlink(name);
    },
  };
  const owner = await openLocalDocument({ filePath: filename, io });
  t.after(() => owner.close());
  const { revision } = await owner.read();
  const changed = await styledDocument();
  await assert.rejects(owner.save({ revision, text: changed }), { code: 'CLEANUP_FAILED', outcome: 'unknown' });
  assert.equal(await fs.readFile(filename, 'utf8'), changed);
  assert.deepEqual((await owner.read()).bundle, JSON.parse(changed));
});


test('linked Save cannot rewrite only the relationship explanation', async t => {
  const { filename, text } = await setup(t);
  const owner = await openLocalDocument({ filePath: filename }); t.after(() => owner.close());
  const { revision } = await owner.read();
  const changed = documentInput(); changed.model.edges[0].body = 'A different accepted explanation.';
  await assert.rejects(owner.save({ revision, text: await saveChainBundle(changed) }), { code: 'DOCUMENT_SCOPE' });
  assert.equal(await fs.readFile(filename, 'utf8'), text);
});

import { projectView } from '../../src/adapter/chain.js';
import { sceneFor } from '../adapter/helpers.js';
import { jsonHash } from '../../src/bundle/safety.js';

function contextChainInput() {
  const model = { schemaVersion: 2, id: 'context', title: 'Context', description: 'Canonical source context', presentationProfile: 'archimate-application-v1',
    nodes: [{ id: 'app', label: 'App', body: 'Application context', kind: 'component', status: 'current', evidence: [], technical: { presentation: 'explained-v4', type: 'Component', responsibility: 'Serves requests' }, notation: { type: 'application-component' } }],
    edges: [], assets: {}, evidence: {}, layout: { family: 'semantic', positions: { app: { x: 0, y: 0 } } } };
  const chain = { schemaVersion: 3, question: 'Context?', rootViewId: 'view', views: [{ id: 'view', title: 'View', question: 'Which application?', family: 'semantic', presentationProfile: model.presentationProfile, maxNodes: 1, nodeIds: ['app'], edgeIds: [], layout: model.layout.positions ? { positions: model.layout.positions } : {} }], links: [] };
  const projected = projectView(model, chain, 'view');
  // Short legacy composed input produces the pre-fix native scope. This is the
  // existing synthetic conversion double, not official rendering evidence.
  const scene = sceneFor({ ...projected, description: 'Which application?\nCanonical source context' });
  return { model, chain, scenes: { view: scene }, assets: {} };
}

test('local ArchiMate chain saves both contexts without losing baseline drift checks', async t => {
  const { filename } = await setup(t);
  const input = contextChainInput();
  await fs.writeFile(filename, await saveChainBundle(input));
  const owner = await openLocalDocument({ filePath: filename });
  t.after(() => owner.close());
  const first = await owner.read();
  const saved = await owner.save({ revision: first.revision, text: await saveChainBundle(input) });
  assert.equal(saved.outcome, 'confirmed');
  const next = await owner.read();
  assert.deepEqual(next.bundle.model, input.model);
  assert.deepEqual(next.bundle.chain, input.chain);
  assert.deepEqual(next.bundle.scenes.view, sanitizeChainScene(input.scenes.view));
  const tampered = structuredClone(next.bundle);
  const scope = tampered.scenes.view.elements.find(e => e.id.endsWith(':scope'));
  scope.text = scope.originalText = 'Tampered context';
  const descriptor = tampered.manifest.scenes.find(row => row.viewId === 'view');
  descriptor.sha256 = await jsonHash(tampered.scenes.view);
  await assert.rejects(owner.save({ revision: next.revision, text: JSON.stringify(tampered) }), { code: 'SEMANTIC_DRIFT' });
  assert.deepEqual((await owner.read()).bundle, next.bundle);
});

import { sanitizeChainScene } from '../../src/bundle/scene.js';

test('rereading an admitted in-place authoring rebuild rotates the single-file save baseline', async t => {
  const { filename, text } = await setup(t);
  const owner = await openLocalDocument({ filePath: filename });
  t.after(() => owner.close());
  const opened = await owner.read();
  const rebuilt = documentInput();
  rebuilt.model.title = 'Revised document';
  const newText = await saveChainBundle(rebuilt);
  await fs.writeFile(filename, newText);
  await assert.rejects(owner.save({ revision: opened.revision, text }), { code: 'DOCUMENT_CHANGED' });
  const refreshed = await owner.read();
  assert.equal(refreshed.bundle.model.title, rebuilt.model.title);
  assert.notEqual(refreshed.revision, opened.revision);
  await assert.rejects(owner.save({ revision: opened.revision, text: newText }), { code: 'DOCUMENT_CHANGED' });
  await assert.rejects(owner.save({ revision: refreshed.revision, text }), { code: 'DOCUMENT_SCOPE' });
  const saved = await owner.save({ revision: refreshed.revision, text: newText });
  assert.equal(saved.outcome, 'confirmed');
  const replacement = filename + '.rebuilt';
  await fs.writeFile(replacement, text);
  await fs.rename(replacement, filename);
  await assert.rejects(owner.read(), { code: 'DOCUMENT_SCOPE' });
});
