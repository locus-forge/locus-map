import test from 'node:test';
import { personFixture } from '../adapter/person-fixture.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseAndValidate, indexModel } from '../../src/contract/index.js';
import { boundTextBox, findSemanticElement, semanticElementId, inspectSemanticDrift, resolveSemanticSelection } from '../../src/adapter/index.js';
import { sceneFor } from '../adapter/helpers.js';
import { containsPoint, createClickableHitCache, hitCandidates, resolveHit, createGestureTracker, singleSelection } from '../../src/viewer/interaction.js';
import { drilldownAnchor, drilldownSizing, placeDrilldownButton, placePageCorner, placeTargetTooltip, rotationCenter } from '../../src/viewer/geometry.js';
import { captureSceneIdentity, currentScene, sameInstallation, samePersistedScene } from '../../src/viewer/sceneState.js';
import { focusStrokes, neighbourhood, paintHighlights, pathBadgeCircle, pathPanelCorner, pathPrimitives } from '../../src/viewer/highlight.js';
import { directedPath } from '../../src/viewer/directedPath.js';
import { layoutEngines } from '../setup.mjs';

const modelFor = family => parseAndValidate(readFileSync(new URL(`../fixtures/layouts/${family}.json`, import.meta.url), 'utf8'));
const pointer = (x = 0, y = 0, id = 1, button = 0) => ({ clientX: x, clientY: y, pointerId: id, button });
const geometry = elements => elements.map(({ id, x, y, width, height, angle }) => ({ id, x, y, width, height, angle }));

test('every family resolves its name tier via the adapter and retains the input', () => {
  for (const family of ['semantic', 'component', 'sequence', 'decision']) {
    const model = modelFor(family), scene = sceneFor(model), before = JSON.stringify(scene);
    assert.ok(inspectSemanticDrift(model, scene).valid);
    for (const node of model.nodes) {
      const name = scene.elements.find(item => item.id === semanticElementId('node', node.id, 'name'));
      const result = resolveSemanticSelection(model, scene, [name.id]);
      assert.deepEqual(singleSelection(result), { kind: 'node', id: node.id });
    }
    assert.equal(JSON.stringify(scene), before);
  }
});

test('a component child wins over a boundary even if boundary is painted last', () => {
  const model = modelFor('component'), scene = sceneFor(model);
  const child = scene.elements.find(item => item.id === semanticElementId('node', 'api'));
    const parent = scene.elements.find(item => item.id === semanticElementId('node', 'system'));
  const elements = scene.elements.filter(item => item !== parent).concat(parent);
  const point = { x: child.x + child.width - 12, y: child.y + child.height - 12 };
  const candidates = hitCandidates(elements, point);
  assert.ok(candidates.indexOf(child.id) < candidates.indexOf(parent.id));
  assert.deepEqual(resolveHit(model, elements, point).focus, { kind: 'node', id: 'api' });
});

test('labels, thin lifelines, relation arrows and drift are routed through the adapter', () => {
  const model = modelFor('sequence'), scene = sceneFor(model);
  const line = scene.elements.find(item => item.id.endsWith(':lifeline'));
  const point = { x: line.x + line.width / 2 + 3, y: line.y + 15 };
  assert.ok(containsPoint(line, point));
  assert.equal(resolveHit(model, scene.elements, point).focus.id, line.customData.locusMap.semanticId);
  const edge = scene.elements.find(item => item.type === 'arrow' && item.customData?.locusMap?.kind === 'edge');
  assert.deepEqual(singleSelection(resolveSemanticSelection(model, scene, [edge.id])), { kind: 'edge', id: edge.customData.locusMap.semanticId });
  const changed = structuredClone(scene);
  changed.elements.find(item => item.customData?.locusMap?.kind === 'edge' && item.customData.locusMap.role === 'label').originalText = 'Unauthorised semantic change';
  const result = resolveHit(model, changed.elements, point);
  assert.equal(result.valid, false); assert.equal(result.focus, null);
});

test('unsupported image metadata never bypasses adapter validation', () => {
  const model = modelFor('semantic'), scene = sceneFor(model);
  const image = { ...scene.elements[0], id: 'invented-image', type: 'image', fileId: 'fake' };
  const result = resolveHit(model, [...scene.elements, image], { x: image.x + 1, y: image.y + 1 });
  assert.equal(result.valid, false); assert.equal(result.focus, null);
});

test('hit geometry handles rotation, diamond corners and line distance without mutating data', () => {
  const rotated = { id: 'r', type: 'rectangle', x: 0, y: 0, width: 100, height: 20, angle: Math.PI / 2 };
  assert.ok(containsPoint(rotated, { x: 50, y: 55 }));
  assert.equal(containsPoint(rotated, { x: 0, y: 0 }), false);
  assert.equal(containsPoint({ ...rotated, type: 'diamond', angle: 0 }, { x: 0, y: 0 }), false);
  const line = { id: 'l', type: 'line', x: 0, y: 0, width: 100, height: 0, angle: 0, points: [[0, 0], [100, 0]] };
  assert.ok(containsPoint(line, { x: 50, y: 5 }));
  assert.equal(containsPoint(line, { x: 50, y: 7 }), false);
  assert.equal(containsPoint({ ...line, isDeleted: true }, { x: 50, y: 0 }), false);
});

test('click tracking accepts repeated clicks and rejects drags, return-to-start, multitouch, cancel and modifiers', () => {
  const tracker = createGestureTracker();
  for (let i = 0; i < 3; i++) { tracker.down(pointer()); assert.equal(tracker.up(pointer()), true); }
  tracker.down(pointer()); tracker.move(pointer(40)); assert.equal(tracker.up(pointer()), false);
  tracker.down(pointer()); tracker.down(pointer(0, 0, 2)); tracker.up(pointer(0, 0, 2)); assert.equal(tracker.up(pointer()), false);
  tracker.down(pointer()); tracker.cancel(pointer()); assert.equal(tracker.up(pointer()), false);
  tracker.down({ ...pointer(), shiftKey: true }); assert.equal(tracker.up(pointer()), false);
  tracker.down(pointer(0, 0, 1, 1)); assert.equal(tracker.up(pointer()), false);
  tracker.down(pointer(), false); assert.equal(tracker.up(pointer()), false);
  tracker.down(pointer()); tracker.reset(); assert.equal(tracker.up(pointer()), false);
  tracker.down(pointer()); assert.equal(tracker.isActive(), true); tracker.up(pointer()); assert.equal(tracker.isActive(), false);
});

