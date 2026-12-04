import test from 'node:test';
import { nativePerson, nativeShape, glyphParts, nativeLegend, personPickerLabel, PERSON_CARD, NATIVE_PALETTE } from '../../src/adapter/nativePresentation.js';
import { personFixture } from './person-fixture.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSceneSkeleton as createSceneSkeletonRaw, inspectSemanticDrift as inspectSemanticDriftRaw, resolveSemanticSelection as resolveSemanticSelectionRaw, semanticElementId } from '../../src/adapter/index.js';
import { diagramGuide, nodeGroupId, nodeTextTiers, isGuideElement } from '../../src/adapter/presentation.js';
import { iconRole, nodeGlyph } from '../../src/adapter/nativePresentation.js';
import { saveBundle, loadBundle, sanitizeScene } from '../../src/bundle/index.js';
import { imageExportData } from '../../src/bundle/scene.js'; // internal sanitizer only; real exports use browser.js
import { sketchState, setSketch } from '../../src/adapter/drawingStyle.js';
import { sameGlyphPart, sameKeyLabelAnchor } from '../../src/adapter/glyphDrift.js';
import { sceneFor } from './helpers.js';
import { layoutEngines } from '../setup.mjs';

const createSceneSkeleton = input => createSceneSkeletonRaw(input, layoutEngines);
const inspectSemanticDrift = (model, scene) => inspectSemanticDriftRaw(model, scene, layoutEngines);
const resolveSemanticSelection = (model, scene, ids) => resolveSemanticSelectionRaw(model, scene, ids, layoutEngines);
const fixture = () => personFixture();
const part = (scene, node, role) => scene.elements.find(element => element.id === semanticElementId('node', node, role));

test('v4 is explicit and uniform; 2B preserves canonical type spelling in a bracketed secondary tier', () => {
  const model = fixture(), before = structuredClone(model);
  const skeleton = createSceneSkeleton(model);
  assert.deepEqual(model, before);
  const shuffled = structuredClone(model); shuffled.nodes.reverse(); shuffled.edges.reverse();
  assert.deepEqual(createSceneSkeleton(shuffled), skeleton);
  const partial = structuredClone(model);
  delete partial.nodes[0].technical.presentation;
  assert.throws(() => createSceneSkeleton(partial), error => error.diagnostics.some(item => item.code === 'PRESENTATION_INCOMPLETE'));
  for (const node of model.nodes) {
    const type = nodeTextTiers(node).tiers.find(tier => tier.role === 'type');
    const source = [node.technical.type, node.technical.technology].filter(Boolean).join(' · ');
    assert.equal(type.originalText, source);
    assert.equal(type.text.replace(/\n/gu, ' '), `[${source}]`);
    assert.equal(skeleton.find(element => element.id === semanticElementId('node', node.id, 'name')).text.replace(/\s/gu, ''), node.label.replace(/\s/gu, ''));
  }
  const container = model.nodes.find(node => node.technical.type === 'Container'); delete container.technical.technology;
  assert.equal(nodeTextTiers(container).tiers.find(tier => tier.role === 'type').text, '[Container]');
  assert.equal(nodeGlyph(container), 'container');
});

test('v4 clean rounded blocks and filled native glyphs preserve role mapping and text hierarchy', () => {
  for (const model of [fixture()]) {
    const scene = sceneFor(model);
    assert.deepEqual(inspectSemanticDrift(model, scene), { valid: true, diagnostics: [] });
    assert.equal(sketchState(scene.elements), 'off');
    for (const node of model.nodes) {
      const shape = part(scene, node.id, 'shape');
      if (shape.type === 'rectangle' && shape.backgroundColor !== 'transparent') assert.deepEqual(shape.roundness, { type: 3, value: node.technical.type === 'Person' ? 42 : 16 });
      const icons = scene.elements.filter(element => element.customData?.locusMap.semanticId === node.id && iconRole(element.customData.locusMap.role));
      assert.equal(Boolean(icons.length), Boolean(nodeGlyph(node)));
      for (const icon of icons) {
        assert.deepEqual(icon.groupIds, [nodeGroupId(node)]);
        assert.equal(icon.roughness, 0);
        assert.deepEqual(resolveSemanticSelection(model, scene, [icon.id]).nodeIds, [node.id]);
      }
      for (const tier of nodeTextTiers(node).tiers) assert.equal(part(scene, node.id, tier.role).fontSize, tier.fontSize);
    }
    assert.equal(nodeGlyph(model.nodes.find(node => node.technical.type === 'Person')), 'person');
  }
});

