import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createScene, createSceneSkeleton as createSceneSkeletonRaw, inspectSemanticDrift as inspectSemanticDriftRaw, semanticElementId, resolveSemanticSelection as resolveSemanticSelectionRaw } from '../../src/adapter/index.js';
import { parseAndValidate } from '../../src/contract/index.js';
import { sceneFor } from './helpers.js';
import { admitCueModel, inspectCueLayout, inspectC4Layout, boundTextBox, resolveEdgeDisplay, inspectLayout } from '../../src/adapter/index.js';
import { renewedModel, cueSceneFor } from './fixtures/edge-cues/helpers.js';
import { activationRole, middlePoint, nativePointState, hasNativePointEditors, onlyMiddleDragging, causalActivation, middleOnlyChange } from './fixtures/edge-cues/proofPolicy.js';
import { personFixture } from './person-fixture.js';
import { layoutEngines } from '../setup.mjs';

const createSceneSkeleton = input => createSceneSkeletonRaw(input, layoutEngines);
const inspectSemanticDrift = (model, scene) => inspectSemanticDriftRaw(model, scene, layoutEngines);
const resolveSemanticSelection = (model, scene, ids) => resolveSemanticSelectionRaw(model, scene, ids, layoutEngines);
const families = ['semantic', 'component', 'sequence', 'decision'];
const fixture = family => parseAndValidate(JSON.parse(readFileSync(new URL(`../fixtures/layouts/${family}.json`, import.meta.url))));
const get = (scene, kind, id, role) => scene.elements.find(element => element.id === semanticElementId(kind, id, role));
const codes = (model, scene) => inspectSemanticDrift(model, scene).diagnostics.map(diagnostic => diagnostic.code);

async function v4FixtureModels() {
  const root = new URL('../fixtures/', import.meta.url);
  const fixtures = readdirSync(root, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile() && entry.name.endsWith('.json'))
    .map(entry => pathToFileURL(join(entry.parentPath, entry.name)))
    .map(url => ({ url, candidate: JSON.parse(readFileSync(url)) }))
    .filter(({ candidate }) => candidate.nodes?.length && candidate.nodes.every(node => node.technical?.presentation === 'explained-v4'))
    .map(({ url, candidate }) => ({ name: url.pathname.slice(root.pathname.length), model: parseAndValidate(candidate) }));
  fixtures.push({ name: 'adapter/person-fixture.js', model: parseAndValidate(personFixture()) });
  fixtures.push({ name: 'adapter/edge-cues/synthetic', model: await admitCueModel(await renewedModel()) });
  return fixtures.sort((left, right) => left.name.localeCompare(right.name));
}

test('cue scene double preserves canonical full guards and resolves arrow/label to the same edge', async () => {
  const model = await admitCueModel(await renewedModel()), scene = cueSceneFor(model);
  assert.equal(inspectCueLayout(model, scene).valid, true, JSON.stringify(inspectCueLayout(model, scene)));
  assert.equal(inspectSemanticDrift(model, scene).valid, true);
  for (const role of ['arrow', 'label']) assert.deepEqual(resolveSemanticSelection(model, scene, [semanticElementId('edge', 'call', role)]).edgeIds, ['call']);
  assert.equal(get(scene, 'edge', 'call', 'label').originalText, resolveEdgeDisplay(model, model.edges[0]));
  assert(model.edges[0].condition.includes('must be valid'));
  const generic = inspectLayout(scene);
  assert(!Object.hasOwn(generic, 'valid') && !Object.hasOwn(generic, 'associations'), 'Generic clearance cannot certify cue coherence.');
});

