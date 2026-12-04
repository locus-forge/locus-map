import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';
import { admitCueModel, inspectSemanticDrift, projectView } from '../../src/adapter/index.js';
import {
  createBundle,
  createChainBundle,
  loadBundle,
  loadChainBundle,
  saveBundle,
  saveChainBundle,
  sanitizeScene,
} from '../../src/bundle/index.js';
import { exportSceneBlob } from '../../src/bundle/browser.js';
import { canonicalJson, jsonHash } from '../../src/bundle/safety.js';
import { parseAndValidate } from '../../src/contract/index.js';
import { sceneFor } from '../adapter/helpers.js';
import { baseModel, cueSceneFor, renewedModel } from '../adapter/fixtures/edge-cues/helpers.js';
import { inputFor } from '../bundle/helpers.js';

register('./fixtures/excalidraw-serializer-loader.mjs', import.meta.url);

const families = ['semantic', 'decision', 'component', 'sequence'];
const formats = ['bundle-v1', 'chain-v3'];

const mapping = element => element.customData?.locusMap;
const mapped = (scene, kind, role, semanticId) => scene.elements.find(element => {
  const value = mapping(element);
  return value?.kind === kind && value.role === role && (semanticId === undefined || value.semanticId === semanticId);
});
const mappedNodeIds = scene => [...new Set(scene.elements.map(mapping)
  .filter(value => value?.kind === 'node').map(value => value.semanticId))];
const cardNodeId = scene => mappedNodeIds(scene).find(id => mapped(scene, 'node', 'type', id)
  && mapped(scene, 'node', 'icon-body', id));
const edgeWithAuthoredSpace = scene => scene.elements.find(element => mapping(element)?.kind === 'edge'
  && mapping(element).role === 'label' && element.originalText.includes(' '));
const relationSample = scene => scene.elements.find(element => !mapping(element)
  && element.type === 'arrow' && element.id.endsWith(':sample'));
const sampleLabel = (scene, sample) => scene.elements.find(element => element.id === sample.id.replace(/:sample$/u, ':label'));
const guideKey = scene => scene.elements.find(element => !mapping(element)
  && element.type === 'text' && element.id.endsWith(':key'));

const edgeTextCode = Object.freeze({
  semantic: 'EDGE_LABEL_CHANGED',
  decision: 'CONDITION_CHANGED',
  component: 'CONDITION_CHANGED',
  sequence: 'EDGE_LABEL_CHANGED',
});

