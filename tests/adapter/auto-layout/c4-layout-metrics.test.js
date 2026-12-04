import assert from 'node:assert/strict';
import test from 'node:test';
import { inspectC4Layout } from '../../../src/adapter/index.js';
import { layoutModel } from '../../../src/adapter/layout.js';
import { layoutEngines } from '../../setup.mjs';

const nodeModel = (id, type = 'Component') => ({ id, technical: { type } });
const nodeShape = (id, x, y, width = 100, height = 60) => ({
  id: `node-${id}`, x, y, width, height,
  customData: { locusMap: { kind: 'node', role: 'shape', semanticId: id } },
});
const edgeShape = (id, points, text = 'edge') => ({
  id: `edge-${id}`, x: 0, y: 0, points, label: { text },
  customData: { locusMap: { kind: 'edge', role: 'arrow', semanticId: id } },
});
const report = ({ nodes, edges, shapes, hints = [] }) => inspectC4Layout({
  nodes, edges, layout: { family: 'semantic', hints },
}, shapes);

test('preflight keeps conservative no-slot diagnostics for labels whose official browser widths exceed the gap', () => {
  const ids = ['reader', 'research', 'author', 'bundle'];
  const model = {
    id: 'browser-width-regression',
    nodes: ids.map(id => ({ id, label: id, body: id, kind: 'component', status: 'current',
      technical: { presentation: 'explained-v4', type: 'Component', responsibility: id } })),
    edges: [
      { id: 'reader-asks', from: 'reader', to: 'research', label: 'publishes AVAILABILITY event', kind: 'call', status: 'current' },
      { id: 'research-admits', from: 'research', to: 'author', label: 'transfers source-backed data', kind: 'call', status: 'current' },
      { id: 'author-builds', from: 'author', to: 'bundle', label: 'writes portable map output', kind: 'flow', status: 'current' },
    ],
    layout: { family: 'semantic', positions: Object.fromEntries(ids.map((id, index) => [id, { x: index * 610, y: 0 }])) },
  };
  const diagnostics = layoutModel(model, layoutEngines).diagnostics
    .filter(item => item.code === 'LABEL_NO_SLOT').map(item => item.path).sort();
  assert.deepEqual(diagnostics, [
    '/layout/labels/author-builds', '/layout/labels/reader-asks', '/layout/labels/research-admits',
  ]);
});

test('C4 metrics count exclusive endpoints, card intersections, back ports and bend limits', () => {
  const nodes = [nodeModel('a'), nodeModel('b'), nodeModel('c')];
  const edges = [
    { id: 'ab', from: 'a', to: 'b' },
    { id: 'ac', from: 'a', to: 'c' },
  ];
  const shapes = [
    nodeShape('a', 0, 0), nodeShape('c', 150, 0), nodeShape('b', 300, 0),
    edgeShape('ab', [[100, 30], [350, 30], [400, 30]]),
    edgeShape('ac', [[100, 30], [100, 120], [250, 120], [250, 60], [200, 60]]),
  ];
  const metrics = report({ nodes, edges, shapes }).metrics;
  assert.ok(metrics.sharedEndpointPairs > 0);
  assert.ok(metrics.edgeForeignCardIntersections > 0);
  assert.ok(metrics.backEntries > 0);
  assert.ok(metrics.edgesOverBendLimit > 0);
  assert.ok(metrics.bendsMax > 2);
});

test('C4 metrics count all three label collision classes independently', () => {
  const nodes = [nodeModel('a'), nodeModel('b'), nodeModel('c'), nodeModel('d')];
  const edges = [
    { id: 'ab', from: 'a', to: 'b' },
    { id: 'cd', from: 'c', to: 'd' },
  ];
  const shapes = [
    nodeShape('a', 0, 80), nodeShape('b', 400, 80),
    nodeShape('c', 180, 70, 40, 60), nodeShape('d', 180, 250, 40, 60),
    edgeShape('ab', [[100, 110], [300, 110]], 'wide label'),
    edgeShape('cd', [[200, 90], [200, 130]], 'wide label'),
  ];
  const metrics = report({ nodes, edges, shapes }).metrics;
  assert.ok(metrics.labelCardOverlaps > 0);
  assert.ok(metrics.labelLabelOverlaps > 0);
  assert.ok(metrics.labelForeignEdgeOverlaps > 0);
});

