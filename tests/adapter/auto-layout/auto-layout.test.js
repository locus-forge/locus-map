import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createSceneSkeleton, inspectC4Layout } from '../../../src/adapter/index.js';
import { layoutModel } from '../../../src/adapter/layout.js';
import { autoLayout } from '../../../src/adapter/autoLayout/shared.js';
import { initLayoutEngines } from '../../../src/adapter/autoLayout/engines.js';
import { routeEdges } from '@locus-forge/locus-draw/graph-layout';
import { validateModel } from '../../../src/contract/index.js';

const contractModel = JSON.parse(await readFile(new URL('../../fixtures/contract/semantic.json', import.meta.url), 'utf8'));
const semanticFixture = JSON.parse(await readFile(new URL('../../fixtures/layouts/semantic.json', import.meta.url), 'utf8'));
const componentFixture = JSON.parse(await readFile(new URL('../../fixtures/layouts/component.json', import.meta.url), 'utf8'));
const engines = await initLayoutEngines();

const centres = layout => new Map([...layout.boxes].map(([id, box]) => [id, [box.x + box.width / 2, box.y + box.height / 2]]));

function fakeAvoidWithRoute(points) {
  class Router { setRoutingParameter() {} setRoutingOption() {} processTransaction() {} delete() {} }
  class ShapeRef { constructor() {} }
  class ShapeConnectionPin { setExclusive() {} }
  class ConnEnd { delete() {} }
  class ConnRef {
    setRoutingType() {}
    setHateCrossings() {}
    displayRoute() { return { size: () => points.length, at: index => ({ x: points[index][0], y: points[index][1] }) }; }
  }
  class Point { constructor(x, y) { this.x = x; this.y = y; } delete() {} }
  class Rectangle { delete() {} }
  class Polygon { setPoint() {} delete() {} }
  return {
    Router, ShapeRef, ShapeConnectionPin, ConnEnd, ConnRef, Point, Rectangle, Polygon,
    RouterFlag: { OrthogonalRouting: { value: 1 } }, ConnType: { ConnType_Orthogonal: { value: 1 } },
    RoutingParameter: { shapeBufferDistance: 1, idealNudgingDistance: 2, segmentPenalty: 3, crossingPenalty: 4, reverseDirectionPenalty: 5 },
    RoutingOption: { nudgeOrthogonalSegmentsConnectedToShapes: 1, nudgeSharedPathsWithCommonEndPoint: 2,
      penaliseOrthogonalSharedPathsAtConnEnds: 3, performUnifyingNudgingPreprocessingStep: 4 },
  };
}

test('the small graph passes admission and all measured C4 thresholds', () => {
  assert.deepEqual(validateModel(contractModel), { valid: true, diagnostics: [] });
  const layout = layoutModel(contractModel, engines);
  assert.deepEqual(layout.diagnostics, []);
  const first = createSceneSkeleton(contractModel, engines), second = createSceneSkeleton(contractModel, engines);
  assert.deepEqual(second, first);
  const report = inspectC4Layout(contractModel, first, { viewport: { width: 1898, height: 909 } });
  assert.equal(report.complete, true);
  for (const metric of ['sharedEndpointPairs', 'edgeForeignCardIntersections', 'backExits', 'backEntries',
    'labelCardOverlaps', 'labelLabelOverlaps', 'labelForeignEdgeOverlaps', 'edgesOverBendLimit', 'nonFacingEnds']) {
    assert.equal(report.metrics[metric], 0, `${metric}: ${JSON.stringify(report.diagnostics)}`);
  }
  assert.equal(report.metrics.bendsMax <= 2, true);
  assert.equal(report.metrics.initiatorsOnTop, true);
  assert.equal(report.metrics.fitWarning, false);
  assert.ok(report.metrics.fit >= 0.45);
  assert.ok(report.metrics.detourMax <= 1.6);
});

