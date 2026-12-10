import React from 'react';
import { createRoot } from 'react-dom/client';
import { CaptureUpdateAction, convertToExcalidrawElements, sceneCoordsToViewportCoords } from '@excalidraw/excalidraw';
import { boundTextBox, createScene, semanticElementId } from '../../src/adapter/index.js';
import { parseAndValidate } from '../../src/contract/index.js';
import { DiagramViewer } from '../../src/viewer/DiagramViewer.jsx';
import { SketchCanvas, createSketchSession } from '../../src/viewer/SketchCanvas.jsx';
import { createEditHandoff, snapshotEditScene } from '../../src/viewer/editHandoff.js';
import { renderEditHandoffPreview } from '../../src/viewer/editHandoffPreview.js';
import '../../src/viewer/viewChain.css';

const root = createRoot(document.querySelector('#root'));
const originalText = 'Opened sketch text';
const imageId = 'fixture-image';

function picture() {
  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 16;
  const context = canvas.getContext('2d');
  context.fillStyle = '#ff0000';
  context.fillRect(0, 0, 16, 16);
  return { id: imageId, mimeType: 'image/png', dataURL: canvas.toDataURL(), created: 1 };
}

const rect = (id, x, y, color, extra = {}) => ({
  id, type: 'rectangle', x, y, width: 60, height: 60,
  strokeColor: color, backgroundColor: color, roughness: 0, fillStyle: 'solid', ...extra,
});
function drawing() {
  const elements = convertToExcalidrawElements([
    rect('stationary', 0, 80, '#0000ff'),
    { id: 'photo', type: 'image', fileId: imageId, x: 85, y: 95, width: 40, height: 40, status: 'saved' },
    { id: 'label', type: 'text', text: originalText, x: 0, y: 40, fontSize: 24 },
    rect('distant', 9000, 9000, '#00ff00'),
  ], { regenerateIds: false }).map(element => ['photo', 'label'].includes(element.id) ? { ...element, groupIds: ['paired'] } : element);
  return { type: 'excalidraw', version: 2, elements, files: { [imageId]: picture() }, appState: {} };
}

let api, semanticLabel;
const pane = {
  async sketch() {
    const session = await createSketchSession({
      saved: { map: 'folder/sketch.excalidraw', path: 'folder/sketch.excalidraw', revision: 'opened-sketch', bundle: drawing() },
      client: { id: 'workspace', canWrite: false },
    });
    return new Promise((resolve, reject) => {
      root.render(<SketchCanvas key="sketch" session={session} active route={{ map: 'folder/sketch.excalidraw' }}
        onInstalled={editor => { api = editor.api; resolve(); }} onInstallError={reject} onFileError={reject} />);
    });
  },
  removePhoto() {
    api.updateScene({ elements: api.getSceneElementsIncludingDeleted().filter(element => element.id !== 'photo'),
      captureUpdate: CaptureUpdateAction.IMMEDIATELY });
  },
  async semantic() {
    const model = parseAndValidate(await (await fetch('/tests/fixtures/contract/semantic.json')).json());
    const scene = await createScene(model);
    semanticLabel = semanticElementId('node', model.nodes[0].id, 'name');
    return new Promise((resolve, reject) => {
      root.render(<DiagramViewer key="semantic" model={model} scene={scene}
        editSource={{ scene, target: { document: 'maps/model.locus-map.json', modelId: model.id, viewId: model.id },
          revision: { opened: 'opened-map', known: () => 'known-map' } }}
        onInstalled={editor => { api = editor.api; resolve(); }} onInstallError={reject} />);
    });
  },
  point(which) {
    const elements = api.getSceneElements();
    const element = elements.find(item => item.id === (which === 'sketch' ? 'label' : semanticLabel));
    const box = (element.containerId && boundTextBox(element, elements.find(item => item.id === element.containerId))) || element;
    const point = sceneCoordsToViewportCoords({ sceneX: box.x + box.width / 2, sceneY: box.y + box.height / 2 }, api.getAppState());
    return { ...point, at: document.elementFromPoint(point.x, point.y)?.className };
  },
  changeCamera() {
    const state = api.getAppState();
    api.updateScene({ appState: { scrollX: state.scrollX + 9, scrollY: state.scrollY + 9, selectedElementIds: {} },
      captureUpdate: CaptureUpdateAction.NEVER });
  },
  async samples(png, points) {
    const image = new Image();
    image.src = png;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    return { width: canvas.width, height: canvas.height,
      colors: points.map(([x, y]) => Array.from(ctx.getImageData(x, y, 1, 1).data)) };
  },
  async edgeCases() {
    const elements = convertToExcalidrawElements([
      rect('large', -90000, -400, '#ff0000', { width: 180000, height: 800 }),
    ], { regenerateIds: false });
    const blank = snapshotEditScene({ elements: [] });
    const large = snapshotEditScene({ elements });
    const noImage = snapshotEditScene({ elements: drawing().elements });
    const render = (before, after) => renderEditHandoffPreview(createEditHandoff({ target: { kind: 'sketch' }, before, after }));
    const deleted = await render(large, blank);
    const nearby = await render(large, snapshotEditScene({ elements: [...elements, drawing().elements[0]] }));
    const frame = convertToExcalidrawElements([{ id: 'frame', type: 'frame', x: -10, y: -20,
      width: 180, height: 180, name: 'Opened frame', children: [] }], { regenerateIds: false })[0];
    const child = { ...drawing().elements[0], frameId: frame.id };
    const renamed = await render(snapshotEditScene({ elements: [child, frame] }),
      snapshotEditScene({ elements: [child, { ...frame, name: 'Edited frame' }] }));
    const childCenter = [[30 - renamed.bounds.x, 110 - renamed.bounds.y]];
    const missing = await render(blank, noImage);
    const empty = await render(blank, blank);
    return {
      deleted: { area: deleted.area, size: deleted.pixelWidth, scale: deleted.scale, error: deleted.error,
        before: (await pane.samples(deleted.before, [[800, 3]])).colors[0],
        after: (await pane.samples(deleted.after, [[800, 3]])).colors[0] },
      nearby: { scale: nearby.scale, before: (await pane.samples(nearby.before, [[70, 70]])).colors[0],
        after: (await pane.samples(nearby.after, [[70, 70]])).colors[0] },
      renamed: { changedPixels: renamed.before !== renamed.after,
        before: (await pane.samples(renamed.before, childCenter)).colors[0],
        after: (await pane.samples(renamed.after, childCenter)).colors[0] },
      missing, empty: { area: empty.area, width: empty.pixelWidth, error: empty.error },
    };
  },
};

window.handoffFixture = pane;
