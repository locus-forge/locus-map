import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene, SCENE_EPOCH, layout } from '@locus-forge/locus-draw';
import { gardenSource } from '../../examples/compact-tree/map.mjs';
import { compileDiagramSource } from '../../src/authoring/diagramSource.js';
import { compileDrawSceneSource, prepareDrawSceneExport } from '../../src/authoring/drawSceneSource.js';
import { parseAndValidateChain } from '../../src/chain/index.js';
import { prepareReadingTree, smoothRoadmapCurve } from '../../src/viewer/readingTree.js';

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
  assert.equal(prepared.handles.get('hub').boxed, true);
  assert.equal(prepared.handles.get('hub').descendantCount, 13);
  assert.equal(prepared.handles.get('left-branch').side, 'left');
  assert.equal(prepared.handles.get('left-branch').boxed, true);
  assert.equal(prepared.handles.get('left-branch').accent, '#6552a6');
  assert.equal(prepared.handles.get('left-branch').descendantCount, 6);
  assert.equal(prepared.handles.get('l1').side, 'left');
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

