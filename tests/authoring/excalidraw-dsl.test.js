import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { composeDslModel } from '../../src/authoring/excalidrawDsl.js';
import { compileDiagramSource } from '../../src/authoring/diagramSource.js';
import { createSceneSkeleton } from '../../src/adapter/skeleton.js';
import { parseAndValidate } from '../../src/contract/index.js';
import { syntheticModel } from '../chain/fixtures.js';
import { layoutEngines } from '../setup.mjs';

const semantics = ({ layout, ...model }) => model;
const failedWith = code => error => error.diagnostics?.some(item => item.code === code);

function decision() {
  const input = JSON.parse(readFileSync(new URL('../fixtures/scenario.json', import.meta.url), 'utf8'));
  input.layout.family = 'decision';
  return input;
}

test('a compact decision can send an offset exit directly left or right and keep its continuation below', () => {
  for (const direction of [-1, 1]) {
    const input = decision();
    const model = composeDslModel(input, ({ nodes, layout }) => {
      layout.directBranch('gate-no');
      const spine = layout.column({ input: nodes.input, gate: nodes.gate, yes: nodes.yes }, { x: 544, gap: 112 });
      const exit = layout.column({ no: nodes.no }, { x: 544 + direction * 544, y: nodes.yes.bounds.top });
      return layout.group({ spine, exit });
    });
    assert.deepEqual(semantics(model), semantics(parseAndValidate(input)));
    assert.deepEqual(Object.keys(model.layout.routes), ['gate-no']);
    const arrows = createSceneSkeleton(model, layoutEngines).filter(e => e.type === 'arrow');
    const arrow = arrows.find(e => e.customData?.locusMap?.semanticId === 'gate-no');
    const [dx, dy] = arrow.points.at(-1);
    assert.equal(Math.sign(dx), direction);
    assert.ok(dy > 0);
    assert.ok(arrow.points.every(([x, y]) => Math.abs(x * dy - y * dx) < 1e-6));
    assert.ok(arrows.find(e => e.customData?.locusMap?.semanticId === 'gate-yes').points.every(([x]) => x === 0));
  }
});

test('direct branches refuse a foreign or unguarded edge, an existing route and an obstructed exit', () => {
  const arrange = id => ({ nodes, layout }) => {
    layout.directBranch(id);
    return layout.row({ input: nodes.input, gate: nodes.gate, yes: nodes.yes, no: nodes.no }, { gap: 140 });
  };
  const input = decision();
  for (const id of ['unknown', 'input-gate']) {
    assert.throws(() => composeDslModel(input, arrange(id)), failedWith('DSL_BRANCH_EDGE'));
  }
  assert.throws(() => composeDslModel(input, arrange('gate-no')), failedWith('DSL_BRANCH_BLOCKED'));
  assert.throws(() => composeDslModel(input, ({ nodes, layout }) => {
    layout.directBranch('gate-no');
    return layout.column(nodes, { gap: 120 });
  }), failedWith('DSL_BRANCH_BLOCKED'));
  input.layout.routes = { 'gate-no': { sourceSide: 'bottom', targetSide: 'top' } };
  assert.throws(() => composeDslModel(input, arrange('gate-no')), failedWith('DSL_BRANCH_CONFLICT'));
  const retained = composeDslModel(input, ({ nodes, layout }) => layout.column(nodes, { gap: 120 }));
  assert.deepEqual(retained.layout.routes, input.layout.routes);
  input.layout = { family: 'semantic' };
  assert.throws(() => composeDslModel(input, arrange('gate-no')), failedWith('DSL_BRANCH_EDGE'));
});

test('a diagram profile keeps its own routing even with a decision family and a guarded decision edge', () => {
  const { model } = compileDiagramSource({
    schemaVersion: 1, id: 'check', title: 'Review', profile: 'editorial-v5',
    nodes: [{ id: 'gate', kind: 'decision', label: 'Ready?' }, { id: 'no', kind: 'component', label: 'Pause' }],
    relations: [{ id: 'gate-no', from: 'gate', to: 'no', label: 'Pause', condition: 'Not ready' }],
    layout: { mode: 'auto', routing: 'orthogonal' },
  });
  const editorial = structuredClone(model);
  editorial.layout.family = 'decision';
  editorial.edges[0].kind = 'decision';
  assert.throws(() => composeDslModel(editorial, ({ layout }) => layout.directBranch('gate-no')), failedWith('DSL_BRANCH_EDGE'));
});

test('an explained decision keeps the explicit continuation when only its exit is direct', () => {
  const input = JSON.parse(readFileSync(new URL('../fixtures/contract/decision.json', import.meta.url), 'utf8'));
  input.layout.routes = { 'accept-valid': { sourceSide: 'bottom', targetSide: 'top' } };
  const model = composeDslModel(input, ({ nodes, layout }) => {
    const spine = layout.column({ gate: nodes['valid-request'], approved: nodes.accepted }, { gap: 130 });
    const exit = layout.column({ stop: nodes.rejected }, { x: spine.bounds.right + 240, y: nodes.accepted.bounds.top });
    layout.directBranch('reject-invalid');
    return layout.group({ spine, exit });
  });
  assert.deepEqual(model.layout.routes, {
    ...input.layout.routes, 'reject-invalid': { sourceSide: 'right', targetSide: 'left' },
  });
});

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
