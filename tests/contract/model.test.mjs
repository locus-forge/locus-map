import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { C4_TYPES, indexModel, isPortablePath, isSafeUrl, LIMITS, ModelValidationError, parseAndValidate, validateModel } from '../../src/contract/index.js';

const fixture = async (name = 'component') => JSON.parse(await readFile(new URL(`../fixtures/contract/${name}.json`, import.meta.url), 'utf8'));
const base = await fixture();
const fresh = () => structuredClone(base);
function invalid(mutator, code, path) {
  const input = fresh();
  mutator(input);
  const result = validateModel(input);
  assert.equal(result.valid, false);
  assert.ok(result.diagnostics.some((item) => item.code === code && (path === undefined || item.path === path)), JSON.stringify(result.diagnostics));
  return result;
}

for (const name of ['semantic', 'component', 'sequence', 'decision']) {
  test(`${name} fixture uses the reusable contract`, async () => {
    const model = parseAndValidate(await fixture(name));
    assert.equal(model.layout.family, name);
    assert.deepEqual(validateModel(model), { valid: true, diagnostics: [] });
    assert.deepEqual(parseAndValidate(JSON.stringify(model)), model);
  });
}

test('parsing detaches caller state, freezes nested values, and defaults only catalogs', () => {
  const input = fresh();
  const model = parseAndValidate(input);
  assert.notEqual(model, input);
  assert.equal(Object.isFrozen(input), false);
  assert.equal(Object.isFrozen(model.nodes[0].evidence), true);
  input.nodes[0].label = 'Caller change';
  assert.equal(model.nodes[0].label, 'Message service');
  assert.throws(() => { model.nodes[0].label = 'Mutation'; }, TypeError);
  const minimal = { schemaVersion: 1, id: 'minimal', title: 'Minimal', layout: { family: 'semantic' }, nodes: [{ id: 'n', label: 'Node', body: '', kind: 'module', status: 'unknown', evidence: [], technical: { presentation: 'explained-v4', type: 'Component', responsibility: 'Exercises the minimum admitted model.' } }], edges: [] };
  assert.deepEqual(parseAndValidate(minimal).assets, {});
  assert.deepEqual(parseAndValidate(minimal).evidence, {});
  assert.equal(Object.hasOwn(minimal, 'assets'), false);
});

test('indexes resolve all relationships, preserve canonical input order and never share mutable Maps', () => {
  const first = indexModel(base);
  const second = indexModel(base);
  assert.equal(first.nodesById.get('api').label, 'Intake API');
  assert.equal(first.edgesById.get('queues-work').to, 'worker');
  assert.equal(first.assetsById.get('request-flow').mimeType, 'image/png');
  assert.equal(first.evidenceById.get('design-intent').state, 'missing');
  assert.deepEqual(first.incomingByNodeId.get('worker').map((edge) => edge.id), ['owns-worker', 'queues-work']);
  assert.deepEqual(first.outgoingByNodeId.get('worker'), []);
  assert.throws(() => first.incomingByNodeId.get('worker').push({}), TypeError);
  first.nodesById.clear();
  assert.equal(second.nodesById.size, 3);
  assert.equal(base.nodes.length, 3);
});

test('diagnostics have stable machine-readable codes and JSON Pointer paths', () => {
  const result = invalid((m) => { m.schemaVersion = 3; }, 'UNSUPPORTED_VERSION', '/schemaVersion');
  assert.deepEqual(result.diagnostics, [{ code: 'UNSUPPORTED_VERSION', path: '/schemaVersion', message: 'Only schemaVersion 1 or 2 is supported.' }]);
  assert.deepEqual(result, validateModel({ ...base, schemaVersion: 3 }));
  assert.throws(() => parseAndValidate({ ...base, schemaVersion: 3 }), (error) => error instanceof ModelValidationError && error.code === 'MODEL_VALIDATION_FAILED' && error.diagnostics[0].code === 'UNSUPPORTED_VERSION');
  invalid((m) => { m.evidence['api-source'].source.lineRange.start = 0; }, 'OUT_OF_RANGE', '/evidence/api-source/source/lineRange/start');
});