// Expectations are recorded source data. They were derived once from the
// ce6cada behavior and the accepted stricter-corruption decisions; the
// test never reads Git history.
const cases = [
  { id: 'canonical-id', code: 'IDENTITY_CHANGED', mutate(scene) { mapped(scene, 'node', 'shape').id += ':changed'; } },
  { id: 'duplicate-id', code: 'DUPLICATE_ELEMENT_ID', mutate(scene) { scene.elements.push(structuredClone(mapped(scene, 'node', 'shape'))); } },
  { id: 'element-type', code: 'NODE_TYPE_CHANGED', mutate(scene) {
    const element = mapped(scene, 'node', 'shape', cardNodeId(scene));
    element.type = element.type === 'rectangle' ? 'ellipse' : 'rectangle';
  } },
  { id: 'card-authored-text', code: 'NODE_RESPONSIBILITY_CHANGED', mutate(scene) {
    const element = mapped(scene, 'node', 'responsibility', cardNodeId(scene));
    element.originalText = element.originalText.replace(' ', '\n');
  } },
  { id: 'card-authored-text-missing', code: 'NODE_RESPONSIBILITY_CHANGED', persistenceCode: 'INVALID_SCENE', mutate(scene) {
    delete mapped(scene, 'node', 'responsibility', cardNodeId(scene)).originalText;
  } },
  { id: 'card-visible-text', code: 'NODE_RESPONSIBILITY_CHANGED', mutate(scene) {
    mapped(scene, 'node', 'responsibility', cardNodeId(scene)).text += ' changed';
  } },
  { id: 'edge-authored-text', code: family => edgeTextCode[family], mutate(scene) {
    const element = edgeWithAuthoredSpace(scene);
    element.originalText = element.originalText.replace(' ', '\n');
  } },
  { id: 'edge-visible-text', code: family => edgeTextCode[family], mutate(scene) {
    edgeWithAuthoredSpace(scene).text += ' changed';
  } },
  { id: 'legend-authored-text', code: 'GUIDE_TEXT_CHANGED', mutate(scene) {
    const element = guideKey(scene);
    element.originalText = element.originalText.replace(' ', '\n');
  } },
  { id: 'legend-visible-text', code: 'GUIDE_TEXT_CHANGED', mutate(scene) { guideKey(scene).text += ' changed'; } },
  { id: 'legend-arrow-label-scale', code: 'GUIDE_ASSOCIATION_CHANGED', mutate(scene) {
    const sample = relationSample(scene), label = sampleLabel(scene, sample);
    for (const element of [sample, label]) {
      for (const key of ['x', 'y', 'width', 'height']) element[key] *= 2;
      if (element.points) element.points = element.points.map(point => point.map(value => value * 2));
    }
  } },
  { id: 'legend-arrow-points-missing', code: 'INVALID_SCENE', mutate(scene) { delete relationSample(scene).points; } },
  { id: 'legend-arrow-points-empty', code: 'INVALID_SCENE', mutate(scene) { relationSample(scene).points = []; } },
  { id: 'legend-arrow-points-single', code: 'INVALID_SCENE', mutate(scene) { relationSample(scene).points = [[0, 0]]; } },
  { id: 'legend-arrow-points-moved', code: 'GUIDE_SYMBOL_CHANGED', mutate(scene) {
    relationSample(scene).points[1][0] += 3;
  } },
  { id: 'legend-arrow-points-extra', code: 'GUIDE_SYMBOL_CHANGED', mutate(scene) {
    const sample = relationSample(scene);
    sample.points.splice(1, 0, [sample.points[1][0] / 2, sample.points[1][1] / 2]);
  } },
  { id: 'legend-arrow-route-scale-mismatch', code: 'GUIDE_ASSOCIATION_CHANGED', mutate(scene) {
    const sample = relationSample(scene), label = sampleLabel(scene, sample);
    sample.width *= 2;
    sample.points = sample.points.map(point => point.map(value => value * 2));
    label.x += 12.5;
  } },
  { id: 'legend-arrow-route-unsupported-width', code: 'GUIDE_ASSOCIATION_CHANGED', mutate(scene) {
    const sample = relationSample(scene);
    sample.width += 1;
    sample.points[1][0] += 1;
  } },
  { id: 'legend-symbol', code: 'GUIDE_SYMBOL_CHANGED', mutate(scene) { relationSample(scene).endArrowhead = 'bar'; } },
  { id: 'legend-label-position', code: 'GUIDE_ASSOCIATION_CHANGED', mutate(scene) {
    const sample = relationSample(scene);
    sampleLabel(scene, sample).x += 20;
  } },
  { id: 'legend-label-angle', code: 'GUIDE_ASSOCIATION_CHANGED', mutate(scene) {
    const sample = relationSample(scene);
    sampleLabel(scene, sample).angle = Math.PI / 4;
  } },
  { id: 'card-tier-order', code: 'NATIVE_ANATOMY_CHANGED', mutate(scene) {
    const id = cardNodeId(scene), type = mapped(scene, 'node', 'type', id), name = mapped(scene, 'node', 'name', id);
    [type.y, name.y] = [name.y, type.y];
  } },
  { id: 'card-text-hierarchy', code: 'NATIVE_ANATOMY_CHANGED', mutate(scene) {
    const id = cardNodeId(scene);
    mapped(scene, 'node', 'name', id).fontSize = mapped(scene, 'node', 'type', id).fontSize;
  } },
  { id: 'card-text-ownership', code: 'TEXT_OWNERSHIP_CHANGED', mutate(scene) {
    mapped(scene, 'node', 'responsibility', cardNodeId(scene)).x += 10_000;
  } },
  { id: 'glyph-size', code: 'ICON_GEOMETRY_CHANGED', mutate(scene) {
    mapped(scene, 'node', 'icon-body', cardNodeId(scene)).width += 4;
  } },
  { id: 'glyph-shape', code: 'NODE_TYPE_CHANGED', mutate(scene) {
    const element = mapped(scene, 'node', 'icon-body', cardNodeId(scene));
    element.type = element.type === 'rectangle' ? 'ellipse' : 'rectangle';
    // A coherent forged file must reach semantic admission, without leftover
    // linear-only fields when a native line is replaced with a rectangle.
    scene.elements = sanitizeScene(scene).elements;
  } },
  { id: 'glyph-position', code: 'ICON_GEOMETRY_CHANGED', mutate(scene) {
    mapped(scene, 'node', 'icon-body', cardNodeId(scene)).x += 4;
  } },
  { id: 'route-points', code: 'INVALID_GEOMETRY', mutate(scene) { mapped(scene, 'edge', 'arrow').points = [[0, 0]]; } },
  { id: 'route-swapped-ends', code: 'EDGE_BINDING_CHANGED', mutate(scene) {
    const arrow = mapped(scene, 'edge', 'arrow');
    [arrow.startBinding, arrow.endBinding] = [arrow.endBinding, arrow.startBinding];
  } },
  { id: 'route-missing-back-binding', code: 'EDGE_BINDING_CHANGED', mutate(scene) {
    const arrow = mapped(scene, 'edge', 'arrow');
    const endpoint = scene.elements.find(element => element.id === arrow.startBinding.elementId);
    endpoint.boundElements = endpoint.boundElements.filter(item => item.id !== arrow.id);
  } },
  { id: 'route-direction', code: 'EDGE_DIRECTION_CHANGED', mutate(scene) { mapped(scene, 'edge', 'arrow').startArrowhead = 'arrow'; } },
  { id: 'label-detached', code: 'EDGE_LABEL_BINDING_CHANGED', mutate(scene) { mapped(scene, 'edge', 'label').containerId = null; } },
  { id: 'label-extra-binding', code: 'EDGE_LABEL_BINDING_CHANGED', mutate(scene) {
    mapped(scene, 'edge', 'arrow').boundElements.push({ id: mapped(scene, 'node', 'name').id, type: 'text' });
  } },
  { id: 'group-lost', code: 'NODE_GROUP_CHANGED', mutate(scene) {
    mapped(scene, 'node', 'responsibility', cardNodeId(scene)).groupIds = [];
  } },
  { id: 'group-foreign-member', code: 'NODE_GROUP_CHANGED', mutate(scene) {
    const ids = mappedNodeIds(scene), owner = mapped(scene, 'node', 'shape', ids[0]);
    mapped(scene, 'node', 'responsibility', ids[1]).groupIds.push(owner.groupIds[0]);
  } },
  { id: 'frame-membership', code: 'FRAME_CHANGED', mutate(scene) { mapped(scene, 'node', 'shape').frameId = 'matrix-frame'; } },
  { id: 'frame-element', code: 'FRAME_CHANGED', mutate(scene) {
    scene.elements.push({ id: 'matrix-frame', type: 'frame', x: 0, y: 0, width: 100, height: 100,
      angle: 0, isDeleted: false, groupIds: [], frameId: null, boundElements: [], link: null });
  } },
  { id: 'mapping-model', code: 'UNKNOWN_MAPPING', mutate(scene) { mapping(mapped(scene, 'node', 'shape')).modelId = 'foreign-model'; } },
  { id: 'mapping-semantic-object', code: 'UNKNOWN_MAPPING', mutate(scene) { mapping(mapped(scene, 'node', 'shape')).semanticId = 'foreign-node'; } },
  { id: 'mapping-role', code: 'UNKNOWN_MAPPING', mutate(scene) { mapping(mapped(scene, 'node', 'shape')).role = 'foreign-role'; } },
  { id: 'mapping-version', code: 'UNKNOWN_MAPPING', mutate(scene) { mapping(mapped(scene, 'node', 'shape')).version = 2; } },
  { id: 'missing-card-part', code: 'MISSING_NODE_PART', mutate(scene) {
    const id = cardNodeId(scene), part = mapped(scene, 'node', 'icon-body', id);
    scene.elements.splice(scene.elements.indexOf(part), 1);
  } },
  { id: 'whole-node-move', accepted: true, mutate(scene) {
    const id = cardNodeId(scene);
    for (const element of scene.elements.filter(item => mapping(item)?.kind === 'node' && mapping(item).semanticId === id)) {
      element.x += 12; element.y += 8;
    }
  } },
  { id: 'uniform-card-move', accepted: true, mutate(scene) {
    for (const element of scene.elements.filter(item => mapping(item)?.kind === 'node')) {
      element.x += 30; element.y += 20;
    }
  } },
  { id: 'visible-text-wrap', accepted: true, mutate(scene) {
    const element = mapped(scene, 'node', 'responsibility', cardNodeId(scene));
    element.text = element.text.replace(' ', '\n');
  } },
  { id: 'official-point-normalisation', accepted: true, mutate(scene) {
    const sample = relationSample(scene);
    sample.x += 0.5;
    sample.width -= 1;
    sample.points = [[0, 0], [sample.width, 0]];
  } },
];

