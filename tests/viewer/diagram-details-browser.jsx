import React from 'react';
import { createRoot } from 'react-dom/client';
import { createScene } from '../../src/adapter/index.js';
import { compileDiagramSource, validateDiagramSource } from '../../src/authoring/diagramSource.js';
import { DiagramViewer } from '../../src/viewer/DiagramViewer.jsx';
import { CaptureUpdateAction, newElementWith } from '@excalidraw/excalidraw';
import { anchoredLabelBox } from '../../src/adapter/relationLabels.js';

const output = document.querySelector('#result');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const assert = (value, message) => { if (!value) throw new Error(message); };
async function until(predicate, message) {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) { if (predicate()) return; await sleep(40); }
  throw new Error(message);
}

async function install(rootId, model, scene, selection) {
  const host = document.querySelector(`#${rootId}`);
  let api;
  createRoot(host).render(<DiagramViewer model={model} scene={scene} onReady={value => { api = value; }} />);
  await until(() => api && !host.querySelector('.lm-mode button')?.disabled, `${rootId} viewer did not install`);
  host.querySelector('.lm-settings').open = true;
  const picker = host.querySelector('[aria-label="Inspect a diagram item"]');
  picker.value = selection;
  picker.dispatchEvent(new Event('change', { bubbles: true }));
  await until(() => host.querySelector('.lm-inspector'), `${rootId} inspector did not open`);
  host.querySelector('.lm-settings').open = false;
  return { host, api, inspector: host.querySelector('.lm-inspector') };
}

try {
  const source = validateDiagramSource(await (await fetch('/tests/fixtures/authoring/diagram-source-details.map.json')).json());
  const { model } = compileDiagramSource(source), scene = await createScene(model);
  const [nodeCase, edgeCase] = await Promise.all([
    install('node', model, structuredClone(scene), 'node:gateway'),
    install('edge', model, structuredClone(scene), 'edge:submit'),
  ]);
  const node = nodeCase.inspector, edge = edgeCase.inspector;
  assert(node.textContent.includes('Owns request admission and delegates validated work'), 'Node details are missing.');
  assert(node.textContent.includes('src/gateway.js:18-64'), 'Node cited source is missing.');
  assert(node.textContent.includes('docs/request-flow.md:12'), 'Second node cited source is missing.');
  assert(!node.textContent.includes('Cited, not verified') && !node.querySelector('.lm-citation-state'), 'Node citation status row must be omitted.');
  assert(node.querySelectorAll('[data-card-section="sources"]').length === 1, 'Node sources are split across sections.');
  assert(!node.textContent.includes('No source evidence was supplied.'), 'Node citation-only state contradicts its cited sources.');
  assert(node.querySelectorAll('.lm-body-paragraphs > p').length === 2, 'Diagram-profile details do not render as paragraphs.');
  assert(edge.textContent.includes('Passes one validated WorkRequest synchronously'), 'Relation details are missing.');
  assert(!edge.querySelector('[data-card-section="notation"]') && !edge.querySelector('.lm-connections') && !node.querySelector('[data-card-section="description"]'), 'Diagram details or Connections leaked into the simplified Inspector.');
  assert(edge.textContent.includes('src/gateway.js:52-58'), 'Relation cited source is missing.');
  assert(!edge.textContent.includes('Cited, not verified') && !edge.querySelector('.lm-citation-state'), 'Relation citation status row must be omitted.');
  assert(edge.querySelectorAll('[data-card-section="sources"]').length === 1, 'Relation sources are split across sections.');
  assert(!edge.textContent.includes('No source evidence was supplied.'), 'Relation citation-only state contradicts its cited sources.');
  const mapping = element => element.customData?.locusMap;
  const before = edgeCase.api.getSceneElementsIncludingDeleted();
  const directArrow = before.find(element => mapping(element)?.semanticId === 'submit' && mapping(element).role === 'arrow');
  const directLabel = before.find(element => mapping(element)?.semanticId === 'submit' && mapping(element).role === 'label');
  const directMask = before.find(element => mapping(element)?.semanticId === 'submit' && mapping(element).role === 'label-mask');
  const oldAnchor = structuredClone(directArrow.customData.locusMapLabelAnchor), movedY = directLabel.y - 12;
  edgeCase.api.updateScene({ elements: before.map(element => element.id === directLabel.id || element.id === directMask.id
    ? newElementWith(element, { y: element.y - 12 }) : element), captureUpdate: CaptureUpdateAction.IMMEDIATELY });
  await until(() => {
    const elements = edgeCase.api.getSceneElements(), nextArrow = elements.find(element => element.id === directArrow.id);
    const nextLabel = elements.find(element => element.id === directLabel.id);
    return Math.abs(nextLabel.y - movedY) < 0.1 && JSON.stringify(nextArrow.customData.locusMapLabelAnchor) !== JSON.stringify(oldAnchor)
      && !edgeCase.host.querySelector('.lm-drift');
  }, 'Viewer did not update the anchor after direct label movement.');
  const anchoredElements = edgeCase.api.getSceneElementsIncludingDeleted(), arrow = anchoredElements.find(element => element.id === directArrow.id);
  edgeCase.api.updateScene({ elements: anchoredElements.map(element => element.id === arrow.id ? newElementWith(element, {
    points: element.points.map((point, index) => index === 1 ? [point[0], point[1] + 10] : point),
  }) : element), captureUpdate: CaptureUpdateAction.IMMEDIATELY });
  await until(() => {
    const elements = edgeCase.api.getSceneElements(), nextArrow = elements.find(element => element.id === arrow.id);
    const label = elements.find(element => mapping(element)?.semanticId === 'submit' && mapping(element).role === 'label');
    const points = nextArrow.points.map(([x, y]) => [nextArrow.x + x, nextArrow.y + y]);
    const expected = anchoredLabelBox(points, label.width, label.height, nextArrow.customData.locusMapLabelAnchor);
    return Math.abs(label.x - expected.x) < 0.1 && Math.abs(label.y - expected.y) < 0.1 && !edgeCase.host.querySelector('.lm-drift');
  }, 'Viewer did not reanchor the relation label after arrow reshape.');
  output.textContent = JSON.stringify({ ok: true, nodeDetails: true, paragraphDetails: true, nodeCitations: true,
    relationDetails: true, relationCitations: true, oneSourceSection: true, arrowReanchored: true, directLabelAnchorUpdated: true });
} catch (error) {
  output.textContent = JSON.stringify({ ok: false, error: error.stack });
}
