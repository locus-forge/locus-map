import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { buildDiagramSpec } from '@locus-forge/locus-draw';
import {
  createSceneSkeleton,
  inspectSavedSemanticScene,
  projectView,
  resolveSavedSemanticSelection,
  semanticElementId,
} from '../../src/adapter/index.js';
import {
  ACTIVITY_SPAN_WIDTH,
  CONTACT_DOT_SIZE,
  isActivitySpanRole,
  isContactDotRole,
  sequenceArrowLastSegmentLength,
} from '../../src/adapter/sequenceNotation.js';
import { runBrowserRestore } from '../../src/authoring/browserBuild.mjs';
import { buildMap } from '../../src/authoring/buildMap.mjs';
import { collectMapAuthoring, compileMapSemantics } from '../../src/authoring/mapAuthoring.js';
import { materializeSourceEvidence } from '../../src/authoring/sourceEvidence.mjs';
import { loadBundle, loadChainBundle, saveChainBundle } from '../../src/bundle/index.js';
import { parseAndValidate, validateModel } from '../../src/contract/index.js';
import { C4_REFERENCE_PROFILE, SCENARIO_PROFILE } from '../../src/contract/presentationProfile.js';
import { admitResearchStage, createResearchPacket, researchStageInputs, validateAcceptedResearchPacket } from '../../src/research/contract.js';
import { resolveHit } from '../../src/viewer/interaction.js';
import { sceneFor } from './helpers.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const contract = JSON.parse(await readFile(new URL('../../skills/locus-map-research/references/stages.json', import.meta.url), 'utf8'));
const git = (...args) => promisify(execFile)('git', args, { cwd: root }).then(res => res.stdout.trim());

function sequenceMetrics(elements) {
  const active = elements.filter(el => el && !el.isDeleted);
  const arrows = active.filter(el => el.type === 'arrow' && el.customData?.locusMap?.kind === 'edge' && el.customData.locusMap.role === 'arrow');
  const dots = active.filter(el => el.type === 'ellipse' && isContactDotRole(el.customData?.locusMap?.role));
  const spans = active.filter(el => el.type === 'rectangle' && isActivitySpanRole(el.customData?.locusMap?.role));
  const dashed = arrows.filter(el => el.strokeStyle === 'dashed');
  const compactOpen = arrows.filter(el => el.endArrowhead === 'arrow' && sequenceArrowLastSegmentLength(el.points) <= 32);
  return {
    arrows: arrows.length,
    dots: dots.length,
    spans: spans.length,
    dashed: dashed.length,
    compactOpen: compactOpen.length,
  };
}

function drawSequenceMetrics(elements) {
  const active = elements.filter(el => el && !el.isDeleted);
  const arrows = active.filter(el => el.type === 'arrow');
  const dots = active.filter(el => el.type === 'ellipse' && Math.abs(el.width - CONTACT_DOT_SIZE) <= 1 && Math.abs(el.height - CONTACT_DOT_SIZE) <= 1);
  const spans = active.filter(el => (el.type === 'line' && el.strokeWidth === ACTIVITY_SPAN_WIDTH) || (el.type === 'rectangle' && el.width === ACTIVITY_SPAN_WIDTH));
  const dashed = arrows.filter(el => el.strokeStyle === 'dashed');
  const compactOpen = arrows.filter(el => el.endArrowhead === 'arrow' && sequenceArrowLastSegmentLength(el.points) <= 32);
  return {
    arrows: arrows.length,
    dots: dots.length,
    spans: spans.length,
    dashed: dashed.length,
    compactOpen: compactOpen.length,
  };
}