test('scene callbacks keep edited geometry and drift, strip transient UI, and detach every saved object', () => {
  const model = modelFor('semantic'), scene = sceneFor(model), before = JSON.stringify(scene);
  const uiState = { ...scene.appState, selectedElementIds: { foo: true }, scrollX: 123, zoom: { value: 2 }, viewModeEnabled: true, zenModeEnabled: true, collaborators: new Map(), inspector: 'foo', highlight: 'foo', exportEmbedScene: true };
  const snapshot = currentScene(scene.elements, uiState, { obsolete: { dataURL: 'old' } });
  assert.deepEqual(snapshot.appState, { viewBackgroundColor: '#ffffff', exportBackground: true, exportWithDarkMode: false, exportEmbedScene: false });
  assert.deepEqual(snapshot.files, {});
  assert.deepEqual(geometry(snapshot.elements), geometry(scene.elements));
  snapshot.elements[0].x += 80;
  snapshot.elements.find(item => item.type === 'text').originalText = 'Changed';
  assert.equal(JSON.stringify(scene), before);
  const edited = currentScene(snapshot.elements, uiState);
  assert.equal(edited.elements[0].x, snapshot.elements[0].x);
  assert.equal(inspectSemanticDrift(model, edited, layoutEngines).valid, false);
});

test('installation identity prevents old-model callbacks', () => {
  const model = {}, scene = {}, installed = { model, scene };
  assert.ok(sameInstallation(installed, model, scene));
  assert.equal(sameInstallation(installed, {}, scene), false);
  assert.equal(sameInstallation(null, model, scene), false);
});

test('focus thickens native strokes of the selected item and its direct neighbours', () => {
  const model = modelFor('component'), indexes = indexModel(model), scene = sceneFor(model), before = JSON.stringify(scene);
  const focus = { kind: 'node', id: 'api' }, nearby = neighbourhood(indexes, focus);
  assert.deepEqual([...nearby.nodeIds].sort(), ['api', 'system', 'worker']);
  assert.deepEqual([...nearby.edgeIds].sort(), ['owns-api', 'queue']);
  const strokes = focusStrokes(scene.elements, indexes, focus);
  const selected = strokes.find(item => item.source.id === semanticElementId('node', 'api'));
  assert.ok(selected.strokeWidth - selected.source.strokeWidth > 2);
  assert.equal(strokes.some(item => item.source.id === semanticElementId('edge', 'owns-worker')), false);
  const edge = focusStrokes(scene.elements, indexes, { kind: 'edge', id: 'queue' })
    .find(item => item.source.id === semanticElementId('edge', 'queue'));
  assert.ok(edge.strokeWidth - edge.source.strokeWidth > 2);
  assert.ok(edge.clip && edge.source.endArrowhead);
  assert.equal(JSON.stringify(scene), before);
});

test('the build walkthrough keeps compact messages and distinct lifeline targets', () => {
  const example = JSON.parse(readFileSync(new URL('../../.locus-map/architecture/build-and-edit-sequence/build-and-edit-sequence.locus-map.json', import.meta.url), 'utf8'));
  const { model } = example, { elements } = example.scenes[model.id];
  const hit = (x, y) => resolveHit(model, elements, { x, y }).focus;
  for (const edge of model.edges) {
    const arrow = findSemanticElement(elements, 'edge', edge.id);
    const label = findSemanticElement(elements, 'edge', edge.id, 'label');
    const [last, tip] = arrow.points.slice(-2);
    assert.equal(arrow.endArrowhead, 'arrow');
    assert.equal(Math.abs(tip[0] - last[0]), 32);
    assert.ok(arrow.points.every(point => point[1] === 0));
    const box = boundTextBox(label, arrow);
    const middle = arrow.x + tip[0] / 2;
    assert.equal(box.x + box.width / 2, middle, edge.id);
    assert.deepEqual(hit(middle, arrow.y), { kind: 'edge', id: edge.id });
    assert.deepEqual(hit(arrow.x + Math.sign(tip[0]) * 18, arrow.y), { kind: 'edge', id: edge.id });
  }
  const cli = findSemanticElement(elements, 'node', 'cli');
  const file = findSemanticElement(elements, 'node', 'file');
  const row = id => findSemanticElement(elements, 'edge', id).y;
  const marks = elements.filter(e => e.customData?.locusMap?.kind === 'node');
  const span = marks.find(e => e.type === 'line' && e.x === cli.x + cli.width / 2 && e.y <= row('build'));
  assert.ok(span.strokeWidth >= 6 && span.y + span.height >= row('result') && span.y + span.height < row('view'));
  const dot = marks.find(e => e.type === 'ellipse' && e.x + e.width / 2 === file.x + file.width / 2
    && e.y + e.height / 2 === row('publish'));
  assert.ok(dot && dot.backgroundColor !== 'transparent');
  assert.deepEqual(hit(span.x, span.y + 12), { kind: 'node', id: 'cli' });
  assert.deepEqual(hit(dot.x + dot.width / 2, row('publish')), { kind: 'node', id: 'file' });
});

test('rounded arrow highlight gaps follow the rendered label for edge, neighbor and path selection', () => {
  const example = JSON.parse(readFileSync(new URL('../../.locus-map/architecture/build-and-edit-sequence/build-and-edit-sequence.locus-map.json', import.meta.url), 'utf8'));
  const { elements } = example.scenes[example.model.id], indexes = indexModel(example.model);
  const arrow = findSemanticElement(elements, 'edge', 'build');
  // Reproduce the previous two-point rounded shape independently of the gallery style.
  arrow.points = [arrow.points[0], arrow.points.at(-1)];
  arrow.roundness = { type: 2 };
  const label = findSemanticElement(elements, 'edge', 'build', 'label');
  const { x, y, width, height } = label;
  const path = directedPath(indexes, 'you', 'cli');
  const focus = { kind: 'edge', id: 'build' };
  const clip = (target, bounds) => focusStrokes(elements, indexes, target, bounds).find(item => item.source === arrow).clip;
  const pathClip = bounds => pathPrimitives(elements, path, bounds).find(item => item.id === arrow.id).clipRects;
  assert.deepEqual(clip(focus), { x: x - 4, y: y - 4, width: width + 8, height: height + 8 });
  label.x = label.y = -9999;
  const before = structuredClone(elements);
  const paintedBounds = ([text], byId) => {
    if (text !== label) return [text.x, text.y, text.x + text.width, text.y + text.height];
    assert.equal(byId.get(text.containerId), arrow);
    return [100, 80, 300, 104];
  };
  const expected = { x: 96, y: 76, width: 208, height: 32 };
  assert.deepEqual(clip(focus, paintedBounds), expected);
  assert.deepEqual(clip({ kind: 'node', id: 'you' }, paintedBounds), expected);
  assert.deepEqual(pathClip(paintedBounds), [expected]);
  assert.deepEqual(elements, before);

  for (const override of [{ isDeleted: true }, { containerId: 'other' }, { opacity: 0 }, { text: ' ' }]) {
    const original = { ...label };
    Object.assign(label, override);
    assert.equal(clip(focus, paintedBounds), null);
    assert.deepEqual(pathClip(paintedBounds), []);
    Object.assign(label, original);
  }
  const mask = { id: semanticElementId('edge', 'build', 'label-mask'), type: 'rectangle', x, y, width, height };
  elements.push(mask);
  assert.deepEqual(clip(focus), { x, y, width, height });
  const [rect] = pathClip();
  assert.deepEqual(rect, { x, y, width, height });
  rect.x++;
  assert.equal(mask.x, x);
});