test('malformed JSON, duplicated encoded keys, unknown fields and invalid types fail closed', () => {
  assert.throws(() => parseAndValidate('{'), (error) => error.diagnostics[0].code === 'INVALID_JSON');
  assert.throws(() => parseAndValidate('{"evidence":{"x":{},"\\u0078":{}}}'), (error) => error.diagnostics[0].code === 'DUPLICATE_KEY' && error.diagnostics[0].path === '/evidence/x');
  assert.throws(() => parseAndValidate('{"items":[{}, {"a/b~c":0,"a/b~c":1}]}'), (error) => error.diagnostics[0].path === '/items/1/a~1b~0c');
  invalid((m) => { m.html = 'unsupported'; }, 'UNKNOWN_FIELD', '/html');
  invalid((m) => { m.nodes[0].status = 'verified'; }, 'INVALID_VALUE');
  for (const input of [null, 1, [], true, undefined, NaN, Infinity, new Date(), new Map()]) assert.equal(validateModel(input).valid, false);
  for (const value of [null, 1, 'wrong', false, {}]) invalid((m) => { m.nodes = value; }, 'INVALID_TYPE');
  invalid((m) => { delete m.layout; }, 'REQUIRED_FIELD', '/layout');
});

test('malformed MIME and line endpoints never coerce hostile JSON values', () => {
  const fields = [
    { set: (model, value) => { model.assets['request-flow'].mimeType = value; }, path: '/assets/request-flow/mimeType' },
    { set: (model, value) => { model.evidence['api-source'].source.lineRange.start = value; }, path: '/evidence/api-source/source/lineRange/start' },
    { set: (model, value) => { model.evidence['api-source'].source.lineRange.end = value; }, path: '/evidence/api-source/source/lineRange/end' },
  ];
  for (const field of fields) for (const value of [{ toString: 'not callable' }, [{ toString: null, valueOf: null }]]) {
    const input = fresh();
    field.set(input, value);
    const result = validateModel(input);
    assert.equal(result.valid, false);
    assert.ok(result.diagnostics.some((diagnostic) => diagnostic.path === field.path));
    for (const candidate of [input, JSON.stringify(input)]) {
      assert.throws(() => parseAndValidate(candidate), (error) => error instanceof ModelValidationError && error.diagnostics.some((diagnostic) => diagnostic.path === field.path));
    }
  }
});

test('identity and reference checks cover all semantic and catalog relationships', () => {
  invalid((m) => { m.nodes[1].id = m.nodes[0].id; }, 'DUPLICATE_ID', '/nodes/1/id');
  invalid((m) => { m.edges[0].id = m.nodes[0].id; }, 'DUPLICATE_ID', '/edges/0/id');
  invalid((m) => { m.nodes[0].id = m.id; }, 'DUPLICATE_ID', '/nodes/0/id');
  invalid((m) => { m.nodes[0].id = 'constructor'; }, 'INVALID_ID');
  invalid((m) => { m.edges[0].to = 'absent'; }, 'BROKEN_REFERENCE', '/edges/0/to');
  invalid((m) => { m.nodes[1].imageRef = 'absent'; }, 'BROKEN_REFERENCE', '/nodes/1/imageRef');
  invalid((m) => { m.nodes[0].evidence = ['absent']; }, 'BROKEN_REFERENCE', '/nodes/0/evidence/0');
  invalid((m) => { m.edges[0].evidence = ['absent']; }, 'BROKEN_REFERENCE', '/edges/0/evidence/0');
  invalid((m) => { m.nodes[0].evidence.push('design-intent'); }, 'DUPLICATE_ID');
  invalid((m) => { m.layout.nodeHints.absent = { rank: 0 }; }, 'BROKEN_REFERENCE');
});