function threeMessageSequenceModel(presentationProfile) {
  const scenario = presentationProfile === SCENARIO_PROFILE;
  const diagramCard = presentationProfile === C4_REFERENCE_PROFILE;
  const makeNode = (id, label, lane, kind, type) => ({
    id,
    label,
    body: `${label} participates in the order sequence.`,
    kind: scenario ? 'service' : kind,
    status: 'current',
    evidence: [],
    technical: scenario
      ? { presentation: 'scenario-candidate-v1', language: 'en', responsibility: `${label} step.` }
      : diagramCard
        ? { presentation: 'diagram-card-v1', type, language: 'en', responsibility: `${label} component.`, tag: `«${type.toLowerCase()}»` }
        : { presentation: 'explained-v4', type, language: 'en', responsibility: `${label} component.` },
  });
  const nodes = [
    makeNode('client', 'Client', 0, 'actor', 'Person'),
    makeNode('api', 'Order API', 1, 'service', 'Component'),
    makeNode('store', 'Order Store', 2, 'database', 'Data Store'),
  ];
  const edges = [
    { id: 'submit', from: 'client', to: 'api', label: 'Submit order', kind: 'sequence', order: 1, messageKind: 'call', status: 'current', evidence: [] },
    { id: 'persist', from: 'api', to: 'store', label: 'Write order row', kind: 'sequence', order: 2, messageKind: 'call', status: 'current', evidence: [] },
    { id: 'ack', from: 'store', to: 'api', label: 'Row committed', kind: 'sequence', order: 3, messageKind: 'return', status: 'current', evidence: [] },
  ];
  const layout = diagramCard
    ? {
      family: 'sequence',
      mode: 'auto',
      nodeHints: { client: { lane: 0 }, api: { lane: 1 }, store: { lane: 2 } },
      presentation: {
        version: 1,
        routing: 'orthogonal',
        nodeSizes: { client: 'normal', api: 'normal', store: 'normal' },
        relations: {
          submit: { display: true, line: 'solid', colour: 'default' },
          persist: { display: true, line: 'solid', colour: 'default' },
          ack: { display: true, line: 'dashed', colour: 'default' },
        },
      },
    }
    : { family: 'sequence', nodeHints: { client: { lane: 0 }, api: { lane: 1 }, store: { lane: 2 } } };
  return parseAndValidate({
    schemaVersion: 2,
    presentationProfile,
    id: `seq-${presentationProfile}`,
    title: 'Order submission sequence',
    nodes,
    edges,
    layout,
    assets: {},
    evidence: {},
  });
}