test('path strokes skip visible text lines, keep empty margins and paint badges last', () => {
  const ops = [], context = new Proxy({}, { get: (_, key) => (...args) => ops.push([key, ...args]) });
  const text = { type: 'text', x: 335, y: 146, width: 1270, height: 24, fontSize: 19, fontFamily: 5,
    text: 'Map runs the .mjs file', textAlign: 'left', autoResize: false };
  const elements = [
    text,
    { ...text, x: 80, width: 1112, height: 72, text: 'Title\n\nSubtitle', textAlign: 'center' },
    { ...text, x: 0, y: 0, width: 400, textAlign: 'right', angle: Math.PI / 2 },
    ...[{ isDeleted: true }, { opacity: 0 }, { strokeColor: 'transparent' }, { containerId: 'arrow' },
      { text: ' ' }].map(override => ({ ...text, ...override })),
  ];
  const node = { type: 'rectangle', x: 130, y: 132, width: 4, height: 408, angle: 0 };
  assert.equal(pathBadgeCircle(node, 0.6).radius, 20);
  paintHighlights(context, [{ ...node, badge: 2, lineWidth: 6 }], { zoom: { value: 0.6 } },
    { left: 0, top: 0, width: 1500, height: 850 }, 1, elements);
  const gaps = ops.filter(([name]) => name === 'clearRect').slice(1); // Exclude the canvas reset.
  assert.equal(gaps.length, 4);
  const [, left, , width] = gaps[0];
  assert.ok(left === 335 && left + width > 480 && left + width < 1530);
  for (const [, x, , w] of gaps.slice(1, 3)) assert.ok(x > 212 && x + w / 2 === 636);
  assert.deepEqual(gaps.slice(1, 3).map(([, , y]) => y), [146, 194]);
  assert.ok(ops.some(([name, angle]) => name === 'rotate' && angle === Math.PI / 2));
  assert.equal(gaps[3][1] + gaps[3][3], 200, 'right-aligned in local axes');
  assert.ok(ops.indexOf(gaps[3]) < ops.findIndex(([name]) => name === 'arc'));
  assert.ok(ops.indexOf(gaps[3]) < ops.findIndex(([name]) => name === 'fillText'));
});

test('focus follows the visible contour parts of composite cards', () => {
  const model = parseAndValidate(personFixture()), scene = sceneFor(model);
  const strokes = focusStrokes(scene.elements, indexModel(model), { kind: 'node', id: 'store' });
  const outline = scene.elements.find(item => item.id === semanticElementId('node', 'store', 'card-outline'));
  const cap = scene.elements.find(item => item.id === semanticElementId('node', 'store', 'card-cap'));
  assert.deepEqual(strokes.map(({ source, clip }) => [source.id, clip?.id]), [[outline.id, cap.id], [cap.id, undefined]]);
});

test('path primitives include only the ordered path, paint badges and direction without mutating the scene', () => {
  for (const family of ['component', 'sequence']) {
    const model = modelFor(family), indexes = indexModel(model), scene = sceneFor(model), before = structuredClone(scene);
    const [start, end] = family === 'component' ? ['system', 'worker'] : ['client', 'store'];
    const path = directedPath(indexes, start, end), primitives = pathPrimitives([...scene.elements].reverse(), path);
    assert.equal(path.status, 'found');
    assert.deepEqual(primitives.filter(item => item.badge !== undefined).map(item => [item.id, item.badge]),
      path.nodeIds.map((id, index) => [semanticElementId('node', id), index + 1]));
    const allowed = new Set([...path.nodeIds.flatMap(id => [semanticElementId('node', id), semanticElementId('node', id, 'lifeline')]),
      ...path.edgeIds.map(id => semanticElementId('edge', id))]);
    assert.ok(primitives.every(item => allowed.has(item.id)));
    assert.deepEqual(primitives.filter(item => item.arrowhead).map(item => item.id), path.edgeIds.map(id => semanticElementId('edge', id)));
    assert.ok(primitives.every(item => item.lineWidth > 4), 'path differs from focus by stroke weight');
    const operations = [];
    const context = new Proxy({}, { get: (_, key) => (...args) => operations.push([key, ...args]), set: () => true });
    paintHighlights(context, primitives, { zoom: { value: 1 } }, { left: 0, top: 0, width: 800, height: 500 });
    assert.deepEqual(operations.filter(([name]) => name === 'fillText').map(([, text]) => text), path.nodeIds.map((_, index) => String(index + 1)));
    assert.deepEqual(scene, before);
    const arrow = primitives.find(item => item.points); arrow.points[0][0] += 100;
    assert.deepEqual(scene, before);
    assert.deepEqual(pathPrimitives(scene.elements, { status: 'none' }), []);
    assert.deepEqual(pathPrimitives(scene.elements, { status: 'invalid' }), []);
    const deleted = scene.elements.map(item => ({ ...item, isDeleted: true }));
    assert.deepEqual(pathPrimitives(deleted, path), []);
  }
});

const cornerRects = {
  'top-left': { x: 12, y: 12, width: 100, height: 80 },
  'top-right': { x: 688, y: 12, width: 100, height: 80 },
  'bottom-right': { x: 688, y: 508, width: 100, height: 80 },
};

test('path panel prefers a free top-left corner and leaves its input rectangles unchanged', () => {
  const nodes = [{ x: 300, y: 200, width: 50, height: 50 }], before = structuredClone({ cornerRects, nodes });
  assert.equal(pathPanelCorner(cornerRects, nodes), 'top-left');
  assert.deepEqual({ cornerRects, nodes }, before);
});

