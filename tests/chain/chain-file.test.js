import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { presentationLabels } from '../../src/adapter/cards/labels.js';
import { inspectSavedSemanticScene, projectView } from '../../src/adapter/index.js';
import {
  createBundle,
  createChainBundle,
  loadChainBundle,
  loadChainBundleForRebuild,
  saveChainBundle,
} from '../../src/bundle/index.js';
import { jsonHash } from '../../src/bundle/safety.js';
import { sceneFor } from '../adapter/helpers.js';
import { personFixture } from '../adapter/person-fixture.js';
import { inputFor } from '../bundle/helpers.js';

const readJson = async path => JSON.parse(await readFile(new URL(`../../${path}`, import.meta.url), 'utf8'));

async function contractInput() {
  const [model, chain] = await Promise.all([
    readJson('tests/fixtures/chain/model.json'),
    readJson('tests/fixtures/chain/chain.json'),
  ]);
  model.edges.find(e=>e.id==='message-store').condition='request accepted';
  model.evidence = (await readJson('tests/fixtures/contract/component.json')).evidence;
  model.nodes.find(n=>n.id==='api').evidence=['api-source'];
  const scenes = Object.fromEntries(chain.views.map(view => {
    const projected = projectView(model, chain, view.id);
    return [view.id, sceneFor(projected)];
  }));
  return { model, chain, scenes, assets: {} };
}

test('bundle save and reopen retain the complete long root question', async () => {
  const input = await contractInput();
  const question = 'Full original request without truncation.\n'.repeat(600);
  input.chain.question = question;
  const reopened = await loadChainBundle(await saveChainBundle(input));
  assert.equal(reopened.chain.question, question);
});

async function componentInput() {
  const model = await readJson('tests/fixtures/contract/component.json');
  const chain = {
    schemaVersion: 1,
    question: 'Where do the components belong?',
    rootViewId: 'component-a',
    views: ['component-a', 'component-b'].map((id, index) => ({
      id,
      title: `Component ${index + 1}`,
      question: 'Which owner contains each component?',
      family: 'component',
      nodeIds: model.nodes.map(node => node.id),
      edgeIds: model.edges.map(edge => edge.id),
    })),
    links: [{ fromViewId: 'component-a', trigger: model.nodes[0].id, toViewId: 'component-b' }],
  };
  const scenes = Object.fromEntries(chain.views.map(view => {
    const projected = projectView(model, chain, view.id);
    return [view.id, sceneFor(projected)];
  }));
  const assetBytes = new Uint8Array(await readFile(new URL('../fixtures/contract/assets/request-flow.png', import.meta.url)));
  return { model, chain, scenes, assets: { 'request-flow': assetBytes } };
}

function iconFamilyInput() {
  const model = personFixture();
  const views = ['glyph-overview', 'glyph-detail'].map((id, index) => ({
    id,
    title: `Glyph family ${index + 1}`,
    question: 'Do all admitted C4 icon families retain their topology?',
    family: 'semantic',
    nodeIds: model.nodes.map(node => node.id),
    edgeIds: model.edges.map(edge => edge.id),
  }));
  const chain = {
    schemaVersion: 1,
    question: 'Do saved C4 icon families remain semantically admissible?',
    rootViewId: views[0].id,
    views,
    links: [{ fromViewId: views[0].id, trigger: model.nodes[0].id, toViewId: views[1].id }],
  };
  const scenes = Object.fromEntries(views.map(view => [view.id, sceneFor(projectView(model, chain, view.id))]));
  return { model, chain, scenes, assets: {} };
}

const mapped = (scene, kind, id, role) => scene.elements.find(element => {
  const mapping = element.customData?.locusMap;
  return mapping?.kind === kind && mapping.semanticId === id && mapping.role === role;
});

async function forgedScene(mutate, viewId = 'support-map') {
  const bundle = structuredClone(await createChainBundle(await contractInput()));
  mutate(bundle.scenes[viewId]);
  bundle.manifest.scenes.find(entry => entry.viewId === viewId).sha256 = await jsonHash(bundle.scenes[viewId]);
  return JSON.stringify(bundle);
}

const rejectsDiagnostic = code => error => error?.code === 'SEMANTIC_DRIFT'
  && error.diagnostics?.some(diagnostic => diagnostic.code === code);