function buildSequenceResearchPacket(revision, presentationProfile) {
  const scenario = presentationProfile === SCENARIO_PROFILE;
  const diagramCard = presentationProfile === C4_REFERENCE_PROFILE;
  const source = {
    id: 'src-pkg',
    type: 'repository',
    repository: 'https://github.com/locus-forge/locus-map',
    revision,
    path: 'package.json',
    lines: { start: 1, end: 5 },
  };
  const nodeMeta = (id, label, kind, type) => ({
    id,
    kind: scenario ? 'service' : kind,
    label,
    body: `${label} participates in the request sequence.`,
    status: 'current',
    sourceIds: ['src-pkg'],
    technical: scenario
      ? { presentation: 'scenario-candidate-v1', language: 'en', responsibility: `${label} handles its step.` }
      : diagramCard
        ? { presentation: 'diagram-card-v1', type, language: 'en', responsibility: `${label} handles its step.` }
        : { presentation: 'explained-v4', type, language: 'en', responsibility: `${label} handles its step.` },
  });
  const r2Components = [
    { id: 'client', kind: scenario ? 'service' : 'actor', description: 'Client starts the order submission.', status: 'current', sourceIds: ['src-pkg'] },
    { id: 'api', kind: 'service', description: 'Order API receives and persists orders.', status: 'current', sourceIds: ['src-pkg'] },
    { id: 'store', kind: scenario ? 'store' : 'database', description: 'Order Store commits the order row.', status: 'current', sourceIds: ['src-pkg'] },
  ];
  const r6Components = [
    nodeMeta('client', 'Client', 'actor', 'Person'),
    nodeMeta('api', 'Order API', 'service', 'Component'),
    {
      ...nodeMeta('store', 'Order Store', 'database', 'Data Store'),
      kind: scenario ? 'store' : 'database',
    },
  ];
  const relations = [
    { id: 'submit', from: 'client', to: 'api', action: 'Submit order', kind: 'sequence', order: 1, messageKind: 'call', status: 'current', sourceIds: ['src-pkg'] },
    { id: 'persist', from: 'api', to: 'store', action: 'Write order row', kind: 'sequence', order: 2, messageKind: 'call', status: 'current', sourceIds: ['src-pkg'] },
    { id: 'ack', from: 'store', to: 'api', action: 'Row committed', kind: 'sequence', order: 3, messageKind: 'return', status: 'current', sourceIds: ['src-pkg'] },
  ];
  const facts = [
    { id: 'f1', claim: 'Client handles its step.', sourceIds: ['src-pkg'], componentIds: ['client'] },
    { id: 'f2', claim: 'Order API handles its step.', sourceIds: ['src-pkg'], componentIds: ['api'] },
    { id: 'f3', claim: 'Order Store handles its step.', sourceIds: ['src-pkg'], componentIds: ['store'] },
  ];
  const claims = [
    { id: 'c1', subjectId: 'api', predicate: 'role', statement: 'Order API handles its step.', status: 'current', sourceIds: ['src-pkg'] },
  ];
  const answerKey = [{
    taskId: 't1',
    answer: 'Client submits to Order API, which writes to Order Store and receives the commit reply.',
    sourceIds: ['src-pkg'],
    factIds: ['f1', 'f2', 'f3'],
    relationIds: ['submit', 'persist', 'ack'],
    dangerousInferences: ['Do not treat the return reply as an independent downstream write.'],
  }];
  const payloads = {
    R0: {
      request: {
        verbatim: 'Show the three-step order submission and commit reply sequence.',
        audience: 'Engineers',
        decision: 'Verify call and return message flow',
        scopeIn: ['Client', 'Order API', 'Order Store'],
        scopeOut: ['Billing'],
        language: 'English',
        sourceAccess: ['Local git checkout'],
        delivery: {
          surfaces: ['interactive-bundle', 'static-images'],
          viewport: { width: 1600, height: 1000 },
          cards: true,
          navigation: false,
          assistance: 'none',
        },
        sourceScope: [{
          type: 'repository',
          identity: 'https://github.com/locus-forge/locus-map',
          revision,
          path: '',
        }],
      },
      readerTasks: [{ id: 't1', kind: 'trace', question: 'How does Client submit an order and receive commit confirmation?' }],
    },
    R1: {
      project: {
        purpose: 'Sequence notation regression fixture.',
        repositoryType: 'node-package',
        entrypoints: ['package.json'],
        tests: ['npm test'],
        configuration: ['package.json'],
        exclusions: ['node_modules'],
      },
      sources: [source],
    },
    R2: { components: r2Components },
    R3: {
      questions: [{ id: 'q1', question: 'What is the message order?', why: 'Shows call and return pairing.', stopWhen: 'All three messages are proven.', componentIds: ['client', 'api', 'store'] }],
      depth: r2Components.map(c => ({ componentId: c.id, decision: 'keep', reason: 'Included directly.', stopWhen: 'Messages captured.' })),
    },
    R4: { sources: [], facts, gaps: [] },
    R5: { relations, claims, answerKey },
    R6: {
      projection: {
        revision: 1,
        components: r6Components,
        relations,
        claims,
        views: [{
          id: 'order-seq',
          title: 'Order submission sequence',
          question: 'In what order do Client, Order API, and Order Store exchange calls and replies?',
          family: 'sequence',
          presentationProfile,
          nodeIds: ['client', 'api', 'store'],
          edgeIds: ['submit', 'persist', 'ack'],
          claimIds: ['c1'],
          readerTaskIds: ['t1'],
          maxNodes: 3,
          level: 'overview',
          readingOrder: 'client -> api -> store -> api',
          placementIntent: 'Ordered sequence lifelines left to right.',
        }],
        links: [],
        readerTasks: [{ id: 't1', kind: 'trace', question: 'How does Client submit an order and receive commit confirmation?', views: ['order-seq'], edges: ['submit', 'persist', 'ack'] }],
        answerKey,
        thresholds: { schemaVersion: 1, views: { 'order-seq': {} }, exceptions: [] },
        coverage: [{
          taskId: 't1',
          factIds: ['f1', 'f2', 'f3'],
          relationIds: ['submit', 'persist', 'ack'],
          surfaces: [
            { viewId: 'order-seq', kind: 'node', id: 'client', access: 'canvas' },
            { viewId: 'order-seq', kind: 'node', id: 'api', access: 'canvas' },
            { viewId: 'order-seq', kind: 'node', id: 'store', access: 'canvas' },
            { viewId: 'order-seq', kind: 'edge', id: 'submit', access: 'canvas' },
            { viewId: 'order-seq', kind: 'edge', id: 'persist', access: 'canvas' },
            { viewId: 'order-seq', kind: 'edge', id: 'ack', access: 'canvas' },
          ],
        }],
        dispositions: [
          ...r2Components.map(c => ({ kind: 'component', id: c.id, decision: 'include', reason: 'Participant in sequence.' })),
          ...facts.map(f => ({ kind: 'fact', id: f.id, decision: 'include', reason: 'Shown on participant card.' })),
          ...relations.map(r => ({ kind: 'relation', id: r.id, decision: 'include', reason: 'Ordered message.' })),
          { kind: 'claim', id: 'c1', decision: 'include', reason: 'Shown on API card.' },
        ],
      },
    },
    R7: {
      review: {
        reviewerId: 'independent-reviewer',
        authorIds: ['author'],
        truthAccepted: true,
        frameAccepted: true,
        sketchAccepted: true,
        status: 'accepted',
        findings: [],
        checkedSourceIds: ['src-pkg'],
      },
    },
  };
  let packet = createResearchPacket(contract);
  for (const stageId of ['R0', 'R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7']) {
    const admitted = admitResearchStage(contract, packet, {
      schemaVersion: 2,
      contractVersion: 2,
      stageId,
      attempt: 1,
      inputs: researchStageInputs(packet, stageId),
      status: 'accepted',
      payload: payloads[stageId],
      gaps: [],
    });
    assert.equal(admitted.accepted, true, `${presentationProfile} ${stageId}: ${JSON.stringify(admitted.diagnostics)}`);
    packet = admitted.packet;
  }
  return packet;
}

