import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtemp, rm } from 'node:fs/promises';
import { Scene, SCENE_EPOCH, layout } from '@locus-forge/locus-draw';
import { gardenSource } from '../../examples/compact-tree/map.mjs';
import { runMjsDiagramSource } from '../../src/authoring/canvasSource.mjs';
import { compileDiagramSource } from '../../src/authoring/diagramSource.js';
import { compileDrawSceneSource, prepareDrawSceneExport } from '../../src/authoring/drawSceneSource.js';
import { mindMap } from '../../src/authoring/mindMapPrimitive.js';
import { parseAndValidateChain } from '../../src/chain/index.js';
import { prepareReadingTree, smoothRoadmapCurve, TREE_PORT_OFFSET, treePortRoute } from '../../src/viewer/readingTree.js';

test('the ordered reading tree belongs to its view and excludes ambiguous graphs', () => {
  const source = gardenSource(), { model, chain } = compileDiagramSource(source);
  assert.deepEqual(chain.views[0].readingTree, source.readingTree);
  assert.equal(model.readingTree, undefined);
  const other = structuredClone(chain);
  other.views[0].readingTree.edgeIds.reverse();
  assert.deepEqual(parseAndValidateChain(other, model).views[0].readingTree.edgeIds, other.views[0].readingTree.edgeIds);
  other.views[0].readingTree.rootId = 'herbs';
  assert.throws(() => parseAndValidateChain(other, model), /parent|root/iu);
  source.relations.push({id: 'second-parent', from: 'water', to: 'herbs'});
  assert.throws(() => compileDiagramSource(source), /cross-links/);
  delete source.readingTree;
  assert.equal(compileDiagramSource(source).chain.views[0].readingTree, undefined);
});

test('folding preserves nested choices, the anchor path and the admitted input', () => {
  const source = gardenSource();
  const pot = {id: 'pot', label: 'Mint pot', kind: 'component'};
  source.nodes.push(pot);
  source.relations.push({id:'herbs-pot', from:'herbs', to:'pot', label:'Isolate mint'});
  source.readingTree.edgeIds.push('herbs-pot');
  const {model} = compileDiagramSource(source);
  const part = (kind, semanticId, role, fields) => ({id: kind + ':' + semanticId + ':' + role,
    x: 0, y: 0, width: 320, height: 130,
    customData: {locusMap: {kind, semanticId, role}}, ...fields});
  const elements = [...model.nodes.flatMap(n => [
    part('node',n.id,'shape',{type:'rectangle'}),
    part('node',n.id,'name',{type:'text',text:n.label,originalText:n.label,fontSize:20,fontFamily:2,lineHeight:1.25}),
  ]), ...model.edges.map(e => part('edge', e.id, 'arrow', {type:'arrow'}))];
  const original = structuredClone(elements);
  const tree = prepareReadingTree(model, source.readingTree, elements);
  assert.equal(tree.handles.get('beds').side, 'right');
  assert.equal(tree.handles.get('beds').descendantCount, 3);
  assert.equal(tree.handles.get('herbs').descendantCount, 1);
  const full = tree.project(), herbsClosed = tree.toggle(full, 'herbs'), bedsClosed = tree.toggle(herbsClosed, 'beds');
  assert.equal(bedsClosed.boxes.has('herbs'), false);
  assert.deepEqual(bedsClosed.boxes.get('garden'), herbsClosed.boxes.get('garden'));
  assert.deepEqual(bedsClosed.boxes.get('beds'), herbsClosed.boxes.get('beds'));
  const opened = tree.toggle(bedsClosed, 'beds');
  assert.equal(opened.boxes.has('herbs'), true);
  assert.equal(opened.boxes.has('pot'), false);
  assert.deepEqual(opened.boxes, herbsClosed.boxes);
  assert.deepEqual(tree.toggle(herbsClosed,'herbs').boxes, full.boxes);
  assert.deepEqual(elements, original);
  assert.equal(prepareReadingTree(model, undefined, elements), null);
  assert.equal(prepareReadingTree(model, source.readingTree, [...elements,{type:'freedraw'}]), null);
});

