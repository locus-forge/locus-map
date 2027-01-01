import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Scene, SCENE_EPOCH } from '@locus-forge/locus-draw';
import { createSceneSkeleton, inspectSavedSemanticScene } from '../../src/adapter/index.js';
import { sceneFor } from '../adapter/helpers.js';
import { loadChainBundle, saveChainBundle } from '../../src/bundle/chain.js';
import { projectedModel } from '../../src/chain/projection.js';
import { buildDiagram } from '../../src/authoring/buildDiagram.mjs';
import { runMjsDiagramSource } from '../../src/authoring/canvasSource.mjs';
import { evaluateDiagramChecks } from '../../src/authoring/diagramChecks.js';
import { compileDiagramSource, parseDiagramSourceText, validateDiagramSource } from '../../src/authoring/diagramSource.js';
import { compileDrawSceneSource, prepareDrawSceneExport, validateDrawSceneSource } from '../../src/authoring/drawSceneSource.js';
import { mindMap } from '../../src/authoring/mindMapPrimitive.js';
import { compileSequenceSource } from '../../src/authoring/sequenceSource.js';
import { layoutEngines } from '../setup.mjs';
import { installSuiteStateDir } from '../helpers/local-state.mjs';

await installSuiteStateDir();

const repoRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const BROWSER_TESTS = process.env.LOCUS_MAP_BROWSER_TESTS === '1';

const passingBrowserMeasurement = (overrides = {}) => ({
  viewport: { width: 1600, height: 1000 },
  png: { width: 1600, height: 1000, scale: 1 },
  deviceScaleFactor: 1,
  fitZoom: 0.85,
  fontsAvailable: true,
  text: {},
  overflows: [],
  ...overrides,
});