test('synthetic 3-message canonical sequence matches Draw T-38 notation parity across scenario, c4-reference-v1, and c4-2b', () => {
  const drawResult = buildDiagramSpec({
    template: 'sequence.interaction',
    title: 'Order submission sequence',
    participants: [
      { id: 'client', name: 'Client' },
      { id: 'api', name: 'Order API' },
      { id: 'store', name: 'Order Store' },
    ],
    messages: [
      { id: 'submit', from: 'client', to: 'api', label: 'Submit order', kind: 'call' },
      { id: 'persist', from: 'api', to: 'store', label: 'Write order row', kind: 'call' },
      { id: 'ack', from: 'store', to: 'api', label: 'Row committed', kind: 'return' },
    ],
  });
  assert.equal(drawResult.ok, true);
  const drawCounts = drawSequenceMetrics(drawResult.scene.elements);
  assert.deepEqual(drawCounts, { arrows: 3, dots: 2, spans: 2, dashed: 1, compactOpen: 3 });

  for (const profile of [SCENARIO_PROFILE, C4_REFERENCE_PROFILE, 'c4-2b']) {
    const model = threeMessageSequenceModel(profile);
    const scene = sceneFor(model);
    assert.deepEqual(inspectSavedSemanticScene(model, scene), { valid: true, diagnostics: [] }, profile);
    const mapCounts = sequenceMetrics(scene.elements);
    assert.deepEqual(mapCounts, drawCounts, `T-38 parity mismatch for ${profile}`);

    // Verify contact dots resolve to their message edge and activity spans resolve to their participant node
    const startDot = scene.elements.find(el => el.customData?.locusMap?.role === 'contact-dot-start');
    const span = scene.elements.find(el => el.customData?.locusMap?.role === 'activity-span-0');
    assert.ok(startDot && span, profile);
    assert.equal(startDot.width, CONTACT_DOT_SIZE);
    assert.equal(startDot.height, CONTACT_DOT_SIZE);
    assert.equal(span.width, ACTIVITY_SPAN_WIDTH);

    const dotHit = resolveHit(
      model,
      scene.elements,
      { x: startDot.x + startDot.width / 2, y: startDot.y + startDot.height / 2 },
      1,
      resolveSavedSemanticSelection,
    );
    assert.deepEqual(dotHit.focus, { kind: 'edge', id: startDot.customData.locusMap.semanticId }, profile);

    const spanHit = resolveHit(
      model,
      scene.elements,
      { x: span.x + span.width / 2, y: span.y + span.height / 2 },
      1,
      resolveSavedSemanticSelection,
    );
    assert.deepEqual(spanHit.focus, { kind: 'node', id: span.customData.locusMap.semanticId }, profile);
  }
});

