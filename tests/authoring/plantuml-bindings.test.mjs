import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { discoverLibrary, openProjectLibrary, projectDiagnostic } from '../../scripts/lib/project-catalog.mjs';
import { captureDirectory } from '../../scripts/lib/library-directory.mjs';
import { originalMaterials } from '../../scripts/lib/original-materials.mjs';
import { bindMapInputs } from '../../scripts/lib/project-map-inputs.mjs';
import { isolateStateDir } from '../helpers/local-state.mjs';
import { projectView, resolveSavedSemanticSelection } from '../../src/adapter/index.js';
import { buildDiagram } from '../../src/authoring/buildDiagram.mjs';
import { compileCanvasSourceFile, runMjsDiagramSource } from '../../src/authoring/canvasSource.mjs';
import { compileDrawSceneSource, validateDrawSceneSource } from '../../src/authoring/drawSceneSource.js';
import { bindPlantumlScene } from '../../src/authoring/plantumlBindings.js';
import { transferPlantuml } from '../../src/authoring/plantumlTransfer.mjs';
import { extractInlineMaterials, readInlineMaterials } from '../../src/authoring/readDetailsFiles.mjs';
import { loadChainBundle, saveChainBundle } from '../../src/bundle/chain.js';
import { validateModel } from '../../src/contract/index.js';
import { createClickableHitCache, resolveHit } from '../../src/viewer/interaction.js';

const diagnostic = code => error => error.diagnostics?.some(row => row.code === code);
const spec = {
  id: 'orders', title: 'Submit an order', plantuml: 'source/orders.puml',
  objects: { api: { details: 'Receives the request.', sources: ['src/orders.js:4'] } },
  messages: [{ id: 'send', from: 'web', to: 'api', label: 'Submit', details: 'Send the validated order.' }],
};
const lines = [
  'autonumber', 'participant "Web" as web', 'participant "Orders" as api',
  'alt allowed', 'web -> api : Submit', 'api --> web : Receipt', 'else denied', 'api --> web : Rejected', 'end',
];

// Minimal transfer primitives. The optional browser test runs the real converter.
function element(type, id, x, y, width, height, address, group, text) {
  return {
    id, type, x, y, width, height, angle: 0, groupIds: group ? [group] : [], strokeColor: '#333333', opacity: 100,
    customData: { plantuml: address }, boundElements: [],
    ...(text && { text, originalText: text, fontSize: 12, fontFamily: 2 }),
    ...(type === 'line' && { points: [[0, 0], [width, height]] }),
  };
}

function sequence() {
  const elements = [];
  const stems = {};
  for (const [name, label, x] of [['web', 'Web', 60], ['api', 'Orders', 235]]) {
    const add = (type, role, left, y, w, h, text) => {
      const item = element(type, name + '/' + role + '/' + type, left, y, w, h, { kind: 'participant', name, part: role }, name, text);
      elements.push(item);
      return item;
    };
    stems[name] = add('rectangle', 'lifeline', x - 4, 30, 8, 195);
    add('line', 'lifeline', x, 30, 0, 195);
    for (const [role, y] of [['head', 0], ['tail', 225]]) {
      add('rectangle', role, x - 45, y, 90, 30);
      add('text', role, x - 26, y + 6, 52, 16, label);
    }
  }
  const shape = { kind: 'shape', part: 'shape' };
  elements.push(element('rectangle', 'frame1', 15, 40, 270, 170, shape),
    element('rectangle', 'frame2', 15, 40, 270, 170, shape),
    element('rectangle', 'tab', 15, 40, 40, 20, shape, 'title'),
    element('text', 'type', 23, 42, 24, 14, shape, 'title', 'alt'),
    element('text', 'guard', 65, 42, 54, 14, shape, 'condition', '[allowed]'),
    element('line', 'separator', 15, 135, 270, 0, { kind: 'line' }),
    element('text', 'fallback', 25, 137, 52, 14, shape, 'condition', '[denied]'));
  for (const [number, from, to, label, y] of [[1, 'web', 'api', 'Submit', 87], [2, 'api', 'web', 'Receipt', 119], [3, 'api', 'web', 'Rejected', 185]]) {
    const key = from + '->' + to + '#' + number;
    const x = stems[from].x + 4, dx = stems[to].x + 4 - x;
    const message = { kind: 'message', from, to };
    const arrow = element('arrow', key, x, y, Math.abs(dx), 0, { ...message, part: 'arrow' }, key);
    const bind = name => {
      stems[name].boundElements.push({ type: 'arrow', id: key });
      return { elementId: stems[name].id, focus: 0, gap: 1 };
    };
    Object.assign(arrow, { startBinding: bind(from), endBinding: bind(to), endArrowhead: 'triangle',
      strokeStyle: number === 1 ? 'solid' : 'dotted', points: [[0, 0], [dx, 0]] });
    const caption = { ...message, part: 'label' };
    elements.push(arrow, element('text', key + '/number', 75, y - 16, 9, 14, caption, key, String(number)),
      element('text', key + '/label', 100, y - 16, 65, 14, caption, key, label));
  }
  return { type: 'excalidraw', version: 2, elements };
}

function compile(declaration = spec, scene = sequence(), source = lines) {
  const binding = bindPlantumlScene(declaration, scene, source);
  const { model, chain, scene: compiled } = compileDrawSceneSource(binding.source, binding.drawBindings);
  return { model, chain, scenes: { [model.id]: compiled } };
}

function checkSelections({ model, chain, scenes }) {
  const projected = projectView(model, chain, model.id);
  const elements = scenes[model.id].elements;
  const targets = [];
  for (const e of elements) {
    const mapping = e.customData?.locusMap;
    if (!mapping || !['text', 'arrow'].includes(e.type)) continue;
    const point = e.type === 'arrow'
      ? { x: e.x + e.points.at(-1)[0] / 2, y: e.y + e.points.at(-1)[1] / 2 }
      : { x: e.x + e.width / 2, y: e.y + e.height / 2 };
    assert.deepEqual(resolveHit(projected, elements, point, 1, resolveSavedSemanticSelection).focus,
      { kind: mapping.kind, id: mapping.semanticId });
    targets.push([e.text ?? 'arrow', mapping.semanticId]);
  }
  return targets;
}

test('both participant headers and the message arrow, number and caption survive a restyle, save and cold reopen', async () => {
  const input = compile();
  const original = await loadChainBundle(await saveChainBundle(input));
  const scenes = structuredClone(original.scenes);
  for (const item of scenes.orders.elements) { item.x += 35; item.y += 80; item.strokeColor = '#404060'; }
  const loaded = await loadChainBundle(await saveChainBundle({ ...input, scenes, baselineScenes: original.scenes }));
  assert.equal(loaded.scenes.orders.elements[0].strokeColor, '#404060');
  assert.deepEqual(checkSelections(loaded), [
    ['Web', 'web'], ['Web', 'web'], ['Orders', 'api'], ['Orders', 'api'],
    ['arrow', 'send'], ['1', 'send'], ['Submit', 'send'],
  ]);
  assert.deepEqual(loaded.model.nodes.find(n => n.id === 'api').sources, ['src/orders.js:4']);
  assert.equal(loaded.model.edges[0].body, spec.messages[0].details);
  assert.deepEqual(loaded.model.plantuml.events.map(e => e.type), ['alt', 'message', 'message', 'else', 'message', 'end']);
  assert.equal(loaded.model.edges[0].order, undefined);
});

test('a message wins at lifeline crossings and never opens a neighboring note at low zoom', async () => {
  const reply = { id: 'receipt', from: 'api', to: 'web', label: 'Receipt' };
  for (const named of [true, false]) {
    const input = compile({ ...spec, messages: named ? [spec.messages[0], reply] : [reply] });
    const moved = structuredClone(input.scenes);
    for (const e of moved.orders.elements) { e.x += 10.1; e.y += 15.1; }
    const { model, chain, scenes } = await loadChainBundle(await saveChainBundle({
      ...input, scenes: moved, baselineScenes: input.scenes,
    }));
    const view = projectView(model, chain, model.id);
    const elements = scenes.orders.elements;
    const hover = createClickableHitCache(view, elements, resolveSavedSemanticSelection);
    const arrow = elements.find(e => e.id === 'event:1/arrow');
    for (const zoom of [1, 0.25, 0.1]) {
      for (const dx of [0, 65.2, 173]) {
        const point = { x: arrow.x + dx, y: arrow.y + 0.15 };
        const hit = resolveHit(view, elements, point, zoom, resolveSavedSemanticSelection);
        assert.deepEqual(hit.focus, named ? { kind: 'edge', id: 'send' } : null);
        assert.equal(hover(point, zoom), named);
      }
      const next = elements.find(e => e.id === 'event:2/arrow');
      assert.equal(resolveHit(view, elements, { x: arrow.x + 65, y: next.y }, zoom, resolveSavedSemanticSelection).focus.id, 'receipt');
    }
  }
});