test('REQ-1: draw-scene-v1 compiles nodes[].parent and areas into verifiable containment and enforces CONTAINMENT_CHANGED on Save/Reopen', async () => {
  const scene = new Scene({ style: 'default', seed: 101, now: SCENE_EPOCH, background: '#ffffff' });
  const outerZone = scene.rect(20, 20, 760, 440, { strokeColor: '#64748b', strokeStyle: 'dashed', backgroundColor: 'transparent', roughness: 0 });
  const outerTitle = scene.text(40, 34, 'Core Platform Zone', { size: 16, family: 2 });
  const innerZone = scene.rect(40, 70, 720, 370, { strokeColor: '#94a3b8', strokeStyle: 'dashed', backgroundColor: 'transparent', roughness: 0 });
  innerZone.customData = { locusSemanticId: { kind: 'area', id: 'runtime-zone', anchor: true, title: 'Runtime Subzone' } };

  const hostCard = scene.rect(70, 110, 310, 280, { strokeColor: '#2563eb', backgroundColor: '#f8fafc', roughness: 0 });
  const hostTitle = scene.text(90, 126, 'Worker Host', { size: 18, family: 2 });
  const childCard = scene.rect(100, 180, 240, 110, { strokeColor: '#0f766e', backgroundColor: '#ffffff', roughness: 0 });
  const childTitle = scene.text(118, 205, 'Queue Consumer', { size: 15, family: 2 });
  const peerCard = scene.rect(520, 180, 220, 110, { strokeColor: '#334155', backgroundColor: '#ffffff', roughness: 0 });
  const peerTitle = scene.text(538, 205, 'Audit Sink', { size: 15, family: 2 });

  const flowArrow = scene.arrow([[340, 235], [520, 235]], { strokeColor: '#334155', roughness: 0 });
  const flowLabel = scene.text(400, 212, 'Emit audit', { size: 13, family: 2 });

  const prepared = prepareDrawSceneExport({
    profile: 'draw-scene-v1',
    id: 'nested-scene',
    title: 'Nested Draw Scene',
    question: 'How do nested containers and bound areas enforce membership?',
    scene,
    areas: [
      { id: 'platform-zone', title: 'Core Platform Zone', elements: [outerZone, outerTitle], nodes: [] },
      { id: 'runtime-zone', parent: 'platform-zone', nodes: ['host'] },
    ],
    nodes: [
      { id: 'host', label: 'Worker Host', elements: [hostCard, hostTitle], details: 'Owns worker lifecycle.', sources: ['src/host.js:1-20'] },
      { id: 'consumer', label: 'Queue Consumer', parent: 'host', elements: [childCard, childTitle], details: 'Consumes jobs.', sources: ['src/consumer.js:1-30'] },
      { id: 'sink', label: 'Audit Sink', parent: 'runtime-zone', elements: [peerCard, peerTitle], details: 'Persists audit events.', sources: ['src/sink.js:1-15'] },
    ],
    relations: [
      { id: 'emit', from: 'consumer', to: 'sink', label: 'Emit audit', elements: [flowArrow, flowLabel], details: 'Sends structured event.', sources: ['src/consumer.js:24-30'] },
    ],
  });

  const compiled = compileDrawSceneSource(prepared.source, prepared.drawBindings);
  const viewModel = projectedModel(compiled.model, compiled.chain.views[0]);

  assert.equal(compiled.model.edges.some(edge => edge.kind === 'contains' && edge.from === 'host' && edge.to === 'consumer'), true);
  assert.deepEqual(
    viewModel.layout.areas.map(area => ({ id: area.id, parentId: area.parentId ?? null, nodeIds: area.nodeIds })),
    [
      { id: 'platform-zone', parentId: null, nodeIds: [] },
      { id: 'runtime-zone', parentId: 'platform-zone', nodeIds: ['host', 'sink'] },
    ],
  );

  // Initial valid geometry passes both semantic admission and geometric/area build checks.
  const admission = inspectSavedSemanticScene(viewModel, compiled.scene);
  assert.equal(admission.valid, true, JSON.stringify(admission.diagnostics));

  const evaluation = evaluateDiagramChecks({
    model: viewModel,
    scene: compiled.scene,
    browserMeasurement: passingBrowserMeasurement(),
    officialBrowser: true,
  });
  assert.equal(evaluation.passed, true, JSON.stringify(evaluation.checks.filter(row => !row.passed)));
  assert.notEqual(evaluation.layout, null);
  assert.equal(evaluation.checks.find(row => row.code === 'CARD_OVERLAP')?.passed, true);
  assert.equal(evaluation.checks.find(row => row.code === 'EDGE_CARD_CROSSING')?.passed, true);
  assert.equal(evaluation.checks.find(row => row.code === 'AREA_MEMBER_OUTSIDE')?.passed, true);
  assert.equal(evaluation.checks.find(row => row.code === 'AREA_NONMEMBER_INSIDE')?.passed, true);

  // Save/Reopen round-trip preserves bound area metadata and allows cosmetic shifts inside the container.
  const bundleText = await saveChainBundle({
    model: compiled.model,
    chain: compiled.chain,
    scenes: { [compiled.model.id]: compiled.scene },
  });
  const reopened = await loadChainBundle(bundleText);
  const cosmeticScenes = structuredClone(reopened.scenes);
  const movedChild = cosmeticScenes['nested-scene'].elements.find(el => el.id === childCard.id);
  movedChild.x += 20;
  movedChild.y += 15;
  const savedCosmetic = await saveChainBundle({
    model: reopened.model,
    chain: reopened.chain,
    scenes: cosmeticScenes,
    baselineScenes: reopened.scenes,
  });
  assert.ok(savedCosmetic.includes('runtime-zone'));

  // Dragging child outside parent container node fails Save with CONTAINMENT_CHANGED.
  const escapedNodeScenes = structuredClone(reopened.scenes);
  escapedNodeScenes['nested-scene'].elements.find(el => el.id === childCard.id).x = 420;
  assert.equal(
    inspectSavedSemanticScene(viewModel, escapedNodeScenes['nested-scene'], { baselineScene: reopened.scenes['nested-scene'] })
      .diagnostics.some(d => d.code === 'CONTAINMENT_CHANGED'),
    true,
  );
  await assert.rejects(
    () => saveChainBundle({
      model: reopened.model,
      chain: reopened.chain,
      scenes: escapedNodeScenes,
      baselineScenes: reopened.scenes,
    }),
    error => error.code === 'SEMANTIC_DRIFT' && error.details?.some?.(d => d.code === 'CONTAINMENT_CHANGED') !== false,
  );

  // Dragging area member outside bound area boundary also fails Save with CONTAINMENT_CHANGED.
  const escapedAreaScenes = structuredClone(reopened.scenes);
  escapedAreaScenes['nested-scene'].elements.find(el => el.id === peerCard.id).x = 740;
  assert.equal(
    inspectSavedSemanticScene(viewModel, escapedAreaScenes['nested-scene'], { baselineScene: reopened.scenes['nested-scene'] })
      .diagnostics.some(d => d.code === 'CONTAINMENT_CHANGED'),
    true,
  );
  await assert.rejects(
    () => saveChainBundle({
      model: reopened.model,
      chain: reopened.chain,
      scenes: escapedAreaScenes,
      baselineScenes: reopened.scenes,
    }),
    error => error.code === 'SEMANTIC_DRIFT',
  );

  // Invalid parent, self-containment, cycle, and unbound area are rejected cleanly.
  assert.throws(
    () => compileDrawSceneSource({
      profile: 'draw-scene-v1',
      id: 'bad-parent',
      title: 'Bad parent',
      scene: scene.toSnapshot(),
      nodes: [{ id: 'a', label: 'A', parent: 'missing', elementIds: [hostCard.id] }],
    }),
    error => error.diagnostics?.some(d => d.code === 'BROKEN_REFERENCE' && d.path === '/nodes/0/parent'),
  );

  assert.throws(
    () => compileDrawSceneSource({
      profile: 'draw-scene-v1',
      id: 'cycle-parent',
      title: 'Cycle parent',
      scene: scene.toSnapshot(),
      nodes: [
        { id: 'a', label: 'A', parent: 'b', elementIds: [hostCard.id] },
        { id: 'b', label: 'B', parent: 'a', elementIds: [childCard.id] },
      ],
    }),
    error => error.diagnostics?.some(d => d.code === 'INVALID_CONTAINMENT'),
  );

  assert.throws(
    () => compileDrawSceneSource({
      profile: 'draw-scene-v1',
      id: 'unbound-area',
      title: 'Unbound area',
      scene: scene.toSnapshot(),
      areas: [{ id: 'zone', title: 'Zone', nodes: ['a'] }],
      nodes: [{ id: 'a', label: 'A', elementIds: [hostCard.id] }],
    }),
    error => error.diagnostics?.some(d => d.code === 'DRAW_SCENE_UNBOUND_AREA'),
  );

  const badAreaAnchorFixture = {
    profile: 'draw-scene-v1',
    id: 'bad-area-anchor',
    title: 'Line as area',
    scene: scene.toSnapshot(),
    areas: [{ id: 'zone', title: 'Zone', nodes: ['a'], elementIds: [flowArrow.id] }],
    nodes: [{ id: 'a', label: 'A', elementIds: [hostCard.id] }],
  };
  assert.throws(
    () => compileDrawSceneSource(validateDrawSceneSource(badAreaAnchorFixture)),
    error => error.diagnostics?.some(d => d.code === 'DRAW_SCENE_INVALID_BINDING' && d.path === '/areas/0'),
  );

  // Passive autoBindings for a declared area must not also infer a duplicate node when `nodes` is omitted.
  const autoScene = new Scene({ style: 'default', seed: 102, now: SCENE_EPOCH, background: '#ffffff' });
  const autoZoneRect = autoScene.rect(20, 20, 300, 200, { strokeColor: '#64748b', strokeStyle: 'dashed', roughness: 0 });
  const autoNodeRect = autoScene.rect(40, 50, 180, 90, { strokeColor: '#2563eb', backgroundColor: '#ffffff', roughness: 0 });
  const autoAreaCompiled = compileDrawSceneSource(
    {
      profile: 'draw-scene-v1',
      id: 'auto-area-only',
      title: 'Auto Area With Inferred Node',
      scene: autoScene.toSnapshot(),
      areas: [{ id: 'platform-zone', title: 'Core Platform Zone', nodes: ['auto-node'] }],
    },
    {
      autoBindings: [
        { target: { kind: 'area', id: 'platform-zone' }, elementIds: [autoZoneRect.id], anchorId: autoZoneRect.id },
        { target: { kind: 'node', id: 'auto-node' }, title: 'Auto Node', elementIds: [autoNodeRect.id], anchorId: autoNodeRect.id },
      ],
      blockBindings: [],
    },
  );
  assert.deepEqual(autoAreaCompiled.model.nodes.map(n => n.id), ['auto-node']);
  assert.deepEqual(autoAreaCompiled.model.layout.areas.map(a => a.id), ['platform-zone']);
});