test('key stays model-backed, present-only and native-exportable; data is only explicit kind=data', () => {
  const model = fixture(), scene = sceneFor(model), guide = diagramGuide(model);
  assert.deepEqual(guide.roles.map(role => role.label).sort(), ['Artifact', 'Component', 'Container', 'Data Store', 'Person', 'Software System', 'Software System']);
  assert.deepEqual(guide.relationKeys.map(relation => relation.id), ['flow', 'data']);
  for (const edge of model.edges) {
    const arrow = scene.elements.find(element => element.id === semanticElementId('edge', edge.id));
    assert.equal(arrow.endArrowhead, edge.kind === 'data' ? 'triangle' : 'arrow');
    assert.equal(arrow.strokeColor, edge.kind === 'data' ? '#2563eb' : '#64748b');
    assert.equal(arrow.strokeStyle, 'solid');
  }
  model.edges.forEach(edge => { edge.kind = 'dependency'; edge.label = 'Transfers JSON data'; edge.status = 'proposed'; });
  const ordinary = createSceneSkeleton(model).filter(element => element.customData?.locusMap.kind === 'edge');
  assert.ok(ordinary.every(element => element.endArrowhead === 'arrow' && element.strokeStyle === 'dashed'));
  assert.deepEqual(diagramGuide(model).relationKeys.map(relation => relation.id), ['flow']);
  const exported = imageExportData(scene).elements.filter(element => isGuideElement(fixture(), element));
  assert.ok(exported.some(element => element.text === 'Container'));
  assert.ok(exported.some(element => element.text === 'Data transfer'));
  assert.ok(exported.some(element => element.type === 'arrow' && element.endArrowhead === 'triangle'));
  assert.ok(exported.every(element => !element.customData));
});

test('Node image-export preparation keeps every native v4 icon primitive', () => {
  const model = fixture(), scene = sceneFor(model);
  const iconIds = scene.elements.filter(element => iconRole(element.customData?.locusMap?.role)).map(element => element.id).sort();
  const exported = imageExportData(scene).elements;
  assert.deepEqual(exported.filter(element => iconIds.includes(element.id)).map(element => element.id).sort(), iconIds);
  assert.ok(exported.filter(element => iconIds.includes(element.id)).every(element => !element.customData));
});

test('native-v4 guide is below all graph geometry, including sequence lifelines and authored route waypoints', async () => {
  for (const family of ['semantic', 'component', 'sequence', 'decision']) {
    const model = JSON.parse(readFileSync(new URL(`../fixtures/layouts/${family}.json`, import.meta.url)));
    if (family === 'semantic') {
      model.layout.routes = { [model.edges[0].id]: { sourceSide: 'bottom', targetSide: 'bottom', waypoints: [{ x: 500, y: 5000 }, { x: 800, y: 5000 }] } };
    }
    const skeleton = createSceneSkeleton(model), guides = skeleton.filter(element => isGuideElement(model, element));
    const graph = skeleton.filter(element => !isGuideElement(model, element));
    const bottom = Math.max(...graph.map(element => element.y + (element.points ? Math.max(...element.points.map(point => point[1]))
      : element.type === 'text' ? element.text.split('\n').length * element.fontSize * 1.25 : element.height)));
    assert.ok(guides.every(element => element.y > bottom), `${family}: native guide intersects graph bounds`);
    assert.equal(new Set(guides.map(element => element.id)).size, guides.length);
    const scene = sceneFor(model), loaded = await loadBundle(await saveBundle({ model, scene }));
    assert.equal(inspectSemanticDrift(model, loaded.scene).valid, true);
    assert.deepEqual(imageExportData(loaded.scene).elements.filter(element => isGuideElement(model, element)).map(element => element.id), guides.map(element => element.id));
    assert.deepEqual(loaded.scene.elements.filter(element => isGuideElement(model, element)).map(element => element.y), scene.elements.filter(element => isGuideElement(model, element)).map(element => element.y));
  }
});

