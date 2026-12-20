import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createChainBundle, loadChainBundle, loadChainBundleForRebuild, saveChainBundle } from '../../src/bundle/chain.js';
import { BUNDLE_LIMITS, canonicalJson, jsonHash } from '../../src/bundle/safety.js';
import { compileDiagramSource, validateDiagramSource } from '../../src/authoring/diagramSource.js';
import { pageGroupId } from '../../src/adapter/page.js';
import { projectView } from '../../src/adapter/chain.js';
import { sceneFor } from '../adapter/helpers.js';
import { loadSketch } from '../../src/bundle/sketch.js';
import { openLocalDocument } from '../../src/bundle/localDocument.mjs';
import { createBuildProvenance } from '../../src/contract/provenance.js';
import { createProjectClient } from '../../src/bundle/projectClient.js';
import { originalMaterials } from '../../scripts/lib/original-materials.mjs';
import { createChainEditorSession } from '../../src/viewer/chainEditorSession.js';
import { openChainBundle } from '../../src/viewer/chainInstallation.js';
import { documentInput } from '../fixtures/document.mjs';

const rectangle = { id: 'rect-1', type: 'rectangle', x: 10, y: 20, width: 100, height: 60,
  version: 1, versionNonce: 101, updated: 1000 };
const drawing = { type: 'excalidraw', version: 2, elements: [rectangle], files: {}, appState: { gridSize: 10, selectedElementIds: { a: true } } };
function inputWithCanvases() {
  const input = documentInput();
  input.model.reading = {
    items: { [input.model.nodes[0].id]: ['diagram', 'sketch'] },
    files: {
      diagram: { kind: 'canvas', name: 'child.puml', canvasId: 'z', format: 'locus-map', title: 'Child', sourcePath: 'child.puml' },
      sketch: { kind: 'canvas', name: 'drawing.excalidraw', canvasId: 'a', format: 'excalidraw', title: 'Sketch' },
    },
  };
  return { ...input, canvases: new Map([['z', documentInput()], ['a', { drawing }]]) };
}
test('optional payload stays absent from old bundles and both canvas formats round trip deterministically', async () => {
  const plain = await createChainBundle(documentInput());
  for (const location of ['', 'manifest']) {
    const invalid = structuredClone(plain);
    const owner = location ? invalid.manifest : invalid;
    assert.equal(Object.hasOwn(owner, 'canvases'), false);
    owner.canvases = location ? [] : {};
    await assert.rejects(loadChainBundle(JSON.stringify(invalid)), { code: 'INVALID_SHAPE' });
  }
  assert.equal((await loadChainBundle(canonicalJson(plain))).canvases.size, 0);
  const input = inputWithCanvases();
  const text = await saveChainBundle(input);
  const loaded = await loadChainBundle(text);
  assert.equal(loaded.bundle.manifest.version, plain.manifest.version);
  const rows = loaded.bundle.manifest.canvases;
  assert.deepEqual(rows.map(row => row.path), ['canvases/a.excalidraw', 'canvases/z.locus-map.json']);
  for (const row of rows) assert.equal(row.sha256, await jsonHash(loaded.bundle.canvases[row.id]));
  assert.deepEqual(loaded.canvases.get('a').drawing.appState, { gridSize: 10 });
  assert.equal(loaded.canvases.get('z').loaded.canvases.size, 0);
  for (const child of [plain, { bundle: plain }]) {
    input.canvases = { a: { drawing }, z: child };
    assert.equal(await saveChainBundle(input), text);
  }
});

