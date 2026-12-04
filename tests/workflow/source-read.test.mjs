import { repositoryEnv } from '../helpers/repository-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, symlink, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  readSourceObservation,
  inspectDocumentSnapshots,
  materializeDocumentSnapshots,
} from '../../src/authoring/sourceEvidence.mjs';
import {
  checkMapInput,
  checkMapBudget,
  mapPhysicalCallLimit,
  mapSourceReadLimit,
  MAP_COMPACT_ROLE_KEYS,
} from '../../scripts/lib/workflow/route.mjs';
import { inputFixture, contract } from './fixtures.mjs';
const exec = promisify(execFile);
const code = (wanted) => (error) => error.code === wanted || error.diagnostics?.some((row) => row.code === wanted);

test('committed source reading covers citations and adjacent scope with explicit bounded continuation', async () => {
  const root = await mkdtemp(resolve(tmpdir(), 'map-source-read-'));
  const env = repositoryEnv();
  const git = async (...args) => (await exec('git', args, { cwd: root, env })).stdout.trim();
  try {
    await git('init', '-q');
    await git('config', 'user.name', 'Fixture');
    await git('config', 'user.email', 'fixture@example.invalid');
    await mkdir(resolve(root, 'scope'));
    const lines = Array.from({ length: 250 }, (_, i) => `line ${i + 1}: ${'источник '.repeat(20)}`);
    await writeFile(resolve(root, 'scope/main.txt'), lines.join('\n') + '\n');
    await writeFile(resolve(root, 'outside.txt'), 'outside\n');
    await writeFile(resolve(root, 'scope/huge-line.txt'), 'x'.repeat(16384));
    await writeFile(resolve(root, 'scope/huge-file.txt'), 'x'.repeat(8 * 1024 * 1024 + 1));
    await writeFile(resolve(root, 'scope/binary.txt'), Buffer.from([0xc3, 0x28]));
    await symlink('main.txt', resolve(root, 'scope/link.txt'));
    for (let i = 0; i < 205; i++) await writeFile(resolve(root, `scope/a${String(i).padStart(3, '0')}.txt`), 'A');
    await git('add', '.');
    await git('commit', '-qm', 'source');
    const revision = await git('rev-parse', 'HEAD');
    const binding = { type: 'repository', identity: 'https://example.org/project', root, revision, path: 'scope' };
    const sources = [
      {
        id: 'citation',
        type: 'repository',
        repository: binding.identity,
        revision,
        path: 'scope/main.txt',
        lines: { start: 12, end: 249 },
      },
    ];
    await writeFile(resolve(root, 'scope/main.txt'), 'dirty local replacement');
    let start = 12;
    const read = [];
    while (start !== null) {
      const result = await readSourceObservation([binding], sources, { kind: 'excerpt', sourceId: 'citation', start });
      assert.ok(Buffer.byteLength(JSON.stringify(result)) <= 16384);
      assert.ok(result.lines.end - result.lines.start < 200);
      read.push(...result.text.split('\n'));
      start = result.nextStart;
    }
    assert.deepEqual(read, lines.slice(11, 249));
    const adjacent = await readSourceObservation([binding], sources, {
      kind: 'excerpt',
      scopeIndex: 0,
      path: 'scope/main.txt',
      start: 1,
      end: 11,
    });
    assert.deepEqual(adjacent.text.split('\n'), lines.slice(0, 11));
    assert.equal(adjacent.sourceId, '');
    assert.equal(
      (await readSourceObservation([binding], sources, { kind: 'excerpt', sourceId: 'citation', start: null })).lines
        .start,
      12,
    );
    await assert.rejects(
      readSourceObservation([binding], sources, { kind: 'excerpt', sourceId: 'citation', start: 1 }),
      code('SOURCE_RANGE'),
    );
    for (const [path, reason] of [
      ['outside.txt', 'SOURCE_SCOPE_MISMATCH'],
      ['scope/link.txt', 'SOURCE_BLOB_REQUIRED'],
      ['scope/huge-line.txt', 'SOURCE_LINE_LIMIT'],
      ['scope/huge-file.txt', 'SOURCE_SIZE_LIMIT'],
      ['scope/binary.txt', 'SOURCE_TEXT_REQUIRED'],
    ]) {
      await assert.rejects(
        readSourceObservation([binding], sources, { kind: 'excerpt', scopeIndex: 0, path, start: 1, end: null }),
        code(reason),
      );
    }
    const first = await readSourceObservation([binding], sources, { kind: 'paths', scopeIndex: 0, after: '' });
    assert.equal(first.paths.length, 200);
    assert.ok(first.nextAfter);
    const next = await readSourceObservation([binding], sources, {
      kind: 'paths',
      scopeIndex: 0,
      after: first.nextAfter,
    });
    assert.equal(next.nextAfter, null);
    assert.ok(!next.paths.includes('scope/link.txt'));
    assert.equal(new Set(first.paths.concat(next.paths)).size, 209);
    await assert.rejects(
      readSourceObservation([{ ...binding, revision: '0'.repeat(40) }], [], {
        kind: 'paths',
        scopeIndex: 0,
        after: '',
      }),
      code('REVISION_UNAVAILABLE'),
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('document reads use the accepted copy and refuse changed copies and symlinks', async () => {
  const root = await realpath(await mkdtemp(resolve(tmpdir(), 'map-doc-read-')));
  try {
    await writeFile(resolve(root, 'source.txt'), 'Accepted text\n');
    const plan = await inspectDocumentSnapshots(
      [{ type: 'document', identity: 'manual.txt', root, path: 'source.txt', revision: 'snapshot' }],
      resolve(root, 'copies'),
    );
    const bindings = await materializeDocumentSnapshots(plan);
    await writeFile(resolve(root, 'source.txt'), 'Changed original\n');
    const query = { kind: 'excerpt', scopeIndex: 0, path: 'manual.txt', start: 1, end: null };
    assert.equal((await readSourceObservation(bindings, [], query)).text, 'Accepted text');
    await writeFile(resolve(bindings[0].root, bindings[0].path), 'Changed copy\n');
    await assert.rejects(readSourceObservation(bindings, [], query), code('DOCUMENT_SNAPSHOT_CHANGED'));
    await rm(resolve(bindings[0].root, bindings[0].path));
    await symlink(resolve(root, 'source.txt'), resolve(bindings[0].root, bindings[0].path));
    await assert.rejects(readSourceObservation(bindings, [], query), code('UNSAFE_LOCAL_PATH'));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('compact launch budgets count physical children; per-child tool bounds do not become run-wide', () => {
  const input = {
    ...inputFixture(),
    schemaVersion: 4,
    researchMode: 'single',
    unitConcurrency: 1,
    models: Object.fromEntries(MAP_COMPACT_ROLE_KEYS.map((key) => [key, 'openai-codex/gpt-6.1-sol:high'])),
  };
  checkMapInput(input, contract);
  assert.equal(mapPhysicalCallLimit(input), 13);
  const bounds = mapSourceReadLimit(input);
  assert.equal(bounds.total, 13 * bounds.perChild);
  assert.ok(2 * bounds.perChild > bounds.perChild && 2 * bounds.perChild <= bounds.total);
  const budget = { concurrency: 1, totalAgents: 13, runtimeMs: 600000, timeoutMs: 120000, toolCalls: 200, turns: 200 };
  checkMapBudget(input, budget);
  const parallel = { ...input, researchMode: 'parallel', unitConcurrency: 3 };
  assert.equal(mapPhysicalCallLimit(parallel), 23);
  checkMapBudget(parallel, { ...budget, concurrency: 3, totalAgents: 23 });
  assert.throws(() => checkMapBudget(parallel, { ...budget, totalAgents: 23 }), /BUDGET_CAPACITY/);
  assert.throws(
    () =>
      checkMapInput(
        { ...input, childLimits: { ...input.childLimits, maxToolCalls: Number.MAX_SAFE_INTEGER } },
        contract,
      ),
    /SOURCE_READ_BUDGET/,
  );
});

test('the serialized UTF-8 boundary admits exactly 16 KiB and refuses one oversized line byte', async () => {
  const root = await mkdtemp(resolve(tmpdir(), 'map-source-byte-edge-'));
  const env = repositoryEnv();
  const git = async (...args) => (await exec('git', args, { cwd: root, env })).stdout.trim();
  try {
    await git('init', '-q');
    await git('config', 'user.name', 'Fixture');
    await git('config', 'user.email', 'fixture@example.invalid');
    const query = { kind: 'excerpt', scopeIndex: 0, path: 'exact.txt', start: 1, end: null };
    const scope = { type: 'repository', identity: 'https://example.org/project', revision: '0'.repeat(40), path: '' };
    const base = {
      schemaVersion: 1,
      request: query,
      scope,
      path: 'exact.txt',
      sourceId: '',
      lines: { start: 1, end: 1 },
      text: '',
      nextStart: null,
    };
    const text = 'x'.repeat(16384 - Buffer.byteLength(JSON.stringify(base)));
    await writeFile(resolve(root, 'exact.txt'), text);
    await git('add', '.');
    await git('commit', '-qm', 'exact boundary');
    const revision = await git('rev-parse', 'HEAD'),
      binding = { ...scope, root, revision };
    const actual = await readSourceObservation([binding], [], query);
    assert.equal(Buffer.byteLength(JSON.stringify(actual)), 16384);
    await writeFile(resolve(root, 'exact.txt'), text + 'x');
    await git('add', '.');
    await git('commit', '-qm', 'one byte over');
    const later = await git('rev-parse', 'HEAD');
    await assert.rejects(
      readSourceObservation([{ ...binding, revision: later }], [], query),
      code('SOURCE_LINE_LIMIT'),
    );
    await git('update-index', '--add', '--cacheinfo', `160000,${revision},submodule`);
    await git('commit', '-qm', 'gitlink fixture');
    const gitlink = await git('rev-parse', 'HEAD');
    await assert.rejects(
      readSourceObservation([{ ...binding, revision: gitlink }], [], { ...query, path: 'submodule' }),
      code('SOURCE_BLOB_REQUIRED'),
    );
    const citation = {
      id: 'exact',
      type: 'repository',
      repository: binding.identity,
      revision,
      path: 'exact.txt',
      lines: { start: 1, end: 1 },
    };
    // An ID query with start:null starts at the declared citation, never an inferred line 1.
    assert.equal(
      (await readSourceObservation([binding], [citation], { kind: 'excerpt', sourceId: 'exact', start: null })).text,
      text,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
