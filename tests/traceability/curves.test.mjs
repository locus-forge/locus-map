import assert from 'node:assert/strict';
import test from 'node:test';
import { measureRoute } from '@locus-forge/locus-draw/geometry';
import { geometryFromElements, measureElements } from '../../scripts/traceability/view.mjs';
import { measureGeometry, measureLabels, measureTrace } from '../../scripts/traceability/metrics.mjs';
import { evaluateThresholds } from '../../scripts/traceability/authoring.mjs';
import { polylineLength, properCross, segmentsOf } from '../../scripts/traceability/geometry.mjs';

const nodes = new Map(['a', 'b', 'c', 'd'].map((id, i) => [id, {
  box: { x: i * 300 - 400, y: -300, width: 40, height: 40 },
}]));
const arch = [[0, 0], [100, 100], [200, 0]];
const edge = (points, curved = false, id = 'e') => ({ id, from: 'a', to: 'b', points,
  ...(curved ? { roundness: { type: 2 }, roughness: 0, angle: 0 } : {}) });
const probe = (points, id = 'cut') => ({ ...edge(points, false, id), from: 'c', to: 'd' });
const route = e => measureRoute({ x: 0, y: 0, ...e });
const oldCrossings = (a, b) => segmentsOf(a.points).flatMap(x => segmentsOf(b.points).map(y => properCross(x, y))).filter(Boolean).length;
const record = measured => ({ view: 'v', metrics: measured.metrics, edges: measured.perEdge, traces: {
  t: measureTrace(measured, ['e']),
} });

for (const [name, points] of [['straight', [[0, 0], [200, 0]]], ['polyline', arch]]) {
  test(`${name}: known crossing and separated paths retain legacy counts`, () => {
    const own = edge(points);
    const cross = probe([[50, -20], [50, 120]]);
    const clear = probe([[250, -20], [250, 120]]);
    for (const [other, expected] of [[cross, 1], [clear, 0]]) {
      assert.equal(route(own).intersectsPath(route(other)), Boolean(expected));
      const m = measureGeometry(nodes, [own, other]);
      assert.equal(m.metrics.crossingPairs, expected);
      assert.equal(m.applicability.notApplicable.length, 0);
    }
    assert.equal(measureGeometry(nodes, [own]).perEdge[0].length, polylineLength(points));
  });
  test(`${name}: known label overlap and clear label`, () => {
    const foreign = edge(points, false, 'foreign');
    const owner = probe([[300, 200], [400, 200]], 'label-owner');
    const y = name === 'straight' ? 0 : 50;
    for (const [label, expected] of [[{ left: 48, right: 52, top: y - 2, bottom: y + 2 }, 1],
      [{ left: 248, right: 252, top: y - 2, bottom: y + 2 }, 0]]) {
      const m = measureLabels(nodes, [owner, foreign], new Map([[owner.id, label]]));
      assert.equal(m.metrics.labelOnForeignEdge, expected);
    }
  });
}

test('curve: known native crossing missed by control polyline cannot pass a zero threshold', () => {
  const own = edge(arch, true), other = probe([[48, 62], [52, 62]]);
  assert.equal(oldCrossings(own, other), 0, 'old false success');
  assert.equal(route(own).intersectsPath(route(other)), true, 'native path crosses the short probe');
  const m = measureGeometry(nodes, [own, other]);
  assert.equal(m.metrics.crossingPairs, null);
  assert.equal(m.detail.crossings, null);
  assert.equal(measureTrace(m, ['cut']).crossings, null, 'a polyline trace still has a foreign curve');
  const thresholds = { schemaVersion: 1, views: { v: { crossingPairs: 0, 'trace.t.crossings': 0, bendsMax: 9 } }, exceptions: [] };
  const evaluated = evaluateThresholds(thresholds, [record(m)]);
  assert.equal(evaluated.passed, false);
  assert.equal(evaluated.failed.length, 3);
});

test('curve: a known clear path remains explicitly unmeasured by legacy crossing definitions', () => {
  const own = edge(arch, true), other = probe([[248, 62], [252, 62]]);
  assert.equal(route(own).intersectsPath(route(other)), false);
  const m = measureGeometry(nodes, [own, other]);
  assert.equal(m.metrics.crossingPairs, null);
  assert.deepEqual(m.applicability.nativeCurveEdges, ['e']);
});

test('curve: label hit between editable points fixes false success; control-chord hit is clear', () => {
  const own = probe([[300, 200], [400, 200]], 'label-owner');
  const curve = edge(arch, true, 'foreign');
  const curvedHit = { left: 48, right: 52, top: 60, bottom: 67 };
  const chordHit = { left: 48, right: 52, top: 48, bottom: 52 };
  const labels = box => new Map([[own.id, box]]);
  assert.equal(measureLabels(nodes, [own, edge(arch, false, 'foreign')], labels(curvedHit)).metrics.labelOnForeignEdge, 0);
  assert.equal(measureLabels(nodes, [own, curve], labels(curvedHit)).metrics.labelOnForeignEdge, 1);
  assert.equal(measureLabels(nodes, [own, curve], labels(chordHit)).metrics.labelOnForeignEdge, 0);
  assert.equal(measureLabels(nodes, [own, curve], labels({ left: 248, right: 252, top: 60, bottom: 67 })).metrics.labelOnForeignEdge, 0);
});