test('REQ-2: schema-v1 --source compiles canonical family: "component" via nodes[].parent and contains relations without invoking getters', async () => {
  const sourceObject = {
    schemaVersion: 1,
    profile: 'c4-reference-v1',
    id: 'billing-components',
    title: 'Billing Component Hierarchy',
    question: 'Which components run inside the billing container and what do they call?',
    layout: { mode: 'auto', direction: 'TB' },
    nodes: [
      { id: 'billing', label: 'Billing Container', kind: 'container', body: 'Hosts billing components.', details: 'Container boundary.', sources: ['src/billing/index.js:1-15'] },
      { id: 'intake', label: 'Charge Intake', kind: 'component', parent: 'billing', body: 'Validates requests.', details: 'Checks idempotency.', sources: ['src/billing/intake.js:1-30'] },
      { id: 'ledger', label: 'Ledger Writer', kind: 'component', parent: 'billing', body: 'Appends entries.', details: 'Transactional ledger.', sources: ['src/billing/ledger.js:1-40'] },
      { id: 'db', label: 'Billing DB', kind: 'store', technology: 'PostgreSQL', body: 'Stores charges.', details: 'Primary database.', sources: ['db/schema.sql:1-25'] },
    ],
    relations: [
      { id: 'write-entry', from: 'intake', to: 'ledger', label: 'Record charge', kind: 'call', details: 'Passes validated charge.', sources: ['src/billing/intake.js:18-26'] },
      { id: 'persist', from: 'ledger', to: 'db', label: 'Insert row', kind: 'data', details: 'Writes ledger row.', sources: ['src/billing/ledger.js:22-35'] },
    ],
  };

  const parsedFromText = parseDiagramSourceText(JSON.stringify(sourceObject));
  assert.equal(parsedFromText.nodes[1].parent, 'billing');
  const validated = validateDiagramSource(sourceObject);
  assert.equal(validated.nodes[2].parent, 'billing');

  const { model, chain } = compileDiagramSource(validated);
  assert.equal(model.layout.family, 'component');
  assert.equal(chain.views[0].family, 'component');
  assert.equal(chain.views[0].page, undefined);
  const containsEdges = model.edges.filter(edge => edge.kind === 'contains');
  assert.equal(containsEdges.length, 2);
  for (const edge of containsEdges) {
    assert.equal(model.layout.presentation.relations[edge.id].display, false);
  }

  const viewModel = projectedModel(model, chain.views[0]);
  const skeletonElements = createSceneSkeleton(viewModel, layoutEngines);
  assert.ok(skeletonElements.some(el => el.customData?.locusMap?.semanticId === 'write-entry' && el.customData.locusMap.role === 'label'));

  const scene = sceneFor(viewModel);
  const inspection = inspectSavedSemanticScene(viewModel, scene);
  assert.equal(inspection.valid, true, JSON.stringify(inspection.diagnostics));

  const saved = await saveChainBundle({ model, chain, scenes: { [model.id]: scene } });
  const loaded = await loadChainBundle(saved);
  assert.equal(loaded.model.layout.family, 'component');

  // Escaping parent container fails semantic admission with CONTAINMENT_CHANGED.
  const tampered = structuredClone(scene);
  const childShape = tampered.elements.find(el => el.customData?.locusMap?.kind === 'node' && el.customData.locusMap.semanticId === 'intake' && el.customData.locusMap.role === 'shape');
  childShape.x += 2000;
  assert.equal(
    inspectSavedSemanticScene(viewModel, tampered).diagnostics.some(d => d.code === 'CONTAINMENT_CHANGED'),
    true,
  );

  // Editorial component views do not emit bogus MAIN_PATH_MISSING or SOURCES_MISSING on synthesized contains edges.
  const editorialComp = compileDiagramSource({
    ...sourceObject,
    profile: 'editorial-v5',
  });
  const editorialView = projectedModel(editorialComp.model, editorialComp.chain.views[0]);
  const editorialScene = sceneFor(editorialView);
  const editorialEval = evaluateDiagramChecks({
    model: editorialView,
    scene: editorialScene,
    browserMeasurement: passingBrowserMeasurement({ text: { name: { minSceneUnits: 16, minRenderedPx: 14 }, body: { minSceneUnits: 13, minRenderedPx: 11 }, relation: { minSceneUnits: 12, minRenderedPx: 10 } } }),
    officialBrowser: true,
  });
  assert.equal(editorialEval.checks.find(row => row.code === 'MAIN_PATH_MISSING'), undefined);
  assert.equal(editorialEval.checks.find(row => row.code === 'SOURCES_MISSING')?.passed, true);

  // F-1: c4-modern-v2 component views pass semantic admission & reader checks while preserving foreign EDGE_CARD_CLEARANCE and CONTAINMENT_CHANGED.
  const modernComp = compileDiagramSource({
    ...sourceObject,
    profile: 'c4-modern-v2',
  });
  const modernView = projectedModel(modernComp.model, modernComp.chain.views[0]);
  const modernScene = sceneFor(modernView);
  const modernAdmission = inspectSavedSemanticScene(modernView, modernScene);
  assert.equal(modernAdmission.valid, true, JSON.stringify(modernAdmission.diagnostics));
  const savedModern = await saveChainBundle({ model: modernComp.model, chain: modernComp.chain, scenes: { [modernComp.model.id]: modernScene } });
  assert.equal((await loadChainBundle(savedModern)).model.presentationProfile, 'c4-modern-v2');

  const modernForeignCross = structuredClone(modernScene);
  const dbShape = modernForeignCross.elements.find(el => el.customData?.locusMap?.semanticId === 'db' && el.customData.locusMap.role === 'shape');
  const writeArrow = modernForeignCross.elements.find(el => el.customData?.locusMap?.semanticId === 'write-entry' && el.customData.locusMap.role === 'arrow');
  dbShape.x = writeArrow.x - 10;
  dbShape.y = writeArrow.y - 10;
  assert.equal(
    inspectSavedSemanticScene(modernView, modernForeignCross).diagnostics.some(d => d.code === 'EDGE_CARD_CLEARANCE'),
    true,
    'Foreign non-ancestor card collision in c4-modern-v2 must still fail EDGE_CARD_CLEARANCE',
  );

  // F-2: explicit contains relation honors schema-v1 `displayLabel: true`, and omits `labelPosition` when defaulting to `display: false`.
  const explicitContainsComp = compileDiagramSource(validateDiagramSource({
    schemaVersion: 1,
    profile: 'c4-reference-v1',
    id: 'explicit-contains-display',
    title: 'Explicit Contains DisplayLabel',
    layout: { mode: 'auto' },
    nodes: [
      { id: 'box', label: 'Box', kind: 'container', body: 'Box' },
      { id: 'a', label: 'A', kind: 'component', body: 'A' },
      { id: 'b', label: 'B', kind: 'component', body: 'B' },
    ],
    relations: [
      { id: 'own-a', from: 'box', to: 'a', label: 'owns A', kind: 'contains', displayLabel: true },
      { id: 'own-b', from: 'box', to: 'b', kind: 'contains' },
    ],
  }));
  assert.equal(explicitContainsComp.model.layout.presentation.relations['own-a'].display, true);
  assert.equal(explicitContainsComp.model.layout.presentation.relations['own-a'].labelPosition, 'auto');
  assert.equal(explicitContainsComp.model.layout.presentation.relations['own-b'].display, false);
  assert.equal(Object.hasOwn(explicitContainsComp.model.layout.presentation.relations['own-b'], 'labelPosition'), false);

  // F-5(a): edge label dragged onto its ancestor container's header text fails LABEL_CARD_COLLISION.
  const headerCollisionScene = structuredClone(scene);
  const billingHeader = headerCollisionScene.elements.find(el => el.customData?.locusMap?.kind === 'node' && el.customData.locusMap.semanticId === 'billing' && el.type === 'text');
  const writeLabel = headerCollisionScene.elements.find(el => el.customData?.locusMap?.semanticId === 'write-entry' && el.customData.locusMap.role === 'label');
  writeLabel.x = billingHeader.x;
  writeLabel.y = billingHeader.y;
  const headerCollisionEval = evaluateDiagramChecks({
    model: viewModel,
    scene: headerCollisionScene,
    browserMeasurement: passingBrowserMeasurement({ text: { name: { minSceneUnits: 16, minRenderedPx: 14 }, body: { minSceneUnits: 13, minRenderedPx: 11 }, relation: { minSceneUnits: 12, minRenderedPx: 10 } } }),
    officialBrowser: true,
  });
  assert.equal(headerCollisionEval.checks.find(row => row.code === 'LABEL_CARD_COLLISION')?.passed, false);

  // F-5(b): >30 nested labeled edges inside a container do not desync counts past Draw's 100-row diagnostic cap.
  const manyChildren = Array.from({ length: 16 }, (_, idx) => ({
    id: `c${idx}`,
    label: `Child ${idx}`,
    kind: 'component',
    parent: 'big',
    body: 'Worker node.',
    sources: ['src/w.js:1'],
  }));
  const manyRelations = [];
  for (let idx = 0; idx < 15; idx += 1) {
    manyRelations.push(
      { id: `fwd-${idx}`, from: `c${idx}`, to: `c${idx + 1}`, label: `Step ${idx}`, kind: 'call', sources: ['src/w.js:2'] },
      { id: `aux-${idx}`, from: `c${idx}`, to: `c${(idx + 2) % 16}`, label: `Notify ${idx}`, kind: 'flow', sources: ['src/w.js:3'] },
    );
  }
  const bigComp = compileDiagramSource({
    schemaVersion: 1,
    profile: 'c4-reference-v1',
    id: 'big-comp',
    title: 'Thirty Nested Edges',
    layout: { mode: 'auto', direction: 'TB' },
    nodes: [
      { id: 'big', label: 'Big Container', kind: 'container', body: 'Encloses 16 components and 30 edges.', sources: ['src/big.js:1'] },
      ...manyChildren,
    ],
    relations: manyRelations,
  });
  const bigView = projectedModel(bigComp.model, bigComp.chain.views[0]);
  const bigScene = sceneFor(bigView);
  const bigEval = evaluateDiagramChecks({
    model: bigView,
    scene: bigScene,
    browserMeasurement: passingBrowserMeasurement({ text: { name: { minSceneUnits: 16, minRenderedPx: 14 }, body: { minSceneUnits: 13, minRenderedPx: 11 }, relation: { minSceneUnits: 12, minRenderedPx: 10 } } }),
    officialBrowser: true,
  });
  assert.equal(bigEval.layout.counts.edgeNodeIntersections, 0);
  assert.equal(bigEval.layout.readerCounts.labelNodeOverlaps, 0);

  // Getter safety: accessors on parent, layout.family, or relation.kind are rejected without execution.
  let getterInvoked = false;
  const evilNode = { id: 'child', label: 'Child', kind: 'component', body: 'Child' };
  Object.defineProperty(evilNode, 'parent', {
    enumerable: true,
    get() {
      getterInvoked = true;
      return 'root';
    },
  });
  assert.throws(
    () => validateDiagramSource({
      schemaVersion: 1,
      profile: 'c4-reference-v1',
      id: 'evil',
      title: 'Evil',
      layout: { mode: 'auto' },
      nodes: [{ id: 'root', label: 'Root', kind: 'container', body: 'Root' }, evilNode],
      relations: [],
    }),
    error => error.diagnostics?.some(d => d.code === 'JSON_VALUE_REQUIRED' && d.path === '/nodes/1/parent'),
  );
  assert.equal(getterInvoked, false);

  // Incompatible combinations fail with clear diagnostics.
  for (const [patch, expectedCode] of [
    [{ layout: { mode: 'auto', family: 'semantic' } }, 'LAYOUT_FAMILY_CONFLICT'],
    [{ areas: [{ id: 'z', title: 'Zone', nodes: ['billing'] }] }, 'AREA_FAMILY'],
    [{ mainPath: ['intake', 'ledger'] }, 'LAYOUT_FAMILY_CONFLICT'],
    [{ layout: { mode: 'grid', grid: { cells: { billing: [0, 0], intake: [0, 1], ledger: [1, 0], db: [1, 1] } } } }, 'LAYOUT_MODE_CONFLICT'],
    [{ nodes: [...sourceObject.nodes.slice(0, 1), { ...sourceObject.nodes[1], parent: 'unknown' }] }, 'BROKEN_REFERENCE'],
    [{
      nodes: [
        { id: 'a', label: 'A', kind: 'container', parent: 'b', body: 'A' },
        { id: 'b', label: 'B', kind: 'container', parent: 'a', body: 'B' },
      ],
      relations: [],
    }, 'INVALID_CONTAINMENT'],
    // F-3(a): paired ports / explicit route on component view fail validateDiagramSource with UNSUPPORTED_LAYOUT
    [{
      relations: [
        {
          ...sourceObject.relations[0],
          ports: { from: { side: 'right', at: 0.5 }, to: { side: 'left', at: 0.5 } },
        },
      ],
    }, 'UNSUPPORTED_LAYOUT'],
    // F-3(b): duplicate explicit contains relations for the same child fail validateDiagramSource with INVALID_CONTAINMENT
    [{
      nodes: [
        { id: 'p', label: 'P', kind: 'container', body: 'P' },
        { id: 'c', label: 'C', kind: 'component', body: 'C' },
      ],
      relations: [
        { id: 'c1', from: 'p', to: 'c', kind: 'contains' },
        { id: 'c2', from: 'p', to: 'c', kind: 'contains' },
      ],
    }, 'INVALID_CONTAINMENT'],
  ]) {
    assert.throws(
      () => validateDiagramSource({ ...sourceObject, ...patch }),
      error => error.diagnostics?.some(d => d.code === expectedCode),
      `Expected ${expectedCode}`,
    );
  }
});