test('canonical sequence supports self-messages across scenario, c4-reference-v1, and c4-2b and enforces T-38 marker non-deletion and dashed return fidelity', () => {
  for (const [profile, routing] of [
    [SCENARIO_PROFILE, undefined],
    [C4_REFERENCE_PROFILE, 'orthogonal'],
    [C4_REFERENCE_PROFILE, 'rounded'],
    ['c4-2b', undefined],
  ]) {
    const model = threeMessageSequenceModel(profile);
    const nextLayout = profile === C4_REFERENCE_PROFILE
      ? {
        ...model.layout,
        presentation: {
          ...model.layout.presentation,
          routing,
          relations: {
            ...model.layout.presentation.relations,
            audit: { display: true, line: 'solid', colour: 'default' },
          },
        },
      }
      : model.layout;
    const withSelf = parseAndValidate({
      ...model,
      layout: nextLayout,
      edges: [
        ...model.edges,
        { id: 'audit', from: 'api', to: 'api', label: 'Verify checksum', kind: 'sequence', order: 4, messageKind: 'call', status: 'current', evidence: [] },
      ],
    });
    const scene = sceneFor(withSelf);
    const tag = `${profile}:${routing ?? 'default'}`;
    assert.deepEqual(inspectSavedSemanticScene(withSelf, scene), { valid: true, diagnostics: [] }, tag);
    const selfArrow = scene.elements.find(el => el.id === semanticElementId('edge', 'audit', 'arrow'));
    assert.ok(selfArrow && selfArrow.points.length === 5, tag);
    assert.ok(sequenceArrowLastSegmentLength(selfArrow.points) <= 32, tag);

    // Degrading a return message from dashed to solid fails closed
    const solidReturn = structuredClone(scene);
    solidReturn.elements.find(el => el.id === semanticElementId('edge', 'ack', 'arrow')).strokeStyle = 'solid';
    const solidCheck = inspectSavedSemanticScene(withSelf, solidReturn, { baselineScene: scene });
    assert.equal(solidCheck.valid, false, tag);
    assert.ok(solidCheck.diagnostics.some(d => d.code === 'RELATION_SYMBOL_CHANGED'), tag);

    // Deleting an active contact dot against baselineScene fails closed with MISSING_EDGE_PART
    const droppedDot = structuredClone(scene);
    const dotIdx = droppedDot.elements.findIndex(el => el.customData?.locusMap?.role === 'contact-dot-start');
    droppedDot.elements.splice(dotIdx, 1);
    const dotCheck = inspectSavedSemanticScene(withSelf, droppedDot, { baselineScene: scene });
    assert.equal(dotCheck.valid, false, tag);
    assert.ok(dotCheck.diagnostics.some(d => d.code === 'MISSING_EDGE_PART'), tag);

    // Deleting an active activity span against baselineScene fails closed with MISSING_NODE_PART
    const droppedSpan = structuredClone(scene);
    const spanIdx = droppedSpan.elements.findIndex(el => el.customData?.locusMap?.role === 'activity-span-0');
    droppedSpan.elements.splice(spanIdx, 1);
    const spanCheck = inspectSavedSemanticScene(withSelf, droppedSpan, { baselineScene: scene });
    assert.equal(spanCheck.valid, false, tag);
    assert.ok(spanCheck.diagnostics.some(d => d.code === 'MISSING_NODE_PART'), tag);
  }
});