test('save checks every message and branch with and without a live baseline', async () => {
  const input = compile();
  const edits = [
    ['NODE_LABEL_CHANGED', get => { get('object:api/footer').text = 'Proxy'; }],
    ['NODE_BINDING_CHANGED', get => { get('object:api/line').x -= 100; }],
    ['NODE_BINDING_CHANGED', get => { get('object:api/line').points.splice(1, 0, [0, -80]); }],
    ['NODE_LABEL_CHANGED', get => { get('object:web/name').x += 175; }],
    ['EDGE_DIRECTION_CHANGED', get => { get('event:2/arrow').endArrowhead = 'arrow'; }],
    ['EDGE_DIRECTION_CHANGED', get => { get('event:2/arrow').strokeStyle = 'solid'; }],
    ['EDGE_DIRECTION_CHANGED', get => { get('event:2/arrow').startBinding = null; }],
    ['EDGE_DIRECTION_CHANGED', get => { get('event:2/arrow').angle = Math.PI; }],
    ['EDGE_DIRECTION_CHANGED', get => { get('event:2/arrow').points[1][0] = 80; }],
    ['EDGE_DIRECTION_CHANGED', get => { get('event:2/arrow').strokeWidth = 0; }],
    ['EDGE_DIRECTION_CHANGED', get => { get('event:1/arrow').points.splice(1, 0, [215, 0]); }],
    ['EDGE_BINDING_CHANGED', get => { get('event:1/arrow').endBinding.elementId = 'object:web/anchor'; }],
    ['EDGE_LABEL_CHANGED', get => { get('event:2/caption').originalText = 'Error'; }],
    ['EDGE_LABEL_CHANGED', get => { get('event:1/number').text = '3'; }],
    ['EDGE_LABEL_CHANGED', get => { get('event:2/caption').y += 66; }],
    ['EDGE_LABEL_CHANGED', get => { get('event:1/caption').x -= 95; }],
    ['EDGE_LABEL_CHANGED', get => { get('event:1/number').x = get('event:1/caption').x; }],
    ['CONDITION_CHANGED', get => { get('event:0/guard').text = '[other]'; }],
    ['CONDITION_CHANGED', get => { get('event:3/guard').y -= 95; }],
    ['SEQUENCE_FRAGMENT_CHANGED', get => { get('event:0/title').text = 'par'; }],
    ['SEQUENCE_FRAGMENT_CHANGED', get => { get('event:3/divider').y -= 25; }],
    ['SEQUENCE_FRAGMENT_CHANGED', get => { get('event:3/divider').points[1][0] = 0; }],
    ['SEQUENCE_FRAGMENT_CHANGED', get => { get('event:3/divider').endArrowhead = 'triangle'; }],
    ['SEQUENCE_FRAGMENT_CHANGED', get => { get('event:0/outline').isDeleted = true; }],
    ['UNKNOWN_MAPPING', get => { get('event:0/guard').customData = structuredClone(get('event:1/number').customData); }],
    ['UNKNOWN_MAPPING', get => { get('event:0/guard').groupIds = ['object:api']; }],
    ['SEQUENCE_ORDER_CHANGED', get => {
      for (const part of ['arrow', 'number', 'caption']) {
        get('event:1/' + part).y += 32;
        get('event:2/' + part).y -= 32;
      }
    }],
    ['SEQUENCE_ORDER_CHANGED', get => {
      for (const part of ['arrow', 'number', 'caption']) get('event:4/' + part).y -= 60;
    }],
  ];
  for (const [code, edit] of edits) {
    const scenes = structuredClone(input.scenes);
    edit(id => scenes.orders.elements.find(e => e.id === id));
    for (const baselineScenes of [undefined, input.scenes]) {
      await assert.rejects(saveChainBundle({ ...input, scenes, baselineScenes }), diagnostic(code), String(edit));
    }
  }
});

test('source aliases survive display renames and cannot be replaced by labels or stale sender names', () => {
  const scene = sequence();
  for (const e of scene.elements) if (e.text === 'Orders') e.text = e.originalText = 'Order API';
  const renamed = lines.map(line => line.replace('"Orders"', '"Order API"'));
  const { model } = compile(spec, scene, renamed);
  assert.equal(model.nodes.find(node => node.id === 'api').label, 'Order API');
  assert.equal(model.nodes.find(node => node.id === 'api').body, spec.objects.api.details);
  assert.throws(() => compile({ ...spec, objects: { Orders: {} } }), diagnostic('PLANTUML_MISSING'));
  assert.throws(() => compile(spec, scene, [...renamed, 'participant "Other" as api']), diagnostic('PLANTUML_AMBIGUOUS'));
  assert.throws(() => compile({ ...spec, messages: [{ ...spec.messages[0], from: 'api' }] }), diagnostic('PLANTUML_MISSING'));
  assert.throws(() => compile({ ...spec, messages: [{ ...spec.messages[0], label: '1' }] }), diagnostic('PLANTUML_MISSING'));
  assert.throws(() => compile({ ...spec, messages: [...spec.messages, { ...spec.messages[0], id: 'copy' }] }), diagnostic('PLANTUML_AMBIGUOUS'));
  assert.throws(() => compile({ ...spec, objects: { api: { id: 'web' } } }), diagnostic('PLANTUML_BINDING'));
  assert.throws(() => compile(spec, scene, [...renamed, 'ref over web : another scenario']), diagnostic('PLANTUML_SEQUENCE_UNSUPPORTED'));
});

test('repeated calls require an unambiguous branch path for alternatives and parallel fragments', () => {
  for (const type of ['alt', 'par']) {
    const scene = sequence();
    for (const e of scene.elements) {
      if (e.text === 'alt') e.text = e.originalText = type;
      if (e.text === 'Rejected') e.text = e.originalText = 'Receipt';
    }
    const source = lines.map(line => line.replace('alt allowed', type + ' allowed').replace('Rejected', 'Receipt'));
    const reply = { id: 'received', from: 'api', to: 'web', label: 'Receipt' };
    const bind = fields => compile({ ...spec, messages: [{ ...reply, ...fields }] }, scene, source);
    assert.throws(() => bind({}), diagnostic('PLANTUML_AMBIGUOUS'));
    assert.throws(() => bind({ within: ['elsewhere'] }), diagnostic('PLANTUML_MISSING'));
    const { model } = bind({ within: ['denied'] });
    assert.equal(model.plantuml.events[0].type, type);
    assert.equal(model.plantuml.events[4].edge, 'received');
    assert.equal(model.plantuml.events[2].edge, undefined);
    assert.ok(!('order' in model.edges[0]));
    for (const change of [
      events => { events[4].to = 'api'; }, events => { events.pop(); },
      events => { events[0].type = 'group'; }, events => { events[2].edge = 'received'; },
    ]) {
      const edited = structuredClone(model);
      change(edited.plantuml.events);
      assert.ok(validateModel(edited).diagnostics.some(row => row.code === 'INVALID_PLANTUML_MODEL'));
    }
  }
});

function entities() {
  const elements = [];
  for (const [index, name] of ['shop.api', 'shipping.api', 'Order'].entries()) {
    const x = 100 * index;
    const entity = { name, kind: 'entity', part: 'text' };
    elements.push(element('rectangle', name, x, 0, 90, 100, { ...entity, part: 'shape' }, name));
    if (name === 'Order') elements.push(element('line', 'separator', x + 2, 23, 86, 0, { ...entity, part: 'decoration' }, name));
    const fields = name === 'Order' ? ['Order', 'id', '+total()'] : ['«container»', 'API', '[Node.js]'];
    fields.forEach((value, i) => elements.push(element('text', name + i, x + 5, 4 + i * 25, 80, 14, entity, name, value)));
  }
  return { type: 'excalidraw', version: 2, elements };
}

test('C4 uses fully qualified names and a class owns its name, members and methods', async () => {
  const declaration = { ...spec, objects: { 'shop.api': {}, Order: {} }, messages: [] };
  const saved = await loadChainBundle(await saveChainBundle(compile(declaration, entities(), ['class shop.api', 'class Order'])));
  assert.deepEqual(checkSelections(saved), [
    ['«container»', 'shop.api'], ['API', 'shop.api'], ['[Node.js]', 'shop.api'],
    ['Order', 'Order'], ['id', 'Order'], ['+total()', 'Order'],
  ]);
  assert.throws(() => compile({ ...declaration, objects: { api: {} } }, entities()), diagnostic('PLANTUML_AMBIGUOUS'));
  assert.throws(() => compile(declaration, entities(), ['class "First" as Order', 'class "Second" as Order']),
    diagnostic('PLANTUML_AMBIGUOUS'));
  assert.throws(() => compile(declaration, entities(), ['class "Order"', 'class "Order"']), diagnostic('PLANTUML_AMBIGUOUS'));
  assert.throws(() => compile(declaration, entities(), ['class Order as "Initial"', 'class Order as "Later"']),
    diagnostic('PLANTUML_AMBIGUOUS'));
  assert.doesNotThrow(() => compile(declaration, entities(), ['class shop.api', 'class Order', 'class Different as "Order"']));
  assert.doesNotThrow(() => compile(declaration, entities(), [
    'class shop.api', 'class Order', 'legend', 'class Order', 'endlegend', 'note left of Order', 'class Order', 'end note',
  ]));
  const containers = ['Container(api, "First", "Go")', 'Container(api, "Second", "Node.js")'];
  const boundary = (name, ...items) => ['System_Boundary(' + name + ', "Shop") {', ...items, '}'];
  assert.doesNotThrow(() => compile(declaration, entities(), [
    'class Order', ...boundary('shop', containers[0]), ...boundary('shipping', containers[1]),
  ]));
  assert.doesNotThrow(() => compile(declaration, entities(), [
    'class Order', 'package "Shop" as shop {', 'class api', '}', 'package shipping {', 'class api', 'class api', '}',
  ]));
  assert.throws(() => compile(declaration, entities(), ['class shop.api', 'class shop.api', 'shipping.api -- shipping.Client']),
    diagnostic('PLANTUML_AMBIGUOUS'));
  assert.throws(() => compile(declaration, entities(), [
    'namespace shop {', 'class api', '}', 'class shop.api', 'class shipping.api',
  ]), diagnostic('PLANTUML_AMBIGUOUS'));
  const collapsed = entities();
  collapsed.elements = collapsed.elements.filter(e => e.customData.plantuml.name !== 'shipping.api');
  assert.throws(() => compile(declaration, collapsed, boundary('shop', ...containers)), diagnostic('PLANTUML_AMBIGUOUS'));
  assert.throws(() => compile(declaration, collapsed, boundary('shop', ...containers.map(line => line.replace('(api,', '("api",')))),
    diagnostic('PLANTUML_AMBIGUOUS'));
  const unsupported = entities();
  unsupported.elements.push({ type: 'image' });
  assert.throws(() => compile(declaration, unsupported), diagnostic('UNSUPPORTED_SCENE_ASSETS'));
  const scenes = structuredClone(saved.scenes);
  scenes.orders.elements.find(e => e.text === 'id').text = 'wrong';
  await assert.rejects(saveChainBundle({ model: saved.model, chain: saved.chain, scenes }), diagnostic('NODE_LABEL_CHANGED'));
  for (const [code, edit] of [
    ['UNKNOWN_MAPPING', (other, label) => { other.customData = structuredClone(label.customData); }],
    ['UNKNOWN_MAPPING', (other, label) => { other.groupIds = [...label.groupIds]; }],
    ['NODE_BINDING_CHANGED', (_other, _label, separator) => { separator.x -= 100; }],
    ['NODE_BINDING_CHANGED', (_other, _label, separator) => { separator.strokeColor = 'transparent'; }],
    ['NODE_BINDING_CHANGED', (_other, _label, separator) => {
      separator.strokeColor = 'transparent';
      separator.backgroundColor = '#ff0000';
    }],
  ]) {
    const copy = structuredClone(saved.scenes);
    const parts = copy.orders.elements;
    edit(parts.find(e => e.text === 'API' && !e.customData?.locusMap), parts.find(e => e.text === 'Order'),
      parts.find(e => e.id.startsWith('object:Order/part:')));
    for (const baselineScenes of [undefined, saved.scenes]) {
      await assert.rejects(saveChainBundle({ model: saved.model, chain: saved.chain, scenes: copy, baselineScenes }), diagnostic(code));
    }
  }
  // Clicking unbound text falls through to any named shape underneath it.
  const enlarged = structuredClone(saved.scenes);
  const anchor = enlarged.orders.elements.find(e => e.id === 'object:Order/anchor');
  anchor.x -= 95;
  anchor.width += 95;
  for (const baselineScenes of [undefined, saved.scenes]) {
    await assert.rejects(saveChainBundle({ ...saved, scenes: enlarged, baselineScenes }), diagnostic('NODE_BINDING_CHANGED'));
  }
});