test('cue visibility, binding, text and unsupported/foreign geometry fail closed', async () => {
  const model = await admitCueModel(await renewedModel());
  const mutations = [
    scene => get(scene, 'edge', 'call', 'label').isDeleted = true,
    scene => get(scene, 'edge', 'call', 'label').opacity = 0,
    scene => get(scene, 'edge', 'call', 'label').opacity = 99,
    scene => get(scene, 'edge', 'call', 'label').strokeColor = 'transparent',
    scene => get(scene, 'edge', 'call', 'label').strokeColor = '#0000',
    scene => get(scene, 'edge', 'call', 'label').strokeColor = '#00000000',
    scene => get(scene, 'edge', 'call', 'label').containerId = null,
    scene => get(scene, 'edge', 'call').boundElements = [],
    scene => get(scene, 'edge', 'call', 'label').text = 'invented cue',
    scene => get(scene, 'edge', 'call').roundness = { type: 2 },
    scene => get(scene, 'edge', 'call').elbowed = true,
    scene => get(scene, 'edge', 'call').angle = 0.1,
    scene => get(scene, 'edge', 'call', 'label').angle = 0.1,
    scene => get(scene, 'edge', 'call').points = Array(19).fill([0, 0]),
    scene => get(scene, 'edge', 'call').points[0] = [NaN, 0],
    scene => get(scene, 'edge', 'call', 'label').customData.locusMap.semanticId = 'other',
    scene => { const arrow = get(scene, 'edge', 'call'); scene.elements.push({ ...structuredClone(arrow), id: 'foreign-arrow' }); },
  ];
  for (const mutate of mutations) { const scene = cueSceneFor(model); mutate(scene); assert.equal(inspectCueLayout(model, scene).valid, false); assert.equal(inspectSemanticDrift(model, scene).valid, false); }
});

test('old full-label scenes and stale cue opt-in cannot pass cue coherence', async () => {
  const raw = await renewedModel(), model = await admitCueModel(raw), old = structuredClone(raw); delete old.layout.edgeCues;
  assert.equal(inspectSemanticDrift(model, sceneFor(old)).valid, false);
  const cue = cueSceneFor(model);
  assert.equal(inspectSemanticDrift(old, cue).valid, false);
  assert.equal(inspectCueLayout(model, [null]).complete, false);
});

test('cue reflow preserves word boundaries and rejects visible spacing corruption', async () => {
  const model = await admitCueModel(await renewedModel());
  for (const text of ['calls\n[valid input + reviewed\nsource]', 'cal\nls [valid\ninput + reviewed source]', 'calls\r\n[valid input + reviewed source]']) {
    const scene = cueSceneFor(model); get(scene, 'edge', 'call', 'label').text = text;
    assert.equal(inspectCueLayout(model, scene).valid, true, text);
    assert.equal(inspectSemanticDrift(model, scene).valid, true, text);
  }
  for (const mutate of [text => [...text].join(' '), text => text.replace('valid', 'va lid'), text => text.replace('valid input', 'validinput'), text => text.replace('valid input', 'valid  input')]) {
    const scene = cueSceneFor(model); const label = get(scene, 'edge', 'call', 'label'); label.text = mutate(label.text);
    assert.equal(inspectCueLayout(model, scene).valid, false, label.text);
    assert.equal(inspectSemanticDrift(model, scene).valid, false, label.text);
  }
});

test('derived cue box follows the owning arrow middle point, ignoring stale text coordinates', async () => {
  const model = await admitCueModel(await renewedModel()), scene = cueSceneFor(model);
  const arrow = get(scene, 'edge', 'call'), text = get(scene, 'edge', 'call', 'label');
  const old = boundTextBox(text, arrow);
  text.x = -8000; text.y = 9000;
  assert.deepEqual(boundTextBox(text, arrow), old);
  assert.equal(inspectCueLayout(model, scene).valid, true);
  const endpoint = arrow.points.at(-1);
  arrow.points = [[0, 0], [endpoint[0] / 2, 30], endpoint];
  assert.equal(boundTextBox(text, arrow).y, old.y + 30);
  assert.equal(inspectCueLayout(model, scene).valid, true);
});

