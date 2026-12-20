import assert from 'node:assert/strict';
import test from 'node:test';
import { Scene } from '@locus-forge/locus-draw';
import {
  PROVENANCE_ROUTES,
  PROVENANCE_SCHEMA_VERSION,
  buildCaption,
  createBuildProvenance,
  isExactPackageVersion,
  validateBundleProvenanceAgainstChain,
  validateBundleProvenanceShape,
} from '../../src/contract/provenance.js';
import {
  createChainBundle,
  loadChainBundle,
  loadChainBundleForRebuild,
  saveChainBundle,
} from '../../src/bundle/chain.js';
import { prepareChainBundle } from '../../src/bundle/chainBrowser.js';
import { canonicalJson, jsonHash } from '../../src/bundle/safety.js';
import { projectView } from '../../src/adapter/chain.js';
import { compileDiagramSource } from '../../src/authoring/diagramSource.js';
import { compileDrawSceneSource, validateDrawSceneSource } from '../../src/authoring/drawSceneSource.js';
import { createChainEditorSession } from '../../src/viewer/chainEditorSession.js';
import { openChainBundle } from '../../src/viewer/chainInstallation.js';
import { sceneFor } from '../adapter/helpers.js';
import { documentInput } from '../fixtures/document.mjs';
import { errorCode, inputFor } from './helpers.js';

const TOOLS_A = Object.freeze({ locusMap: '0.7.7', locusDraw: '0.9.6' });
const TOOLS_B = Object.freeze({ locusMap: '0.7.5', locusDraw: '0.9.4' });
const TOOLS_PREVIEW = Object.freeze({ locusMap: '0.7.8-dev.20261220.g1a2b3c4', locusDraw: '0.9.7-rc.1+build.42' });

function makeDrawSource(id = 'prov-source') {
  return {
    schemaVersion: 1,
    profile: 'c4-reference-v1',
    id,
    title: 'Provenance Source',
    question: 'How does the API talk to the store?',
    layout: { mode: 'auto' },
    nodes: [
      { id: 'api', label: 'API', kind: 'container', technology: 'Node.js', body: 'Handles requests.' },
      { id: 'store', label: 'Store', kind: 'store', technology: 'PostgreSQL', body: 'Persists rows.' },
    ],
    relations: [
      { id: 'api-store', from: 'api', to: 'store', label: 'Writes' },
    ],
  };
}

function makeDrawSceneFixture() {
  const scene = new Scene({ style: 'default', seed: 17 });
  const box = scene.rect(40, 40, 220, 96, { strokeColor: '#475569' });
  const label = scene.text(64, 72, 'Gateway', { width: 172, size: 16, family: 2 });
  scene.group([box, label]);
  const validated = validateDrawSceneSource({
    profile: 'draw-scene-v1',
    id: 'prov-scene',
    title: 'Gateway Scene',
    question: 'What is shown?',
    scene: scene.toSnapshot(),
    nodes: [{ id: 'gateway', label: 'Gateway', elementIds: [box.id, label.id], anchorId: box.id }],
    relations: [],
  });
  const compiled = compileDrawSceneSource(validated, null, { validated: true });
  return {
    model: compiled.model,
    chain: compiled.chain,
    scenes: { [compiled.chain.rootViewId]: compiled.scene },
    assets: {},
    viewId: compiled.chain.rootViewId,
  };
}

