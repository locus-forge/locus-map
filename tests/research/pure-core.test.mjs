import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { admitResearchStage, researchStageInputs, validateResearchContract } from '../../src/research/contract.js';
import { readResearchBody, renderResearchModule } from '../../scripts/lib/workflow/source-bodies.mjs';
import { buildAcceptedPacket, researchPayload, fixtureRevision } from './fixtures.mjs';
import { installDrawSourceFixture } from '../helpers/installed-draw-source.mjs';
const contract = JSON.parse(await readFile(new URL('../../skills/locus-map-research/references/stages.json', import.meta.url), 'utf8'));
const packet = buildAcceptedPacket(contract, fixtureRevision);
function before(stage) {
  const index = Number(stage.slice(1));
  const value = structuredClone(packet);
  value.completedStages = value.completedStages.slice(0, index);
  value.attempts = value.attempts.slice(0, index);
  return value;
}
function admit(stage, payload, source = before(stage), rules = contract) {
  return admitResearchStage(rules, source, { schemaVersion: 2, contractVersion: 2, stageId: stage,
    attempt: 1, inputs: researchStageInputs(source, stage), status: 'accepted', payload, gaps: [] });
}
function graph(count, edges) {
  const views = Array.from({ length: count }, (_, i) => ({ ...structuredClone(packet.projection.views[0]), id: `v${i}`,
    nodeIds: packet.components.map(x => x.id), edgeIds: packet.relations.map(x => x.id),
    claimIds: packet.projection.claims.map(x => x.id), readerTaskIds: packet.readerTasks.map(x => x.id), maxNodes: packet.components.length }));
  return { projection: { ...structuredClone(packet.projection), views,
    links: edges.map(([a, b, trigger = packet.components[0].id]) => ({ fromViewId: `v${a}`, toViewId: `v${b}`, trigger })),
    readerTasks: packet.projection.readerTasks.map(task => task.kind === 'trace' ? { ...task, views: views.map(x => x.id) } : task),
    thresholds: { schemaVersion: 1, views: Object.fromEntries(views.map(x => [x.id, { crossingPairs: 20 }])), exceptions: [] },
    coverage: packet.projection.coverage.map(row => ({ ...row, surfaces: row.surfaces.map(surface => ({ ...surface, viewId: 'v0' })) })),
  } };
}
test('Node export wrapper contains the complete authoritative admission body unchanged', async () => {
  assert.equal(await readFile(new URL('../../src/research/contract.js', import.meta.url), 'utf8'), renderResearchModule(await readResearchBody()));
});
test('stable kind identifiers preserve ASCII alphabet and 128/129 boundaries', () => {
  for (const [value, valid] of [['a', true], ['A0._:-', true], ['a'.repeat(128), true], ['a'.repeat(129), false], ['_a', false], ['a/b', false], ['a\n', false], ['é', false], ['', false]]) {
    const components = structuredClone(packet.components); components[0].kind = value;
    const result = admit('R2', { components });
    assert.equal(result.diagnostics.some(x => x.code === 'INVALID_STABLE_ID'), !valid, JSON.stringify(value));
  }
});
test('view reachability handles chains, cycles, diamonds, disconnected views and maximum view count', () => {
  for (const [count, edges, accepted] of [[2, [[0, 1]], true], [4, [[0, 1], [1, 2], [2, 3], [3, 0]], false],
    [4, [[0, 1], [0, 2, packet.components[1].id], [1, 3], [2, 3]], true], [4, [[0, 1], [1, 2]], false],
    [contract.limits.maxViews, Array.from({ length: contract.limits.maxViews - 1 }, (_, i) => [i, i + 1]), true]]) {
    const result = admit('R6', graph(count, edges));
    assert.equal(result.accepted, accepted, JSON.stringify(result.diagnostics));
    if (!accepted) assert.ok(result.diagnostics.some(x => ['UNREACHABLE_VIEW', 'LINK_CYCLE'].includes(x.code)));
  }
});
test('duplicate sequence order, link trigger and valid threshold exception remain refusals', () => {
  const relations = packet.relations.map(row => ({ ...row, kind: 'sequence', order: 1 }));
  assert.ok(admit('R5', { relations, claims: packet.claims, answerKey: packet.answerKey }).diagnostics.some(x => x.code === 'INVALID_SEQUENCE_ORDER' && x.message.includes('unique')));
  const validSeqRelations = packet.relations.map((row, index) => ({
    ...row,
    kind: 'sequence',
    order: index + 1,
    messageKind: index === packet.relations.length - 1 ? 'return' : index === 0 ? 'call' : 'async',
  }));
  assert.equal(admit('R5', { relations: validSeqRelations, claims: packet.claims, answerKey: packet.answerKey }).accepted, true);
  const badEnum = structuredClone(validSeqRelations);
  badEnum[0].messageKind = 'signal';
  assert.ok(admit('R5', { relations: badEnum, claims: packet.claims, answerKey: packet.answerKey }).diagnostics.some(x => x.code === 'INVALID_SEQUENCE_MESSAGE_KIND'));
  const nonSeqWithKind = structuredClone(packet.relations);
  nonSeqWithKind[0].messageKind = 'return';
  assert.ok(admit('R5', { relations: nonSeqWithKind, claims: packet.claims, answerKey: packet.answerKey }).diagnostics.some(x => x.code === 'INVALID_SEQUENCE_MESSAGE_KIND'));
  const payload = graph(2, [[0, 1], [0, 1]]);
  assert.ok(admit('R6', payload).diagnostics.some(x => x.code === 'DUPLICATE_LINK_TRIGGER'));
  payload.projection.links.pop();
  const exception = { view: 'v0', edge: packet.relations[0].id, metric: 'crossingPairs', limit: 20, reason: 'Explicit reviewed exception' };
  payload.projection.thresholds.exceptions = [{ ...exception, extra: true }, exception, { ...exception }];
  const diagnostics = admit('R6', payload).diagnostics;
  assert.equal(diagnostics.filter(x => x.code === 'DUPLICATE_THRESHOLD_EXCEPTION').length, 1);
  assert.equal(diagnostics.find(x => x.code === 'DUPLICATE_THRESHOLD_EXCEPTION').path, '/payload/thresholds/exceptions/2');
});
test('packet byte-character limit admits the exact boundary and refuses one character less', () => {
  const source = before('R7'), payload = researchPayload(packet, 'R7');
  const accepted = admit('R7', payload, source);
  assert.equal(accepted.accepted, true);
  const size = JSON.stringify(accepted.packet).length;
  for (const delta of [-1, 0, 1]) {
    const rules = structuredClone(contract); rules.limits.maxSerializedCharacters = size + delta;
    const result = admit('R7', payload, source, rules);
    assert.equal(result.accepted, delta >= 0);
    if (delta < 0) assert.deepEqual(result.diagnostics.map(x => x.code), ['PACKET_LIMIT']);
  }
});
test('malformed values which previously threw cannot become an accepted packet', () => {
  const components = structuredClone(packet.components); components[0].sourceIds = 42;
  assert.equal(admit('R2', { components }).accepted, false);
});