test('browser proof policy refuses blank/wrong-role intervals, absent native editors and endpoint drags', () => {
  const before = { arrow: { id: 'expected', x: 10, y: 20, points: [[0, 0], [0, 100], [0, 200]], startBinding: { elementId: 'a' }, endBinding: { elementId: 'b' }, boundElements: [{ id: 'cue', type: 'text' }] },
    label: { id: 'cue', originalText: 'reviewed cue', containerId: 'expected' }, box: { x: -10, y: 100, width: 40, height: 40 } };
  assert.equal(activationRole(before, [10, 60], 1), 'arrow');
  assert.equal(activationRole(before, [10, 120], 1), 'cue');
  assert.equal(activationRole(before, [100, 60], 1), null);
  assert.deepEqual(middlePoint(before), [10, 120]);
  for (const count of [2, 4]) assert.throws(() => middlePoint({ ...before, arrow: { ...before.arrow, points: Array(count).fill([0, 0]) } }), /exactly three/);
  const editor = { elementId: 'expected', selectedPointsIndices: [1], isDragging: true, pointerDownState: { lastClickedPoint: 1 } };
  const native = nativePointState({ selectedElementIds: { expected: true }, selectedLinearElement: editor, editingLinearElement: editor });
  assert.equal(onlyMiddleDragging(native, 'expected'), true);
  for (const mutate of [value => value.selectedLinearElement = null, value => value.editingLinearElement.selectedPointsIndices = [0, 1, 2], value => value.editingLinearElement.lastClickedPoint = 0, value => value.editingLinearElement.elementId = 'other']) {
    const changed = structuredClone(native); mutate(changed); assert.equal(onlyMiddleDragging(changed, 'expected'), false);
  }
  assert.equal(hasNativePointEditors({ ...native, selectedLinearElement: null }, 'expected'), false, 'Cmd+Enter plus programmatic selection alone cannot prove point editing.');
  const gesture = { kind: 'activation', trusted: true, pointerId: 1, generation: 2, edgeId: 'expected', role: 'arrow', maxMovement: 0, client: [10, 60] };
  const release = { trusted: true, canvas: true, pointerId: 1, generation: 2, edgeId: 'expected', role: 'arrow', client: [10, 60] };
  assert.equal(causalActivation(gesture, release), true);
  for (const change of [{ role: null }, { role: 'cue' }, { edgeId: 'other' }, { generation: 3 }, { trusted: false }, { canvas: false }, { client: [50, 60] }]) assert.equal(causalActivation(gesture, { ...release, ...change }), false);
  assert.equal(causalActivation({ ...gesture, maxMovement: 6 }, release), false);
  const after = structuredClone(before); after.arrow.points[1] = [300, 100]; assert.equal(middleOnlyChange(before, after), true);
  for (const mutate of [value => value.arrow.points[0] = [5, 0], value => value.arrow.points[2] = [0, 205], value => value.arrow.startBinding = null, value => value.label.originalText = 'edited']) {
    const changed = structuredClone(after); mutate(changed); assert.equal(middleOnlyChange(before, changed), false);
  }
});

for (const family of families) {
  test(`${family}: stable deterministic IDs, labels, bounds, and relation skeletons`, () => {
    const model = fixture(family);
    const first = createSceneSkeleton(model);
    assert.deepEqual(first, createSceneSkeleton(model));
    const shuffled = structuredClone(model);
    shuffled.nodes.reverse(); shuffled.edges.reverse();
    assert.deepEqual(first, createSceneSkeleton(shuffled));
    const ids = first.flatMap(element => [element.id, ...(element.label ? [element.label.id] : [])]);
    assert.equal(new Set(ids).size, ids.length);
    for (const node of model.nodes) {
      const shape = first.find(element => element.id === semanticElementId('node', node.id));
      const name = first.find(element => element.id === semanticElementId('node', node.id, 'name'));
      assert.equal(name.originalText, node.label);
      assert.ok(shape.width > 0 && shape.height > 0);
    }
    for (const arrow of first.filter(element => element.type === 'arrow' && element.customData?.locusMap?.kind === 'edge')) {
      assert.ok(ids.includes(arrow.start.id)); assert.ok(ids.includes(arrow.end.id));
      assert.ok(arrow.points.length >= 2);
    }
    assert.deepEqual(inspectSemanticDrift(model, sceneFor(model)), { valid: true, diagnostics: [] });
  });
}

test('every labelled semantic edge in every v4 fixture has a resolvable skeleton label binding', async () => {
  const fixtures = await v4FixtureModels();
  for(const required of [...families.flatMap(family=>[`contract/${family}.json`,`layouts/${family}.json`]),'chain/model.json','explicit-layout/minimal.json']) assert(fixtures.some(item=>item.name===required), required);
  for (const { name, model } of fixtures) {
    const skeleton = createSceneSkeleton(model);
    for (const edge of model.edges) {
      const arrow = skeleton.find(element => element.id === semanticElementId('edge', edge.id, 'arrow'));
      assert.equal(arrow?.customData?.locusMap?.semanticId, edge.id, `${name}: missing semantic arrow ${edge.id}`);
      assert.equal(arrow?.label?.id, semanticElementId('edge', edge.id, 'label'), `${name}: missing label binding ${edge.id}`);
      assert.equal(arrow.label.text, resolveEdgeDisplay(model, edge), `${name}: wrong label text ${edge.id}`);
    }
  }
});