async function chainFixture(family = 'component', { presentationProfile } = {}) {
  if (presentationProfile === 'c4-reference-v1') {
    const compiled = compileDiagramSource(makeDrawSource());
    const model = { ...compiled.model, layout: { ...compiled.model.layout, family } };
    const viewId = compiled.chain.rootViewId;
    const chain = {
      ...compiled.chain,
      views: compiled.chain.views.map(view => ({ ...view, family })),
    };
    const projected = projectView(model, chain, viewId);
    return { model, chain, scenes: { [viewId]: sceneFor(projected) }, assets: {}, viewId };
  }
  const base = await inputFor(family);
  const model = presentationProfile
    ? { ...base.model, schemaVersion: 2, presentationProfile }
    : base.model;
  const viewId = 'overview';
  const chain = {
    schemaVersion: presentationProfile ? 3 : 2,
    question: 'Which components collaborate?',
    rootViewId: viewId,
    views: [{
      id: viewId,
      title: 'Overview',
      question: 'Which components collaborate?',
      family,
      ...(presentationProfile ? { presentationProfile } : {}),
      maxNodes: model.nodes.length,
      nodeIds: model.nodes.map(node => node.id),
      edgeIds: model.edges.map(edge => edge.id),
    }],
    links: [],
  };
  const projected = projectView(model, chain, viewId);
  return { model, chain, scenes: { [viewId]: sceneFor(projected) }, assets: base.assets, viewId };
}

test('buildCaption and isExactPackageVersion format exact semver tools and reject malformed or unsafe inputs', () => {
  assert.equal(buildCaption(TOOLS_A), 'Locus Map 0.7.7 · Locus Draw 0.9.6');
  assert.equal(
    buildCaption(TOOLS_PREVIEW),
    'Locus Map 0.7.8-dev.20261220.g1a2b3c4 · Locus Draw 0.9.7-rc.1+build.42',
  );
  assert.equal(isExactPackageVersion('0.7.7'), true);
  assert.equal(isExactPackageVersion('0.7.7-dev.20261220.g1a2b3c4'), true);
  assert.equal(isExactPackageVersion('1.2.3+build.1'), true);
  assert.equal(isExactPackageVersion('1.2.3-01rc+build.002'), true);

  for (const bad of [
    '',
    'v0.7.7',
    '^0.9.6',
    '~0.9.6',
    '0.7',
    '0.7.7 ',
    ' 0.7.7',
    '0.7.7-',
    '0.7.7+',
    '0.07.7',
    '0.7.7-rc.01',
    '0.7.7-a..b',
    '0.7.7-.a',
    '0.7.7\n',
    `1.0.0-${'a'.repeat(60)}`,
    null,
    undefined,
    77,
    {},
  ]) {
    assert.equal(isExactPackageVersion(bad), false, `expected invalid version: ${String(bad)}`);
    assert.equal(buildCaption({ locusMap: bad, locusDraw: '0.9.6' }), null);
    assert.equal(buildCaption({ locusMap: '0.7.7', locusDraw: bad }), null);
  }

  for (const badTools of [null, undefined, '', 42, [], new Date(), {}]) {
    assert.equal(buildCaption(badTools), null);
  }

  // Accessor getter must never execute.
  let getterRan = false;
  const withGetter = { locusDraw: '0.9.6' };
  Object.defineProperty(withGetter, 'locusMap', {
    enumerable: true,
    get() {
      getterRan = true;
      return '0.7.7';
    },
  });
  assert.equal(buildCaption(withGetter), null);
  assert.equal(getterRan, false);
});