test('safe links allow explicit HTTPS navigation only; images are always local portable files', () => {
  assert.equal(isSafeUrl('https://example.com/repo/blob/abc/src.js#L2'), true);
  for (const url of ['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'http://localhost:3000/x', '//tracker.example/x', 'https://user:secret@example.com', 'https://example.com\\@evil.test/x', ' https://example.com', 'https:\n//example.com']) {
    assert.equal(isSafeUrl(url), false, url);
    invalid((m) => { m.nodes[0].links = [{ label: 'Source', href: url }]; }, 'UNSAFE_URL');
  }
  for (const path of ['https://tracker.example/pixel.png', 'data:image/png;base64,aaa', 'javascript:evil', '/assets/x.png', '../assets/x.png', 'assets/../x.png', 'assets/%2e%2e/x.png', 'assets/a\\x.png', 'assets//x.png', 'assets/x.png?track=id', 'assets/x.png#fragment', 'assets/NUL.png', 'assets/a./x.png', 'assets/ x.png', 'assets/x.png ']) {
    assert.equal(isPortablePath(path, { asset: true }), false, path);
    invalid((m) => { m.assets['request-flow'].path = path; }, 'UNSAFE_PATH');
  }
  assert.equal(isPortablePath('assets/request flow.png', { asset: true }), true);
  assert.equal(isPortablePath('docs/説明.md'), true);
  invalid((m) => { m.assets['request-flow'].mimeType = 'image/svg+xml'; }, 'INVALID_VALUE');
  invalid((m) => { m.assets['request-flow'].path = 'assets/x.jpg'; }, 'INVALID_VALUE');
  invalid((m) => { m.assets['request-flow'].byteLength = LIMITS.assetBytes + 1; }, 'OUT_OF_RANGE');
});

test('plain-text metadata cannot smuggle HTML, rich objects, or presentation coordinates', () => {
  invalid((m) => { m.nodes[0].body = '<img src=x onerror=alert(1)>'; }, 'INVALID_TEXT');
  invalid((m) => { m.nodes[0].label = 'Bad\u0000text'; }, 'INVALID_TEXT');
  invalid((m) => { m.nodes[0].technical = { html: '<script>alert(1)</script>' }; }, 'INVALID_TEXT');
  invalid((m) => { m.nodes[0].technical = { config: { a: 1 } }; }, 'INVALID_TYPE');
  invalid((m) => { m.nodes[0].x = 10; }, 'UNKNOWN_FIELD');
  invalid((m) => { m.layout.nodeHints.api.rank = -1; }, 'OUT_OF_RANGE');
  invalid((m) => { m.layout.nodeHints.api.x = 10; }, 'UNKNOWN_FIELD');
  assert.equal(validateModel({ ...base, description: 'A plain comparison: x < 10; a > 4.' }).valid, true);
});

test('semantic admission accepts uniform explained-v4', () => {
  assert.deepEqual(C4_TYPES, ['Person', 'Software System', 'Container', 'Component', 'Data Store', 'Artifact']);
  const input = fresh();
  const admitted = parseAndValidate(input);
  assert.deepEqual(validateModel(input), { valid: true, diagnostics: [] });
  assert.deepEqual(parseAndValidate(JSON.stringify(input)), admitted);
  assert.deepEqual(admitted.nodes, input.nodes);
});

test('prototype-named node kinds return a role diagnostic instead of throwing', () => {
  for (const kind of ['toString', 'hasOwnProperty']) {
    const input = fresh();
    input.nodes[0].kind = kind;
    const result = validateModel(input);
    assert.equal(result.valid, false, kind);
    assert.ok(result.diagnostics.some(item => item.code === 'PRESENTATION_ROLE_CONFLICT'
      && item.path === '/nodes/0/technical/type'), `${kind}: ${JSON.stringify(result.diagnostics)}`);
  }
});

test('semantic admission refuses a missing presentation marker with one specific diagnostic', () => {
  const input = fresh();
  input.nodes.forEach(node => { delete node.technical.presentation; });
  assert.deepEqual(validateModel(input).diagnostics, [{
    code: 'PRESENTATION_REQUIRED',
    path: '/nodes',
    message: 'Every node must use the expected technical.presentation marker explained-v4.',
  }]);
});

test('semantic admission fails closed on unknown and non-string presentation markers', () => {
  for (const marker of ['explained-v1', 'explained-v2', 'explained-v5', 'legacy', '', false, 1, ['explained-v4']]) {
    invalid(m => { m.nodes[0].technical = { presentation: marker }; }, 'UNSUPPORTED_PRESENTATION', '/nodes/0/technical/presentation');
  }
  const getter = fresh();
  let reads = 0;
  getter.nodes[0].technical = {};
  Object.defineProperty(getter.nodes[0].technical, 'presentation', { enumerable: true, get() { reads += 1; return 'explained-v4'; } });
  assert.equal(validateModel(getter).valid, false);
  assert.equal(reads, 0);
});

test('semantic admission refuses retired explained-v3 and partial presentation opt-in', () => {
  invalid(m => { m.nodes[0].technical.presentation = 'explained-v3'; }, 'RETIRED_PRESENTATION', '/nodes/0/technical/presentation');
  invalid(m => {
    m.nodes.forEach(node => { node.technical = { ...node.technical, presentation: 'explained-v4' }; });
    delete m.nodes[1].technical.presentation;
  }, 'PRESENTATION_INCOMPLETE', '/nodes');
});

test('repository and document evidence require pinned, coherent source identity', () => {
  invalid((m) => { m.evidence['api-source'].source.revision = 'main'; }, 'INVALID_REVISION');
  invalid((m) => { m.evidence['api-source'].source.contentHash = 'sha256:' + 'a'.repeat(64); }, 'INVALID_HASH');
  invalid((m) => { m.evidence['api-source'].source.repository = 'https://secret@example.com/repo'; }, 'UNSAFE_URL');
  invalid((m) => { m.evidence['api-source'].source.repository = 'https://example.com/repo?token=secret'; }, 'UNSAFE_URL');
  invalid((m) => { m.evidence['api-source'].source.lineRange.end = 1; }, 'INVALID_RANGE');
  invalid((m) => { delete m.evidence['design-intent'].reason; }, 'REQUIRED_FIELD');
  invalid((m) => { m.evidence['design-intent'].source = m.evidence['api-source'].source; }, 'UNKNOWN_FIELD');
});

test('freshness validates declared byte comparisons without changing semantic status', () => {
  const model = fresh();
  const evidence = model.evidence['api-source'];
  evidence.freshness = { status: 'unchanged', checkedRevision: 'a'.repeat(40), checkedContentHash: evidence.source.contentHash };
  assert.equal(parseAndValidate(model).nodes[1].status, 'current');
  evidence.freshness = { status: 'changed', checkedRevision: 'a'.repeat(40), checkedContentHash: 'git-sha1:' + 'b'.repeat(40) };
  assert.equal(parseAndValidate(model).nodes[1].status, 'current');
  evidence.freshness.status = 'unchanged';
  assert.equal(validateModel(model).valid, false);
  evidence.freshness = { status: 'unavailable', reason: 'Source is inaccessible.' };
  assert.equal(validateModel(model).valid, true);
  invalid((m) => { m.evidence['api-source'].freshness = { status: 'unchanged' }; }, 'INVALID_HASH');
  invalid((m) => { m.evidence['api-source'].freshness = { status: 'unavailable' }; }, 'REQUIRED_FIELD');
  invalid((m) => { m.evidence['api-source'].freshness.checkedRevision = 'a'.repeat(40); }, 'INVALID_FRESHNESS');
});

test('sequence order, containment and decision guards are semantic invariants, not hints', async () => {
  const sequence = await fixture('sequence');
  assert.equal(sequence.edges[0].order, 4); // JSON array order is intentionally different.
  assert.equal(validateModel(sequence).valid, true);
  for (const messageKind of ['call', 'return', 'async']) {
    const withKind = structuredClone(sequence);
    withKind.edges[0].messageKind = messageKind;
    assert.equal(validateModel(withKind).valid, true, messageKind);
  }
  const badKind = structuredClone(sequence);
  badKind.edges[0].messageKind = 'broadcast';
  assert.ok(validateModel(badKind).diagnostics.some((d) => d.code === 'INVALID_VALUE' && d.path === '/edges/0/messageKind'));
  sequence.edges[0].order = 1;
  assert.ok(validateModel(sequence).diagnostics.some((d) => d.code === 'INVALID_SEQUENCE'));
  sequence.edges[0].order = 4;
  sequence.edges[0].kind = 'call';
  assert.ok(validateModel(sequence).diagnostics.some((d) => d.code === 'INVALID_SEQUENCE'));
  invalid((m) => { m.edges[0].order = 1; }, 'INVALID_SEQUENCE');
  invalid((m) => { m.edges[0].messageKind = 'return'; }, 'INVALID_SEQUENCE', '/edges/0/messageKind');
  invalid((m) => { m.edges[2].kind = 'contains'; }, 'INVALID_CONTAINMENT');
  invalid((m) => { m.edges[2].kind = 'contains'; m.edges[2].from = 'api'; m.edges[2].to = 'service'; }, 'INVALID_CONTAINMENT');
  invalid((m) => { m.edges[0].from = m.edges[0].to; }, 'INVALID_CONTAINMENT');
  invalid((m) => { m.edges[0].kind = 'decision'; }, 'REQUIRED_FIELD', '/edges/0/condition');
});

test('hostile object input is rejected without invoking accessors or mutating prototypes', () => {
  const accessor = fresh();
  let reads = 0;
  Object.defineProperty(accessor, 'title', { enumerable: true, get() { reads += 1; return 'No'; } });
  assert.equal(validateModel(accessor).valid, false);
  assert.equal(reads, 0);
  const cyclic = fresh(); cyclic.loop = cyclic;
  assert.equal(validateModel(cyclic).valid, false);
  const inherited = Object.create(base);
  assert.equal(validateModel(inherited).valid, false);
  const polluted = JSON.parse('{"__proto__":{"polluted":true}}');
  assert.equal(validateModel(polluted).valid, false);
  assert.equal({}.polluted, undefined);
  const inheritedArray = fresh(); Object.setPrototypeOf(inheritedArray.nodes, { extra: true });
  assert.equal(validateModel(inheritedArray).valid, false);
  const sparse = fresh(); sparse.nodes.length += 1;
  assert.equal(validateModel(sparse).valid, false);
  const symbol = fresh(); symbol[Symbol('hidden')] = 1;
  assert.equal(validateModel(symbol).valid, false);
  const namedArray = fresh(); namedArray.nodes.extra = true;
  assert.equal(validateModel(namedArray).valid, false);
  const proxy = new Proxy({}, { ownKeys() { throw new Error('blocked'); } });
  assert.equal(validateModel(proxy).valid, false);
});

test('input and diagnostic budgets fail deterministically', () => {
  assert.throws(() => parseAndValidate(' '.repeat(LIMITS.inputCharacters + 1)), (error) => error.diagnostics[0].code === 'INPUT_LIMIT');
  invalid((m) => { m.nodes = Array.from({ length: LIMITS.nodes + 1 }, (_, i) => ({ ...m.nodes[0], id: `n${i}` })); }, 'OUT_OF_RANGE');
  const deep = {}; let next = deep;
  for (let i = 0; i < 40; i += 1) { next.child = {}; next = next.child; }
  assert.ok(validateModel(deep).diagnostics.some((d) => d.code === 'INPUT_LIMIT'));
  const many = fresh(); many.nodes = Array.from({ length: 200 }, () => ({}));
  const result = validateModel(many);
  assert.equal(result.diagnostics.length, 101);
  assert.ok(result.diagnostics.some((d) => d.code === 'DIAGNOSTIC_LIMIT'));
});

test('CLI returns JSON diagnostics and accurate process status without source fetching', () => {
  const cli = fileURLToPath(new URL('../../src/contract/cli.mjs', import.meta.url));
  const validPath = fileURLToPath(new URL('../fixtures/contract/component.json', import.meta.url));
  const valid = spawnSync(process.execPath, [cli, validPath], { encoding: 'utf8' });
  assert.equal(valid.status, 0);
  assert.deepEqual(JSON.parse(valid.stdout), { valid: true, diagnostics: [] });
  const missing = spawnSync(process.execPath, [cli, validPath + '.absent'], { encoding: 'utf8' });
  assert.equal(missing.status, 1);
  assert.equal(JSON.parse(missing.stdout).diagnostics[0].code, 'FILE_READ_FAILED');
  const usage = spawnSync(process.execPath, [cli], { encoding: 'utf8' });
  assert.equal(usage.status, 1);
  assert.equal(JSON.parse(usage.stdout).diagnostics[0].code, 'CLI_USAGE');
});


test('relationship body admits the bounded explanation while preserving old documents', async () => {
  const { relationshipBody } = await import('../fixtures/relationship-body.mjs');
  const input = fresh();
  assert.equal(Object.hasOwn(parseAndValidate(input).edges[0], 'body'), false);
  input.edges[0].body = relationshipBody;
  assert.equal(parseAndValidate(JSON.stringify(input)).edges[0].body, relationshipBody);
  for (const body of [null, {}, [], '', '   ', 'x'.repeat(16385), '<b>hidden</b>', 'bad\u0000text', '```sh\ncommand', '```js\ncommand\n```', '```text\n\n```', '## ', '- ']) {
    invalid(m => { m.edges[0].body = body; }, 'INVALID_RELATION_BODY', '/edges/0/body');
  }
});
