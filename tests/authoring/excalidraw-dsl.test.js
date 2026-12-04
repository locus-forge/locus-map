import assert from 'node:assert/strict';
import test from 'node:test';
import { composeDslModel } from '../../src/authoring/excalidrawDsl.js';
import { parseAndValidate } from '../../src/contract/index.js';
import { syntheticModel } from '../chain/fixtures.js';

const semantics = ({ layout, ...model }) => model;
const failedWith = code => error => error.diagnostics?.some(item => item.code === code);

test('the installed DSL composes Map cards and keeps every semantic value', () => {
  const input = syntheticModel();
  input.edges[2].condition = 'Only when a request was accepted.';
  input.nodes[0].status = 'proposed';
  const original = structuredClone(input);
  const model = composeDslModel(input, ({ nodes, layout }) => layout.column({
    entry: nodes.actor,
    components: layout.row({ system: nodes.system, api: nodes.api, store: nodes.store }, { gap: 140, align: 'center' }),
  }, { x: 80, y: 100, gap: 180 }));
  assert.deepEqual(semantics(model), semantics(parseAndValidate(input)));
  assert.deepEqual(input, original);
  assert.ok(Object.isFrozen(model));
  assert.deepEqual(model.layout.positions.actor, { x: 80, y: 100 });
  assert.ok(model.layout.positions.api.x > model.layout.positions.system.x);
  assert.ok(model.layout.positions.api.y > model.layout.positions.actor.y);
  assert.equal(model.edges[2].order, 1);
  assert.equal(model.edges[2].condition, input.edges[2].condition);
});

test('composition refuses missing, repeated, foreign and changed node blocks', () => {
  const input = syntheticModel();
  assert.throws(() => composeDslModel(input, ({ nodes, layout }) => layout.group({ actor: nodes.actor })), failedWith('DSL_NODE_COVERAGE'));
  assert.throws(() => composeDslModel(input, ({ nodes, layout }) => layout.group({ ...nodes, again: nodes.actor })), failedWith('DSL_NODE_COVERAGE'));
  assert.throws(() => composeDslModel(input, ({ nodes, layout }) => {
    const result = layout.group(nodes);
    result.elements.push({ type: 'arrow' });
    return result;
  }), failedWith('UNSUPPORTED_DSL_ELEMENT'));
  assert.throws(() => composeDslModel(input, ({ nodes, layout }) => {
    nodes.actor.elements[0].width++;
    return layout.group(nodes);
  }), failedWith('DSL_NODE_CHANGED'));
});

test('unsupported families, async callbacks, invalid geometry and callback errors never succeed', () => {
  for (const family of ['component', 'sequence']) {
    const input = syntheticModel();
    if (family === 'sequence') input.edges = input.edges.filter(edge => edge.kind === 'sequence');
    input.layout = { family };
    assert.throws(() => composeDslModel(input, () => {}), failedWith('DSL_ARRANGE_UNSUPPORTED'));
  }
  assert.throws(() => composeDslModel(syntheticModel(), async () => {}), failedWith('DSL_GROUP_REQUIRED'));
  assert.throws(() => composeDslModel(syntheticModel(), () => ({ type: 'excalidraw', elements: [] })), failedWith('DSL_GROUP_REQUIRED'));
  assert.throws(() => composeDslModel(syntheticModel(), null), failedWith('DSL_CALLBACK_REQUIRED'));
  assert.throws(() => composeDslModel(syntheticModel(), ({ nodes, layout }) => layout.row(nodes, { x: 100001 })), failedWith('OUT_OF_RANGE'));
  const failure = new Error('Authoring failed');
  assert.throws(() => composeDslModel(syntheticModel(), () => { throw failure; }), error => error === failure);
});
