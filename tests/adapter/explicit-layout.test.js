import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseAndValidate, validateModel } from '../../src/contract/index.js';
import { boundTextBox, createSceneSkeleton as createSceneSkeletonRaw, inspectLayout, semanticElementId } from '../../src/adapter/index.js';
import { normalizeConvertedElements } from '../../src/adapter/conversion.js';
import { layoutEngines } from '../setup.mjs';
const createSceneSkeleton = input => createSceneSkeletonRaw(input, layoutEngines);
const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const model = read('../fixtures/explicit-layout/minimal.json');
const before = structuredClone(model); before.layout.positions.c = { x: 600, y: 0 };
const shape = (elements, id) => elements.find(e => e.id === semanticElementId('node', id));
const simplify = points => points.filter((point, index) => {
  if (index === 0 || index === points.length - 1) return true;
  const previous = points[index - 1], next = points[index + 1];
  return Math.abs((point.x - previous.x) * (next.y - point.y) - (point.y - previous.y) * (next.x - point.x)) > 1e-6;
});
const diagnosticGeometry = skeleton => skeleton
  .filter(element => ['shape', 'arrow'].includes(element.customData?.locusMap?.role))
  .map(source => {
    const { label, ...element } = structuredClone(source);
    Object.assign(element, { angle: element.angle ?? 0, isDeleted: false, roundness: element.roundness ?? null });
    if (Array.isArray(element.points)) {
      element.width ??= Math.max(...element.points.map(point => point[0])) - Math.min(...element.points.map(point => point[0]));
      element.height ??= Math.max(...element.points.map(point => point[1])) - Math.min(...element.points.map(point => point[1]));
    }
    return element;
  });

test('the small fixture changes only geometry', () => {
  assert.deepEqual({ ...model, layout: null }, { ...before, layout: null });
  assert.equal(validateModel(model).valid, true);
});

test('the explicit browser before/after fixture retains one real foreign-card crossing to improve', () => {
  const oldQuality = inspectLayout(diagnosticGeometry(createSceneSkeleton(before)));
  const newQuality = inspectLayout(diagnosticGeometry(createSceneSkeleton(model)));
  assert.equal(oldQuality.complete, true);
  assert.equal(newQuality.complete, true);
  assert.ok(oldQuality.counts.edgeNodeIntersections > 0);
  assert.equal(newQuality.counts.edgeNodeIntersections, 0);
});

test('explicit positions are absolute top-left overrides, input stays unchanged and other nodes retain presets', () => {
  const automatic = structuredClone(before);
  automatic.layout = { family: 'semantic', direction: 'LR', nodeHints: before.layout.nodeHints ?? {} };
  const partial = structuredClone(automatic);
  partial.layout.positions = { c: { x: -12.5, y: 2200 } };
  const frozen = parseAndValidate(partial), base = createSceneSkeleton(automatic), explicit = createSceneSkeleton(frozen);
  assert.equal(shape(explicit, 'c').x, -12.5);
  assert.equal(shape(explicit, 'c').y, 2200);
  for (const node of automatic.nodes.filter(n => n.id !== 'c')) assert.deepEqual(shape(explicit, node.id), shape(base, node.id));
  assert.deepEqual(partial.layout.positions, { c: { x: -12.5, y: 2200 } });
  assert.deepEqual(createSceneSkeleton(frozen), explicit);
});

test('explicit route uses side midpoints and interior world coordinates with canonical bindings', () => {
  const elements = createSceneSkeleton(model);
  const edge = elements.find(e => e.id === semanticElementId('edge', 'cb', 'arrow'));
  const from = shape(elements, 'c'), to = shape(elements, 'b');
  const points = edge.points.map(([x, y]) => ({ x: edge.x + x, y: edge.y + y }));
  assert.deepEqual(simplify(points), [{ x: from.x + from.width / 2, y: from.y + from.height }, ...model.layout.routes['cb'].waypoints, { x: to.x + to.width, y: to.y + to.height / 2 }]);
  assert.equal(edge.start.id, from.id); assert.equal(edge.end.id, to.id); assert.equal(edge.roundness, null);
  assert.ok(shape(elements, 'c').y > shape(elements, 'a').y + shape(elements, 'a').height);
});