test('bundle v3 roundtrips the complete contract chain and every saved view scene', async () => {
  const input = await contractInput();
  const serialized = await saveChainBundle(input);
  const loaded = await loadChainBundle(serialized);
  assert.equal(loaded.bundle.manifest.version, 3);
  assert.equal(loaded.bundle.manifest.semanticMappingVersion, 1);
  assert.deepEqual(loaded.model, loaded.bundle.model);
  assert.deepEqual(loaded.chain, input.chain);
  assert.deepEqual(Object.keys(loaded.scenes), input.chain.views.map(view => view.id));
  assert.equal(await saveChainBundle(loaded), serialized);
});

test('first save and open reject corrupted topology for every C4 icon family', async () => {
  const input = iconFamilyInput();
  const serialized = await saveChainBundle(input);
  assert.equal((await loadChainBundle(serialized)).chain.rootViewId, input.chain.rootViewId);
  const cases = [
    ['person', 'operator', icon => { icon.width += 4; }],
    ['software-system', 'external', icon => { icon.x += 4; }],
    ['container', 'app', icon => { icon.height -= 4; }],
    ['component', 'component', icon => { icon.width += 4; }],
    ['data-store', 'store', icon => { icon.points = [[0, 0], [icon.width, icon.height]]; }],
    ['artifact', 'artifact', icon => { icon.points = [[0, 0], [icon.width, icon.height]]; }],
  ];
  for (const [family, nodeId, corrupt] of cases) {
    const changed = structuredClone(input);
    corrupt(mapped(changed.scenes['glyph-overview'], 'node', nodeId, 'icon-body'));
    await assert.rejects(saveChainBundle(changed), rejectsDiagnostic('ICON_GEOMETRY_CHANGED'), `${family} save`);

    const forged = JSON.parse(serialized);
    corrupt(mapped(forged.scenes['glyph-overview'], 'node', nodeId, 'icon-body'));
    forged.manifest.scenes.find(entry => entry.viewId === 'glyph-overview').sha256 = await jsonHash(forged.scenes['glyph-overview']);
    await assert.rejects(loadChainBundle(JSON.stringify(forged)), rejectsDiagnostic('ICON_GEOMETRY_CHANGED'), `${family} open`);
  }
});

test('a chain file whose embedded model uses retired explained-v3 is refused by name', async () => {
  const bundle = structuredClone(await createChainBundle(await contractInput()));
  for (const node of bundle.model.nodes) node.technical.presentation = 'explained-v3';
  bundle.manifest.model.sha256 = await jsonHash(bundle.model);
  await assert.rejects(loadChainBundle(JSON.stringify(bundle)), error => error.code === 'INVALID_MODEL'
    && error.diagnostics?.some(item => item.code === 'RETIRED_PRESENTATION'
      && item.message.includes('explained-v3 is retired; re-author the model with explained-v4')));
});

test('saved scenes remain admissible across different coordinates, uniform sizes, routes and hypothetical layout spacing', async () => {
  const input = await contractInput();
  const beforeLayoutChange = await saveChainBundle(input);
  const hypotheticalCurrentPresentation = structuredClone(input.scenes);
  for (const [viewId, scene] of Object.entries(hypotheticalCurrentPresentation)) {
    const scale = 1.25;
    for (const element of scene.elements) {
      element.x = element.x * scale + 211;
      element.y = element.y * scale + 97;
      element.width *= scale;
      element.height *= scale;
      if (element.type === 'text') element.fontSize *= scale;
      if (element.points) element.points = element.points.map(([x, y]) => [x * scale, y * scale]);
    }
    const projected = projectView(input.model, input.chain, viewId);
    assert.equal(inspectSavedSemanticScene(projected, scene).valid, true, `${viewId} changed presentation should remain semantic`);
  }
  assert.notDeepEqual(hypotheticalCurrentPresentation, input.scenes, 'the regression must exercise different presentation output');
  const reopened = await loadChainBundle(beforeLayoutChange);
  assert.deepEqual(reopened.scenes, JSON.parse(beforeLayoutChange).scenes, 'opening keeps the saved geometry instead of rebuilding it');
});

