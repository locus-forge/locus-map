import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { indexModel } from '../../src/contract/index.js';
import { projectView } from '../../src/adapter/index.js';
import { directedPath } from '../../src/viewer/directedPath.js';

const modelFor = (edges = [], ids = ['A', 'B', 'C', 'D', 'E']) => ({
  schemaVersion: 1, id: 'path-example', title: 'Directed path example', layout: { family: 'semantic' },
  nodes: ids.map(id => ({ id, label: id, body: `Example node ${id}.`, kind: 'service', status: 'current', evidence: [],
    technical: { presentation: 'explained-v4', type: 'Component', responsibility: `Example node ${id}.` } })),
  edges: edges.map(([id, from, to, condition]) => ({ id, from, to, label: id, kind: 'call', status: 'current', evidence: [], ...(condition === undefined ? {} : { condition }) })),
});
const found = (nodeIds, edgeIds, alternatives = false) => ({ status: 'found', nodeIds, edgeIds, alternatives });

test('a directed relation is followed forward only, and disconnected nodes have no path', () => {
  const indexes = indexModel(modelFor([['ab', 'A', 'B']]));
  assert.deepEqual(directedPath(indexes, 'A', 'B'), found(['A', 'B'], ['ab']));
  assert.deepEqual(directedPath(indexes, 'B', 'A'), { status: 'none' });
  assert.deepEqual(directedPath(indexes, 'A', 'C'), { status: 'none' });
});

test('equal shortest paths fix the first parent by edge ID, independently of model edge order', () => {
  const model = modelFor([['z-ab', 'A', 'B'], ['a-ac', 'A', 'C'], ['b-bd', 'B', 'D'], ['z-cd', 'C', 'D']]);
  const expected = found(['A', 'C', 'D'], ['a-ac', 'z-cd'], true);
  for (let shift = 0; shift < model.edges.length; shift++) {
    const edges = [...model.edges.slice(shift), ...model.edges.slice(0, shift)].reverse();
    assert.deepEqual(directedPath(indexModel({ ...model, edges }), 'A', 'D'), expected);
  }
});

test('parallel edges are distinct shortest sequences; their alternatives propagate after merging', () => {
  const indexes = indexModel(modelFor([['z-ab', 'A', 'B'], ['a-ab', 'A', 'B'], ['bc', 'B', 'C']]));
  assert.deepEqual(directedPath(indexes, 'A', 'B'), found(['A', 'B'], ['a-ab'], true));
  assert.deepEqual(directedPath(indexes, 'A', 'C'), found(['A', 'B', 'C'], ['a-ab', 'bc'], true));
});

test('a shorter route wins over a longer route with a smaller first edge ID', () => {
  const indexes = indexModel(modelFor([['a-ab', 'A', 'B'], ['b-bc', 'B', 'C'], ['z-ac', 'A', 'C']]));
  assert.deepEqual(directedPath(indexes, 'A', 'C'), found(['A', 'C'], ['z-ac']));
});

test('cycles and self-loops terminate without becoming shortest-path alternatives', () => {
  const indexes = indexModel(modelFor([['aa', 'A', 'A'], ['ab', 'A', 'B'], ['ba', 'B', 'A'], ['bc', 'B', 'C'], ['cc', 'C', 'C']]));
  assert.deepEqual(directedPath(indexes, 'A', 'C'), found(['A', 'B', 'C'], ['ab', 'bc']));
  assert.deepEqual(directedPath(indexes, 'A', 'D'), { status: 'none' });
});

test('same start and end is one node with no relations or alternatives, including a self-loop', () => {
  assert.deepEqual(directedPath(indexModel(modelFor([['aa', 'A', 'A']])), 'A', 'A'), found(['A'], []));
});

test('missing and non-string endpoints are invalid, with start checked first', () => {
  const indexes = indexModel(modelFor());
  for (const id of ['missing', '', null, undefined, 1, {}, ['A']]) {
    assert.deepEqual(directedPath(indexes, id, 'missing'), { status: 'invalid', endpoint: 'start', code: 'NODE_NOT_IN_VIEW' });
    assert.deepEqual(directedPath(indexes, 'A', id), { status: 'invalid', endpoint: 'end', code: 'NODE_NOT_IN_VIEW' });
  }
});

test('a full-model node outside the projected view is invalid; hidden relations cannot supply a path', () => {
  const read = name => JSON.parse(readFileSync(new URL(`../fixtures/chain/${name}.json`, import.meta.url)));
  const model = read('model'), chain = read('chain');
  assert.ok(indexModel(model).nodesById.has('actor'));
  const indexes = indexModel(projectView(model, chain, 'support-components'));
  assert.deepEqual(directedPath(indexes, 'actor', 'api'), { status: 'invalid', endpoint: 'start', code: 'NODE_NOT_IN_VIEW' });
  assert.deepEqual(directedPath(indexes, 'api', 'actor'), { status: 'invalid', endpoint: 'end', code: 'NODE_NOT_IN_VIEW' });
  assert.deepEqual(directedPath(indexes, 'api', 'store'), { status: 'none' });
  assert.deepEqual(directedPath(indexes, 'system', 'api'), found(['system', 'api'], ['contains-api']));
});

test('returned IDs reach the unchanged full condition; result and path arrays are frozen', () => {
  const condition = '  Input is ready.\n' + 'All declared requirements must hold. '.repeat(40);
  const indexes = indexModel(modelFor([['ab', 'A', 'B', condition]]));
  const before = structuredClone([...indexes.outgoingByNodeId]);
  const result = directedPath(indexes, 'A', 'B');
  assert.equal(indexes.edgesById.get(result.edgeIds[0]).condition, condition);
  for (const value of [result, result.nodeIds, result.edgeIds, directedPath(indexes, 'B', 'A'), directedPath(indexes, null, 'B')]) assert.ok(Object.isFrozen(value));
  assert.deepEqual([...indexes.outgoingByNodeId], before);
});

test('edge ordering matches plain code-unit comparison, including prefixes and punctuation', () => {
  const ids = ['a', 'a-', 'a.', 'a0', 'a:', 'aA', 'a_', 'aa', 'Z', '0'];
  const indexes = indexModel(modelFor(ids.map(id => [id, 'A', 'B'])));
  assert.deepEqual(directedPath(indexes, 'A', 'B'), found(['A', 'B'], [ids.toSorted((a, b) => a < b ? -1 : a > b ? 1 : 0)[0]], true));
  for (const id of ids) {
    const suffixes = ids.filter(value => value >= id);
    assert.equal(directedPath(indexModel(modelFor(suffixes.map(value => [value, 'A', 'B']))), 'A', 'B').edgeIds[0], id);
  }
});

test('a long directed chain uses an iterative queue and reconstructs every edge in order', () => {
  const ids = Array.from({ length: 500 }, (_, index) => `node-${index}`);
  const edges = ids.slice(1).map((id, index) => [`edge-${index}`, ids[index], id]);
  const result = directedPath(indexModel(modelFor(edges, ids)), ids[0], ids.at(-1));
  assert.deepEqual(result, found(ids, edges.map(([id]) => id)));
});