test('REQ-3 (#154 Repro #1): evaluateDiagramChecks populates draw-scene-v1 layout and fails on card overlap, edge-card crossing, label collisions, and escaped members', () => {
  const buildBrokenDrawScene = () => {
    const scene = new Scene({ style: 'default', seed: 77, now: SCENE_EPOCH, background: '#ffffff' });
    const areaRect = scene.rect(20, 20, 320, 240, { strokeColor: '#64748b', strokeStyle: 'dashed', backgroundColor: 'transparent', roughness: 0 });
    // Two overlapping sibling cards inside areaRect
    const cardA = scene.rect(40, 60, 180, 100, { strokeColor: '#1e293b', backgroundColor: '#ffffff', roughness: 0 });
    const cardB = scene.rect(160, 100, 180, 100, { strokeColor: '#1e293b', backgroundColor: '#ffffff', roughness: 0 });
    // Foreign obstacle card in the middle of an arrow between left & right endpoints, AND outside its declared area
    const obstacle = scene.rect(430, 60, 160, 110, { strokeColor: '#dc2626', backgroundColor: '#ffffff', roughness: 0 });
    const target = scene.rect(680, 60, 160, 110, { strokeColor: '#1e293b', backgroundColor: '#ffffff', roughness: 0 });
    // Non-member card sitting quietly inside areaRect -> triggers AREA_NONMEMBER_INSIDE warning
    const intruder = scene.rect(40, 180, 100, 60, { strokeColor: '#475569', backgroundColor: '#ffffff', roughness: 0 });

    // Arrow from cardA to target cuts straight through obstacle (y = 110)
    const crossingArrow = scene.arrow([[220, 110], [680, 110]], { strokeColor: '#2563eb', roughness: 0 });
    const crossingLabel = scene.text(460, 100, 'Crosses obstacle', { size: 13, family: 2 });

    // Second arrow whose path cuts straight through an unbound standalone caption ("Label directly on edge")
    const secondArrow = scene.arrow([[380, 230], [720, 230]], { strokeColor: '#0f766e', roughness: 0 });
    scene.text(480, 222, 'Label directly on edge', { size: 14, family: 2 });

    const prepared = prepareDrawSceneExport({
      profile: 'draw-scene-v1',
      id: 'repro-154-1',
      title: 'Issue 154 Reproduction 1',
      scene,
      areas: [
        { id: 'left-zone', title: 'Left Zone', elements: [areaRect], nodes: ['a', 'obstacle'] },
      ],
      nodes: [
        { id: 'a', label: 'Card A', elements: [cardA], details: 'A', sources: ['a.js:1'] },
        { id: 'b', label: 'Card B', elements: [cardB], details: 'B', sources: ['b.js:1'] },
        { id: 'obstacle', label: 'Obstacle', elements: [obstacle], details: 'Escaped member + crossed card', sources: ['o.js:1'] },
        { id: 'target', label: 'Target', elements: [target], details: 'Target', sources: ['t.js:1'] },
        { id: 'intruder', label: 'Intruder', elements: [intruder], details: 'Unlisted inside left-zone', sources: ['i.js:1'] },
      ],
      relations: [
        { id: 'r1', from: 'a', to: 'target', label: 'Crosses obstacle', elements: [crossingArrow, crossingLabel], details: 'R1', sources: ['r1.js:1'] },
        { id: 'r2', from: 'obstacle', to: 'target', label: 'Second', elements: [secondArrow], details: 'R2', sources: ['r2.js:1'] },
      ],
    });
    return compileDrawSceneSource(prepared.source, prepared.drawBindings);
  };

  const compiled = buildBrokenDrawScene();
  const viewModel = projectedModel(compiled.model, compiled.chain.views[0]);
  const result = evaluateDiagramChecks({
    model: viewModel,
    scene: compiled.scene,
    browserMeasurement: passingBrowserMeasurement(),
    officialBrowser: true,
  });

  assert.notEqual(result.layout, null, 'draw-scene-v1 must return a non-null layout inspection summary');
  assert.equal(result.layout.complete, true);
  assert.equal(result.passed, false, 'Reproduction #1 defects must fail evaluateDiagramChecks');

  const byCode = code => result.checks.find(row => row.code === code);
  assert.equal(byCode('CARD_OVERLAP')?.passed, false);
  assert.equal(byCode('EDGE_CARD_CROSSING')?.passed, false);
  assert.equal(byCode('LABEL_CARD_COLLISION')?.passed, false);
  assert.equal(byCode('LABEL_EDGE_COLLISION')?.passed, false);
  assert.equal(byCode('AREA_MEMBER_OUTSIDE')?.passed, false);
  assert.equal(byCode('AREA_NONMEMBER_INSIDE')?.passed, false);
  assert.equal(byCode('AREA_NONMEMBER_INSIDE')?.severity, 'warning');

  // F-4 & non-blocking mask alpha/fillStyle: foreign edge label inside an unrelated container node fails LABEL_CARD_COLLISION,
  // and a non-solid (hachure) or translucent mask does not excuse LABEL_EDGE_COLLISION.
  const unrelatedScene = new Scene({ style: 'default', seed: 88, now: SCENE_EPOCH, background: '#ffffff' });
  const unrelatedContainer = unrelatedScene.rect(220, 40, 260, 220, { strokeColor: '#475569', backgroundColor: '#f8fafc', roughness: 0 });
  const unrelatedChild = unrelatedScene.rect(250, 120, 180, 90, { strokeColor: '#0f766e', backgroundColor: '#ffffff', roughness: 0 });
  const extLeft = unrelatedScene.rect(20, 60, 150, 80, { strokeColor: '#1e293b', backgroundColor: '#ffffff', roughness: 0 });
  const extRight = unrelatedScene.rect(540, 60, 150, 80, { strokeColor: '#1e293b', backgroundColor: '#ffffff', roughness: 0 });
  // Route detours around unrelatedContainer (above it at y=20), but unbound label is placed inside unrelatedContainer!
  const detourArrow = unrelatedScene.arrow([[95, 60], [95, 20], [615, 20], [615, 60]], { strokeColor: '#2563eb', roughness: 0 });
  const misplacedForeignLabel = unrelatedScene.text(280, 75, 'Foreign label inside container', { size: 13, family: 2 });
  // Translucent mask (#ffffff40) over an arrow still triggers LABEL_EDGE_COLLISION
  const unmaskedArrow = unrelatedScene.arrow([[20, 310], [600, 310]], { strokeColor: '#334155', roughness: 0 });
  unrelatedScene.rect(240, 296, 180, 28, { strokeColor: 'transparent', backgroundColor: '#ffffff40', roughness: 0 });
  unrelatedScene.text(250, 302, 'Translucent mask text', { size: 13, family: 2 });

  const unrelatedPrepared = prepareDrawSceneExport({
    profile: 'draw-scene-v1',
    id: 'f4-foreign-label-container',
    title: 'Foreign Label Inside Unrelated Container',
    scene: unrelatedScene,
    nodes: [
      { id: 'box', label: 'Unrelated Container', elements: [unrelatedContainer], details: 'Box', sources: ['a.js:1'] },
      { id: 'inner', label: 'Inner Child', parent: 'box', elements: [unrelatedChild], details: 'Inner', sources: ['a.js:2'] },
      { id: 'left', label: 'Left', elements: [extLeft], details: 'Left', sources: ['a.js:3'] },
      { id: 'right', label: 'Right', elements: [extRight], details: 'Right', sources: ['a.js:4'] },
    ],
    relations: [
      { id: 'ext-flow', from: 'left', to: 'right', label: 'Foreign label inside container', elements: [detourArrow, misplacedForeignLabel], details: 'Flow', sources: ['a.js:5'] },
      { id: 'low-flow', from: 'left', to: 'right', label: 'Low', elements: [unmaskedArrow], details: 'Low', sources: ['a.js:6'] },
    ],
  });
  const unrelatedCompiled = compileDrawSceneSource(unrelatedPrepared.source, unrelatedPrepared.drawBindings, { bindArrows: false });
  const unrelatedEval = evaluateDiagramChecks({
    model: projectedModel(unrelatedCompiled.model, unrelatedCompiled.chain.views[0]),
    scene: unrelatedCompiled.scene,
    browserMeasurement: passingBrowserMeasurement(),
    officialBrowser: true,
  });
  assert.equal(unrelatedEval.checks.find(row => row.code === 'LABEL_CARD_COLLISION')?.passed, false);
  assert.equal(unrelatedEval.checks.find(row => row.code === 'LABEL_EDGE_COLLISION')?.passed, false);
});

