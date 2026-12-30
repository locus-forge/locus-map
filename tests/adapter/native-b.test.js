import test from 'node:test';
import { cyrillicName, secondCyrillicName } from '../fixtures/unicode.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createSceneSkeleton as createSceneSkeletonRaw, inspectSavedSemanticScene, inspectSemanticDrift as inspectSemanticDriftRaw, resolveSemanticSelection as resolveSemanticSelectionRaw, semanticElementId } from '../../src/adapter/index.js';
import { glyphParts, nativePerson, nodeGlyph, nativeCardLayout, nativeCardGlyphs, NATIVE_CARD, NATIVE_PALETTE, wrapNativeText } from '../../src/adapter/nativePresentation.js';
import { nodeTextTiers, nodeGroupId } from '../../src/adapter/presentation.js';
import { saveBundle, loadBundle, sanitizeScene } from '../../src/bundle/index.js';
import { personFixture } from './person-fixture.js';
import { sceneFor } from './helpers.js';
import { layoutEngines } from '../setup.mjs';

const createSceneSkeleton = input => createSceneSkeletonRaw(input, layoutEngines);
const inspectSemanticDrift = (model, scene) => inspectSemanticDriftRaw(model, scene, layoutEngines);
const resolveSemanticSelection = (model, scene, ids) => resolveSemanticSelectionRaw(model, scene, ids, layoutEngines);
const part = (scene, node, role) => scene.elements.find(item => item.id === semanticElementId('node', node, role));

test('native wrapping moves a fitting word intact and shrinks short names before splitting them', () => {
  const measure = text => [...text].length;
  assert.equal(wrapNativeText('alpha beta', 5, 1, measure), 'alpha\nbeta');
  assert.equal(wrapNativeText('alphabet', 5, 1, measure), 'alpha\nbet');
  assert.equal(wrapNativeText('source-backed', 8, 1, measure), 'source-\nbacked');
  const actor = {
    label: 'Developer', kind: 'actor', category: 'initiating-context', status: 'current',
    technical: { presentation: 'explained-v4', type: 'Person', external: true, responsibility: 'Provides source-backed authoring input or asks for a linked view chain.' },
  };
  const tiers = nativeCardLayout(actor, {}, 260).tiers;
  const name = tiers.find(tier => tier.role === 'name');
  const responsibility = tiers.find(tier => tier.role === 'responsibility');
  assert.equal(name.text, 'Developer');
  assert.ok(name.fontSize >= NATIVE_CARD.minimumNameSize);
  assert.equal(responsibility.originalText, 'Provides source-backed authoring input or asks for a linked view chain.');
  assert.equal(responsibility.text.includes('source-back\ned'), false);
  assert.ok(responsibility.text.replace(/\n/gu, '').includes('source-backed'));
  assert.ok(responsibility.fontSize >= NATIVE_CARD.minimumResponsibilitySize && responsibility.fontSize <= NATIVE_CARD.responsibilitySize);
  assert.equal(responsibility.width, name.width, '2B centers the complete title and body in the same text allocation');
});

