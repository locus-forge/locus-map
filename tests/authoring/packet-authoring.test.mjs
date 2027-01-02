import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
const packetAuthor = map => map.fromPacket(options(row));
import { applyMapLayouts, authoringSnapshot, collectMapAuthoring, compileMapSemantics } from '../../src/authoring/mapAuthoring.js';
import { runAuthorModule } from '../../src/authoring/moduleRunner.mjs';
import { hashLocalFile, localRoot } from '../../src/freshness/local.js';
import { materializeSourceEvidence } from '../../src/authoring/sourceEvidence.mjs';
import { admitResearchStage, researchStageInputs } from '../../src/research/contract.js';
import { buildAcceptedPacket, overviewAuthor } from '../research/fixtures.mjs';
const contract = JSON.parse(await readFile(new URL('../../skills/locus-map-research/references/stages.json', import.meta.url), 'utf8'));
const options = arrange => ({ diagram: { id: 'staged-map-authoring', title: 'Staged map authoring', description: 'Research admission through portable bundle v3.' }, arrange });
const row = ({ nodes, layout }) => layout.row(nodes, { gap: 220 });
const code = expected => error => error.diagnostics?.some(item => item.code === expected);

// Synthetic independently admitted packet over an actual local document snapshot, not source truth.
async function usingPacket(run) {
  const directory = await mkdtemp(join(tmpdir(), 'map-packet-author-'));
  try {
    await writeFile(join(directory, 'source.txt'), 'Explicit synthetic authoring source fixture.\n');
    const snapshot = await hashLocalFile(await localRoot(directory), 'source.txt', 'sha256');
    const revision = `sha256:${snapshot.hash}`;
    const packet = buildAcceptedPacket(contract, 'a'.repeat(40), { singleDiagram: true, sourceDefinition: { id: 'dsl-source', type: 'document', path: 'fixture/source.txt', revision, lines: { start: 1, end: 1 } } });
    const evidence = await materializeSourceEvidence(packet.sources, { documents: { 'fixture/source.txt': { root: directory, path: 'source.txt', revision } } });
    await run({ packet, evidence, directory });
  } finally { await rm(directory, { recursive: true, force: true }); }
}
function readmitR7(packet) {
  const prefix = structuredClone(packet);
  const { revision, inputs, ...review } = prefix.review;
  prefix.review = null; prefix.completedStages.pop(); prefix.attempts.pop();
  const admitted = admitResearchStage(contract, prefix, { schemaVersion: 2, contractVersion: 2, stageId: 'R7', attempt: 1,
    inputs: researchStageInputs(prefix, 'R7'), status: 'accepted', payload: { review }, gaps: [] });
  assert.equal(admitted.accepted, true, JSON.stringify(admitted.diagnostics)); return admitted.packet;
}

test('packet projection is equivalent to the supported legacy author without semantic transcription or early arrange', async () => usingPacket(async ({ packet, evidence }) => {
  let arranged = false;
  const definition = collectMapAuthoring(map => map.fromPacket(options(input => { arranged = true; return row(input); })), { packet, contract });
  const legacy = collectMapAuthoring(map => overviewAuthor(map, { singleDiagram: true }));
  assert.deepEqual(authoringSnapshot(definition), authoringSnapshot(legacy));
  const semantic = compileMapSemantics(definition, packet, contract, evidence), old = compileMapSemantics(legacy, packet, contract, evidence);
  assert.deepEqual(semantic, old); assert.equal(arranged, false);
  assert.deepEqual(applyMapLayouts(definition, semantic.model, semantic.chain), applyMapLayouts(legacy, old.model, old.chain));
  assert.equal(arranged, true);
}));

test('one accepted guard edit is projected with unchanged author code and still invalidates prior R7', async () => usingPacket(async ({ packet, evidence }) => {
  packet.relations[1].condition = packet.projection.relations[1].condition = 'after a newly reviewed supported guard';
  assert.throws(() => collectMapAuthoring(packetAuthor, { packet, contract }), code('R7_INPUT_CHANGED'));
  const reviewed = readmitR7(packet), definition = collectMapAuthoring(packetAuthor, { packet: reviewed, contract });
  const compiled = compileMapSemantics(definition, reviewed, contract, evidence);
  assert.equal(compiled.model.edges[1].condition, reviewed.projection.relations[1].condition);
  assert.deepEqual(definition.nodes.map(node => node.id), reviewed.projection.components.map(node => node.id));
  assert.deepEqual(definition.edges.map(edge => edge.evidence), reviewed.projection.relations.map(edge => edge.sourceIds));
}));