function chainFor(model, family) {
  const views = ['a', 'b'].map(suffix => ({
    id: `matrix-${family}-${suffix}`,
    title: `${family} admission ${suffix}`,
    question: `Does saved ${family} admission stay coherent?`,
    family,
    nodeIds: model.nodes.map(node => node.id),
    edgeIds: model.edges.map(edge => edge.id),
  }));
  return {
    schemaVersion: 1,
    question: `Does ${family} admission agree across persistence and viewing?`,
    rootViewId: views[0].id,
    views,
    links: [{ fromViewId: views[0].id, trigger: model.nodes[0].id, toViewId: views[1].id }],
  };
}

async function familyFixture(family) {
  const input = await inputFor(family);
  const model = parseAndValidate(input.model);
  const v1Scene = sceneFor(model);
  const chain = chainFor(model, family);
  const viewId = chain.rootViewId;
  const projected = projectView(model, chain, viewId);
  const scenes = Object.fromEntries(chain.views.map(view => [view.id, sceneFor(projectView(model, chain, view.id))]));
  return {
    model,
    assets: input.assets,
    v1: { scene: v1Scene, bundle: structuredClone(await createBundle({ model, scene: v1Scene, assets: input.assets })) },
    v3: { chain, viewId, projected, scenes, bundle: structuredClone(await createChainBundle({ model, chain, scenes, assets: input.assets })) },
  };
}