test('hybrid C4 vocabulary uses one shared anatomy and every closed type glyph topology', () => {
  const model = personFixture();
  const client = model.nodes[3]; client.id = 'inference-client';
  model.layout.positions['inference-client'] = model.layout.positions.external; delete model.layout.positions.external;
  const skeleton = createSceneSkeleton(model), scene = sceneFor(model);
  for (const node of model.nodes) {
    const anatomy = nativeCardLayout(node), owner = part(scene, node.id, 'shape');
    assert.deepEqual(anatomy, nodeTextTiers(node));
    const actual = skeleton.filter(item => item.customData?.locusMap?.semanticId === node.id && item.type === 'text');
    assert.deepEqual(actual.map(item => item.customData.locusMap.role), ['name', 'type', 'responsibility', ...(node.technical.external ? ['external'] : [])]);
    assert.ok(actual[0].y < actual[1].y && actual[1].y < actual[2].y);
    assert.ok(actual[0].fontSize > actual[1].fontSize);
    assert.equal(actual[1].originalText, node.technical.type);
    assert.equal(actual[1].text.replace(/\n/gu, ' '), `[${node.technical.type}]`);
    assert.equal(actual[0].originalText, node.label);
    assert.equal(actual[2].originalText, node.technical.responsibility);
    for (const wanted of nativeCardGlyphs(node, owner)) {
      const glyph = part(scene, node.id, wanted.role);
      assert.equal(glyph.width, wanted.width); assert.equal(glyph.height, wanted.height);
      assert.deepEqual(glyph.points, wanted.points);
      assert.ok(glyph.width <= (wanted.role === 'icon-badge' ? NATIVE_CARD.badgeSize : NATIVE_CARD.glyphSize));
      assert.ok(glyph.height <= (wanted.role === 'icon-badge' ? NATIVE_CARD.badgeSize : NATIVE_CARD.glyphSize));
      assert.deepEqual(glyph.groupIds, [nodeGroupId(node)]);
      assert.deepEqual(resolveSemanticSelection(model, scene, [glyph.id]).nodeIds, [node.id]);
      assert.equal(glyph.startBinding, undefined); assert.equal(glyph.endBinding, undefined);
    }
  }
  const topology = {
    person: ['ellipse', 'ellipse', 'line'],
    'software-system': ['rectangle', 'rectangle', 'rectangle'],
    container: ['rectangle', 'rectangle'],
    component: ['line', 'line', 'line'],
    'data-store': ['line', 'ellipse'],
    artifact: ['line', 'line'],
  };
  for (const [glyph, types] of Object.entries(topology)) assert.deepEqual(glyphParts(glyph, glyph === 'person' ? 72 : 28).map(part => part.type), types);
  assert.deepEqual(new Set(model.nodes.map(nodeGlyph)), new Set(Object.keys(topology)));
  assert.equal(nodeGlyph(client), 'software-system'); assert.equal(nodeGlyph(model.nodes[0]), 'person');
  assert.equal(inspectSemanticDrift(model, scene).valid, true);
});

