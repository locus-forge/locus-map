import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { admitResearchStage, createResearchPacket, researchStageInputs } from '../../src/research/contract.js';
import { buildMap } from '../../src/authoring/buildMap.mjs';
import { resolveBrowserExecutable } from '../../src/authoring/browserExecutable.mjs';
import { hashLocalFile, localRoot } from '../../src/freshness/local.js';
import { loadChainBundle } from '../../src/bundle/chain.js';
import { createViewChainState } from '../../src/viewer/viewChainState.js';
import { projectReturnTarget } from '../../src/viewer/projectNavigation.js';
import { prepareMapRun } from '../../scripts/prepare-locus-map-run.mjs';
import { verifyMapOutput } from '../../scripts/verify-locus-map-workflow-run.mjs';
import {
  admitCompactResponse,
  admitCompactUnits,
  startCompactAdmission,
} from '../../scripts/lib/workflow/compact-admission.mjs';
import { buildCompactNativeMap } from '../../scripts/lib/workflow/build-native-map.mjs';
import { prepareCompactCall, publicCompactHandoff } from '../../scripts/lib/workflow/compact-handoff.mjs';
import { currentCompactInstructions } from '../../scripts/lib/workflow/compact-instructions.mjs';
import { captureCompactMethods } from '../../scripts/lib/workflow/compact-methods.mjs';
import { MAP_COMPACT_ROLE_KEYS } from '../../scripts/lib/workflow/route.mjs';
import { assessmentResponse, physical, preparedCompactInput } from './compact-fixtures.mjs';