test('node labels, relation bindings, conditions, evidence mappings, duplicates and unknown mappings fail closed', async () => {
  await assert.rejects(loadChainBundle(await forgedScene(scene => {
    const label = mapped(scene, 'node', 'api', 'name');
    label.text = label.originalText = 'Tampered editor';
  })), rejectsDiagnostic('NODE_LABEL_CHANGED'));

  await assert.rejects(loadChainBundle(await forgedScene(scene => {
    const arrow = mapped(scene, 'edge', 'contains-api', 'arrow');
    arrow.endBinding.elementId = arrow.startBinding.elementId;
  })), rejectsDiagnostic('EDGE_BINDING_CHANGED'));

  await assert.rejects(loadChainBundle(await forgedScene(scene => {
    const shape = mapped(scene, 'node', 'api', 'shape');
    shape.customData.locusMap.semanticId = 'not-in-this-view';
  })), rejectsDiagnostic('UNKNOWN_MAPPING'));

  await assert.rejects(loadChainBundle(await forgedScene(scene => {
    const shape = mapped(scene, 'node', 'api', 'shape');
    scene.elements.push({ ...structuredClone(shape), id: 'duplicate-api' });
  })), rejectsDiagnostic('DUPLICATE_MAPPING'));

  await assert.rejects(loadChainBundle(await forgedScene(scene => {
    const label = mapped(scene, 'node', 'api', 'name');
    scene.elements.push({ ...structuredClone(label), id: 'scene-evidence', customData: { locusMap: {
      ...label.customData.locusMap, role: 'evidence',
    } } });
  })), rejectsDiagnostic('UNKNOWN_MAPPING'));

  await assert.rejects(loadChainBundle(await forgedScene(scene => {
    const label = mapped(scene, 'edge', 'message-store', 'label');
    label.text = label.originalText = label.originalText.slice(0, label.originalText.indexOf('[')) + '[another condition]';
  }, 'request-sequence')), rejectsDiagnostic('CONDITION_CHANGED'));

  await assert.rejects(loadChainBundle(await forgedScene(scene => {
    mapped(scene, 'node', 'api', 'shape').type = 'ellipse';
  })), rejectsDiagnostic('NODE_TYPE_CHANGED'));

  await assert.rejects(loadChainBundle(await forgedScene(scene => {
    const name = mapped(scene, 'node', 'api', 'name');
    name.x += 10_000;
    name.groupIds = [];
  })), rejectsDiagnostic('NODE_GROUP_CHANGED'));

  await assert.rejects(loadChainBundle(await forgedScene(scene => {
    const shape = mapped(scene, 'node', 'api', 'shape');
    scene.elements.push({ ...structuredClone(shape), id: 'semantic-lifeline', customData: { locusMap: {
      ...shape.customData.locusMap, role: 'lifeline',
    } } });
  })), rejectsDiagnostic('UNKNOWN_MAPPING'));

  await assert.rejects(loadChainBundle(await forgedScene(scene => {
    mapped(scene, 'edge', 'contains-api', 'arrow').endArrowhead = 'triangle';
  })), rejectsDiagnostic('RELATION_SYMBOL_CHANGED'));

  await assert.rejects(loadChainBundle(await forgedScene(scene => {
    const arrow = mapped(scene, 'edge', 'contains-api', 'arrow');
    const fake = structuredClone(mapped(scene, 'edge', 'contains-api', 'label'));
    fake.id = 'fake-bound-evidence';
    fake.text = fake.originalText = 'Fake evidence';
    delete fake.customData;
    scene.elements.push(fake);
    arrow.boundElements.push({ id: fake.id, type: 'text' });
  })), rejectsDiagnostic('UNSUPPORTED_SEMANTIC_ELEMENT'));

  await assert.rejects(loadChainBundle(await forgedScene(scene => {
    const original = mapped(scene, 'edge', 'contains-api', 'arrow');
    const extra = structuredClone(original);
    extra.id = 'unmapped-canonical-looking-arrow';
    extra.boundElements = [];
    delete extra.customData;
    scene.elements.push(extra);
    for (const endpointId of [extra.startBinding.elementId, extra.endBinding.elementId]) {
      scene.elements.find(element => element.id === endpointId).boundElements.push({ id: extra.id, type: 'arrow' });
    }
  })), rejectsDiagnostic('UNSUPPORTED_SEMANTIC_ELEMENT'));

  await assert.rejects(loadChainBundle(await forgedScene(scene => {
    const extra = structuredClone(mapped(scene, 'node', 'api', 'shape'));
    extra.id = 'unmapped-rectangle';
    extra.groupIds = [];
    extra.boundElements = [];
    delete extra.customData;
    scene.elements.push(extra);
  })), rejectsDiagnostic('UNSUPPORTED_SEMANTIC_ELEMENT'));
});