test('E2 light cards keep title, secondary text and type glyphs at accessible contrast', () => {
  const channel = hex => [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255)
    .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  const luminance = hex => { const [r, g, b] = channel(hex); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const contrast = (left, right) => {
    const values = [luminance(left), luminance(right)].sort((a, b) => b - a);
    return (values[0] + 0.05) / (values[1] + 0.05);
  };
  for (const [name, palette] of Object.entries(NATIVE_PALETTE)) {
    assert.ok(contrast(palette.text, palette.fill) >= 4.5, `${name} text contrast`);
    assert.ok(contrast(palette.secondary, palette.fill) >= 4.5, `${name} footer contrast`);
    assert.ok(contrast(palette.ink, palette.fill) >= 4.5, `${name} icon contrast`);
  }
  for (const glyph of ['software-system', 'container', 'data-store', 'artifact']) {
    assert.ok(glyphParts(glyph, 28).some(part => part.paint === 'ink'), `${glyph} has no filled silhouette`);
  }
  assert.ok(glyphParts('component').every(part => part.type === 'line' && part.paint === 'transparent'));
});

test('E2 retains whole Russian words in a compact heading', () => {
  const model = personFixture();
  const node = model.nodes.find(node => node.id === 'component');
  node.label = `${cyrillicName} / ${secondCyrillicName}`;
  assert.match(node.label, /\p{Script=Cyrillic}/u);
  const anatomy = nativeCardLayout(node);
  const name = anatomy.tiers.find(tier => tier.role === 'name');
  assert.equal(name.originalText, node.label);
  assert.ok(name.text.includes(cyrillicName), name.text);
  assert.ok(name.text.includes(secondCyrillicName), name.text);
  assert.ok(name.text.split('\n').length <= 2, name.text);
  assert.equal(inspectSemanticDrift(model, sceneFor(model)).valid, true);
});

test('every v4 glyph family is required by fresh and saved-scene admission', () => {
  const model = personFixture();
  for (const node of model.nodes) {
    const fresh = sceneFor(model); part(fresh, node.id, 'icon-body').isDeleted = true;
    assert.ok(inspectSemanticDrift(model, fresh).diagnostics.some(item => item.code === 'MISSING_NODE_PART'), node.id);
    const saved = sceneFor(model); saved.elements = saved.elements.filter(element => element.id !== semanticElementId('node', node.id, 'icon-body'));
    assert.ok(inspectSavedSemanticScene(model, saved).diagnostics.some(item => item.code === 'MISSING_NODE_PART'), node.id);
  }
});

test('2B decisions have a hexagonal body and diamond glyph with a secondary Decision tier', () => {
  const model = JSON.parse(readFileSync(new URL('../fixtures/contract/decision.json', import.meta.url)));
  const decision = model.nodes.find(node => node.kind === 'decision');
  const skeleton = createSceneSkeleton(model);
  assert.equal(skeleton.find(element => element.id === semanticElementId('node', decision.id)).type, 'rectangle');
  assert.equal(skeleton.find(element => element.id === semanticElementId('node', decision.id, 'type')).text, '[Decision]');
  assert.equal(skeleton.find(element => element.id === semanticElementId('node', decision.id, 'card-outline')).points.length, 7);
  assert.equal(skeleton.find(element => element.id === semanticElementId('node', decision.id, 'icon-body')).type, 'line');
});

test('closed v4 C4 types, external rules and kind/type conflicts fail with distinct diagnostics', () => {
  for (const mutate of [
    model => { model.nodes[0].technical.type = 'Component'; },
    model => { model.nodes[1].kind = 'decision'; },
    model => { model.nodes[2].technical.type = 'Component'; },
    model => { delete model.nodes[3].technical.external; },
    model => { model.nodes[3].kind = 'actor'; },
  ]) {
    const model = personFixture(); mutate(model);
    assert.throws(() => createSceneSkeleton(model), error => error.diagnostics?.some(item => item.code === 'PRESENTATION_ROLE_CONFLICT'));
  }
  for (const type of ['Robot', 'Custom component', '特別な実行環境']) {
    const model = personFixture(), node = model.nodes[1]; node.technical.type = type;
    assert.equal(nodeGlyph(node), null);
    assert.throws(() => createSceneSkeleton(model), error => error.diagnostics?.some(item => item.code === 'UNSUPPORTED_C4_TYPE'
      && item.path === '/nodes/1/technical/type' && item.message.includes('Artifact')));
  }
  const invalidExternal = personFixture(); invalidExternal.nodes[1].technical.external = true;
  assert.throws(() => createSceneSkeleton(invalidExternal), error => error.diagnostics?.some(item => item.code === 'INVALID_C4_EXTERNAL'));
  const deployedWorker = personFixture(), worker = deployedWorker.nodes.find(node => node.id === 'component');
  worker.kind = 'worker'; worker.technical.type = 'Container';
  assert.throws(() => createSceneSkeleton(deployedWorker), error => error.diagnostics?.some(item => item.code === 'PRESENTATION_ROLE_CONFLICT'));
  worker.technical.deployment = 'Runs as a separately deployed worker process.';
  assert.doesNotThrow(() => createSceneSkeleton(deployedWorker));
  const groupingOnly = personFixture(); groupingOnly.nodes.forEach(node => { node.category = '__reader-group-only__'; });
  assert.doesNotThrow(() => createSceneSkeleton(groupingOnly));
});

test('v4 source/display refuses spacing/case drift without corrupting slash/hyphen or grapheme words', () => {
  const model = personFixture(), node = model.nodes[1];
  node.label = 'Publication/deployment execution-environment';
  node.technical.responsibility = 'Retains  local-execution/environment artifacts and e\u0301quipe 👩‍💻 inputs';
  const scene = sceneFor(model);
  assert.equal(part(scene, node.id, 'name').originalText, node.label);
  assert.equal(part(scene, node.id, 'responsibility').originalText, node.technical.responsibility);
  assert.equal(inspectSemanticDrift(model, scene).valid, true);
  for (const [role, field, value] of [
    ['name', 'text', 'Publicati on/deployment execution-environment'],
    ['name', 'originalText', 'Publication/deployment\nexecution-environment'],
    ['type', 'originalText', 'CONTAINER'], ['type', 'text', 'CONTAINER'],
    ['responsibility', 'text', node.technical.responsibility.replace('e\u0301', 'e\n\u0301')],
    ['responsibility', 'text', node.technical.responsibility.replace('Retains  ', 'Retains ')],
    ['responsibility', 'originalText', node.technical.responsibility.replace('environment', 'environm ent')],
  ]) {
    const changed = structuredClone(scene); part(changed, node.id, role)[field] = value;
    const code = role === 'name' ? 'NODE_LABEL_CHANGED'
      : role === 'type' ? 'NODE_TYPE_CHANGED' : 'NODE_RESPONSIBILITY_CHANGED';
    assert.ok(inspectSemanticDrift(model, changed).diagnostics.some(item => item.code === code), `${role}.${field}`);
  }
});

test('v4 rejects anisotropic whole-group and icon-only resize; existing proportional transforms remain supported', () => {
  const model = personFixture();
  for (const node of model.nodes) {
    const scene = sceneFor(model), owner = part(scene, node.id, 'shape'), left = owner.x;
    for (const element of scene.elements.filter(item => item.groupIds?.includes(nodeGroupId(node)))) {
      element.x = left + (element.x - left) * 1.2; element.width *= 1.2;
      if (element.points) element.points = element.points.map(([x, y]) => [x * 1.2, y]);
    }
    assert.ok(inspectSemanticDrift(model, scene).diagnostics.some(item => item.code === 'ICON_GEOMETRY_CHANGED'), node.id);
    const resized = sceneFor(model); part(resized, node.id, 'icon-body').width *= 1.1;
    assert.equal(inspectSemanticDrift(model, resized).valid, false);
  }
});

test('incomplete v4 roster, small glyph anchor and swapped title/footer fail explicitly', async () => {
  const model = personFixture();
  const omitted = sceneFor(model); omitted.elements = omitted.elements.filter(item => item.id !== 'lm:node:app:type');
  assert.ok(inspectSemanticDrift(model, omitted).diagnostics.some(item => item.code === 'MISSING_NODE_PART'));
  const oldGlyph = sceneFor(model), glyph = part(oldGlyph, 'app', 'icon-body');
  glyph.width = 15; glyph.height = 18; glyph.x = part(oldGlyph, 'app', 'shape').x + 21; glyph.y = part(oldGlyph, 'app', 'shape').y + 13;
  assert.ok(inspectSemanticDrift(model, oldGlyph).diagnostics.some(item => item.code === 'ICON_GEOMETRY_CHANGED'));
  const changed = personFixture(), node = changed.nodes[1];
  const legacy = sceneFor(changed), name = part(legacy, node.id, 'name'), eyebrow = part(legacy, node.id, 'type');
  [name.y, eyebrow.y] = [eyebrow.y, name.y];
  const drift = inspectSemanticDrift(changed, legacy);
  assert.ok(drift.diagnostics.some(item => item.code === 'NATIVE_ANATOMY_CHANGED'));
  assert.ok(!drift.diagnostics.some(item => item.code.endsWith('_TEXT_CHANGED') || item.code === 'NODE_LABEL_CHANGED'),
    'identical channels must not hide old anatomy');
  await assert.rejects(saveBundle({ model: changed, scene: legacy }), error => error.code === 'SEMANTIC_DRIFT');
});

test('portable E2 scenes retain the footer and explicit presentation through save/open', async () => {
  const { model, scene } = JSON.parse(readFileSync(new URL('../fixtures/native-v4/e2.json', import.meta.url)));
  const reopened = await loadBundle(await saveBundle({ model, scene }));
  assert.deepEqual(reopened.model, model);
  assert.deepEqual(reopened.scene, sanitizeScene(scene));
  for (const node of model.nodes) {
    const shape = part(reopened.scene, node.id, 'shape');
    const name = part(reopened.scene, node.id, 'name');
    const body = part(reopened.scene, node.id, 'responsibility');
    const footer = part(reopened.scene, node.id, 'type');
    assert.equal(shape.customData.locusMapPresentation, 'e2');
    assert.ok(name.y + name.height <= body.y && body.y + body.height <= footer.y, node.id);
    assert.ok(body.x < name.x, 'responsibility uses the space below the glyph');
    assert.equal(footer.originalText, node.technical.type);
    assert.equal(footer.text.replace(/\n/gu, ' '), node.technical.type);
  }
  assert.equal(inspectSavedSemanticScene(model, reopened.scene).valid, true);
});

test('pre-E2 official v4 scenes reopen and resave without replacing their original cards', async () => {
  const { model, scene } = JSON.parse(readFileSync(new URL('../fixtures/native-v4/pre-e2.json', import.meta.url)));
  assert.equal(inspectSavedSemanticScene(model, scene).valid, true);
  const reopened = await loadBundle(await saveBundle({ model, scene }));
  assert.deepEqual(reopened.model, model);
  assert.deepEqual(reopened.scene, sanitizeScene(scene));
  for (const node of model.nodes) {
    const name = part(reopened.scene, node.id, 'name'), type = part(reopened.scene, node.id, 'type');
    assert.equal(part(reopened.scene, node.id, 'shape').customData.locusMapPresentation, undefined);
    assert.ok(type.y < name.y, node.id);
    assert.equal(type.text.replace(/\n/gu, ' '), node.technical.type.toUpperCase());
  }
  const changed = structuredClone(reopened.scene);
  part(changed, 'component', 'icon-body').x += 7;
  await assert.rejects(saveBundle({ model, scene: changed }), error => error.code === 'SEMANTIC_DRIFT');
});

test('presentation markers cannot mix formats, invent a format, or disguise E2 as legacy', async () => {
  const model = personFixture();
  for (const mutate of [
    scene => { part(scene, model.nodes[0].id, 'shape').customData.locusMapPresentation = 'e3'; },
    scene => { delete part(scene, model.nodes[0].id, 'shape').customData.locusMapPresentation; },
    scene => { for (const node of model.nodes) delete part(scene, node.id, 'shape').customData.locusMapPresentation; },
  ]) {
    const scene = sceneFor(model); mutate(scene);
    assert.equal(inspectSavedSemanticScene(model, scene).valid, false);
    await assert.rejects(saveBundle({ model, scene }));
  }
  const scene = sceneFor(model);
  part(scene, model.nodes[0].id, 'name').customData.locusMapPresentation = 'e2';
  await assert.rejects(saveBundle({ model, scene }), error => error.code === 'SEMANTIC_DRIFT'
    && error.diagnostics.some(item => item.code === 'SCENE_PRESENTATION_CHANGED'));
});

test('2B portable round trip retains its cylinder, centered complete copy and strict owned body parts', async () => {
  const model = personFixture(), scene = sceneFor(model);
  const reopened = await loadBundle(await saveBundle({ model, scene }));
  assert.deepEqual(reopened.scene, sanitizeScene(scene));
  assert.equal(inspectSavedSemanticScene(model, reopened.scene).valid, true);
  for (const node of model.nodes) {
    assert.equal(part(reopened.scene, node.id, 'shape').customData.locusMapPresentation, 'c4-2b');
    const name = part(reopened.scene, node.id, 'name'), type = part(reopened.scene, node.id, 'type'), body = part(reopened.scene, node.id, 'responsibility');
    assert.ok(name.y + name.height <= type.y && type.y + type.height <= body.y);
    assert.equal(body.originalText, node.technical.responsibility);
    assert.equal(body.textAlign, 'center');
  }
  const store = model.nodes.find(node => node.technical.type === 'Data Store');
  for (const role of ['card-outline', 'card-cap']) {
    const changed = structuredClone(reopened.scene);
    part(changed, store.id, role).x += 20;
    assert.equal(inspectSavedSemanticScene(model, changed).valid, false, role);
    await assert.rejects(saveBundle({ model, scene: changed }), error => error.code === 'SEMANTIC_DRIFT');
  }
});