test('manifest, canonical drawings, size limits, key sets and maximum depth are enforced', async () => {
  const input = inputWithCanvases();
  const bundle = await createChainBundle(input);
  for (const [mutate, code] of [
    [b => { b.manifest.canvases[0].path = '../drawing'; }, 'INVALID_MANIFEST'],
    [b => { b.manifest.canvases.reverse(); }, 'INVALID_MANIFEST'],
    [b => { b.canvases.a.appState.gridSize++; }, 'INTEGRITY_MISMATCH'],
    [b => { delete b.canvases.a; }, 'CANVAS_SET_MISMATCH'],
    [b => { b.canvases.extra = {}; }, 'CANVAS_SET_MISMATCH'],
    [async b => {
      b.canvases.a.appState.zoom = 5;
      b.manifest.canvases[0].sha256 = await jsonHash(b.canvases.a);
    }, 'NONCANONICAL_CANVAS'],
    [async b => {
      b.canvases.z = bundle;
      b.manifest.canvases[1].sha256 = await jsonHash(bundle);
    }, 'NESTED_CANVAS_UNSUPPORTED'],
  ]) {
    const invalid = structuredClone(bundle);
    await mutate(invalid);
    await assert.rejects(loadChainBundle(JSON.stringify(invalid)), { code });
  }
  await assert.rejects(createChainBundle(input, { nested: true }), { code: 'NESTED_CANVAS_UNSUPPORTED' });
  input.canvases.set('z', { bundle });
  await assert.rejects(createChainBundle(input), { code: 'NESTED_CANVAS_UNSUPPORTED' });
  input.canvases.delete('z');
  await assert.rejects(createChainBundle(input), { code: 'CANVAS_SET_MISMATCH' });
  const oversizedInput = inputWithCanvases();
  oversizedInput.canvases.set('a', { drawing: { ...drawing, source: 'x'.repeat(BUNDLE_LIMITS.bundleBytes) } });
  await assert.rejects(createChainBundle(oversizedInput), { code: 'LIMIT_EXCEEDED' });
  const oversized = new Uint8Array(BUNDLE_LIMITS.bundleBytes + 1);
  await assert.rejects(loadChainBundle(oversized), { code: 'LIMIT_EXCEEDED' });
});

test('writer enforces the nesting budget across the assembled bundle', async () => {
  const input = inputWithCanvases();
  let metadata = 'leaf';
  for (let i = 1; i < BUNDLE_LIMITS.depth; i++) metadata = [metadata];
  const deep = { ...drawing, extensionMetadata: metadata };
  assert.deepEqual(loadSketch(JSON.stringify(deep)), deep);
  input.canvases.set('a', { drawing: deep });
  await assert.rejects(createChainBundle(input), { code: 'LIMIT_EXCEEDED' });
});

test('rebuilding the parent preserves admitted attachments and refuses an unsupported child', async () => {
  const original = await createChainBundle(inputWithCanvases());
  const parent = structuredClone(original);
  parent.manifest.semanticMappingVersion = 99;
  const text = canonicalJson(parent);
  await assert.rejects(loadChainBundle(text), { code: 'UNSUPPORTED_MAPPING_VERSION', rebuildAvailable: true });
  const { model, chain, assets, canvases } = await loadChainBundleForRebuild(text);
  const scenes = Object.fromEntries(chain.views.map(({ id }) => [id, sceneFor(projectView(model, chain, id))]));
  assert.deepEqual((await createChainBundle({ model, chain, assets, canvases, scenes })).canvases, original.canvases);

  const invalid = structuredClone(original);
  invalid.canvases.z.manifest.semanticMappingVersion = 98;
  invalid.manifest.canvases.find(row => row.id === 'z').sha256 = await jsonHash(invalid.canvases.z);
  for (const load of [loadChainBundle, loadChainBundleForRebuild]) {
    await assert.rejects(load(canonicalJson(invalid)), { code: 'UNSUPPORTED_MAPPING_VERSION', rebuildAvailable: false,
      detectedMappingVersion: 98, nestedCanvas: true });
  }
});