test('fold all keeps the root and first level, then expand all restores every branch', () => {
  const source = gardenSource();
  source.nodes.push({id: 'pot', label: 'Mint pot', kind: 'component'});
  source.relations.push({id: 'herbs-pot', from: 'herbs', to: 'pot', label: 'Isolate mint'});
  source.readingTree.edgeIds.push('herbs-pot');
  const {model} = compileDiagramSource(source);
  const part = (kind, semanticId, role, fields) => ({id: kind + ':' + semanticId + ':' + role,
    x: 0, y: 0, width: 320, height: 130, customData: {locusMap: {kind, semanticId, role}}, ...fields});
  const elements = [...model.nodes.map(n => part('node', n.id, 'shape', {type: 'rectangle'})),
    ...model.edges.map(e => part('edge', e.id, 'arrow', {type: 'arrow'}))];
  const tree = prepareReadingTree(model, source.readingTree, elements);
  const rootId = source.readingTree.rootId, nested = [...tree.owners].filter(id => id !== rootId);
  assert.ok(nested.length >= 2 && !nested.includes(rootId));
  assert.equal(tree.hasNestedBranches, true);

  const full = tree.project(), closed = tree.foldAll(full, true);
  assert.deepEqual([...closed.collapsed].sort(), nested.sort());
  assert.deepEqual(closed.boxes.get(rootId), full.boxes.get(rootId));
  const firstLevel = source.readingTree.edgeIds.map(id => model.edges.find(e => e.id === id)).filter(e => e.from === rootId).map(e => e.to);
  assert.deepEqual([...closed.boxes.keys()].sort(), [rootId, ...firstLevel].sort());
  assert.equal(tree.foldAll(closed, true), closed, 'folding twice is a no-op');

  // One expanded branch reveals its children folded, as every other nested branch stays closed.
  const opened = tree.toggle(closed, nested[0]);
  assert.ok(opened.boxes.size > closed.boxes.size && opened.collapsed.size === nested.length - 1);

  const expanded = tree.foldAll(opened, false);
  assert.equal(expanded.collapsed.size, 0);
  assert.deepEqual(expanded.boxes, full.boxes);
  assert.equal(tree.foldAll(full, false), full, 'expanding a fully open tree is a no-op');
  // Toggling after fold all must not resurrect a layout saved before it.
  assert.deepEqual(tree.toggle(tree.toggle(full, nested[0]), nested[0]).boxes, full.boxes);

  const pair = {nodes: [{id: 'a'}, {id: 'b'}], edges: [{id: 'ab', from: 'a', to: 'b'}]};
  const flat = prepareReadingTree(pair, {rootId: 'a', edgeIds: ['ab']}, [
    part('node', 'a', 'shape', {type: 'rectangle'}), part('node', 'b', 'shape', {type: 'rectangle'}), part('edge', 'ab', 'arrow', {type: 'arrow'})]);
  assert.equal(flat.hasNestedBranches, false, 'a single-level tree has no nested owner, so fold all is not offered');
  const flatFull = flat.project();
  assert.equal(flat.foldAll(flatFull, true), flatFull, 'fold all must leave a single-level tree open');
});