test('every routed label uses an odd Excalidraw middle point within the 17-point budget', () => {
  const arrows = createSceneSkeleton(contractModel, engines).filter(element => element.customData?.locusMap?.role === 'arrow');
  for (const arrow of arrows) {
    assert.equal(arrow.points.length % 2, 1, arrow.id);
    assert.ok(arrow.points.length <= 17, arrow.id);
  }
});

test('below is hard even when a semantic model edge points the opposite way', () => {
  const model = structuredClone(semanticFixture);
  model.layout = { family: 'semantic', hints: [{ node: 'client', below: 'api' }] };
  const positions = centres(layoutModel(model, engines));
  assert.ok(positions.get('client')[1] > positions.get('api')[1]);
});

test('row remains a hard left-to-right row under LR flow', () => {
  const model = structuredClone(semanticFixture);
  model.layout = { family: 'semantic', direction: 'LR', hints: [{ row: ['worker', 'api'] }] };
  const positions = centres(layoutModel(model, engines));
  assert.ok(Math.abs(positions.get('worker')[1] - positions.get('api')[1]) < 1);
  assert.ok(positions.get('worker')[0] < positions.get('api')[0]);
});

test('an explicit below hint overrides the default Person top role', () => {
  const model = structuredClone(semanticFixture);
  model.edges = model.edges.filter(edge => edge.id !== 'request');
  model.layout = { family: 'semantic', hints: [{ node: 'client', below: 'api' }] };
  const positions = centres(layoutModel(model, engines));
  assert.ok(positions.get('client')[1] > positions.get('api')[1]);
});

test('same-row neighbours use facing sides without a staple and obstacle routes retain exclusive ports', () => {
  const boxes = new Map([
    ['a', { x: 0, y: 0, width: 100, height: 60 }],
    ['b', { x: 200, y: 0, width: 100, height: 60 }],
    ['c', { x: 400, y: 0, width: 100, height: 60 }],
  ]);
  const nodes = ['a', 'b', 'c'].map(id => ({ id, shape: 'rectangle' }));
  const edges = [{ id: 'ab', from: 'a', to: 'b' }, { id: 'ac', from: 'a', to: 'c' }];
  const routes = routeEdges(boxes, edges, { Avoid: engines.Avoid, nodes });
  assert.equal(routes.get('ab').sourceSide, 'right');
  assert.equal(routes.get('ab').targetSide, 'left');
  // b and c lie on the same ray from a, so their ports share one projection (y 30) and are
  // spread symmetrically around it, 18 apart, in edge-ID order; b's single port stays at 30.
  const [abStart, abEnd] = [routes.get('ab').points[0], routes.get('ab').points.at(-1)];
  assert.ok(Math.abs(abStart[0] - 100) < 1e-9 && Math.abs(abStart[1] - 21) < 1e-9, JSON.stringify(abStart));
  assert.ok(Math.abs(abEnd[0] - 200) < 1e-9 && Math.abs(abEnd[1] - 30) < 1e-9, JSON.stringify(abEnd));
  assert.ok(Math.abs(routes.get('ac').points[0][1] - 39) < 1e-9, JSON.stringify(routes.get('ac').points[0]));
  assert.equal(routes.get('ab').points.length, 4);
  assert.ok(routes.get('ab').points.every(([x]) => x >= 100 && x <= 200), 'ab keeps moving right without a staple');
  assert.notDeepEqual(routes.get('ab').points[0], routes.get('ac').points[0]);
  const crossesB = routes.get('ac').points.slice(1).some((point, index) => {
    const previous = routes.get('ac').points[index];
    return (previous[0] > 200 && previous[0] < 300 && previous[1] > 0 && previous[1] < 60)
      || (point[0] > 200 && point[0] < 300 && point[1] > 0 && point[1] < 60);
  });
  assert.equal(crossesB, false);
});