test('path panel moves away from path nodes and badge bounds at top-left', () => {
  assert.equal(pathPanelCorner(cornerRects, [{ x: 20, y: 20, width: 40, height: 40 }]), 'top-right');
  const circle = pathBadgeCircle({ x: 120, y: 50, width: 100, height: 80, badge: 1 }, 1);
  assert.equal(pathPanelCorner(cornerRects, [{ x: circle.x - circle.radius, y: circle.y - circle.radius,
    width: circle.radius * 2, height: circle.radius * 2 }]), 'top-right', 'badge circle overlaps even when the shape does not');
});

test('path panel picks the smallest overlap and never offers bottom-left', () => {
  const panels = { ...cornerRects, 'bottom-left': { x: 12, y: 508, width: 100, height: 80 } };
  assert.equal(pathPanelCorner(panels, [cornerRects['top-left'], cornerRects['top-right'],
    { x: 688, y: 508, width: 10, height: 10 }]), 'bottom-right');
});

test('path panel tie order is top-left, top-right, then bottom-right', () => {
  assert.equal(pathPanelCorner(cornerRects, Object.values(cornerRects)), 'top-left');
  assert.equal(pathPanelCorner(cornerRects, [cornerRects['top-left']]), 'top-right');
  assert.equal(pathPanelCorner(cornerRects, [{ x: 112, y: 12, width: 50, height: 80 }]), 'top-left', 'touching an edge has no overlap');
});

test('path panel empty inputs default to top-left', () => {
  assert.equal(pathPanelCorner(cornerRects, []), 'top-left');
  assert.equal(pathPanelCorner({}, []), 'top-left');
  assert.equal(pathPanelCorner(), 'top-left');
});

for (const family of ['component', 'sequence']) test(`path arrows clip their painted bound labels in ${family} layouts without mutating inputs`, () => {
  const model = modelFor(family), scene = sceneFor(model), indexes = indexModel(model);
  const [start, end] = family === 'component' ? ['system', 'worker'] : ['client', 'store'];
  const path = directedPath(indexes, start, end);
  for (const id of path.edgeIds) {
    const label = scene.elements.find(item => item.id === semanticElementId('edge', id, 'label'));
    label.x = -9999; label.y = -9999;
  }
  const before = structuredClone({ scene, path }), primitives = pathPrimitives(scene.elements, path);
  const arrows = primitives.filter(item => item.arrowhead);
  assert.equal(arrows.length, path.edgeIds.length);
  for (const [index, primitive] of arrows.entries()) {
    const arrow = scene.elements.find(item => item.id === primitive.id);
    const label = scene.elements.find(item => item.id === semanticElementId('edge', path.edgeIds[index], 'label'));
    const box = boundTextBox(label, arrow);
    assert.ok(box, 'fixture has a supported painted bound label');
    assert.deepEqual(primitive.clipRects, [{ x: box.x - 4, y: box.y - 4, width: box.width + 8, height: box.height + 8 }]);
  }
  assert.ok(primitives.filter(item => !item.arrowhead).every(item => !item.clipRects));
  const operations = [], context = new Proxy({}, { get: (_, key) => (...args) => operations.push([key, ...args]), set: () => true });
  paintHighlights(context, primitives, { zoom: { value: 2 }, offsetLeft: 20, offsetTop: 40, scrollX: 5, scrollY: 7 },
    { left: 10, top: 30, width: 800, height: 500 });
  assert.equal(operations.filter(([name]) => name === 'clip').length, arrows.length);
  for (const [index, operation] of operations.entries()) if (operation[0] === 'clip') {
    assert.deepEqual(operation, ['clip', 'evenodd']);
    assert.deepEqual(operations[index - 2], ['rect', -10, -12, 400, 250], 'full canvas rect is in scene coordinates');
    assert.equal(operations[index + 1][0], 'translate', 'clip precedes local arrow transforms');
  }
  assert.deepEqual({ scene, path }, before);
  arrows[0].clipRects[0].x += 100;
  arrows[0].points[0][0] += 100;
  assert.deepEqual({ scene, path }, before, 'primitives remain detached');
  const withoutLabels = scene.elements.filter(item => !path.edgeIds.some(id => item.id === semanticElementId('edge', id, 'label')));
  assert.ok(pathPrimitives(withoutLabels, path).filter(item => item.arrowhead).every(item => item.clipRects.length === 0));
});

test('viewer structure keeps one official editor and isolates opaque card above non-intercepting highlights', () => {
  const source = readFileSync(new URL('../../src/viewer/DiagramViewer.jsx', import.meta.url), 'utf8');
  const css = ['viewer.css', 'details/details.css'].map(path => readFileSync(new URL(`../../src/viewer/${path}`, import.meta.url), 'utf8')).join('\n');
  assert.equal((source.match(/<Excalidraw\s/g) || []).length, 1);
  assert.doesNotMatch(source, /<Excalidraw[^>]*\bkey=/);
  assert.doesNotMatch(source, /models\[|caseId|from ['"]\.\.\/data/);
  assert.match(css, /\.lm-editor\s*\{[^}]*z-index: 0;[^}]*isolation: isolate/s);
  assert.match(css, /\.lm-highlights\s*\{[^}]*z-index: 1;[^}]*pointer-events: none/s);
  assert.match(css, /\.lm-inspector\s*\{[^}]*z-index: 4;/s);
  assert.match(css, /\.lm-inspector\s*\{[^}]*overflow: auto;[^}]*background: #fff; opacity: 1/s);
  assert.match(css, /\.lm-hint\s*\{[^}]*display: grid;[^}]*flex: none/s);
  assert.ok(source.includes('className="lm-hint-measure" aria-hidden="true"'));
});


test('rotated left/up arrows and free-draw use the point-bounds center for hits and highlights', () => {
  const left = { id: 'return', type: 'arrow', x: 100, y: 0, width: 100, height: 0, angle: Math.PI / 2, points: [[0, 0], [-100, 0]] };
  const before = JSON.stringify(left);
  assert.deepEqual(rotationCenter(left), { x: 50, y: 0, localX: -50, localY: 0 });
  assert.equal(containsPoint(left, { x: 50, y: 0 }), true);
  assert.equal(containsPoint(left, { x: 150, y: -100 }), false);
  assert.equal(containsPoint(left, { x: 50, y: 40 }), true);
  const up = { ...left, type: 'line', x: 0, y: 100, width: 0, height: 100, points: [[0, 0], [0, -100]] };
  assert.deepEqual(rotationCenter(up), { x: 0, y: 50, localX: 0, localY: -50 });
  assert.equal(containsPoint(up, { x: 40, y: 50 }), true);
  assert.equal(containsPoint(up, { x: 100, y: 150 }), false);
  assert.deepEqual(rotationCenter({ ...left, type: 'freedraw' }), rotationCenter(left));
  const operations = [];
  const context = new Proxy({}, { get: (_, key) => (...args) => operations.push([key, ...args]), set: () => true });
  paintHighlights(context, [{ ...left, color: '#087f5b', lineWidth: 2.5 }], { zoom: { value: 1 } }, { left: 0, top: 0, width: 800, height: 500 });
  const save = operations.findIndex(operation => operation[0] === 'save');
  assert.deepEqual(operations.slice(save, save + 4), [['save'], ['translate', 50, 0], ['rotate', Math.PI / 2], ['translate', 50, -0]]);
  assert.equal(JSON.stringify(left), before);
});