test('draw-scene-v1 two-sided roadmap trees compile, preserve opposite side and re-bend curves cleanly', () => {
  const scene = new Scene({ seed: 101, now: SCENE_EPOCH, background: '#ffffff' });
  const rootSpec = {
    id: 'hub',
    title: 'Hub',
    children: [
      {
        id: 'left-branch',
        title: 'Left branch',
        children: [
          { id: 'l1', title: 'Alpha', children: [{ id: 'l1a', title: 'A1' }, { id: 'l1b', title: 'A2' }] },
          { id: 'l2', title: 'Beta', children: [{ id: 'l2a', title: 'B1' }, { id: 'l2b', title: 'B2' }] },
        ],
      },
      {
        id: 'right-branch',
        title: 'Right branch',
        children: [
          { id: 'r1', title: 'Gamma', children: [{ id: 'r1a', title: 'G1' }, { id: 'r1b', title: 'G2' }] },
          { id: 'r2', title: 'Delta', children: [{ id: 'r2a', title: 'D1' }] },
        ],
      },
    ],
  };
  const placed = layout.roadmapTree(scene, { root: rootSpec });
  const nodes = [];
  (function walk(item) {
    nodes.push({ id: item.id, label: item.title, details: item.title, block: placed.nodes[item.id] });
    for (const child of item.children ?? []) walk(child);
  })(rootSpec);
  const relations = placed.primaryEdges.map(edge => ({
    id: `${edge.from}-${edge.to}`,
    from: edge.from,
    to: edge.to,
    label: `${edge.from} -> ${edge.to}`,
    elementIds: [edge.arrow.id],
  }));
  const exported = prepareDrawSceneExport({
    schemaVersion: 1,
    profile: 'draw-scene-v1',
    id: 'two-sided-roadmap',
    title: 'Two-sided roadmap',
    scene,
    nodes,
    relations,
    readingTree: { rootId: 'hub', edgeIds: relations.map(r => r.id) },
  });
  const compiled = compileDrawSceneSource(exported.source, exported.drawBindings);
  assert.deepEqual(compiled.chain.views[0].readingTree, { rootId: 'hub', edgeIds: relations.map(r => r.id) });

  const prepared = prepareReadingTree(compiled.model, compiled.chain.views[0].readingTree, compiled.scene.elements);
  assert.ok(prepared, 'Expected preserved reading tree for two-sided roadmap');
  assert.equal(prepared.handles.get('hub').side, 'bottom');
  assert.equal(prepared.handles.get('hub').offset, 0);
  assert.equal(prepared.handles.get('hub').boxed, true);
  assert.equal(prepared.handles.get('hub').descendantCount, 13);
  assert.equal(prepared.handles.get('left-branch').side, 'left');
  assert.equal(prepared.handles.get('left-branch').offset, 0);
  assert.equal(prepared.handles.get('left-branch').boxed, true);
  assert.equal(prepared.handles.get('left-branch').accent, '#6552a6');
  assert.equal(prepared.handles.get('left-branch').descendantCount, 6);
  assert.equal(prepared.handles.get('l1').side, 'left');
  assert.equal(prepared.handles.get('l1').offset, 10);
  assert.equal(prepared.handles.get('l1').boxed, false);
  assert.equal(prepared.handles.get('l1').accent, '#6552a6');
  assert.equal(prepared.handles.get('right-branch').side, 'right');
  assert.equal(prepared.handles.get('right-branch').accent, '#0f766e');
  assert.equal(prepared.handles.get('right-branch').descendantCount, 5);
  assert.equal(prepared.handles.get('r1').accent, '#0f766e');

  const full = prepared.project();
  const l1Closed = prepared.toggle(full, 'l1');
  assert.equal(l1Closed.boxes.has('l1a'), false);
  assert.equal(l1Closed.boxes.has('l1b'), false);
  // Pinned ancestors and entire opposite side stay rock-steady.
  assert.deepEqual(l1Closed.boxes.get('l1'), full.boxes.get('l1'));
  assert.deepEqual(l1Closed.boxes.get('left-branch'), full.boxes.get('left-branch'));
  assert.deepEqual(l1Closed.boxes.get('hub'), full.boxes.get('hub'));
  assert.deepEqual(l1Closed.boxes.get('right-branch'), full.boxes.get('right-branch'));
  assert.deepEqual(l1Closed.boxes.get('r1'), full.boxes.get('r1'));
  assert.deepEqual(l1Closed.boxes.get('r2'), full.boxes.get('r2'));
  // Sibling on the same side compacts upward toward the collapsed branch.
  assert.ok(l1Closed.boxes.get('l2').y < full.boxes.get('l2').y, 'Expected sibling Beta to compact toward collapsed Alpha');

  // Re-expanding restores the exact original boxes.
  const reopened = prepared.toggle(l1Closed, 'l1');
  assert.deepEqual(reopened.boxes, full.boxes);

  // Interpolation frame stays bounded and fades collapsing descendants.
  const mid = prepared.interpolate(full, l1Closed, 'l1', 0.5);
  assert.deepEqual(mid.boxes.get('l1'), full.boxes.get('l1'));
  const fadingLeaf = mid.elements.find(el => el.customData?.locusMap?.semanticId === 'l1a' && el.customData.locusMap.role === 'shape');
  assert.ok(fadingLeaf && fadingLeaf.opacity > 0 && fadingLeaf.opacity < 100, 'Expected collapsing leaf to fade smoothly');

  // Direct smooth curve helper handles both right and left directions.
  const leftCurve = smoothRoadmapCurve({ x: 200, y: 100, width: 80, height: 20 }, { x: 40, y: 160, width: 100, height: 20 }, 'left');
  assert.equal(leftCurve.length, 27);
  assert.deepEqual(leftCurve[0], [200, 110]);
  assert.deepEqual(leftCurve.at(-1), [140, 170]);

  // Nested collapse, reveal, restyle, and t <= 0 surviving-box filtering.
  const nestedClosed = prepared.toggle(l1Closed, 'left-branch');
  assert.equal(nestedClosed.boxes.has('l1'), false);
  const revealed = prepared.reveal(nestedClosed, 'l1a');
  assert.equal(revealed.boxes.has('l1a'), true);
  assert.equal(revealed.boxes.has('l2a'), true);
  const startFrame = prepared.interpolate(full, l1Closed, 'l1', 0);
  assert.equal(startFrame.boxes.has('l1a'), false, 't <= 0 frame must filter button boxes to surviving targets');
  assert.equal(startFrame.boxes.has('l1'), true);
  const restyled = prepared.restyle(compiled.scene.elements.map(el => ({ ...el, roughness: 1 })));
  assert.ok(restyled && restyled.project().elements.some(el => el.roughness === 1));

  // Fold all leaves the hub and its first level in place; expand all restores the opening layout.
  const allClosed = prepared.foldAll(full, true);
  assert.deepEqual([...allClosed.boxes.keys()].sort(), ['hub', 'left-branch', 'right-branch']);
  assert.deepEqual(allClosed.boxes.get('hub'), full.boxes.get('hub'));
  assert.equal(allClosed.collapsed.has('hub'), false);
  assert.equal(prepared.foldAll(allClosed, true), allClosed);
  assert.deepEqual(prepared.foldAll(allClosed, false).boxes, full.boxes);
  assert.equal(prepared.foldAll(full, false), full);
});