test('Sketch updates only native roughness and roundtrips; mixed and custom imported styles are honest', async () => {
  const model = fixture(), scene = sceneFor(model), original = structuredClone(scene);
  const update = (element, changes) => ({ ...element, ...changes });
  const sketch = setSketch(scene.elements, true, update);
  assert.equal(sketchState(sketch), 'on');
  assert.deepEqual(scene, original);
  assert.equal(inspectSemanticDrift(model, sketch).valid, true);
  assert.deepEqual(setSketch(sketch, false, update), scene.elements);
  for (let i = 0; i < sketch.length; i++) {
    const { roughness: _a, ...after } = sketch[i], { roughness: _b, ...before } = scene.elements[i];
    assert.deepEqual(after, before);
    if (iconRole(sketch[i].customData?.locusMap?.role)) assert.equal(sketch[i].roughness, 0);
    if (sketch[i].type === 'text') assert.equal(sketch[i].roughness, scene.elements[i].roughness);
  }
  const loaded = structuredClone(await loadBundle(await saveBundle({ model, scene: { ...scene, elements: sketch } }))); 
  assert.equal(sketchState(loaded.scene.elements), 'on');
  part(loaded.scene, model.nodes[0].id, 'shape').roughness = 0;
  assert.equal(sketchState(loaded.scene.elements), 'mixed');
  loaded.scene.elements.filter(element => element.customData?.locusMap.role === 'shape').forEach(element => { element.roughness = 2; });
  assert.equal(sketchState(loaded.scene.elements), 'mixed');
});

test('glyphs tolerate whole-group move, scale and rotation; every owned part persists', async () => {
  const model = fixture(), scene = sceneFor(model), node = model.nodes.find(node => nodeGlyph(node));
  const owner = part(scene, node.id, 'shape');
  const group = scene.elements.filter(element => element.groupIds.includes(nodeGroupId(node)));
  const cx = owner.x + owner.width / 2, cy = owner.y + owner.height / 2;
  const scale = 1.3, angle = Math.PI / 4;
  for (const element of group) {
    const dx = (element.x + element.width / 2 - cx) * scale, dy = (element.y + element.height / 2 - cy) * scale;
    element.width *= scale; element.height *= scale;
    element.x = cx + dx * Math.cos(angle) - dy * Math.sin(angle) + 60 - element.width / 2;
    element.y = cy + dx * Math.sin(angle) + dy * Math.cos(angle) + 40 - element.height / 2;
    element.angle = angle;
    if (element.points) element.points = element.points.map(point => point.map(value => value * scale));
  }
  assert.deepEqual(inspectSemanticDrift(model, scene), { valid: true, diagnostics: [] });
  const loaded = await loadBundle(await saveBundle({ model, scene }));
  assert.equal(inspectSemanticDrift(model, loaded.scene).valid, true);
  assert.deepEqual(part(loaded.scene, node.id, 'icon-body').customData, part(scene, node.id, 'icon-body').customData);
});

test('v4 text tiers fail closed when edited, deleted, remapped, ungrouped or rebound', async () => {
  const model = fixture(), node = model.nodes[0];
  const textCode = role => role === 'name' ? 'NODE_LABEL_CHANGED'
    : role === 'type' ? 'NODE_TYPE_CHANGED'
      : role === 'claim' ? 'CLAIM_TEXT_CHANGED' : role === 'external' ? 'NODE_EXTERNAL_CHANGED' : 'NODE_RESPONSIBILITY_CHANGED';
  const mutations = role => [
    [textCode(role), element => { element.text += ' changed'; }],
    [textCode(role), element => { element.originalText += ' changed'; }],
    ['MISSING_NODE_PART', element => { element.isDeleted = true; }],
    ['NODE_GROUP_CHANGED', element => { element.groupIds = []; }],
    ['MISSING_NODE_PART', element => { delete element.customData; }],
    ['UNKNOWN_MAPPING', element => { element.customData.locusMap.role = 'label'; }],
    ['NODE_TEXT_BINDING_CHANGED', element => { element.containerId = semanticElementId('node', node.id); }],
    ['NODE_TEXT_BINDING_CHANGED', element => { element.boundElements = [{ type: 'arrow', id: 'unrelated' }]; }],
  ];
  for (const role of nodeTextTiers(node).tiers.map(tier => tier.role)) {
    for (const [code, mutate] of mutations(role)) {
      const scene = sceneFor(model);
      mutate(part(scene, node.id, role));
      const result = inspectSemanticDrift(model, scene);
      assert.ok(result.diagnostics.some(item => item.code === code), `${role}: ${code}`);
      assert.deepEqual(resolveSemanticSelection(model, scene, [part(scene, node.id, 'shape').id]).nodeIds, []);
      await assert.rejects(saveBundle({ model, scene }), error => error.code === 'SEMANTIC_DRIFT');
    }
  }
});

