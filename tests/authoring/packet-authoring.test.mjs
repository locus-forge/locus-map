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
    { diagram: { get id() { reads++; return 'foreign'; }, title: 'Metadata' }, arrange: row },
  ]) assert.throws(() => collectMapAuthoring(map => map.fromPacket(value), { packet, contract }), code('NON_JSON_DECLARATION'));
  assert.equal(reads, 0);
}));