test('createBuildProvenance constructs frozen provenance aligned with chain and rejects invalid routes, versions, or getters', async () => {
  assert.deepEqual(PROVENANCE_ROUTES, ['source', 'research']);

  const profiled = await chainFixture('semantic', { presentationProfile: 'c4-reference-v1' });
  const fromSource = createBuildProvenance('source', TOOLS_A, profiled.chain);
  assert.deepEqual(fromSource, {
    schemaVersion: PROVENANCE_SCHEMA_VERSION,
    route: 'source',
    tools: { locusMap: '0.7.7', locusDraw: '0.9.6' },
    views: [{ viewId: profiled.viewId, presentationProfile: 'c4-reference-v1' }],
  });
  assert.equal(Object.isFrozen(fromSource), true);
  assert.equal(Object.isFrozen(fromSource.tools), true);
  assert.equal(Object.isFrozen(fromSource.views), true);
  assert.equal(Object.isFrozen(fromSource.views[0]), true);

  const unprofiled = await chainFixture('semantic');
  const fromResearch = createBuildProvenance('research', TOOLS_PREVIEW, unprofiled.chain);
  assert.deepEqual(fromResearch, {
    schemaVersion: 1,
    route: 'research',
    tools: TOOLS_PREVIEW,
    views: [{ viewId: unprofiled.viewId }],
  });
  assert.equal(Object.hasOwn(fromResearch.views[0], 'presentationProfile'), false);

  // Mixed multi-view chain preserves order and per-view optional presentationProfile.
  const mixedChain = {
    views: [
      { id: 'overview', presentationProfile: 'c4-reference-v1' },
      { id: 'detail' },
      { id: 'scene', presentationProfile: 'draw-scene-v1' },
    ],
  };
  const mixed = createBuildProvenance('source', TOOLS_A, mixedChain);
  assert.deepEqual(mixed.views, [
    { viewId: 'overview', presentationProfile: 'c4-reference-v1' },
    { viewId: 'detail' },
    { viewId: 'scene', presentationProfile: 'draw-scene-v1' },
  ]);

  for (const badRoute of ['dsl', 'viewer-rebuild', 'manual', '', null, undefined]) {
    assert.throws(() => createBuildProvenance(badRoute, TOOLS_A, profiled.chain), errorCode('INVALID_MANIFEST'));
  }
  assert.throws(() => createBuildProvenance('source', { ...TOOLS_A, extra: '1.0.0' }, profiled.chain), errorCode('INVALID_SHAPE'));
  assert.throws(() => createBuildProvenance('source', { locusMap: 'v0.7.7', locusDraw: '0.9.6' }, profiled.chain), errorCode('INVALID_MANIFEST'));
  assert.throws(() => createBuildProvenance('source', TOOLS_A, { views: [] }), errorCode('INVALID_MANIFEST'));
  assert.throws(() => createBuildProvenance('source', TOOLS_A, null), errorCode('INVALID_JSON'));

  let getterRan = false;
  const getterTools = { locusDraw: '0.9.6' };
  Object.defineProperty(getterTools, 'locusMap', {
    enumerable: true,
    get() {
      getterRan = true;
      return '0.7.7';
    },
  });
  assert.throws(() => createBuildProvenance('source', getterTools, profiled.chain), errorCode('INVALID_JSON'));
  assert.equal(getterRan, false);

  // Direct shape validation rejects sparse or extended arrays.
  const sparseViews = new Array(1);
  assert.throws(
    () => validateBundleProvenanceShape({ schemaVersion: 1, route: 'source', tools: TOOLS_A, views: sparseViews }),
    errorCode('INVALID_JSON'),
  );
  const extendedViews = [{ viewId: 'overview' }];
  extendedViews.extra = true;
  assert.throws(
    () => validateBundleProvenanceShape({ schemaVersion: 1, route: 'source', tools: TOOLS_A, views: extendedViews }),
    errorCode('INVALID_JSON'),
  );
});