const productRoot = fileURLToPath(new URL('../../', import.meta.url)).replace(/\/$/u, '');
const contract = JSON.parse(await readFile(resolve(productRoot, 'skills/locus-map-research/references/stages.json'), 'utf8'));
const PNG_MAGIC = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function buildThreeLevelPayloads({
  sourceId = 'gateway-doc',
  sourcePath = 'docs/gateway.md',
  revision,
  delivery = {
    surfaces: ['interactive-bundle', 'static-images'],
    viewport: { width: 1440, height: 900 },
    cards: true,
    navigation: true,
    assistance: 'none',
  },
}) {
  const sourceDefinition = {
    id: sourceId,
    type: 'document',
    path: sourcePath,
    revision,
    lines: { start: 1, end: 4 },
  };
  const components = [
    {
      id: 'client', label: 'Client Caller',
      body: 'Sends external API requests.\n\nExternal callers enter only through API Gateway.',
      kind: 'actor', status: 'current', sourceIds: [sourceId],
      technical: { presentation: 'diagram-card-v1', type: 'Person', responsibility: 'Sends external API requests.' },
    },
    {
      id: 'gateway', label: 'API Gateway',
      body: 'Terminates client requests and coordinates authorization.\n\nAPI Gateway encloses Ingress Router and Auth Worker.',
      kind: 'application', status: 'current', sourceIds: [sourceId],
      technical: { presentation: 'diagram-card-v1', type: 'Container', responsibility: 'Terminates client requests and coordinates authorization.' },
    },
    {
      id: 'ingress', label: 'Ingress Router',
      body: 'Validates headers and forwards token checks.',
      kind: 'component', status: 'current', sourceIds: [sourceId],
      technical: { presentation: 'diagram-card-v1', type: 'Component', responsibility: 'Validates headers and forwards token checks.' },
    },
    {
      id: 'auth-worker', label: 'Auth Worker',
      body: 'Checks bearer tokens against Session Store.',
      kind: 'component', status: 'current', sourceIds: [sourceId],
      technical: { presentation: 'diagram-card-v1', type: 'Component', responsibility: 'Checks bearer tokens against Session Store.' },
    },
    {
      id: 'session-store', label: 'Session Store',
      body: 'Holds active token sessions.',
      kind: 'database', status: 'current', sourceIds: [sourceId],
      technical: { presentation: 'diagram-card-v1', type: 'Data Store', responsibility: 'Holds active token sessions.' },
    },
  ];
  const relations = [
    { id: 'client-to-gateway', from: 'client', to: 'gateway', action: 'sends API request', kind: 'call', status: 'current', sourceIds: [sourceId] },
    { id: 'gateway-to-store', from: 'gateway', to: 'session-store', action: 'queries session state', kind: 'data', status: 'current', sourceIds: [sourceId] },
    { id: 'gateway-owns-ingress', from: 'gateway', to: 'ingress', action: 'contains ingress router', kind: 'contains', status: 'current', sourceIds: [sourceId] },
    { id: 'gateway-owns-auth', from: 'gateway', to: 'auth-worker', action: 'contains auth worker', kind: 'contains', status: 'current', sourceIds: [sourceId] },
    { id: 'ingress-to-auth', from: 'ingress', to: 'auth-worker', action: 'delegates token check', kind: 'call', status: 'current', sourceIds: [sourceId] },
    { id: 'msg-verify', from: 'ingress', to: 'auth-worker', action: 'verifyBearerToken', kind: 'sequence', order: 1, messageKind: 'call', status: 'current', sourceIds: [sourceId] },
    { id: 'msg-lookup', from: 'auth-worker', to: 'session-store', action: 'lookupActiveSession', kind: 'sequence', order: 2, messageKind: 'call', status: 'current', sourceIds: [sourceId] },
    { id: 'msg-verdict', from: 'auth-worker', to: 'ingress', action: 'returnSessionVerdict', kind: 'sequence', order: 3, messageKind: 'return', status: 'current', sourceIds: [sourceId] },
  ];
  const claims = [
    { id: 'claim-entry', subjectId: 'client', predicate: 'boundary', statement: 'External callers enter only through API Gateway.', status: 'current', sourceIds: [sourceId] },
    { id: 'claim-gateway', subjectId: 'gateway', predicate: 'containment', statement: 'API Gateway encloses Ingress Router and Auth Worker.', status: 'current', sourceIds: [sourceId] },
  ];
  const readerTasks = [
    { id: 'task-overview', kind: 'trace', question: 'How does a client request reach session state at the system boundary?' },
    { id: 'task-components', kind: 'distinction', question: 'Which internal components belong inside API Gateway?' },
    { id: 'task-sequence', kind: 'distinction', question: 'In what exact message order is a bearer token verified?' },
  ];
  const facts = components.map((component, index) => ({
    id: `fact-${component.id}`,
    claim: component.technical.responsibility,
    sourceIds: [sourceId],
    componentIds: [component.id],
    order: index + 1,
  }));
  const answerKey = [
    {
      taskId: 'task-overview',
      answer: 'Client Caller sends the request to API Gateway, which queries Session Store.',
      sourceIds: [sourceId],
      factIds: ['fact-client', 'fact-gateway', 'fact-session-store'],
      relationIds: ['client-to-gateway', 'gateway-to-store'],
      dangerousInferences: ['Client Caller reads Session Store directly.'],
    },
    {
      taskId: 'task-components',
      answer: 'API Gateway contains Ingress Router and Auth Worker, and Ingress Router delegates token checks to Auth Worker.',
      sourceIds: [sourceId],
      factIds: ['fact-gateway', 'fact-ingress', 'fact-auth-worker'],
      relationIds: ['gateway-owns-ingress', 'gateway-owns-auth', 'ingress-to-auth'],
      dangerousInferences: ['Session Store is contained inside API Gateway.'],
    },
    {
      taskId: 'task-sequence',
      answer: 'Ingress Router calls verifyBearerToken (1), Auth Worker calls lookupActiveSession (2), and returns returnSessionVerdict (3).',
      sourceIds: [sourceId],
      factIds: ['fact-ingress', 'fact-auth-worker', 'fact-session-store'],
      relationIds: ['msg-verify', 'msg-lookup', 'msg-verdict'],
      dangerousInferences: ['Session Store initiates verification.'],
    },
  ];
  const views = [
    {
      id: 'system-overview', title: 'Gateway system overview',
      question: 'How does a client request reach session state at the system boundary?',
      family: 'semantic', presentationProfile: 'c4-reference-v1',
      nodeIds: ['client', 'gateway', 'session-store'],
      edgeIds: ['client-to-gateway', 'gateway-to-store'],
      claimIds: ['claim-entry', 'claim-gateway'],
      readerTaskIds: ['task-overview'],
      maxNodes: 3, level: 'overview', readingOrder: 'left to right',
      placementIntent: 'Three-card overview row from Client Caller through API Gateway to Session Store.',
    },
    {
      id: 'gateway-components', title: 'API Gateway components',
      question: 'Which internal components belong inside API Gateway?',
      family: 'component', presentationProfile: 'c4-reference-v1',
      nodeIds: ['gateway', 'ingress', 'auth-worker'],
      edgeIds: ['gateway-owns-ingress', 'gateway-owns-auth', 'ingress-to-auth'],
      claimIds: ['claim-gateway'],
      readerTaskIds: ['task-components'],
      maxNodes: 3, level: 'detail', readingOrder: 'top to bottom',
      placementIntent: 'API Gateway container enclosing Ingress Router and Auth Worker.',
    },
    {
      id: 'auth-sequence', title: 'Bearer token verification sequence',
      question: 'In what exact message order is a bearer token verified?',
      family: 'sequence', presentationProfile: 'c4-reference-v1',
      nodeIds: ['ingress', 'auth-worker', 'session-store'],
      edgeIds: ['msg-verify', 'msg-lookup', 'msg-verdict'],
      claimIds: [],
      readerTaskIds: ['task-sequence'],
      maxNodes: 3, level: 'detail', readingOrder: 'left to right',
      placementIntent: 'Ordered lifelines for Ingress Router, Auth Worker, and Session Store.',
    },
  ];
  const links = [
    { fromViewId: 'system-overview', trigger: 'gateway', toViewId: 'gateway-components' },
    { fromViewId: 'gateway-components', trigger: 'auth-worker', toViewId: 'auth-sequence' },
  ];
  const rootNodes = new Set(views[0].nodeIds);
  const rootEdges = new Set(views[0].edgeIds);
  const staticRequired = delivery.surfaces.includes('static-images');

  const r0 = {
    request: {
      verbatim: 'Explain the gateway boundary overview, internal gateway components, and token verification sequence.',
      audience: 'Platform engineers.',
      decision: 'Understand the system overview and drill into gateway components and token verification.',
      scopeIn: ['client boundary', 'gateway components', 'token sequence'],
      scopeOut: ['billing'],
      language: 'English',
      sourceAccess: ['frozen document snapshot'],
      delivery,
      sourceScope: [{ type: 'document', identity: sourcePath, revision, path: '' }],
    },
    readerTasks,
  };
  const r1 = {
    project: {
      purpose: 'Gateway architecture specification.',
      repositoryType: 'service repository',
      entrypoints: [sourcePath],
      tests: ['tests/gateway'],
      configuration: ['package.json'],
      exclusions: ['dist'],
    },
    sources: [sourceDefinition],
  };
  const r2 = {
    components: components.map(c => ({
      id: c.id, kind: c.kind, description: c.body, status: c.status, sourceIds: c.sourceIds,
    })),
  };
  const r3 = {
    questions: [
      {
        id: 'q-gateway-internals',
        question: 'Which components live inside API Gateway?',
        why: 'Decompose internal structure out of the overview.',
        stopWhen: 'Containment and internal delegation are sourced.',
        componentIds: ['gateway'],
      },
      {
        id: 'q-auth-order',
        question: 'How does Auth Worker verify tokens with Session Store?',
        why: 'Establish exact message order.',
        stopWhen: 'All three ordered messages are sourced.',
        componentIds: ['auth-worker'],
      },
    ],
    depth: components.map(c => ({
      componentId: c.id,
      decision: ['gateway', 'auth-worker'].includes(c.id) ? 'expand' : 'keep',
      reason: 'Decompose overview vs drill-down subsystems.',
      stopWhen: 'Component responsibilities and exchanges are source-backed.',
    })),
  };
  const r4 = { sources: [], facts, gaps: [] };
  const buildR5AndR6 = (activeFacts, packetRevision = 1) => {
    const findFactId = componentId => activeFacts.find(f => f.id === `fact-${componentId}` || f.id.endsWith(`:fact-${componentId}`)).id;
    const mappedAnswerKey = [
      {
        ...answerKey[0],
        factIds: ['client', 'gateway', 'session-store'].map(findFactId),
      },
      {
        ...answerKey[1],
        factIds: ['gateway', 'ingress', 'auth-worker'].map(findFactId),
      },
      {
        ...answerKey[2],
        factIds: ['ingress', 'auth-worker', 'session-store'].map(findFactId),
      },
    ];
    const r5 = {
      relations,
      claims: staticRequired ? [] : claims,
      answerKey: mappedAnswerKey,
    };
    const activeViews = views.map(v => ({
      ...v,
      claimIds: staticRequired ? [] : v.claimIds,
    }));
    const r6 = {
      projection: {
        revision: packetRevision,
        components,
        relations,
        claims: staticRequired ? [] : claims,
        answerKey: mappedAnswerKey,
        views: activeViews,
        links,
        readerTasks: [
          { ...readerTasks[0], views: ['system-overview'], edges: ['client-to-gateway', 'gateway-to-store'] },
          readerTasks[1],
          readerTasks[2],
        ],
        thresholds: {
          schemaVersion: 1,
          views: {
            'system-overview': { crossingPairs: 4, forks: 4, 'trace.task-overview.crossings': 4 },
            'gateway-components': { crossingPairs: 4 },
            'auth-sequence': {},
          },
          exceptions: [],
        },
        coverage: [
          {
            taskId: 'task-overview',
            factIds: mappedAnswerKey[0].factIds,
            relationIds: ['client-to-gateway', 'gateway-to-store'],
            surfaces: ['client', 'gateway', 'session-store'].map(id => ({ viewId: 'system-overview', kind: 'node', id, access: 'canvas' }))
              .concat(['client-to-gateway', 'gateway-to-store'].map(id => ({ viewId: 'system-overview', kind: 'edge', id, access: 'canvas' }))),
          },
          {
            taskId: 'task-components',
            factIds: mappedAnswerKey[1].factIds,
            relationIds: ['gateway-owns-ingress', 'gateway-owns-auth', 'ingress-to-auth'],
            surfaces: ['gateway', 'ingress', 'auth-worker'].map(id => ({ viewId: 'gateway-components', kind: 'node', id, access: 'canvas' }))
              .concat(['gateway-owns-ingress', 'gateway-owns-auth', 'ingress-to-auth'].map(id => ({ viewId: 'gateway-components', kind: 'edge', id, access: 'canvas' }))),
          },
          {
            taskId: 'task-sequence',
            factIds: mappedAnswerKey[2].factIds,
            relationIds: ['msg-verify', 'msg-lookup', 'msg-verdict'],
            surfaces: ['ingress', 'auth-worker', 'session-store'].map(id => ({ viewId: 'auth-sequence', kind: 'node', id, access: 'canvas' }))
              .concat(['msg-verify', 'msg-lookup', 'msg-verdict'].map(id => ({ viewId: 'auth-sequence', kind: 'edge', id, access: 'canvas' }))),
          },
        ],
        dispositions: [
          ...components.map(c => ({
            kind: 'component',
            id: c.id,
            decision: rootNodes.has(c.id) ? 'include' : 'disclose',
            reason: 'Overview canvas vs child drill-down view.',
          })),
          ...activeFacts.map(f => ({
            kind: 'fact',
            id: f.id,
            decision: rootNodes.has(f.componentIds.at(-1)) ? 'include' : 'disclose',
            reason: 'Covered on root overview or reachable child drill-down view.',
          })),
          ...relations.map(r => ({
            kind: 'relation',
            id: r.id,
            decision: rootEdges.has(r.id) ? 'include' : 'disclose',
            reason: 'Shown on root overview or reachable child drill-down view.',
          })),
          ...(staticRequired ? [] : claims.map(c => ({
            kind: 'claim',
            id: c.id,
            decision: 'disclose',
            reason: 'Disclosed in interactive card body.',
          }))),
        ],
      },
    };
    return { r5, r6 };
  };
  const { r5, r6 } = buildR5AndR6(facts, 1);
  const r7 = {
    review: {
      reviewerId: 'sourceReviewer',
      authorIds: ['researchAuthor'],
      truthAccepted: true,
      frameAccepted: true,
      sketchAccepted: true,
      status: 'accepted',
      findings: [],
      checkedSourceIds: [sourceId],
    },
  };
  return { r0, r1, r2, r3, r4, r5, r6, r7, buildR5AndR6, facts, sourceDefinition };
}