test('a card to the right gets facing right/left ends instead of a bottom U-loop', () => {
  const boxes = new Map([
    ['source', { x: 0, y: 80, width: 100, height: 60 }],
    ['decision', { x: 260, y: 0, width: 180, height: 180 }],
  ]);
  const [route] = routeEdges(boxes, [{ id: 'flow', from: 'source', to: 'decision' }], {
    Avoid: engines.Avoid,
    nodes: [{ id: 'source', shape: 'rectangle' }, { id: 'decision', shape: 'diamond' }],
  }).values();
  assert.equal(route.sourceSide, 'right');
  assert.equal(route.targetSide, 'left');
});

test('libavoid output still has to preserve its allocated pins, direction and final obstacles', () => {
  const boxes = new Map([
    ['a', { x: 0, y: 0, width: 100, height: 60 }],
    ['obstacle', { x: 200, y: 0, width: 100, height: 60 }],
    ['b', { x: 400, y: 0, width: 100, height: 60 }],
  ]);
  const edge = [{ id: 'ab', from: 'a', to: 'b' }];
  const nodes = [...boxes.keys()].map(id => ({ id, shape: 'rectangle' }));
  const pinY = 30;
  for (const points of [
    [[100, pinY + 5], [400, pinY + 5]],
    [[100, pinY], [400, pinY]],
    [[100, pinY], [90, pinY], [90, 80], [400, 80], [400, pinY]],
  ]) {
    assert.throws(() => routeEdges(boxes, edge, { Avoid: fakeAvoidWithRoute(points), nodes }),
      error => error.code === 'ROUTING_FAILED' && error.diagnostics[0].path.endsWith('/ab'));
  }
});

const segmentsOf = points => points.slice(1).map((point, index) => [points[index], point]);
const between = (value, from, to) => value > Math.min(from, to) && value < Math.max(from, to);
function orthogonalRoutesCross(left, right) {
  return segmentsOf(left).some(([a, b]) => segmentsOf(right).some(([c, d]) => {
    const [vertical, horizontal] = a[0] === b[0] && c[1] === d[1] ? [[a, b], [c, d]]
      : a[1] === b[1] && c[0] === d[0] ? [[c, d], [a, b]] : [null, null];
    return Boolean(vertical) && between(vertical[0][0], horizontal[0][0], horizontal[1][0])
      && between(horizontal[0][1], vertical[0][1], vertical[1][1]);
  }));
}

test('ports on one side follow the partners from left to right, whatever the edge IDs', () => {
  const boxes = new Map([
    ['hub', { x: 0, y: 0, width: 100, height: 60 }],
    ['far', { x: -700, y: 100, width: 100, height: 60 }],
    ['near', { x: -400, y: 300, width: 100, height: 60 }],
    ['east', { x: 700, y: 100, width: 100, height: 60 }],
  ]);
  // Edge IDs run against the partners' order, so allocating by ID would invert far and near.
  const edges = [{ id: 'e1', from: 'hub', to: 'near' }, { id: 'e2', from: 'hub', to: 'far' }, { id: 'e3', from: 'hub', to: 'east' }];
  const routes = routeEdges(boxes, edges, { Avoid: engines.Avoid, nodes: [...boxes.keys()].map(id => ({ id, shape: 'rectangle' })) });
  assert.deepEqual([...routes.values()].map(route => route.sourceSide), ['bottom', 'bottom', 'bottom']);
  const byPartnerX = ['e2', 'e1', 'e3'].map(id => routes.get(id).points[0][0]);
  assert.deepEqual(byPartnerX, [...byPartnerX].sort((left, right) => left - right));
  for (let index = 1; index < byPartnerX.length; index += 1) assert.ok(byPartnerX[index] - byPartnerX[index - 1] >= 18 - 1e-9);
  assert.equal(orthogonalRoutesCross(routes.get('e1').points, routes.get('e2').points), false);
});

