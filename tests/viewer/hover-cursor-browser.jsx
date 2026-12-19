import React from 'react';
import { createRoot } from 'react-dom/client';
import { sceneCoordsToViewportCoords } from '@excalidraw/excalidraw';
import { createScene, semanticElementId } from '../../src/adapter/index.js';
import { parseAndValidate } from '../../src/contract/index.js';
import { containsPoint } from '../../src/viewer/interaction.js';
import { DiagramViewer } from '../../src/viewer/DiagramViewer.jsx';

const root = createRoot(document.querySelector('#root'));
const emissions = [];
let api, model;

async function mount() {
  const base = await (await fetch('/tests/fixtures/layouts/semantic.json')).json();
  base.layout.areas = [{ id: 'core', title: 'Core flow', nodeIds: ['api', 'worker'] }];
  model = parseAndValidate(base);
  const scene = await createScene(model);
  return new Promise((resolve, reject) => {
    root.render(
      <DiagramViewer
        model={model}
        scene={scene}
        onSceneChange={value => emissions.push(value)}
        onInstalled={editor => { api = editor.api; resolve(); }}
        onInstallError={reject}
      />,
    );
  });
}

function toViewport(sceneX, sceneY) {
  return sceneCoordsToViewportCoords({ sceneX, sceneY }, api.getAppState());
}

function points() {
  const elements = api.getSceneElements();
  const state = api.getAppState();
  const zoom = state.zoom?.value || 1;
  const tol = 10 / Math.max(0.1, zoom);
  const stage = document.querySelector('.lm-viewer-stage').getBoundingClientRect();
  const card = elements.find(el => el.id === semanticElementId('node', 'api'));
  const cardPoint = toViewport(card.x + card.width - 14, card.y + card.height - 14);
  const area = elements.find(el => el.id.startsWith('lm:area:') && el.type === 'rectangle');
  const nonArea = elements.filter(el => !el.id.startsWith('lm:area:'));
  let areaScene = null;
  for (let gx = area.x + 20; gx < area.x + area.width - 20 && !areaScene; gx += 12) {
    for (let gy = area.y + 20; gy < area.y + area.height - 20 && !areaScene; gy += 12) {
      if (nonArea.every(el => !containsPoint(el, { x: gx, y: gy }, tol))) {
        areaScene = { x: gx, y: gy };
      }
    }
  }
  const arrow = elements.find(el => el.type === 'arrow' && el.customData?.locusMap?.kind === 'edge');
  let edgeScene = null;
  for (let i = 1; i < arrow.points.length && !edgeScene; i++) {
    const a = arrow.points[i - 1], b = arrow.points[i];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.max(2, Math.ceil(len / 8));
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const sx = arrow.x + a[0] + (b[0] - a[0]) * t;
      const sy = arrow.y + a[1] + (b[1] - a[1]) * t;
      const clearOfNodes = elements.filter(el => el.id !== arrow.id && el.customData?.locusMap?.kind === 'node')
        .every(el => !containsPoint(el, { x: sx, y: sy }, tol));
      if (clearOfNodes) {
        edgeScene = { x: sx, y: sy };
        break;
      }
    }
  }
  // Pick empty background inside the stage and clear of the controls/area/nodes.
  let bg = null;
  for (const candidate of [
    { x: stage.left + 40, y: stage.top + 40 },
    { x: stage.right - 40, y: stage.top + 40 },
    { x: stage.left + 40, y: stage.bottom - 120 },
  ]) {
    const sx = (candidate.x - state.offsetLeft) / zoom - state.scrollX;
    const sy = (candidate.y - state.offsetTop) / zoom - state.scrollY;
    if (elements.every(el => !containsPoint(el, { x: sx, y: sy }, tol))) {
      bg = candidate;
      break;
    }
  }
  return {
    card: cardPoint,
    area: areaScene ? toViewport(areaScene.x, areaScene.y) : null,
    edge: edgeScene ? toViewport(edgeScene.x, edgeScene.y) : null,
    background: bg,
    outside: { x: stage.left + 10, y: 12 },
  };
}

function state() {
  const stage = document.querySelector('.lm-viewer-stage');
  const canvas = document.querySelector('.lm-editor canvas.interactive');
  return {
    clickable: stage?.dataset.clickable ?? null,
    cursor: canvas ? getComputedStyle(canvas).cursor : null,
    inspectorOpen: Boolean(document.querySelector('.lm-inspector')),
    mode: document.querySelector('.lm-viewer')?.dataset.mode ?? null,
    emittedHasTransient: emissions.some(item => 'clickable' in (item.appState || {}) || 'cursor' in (item.appState || {})),
  };
}

window.hoverFixture = { mount, points, state };