function admitFullPacket(stages) {
  let packet = createResearchPacket(contract);
  for (const [stageId, payload] of [['R0', stages.r0], ['R1', stages.r1], ['R2', stages.r2], ['R3', stages.r3], ['R4', stages.r4], ['R5', stages.r5], ['R6', stages.r6], ['R7', stages.r7]]) {
    const res = admitResearchStage(contract, packet, {
      schemaVersion: 2, contractVersion: 2, stageId, attempt: 1,
      inputs: researchStageInputs(packet, stageId), status: 'accepted', payload, gaps: [],
    });
    assert.equal(res.accepted, true, `${stageId} failed: ${JSON.stringify(res.diagnostics)}`);
    packet = res.packet;
  }
  return packet;
}

test('locus-map-compact v5 admits 3-level mixed-family overview -> component -> sequence chains in single and parallel modes (#154 AC #1 & Repro #4)', async () => {
  const revision = 'sha256:' + 'b'.repeat(64);
  const stages = buildThreeLevelPayloads({ revision });

  const makeInput = mode => {
    const base = preparedCompactInput(mode);
    return {
      ...base,
      request: stages.r0.request.verbatim,
      audience: stages.r0.request.audience,
      language: stages.r0.request.language,
      scopeIn: stages.r0.request.scopeIn,
      scopeOut: stages.r0.request.scopeOut,
      delivery: stages.r0.request.delivery,
      sources: [{
        type: 'document',
        identity: 'docs/gateway.md',
        root: '/tmp/frozen-docs',
        revision,
        path: 'gateway.md',
        originRoot: '/tmp/orig-docs',
        originPath: 'docs/gateway.md',
      }],
    };
  };

  // 1. Single-mode R0–R6 -> R7 -> authorBuild -> reader (multi-viewIds) -> assessor:
  const singleInput = makeInput('single');
  assert.equal(singleInput.instructions.schemaVersion, 5);
  let state = startCompactAdmission(contract);
  state = admitCompactResponse(contract, singleInput, state, 'research', physical(state, 'R6', {
    stages: [
      { stageId: 'R0', payload: stages.r0 },
      { stageId: 'R1', payload: stages.r1 },
      { stageId: 'R2', payload: stages.r2 },
      { stageId: 'R3', payload: stages.r3 },
      { stageId: 'R4', payload: stages.r4 },
      { stageId: 'R5', payload: stages.r5 },
      { stageId: 'R6', payload: stages.r6 },
    ],
  }));
  assert.equal(state.packet.projection.views.length, 3);
  assert.equal(state.packet.projection.links.length, 2);
  state = admitCompactResponse(contract, singleInput, state, 'sourceReviewer', physical(state, 'R7', stages.r7));
  assert.equal(state.route.stage, 'authorBuild');
  state = admitCompactResponse(contract, singleInput, state, 'authorBuild', physical(state, 'authorBuild', {
    authorPath: `${singleInput.artifactRoot}/r1-o0/author/map.mjs`,
    buildPath: `${singleInput.artifactRoot}/r1-o0/builds/01/build.json`,
    bundlePath: `${singleInput.artifactRoot}/r1-o0/builds/01/gateway.locus-map.json`,
  }));
  assert.equal(state.route.stage, 'reader');
  state = admitCompactResponse(contract, singleInput, state, 'reader', physical(state, 'reader', {
    answers: [
      { taskId: 'task-overview', answer: 'Client calls API Gateway, which queries Session Store.', viewport: singleInput.delivery.viewport, zoom: 1, viewIds: ['system-overview'], usedSurfaces: ['interactive-bundle'], assistance: [], uncertainty: '' },
      { taskId: 'task-components', answer: 'API Gateway contains Ingress Router and Auth Worker.', viewport: singleInput.delivery.viewport, zoom: 1, viewIds: ['system-overview', 'gateway-components'], usedSurfaces: ['interactive-bundle'], assistance: [], uncertainty: '' },
      { taskId: 'task-sequence', answer: 'verifyBearerToken -> lookupActiveSession -> returnSessionVerdict.', viewport: singleInput.delivery.viewport, zoom: 1, viewIds: ['gateway-components', 'auth-sequence'], usedSurfaces: ['static-images'], assistance: [], uncertainty: '' },
    ],
  }));
  assert.equal(state.route.stage, 'assessor');
  state = admitCompactResponse(contract, singleInput, state, 'assessor', assessmentResponse(state));
  assert.equal(state.route.status, 'candidate');

  // 2. Parallel-mode R0–R3 (auto-compiled units under instructions v5) -> units -> synthesis R5–R6 -> R7:
  const parallelInput = makeInput('parallel');
  let pState = startCompactAdmission(contract);
  pState = admitCompactResponse(contract, parallelInput, pState, 'research', physical(pState, 'R3', {
    stages: [
      { stageId: 'R0', payload: stages.r0 },
      { stageId: 'R1', payload: stages.r1 },
      { stageId: 'R2', payload: stages.r2 },
      { stageId: 'R3', payload: stages.r3 },
    ],
  }));
  assert.equal(pState.route.stage, 'units');
  assert.deepEqual(pState.route.units.map(u => u.id), ['gateway', 'auth-worker']);
  const unitValues = pState.route.units.map((unit, idx) => {
    const ownedComponents = idx === 0 ? ['client', 'gateway', 'ingress'] : ['auth-worker', 'session-store'];
    const unitFacts = stages.facts
      .filter(f => ownedComponents.includes(f.componentIds[0]))
      .map(f => ({ ...f, id: unit.resultPrefix + f.id, componentIds: [...new Set([unit.id, ...f.componentIds])] }));
    return {
      unitId: unit.id,
      response: physical(pState, 'R4', {
        sources: [],
        facts: unitFacts,
        gaps: [],
        answers: unit.questionIds.map(questionId => ({ questionId, factIds: unitFacts.map(f => f.id), gapIds: [] })),
      }),
    };
  });
  pState = admitCompactUnits(contract, parallelInput, pState, unitValues);
  assert.equal(pState.route.stage, 'synthesis');
  const parallelR5R6 = stages.buildR5AndR6(pState.packet.facts, pState.packet.revision);
  pState = admitCompactResponse(contract, parallelInput, pState, 'synthesis', physical(pState, 'R6', {
    stages: [
      { stageId: 'R5', payload: parallelR5R6.r5 },
      { stageId: 'R6', payload: parallelR5R6.r6 },
    ],
  }));
  pState = admitCompactResponse(contract, parallelInput, pState, 'sourceReviewer', physical(pState, 'R7', stages.r7));
  assert.equal(pState.route.stage, 'authorBuild');
  assert.equal(pState.packet.projection.views.length, 3);
});