test('a v4 text tier moved over another node loses ownership even when its group ID remains', async () => {
  const model = fixture(), scene = sceneFor(model), node = model.nodes[0];
  const tier = part(scene, node.id, 'name');
  const other = part(scene, model.nodes[1].id, 'shape');
  const originalGroup = [...tier.groupIds];
  tier.x = other.x + 12;
  tier.y = other.y + 12;
  assert.deepEqual(tier.groupIds, originalGroup);
  assert.ok(inspectSemanticDrift(model, scene).diagnostics.some(item => item.code === 'TEXT_OWNERSHIP_CHANGED'));
  assert.deepEqual(resolveSemanticSelection(model, scene, [tier.id]).nodeIds, []);
  await assert.rejects(saveBundle({ model, scene }), error => error.code === 'SEMANTIC_DRIFT');
});

test('whole v4 node-group rotation preserves text ownership but moving one rotated tier outside fails', async () => {
  const model = fixture(), scene = sceneFor(model), node = model.nodes[0];
  const shape = part(scene, node.id, 'shape');
  const group = scene.elements.filter(element => element.groupIds.includes(nodeGroupId(node)));
  const center = { x: shape.x + shape.width / 2, y: shape.y + shape.height / 2 };
  const angle = Math.PI / 3;
  for (const element of group) {
    const dx = element.x + element.width / 2 - center.x;
    const dy = element.y + element.height / 2 - center.y;
    element.x = center.x + dx * Math.cos(angle) - dy * Math.sin(angle) - element.width / 2 + 60;
    element.y = center.y + dx * Math.sin(angle) + dy * Math.cos(angle) - element.height / 2 - 40;
    element.angle = angle;
  }
  assert.deepEqual(inspectSemanticDrift(model, scene), { valid: true, diagnostics: [] });
  assert.equal(inspectSemanticDrift(model, (await loadBundle(await saveBundle({ model, scene }))).scene).valid, true);
  const tier = group.find(element => element.customData?.locusMap.role === 'name');
  tier.x += shape.width;
  assert.ok(inspectSemanticDrift(model, scene).diagnostics.some(item => item.code === 'TEXT_OWNERSHIP_CHANGED'));
  assert.deepEqual(resolveSemanticSelection(model, scene, [tier.id]).nodeIds, []);
  await assert.rejects(saveBundle({ model, scene }), error => error.code === 'SEMANTIC_DRIFT');
});

test('v4 text ownership permits tiny rounding but rejects substantive boundary overflow', async () => {
  const model = fixture(), scene = sceneFor(model), node = model.nodes[0];
  const shape = part(scene, node.id, 'shape');
  const tier = part(scene, node.id, 'name');
  tier.x = shape.x + shape.width - tier.width + 0.25;
  tier.strokeColor = '#112233';
  assert.deepEqual(inspectSemanticDrift(model, scene), { valid: true, diagnostics: [] });
  tier.x += 1;
  assert.ok(inspectSemanticDrift(model, scene).diagnostics.some(item => item.code === 'TEXT_OWNERSHIP_CHANGED'));
  assert.deepEqual(resolveSemanticSelection(model, scene, [tier.id]).nodeIds, []);
  await assert.rejects(saveBundle({ model, scene }), error => error.code === 'SEMANTIC_DRIFT');
});

test('glyph deletion, detachment, substitution, ungrouping, binding and remapping fail closed', async () => {
  const model = fixture('model-to-bundle'), node = model.nodes.find(node => nodeGlyph(node) === 'artifact');
  for (const role of ['icon-body', 'icon-detail']) {
    for (const mutate of [element => { element.isDeleted = true; }, element => { element.groupIds = []; },
      element => { delete element.customData; }, element => { element.customData.locusMap.role = 'shape'; },
      element => { element.x += 6; }, element => { element.type = 'rectangle'; },
      element => { element.points[1][0] += 4; }, element => { element.endArrowhead = 'triangle'; },
      element => { element.boundElements = [{ type: 'arrow', id: 'alien' }]; },
    ]) {
      const scene = sceneFor(model); mutate(part(scene, node.id, role));
      assert.equal(inspectSemanticDrift(model, scene).valid, false, role);
      assert.deepEqual(resolveSemanticSelection(model, scene, [part(scene, node.id, 'shape').id]).nodeIds, []);
      await assert.rejects(saveBundle({ model, scene }), error => error.code === 'SEMANTIC_DRIFT');
    }
  }
  const scene = sceneFor(model); part(scene, node.id, 'icon-body').customData.locusMap.role = 'icon-unknown';
  assert.equal(sanitizeScene(scene).elements.find(element => element.id === part(scene, node.id, 'icon-body').id)
    .customData.locusMap.role, 'icon-unknown');
  assert.ok(inspectSemanticDrift(model, scene).diagnostics.some(item => item.code === 'UNKNOWN_MAPPING'));
  await assert.rejects(saveBundle({ model, scene }), error => error.code === 'SEMANTIC_DRIFT');
});