test('a named static target needs one explicit declaration for the entire alias', () => {
  const bind = (name, declarations) => {
    const scene = entities();
    for (const e of scene.elements) if (e.customData.plantuml.name === 'Order') e.customData.plantuml.name = name;
    return compile({ ...spec, objects: { [name]: {} }, messages: [] }, scene, declarations);
  };
  const examples = [
    ['Order-ID', 'class Order-ID'],
    ['Order-ID', 'class "Order" as Order-ID'],
    ['Order-ID', 'class Order-ID as "Order"'],
    ['shop.Order-ID', 'class shop.Order-ID'],
    ['Order', 'abstract Order'],
    ['Order', 'abstract class Order'],
    ['Order-ID', 'Container(Order-ID, "Order", "Node.js")'],
    ['Model:Order', 'class "Model:Order"'],
    ['Model.Order', 'class "Model:Order"'],
  ];
  for (const [name, line] of examples) {
    assert.equal(bind(name, [line]).model.nodes[0].id, name);
    assert.throws(() => bind(name, [line, line]), diagnostic('PLANTUML_AMBIGUOUS'), line);
  }
  assert.throws(() => bind('Order-ID', ['class "First" as Order-ID', 'class "Second" as Order-ID']),
    diagnostic('PLANTUML_AMBIGUOUS'));
  assert.throws(() => bind('shop.Order-ID', ['package shop {', 'class Order-ID', 'class Order-ID', '}']),
    diagnostic('PLANTUML_AMBIGUOUS'));
  assert.throws(() => bind('Order', ['Order -- LineItem']),
    error => diagnostic('PLANTUML_MISSING')(error) && /explicit declaration/.test(error.message));
  for (const context of [
    ['title', 'class Order', 'end title'], ['header', 'class Order', 'endheader'],
    ['class Invoice {', 'class Order', '}'],
    ['class Invoice {', '} member', 'class Order', '}'],
    ['Order -- Item', 'note on link', 'class Order', 'end note'],
    ['class "Model:A"', 'note left of "Model:A"', 'class Order', 'end note'],
    ['note right of Invoice::total', 'class Order', 'end note'],
    ['<style>', '.box {', 'class Order', '}', '</style>'],
  ]) {
    assert.throws(() => bind('Order', [...context, 'Order -- LineItem']), diagnostic('PLANTUML_MISSING'));
    assert.equal(bind('Order', ['class Order', ...context]).model.nodes[0].id, 'Order');
  }
  const local = ['package shop {', 'class A', 'note right of A : json {', 'A -- Order', '}', 'class Order'];
  const scoped = entities();
  for (const e of scoped.elements) if (e.customData.plantuml.name === 'shop.api') e.customData.plantuml.name = 'shop.Order';
  const choose = name => compile({ ...spec, objects: { [name]: {} }, messages: [] }, scoped, local);
  assert.throws(() => choose('shop.Order'), diagnostic('PLANTUML_MISSING'));
  assert.equal(choose('Order').model.nodes[0].id, 'Order');
  for (const text of ['note on link : text {', 'note "Text" as note1', 'note right of Order : data {']) {
    assert.throws(() => bind('Order', ['class Order', text, 'class Order']), diagnostic('PLANTUML_AMBIGUOUS'));
  }
});

test('a neighboring unbound label cannot select a class divider through the click or hover tolerance', async () => {
  const input = compile({ ...spec, objects: { Order: {} }, messages: [] }, entities(), ['class Order']);
  const parts = input.scenes.orders.elements;
  const divider = parts.find(e => e.id === 'object:Order/part:0');
  const box = parts.find(e => e.id === 'object:Order/anchor');
  const other = parts.find(e => e.text === 'API');
  other.x = box.x + box.width + 0.25;
  other.y = divider.y - 5;
  const { model, chain, scenes } = await loadChainBundle(await saveChainBundle(input));
  const view = projectView(model, chain, model.id);
  const elements = scenes.orders.elements;
  const hover = createClickableHitCache(view, elements, resolveSavedSemanticSelection);
  const point = { x: other.x + 2, y: other.y + 5 };
  const own = { x: divider.x + 8, y: divider.y };
  for (const zoom of [1, 0.25]) {
    assert.equal(resolveHit(view, elements, point, zoom, resolveSavedSemanticSelection).focus, null);
    assert.equal(hover(point, zoom), false);
    assert.equal(resolveHit(view, elements, own, zoom, resolveSavedSemanticSelection).focus.id, 'Order');
    assert.equal(hover(own, zoom), true);
  }
});

async function workspace(t) {
  const previous = process.env.LOCUS_PUML_CLI;
  const root = await realpath(await mkdtemp(join(tmpdir(), "map's transfer-")));
  t.after(async () => {
    if (previous === undefined) delete process.env.LOCUS_PUML_CLI;
    else process.env.LOCUS_PUML_CLI = previous;
    await rm(root, { recursive: true, force: true });
  });
  const topic = join(root, 'orders');
  const filePath = join(topic, 'orders.mjs');
  await mkdir(join(topic, 'source'), { recursive: true });
  await mkdir(join(topic, 'materials'));
  const cli = join(root, "tool ; with spaces.mjs");
  process.env.LOCUS_PUML_CLI = cli;
  return { root, topic, filePath, cli };
}

test('commented declarations and directives have no effect in a page or a local include', async t => {
  const { topic, filePath, cli } = await workspace(t);
  const main = join(topic, 'source/orders.puml'), include = join(topic, 'source/names.iuml');
  const declaration = { ...spec, objects: { Order: {} }, messages: [] };
  await writeFile(cli, [
    'import { mkdirSync, writeFileSync } from "node:fs";',
    'import { join } from "node:path";',
    'const out = process.argv[process.argv.indexOf("--out-dir") + 1];',
    'mkdirSync(out);',
    'writeFileSync(join(out, "orders.excalidraw"), ' + JSON.stringify(JSON.stringify(entities())) + ');',
    'console.log(JSON.stringify({mode:"transfer",pages:[{page:1,scene:"orders.excalidraw"}]}));',
  ].join('\n'));
  for (const nested of [false, true]) {
    const run = async body => {
      if (nested) await writeFile(include, body);
      await writeFile(main, '@startuml\n' + (nested ? "!include names.iuml /' local '/" : body) + '\n@enduml\n');
      return transferPlantuml(declaration, { filePath });
    };
    const actual = await run("/' Old\nclass Order\n!include missing.iuml\n'/\nclass Order");
    assert.equal(actual.source.nodes[0].id, 'Order');
    assert.deepEqual(actual.inputs.paths(), nested ? [main, include] : [main]);
    await assert.rejects(run("/' No declaration\nclass Order\n'/\nOrder -- Item"), diagnostic('PLANTUML_MISSING'));
    await assert.rejects(run("class Order\n/' new '/ class Order"), diagnostic('PLANTUML_AMBIGUOUS'));
    await assert.rejects(run("/' a '/ class Order /' b '/\nOrder -- Item"), diagnostic('PLANTUML_UNSUPPORTED'));
    await assert.rejects(run("/' a '/ !include missing.iuml /' b '/\nclass Order"), diagnostic('PLANTUML_UNSUPPORTED'));
    await assert.rejects(run("class Order\n/' a '/ class Order /' b '/"), diagnostic('PLANTUML_UNSUPPORTED'));
    await assert.rejects(run("Order -- Item\nnote on link\nclass Order\nend note"), diagnostic('PLANTUML_MISSING'));
    await assert.rejects(run("class Order\n/'\nlegend\n'/\nclass Order"), diagnostic('PLANTUML_AMBIGUOUS'));
    await assert.rejects(run("/' old '/ !include https://example.org/a.puml\nclass Order"), diagnostic('PLANTUML_INCLUDE'));
    await assert.rejects(run("class Order\n/' unfinished"), diagnostic(nested ? 'PLANTUML_UNSUPPORTED' : 'PLANTUML_PAGE'));
  }
});

