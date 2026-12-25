import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, realpath, rm, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { compactMethodDeclarations } from '../../scripts/lib/workflow/compact-methods.mjs';
import { parsePlacements, parseReaderTasks, parseThresholds, tracesByView } from '../../scripts/traceability/authoring.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (rel) => readFile(path.join(root, rel), 'utf8');

test('formal research skill, Pi guide, and current method declarations have no dependency on locus-map or capabilities.json', async () => {
  for (const row of compactMethodDeclarations({ productRoot: root })) {
    const rel = path.relative(root, row.path);
    assert.equal(rel.startsWith('skills/locus-map/'), false, rel);
    assert.notEqual(rel, 'docs/capabilities.json');
  }
  for (const rel of [
    'skills/locus-map-research/SKILL.md',
    'skills/locus-map-research/references/build-and-reading.md',
    'skills/locus-map-research/references/explanation-design.md',
    'skills/locus-map-research/assets/examples/README.md',
    'docs/PI-WORKFLOW.md',
  ]) {
    const text = await read(rel);
    assert.doesNotMatch(text, /skills\/locus-map\/|docs\/capabilities\.json/u, rel);
  }
});

test('documented traceability format examples parse against the chain fixture', async () => {
  const blocks = [...(await read('skills/locus-map-research/references/build-and-reading.md')).matchAll(/```json\n([\s\S]*?)```/g)]
    .map(([, body]) => JSON.parse(body));
  const tasksFile = blocks.find((block) => Array.isArray(block.tasks));
  const thresholds = blocks.find((block) => block.views && !Array.isArray(block.tasks));
  const placements = blocks.find((block) => Array.isArray(block.placements));
  assert.ok(tasksFile && thresholds && placements);

  const model = JSON.parse(await read('tests/fixtures/chain/model.json'));
  const chain = JSON.parse(await read('tests/fixtures/chain/chain.json'));
  const edges = new Map(model.edges.map((edge) => [edge.id, edge]));
  const views = new Map(
    chain.views.map((view) => [
      view.id,
      { nodes: view.nodeIds.map((id) => ({ id })), edges: view.edgeIds.map((id) => edges.get(id)) },
    ]),
  );

  const tasks = parseReaderTasks(tasksFile);
  const traces = tracesByView(tasks, views);
  assert.ok([...traces.values()].some((list) => list.length > 0));
  assert.doesNotThrow(() => parseThresholds(thresholds, views, traces));
  assert.doesNotThrow(() => parsePlacements(placements, views));
});

test('formal research CLI tools run via MAP_ROOT from an external project directory without changing cwd to the product', async t => {
  const outside = await realpath(await mkdtemp(path.join(os.tmpdir(), 'locus-map-formal-external-')));
  t.after(() => rm(outside, { recursive: true, force: true }));
  const packetPath = path.join(outside, 'packet.json');
  const env = { ...process.env, HOME: outside, LOCUS_MAP_USER_SETTINGS: '0' };

  for (const args of [
    [path.join(root, 'scripts/locus-map.mjs'), 'view', '--help'],
    [path.join(root, 'scripts/measure-traceability.mjs'), '--help'],
    [path.join(root, 'src/research/cli.mjs'), '--init', packetPath],
  ]) {
    const result = spawnSync(process.execPath, args, { cwd: outside, encoding: 'utf8', timeout: 20_000, env });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
  }
  assert.equal((await stat(packetPath)).isFile(), true);
});