test('preserved draw-scene trees sanitize accents, clear bound edge labels, keep curve roundness, and reject non-horizontal layouts', () => {
  const mkRect = (id, x, y, strokeColor = '#244768') => ({
    id: `${id}-shape`, type: 'rectangle', x, y, width: 100, height: 30, angle: 0,
    strokeColor, backgroundColor: '#ffffff', opacity: 100, boundElements: [],
    customData: { locusMap: { version: 2, modelId: 'm', kind: 'node', semanticId: id, role: 'shape' } },
  });
  const mkArrow = (id, x, y, strokeColor, extra = {}) => ({
    id: `${id}-arrow`, type: 'arrow', x, y, width: 60, height: 20, angle: 0,
    strokeColor, backgroundColor: 'transparent', opacity: 100,
    points: [[0, 0], [30, 10], [60, 20]], roundness: { type: 2 },
    boundElements: [{ type: 'text', id: `${id}-label` }],
    customData: { locusMap: { version: 2, modelId: 'm', kind: 'edge', semanticId: id, role: 'arrow' } },
    ...extra,
  });
  const mkEdgeLabel = (id, x, y) => ({
    id: `${id}-label`, type: 'text', x, y, width: 40, height: 16, angle: 0,
    text: 'via', originalText: 'via', fontSize: 14, fontFamily: 2, lineHeight: 1.2,
    containerId: `${id}-arrow`, autoResize: true, opacity: 100,
    customData: { locusMap: { version: 2, modelId: 'm', kind: 'edge', semanticId: id, role: 'label' } },
  });
  const model = {
    id: 'm', presentationProfile: 'draw-scene-v1',
    nodes: [{ id: 'root' }, { id: 'a' }, { id: 'b' }, { id: 'a1' }],
    edges: [
      { id: 'e-a', from: 'root', to: 'a' },
      { id: 'e-b', from: 'root', to: 'b' },
      { id: 'e-a1', from: 'a', to: 'a1' },
    ],
  };
  const decl = { rootId: 'root', edgeIds: ['e-a', 'e-b', 'e-a1'] };
  const elements = [
    mkRect('root', 0, 100, 'url(javascript:alert(1))'),
    mkRect('a', 160, 40, '#ffffff'),
    mkRect('b', 160, 160, '#cbd5e1'),
    mkRect('a1', 320, 40, '#244768'),
    mkArrow('e-a', 100, 115, 'rgb(255,0,0)'),
    mkEdgeLabel('e-a', 115, 90),
    mkArrow('e-b', 100, 115, '#cbd5e1'),
    mkArrow('e-a1', 260, 55, '#cbd5e1'),
  ];
  const tree = prepareReadingTree(model, decl, elements);
  assert.ok(tree);
  // Malicious, non-hex, white, and overly pale stroke colors must fall back to null.
  assert.equal(tree.handles.get('root').accent, null);
  assert.equal(tree.handles.get('a').accent, null);

  // Bound edge labels must clear containerId in both projection and interpolation.
  const full = tree.project();
  const projectedLabel = full.elements.find(el => el.id === 'e-a-label');
  assert.equal(projectedLabel.containerId, null);
  assert.equal(projectedLabel.autoResize, false);

  const aClosed = tree.toggle(full, 'a');
  const mid = tree.interpolate(full, aClosed, 'a', 0.5);
  const midLabel = mid.elements.find(el => el.id === 'e-a-label');
  assert.equal(midLabel.containerId, null);
  // Unchanged multi-point curved arrow keeps its authored roundness mid-animation.
  const midUnchangedArrow = mid.elements.find(el => el.id === 'e-a-arrow');
  assert.deepEqual(midUnchangedArrow.roundness, { type: 2 });

  // Non-horizontal layout (child directly below parent) returns null cleanly.
  const verticalElements = elements.map(el => el.id === 'a-shape' ? { ...el, x: 10, y: 200 } : el);
  assert.equal(prepareReadingTree(model, decl, verticalElements), null);

  // drawSceneSource rejects malformed readingTree declarations (empty rootId, unknown fields, cycles).
  const baseScene = {
    type: 'excalidraw', version: 2, elements: [
      { id: 'r1', type: 'rectangle', x: 0, y: 0, width: 80, height: 30 },
      { id: 'r2', type: 'rectangle', x: 140, y: 0, width: 80, height: 30 },
      { id: 'a1', type: 'arrow', x: 80, y: 15, width: 60, height: 0, points: [[0, 0], [60, 0]] },
    ],
  };
  const baseDrawSource = {
    schemaVersion: 1, profile: 'draw-scene-v1', id: 'bad-tree', title: 'Bad tree', scene: baseScene,
    nodes: [
      { id: 'n1', label: 'N1', elementIds: ['r1'] },
      { id: 'n2', label: 'N2', elementIds: ['r2'] },
    ],
    relations: [{ id: 'e1', from: 'n1', to: 'n2', elementIds: ['a1'] }],
  };
  assert.throws(() => compileDrawSceneSource({ ...baseDrawSource, readingTree: { rootId: '', edgeIds: ['e1'] } }), /readingTree/i);
  assert.throws(() => compileDrawSceneSource({ ...baseDrawSource, readingTree: { rootId: 'n1', edgeIds: ['e1'], extra: true } }), /readingTree/i);
  assert.throws(() => compileDrawSceneSource({ ...baseDrawSource, readingTree: { rootId: 'n2', edgeIds: ['e1'] } }), /parent|root/i);
});