test('target arrowhead, component containment and sequence order fail closed with distinct diagnostics', async () => {
  await assert.rejects(loadChainBundle(await forgedScene(scene => {
    const arrow = mapped(scene, 'edge', 'contains-api', 'arrow');
    arrow.startArrowhead = 'arrow';
  })), rejectsDiagnostic('EDGE_DIRECTION_CHANGED'));

  await assert.rejects(loadChainBundle(await forgedScene(scene => {
    const first = mapped(scene, 'edge', 'message-api', 'arrow');
    const second = mapped(scene, 'edge', 'message-store', 'arrow');
    second.y = first.y - 10;
  }, 'request-sequence')), rejectsDiagnostic('SEQUENCE_ORDER_CHANGED'));

  const input = await componentInput();
  const bundle = structuredClone(await createChainBundle(input));
  const child = mapped(bundle.scenes['component-a'], 'node', 'api', 'shape');
  child.x += 10_000;
  bundle.manifest.scenes[0].sha256 = await jsonHash(bundle.scenes['component-a']);
  await assert.rejects(loadChainBundle(JSON.stringify(bundle)), rejectsDiagnostic('CONTAINMENT_CHANGED'));
});

test('live edit admission checks family glyph topology before and after a baseline is installed', async () => {
  const input = await contractInput();
  const projected = projectView(input.model, input.chain, input.chain.rootViewId);
  const baseline = input.scenes[input.chain.rootViewId];

  const changedGlyph = structuredClone(baseline);
  mapped(changedGlyph, 'node', 'api', 'icon-body').x += 20;
  assert(inspectSavedSemanticScene(projected, changedGlyph).diagnostics
    .some(diagnostic => diagnostic.code === 'ICON_GEOMETRY_CHANGED'));
  assert(inspectSavedSemanticScene(projected, changedGlyph, { baselineScene: baseline }).diagnostics
    .some(diagnostic => diagnostic.code === 'ICON_GEOMETRY_CHANGED'));

  const changedHierarchy = structuredClone(baseline);
  const type = mapped(changedHierarchy, 'node', 'api', 'type');
  const name = mapped(changedHierarchy, 'node', 'api', 'name');
  [type.y, name.y] = [name.y, type.y];
  assert(inspectSavedSemanticScene(projected, changedHierarchy, { baselineScene: baseline }).diagnostics
    .some(diagnostic => diagnostic.code === 'NATIVE_ANATOMY_CHANGED'));
});

test('a decision with technology saves and reopens with its secondary type tier', async () => {
  const model = await readJson('tests/fixtures/contract/decision.json');
  const decision = model.nodes.find(n=>n.kind==='decision');
  decision.technical.technology = 'JavaScript';
  decision.technical.language = 'ru';
  const expectedType = `[${presentationLabels('ru').types.Decision} · JavaScript]`;
  assert.match(expectedType, /\p{Script=Cyrillic}/u);
  const chain={schemaVersion:2,rootViewId:'choice',question:'Outcome conditions',views:[{id:'choice',title:'Condition',question:'Which outcome is selected?',family:'decision',maxNodes:model.nodes.length,nodeIds:model.nodes.map(n=>n.id),edgeIds:model.edges.map(e=>e.id)}],links:[]};
  const scenes={choice:sceneFor(projectView(model,chain,'choice'))};
  assert.equal(mapped(scenes.choice,'node',decision.id,'type').text,expectedType);
  const loaded=await loadChainBundle(await saveChainBundle({model,chain,scenes}));
  assert.equal(loaded.model.nodes.find(n=>n.id===decision.id).technical.technology,'JavaScript');
  assert.equal(mapped(loaded.scenes.choice,'node',decision.id,'type').text,expectedType);
});

test('live edit admission preserves admitted guides and portable save refuses live-only drift', async () => {
  const input = await contractInput();
  const viewId = input.chain.rootViewId;
  const projected = projectView(input.model, input.chain, viewId);
  const baseline = input.scenes[viewId];
  const guide = baseline.elements.find(element => element.id.endsWith(':title'));

  for (const mutate of [
    scene => { scene.elements.find(element => element.id === guide.id).isDeleted = true; },
    scene => { const item = scene.elements.find(element => element.id === guide.id); item.text = item.originalText = 'Rewritten guide'; },
    scene => { const item = scene.elements.find(element => element.id === guide.id); item.containerId = mapped(scene, 'edge', 'contains-api', 'arrow').id; },
  ]) {
    const changed = structuredClone(baseline);
    mutate(changed);
    assert.equal(inspectSavedSemanticScene(projected, changed, { baselineScene: baseline }).valid, false);
  }

  const changedGlyph = structuredClone(baseline);
  mapped(changedGlyph, 'node', 'api', 'icon-body').x += 20;
  await assert.rejects(createChainBundle({
    ...input,
    scenes: { ...input.scenes, [viewId]: changedGlyph },
    baselineScenes: input.scenes,
  }), rejectsDiagnostic('ICON_GEOMETRY_CHANGED'));

  const movedNode = structuredClone(baseline);
  for (const element of movedNode.elements) {
    const mapping = element.customData?.locusMap;
    if (mapping?.kind === 'node' && mapping.semanticId === 'api') element.x += 77;
  }
  assert.equal(inspectSavedSemanticScene(projected, movedNode, { baselineScene: baseline }).valid, true);
  await createChainBundle({
    ...input,
    scenes: { ...input.scenes, [viewId]: movedNode },
    baselineScenes: input.scenes,
  });
});

