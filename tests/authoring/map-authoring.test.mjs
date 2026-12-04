import { repositoryEnv } from '../helpers/repository-env.mjs';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import test from 'node:test';
import { applyMapLayouts, assertSameAuthoringSnapshot, authoringSnapshot, collectMapAuthoring, compileMapSemantics } from '../../src/authoring/mapAuthoring.js';
import { runAuthorModule } from '../../src/authoring/moduleRunner.mjs';
import { materializeSourceEvidence } from '../../src/authoring/sourceEvidence.mjs';
import { buildAcceptedPacket, overviewAuthor, fixtureRevision } from '../research/fixtures.mjs';

const contract = JSON.parse(await readFile(new URL('../../skills/locus-map-research/references/stages.json', import.meta.url), 'utf8'));
const revision = fixtureRevision;
const root = new URL('../../', import.meta.url).pathname;
const exec = promisify(execFile);

test('a long verbatim request survives research and semantic compilation unchanged', async () => {
  const verbatim = 'Построй полную компонентную карту и сохрани исходный запрос.\n'.repeat(350);
  const packet = buildAcceptedPacket(contract, revision, { verbatim });
  const evidence = await materializeSourceEvidence(packet.sources, { repositories: { 'https://github.com/locus-forge/locus-map': { root } } });
  const compiled = compileMapSemantics(collectMapAuthoring(overviewAuthor), packet, contract, evidence);
  assert.equal(compiled.chain.question, verbatim);
});

test('one Map author source compiles accepted packet semantics before any layout callback', async () => {
  const packet = buildAcceptedPacket(contract, revision);
  const evidence = await materializeSourceEvidence(packet.sources, { repositories: { 'https://github.com/locus-forge/locus-map': { root } } });
  let arranged = false;
  const definition = collectMapAuthoring(map => {
    overviewAuthor({ ...map, view(value) { map.view({ ...value, arrange(input) { arranged = true; return value.arrange(input); } }); } });
  });
  const semantic = compileMapSemantics(definition, packet, contract, evidence);
  assert.equal(arranged, false, 'semantic admission invoked layout early');
  assert.equal(semantic.model.nodes.length, 4);
  assert.equal(semantic.chain.views.every(view => view.layout === undefined), true);
  const chain = applyMapLayouts(definition, semantic.model, semantic.chain);
  assert.equal(arranged, true);
  assert.equal(chain.views.every(view => Object.keys(view.layout.positions).length === view.nodeIds.length), true);
});

test('source materialization derives the existing Git blob identity', async () => {
  const packet = buildAcceptedPacket(contract, revision);
  const evidence = await materializeSourceEvidence(packet.sources, { repositories: { 'https://github.com/locus-forge/locus-map': { root } } });
  assert.equal(evidence['dsl-source'].source.contentHash, 'git-sha1:df98452df0285d9fcdb061ee8daaa52817392a53');
  assert.equal(evidence['dsl-source'].freshness.status, 'unknown');
});