test('v4 preserves arrow/key symbol meaning and rejects false guide membership', async () => {
  const model = fixture();
  for (const mutate of [
    scene => { scene.elements.find(element => element.id === semanticElementId('edge', 'publish')).endArrowhead = 'triangle'; },
    scene => { scene.elements.find(element => !element.customData && element.type === 'arrow').endArrowhead = 'bar'; },
    scene => { scene.elements.find(element => !element.customData && element.groupIds?.length).groupIds = []; },
    scene => { const guide = scene.elements.find(element => !element.customData && element.groupIds?.length); scene.elements.push({ ...structuredClone(guide), id: 'false-key' }); },
  ]) {
    const scene = sceneFor(model); mutate(scene);
    assert.equal(inspectSemanticDrift(model, scene).valid, false);
    await assert.rejects(saveBundle({ model, scene }), error => error.code === 'SEMANTIC_DRIFT');
  }
});

test('all four v4 families preserve sequence order, containment and grouped tiers', async () => {
  for (const family of ['semantic', 'component', 'sequence', 'decision']) {
    const model = JSON.parse(readFileSync(new URL(`../fixtures/layouts/${family}.json`, import.meta.url)));
    const scene = sceneFor(model);
    assert.deepEqual(inspectSemanticDrift(model, scene), { valid: true, diagnostics: [] }, family);
    assert.equal(inspectSemanticDrift(model, (await loadBundle(await saveBundle({ model, scene }))).scene).valid, true);
    const arrows = scene.elements.filter(element => element.customData?.locusMap.kind === 'edge' && element.type === 'arrow');
    if (family === 'sequence') {
      assert.ok(arrows.every(arrow => scene.elements.find(element => element.containerId === arrow.id).text.match(/^\d+\./)));
      [arrows[0].y, arrows[1].y] = [arrows[1].y, arrows[0].y];
      assert.ok(inspectSemanticDrift(model, scene).diagnostics.some(item => item.code === 'SEQUENCE_ORDER_CHANGED'));
    }
  }
});

test('Person requires actor kind and exact Person type; invalid roles are refused before rendering', () => {
  const model = personFixture(), person = model.nodes[0];
  assert.equal(nativePerson(person), true);
  assert.equal(nativeShape(person), 'rectangle');
  assert.equal(nodeGlyph(person), 'person');
  for (const change of [node => { node.technical.type = 'Automation actor'; }, node => { delete node.technical.type; },
    node => { node.technical.type = 'person'; }, node => { node.kind = 'application'; }]) {
    const negative = structuredClone(person); change(negative);
    assert.equal(nativePerson(negative), false);
    assert.equal(nodeGlyph(negative), null);
    if (negative.kind === 'actor') assert.equal(nativeShape(negative), 'rectangle');
    assert.equal(personPickerLabel(negative), negative.label);
    const role = nativeLegend({ nodes: [negative], edges: [] }).roles[0];
    assert.equal(role.glyph, null);
    assert.equal(role.label, negative.technical.type);
  }
  const missing = personFixture(); delete missing.nodes[0].technical.type;
  assert.throws(() => createSceneSkeleton(missing), error => error.diagnostics.some(item => item.code === 'REQUIRED_FIELD'));
  for (const type of ['Automation actor', 'person']) {
    const negative = personFixture(); negative.nodes[0].technical.type = type;
    assert.throws(() => createSceneSkeleton(negative), error => error.diagnostics.some(item => item.code === 'UNSUPPORTED_C4_TYPE'));
  }
});