test('chain save snapshots model, chain, scenes and asset bytes before asynchronous admission', async () => {
  const input = await componentInput();
  const original = {
    title: input.model.title,
    question: input.chain.question,
    x: mapped(input.scenes['component-a'], 'node', 'api', 'shape').x,
    firstAssetByte: input.assets['request-flow'][0],
  };
  const pending = createChainBundle(input);
  input.model.title = 'Caller mutation after save began';
  input.chain.question = 'Caller mutation after save began?';
  mapped(input.scenes['component-a'], 'node', 'api', 'shape').x = 857;
  input.assets['request-flow'].fill(0);
  const loaded = await loadChainBundle(JSON.stringify(await pending));
  assert.equal(loaded.model.title, original.title);
  assert.equal(loaded.chain.question, original.question);
  assert.equal(mapped(loaded.scenes['component-a'], 'node', 'api', 'shape').x, original.x);
  assert.equal(loaded.assets.get('request-flow').bytes[0], original.firstAssetByte);
});

test('manifest corruption fails before semantic admission', async () => {
  const bundle = structuredClone(await createChainBundle(await contractInput()));
  mapped(bundle.scenes['support-map'], 'node', 'api', 'name').text = 'Corrupt bytes';
  await assert.rejects(loadChainBundle(JSON.stringify(bundle)), error => error?.code === 'INTEGRITY_MISMATCH');
});

test('a rehashed model still refuses an unknown evidence reference', async () => {
  const bundle = structuredClone(await createChainBundle(await contractInput()));
  bundle.model.nodes.find(node => node.id === 'api').evidence.push('unknown-evidence');
  bundle.manifest.model.sha256 = await jsonHash(bundle.model);
  await assert.rejects(loadChainBundle(JSON.stringify(bundle)), error => error?.code === 'INVALID_MODEL'
    && error.diagnostics?.some(diagnostic => diagnostic.code === 'BROKEN_REFERENCE'));
});

test('a rehashed model still refuses an unknown edge status', async () => {
  const bundle = structuredClone(await createChainBundle(await contractInput()));
  bundle.model.edges.find(edge => edge.id === 'contains-api').status = 'reviewed';
  bundle.manifest.model.sha256 = await jsonHash(bundle.model);
  await assert.rejects(loadChainBundle(JSON.stringify(bundle)), error => error?.code === 'INVALID_MODEL'
    && error.diagnostics?.some(diagnostic => diagnostic.code === 'INVALID_VALUE'));
});

test('a contract-valid rehashed body and evidence note open as a different semantic document', async () => {
  const bundle = structuredClone(await createChainBundle(await contractInput()));
  const body = 'A different contract-valid explanation embedded in this chain file.';
  const note = 'A different contract-valid evidence note embedded in this chain file.';
  bundle.model.nodes.find(node => node.id === 'api').body = body;
  bundle.model.evidence['api-source'].note = note;
  bundle.manifest.model.sha256 = await jsonHash(bundle.model);
  const loaded = await loadChainBundle(JSON.stringify(bundle));
  assert.equal(loaded.model.nodes.find(node => node.id === 'api').body, body);
  assert.equal(loaded.model.evidence['api-source'].note, note);
});

test('bundle v1, v2 and unknown formats are refused with detected format and version', async () => {
  const legacy = await createBundle(await inputFor('semantic'));
  for (const candidate of [
    JSON.stringify(legacy),
    JSON.stringify({ manifest: { format: 'locus-map', version: 2 } }),
    JSON.stringify({ manifest: { format: 'other-map', version: 91 } }),
  ]) {
    await assert.rejects(loadChainBundle(candidate), error => error?.code === 'UNSUPPORTED_VERSION'
      && /format/u.test(error.message) && /version/u.test(error.message)
      && (error.message.includes('1') || error.message.includes('2') || error.message.includes('91')));
  }
});