test('packet author cannot override canonical semantics, mix modes or omit accepted inputs', async () => usingPacket(async ({ packet }) => {
  assert.throws(() => collectMapAuthoring(packetAuthor), code('ACCEPTED_PACKET_REQUIRED'));
  for (const mutate of [value => { value.nodes = []; }, value => { value.diagram.rootViewId = 'foreign'; }, value => { value.condition = 'bypass'; }]) {
    const value = options(row); mutate(value);
    assert.throws(() => collectMapAuthoring(map => map.fromPacket(value), { packet, contract }), code('PACKET_AUTHOR_FIELDS'));
  }
  for (const author of [map => { packetAuthor(map); map.node({ id: 'foreign' }); }, map => { overviewAuthor(map); packetAuthor(map); }, map => { packetAuthor(map); packetAuthor(map); }]) {
    assert.throws(() => collectMapAuthoring(author, { packet, contract }), code('MIXED_PACKET_AUTHORING'));
  }
}));

test('unsupported relation fields and missing source materialization still fail closed', async () => usingPacket(async ({ packet }) => {
  const definition = collectMapAuthoring(packetAuthor, { packet, contract });
  assert.throws(() => compileMapSemantics(definition, packet, contract, {}), code('MISSING_MATERIALIZED_SOURCE'));
  packet.projection.relations[0].owner = 'invented write ownership';
  assert.throws(() => collectMapAuthoring(packetAuthor, { packet, contract }), error => error.diagnostics?.length > 0);
}));

test('arrange cannot reopen declarations or mutate a full semantic definition', async () => usingPacket(async ({ packet, evidence }) => {
  let retained;
  const closed = collectMapAuthoring(map => { retained = map; map.fromPacket(options(input => { map.node({ id: 'late' }); return row(input); })); }, { packet, contract });
  const semantic = compileMapSemantics(closed, packet, contract, evidence);
  assert.throws(() => retained.claim({ id: 'late' }), code('AUTHOR_DECLARATIONS_CLOSED'));
  assert.throws(() => applyMapLayouts(closed, semantic.model, semantic.chain), code('AUTHOR_DECLARATIONS_CLOSED'));
  let definition;
  definition = collectMapAuthoring(map => map.fromPacket(options(input => { definition.nodes[0].body = 'Semantic edit during layout'; return row(input); })), { packet, contract });
  const compiled = compileMapSemantics(definition, packet, contract, evidence);
  assert.throws(() => applyMapLayouts(definition, compiled.model, compiled.chain), code('AUTHOR_CHANGED_BETWEEN_PHASES'));
}));

test('packet example executes through unchanged bounded two-phase worker and retains immutable snapshot checks', async () => usingPacket(async ({ packet, evidence, directory }) => {
  const examplePath = join(directory, 'packet-author.mjs');
  await writeFile(examplePath, `export default map => map.fromPacket({ diagram: ${JSON.stringify(options(row).diagram)}, arrange: ${row.toString()} });`);
  const before = structuredClone(packet), input = { packet, contract, evidence };
  const semantic = await runAuthorModule(examplePath, 'semantic', input);
  assert.ok(semantic.chain.views.every(view => !view.layout));
  const laidOut = await runAuthorModule(examplePath, 'layout', { ...input, expectedDefinition: semantic.definition });
  assert.deepEqual(laidOut.model, semantic.model); assert.ok(laidOut.chain.views.every(view => view.layout?.positions));
  const legacyPath = join(directory, 'manual-author.mjs');
  await writeFile(legacyPath, `import { overviewAuthor } from ${JSON.stringify(new URL('../research/fixtures.mjs', import.meta.url).href)}; export default map => overviewAuthor(map, { singleDiagram: true });`);
  const legacy = await runAuthorModule(legacyPath, 'semantic', input);
  const legacyLayout = await runAuthorModule(legacyPath, 'layout', { ...input, expectedDefinition: legacy.definition });
  assert.deepEqual(legacy, semantic); assert.deepEqual(legacyLayout, laidOut);
  assert.deepEqual(packet, before);
  packet.relations[1].condition = packet.projection.relations[1].condition = 'different reviewed guard';
  await assert.rejects(() => runAuthorModule(examplePath, 'layout', { packet: readmitR7(packet), contract, evidence, expectedDefinition: semantic.definition }), code('AUTHOR_CHANGED_BETWEEN_PHASES'));
}));