test('fresh conversion normalization reverses the official endpoint nudge without moving authored waypoints', () => {
  const skeleton = createSceneSkeleton(model);
  const id = semanticElementId('edge', 'ac', 'arrow');
  const planned = skeleton.find(element => element.id === id);
  const converted = structuredClone(skeleton);
  const nudged = converted.find(element => element.id === id);
  nudged.points[0] = [nudged.points[0][0] + 0.5, nudged.points[0][1] + 0.5];
  nudged.points.at(-1)[0] -= 0.5;
  nudged.points.at(-1)[1] -= 0.5;
  const span = points => ({
    width: Math.max(...points.map(point => point[0])) - Math.min(...points.map(point => point[0])),
    height: Math.max(...points.map(point => point[1])) - Math.min(...points.map(point => point[1])),
  });
  Object.assign(nudged, span(nudged.points), {
    lastCommittedPoint: null,
    startBinding: { elementId: planned.start.id, focus: 0.25, gap: 1 },
    endBinding: { elementId: planned.end.id, focus: -0.25, gap: 1 },
  });

  const actual = normalizeConvertedElements(converted, skeleton).find(element => element.id === id);
  assert.deepEqual(actual.points, planned.points);
  assert.deepEqual({ width: actual.width, height: actual.height }, span(planned.points));
  assert.equal(actual.lastCommittedPoint, null);
  assert.deepEqual(actual.startBinding, nudged.startBinding);
  assert.deepEqual(actual.endBinding, nudged.endBinding);
  const labelBox = boundTextBox({ type: 'text', angle: 0, width: 80, height: 20 }, {
    ...actual, angle: 0, isDeleted: false, roundness: null, elbowed: false,
  });
  const middle = planned.points[Math.floor(planned.points.length / 2)];
  assert.deepEqual([labelBox.x + labelBox.width / 2, labelBox.y + labelBox.height / 2],
    [planned.x + middle[0], planned.y + middle[1]]);
  const world = actual.points.map(([x, y]) => ({ x: actual.x + x, y: actual.y + y }));
  const from = shape(skeleton, 'a'), to = shape(skeleton, 'c');
  assert.deepEqual(simplify(world), [
    { x: from.x + from.width / 2, y: from.y + from.height },
    ...model.layout.routes['ac'].waypoints,
    { x: to.x, y: to.y + to.height / 2 },
  ]);
});

test('explicit route does not inherit reciprocal heuristic offsets; input order is irrelevant', () => {
  const candidate = structuredClone(model);
  candidate.edges.push({ ...candidate.edges[0], id: 'reverse', from: candidate.edges[0].to, to: candidate.edges[0].from });
  const first = createSceneSkeleton(candidate);
  const wanted = createSceneSkeleton(model).find(e => e.id === semanticElementId('edge', 'ab', 'arrow'));
  const routed = first.find(e => e.id === wanted.id);
  const world = edge => simplify(edge.points.map(([x,y]) => ({x:edge.x+x,y:edge.y+y})));
  assert.deepEqual(world(routed), world(wanted));
  assert.deepEqual([routed.start,routed.end], [wanted.start,wanted.end]);
  candidate.nodes.reverse(); candidate.edges.reverse();
  assert.deepEqual(createSceneSkeleton(candidate), first);
});

test('decision positions/routes supported, component/sequence explicit geometry fail closed', () => {
  const candidate = structuredClone(model); candidate.layout.family = 'decision';
  assert.equal(validateModel(candidate).valid, true);
  assert.equal(shape(createSceneSkeleton(candidate), 'c').y, 1400);
  for (const family of ['component', 'sequence']) for (const key of ['positions', 'routes']) {
    const value = read(`../fixtures/contract/${family}.json`); value.layout[key] = {};
    assert.ok(validateModel(value).diagnostics.some(d => d.code === 'UNSUPPORTED_LAYOUT' && d.path === `/layout/${key}`));
  }
});

