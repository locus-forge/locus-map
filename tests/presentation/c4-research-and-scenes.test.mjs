import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Scene } from '@locus-forge/locus-draw';
import {
  admitResearchStage,
  createResearchPacket,
  researchStageInputs,
  validateAcceptedResearchPacket,
} from '../../src/research/contract.js';
import { evaluateVisualContractEligibility, hasTechnologyPathLeak } from '../../src/research/visualContract.js';
import {
  collectMapAuthoring,
  compileMapSemantics,
  applyMapLayouts,
} from '../../src/authoring/mapAuthoring.js';
import { materializeSourceEvidence } from '../../src/authoring/sourceEvidence.mjs';
import {
  parseDiagramSourceText,
  requireAuthoringProfile,
  validateDiagramSource,
} from '../../src/authoring/diagramSource.js';
import { parsePlantumlSource } from '../../src/authoring/plantumlSource.js';
import { composeDslChain } from '../../src/authoring/viewTree.js';
import { composeDslModel } from '../../src/authoring/excalidrawDsl.js';
import { createAreaSkeleton } from '../../src/adapter/areas.js';
import { compileDrawSceneSource } from '../../src/authoring/drawSceneSource.js';
import { runMjsDiagramSource } from '../../src/authoring/canvasSource.mjs';
import {
  c4Arrow,
  c4Boundary,
  c4Component,
  c4External,
  c4Person,
  c4Store,
  createC4SceneHelpers,
} from '../../src/authoring/c4ScenePrimitives.js';
import { projectedModel } from '../../src/chain/projection.js';
import { inspectSavedSemanticScene } from '../../src/adapter/semanticAdmission.js';
import { createSceneSkeleton } from '../../src/adapter/skeleton.js';
import { saveChainBundle, loadChainBundle } from '../../src/bundle/chain.js';
import { renderPiAdmissionWorkflow } from '../../src/research/generate-pi-admission.mjs';
import { toDrawing } from '@locus-forge/locus-draw/source';
import { layoutEngines } from '../setup.mjs';
import { fixtureRevision } from '../research/fixtures.mjs';
import { sceneFor } from '../adapter/helpers.js';

const repoRoot = new URL('../../', import.meta.url).pathname;
const contract = JSON.parse(await readFile(new URL('../../skills/locus-map-research/references/stages.json', import.meta.url), 'utf8'));

function buildC4ReferencePayloads({
  family = 'semantic',
  presentationProfile = 'c4-reference-v1',
  marker = 'diagram-card-v1',
  technology = 'Node.js 24',
  routing,
  boundaryCorners,
  visualContract,
  requestVisualContract,
} = {}) {
  const source = {
    id: 'src-c4',
    type: 'repository',
    repository: 'https://github.com/locus-forge/locus-map',
    revision: fixtureRevision,
    path: 'src/contract/presentationProfile.js',
    lines: { start: 1, end: 20 },
  };
  const components = family === 'component'
    ? [
      {
        id: 'sys',
        kind: 'system',
        label: 'Core System',
        body: 'Owns the query API component.',
        status: 'current',
        sourceIds: ['src-c4'],
        technical: {
          presentation: marker,
          type: 'Software System',
          responsibility: 'Owns the query API component.',
          language: 'en',
        },
      },
      {
        id: 'api',
        kind: 'component',
        label: 'Query API',
        body: 'Serves validated diagram queries.',
        status: 'current',
        sourceIds: ['src-c4'],
        technical: {
          presentation: marker,
          type: 'Component',
          technology,
          responsibility: 'Serves validated diagram queries.',
          language: 'en',
        },
      },
      {
        id: 'store',
        kind: 'database',
        label: 'Bundle Store',
        body: 'Stores portable diagram bundles.',
        status: 'current',
        sourceIds: ['src-c4'],
        technical: {
          presentation: marker,
          type: 'Data Store',
          technology: 'PostgreSQL 16',
          responsibility: 'Stores portable diagram bundles.',
          language: 'en',
        },
      },
    ]
    : [
      {
        id: 'user',
        kind: 'actor',
        label: 'Architect',
        body: 'Reads system structure and boundaries.',
        status: 'current',
        sourceIds: ['src-c4'],
        technical: {
          presentation: marker,
          type: 'Person',
          responsibility: 'Reads system structure and boundaries.',
          language: 'en',
        },
      },
      {
        id: 'api',
        kind: 'component',
        label: 'Query API',
        body: 'Serves validated diagram queries.',
        status: 'current',
        sourceIds: ['src-c4'],
        technical: {
          presentation: marker,
          type: 'Component',
          technology,
          responsibility: 'Serves validated diagram queries.',
          language: 'en',
        },
      },
      {
        id: 'store',
        kind: 'database',
        label: 'Bundle Store',
        body: 'Stores portable diagram bundles.',
        status: 'current',
        sourceIds: ['src-c4'],
        technical: {
          presentation: marker,
          type: 'Data Store',
          technology: 'PostgreSQL 16',
          responsibility: 'Stores portable diagram bundles.',
          language: 'en',
        },
      },
    ];
  const relations = family === 'component'
    ? [
      {
        id: 'sys-api',
        from: 'sys',
        to: 'api',
        action: 'Contains API',
        kind: 'contains',
        status: 'current',
        sourceIds: ['src-c4'],
      },
      {
        id: 'api-store',
        from: 'api',
        to: 'store',
        action: 'Reads bundle',
        kind: 'data',
        status: 'current',
        sourceIds: ['src-c4'],
      },
    ]
    : [
      {
        id: 'user-api',
        from: 'user',
        to: 'api',
        action: 'Requests map',
        kind: family === 'sequence' ? 'sequence' : 'call',
        ...(family === 'sequence' ? { order: 1 } : {}),
        status: 'current',
        sourceIds: ['src-c4'],
      },
      {
        id: 'api-store',
        from: 'api',
        to: 'store',
        action: 'Reads bundle',
        kind: family === 'sequence' ? 'sequence' : 'data',
        ...(family === 'sequence' ? { order: 2 } : {}),
        status: 'current',
        sourceIds: ['src-c4'],
      },
    ];
  const tasks = [
    { id: 'trace-read', kind: 'trace', question: 'How does the architect read a bundle?' },
  ];
  const facts = components.map(node => ({
    id: `fact-${node.id}`,
    claim: node.technical.responsibility,
    componentIds: [node.id],
    sourceIds: ['src-c4'],
  }));
  const answerKey = [{
    taskId: 'trace-read',
    answer: family === 'component'
      ? 'Core System contains Query API, which reads Bundle Store.'
      : 'Architect requests Query API, which reads Bundle Store.',
    factIds: facts.map(fact => fact.id),
    relationIds: relations.map(rel => rel.id),
    sourceIds: ['src-c4'],
    dangerousInferences: ['Architect reads the database directly.'],
  }];
  const view = {
    id: 'overview',
    title: 'Standard C4 overview',
    question: tasks[0].question,
    family,
    presentationProfile,
    nodeIds: components.map(node => node.id),
    edgeIds: relations.map(rel => rel.id),
    claimIds: [],
    readerTaskIds: ['trace-read'],
    maxNodes: components.length,
    level: 'overview',
    readingOrder: 'Top to bottom',
    placementIntent: 'Standard C4 notation showing person, component, and store.',
    ...(routing !== undefined ? { routing } : {}),
    ...(boundaryCorners !== undefined ? { boundaryCorners } : {}),
    ...(visualContract !== undefined ? { visualContract } : {}),
  };
  return {
    R0: {
      request: {
        verbatim: 'Show the standard C4 view with actor, component, and store.',
        audience: 'Engineers',
        decision: 'Verify standard C4 rendering on the research route.',
        scopeIn: ['src/contract/presentationProfile.js'],
        scopeOut: ['External systems'],
        language: 'en',
        sourceAccess: ['Local repo'],
        delivery: {
          surfaces: ['interactive-bundle'],
          viewport: { width: 1600, height: 1000 },
          cards: true,
          navigation: false,
          assistance: 'none',
        },
        sourceScope: [{ type: 'repository', identity: source.repository, revision: source.revision, path: source.path }],
        ...(requestVisualContract !== undefined ? { visualContract: requestVisualContract } : {}),
      },
      readerTasks: tasks,
    },
    R1: {
      project: {
        purpose: 'Test standard C4 research admission.',
        repositoryType: 'library',
        entrypoints: [source.path],
        tests: ['tests/presentation'],
        configuration: ['package.json'],
        exclusions: [],
      },
      sources: [source],
    },
    R2: {
      components: components.map(({ id, kind, body, status, sourceIds }) => ({ id, kind, description: body, status, sourceIds })),
    },
    R3: {
      questions: [{ id: 'q-c4', question: tasks[0].question, why: 'Preserve C4 roles.', stopWhen: 'Roles admitted.', componentIds: components.map(node => node.id) }],
      depth: components.map(node => ({ componentId: node.id, decision: 'keep', reason: 'Required role.', stopWhen: 'Projected.' })),
    },
    R4: { sources: [], facts, gaps: [] },
    R5: { relations, claims: [], answerKey },
    R6: {
      projection: {
        revision: 1,
        components,
        relations,
        claims: [],
        views: [view],
        links: [],
        readerTasks: [{ ...tasks[0], views: ['overview'], edges: relations.map(rel => rel.id) }],
        answerKey,
        thresholds: { schemaVersion: 1, views: { overview: { crossingPairs: 4 } }, exceptions: [] },
        coverage: [{
          taskId: 'trace-read',
          factIds: facts.map(fact => fact.id),
          relationIds: relations.map(rel => rel.id),
          surfaces: components.map(node => ({ viewId: 'overview', kind: 'node', id: node.id, access: 'canvas' }))
            .concat(relations.map(rel => ({ viewId: 'overview', kind: 'edge', id: rel.id, access: 'canvas' }))),
        }],
        dispositions: components.map(node => ({ kind: 'component', id: node.id }))
          .concat(facts.map(fact => ({ kind: 'fact', id: fact.id })), relations.map(rel => ({ kind: 'relation', id: rel.id })))
          .map(item => ({ ...item, decision: 'include', reason: 'Shown on overview.' })),
      },
    },
    R7: {
      review: {
        reviewerId: 'reviewer-1',
        authorIds: ['author-1'],
        truthAccepted: true,
        frameAccepted: true,
        sketchAccepted: true,
        status: 'accepted',
        findings: [],
        checkedSourceIds: ['src-c4'],
      },
    },
  };
}