test('native external Person uses a grouped grey card, filled avatar and readable non-overlapping text', () => {
  const model = personFixture(), before = structuredClone(model), skeleton = createSceneSkeleton(model), scene = sceneFor(model);
  const parts = skeleton.filter(item => item.customData?.locusMap?.semanticId === 'operator');
  assert.deepEqual(model, before);
  assert.deepEqual(parts.map(item => item.customData.locusMap.role), ['shape', 'icon-badge', 'icon-body', 'icon-detail', 'name', 'type', 'responsibility', 'external']);
  assert.deepEqual(glyphParts('person').map(part => part.type), ['ellipse', 'ellipse', 'line']);
  assert.equal(parts[0].width, PERSON_CARD.width);
  assert.ok(parts[0].height >= PERSON_CARD.minHeight);
  assert.equal(parts[0].backgroundColor, '#E7E7EA');
  assert.equal(parts.find(part => part.customData.locusMap.role === 'icon-body').width, PERSON_CARD.glyphSize * 10 / 28);
  assert.equal(parts.find(part => part.customData.locusMap.role === 'icon-badge').type, 'ellipse');
  for (const part of parts) {
    assert.deepEqual(part.groupIds, ['lm:node-group:operator']);
    assert.deepEqual(resolveSemanticSelection(model, scene, [part.id]).nodeIds, ['operator']);
    assert.equal(part.start, undefined); assert.equal(part.end, undefined);
  }
  const glyphRight = Math.max(...parts.filter(part => part.type !== 'text' && part.id !== parts[0].id).map(part => part.x + part.width));
  assert.ok(parts.filter(part => part.type === 'text').every(part => part.textAlign === 'center'));
  assert.ok(part(scene, 'operator', 'name').y > Math.max(...parts.filter(part => iconRole(part.customData.locusMap.role)).map(part => part.y + part.height)));
  assert.ok(part(scene, 'operator', 'responsibility').x < glyphRight, 'body is below the icon, using the full width');
  assert.deepEqual(nodeTextTiers(model.nodes[0]).tiers.map(tier => tier.fontSize), [28, 20, 24, 20]);
  assert.deepEqual(inspectSemanticDrift(model, scene), { valid: true, diagnostics: [] });
  assert.equal(personPickerLabel(model.nodes[0]), 'Publication operator. Person. Publishes a saved run and starts serving.');
  const guide = nativeLegend(model);
  assert.equal(guide.roles.find(role => role.label === 'Person').glyph, 'person');
  assert.ok(skeleton.filter(item => !item.customData?.locusMap && item.id.includes('key:role')).every(item => !item.start && !item.end));
});

test('Software System containment arrows retain their existing endpoint contract', () => {
  const model = personFixture();
  model.layout.family = 'component'; delete model.layout.positions;
  model.edges.push({ id: 'contains-app', from: 'system', to: 'app', kind: 'contains', label: 'contains', status: 'current', evidence: ['fixture'] });
  const arrow = createSceneSkeleton(model).find(item => item.id === semanticElementId('edge', 'contains-app'));
  assert.equal(arrow.start.id, semanticElementId('node', 'system'));
  assert.equal(arrow.end.id, semanticElementId('node', 'app'));
  assert.equal(inspectSemanticDrift(model, sceneFor(model)).valid, true);
});

test('role text never becomes an unsafe or unbounded scene ID', async () => {
  const model = fixture();
  model.nodes[0].technical.technology = '非常に長い表示技術'.repeat(6);
  const scene = sceneFor(model);
  assert.ok(scene.elements.every(element => element.id.length <= 512));
  assert.equal(inspectSemanticDrift(model, (await loadBundle(await saveBundle({ model, scene }))).scene).valid, true);
});

test('native key glyph topology is protected like its node glyph', async () => {
  const model = fixture('model-to-bundle');
  for (const mutate of [element => { element.x += 5; }, element => { element.points[1][0] += 3; }]) {
    const scene = sceneFor(model);
    const icon = scene.elements.find(element => !element.customData && element.type === 'line' && element.id.endsWith(':icon-body'));
    mutate(icon);
    assert.ok(inspectSemanticDrift(model, scene).diagnostics.some(item => item.code === 'GUIDE_SYMBOL_CHANGED'));
    await assert.rejects(saveBundle({ model, scene }), error => error.code === 'SEMANTIC_DRIFT');
  }
});

