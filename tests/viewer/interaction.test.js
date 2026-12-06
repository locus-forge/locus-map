import test from 'node:test';
import { personFixture } from '../adapter/person-fixture.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseAndValidate, indexModel } from '../../src/contract/index.js';
import { boundTextBox, semanticElementId, inspectSemanticDrift, resolveSemanticSelection } from '../../src/adapter/index.js';
import { sceneFor } from '../adapter/helpers.js';
import { containsPoint, hitCandidates, resolveHit, createGestureTracker, singleSelection } from '../../src/viewer/interaction.js';
import { drilldownAnchor, drilldownSizing, placeDrilldownButton, placeTargetTooltip, rotationCenter } from '../../src/viewer/geometry.js';
import { currentScene, sameInstallation } from '../../src/viewer/sceneState.js';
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
  assert.match(css, /\.lm-inspector\s*\{[^}]*z-index: 4;[^}]*background: #fff; opacity: 1/s);
  assert.match(css, /\.lm-inspector\s*\{[^}]*max-height: min\(var\(--lm-inspector-max-height, 100%\), calc\(100% - 24px\)\);[^}]*overflow: auto/s);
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

test('minimalist Inspector chrome, free resize, muted structural groups, and Edit-only area warnings', () => {
  const viewer = readFileSync(new URL('../../src/viewer/DiagramViewer.jsx', import.meta.url), 'utf8');
  const inspector = readFileSync(new URL('../../src/viewer/Inspector.jsx', import.meta.url), 'utf8');
  const positionHook = readFileSync(new URL('../../src/viewer/useInspectorPosition.js', import.meta.url), 'utf8');
  const rail = readFileSync(new URL('../../src/viewer/ProjectRail.jsx', import.meta.url), 'utf8');
  const detailsCss = readFileSync(new URL('../../src/viewer/details/details.css', import.meta.url), 'utf8');
  const chainCss = readFileSync(new URL('../../src/viewer/viewChain.css', import.meta.url), 'utf8');

  assert.match(viewer, /mode === 'edit' && areaWarnings\.length > 0 && <details className="lm-area-warning">/);
  assert.match(inspector, /<h2 id=\{titleId\} className="lm-inspector-title" data-card-section="header">\{title\}<\/h2>/);
  assert.doesNotMatch(inspector, /'--lm-inspector-max-(?:width|height)'/);
  assert.match(positionHook, /preferredSizeRef\.current = preferredSize;/);
  assert.match(positionHook, /const unlockResize = useCallback\(/);
  assert.match(detailsCss, /\.lm-inspector \.lm-inspector-top button\s*\{[^}]*border: 0; background: transparent/s);
  assert.match(detailsCss, /\.lm-inspector \.lm-inspector-top \.lm-path-actions\s*\{[^}]*background: #f1f5f9/s);
  assert.match(rail, /data-non-navigable=\{nonNavigable \|\| undefined\}/);
  assert.match(rail, /data-node-anchor=\{nodeAnchor \|\| undefined\}/);
  assert.match(rail, /aria-current=\{selected \? \(nodeAnchor \? 'location' : 'page'\) : undefined\}/);
  assert.match(rail, /'Card on this page'/);
  assert.match(chainCss, /\.lm-tree-destination\[aria-disabled="true"\]\s*\{[^}]*color: var\(--lm-muted\); opacity: \.68; cursor: default/s);
  assert.match(chainCss, /\.lm-tree-destination:disabled\s*\{[^}]*color: var\(--lm-muted\); opacity: \.68; cursor: default/s);
  assert.match(chainCss, /\.lm-tree-destination\[data-group-entry\]\s*\{[^}]*color: var\(--lm-muted\); opacity: \.72/s);
  assert.match(chainCss, /\.lm-tree-row\[data-node-anchor\]\s*\{[^}]*color: var\(--lm-muted\)/s);
  assert.match(chainCss, /\.lm-tree-row\[data-node-anchor\] strong\s*\{[^}]*font-size: 11\.5px; font-weight: 400; line-height: 16px/s);
});