test('manifest.provenance enforces closed exactKeys, versions, chain consistency, and preserves canonical digests', async () => {
  const profiled = await chainFixture('semantic', { presentationProfile: 'c4-reference-v1' });
  const provenance = createBuildProvenance('source', TOOLS_A, profiled.chain);

  const withoutProv = await createChainBundle(profiled);
  const withProv = await createChainBundle({ ...profiled, provenance });

  assert.equal(Object.hasOwn(withoutProv.manifest, 'provenance'), false);
  assert.deepEqual(withProv.manifest.provenance, provenance);
  assert.deepEqual(withProv.manifest.model, withoutProv.manifest.model);
  assert.deepEqual(withProv.manifest.chain, withoutProv.manifest.chain);
  assert.deepEqual(withProv.manifest.scenes, withoutProv.manifest.scenes);
  assert.equal(withProv.manifest.version, withoutProv.manifest.version);
  assert.equal(withProv.manifest.semanticMappingVersion, withoutProv.manifest.semanticMappingVersion);

  const loaded = await loadChainBundle(JSON.stringify(withProv));
  assert.deepEqual(loaded.provenance, provenance);
  assert.equal(Object.isFrozen(loaded.provenance), true);
  assert.equal(buildCaption(loaded.provenance.tools), 'Locus Map 0.7.7 · Locus Draw 0.9.6');

  // Draw Scene v4 bundle round-trips with provenance as well.
  const drawScene = makeDrawSceneFixture();
  const drawSceneProv = createBuildProvenance('source', TOOLS_A, drawScene.chain);
  const loadedDrawScene = await loadChainBundle(await saveChainBundle({ ...drawScene, provenance: drawSceneProv }));
  assert.deepEqual(loadedDrawScene.provenance, drawSceneProv);

  // Closed schema rejects missing fields, extra fields (including #157-only fields), bad routes/versions, and chain drift.
  const mutations = [
    [b => { b.manifest.provenance = null; }, 'INVALID_JSON'],
    [b => { b.manifest.provenance.extra = true; }, 'INVALID_SHAPE'],
    [b => { delete b.manifest.provenance.route; }, 'INVALID_SHAPE'],
    [b => { b.manifest.provenance.tools.extra = '1.0.0'; }, 'INVALID_SHAPE'],
    [b => { b.manifest.provenance.views[0].extra = 'x'; }, 'INVALID_SHAPE'],
    [b => { b.manifest.provenance.views[0].diagramType = 'c4-component'; }, 'INVALID_SHAPE'],
    [b => { b.manifest.provenance.views[0].requestedProfile = 'c4-reference-v1'; }, 'INVALID_SHAPE'],
    [b => { b.manifest.provenance.views[0].style = 'handwritten'; }, 'INVALID_SHAPE'],
    [b => { b.manifest.provenance.views[0].handwrittenCardFill = 'hachure'; }, 'INVALID_SHAPE'],
    [b => { b.manifest.provenance.schemaVersion = 2; }, 'INVALID_MANIFEST'],
    [b => { b.manifest.provenance.schemaVersion = '1'; }, 'INVALID_MANIFEST'],
    [b => { b.manifest.provenance.route = 'dsl'; }, 'INVALID_MANIFEST'],
    [b => { b.manifest.provenance.route = 'viewer-rebuild'; }, 'INVALID_MANIFEST'],
    [b => { b.manifest.provenance.route = 'unknown'; }, 'INVALID_MANIFEST'],
    [b => { b.manifest.provenance.tools.locusMap = 'v0.7.7'; }, 'INVALID_MANIFEST'],
    [b => { b.manifest.provenance.tools.locusDraw = '^0.9.6'; }, 'INVALID_MANIFEST'],
    [b => { b.manifest.provenance.tools.locusDraw = '0.9.6-'; }, 'INVALID_MANIFEST'],
    [b => { b.manifest.provenance.views[0].viewId = 'other'; }, 'INVALID_MANIFEST'],
    [b => { b.manifest.provenance.views[0].presentationProfile = 'editorial-v5'; }, 'INVALID_MANIFEST'],
    [b => { delete b.manifest.provenance.views[0].presentationProfile; }, 'INVALID_MANIFEST'],
    [b => { b.manifest.provenance.views = []; }, 'INVALID_MANIFEST'],
    [b => { b.manifest.provenance.views.push({ viewId: profiled.viewId, presentationProfile: 'c4-reference-v1' }); }, 'INVALID_MANIFEST'],
  ];
  for (const [mutate, code] of mutations) {
    const tampered = structuredClone(withProv);
    mutate(tampered);
    await assert.rejects(loadChainBundle(JSON.stringify(tampered)), errorCode(code));
  }

  // Unprofiled views must reject a fabricated presentationProfile in provenance.
  const unprofiled = await chainFixture('semantic');
  await assert.rejects(createChainBundle({
    ...unprofiled,
    provenance: {
      schemaVersion: 1,
      route: 'research',
      tools: TOOLS_A,
      views: [{ viewId: unprofiled.viewId, presentationProfile: 'c4-reference-v1' }],
    },
  }), errorCode('INVALID_MANIFEST'));

  // Explicit null provenance on createChainBundle fails closed.
  await assert.rejects(createChainBundle({ ...profiled, provenance: null }), errorCode('INVALID_JSON'));

  // Duplicate JSON keys and accessor getters fail closed.
  const dupText = JSON.stringify(withProv).replace('"route":"source"', '"route":"source","route":"research"');
  await assert.rejects(loadChainBundle(dupText), errorCode('DUPLICATE_KEY'));

  let getterRan = false;
  const getterProv = {};
  Object.defineProperty(getterProv, 'schemaVersion', {
    enumerable: true,
    get() {
      getterRan = true;
      return 1;
    },
  });
  await assert.rejects(createChainBundle({ ...profiled, provenance: getterProv }), errorCode('INVALID_JSON'));
  assert.equal(getterRan, false);

  // Direct validateBundleProvenanceAgainstChain catches reversed multi-view order.
  const twoViews = { views: [{ id: 'a' }, { id: 'b' }] };
  assert.throws(
    () => validateBundleProvenanceAgainstChain({
      schemaVersion: 1,
      route: 'research',
      tools: TOOLS_A,
      views: [{ viewId: 'b' }, { viewId: 'a' }],
    }, twoViews),
    errorCode('INVALID_MANIFEST'),
  );
});