test('source materialization refuses local bytes falsely cited as committed HEAD', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lm47-source-dirty-'));
  try {
    const env = repositoryEnv();
    await exec('git', ['init', '-q'], { cwd: directory, env });
    await exec('git', ['config', 'user.email', 'test@example.com'], { cwd: directory, env });
    await exec('git', ['config', 'user.name', 'Test'], { cwd: directory, env });
    await writeFile(join(directory, 'source.js'), 'export const value = 1;\n');
    await exec('git', ['add', 'source.js'], { cwd: directory, env });
    await exec('git', ['commit', '-qm', 'fixture'], { cwd: directory, env });
    const { stdout } = await exec('git', ['rev-parse', 'HEAD'], { cwd: directory, env });
    await writeFile(join(directory, 'source.js'), 'export const value = 2;\n');
    const sources = [{ id: 'source', type: 'repository', repository: 'https://example.com/team/repo', revision: stdout.trim(), path: 'source.js', lines: { start: 1, end: 1 } }];
    await assert.rejects(() => materializeSourceEvidence(sources, { repositories: { 'https://example.com/team/repo': { root: directory } } }), error => error.diagnostics?.[0]?.code === 'DIRTY_CITED_PATH');
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('source materialization refuses a missing Git blob and a missing document snapshot', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lm47-source-missing-'));
  try {
    const env = repositoryEnv();
    await exec('git', ['init', '-q'], { cwd: directory, env });
    await exec('git', ['config', 'user.email', 'test@example.com'], { cwd: directory, env });
    await exec('git', ['config', 'user.name', 'Test'], { cwd: directory, env });
    await writeFile(join(directory, 'present.js'), 'export const value = 1;\n');
    await exec('git', ['add', 'present.js'], { cwd: directory, env });
    await exec('git', ['commit', '-qm', 'fixture'], { cwd: directory, env });
    const { stdout } = await exec('git', ['rev-parse', 'HEAD'], { cwd: directory, env });
    const repositorySource = [{ id: 'missing', type: 'repository', repository: 'https://example.com/team/repo', revision: stdout.trim(), path: 'missing.js', lines: { start: 1, end: 1 } }];
    await assert.rejects(() => materializeSourceEvidence(repositorySource, { repositories: { 'https://example.com/team/repo': { root: directory } } }), error => error.diagnostics?.[0]?.code === 'SOURCE_BLOB_REQUIRED');
    const documentSource = [{ id: 'document', type: 'document', path: 'snapshots/missing.md', lines: { start: 1, end: 1 } }];
    await assert.rejects(() => materializeSourceEvidence(documentSource, { documents: { 'snapshots/missing.md': { root: directory, path: 'missing.md' } } }), error => error.diagnostics?.[0]?.code === 'DOCUMENT_SNAPSHOT_REQUIRED');
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('condition, evidence, claim, view, and packet ID drift fail at the author boundary', async () => {
  const packet = buildAcceptedPacket(contract, revision);
  const evidence = await materializeSourceEvidence(packet.sources, { repositories: { 'https://github.com/locus-forge/locus-map': { root } } });
  for (const mutate of [
    definition => { definition.edges[1].condition = 'a narrower guard'; },
    definition => { definition.nodes[0].evidence = []; },
    definition => { definition.claims[0].statement = 'A different claim.'; },
    definition => { definition.views[0].nodeIds.pop(); },
  ]) {
    const definition = collectMapAuthoring(overviewAuthor); mutate(definition);
    assert.throws(() => compileMapSemantics(definition, packet, contract, evidence), error => error.code === 'MAP_AUTHORING_FAILED');
  }
});

test('unsupported relation meaning is refused instead of being dropped from the persisted model', async () => {
  const packet = buildAcceptedPacket(contract, revision);
  packet.relations[1] = { ...packet.relations[1], alternative: 'Return for correction', owner: 'research', data: 'accepted facts' };
  const evidence = await materializeSourceEvidence(packet.sources, { repositories: { 'https://github.com/locus-forge/locus-map': { root } } });
  assert.throws(() => compileMapSemantics(collectMapAuthoring(overviewAuthor), packet, contract, evidence), error => error.diagnostics?.some(item => item.code === 'UNSUPPORTED_RELATION_SEMANTICS'));
});

test('the .mjs module runs in bounded semantic and layout child processes with the same declarations', async () => {
  const packet = buildAcceptedPacket(contract, revision);
  const evidence = await materializeSourceEvidence(packet.sources, { repositories: { 'https://github.com/locus-forge/locus-map': { root } } });
  const authorPath = new URL('../fixtures/authoring/map.mjs', import.meta.url).pathname;
  const semantic = await runAuthorModule(authorPath, 'semantic', { packet, contract, evidence });
  assert.equal(semantic.chain.views.every(view => view.layout === undefined), true);
  const layout = await runAuthorModule(authorPath, 'layout', { packet, contract, evidence, expectedDefinition: semantic.definition });
  assert.deepEqual(authoringSnapshot(collectMapAuthoring(overviewAuthor)), semantic.definition);
  assert.equal(layout.chain.views.every(view => view.layout?.positions), true);
});

test('semantic declarations changing between phases are refused explicitly', () => {
  const expected = authoringSnapshot(collectMapAuthoring(overviewAuthor));
  const changed = structuredClone(expected);
  changed.diagram.title = 'Changed after semantic admission';
  assert.throws(() => assertSameAuthoringSnapshot(changed, expected), error => error.diagnostics?.[0]?.code === 'AUTHOR_CHANGED_BETWEEN_PHASES');
});

test('the author wall-clock limit kills an orphan that keeps inherited output open', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'lm47-author-timeout-'));
  const path = join(directory, 'author.mjs');
  try {
    await writeFile(path, "import { spawn } from 'node:child_process'; spawn(process.execPath, ['-e', 'setTimeout(() => {}, 3000)'], { stdio: ['ignore', 'inherit', 'inherit'] }); export default function author() {}\n");
    const started = Date.now();
    await assert.rejects(() => runAuthorModule(path, 'semantic', {}, { timeoutMs: 100 }), error => error.diagnostics?.[0]?.code === 'AUTHOR_TIMEOUT');
    assert.ok(Date.now() - started < 1000);
  } finally { await rm(directory, { recursive: true, force: true }); }
});


test('authoring carries accepted relationship body exactly and refuses body-only drift', async () => {
  const { relationshipBody } = await import('../fixtures/relationship-body.mjs');
  const packet = buildAcceptedPacket(contract, revision, { relationshipBody });
  const evidence = await materializeSourceEvidence(packet.sources, { repositories: { 'https://github.com/locus-forge/locus-map': { root } } });
  const definition = collectMapAuthoring(overviewAuthor);
  definition.edges[0].body = relationshipBody;
  const compiled = compileMapSemantics(definition, packet, contract, evidence);
  assert.equal(compiled.model.edges[0].body, relationshipBody);
  definition.edges[0].body += '\n\nUnaccepted detail.';
  assert.throws(() => compileMapSemantics(definition, packet, contract, evidence), error => error.diagnostics?.some(row => row.code === 'EDGE_PACKET_DRIFT'));
});