test('REQ-4: all 8 committed .locus-map/ bundles, c4-role-zoned.mjs, sequence-v1, and { mindMap } pass new geometric checks with zero false positives', async () => {
  const committedBundles = [
    '.locus-map/main/main.locus-map.json',
    '.locus-map/architecture/system-architecture/system-architecture.locus-map.json',
    '.locus-map/architecture/build-and-edit-sequence/build-and-edit-sequence.locus-map.json',
    '.locus-map/architecture/save-and-admission/save-and-admission.locus-map.json',
    '.locus-map/architecture/workspace-and-surfaces/workspace-and-surfaces.locus-map.json',
    '.locus-map/architecture/workflow-ownership/workflow-ownership.locus-map.json',
    '.locus-map/architecture/map/map.locus-map.json',
    '.locus-map/architecture/capabilities-roadmap/capabilities-roadmap.locus-map.json',
  ];

  for (const relPath of committedBundles) {
    const loaded = await loadChainBundle(await readFile(join(repoRoot, relPath), 'utf8'));
    const view = loaded.chain.views[0];
    const viewModel = projectedModel(loaded.model, view);
    const scene = loaded.scenes[view.id];
    const measurement = passingBrowserMeasurement(
      viewModel.presentationProfile === 'c4-reference-v1'
        ? { text: { name: { minSceneUnits: 16, minRenderedPx: 14 }, body: { minSceneUnits: 12, minRenderedPx: 10 }, relation: { minSceneUnits: 12, minRenderedPx: 10 } } }
        : {},
    );
    const evaluation = evaluateDiagramChecks({
      model: viewModel,
      scene,
      browserMeasurement: measurement,
      officialBrowser: true,
    });
    assert.notEqual(evaluation.layout, null, `${relPath} must produce non-null layout metrics`);
    assert.equal(
      evaluation.passed,
      true,
      `${relPath} failed checks: ${JSON.stringify(evaluation.checks.filter(row => row.severity === 'error' && !row.passed))}`,
    );
  }

  // c4-role-zoned.mjs
  const roleZonedPath = join(repoRoot, 'skills/locus-map/assets/examples/c4-role-zoned/c4-role-zoned.mjs');
  const roleZonedRun = await runMjsDiagramSource({
    filePath: roleZonedPath,
    bytes: await readFile(roleZonedPath),
  });
  const roleZonedCompiled = compileDrawSceneSource(roleZonedRun.source, roleZonedRun.drawBindings, { validated: true });
  const roleZonedEval = evaluateDiagramChecks({
    model: projectedModel(roleZonedCompiled.model, roleZonedCompiled.chain.views[0]),
    scene: roleZonedCompiled.scene,
    browserMeasurement: passingBrowserMeasurement(),
    officialBrowser: true,
  });
  assert.equal(roleZonedEval.passed, true, JSON.stringify(roleZonedEval.checks.filter(row => !row.passed)));
  assert.notEqual(roleZonedEval.layout, null);

  // sequence-v1 with intermediate lifeline crossing + masked label
  const seqCompiled = compileSequenceSource({
    schemaVersion: 1,
    profile: 'sequence-v1',
    id: 'seq-compat',
    title: 'Sequence Compatibility',
    participants: [
      { id: 'client', label: 'Client', sources: ['a.js:1'] },
      { id: 'proxy', label: 'Proxy', sources: ['b.js:1'] },
      { id: 'service', label: 'Service', sources: ['c.js:1'] },
    ],
    messages: [
      { id: 'm1', from: 'client', to: 'service', label: 'Direct bypass across proxy', kind: 'call', details: 'Crosses proxy lifeline with mask.', sources: ['a.js:2'] },
      { id: 'm2', from: 'service', to: 'client', label: '200 OK', kind: 'return', details: 'Reply.', sources: ['c.js:5'] },
    ],
  });
  const seqEval = evaluateDiagramChecks({
    model: projectedModel(seqCompiled.model, seqCompiled.chain.views[0]),
    scene: seqCompiled.scene,
    browserMeasurement: passingBrowserMeasurement(),
    officialBrowser: true,
  });
  assert.equal(seqEval.passed, true, JSON.stringify(seqEval.checks.filter(row => !row.passed)));
  assert.notEqual(seqEval.layout, null);

  // { mindMap } horizontal and vertical
  for (const direction of ['horizontal', 'vertical']) {
    const rawMindMap = mindMap({
      id: `mm-${direction}`,
      title: `Mind Map ${direction}`,
      direction,
      root: {
        id: 'root',
        title: 'Architecture',
        details: 'Root',
        sources: ['a.md:1'],
        children: [
          { id: 'c1', title: 'Contracts', details: 'C1', sources: ['b.md:1'] },
          { id: 'c2', title: 'Viewer', details: 'C2', sources: ['c.md:1'] },
        ],
      },
    });
    const mmPrepared = prepareDrawSceneExport(rawMindMap);
    const mmCompiled = compileDrawSceneSource(mmPrepared.source, mmPrepared.drawBindings);
    const mmEval = evaluateDiagramChecks({
      model: projectedModel(mmCompiled.model, mmCompiled.chain.views[0]),
      scene: mmCompiled.scene,
      browserMeasurement: passingBrowserMeasurement(),
      officialBrowser: true,
    });
    assert.equal(mmEval.passed, true, JSON.stringify(mmEval.checks.filter(row => !row.passed)));
    assert.notEqual(mmEval.layout, null);
  }
});