test('discovery never runs a source. Only the new trusted export needs a transfer CLI', async t => {
  const { root, filePath, topic } = await workspace(t);
  delete process.env.LOCUS_PUML_CLI;
  const bytes = Buffer.from('import {writeFileSync} from "node:fs"; writeFileSync(new URL("./ran", import.meta.url), "yes"); export default ' + JSON.stringify(spec));
  await writeFile(filePath, bytes);
  await writeFile(join(topic, spec.plantuml), '@startuml\nclass Order\n@enduml');
  const discover = async () => discoverLibrary(await captureDirectory(root, true),
    { sketches: true, scoped: false, hasAuthorizedSourceRoot: false });
  const result = await discover();
  assert.deepEqual(result.diagnostics, []);
  assert.deepEqual(result.documents.map(item => item.sourcePath), ['orders/orders.mjs']);
  await assert.rejects(readFile(join(topic, 'ran')), { code: 'ENOENT' });
  await assert.rejects(compileCanvasSourceFile({ filePath, bytes, sourceFormat: 'mjs' }), /attach the saved .locus-map.json/);
  assert.equal(await readFile(join(topic, 'ran'), 'utf8'), 'yes');
  await assert.rejects(runMjsDiagramSource({ filePath, bytes, extractMaterials: extractInlineMaterials }), error => {
    assert.ok(diagnostic('PLANTUML_TRANSFER_UNAVAILABLE')(error));
    assert.match(projectDiagnostic(error).message, /LOCUS_PUML_CLI/);
    return true;
  });
  const plain = { id: 'plain', title: 'Without transfer', scene: entities(), nodes: [{ id: 'one', label: 'API', elementIds: ['shop.api'] }] };
  const ordinary = await runMjsDiagramSource({ filePath, bytes: Buffer.from('export default ' + JSON.stringify(plain)) });
  assert.equal(ordinary.source.id, 'plain');
  const saved = await loadChainBundle(await saveChainBundle(compile()));
  assert.equal(checkSelections(saved).length, 7);
  await writeFile(join(topic, 'orders.puml'), 'not a second input');
  assert.ok((await discover()).diagnostics.some(item => item.code === 'COMPETING_PRIMARY_FILES'));
});

test('the CLI gets a private copy of the exact local inputs. A missing or unsafe include fails before invocation', async t => {
  const { root, filePath, topic, cli } = await workspace(t);
  const main = join(topic, 'source', 'orders.puml');
  const include = join(topic, 'source', 'messages.iuml');
  const text = '@startuml\n!include messages.iuml\n@enduml\n';
  await writeFile(main, text);
  await writeFile(include, lines.join('\n'));
  await writeFile(join(topic, 'materials', 'note.md'), '# Link\n\nLocal material.');
  await writeFile(join(topic, 'source', 'unrelated.iuml'), 'do not copy');
  const declaration = { ...spec, messages: [{ ...spec.messages[0], materials: ['materials/note.md'] }] };
  const bytes = Buffer.from('export default { ...' + JSON.stringify(declaration)
    + ', plantuml: new URL("./source/orders.puml", import.meta.url) };');
  await writeFile(filePath, bytes);
  const run = () => runMjsDiagramSource({ filePath, bytes, extractMaterials: extractInlineMaterials });
  await writeFile(cli, [
    'import { mkdirSync, readFileSync, writeFileSync, readdirSync } from "node:fs";',
    'import { dirname, join } from "node:path";',
    'import assert from "node:assert/strict";',
    'const arg = key => process.argv[process.argv.indexOf(key) + 1];',
    'const source = arg("--source"), out = arg("--out-dir");',
    'assert.equal(process.env.PLANTUML_SECURITY_PROFILE, "SANDBOX");',
    'assert.equal(arg("--mode"), "transfer");',
    'assert.equal(arg("--style"), "default");',
    'assert.deepEqual(readdirSync(dirname(source)).sort(), ["messages.iuml", "orders.puml"]);',
    'assert.equal(readFileSync(source, "utf8"), ' + JSON.stringify(text) + ');',
    'assert.equal(readFileSync(join(dirname(source), "messages.iuml"), "utf8"), ' + JSON.stringify(lines.join('\n')) + ');',
    'mkdirSync(out);',
    'writeFileSync(join(out, "orders.excalidraw"), ' + JSON.stringify(JSON.stringify(sequence())) + ');',
    'console.log(JSON.stringify({mode:"transfer", pages:[{page:1,scene:"orders.excalidraw"}]}));',
  ].join('\n'));
  const result = await run();
  assert.deepEqual(result.inputs.paths(), [main, include]);
  const { model } = compileDrawSceneSource(result.source, result.drawBindings);
  const packed = await readInlineMaterials(result.materials, { baseDir: topic, sourceRoot: root, model, observe: result.inputs.observe });
  assert.equal(packed.reading.files[packed.reading.items.send[0]].sourcePath, 'orders/materials/note.md');
  const material = join(topic, 'materials', 'note.md');
  assert.deepEqual(result.inputs.paths(), [main, include, material]);
  assert.equal(await readFile(main, 'utf8'), text);
  await result.inputs.verify();
  for (const path of result.inputs.paths()) {
    const original = await readFile(path);
    await writeFile(path, 'Changed');
    await assert.rejects(result.inputs.verify(), diagnostic('DOCUMENT_CHANGED'));
    await writeFile(path, original);
  }

  await writeFile(cli, 'throw Error("must not run");');
  const transfer = plantuml => transferPlantuml({ ...spec, plantuml }, { filePath });
  for (const path of ['https://example.org/diagram.puml', '../outside.puml', 'file://remote/diagram.puml', pathToFileURL(join(root, 'outside.puml')).href]) {
    await assert.rejects(transfer(path), diagnostic('PLANTUML_PATH'));
  }
  for (const line of ['!include https://example.org/a.puml', '!include ../outside.puml', '!include $file.iuml', '!include %file().iuml',
    '!includeurl file:///foo', '!theme sketchy from https://example.org', 'class Test %getenv("TEST")', 'newpage']) {
    await writeFile(main, '@startuml\n' + line + '\n@enduml');
    await assert.rejects(transfer(spec.plantuml), e => ['PLANTUML_INCLUDE', 'PLANTUML_UNSUPPORTED'].includes(e.diagnostics?.[0].code));
  }
  await writeFile(main, text);
  await writeFile(include, '!include messages.iuml');
  await assert.rejects(transfer(spec.plantuml), diagnostic('PLANTUML_INCLUDE'));
  await rm(include);
  await assert.rejects(transfer(spec.plantuml), diagnostic('PLANTUML_INPUT_MISSING'));
  await symlink(main, include);
  await assert.rejects(transfer(spec.plantuml), diagnostic('UNSAFE_LOCAL_PATH'));
});

test('external originals need an authorized root. Multiple pages and unsafe output paths are refused', async t => {
  const { filePath, cli, root } = await workspace(t);
  const outside = join(root, 'other.puml');
  await writeFile(outside, '@startuml\nclass Order\n@enduml');
  const declaration = { ...spec, plantuml: pathToFileURL(outside).href };
  const run = sourceRoot => transferPlantuml(declaration, { filePath, sourceRoot });
  await writeFile(cli, 'console.log(JSON.stringify({ mode: "transfer", pages: [{ page: 1, scene: "../outside" }] }));');
  await assert.rejects(run(), diagnostic('PLANTUML_PATH'));
  await assert.rejects(run(root), diagnostic('PLANTUML_PAGE'));
  if (process.platform !== 'win32') {
    const alias = join(root, 'authorized');
    await symlink(root, alias, 'dir');
    await assert.rejects(run(alias), diagnostic('PLANTUML_PAGE'));
    const viaChild = { ...spec, plantuml: pathToFileURL(join(alias, 'other.puml')).href };
    await assert.rejects(transferPlantuml(viaChild, { filePath, sourceRoot: root }), diagnostic('UNSAFE_LOCAL_PATH'));
  }
  await writeFile(cli, 'console.log(JSON.stringify({ mode: "transfer", pages: [{page:1,scene:"other.excalidraw"}, {page:2}] }));');
  await assert.rejects(run(root), diagnostic('PLANTUML_PAGE'));
  await writeFile(cli, 'console.log("not json");');
  await assert.rejects(run(root), diagnostic('PLANTUML_TRANSFER_INVALID'));
  await writeFile(cli, 'console.log(\'{"mode":"transfer","diagnostics":[{"severity":"error"}],"diagnostics":[]}\');');
  await assert.rejects(run(root), diagnostic('PLANTUML_TRANSFER_INVALID'));
  await writeFile(cli, 'console.log(JSON.stringify({mode:"transfer",pages:[{page:1,scene:"other.excalidraw"}],diagnostics:{severity:"error"}}));');
  await assert.rejects(run(root), error => diagnostic('PLANTUML_TRANSFER_INVALID')(error) && /list of transfer diagnostics/.test(error.message));
  await writeFile(cli, 'setInterval(() => {}, 1000);');
  await assert.rejects(transferPlantuml(declaration, { filePath, sourceRoot: root, timeoutMs: 100 }), error =>
    diagnostic('PLANTUML_TRANSFER_FAILED')(error) && /exceeded/.test(error.message));
});