test('older bundles without provenance (v3, retired compact-b-structure-v1, v4) stay without provenance across load and save', async () => {
  const legacyUnprofiled = await chainFixture('semantic');
  const savedUnprofiled = await saveChainBundle(legacyUnprofiled);
  const loadedUnprofiled = await loadChainBundle(savedUnprofiled);
  assert.equal(loadedUnprofiled.provenance, undefined);
  assert.equal(Object.hasOwn(loadedUnprofiled, 'provenance'), false);
  assert.equal(Object.hasOwn(loadedUnprofiled.bundle.manifest, 'provenance'), false);
  const resavedUnprofiled = JSON.parse(await saveChainBundle(loadedUnprofiled));
  assert.equal(Object.hasOwn(resavedUnprofiled.manifest, 'provenance'), false);

  const legacyCompact = await chainFixture('component', { presentationProfile: 'compact-b-structure-v1' });
  const loadedCompact = await loadChainBundle(await saveChainBundle(legacyCompact));
  assert.equal(loadedCompact.provenance, undefined);
  assert.equal(Object.hasOwn(loadedCompact, 'provenance'), false);
  assert.equal(loadedCompact.model.presentationProfile, 'compact-b-structure-v1');
  const resavedCompact = JSON.parse(await saveChainBundle(loadedCompact));
  assert.equal(Object.hasOwn(resavedCompact.manifest, 'provenance'), false);

  const legacyV4 = await chainFixture('semantic', { presentationProfile: 'c4-reference-v1' });
  const loadedV4 = await loadChainBundle(await saveChainBundle(legacyV4));
  assert.equal(loadedV4.provenance, undefined);
  assert.equal(Object.hasOwn(loadedV4.bundle.manifest, 'provenance'), false);
});