test('semantic IDs do not depend on labels and punctuation cannot collide', () => {
  assert.notEqual(semanticElementId('node', 'a:b'), semanticElementId('node', 'a%3Ab'));
  const model = structuredClone(fixture('semantic'));
  const before = createSceneSkeleton(model).map(element => element.id);
  model.nodes[0].label = 'Renamed through the model';
  assert.deepEqual(new Set(createSceneSkeleton(model).map(element => element.id)), new Set(before));
});

test('component owner encloses children; moving child outside reports semantic containment drift', () => {
  const model = fixture('component'), scene = sceneFor(model);
  const parent = get(scene, 'node', 'system'), child = get(scene, 'node', 'api');
  assert.ok(parent.x < child.x && parent.y < child.y);
  assert.ok(parent.x + parent.width > child.x + child.width);
  child.x = parent.x + parent.width + 100;
  assert.ok(codes(model, scene).includes('CONTAINMENT_CHANGED'));
});

test('sequence uses explicit execution order and lane hints, and detects reordered messages', () => {
  const model = fixture('sequence'), scene = sceneFor(model);
  const arrows = scene.elements.filter(element => element.type === 'arrow' && element.customData?.locusMap?.kind === 'edge');
  assert.deepEqual(arrows.map(element => element.customData.locusMap.semanticId), ['request', 'persist', 'ack', 'response']);
  assert.ok(get(scene, 'node', 'client').x < get(scene, 'node', 'api').x);
  assert.ok(get(scene, 'node', 'api').x < get(scene, 'node', 'store').x);
  assert.equal(arrows[0].startBinding.elementId, semanticElementId('node', 'client', 'lifeline'));
  arrows[1].y = arrows[0].y - 10;
  assert.ok(codes(model, scene).includes('SEQUENCE_ORDER_CHANGED'));
});

test('rotated sequence messages fail closed, including negative-point rotation-center reproduction', () => {
  const model = fixture('sequence'), scene = sceneFor(model);
  const arrows = scene.elements.filter(element => element.type === 'arrow' && element.customData?.locusMap?.kind === 'edge');
  arrows.forEach((arrow, index) => { arrow.y = (index + 1) * 100; });
  assert.equal(inspectSemanticDrift(model, scene).valid, true);
  // The official negative-X center puts this source at y=700, after message 4.
  // The old width/2 center incorrectly calculated y=300 and accepted the order.
  Object.assign(get(scene, 'edge', 'ack'), { y: 500, width: 400, height: 0, points: [[0, 0], [-400, 0]], angle: Math.PI / 2 });
  assert.ok(codes(model, scene).includes('SEQUENCE_ROTATION_UNSUPPORTED'));
  assert.deepEqual(resolveSemanticSelection(model, scene, [semanticElementId('edge', 'ack')]).edgeIds, []);
  get(scene, 'edge', 'ack').angle = 0;
  assert.ok(codes(model, scene).includes('SEQUENCE_ORDER_CHANGED'));
  get(scene, 'edge', 'ack').y = 300;
  assert.equal(inspectSemanticDrift(model, scene).valid, true, 'Unrotated negative-point messages stay supported.');
});

test('decisions use guarded relation labels and a 2B hexagonal decision body', () => {
  const model = fixture('decision'), scene = sceneFor(model);
  assert.equal(get(scene, 'node', 'valid').type, 'rectangle');
  assert.equal(get(scene, 'node', 'valid', 'card-outline').points.length, 7);
  assert.equal(get(scene, 'edge', 'yes', 'label').text, 'accept [valid payload]');
});