test('malformed geometry, references, bounds and unknown fields produce diagnostic JSON Pointers', () => {
  const cases = [
    [m => m.layout.positions.c.x = '1', '/layout/positions/c/x'],
    [m => m.layout.positions.c.y = 100001, '/layout/positions/c/y'],
    [m => m.layout.positions.c.z = 1, '/layout/positions/c/z'],
    [m => m.layout.positions.c = null, '/layout/positions/c'],
    [m => m.layout.positions.missing = { x: 0, y: 0 }, '/layout/positions/missing'],
    [m => m.layout.routes.missing = { sourceSide: 'left', targetSide: 'right' }, '/layout/routes/missing'],
    [m => m.layout.routes['ab'].sourceSide = 'auto', '/layout/routes/ab/sourceSide'],
    [m => delete m.layout.routes['ab'].targetSide, '/layout/routes/ab/targetSide'],
    [m => m.layout.routes['ab'].waypoints = [], '/layout/routes/ab/waypoints'],
    [m => m.layout.routes['ab'].waypoints = Array(17).fill({ x: 0, y: 0 }), '/layout/routes/ab/waypoints'],
    [m => m.layout.routes['ab'].waypoints = [[1, 2]], '/layout/routes/ab/waypoints/0'],
    [m => m.layout.routes['ab'].waypoints = [{ x: 1 }], '/layout/routes/ab/waypoints/0/y'],
  ];
  for (const [mutate, path] of cases) { const m = structuredClone(model); mutate(m); const result = validateModel(m); assert.equal(result.valid, false); assert.ok(result.diagnostics.some(d => d.path === path), JSON.stringify(result)); }
  for (const x of [NaN, Infinity, -Infinity]) { const m = structuredClone(model); m.layout.positions.c.x = x; assert.equal(validateModel(m).valid, false); }
  assert.throws(() => parseAndValidate(JSON.stringify(model).replace('"x":0', '"x":0,"x":1')));
});

const mapping = (kind, id, role) => ({ locusMap: { kind, semanticId: id, role } });
const rect = (id, x, y, width = 20, height = 20) => ({ id, type: 'rectangle', x, y, width, height, angle: 0, customData: mapping('node', id, 'shape') });
const text = (id, x, y, containerId = null) => ({ id, type: 'text', x, y, width: 20, height: 20, angle: 0, containerId });
const arrow = (id, x, y, points) => ({ id, type: 'arrow', x, y, width: 100, height: 100, angle: 0, points, roundness: null, customData: mapping('edge', id, 'arrow') });

test('clearance preserves old endpoint shape exemptions and new profiles count endpoint interiors', () => {
  const a = arrow('a', 0, 10, [[0, 0], [100, 0]]); a.startBinding = { elementId: 'source' };
  const elements = [a, rect('source', -10, 0), rect('obstacle', 40, 0), text('own', 20, 0, 'a'), text('other', 60, 0)];
  const original = structuredClone(elements), result = inspectLayout(elements);
  assert.equal(result.complete, true);
  assert.deepEqual(result.counts, { edgeNodeIntersections: 1, edgeTextIntersections: 1, edgeCrossings: 0, nodeOverlaps: 0, textOverlaps: 0, textNodeOverlaps: 0,
    glyphTextOverlaps: 0 });
  assert.deepEqual(elements, original);
  elements[1].customData.locusMapPresentation = 'editorial-v1';
  assert.equal(inspectLayout(elements).counts.edgeNodeIntersections, 2);
  elements[2].y = 10; // only touches upper outline
  assert.equal(inspectLayout(elements).counts.edgeNodeIntersections, 2);
  delete elements[1].customData.locusMapPresentation;
  assert.equal(inspectLayout(elements).counts.edgeNodeIntersections, 1);
});

test('legacy endpoint text crossings remain visible while its shape stays exempt', () => {
  const relation = arrow('relation', 0, 10, [[0, 0], [100, 0]]);
  relation.endBinding = { elementId: 'target' };
  const target = rect('target', 80, -10, 20, 40);
  const name = { ...text('target-name', 80, 0), customData: mapping('node', 'target', 'name') };
  const result = inspectLayout([relation, target, name]);
  assert.equal(result.counts.edgeNodeIntersections, 0);
  assert.equal(result.counts.edgeTextIntersections, 1);
});

test('foreign-card outlines and their four-unit clearance corridor count as crossings', () => {
  const obstacle = rect('obstacle', 40, 10, 20, 20);
  const onBorder = arrow('border', 0, 10, [[0, 0], [100, 0]]);
  const nearBorder = arrow('near', 0, 7, [[0, 0], [100, 0]]);
  const clear = arrow('clear', 0, 5, [[0, 0], [100, 0]]);
  assert.equal(inspectLayout([onBorder, obstacle]).counts.edgeNodeIntersections, 1);
  assert.equal(inspectLayout([nearBorder, obstacle]).counts.edgeNodeIntersections, 1);
  assert.equal(inspectLayout([clear, obstacle]).counts.edgeNodeIntersections, 0);
});

