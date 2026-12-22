import React from 'react';
import { createRoot } from 'react-dom/client';
import { sceneCoordsToViewportCoords } from '@excalidraw/excalidraw';
import { ViewChainViewer } from '../../src/viewer/ViewChainViewer.jsx';
import '../../src/viewer/theme.css';
import '../../src/viewer/viewChain.css';
import '../../src/viewer/viewer.css';
import '../../src/viewer/diagramControls.css';
import '../../src/viewer/diagramGuide.css';
import '../../src/viewer/details/details.css';

const root = createRoot(document.getElementById('root'));

let apiRef = null;
let mountCounter = 0;
let readyCounter = 0;
let lastSavedText = null;

function handleReady(api) {
  if (api && api !== apiRef) {
    apiRef = api;
    readyCounter += 1;
  }
}

function mount(bundleText, path = 'order-pipeline/order-pipeline.locus-map.json') {
  let currentText = bundleText;
  let revision = 1;
  lastSavedText = null;
  apiRef = null;
  mountCounter += 1;

  const documentClient = {
    canWrite: true,
    path,
    async read() {
      return {
        path,
        documentPath: `/fixture/.locus-map/${path}`,
        revision: `rev-${revision}`,
        readOnly: false,
        bundle: currentText,
      };
    },
    async save({ text }) {
      revision += 1;
      currentText = text;
      lastSavedText = text;
      return { revision: `rev-${revision}` };
    },
  };

  root.render(
    <ViewChainViewer
      key={mountCounter}
      documentClient={documentClient}
      onReady={handleReady}
    />,
  );
}

function isReady() {
  const modeButtons = document.querySelectorAll('.lm-mode button');
  if (!apiRef || modeButtons.length === 0) return false;
  return ![...modeButtons].some(button => button.disabled);
}

function alerts() {
  return [...document.querySelectorAll('.lm-chain-file-message, .lm-drift, .lm-open-error')]
    .map(el => el.textContent.trim())
    .filter(Boolean);
}

function sceneElements() {
  if (!apiRef) return [];
  return structuredClone(apiRef.getSceneElements());
}

function viewportPoint(elementId, rx = 0.5, ry = 0.5) {
  if (!apiRef) return null;
  const element = apiRef.getSceneElements().find(item => item.id === elementId);
  if (!element) return null;
  const state = apiRef.getAppState();
  const point = sceneCoordsToViewportCoords(
    { sceneX: element.x + element.width * rx, sceneY: element.y + element.height * ry },
    state,
  );
  return {
    ...point,
    zoom: state.zoom?.value ?? 1,
    at: document.elementFromPoint(point.x, point.y)?.className ?? null,
  };
}

window.nativeBindingsFixture = {
  mount,
  isReady,
  readyCount: () => readyCounter,
  savedText: () => lastSavedText,
  alerts,
  sceneElements,
  viewportPoint,
};