test('a viewer root inferred for opening originals cannot authorize a transfer outside the topic', async t => {
  const { root, cli } = await workspace(t);
  await isolateStateDir(t);
  const topic = join(root, '.locus-map', 'demo');
  await mkdir(topic, { recursive: true });
  await writeFile(join(root, 'original.puml'), '@startuml\nclass Order\n@enduml');
  await writeFile(join(topic, 'demo.mjs'), 'export default { id: "demo", title: "Orders", '
    + 'plantuml: new URL("../../original.puml", import.meta.url), objects: {Order:{}} };');
  await writeFile(cli, 'import {writeFileSync} from "node:fs"; writeFileSync(new URL("./started", import.meta.url), "yes"); console.log("{}");');
  for (const sourceRootAuthorized of [false, true]) {
    const project = await openProjectLibrary({ directory: root, sourceRoot: root, sourceRootAuthorized });
    try {
      const catalog = await project.catalog(true, { buildAvailable: true });
      const row = catalog.documents.find(doc => doc.sourcePath === 'demo/demo.mjs');
      assert.ok(row.buildVersion);
      await assert.rejects(readFile(join(root, 'started')), { code: 'ENOENT' });
      await assert.rejects(project.buildTopic(row.id, row.buildVersion), diagnostic(sourceRootAuthorized ? 'PLANTUML_PAGE' : 'PLANTUML_PATH'));
    } finally { await project.close(); }
  }
  assert.equal(await readFile(join(root, 'started'), 'utf8'), 'yes');
});

test('vector actors keep their personal symbol, label and lifeline, and the legend stays independent of messages', async () => {
  const scene = sequence();
  for (const [role, y] of [['head', -45], ['tail', 243]]) {
    const address = { kind: 'participant', part: role, name: 'web' };
    const box = scene.elements.find(e => e.id === 'web/' + role + '/rectangle');
    Object.assign(box, { type: 'ellipse', x: 52, y, width: 16, height: 16 });
    const caption = scene.elements.find(e => e.id === 'web/' + role + '/text');
    caption.y = role === 'head' ? 14 : 225;
    for (const [i, [x, top, dx, dy]] of [[60, y + 16, 0, 24], [47, y + 22, 26, 0],
      [60, y + 40, -13, 15], [60, y + 40, 13, 15]].entries()) {
      const stroke = element('line', role + i, x, top, Math.abs(dx), dy, address, 'web');
      stroke.points[1][0] = dx;
      scene.elements.push(stroke);
    }
  }
  scene.elements.push(element('rectangle', 'key', 0, 320, 280, 60, { kind: 'legend', part: 'shape' }, 'key'),
    element('text', 'key1', 15, 330, 120, 14, { kind: 'legend', part: 'text' }, 'key', 'A -> B : Example'));
  const source = lines.map(line => line.replace('participant "Web"', 'actor "Web"'));
  source.push('legend', 'A -> B : Example', 'endlegend');
  const { model, chain, scenes } = compile(spec, scene, source);
  const doc = await loadChainBundle(await saveChainBundle({ model, chain, scenes }));
  assert.deepEqual(doc.model.plantuml.actors, ['web']);
  assert.deepEqual(doc.model.plantuml.legend, ['A -> B : Example']);
  const view = projectView(doc.model, chain, 'orders'), parts = doc.scenes.orders.elements;
  assert.deepEqual(resolveHit(view, parts, { x: 60, y: -37 }, 1, resolveSavedSemanticSelection).focus, { kind: 'node', id: 'web' });
  for (const [key, field, value, code] of [
    ['object:web/head', 'x', 140, 'NODE_LABEL_CHANGED'],
    ['object:web/head:body', 'points', [[0, 0], [75, 24]], 'NODE_LABEL_CHANGED'],
    ['object:web/head:rightLeg', 'points', [[0, 0], [171, 15]], 'NODE_LABEL_CHANGED'],
    ['object:web/tail:arms', 'points', [[0, 0], [171, 0]], 'NODE_LABEL_CHANGED'],
    ['object:web/tail:arms', 'isDeleted', true, 'DELETED_MAPPING'],
    ['legend/line:0', 'text', 'Reversed', 'SEQUENCE_LEGEND_CHANGED'],
    ['legend/frame', 'isDeleted', true, 'SEQUENCE_LEGEND_CHANGED'],
  ]) {
    const copy = structuredClone(scenes);
    copy.orders.elements.find(e => e.id === key)[field] = value;
    await assert.rejects(saveChainBundle({ model, chain, scenes: copy }), diagnostic(code));
  }
  const detached = structuredClone(scenes);
  for (const part of detached.orders.elements.filter(e => e.id.startsWith('object:web/head'))) part.y -= 80;
  await assert.rejects(saveChainBundle({ model, chain, scenes: detached }), diagnostic('NODE_LABEL_CHANGED'));
  const close = structuredClone(scenes);
  const find = id => close.orders.elements.find(e => e.id === 'object:' + id);
  for (const key of ['web/name', 'web/footer']) Object.assign(find(key), { x: 46, width: 28 });
  Object.assign(find('api/head'), { x: 77, width: 316 });
  Object.assign(find('web/head:arms'), { x: 44, width: 32, points: [[0, 0], [32, 0]] });
  for (const [key, dx] of [['leftLeg', -16], ['rightLeg', 16]]) {
    Object.assign(find('web/head:' + key), { width: 16, points: [[0, 0], [dx, 15]] });
  }
  const tight = await loadChainBundle(await saveChainBundle({ model, chain, scenes: close }));
  assert.equal(resolveHit(view, tight.scenes.orders.elements, { x: 78, y: 10 }, 1, resolveSavedSemanticSelection).focus.id, 'api');
  find('web/head:rightLeg').points[1][0] = 18;
  await assert.rejects(saveChainBundle({ model, chain, scenes: close }), diagnostic('NODE_BINDING_CHANGED'));
});

test('self-calls cannot turn across another lifeline or cross their own return stroke', async () => {
  const scene = sequence();
  const [arrow, number, caption] = scene.elements.filter(e => e.groupIds[0] === 'api->web#2');
  for (const item of [arrow, number, caption]) item.customData.plantuml.to = 'api';
  const web = scene.elements.find(e => e.id === arrow.endBinding.elementId);
  web.boundElements = web.boundElements.filter(ref => ref.id !== arrow.id);
  Object.assign(arrow, { endBinding: { ...arrow.startBinding }, strokeStyle: 'solid', width: 35, height: 12,
    points: [[0, 0], [35, 0], [35, 12], [0, 12]] });
  number.x = 239;
  Object.assign(caption, { x: 253, width: 48 });
  const source = lines.map(line => line.replace('api --> web : Receipt', 'api -> api : Receipt'));
  const self = { id: 'local', from: 'api', to: 'api', label: 'Receipt' };
  for (const messages of [spec.messages, [...spec.messages, self]]) {
    const input = compile({ ...spec, messages }, scene, source);
    await loadChainBundle(await saveChainBundle(input));
    for (const [out, back] of [[35, -35], [-180, -180], [-172.1, -174]]) {
      const scenes = structuredClone(input.scenes);
      // The visible line can sit one unit closer to the loop than its binding frame.
      scenes.orders.elements.find(e => e.id === 'object:web/line').x++;
      const loop = scenes.orders.elements.find(e => e.id === 'event:2/arrow');
      if (back < 0) {
        scenes.orders.elements.find(e => e.id === 'event:2/number').x = 90;
        scenes.orders.elements.find(e => e.id === 'event:2/caption').x = 110;
      }
      loop.points[1][0] = out;
      loop.points[2][0] = back;
      await assert.rejects(saveChainBundle({ ...input, scenes }), diagnostic('EDGE_DIRECTION_CHANGED'));
    }
    for (const points of [
      [[0, 0], [6, 0], [6, 12], [9, 12]],
      [[0, 0], [35, 2], [35, 0], [1, 1]],
    ]) {
      const scenes = structuredClone(input.scenes);
      const loop = scenes.orders.elements.find(e => e.id === 'event:2/arrow');
      if (points[3][0] === 9) loop.x -= 4.5;
      loop.points = points;
      await assert.rejects(saveChainBundle({ ...input, scenes }), diagnostic('EDGE_DIRECTION_CHANGED'));
    }
    const crossed = structuredClone(input.scenes);
    const loop = crossed.orders.elements.find(e => e.id === 'event:2/arrow');
    loop.points[2][1] = loop.height = 16.5;
    loop.points[3][1] = 15.5;
    await assert.rejects(saveChainBundle({ ...input, scenes: crossed }), diagnostic('SEQUENCE_FRAGMENT_CHANGED'));
  }
});