test('R5 and R6 admit sequence messageKind across compact-b-scenario-candidate-v1, c4-reference-v1, and c4-2b', async () => {
  const revision = await git('rev-parse', 'HEAD');
  const bindings = { repositories: { 'https://github.com/locus-forge/locus-map': { root } } };
  for (const profile of [SCENARIO_PROFILE, C4_REFERENCE_PROFILE, 'c4-2b']) {
    const packet = buildSequenceResearchPacket(revision, profile);
    assert.deepEqual(validateAcceptedResearchPacket(contract, packet), { valid: true, diagnostics: [] }, profile);
    const evidence = await materializeSourceEvidence(packet.sources, bindings);
    const definition = collectMapAuthoring(api => {
      api.fromPacket({ diagram: { id: 'order-seq', title: 'Order submission sequence' } });
    }, { packet, contract });
    const compiled = compileMapSemantics(definition, packet, contract, evidence);
    assert.equal(compiled.model.presentationProfile, profile);
    assert.equal(compiled.model.edges.find(e => e.id === 'ack').messageKind, 'return');
    if (profile === C4_REFERENCE_PROFILE) {
      assert.equal(compiled.model.layout.presentation.relations.ack.line, 'dashed');
      assert.equal(compiled.model.layout.presentation.relations.submit.line, 'solid');
    }
    const skeleton = createSceneSkeleton(projectView(compiled.model, compiled.chain, 'order-seq'));
    assert.ok(skeleton.some(el => el.customData?.locusMap?.role === 'activity-span-0'));
    assert.ok(skeleton.some(el => el.customData?.locusMap?.role === 'contact-dot-start'));
  }

  // R5 -> R6 mutation of messageKind is rejected by PROJECTION_RELATION_DRIFT
  const drifted = buildSequenceResearchPacket(revision, SCENARIO_PROFILE);
  const r6Payload = structuredClone({ projection: drifted.projection });
  r6Payload.projection.relations.find(r => r.id === 'ack').messageKind = 'call';
  const beforeR6 = structuredClone(drifted);
  beforeR6.completedStages = beforeR6.completedStages.slice(0, 6);
  beforeR6.attempts = beforeR6.attempts.slice(0, 6);
  beforeR6.projection = null;
  beforeR6.review = null;
  const rejected = admitResearchStage(contract, beforeR6, {
    schemaVersion: 2,
    contractVersion: 2,
    stageId: 'R6',
    attempt: 1,
    inputs: researchStageInputs(beforeR6, 'R6'),
    status: 'accepted',
    payload: r6Payload,
    gaps: [],
  });
  assert.equal(rejected.accepted, false);
  assert.ok(rejected.diagnostics.some(d => d.code === 'PROJECTION_RELATION_DRIFT'));
});

test('legacy v4 saved sequence fixtures and build-and-edit-sequence remain compatible', async () => {
  const legacyBundle = await readFile(new URL('../fixtures/legacy-ce6cada/bundle-v1-sequence-uniform-card-move.json', import.meta.url), 'utf8');
  const loadedLegacy = await loadBundle(legacyBundle);
  assert.equal(validateModel(loadedLegacy.model).valid, true);
  assert.equal(inspectSavedSemanticScene(loadedLegacy.model, loadedLegacy.scene).valid, true);

  const galleryBundle = await readFile(new URL('../../.locus-map/architecture/build-and-edit-sequence/build-and-edit-sequence.locus-map.json', import.meta.url), 'utf8');
  const loadedGallery = await loadChainBundle(galleryBundle);
  const view = projectView(loadedGallery.model, loadedGallery.chain, loadedGallery.chain.rootViewId);
  assert.equal(inspectSavedSemanticScene(view, loadedGallery.scenes[loadedGallery.chain.rootViewId]).valid, true);
});