test('edges to the same partner keep a deterministic edge-ID order on both cards', () => {
  const boxes = new Map([['a', { x: 0, y: 0, width: 100, height: 60 }], ['b', { x: 300, y: 0, width: 100, height: 60 }]]);
  const nodes = [{ id: 'a', shape: 'rectangle' }, { id: 'b', shape: 'rectangle' }];
  const edges = [{ id: 'x2', from: 'a', to: 'b' }, { id: 'x1', from: 'a', to: 'b' }];
  const first = routeEdges(boxes, edges, { Avoid: engines.Avoid, nodes });
  const second = routeEdges(boxes, [...edges].reverse(), { Avoid: engines.Avoid, nodes });
  assert.deepEqual([...second].map(([id, route]) => [id, route.points]), [...first].map(([id, route]) => [id, route.points]));
  assert.ok(first.get('x1').points[0][1] < first.get('x2').points[0][1]);
  assert.ok(first.get('x1').points.at(-1)[1] < first.get('x2').points.at(-1)[1]);
  assert.equal(orthogonalRoutesCross(first.get('x1').points, first.get('x2').points), false);
});

test('ports pushed into one corner from adjacent sides keep the minimum separation', () => {
  const boxes = new Map([
    ['hub', { x: 0, y: 0, width: 100, height: 60 }],
    ['high', { x: 300, y: -400, width: 100, height: 60 }],
    ['wide', { x: 700, y: -200, width: 100, height: 60 }],
  ]);
  const edges = [{ id: 'to-high', from: 'hub', to: 'high' }, { id: 'to-wide', from: 'hub', to: 'wide' }];
  const routes = routeEdges(boxes, edges, { Avoid: engines.Avoid, nodes: [...boxes.keys()].map(id => ({ id, shape: 'rectangle' })) });
  assert.equal(routes.get('to-high').sourceSide, 'right');
  assert.equal(routes.get('to-wide').sourceSide, 'top');
  // Both partners project past the top-right corner; without a corner reserve the ports would be ~2 apart.
  const [right, top] = [routes.get('to-high').points[0], routes.get('to-wide').points[0]];
  assert.ok(Math.hypot(right[0] - top[0], right[1] - top[1]) >= 18 - 1e-6, JSON.stringify([right, top]));
});

const endpointGaps = routes => {
  const ends = new Map();
  for (const route of routes.values()) {
    for (const [node, point] of [[route.edge.from, route.points[0]], [route.edge.to, route.points.at(-1)]]) {
      if (!ends.has(node)) ends.set(node, []);
      ends.get(node).push(point);
    }
  }
  return [...ends.values()].flatMap(points => points.flatMap((point, index) => points.slice(index + 1)
    .map(other => Math.hypot(point[0] - other[0], point[1] - other[1]))));
};

test('ports on a diamond stay 18 apart as points, also across its vertex', () => {
  const boxes = new Map([['d', { x: 0, y: 0, width: 200, height: 60 }], ['p', { x: 400, y: 0, width: 100, height: 60 }]]);
  const nodes = [{ id: 'd', shape: 'diamond' }, { id: 'p', shape: 'rectangle' }];
  for (const edges of [
    [{ id: 'a', from: 'd', to: 'p' }, { id: 'b', from: 'd', to: 'p' }],
    [{ id: 'a', from: 'd', to: 'p' }, { id: 'b', from: 'p', to: 'd' }],
  ]) {
    const routes = routeEdges(boxes, edges, { Avoid: engines.Avoid, nodes });
    assert.deepEqual([...routes.values()].map(route => route.edge.from === 'd' ? route.sourceSide : route.targetSide), ['right', 'right']);
    // Both ends sit on either side of the right vertex (200, 30); along the outline they are farther apart.
    assert.ok(endpointGaps(routes).every(gap => gap >= 18 - 1e-6), JSON.stringify(endpointGaps(routes)));
  }
});