test('curve length uses Draw and legacy bends, reversals, runs, hugs and L1 detour are not applicable', () => {
  const own = edge(arch, true), m = measureGeometry(nodes, [own]);
  const native = route(own), result = m.perEdge[0];
  assert.equal(result.length, native.length);
  assert.equal(result.lengthError, native.lengthError);
  assert(result.length > polylineLength(arch) + 5);
  for (const key of ['bends', 'reversals', 'spurs', 'uTurns', 'hugs', 'alignedButBent', 'zigzag', 'shortest', 'excessPath', 'detourCard']) assert.equal(result[key], null, key);
  for (const key of m.applicability.notApplicable) assert.equal(m.metrics[key], null, key);
  for (const key of ['nodeCount', 'edgeCount', 'cardOverlaps', 'portInversions', 'leftwardEdges', 'lengthTotal']) assert.equal(typeof m.metrics[key], 'number', key);
  assert.equal(measureTrace(m, ['e']).bends, null);
});

test('curve preserves absolute editing points and native representation from a scene', () => {
  const model = { nodes: [], edges: [{ id: 'e', from: 'a', to: 'b' }] };
  const arrow = { type: 'arrow', x: 30, y: 40, points: arch, roundness: { type: 2 }, roughness: 0, angle: 0,
    customData: { locusMap: { kind: 'edge', role: 'arrow', semanticId: 'e' } } };
  const extracted = geometryFromElements(model, [arrow]).edges[0];
  assert.equal(extracted.route.kind, 'native-curve');
  assert.deepEqual(extracted.points, [[30, 40], [130, 140], [230, 40]]);
  assert(Math.abs(extracted.route.length - route(edge(arch, true)).length) < 1e-9);
  assert.deepEqual(arrow.points, arch, 'measurement does not rewrite saved editable points');
  assert.throws(() => geometryFromElements(model, [{ ...arrow, roughness: 1 }]), { code: 'UNSUPPORTED_ROUTE_GEOMETRY' });
});

test('card and label boxes are independent of native route shape', () => {
  const cardNodes = new Map([['a', { box: { x: 0, y: 0, width: 40, height: 40 } }], ['b', { box: { x: 300, y: 0, width: 40, height: 40 } }]]);
  const a = edge(arch, true), b = edge([[400, 100], [500, 100]], false, 'b');
  const labels = new Map([['e', { left: 10, right: 30, top: 10, bottom: 30 }], ['b', { left: 20, right: 40, top: 20, bottom: 40 }]]);
  const m = measureLabels(cardNodes, [a, b], labels);
  assert.equal(m.metrics.labelOnCard, 2);
  assert.equal(m.metrics.labelOnLabel, 1);
});

test('view masks inherited C4 bend/L1 metrics and uses native bounds for Fit', () => {
  const model = { id: 'm', nodes: ['a', 'b'].map(id => ({ id })), edges: [{ id: 'e', from: 'a', to: 'b' }], layout: { family: 'semantic', hints: [] } };
  const mapping = (kind, role, semanticId) => ({ locusMap: { modelId: 'm', kind, role, semanticId } });
  const elements = [
    ...['a', 'b'].map((id, i) => ({ id, type: 'rectangle', x: i * 100, y: i * 100, width: 1, height: 1, customData: mapping('node', 'shape', id) })),
    { id: 'arrow-e', type: 'arrow', x: 0, y: 0, points: [[0, 0], [100, 0], [100, 100]], roundness: { type: 2 }, roughness: 0, angle: 0,
      customData: mapping('edge', 'arrow', 'e') },
  ];
  const measured = measureElements(model, elements, { source: 'scene', shortestPaths: false });
  for (const key of measured.applicability.c4NotApplicable) assert.equal(measured.c4[key], null, key);
  const limits = Object.fromEntries(measured.applicability.c4NotApplicable.map(key => [`c4.${key}`, 0]));
  const checked = evaluateThresholds({ schemaVersion: 1, views: { [model.id]: limits }, exceptions: [] }, [measured]);
  assert.equal(checked.passed, false);
  assert.equal(checked.failed.length, measured.applicability.c4NotApplicable.length);
  assert(checked.failed.every(item => item.value === null && item.note === 'not measured in this mode'));
  assert(measured.fit.width > 101 || measured.fit.height > 101, 'native overshoot contributes to bounds');
});