test('reading trees route horizontal stems into the 18-unit port, keep sibling fans centred on fold, and preserve port stems in draw scenes', () => {
  const source = gardenSource();
  const { model } = compileDiagramSource(source);
  const part = (kind, semanticId, role, fields) => ({
    id: `${kind}:${semanticId}:${role}`,
    x: 0, y: 0, width: 320, height: 120,
    customData: { locusMap: { kind, semanticId, role } },
    ...fields,
  });
  const elements = [
    ...model.nodes.flatMap(n => [
      part('node', n.id, 'shape', { type: 'rectangle' }),
      part('node', n.id, 'name', { type: 'text', text: n.label, originalText: n.label, fontSize: 20, fontFamily: 2, lineHeight: 1.25 }),
    ]),
    ...model.edges.flatMap(e => [
      part('edge', e.id, 'arrow', { type: 'arrow' }),
      ...(e.label ? [part('edge', e.id, 'label', { type: 'text', text: e.label, originalText: e.label, width: 72, height: 18, fontSize: 14, fontFamily: 2, lineHeight: 1.25 })] : []),
    ]),
  ];
  const tree = prepareReadingTree(model, source.readingTree, elements);
  assert.equal(tree.handles.get('garden').offset, TREE_PORT_OFFSET);
  const full = tree.project();
  for (const edge of model.edges) {
    const route = full.routes.get(edge.id);
    const parent = full.boxes.get(edge.from), child = full.boxes.get(edge.to);
    const portY = parent.y + parent.height / 2, endY = child.y + child.height / 2;
    assert.deepEqual(route.points.slice(0, 2), [
      [parent.x + parent.width, portY],
      [parent.x + parent.width + TREE_PORT_OFFSET, portY],
    ]);
    assert.deepEqual(route.points.at(-1), [child.x, endY]);
    assert.ok(route.points.length >= 18);
    if (route.caption) {
      assert.ok(route.caption.x > parent.x + parent.width + TREE_PORT_OFFSET + 10);
    }
  }
  // Folding Beds keeps Water's exact centred alignment relative to Water's own children.
  const bedsFolded = tree.toggle(full, 'beds');
  assert.equal(
    bedsFolded.boxes.get('water').y - bedsFolded.boxes.get('barrel').y,
    full.boxes.get('water').y - full.boxes.get('barrel').y,
  );
  // Mid-animation edges also keep the horizontal stem into the port.
  const midFrame = tree.interpolate(full, bedsFolded, 'beds', 0.5);
  const midGardenWater = midFrame.elements.find(el => el.id === 'edge:garden-water:arrow');
  assert.deepEqual(midGardenWater.points[1], [TREE_PORT_OFFSET, 0]);

  // A preserved draw-scene tree whose authored edges start with an 18-unit stem keeps offset=18 and port stems on reflow.
  const mkRect = (id, x, y, w = 140, h = 36) => ({
    id: `${id}-shape`, type: 'rectangle', x, y, width: w, height: h, angle: 0,
    strokeColor: '#3b82f6', backgroundColor: '#eff6ff', opacity: 100, boundElements: [],
    customData: { locusMap: { version: 2, modelId: 'pm', kind: 'node', semanticId: id, role: 'shape' } },
  });
  const boxes = {
    root: { x: 0, y: 120, width: 140, height: 36 },
    a: { x: 204, y: 40, width: 140, height: 36 },
    a1: { x: 408, y: 16, width: 140, height: 36 },
    a2: { x: 408, y: 64, width: 140, height: 36 },
    b: { x: 204, y: 200, width: 140, height: 36 },
  };
  const mkStemArrow = (id, from, to) => {
    const pts = treePortRoute(boxes[from], boxes[to]);
    const [x, y] = pts[0];
    return {
      id: `${id}-arrow`, type: 'arrow', x, y, width: pts.at(-1)[0] - x, height: Math.abs(pts.at(-1)[1] - y), angle: 0,
      strokeColor: '#3b82f6', backgroundColor: 'transparent', opacity: 100,
      points: pts.map(([px, py]) => [px - x, py - y]), roundness: null, boundElements: [],
      customData: { locusMap: { version: 2, modelId: 'pm', kind: 'edge', semanticId: id, role: 'arrow' } },
    };
  };
  const portModel = {
    id: 'pm', presentationProfile: 'draw-scene-v1',
    nodes: Object.keys(boxes).map(id => ({ id })),
    edges: [
      { id: 'r-a', from: 'root', to: 'a' },
      { id: 'a-1', from: 'a', to: 'a1' },
      { id: 'a-2', from: 'a', to: 'a2' },
      { id: 'r-b', from: 'root', to: 'b' },
    ],
  };
  const portElements = [
    ...Object.entries(boxes).map(([id, b]) => mkRect(id, b.x, b.y, b.width, b.height)),
    ...portModel.edges.map(e => mkStemArrow(e.id, e.from, e.to)),
  ];
  const portTree = prepareReadingTree(portModel, { rootId: 'root', edgeIds: portModel.edges.map(e => e.id) }, portElements);
  assert.equal(portTree.handles.get('root').offset, TREE_PORT_OFFSET);
  assert.equal(portTree.handles.get('a').offset, TREE_PORT_OFFSET);
  const portOpen = portTree.project();
  const portFolded = portTree.toggle(portOpen, 'a');
  const reroutedRB = portFolded.routes.get('r-b');
  const rootBox = portFolded.boxes.get('root');
  assert.deepEqual(reroutedRB.points.slice(0, 2), [
    [rootBox.x + rootBox.width, rootBox.y + rootBox.height / 2],
    [rootBox.x + rootBox.width + TREE_PORT_OFFSET, rootBox.y + rootBox.height / 2],
  ]);
});