function admitPayloads(payloads, until = 'R7') {
  let packet = createResearchPacket(contract);
  for (const { id } of contract.stages) {
    const result = admitResearchStage(contract, packet, {
      schemaVersion: 2,
      contractVersion: 2,
      stageId: id,
      attempt: 1,
      inputs: researchStageInputs(packet, id),
      status: 'accepted',
      payload: payloads[id],
      gaps: [],
    });
    if (!result.accepted) throw new Error(JSON.stringify(result.diagnostics));
    packet = result.packet;
    if (id === until) return packet;
  }
  return packet;
}

test('c4-reference-v1 passes R0–R7 research admission, semantic compilation, rounded boundary/bends, and bundle round-trip', async () => {
  const payloads = buildC4ReferencePayloads({
    routing: 'rounded',
    boundaryCorners: 'rounded',
    visualContract: {
      notation: 'c4-component',
      referenceProfile: 'c4-reference-v1',
      roleShapes: ['person', 'data-store', 'boundary'],
      boundaryCorners: 'rounded',
      connectorRouting: 'rounded',
    },
  });
  const packet = admitPayloads(payloads);
  assert.equal(validateAcceptedResearchPacket(contract, packet).valid, true);
  const evidence = await materializeSourceEvidence(packet.sources, {
    repositories: { 'https://github.com/locus-forge/locus-map': { root: repoRoot } },
  });
  const definition = collectMapAuthoring(map => {
    map.fromPacket({
      diagram: { id: 'c4-research', title: 'Standard C4 overview' },
      arrange: ({ nodes, layout }) => layout.row([
        nodes.user,
        layout.area({ id: 'core', title: 'System Boundary' }, layout.row([nodes.api, nodes.store], { gap: 120 })),
      ], { gap: 120 }),
    });
  }, { packet, contract });

  const { model, chain } = compileMapSemantics(definition, packet, contract, evidence);
  assert.equal(model.presentationProfile, 'c4-reference-v1');
  assert.equal(model.layout.presentation.routing, 'rounded');
  assert.equal(model.layout.presentation.boundaryCorners, 'rounded');
  assert.equal(model.nodes.find(node => node.id === 'user').technical.tag, '«person»');
  assert.equal(model.nodes.find(node => node.id === 'store').technical.tag, '«data store»');

  const laidOut = applyMapLayouts(definition, model, chain);
  const viewModel = projectedModel(model, laidOut.views[0]);
  assert.equal(viewModel.layout.mode, 'explicit');
  assert.equal(viewModel.layout.areas[0].style, 'dashed');
  const elements = createSceneSkeleton(viewModel, layoutEngines);
  const areaShape = elements.find(el => el.customData?.locusMap?.kind === 'page' && el.customData.locusMap.role === 'area-shape');
  assert.equal(areaShape.roundness?.type, 3, 'requested rounded C4 boundary keeps roundness type 3');

  const scene = sceneFor(viewModel);
  assert.equal(inspectSavedSemanticScene(viewModel, scene).valid, true);
  const squareAttempt = structuredClone(scene);
  squareAttempt.elements.find(el => el.customData?.locusMap?.role === 'area-shape').roundness = null;
  assert.equal(inspectSavedSemanticScene(viewModel, squareAttempt).diagnostics.some(d => d.code === 'AREA_STYLE_CHANGED'), true);

  const saved = await saveChainBundle({ model, chain: laidOut, scenes: { overview: scene } });
  const loaded = await loadChainBundle(saved);
  assert.equal(loaded.model.presentationProfile, 'c4-reference-v1');
  assert.equal(loaded.chain.views[0].layout.presentation.boundaryCorners, 'rounded');

  // Default square C4 boundaries stay square when boundaryCorners is omitted.
  const squarePacket = admitPayloads(buildC4ReferencePayloads());
  const squareDef = collectMapAuthoring(map => {
    map.fromPacket({
      diagram: { id: 'c4-square', title: 'Square C4 overview' },
      arrange: ({ nodes, layout }) => layout.row([
        nodes.user,
        layout.area({ id: 'core', title: 'System Boundary' }, layout.row([nodes.api, nodes.store], { gap: 120 })),
      ], { gap: 120 }),
    });
  }, { packet: squarePacket, contract });
  const squareCompiled = compileMapSemantics(squareDef, squarePacket, contract, evidence);
  const squareChain = applyMapLayouts(squareDef, squareCompiled.model, squareCompiled.chain);
  const squareElements = createSceneSkeleton(projectedModel(squareCompiled.model, squareChain.views[0]), layoutEngines);
  assert.equal(squareElements.find(el => el.customData?.locusMap?.role === 'area-shape').roundness, null);
});