test('real Chromium buildDiagram builds c4-reference-v1 component nesting and rejects broken draw-scene-v1 geometry (#154)', {
  skip: !BROWSER_TESTS ? 'Set LOCUS_MAP_BROWSER_TESTS=1 in a Chromium-capable environment.' : false,
  timeout: 180_000,
}, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'locus-t57-chromium-'));
  t.after(() => rm(dir, { recursive: true, force: true }));

  // 1. Valid c4-reference-v1 component nesting via --source .mjs
  const compSourcePath = join(dir, 'c4-nested.mjs');
  await writeFile(compSourcePath, `export default {
    schemaVersion: 1,
    profile: 'c4-reference-v1',
    id: 'c4-nested',
    title: 'Nested C4 Component Map',
    question: 'Which components execute inside the API container?',
    layout: { mode: 'auto', direction: 'TB' },
    nodes: [
      { id: 'api', label: 'API Container', kind: 'container', technology: 'Node.js', body: 'Hosts HTTP and auth components.', details: 'Container boundary.', sources: ['src/api.js:1-10'] },
      { id: 'router', label: 'HTTP Router', kind: 'component', parent: 'api', technology: 'Fastify', body: 'Dispatches requests.', details: 'Routes endpoints.', sources: ['src/router.js:1-20'] },
      { id: 'policy', label: 'Policy Guard', kind: 'component', parent: 'api', technology: 'OPA', body: 'Checks permissions.', details: 'Enforces RBAC.', sources: ['src/policy.js:1-25'] },
      { id: 'store', label: 'Policy Store', kind: 'store', technology: 'SQLite', body: 'Persists rules.', details: 'Read-mostly store.', sources: ['src/store.js:1-15'] }
    ],
    relations: [
      { id: 'check', from: 'router', to: 'policy', label: 'Authorize request', kind: 'call', details: 'Evaluates caller token.', sources: ['src/router.js:12-18'] },
      { id: 'load', from: 'policy', to: 'store', label: 'Read rules', kind: 'data', details: 'Queries active policy set.', sources: ['src/policy.js:10-16'] }
    ]
  };\n`);

  const compOutDir = join(dir, 'out-comp');
  const compBuilt = await buildDiagram({ sourcePath: compSourcePath, outputDir: compOutDir });
  assert.equal(compBuilt.status, 'draft');
  const compLoaded = await loadChainBundle(await readFile(join(compOutDir, 'c4-nested.locus-map.json'), 'utf8'));
  assert.equal(compLoaded.model.layout.family, 'component');
  assert.equal(compLoaded.chain.views[0].family, 'component');

  // 1b. F-1: Valid c4-modern-v2 component nesting via --source .mjs builds, passes EDGE_CARD_CLEARANCE / EDGE_LABEL_CARD_COLLISION, and restores in Chromium
  const modernSourcePath = join(dir, 'c4-modern-nested.mjs');
  const compSourceText = await readFile(compSourcePath, 'utf8');
  await writeFile(
    modernSourcePath,
    compSourceText
      .replace("profile: 'c4-reference-v1'", "profile: 'c4-modern-v2'")
      .replace("id: 'c4-nested'", "id: 'c4-modern-nested'"),
  );
  const modernOutDir = join(dir, 'out-modern-comp');
  const modernBuilt = await buildDiagram({ sourcePath: modernSourcePath, outputDir: modernOutDir });
  assert.equal(modernBuilt.status, 'draft');
  const modernLoaded = await loadChainBundle(await readFile(join(modernOutDir, 'c4-modern-nested.locus-map.json'), 'utf8'));
  assert.equal(modernLoaded.model.presentationProfile, 'c4-modern-v2');
  assert.equal(modernLoaded.model.layout.family, 'component');

  // 2. Broken draw-scene-v1 (#154 Repro #1: overlapping cards + arrow through foreign card) fails reader checks in Chromium
  const badScenePath = join(dir, 'bad-draw-scene.mjs');
  await writeFile(badScenePath, `import { Scene, SCENE_EPOCH } from '@locus-forge/locus-draw';
  export default () => {
    const scene = new Scene({ style: 'default', seed: 9, now: SCENE_EPOCH });
    const zone = scene.rect(20, 20, 620, 220, { strokeColor: '#64748b', strokeStyle: 'dashed', roughness: 0 });
    const a = scene.rect(40, 50, 160, 90, { strokeColor: '#1e293b', backgroundColor: '#ffffff', roughness: 0 });
    const b = scene.rect(110, 80, 160, 90, { strokeColor: '#dc2626', backgroundColor: '#ffffff', roughness: 0 });
    const c = scene.rect(430, 50, 160, 90, { strokeColor: '#1e293b', backgroundColor: '#ffffff', roughness: 0 });
    const arrow = scene.arrow([[200, 95], [430, 95]], { strokeColor: '#2563eb', roughness: 0 });
    return {
      profile: 'draw-scene-v1',
      id: 'bad-draw-scene',
      title: 'Overlapping & Crossed Draw Scene',
      scene,
      areas: [{ id: 'zone', title: 'Zone', elements: [zone], nodes: ['a', 'b', 'c'] }],
      nodes: [
        { id: 'a', label: 'Card A', elements: [a], details: 'A', sources: ['a.js:1'] },
        { id: 'b', label: 'Card B', elements: [b], details: 'B', sources: ['b.js:1'] },
        { id: 'c', label: 'Card C', elements: [c], details: 'C', sources: ['c.js:1'] }
      ],
      relations: [
        { id: 'ac', from: 'a', to: 'c', label: 'Crosses B', elements: [arrow], details: 'AC', sources: ['a.js:2'] }
      ]
    };
  };\n`);

  const badOutDir = join(dir, 'out-bad');
  await assert.rejects(
    () => buildDiagram({ sourcePath: badScenePath, outputDir: badOutDir }),
    error => error.diagnostics?.some(d => d.code === 'CARD_OVERLAP')
      && error.diagnostics?.some(d => d.code === 'EDGE_CARD_CROSSING'),
  );
  const badCheck = JSON.parse(await readFile(join(badOutDir, 'check.json'), 'utf8'));
  assert.equal(badCheck.status, 'failed');
  assert.equal(badCheck.checks.find(row => row.code === 'CARD_OVERLAP')?.passed, false);
  assert.equal(badCheck.checks.find(row => row.code === 'EDGE_CARD_CROSSING')?.passed, false);

  // 3. Escaped area member in draw-scene-v1 is refused at browser bundle admission before publication
  const escapedAreaPath = join(dir, 'escaped-area.mjs');
  await writeFile(escapedAreaPath, `import { Scene, SCENE_EPOCH } from '@locus-forge/locus-draw';
  export default () => {
    const scene = new Scene({ style: 'default', seed: 11, now: SCENE_EPOCH });
    const zone = scene.rect(20, 20, 200, 160, { strokeColor: '#64748b', strokeStyle: 'dashed', roughness: 0 });
    const outside = scene.rect(320, 40, 150, 90, { strokeColor: '#dc2626', backgroundColor: '#ffffff', roughness: 0 });
    return {
      profile: 'draw-scene-v1',
      id: 'escaped-area',
      title: 'Escaped Area Member',
      scene,
      areas: [{ id: 'zone', title: 'Zone', elements: [zone], nodes: ['outside'] }],
      nodes: [
        { id: 'outside', label: 'Outside Card', elements: [outside], details: 'Escaped', sources: ['o.js:1'] }
      ]
    };
  };\n`);

  await assert.rejects(
    () => buildDiagram({ sourcePath: escapedAreaPath, outputDir: join(dir, 'out-escaped') }),
    error => /outside its declared area boundary zone/.test(error.message),
  );
});