test('packet metadata and arrange accessors fail before executing user getters', async () => usingPacket(async ({ packet }) => {
  let reads = 0;
  for (const value of [
    { get diagram() { reads++; return options(row).diagram; }, arrange: row },
    { diagram: options(row).diagram, get arrange() { reads++; return row; } },
    { diagram: options(row).diagram, get layout() { reads++; return {}; }, arrange: row },
    { diagram: options(row).diagram, get views() { reads++; return {}; } },
    { diagram: options(row).diagram, views: { get 'authoring-path'() { reads++; return { arrange: row }; } } },
    { diagram: options(row).diagram, views: { 'authoring-path': { get arrange() { reads++; return row; } } } },
    { diagram: options(row).diagram, views: { 'authoring-path': { arrange: row, layout: { get direction() { reads++; return 'LR'; } } } } },
    { diagram: options(row).diagram, views: { [Symbol('foreign')]: { get arrange() { reads++; return row; } } } },
    { diagram: { get id() { reads++; return 'foreign'; }, title: 'Metadata' }, arrange: row },
  ]) assert.throws(() => collectMapAuthoring(map => map.fromPacket(value), { packet, contract }), code('NON_JSON_DECLARATION'));
  assert.equal(reads, 0);
}));

function buildMixedFamilyChainPacket(revision, sourceDefinition) {
  const components = [
    { id: 'client', label: 'Client', body: 'Submits requests.\n\nClients enter through the gateway.', kind: 'actor', status: 'current', sourceIds: ['dsl-source'],
      technical: { presentation: 'diagram-card-v1', type: 'Person', responsibility: 'Submits requests.' } },
    { id: 'gateway', label: 'API Gateway', body: 'Routes and authorizes calls.\n\nGateway hosts ingress and auth worker.', kind: 'application', status: 'current', sourceIds: ['dsl-source'],
      technical: { presentation: 'diagram-card-v1', type: 'Container', responsibility: 'Routes and authorizes calls.' } },
    { id: 'ingress', label: 'Ingress Router', body: 'Parses incoming requests.', kind: 'component', status: 'current', sourceIds: ['dsl-source'],
      technical: { presentation: 'diagram-card-v1', type: 'Component', responsibility: 'Parses incoming requests.' } },
    { id: 'auth-worker', label: 'Auth Worker', body: 'Verifies request tokens.', kind: 'component', status: 'current', sourceIds: ['dsl-source'],
      technical: { presentation: 'diagram-card-v1', type: 'Component', responsibility: 'Verifies request tokens.' } },
    { id: 'store', label: 'Session Store', body: 'Persists verified sessions.', kind: 'database', status: 'current', sourceIds: ['dsl-source'],
      technical: { presentation: 'diagram-card-v1', type: 'Data Store', responsibility: 'Persists verified sessions.' } },
  ];
  const relations = [
    { id: 'client-calls-gateway', from: 'client', to: 'gateway', action: 'submits request', kind: 'call', status: 'current', sourceIds: ['dsl-source'] },
    { id: 'gateway-reads-store', from: 'gateway', to: 'store', action: 'reads session', kind: 'data', status: 'current', sourceIds: ['dsl-source'] },
    { id: 'gateway-contains-ingress', from: 'gateway', to: 'ingress', action: 'contains ingress router', kind: 'contains', status: 'current', sourceIds: ['dsl-source'] },
    { id: 'gateway-contains-auth', from: 'gateway', to: 'auth-worker', action: 'contains auth worker', kind: 'contains', status: 'current', sourceIds: ['dsl-source'] },
    { id: 'ingress-calls-auth', from: 'ingress', to: 'auth-worker', action: 'requests token check', kind: 'call', status: 'current', sourceIds: ['dsl-source'] },
    { id: 'seq-check-token', from: 'ingress', to: 'auth-worker', action: 'verifyToken', kind: 'sequence', order: 1, messageKind: 'call', status: 'current', sourceIds: ['dsl-source'] },
    { id: 'seq-load-session', from: 'auth-worker', to: 'store', action: 'fetchSession', kind: 'sequence', order: 2, messageKind: 'call', status: 'current', sourceIds: ['dsl-source'] },
    { id: 'seq-return-verdict', from: 'auth-worker', to: 'ingress', action: 'authorized', kind: 'sequence', order: 3, messageKind: 'return', status: 'current', sourceIds: ['dsl-source'] },
  ];
  const claims = [
    { id: 'claim-client', subjectId: 'client', predicate: 'entry', statement: 'Clients enter through the gateway.', status: 'current', sourceIds: ['dsl-source'] },
    { id: 'claim-gateway', subjectId: 'gateway', predicate: 'structure', statement: 'Gateway hosts ingress and auth worker.', status: 'current', sourceIds: ['dsl-source'] },
  ];
  const tasks = [
    { id: 'overview-flow', kind: 'trace', question: 'How do client calls reach session storage?' },
    { id: 'gateway-structure', kind: 'distinction', question: 'Which internal components live inside the gateway?' },
    { id: 'token-order', kind: 'distinction', question: 'In what order does token verification consult session storage?' },
  ];
  let packet = { schemaVersion: 2, contractVersion: 2, revision: 1, request: null, readerTasks: [], project: null, sources: [], components: [], questions: [], depth: [], facts: [], relations: [], claims: [], answerKey: [], projection: null, gaps: [], review: null, evidence: { sourceReview: null, reader: null, assessment: null }, unitResults: [], attempts: [], completedStages: [] };
  const step = (stageId, payload) => {
    const res = admitResearchStage(contract, packet, { schemaVersion: 2, contractVersion: 2, stageId, attempt: 1, inputs: researchStageInputs(packet, stageId), status: 'accepted', payload, gaps: [] });
    assert.equal(res.accepted, true, `${stageId}: ${JSON.stringify(res.diagnostics)}`);
    packet = res.packet;
  };
  step('R0', {
    request: {
      verbatim: 'Explain the gateway overview, internal components, and token verification sequence.',
      audience: 'Service engineers.', decision: 'Trace overview to component and sequence drill-downs.',
      scopeIn: ['gateway', 'auth', 'session store'], scopeOut: ['billing'], language: 'English',
      sourceAccess: ['local snapshot'],
      delivery: { surfaces: ['interactive-bundle'], viewport: { width: 1440, height: 900 }, cards: true, navigation: true, assistance: 'none' },
      sourceScope: [{ type: sourceDefinition.type, identity: sourceDefinition.path, revision: sourceDefinition.revision, path: '' }],
    },
    readerTasks: tasks,
  });
  step('R1', { project: { purpose: 'Gateway service.', repositoryType: 'single repository', entrypoints: ['fixture/source.txt'], tests: ['tests'], configuration: ['package.json'], exclusions: ['dist'] }, sources: [sourceDefinition] });
  step('R2', { components: components.map(c => ({ id: c.id, kind: c.kind, description: c.body, status: c.status, sourceIds: c.sourceIds })) });
  step('R3', {
    questions: [{ id: 'q-gateway', question: 'How is the gateway structured?', why: 'Separate overview from internals.', stopWhen: 'Overview, components, and sequence are traced.', componentIds: ['gateway', 'auth-worker'] }],
    depth: components.map(c => ({ componentId: c.id, decision: ['gateway', 'auth-worker'].includes(c.id) ? 'expand' : 'keep', reason: 'Required for drill-down.', stopWhen: 'Verified.' })),
  });
  step('R4', {
    sources: [],
    facts: components.map((c, idx) => ({ id: `fact-${c.id}`, claim: c.technical.responsibility, sourceIds: c.sourceIds, componentIds: [c.id], order: idx + 1 })),
    gaps: [],
  });
  step('R5', {
    relations,
    claims,
    answerKey: [
      { taskId: 'overview-flow', answer: 'Client calls API Gateway, which reads Session Store.', sourceIds: ['dsl-source'], factIds: ['fact-client', 'fact-gateway', 'fact-store'], relationIds: ['client-calls-gateway', 'gateway-reads-store'], dangerousInferences: ['Clients access the store directly.'] },
      { taskId: 'gateway-structure', answer: 'API Gateway contains Ingress Router and Auth Worker.', sourceIds: ['dsl-source'], factIds: ['fact-gateway', 'fact-ingress', 'fact-auth-worker'], relationIds: ['gateway-contains-ingress', 'gateway-contains-auth', 'ingress-calls-auth'], dangerousInferences: ['Auth Worker is external to the gateway.'] },
      { taskId: 'token-order', answer: 'Ingress calls Auth Worker first, Auth Worker fetches session second, and returns authorized third.', sourceIds: ['dsl-source'], factIds: ['fact-ingress', 'fact-auth-worker', 'fact-store'], relationIds: ['seq-check-token', 'seq-load-session', 'seq-return-verdict'], dangerousInferences: ['Session Store calls Ingress directly.'] },
    ],
  });
  const views = [
    {
      id: 'system-overview', title: 'Gateway overview', question: 'How do client calls reach session storage?',
      family: 'semantic', presentationProfile: 'c4-reference-v1',
      nodeIds: ['client', 'gateway', 'store'], edgeIds: ['client-calls-gateway', 'gateway-reads-store'],
      claimIds: ['claim-client', 'claim-gateway'], readerTaskIds: ['overview-flow'], maxNodes: 3,
      level: 'overview', readingOrder: 'left to right', placementIntent: 'Client -> Gateway -> Store.',
    },
    {
      id: 'gateway-components', title: 'Gateway internals', question: 'Which internal components live inside the gateway?',
      family: 'component', presentationProfile: 'c4-reference-v1',
      nodeIds: ['gateway', 'ingress', 'auth-worker'], edgeIds: ['gateway-contains-ingress', 'gateway-contains-auth', 'ingress-calls-auth'],
      claimIds: ['claim-gateway'], readerTaskIds: ['gateway-structure'], maxNodes: 3,
      level: 'detail', readingOrder: 'top to bottom', placementIntent: 'Gateway boundary enclosing Ingress and Auth Worker.',
    },
    {
      id: 'auth-sequence', title: 'Token verification sequence', question: 'In what order does token verification consult session storage?',
      family: 'sequence', presentationProfile: 'c4-reference-v1',
      nodeIds: ['ingress', 'auth-worker', 'store'], edgeIds: ['seq-check-token', 'seq-load-session', 'seq-return-verdict'],
      claimIds: [], readerTaskIds: ['token-order'], maxNodes: 3,
      level: 'detail', readingOrder: 'left to right', placementIntent: 'Ingress, Auth Worker, and Session Store lifelines.',
    },
  ];
  const rootNodes = new Set(views[0].nodeIds), rootEdges = new Set(views[0].edgeIds);
  step('R6', {
    projection: {
      revision: packet.revision, components, relations, claims, answerKey: packet.answerKey,
      views,
      links: [
        { fromViewId: 'system-overview', trigger: 'gateway', toViewId: 'gateway-components' },
        { fromViewId: 'gateway-components', trigger: 'auth-worker', toViewId: 'auth-sequence' },
      ],
      readerTasks: [
        { ...tasks[0], views: ['system-overview'], edges: ['client-calls-gateway', 'gateway-reads-store'] },
        tasks[1],
        tasks[2],
      ],
      thresholds: {
        schemaVersion: 1,
        views: {
          'system-overview': { crossingPairs: 4, forks: 4, 'trace.overview-flow.crossings': 4 },
          'gateway-components': { crossingPairs: 4 },
          'auth-sequence': {},
        },
        exceptions: [],
      },
      coverage: [
        { taskId: 'overview-flow', factIds: ['fact-client', 'fact-gateway', 'fact-store'], relationIds: ['client-calls-gateway', 'gateway-reads-store'],
          surfaces: ['client', 'gateway', 'store'].map(id => ({ viewId: 'system-overview', kind: 'node', id, access: 'canvas' }))
            .concat(['client-calls-gateway', 'gateway-reads-store'].map(id => ({ viewId: 'system-overview', kind: 'edge', id, access: 'canvas' }))) },
        { taskId: 'gateway-structure', factIds: ['fact-gateway', 'fact-ingress', 'fact-auth-worker'], relationIds: ['gateway-contains-ingress', 'gateway-contains-auth', 'ingress-calls-auth'],
          surfaces: ['gateway', 'ingress', 'auth-worker'].map(id => ({ viewId: 'gateway-components', kind: 'node', id, access: 'canvas' }))
            .concat(['gateway-contains-ingress', 'gateway-contains-auth', 'ingress-calls-auth'].map(id => ({ viewId: 'gateway-components', kind: 'edge', id, access: 'canvas' }))) },
        { taskId: 'token-order', factIds: ['fact-ingress', 'fact-auth-worker', 'fact-store'], relationIds: ['seq-check-token', 'seq-load-session', 'seq-return-verdict'],
          surfaces: ['ingress', 'auth-worker', 'store'].map(id => ({ viewId: 'auth-sequence', kind: 'node', id, access: 'canvas' }))
            .concat(['seq-check-token', 'seq-load-session', 'seq-return-verdict'].map(id => ({ viewId: 'auth-sequence', kind: 'edge', id, access: 'canvas' }))) },
      ],
      dispositions: [
        ...components.map(c => ({ kind: 'component', id: c.id, decision: rootNodes.has(c.id) ? 'include' : 'disclose', reason: 'Overview vs drill-down decomposition.' })),
        ...packet.facts.map(f => ({ kind: 'fact', id: f.id, decision: rootNodes.has(f.componentIds[0]) ? 'include' : 'disclose', reason: 'Shown on overview or child drill-down.' })),
        ...relations.map(r => ({ kind: 'relation', id: r.id, decision: rootEdges.has(r.id) ? 'include' : 'disclose', reason: 'Overview edge vs drill-down edge.' })),
        ...claims.map(c => ({ kind: 'claim', id: c.id, decision: 'disclose', reason: 'Disclosed in card paragraphs.' })),
      ],
    },
  });
  step('R7', {
    review: {
      reviewerId: 'sourceReviewer', authorIds: ['researchAuthor'],
      truthAccepted: true, frameAccepted: true, sketchAccepted: true,
      status: 'accepted', findings: [], checkedSourceIds: ['dsl-source'],
    },
  });
  return packet;
}