test('automatic relation routes retain readable label corridors and ownership routing', () => {
  const semantic = createSceneSkeleton(fixture('semantic'));
  for (const arrow of semantic.filter(element => element.type === 'arrow' && element.customData?.locusMap?.kind === 'edge')) {
    const length = arrow.points.slice(1).reduce((sum, point, index) => sum
      + Math.hypot(point[0] - arrow.points[index][0], point[1] - arrow.points[index][1]), 0);
    assert.ok(length >= 120, 'explained-v4 retains a readable routed relation corridor');
    assert.ok(arrow.points.length <= 17);
    assert.equal(arrow.label.fontSize, 19);
  }
  const model = parseAndValidate(JSON.parse(readFileSync(new URL('../fixtures/contract/component.json', import.meta.url))));
  const component = createSceneSkeleton(model);
  const queue = component.find(element => element.customData?.locusMap.semanticId === 'queues-work');
  assert.ok(queue.points.at(-1)[0] >= 220, 'The v4 guarded example must retain a readable connector corridor.');
  for (const edge of model.edges.filter(edge => edge.kind === 'contains')) {
    const arrow = component.find(element => element.id === semanticElementId('edge', edge.id));
    const child = component.find(element => element.id === semanticElementId('node', edge.to));
    assert.equal(arrow.points.at(-1)[0], 0, 'Ownership arrows stay vertical above their own child.');
    assert.equal(arrow.x, child.x + child.width, 'V3 ownership labels use the child right port outside container header text.');
    assert.equal(arrow.y + arrow.points.at(-1)[1], child.y);
    assert.ok(arrow.points.at(-1)[1] >= 130);
  }
  const decision = createSceneSkeleton(fixture('decision'));
  const decisionReport = inspectC4Layout(fixture('decision'), decision, { viewport: { width: 1898, height: 909 } });
  assert.equal(decisionReport.metrics.labelLabelOverlaps, 0);
  assert.equal(decisionReport.metrics.labelForeignEdgeOverlaps, 0);
});

test('v4 component ownership label envelopes clear container text tiers', () => {
  const model = parseAndValidate(JSON.parse(readFileSync(new URL('../fixtures/contract/component.json', import.meta.url))));
  const skeleton = createSceneSkeleton(model);
  const overlaps = (left, right) => left.x < right.x + right.width + 6 && left.x + left.width + 6 > right.x
    && left.y < right.y + right.height + 6 && left.y + left.height + 6 > right.y;
  for (const edge of model.edges.filter(item => item.kind === 'contains')) {
    const arrow = skeleton.find(element => element.id === semanticElementId('edge', edge.id));
    const endpoint = arrow.points.at(-1), lines = arrow.label.text.split('\n');
    const center = { x: arrow.x + endpoint[0] / 2, y: arrow.y + endpoint[1] / 2 };
    // The v4 label text is ASCII in this fixture. Eight units per 16-unit glyph
    // is the same conservative width estimate used by relationCorridor().
    const width = Math.max(...lines.map(line => [...line].length)) * arrow.label.fontSize / 2;
    const height = lines.length * arrow.label.fontSize * 1.25;
    const envelope = { x: center.x - width / 2, y: center.y - height / 2, width, height };
    const sourceTiers = skeleton.filter(element => element.type === 'text'
      && element.customData?.locusMap.kind === 'node' && element.customData.locusMap.semanticId === edge.from);
    for (const tier of sourceTiers) assert.equal(overlaps(envelope, tier), false, `${edge.id} overlaps ${tier.id}`);
  }
});

test('cosmetic movement, style, free annotations, and name reflow remain allowed', () => {
  const model = fixture('semantic'), scene = sceneFor(model);
  const shape = get(scene, 'node', 'api');
  for (const element of scene.elements.filter(item => item.groupIds?.includes('lm:node-group:api'))) element.x += 100;
  Object.assign(shape, { strokeColor: '#ff0000', roughness: 2, opacity: 60 });
  const name = get(scene, 'node', 'api', 'name');
  name.text = 'Intake\nAPI';
  scene.elements.push({ id: 'annotation', type: 'text', text: 'My note', x: 20, y: 20 });
  assert.equal(inspectSemanticDrift(model, scene).valid, true);
});

test('names are checked from visible text and originalText rather than copied metadata', () => {
  for (const field of ['text', 'originalText']) {
    const model = fixture('semantic'), scene = sceneFor(model);
    get(scene, 'node', 'api', 'name')[field] = 'Invented component';
    assert.ok(codes(model, scene).includes('NODE_LABEL_CHANGED'));
  }
});