test('unsupported semantic-mapping version offers an explicit rebuild that produces a valid current file', async () => {
  const bundle = structuredClone(await createChainBundle(await contractInput()));
  bundle.manifest.semanticMappingVersion = 99;
  const unsupported = JSON.stringify(bundle);
  await assert.rejects(loadChainBundle(unsupported), error => error?.code === 'UNSUPPORTED_MAPPING_VERSION'
    && error.rebuildAvailable === true && /manual layout edits will be lost/iu.test(error.message));
  const source = await loadChainBundleForRebuild(unsupported);
  const scenes = Object.fromEntries(source.chain.views.map(view => {
    const projected = projectView(source.model, source.chain, view.id);
    return [view.id, sceneFor(projected)];
  }));
  const rebuilt = await saveChainBundle({ model: source.model, chain: source.chain, scenes, assets: source.assets });
  const reopened = await loadChainBundle(rebuilt);
  assert.equal(reopened.semanticMappingVersion, 1);
  assert.equal(reopened.chain.question, source.chain.question);
});

function contextChainInput() {
  const model = { schemaVersion: 2, id: 'context', title: 'Context', description: 'Canonical source context', presentationProfile: 'archimate-application-v1',
    nodes: [{ id: 'app', label: 'App', body: 'Application context', kind: 'component', status: 'current', evidence: [], technical: { presentation: 'explained-v4', type: 'Component', responsibility: 'Serves requests' }, notation: { type: 'application-component' } }],
    edges: [], assets: {}, evidence: {}, layout: { family: 'semantic', positions: { app: { x: 0, y: 0 } } } };
  const chain = { schemaVersion: 3, question: 'Context?', rootViewId: 'view', views: [{ id: 'view', title: 'View', question: 'Which application?', family: 'semantic', presentationProfile: model.presentationProfile, maxNodes: 1, nodeIds: ['app'], edgeIds: [], layout: model.layout.positions ? { positions: model.layout.positions } : {} }], links: [] };
  const projected = projectView(model, chain, 'view');
  // Short legacy composed input produces the pre-fix native scope. This is the
  // existing synthetic conversion double, not official rendering evidence.
  const scene = sceneFor({ ...projected, description: 'Which application?\nCanonical source context' });
  return { model, chain, scenes: { view: scene }, assets: {} };
}

test('ArchiMate chain retains canonical context, view question and saved native geometry', async () => {
  const input = contextChainInput(), before = structuredClone(input);
  const loaded = await loadChainBundle(await saveChainBundle(input));
  assert.deepEqual(loaded.model, before.model);
  assert.deepEqual(loaded.chain, before.chain);
  assert.deepEqual(loaded.scenes.view, sanitizeChainScene(before.scenes.view));
  const projected = projectView(loaded.model, loaded.chain, 'view');
  assert.equal(projected.description, 'Which application?');
  assert.equal(loaded.scenes.view.elements.find(e => e.id.endsWith(':scope')).originalText, 'Which application?\nCanonical source context');
  assert.equal(inspectSavedSemanticScene(projected, loaded.scenes.view, { sourceDescription: loaded.model.description }).valid, true);
  const changed = structuredClone(input);
  const scope = changed.scenes.view.elements.find(e => e.id.endsWith(':scope'));
  scope.text = scope.originalText = 'Other context';
  await assert.rejects(saveChainBundle(changed), { code: 'SEMANTIC_DRIFT' });
});

import { sanitizeChainScene } from '../../src/bundle/scene.js';

test('one-diagram bundle saves and reopens without a dummy scene', async () => {
  const input = await componentInput();
  input.chain.views = input.chain.views.slice(0, 1);
  input.chain.links = [];
  input.scenes = { [input.chain.rootViewId]: input.scenes[input.chain.rootViewId] };
  const saved = await saveChainBundle(input);
  const restored = await loadChainBundle(saved);
  assert.equal(restored.chain.views.length, 1);
  assert.deepEqual(restored.chain.links, []);
  assert.equal(Object.keys(restored.scenes).length, 1);
  const broken = JSON.parse(saved);
  broken.manifest.scenes = [];
  await assert.rejects(loadChainBundle(JSON.stringify(broken)), { code: 'INVALID_MANIFEST' });
});