test('ready-made mindMap primitive compiles in horizontal and vertical directions via worker and folds cleanly', async t => {
  const scratch = await mkdtemp(path.join(os.tmpdir(), 'locus-map-mindmap-'));
  t.after(() => rm(scratch, { recursive: true, force: true }));

  for (const [direction, useImport] of [['horizontal', false], ['vertical', true]]) {
    const code = `${useImport ? "import { mindMap } from '@locus-forge/locus-map/mind-map';\nexport default () =>" : 'export default ({ mindMap }) =>'} mindMap({
      id: 'ml-${direction}',
      title: 'ML Testing (${direction})',
      question: 'Which checks guard releases?',
      direction: '${direction}',
      root: {
        id: 'ml',
        title: 'ML Testing & Monitoring',
        details: 'Release checks.',
        sources: ['docs/ml.md:1-12'],
        children: [
          {
            id: 'scope',
            title: 'Scope & Taxonomy',
            tone: 'changed',
            details: 'Core suites.',
            sources: ['src/scope.js:1-20'],
            children: [
              { id: 'unit', title: 'Data Unit Tests', details: 'Schema.', sources: ['src/unit.js:1-10'] },
              { id: 'shadow', title: 'Shadow Evaluation', tone: 'added', details: 'Canary.', sources: ['src/shadow.js:1-15'] },
            ],
          },
          {
            id: 'drift',
            title: 'Feature Drift',
            details: 'Distribution checks.',
            sources: ['src/drift.js:1-18'],
            children: [
              { id: 'psi', title: 'PSI & KS', details: 'Batch.', sources: ['src/psi.js:1-12'] },
              { id: 'adwin', title: 'ADWIN', details: 'Online.', sources: ['src/adwin.js:1-12'] },
            ],
          },
          { id: 'gates', title: 'Rollback Gates', tone: 'warning', details: 'Tripwires.', sources: ['src/gates.js:1-10'] },
        ],
      },
    });\n`;
    const filePath = path.join(scratch, `ml-${direction}.mjs`);
    const executed = await runMjsDiagramSource({ filePath, bytes: Buffer.from(code, 'utf8') });
    const compiled = compileDrawSceneSource(executed.source, executed.drawBindings, { validated: true });
    assert.equal(compiled.model.presentationProfile, 'draw-scene-v1');
    assert.equal(compiled.model.nodes.length, 8);
    assert.equal(compiled.chain.views[0].readingTree.rootId, 'ml');

    const tree = prepareReadingTree(compiled.model, compiled.chain.views[0].readingTree, compiled.scene.elements);
    assert.ok(tree, `Expected foldable reading tree for ${direction} mindMap`);
    const expectedSide = direction === 'vertical' ? 'bottom' : 'right';
    assert.equal(tree.handles.get('ml').side, expectedSide);
    assert.equal(tree.handles.get('ml').offset, TREE_PORT_OFFSET);
    assert.equal(tree.handles.get('scope').side, expectedSide);
    assert.equal(tree.handles.get('scope').offset, TREE_PORT_OFFSET);

    const open = tree.project();
    const scopeFolded = tree.toggle(open, 'scope');
    assert.equal(scopeFolded.boxes.has('unit'), false);
    assert.equal(scopeFolded.boxes.has('psi'), true);

    if (direction === 'vertical') {
      // Folding the left branch pulls Feature Drift leftward to close the horizontal gap.
      assert.ok(scopeFolded.boxes.get('drift').x < open.boxes.get('drift').x);
      const mlBox = scopeFolded.boxes.get('ml');
      const rerouted = scopeFolded.routes.get('ml-drift');
      assert.deepEqual(rerouted.points.slice(0, 2), [
        [mlBox.x + mlBox.width / 2, mlBox.y + mlBox.height],
        [mlBox.x + mlBox.width / 2, mlBox.y + mlBox.height + TREE_PORT_OFFSET],
      ]);
    } else {
      assert.ok(scopeFolded.boxes.get('drift').y < open.boxes.get('drift').y);
    }

    const reopened = tree.toggle(scopeFolded, 'scope');
    assert.deepEqual(reopened.boxes, open.boxes);
    const allFolded = tree.foldAll(open, true);
    assert.deepEqual([...allFolded.boxes.keys()].sort(), ['drift', 'gates', 'ml', 'scope']);
    assert.deepEqual(tree.foldAll(allFolded, false).boxes, open.boxes);
  }

  // Declarative TB schema-v1 readingTree also projects vertically with bottom ports.
  const tbSource = { ...gardenSource(), layout: { mode: 'auto', direction: 'TB', routing: 'straight' } };
  const { model: tbModel } = compileDiagramSource(tbSource);
  const part = (kind, semanticId, role, fields) => ({
    id: `${kind}:${semanticId}:${role}`,
    x: 0, y: 0, width: 220, height: 80,
    customData: { locusMap: { kind, semanticId, role } },
    ...fields,
  });
  const tbElements = [
    ...tbModel.nodes.map(n => part('node', n.id, 'shape', { type: 'rectangle' })),
    ...tbModel.edges.map(e => part('edge', e.id, 'arrow', { type: 'arrow' })),
  ];
  const tbTree = prepareReadingTree(tbModel, tbSource.readingTree, tbElements);
  assert.equal(tbTree.handles.get('garden').side, 'bottom');
  assert.equal(tbTree.handles.get('garden').offset, TREE_PORT_OFFSET);
  const tbFull = tbTree.project();
  const gBox = tbFull.boxes.get('garden'), bBox = tbFull.boxes.get('beds');
  assert.ok(bBox.y > gBox.y + gBox.height);
  assert.deepEqual(tbFull.routes.get('garden-beds').points.slice(0, 2), [
    [gBox.x + gBox.width / 2, gBox.y + gBox.height],
    [gBox.x + gBox.width / 2, gBox.y + gBox.height + TREE_PORT_OFFSET],
  ]);

  assert.throws(() => mindMap({ id: 'bad', title: 'Bad', direction: 'diagonal', root: { id: 'r', title: 'R' } }), /direction/i);
});