test('pre-R6 guardrails reject retired profiles, source-only profiles, C4 mismatches, and technology path leaks', () => {
  assert.throws(
    () => requireAuthoringProfile('compact-b-structure-v1'),
    error => error.diagnostics?.some(d => d.code === 'PROFILE_RETIRED'),
  );
  assert.equal(
    evaluateVisualContractEligibility({ route: 'research', candidateProfile: 'compact-b-structure-v1' }).diagnostics[0].code,
    'PROFILE_RETIRED',
  );
  assert.equal(
    evaluateVisualContractEligibility({ route: 'research', candidateProfile: 'draw-scene-v1' }).diagnostics[0].code,
    'ROUTE_PROFILE_CONFLICT',
  );
  assert.equal(
    evaluateVisualContractEligibility({ route: 'research', requestedNotation: 'c4', roleShapes: ['person', 'data-store'], candidateProfile: 'c4-2b' }).diagnostics[0].code,
    'VISUAL_CONTRACT_MISMATCH',
  );

  // Structurally valid non-C4 profile (c4-2b) fails when standard C4 visualContract is requested at R6.
  const mismatchPayloads = buildC4ReferencePayloads({
    presentationProfile: 'c4-2b',
    marker: 'explained-v4',
    visualContract: { notation: 'c4', referenceProfile: 'c4-reference-v1', roleShapes: ['person', 'data-store'] },
  });
  const mismatchResult = admitResearchStage(contract, admitPayloads(mismatchPayloads, 'R5'), {
    schemaVersion: 2, contractVersion: 2, stageId: 'R6', attempt: 1,
    inputs: researchStageInputs(admitPayloads(mismatchPayloads, 'R5'), 'R6'),
    status: 'accepted', payload: mismatchPayloads.R6, gaps: [],
  });
  assert.equal(mismatchResult.accepted, false);
  assert.ok(mismatchResult.diagnostics.some(d => d.code === 'VISUAL_CONTRACT_MISMATCH'), JSON.stringify(mismatchResult.diagnostics));

  // Source-only draw-scene-v1 fails R6 with actionable route/profile diagnostic.
  const sourceOnlyPayloads = buildC4ReferencePayloads({ presentationProfile: 'draw-scene-v1' });
  const sourceOnlyRes = admitResearchStage(contract, admitPayloads(sourceOnlyPayloads, 'R5'), {
    schemaVersion: 2, contractVersion: 2, stageId: 'R6', attempt: 1,
    inputs: researchStageInputs(admitPayloads(sourceOnlyPayloads, 'R5'), 'R6'),
    status: 'accepted', payload: sourceOnlyPayloads.R6, gaps: [],
  });
  assert.equal(sourceOnlyRes.accepted, false);
  assert.match(sourceOnlyRes.diagnostics.find(d => d.code === 'PRESENTATION_PROFILE').message, /draw-scene-v1.*--source/s);

  // Module path leak in C4 technology line is rejected while valid technologies pass.
  assert.equal(hasTechnologyPathLeak('src/engine/runner.mjs'), true);
  assert.equal(hasTechnologyPathLeak('./lib/store.js'), true);
  assert.equal(hasTechnologyPathLeak('Node.js 24'), false);
  assert.equal(hasTechnologyPathLeak('React 18 / Excalidraw'), false);
  assert.equal(hasTechnologyPathLeak('Express.js / PostgreSQL 16'), false);
  const leakPayloads = buildC4ReferencePayloads({ technology: 'src/engine/runner.mjs' });
  const leakRes = admitResearchStage(contract, admitPayloads(leakPayloads, 'R5'), {
    schemaVersion: 2, contractVersion: 2, stageId: 'R6', attempt: 1,
    inputs: researchStageInputs(admitPayloads(leakPayloads, 'R5'), 'R6'),
    status: 'accepted', payload: leakPayloads.R6, gaps: [],
  });
  assert.equal(leakRes.accepted, false);
  assert.ok(leakRes.diagnostics.some(d => d.code === 'C4_TECHNOLOGY_PATH_LEAK'), JSON.stringify(leakRes.diagnostics));
});