test('the reopened original and input record must agree even when different roots contain a namesake', async t => {
  const { root, filePath } = await workspace(t);
  await isolateStateDir(t);
  const originalRoot = join(root, 'upstream'), library = join(root, '.locus-map');
  await mkdir(originalRoot);
  const output = join(library, 'orders/artifacts/build-1');
  await mkdir(join(library, 'orders/artifacts'), { recursive: true });
  await writeFile(filePath, 'export default {};');
  await writeFile(join(root, 'guide.md'), 'Unrelated');
  await writeFile(join(originalRoot, 'guide.md'), 'The linked original');
  const document = 'orders/orders.locus-map.json';
  for (const file of ['upstream/guide.md', 'guide.md']) {
    const inputs = ['orders/orders.mjs', file];
    const recorder = await bindMapInputs(await captureDirectory(root), await captureDirectory(library), [{ document, inputs }]);
    const start = sourceRoot => recorder.startRecording(document, { source: filePath, 'source-root': sourceRoot, 'out-dir': output }, 'source');
    const nested = await start(originalRoot);
    await assert.rejects(nested.checkInputs([], ['guide.md'], originalRoot), /registered source_root/);
    const record = await start(root);
    const check = record.checkInputs([], ['upstream/guide.md'], root);
    if (file === 'guide.md') await assert.rejects(check, /upstream\/guide.md/);
    else {
      await check;
      await mkdir(output);
      const candidate = join(output, 'orders.locus-map.json');
      const input = compile();
      const { reading } = await readInlineMaterials({ items: { api: [{ sourcePath: file }] } },
        { baseDir: join(root, 'orders'), sourceRoot: root, model: input.model });
      const data = await saveChainBundle({ ...input, model: { ...input.model, reading } });
      await writeFile(candidate, data);
      await writeFile(join(library, document), data);
      await record(candidate);
      const reopened = await bindMapInputs(await captureDirectory(root), await captureDirectory(library), [{ document, inputs }]);
      const bundle = await loadChainBundle(await readFile(join(library, document)));
      const service = await originalMaterials(root, undefined, { choices: [] });
      const id = bundle.model.reading.items.api[0];
      const original = await service.readMarkdown({ bundle }, id, bundle.model.reading.files[id].sourcePath);
      assert.equal(original.text, 'The linked original');
      await writeFile(join(root, 'guide.md'), 'Unrelated change');
      assert.equal((await reopened.inspect(document)).status, 'unchanged-since-build');
      await writeFile(join(originalRoot, 'guide.md'), 'Updated original');
      assert.deepEqual((await reopened.inspect(document)).inputs, ['upstream/guide.md']);
    }
  }
});

test('a transparent binding frame needs the visible database outline in the same place', async () => {
  const scene = entities();
  const proxy = scene.elements.find(e => e.id === 'shop.api');
  proxy.strokeColor = 'transparent';
  proxy.customData.plantuml.part = 'bindingFrame';
  const path = element('line', 'cylinder', 0, 0, 90, 100, { kind: 'entity', name: 'shop.api', part: 'shape' }, 'shop.api');
  path.points = [[0, 4], [45, 0], [90, 4], [90, 92], [45, 100], [0, 92], [0, 4]];
  scene.elements.push(path);
  const input = compile({ ...spec, objects: { 'shop.api': {} }, messages: [] }, scene,
    ['System_Boundary(shop, "Shop") {', 'ContainerDb(api, "API", "Node.js")', '}']);
  await loadChainBundle(await saveChainBundle(input));
  for (const edit of [
    outline => { outline.x += 100; },
    outline => { outline.points[2][0] += 100; },
    outline => { outline.strokeColor = 'transparent'; },
    outline => { outline.points = [[0, 0], [90, 100], [0, 0]]; },
    outline => { outline.points = [[0, 0], [90, 0], [90, 5], [4, 5], [4, 9], [90, 9], [90, 100], [0, 100], [0, 0]]; },
    (_outline, elements, index) => { elements.splice(index, 1); },
  ]) {
    const scenes = structuredClone(input.scenes), { elements } = scenes.orders;
    const index = elements.findIndex(e => e.id === 'object:shop.api/part:0');
    edit(elements[index], elements, index);
    await assert.rejects(saveChainBundle({ ...input, scenes }), diagnostic('NODE_BINDING_CHANGED'));
  }
});

function ordersCheckoutScene() {
  const elements = [];
  const stems = {};
  for (const [name, label, x] of [['web', 'Web App', 60], ['api', 'Orders API', 235], ['pay', 'Payment Service', 430]]) {
    const add = (type, role, left, y, w, h, text) => {
      const item = element(type, name + '/' + role + '/' + type, left, y, w, h, { kind: 'participant', name, part: role }, name, text);
      elements.push(item);
      return item;
    };
    stems[name] = add('rectangle', 'lifeline', x - 4, 30, 8, 290);
    add('line', 'lifeline', x, 30, 0, 290);
    for (const [role, y] of [['head', 0], ['tail', 320]]) {
      add('rectangle', role, x - 55, y, 110, 30);
      add('text', role, x - 45, y + 6, 90, 16, label);
    }
  }
  const shape = { kind: 'shape', part: 'shape' };
  elements.push(
    element('rectangle', 'frame1', 165, 130, 330, 120, shape),
    element('rectangle', 'frame2', 165, 130, 330, 120, shape),
    element('rectangle', 'tab', 165, 130, 40, 20, shape, 'title'),
    element('text', 'type', 173, 132, 24, 14, shape, 'title', 'alt'),
    element('text', 'guard', 215, 132, 62, 14, shape, 'condition', '[accepted]'),
    element('line', 'separator', 165, 195, 330, 0, { kind: 'line' }),
    element('text', 'fallback', 175, 197, 62, 14, shape, 'condition', '[declined]'),
  );
  const calls = [
    [1, 'web', 'api', 'Create order', 72, 'solid'],
    [2, 'api', 'pay', 'Charge card', 106, 'solid'],
    [3, 'pay', 'api', 'Payment ok', 175, 'dotted'],
    [4, 'pay', 'api', 'Payment failed', 235, 'dotted'],
    [5, 'api', 'pay', 'Charge card', 292, 'solid'],
  ];
  for (const [number, from, to, label, y, strokeStyle] of calls) {
    const key = from + '->' + to + '#' + number;
    const x = stems[from].x + 4, dx = stems[to].x + 4 - x;
    const message = { kind: 'message', from, to };
    const arrow = element('arrow', key, x, y, Math.abs(dx), 0, { ...message, part: 'arrow' }, key);
    const bind = name => {
      stems[name].boundElements.push({ type: 'arrow', id: key });
      return { elementId: stems[name].id, focus: 0, gap: 1 };
    };
    Object.assign(arrow, {
      startBinding: bind(from), endBinding: bind(to), endArrowhead: 'triangle',
      strokeStyle, points: [[0, 0], [dx, 0]],
    });
    const caption = { ...message, part: 'label' };
    const left = Math.min(x, x + dx) + 20;
    elements.push(
      arrow,
      element('text', key + '/number', left, y - 16, 9, 14, caption, key, String(number)),
      element('text', key + '/label', left + 18, y - 16, 90, 14, caption, key, label),
    );
  }
  return { type: 'excalidraw', version: 2, elements };
}