test('Person key authors the exact zero-origin encoding captured from official 0.18.1 restore', () => {
  // Exact geometry read back from the real W4 export action, before owner repair.
  const sample = { type: 'rectangle', x: 408, y: 677.5, width: 28, height: 26, angle: 0 };
  const before = { type: 'line', x: 416, y: 691.5, width: 12, height: 6, angle: 0,
    points: [[0, 6], [1, 3], [3, 1], [6, 0], [9, 1], [11, 3], [12, 6], [0, 6]] };
  const restored = { ...before, y: 697.5, points: [[0, 0], [1, -3], [3, -5], [6, -6], [9, -5], [11, -3], [12, 0], [0, 0]] };
  const worldPoints = element => element.points.map(([x, y]) => [element.x + x, element.y + y]);
  assert.deepEqual(worldPoints(before), worldPoints(restored), 'the captured restore changed encoding, not the drawing');

  const skeleton = JSON.parse(readFileSync(new URL('../fixtures/native-v4/e2.json', import.meta.url))).scene.elements;
  const personLabel = skeleton.find(item => !item.customData && item.type === 'text' && item.id.endsWith(':label') && item.text === 'Person');
  const tab = skeleton.find(item => item.id === personLabel.id.replace(/:label$/u, ':icon-tab'));
  const owner = skeleton.find(item => item.id === tab.id.replace(/:icon-tab$/u, ':sample'));
  assert.deepEqual(tab.points.map(point => point.map(value => Math.round(value * 1e6) / 1e6)), restored.points);
  assert.deepEqual([tab.x - owner.x, tab.y - owner.y, tab.width, tab.height]
    .map(value => Math.round(value * 1e6) / 1e6), [8, 20, 12, 6]);
  const expected = { ...tab, x: sample.x + tab.x - owner.x, y: sample.y + tab.y - owner.y };
  assert.equal(sameGlyphPart(restored, expected, sample, sample), true);
  for (const corrupted of [
    { ...restored, x: restored.x + 3 },
    { ...restored, points: restored.points.map((point, i) => i === 2 ? [point[0] + 3, point[1]] : point) },
    { ...restored, points: restored.points.slice(1) },
    { ...restored, startBinding: { elementId: 'wrong-endpoint' } },
  ]) assert.equal(sameGlyphPart(corrupted, expected, sample, sample), false);
});

test('zero-origin Person key survives restore-like normalization and refuses real path edits', async () => {
  const model = personFixture(), scene = sceneFor(model);
  const restored = structuredClone(scene);
  for (const element of restored.elements.filter(item => item.type === 'line')) {
    const [dx, dy] = element.points[0];
    element.x += dx; element.y += dy;
    element.points = element.points.map(([x, y]) => [x - dx, y - dy]);
  }
  assert.deepEqual(restored, scene, 'fresh native lines already use the official zero-origin representation');
  assert.deepEqual(inspectSemanticDrift(model, restored), { valid: true, diagnostics: [] });
  assert.equal(inspectSemanticDrift(model, (await loadBundle(await saveBundle({ model, scene: restored }))).scene).valid, true);
  for (const mutate of [
    item => { item.y += 3; },
    item => { item.points[2][1] += 3; },
    item => { item.points.pop(); },
  ]) {
    const corrupt = structuredClone(restored);
    const personLabel = corrupt.elements.find(item => !item.customData && item.type === 'text' && item.id.endsWith(':label') && item.text === 'Person');
    mutate(corrupt.elements.find(item => item.id === personLabel.id.replace(/:label$/u, ':icon-detail')));
    assert.ok(inspectSemanticDrift(model, corrupt).diagnostics.some(item => item.code === 'GUIDE_SYMBOL_CHANGED'));
    await assert.rejects(saveBundle({ model, scene: corrupt }), failure => failure.code === 'SEMANTIC_DRIFT');
  }
});


test('prototype-named reader categories do not influence the closed C4 palette', async () => {
  for (const category of ['constructor', '__proto__', 'toString']) {
    const model = fixture(), node = model.nodes[1];
    node.category = category;
    const scene = sceneFor(model), shape = part(scene, node.id, 'shape');
    assert.equal(shape.backgroundColor, NATIVE_PALETTE.container.fill);
    assert.equal(shape.strokeColor, NATIVE_PALETTE.container.stroke);
    assert.ok(diagramGuide(model).roles.some(role => role.fill === NATIVE_PALETTE.container.fill && role.stroke === NATIVE_PALETTE.container.stroke));
    const loaded = await loadBundle(await saveBundle({ model, scene }));
    assert.equal(inspectSemanticDrift(model, loaded.scene).valid, true, category);
  }
});

