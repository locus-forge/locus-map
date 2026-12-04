import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));
const skillRoot = path.join(root, 'skills/locus-map');
const orderPath = path.join(skillRoot, 'references/authoring-order.md');
const read = file => readFile(file, 'utf8');

function linkTargets(file, source) {
  return [...source.matchAll(/(?<!!)\[[^\]\n]+\]\(([^)\n]+)\)/g)]
    .map(([, href]) => href)
    .filter(href => !/^https:\/\//.test(href))
    .map(href => path.resolve(path.dirname(file), href.split('#')[0]));
}

function jsonBlocks(source) {
  return [...source.matchAll(/```json\n([\s\S]*?)```/g)].map(([, body]) => JSON.parse(body));
}

test('the research-route authoring order is linked from the skill and the communication contract', async () => {
  assert.ok((await stat(orderPath)).isFile());
  for (const file of [
    path.join(skillRoot, 'SKILL.md'),
    path.join(root, 'docs/DIAGRAM-COMMUNICATION.md'),
  ]) {
    assert.ok(linkTargets(file, await read(file)).includes(orderPath), `No link to the authoring order: ${file}`);
  }
});

test('the authoring order routes new work through R0-R7 and names each post-research step once', async () => {
  const source = await read(orderPath);
  assert.equal((source.match(/^### R0–R7\. /gm) ?? []).length, 1);
  for (let step = 4; step <= 9; step += 1) {
    assert.equal((source.match(new RegExp(`^### S${step}\\. `, 'gm')) ?? []).length, 1, `S${step}`);
  }
  assert.match(source, /\*\*New diagram:\*\* run the `locus-map-research` R0–R7 contract, then S4–S9/);
  assert.match(source, /\*\*Finished-diagram check:\*\*[^\n]*run only S7–S8/);
  assert.match(source, /^## Light route$/m);
  assert.match(source, /handoff\.jsonl/);
  for (const [, file] of source.matchAll(/`((?:docs|src|tests|examples|scripts)\/[^`\s]*)`/g)) {
    await assert.doesNotReject(stat(path.join(root, file)), `Missing product path: ${file}`);
  }
});

test('the research route maps five logical phases; the handoff follows the source loop', async () => {
  const sequence = await read(orderPath);
  assert.match(sequence, /1\. Question — R0/);
  assert.match(sequence, /2\. Mechanism — R1–R5/);
  assert.match(sequence, /3\. Design — R6–R7/);
  assert.match(sequence, /4\. Build — S4–S8/);
  assert.match(sequence, /5\. Comprehension — S9/);
  assert.equal((sequence.match(/^    rect /gm) ?? []).length, 5);
  assert.match(sequence, /machine/i);
  const handoff = await read(path.join(skillRoot, 'assets/artifact-handoff.md'));
  for (const field of ['Current source:', 'Latest build:', 'Claims:', 'Reopen:']) assert.ok(handoff.includes(field), field);
  assert.match(handoff, /scripts\/open-map\.mjs --document/);
});

test('documented reader-task and threshold examples parse with exactly the shared fields', async () => {
  const blocks = jsonBlocks(await read(orderPath));
  const tasksFile = blocks.find(block => Array.isArray(block.tasks));
  const thresholds = blocks.find(block => block.views && !Array.isArray(block.tasks));
  assert.ok(tasksFile && thresholds, 'Both format examples are present');

  assert.deepEqual(Object.keys(tasksFile).sort(), ['schemaVersion', 'tasks']);
  assert.equal(tasksFile.schemaVersion, 1);
  for (const task of tasksFile.tasks) {
    assert.ok(['trace', 'distinction'].includes(task.kind), task.id);
    for (const key of ['id', 'question']) assert.ok(typeof task[key] === 'string' && task[key].length > 0);
    const keys = task.kind === 'trace' ? ['edges', 'id', 'kind', 'question', 'views'] : ['id', 'kind', 'question'];
    assert.deepEqual(Object.keys(task).sort(), keys, task.id);
  }
  assert.ok(tasksFile.tasks.some(task => task.kind === 'trace'));
  assert.ok(tasksFile.tasks.some(task => task.kind === 'distinction'));

  assert.deepEqual(Object.keys(thresholds).sort(), ['exceptions', 'schemaVersion', 'views']);
  assert.equal(thresholds.schemaVersion, 1);
  for (const limits of Object.values(thresholds.views)) {
    assert.ok(Object.values(limits).every(value => Number.isFinite(value)));
  }
  for (const exception of thresholds.exceptions) {
    assert.deepEqual(Object.keys(exception).sort(), ['edge', 'limit', 'metric', 'reason', 'view']);
    assert.ok(Number.isFinite(exception.limit));
  }

  // The format snippets use the small chain contract; its edges form the declared directed path.
  const model = JSON.parse(await read(path.join(root, 'tests/fixtures/chain/model.json')));
  const chain = JSON.parse(await read(path.join(root, 'tests/fixtures/chain/chain.json')));
  const edges = new Map(model.edges.map(edge => [edge.id, edge]));
  const views = new Map(chain.views.map(view => [view.id, view]));
  for (const task of tasksFile.tasks.filter(item => item.kind === 'trace')) {
    for (const viewId of task.views) {
      const view = views.get(viewId);
      assert.ok(view, viewId);
      task.edges.forEach((id, index) => {
        assert.ok(view.edgeIds.includes(id), `${id} in ${viewId}`);
        if (index > 0) assert.equal(edges.get(task.edges[index - 1]).to, edges.get(id).from, `${task.id} breaks at ${id}`);
      });
    }
  }
  for (const exception of thresholds.exceptions) {
    assert.ok(views.get(exception.view)?.edgeIds.includes(exception.edge), `${exception.edge} in ${exception.view}`);
  }
  for (const viewId of Object.keys(thresholds.views)) assert.ok(views.has(viewId), viewId);
});

test('documented examples are accepted by the traceability measure', async () => {
  const { parseReaderTasks, tracesByView, parseThresholds, parsePlacements } = await import('../../scripts/traceability/authoring.mjs');
  const blocks = jsonBlocks(await read(orderPath));
  const model = JSON.parse(await read(path.join(root, 'tests/fixtures/chain/model.json')));
  const chain = JSON.parse(await read(path.join(root, 'tests/fixtures/chain/chain.json')));
  const edges = new Map(model.edges.map(edge => [edge.id, edge]));
  const views = new Map(chain.views.map(view => [view.id, {
    nodes: view.nodeIds.map(id => ({ id })),
    edges: view.edgeIds.map(id => edges.get(id)),
  }]));

  const tasks = parseReaderTasks(blocks.find(block => Array.isArray(block.tasks)));
  const traces = tracesByView(tasks, views);
  assert.ok([...traces.values()].some(list => list.length > 0));
  assert.doesNotThrow(() => parseThresholds(blocks.find(block => block.views && !Array.isArray(block.tasks)), views, traces));
  const placements = blocks.find(block => Array.isArray(block.placements));
  assert.ok(placements, 'Placements example is present');
  assert.doesNotThrow(() => parsePlacements(placements, views));
});