test('Stage 3 orders-checkout companion from Draw PUML 0.3.0 builds as both .mjs and .notes.json through buildDiagram and survives cold reopen', async t => {
  const { root, topic, cli } = await workspace(t);
  const pumlText = [
    '@startuml',
    'autonumber',
    'participant "Web App" as web',
    'participant "Orders API" as api',
    'participant "Payment Service" as pay',
    '',
    'web -> api : Create order',
    'api -> pay : Charge card',
    'alt accepted',
    '  pay --> api : Payment ok',
    'else declined',
    '  pay --> api : Payment failed',
    'end',
    'api -> pay : Charge card',
    '@enduml',
  ].join('\n') + '\n';
  const companion = {
    id: 'orders-checkout',
    title: 'Orders Checkout',
    plantuml: './orders.puml',
    objects: {
      web: {
        summary: 'Customer checkout SPA',
        details: 'Validates the cart before calling **Orders API**.',
        materials: ['./notes/checkout-runbook.md'],
        sources: ['src/web/checkout.tsx:14-60'],
        breadcrumb: ['Checkout', 'Frontend'],
        kindLabel: 'SPA',
        statusLabel: 'Active',
      },
      api: { summary: 'Orders orchestration service' },
      pay: { summary: 'External card processor' },
    },
    messages: [
      {
        id: 'charge-first',
        from: 'api',
        to: 'pay',
        label: 'Charge card',
        occurrence: 1,
        summary: 'Initial authorization attempt',
      },
      {
        id: 'payment-declined',
        from: 'pay',
        to: 'api',
        label: 'Payment failed',
        within: ['alt accepted', 'else declined'],
        summary: 'Processor rejected the card',
      },
    ],
  };

  await mkdir(join(topic, 'notes'), { recursive: true });
  await writeFile(join(topic, 'orders.puml'), pumlText);
  await writeFile(join(topic, 'notes/checkout-runbook.md'), '# Checkout runbook\n\nVerify cart totals before charging.\n');
  const mjsFile = join(topic, 'orders.notes.mjs');
  const jsonFile = join(topic, 'orders.notes.json');
  await writeFile(mjsFile, 'export default ' + JSON.stringify(companion, null, 2) + ';\n');
  await writeFile(jsonFile, JSON.stringify(companion, null, 2) + '\n');
  await writeFile(cli, [
    'import { mkdirSync, writeFileSync } from "node:fs";',
    'import { join } from "node:path";',
    'const out = process.argv[process.argv.indexOf("--out-dir") + 1];',
    'mkdirSync(out);',
    'writeFileSync(join(out, "orders.excalidraw"), ' + JSON.stringify(JSON.stringify(ordersCheckoutScene())) + ');',
    'console.log(JSON.stringify({mode:"transfer",pages:[{page:1,scene:"orders.excalidraw"}]}));',
  ].join('\n'));

  for (const [label, sourceFile] of [['mjs', mjsFile], ['json', jsonFile]]) {
    let captured;
    let validatedView;
    let recorded;
    const stopAfterCompile = Object.assign(new Error('STOP_AFTER_COMPILE'), { code: 'STOP_AFTER_COMPILE' });
    await assert.rejects(
      buildDiagram(
        { sourcePath: sourceFile, sourceRoot: root, outputDir: join(root, 'out-' + label) },
        {
          validateView: viewModel => { validatedView = viewModel; },
          checkRecordedInputs: async (paths, originals) => { recorded = { paths, originals }; },
          browserBuilder: async payload => { captured = payload; throw stopAfterCompile; },
          browserResolver: async () => null,
        },
      ),
      { code: 'STOP_AFTER_COMPILE' },
    );
    assert.ok(captured, label + ': buildDiagram must reach browserBuilder');
    assert.equal(captured.model.id, 'orders-checkout');
    assert.equal(captured.model.title, 'Orders Checkout');
    const webNode = captured.model.nodes.find(node => node.id === 'web');
    assert.equal(webNode.body, '**Customer checkout SPA**\n\nValidates the cart before calling **Orders API**.');
    assert.equal(webNode.bodyFormat, 'commonmark-v1');
    assert.deepEqual(webNode.sources, ['src/web/checkout.tsx:14-60']);
    assert.equal(captured.model.nodes.find(node => node.id === 'api').body, 'Orders orchestration service');
    assert.equal(captured.model.nodes.find(node => node.id === 'pay').body, 'External card processor');
    assert.deepEqual(captured.model.edges.map(edge => edge.id), ['charge-first', 'payment-declined']);
    assert.equal(captured.model.edges.find(edge => edge.id === 'charge-first').body, 'Initial authorization attempt');
    assert.equal(captured.model.edges.find(edge => edge.id === 'payment-declined').body, 'Processor rejected the card');
    assert.equal(captured.model.plantuml.events[1].edge, 'charge-first');
    assert.equal(captured.model.plantuml.events[5].edge, 'payment-declined');
    assert.equal(captured.model.plantuml.events[7].edge, undefined);
    const runbookId = validatedView.reading.items.web[0];
    assert.match(validatedView.reading.files[runbookId].text, /Checkout runbook/);
    assert.deepEqual(recorded.paths, [join(topic, 'orders.puml'), join(topic, 'notes/checkout-runbook.md')]);

    const saved = await loadChainBundle(await saveChainBundle({
      model: validatedView,
      chain: captured.chain,
      scenes: captured.scenes,
    }));
    const targets = checkSelections(saved);
    assert.ok(targets.some(([text, id]) => text === 'Web App' && id === 'web'));
    assert.ok(targets.some(([text, id]) => text === 'Charge card' && id === 'charge-first'));
    assert.ok(targets.some(([text, id]) => text === 'Payment failed' && id === 'payment-declined'));
  }

  // Companion JSON rejects --details-files and duplicate JSON keys, and supports omitted id/title defaults.
  await assert.rejects(
    buildDiagram({ sourcePath: jsonFile, detailsFilesPath: join(topic, 'details.json'), outputDir: join(root, 'out-df') }),
    diagnostic('INVALID_INVOCATION'),
  );
  const dupJson = join(topic, 'dup.notes.json');
  await writeFile(dupJson, '{"plantuml":"./orders.puml","id":"a","id":"b","objects":{"web":{}}}\n');
  await assert.rejects(
    buildDiagram({ sourcePath: dupJson, outputDir: join(root, 'out-dup') }),
    diagnostic('DUPLICATE_JSON_KEY'),
  );
  const minimalJson = join(topic, 'checkout-flow.notes.json');
  await writeFile(join(topic, 'orders.puml'), pumlText.replace('@startuml\n', '@startuml\ntitle Derived Checkout Title\n'));
  await writeFile(minimalJson, JSON.stringify({ plantuml: './orders.puml', objects: { web: { summary: 'SPA' } } }));
  let derived;
  await assert.rejects(
    buildDiagram(
      { sourcePath: minimalJson, outputDir: join(root, 'out-derived') },
      { browserBuilder: async payload => { derived = payload; throw Object.assign(new Error('STOP'), { code: 'STOP' }); }, browserResolver: async () => null },
    ),
    { code: 'STOP' },
  );
  assert.equal(derived.model.id, 'checkout-flow');
  assert.equal(derived.model.title, 'Derived Checkout Title');

  // Unbuilt .json companion cannot be attached as a canvas file.
  const jsonBytes = await readFile(jsonFile);
  await assert.rejects(
    compileCanvasSourceFile({ filePath: jsonFile, bytes: jsonBytes, sourceFormat: 'map-json' }),
    /attach the saved \.locus-map\.json/,
  );
  await assert.rejects(
    compileCanvasSourceFile({ filePath: dupJson, bytes: await readFile(dupJson), sourceFormat: 'map-json' }),
    diagnostic('DUPLICATE_JSON_KEY'),
  );
});

test('within supports companion string/header paths without false alt matches inside else, plus relations, optional label and occurrence', () => {
  const repeatedScene = sequence();
  for (const e of repeatedScene.elements) if (e.text === 'Rejected') e.text = e.originalText = 'Receipt';
  const repeatedLines = lines.map(line => line.replace('Rejected', 'Receipt'));

  // String and header-path forms on alt/else.
  for (const within of [
    'else denied',
    'ELSE [denied]',
    ['alt allowed', 'else denied'],
    ['alt [allowed]', 'else [denied]'],
    ['denied'],
    ['[denied]'],
  ]) {
    const { model } = compile({
      ...spec,
      messages: [{ id: 'denied-reply', from: 'api', to: 'web', label: 'Receipt', within }],
    }, repeatedScene, repeatedLines);
    assert.equal(model.plantuml.events[4].edge, 'denied-reply', JSON.stringify(within));
    assert.equal(model.plantuml.events[2].edge, undefined, JSON.stringify(within));
  }

  // "alt allowed" matches the first arm only and NEVER matches inside "else denied".
  const allowedOnly = compile({
    ...spec,
    messages: [{ id: 'allowed-reply', from: 'api', to: 'web', label: 'Receipt', within: 'alt allowed' }],
  }, repeatedScene, repeatedLines);
  assert.equal(allowedOnly.model.plantuml.events[2].edge, 'allowed-reply');
  assert.equal(allowedOnly.model.plantuml.events[4].edge, undefined);
  assert.throws(() => compile({
    ...spec,
    messages: [{ id: 'wrong-arm', from: 'api', to: 'web', label: 'Rejected', within: 'alt allowed' }],
  }), diagnostic('PLANTUML_MISSING'));

  // relations array works alongside messages on sequences; duplicate IDs across both fail.
  const combined = compile({
    ...spec,
    messages: [{ id: 'send', from: 'web', to: 'api', label: 'Submit', summary: 'Submit order' }],
    relations: [{
      id: 'reply', from: 'api', to: 'web', within: 'else denied', occurrence: 1,
      summary: 'Denied reply', kindLabel: 'Response', statusLabel: 'Error', breadcrumb: ['Orders', 'Denied'],
    }],
  });
  assert.deepEqual(combined.model.edges.map(edge => [edge.id, edge.label]), [['send', 'Submit'], ['reply', 'Rejected']]);
  assert.equal(combined.model.edges[1].body, 'Denied reply');
  assert.throws(() => compile({
    ...spec,
    messages: [{ id: 'dup', from: 'web', to: 'api', label: 'Submit' }],
    relations: [{ id: 'dup', from: 'api', to: 'web', label: 'Receipt' }],
  }), diagnostic('PLANTUML_BINDING'));

  // Optional label + 1-based occurrence selection, plus invalid and out-of-range occurrence errors.
  const second = compile({
    ...spec,
    messages: [{ id: 'second-reply', from: 'api', to: 'web', occurrence: 2 }],
  }, repeatedScene, repeatedLines);
  assert.equal(second.model.edges[0].label, 'Receipt');
  assert.equal(second.model.plantuml.events[4].edge, 'second-reply');
  assert.throws(() => compile({
    ...spec,
    messages: [{ id: 'oob', from: 'api', to: 'web', label: 'Receipt', occurrence: 99 }],
  }, repeatedScene, repeatedLines), diagnostic('PLANTUML_MISSING'));
  assert.throws(() => compile({
    ...spec,
    messages: [
      { id: 'first', from: 'api', to: 'web', label: 'Receipt', occurrence: 1 },
      { id: 'again', from: 'api', to: 'web', label: 'Receipt', occurrence: 1 },
    ],
  }, repeatedScene, repeatedLines), diagnostic('PLANTUML_AMBIGUOUS'));
  for (const badOccurrence of [0, -1, 1.5, '1']) {
    assert.throws(() => compile({
      ...spec,
      messages: [{ id: 'bad', from: 'web', to: 'api', label: 'Submit', occurrence: badOccurrence }],
    }), diagnostic('PLANTUML_BINDING'));
  }
  for (const badWithin of ['', '   ', [], [''], [42]]) {
    assert.throws(() => compile({
      ...spec,
      messages: [{ id: 'bad', from: 'web', to: 'api', label: 'Submit', within: badWithin }],
    }), diagnostic('PLANTUML_BINDING'));
  }
  assert.throws(() => compile({
    ...spec,
    messages: [{ id: 'empty-label', from: 'web', to: 'api', label: '' }],
  }), diagnostic('PLANTUML_BINDING'));

  // Companion display metadata validation (summary, kindLabel, statusLabel, breadcrumb).
  for (const badMeta of [
    { summary: 123 },
    { kindLabel: false },
    { statusLabel: [] },
    { breadcrumb: 'Orders' },
    { breadcrumb: ['Orders', ''] },
  ]) {
    assert.throws(() => compile({
      ...spec,
      objects: { api: badMeta },
    }), diagnostic('PLANTUML_BINDING'));
  }
});