test('regression: diagonal LR trees keep right handles, asymmetric TB expand-all restores origBoxes, TB captions clear right neighbours, and mindMap avoids relation ID collisions', () => {
  // 1. Horizontal tree whose children sit below parent.bottom in Y with right-to-left connectors keeps side='right'.
  const mkRect = (id, x, y, w = 100, h = 40) => ({
    id: `${id}-shape`, type: 'rectangle', x, y, width: w, height: h, angle: 0,
    strokeColor: '#3b82f6', backgroundColor: '#eff6ff', opacity: 100, boundElements: [],
    customData: { locusMap: { version: 2, modelId: 'diag', kind: 'node', semanticId: id, role: 'shape' } },
  });
  const mkRightArrow = (id, x0, y0, x1, y1) => ({
    id: `${id}-arrow`, type: 'arrow', x: x0, y: y0, width: x1 - x0, height: y1 - y0, angle: 0,
    strokeColor: '#3b82f6', backgroundColor: 'transparent', opacity: 100,
    points: [[0, 0], [18, 0], [x1 - x0, y1 - y0]], roundness: null, boundElements: [],
    customData: { locusMap: { version: 2, modelId: 'diag', kind: 'edge', semanticId: id, role: 'arrow' } },
  });
  const diagModel = {
    id: 'diag', presentationProfile: 'draw-scene-v1',
    nodes: [{ id: 'r' }, { id: 'c1' }, { id: 'c2' }],
    edges: [{ id: 'e1', from: 'r', to: 'c1' }, { id: 'e2', from: 'r', to: 'c2' }],
  };
  const diagEls = [
    mkRect('r', 0, 0),
    mkRect('c1', 200, 100),
    mkRect('c2', 200, 200),
    mkRightArrow('e1', 100, 20, 200, 120),
    mkRightArrow('e2', 100, 20, 200, 220),
  ];
  const diagTree = prepareReadingTree(diagModel, { rootId: 'r', edgeIds: ['e1', 'e2'] }, diagEls);
  assert.ok(diagTree, 'Horizontal tree with children below parent.bottom must remain foldable');
  assert.equal(diagTree.handles.get('r').side, 'right');

  // 2. Asymmetric preserved vertical tree restores exact authored boxes and routes after foldAll -> expandAll.
  const mkBottomArrow = (id, x0, y0, x1, y1) => ({
    id: `${id}-arrow`, type: 'arrow', x: x0, y: y0, width: Math.abs(x1 - x0), height: y1 - y0, angle: 0,
    strokeColor: '#3b82f6', backgroundColor: 'transparent', opacity: 100,
    points: [[0, 0], [0, 18], [x1 - x0, y1 - y0]], roundness: null, boundElements: [],
    customData: { locusMap: { version: 2, modelId: 'diag', kind: 'edge', semanticId: id, role: 'arrow' } },
  });
  const asymModel = {
    id: 'diag', presentationProfile: 'draw-scene-v1',
    nodes: [{ id: 'r' }, { id: 'b1' }, { id: 'b2' }, { id: 'leaf' }],
    edges: [
      { id: 'e1', from: 'r', to: 'b1' },
      { id: 'e2', from: 'r', to: 'b2' },
      { id: 'e3', from: 'b1', to: 'leaf' },
    ],
  };
  const asymEls = [
    mkRect('r', 80, 0),
    mkRect('b1', 20, 110),
    mkRect('b2', 250, 110),
    mkRect('leaf', 20, 220),
    mkBottomArrow('e1', 130, 40, 70, 110),
    mkBottomArrow('e2', 130, 40, 300, 110),
    mkBottomArrow('e3', 70, 150, 70, 220),
  ];
  const asymTree = prepareReadingTree(asymModel, { rootId: 'r', edgeIds: ['e1', 'e2', 'e3'] }, asymEls);
  assert.ok(asymTree);
  assert.equal(asymTree.handles.get('r').side, 'bottom');
  const asymOpen = asymTree.project();
  const asymFolded = asymTree.foldAll(asymOpen, true);
  const asymRestored = asymTree.foldAll(asymFolded, false);
  assert.deepEqual(asymRestored.boxes, asymOpen.boxes);
  assert.equal(asymRestored.routes.get('e1').original, true);
  assert.equal(asymRestored.routes.get('e2').original, true);
  // Manually expanding the last collapsed branch after Collapse all must also restore authored geometry & curves.
  const asymManualRestored = asymTree.toggle(asymFolded, 'b1');
  assert.deepEqual(asymManualRestored.boxes, asymOpen.boxes);
  assert.equal(asymManualRestored.routes.get('e1').original, true);
  assert.equal(asymManualRestored.routes.get('e2').original, true);
  assert.equal(asymManualRestored.routes.get('e3').original, true);

  // 3. Vertical declarative readingTree with wide captions (> half card width) clears right-hand siblings AND keeps parents centered.
  const tbSource = { ...gardenSource(), layout: { mode: 'auto', direction: 'TB', routing: 'straight' } };
  const { model: tbModel } = compileDiagramSource(tbSource);
  const part = (kind, semanticId, role, fields) => ({
    id: `${kind}:${semanticId}:${role}`,
    x: 0, y: 0, width: 264, height: 90,
    customData: { locusMap: { kind, semanticId, role } },
    ...fields,
  });
  const longCaption = 'irrigation_moisture_telemetry_controller';
  const tbEls = [
    ...tbModel.nodes.map(n => part('node', n.id, 'shape', { type: 'rectangle' })),
    ...tbModel.edges.flatMap(e => [
      part('edge', e.id, 'arrow', { type: 'arrow' }),
      part('edge', e.id, 'label', { type: 'text', text: longCaption, originalText: longCaption, width: 180, height: 40, fontSize: 14, fontFamily: 2, lineHeight: 1.25 }),
    ]),
  ];
  const tbTree = prepareReadingTree(tbModel, tbSource.readingTree, tbEls);
  for (const state of [tbTree.project(), tbTree.toggle(tbTree.project(), 'beds')]) {
    const bedsCaption = state.routes.get('garden-beds').caption;
    const bedsLabelEl = state.elements.find(el => el.id === 'edge:garden-beds:label');
    assert.ok(bedsLabelEl.width > 132, `expected caption wider than half card (got ${bedsLabelEl.width})`);
    const waterBox = state.boxes.get('water');
    assert.ok(bedsCaption.x + bedsLabelEl.width + 2 < waterBox.x, 'TB edge caption mask must clear the right-hand sibling card');
    const barrelBox = state.boxes.get('barrel');
    const hoseBox = state.boxes.get('hose');
    const waterCenter = waterBox.x + waterBox.width / 2;
    const kidsMid = (barrelBox.x + (hoseBox.x + hoseBox.width)) / 2;
    assert.ok(Math.abs(waterCenter - kidsMid) < 0.01, `parent must stay centered over children cards (${waterCenter} vs ${kidsMid})`);
  }

  // 4. mindMap generates collision-free <=128-char relation IDs invariant to branch order and explicit relationId reservation.
  const longA = 'a'.repeat(100), longB = 'b'.repeat(100);
  const branchA = { id: 'a', title: 'A', children: [{ id: 'b-c', title: 'BC' }] };
  const branchRA = { id: 'r-a', title: 'RA' };
  const branchAB = { id: 'a-b', title: 'AB', children: [{ id: 'c', title: 'C' }] };
  const branchLong = { id: longA, title: 'Long A', children: [{ id: longB, title: 'Long B' }] };
  const branchExplicit = { id: 'x', title: 'X', relationId: 'r-y' };
  const branchAutoCollidingExplicit = { id: 'y', title: 'Y' };

  const compileOrder = children => {
    const exp = prepareDrawSceneExport(mindMap({
      id: 'tricky-ids',
      title: 'Tricky IDs',
      root: { id: 'r', title: 'Root', children },
    }));
    return compileDrawSceneSource(exp.source, exp.drawBindings);
  };

  const compiledForward = compileOrder([branchAutoCollidingExplicit, branchA, branchRA, branchAB, branchLong, branchExplicit]);
  const compiledReversed = compileOrder([branchExplicit, branchLong, branchAB, branchRA, branchA, branchAutoCollidingExplicit]);
  const allIds = [...compiledForward.model.nodes.map(n => n.id), ...compiledForward.model.edges.map(e => e.id)];
  assert.equal(new Set(allIds).size, allIds.length);
  assert.ok(compiledForward.model.edges.every(e => e.id.length <= 128));
  const edgeMapOf = compiled => new Map(compiled.model.edges.map(e => [`${e.from}->${e.to}`, e.id]));
  assert.deepEqual(edgeMapOf(compiledForward), edgeMapOf(compiledReversed), 'relation IDs must not depend on branch order');
  assert.equal(edgeMapOf(compiledForward).get('r->x'), 'r-y', 'explicit relationId is reserved regardless of branch order');
});