test('corner reserves use the free length of the neighbouring sides', () => {
  const boxes = new Map([['c', { x: 0, y: 0, width: 100, height: 60 }]]);
  const partners = [[-300, -600], [-200, -400], [-500, 100], [-100, -200], [-600, -100]];
  partners.forEach(([x, y], index) => boxes.set(`n${index}`, { x, y, width: 100, height: 60 }));
  const edges = partners.map((_, index) => ({ id: `e${index}`, from: 'c', to: `n${index}` }));
  const routes = routeEdges(boxes, edges, { Avoid: engines.Avoid, nodes: [...boxes.keys()].map(id => ({ id, shape: 'rectangle' })) });
  assert.ok(endpointGaps(routes).every(gap => gap >= 18 - 1e-6), JSON.stringify(endpointGaps(routes)));
  // Three left ports need 36 of the 60-high side, so the bottom corner moves only the bottom port.
  const left = ['e0', 'e1', 'e3'].map(id => routes.get(id));
  assert.deepEqual(left.map(route => route.sourceSide), ['left', 'left', 'left']);
  const ys = left.map(route => route.points[0][1]);
  assert.deepEqual(ys, [...ys].sort((first, second) => first - second), 'left ports follow their partners from top to bottom');
});

test('a card whose angular order does not fit keeps the edge-ID allocation instead of refusing', () => {
  // A flat diamond whose reverse pair cannot straddle its sharp right vertex 18 apart in angular order.
  const boxes = new Map([
    ['hub', { x: 0, y: 0, width: 91, height: 36 }],
    ['east', { x: 1358, y: -393, width: 214, height: 123 }],
    ['north', { x: 491, y: -543, width: 163, height: 68 }],
  ]);
  const edges = [{ id: 'e0', from: 'hub', to: 'east' }, { id: 'e1', from: 'hub', to: 'north' }, { id: 'r1', from: 'north', to: 'hub' }];
  const nodes = [{ id: 'hub', shape: 'diamond' }, { id: 'east', shape: 'rectangle' }, { id: 'north', shape: 'rectangle' }];
  const routes = routeEdges(boxes, edges, { Avoid: engines.Avoid, nodes });
  assert.equal(routes.size, 3);
  assert.ok(endpointGaps(routes).every(gap => gap >= 18 - 1e-6), JSON.stringify(endpointGaps(routes)));
});

test('the fallback hands its points out in angular order on every side', () => {
  // The ordered solver gives up on this flat diamond; the edge-ID points used to put e0 left of e3.
  const boxes = new Map([
    ['h', { x: 0, y: 0, width: 330, height: 34 }],
    ['n0', { x: -50, y: 200, width: 100, height: 60 }],
    ['n2', { x: 1200, y: -1400, width: 100, height: 60 }],
    ['n3', { x: -1300, y: 300, width: 100, height: 60 }],
    ['n6', { x: 500, y: -1000, width: 100, height: 60 }],
  ]);
  const nodes = [{ id: 'h', shape: 'diamond' }, ...['n0', 'n2', 'n3', 'n6'].map(id => ({ id, shape: 'rectangle' }))];
  const routes = routeEdges(boxes, ['0', '2', '3', '6'].map(index => ({ id: `e${index}`, from: 'h', to: `n${index}` })),
    { Avoid: engines.Avoid, nodes });
  assert.deepEqual(['e0', 'e2', 'e3', 'e6'].map(id => routes.get(id).sourceSide), ['bottom', 'right', 'bottom', 'right']);
  assert.ok(routes.get('e3').points[0][0] < routes.get('e0').points[0][0], 'bottom: the far-left partner n3 gets the left port');
  assert.ok(routes.get('e6').points[0][1] < routes.get('e2').points[0][1], 'right: the steeper partner n6 gets the upper port');
  assert.ok(endpointGaps(routes).every(gap => gap >= 18 - 1e-6), JSON.stringify(endpointGaps(routes)));
});

