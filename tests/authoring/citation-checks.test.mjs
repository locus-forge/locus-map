import { repositoryEnv } from '../helpers/repository-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { checkCitationRanges, validateCitationBindings } from '../../src/authoring/citationChecks.mjs';
import { materializeSourceEvidence, readSourceObservation } from '../../src/authoring/sourceEvidence.mjs';
import { buildDiagram } from '../../src/authoring/buildDiagram.mjs';
import { resolveBrowserExecutable } from '../../src/authoring/browserExecutable.mjs';
import { buildMap } from '../../src/authoring/buildMap.mjs';
import { compileDiagramSource } from '../../src/authoring/diagramSource.js';
import { buildAcceptedPacket } from '../research/fixtures.mjs';

const exec = promisify(execFile);
const productRoot = new URL('../../', import.meta.url).pathname;
const identity = 'https://example.org/map';
const code = error => error.diagnostics?.[0]?.code ?? error.code;
const fixture = JSON.parse(await readFile(new URL('../fixtures/authoring/diagram-source-a.map.json', import.meta.url), 'utf8'));
const contract = JSON.parse(await readFile(new URL('../../skills/locus-map-research/references/stages.json', import.meta.url), 'utf8'));

async function repository(t, contents = {}) {
  const root = await mkdtemp(join(tmpdir(), 'lm58-ranges-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const env = repositoryEnv();
  const git = async (...args) => (await exec('git', args, { cwd: root, env })).stdout.trim();
  await git('init', '-q');
  await git('config', 'user.name', 'Range fixture');
  await git('config', 'user.email', 'range@example.invalid');
  await git('config', 'core.autocrlf', 'false');
  for (const [path, text] of Object.entries(contents)) await writeFile(join(root, path), text);
  await git('add', '.');
  await git('commit', '--allow-empty', '-qm', 'Range fixtures');
  const revision = await git('rev-parse', 'HEAD');
  return { type: 'repository', identity, root, revision, path: '' };
}

const parts = citation => {
  const [, path, start, end] = citation.match(/^(.*?)(?::(\d+)(?:-(\d+))?)?$/u);
  return { path, lines: start === undefined ? undefined : { start: Number(start), end: Number(end ?? start) } };
};
const sourceFor = (binding, citation) => ({
  id: 'dsl-source', type: binding.type, ...(binding.type === 'repository' ? { repository: binding.identity } : {}),
  revision: binding.revision, ...parts(citation),
});
const researchBindings = binding => binding.type === 'repository'
  ? { repositories: { [binding.identity]: { root: binding.root } } }
  : { documents: { [binding.identity]: { root: binding.root, path: binding.path, revision: binding.revision } } };
const diagram = citations => ({ ...fixture, nodes: [{ ...fixture.nodes[0], label: 'A false claim', sources: citations }] });

test('both paths check committed lines, newline variants, refusals and all continuation pages', async t => {
  const binding = await repository(t, {
    'lf.txt': 'first\nlast\n', 'crlf.txt': 'first\r\nlast\r\n', 'no-final.txt': 'first\nlast', 'empty.txt': '',
    'many.txt': Array.from({ length: 250 }, (_, i) => `line ${i + 1}`).join('\n'),
    'dense.txt': 'row\n'.repeat(50_000),
    'late-limit.txt': 'short\n'.repeat(200) + 'x'.repeat(16384),
    'large.txt': 'x'.repeat(8 * 1024 * 1024 + 1), 'binary.txt': Buffer.from([0xc3, 0x28]),
  });
  // Existing excerpt consumers require a real range on every successful observation.
  await assert.rejects(readSourceObservation([binding], [], { kind: 'excerpt', scopeIndex: 0, path: 'empty.txt', start: 1, end: null }), error => code(error) === 'SOURCE_RANGE');
  const cases = [
    ...['lf.txt', 'crlf.txt', 'no-final.txt'].flatMap(path => [
      [path + ':1', 'valid', 'SOURCE_RANGE_VALID'], [path + ':2', 'valid', 'SOURCE_RANGE_VALID'],
      [path + ':3', 'invalid', 'SOURCE_RANGE'], [path, 'valid', 'SOURCE_FILE_AVAILABLE'],
    ]),
    ['empty.txt', 'valid', 'SOURCE_FILE_AVAILABLE'], ['empty.txt:1', 'invalid', 'SOURCE_RANGE'],
    ['missing.txt:1', 'unavailable', 'SOURCE_BLOB_REQUIRED'],
    ['many.txt:1-250', 'valid', 'SOURCE_RANGE_VALID'], ['many.txt:250', 'valid', 'SOURCE_RANGE_VALID'], ['many.txt', 'valid', 'SOURCE_FILE_AVAILABLE'],
    ['dense.txt', 'valid', 'SOURCE_FILE_AVAILABLE'], ['dense.txt:1-50000', 'valid', 'SOURCE_RANGE_VALID'],
    ['late-limit.txt:1-201', 'unavailable', 'SOURCE_LINE_LIMIT'], ['late-limit.txt', 'unavailable', 'SOURCE_LINE_LIMIT'],
    ['large.txt:1', 'unavailable', 'SOURCE_SIZE_LIMIT'], ['binary.txt:1', 'unavailable', 'SOURCE_TEXT_REQUIRED'],
  ];
  for (const [citation, rangeStatus, reasonCode] of cases) await t.test(citation, { timeout: 5000 }, async () => {
    const before = structuredClone(binding);
    const [check] = await checkCitationRanges([citation], { [citation]: binding });
    assert.deepEqual([check.rangeStatus, check.reasonCode, check.meaning], [rangeStatus, reasonCode, 'unverified']);
    assert.equal(check.identity, identity);
    assert.equal(check.revision, binding.revision);
    assert.ok(check.reason);
    assert.deepEqual(binding, before);
    // The research contract requires explicit lines; whole-file citations belong to the direct route.
    if (!parts(citation).lines) return;
    const operation = materializeSourceEvidence([sourceFor(binding, citation)], researchBindings(binding));
    if (rangeStatus === 'valid') assert.equal((await operation)['dsl-source'].state, 'available');
    else await assert.rejects(operation, error => code(error) === reasonCode);
  });
  await t.test('named commit is used despite changed worktree bytes', async () => {
    await writeFile(join(binding.root, 'lf.txt'), 'replacement');
    assert.equal((await checkCitationRanges(['lf.txt:2'], { 'lf.txt:2': binding }))[0].rangeStatus, 'valid');
    await assert.rejects(materializeSourceEvidence([sourceFor(binding, 'lf.txt:2')], researchBindings(binding)), error => code(error) === 'DIRTY_CITED_PATH');
  });
  await t.test('unavailable commit differs from missing file', async () => {
    const absent = { ...binding, revision: '0'.repeat(40) };
    assert.equal((await checkCitationRanges(['lf.txt:1'], { 'lf.txt:1': absent }))[0].reasonCode, 'REVISION_UNAVAILABLE');
    await assert.rejects(materializeSourceEvidence([sourceFor(absent, 'lf.txt:1')], researchBindings(absent)), error => code(error) === 'REVISION_UNAVAILABLE');
  });
  await t.test('missing and partial bindings remain explicit', async () => {
    const citations = ['no-final.txt:1', 'no-final.txt:2'];
    assert.deepEqual((await checkCitationRanges(citations)).map(row => row.rangeStatus), ['unbound', 'unbound']);
    assert.deepEqual((await checkCitationRanges(citations, { [citations[0]]: binding })).map(row => row.rangeStatus), ['valid', 'unbound']);
    await assert.rejects(materializeSourceEvidence([sourceFor(binding, citations[0])], {}), error => code(error) === 'REPOSITORY_BINDING_REQUIRED');
  });
  await t.test('a well-formed binding key that the diagram does not cite is refused', async () => {
    const citations = ['no-final.txt:1', 'no-final.txt:2'];
    for (const bindings of [{ 'no-final.txt:3': binding }, { [citations[0]]: binding, 'no-final.txt:9': binding }, { 'no-fnal.txt:1': binding }]) {
      await assert.rejects(checkCitationRanges(citations, bindings), error => code(error) === 'INVALID_CITATION_BINDINGS' && /no source of this diagram cites/.test(error.diagnostics[0].message));
    }
    await assert.rejects(checkCitationRanges([], { [citations[0]]: binding }), error => code(error) === 'INVALID_CITATION_BINDINGS');
  });
});

test('identical paths in two repositories use only the explicitly selected root', async t => {
  const one = await repository(t, { 'same.txt': 'one\n' });
  const two = { ...await repository(t, { 'same.txt': 'one\ntwo\n' }), identity: 'https://example.org/other' };
  for (const binding of [one, two]) {
    const [check] = await checkCitationRanges(['same.txt:2'], { 'same.txt:2': binding });
    assert.equal(check.rangeStatus, binding === one ? 'invalid' : 'valid');
    assert.equal(check.identity, binding.identity);
    const operation = materializeSourceEvidence([sourceFor(binding, 'same.txt:2')], researchBindings(binding));
    if (binding === one) await assert.rejects(operation, error => code(error) === 'SOURCE_RANGE');
    else assert.equal((await operation)['dsl-source'].source.repository, two.identity);
  }
});

test('document bindings retain snapshot identity, range and refusal semantics', async t => {
  const root = await mkdtemp(join(tmpdir(), 'lm58-document-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const text = 'first\r\nlast';
  const binding = { type: 'document', identity: 'manual.txt', root, path: 'copy.txt', revision: 'sha256:' + createHash('sha256').update(text).digest('hex') };
  await writeFile(join(root, binding.path), text);
  for (const [citation, status] of [['manual.txt:1', 'valid'], ['manual.txt:2', 'valid'], ['manual.txt:3', 'invalid'], ['manual.txt', 'valid']]) {
    assert.equal((await checkCitationRanges([citation], { [citation]: binding }))[0].rangeStatus, status);
    if (!parts(citation).lines) continue;
    const operation = materializeSourceEvidence([sourceFor(binding, citation)], researchBindings(binding));
    if (status === 'valid') assert.equal((await operation)['dsl-source'].state, 'available');
    else await assert.rejects(operation, error => code(error) === 'SOURCE_RANGE');
  }
  const extraFields = researchBindings(binding);
  Object.assign(extraFields.documents[binding.identity], { type: 'repository', identity: 'https://example.org/unrelated' });
  await assert.rejects(materializeSourceEvidence([sourceFor(binding, 'manual.txt:3')], extraFields), error => code(error) === 'SOURCE_RANGE');
  await assert.rejects(materializeSourceEvidence([sourceFor(binding, 'manual.txt:1')], {}), error => code(error) === 'DOCUMENT_BINDING_REQUIRED');
  await writeFile(join(root, binding.path), 'changed');
  assert.equal((await checkCitationRanges(['manual.txt:1'], { 'manual.txt:1': binding }))[0].reasonCode, 'DOCUMENT_SNAPSHOT_CHANGED');
  await assert.rejects(materializeSourceEvidence([sourceFor(binding, 'manual.txt:1')], researchBindings(binding)), error => code(error) === 'DOCUMENT_SNAPSHOT_CHANGED');
});

test('binding shape is rejected for the entire API mapping before reading sources', async t => {
  const binding = await repository(t, { 'lf.txt': 'first\nlast' });
  for (const citation of ['constructor', 'prototype', '__proto__']) assert.equal(validateCitationBindings({ [citation]: binding })[citation].identity, identity);
  let getterCalled = false;
  const accessor = Object.defineProperty({}, 'lf.txt:1', { enumerable: true, get() { getterCalled = true; return binding; } });
  assert.throws(() => validateCitationBindings(accessor), error => code(error) === 'INVALID_CITATION_BINDINGS');
  assert.equal(getterCalled, false);
  for (const trap of ['getPrototypeOf', 'ownKeys']) assert.throws(() => validateCitationBindings(new Proxy({}, { [trap]() { throw new Error('Rejected trap'); } })), error => code(error) === 'INVALID_CITATION_BINDINGS');
  for (const malformed of [null, [], 'file', { 'lf.txt:1': [] }, { 'lf.txt:1': { ...binding, extra: 1 } },
    { 'lf.txt:1': { ...binding, root: '.' } }, { 'lf.txt:1': { ...binding, revision: 'HEAD' } },
    { 'lf.txt:1': { ...binding, identity: 'https://user:secret@example.org/repo' } },
    { 'lf.txt:1': { ...binding, path: '../outside' } }, { 'lf.txt:1': { ...binding, type: 'other' } },
    { '../outside:1': binding }, { 'lf.txt:1': { ...binding, type: 'document', identity: 'wrong.txt' } }]) {
    assert.throws(() => validateCitationBindings(malformed), error => code(error) === 'INVALID_CITATION_BINDINGS');
  }
  const sourcePath = join(binding.root, 'diagram.map.json'), outputDir = join(binding.root, 'out');
  await writeFile(sourcePath, JSON.stringify(diagram(['lf.txt:1'])));
  let called = false;
  await assert.rejects(buildDiagram({ sourcePath, outputDir, citationBindings: { 'lf.txt:1': binding, 'lf.txt:2': null } }, {
    browserBuilder: async () => { called = true; },
  }), error => code(error) === 'INVALID_CITATION_BINDINGS');
  assert.equal(called, false);
  assert.ok(!(await readdir(binding.root)).includes('out'));
  await assert.rejects(buildDiagram({ sourcePath, outputDir, citationBindings: { 'lf.txt:1': binding, 'lf.txt:2': binding } }, {
    browserBuilder: async () => { called = true; },
  }), error => code(error) === 'INVALID_CITATION_BINDINGS');
  assert.equal(called, false);
  assert.ok(!(await readdir(binding.root)).includes('out'));
});

test('buildDiagram reports citation observations even when the original browser refusal occurs', async t => {
  const binding = await repository(t, { 'lf.txt': 'first\nlast' });
  const sourcePath = join(binding.root, 'diagram.map.json');
  const source = diagram(['lf.txt:1', 'lf.txt:2', 'lf.txt:3', 'missing.txt:1']);
  await writeFile(sourcePath, JSON.stringify(source));
  const before = compileDiagramSource(source);
  for (const bound of [false, true]) {
    const outputDir = join(binding.root, bound ? 'bound' : 'old-call');
    const citationBindings = bound ? Object.fromEntries(source.nodes[0].sources.slice(0, 3).map(citation => [citation, binding])) : undefined;
    await assert.rejects(buildDiagram({ sourcePath, outputDir, citationBindings }, {
      browserResolver: () => resolveBrowserExecutable({ env: {}, platform: 'darwin', home: '/test-home', candidates: [] }),
    }), error => code(error) === 'BROWSER_REQUIRED');
    const report = JSON.parse(await readFile(join(outputDir, 'check.json'), 'utf8'));
    assert.deepEqual(report.citationChecks.map(row => row.rangeStatus), bound ? ['valid', 'valid', 'invalid', 'unbound'] : ['unbound', 'unbound', 'unbound', 'unbound']);
    assert.ok(report.citationChecks.every(row => row.meaning === 'unverified'));
    assert.equal(report.claims, 'unverified');
    assert.deepEqual(compileDiagramSource(source), before);
    assert.deepEqual(before.model.evidence, {});
  }
});

test('source CLI preserves draft stdout/check.json and bundle semantics with optional bindings', async t => {
  const binding = await repository(t, { 'lf.txt': 'first\nlast' });
  const sourcePath = join(binding.root, 'diagram.map.json'), bindingsPath = join(binding.root, 'citations.json');
  await writeFile(sourcePath, JSON.stringify(diagram(['lf.txt:2', 'lf.txt:3'])));
  await writeFile(bindingsPath, JSON.stringify({ 'lf.txt:2': binding }));
  const results = [];
  for (const bound of [false, true]) {
    const outputDir = join(binding.root, bound ? 'bound-cli' : 'unbound-cli');
    const { stdout } = await exec(process.execPath, ['--import', './tests/setup.mjs', '--loader', './tests/helpers/default-routing-loader.mjs',
      'scripts/build-map.mjs', '--source', sourcePath, '--out-dir', outputDir, ...(bound ? ['--citation-bindings', bindingsPath] : [])], { cwd: productRoot, env: repositoryEnv() });
    const result = JSON.parse(stdout), report = JSON.parse(await readFile(result.checkPath, 'utf8'));
    assert.equal(result.status, 'draft');
    assert.equal(result.claims, 'unverified');
    assert.deepEqual(result.citationChecks, report.citationChecks);
    assert.deepEqual(result.citationChecks.map(row => row.rangeStatus), bound ? ['valid', 'unbound'] : ['unbound', 'unbound']);
    assert.ok(result.citationChecks.every(row => row.meaning === 'unverified'));
    results.push(JSON.parse(await readFile(result.bundlePath, 'utf8')));
  }
  assert.deepEqual(results[0], results[1]);
});

test('CLI rejects malformed bindings JSON/shape and research-mode flag mixing', async t => {
  const binding = await repository(t, { 'lf.txt': 'first\nlast' });
  const sourcePath = join(binding.root, 'diagram.map.json'), bindingsPath = join(binding.root, 'citations.json');
  await writeFile(sourcePath, JSON.stringify(diagram(['lf.txt:1'])));
  for (const [index, text] of ['{', '[]', 'null', '{"lf.txt:1":{}}', '{"a":1,"a":2}'].entries()) {
    await writeFile(bindingsPath, text);
    const outputDir = join(binding.root, `malformed-${index}`);
    await assert.rejects(exec(process.execPath, ['scripts/build-map.mjs', '--source', sourcePath, '--citation-bindings', bindingsPath, '--out-dir', outputDir], { cwd: productRoot, env: repositoryEnv() }), error => error.code === 2 && error.stdout === '' && /INVALID_CITATION_BINDINGS/.test(error.stderr));
    assert.ok(!(await readdir(binding.root)).includes(`malformed-${index}`));
  }
  await assert.rejects(exec(process.execPath, ['scripts/build-map.mjs', '--author', 'unused.mjs', '--research', 'unused.json', '--source-bindings', 'unused.json', '--citation-bindings', bindingsPath, '--out-dir', join(binding.root, 'mixed')], { cwd: productRoot, env: repositoryEnv() }), error => error.code === 2 && /INVALID_INVOCATION/.test(error.stderr));
});

test('buildMap and research CLI distinguish range, revision, file and binding refusals before author execution', async t => {
  const binding = await repository(t, { 'lf.txt': 'first\nlast\n' });
  for (const [name, citation, selected, mappings, expected] of [
    ['range', 'lf.txt:3', binding, researchBindings(binding), 'SOURCE_RANGE'],
    ['file', 'missing.txt:1', binding, researchBindings(binding), 'SOURCE_BLOB_REQUIRED'],
    ['commit', 'lf.txt:1', { ...binding, revision: '0'.repeat(40) }, researchBindings(binding), 'REVISION_UNAVAILABLE'],
    ['binding', 'lf.txt:1', binding, {}, 'REPOSITORY_BINDING_REQUIRED'],
  ]) {
    const researchPath = join(binding.root, `${name}-research.json`), bindingsPath = join(binding.root, `${name}-bindings.json`);
    const packet = buildAcceptedPacket(contract, selected.revision, { sourceDefinition: sourceFor(selected, citation) });
    await writeFile(researchPath, JSON.stringify(packet));
    await writeFile(bindingsPath, JSON.stringify(mappings));
    const options = { researchPath, bindingsPath, authorPath: join(binding.root, 'absent.mjs'), outputDir: join(binding.root, `${name}-api`) };
    let called = false;
    await assert.rejects(buildMap(options, { authorRunner: async () => { called = true; } }), error => code(error) === expected);
    assert.equal(called, false);
    await assert.rejects(exec(process.execPath, ['scripts/build-map.mjs', '--author', options.authorPath, '--research', researchPath, '--source-bindings', bindingsPath, '--out-dir', join(binding.root, `${name}-cli`)], { cwd: productRoot, env: repositoryEnv() }), error => error.code === 2 && error.stderr.includes(expected));
  }
});