test('nested canvas repackaging, browser preparation, editor Save, and outer rebuild preserve independent provenance and never synthesize unknown builds', async () => {
  const outerBase = documentInput();
  const childWithProvBase = documentInput();
  const childLegacyBase = documentInput();
  const outerProv = createBuildProvenance('source', TOOLS_A, outerBase.chain);
  const childProv = createBuildProvenance('research', TOOLS_B, childWithProvBase.chain);

  const childWithProvBundle = await createChainBundle({ ...childWithProvBase, provenance: childProv });
  const childLegacyBundle = await createChainBundle(childLegacyBase);

  const outerModel = {
    ...outerBase.model,
    reading: {
      files: {
        childProvFile: {
          kind: 'canvas',
          name: 'child-prov.locus-map.json',
          canvasId: 'child-prov',
          format: 'locus-map',
          title: 'Child With Provenance',
        },
        childLegacyFile: {
          kind: 'canvas',
          name: 'child-legacy.locus-map.json',
          canvasId: 'child-legacy',
          format: 'locus-map',
          title: 'Legacy Child',
        },
      },
      items: { [outerBase.model.nodes[0].id]: ['childProvFile', 'childLegacyFile'] },
    },
  };

  // 1. Save outer with provenance + one child with distinct provenance + one legacy child without provenance.
  const saved = await saveChainBundle({
    model: outerModel,
    chain: outerBase.chain,
    scenes: outerBase.scenes,
    assets: outerBase.assets,
    provenance: outerProv,
    canvases: new Map([
      ['child-prov', { bundle: childWithProvBundle }],
      ['child-legacy', { bundle: childLegacyBundle }],
    ]),
  });

  const loaded = await loadChainBundle(saved);
  assert.deepEqual(loaded.provenance, outerProv);
  assert.deepEqual(loaded.canvases.get('child-prov').loaded.provenance, childProv);
  assert.equal(loaded.canvases.get('child-legacy').loaded.provenance, undefined);
  assert.equal(Object.hasOwn(loaded.canvases.get('child-legacy').loaded, 'provenance'), false);

  // 2. Repackaging loaded.canvases (as in saveChainBundle / materials repackaging) preserves each child's own provenance.
  const repackedText = await saveChainBundle({
    model: loaded.model,
    chain: loaded.chain,
    scenes: loaded.scenes,
    assets: loaded.assets,
    canvases: loaded.canvases,
    provenance: loaded.provenance,
  });
  assert.equal(repackedText, saved);

  // 3. Legacy outer without provenance + child with provenance keeps outer absent and child intact.
  const legacyOuterSaved = await saveChainBundle({
    model: outerModel,
    chain: outerBase.chain,
    scenes: outerBase.scenes,
    assets: outerBase.assets,
    canvases: new Map([
      ['child-prov', { bundle: childWithProvBundle }],
      ['child-legacy', { bundle: childLegacyBundle }],
    ]),
  });
  const legacyOuterLoaded = await loadChainBundle(legacyOuterSaved);
  assert.equal(legacyOuterLoaded.provenance, undefined);
  assert.equal(Object.hasOwn(legacyOuterLoaded.bundle.manifest, 'provenance'), false);
  assert.deepEqual(legacyOuterLoaded.canvases.get('child-prov').loaded.provenance, childProv);
  assert.equal(legacyOuterLoaded.canvases.get('child-legacy').loaded.provenance, undefined);

  // 4. Tampered nested provenance fails closed on outer load.
  const tamperedNested = JSON.parse(saved);
  tamperedNested.canvases['child-prov'].manifest.provenance.route = 'viewer-rebuild';
  tamperedNested.manifest.canvases.find(row => row.id === 'child-prov').sha256 = await jsonHash(tamperedNested.canvases['child-prov']);
  await assert.rejects(loadChainBundle(canonicalJson(tamperedNested)), errorCode('INVALID_MANIFEST'));

  // 5. prepareChainBundle and openChainBundle propagate outer and child provenance (and keep legacy child absent).
  const prepared = await prepareChainBundle(saved);
  assert.deepEqual(prepared.provenance, outerProv);
  assert.deepEqual(prepared.canvases.get('child-prov').provenance, childProv);
  assert.equal(prepared.canvases.get('child-legacy').provenance, undefined);
  assert.equal(Object.hasOwn(prepared.canvases.get('child-legacy'), 'provenance'), false);
  prepared.dispose();

  // 6. Editor session Save after outer + nested edits preserves outer & child provenance and keeps legacy child absent.
  const installation = await openChainBundle(saved);
  let persistedText = null;
  installation.binding = {
    writable: true,
    revision: 'rev-1',
    client: {
      save: async ({ text }) => {
        persistedText = text;
        return { revision: 'rev-2' };
      },
    },
  };
  const session = createChainEditorSession(installation);
  const outerViewId = installation.chain.rootViewId;
  const movedOuter = structuredClone(installation.scenes.get(outerViewId));
  movedOuter.elements[0].x += 18;
  session.change(outerViewId, movedOuter);
  const childViewId = installation.canvases.get('child-prov').chain.rootViewId;
  const movedChild = structuredClone(installation.canvases.get('child-prov').scenes.get(childViewId));
  movedChild.elements[0].y += 12;
  session.changeCanvasScene('child-prov', childViewId, movedChild);
  const outcome = await session.save();
  assert.equal(outcome.confirmed, true);
  installation.dispose();

  const reopened = await loadChainBundle(persistedText);
  assert.deepEqual(reopened.provenance, outerProv);
  assert.deepEqual(reopened.canvases.get('child-prov').loaded.provenance, childProv);
  assert.equal(reopened.canvases.get('child-legacy').loaded.provenance, undefined);

  // 7. Editor session Save on legacy outer does NOT synthesize provenance.
  const legacyInstallation = await openChainBundle(legacyOuterSaved);
  let legacyPersisted = null;
  legacyInstallation.binding = {
    writable: true,
    revision: 'rev-1',
    client: {
      save: async ({ text }) => {
        legacyPersisted = text;
        return { revision: 'rev-2' };
      },
    },
  };
  const legacySession = createChainEditorSession(legacyInstallation);
  const movedLegacyOuter = structuredClone(legacyInstallation.scenes.get(outerViewId));
  movedLegacyOuter.elements[0].x += 10;
  legacySession.change(outerViewId, movedLegacyOuter);
  assert.equal((await legacySession.save()).confirmed, true);
  legacyInstallation.dispose();

  const legacyReopened = await loadChainBundle(legacyPersisted);
  assert.equal(legacyReopened.provenance, undefined);
  assert.equal(Object.hasOwn(legacyReopened.bundle.manifest, 'provenance'), false);
  assert.deepEqual(legacyReopened.canvases.get('child-prov').loaded.provenance, childProv);
  assert.equal(legacyReopened.canvases.get('child-legacy').loaded.provenance, undefined);

  // 8. Rebuild admission validates provenance and carries untouched child canvases while outer rebuild drops stale outer provenance.
  const unsupportedOuter = JSON.parse(saved);
  unsupportedOuter.manifest.semanticMappingVersion = 99;
  const unsupportedText = canonicalJson(unsupportedOuter);
  await assert.rejects(loadChainBundle(unsupportedText), { code: 'UNSUPPORTED_MAPPING_VERSION', rebuildAvailable: true });
  const forRebuild = await loadChainBundleForRebuild(unsupportedText);
  assert.deepEqual(forRebuild.provenance, outerProv);
  assert.deepEqual(forRebuild.canvases.get('child-prov').loaded.provenance, childProv);

  // Tampered provenance on an unsupported-mapping bundle still fails loadChainBundleForRebuild.
  const badRebuild = structuredClone(unsupportedOuter);
  badRebuild.manifest.provenance.tools.locusMap = 'bad';
  await assert.rejects(loadChainBundleForRebuild(canonicalJson(badRebuild)), errorCode('INVALID_MANIFEST'));

  // Rebuilt outer omits stale outer provenance while keeping untouched child provenance intact.
  const rebuiltScenes = Object.fromEntries(forRebuild.chain.views.map(({ id }) => [id, sceneFor(projectView(forRebuild.model, forRebuild.chain, id))]));
  const rebuiltBundle = await createChainBundle({
    model: forRebuild.model,
    chain: forRebuild.chain,
    assets: forRebuild.assets,
    canvases: forRebuild.canvases,
    scenes: rebuiltScenes,
  });
  const loadedRebuilt = await loadChainBundle(canonicalJson(rebuiltBundle));
  assert.equal(loadedRebuilt.provenance, undefined);
  assert.equal(Object.hasOwn(loadedRebuilt.bundle.manifest, 'provenance'), false);
  assert.deepEqual(loadedRebuilt.canvases.get('child-prov').loaded.provenance, childProv);
  assert.equal(loadedRebuilt.canvases.get('child-legacy').loaded.provenance, undefined);
});