test('native light/dark switching stays enabled without controlling theme or persisting it', () => {
  const source = readFileSync(new URL('../../src/viewer/DiagramViewer.jsx', import.meta.url), 'utf8');
  const css = ['viewer.css', 'details/details.css'].map(path => readFileSync(new URL(`../../src/viewer/${path}`, import.meta.url), 'utf8')).join('\n');
  assert.match(source, /toggleTheme: true/);
  assert.doesNotMatch(source, /<Excalidraw[^>]*\btheme=/);
  assert.match(source, /const theme = api\.getAppState\(\)\.theme;[\s\S]*api\.resetScene\(\);/);
  assert.match(source, /\.\.\.input\.appState, theme,/);
  const modeChange = source.slice(source.indexOf('  const changeMode ='), source.indexOf('  const pointerDown ='));
  // Reading mode can swap the full drawing and the transient tree. Theme is session-owned.
  assert.doesNotMatch(modeChange, /theme|resetScene/);
  assert.match(css, /\.lm-inspector\s*\{[^}]*background: #fff; opacity: 1; color: var\(--lm-text\); color-scheme: light/s);
  const model = modelFor('semantic'), scene = sceneFor(model);
  const light = currentScene(scene.elements, { ...scene.appState, theme: 'light' });
  const dark = currentScene(scene.elements, { ...scene.appState, theme: 'dark' });
  assert.deepEqual(dark, light);
  assert.equal(Object.hasOwn(dark.appState, 'theme'), false);
});

test('mouse hit on every visible native Person part resolves to the same canonical actor', () => {
  const model = personFixture(), scene = sceneFor(model);
  for (const part of scene.elements.filter(element => element.customData?.locusMap?.semanticId === 'operator')) {
    const point = part.points ? { x: part.x + part.points[3][0], y: part.y + part.points[3][1] }
      : { x: part.x + part.width / 2, y: part.y + part.height / 2 };
    assert.ok(hitCandidates(scene.elements, point).includes(part.id), part.id);
    assert.deepEqual(resolveHit(model, scene.elements, point).focus, { kind: 'node', id: 'operator' }, part.id);
  }
});

test('selected B name/type/responsibility and role glyphs resolve canonically without a saved picker/theme profile', () => {
  const model = personFixture(), scene = sceneFor(model);
  for (const node of model.nodes) for (const part of scene.elements.filter(item => item.customData?.locusMap?.semanticId === node.id)) {
    const point = part.points ? { x: part.x + part.points[0][0], y: part.y + part.points[0][1] }
      : { x: part.x + part.width / 2, y: part.y + part.height / 2 };
    assert.deepEqual(resolveHit(model, scene.elements, point).focus, { kind: 'node', id: node.id }, part.id);
  }
  const dark = currentScene(scene.elements, { ...scene.appState, theme: 'dark', selectedElementIds: { 'lm:node:app:shape': true }, cardProfile: 'reference' });
  const light = currentScene(scene.elements, { ...scene.appState, theme: 'light' });
  assert.deepEqual(dark, light);
  const source = readFileSync(new URL('../../src/viewer/DiagramViewer.jsx', import.meta.url), 'utf8');
  assert.match(source, /value={`node:\$\{node\.id\}`}/);
  assert.doesNotMatch(source, /cardProfile|reviewedView/);
});


test('drilldown anchors follow node rotation and edge labels, omit unavailable targets and retain escaped identities', () => {
  const node = {x:100,y:200,width:430,height:270,angle:0};
  const elements = new Map([[semanticElementId('node','module/part'),node]]);
  assert.deepEqual(drilldownAnchor(elements,'module/part',1), {sceneX:530,sceneY:200});
  node.angle=Math.PI;
  const rotated=drilldownAnchor(elements,'module/part',1);
  assert.ok(Math.abs(rotated.sceneX-100)<1e-8 && Math.abs(rotated.sceneY-470)<1e-8);
  elements.set(semanticElementId('edge','branch/accepted','label'), {type:'text',x:-999,y:-999,width:180,height:30,angle:0});
  const arrow={type:'arrow',x:20,y:55,width:180,height:0,angle:0,points:[[0,0],[180,0]]};
  elements.set(semanticElementId('edge','branch/accepted'), arrow);
  assert.deepEqual(drilldownAnchor(elements,'branch/accepted',.5), {sceneX:236,sceneY:55});
  arrow.points=[[0,0],[360,0]]; arrow.width=360;
  assert.deepEqual(drilldownAnchor(elements,'branch/accepted',.5), {sceneX:326,sceneY:55}, 'follows reshaped route despite stale stored label coordinates');
  assert.equal(drilldownAnchor(elements,'missing',1), null);
  node.isDeleted=true; assert.equal(drilldownAnchor(elements,'module/part',1), null);
});


test('node drilldowns stay attached to the same card corners at every zoom and tooltips stay inside the canvas', () => {
  const node={x:100,y:200,width:430,height:270,angle:0};
  const elements=new Map([[semanticElementId('node','a'),node]]);
  for (const zoom of [.1,.2,.6,1,2]) {
    assert.deepEqual(drilldownAnchor(elements,'a',zoom),{sceneX:530,sceneY:200});
    assert.deepEqual(drilldownAnchor(elements,'a',zoom,{side:'left'}),{sceneX:100,sceneY:200});
  }
  for(const point of [{x:0,y:0},{x:778,y:0},{x:0,y:578},{x:778,y:578}]) {
    const position=placeTargetTooltip(point,22,{width:280,height:140},{width:800,height:600});
    const left=position.left+point.x,top=position.top+point.y;
    assert.ok(left>=8 && left+280<=792);
    assert.ok(top>=8 && top+140<=592);
  }
});


test('the fold meets the card border, keeps its hit area clear of a tree toggle and never floats off the card', () => {
  const card = { type: 'rectangle', width: 452, height: 81, strokeColor: '#00685F', strokeWidth: 1.8, roundness: { type: 3, value: 12 } };
  const state = { zoom: { value: 1 }, viewBackgroundColor: '#fafafa' };
  const points = [{ x: 552, y: 100 }, { x: 100, y: 100 }];
  const stage = { width: 800, height: 600 };
  const normal = placePageCorner(points, card, state, stage);
  assert.equal(normal.size, 36);
  assert.equal(normal.corner.leg, 24);
  assert.equal(normal.corner.canvas, '#fafafa');
  assert.equal(normal.corner.edge, card.strokeColor);
  assert.equal(normal.x + normal.size - 8, points[0].x);
  assert.equal(normal.y + 8, points[0].y);
  const left = placePageCorner(points, card, state, { ...stage, width: 420 });
  assert.equal(left.corner.side, 'left');
  assert.equal(left.x + 8, points[1].x);
  assert.equal(placePageCorner(points, card, state, { ...stage, height: 110 }), null);
  const short = placePageCorner(points, { ...card, height: 52 }, state, stage, true);
  assert.ok(short.size >= 22 && short.y + short.size <= 100 + 52 / 2 - 12);
  for (const change of [{ angle: .05 }, { type: 'diamond' }, { strokeColor: 'transparent' }, { opacity: 0 }]) {
    assert.equal(placePageCorner(points, { ...card, ...change }, state, stage), null);
  }
  for (const change of [{ gridModeEnabled: true }, { viewBackgroundColor: '#ffffff80' }, { zoom: { value: .2 } }]) {
    assert.equal(placePageCorner(points, card, { ...state, ...change }, stage), null);
  }
});

test('rotated miniature drilldowns try both card corners at every viewport edge', () => {
  const stage={width:800,height:600},zoom=.1,size=22;
  for(const angle of [0,Math.PI/2,Math.PI,-Math.PI/2])for(const x of [0,7570])for(const y of [0,5730]) {
    const node={x,y,width:430,height:270,angle};
    const elements=new Map([[semanticElementId('node','a'),node]]);
    const points=['right','left'].map(side=>drilldownAnchor(elements,'a',zoom,{side})).map(p=>({x:p.sceneX*zoom,y:p.sceneY*zoom}));
    const result=placeDrilldownButton(points,size,stage);
    assert.ok(result,JSON.stringify({angle,x,y,points}));
    assert.ok(result.x>=0 && result.x+size<=800 && result.y>=0 && result.y+size<=600);
    const visible=points.find(p=>p.x>=size/2 && p.y>=size/2 && p.x+size/2<=800 && p.y+size/2<=600);
    if(visible)assert.deepEqual(result,{x:visible.x-size/2,y:visible.y-size/2},'keep a visible corner instead of clamping away from the card');
  }
  assert.equal(placeDrilldownButton([{x:-100,y:-100},{x:-80,y:-80}],size,stage),null,'do not invent a target for an offscreen card');
});

test('a link on a compact card leaves the center click to the card body', () => {
  const shape = { type: 'rectangle', width: 416, height: 336, strokeColor: '#4b6f99', strokeWidth: 1.5 };
  const zoom = .1, stage = { width: 800, height: 600 };
  const points = [{ x: 100 + shape.width * zoom, y: 100 }, { x: 100, y: 100 }];
  const fold = placePageCorner(points, shape, { zoom: { value: zoom } }, stage);
  const { hit } = drilldownSizing(shape, zoom);
  const button = fold ?? { ...placeDrilldownButton(points, hit, stage), size: hit };
  const center = { x: 100 + shape.width * zoom / 2, y: 100 + shape.height * zoom / 2 };
  assert.ok(center.x < button.x || center.x > button.x + button.size
    || center.y < button.y || center.y > button.y + button.size);
});

test('drilldownSizing scales visual badge down at overview zoom while keeping >= 22px hit target', () => {
  const card = { width: 400, height: 200 };
  const full = drilldownSizing(card, 1);
  const medium = drilldownSizing(card, 0.6);
  const overview = drilldownSizing(card, 0.33);
  const tiny = drilldownSizing(card, 0.2);
  const micro = drilldownSizing(card, 0.05);
  assert.deepEqual(full, { hit: 28, visual: 24 });
  assert.ok(medium.visual < full.visual && medium.visual > overview.visual);
  assert.ok(overview.visual <= 14 && overview.hit >= 22, JSON.stringify(overview));
  assert.deepEqual(tiny, { hit: 22, visual: 12 });
  assert.deepEqual(micro, { hit: 22, visual: 12 });
  const fallback = drilldownSizing(undefined, 0.33);
  assert.ok(fallback.visual <= 14 && fallback.hit >= 22, JSON.stringify(fallback));
});

test('minimalist Inspector chrome, 1-row = 1-page Contents rail, top-bar Library warnings, and Edit-only area warnings', () => {
  const viewer = readFileSync(new URL('../../src/viewer/DiagramViewer.jsx', import.meta.url), 'utf8');
  const inspector = readFileSync(new URL('../../src/viewer/Inspector.jsx', import.meta.url), 'utf8');
  const rail = readFileSync(new URL('../../src/viewer/ProjectRail.jsx', import.meta.url), 'utf8');
  const detailsCss = readFileSync(new URL('../../src/viewer/details/details.css', import.meta.url), 'utf8');
  const chainCss = readFileSync(new URL('../../src/viewer/viewChain.css', import.meta.url), 'utf8');

  assert.match(viewer, /mode === 'edit' && areaWarnings\.length > 0 && <details className="lm-area-warning">/);
  assert.match(inspector, /<h2 id=\{titleId\} className="lm-inspector-title" data-card-section="header">\{title\}<\/h2>/);
  assert.doesNotMatch(inspector, /'--lm-inspector-max-(?:width|height)'/);
  assert.match(detailsCss, /\.lm-inspector \.lm-inspector-top button\s*\{[^}]*border: 0; background: transparent/s);
  assert.match(detailsCss, /\.lm-inspector \.lm-inspector-top \.lm-path-actions\s*\{[^}]*background: #f1f5f9/s);
  assert.match(rail, /aria-current=\{selected \? 'page' : undefined\}/);
  assert.match(rail, /className="lm-tree-disambiguator"/);
  assert.doesNotMatch(rail, /lm-rail-diagnostics/);
  assert.doesNotMatch(rail, /groupFallback|data-group-entry|draftGroup|data-non-navigable/);
  assert.match(chainCss, /\.lm-tree-disambiguator\s*\{/);
  assert.doesNotMatch(chainCss, /\.lm-rail-diagnostics\b/);
  assert.match(chainCss, /\.lm-library-warnings-trigger\s*\{/);
  assert.match(chainCss, /\.lm-library-warnings-panel\s*\{/);
  assert.match(chainCss, /\.lm-unbuilt-panel\s*\{/);
});

test('createClickableHitCache resolves semantic items lazily, skips empty canvas and areas, uses painted bound boxes, and refuses drift', () => {
  const raw = JSON.parse(readFileSync(new URL('../fixtures/layouts/semantic.json', import.meta.url), 'utf8'));
  raw.layout.areas = [{ id: 'core', title: 'Core flow', nodeIds: ['api', 'worker'] }];
  const model = parseAndValidate(raw);
  const scene = sceneFor(model);
  const before = JSON.stringify({ model, scene });
  const calls = [];
  const spyResolver = (m, els, ids) => {
    calls.push(ids);
    return resolveSemanticSelection(m, els, ids);
  };
  const isClickable = createClickableHitCache(model, scene.elements, spyResolver, boundTextBox);

  // Empty canvas calls resolveSelection 0 times.
  assert.equal(isClickable({ x: -10000, y: -10000 }, 1), false);
  assert.equal(calls.length, 0);

  // Layout area empty interior resolves to false (not clickable).
  const area = scene.elements.find(el => el.id.startsWith('lm:area:') && el.type === 'rectangle');
  assert.ok(area, 'expected layout area element in scene');
  const otherElements = scene.elements.filter(el => !el.id.startsWith('lm:area:'));
  let areaPoint = null;
  for (let gx = area.x + 16; gx < area.x + area.width - 16 && !areaPoint; gx += 12) {
    for (let gy = area.y + 16; gy < area.y + area.height - 16 && !areaPoint; gy += 12) {
      if (otherElements.every(el => !containsPoint(el, { x: gx, y: gy }, 12))) {
        areaPoint = { x: gx, y: gy };
      }
    }
  }
  assert.ok(areaPoint, 'expected empty point inside layout area');
  assert.equal(isClickable(areaPoint, 1), false);

  // Semantic node shape and text tier resolve to true and cache per element ID.
  const apiName = scene.elements.find(el => el.id === semanticElementId('node', 'api', 'name'));
  const apiShape = scene.elements.find(el => el.id === semanticElementId('node', 'api'));
  const callsBeforeNode = calls.length;
  assert.equal(isClickable({ x: apiName.x + apiName.width / 2, y: apiName.y + apiName.height / 2 }, 1), true);
  const callsAfterFirst = calls.length;
  assert.ok(callsAfterFirst > callsBeforeNode);
  assert.equal(isClickable({ x: apiName.x + apiName.width / 2 + 1, y: apiName.y + apiName.height / 2 + 1 }, 1), true);
  assert.equal(calls.length, callsAfterFirst, 'repeated hover over same element must hit cache');
  assert.equal(isClickable({ x: apiShape.x + 8, y: apiShape.y + apiShape.height - 8 }, 1), true);

  // Edge arrow resolves to true and sequence lifeline resolves to true.
  const seqModel = modelFor('sequence'), seqScene = sceneFor(seqModel);
  const seqCache = createClickableHitCache(seqModel, seqScene.elements, resolveSemanticSelection, boundTextBox);
  const lifeline = seqScene.elements.find(el => el.id.endsWith(':lifeline'));
  assert.equal(seqCache({ x: lifeline.x + lifeline.width / 2 + 2, y: lifeline.y + 15 }, 1), true);
  const seqArrow = seqScene.elements.find(el => el.type === 'arrow' && el.customData?.locusMap?.kind === 'edge');
  assert.equal(seqCache({ x: seqArrow.x + seqArrow.points[1][0] / 2, y: seqArrow.y + seqArrow.points[1][1] / 2 }, 1), true);

  // Painted bound box override hits painted coordinates instead of stale stored text coordinates.
  const arrow = scene.elements.find(el => el.type === 'arrow' && el.customData?.locusMap?.kind === 'edge');
  const staleElements = scene.elements.map(el => el.type === 'text' && el.containerId === arrow.id
    ? { ...el, x: -9999, y: -9999 } : el);
  const painted = { x: 4000, y: 4000, width: 120, height: 30 };
  const paintedCalls = [];
  const paintedCache = createClickableHitCache(model, staleElements, (m, els, ids) => {
    paintedCalls.push({ els, ids });
    assert.equal(els, staleElements, 'resolver must receive original scene elements');
    return { valid: true, nodeIds: [], edgeIds: [arrow.customData.locusMap.semanticId], diagnostics: [] };
  }, el => el.containerId === arrow.id ? painted : null);
  assert.equal(paintedCache({ x: painted.x + 20, y: painted.y + 15 }, 1), true);
  assert.equal(paintedCalls.length, 1);

  // Invalid/drift result returns false immediately and stays invalid across repeated hovers
  // even when another clickable element overlaps underneath.
  const overlapping = [
    { id: 'top-invalid', type: 'rectangle', x: 10, y: 10, width: 40, height: 40 },
    { id: 'bottom-valid', type: 'rectangle', x: 0, y: 0, width: 100, height: 100 },
  ];
  const invalidCalls = [];
  const driftCache = createClickableHitCache(model, overlapping, (_m, _els, [id]) => {
    invalidCalls.push(id);
    return id === 'top-invalid'
      ? { valid: false, nodeIds: [], edgeIds: [], diagnostics: [] }
      : { valid: true, nodeIds: ['api'], edgeIds: [], diagnostics: [] };
  });
  assert.equal(driftCache({ x: 20, y: 20 }, 1), false);
  assert.equal(driftCache({ x: 20, y: 20 }, 1), false);
  assert.equal(driftCache({ x: 20, y: 20 }, 1), false);
  assert.deepEqual(invalidCalls, ['top-invalid']);

  assert.equal(JSON.stringify({ model, scene }), before);
});

test('viewer.css scopes hover pointer cursor strictly to View mode on clickable canvas', () => {
  const css = readFileSync(new URL('../../src/viewer/viewer.css', import.meta.url), 'utf8');
  assert.match(css, /\.lm-viewer\[data-mode="view"\]\s+\.lm-viewer-stage\[data-clickable="true"\]\s+\.lm-editor\s+canvas\.interactive\s*\{\s*cursor:\s*pointer\s*!important;\s*\}/);
});

test('samePersistedScene ignores camera and UI state while detecting every persisted element, file, and canvas setting change', () => {
  const baseElements = [
    { id: 'a', type: 'rectangle', x: 10, y: 20, width: 100, height: 60, version: 1, versionNonce: 111, isDeleted: false, updated: 1000, roughness: 0 },
    { id: 'b', type: 'text', x: 30, y: 40, width: 50, height: 20, version: 2, versionNonce: 222, isDeleted: false, updated: 1001, text: 'Alpha', originalText: 'Alpha' },
  ];
  const baseState = { viewBackgroundColor: '#ffffff', gridSize: null, gridStep: 5, gridModeEnabled: false, zoom: { value: 1 }, scrollX: 0, scrollY: 0, shouldCacheIgnoreZoom: false, theme: 'light' };
  const svgA = `data:image/svg+xml;base64,${'A'.repeat(200)}X${'A'.repeat(200)}`;
  const svgB = `data:image/svg+xml;base64,${'A'.repeat(200)}Y${'A'.repeat(200)}`;
  const baseFiles = { f1: { id: 'f1', version: 1, mimeType: 'image/svg+xml', dataURL: svgA } };
  const snap = captureSceneIdentity(baseElements, baseState, baseFiles);

  // Camera, theme, hover, and cache-flag updates keep persisted identity identical.
  assert.equal(samePersistedScene(snap, baseElements, {
    ...baseState, zoom: { value: 0.42 }, scrollX: -320, scrollY: 185, shouldCacheIgnoreZoom: true, theme: 'dark', selectedElementIds: { a: true },
  }, baseFiles), true);

  // Persisted canvas settings invalidate identity.
  assert.equal(samePersistedScene(snap, baseElements, { ...baseState, viewBackgroundColor: '#f8fafc' }, baseFiles), false);
  assert.equal(samePersistedScene(snap, baseElements, { ...baseState, gridModeEnabled: true }, baseFiles), false);
  assert.equal(samePersistedScene(snap, baseElements, { ...baseState, gridSize: 20 }, baseFiles), false);
  assert.equal(samePersistedScene(snap, baseElements, { ...baseState, gridStep: 10 }, baseFiles), false);

  // Unversioned cloned/replaced element edits (text, roughness, reorder) invalidate identity immediately.
  assert.equal(samePersistedScene(snap, [baseElements[0], { ...baseElements[1], text: 'Edited', originalText: 'Edited' }], baseState, baseFiles), false);
  assert.equal(samePersistedScene(snap, [{ ...baseElements[0], roughness: 1 }, baseElements[1]], baseState, baseFiles), false);
  assert.equal(samePersistedScene(snap, [baseElements[1], baseElements[0]], baseState, baseFiles), false);

  // Native in-place Excalidraw mutations bump version/versionNonce/isDeleted/updated and invalidate identity.
  const mutated = baseElements.map(el => ({ ...el }));
  const mutatedSnap = captureSceneIdentity(mutated, baseState, baseFiles);
  mutated[0].version = 2;
  assert.equal(samePersistedScene(mutatedSnap, mutated, baseState, baseFiles), false);
  mutated[0].version = 1;
  mutated[0].versionNonce = 999;
  assert.equal(samePersistedScene(mutatedSnap, mutated, baseState, baseFiles), false);
  mutated[0].versionNonce = 111;
  mutated[0].isDeleted = true;
  assert.equal(samePersistedScene(mutatedSnap, mutated, baseState, baseFiles), false);
  mutated[0].isDeleted = false;
  mutated[0].updated = 2000;
  assert.equal(samePersistedScene(mutatedSnap, mutated, baseState, baseFiles), false);

  // Attached file changes — including same-length middle-byte SVG replacement in place or by copy — invalidate identity.
  assert.equal(samePersistedScene(snap, baseElements, baseState, {}), false);
  assert.equal(samePersistedScene(snap, baseElements, baseState, { f1: { ...baseFiles.f1, dataURL: svgB } }), false);
  const inPlaceFiles = { f1: { ...baseFiles.f1 } };
  const fileSnap = captureSceneIdentity(baseElements, baseState, inPlaceFiles);
  inPlaceFiles.f1.dataURL = svgB;
  assert.equal(samePersistedScene(fileSnap, baseElements, baseState, inPlaceFiles), false);
});

test('Drafting Table design system defines offline fonts, dark shell isolation, contrast tokens, and DESIGN.md', () => {
  const designDoc = readFileSync(new URL('../../DESIGN.md', import.meta.url), 'utf8');
  const themeCss = readFileSync(new URL('../../src/viewer/theme.css', import.meta.url), 'utf8');
  const detailsCss = readFileSync(new URL('../../src/viewer/details/details.css', import.meta.url), 'utf8');
  const viewChainCss = readFileSync(new URL('../../src/viewer/viewChain.css', import.meta.url), 'utf8');
  const tasksCss = readFileSync(new URL('../../src/viewer/projectTasks.css', import.meta.url), 'utf8');

  assert.match(designDoc, /direction:\s*drafting-table-technical-atlas/);
  assert.match(themeCss, /font-family:\s*'LocusSans'[\s\S]*url\('\/fonts\/Assistant\/Assistant-Regular\.woff2'\)/);
  assert.match(themeCss, /font-family:\s*'LocusMono'[\s\S]*url\('\/fonts\/Cascadia\/CascadiaCode-Regular\.woff2'\)/);
  assert.doesNotMatch(themeCss, /https?:\/\//);
  // Dark shell tokens must ignore hidden staged/suspended viewers so active light surfaces stay legible.
  assert.match(themeCss, /:root:has\(\.lm-viewer\[data-theme="dark"\]:not\(\.lm-project-staged \*, \.lm-canvas-suspended \*\)\)/);
  assert.match(themeCss, /:root,\s*:is\([^)]*\.lm-inspector[^)]*\)\s*\{[^}]*--lm-text:\s*#1c1e21/s);
  assert.match(themeCss, /--lm-on-accent:\s*#0d1517/);
  assert.match(themeCss, /--lm-dirty-bg:\s*#3b2e16/);
  assert.match(viewChainCss, /\.lm-save-status\[data-dirty\]\s*\{[^}]*background:\s*var\(--lm-dirty-bg\)/);
  assert.match(tasksCss, /\.lm-task-status\s*\{[^}]*color:\s*#1c1e21/);
  assert.match(detailsCss, /\.lm-inspector\[data-docked="right"\]/);
  assert.match(detailsCss, /\.lm-inspector-dock-resize/);
  assert.match(detailsCss, /top:\s*calc\(-1 \* var\(--lm-inspector-pad-y\)\)/);
  assert.match(viewChainCss, /\.lm-project-tabs\s*\{[^}]*max-width:\s*clamp\(9rem,\s*54vw,\s*56rem\)/s);
});