test('ce6cada edge compatibility preserves authored newlines without admitting a third form', async () => {
  const input = await inputFor('component');
  const changed = structuredClone(input.model);
  changed.edges[0].label = 'queues work\nfor worker';
  const model = parseAndValidate(changed);
  const current = structuredClone(await createBundle({ model, scene: sceneFor(model), assets: input.assets }));
  const canonical = mapped(current.scene, 'edge', 'label', model.edges[0].id).originalText;
  const legacyScene = structuredClone(current.scene);
  const legacyLabel = mapped(legacyScene, 'edge', 'label', model.edges[0].id);
  legacyLabel.originalText = legacyLabel.text;
  assert.match(legacyLabel.originalText, /\n/u);
  assert.equal(legacyLabel.originalText, canonical, 'native wrapping is now canonical on save');

  assert.deepEqual(inspectSemanticDrift(model, legacyScene), { valid: true, diagnostics: [] }, 'standard view');
  const resaved = JSON.parse(await saveBundle({ model, scene: legacyScene, assets: input.assets }));
  assert.equal(mapped(resaved.scene, 'edge', 'label', model.edges[0].id).originalText, canonical, 'save canonicalizes');
  const forged = structuredClone(current);
  forged.scene = legacyScene;
  forged.manifest.scene.sha256 = await jsonHash(legacyScene);
  await assert.doesNotReject(loadBundle(canonicalJson(forged)), 'open');
  await assert.doesNotReject(exportSceneBlob({ model, scene: legacyScene, assets: input.assets }), 'export');

  const corrupted = structuredClone(legacyScene);
  mapped(corrupted, 'edge', 'label', model.edges[0].id).originalText
    = legacyLabel.originalText.replace('\n', ' \n');
  assert.equal(inspectSemanticDrift(model, corrupted).valid, false, 'third authored form is refused');
  await assert.rejects(saveBundle({ model, scene: corrupted, assets: input.assets }),
    error => hasExpectedFailure(error, 'EDGE_LABEL_CHANGED'));
});

test('ce6cada cue compatibility preserves authored edge-label newlines through every entry point', async () => {
  const source = baseModel();
  source.edges[0].label = 'calls\nbackend';
  const model = await admitCueModel(await renewedModel(source));
  const current = structuredClone(await createBundle({ model, scene: cueSceneFor(model) }));
  const canonical = mapped(current.scene, 'edge', 'label', model.edges[0].id).originalText;
  const legacyScene = structuredClone(current.scene);
  const legacyLabel = mapped(legacyScene, 'edge', 'label', model.edges[0].id);
  legacyLabel.originalText = legacyLabel.text;
  assert.match(legacyLabel.originalText, /\n/u);
  assert.equal(legacyLabel.originalText, canonical, 'native wrapping is now canonical on save');

  assert.deepEqual(inspectSemanticDrift(model, legacyScene), { valid: true, diagnostics: [] }, 'standard view');
  const resaved = JSON.parse(await saveBundle({ model, scene: legacyScene }));
  assert.equal(mapped(resaved.scene, 'edge', 'label', model.edges[0].id).originalText, canonical, 'save canonicalizes');
  const forged = structuredClone(current);
  forged.scene = legacyScene;
  forged.manifest.scene.sha256 = await jsonHash(legacyScene);
  await assert.doesNotReject(loadBundle(canonicalJson(forged)), 'open');
  await assert.doesNotReject(exportSceneBlob({ model, scene: legacyScene }), 'export');
});