test('edge crossing is proper interior intersection, not endpoints/tangency/collinear overlap', () => {
  const a = arrow('a', 0, 0, [[0, 0], [100, 100]]);
  const b = arrow('b', 0, 100, [[0, 0], [100, -100]]);
  assert.equal(inspectLayout([a, b]).counts.edgeCrossings, 1);
  b.x = 100; b.y = 100; assert.equal(inspectLayout([a, b]).counts.edgeCrossings, 0);
  assert.equal(inspectLayout([a, { ...a, id: 'same' }]).counts.edgeCrossings, 0);
});

test('reader label clearance does not change legacy intersection counters', () => {
  const first = { ...text('first', 0, 0), customData: mapping('edge', 'first', 'label') };
  const second = { ...text('second', 23, 0), customData: mapping('edge', 'second', 'label') };
  let result = inspectLayout([first, second]);
  assert.equal(result.counts.textOverlaps, 0);
  assert.equal(result.readerCounts.labelLabelOverlaps, 1);

  const card = rect('card', 23, 0);
  result = inspectLayout([first, card]);
  assert.equal(result.counts.textNodeOverlaps, 0);
  assert.equal(result.readerCounts.labelNodeOverlaps, 1);

  const line = arrow('line', 0, 0, [[0, 0], [100, 0]]);
  const nearby = { ...text('nearby', 20, 3), customData: mapping('edge', 'nearby', 'label') };
  result = inspectLayout([line, nearby]);
  assert.equal(result.counts.edgeTextIntersections, 0);
  assert.equal(result.readerCounts.labelEdgeOverlaps, 1);
});

test('overlaps and unsupported geometry are disclosed rather than a false all-clear', () => {
  const a = arrow('a', 0, 0, [[0, 0], [50, 0], [50, 50]]);
  a.roundness = { type: 2 };
  const result = inspectLayout([a, rect('one', 0, 0), rect('two', 10, 10), text('x', 0, 0), text('y', 10, 10)]);
  assert.equal(result.complete, false); assert.deepEqual(result.unsupported, ['a']);
  assert.equal(result.counts.nodeOverlaps, 1); assert.equal(result.counts.textOverlaps, 1);
  for (const change of [{ angle: 0.2 }, { x: Infinity }, { elbowed: true }, { points: null }]) assert.equal(inspectLayout([{ ...a, roundness: null, ...change }]).complete, false);
  assert.equal(inspectLayout([{ ...a, isDeleted: true }]).complete, true);
  assert.throws(() => inspectLayout({}));
});

test('existing profiles retain the 18-point diagnostic cap while diagram profiles allow 256', () => {
  const long = arrow('long', 0, 0, Array.from({ length: 19 }, (_, index) => [index * 10, index % 2 * 10]));
  assert.equal(inspectLayout([long]).complete, false);
  const profile = rect('profile', -1000, -1000);
  profile.customData.locusMapPresentation = 'editorial-v1';
  assert.equal(inspectLayout([profile, long]).complete, true);
});

test('diagnostics are bounded and explicitly incomplete on comparison budget exhaustion', () => {
  const result = inspectLayout(Array.from({ length: 800 }, (_, i) => text(String(i), 0, 0)));
  assert.equal(result.complete, false); assert.equal(result.limited, true);
  assert.equal(result.diagnostics.length, 100); assert.ok(result.omittedDiagnostics > 0);
});

test('same-side self-relation and zero-extent generated routes fail explicitly', () => {
  const m = structuredClone(model), edge = m.edges[0]; edge.to = edge.from;
  m.layout.routes[edge.id] = { sourceSide: 'right', targetSide: 'right' };
  assert.ok(validateModel(m).diagnostics.some(d => d.code === 'DEGENERATE_ROUTE' && d.path === `/layout/routes/${edge.id}`));
  m.layout.routes[edge.id].waypoints = [{ x: 500, y: 20 }];
  assert.equal(validateModel(m).valid, true); assert.doesNotThrow(() => createSceneSkeleton(m));
  const overlap = structuredClone(model);
  overlap.layout.positions.b = { ...overlap.layout.positions.a };
  const source = overlap.nodes.find(node => node.id === 'a'), target = overlap.nodes.find(node => node.id === 'b');
  target.label = source.label; target.technical.responsibility = source.technical.responsibility;
  overlap.layout.routes['ab'] = { sourceSide: 'left', targetSide: 'left' };
  assert.throws(() => createSceneSkeleton(overlap), error => error.diagnostics?.[0].code === 'DEGENERATE_ROUTE');
});
