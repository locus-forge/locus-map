import React from 'react';
import { createRoot } from 'react-dom/client';
import { FONT_FAMILY, convertToExcalidrawElements, getCommonBounds, sceneCoordsToViewportCoords } from '@excalidraw/excalidraw';
import { createScene, semanticElementId } from '../../src/adapter/index.js';
import { parseAndValidate } from '../../src/contract/index.js';
import { containsPoint } from '../../src/viewer/interaction.js';
import { DiagramViewer, EmbeddedExcalidrawEditor } from '../../src/viewer/DiagramViewer.jsx';
import { SketchCanvas, createSketchSession } from '../../src/viewer/SketchCanvas.jsx';
import { CanvasPreview } from '../../src/viewer/details/CanvasPreview.jsx';
import '../../src/viewer/viewChain.css';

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

async function mountDrawing(surface) {
  const elements = convertToExcalidrawElements([{
    type: 'text', text: surface === 'preview' ? 'Orders' : 'North coast\nCafe\u0301 trail',
    x: 0, y: 0, fontFamily: 2, fontSize: 30, textAlign: 'center',
  }]);
  if (surface !== 'preview') Object.assign(elements[0], { angle: 0.28, autoResize: false, width: 420 });
  const drawing = { type: 'excalidraw', version: 2, elements, files: {}, appState: {} };
  if (surface === 'preview') {
    root.render(<div className="lm-viewer"><div className="lm-viewer-stage">
      <CanvasPreview title="Sketch" kind="node" item={model.nodes[0]} model={model}
        attachment={{ format: 'excalidraw', drawing }} onClose={() => root.render(null)} />
    </div></div>);
    return;
  }
  const session = surface === 'sketch' && await createSketchSession({
    saved: { map: 'sketch.excalidraw', path: 'sketch.excalidraw', revision: 'original', bundle: drawing },
    client: { id: 'workspace', canWrite: false },
  });
  return new Promise((resolve, reject) => {
    const ready = editor => { if (editor) { api = editor.api; resolve(); } };
    root.render(session
      ? <SketchCanvas session={session} active route={{ map: 'sketch.excalidraw' }}
        onInstalled={ready} onInstallError={reject} onFileError={reject} />
      : <EmbeddedExcalidrawEditor drawing={drawing} title="Sketch" onEditor={ready} onError={reject} />);
  });
}

// Derive input points from the installed drawing and canvas font metrics,
// independently of the viewer's text hit testing.
function labelPoint(text, column, row = 0) {
  const elements = api.getSceneElements();
  const label = elements.find(el => el.type === 'text' && el.text === text);
  if (!label) throw new Error(`Missing "${text}" in ${JSON.stringify(elements.filter(el => el.type === 'text').map(el => el.text))}`);
  const context = document.createElement('canvas').getContext('2d');
  const family = Object.keys(FONT_FAMILY).find(key => FONT_FAMILY[key] === label.fontFamily);
  context.font = `${label.fontSize}px "${family}"`;
  const line = label.text.split('\n')[row];
  const width = value => context.measureText(value ?? '').width;
  const align = label.textAlign === 'center' ? 0.5 : label.textAlign === 'right' ? 1 : 0;
  const x = (label.width - width(line)) * align - label.width / 2 + width(line.slice(0, column))
    + (column % 1) * width(line[Math.floor(column)]);
  const y = label.fontSize * label.lineHeight * (row + 0.5) - label.height / 2;
  const [x1, y1, x2, y2] = getCommonBounds([label], new Map(elements.map(el => [el.id, el])));
  const cos = Math.cos(label.angle), sin = Math.sin(label.angle);
  return toViewport((x1 + x2) / 2 + cos * x - sin * y, (y1 + y2) / 2 + sin * x + cos * y);
}

function coverRightHalf() {
  const [label] = api.getSceneElements();
  const center = label.x + label.width / 2;
  const cover = convertToExcalidrawElements([{
    type: 'rectangle', x: center, y: label.y - 80, width: label.width / 2, height: label.height + 160,
    strokeColor: '#ffffff', backgroundColor: '#ffffff', fillStyle: 'solid', roughness: 0,
  }]);
  api.updateScene({ elements: [label, ...cover] });
}

// Deliberately use a different paint order from the vertical reading order.
function paragraphs() {
  const paragraph = (text, y, x = 0) => ({ type: 'text', text, x, y, fontSize: 24, fontFamily: 2 });
  const elements = convertToExcalidrawElements([
    paragraph('South coast', 220),
    paragraph('Other column', 48),
    paragraph('Between rows\nSecond line', 90, 18),
    paragraph('North coast', 0),
    paragraph('Hidden note', 165),
    { type: 'rectangle', x: -10, y: 158, width: 250, height: 45,
      fillStyle: 'solid', backgroundColor: '#ffffff', roughness: 0 },
    { type: 'rectangle', x: 260, y: 80, width: 55, height: 70,
      fillStyle: 'solid', backgroundColor: '#ffffff', roughness: 0 },
  ]);
  // Three wide boxes overlap the drag. The first cover hides all of the
  // note. The second covers only the blank center of a visible paragraph.
  for (const el of elements) {
    if (el.text === 'Hidden note' || el.text === 'Other column' || el.text?.startsWith('Between rows')) {
      Object.assign(el, { autoResize: false, width: 540, textAlign: el.text === 'Other column' ? 'right' : 'left' });
    }
  }
  const drawing = { type: 'excalidraw', version: 2, elements, files: {}, appState: {} };
  return new Promise((resolve, reject) => {
    root.render(<EmbeddedExcalidrawEditor drawing={drawing} title="Paragraphs"
      onEditor={editor => { if (editor) { api = editor.api; resolve(); } }} onError={reject} />);
  });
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
    selection: window.getSelection().toString(),
    camera: [api.getAppState().scrollX, api.getAppState().scrollY, api.getAppState().zoom.value],
    emittedHasTransient: emissions.some(item => 'clickable' in (item.appState || {}) || 'cursor' in (item.appState || {})),
  };
}

window.hoverFixture = {
  mount, points, state, labelPoint, mountDrawing, coverRightHalf, paragraphs,
  scene: () => api.getSceneElements(),
  nativeSelection: () => Object.keys(api.getAppState().selectedElementIds),
};