test('swapping or detaching native key samples/labels fails closed', async () => {
  const model = fixture();
  for (const mutate of [
    scene => {
      const flow = scene.elements.find(element => element.id.endsWith(':key:relation:flow:sample'));
      const data = scene.elements.find(element => element.id.endsWith(':key:relation:data:sample'));
      [flow.x, data.x] = [data.x, flow.x]; [flow.y, data.y] = [data.y, flow.y];
    },
    scene => { scene.elements.find(element => element.id.endsWith(':key:relation:data:label')).x += 20; },
    scene => { scene.elements.find(element => element.id.endsWith(':key:role:role-0:sample')).y += 40; },
  ]) {
    const scene = sceneFor(model); mutate(scene);
    assert.ok(inspectSemanticDrift(model, scene).diagnostics.some(item => item.code === 'GUIDE_ASSOCIATION_CHANGED'));
    await assert.rejects(saveBundle({ model, scene }), error => error.code === 'SEMANTIC_DRIFT');
    assert.deepEqual(resolveSemanticSelection(model, scene, [semanticElementId('node', model.nodes[0].id)]).nodeIds, []);
  }
});

test('whole native key-item movement, proportional resize and rotation preserve association', async () => {
  const model = fixture(), scene = sceneFor(model);
  const samples = scene.elements.filter(element => !element.customData && element.id.endsWith(':sample'));
  for (const sample of samples) {
    const group = scene.elements.filter(element => element.groupIds.includes(sample.groupIds[0]));
    const cx = sample.x + sample.width / 2, cy = sample.y + sample.height / 2;
    const angle = Math.PI / 3, scale = 1.4;
    for (const element of group) {
      const dx = (element.x + element.width / 2 - cx) * scale, dy = (element.y + element.height / 2 - cy) * scale;
      element.width *= scale; element.height *= scale;
      element.x = cx + dx * Math.cos(angle) - dy * Math.sin(angle) + 90 - element.width / 2;
      element.y = cy + dx * Math.sin(angle) + dy * Math.cos(angle) - 70 - element.height / 2;
      element.angle = angle;
      if (element.points) element.points = element.points.map(point => point.map(value => value * scale));
      if (element.fontSize) element.fontSize *= scale;
    }
  }
  assert.deepEqual(inspectSemanticDrift(model, scene), { valid: true, diagnostics: [] });
  assert.equal(inspectSemanticDrift(model, (await loadBundle(await saveBundle({ model, scene }))).scene).valid, true);
});


test('captured official arrow normalization preserves key association without widening tolerance', () => {
  const capture = JSON.parse(readFileSync(new URL('./fixtures/official-key-restore.json', import.meta.url)));
  for (const stage of ['before', 'restored']) {
    for (const kind of ['flow', 'data']) {
      const label = capture[stage].find(element => element.id.endsWith(`:${kind}:label`));
      const sample = capture[stage].find(element => element.id.endsWith(`:${kind}:sample`));
      const wanted = capture.skeleton.find(element => element.id === label.id);
      const expectedSample = capture.skeleton.find(element => element.id === sample.id);
      assert.equal(sameKeyLabelAnchor(label, wanted, sample, expectedSample), true, `${stage}/${kind}`);
      const shifted = { ...sample, x: sample.x + 2 };
      assert.equal(sameKeyLabelAnchor(label, wanted, shifted, expectedSample), false);
      const swapped = capture[stage].find(element => element.id.endsWith(`:${kind === 'flow' ? 'data' : 'flow'}:sample`));
      assert.equal(sameKeyLabelAnchor(label, wanted, swapped, expectedSample), false);
      const scale = 1.4, angle = Math.PI / 3;
      const center = [sample.x + sample.width / 2, sample.y + sample.height / 2];
      const transformed = [sample, label].map(element => {
        const dx = (element.x + element.width / 2 - center[0]) * scale;
        const dy = (element.y + element.height / 2 - center[1]) * scale;
        return { ...element, width: element.width * scale, height: element.height * scale, angle,
          x: center[0] + dx * Math.cos(angle) - dy * Math.sin(angle) + 80 - element.width * scale / 2,
          y: center[1] + dx * Math.sin(angle) + dy * Math.cos(angle) + 40 - element.height * scale / 2,
          ...(element.fontSize ? { fontSize: element.fontSize * scale } : {}),
          ...(element.points ? { points: element.points.map(point => point.map(value => value * scale)) } : {}) };
      });
      assert.equal(sameKeyLabelAnchor(transformed[1], wanted, transformed[0], expectedSample), true, `transformed ${stage}/${kind}`);
    }
  }
});