test('route simplification drops a turn back on the same line and keeps every other bend and both ends', () => {
  const boxes = new Map([['a', { x: 0, y: 0, width: 100, height: 60 }], ['b', { x: 200, y: 0, width: 100, height: 60 }]]);
  const nodes = [{ id: 'a', shape: 'rectangle' }, { id: 'b', shape: 'rectangle' }];
  const raw = [[100, 30], [115, 30], [130, 30], [130, 70], [130, 50], [170, 50], [170, 30], [200, 30]];
  const [route] = routeEdges(boxes, [{ id: 'ab', from: 'a', to: 'b' }], { Avoid: fakeAvoidWithRoute(raw), nodes }).values();
  // [130, 70] overshoots and returns along x = 130 (a spur); [115, 30] only continues a straight run.
  assert.deepEqual(route.points, [[100, 30], [130, 30], [130, 50], [170, 50], [170, 30], [200, 30]]);
});

test('engine boundary errors identify invalid dot coordinates and empty routes', () => {
  const model = structuredClone(semanticFixture);
  model.edges = [];
  const sizes = new Map(model.nodes.map(node => [node.id, { width: 100, height: 60 }]));
  const objects = model.nodes.map(node => ({ name: node.id, pos: node.id === 'api' ? 'bad,10' : '10,10' }));
  assert.throws(() => autoLayout(model, sizes, {
    graphviz: { layout: () => JSON.stringify({ bb: '0,0,100,100', objects }) }, Avoid: engines.Avoid,
  }), error => error.code === 'PLACEMENT_FAILED' && error.diagnostics[0].path.includes('api'));

  const boxes = new Map([['a', { x: 0, y: 0, width: 100, height: 60 }], ['b', { x: 200, y: 0, width: 100, height: 60 }]]);
  assert.throws(() => routeEdges(boxes, [{ id: 'ab', from: 'a', to: 'b' }], {
    Avoid: fakeAvoidWithRoute([]), nodes: [{ id: 'a', shape: 'rectangle' }, { id: 'b', shape: 'rectangle' }],
  }), error => error.code === 'ROUTING_FAILED' && error.diagnostics[0].path.includes('ab'));
});

test('exclusive port overflow is a coded routing diagnostic', () => {
  const boxes = new Map([
    ['a', { x: 0, y: 0, width: 4, height: 4 }],
    ['b', { x: 100, y: 0, width: 4, height: 4 }],
    ['c', { x: 100, y: 20, width: 4, height: 4 }],
  ]);
  assert.throws(() => routeEdges(boxes, [
    { id: 'ab', from: 'a', to: 'b' }, { id: 'ac', from: 'a', to: 'c' },
  ], { Avoid: fakeAvoidWithRoute([[4, 2], [100, 2]]), nodes: [{ id: 'a', shape: 'rectangle' }, { id: 'b', shape: 'rectangle' }, { id: 'c', shape: 'rectangle' }] }),
  error => error.code === 'PORT_CAPACITY_EXCEEDED' && error.diagnostics[0].path.includes('a'));
});

test('only fresh semantic and decision layouts require explicitly supplied engines', () => {
  assert.doesNotThrow(() => layoutModel(componentFixture));
  assert.throws(() => layoutModel(semanticFixture), error => error.code === 'LAYOUT_ENGINES_REQUIRED');
  assert.doesNotThrow(() => layoutModel(semanticFixture, engines));
});

test('the placement pipeline refuses conflicting extreme rows instead of overriding below', () => {
  const model = structuredClone(semanticFixture);
  model.edges = [];
  model.layout.hints = [{ node: 'api', place: 'bottom' }, { node: 'worker', below: 'api' }];
  const sizes = new Map(model.nodes.map(node => [node.id, { width: 100, height: 60 }]));
  assert.throws(() => autoLayout(model, sizes, engines), error => error.code === 'HINT_CONFLICT'
    && error.diagnostics[0].path === '/layout/hints/1');
});