test('deleted names, changed identity, copied nodes, missing binding, endpoint reversal and arrowheads reject', () => {
  const model = fixture('semantic');
  const mutations = [
    [scene => { get(scene, 'node', 'api', 'name').isDeleted = true; }, 'MISSING_NODE_PART'],
    [scene => { get(scene, 'node', 'api').customData.locusMap.semanticId = 'worker'; }, 'IDENTITY_CHANGED'],
    [scene => { const clone = structuredClone(get(scene, 'node', 'api')); clone.id = 'duplicate'; scene.elements.push(clone); }, 'IDENTITY_CHANGED'],
    [scene => { get(scene, 'node', 'api').boundElements = []; }, 'NODE_BINDING_CHANGED'],
    [scene => { get(scene, 'node', 'api', 'name').containerId = 'wrong'; }, 'NODE_TEXT_BINDING_CHANGED'],
    [scene => { get(scene, 'edge', 'request').endBinding = null; }, 'EDGE_BINDING_CHANGED'],
    [scene => { const arrow = get(scene, 'edge', 'request'); [arrow.startBinding, arrow.endBinding] = [arrow.endBinding, arrow.startBinding]; }, 'EDGE_BINDING_CHANGED'],
    [scene => { get(scene, 'edge', 'request').startArrowhead = 'arrow'; }, 'EDGE_DIRECTION_CHANGED'],
    [scene => { scene.elements.push({ id: 'unmodelled', type: 'rectangle' }); }, 'UNSUPPORTED_SEMANTIC_ELEMENT'],
    [scene => { scene.elements.push(structuredClone(scene.elements[0])); }, 'DUPLICATE_ELEMENT_ID'],
  ];
  for (const [mutate, expected] of mutations) {
    const scene = sceneFor(model); mutate(scene);
    assert.ok(codes(model, scene).includes(expected), expected);
  }
});

test('selection resolves only verified shapes and actual name tiers; drift yields no stale cards', () => {
  const model = fixture('semantic'), scene = sceneFor(model);
  assert.deepEqual(resolveSemanticSelection(model, scene, { [semanticElementId('node', 'api', 'name')]: true }).nodeIds, ['api']);
  assert.deepEqual(resolveSemanticSelection(model, scene, [semanticElementId('edge', 'request')]).edgeIds, ['request']);
  get(scene, 'edge', 'request').endBinding = null;
  const result = resolveSemanticSelection(model, scene, [semanticElementId('node', 'api')]);
  assert.equal(result.valid, false); assert.deepEqual(result.nodeIds, []);
});

test('malformed bound-element containers and reciprocal entries report diagnostics without throwing', () => {
  const model = fixture('semantic');
  const malformed = [[null], [false], [42], ['invalid'], [{}], [[]], [{ type: 'text', id: null }], [{ type: 'shape', id: 'unexpected' }], 'invalid', {}];
  for (const type of ['rectangle', 'arrow']) {
    for (const value of malformed) {
      const scene = sceneFor(model);
      scene.elements.find(element => element.type === type).boundElements = value;
      const result = inspectSemanticDrift(model, scene);
      assert.equal(result.valid, false, `${type}: ${JSON.stringify(value)}`);
      assert.ok(result.diagnostics.some(diagnostic => diagnostic.code === 'MALFORMED_BINDING'));
      assert.deepEqual(resolveSemanticSelection(model, scene, [semanticElementId('node', 'api')]).nodeIds, []);
    }
  }
  const mixed = sceneFor(model);
  get(mixed, 'node', 'client').boundElements.push(null);
  assert.ok(codes(model, mixed).includes('MALFORMED_BINDING'), 'Malformed entries cannot hide behind a valid reciprocal arrow reference.');
});

test('invalid scene/model fail closed with diagnostics and browser-only API fails clearly in Node', async () => {
  const model = fixture('semantic');
  assert.equal(inspectSemanticDrift(model, null).valid, false);
  assert.equal(inspectSemanticDrift({}, []).valid, false);
  await assert.rejects(createScene(model), error => error.diagnostics[0].code === 'BROWSER_REQUIRED');
});