test('Chromium --single-diagram canonical sequence preserves T-38 markers through restore, Edit/Save/Reopen, and static PNG export', {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' ? 'Set LOCUS_MAP_BROWSER_TESTS=1 in a Chromium-capable environment.' : false,
  timeout: 240_000,
}, async t => {
  const revision = await git('rev-parse', 'HEAD');
  const workDir = await realpath(await mkdtemp(join(tmpdir(), 'locus-map-t55-canonical-seq-')));
  t.after(() => rm(workDir, { recursive: true, force: true }));

  for (const profile of [SCENARIO_PROFILE, C4_REFERENCE_PROFILE]) {
    const caseDir = join(workDir, profile);
    const researchPath = join(caseDir, 'packet.json');
    const bindingsPath = join(caseDir, 'bindings.json');
    const authorPath = join(caseDir, 'author.mjs');
    const outputDir = join(caseDir, 'out');
    await (await import('node:fs/promises')).mkdir(caseDir, { recursive: true });
    const packet = buildSequenceResearchPacket(revision, profile);
    await writeFile(researchPath, JSON.stringify(packet, null, 2));
    await writeFile(bindingsPath, JSON.stringify({
      repositories: { 'https://github.com/locus-forge/locus-map': { root } },
    }, null, 2));
    await writeFile(authorPath, `export default api => {\n  api.fromPacket({ diagram: { id: 'order-seq', title: 'Order submission sequence' } });\n};\n`);

    const built = await buildMap({
      authorPath,
      researchPath,
      bindingsPath,
      outputDir,
      singleDiagram: true,
      timeoutMs: 90_000,
    });
    assert.equal(built.status, 'verified');
    const pngBytes = await readFile(join(outputDir, 'images', 'order-seq.png'));
    assert.ok(pngBytes.byteLength > 1000, `${profile}: expected non-empty static PNG export`);

    const bundleText = await readFile(built.bundlePath, 'utf8');
    const opened = await loadChainBundle(bundleText);
    const viewId = opened.chain.rootViewId;
    const viewModel = projectView(opened.model, opened.chain, viewId);
    const initialMetrics = sequenceMetrics(opened.scenes[viewId].elements);
    assert.deepEqual(initialMetrics, { arrows: 3, dots: 2, spans: 2, dashed: 1, compactOpen: 3 }, profile);

    // Cosmetic Edit move -> Save -> cold loadChainBundle -> official Chromium restore()
    const editedScene = structuredClone(opened.scenes[viewId]);
    for (const el of editedScene.elements) {
      el.x += 24;
      el.y += 18;
    }
    const savedEdited = await saveChainBundle({
      model: opened.model,
      chain: opened.chain,
      scenes: { [viewId]: editedScene },
      baselineScenes: opened.scenes,
      provenance: opened.provenance,
    });
    const reopened = await loadChainBundle(savedEdited);
    assert.deepEqual(sequenceMetrics(reopened.scenes[viewId].elements), { arrows: 3, dots: 2, spans: 2, dashed: 1, compactOpen: 3 }, `${profile} cold reopen`);

    const restored = await runBrowserRestore({
      projectRoot: root,
      bundle: savedEdited,
      viewport: { width: 1600, height: 1000 },
      timeoutMs: 90_000,
    });
    assert.equal(restored.ok, true);
    assert.equal(inspectSavedSemanticScene(viewModel, restored.scenes[viewId], { baselineScene: reopened.scenes[viewId] }).valid, true);
    assert.deepEqual(sequenceMetrics(restored.scenes[viewId].elements), { arrows: 3, dots: 2, spans: 2, dashed: 1, compactOpen: 3 }, `${profile} Chromium restore`);
  }
});
