import React from 'react';
import { createRoot } from 'react-dom/client';
import { CaptureUpdateAction, newElementWith } from '@excalidraw/excalidraw';
import { createScene, inspectSavedSemanticScene } from '../../src/adapter/index.js';
import { compileDiagramSource, validateDiagramSource } from '../../src/authoring/diagramSource.js';
import { projectedModel } from '../../src/chain/projection.js';
import { loadChainBundle, saveChainBundle } from '../../src/bundle/chain.js';
import { pageGroupId } from '../../src/adapter/page.js';
import { DiagramViewer } from '../../src/viewer/DiagramViewer.jsx';

const output = document.querySelector('#result');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
const assert = (value, message) => { if (!value) throw new Error(message); };
async function until(predicate, message) {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) { if (predicate()) return; await sleep(30); }
  throw new Error(message);
}

const source = await (await fetch('/tests/fixtures/authoring/diagram-source-auto-lr.map.json')).json();
source.page = { legend: false, notes: [{ id: 'below-store', text: 'Below store note', below: 'store' }] };
const compiled = compileDiagramSource(validateDiagramSource(source));
const freshProjection = projectedModel(compiled.model, compiled.chain.views[0]);
const freshScene = await createScene(freshProjection);
const bundled = await loadChainBundle(await saveChainBundle({ model: compiled.model, chain: compiled.chain,
  scenes: { [compiled.chain.rootViewId]: freshScene } }));
const viewId = bundled.chain.rootViewId, baseline = bundled.scenes[viewId];
const model = projectedModel(bundled.model, bundled.chain.views[0]);
const mapping = element => element.customData?.locusMap;
const noteFor = elements => elements.find(element => mapping(element)?.semanticId === 'note:below-store');

async function install(id) {
  const host = document.querySelector(`#${id}`);
  let api, latest;
  createRoot(host).render(<DiagramViewer model={model} scene={structuredClone(baseline)}
    inspectScene={(candidateModel, scene) => inspectSavedSemanticScene(candidateModel, scene, { baselineScene: baseline })}
    onReady={value => { api = value; }} onSceneChange={value => { latest = value; }} />);
  await until(() => api && latest && !host.querySelector('.lm-mode button')?.disabled, `${id} viewer did not install`);
  await frame(); await frame();
  return { host, api, latest: () => latest };
}

try {
  const negative = await install('negative'), negativeBefore = negative.api.getSceneElementsIncludingDeleted();
  const negativeNote = noteFor(negativeBefore), attackedY = negativeNote.y + 500;
  negative.api.updateScene({ elements: negativeBefore.map(element => element.id === negativeNote.id
    ? newElementWith(element, { y: attackedY, text: 'Changed visible copy' }) : element),
  captureUpdate: CaptureUpdateAction.IMMEDIATELY });
  await until(() => negative.host.querySelector('.lm-drift') && noteFor(negative.latest().elements)?.text === 'Changed visible copy',
    'Changed note copy was not retained as drift');
  const retainedAttack = noteFor(negative.api.getSceneElements());
  assert(retainedAttack.text === 'Changed visible copy' && Math.abs(retainedAttack.y - attackedY) < 0.1,
    'Viewer repair overwrote changed note copy or position');
  let refused;
  try { await saveChainBundle({ model: bundled.model, chain: bundled.chain, scenes: { [viewId]: negative.latest() },
    baselineScenes: { [viewId]: baseline } }); } catch (error) { refused = error; }
  assert(refused?.code === 'SEMANTIC_DRIFT' && refused.diagnostics.some(item => item.code === 'PAGE_TEXT_CHANGED'),
    'Changed note copy did not fail the save gate');

  const positive = await install('translated'), positiveBefore = positive.api.getSceneElementsIncludingDeleted();
  const beforeNote = noteFor(positiveBefore), groupId = pageGroupId(model);
  positive.api.updateScene({ elements: positiveBefore.map(element => element.groupIds?.includes(groupId)
    ? newElementWith(element, { x: element.x + 18, y: element.y + 12 }) : element),
  captureUpdate: CaptureUpdateAction.IMMEDIATELY });
  await until(() => !positive.host.querySelector('.lm-drift')
    && Math.abs(noteFor(positive.latest().elements).x - beforeNote.x - 18) < 0.1,
  'Whole-page translation did not survive the viewer callback');
  const translatedNote = noteFor(positive.latest().elements);
  assert(Math.abs(translatedNote.y - beforeNote.y - 12) < 0.1, 'Below-note snapped during whole-page translation');
  const saved = await saveChainBundle({ model: bundled.model, chain: bundled.chain, scenes: { [viewId]: positive.latest() },
    baselineScenes: { [viewId]: baseline } });
  const reopened = await loadChainBundle(saved), reopenedNote = noteFor(reopened.scenes[viewId].elements);
  assert(Math.abs(reopenedNote.x - translatedNote.x) < 0.1 && Math.abs(reopenedNote.y - translatedNote.y) < 0.1,
    'Whole-page translation changed after save/reopen');

  const owner = await install('owner-move'), ownerBefore = owner.api.getSceneElementsIncludingDeleted();
  const ownerNote = noteFor(ownerBefore);
  owner.api.updateScene({ elements: ownerBefore.map(element => mapping(element)?.kind === 'node'
    && mapping(element).semanticId === 'store' ? newElementWith(element, { x: element.x + 20, y: element.y + 10 }) : element),
  captureUpdate: CaptureUpdateAction.IMMEDIATELY });
  await until(() => !owner.host.querySelector('.lm-drift') && noteFor(owner.latest().elements).x > ownerNote.x + 19,
    'Verified owner-card movement did not repair its below-note');
  const repairedNote = noteFor(owner.latest().elements);
  assert(Math.abs(repairedNote.y - ownerNote.y - 10) < 0.1 && repairedNote.text === ownerNote.text,
    'Owner repair changed note copy or used the wrong translation');
  output.textContent = JSON.stringify({ ok: true, noteVisibleCopyPlusMoveRefused: true,
    wholePageMovePreserved: true, ownerCardRepairVerified: true, delta: [18, 12] });
} catch (error) {
  output.textContent = JSON.stringify({ ok: false, error: error.stack, diagnostics: error.diagnostics ?? [] });
}