test('delivery navigation guard, historical v2-v4 SINGLE_DIAGRAM_REQUIRED, and explicit --single-diagram remain enforced', async () => {
  const revision = 'sha256:' + 'c'.repeat(64);

  // 1. COVERAGE_NAVIGATION refuses child drill-down coverage when delivery lacks both navigation and static-images:
  const noNavStages = buildThreeLevelPayloads({
    revision,
    delivery: {
      surfaces: ['interactive-bundle'],
      viewport: { width: 1440, height: 900 },
      cards: true,
      navigation: false,
      assistance: 'none',
    },
  });
  let prefix = createResearchPacket(contract);
  for (const [stageId, payload] of [['R0', noNavStages.r0], ['R1', noNavStages.r1], ['R2', noNavStages.r2], ['R3', noNavStages.r3], ['R4', noNavStages.r4], ['R5', noNavStages.r5]]) {
    prefix = admitResearchStage(contract, prefix, {
      schemaVersion: 2, contractVersion: 2, stageId, attempt: 1,
      inputs: researchStageInputs(prefix, stageId), status: 'accepted', payload, gaps: [],
    }).packet;
  }
  const navDenied = admitResearchStage(contract, prefix, {
    schemaVersion: 2, contractVersion: 2, stageId: 'R6', attempt: 1,
    inputs: researchStageInputs(prefix, 'R6'), status: 'accepted', payload: noNavStages.r6, gaps: [],
  });
  assert.equal(navDenied.accepted, false);
  assert.ok(navDenied.diagnostics.some(d => d.code === 'COVERAGE_NAVIGATION'));

  // 2. Historical v2, v3, v4 instructions still enforce SINGLE_DIAGRAM_REQUIRED in admitCompactResponse and buildCompactNativeMap:
  const validStages = buildThreeLevelPayloads({ revision });
  for (const version of [2, 3, 4]) {
    const historicalInput = {
      ...preparedCompactInput('single'),
      instructions: currentCompactInstructions(version),
      request: validStages.r0.request.verbatim,
      audience: validStages.r0.request.audience,
      language: validStages.r0.request.language,
      scopeIn: validStages.r0.request.scopeIn,
      scopeOut: validStages.r0.request.scopeOut,
      delivery: validStages.r0.request.delivery,
      sources: [{
        type: 'document', identity: 'docs/gateway.md', root: '/tmp/frozen-docs',
        revision, path: 'gateway.md', originRoot: '/tmp/orig-docs', originPath: 'docs/gateway.md',
      }],
    };
    const state = startCompactAdmission(contract);
    assert.throws(
      () => admitCompactResponse(contract, historicalInput, state, 'research', physical(state, 'R6', {
        stages: [
          { stageId: 'R0', payload: validStages.r0 },
          { stageId: 'R1', payload: validStages.r1 },
          { stageId: 'R2', payload: validStages.r2 },
          { stageId: 'R3', payload: validStages.r3 },
          { stageId: 'R4', payload: validStages.r4 },
          { stageId: 'R5', payload: validStages.r5 },
          { stageId: 'R6', payload: validStages.r6 },
        ],
      })),
      error => error.code === 'SINGLE_DIAGRAM_REQUIRED',
    );
  }

  // 3. Explicit --single-diagram (singleDiagram: true) on buildMap still rejects multi-view packets upfront:
  const root = await mkdtemp(join(tmpdir(), 'map-single-flag-t59-'));
  try {
    const multiPacket = admitFullPacket(validStages);
    const researchPath = join(root, 'packet.json');
    const bindingsPath = join(root, 'bindings.json');
    await writeFile(researchPath, JSON.stringify(multiPacket));
    await writeFile(bindingsPath, '{}');
    let authorRan = false;
    await assert.rejects(
      buildMap(
        { authorPath: join(root, 'unused.mjs'), researchPath, bindingsPath, outputDir: join(root, 'out'), singleDiagram: true },
        { authorRunner: async () => { authorRan = true; throw new Error('must not execute'); } },
      ),
      error => error.diagnostics?.some(d => d.code === 'SINGLE_DIAGRAM_REQUIRED'),
    );
    assert.equal(authorRan, false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('R5 and R6 enforce early chain-parity diagnostics before R7 or authorBuild (REQ-2)', () => {
  const revision = 'sha256:' + 'd'.repeat(64);
  const stages = buildThreeLevelPayloads({
    revision,
    delivery: { surfaces: ['interactive-bundle'], viewport: { width: 1440, height: 900 }, cards: true, navigation: true, assistance: 'none' },
  });
  let beforeR5 = createResearchPacket(contract);
  for (const [stageId, payload] of [['R0', stages.r0], ['R1', stages.r1], ['R2', stages.r2], ['R3', stages.r3], ['R4', stages.r4]]) {
    beforeR5 = admitResearchStage(contract, beforeR5, {
      schemaVersion: 2, contractVersion: 2, stageId, attempt: 1,
      inputs: researchStageInputs(beforeR5, stageId), status: 'accepted', payload, gaps: [],
    }).packet;
  }

  const tryR5 = mutate => {
    const payload = structuredClone(stages.r5);
    mutate(payload);
    return admitResearchStage(contract, beforeR5, {
      schemaVersion: 2, contractVersion: 2, stageId: 'R5', attempt: 1,
      inputs: researchStageInputs(beforeR5, 'R5'), status: 'accepted', payload, gaps: [],
    });
  };

  // R5 ID_COLLISION (relation ID === component ID):
  const r5Collision = tryR5(p => {
    p.relations[0].id = 'gateway';
    p.answerKey[0].relationIds[0] = 'gateway';
  });
  assert.equal(r5Collision.accepted, false);
  assert.ok(r5Collision.diagnostics.some(d => d.code === 'ID_COLLISION'));

  // R5 INVALID_CONTAINMENT (duplicate parent for ingress):
  const r5DupParent = tryR5(p => {
    p.relations.push({ id: 'client-also-owns-ingress', from: 'client', to: 'ingress', action: 'duplicate parent', kind: 'contains', status: 'current', sourceIds: ['gateway-doc'] });
  });
  assert.equal(r5DupParent.accepted, false);
  assert.ok(r5DupParent.diagnostics.some(d => d.code === 'INVALID_CONTAINMENT'));

  // R5 INVALID_CONTAINMENT (containment cycle gateway -> ingress -> gateway):
  const r5Cycle = tryR5(p => {
    p.relations.push({ id: 'ingress-owns-gateway', from: 'ingress', to: 'gateway', action: 'cycle', kind: 'contains', status: 'current', sourceIds: ['gateway-doc'] });
  });
  assert.equal(r5Cycle.accepted, false);
  assert.ok(r5Cycle.diagnostics.some(d => d.code === 'INVALID_CONTAINMENT'));

  const beforeR6 = admitResearchStage(contract, beforeR5, {
    schemaVersion: 2, contractVersion: 2, stageId: 'R5', attempt: 1,
    inputs: researchStageInputs(beforeR5, 'R5'), status: 'accepted', payload: stages.r5, gaps: [],
  }).packet;

  const tryR6 = mutate => {
    const payload = structuredClone(stages.r6);
    mutate(payload.projection);
    return admitResearchStage(contract, beforeR6, {
      schemaVersion: 2, contractVersion: 2, stageId: 'R6', attempt: 1,
      inputs: researchStageInputs(beforeR6, 'R6'), status: 'accepted', payload, gaps: [],
    });
  };

  // R6 ID_COLLISION (view ID === component ID):
  const viewCollision = tryR6(p => {
    p.views[1].id = 'gateway';
    p.links[0].toViewId = 'gateway';
    p.links[1].fromViewId = 'gateway';
    p.thresholds.views.gateway = p.thresholds.views['gateway-components'];
    delete p.thresholds.views['gateway-components'];
    for (const row of p.coverage) for (const s of row.surfaces) if (s.viewId === 'gateway-components') s.viewId = 'gateway';
  });
  assert.equal(viewCollision.accepted, false);
  assert.ok(viewCollision.diagnostics.some(d => d.code === 'ID_COLLISION'));

  // R6 EDGE_OUTSIDE_VIEW (edge ingress-to-auth added to system-overview without ingress/auth-worker):
  const edgeOutside = tryR6(p => {
    p.views[0].edgeIds.push('ingress-to-auth');
  });
  assert.equal(edgeOutside.accepted, false);
  assert.ok(edgeOutside.diagnostics.some(d => d.code === 'EDGE_OUTSIDE_VIEW'));

  // R6 INVALID_SEQUENCE (non-sequence edge added to sequence view):
  const badSeqEdge = tryR6(p => {
    p.views[2].nodeIds.push('gateway');
    p.views[2].maxNodes = 4;
    p.views[2].edgeIds.push('gateway-to-store');
  });
  assert.equal(badSeqEdge.accepted, false);
  assert.ok(badSeqEdge.diagnostics.some(d => d.code === 'INVALID_SEQUENCE'));

  // R6 INVALID_SEQUENCE (root view is sequence while model has non-sequence edges):
  const badRootSeq = tryR6(p => {
    p.views[0].family = 'sequence';
  });
  assert.equal(badRootSeq.accepted, false);
  assert.ok(badRootSeq.diagnostics.some(d => d.code === 'INVALID_SEQUENCE'));

  // R6 ARCHIMATE_PROFILE (mixing archimate-application-v1 on a child view with a non-ArchiMate root view):
  const badArchimateMix = tryR6(p => {
    p.views[1].presentationProfile = 'archimate-application-v1';
  });
  assert.equal(badArchimateMix.accepted, false);
  assert.ok(badArchimateMix.diagnostics.some(d => d.code === 'ARCHIMATE_PROFILE'));

  // R6 UNREACHABLE_VIEW & LINK_CYCLE:
  const unreachable = tryR6(p => {
    p.links = p.links.slice(0, 1);
  });
  assert.equal(unreachable.accepted, false);
  assert.ok(unreachable.diagnostics.some(d => d.code === 'UNREACHABLE_VIEW'));

  const linkCycle = tryR6(p => {
    p.links.push({ fromViewId: 'auth-sequence', trigger: 'session-store', toViewId: 'system-overview' });
  });
  assert.equal(linkCycle.accepted, false);
  assert.ok(linkCycle.diagnostics.some(d => d.code === 'LINK_CYCLE'));
});

test('runtime-bundled product methods in prepareMapRun / captureCompactMethods stay free of stale single-diagram mandates (REQ-5 / F-1)', async () => {
  const captured = await captureCompactMethods({ productRoot });
  assert.equal(captured.instructions.schemaVersion, 5);
  const staleMandate = /One run creates one diagram|The ordinary output is exactly one diagram|outcomes,\s*single-view projection|Narrative Decision and single-view projection/iu;
  for (const method of captured.methods) {
    assert.doesNotMatch(method.text, staleMandate, `${method.id} still carries a stale single-diagram mandate`);
  }
  const explanation = captured.methods.find(m => m.id.endsWith('explanation-design.md'));
  const communication = captured.methods.find(m => m.id.endsWith('DIAGRAM-COMMUNICATION.md'));
  const researchSkill = captured.methods.find(m => m.id.endsWith('skills:locus-map-research:SKILL.md'));
  assert.ok(explanation && communication && researchSkill);
  assert.match(explanation.text, /overview\s*→\s*child/u);
  assert.match(communication.text, /overview\s*→\s*child/u);
  assert.match(researchSkill.text, /### R6 — confirm the form and project views/u);
});

test(
  'real Chromium builds, cold-restores, verifies, and navigates a 3-level mixed-family research view chain end-to-end (REQ-4)',
  { skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' ? 'Set LOCUS_MAP_BROWSER_TESTS=1 for real Chromium build verification.' : false },
  async t => {
    const root = await realpath(await mkdtemp(resolve(tmpdir(), 'map-t59-browser-')));
    t.after(() => rm(root, { recursive: true, force: true }));

    const browser = await resolveBrowserExecutable();
    const originDir = resolve(root, 'orig-docs');
    const snapshotDir = resolve(root, 'snapshots');
    await mkdir(resolve(originDir, 'docs'), { recursive: true });
    const docText = [
      'Client Caller enters through API Gateway.',
      'API Gateway contains Ingress Router and Auth Worker.',
      'Ingress Router calls Auth Worker to verify tokens against Session Store.',
      'Auth Worker returns the session verdict to Ingress Router.',
    ].join('\n') + '\n';
    await writeFile(resolve(originDir, 'docs/gateway.md'), docText);

    // 1. Prepare launch v5 via prepareMapRun with --snapshot-documents materialization:
    const artifactRoot = resolve(root, 'run-output');
    await mkdir(snapshotDir, { recursive: true });
    await writeFile(resolve(snapshotDir, 'gateway.md'), docText);
    const snap = await hashLocalFile(await localRoot(snapshotDir), 'gateway.md', 'sha256');
    const revision = `sha256:${snap.hash}`;
    const stages = buildThreeLevelPayloads({ revision });

    const prepared = await prepareMapRun({
      inputValue: {
        schemaVersion: 5,
        executionMode: 'fresh',
        researchMode: 'single',
        unitConcurrency: 1,
        contractVersion: 2,
        methodVersion: 'question-map-authoring-v2',
        request: stages.r0.request.verbatim,
        scopeIn: stages.r0.request.scopeIn,
        scopeOut: stages.r0.request.scopeOut,
        language: stages.r0.request.language,
        audience: stages.r0.request.audience,
        delivery: stages.r0.request.delivery,
        projectRoot: root,
        productRoot,
        artifactRoot,
        chromiumPath: browser.path,
        sources: [{
          type: 'document',
          identity: 'docs/gateway.md',
          root: snapshotDir,
          revision,
          path: 'gateway.md',
          originRoot: originDir,
          originPath: 'docs/gateway.md',
        }],
        models: Object.fromEntries(MAP_COMPACT_ROLE_KEYS.map(role => [role, 'openai-codex/gpt-6.1-sol:high'])),
        limits: { maxResearchRounds: 2, maxOutputCorrections: 1, maxR4Units: 4 },
      },
      budget: {
        concurrency: 1,
        totalAgents: 13,
        runtimeMs: 3600000,
        timeoutMs: 120000,
        toolCalls: 200,
        turns: 200,
      },
    });
    const input = prepared.inputValue;
    assert.equal(input.instructions.schemaVersion, 5);

    // 2. Admit R0–R6 and R7 into compact state:
    let state = startCompactAdmission(contract);
    state = admitCompactResponse(contract, input, state, 'research', physical(state, 'R6', {
      stages: [
        { stageId: 'R0', payload: stages.r0 },
        { stageId: 'R1', payload: stages.r1 },
        { stageId: 'R2', payload: stages.r2 },
        { stageId: 'R3', payload: stages.r3 },
        { stageId: 'R4', payload: stages.r4 },
        { stageId: 'R5', payload: stages.r5 },
        { stageId: 'R6', payload: stages.r6 },
      ],
    }));
    state = admitCompactResponse(contract, input, state, 'sourceReviewer', physical(state, 'R7', stages.r7));
    assert.equal(state.route.stage, 'authorBuild');

    // 3. Prepare call-0003, author map.mjs via map.fromPacket({ diagram, views }), and execute real-Chromium buildCompactNativeMap:
    const native = {
      input,
      projectRoot: root,
      runId: 't59-browser-run',
      inputRef: { runId: 't59-browser-run', artifactId: 'input-1', name: 'run-input.json', sha256: 'a'.repeat(64) },
    };
    await prepareCompactCall({
      native,
      state,
      active: { callId: 'call-0003' },
      contract,
      context: { projectRoot: root, inputRef: native.inputRef, label: 'p1-authorBuild', unitId: '' },
    });
    const authorPath = resolve(artifactRoot, 'r1-o0/author/map.mjs');
    await mkdir(dirname(authorPath), { recursive: true });
    await writeFile(authorPath, `export default function author(map) {
  map.fromPacket({
    diagram: { id: 'gateway-architecture', title: 'Gateway multi-level architecture' },
    views: {
      'system-overview': {
        arrange: ({ nodes, layout }) => layout.row(
          { client: nodes.client, gateway: nodes.gateway, store: nodes['session-store'] },
          { gap: 220 }
        ),
      },
      'gateway-components': {
        layout: {
          direction: 'TB',
          nodeHints: { ingress: { lane: 0, order: 0 }, 'auth-worker': { lane: 0, order: 1 } },
        },
      },
      'auth-sequence': {
        layout: {
          nodeHints: { ingress: { order: 0 }, 'auth-worker': { order: 1 }, 'session-store': { order: 2 } },
        },
      },
    },
  });
}\n`);

    const buildPayload = await buildCompactNativeMap({
      native,
      state,
      active: { callId: 'call-0003' },
      sourceAccess: { evidence: { complete: true } },
    });

    state = admitCompactResponse(contract, input, state, 'authorBuild', physical(state, 'authorBuild', buildPayload));
    assert.equal(state.route.stage, 'reader');

    // 4. Verify production receipt, metrics, saved-vs-built, per-view PNGs, verifyMapOutput, and publicCompactHandoff:
    const buildReport = JSON.parse(await readFile(buildPayload.buildPath, 'utf8'));
    assert.equal(buildReport.status, 'verified');
    const verified = await verifyMapOutput(input, state);
    assert.deepEqual(verified.viewIds, ['system-overview', 'gateway-components', 'auth-sequence']);
    assert.equal(verified.staticDelivery, true);
    assert.equal(verified.savedVsBuilt.passed, true);

    const handoff = await publicCompactHandoff(native, state);
    assert.deepEqual(handoff.questions.views, [
      { id: 'system-overview', number: 1, label: 'Gateway system overview' },
      { id: 'gateway-components', number: 2, label: 'API Gateway components' },
      { id: 'auth-sequence', number: 3, label: 'Bearer token verification sequence' },
    ]);
    assert.equal(handoff.images.length, 3);
    for (const image of handoff.images) {
      const bytes = await readFile(image.path);
      assert.equal(bytes.subarray(0, 8).equals(PNG_MAGIC), true, `Expected valid PNG for ${image.viewId}`);
    }

    // 5. Reopen the portable bundle and verify Viewer drill-down + hierarchy-first Return to navigation:
    const reopened = await loadChainBundle(await readFile(buildPayload.bundlePath, 'utf8'));
    const nav = createViewChainState(reopened.chain);
    assert.deepEqual(nav.navigationRows, [
      { viewId: 'system-overview', depth: 0 },
      { viewId: 'gateway-components', depth: 1 },
      { viewId: 'auth-sequence', depth: 2 },
    ]);
    assert.equal(nav.navigate('gateway-components'), true);
    assert.deepEqual(nav.breadcrumbViewIds, ['system-overview', 'gateway-components']);
    assert.equal(nav.navigate('auth-sequence'), true);
    assert.deepEqual(nav.breadcrumbViewIds, ['system-overview', 'gateway-components', 'auth-sequence']);
    assert.equal(nav.back(), true);
    assert.equal(nav.currentViewId, 'gateway-components');
    assert.equal(nav.back(), true);
    assert.equal(nav.currentViewId, 'system-overview');

    // Direct child-view open in ProjectViewChainViewer resolves hierarchy-first Return to trigger card:
    const mapId = 'gateway-architecture/gateway-architecture.locus-map.json';
    const catalog = {
      entry: { map: mapId, view: 'system-overview' },
      documents: [{
        id: mapId,
        status: 'available',
        title: 'Gateway multi-level architecture',
        rootViewId: 'system-overview',
        views: reopened.chain.views.map(v => ({ id: v.id, title: v.title })),
      }],
      links: [],
    };
    const installation = { model: reopened.model, chain: reopened.chain };
    assert.deepEqual(
      projectReturnTarget(catalog, { map: mapId, view: 'auth-sequence' }, null, null, installation),
      {
        route: { map: mapId, view: 'gateway-components', node: 'auth-worker' },
        title: 'Auth Worker',
      },
    );
    assert.deepEqual(
      projectReturnTarget(catalog, { map: mapId, view: 'gateway-components' }, null, null, installation),
      {
        route: { map: mapId, view: 'system-overview', node: 'gateway' },
        title: 'API Gateway',
      },
    );
  },
);