test('sparse contract stage slots retain both ordering and INVALID_STAGE diagnostics', () => {
  const rules = structuredClone(contract); delete rules.stages[2];
  assert.deepEqual(validateResearchContract(rules).diagnostics.map(x => x.code), ['INVALID_STAGE_ORDER', 'INVALID_STAGE']);
});
test('merging an admitted result preserves caller-visible packet key order and JSON order', () => {
  const source = before('R7');
  const reversed = Object.fromEntries(Object.entries(source).reverse());
  const result = admit('R7', researchPayload(packet, 'R7'), reversed);
  assert.equal(result.accepted, true);
  assert.deepEqual(Object.keys(result.packet), Object.keys(reversed));
  assert.ok(JSON.stringify(result.packet).startsWith('{"completedStages":'));
});

test('research-only generator works without unrelated route policy files', async () => {
  const { mkdtemp, mkdir, cp, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { resolve } = await import('node:path');
  const { promisify } = await import('node:util');
  const { execFile } = await import('node:child_process');
  const dir = await mkdtemp(resolve(tmpdir(), 'map-research-only-'));
  try {
    await installDrawSourceFixture(dir);
    for (const name of ['package.json', 'src/contract/presentationProfile.js', 'src/contract/archimateNotation.js', 'src/contract/c4VisualContract.js', 'src/contract/diagramType.js', 'src/contract/adrs.js', 'src/contract/safety.js', 'src/contract/relationshipBody.js', 'src/research/admission-body.js', 'src/research/schemas.mjs', 'src/research/generate-pi-admission.mjs', 'scripts/lib/workflow/source-bodies.mjs', 'skills/locus-map-research/references/stages.json']) {
      await mkdir(resolve(dir, name, '..'), { recursive: true });
      await cp(new URL('../../' + name, import.meta.url), resolve(dir, name));
    }
    await promisify(execFile)(process.execPath, ['src/research/generate-pi-admission.mjs', '--out', resolve(dir, 'admission.workflow.mjs')], { cwd: dir });
    await promisify(execFile)(process.execPath, ['--check', resolve(dir, 'admission.workflow.mjs')]);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('R6 projection views admit optional valid diagramType and reject invalid diagramType identifiers', () => {
  for (const [value, valid] of [
    ['c4-component', true],
    ['decision-tree', true],
    ['Data Flow 1.0:v2/a_b-c', true],
    ['a'.repeat(64), true],
    ['a'.repeat(65), false],
    ['', false],
    [' c4', false],
    ['c4 ', false],
    ['_c4', false],
    ['__proto__', false],
    ['constructor', false],
    ['prototype', false],
    ['<bad>', false],
    ['c4\nline', false],
    [null, false],
    [42, false],
  ]) {
    const payload = graph(1, []);
    payload.projection.views[0].diagramType = value;
    const result = admit('R6', payload);
    assert.equal(result.accepted, valid, JSON.stringify({ value, diagnostics: result.diagnostics }));
    if (!valid) {
      assert.equal(
        result.diagnostics.some(item => item.code === 'INVALID_DIAGRAM_TYPE' && item.path === '/payload/views/v0/diagramType'),
        true,
        JSON.stringify(result.diagnostics),
      );
    }
  }
});

test('R6 projection components admit optional coverage and author-facing adrs and reject forged fileId or invalid fields', () => {
  const validPayload = graph(1, []);
  validPayload.projection.components[0].coverage = ['Auth token verification', 'Rate limiting'];
  validPayload.projection.components[0].adrs = [
    {
      id: 'ADR-007',
      title: 'Verify JWTs at gateway boundary',
      status: 'accepted',
      summary: 'Reject expired tokens before downstream fanout.',
      covers: 'Edge request validation',
      sourcePath: 'docs/adr/ADR-007.md',
    },
    {
      id: 'ADR-003',
      title: 'Legacy session cookies',
      status: 'superseded',
      supersededBy: 'ADR-007',
    },
  ];
  const admitted = admit('R6', validPayload);
  assert.equal(admitted.accepted, true, JSON.stringify(admitted.diagnostics));

  const forgedFileId = graph(1, []);
  forgedFileId.projection.components[0].adrs = [
    { id: 'ADR-007', title: 'Forged binding', status: 'accepted', fileId: 'adr-1' },
  ];
  const forgedResult = admit('R6', forgedFileId);
  assert.equal(forgedResult.accepted, false);
  assert.ok(forgedResult.diagnostics.some(item => item.code === 'UNKNOWN_FIELD' && item.path.endsWith('/adrs/0/fileId')));

  const invalidStatus = graph(1, []);
  invalidStatus.projection.components[0].coverage = '<script>x</script>';
  invalidStatus.projection.components[0].adrs = [
    { id: 'ADR-007', title: 'Bad status', status: 'approved', sourcePath: '../secret.md' },
  ];
  const badResult = admit('R6', invalidStatus);
  assert.equal(badResult.accepted, false);
  assert.ok(badResult.diagnostics.some(item => item.code === 'INVALID_TEXT' && item.path.endsWith('/coverage')));
  assert.ok(badResult.diagnostics.some(item => item.code === 'INVALID_VALUE' && item.path.endsWith('/adrs/0/status')));
  assert.ok(badResult.diagnostics.some(item => item.code === 'UNSAFE_PATH' && item.path.endsWith('/adrs/0/sourcePath')));

  const sparseBalanced = graph(1, []);
  const sparseCoverage = [];
  sparseCoverage[1] = 'Balanced hole';
  sparseCoverage.extra = 1;
  sparseBalanced.projection.components[0].coverage = sparseCoverage;
  const sparseAdrs = [];
  sparseAdrs[1] = { id: 'ADR-007', title: 'Balanced hole', status: 'accepted' };
  sparseAdrs.extra = 1;
  sparseBalanced.projection.components[0].adrs = sparseAdrs;
  const sparseResult = admit('R6', sparseBalanced);
  assert.equal(sparseResult.accepted, false);
  assert.ok(sparseResult.diagnostics.some(item => item.code === 'INVALID_TYPE' && item.path.endsWith('/coverage')));
  assert.ok(sparseResult.diagnostics.some(item => item.code === 'INVALID_TYPE' && item.path.endsWith('/adrs')));

  const denseExtended = graph(1, []);
  const extendedCoverage = ['Valid item'];
  extendedCoverage.extra = 1;
  denseExtended.projection.components[0].coverage = extendedCoverage;
  const extendedAdrs = [{ id: 'ADR-007', title: 'Extended', status: 'accepted' }];
  extendedAdrs.extra = 1;
  denseExtended.projection.components[0].adrs = extendedAdrs;
  const extendedResult = admit('R6', denseExtended);
  assert.equal(extendedResult.accepted, false);
  assert.ok(extendedResult.diagnostics.some(item => item.code === 'INVALID_TYPE' && item.path.endsWith('/coverage')));
  assert.ok(extendedResult.diagnostics.some(item => item.code === 'INVALID_TYPE' && item.path.endsWith('/adrs')));
});