test('local save derives embedded page geometry and below-note offsets from the moved scene', async t => {
  const root = await mkdtemp(join(tmpdir(), 'canvas-page-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const filePath = join(root, 'parent.locus-map.json');
  const source = JSON.parse(await readFile(new URL('../fixtures/authoring/diagram-source-auto-lr.map.json', import.meta.url), 'utf8'));
  source.page = { legend: false, notes: [{ id: 'note', text: 'Below store', below: 'store' }] };
  source.layout.routing = 'orthogonal';
  const { model, chain } = compileDiagramSource(validateDiagramSource(source));
  const id = chain.rootViewId, projection = projectView(model, chain, id);
  const input = inputWithCanvases();
  const child = await createChainBundle({ model, chain, scenes: { [id]: sceneFor(projection) } });
  input.canvases.set('z', child);
  await writeFile(filePath, await saveChainBundle(input));
  const owner = await openLocalDocument({ filePath });
  t.after(() => owner.close());
  const packet = await owner.read();

  const scene = structuredClone(child.scenes[id]);
  for (const element of scene.elements.filter(item => item.groupIds?.includes(pageGroupId(projection)))) {
    element.x += 18;
    element.y += 12;
  }
  input.canvases.set('z', { model, chain: child.chain, scenes: { [id]: scene } });
  input.baselineCanvases = { z: child.scenes };
  const moved = await createChainBundle(input);
  assert.ok(moved.canvases.z.chain.views[0].page.notes[0].groupOffset);
  const saved = await owner.save({ revision: packet.revision, text: canonicalJson(moved) });
  assert.equal(saved.outcome, 'confirmed');
  const persisted = await readFile(filePath, 'utf8');
  for (const forge of [page => { page.notes[0].groupOffset.dx += 20; }, page => { delete page.geometry; }]) {
    const invalid = structuredClone(moved);
    forge(invalid.canvases.z.chain.views[0].page);
    invalid.canvases.z.manifest.chain.sha256 = await jsonHash(invalid.canvases.z.chain);
    invalid.manifest.canvases.find(row => row.id === 'z').sha256 = await jsonHash(invalid.canvases.z);
    await assert.rejects(owner.save({ revision: saved.revision, text: canonicalJson(invalid) }),
      error => ['DOCUMENT_SCOPE', 'SEMANTIC_DRIFT', 'PAGE_PART_POSITION_CHANGED'].includes(error.code));
    assert.equal(await readFile(filePath, 'utf8'), persisted);
  }
});

test('layout saves cannot remove, replace or invent the build versions of a map or its child', async t => {
  const root = await mkdtemp(join(tmpdir(), 'map-build-versions-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const input = inputWithCanvases();
  const child = input.canvases.get('z');
  const tools = { locusMap: '0.7.7', locusDraw: '0.9.6' };
  input.provenance = createBuildProvenance('source', tools, input.chain);
  child.provenance = createBuildProvenance('research', tools, child.chain);
  for (const [name, target] of [['parent', input], ['child', child]]) {
    const filePath = join(root, name + '.locus-map.json');
    const original = await saveChainBundle(input);
    await writeFile(filePath, original);
    const owner = await openLocalDocument({ filePath });
    const { revision } = await owner.read();
    const saved = target.provenance;
    delete target.provenance;
    const legacy = await saveChainBundle(input);
    target.provenance = createBuildProvenance(saved.route, { ...tools, locusDraw: '0.9.5' }, target.chain);
    const modified = await saveChainBundle(input);
    target.provenance = saved;
    try {
      for (const text of [legacy, modified]) await assert.rejects(owner.save({ revision, text }), { code: 'DOCUMENT_SCOPE' });
      assert.equal(await readFile(filePath, 'utf8'), original);
      assert.equal((await owner.save({ revision, text: original })).outcome, 'confirmed');
    } finally { await owner.close(); }
    await writeFile(filePath, legacy);
    const older = await openLocalDocument({ filePath });
    try {
      const { revision } = await older.read();
      await assert.rejects(older.save({ revision, text: original }), { code: 'DOCUMENT_SCOPE' });
      assert.equal(await readFile(filePath, 'utf8'), legacy);
    } finally { await older.close(); }
  }
});

test('embedded scene and drawing edits save through one outer document lock and revision', async t => {
  const root = await mkdtemp(join(tmpdir(), 'canvas-document-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const filePath = join(root, 'map.locus-map.json');
  const input = inputWithCanvases();
  const initial = await saveChainBundle(input);
  await writeFile(filePath, initial);
  const owner = await openLocalDocument({ filePath });
  t.after(() => owner.close());
  const packet = await owner.read();
  const installation = await openChainBundle(initial);
  t.after(installation.dispose);
  installation.binding = { writable: true, revision: packet.revision, client: owner };
  const session = createChainEditorSession(installation);
  const scene = structuredClone(session.getCanvasScene('z', 'overview'));
  const shape = scene.elements.find(element => element.type === 'rectangle' && element.customData?.locusMap?.kind === 'node');
  shape.strokeColor = '#778899';
  session.changeCanvasScene('z', 'overview', scene);
  const next = structuredClone(session.getCanvasDrawing('a'));
  next.appState.gridSize = 40;
  session.changeCanvasDrawing('a', JSON.stringify(next));
  assert.equal(session.hasCanvasChanged('z', 'overview'), true);
  assert.equal(session.hasCanvasChanged('a'), true);
  assert.equal(session.snapshot().dirty, true);
  assert.deepEqual(await session.save({}), { confirmed: true });
  assert.equal(session.snapshot().dirty, false);
  session.changeCanvasDrawing('a', { ...next, appState: { gridSize: 60 } });
  assert.equal(session.snapshot().dirty, true);
  const undoneDrawing = structuredClone(next);
  undoneDrawing.source = 'http://127.0.0.1:4180';
  undoneDrawing.elements[0] = { ...undoneDrawing.elements[0], version: 9, versionNonce: 999, updated: 5000 };
  session.changeCanvasDrawing('a', undoneDrawing);
  assert.equal(session.snapshot().dirty, false);
  assert.equal(session.snapshot().saveStatus, 'Saved to file');

  // Imported drawing baseline alignment keeps source provenance while allowing native Undo to clear dirty.
  const importedInput = inputWithCanvases();
  importedInput.canvases.set('a', { drawing: {
    ...drawing,
    source: 'https://excalidraw.com',
    appState: { viewBackgroundColor: '#ffffff' },
  } });
  const importedInstallation = await openChainBundle(await saveChainBundle(importedInput));
  t.after(importedInstallation.dispose);
  const importedSession = createChainEditorSession(importedInstallation);
  importedSession.rememberCanvasDrawingBaseline('a', {
    ...importedInstallation.canvases.get('a').drawing,
    source: 'http://127.0.0.1:4180',
    elements: importedInstallation.canvases.get('a').drawing.elements.map((el, i) => ({ ...el, index: `a${i}`, version: 2 })),
    appState: { viewBackgroundColor: '#ffffff', gridSize: 20, gridStep: 5, gridModeEnabled: false },
  });
  assert.equal(importedSession.snapshot().dirty, false);
  assert.equal(importedSession.hasCanvasChanged('a'), false);
  assert.equal(importedSession.getCanvasDrawing('a').source, 'https://excalidraw.com');
  assert.deepEqual(importedSession.getCanvasDrawing('a').appState, { viewBackgroundColor: '#ffffff' });
  importedSession.changeCanvasDrawing('a', {
    ...importedInstallation.canvases.get('a').drawing,
    source: 'http://127.0.0.1:4180',
    elements: [
      ...importedInstallation.canvases.get('a').drawing.elements,
      { id: 'rect-2', type: 'rectangle', x: 50, y: 50, width: 40, height: 40, version: 1 },
    ],
    appState: { viewBackgroundColor: '#ffffff', gridSize: 20, gridStep: 5, gridModeEnabled: false },
  });
  assert.equal(importedSession.snapshot().dirty, true);
  importedSession.changeCanvasDrawing('a', {
    ...importedInstallation.canvases.get('a').drawing,
    source: 'http://127.0.0.1:4180',
    elements: importedInstallation.canvases.get('a').drawing.elements.map((el, i) => ({
      ...el, index: `a${i}`, version: 7, versionNonce: 888, updated: 6000,
    })),
    appState: { viewBackgroundColor: '#ffffff', gridSize: 20, gridStep: 5, gridModeEnabled: false },
  });
  assert.equal(importedSession.snapshot().dirty, false);
  assert.equal(importedSession.hasCanvasChanged('a'), false);
  assert.equal(importedSession.getCanvasDrawing('a').source, 'https://excalidraw.com');
  assert.deepEqual(importedSession.getCanvasDrawing('a').appState, { viewBackgroundColor: '#ffffff' });

  // Hydrating an untouched drawing during an in-flight Save must not produce a false dirty state on Save ack.
  let resolveSlowSave, markSlowEntered;
  const slowEntered = new Promise(resolve => { markSlowEntered = resolve; });
  const slowClient = {
    async save() {
      markSlowEntered();
      await new Promise(resolve => { resolveSlowSave = resolve; });
      return { revision: 'rev-slow-2' };
    },
  };
  const slowInstallation = await openChainBundle(await saveChainBundle(importedInput));
  t.after(slowInstallation.dispose);
  slowInstallation.binding = { writable: true, revision: 'rev-slow-1', client: slowClient };
  const slowSession = createChainEditorSession(slowInstallation);
  const hydratedPayload = {
    ...slowInstallation.canvases.get('a').drawing,
    source: 'http://127.0.0.1:4180',
    elements: slowInstallation.canvases.get('a').drawing.elements.map((el, i) => ({ ...el, index: `a${i}`, version: 2 })),
    appState: { viewBackgroundColor: '#ffffff', gridSize: 20, gridStep: 5, gridModeEnabled: false },
  };
  const slowSavePromise = slowSession.save({});
  await slowEntered;
  slowSession.rememberCanvasDrawingBaseline('a', hydratedPayload);
  resolveSlowSave();
  assert.deepEqual(await slowSavePromise, { confirmed: true });
  assert.equal(slowSession.snapshot().dirty, false);
  assert.equal(slowSession.version, 0);
  assert.equal(slowSession.snapshot().saveStatus, 'Saved to file');
  assert.equal(slowSession.getCanvasDrawing('a').source, 'https://excalidraw.com');

  // If edited after hydrating during Save, ack still clears back to clean once undone to the hydrated baseline.
  let resolveEditSave, markEditEntered;
  const editEntered = new Promise(resolve => { markEditEntered = resolve; });
  const slowEditClient = {
    async save() {
      markEditEntered();
      await new Promise(resolve => { resolveEditSave = resolve; });
      return { revision: 'rev-slow-3' };
    },
  };
  const slowEditInstall = await openChainBundle(await saveChainBundle(importedInput));
  t.after(slowEditInstall.dispose);
  slowEditInstall.binding = { writable: true, revision: 'rev-slow-1', client: slowEditClient };
  const slowEditSession = createChainEditorSession(slowEditInstall);
  const slowEditPromise = slowEditSession.save({});
  await editEntered;
  slowEditSession.rememberCanvasDrawingBaseline('a', hydratedPayload);
  slowEditSession.changeCanvasDrawing('a', {
    ...hydratedPayload,
    elements: [...hydratedPayload.elements, { id: 'rect-slow', type: 'rectangle', x: 10, y: 10, width: 20, height: 20, version: 1 }],
  });
  resolveEditSave();
  assert.deepEqual(await slowEditPromise, { confirmed: true });
  assert.equal(slowEditSession.snapshot().dirty, true);
  slowEditSession.changeCanvasDrawing('a', {
    ...hydratedPayload,
    elements: hydratedPayload.elements.map(el => ({ ...el, version: 12, versionNonce: 42, updated: 999 })),
  });
  assert.equal(slowEditSession.snapshot().dirty, false);
  assert.equal(slowEditSession.getCanvasDrawing('a').source, 'https://excalidraw.com');

  // Reopening an already-edited drawing during Save must align Undo cleanly while keeping any later edit dirty.
  let resolveReopenSave, markReopenEntered;
  const reopenEntered = new Promise(resolve => { markReopenEntered = resolve; });
  const reopenInstall = await openChainBundle(await saveChainBundle(importedInput));
  t.after(reopenInstall.dispose);
  reopenInstall.binding = { writable: true, revision: 'rev-reopen-1', client: {
    async save() {
      markReopenEntered();
      await new Promise(resolve => { resolveReopenSave = resolve; });
      return { revision: 'rev-reopen-2' };
    },
  } };
  const reopenSession = createChainEditorSession(reopenInstall);
  const editedD1 = {
    ...reopenInstall.canvases.get('a').drawing,
    source: 'https://excalidraw.com',
    elements: [...reopenInstall.canvases.get('a').drawing.elements,
      { id: 'rect-d1', type: 'rectangle', x: 15, y: 15, width: 30, height: 30, version: 1 }],
    appState: { viewBackgroundColor: '#ffffff' },
  };
  const hydratedD1 = {
    ...editedD1,
    source: 'http://127.0.0.1:4180',
    elements: editedD1.elements.map((el, i) => ({ ...el, index: `a${i}`, version: 2 })),
    appState: { viewBackgroundColor: '#ffffff', gridSize: 20, gridStep: 5, gridModeEnabled: false },
  };
  reopenSession.changeCanvasDrawing('a', editedD1);
  assert.equal(reopenSession.snapshot().dirty, true);
  const reopenSavePromise = reopenSession.save({});
  await reopenEntered;
  reopenSession.rememberCanvasDrawingBaseline('a', hydratedD1);
  assert.equal(reopenSession.snapshot().dirty, true);
  resolveReopenSave();
  assert.deepEqual(await reopenSavePromise, { confirmed: true });
  assert.equal(reopenSession.snapshot().dirty, false);
  reopenSession.changeCanvasDrawing('a', {
    ...hydratedD1,
    elements: [...hydratedD1.elements, { id: 'rect-d2', type: 'rectangle', x: 55, y: 55, width: 25, height: 25, version: 1 }],
  });
  assert.equal(reopenSession.snapshot().dirty, true);
  reopenSession.changeCanvasDrawing('a', {
    ...hydratedD1,
    elements: hydratedD1.elements.map(el => ({ ...el, version: 14, versionNonce: 51, updated: 7000 })),
  });
  assert.equal(reopenSession.snapshot().dirty, false);
  assert.equal(reopenSession.getCanvasDrawing('a').source, 'https://excalidraw.com');

  // If a newer edit D2 lands during Save after D1 hydrated, Save stays dirty and Undo to D1 clears dirty.
  let resolveRaceSave, markRaceEntered;
  const raceEntered = new Promise(resolve => { markRaceEntered = resolve; });
  const raceInstall = await openChainBundle(await saveChainBundle(importedInput));
  t.after(raceInstall.dispose);
  raceInstall.binding = { writable: true, revision: 'rev-race-1', client: {
    async save() {
      markRaceEntered();
      await new Promise(resolve => { resolveRaceSave = resolve; });
      return { revision: 'rev-race-2' };
    },
  } };
  const raceSession = createChainEditorSession(raceInstall);
  raceSession.changeCanvasDrawing('a', editedD1);
  const raceSavePromise = raceSession.save({});
  await raceEntered;
  raceSession.rememberCanvasDrawingBaseline('a', hydratedD1);
  raceSession.changeCanvasDrawing('a', {
    ...hydratedD1,
    elements: [...hydratedD1.elements, { id: 'rect-d2-race', type: 'rectangle', x: 60, y: 60, width: 25, height: 25, version: 1 }],
  });
  resolveRaceSave();
  assert.deepEqual(await raceSavePromise, { confirmed: true });
  assert.equal(raceSession.snapshot().dirty, true);
  raceSession.changeCanvasDrawing('a', {
    ...hydratedD1,
    elements: hydratedD1.elements.map(el => ({ ...el, version: 15, versionNonce: 52, updated: 8000 })),
  });
  assert.equal(raceSession.snapshot().dirty, false);
  assert.equal(raceSession.getCanvasDrawing('a').source, 'https://excalidraw.com');
  const editedScene = structuredClone(session.getCanvasScene('z', 'overview'));
  editedScene.elements.find(el => el.id === shape.id).strokeColor = '#000000';
  session.changeCanvasScene('z', 'overview', editedScene);
  assert.equal(session.snapshot().dirty, true);
  const undoneScene = structuredClone(scene);
  const undoneShape = undoneScene.elements.find(el => el.id === shape.id);
  undoneShape.version = (undoneShape.version ?? 1) + 4;
  undoneShape.versionNonce = 777;
  undoneShape.updated = 9000;
  session.changeCanvasScene('z', 'overview', undoneScene);
  assert.equal(session.snapshot().dirty, false);
  assert.equal(session.snapshot().saveStatus, 'Saved to file');
  assert.equal(session.getCanvasScene('z', 'overview').elements.find(el => el.id === shape.id).versionNonce, 777);
  assert.equal(session.hasCanvasChanged('a'), true);
  const savedDrawing = session.getCanvasDrawing('a'), version = session.version;
  assert.throws(() => session.changeCanvasDrawing('a', { ...next, elements: [{}] }));
  assert.equal(session.getCanvasDrawing('a'), savedDrawing);
  assert.equal(session.version, version);
  const persisted = await readFile(filePath, 'utf8');
  const { canvases } = await loadChainBundle(persisted);
  assert.equal(canvases.get('a').drawing.appState.gridSize, 40);
  assert.equal(canvases.get('z').loaded.scenes.overview.elements.find(e => e.id === shape.id).strokeColor, '#778899');
  input.canvases.get('z').model.description = 'Changed meaning';
  await assert.rejects(owner.save({ revision: session.savedRevision, text: await saveChainBundle(input) }), { code: 'DOCUMENT_SCOPE' });
  assert.equal(await readFile(filePath, 'utf8'), persisted);
  await writeFile(join(root, 'child.puml'), 'original');
  if (process.platform !== 'win32') {
    await writeFile(join(root, 'zed'), '#!/bin/sh\nexit 0\n', { mode: 0o700 });
    const previousPath = process.env.PATH;
    process.env.PATH = root;
    try {
      assert.equal((await (await originalMaterials(root)).describe(packet)).originals.diagram, 'available');
    } finally {
      process.env.PATH = previousPath;
    }
  }
});

test('preview reads either format with GET and no write capability', async () => {
  const requested = [];
  const client = createProjectClient({ url: 'http://localhost/?project=p#write=secret', fetcher: async (url, options) => {
    requested.push({ url, options });
    const map = new URL(url).searchParams.get('map');
    const value = { project: 'p', map, relativePath: map, readOnly: true, revision: 'rev',
      ...(map.endsWith('.excalidraw') ? { kind: 'sketch', bundle: drawing } : { bundle: { model: { id: 'model' } } }) };
    return { ok: true, json: async () => value };
  } });
  for (const map of ['one.locus-map.json', 'nested/two.excalidraw']) {
    assert.equal((await client.previewDocument(map)).path, map);
    const { url, options } = requested.at(-1);
    assert.equal(new URL(url).pathname, '/api/project/document');
    assert.equal(options.method, 'GET');
    assert.equal(new Headers(options.headers).has('X-Locus-Write'), false);
  }
  await assert.rejects(client.previewDocument('../escape.excalidraw'));
  assert.equal(requested.length, 2);
});

test('preview refuses writable responses and malformed read-only sketches', async () => {
  for (const [map, readOnly, bundle] of [
    ['map.locus-map.json', false, { model: { id: 'model' } }],
    ['sketch.excalidraw', false, drawing],
    ['sketch.excalidraw', true, { type: 'excalidraw', version: 2, elements: [] }],
    ['sketch.excalidraw', true, { ...drawing, elements: [{}] }],
  ]) {
    const client = createProjectClient({ url: 'http://localhost/?project=p#write=secret', fetcher: async () => ({
      ok: true, json: async () => ({ project: 'p', map, relativePath: map, readOnly, revision: 'rev', bundle,
        ...(map.endsWith('.excalidraw') && { kind: 'sketch' }) }),
    }) });
    await assert.rejects(client.previewDocument(map), { code: 'INVALID_RESPONSE' });
  }
});

test('previewDocument admits map IDs ending in .excalidraw and still enforces read-only responses', async () => {
  const legacyMap = 'legacy.excalidraw';
  const legacyPath = 'maps/legacy.locus-map.json';
  const catalogResponse = {
    project: 'p',
    entry: { map: legacyMap, view: 'overview' },
    documents: [{
      id: legacyMap,
      modelId: 'legacy-model',
      relativePath: legacyPath,
      title: 'Legacy Map',
      status: 'available',
      views: [{ id: 'overview', title: 'Overview', family: 'semantic', depth: 0 }],
    }],
    links: [],
  };
  let responseReadOnly = true;
  let previewSketchResponse = false;
  const client = createProjectClient({
    url: 'http://localhost/?project=p#write=secret',
    fetcher: async url => {
      const target = new URL(url);
      if (target.pathname === '/api/project') return { ok: true, json: async () => catalogResponse };
      if (target.pathname === '/api/project/open') {
        return {
          ok: true,
          json: async () => ({
            project: 'p',
            map: legacyMap,
            relativePath: legacyPath,
            readOnly: false,
            revision: 'rev-1',
            bundle: { model: { id: 'legacy-model' } },
          }),
        };
      }
      if (previewSketchResponse) {
        return {
          ok: true,
          json: async () => ({
            project: 'p',
            map: legacyMap,
            relativePath: legacyMap,
            kind: 'sketch',
            readOnly: true,
            revision: 'rev-1',
            bundle: drawing,
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({
          project: 'p',
          map: legacyMap,
          relativePath: legacyPath,
          readOnly: responseReadOnly,
          revision: 'rev-1',
          bundle: { model: { id: 'legacy-model' } },
        }),
      };
    },
  });
  // Direct preview before readCatalog uses response kind (`undefined` -> map validator).
  assert.equal((await client.previewDocument(legacyMap)).path, legacyPath);
  // After readCatalog, catalog binding kind ('map') rejects mismatched read-only sketch responses.
  await client.readCatalog();
  assert.equal((await client.previewDocument(legacyMap)).path, legacyPath);
  previewSketchResponse = true;
  await assert.rejects(client.previewDocument(legacyMap), { code: 'INVALID_RESPONSE' });
  previewSketchResponse = false;
  // Opening the map via document().read() preserves kind: 'map' on the binding.
  assert.equal((await client.document(legacyMap).read()).path, legacyPath);
  assert.equal((await client.previewDocument(legacyMap)).path, legacyPath);
  previewSketchResponse = true;
  await assert.rejects(client.previewDocument(legacyMap), { code: 'INVALID_RESPONSE' });
  previewSketchResponse = false;
  // Writable responses are still refused even when ID ends in .excalidraw.
  responseReadOnly = false;
  await assert.rejects(client.previewDocument(legacyMap), { code: 'INVALID_RESPONSE' });
});

test('failed child image preparation releases both child and outer URL leases', async t => {
  const input = inputWithCanvases();
  const png = await readFile(new URL('../fixtures/contract/assets/request-flow.png', import.meta.url));
  for (const document of [input, input.canvases.get('z')]) {
    document.model.assets = { image: { path: 'assets/image.png', mimeType: 'image/png', alt: 'Image' } };
    document.assets = { image: png };
  }
  const text = await saveChainBundle(input);
  const created = [], revoked = [];
  t.mock.method(URL, 'createObjectURL', () => {
    const url = 'blob:fixture-' + created.length;
    created.push(url);
    return url;
  });
  t.mock.method(URL, 'revokeObjectURL', url => revoked.push(url));
  const original = Object.getOwnPropertyDescriptor(globalThis, 'Image');
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'Image', original);
    else delete globalThis.Image;
  });
  globalThis.Image = class {
    naturalWidth = 1;
    naturalHeight = 1;
    async decode() { if (created.length === 2) throw new Error('Failed to decode child.'); }
    removeAttribute() {}
  };
  await assert.rejects(openChainBundle(text), { code: 'INVALID_ASSET' });
  assert.equal(created.length, 2);
  assert.deepEqual(revoked.sort(), created.sort());
});
