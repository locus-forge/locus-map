import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { Scene, textBox } from '@locus-forge/locus-draw';
import { projectView, semanticElementId } from '../../src/adapter/index.js';
import { compileDiagramSource, validateDiagramSource } from '../../src/authoring/diagramSource.js';
import { storedDiagram } from '../fixtures/storedDiagram.js';
import { compileDrawSceneSource, prepareDrawSceneExport } from '../../src/authoring/drawSceneSource.js';
import { loadChainBundle, saveChainBundle } from '../../src/bundle/chain.js';
import { openLocalDocument } from '../../src/bundle/localDocument.mjs';
import { validateChain } from '../../src/chain/index.js';
import { validateModel } from '../../src/contract/index.js';
import { sceneFor } from '../adapter/helpers.js';

test('a custom Draw scene retains measured lines and intentional breaks in portable text', async () => {
  const scene = new Scene({ style: 'default' });
  const bullets = [
    '• Review the existing files and remove obsolete implementation details first.',
    '• Check that all links still point to the intended section in the current guide.',
  ].join('\n');
  const options = { size: 10.5, family: 2, metrics: 'helvetica' };
  const frame = scene.rect(0, 0, 490, 80);
  const body = textBox(scene, 12, 12, bullets, { ...options, width: 466 });
  const narrow = textBox(scene, 12, 100, bullets, { ...options, width: 220 });
  assert.ok(narrow.fitted.lines.length > 2);
  const { source, drawBindings } = prepareDrawSceneExport({
    id: 'checks', title: 'Checks', scene,
    nodes: [{ id: 'review', label: 'Review', elements: [frame, body.element] }],
  });
  const { model, chain, scene: compiled } = compileDrawSceneSource(source, drawBindings);
  const saved = await saveChainBundle({ model, chain, scenes: { [chain.rootViewId]: compiled } });
  const elements = (await loadChainBundle(saved)).scenes[chain.rootViewId].elements;
  assert.equal(elements.find(e => e.id === body.element.id).text, bullets);
  assert.equal(elements.find(e => e.id === narrow.element.id).text, narrow.fitted.text);
});

function cards(profile = 'editorial-v5') {
  return {
    schemaVersion: 1, id: 'dispatch', title: 'Dispatch', profile,
    nodes: [{ id: 'sender', label: 'Sender', width: 420 }, { id: 'receiver', label: 'Parcel reception and quality control' }],
    layout: {
      mode: 'grid', cells: { sender: [0, 0], receiver: [0, 1] },
      cardWidthPolicy: { mode: 'fit-title', maxWidth: 512, hexagonMaxWidth: 420 },
    },
  };
}

for (const profile of ['editorial-v5', 'c4-modern-v2', 'task-card-v1']) {
  test(profile + ' preserves author widths through projection, rendering and portable save', async () => {
    const source = validateDiagramSource(cards(profile));
    const { model, chain } = compileDiagramSource(source);
    const id = chain.rootViewId;
    const view = projectView(model, chain, id);
    const scene = sceneFor(view);
    const bundle = await saveChainBundle({ model, chain, scenes: { [id]: scene } });
    const reopened = await loadChainBundle(bundle);
    const presentation = projectView(reopened.model, reopened.chain, id).layout.presentation;
    assert.deepEqual(presentation.cardWidthPolicy, source.layout.cardWidthPolicy);
    assert.deepEqual(presentation.nodeWidths, { sender: 420 });
    const shape = node => reopened.scenes[id].elements.find(e => e.id === semanticElementId('node', node, 'shape'));
    assert.equal(shape('sender').width, 420);
    assert.ok(shape('receiver').width > 320 && shape('receiver').width <= 512);
  });
}

test('model and view reject unknown nodes, malformed policies and out-of-range widths', () => {
  const { model, chain } = compileDiagramSource(cards());
  for (const [field, value] of [
    ['nodeWidths', { outside: 420 }], ['nodeWidths', []], ['nodeWidths', { sender: '420' }],
    ['nodeWidths', { sender: 239 }], ['nodeWidths', { sender: 641 }], ['nodeWidths', { sender: Infinity }],
    ['cardWidthPolicy', null], ['cardWidthPolicy', {}], ['cardWidthPolicy', { mode: 'automatic' }],
    ['cardWidthPolicy', { mode: 'tier', maxWidth: 420 }], ['cardWidthPolicy', { mode: 'fit-title', maxWidth: 319 }],
    ['cardWidthPolicy', { mode: 'fit-title', hexagonMaxWidth: 641 }], ['cardWidthPolicy', { mode: 'fit-title', extra: true }],
  ]) {
    const badModel = structuredClone(model), badChain = structuredClone(chain);
    badModel.layout.presentation[field] = value;
    badChain.views[0].layout.presentation[field] = value;
    assert.equal(validateModel(badModel).valid, false, field);
    assert.equal(validateChain(badChain, model).valid, false, field);
  }
  const old = cards();
  delete old.nodes[0].width;
  delete old.layout.cardWidthPolicy;
  const previous = storedDiagram(old, 'editorial-v3').model;
  assert.equal(validateModel(previous).valid, true);
  for (const field of ['nodeWidths', 'cardWidthPolicy']) {
    const bad = structuredClone(previous);
    bad.layout.presentation[field] = model.layout.presentation[field];
    assert.equal(validateModel(bad).valid, false, field);
  }
});

test('local save preserves width settings but cannot replace them with a different model', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'card-widths-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const filePath = join(dir, 'dispatch.locus-map.json');
  const render = width => {
    const source = cards();
    source.nodes[0].width = width;
    source.layout.cardWidthPolicy = { mode: 'tier' };
    const { model, chain } = compileDiagramSource(source);
    const id = chain.rootViewId;
    return saveChainBundle({ model, chain, scenes: { [id]: sceneFor(projectView(model, chain, id)) } });
  };
  const text = await render(420);
  await writeFile(filePath, text);
  const owner = await openLocalDocument({ filePath });
  t.after(() => owner.close());
  const { revision } = await owner.read();
  await assert.rejects(owner.save({ revision, text: await render(480) }), { code: 'DOCUMENT_SCOPE' });
  const saved = await owner.save({ revision, text });
  assert.equal(saved.outcome, 'confirmed');
  assert.equal(saved.bundle.model.layout.presentation.nodeWidths.sender, 420);
});

test('stored editorial-v4 widths remain readable and editable after source retirement', async () => {
  // The old document has the same width policy fields, with its own saved appearance.
  const { model, chain } = structuredClone(compileDiagramSource(cards()));
  model.presentationProfile = 'editorial-v4';
  chain.views[0].presentationProfile = 'editorial-v4';
  const id = chain.rootViewId;
  const scenes = { [id]: sceneFor(projectView(model, chain, id)) };
  const saved = await saveChainBundle({ model, chain, scenes });
  const reopened = await loadChainBundle(saved);
  assert.equal(reopened.model.presentationProfile, 'editorial-v4');
  assert.equal(reopened.chain.views[0].presentationProfile, 'editorial-v4');
  assert.equal(reopened.model.layout.presentation.nodeWidths.sender, 420);
});