test('reusable C4 Scene primitives keep Person/Store geometry aligned, boundary behind cards, and compile via @locus-forge/locus-map/c4-scene', async t => {
  const scene = new Scene({ now: 0 });
  const person = c4Person(scene, { x: 40, y: 40, name: 'Engineer', responsibility: 'Reviews maps', semanticId: 'eng' });
  const comp = c4Component(scene, { x: 400, y: 60, name: 'API', technology: 'Node.js 24', responsibility: 'Serves queries', semanticId: 'api' });
  const store = c4Store(scene, { x: 760, y: 60, name: 'DB', technology: 'PostgreSQL 16', responsibility: 'Persists bundles', semanticId: 'db' });
  const ext = c4External(scene, { x: 760, y: 280, name: 'Auth', responsibility: 'Issues tokens', semanticId: 'auth' });
  const boundary = c4Boundary(scene, { members: [comp, store], title: 'Core Boundary', rounded: true });
  const arrow1 = c4Arrow(scene, { from: person, to: comp, label: 'Queries', technology: 'HTTPS', rounded: true, semanticId: 'e1' });
  const arrow2 = c4Arrow(scene, { from: comp, to: store, label: 'Reads', dashed: true, semanticId: 'e2' });

  const head = person.elements.find(el => el.type === 'ellipse');
  const body = person.bindingTarget;
  assert.equal(head.x + head.width / 2, body.x + body.width / 2, 'Person head must align horizontally with card center');
  const storeEllipses = store.elements.filter(el => el.type === 'ellipse');
  assert.equal(storeEllipses.length, 2, 'Store cylinder has top and bottom ellipses');
  assert.ok(storeEllipses.every(el => el.x === store.bindingTarget.x && el.width === store.bindingTarget.width));
  assert.equal(ext.bindingTarget.strokeStyle, 'dashed');
  assert.equal(boundary.bindingTarget.roundness?.type, 3);
  assert.ok(scene.elements.indexOf(boundary.bindingTarget) < scene.elements.indexOf(comp.bindingTarget), 'boundary paints behind members');
  assert.equal(arrow2.bindingTarget.strokeStyle, 'dashed');
  assert.ok(arrow1.elements.some(el => el.type === 'text' && el.text.includes('[HTTPS]')));

  const compiled = compileDrawSceneSource({
    profile: 'draw-scene-v1',
    id: 'c4-primitives-demo',
    title: 'C4 primitives',
    scene: scene.toSnapshot(),
    nodes: [
      { id: 'eng', label: 'Engineer', elementIds: person.elements.map(e => e.id), anchorId: person.bindingTarget.id },
      { id: 'api', label: 'API', elementIds: comp.elements.map(e => e.id), anchorId: comp.bindingTarget.id },
      { id: 'db', label: 'DB', elementIds: store.elements.map(e => e.id), anchorId: store.bindingTarget.id },
      { id: 'auth', label: 'Auth', elementIds: ext.elements.map(e => e.id), anchorId: ext.bindingTarget.id },
    ],
    relations: [
      { id: 'e1', from: 'eng', to: 'api', label: 'Queries', elementIds: arrow1.elements.map(e => e.id), anchorId: arrow1.bindingTarget.id },
      { id: 'e2', from: 'api', to: 'db', label: 'Reads', elementIds: arrow2.elements.map(e => e.id), anchorId: arrow2.bindingTarget.id },
    ],
  });
  assert.equal(compiled.model.nodes.length, 4);
  assert.equal(compiled.model.edges.length, 2);

  // Worker import check: standalone .mjs can import @locus-forge/locus-map/c4-scene and access ctx.c4.
  const dir = await mkdtemp(join(tmpdir(), 'locus-c4-scene-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const mjsPath = join(dir, 'demo.mjs');
  await writeFile(mjsPath, `
import { Scene } from '@locus-forge/locus-draw';
import { createC4SceneHelpers } from '@locus-forge/locus-map/c4-scene';
export default function (ctx) {
  const scene = new Scene({ now: 0 });
  const c4 = createC4SceneHelpers(scene);
  const p = c4.person({ x: 0, y: 0, name: 'Reader', semanticId: 'reader' });
  const s = c4.store({ x: 360, y: 20, name: 'Archive', semanticId: 'archive' });
  c4.boundary({ members: [s], title: 'Storage' });
  const a = c4.arrow({ from: p, to: s, label: 'Reads', semanticId: 'reads' });
  if (typeof ctx.c4.c4Person !== 'function') throw new Error('ctx.c4 missing');
  return {
    profile: 'draw-scene-v1',
    id: 'worker-c4',
    title: 'Worker C4',
    scene,
    nodes: [
      { id: 'reader', label: 'Reader', block: p },
      { id: 'archive', label: 'Archive', block: s },
    ],
    relations: [
      { id: 'reads', from: 'reader', to: 'archive', label: 'Reads', block: a },
    ],
  };
}
`);
  const executed = await runMjsDiagramSource({ filePath: mjsPath, bytes: await readFile(mjsPath) });
  const workerCompiled = compileDrawSceneSource(executed.source, executed.drawBindings);
  assert.equal(workerCompiled.model.nodes.length, 2);
  assert.equal(workerCompiled.model.edges.length, 1);
  assert.ok(createC4SceneHelpers(new Scene({ now: 0 })).person);
});

test('c4-reference-v1 rounded boundaries and c4-scene primitives build, restore, and export cleanly in Chromium', {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1',
  timeout: 240_000,
}, async t => {
  const { buildDiagram } = await import('../../src/authoring/buildDiagram.mjs');
  const { runBrowserBuild, runBrowserRestore } = await import('../../src/authoring/browserBuild.mjs');
  const { createStaticDeliveryScene } = await import('../../src/adapter/staticDelivery.js');
  const dir = await mkdtemp(join(tmpdir(), 'locus-c4-browser-'));
  t.after(() => rm(dir, { recursive: true, force: true }));

  // 1) Research c4-reference-v1 with rounded boundaries and rounded bends -> build, restore, static export.
  const payloads = buildC4ReferencePayloads({
    routing: 'rounded',
    boundaryCorners: 'rounded',
    visualContract: {
      notation: 'c4-component',
      referenceProfile: 'c4-reference-v1',
      roleShapes: ['person', 'data-store', 'boundary'],
      boundaryCorners: 'rounded',
      connectorRouting: 'rounded',
    },
  });
  const packet = admitPayloads(payloads);
  const evidence = await materializeSourceEvidence(packet.sources, {
    repositories: { 'https://github.com/locus-forge/locus-map': { root: repoRoot } },
  });
  const definition = collectMapAuthoring(map => {
    map.fromPacket({
      diagram: { id: 'c4-browser-research', title: 'Standard C4 overview' },
      arrange: ({ nodes, layout }) => layout.row([
        nodes.user,
        layout.area({ id: 'core', title: 'System Boundary' }, layout.row([nodes.api, nodes.store], { gap: 120 })),
      ], { gap: 120 }),
    });
  }, { packet, contract });
  const { model, chain } = compileMapSemantics(definition, packet, contract, evidence);
  const laidOut = applyMapLayouts(definition, model, chain);
  const built = await runBrowserBuild({
    projectRoot: repoRoot,
    model,
    chain: laidOut,
    staticDelivery: true,
    viewport: { width: 1600, height: 1000 },
    timeoutMs: 120_000,
  });
  assert.ok(built.ok, JSON.stringify(built));
  const areaShape = built.scenes.overview.elements.find(el => el.customData?.locusMap?.role === 'area-shape');
  assert.equal(areaShape.roundness?.type, 3, 'rounded C4 boundary survives official browser build');
  const restored = await runBrowserRestore({
    projectRoot: repoRoot,
    bundle: built.bundle,
    viewport: { width: 1600, height: 1000 },
    timeoutMs: 120_000,
  });
  assert.ok(restored.ok, JSON.stringify(restored));
  assert.equal(restored.scenes.overview.elements.find(el => el.customData?.locusMap?.role === 'area-shape').roundness?.type, 3);
  const staticScene = await createStaticDeliveryScene(projectedModel(model, laidOut.views[0]), restored.scenes.overview, {
    sourceDescription: model.description,
  });
  assert.equal(staticScene.elements.find(el => el.customData?.locusMap?.role === 'area-shape').roundness?.type, 3);

  // 2) Custom draw-scene-v1 built through @locus-forge/locus-map/c4-scene.
  const mjsPath = join(dir, 'c4-scene.mjs');
  await writeFile(mjsPath, `
import { Scene } from '@locus-forge/locus-draw';
import { createC4SceneHelpers } from '@locus-forge/locus-map/c4-scene';
export default function () {
  const scene = new Scene({ now: 0 });
  const c4 = createC4SceneHelpers(scene);
  const p = c4.person({ x: 40, y: 40, name: 'Engineer', responsibility: 'Reviews C4 maps', semanticId: 'eng' });
  const a = c4.component({ x: 380, y: 60, name: 'Query API', technology: 'Node.js 24', responsibility: 'Serves reads', semanticId: 'api' });
  const s = c4.store({ x: 720, y: 60, name: 'Store', technology: 'PostgreSQL 16', responsibility: 'Saves bundles', semanticId: 'store' });
  c4.boundary({ members: [a, s], title: 'System Boundary', rounded: true });
  const e1 = c4.arrow({ from: p, to: a, label: 'Queries', rounded: true, semanticId: 'e1' });
  const e2 = c4.arrow({ from: a, to: s, label: 'Reads', dashed: true, semanticId: 'e2' });
  return {
    profile: 'draw-scene-v1',
    id: 'c4-scene-browser',
    title: 'C4 Scene Primitives Browser Test',
    scene,
    nodes: [
      { id: 'eng', label: 'Engineer', block: p, details: 'Human reader.' },
      { id: 'api', label: 'Query API', block: a, details: 'Serves bundle queries.' },
      { id: 'store', label: 'Store', block: s, details: 'Durable storage.' },
    ],
    relations: [
      { id: 'e1', from: 'eng', to: 'api', label: 'Queries', block: e1, details: 'Calls API.' },
      { id: 'e2', from: 'api', to: 'store', label: 'Reads', block: e2, details: 'Reads bundle.' },
    ],
  };
}
`);
  const result = await buildDiagram({
    sourcePath: mjsPath,
    outputDir: join(dir, 'out'),
    timeoutMs: 120_000,
  });
  assert.equal(result.render, 'passed');
  const check = JSON.parse(await readFile(result.checkPath, 'utf8'));
  assert.equal(check.render, 'passed');

  // 3) Component family nesting with c4-reference-v1 -> build, restore, static export.
  const compPacket = admitPayloads(buildC4ReferencePayloads({ family: 'component' }));
  const compDef = collectMapAuthoring(map => {
    map.fromPacket({ diagram: { id: 'c4-browser-component', title: 'Standard C4 component' } });
  }, { packet: compPacket, contract });
  const compCompiled = compileMapSemantics(compDef, compPacket, contract, evidence);
  const compBuilt = await runBrowserBuild({
    projectRoot: repoRoot,
    model: compCompiled.model,
    chain: compCompiled.chain,
    staticDelivery: true,
    viewport: { width: 1600, height: 1000 },
    timeoutMs: 120_000,
  });
  assert.ok(compBuilt.ok, JSON.stringify(compBuilt));
  const compRestored = await runBrowserRestore({
    projectRoot: repoRoot,
    bundle: compBuilt.bundle,
    viewport: { width: 1600, height: 1000 },
    timeoutMs: 120_000,
  });
  assert.ok(compRestored.ok, JSON.stringify(compRestored));
  const compStatic = await createStaticDeliveryScene(projectedModel(compCompiled.model, compCompiled.chain.views[0]), compRestored.scenes.overview, {
    sourceDescription: compCompiled.model.description,
  });
  assert.ok(compStatic.elements.some(el => el.customData?.locusMap?.kind === 'edge' && el.customData.locusMap.semanticId === 'api-store' && el.customData.locusMap.role === 'label'));
});

test('c4-reference-v1 component nesting preserves layout hints, rejects unknown layout keys, validates contains arrows, and round-trips bundles', async () => {
  const packet = admitPayloads(buildC4ReferencePayloads({ family: 'component' }));
  const evidence = await materializeSourceEvidence(packet.sources, {
    repositories: { 'https://github.com/locus-forge/locus-map': { root: repoRoot } },
  });
  const definition = collectMapAuthoring(map => {
    map.fromPacket({ diagram: { id: 'c4-component', title: 'Standard C4 component' } });
  }, { packet, contract });
  definition.views[0].layout = { direction: 'TB', nodeHints: { api: { lane: 0 } } };

  const { model, chain } = compileMapSemantics(definition, packet, contract, evidence);
  assert.equal(model.layout.family, 'component');
  assert.equal(model.layout.direction, 'TB');
  assert.deepEqual(model.layout.nodeHints, { api: { lane: 0 } });
  assert.equal(model.layout.presentation.relations['sys-api'].display, false);
  assert.equal(model.layout.presentation.relations['api-store'].display, true);

  const elements = createSceneSkeleton(projectedModel(model, chain.views[0]), layoutEngines);
  const byRole = (id, role) => elements.find(el => el.customData?.locusMap?.kind === 'edge' && el.customData.locusMap.semanticId === id && el.customData.locusMap.role === role);
  assert.ok(byRole('api-store', 'label'), 'component data edge gets a label');
  assert.ok(byRole('api-store', 'label-mask'), 'component data edge gets a label mask');
  assert.ok(byRole('api-store', 'arrow').customData?.locusMapLabelAnchor, 'component data edge persists label anchor');
  assert.equal(byRole('sys-api', 'label'), undefined, 'contains edge hides label by default');

  const scene = sceneFor(projectedModel(model, chain.views[0]));
  const inspection = inspectSavedSemanticScene(projectedModel(model, chain.views[0]), scene);
  assert.equal(inspection.valid, true, JSON.stringify(inspection.diagnostics));

  const saved = await saveChainBundle({ model, chain, scenes: { overview: scene } });
  const loaded = await loadChainBundle(saved);
  assert.equal(loaded.model.layout.family, 'component');
  assert.equal(loaded.chain.views[0].layout.direction, 'TB');

  // Tampered contains arrow (endpoint moved off child boundary) fails inspection.
  const tampered = structuredClone(scene);
  const containsArrow = tampered.elements.find(el => el.customData?.locusMap?.semanticId === 'sys-api' && el.customData.locusMap.role === 'arrow');
  containsArrow.points[containsArrow.points.length - 1] = [containsArrow.points.at(-1)[0], containsArrow.points.at(-1)[1] - 40];
  assert.equal(
    inspectSavedSemanticScene(projectedModel(model, chain.views[0]), tampered).diagnostics.some(d => d.code === 'EDGE_DIRECTION_CHANGED'),
    true,
  );

  // Unknown layout field still hits closed-schema UNKNOWN_FIELD validation.
  const badDef = collectMapAuthoring(map => {
    map.fromPacket({ diagram: { id: 'c4-component-bad', title: 'Bad layout' } });
  }, { packet, contract });
  badDef.views[0].layout = { unknownOption: true };
  assert.throws(
    () => compileMapSemantics(badDef, packet, contract, evidence),
    error => error.diagnostics?.some(d => d.code === 'UNKNOWN_FIELD'),
  );
});

test('c4-reference-v1 sequence family compiles, validates, and round-trips bundles', async () => {
  const packet = admitPayloads(buildC4ReferencePayloads({ family: 'sequence' }));
  const evidence = await materializeSourceEvidence(packet.sources, {
    repositories: { 'https://github.com/locus-forge/locus-map': { root: repoRoot } },
  });
  const definition = collectMapAuthoring(map => {
    map.fromPacket({ diagram: { id: 'c4-sequence', title: 'Standard C4 sequence' } });
  }, { packet, contract });
  const { model, chain } = compileMapSemantics(definition, packet, contract, evidence);
  assert.equal(model.layout.family, 'sequence');
  const viewModel = projectedModel(model, chain.views[0]);
  const scene = sceneFor(viewModel);
  const inspection = inspectSavedSemanticScene(viewModel, scene);
  assert.equal(inspection.valid, true, JSON.stringify(inspection.diagnostics));
  const saved = await saveChainBundle({ model, chain, scenes: { overview: scene } });
  const loaded = await loadChainBundle(saved);
  assert.equal(loaded.model.layout.family, 'sequence');
});

test('authoritative visualContract drives bent rounded routes and rounded boundaries from R0 and R6', async () => {
  const evidence = await materializeSourceEvidence(admitPayloads(buildC4ReferencePayloads()).sources, {
    repositories: { 'https://github.com/locus-forge/locus-map': { root: repoRoot } },
  });
  const compileBent = async (options) => {
    const packet = admitPayloads(buildC4ReferencePayloads(options));
    const definition = collectMapAuthoring(map => {
      map.fromPacket({
        diagram: { id: 'c4-bent', title: 'Bent routes' },
        arrange: ({ nodes, layout }) => layout.row([
          nodes.user,
          layout.area({ id: 'core', title: 'System Boundary' }, layout.column([nodes.api, nodes.store], { gap: 140 })),
        ], { gap: 180, align: 'center' }),
      });
    }, { packet, contract });
    const compiled = compileMapSemantics(definition, packet, contract, evidence);
    const laidOut = applyMapLayouts(definition, compiled.model, compiled.chain);
    const viewModel = projectedModel(compiled.model, laidOut.views[0]);
    const elements = createSceneSkeleton(viewModel, layoutEngines);
    return { model: compiled.model, chain: laidOut, viewModel, elements };
  };

  // visualContract-only rounded settings (no top-level routing/boundaryCorners) produce rounded bent geometry.
  const vcOnly = await compileBent({
    visualContract: { boundaryCorners: 'rounded', connectorRouting: 'rounded' },
  });
  const ortho = await compileBent({ routing: 'orthogonal' });
  const vcArea = vcOnly.elements.find(el => el.customData?.locusMap?.role === 'area-shape');
  assert.equal(vcArea.roundness?.type, 3);
  assert.ok(vcArea.roundness?.value > 0);
  const vcArrow = vcOnly.elements.find(el => el.customData?.locusMap?.semanticId === 'user-api' && el.customData.locusMap.role === 'arrow');
  const orthoArrow = ortho.elements.find(el => el.customData?.locusMap?.semanticId === 'user-api' && el.customData.locusMap.role === 'arrow');
  assert.ok(orthoArrow.points.length >= 4, `orthogonal bent route should use >=4 points, got ${orthoArrow.points.length}`);
  assert.ok(vcArrow.points.length > orthoArrow.points.length, `rounded bent route should expand corners beyond orthogonal (${orthoArrow.points.length}), got ${vcArrow.points.length}`);
  assert.equal(inspectSavedSemanticScene(vcOnly.viewModel, sceneFor(vcOnly.viewModel)).valid, true);

  // R0 request.visualContract carries through even when R6 omits view.visualContract.
  const r0Driven = await compileBent({
    requestVisualContract: { notation: 'C4', boundaryCorners: 'rounded', connectorRouting: 'rounded' },
  });
  assert.equal(r0Driven.model.layout.presentation.boundaryCorners, 'rounded');
  assert.equal(r0Driven.model.layout.presentation.routing, 'rounded');
  assert.equal(r0Driven.elements.find(el => el.customData?.locusMap?.role === 'area-shape').roundness?.type, 3);

  // R6 rejects contradicting R0 visualContract or choosing c4-2b under an R0 C4 contract.
  for (const overrides of [
    { requestVisualContract: { notation: 'C4', boundaryCorners: 'rounded' }, boundaryCorners: 'square' },
    { requestVisualContract: { notation: 'C4', connectorRouting: 'rounded' }, routing: 'orthogonal' },
    { requestVisualContract: { notation: 'C4', boundaryCorners: 'rounded' }, presentationProfile: 'c4-2b', marker: 'explained-v4' },
    { presentationProfile: 'c4-2b', marker: 'explained-v4', visualContract: { roleShapes: ['Data Store'] } },
    { presentationProfile: 'c4-2b', marker: 'explained-v4', visualContract: { cardFieldOrder: ['type', 'name', 'technology', 'responsibility'] } },
    { boundaryCorners: 'square', visualContract: { boundaryCorners: 'rounded' } },
  ]) {
    const payloads = buildC4ReferencePayloads(overrides);
    const before = admitPayloads(payloads, 'R5');
    const res = admitResearchStage(contract, before, {
      schemaVersion: 2, contractVersion: 2, stageId: 'R6', attempt: 1,
      inputs: researchStageInputs(before, 'R6'),
      status: 'accepted', payload: payloads.R6, gaps: [],
    });
    assert.equal(res.accepted, false, `expected rejection for ${JSON.stringify(overrides)}`);
    assert.ok(res.diagnostics.some(d => d.code === 'VISUAL_CONTRACT_MISMATCH'), JSON.stringify(res.diagnostics));
  }
});

test('compact-b-structure-v1 retirement is enforced across JSON, PlantUML, and composeDslChain authoring entries', async () => {
  const jsonFixture = JSON.parse(await readFile(new URL('../fixtures/authoring/diagram-source-c4.map.json', import.meta.url), 'utf8'));
  const retiredJson = { ...jsonFixture, profile: 'compact-b-structure-v1' };
  assert.throws(
    () => validateDiagramSource(retiredJson),
    error => error.diagnostics?.some(d => d.code === 'PROFILE_RETIRED'),
  );
  assert.throws(
    () => parseDiagramSourceText(JSON.stringify(retiredJson)),
    error => error.diagnostics?.some(d => d.code === 'PROFILE_RETIRED'),
  );

  const pumlFixture = await readFile(new URL('../fixtures/authoring/plantuml/c4.puml', import.meta.url), 'utf8');
  const retiredPuml = pumlFixture.replace('LM_Profile("c4-reference-v1")', 'LM_Profile("compact-b-structure-v1")');
  assert.throws(
    () => parsePlantumlSource(retiredPuml),
    error => error.diagnostics?.some(d => d.code === 'PROFILE_RETIRED'),
  );

  const c4Model = {
    schemaVersion: 2,
    id: 'retired-child-chain',
    title: 'Retired child',
    presentationProfile: 'c4-2b',
    nodes: [
      {
        id: 'a', label: 'A', kind: 'component', status: 'current', body: 'A', evidence: [],
        technical: { presentation: 'explained-v4', type: 'Component', responsibility: 'Does A', language: 'en' },
      },
      {
        id: 'b', label: 'B', kind: 'component', status: 'current', body: 'B', evidence: [],
        technical: { presentation: 'explained-v4', type: 'Component', responsibility: 'Does B', language: 'en' },
      },
    ],
    edges: [{ id: 'e1', from: 'a', to: 'b', kind: 'call', label: 'calls', status: 'current', evidence: [] }],
    layout: { family: 'decision' },
    assets: {},
    evidence: {},
  };
  assert.throws(
    () => composeDslChain(c4Model, {
      question: 'Chain?',
      root: {
        id: 'root', title: 'Root', question: 'Root?', nodeIds: ['a', 'b'],
        arrange: ({ nodes, layout }) => layout.row([nodes.a, nodes.b], { gap: 120 }),
        children: [{
          trigger: 'a',
          view: {
            id: 'child', title: 'Child', question: 'Child?', presentationProfile: 'compact-b-structure-v1',
            nodeIds: ['a', 'b'],
            arrange: ({ nodes, layout }) => layout.row([nodes.a, nodes.b], { gap: 120 }),
          },
        }],
      },
    }),
    error => error.diagnostics?.some(d => d.code === 'PROFILE_RETIRED'),
  );

  for (const family of ['semantic', 'decision', 'component']) {
    const retiredModel = { ...c4Model, presentationProfile: 'compact-b-structure-v1', layout: { family } };
    assert.throws(
      () => composeDslModel(
        retiredModel,
        family === 'component' ? undefined : ({ nodes, layout }) => layout.row([nodes.a, nodes.b], { gap: 120 }),
      ),
      error => error.diagnostics?.some(d => d.code === 'PROFILE_RETIRED'),
      `composeDslModel must reject retired profile for ${family}`,
    );
  }
});

test('c4Arrow avoids crossing either endpoint card on offset and touching rectangles and clears captions', () => {
  const scene = new Scene({ now: 0 });
  const onBoundary = ([x, y], box) => (
    ((x === box.x || x === box.x + box.width) && y >= box.y && y <= box.y + box.height)
    || ((y === box.y || y === box.y + box.height) && x >= box.x && x <= box.x + box.width)
  );
  const segEntersInterior = ([x1, y1], [x2, y2], box) => {
    const samples = 20;
    for (let i = 1; i < samples; i++) {
      const t = i / samples;
      const x = x1 + (x2 - x1) * t;
      const y = y1 + (y2 - y1) * t;
      if (x > box.x && x < box.x + box.width && y > box.y && y < box.y + box.height) return true;
    }
    return false;
  };
  const boxesOverlap = (a, b) => (
    a.x < b.x + b.width && a.x + a.width > b.x
    && a.y < b.y + b.height && a.y + a.height > b.y
  );
  for (const [label, from, to] of [
    ['offset', { x: 0, y: 0, width: 264, height: 112 }, { x: 128, y: 120, width: 264, height: 112 }],
    ['touching-offset', { x: 0, y: 0, width: 264, height: 112 }, { x: 264, y: 40, width: 264, height: 112 }],
    ['touching-aligned', { x: 0, y: 0, width: 264, height: 112 }, { x: 264, y: 0, width: 264, height: 112 }],
    ['overlapping', { x: 0, y: 0, width: 264, height: 112 }, { x: 80, y: 40, width: 264, height: 112 }],
  ]) {
    const block = c4Arrow(scene, { from, to, label: 'Calls' });
    const arrow = block.bindingTarget;
    const abs = arrow.points.map(([px, py]) => [arrow.x + px, arrow.y + py]);
    const totalLength = abs.slice(1).reduce((sum, pt, idx) => sum + Math.hypot(pt[0] - abs[idx][0], pt[1] - abs[idx][1]), 0);
    assert.ok(totalLength > 0, `${label}: arrow must have positive length`);
    assert.ok(onBoundary(abs[0], from), `${label}: start ${JSON.stringify(abs[0])} must lie on source boundary`);
    assert.ok(onBoundary(abs.at(-1), to), `${label}: end ${JSON.stringify(abs.at(-1))} must lie on target boundary`);
    for (let i = 0; i < abs.length - 1; i++) {
      assert.equal(segEntersInterior(abs[i], abs[i + 1], from), false, `${label}: segment ${i} enters source card`);
      assert.equal(segEntersInterior(abs[i], abs[i + 1], to), false, `${label}: segment ${i} enters target card`);
    }
    const caption = block.elements.find(el => el.type === 'text');
    assert.ok(caption, `${label}: caption element expected`);
    assert.equal(boxesOverlap(caption, from), false, `${label}: caption overlaps source card`);
    assert.equal(boxesOverlap(caption, to), false, `${label}: caption overlaps target card`);
    for (let i = 0; i < abs.length - 1; i++) {
      assert.equal(segEntersInterior(abs[i], abs[i + 1], caption), false, `${label}: segment ${i} intersects caption`);
    }
  }
});

test('hasTechnologyPathLeak covers valid JS frameworks and rejects leaked file paths', () => {
  for (const ok of ['Ember.js', 'Backbone.js', 'Node.js 24', 'React 18 / Excalidraw', 'Express.js / PostgreSQL 16', 'CI/CD', 'HTTP/2', 'HTTP/2/TLS', 'http/2/tls', 'Node.js/HTTP/2', 'Node.js/HTTP/2/TLS', 'API/gRPC', 'gRPC/Protobuf', 'React/Node.js', 'TCP/IP/HTTP']) {
    assert.equal(hasTechnologyPathLeak(ok), false, `expected accept for "${ok}"`);
  }
  for (const bad of ['backend/worker.ts', 'foo/bar.py', '`foo/bar.py`', 'foo/bar.py:12:8', 'Python foo/bar.py:12:8.', '[src/main.go]', 'src/main.go#L10', 'src/main.go:10:3', 'Go (src/main.go:10:3: error)', 'Go src/main.go:10:3-11:8', 'src/http:10:3', 'src/http#L10', 'src/grpc', 'internal/grpc', 'lib/tls', 'Node.js,runner.js', 'src/authoring/mapAuthoring.js', './lib/store.js', 'packages/core/auth', 'src/http/client']) {
    assert.equal(hasTechnologyPathLeak(bad), true, `expected reject for "${bad}"`);
  }
  for (const badTech of ['src/http:10:3', 'src/http#L10', 'src/grpc', 'internal/grpc', 'lib/tls']) {
    const payloads = buildC4ReferencePayloads({ technology: badTech });
    const before = admitPayloads(payloads, 'R5');
    const res = admitResearchStage(contract, before, {
      schemaVersion: 2, contractVersion: 2, stageId: 'R6', attempt: 1,
      inputs: researchStageInputs(before, 'R6'),
      status: 'accepted', payload: payloads.R6, gaps: [],
    });
    assert.equal(res.accepted, false, `expected R6 rejection for "${badTech}"`);
    assert.ok(res.diagnostics.some(d => d.code === 'C4_TECHNOLOGY_PATH_LEAK'), `${badTech} -> ${JSON.stringify(res.diagnostics)}`);
  }
  for (const okTech of ['Node.js/HTTP/2/TLS', 'http/2/tls']) {
    const payloads = buildC4ReferencePayloads({ technology: okTech });
    const before = admitPayloads(payloads, 'R5');
    const res = admitResearchStage(contract, before, {
      schemaVersion: 2, contractVersion: 2, stageId: 'R6', attempt: 1,
      inputs: researchStageInputs(before, 'R6'),
      status: 'accepted', payload: payloads.R6, gaps: [],
    });
    assert.equal(res.accepted, true, `expected R6 acceptance for "${okTech}": ${JSON.stringify(res.diagnostics)}`);
  }
});

test('nested component child-to-parent edges round-trip and reject interior containment arrows', async () => {
  const basePayloads = (routing) => {
    const payloads = buildC4ReferencePayloads({ family: 'component', routing });
    payloads.R2.components = payloads.R2.components.filter(node => node.id !== 'store');
    payloads.R3.depth = payloads.R3.depth.filter(row => row.componentId !== 'store');
    payloads.R3.questions[0].componentIds = ['sys', 'api'];
    payloads.R4.facts = payloads.R4.facts.filter(fact => fact.componentIds[0] !== 'store');
    const rels = [
      { id: 'sys-api', from: 'sys', to: 'api', action: 'Contains API', kind: 'contains', status: 'current', sourceIds: ['src-c4'] },
      { id: 'api-sys', from: 'api', to: 'sys', action: 'Reports health', kind: 'data', status: 'current', sourceIds: ['src-c4'] },
    ];
    payloads.R5.relations = rels;
    payloads.R5.answerKey[0].factIds = payloads.R4.facts.map(fact => fact.id);
    payloads.R5.answerKey[0].relationIds = ['sys-api', 'api-sys'];
    const p = payloads.R6.projection;
    p.components = p.components.filter(node => node.id !== 'store');
    p.relations = rels;
    p.views[0].nodeIds = ['sys', 'api'];
    p.views[0].edgeIds = ['sys-api', 'api-sys'];
    p.views[0].maxNodes = 2;
    p.readerTasks[0].edges = ['sys-api', 'api-sys'];
    p.answerKey = payloads.R5.answerKey;
    p.coverage[0].factIds = payloads.R4.facts.map(fact => fact.id);
    p.coverage[0].relationIds = ['sys-api', 'api-sys'];
    p.coverage[0].surfaces = ['sys', 'api'].map(id => ({ viewId: 'overview', kind: 'node', id, access: 'canvas' }))
      .concat(['sys-api', 'api-sys'].map(id => ({ viewId: 'overview', kind: 'edge', id, access: 'canvas' })));
    p.dispositions = p.components.map(node => ({ kind: 'component', id: node.id }))
      .concat(payloads.R4.facts.map(fact => ({ kind: 'fact', id: fact.id })), rels.map(rel => ({ kind: 'relation', id: rel.id })))
      .map(item => ({ ...item, decision: 'include', reason: 'Shown on overview.' }));
    return payloads;
  };
  const evidence = await materializeSourceEvidence(admitPayloads(buildC4ReferencePayloads({ family: 'component' })).sources, {
    repositories: { 'https://github.com/locus-forge/locus-map': { root: repoRoot } },
  });
  for (const routing of ['orthogonal', 'rounded']) {
    const packet = admitPayloads(basePayloads(routing));
    const definition = collectMapAuthoring(map => {
      map.fromPacket({ diagram: { id: `c4-nested-${routing}`, title: 'Nested child-to-parent' } });
    }, { packet, contract });
    const { model, chain } = compileMapSemantics(definition, packet, contract, evidence);
    const vm = projectedModel(model, chain.views[0]);
    const scene = sceneFor(vm);
    const insp = inspectSavedSemanticScene(vm, scene);
    assert.equal(insp.valid, true, `${routing}: ${JSON.stringify(insp.diagnostics)}`);
    const arrow = scene.elements.find(el => el.customData?.locusMap?.semanticId === 'api-sys' && el.customData.locusMap.role === 'arrow');
    if (routing === 'rounded') assert.ok(arrow.points.length > 4, 'rounded nested edge expands corners');
    const saved = await saveChainBundle({ model, chain, scenes: { overview: scene } });
    const loaded = await loadChainBundle(saved);
    assert.equal(loaded.model.layout.presentation.routing, routing);

    const insideChild = structuredClone(scene);
    const child = insideChild.elements.find(el => el.customData?.locusMap?.semanticId === 'api' && el.customData.locusMap.role === 'shape');
    const contains = insideChild.elements.find(el => el.customData?.locusMap?.semanticId === 'sys-api' && el.customData.locusMap.role === 'arrow');
    contains.x = child.x + 10;
    contains.y = child.y + child.height - 8;
    contains.points = [[0, 0], [0, -(child.height - 8)]];
    const badInsp = inspectSavedSemanticScene(vm, insideChild);
    assert.equal(badInsp.valid, false, `${routing}: inside-child containment arrow must fail`);
    assert.ok(badInsp.diagnostics.some(d => d.code === 'ENDPOINT_CARD_CROSSING'), JSON.stringify(badInsp.diagnostics));
    assert.ok(badInsp.diagnostics.some(d => d.code === 'EDGE_DIRECTION_CHANGED'), JSON.stringify(badInsp.diagnostics));
  }
});

test('R0 and R6 enforce closed visualContract compatibility, mode null refusal, getter safety, PlantUML whitespace, Pi schema, and Draw tag parity', async () => {
  // Early R0 acceptance & failures.
  const scenarioOk = buildC4ReferencePayloads({ requestVisualContract: { notation: 'scenario', referenceProfile: 'compact-b-scenario-candidate-v1' } });
  const scenarioRes = admitResearchStage(contract, createResearchPacket(contract), {
    schemaVersion: 2, contractVersion: 2, stageId: 'R0', attempt: 1,
    inputs: researchStageInputs(createResearchPacket(contract), 'R0'),
    status: 'accepted', payload: scenarioOk.R0, gaps: [],
  });
  assert.equal(scenarioRes.accepted, true, JSON.stringify(scenarioRes.diagnostics));

  for (const [vc, expectedCode] of [
    [{ referenceProfile: 'draw-scene-v1' }, 'ROUTE_PROFILE_CONFLICT'],
    [{ referenceProfile: 'compact-b-scenario-candidate-v1', roleShapes: ['anything'] }, 'VISUAL_CONTRACT_MISMATCH'],
    [{ notation: 'c4-modern-v1' }, 'VISUAL_CONTRACT_MISMATCH'],
    [{ notation: 'C4 arbitrary string' }, 'VISUAL_CONTRACT_MISMATCH'],
    [{ cardFieldOrder: ['responsibility', 'technology', 'name', 'type'] }, 'VISUAL_CONTRACT_MISMATCH'],
    [{ notation: 'ArchiMate', roleShapes: ['diamond'] }, 'VISUAL_CONTRACT_MISMATCH'],
  ]) {
    const payloads = buildC4ReferencePayloads({ requestVisualContract: vc });
    const res = admitResearchStage(contract, createResearchPacket(contract), {
      schemaVersion: 2, contractVersion: 2, stageId: 'R0', attempt: 1,
      inputs: researchStageInputs(createResearchPacket(contract), 'R0'),
      status: 'accepted', payload: payloads.R0, gaps: [],
    });
    assert.equal(res.accepted, false, `expected R0 rejection for ${JSON.stringify(vc)}`);
    assert.ok(res.diagnostics.some(d => d.code === expectedCode), `${JSON.stringify(vc)} -> ${JSON.stringify(res.diagnostics)}`);
  }

  // Omitting presentationProfile on R6 when R0 declared a visualContract fails with VISUAL_CONTRACT_MISMATCH.
  const omittedPayloads = buildC4ReferencePayloads({
    marker: 'explained-v4',
    requestVisualContract: { referenceProfile: 'c4-reference-v1', roleShapes: ['person', 'cylinder'], connectorRouting: 'rounded' },
  });
  delete omittedPayloads.R6.projection.views[0].presentationProfile;
  const omittedBefore = admitPayloads(omittedPayloads, 'R5');
  const omittedRes = admitResearchStage(contract, omittedBefore, {
    schemaVersion: 2, contractVersion: 2, stageId: 'R6', attempt: 1,
    inputs: researchStageInputs(omittedBefore, 'R6'),
    status: 'accepted', payload: omittedPayloads.R6, gaps: [],
  });
  assert.equal(omittedRes.accepted, false, 'omitted presentationProfile must fail when R0 declares visualContract');
  assert.ok(omittedRes.diagnostics.some(d => d.code === 'VISUAL_CONTRACT_MISMATCH'), JSON.stringify(omittedRes.diagnostics));

  // Per-edge relation shape override contradicting accepted R0 connectorRouting fails compilation.
  const roundedPacket = admitPayloads(buildC4ReferencePayloads({ requestVisualContract: { connectorRouting: 'rounded' } }));
  const overrideEvidence = await materializeSourceEvidence(roundedPacket.sources, {
    repositories: { 'https://github.com/locus-forge/locus-map': { root: repoRoot } },
  });
  for (const overrideShape of ['straight', 'orthogonal']) {
    const overrideDef = collectMapAuthoring(map => {
      map.fromPacket({
        diagram: { id: 'c4-edge-override', title: 'Edge override' },
        arrange: ({ nodes, layout }) => layout.row([nodes.user, nodes.api, nodes.store], { gap: 120 }),
      });
    }, { packet: roundedPacket, contract });
    overrideDef.views[0].layout = {
      presentation: {
        relations: {
          'user-api': { display: true, line: 'solid', colour: 'default', shape: overrideShape },
        },
      },
    };
    assert.throws(
      () => compileMapSemantics(overrideDef, roundedPacket, contract, overrideEvidence),
      error => error.diagnostics?.some(d => d.code === 'VISUAL_CONTRACT_MISMATCH'),
      `expected per-edge shape "${overrideShape}" to be rejected`,
    );
  }

  // R6 silent-substitution cases.
  for (const overrides of [
    { presentationProfile: 'c4-2b', marker: 'explained-v4', visualContract: { notation: 'C4 Component Diagram' } },
    { presentationProfile: 'c4-2b', marker: 'explained-v4', visualContract: { connectorRouting: 'curved' } },
    { visualContract: { cardFieldOrder: ['responsibility', 'technology', 'name', 'type'] } },
    { visualContract: { notation: 'ArchiMate', roleShapes: ['diamond'] } },
  ]) {
    const payloads = buildC4ReferencePayloads(overrides);
    const before = admitPayloads(payloads, 'R5');
    const res = admitResearchStage(contract, before, {
      schemaVersion: 2, contractVersion: 2, stageId: 'R6', attempt: 1,
      inputs: researchStageInputs(before, 'R6'),
      status: 'accepted', payload: payloads.R6, gaps: [],
    });
    assert.equal(res.accepted, false, `expected R6 rejection for ${JSON.stringify(overrides)}`);
    assert.ok(res.diagnostics.some(d => d.code === 'VISUAL_CONTRACT_MISMATCH'), JSON.stringify(res.diagnostics));
  }

  // Explicit layout.mode: null must not silently become 'auto'.
  const packet = admitPayloads(buildC4ReferencePayloads());
  const evidence = await materializeSourceEvidence(packet.sources, {
    repositories: { 'https://github.com/locus-forge/locus-map': { root: repoRoot } },
  });
  const nullModeDef = collectMapAuthoring(map => {
    map.fromPacket({
      diagram: { id: 'c4-null-mode', title: 'Null mode' },
      arrange: ({ nodes, layout }) => layout.row([nodes.user, nodes.api, nodes.store], { gap: 120 }),
    });
  }, { packet, contract });
  nullModeDef.views[0].layout = { mode: null };
  assert.throws(
    () => compileMapSemantics(nullModeDef, packet, contract, evidence),
    error => error.diagnostics?.length > 0,
  );

  // Getter on input.profile must never execute in validateDiagramSource.
  let getterCalls = 0;
  const getterInput = {};
  Object.defineProperty(getterInput, 'profile', {
    enumerable: true,
    get() { getterCalls += 1; throw new Error('getter must not run'); },
  });
  assert.throws(() => validateDiagramSource(getterInput), error => error.name === 'MapAuthoringError');
  assert.equal(getterCalls, 0, 'profile getter must never execute');

  // PlantUML whitespace before parenthesis still reports PROFILE_RETIRED.
  const pumlFixture = await readFile(new URL('../fixtures/authoring/plantuml/c4.puml', import.meta.url), 'utf8');
  const spacedRetiredPuml = pumlFixture.replace('LM_Profile("c4-reference-v1")', 'LM_Profile ("compact-b-structure-v1")');
  assert.throws(
    () => parsePlantumlSource(spacedRetiredPuml),
    error => error.diagnostics?.some(d => d.code === 'PROFILE_RETIRED'),
  );

  // Pi R0 compatibility probe schemas include optional visualContract.
  const probeSource = await renderPiAdmissionWorkflow();
  const inputSchema = JSON.parse(probeSource.match(/export const meta = (\{[\s\S]*?\n\});/)[1]).inputSchema;
  const resultSchema = JSON.parse(probeSource.match(/const R0_RESULT_SCHEMA = (\{[\s\S]*?\n\});/)[1]);
  assert.ok(inputSchema.properties.visualContract, 'meta.inputSchema includes optional visualContract');
  assert.equal(inputSchema.required.includes('visualContract'), false);
  assert.ok(resultSchema.properties.payload.properties.request.properties.visualContract, 'R0_RESULT_SCHEMA includes optional visualContract');
  assert.equal(resultSchema.properties.payload.properties.request.required.includes('visualContract'), false);

  // Russian tag localization delegates directly to Draw's toDrawing without local Cyrillic tables.
  const ruPayloads = buildC4ReferencePayloads();
  for (const node of ruPayloads.R6.projection.components) node.technical.language = 'ru';
  const ruPacket = admitPayloads(ruPayloads);
  const ruDef = collectMapAuthoring(map => {
    map.fromPacket({
      diagram: { id: 'c4-ru-tags', title: 'RU tags' },
      arrange: ({ nodes, layout }) => layout.row([nodes.user, nodes.api, nodes.store], { gap: 120 }),
    });
  }, { packet: ruPacket, contract });
  const ruCompiled = compileMapSemantics(ruDef, ruPacket, contract, evidence);
  const expectedRuPersonTag = toDrawing({
    schemaVersion: 1, profile: 'c4-reference-v1', id: 'ref', title: 'Ref', language: 'ru',
    layout: { mode: 'auto' }, nodes: [{ id: 'p', label: 'P', kind: 'person' }], relations: [],
  }).nodes[0].technical.tag;
  assert.equal(ruCompiled.model.nodes.find(node => node.id === 'user').technical.tag, expectedRuPersonTag);
});

test('rounded C4 boundaries reject zero/negative radius and createAreaSkeleton emits rounded area-shape', async () => {
  const packet = admitPayloads(buildC4ReferencePayloads({ boundaryCorners: 'rounded' }));
  const evidence = await materializeSourceEvidence(packet.sources, {
    repositories: { 'https://github.com/locus-forge/locus-map': { root: repoRoot } },
  });
  const definition = collectMapAuthoring(map => {
    map.fromPacket({
      diagram: { id: 'c4-radius', title: 'Rounded radius' },
      arrange: ({ nodes, layout }) => layout.row([
        nodes.user,
        layout.area({ id: 'core', title: 'System Boundary' }, layout.row([nodes.api, nodes.store], { gap: 120 })),
      ], { gap: 120 }),
    });
  }, { packet, contract });
  const { model, chain } = compileMapSemantics(definition, packet, contract, evidence);
  const laidOut = applyMapLayouts(definition, model, chain);
  const viewModel = projectedModel(model, laidOut.views[0]);
  const areaRes = createAreaSkeleton(viewModel, new Map(viewModel.nodes.map(node => [node.id, { x: 0, y: 0, width: 264, height: 120 }])));
  const skeletonArea = areaRes.elements.find(el => el.customData?.locusMap?.role === 'area-shape');
  assert.equal(skeletonArea.roundness?.type, 3);
  assert.equal(skeletonArea.roundness?.value, 8);

  const scene = sceneFor(viewModel);
  for (const badValue of [0, -4]) {
    const badScene = structuredClone(scene);
    badScene.elements.find(el => el.customData?.locusMap?.role === 'area-shape').roundness = { type: 3, value: badValue };
    assert.equal(
      inspectSavedSemanticScene(viewModel, badScene).diagnostics.some(d => d.code === 'AREA_STYLE_CHANGED'),
      true,
      `expected AREA_STYLE_CHANGED for radius ${badValue}`,
    );
  }
});