test('C4 metrics use supplied placed-text boxes when a renderer scene is being measured', () => {
  const nodes = [nodeModel('a'), nodeModel('b'), nodeModel('c')];
  const edges = [{ id: 'ab', from: 'a', to: 'b' }];
  const shapes = [
    nodeShape('a', 0, 80), nodeShape('b', 400, 80), nodeShape('c', 180, 80, 40, 60),
    edgeShape('ab', [[100, 110], [400, 110]], 'wide label'),
  ];
  const model = { nodes, edges, layout: { family: 'semantic', hints: [] } };
  assert.ok(inspectC4Layout(model, shapes).metrics.labelCardOverlaps > 0);
  const labelBoxes = new Map([['ab', { left: 150, top: -100, right: 250, bottom: -80 }]]);
  assert.equal(inspectC4Layout(model, shapes, { labelBoxes }).metrics.labelCardOverlaps, 0);
});

test('C4 metrics derive initiator rows from final unequal-height geometry and use the supplied viewport', () => {
  const nodes = [nodeModel('person', 'Person'), nodeModel('system')];
  const edges = [{ id: 'flow', from: 'person', to: 'system' }];
  const shapes = [
    nodeShape('person', 0, 20, 100, 60), nodeShape('system', 3900, 0, 100, 100),
    edgeShape('flow', [[100, 50], [3900, 50]]),
  ];
  const metrics = report({
    nodes, edges, shapes,
    hints: [{ row: ['person', 'system'] }],
  }).metrics;
  assert.equal(metrics.initiatorsOnTop, true);
  assert.equal(metrics.fitWarning, true);
  assert.ok(metrics.fit < 0.45);
});

test('C4 metrics fail an initiator below the final top row even without a contradictory hint', () => {
  const nodes = [nodeModel('person', 'Person'), nodeModel('system')];
  const edges = [{ id: 'flow', from: 'person', to: 'system' }];
  const shapes = [
    nodeShape('person', 0, 1000), nodeShape('system', 0, 0),
    edgeShape('flow', [[50, 1000], [50, 60]]),
  ];
  assert.equal(report({ nodes, edges, shapes }).metrics.initiatorsOnTop, false);
});

test('C4 metrics fail closed when model node or edge geometry is missing or duplicated', () => {
  const nodes = [nodeModel('a', 'Person'), nodeModel('b')];
  const edges = [{ id: 'ab', from: 'a', to: 'b' }];
  const empty = report({ nodes, edges, shapes: [] });
  assert.equal(empty.complete, false);
  assert.ok(empty.unsupported.some(item => item.includes('a')));
  assert.ok(empty.unsupported.some(item => item.includes('ab')));

  const duplicate = report({ nodes, edges, shapes: [
    nodeShape('a', 0, 0), nodeShape('a', 0, 0), nodeShape('b', 200, 0),
    edgeShape('ab', [[100, 30], [200, 30]]),
  ] });
  assert.equal(duplicate.complete, false);
});

test('C4 metrics diagnose non-finite arrow origins and computed world points without throwing', () => {
  const nodes = [nodeModel('a'), nodeModel('b')];
  const edges = [{ id: 'ab', from: 'a', to: 'b' }];
  for (const arrow of [
    { ...edgeShape('ab', [[100, 30], [200, 30]]), x: Number.NaN },
    { ...edgeShape('ab', [[Number.MAX_VALUE, 30], [Number.MAX_VALUE, 60]]), x: Number.MAX_VALUE },
  ]) {
    let result;
    assert.doesNotThrow(() => { result = report({ nodes, edges, shapes: [
      nodeShape('a', 0, 0), nodeShape('b', 300, 0), arrow,
    ] }); });
    assert.equal(result.complete, false);
    assert.ok(result.unsupported.includes('edge:ab:invalid'), JSON.stringify(result));
  }
});

test('C4 metrics count non-facing ends and excessive route detour', () => {
  const nodes = [nodeModel('a'), nodeModel('b')];
  const edges = [{ id: 'ab', from: 'a', to: 'b' }];
  const shapes = [
    nodeShape('a', 0, 0), nodeShape('b', 300, 0),
    edgeShape('ab', [[50, 0], [50, -200], [350, -200], [350, 0]]),
  ];
  const metrics = report({ nodes, edges, shapes }).metrics;
  assert.equal(metrics.nonFacingEnds, 2);
  assert.ok(metrics.detourMax > 1.6);
});

test('fit metric delegates to the shared camera calculation without clamping zoom to one', () => {
  const nodes = [nodeModel('a')];
  const metrics = inspectC4Layout({ nodes, edges: [], layout: { family: 'semantic' } }, [
    nodeShape('a', 0, 0, 100, 60),
  ], { viewport: { width: 1898, height: 909 } }).metrics;
  assert.ok(metrics.fit > 1);
});