test('unique dotted suffix resolves C4/class entities and sequence participants while rejecting collisions and static relations', async () => {
  // Static C4 entity with unique suffix `catalog` -> `shop.catalog`.
  const c4Scene = entities();
  for (const e of c4Scene.elements) {
    if (e.customData.plantuml.name === 'shop.api') e.customData.plantuml.name = 'shop.catalog';
  }
  const c4Lines = ['System_Boundary(shop, "Shop") {', 'Container(catalog, "API", "Node.js")', '}', 'class Order'];
  const bound = compile({
    ...spec,
    objects: { catalog: { summary: 'Product catalog', kindLabel: 'Container', breadcrumb: ['Shop', 'Catalog'] } },
    messages: [],
  }, c4Scene, c4Lines);
  assert.equal(bound.model.nodes[0].id, 'catalog');
  assert.equal(bound.model.nodes[0].body, 'Product catalog');
  const reopened = await loadChainBundle(await saveChainBundle(bound));
  assert.ok(checkSelections(reopened).some(([text, id]) => text === 'API' && id === 'catalog'));

  // Collision: both `catalog` and `shop.catalog` resolve to the same target.
  assert.throws(() => compile({
    ...spec,
    objects: { catalog: {}, 'shop.catalog': {} },
    messages: [],
  }, c4Scene, c4Lines), diagnostic('PLANTUML_AMBIGUOUS'));

  // Non-empty `relations` on static entity/C4/class pages are rejected.
  assert.throws(() => compile({
    ...spec,
    objects: { catalog: {} },
    messages: [],
    relations: [{ id: 'r1', from: 'catalog', to: 'Order', label: 'uses' }],
  }, c4Scene, c4Lines), diagnostic('PLANTUML_BINDING'));

  // Sequence participant with unique dotted suffix `catalog` -> `shop.catalog`, including top-level materials remap.
  const seqScene = sequence();
  for (const e of seqScene.elements) {
    if (e.customData.plantuml.name === 'api') e.customData.plantuml.name = 'shop.catalog';
    if (e.customData.plantuml.from === 'api') e.customData.plantuml.from = 'shop.catalog';
    if (e.customData.plantuml.to === 'api') e.customData.plantuml.to = 'shop.catalog';
  }
  const seqLines = lines.map(line => line.replace(/\bapi\b/gu, 'shop.catalog'));
  const seqDecl = {
    ...spec,
    objects: { catalog: { summary: 'Catalog service' } },
    messages: [{ id: 'send', from: 'web', to: 'catalog', label: 'Submit' }],
    materials: { catalog: ['materials/cat.md'] },
  };
  const boundSeq = bindPlantumlScene(seqDecl, seqScene, seqLines);
  assert.deepEqual(boundSeq.source.materials, { 'shop.catalog': ['materials/cat.md'] });
  const extracted = extractInlineMaterials(boundSeq.source);
  const compiledSeq = compileDrawSceneSource(extracted.source, boundSeq.drawBindings);
  assert.equal(compiledSeq.model.nodes.find(n => n.id === 'shop.catalog').body, 'Catalog service');
  assert.equal(compiledSeq.model.edges[0].to, 'shop.catalog');
  assert.deepEqual(extracted.materials.items['shop.catalog'], ['materials/cat.md']);

  // Reserved keys (__proto__, constructor, prototype) and malformed colliding materials entries are rejected.
  const protoMaterials = JSON.parse('{"__proto__":{"polluted":true},"catalog":["materials/cat.md"]}');
  assert.throws(() => bindPlantumlScene({ ...seqDecl, materials: protoMaterials }, seqScene, seqLines), diagnostic('PLANTUML_BINDING'));
  assert.throws(() => bindPlantumlScene({ ...seqDecl, materials: { items: protoMaterials } }, seqScene, seqLines), diagnostic('PLANTUML_BINDING'));
  assert.throws(() => bindPlantumlScene({
    ...seqDecl,
    materials: { catalog: 'NOT-AN-ARRAY', 'shop.catalog': ['materials/cat.md'] },
  }, seqScene, seqLines), diagnostic('PLANTUML_BINDING'));
  assert.throws(() => bindPlantumlScene({
    ...seqDecl,
    materials: { catalog: [], 'shop.catalog': ['materials/cat.md'] },
  }, seqScene, seqLines), diagnostic('PLANTUML_BINDING'));
  assert.throws(() => bindPlantumlScene({
    ...spec,
    objects: JSON.parse('{"__proto__":{},"api":{}}'),
    messages: [],
  }, seqScene, seqLines), diagnostic('PLANTUML_BINDING'));

  // Class member lines starting with `title` inside `{ ... }` never masquerade as a diagram title.
  const bookScene = entities();
  for (const e of bookScene.elements) {
    if (e.customData.plantuml.name === 'Order') e.customData.plantuml.name = 'Book';
  }
  const untitledClass = bindPlantumlScene(
    { objects: { Book: { summary: 'Catalog record' } }, messages: [] },
    bookScene,
    ['class Book {', '  title : String', '}'],
    { filePath: '/tmp/book-domain.notes.json' },
  );
  assert.equal(untitledClass.source.id, 'book-domain');
  assert.equal(untitledClass.source.title, 'book-domain');
});

test('within preserves case on bare group labels that start with block keywords and JSON source rejects invalid UTF-8', async t => {
  // Group label starting with "Critical" (a block keyword) matches bare string and mixed path forms.
  const groupScene = sequence();
  const groupTab = groupScene.elements.find(e => e.id === 'type');
  groupTab.text = groupTab.originalText = 'Critical path';
  groupScene.elements = groupScene.elements.filter(e => !['guard', 'separator', 'fallback'].includes(e.id) && !e.id.includes('#3'));
  for (const stem of groupScene.elements.filter(e => Array.isArray(e.boundElements))) {
    stem.boundElements = stem.boundElements.filter(ref => ref.id !== 'api->web#3');
  }
  const groupLines = [
    'autonumber', 'participant "Web" as web', 'participant "Orders" as api',
    'group Critical path', 'web -> api : Submit', 'api --> web : Receipt', 'end',
  ];
  for (const within of ['Critical path', 'group Critical path', 'GROUP Critical path', ['Critical path']]) {
    const { model } = compile({
      ...spec,
      messages: [{ id: 'send', from: 'web', to: 'api', label: 'Submit', within }],
    }, groupScene, groupLines);
    assert.equal(model.plantuml.events[1].edge, 'send', JSON.stringify(within));
  }

  // Nested group + alt path with capitalized keyword-prefixed bare group label.
  const nestedScene = sequence();
  nestedScene.elements.push(
    element('rectangle', 'outer1', 10, 32, 280, 185, { kind: 'shape', part: 'shape' }),
    element('rectangle', 'outer2', 10, 32, 280, 185, { kind: 'shape', part: 'shape' }),
    element('rectangle', 'outerTab', 10, 32, 90, 18, { kind: 'shape', part: 'shape' }, 'outerTitle'),
  );
  // Insert outer group caption before inner `alt` caption in document order.
  const altIndex = nestedScene.elements.findIndex(e => e.id === 'type');
  nestedScene.elements.splice(altIndex, 0,
    element('text', 'outerCaption', 14, 34, 80, 14, { kind: 'shape', part: 'shape' }, 'outerTitle', 'Critical path'));
  const nestedLines = [
    'autonumber', 'participant "Web" as web', 'participant "Orders" as api',
    'group Critical path', 'alt allowed', 'web -> api : Submit', 'api --> web : Receipt', 'else denied', 'api --> web : Rejected', 'end', 'end',
  ];
  const nestedBound = compile({
    ...spec,
    messages: [{ id: 'send', from: 'web', to: 'api', label: 'Submit', within: ['Critical path', 'alt allowed'] }],
  }, nestedScene, nestedLines);
  assert.equal(nestedBound.model.plantuml.events[2].edge, 'send');

  // Invalid UTF-8 bytes in a .json source fail deterministically with INVALID_UTF8.
  const { root, topic } = await workspace(t);
  const badUtf8 = join(topic, 'bad.notes.json');
  await writeFile(badUtf8, Buffer.from([0x7b, 0x22, 0xff, 0xfe, 0x22, 0x7d]));
  await assert.rejects(
    buildDiagram({ sourcePath: badUtf8, outputDir: join(root, 'out-bad-utf8') }),
    diagnostic('INVALID_UTF8'),
  );
});

test('PlantUML companion bindings accept optional diagramType and reject invalid values or getters', () => {
  const bound = bindPlantumlScene({ ...spec, diagramType: 'sequence' }, sequence(), lines);
  assert.equal(bound.source.diagramType, 'sequence');
  const compiled = compileDrawSceneSource(validateDrawSceneSource(bound.source, bound.drawBindings), bound.drawBindings, { validated: true });
  assert.equal(compiled.diagramType, 'sequence');

  const withUndefined = bindPlantumlScene({ ...spec, diagramType: undefined }, sequence(), lines);
  assert.equal(Object.hasOwn(withUndefined.source, 'diagramType'), false);

  for (const bad of ['', ' sequence', '__proto__', '<bad>', 'a'.repeat(65), null, 5]) {
    assert.throws(
      () => bindPlantumlScene({ ...spec, diagramType: bad }, sequence(), lines),
      error => error.diagnostics?.some(row => row.code === 'INVALID_DIAGRAM_TYPE' && row.path === '/diagramType'),
      String(bad),
    );
  }

  let getterRan = false;
  const withGetter = { ...spec };
  Object.defineProperty(withGetter, 'diagramType', {
    enumerable: true,
    get() {
      getterRan = true;
      return 'sequence';
    },
  });
  assert.throws(
    () => bindPlantumlScene(withGetter, sequence(), lines),
    error => error.diagnostics?.some(row => row.code === 'INVALID_DIAGRAM_TYPE' && row.path === '/diagramType'),
  );
  assert.equal(getterRan, false);
});