async function assertScenario(fixture, family, format, matrixCase) {
  const scene = structuredClone(format === 'bundle-v1'
    ? fixture.v1.bundle.scene
    : fixture.v3.bundle.scenes[fixture.v3.viewId]);
  const model = format === 'bundle-v1' ? fixture.model : fixture.v3.projected;
  matrixCase.mutate(scene, model);
  const expectedCode = typeof matrixCase.code === 'function' ? matrixCase.code(family) : matrixCase.code;
  const persistenceCode = matrixCase.persistenceCode ?? expectedCode;
  const view = inspectSemanticDrift(model, scene);
  if (matrixCase.accepted) {
    assert.deepEqual(view, { valid: true, diagnostics: [] }, 'standard view');
    await assert.doesNotReject(saveScenario(fixture, format, scene), 'save');
    await assert.doesNotReject(openScenario(fixture, format, scene), 'open');
    const exported = await exportSceneBlob({ model, scene, assets: fixture.assets });
    assert.equal(exported.type, 'application/json', 'export');
  } else {
    assert.equal(view.valid, false, 'standard view');
    assert.ok(view.diagnostics.some(diagnostic => diagnostic.code === expectedCode), `standard view: ${expectedCode}`);
    await assert.rejects(saveScenario(fixture, format, scene), error => hasExpectedFailure(error, persistenceCode), `save: ${persistenceCode}`);
    await assert.rejects(openScenario(fixture, format, scene), error => hasExpectedFailure(error, persistenceCode), `open: ${persistenceCode}`);
    await assert.rejects(exportSceneBlob({ model, scene, assets: fixture.assets }), error => hasExpectedFailure(error, persistenceCode), `export: ${persistenceCode}`);
  }
}

async function saveScenario(fixture, format, scene) {
  if (format === 'bundle-v1') return saveBundle({ model: fixture.model, scene, assets: fixture.assets });
  return saveChainBundle({ model: fixture.model, chain: fixture.v3.chain,
    scenes: { ...fixture.v3.scenes, [fixture.v3.viewId]: scene }, assets: fixture.assets });
}

async function openScenario(fixture, format, scene) {
  if (format === 'bundle-v1') {
    const bundle = structuredClone(fixture.v1.bundle);
    bundle.scene = scene;
    bundle.manifest.scene.sha256 = await jsonHash(scene);
    return loadBundle(canonicalJson(bundle));
  }
  const bundle = structuredClone(fixture.v3.bundle);
  bundle.scenes[fixture.v3.viewId] = scene;
  bundle.manifest.scenes.find(entry => entry.viewId === fixture.v3.viewId).sha256 = await jsonHash(scene);
  return loadChainBundle(canonicalJson(bundle));
}

function hasExpectedFailure(error, code) {
  const matches = code === 'INVALID_SCENE' ? error?.code === code
    : error?.code === 'SEMANTIC_DRIFT' && error.diagnostics?.some(diagnostic => diagnostic.code === code);
  assert.ok(matches, `Expected ${code}; received ${error?.code}: ${JSON.stringify(error?.diagnostics ?? error?.message)}`);
  return true;
}

// Every corruption rule reaches all four entry points through their shared admission owner.
test('shared saved-scene admission rules preserve exact view and persistence diagnostics', async t => {
  const fixture = await familyFixture('semantic');
  for (const matrixCase of cases) {
    await t.test(`${matrixCase.id}/semantic/bundle-v1`, () =>
      assertScenario(fixture, 'semantic', 'bundle-v1', matrixCase));
  }
});

test('family and format boundaries preserve moves, mappings, text channels and distinct geometry refusals', async t => {
  const common = ['whole-node-move', 'canonical-id', 'missing-card-part', 'edge-authored-text', 'edge-visible-text'];
  for (const family of families) {
    const fixture = await familyFixture(family);
    // Sequence binds lifelines; component containers use a separate glyph geometry reference.
    const ids = [...common, ...(family === 'sequence' ? ['route-swapped-ends', 'route-missing-back-binding']
      : family === 'component' ? ['glyph-size'] : [])];
    for (const format of formats) {
      for (const id of ids) {
        const matrixCase = cases.find(candidate => candidate.id === id);
        await t.test(`${id}/${family}/${format}`, () => assertScenario(fixture, family, format, matrixCase));
      }
    }
  }
});