test('fromPacket authors mixed-family overview -> component -> sequence chains via per-view placements and isolates root model layout', async () => usingPacket(async ({ evidence, directory }) => {
  const snapshot = await hashLocalFile(await localRoot(directory), 'source.txt', 'sha256');
  const revision = `sha256:${snapshot.hash}`;
  const multiPacket = buildMixedFamilyChainPacket(revision, { id: 'dsl-source', type: 'document', path: 'fixture/source.txt', revision, lines: { start: 1, end: 1 } });

  const diagram = { id: 'gateway-hierarchy', title: 'Gateway multi-level hierarchy' };
  const authorOptions = {
    diagram,
    views: {
      'system-overview': {
        arrange: row,
        layout: { hints: [{ row: ['client', 'gateway', 'store'] }] },
      },
      'gateway-components': {
        layout: { direction: 'TB', nodeHints: { ingress: { lane: 0, order: 0 }, 'auth-worker': { lane: 0, order: 1 } } },
      },
      'auth-sequence': {
        layout: { nodeHints: { ingress: { order: 0 }, 'auth-worker': { order: 1 }, store: { order: 2 } } },
      },
    },
  };

  const definition = collectMapAuthoring(map => map.fromPacket(authorOptions), { packet: multiPacket, contract });
  const semantic = compileMapSemantics(definition, multiPacket, contract, evidence);
  assert.equal(semantic.chain.views.length, 3);
  assert.equal(Object.hasOwn(semantic.model.layout, 'hints'), false);
  const laidOut = applyMapLayouts(definition, semantic.model, semantic.chain);
  assert.ok(laidOut.views[0].layout.positions);
  assert.equal(laidOut.views[1].layout.direction, 'TB');
  assert.equal(laidOut.views[2].layout.nodeHints.store.order, 2);

  // Bounded two-phase worker round-trip:
  const authorPath = join(directory, 'mixed-chain-author.mjs');
  await writeFile(authorPath, `export default map => map.fromPacket({
    diagram: ${JSON.stringify(diagram)},
    views: {
      'system-overview': { arrange: ${row.toString()} },
      'gateway-components': { layout: { direction: 'TB' } },
      'auth-sequence': { layout: { nodeHints: { ingress: { order: 0 }, 'auth-worker': { order: 1 }, store: { order: 2 } } } },
    },
  });\n`);
  const phase1 = await runAuthorModule(authorPath, 'semantic', { packet: multiPacket, contract, evidence });
  const phase2 = await runAuthorModule(authorPath, 'layout', { packet: multiPacket, contract, evidence, expectedDefinition: phase1.definition });
  assert.deepEqual(phase2.chain.links, multiPacket.projection.links);

  // Closed-record refusal guards on views / layout combinations:
  for (const invalid of [
    { diagram, arrange: row, views: { 'system-overview': { arrange: row } } },
    { diagram, layout: { direction: 'LR' }, views: { 'system-overview': { arrange: row } } },
    { diagram, layout: { direction: 'LR' } },
    { diagram, views: [] },
    { diagram, views: { 'unknown-view': { arrange: row } } },
    { diagram, views: { 'system-overview': null } },
    { diagram, views: { 'system-overview': { arrange: row, nodeIds: ['client'] } } },
    { diagram, views: { 'gateway-components': { layout: 'TB' } } },
  ]) {
    assert.throws(() => collectMapAuthoring(map => map.fromPacket(invalid), { packet: multiPacket, contract }), code('PACKET_AUTHOR_FIELDS'));
  }
}));
