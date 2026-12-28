import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { compileDiagramSource, validateDiagramSource } from '../../src/authoring/diagramSource.js';
import { sceneCoordsToViewportCoords } from '@excalidraw/excalidraw';
import { createScene, findSemanticElement, projectView } from '../../src/adapter/index.js';
import { parseAndValidateChain } from '../../src/chain/index.js';
import { exportChainBundleBlob } from '../../src/bundle/chainBrowser.js';
import { createChainEditorSession } from '../../src/viewer/chainEditorSession.js';
import { InstalledViewChain } from '../../src/viewer/ViewChainViewer.jsx';
import { ProjectViewChainViewer } from '../../src/viewer/ProjectViewChainViewer.jsx';
import '../../src/app.css';

const host = document.querySelector('#root');
const root = createRoot(host);
const output = document.querySelector('#result');

const assert = (condition, message) => { if (!condition) throw new Error(message); };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(predicate, message, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await sleep(40);
  }
  throw new Error(typeof message === 'function' ? message() : message);
}

function makeExcalidrawDrawing(label = 'Sketch box') {
  return {
    type: 'excalidraw',
    version: 2,
    source: 'https://excalidraw.com',
    elements: [
      {
        id: 'sketch-rect-1',
        type: 'rectangle',
        x: 40,
        y: 40,
        width: 220,
        height: 110,
        angle: 0,
        strokeColor: '#1e1e1e',
        backgroundColor: '#e7f5ff',
        fillStyle: 'solid',
        strokeWidth: 2,
        strokeStyle: 'solid',
        roughness: 1,
        opacity: 100,
        groupIds: [],
        frameId: null,
        roundness: { type: 3 },
        seed: 101,
        version: 1,
        versionNonce: 101,
        isDeleted: false,
        boundElements: [{ id: 'sketch-text-1', type: 'text' }],
        updated: 1,
        link: null,
        locked: false,
      },
      {
        id: 'sketch-text-1',
        type: 'text',
        x: 70,
        y: 80,
        width: 160,
        height: 25,
        angle: 0,
        strokeColor: '#1e1e1e',
        backgroundColor: 'transparent',
        fillStyle: 'solid',
        strokeWidth: 2,
        strokeStyle: 'solid',
        roughness: 1,
        opacity: 100,
        groupIds: [],
        frameId: null,
        roundness: null,
        seed: 102,
        version: 1,
        versionNonce: 102,
        isDeleted: false,
        boundElements: null,
        updated: 1,
        link: null,
        locked: false,
        text: label,
        fontSize: 20,
        fontFamily: 5,
        textAlign: 'center',
        verticalAlign: 'middle',
        containerId: 'sketch-rect-1',
        originalText: label,
        autoResize: true,
        lineHeight: 1.25,
      },
    ],
    appState: { viewBackgroundColor: '#ffffff' },
    files: {},
  };
}

function pointer(target, type, x, y, buttons = type === 'pointerdown' ? 1 : 0) {
  target.dispatchEvent(new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerId: 1,
    pointerType: 'mouse',
    isPrimary: true,
    button: 0,
    buttons,
    clientX: x,
    clientY: y,
  }));
}

async function selectInspectorItem(scope, value) {
  const settings = scope.querySelector('.lm-settings');
  assert(settings, 'Options disclosure not found');
  settings.open = true;
  const picker = scope.querySelector('[aria-label="Inspect a diagram item"]');
  assert(picker, 'Inspect picker not found');
  picker.value = value;
  picker.dispatchEvent(new Event('change', { bubbles: true }));
  await until(() => scope.querySelector('.lm-inspector')?.dataset.semanticId === value.split(':')[1], `Inspector did not open ${value}`);
  settings.open = false;
}

function selectNode(api, id, menu = false) {
  const shape = findSemanticElement(api.getSceneElements(), 'node', id);
  const { x, y } = sceneCoordsToViewportCoords({
    sceneX: shape.x + shape.width / 2, sceneY: shape.y + shape.height / 2,
  }, api.getAppState());
  const canvas = host.querySelector('.lm-editor canvas.interactive');
  if (menu) {
    canvas.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2 }));
  } else {
    pointer(canvas, 'pointerdown', x, y);
    pointer(canvas, 'pointerup', x, y);
  }
}

const popup = () => host.querySelector('.lm-viewer-stage > .lm-canvas-preview');
async function waitForPreview(id) {
  await until(() => popup()?.dataset.semanticId === id
    && popup().querySelector('.lm-canvas-preview-stage[aria-busy="false"] canvas'), () =>
    `Diagram for ${id} did not fit: ${popup()?.textContent} / ${host.querySelector('.lm-inspector')?.dataset.semanticId}`);
  assert(!popup().closest('.lm-inspector') && !popup().querySelector('header, .lm-inspector-title, .lm-canvas-open-full, .lm-canvas-fit'),
    'Diagram inherited document controls');
  assert(getComputedStyle(popup()).borderTopWidth === '0px', 'Diagram still has a visible border');
  checkNoAncestorZoom(popup());
}

async function dismissPreview() {
  popup().querySelector('.lm-preview-close').click();
  await until(() => !popup(), 'Close left preview open');
}

function checkNoAncestorZoom(element) {
  let cursor = element;
  while (cursor && cursor !== document.documentElement) {
    const z = Number(getComputedStyle(cursor).zoom);
    assert(Math.abs(z - 1) < 1e-3, `Expected zoom 1 on ${cursor.className || cursor.tagName}, got ${z}`);
    cursor = cursor.parentElement;
  }
}

async function buildSharedFixtures() {
  const parentSource = validateDiagramSource({
    schemaVersion: 1,
    id: 'parent-map',
    title: 'Parent Architecture',
    profile: 'c4-reference-v1',
    nodes: [
      { id: 'gateway', label: 'API Gateway', body: 'Entry point with attached canvas diagrams.', sources: ['gateway.js:20'] },
      { id: 'service', label: 'Order Service', body: 'Dispatches orders.', details: 'Routes each order to a free worker.' },
      { id: 'worker', label: 'Order Worker', body: 'Processes background jobs.' },
    ],
    relations: [
      { id: 'forward', from: 'gateway', to: 'service', label: 'routes orders' },
      { id: 'enqueue', from: 'service', to: 'worker', label: 'dispatches jobs' },
    ],
    layout: { mode: 'auto' },
    page: { legend: false },
  });
  const compiledParent = compileDiagramSource(parentSource);
  const parentModel = {
    ...compiledParent.model,
    reading: {
      files: {
        'canvas-map': {
          kind: 'canvas',
          name: 'sub-flow.locus-map.json',
          canvasId: 'sub-flow',
          format: 'locus-map',
          title: 'Embedded Sub-Flow',
          sourcePath: 'diagrams/sub-flow.mjs',
        },
        'canvas-sketch': {
          kind: 'canvas',
          name: 'notes.excalidraw',
          canvasId: 'sketch-notes',
          format: 'excalidraw',
          title: 'Architecture Sketch',
          sourcePath: 'diagrams/notes.excalidraw',
        },
      },
      items: {
        gateway: ['canvas-map', 'canvas-sketch'],
      },
    },
  };
  const baseView = compiledParent.chain.views[0];
  const viewWithNodes = (id, title, question, nodeIds, edgeIds) => ({
    ...baseView,
    id,
    title,
    question,
    nodeIds,
    edgeIds,
  });
  const parentChain = parseAndValidateChain({
    ...compiledParent.chain,
    question: 'How do orders move from the API gateway to the worker?',
    rootViewId: 'overview',
    views: [
      viewWithNodes('overview', 'Overview', 'Which top-level services handle incoming orders?', ['gateway', 'service', 'worker'], ['forward', 'enqueue']),
      viewWithNodes('detail', 'Order Detail', 'How does the order service dispatch background work?', ['gateway', 'service', 'worker'], ['forward', 'enqueue']),
    ],
    links: [{ fromViewId: 'overview', trigger: 'service', toViewId: 'detail' }],
  }, parentModel);
  const overviewModel = projectView(parentModel, parentChain, 'overview');
  const detailModel = projectView(parentModel, parentChain, 'detail');
  const overviewScene = await createScene(overviewModel);
  const detailScene = await createScene(detailModel);

  // 2-view child locus-map with a readingTree on its root view and a drilldown link.
  const subSource = validateDiagramSource({
    schemaVersion: 1,
    id: 'sub-flow',
    title: 'Embedded Sub-Flow',
    profile: 'c4-reference-v1',
    nodes: [
      { id: 'auth', label: 'Auth Filter', body: 'Validates tokens.' },
      { id: 'router', label: 'Router', body: 'Forwards requests.' },
      { id: 'audit', label: 'Audit Sink', body: 'Records verified requests.' },
    ],
    relations: [
      { id: 'pass', from: 'auth', to: 'router', label: 'passes request' },
      { id: 'log', from: 'router', to: 'audit', label: 'writes audit log' },
    ],
    layout: { mode: 'auto' },
    page: { legend: false },
  });
  const compiledSub = compileDiagramSource(subSource);
  const subBaseView = compiledSub.chain.views[0];
  const subChain = parseAndValidateChain({
    ...compiledSub.chain,
    rootViewId: 'sub-root',
    views: [
      {
        ...subBaseView,
        id: 'sub-root',
        title: 'Sub-Flow Root',
        question: 'How do requests flow through the gateway filter?',
        nodeIds: ['auth', 'router', 'audit'],
        edgeIds: ['pass', 'log'],
        readingTree: { rootId: 'auth', edgeIds: ['pass', 'log'] },
      },
      {
        ...subBaseView,
        id: 'sub-detail',
        title: 'Router Detail',
        question: 'How does the router forward to the audit sink?',
        nodeIds: ['auth', 'router', 'audit'],
        edgeIds: ['pass', 'log'],
      },
    ],
    links: [{ fromViewId: 'sub-root', trigger: 'router', toViewId: 'sub-detail' }],
  }, compiledSub.model);
  const subRootProjected = projectView(compiledSub.model, subChain, 'sub-root');
  const subDetailProjected = projectView(compiledSub.model, subChain, 'sub-detail');
  const subRootScene = await createScene(subRootProjected);
  const subDetailScene = await createScene(subDetailProjected);

  const canvases = new Map([
    ['sub-flow', {
      id: 'sub-flow',
      format: 'locus-map',
      model: compiledSub.model,
      chain: subChain,
      scenes: new Map([['sub-root', subRootScene], ['sub-detail', subDetailScene]]),
      projected: new Map([['sub-root', subRootProjected], ['sub-detail', subDetailProjected]]),
      assetUrls: new Map(),
      assets: {},
    }],
    ['sketch-notes', {
      id: 'sketch-notes',
      format: 'excalidraw',
      drawing: makeExcalidrawDrawing('Initial sketch'),
    }],
  ]);

  return {
    parentModel,
    parentChain,
    overviewModel,
    detailModel,
    overviewScene,
    detailScene,
    canvases,
    subChain,
    subRootScene,
    subDetailScene,
  };
}

async function drawRectangleInCanvas(canvas) {
  const rect = canvas.getBoundingClientRect();
  const startX = rect.left + Math.min(180, rect.width * 0.35);
  const startY = rect.top + Math.min(180, rect.height * 0.35);
  const endX = startX + 110;
  const endY = startY + 70;
  pointer(canvas, 'pointerdown', startX, startY, 1);
  await sleep(30);
  pointer(canvas, 'pointermove', startX + 40, startY + 30, 1);
  await sleep(30);
  pointer(canvas, 'pointermove', endX, endY, 1);
  await sleep(30);
  pointer(canvas, 'pointerup', endX, endY, 0);
}

async function runStandalone() {
  const {
    parentModel,
    parentChain,
    overviewModel,
    detailModel,
    overviewScene,
    detailScene,
    canvases,
  } = await buildSharedFixtures();

  const savedBundles = [];
  let revision = 1;
  const mockDocumentClient = {
    canWrite: true,
    async save({ text }) {
      const parsed = JSON.parse(text);
      savedBundles.push(parsed);
      return { revision: `rev-${++revision}` };
    },
  };

  const linePoints = Array.from({ length: 10_000 }, (_, i) => [i * 0.1, (i % 16) * 2]);
  const heavyDrawing = {
    type: 'excalidraw',
    version: 2,
    source: 'https://excalidraw.com',
    elements: Array.from({ length: 16 }, (_, idx) => ({
      id: `heavy-line-${idx}`,
      type: 'line',
      x: 20,
      y: 20 + idx * 35,
      width: 999.9,
      height: 30,
      angle: 0,
      strokeColor: '#1e1e1e',
      backgroundColor: 'transparent',
      fillStyle: 'solid',
      strokeWidth: 2,
      strokeStyle: 'solid',
      roughness: 0,
      opacity: 100,
      groupIds: [],
      frameId: null,
      roundness: null,
      seed: 200 + idx,
      version: 1,
      versionNonce: 200 + idx,
      isDeleted: false,
      boundElements: null,
      updated: 1,
      link: null,
      locked: false,
      points: linePoints,
      lastCommittedPoint: null,
      startBinding: null,
      endBinding: null,
      startArrowhead: null,
      endArrowhead: null,
    })),
    appState: { viewBackgroundColor: '#ffffff' },
    files: {},
  };
  const standaloneReading = {
    files: {
      ...parentModel.reading.files,
      guide: { kind: 'markdown', name: 'guide.md', text: '## Guide\n\nPrimary document', images: {} },
      'canvas-heavy': {
        kind: 'canvas',
        name: 'heavy.excalidraw',
        canvasId: 'heavy-sketch',
        format: 'excalidraw',
        title: 'Dense Line Sketch',
      },
    },
    items: {
      ...parentModel.reading.items,
      worker: ['guide', 'canvas-sketch'],
      service: ['canvas-sketch', 'guide'],
      forward: ['canvas-sketch'],
      gateway: [...parentModel.reading.items.gateway, 'canvas-heavy'],
    },
  };
  const standaloneParentModel = { ...parentModel, reading: standaloneReading };
  const standaloneOverviewModel = { ...overviewModel, reading: standaloneReading };
  const standaloneCanvases = new Map(canvases);
  standaloneCanvases.set('heavy-sketch', { id: 'heavy-sketch', format: 'excalidraw', drawing: heavyDrawing });

  const installation = {
    model: standaloneParentModel,
    chain: parentChain,
    scenes: new Map([['overview', overviewScene], ['detail', detailScene]]),
    projected: new Map([['overview', standaloneOverviewModel], ['detail', detailModel]]),
    assetUrls: new Map(),
    assets: {},
    canvases: standaloneCanvases,
    binding: {
      client: mockDocumentClient,
      revision: 'rev-1',
      path: 'parent.locus-map.json',
      writable: true,
    },
    dispose() {},
  };

  const session = createChainEditorSession(installation);
  const realGetCanvasScene = session.getCanvasScene.bind(session);
  let failNextSubDetail = false;
  session.getCanvasScene = (id, viewId) => {
    if (failNextSubDetail && id === 'sub-flow' && viewId === 'sub-detail') {
      failNextSubDetail = false;
      return { type: 'excalidraw', version: 99, elements: [] };
    }
    return realGetCanvasScene(id, viewId);
  };
  const realChangeCanvasDrawing = session.changeCanvasDrawing.bind(session);
  let rejectNextDrawing = false;
  let rejectedDrawingCalls = 0;
  session.changeCanvasDrawing = (id, next) => {
    if (rejectNextDrawing) {
      rejectedDrawingCalls++;
      throw Object.assign(new Error('Invalid drawing geometry.'), { code: 'INVALID_DOCUMENT' });
    }
    return realChangeCanvasDrawing(id, next);
  };

  let parentApi = null;
  let parentReadyCount = 0;
  let fileErrorEvents = [];

  function StandaloneHost() {
    const [fileError, setFileError] = useState(null);
    return (
      <InstalledViewChain
        installation={installation}
        editorSession={session}
        fileError={fileError}
        onOpen={() => {}}
        onRebuild={() => {}}
        onDismissError={() => setFileError(null)}
        onFileError={err => { fileErrorEvents.push(err?.message ?? String(err)); setFileError(err); }}
        onReady={value => {
          parentApi = value;
          parentReadyCount++;
        }}
      />
    );
  }

  host.style.height = '768px';
  root.render(<StandaloneHost />);
  await until(() => parentApi && !host.querySelector('.lm-mode button')?.disabled, 'Parent ViewChainViewer did not install');

  const card = () => host.querySelector('.lm-inspector');
  const camera = () => {
    const { scrollX, scrollY, zoom } = parentApi.getAppState();
    return JSON.stringify([scrollX, scrollY, zoom.value]);
  };
  const before = camera();
  const pathPanel = host.querySelector('.lm-path-finder');
  pathPanel.querySelector('summary').click();
  assert(pathPanel.open, 'Path panel did not open');
  selectNode(parentApi, 'gateway');
  await waitForPreview('gateway');
  assert(!pathPanel.open, 'Path panel stayed above the diagram');
  for (const control of [popup().querySelector('.lm-preview-note-toggle'), popup().querySelector('.lm-preview-close'),
    host.querySelector('.lm-inspector-resize[data-preview] [data-resize-edge="ne"]')]) {
    const { x, y, width, height } = control.getBoundingClientRect();
    assert(control.contains(document.elementFromPoint(x + width / 2, y + height / 2)), 'Covered control: ' + control.outerHTML);
  }
  assert(!card() && !popup().querySelector('.lm-preview-note'), 'Direct click opened a reader or expanded note');
  const toggle = popup().querySelector('.lm-preview-note-toggle');
  assert(toggle.getAttribute('aria-expanded') === 'false', 'Note started open');
  toggle.click();
  await until(() => popup().querySelector('.lm-preview-note')?.textContent.includes('Entry point'), 'Wrong author note');
  const note = popup().querySelector('.lm-preview-note');
  const position = () => {
    const box = note.getBoundingClientRect();
    return [box.x, box.y, getComputedStyle(note).fontSize].join(',');
  };
  const initial = position();
  const stage = popup().querySelector('.lm-canvas-preview-stage');
  const rect = stage.getBoundingClientRect();
  const canvas = document.elementFromPoint(rect.x + 60, rect.y + 100);
  assert(canvas.tagName === 'CANVAS', 'Inactive diagram canvas');
  // Measure ink on the actual Excalidraw bitmap so a blank or frozen preview cannot pass.
  const ink = (surface = stage) => {
    const bitmap = surface.querySelector('canvas.static');
    const { width, height } = bitmap;
    const pixels = bitmap.getContext('2d').getImageData(0, 0, width, height).data;
    let left = width, right = 0, top = height;
    for (let y = 0; y < height; y += 2) {
      for (let x = 0; x < width; x += 2) {
        const i = 4 * (y * width + x);
        if (!pixels[i + 3] || pixels[i] > 180) continue;
        left = Math.min(left, x);
        right = Math.max(right, x);
        top = Math.min(top, y);
      }
    }
    return { width: right - left, top, left, right, viewport: width };
  };
  const wheel = ctrlKey => canvas.dispatchEvent(new WheelEvent('wheel', { clientX: rect.x + 60, clientY: rect.y + 100,
    deltaY: -100, ctrlKey, bubbles: true, cancelable: true }));
  await until(() => ink().width > 0, 'No diagram ink after fit');
  const fit = ink();
  const previewZoom = () => parseInt(popup().querySelector('[aria-label="Fit preview"]').textContent, 10);
  const openingZoom = previewZoom();
  popup().querySelector('[aria-label="Zoom out preview"]').click();
  await until(() => previewZoom() === openingZoom - 5 && ink().width < fit.width - 5,
    'Minus did not shrink the painted drawing');
  popup().querySelector('[aria-label="Zoom in preview"]').click();
  await until(() => previewZoom() === openingZoom && Math.abs(ink().width - fit.width) <= 4,
    'Plus did not restore the painted drawing');
  assert(position() === initial && before === camera(), 'Zoom buttons moved the note or the parent map');
  wheel(false);
  await until(() => Math.abs(ink().top - fit.top) > 10, 'Wheel did not pan the inner drawing', 2500);
  const panned = ink();
  wheel(true);
  await until(() => Math.abs(ink().width - panned.width) > 5, 'Ctrl+wheel did not zoom the inner drawing', 2500);
  assert(position() === initial && before === camera(), 'Preview gesture moved the note or parent');
  toggle.click();
  await until(() => !popup().querySelector('.lm-preview-note'), 'Note did not collapse');
  stage.focus();
  stage.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  await until(() => !popup(), 'Escape did not close the diagram');
  assert(document.activeElement === host.querySelector('.lm-viewer-stage'), 'Focus did not return to the parent');

  const arrow = findSemanticElement(parentApi.getSceneElements(), 'edge', 'forward');
  const [a, b] = arrow.points;
  const point = sceneCoordsToViewportCoords({
    sceneX: arrow.x + a[0] * 0.75 + b[0] * 0.25, sceneY: arrow.y + a[1] * 0.75 + b[1] * 0.25,
  }, parentApi.getAppState());
  const editor = host.querySelector('.lm-editor canvas.interactive');
  pointer(editor, 'pointerdown', point.x, point.y);
  pointer(editor, 'pointerup', point.x, point.y);
  await waitForPreview('forward');
  assert(!popup().querySelector('.lm-preview-note-toggle'), 'Empty note added a control to the diagram');
  await dismissPreview();

  selectNode(parentApi, 'worker');
  await until(() => card()?.textContent.includes('Primary document'), 'Markdown lost priority to secondary canvas');
  assert(!popup() && !card().querySelector('canvas'), 'Markdown reader mounted a drawing');
  card().querySelector('.lm-close').click();
  await until(() => !card(), 'Reader did not close');

  selectNode(parentApi, 'gateway', true);
  await until(() => host.querySelector('.lm-item-menu'), 'No element menu');
  assert(host.querySelector('.lm-item-menu').textContent.includes('Open full canvas: Embedded Sub-Flow'), 'Menu lost full canvas access');
  const sources = [...host.querySelectorAll('.lm-item-menu button')].find(button => button.textContent === 'Sources');
  assert(sources, 'No access to sources in the element menu');
  sources.click();
  await until(() => card()?.querySelector('.lm-evidence-section[open]')?.textContent.includes('gateway.js:20'), 'Menu did not reveal sources');
  card().querySelector('.lm-close').click();
  await until(() => !card(), 'Could not close sources');
  selectNode(parentApi, 'gateway', true);
  await until(() => host.querySelector('.lm-item-menu'), 'Could not reopen element menu');
  host.querySelector('.lm-item-menu button').click();
  await until(() => card()?.dataset.semanticId === 'gateway', 'Inspect did not open the full card');
  assert(card().querySelector('[data-material-picker] .lm-material-path-text')?.textContent === 'diagrams/sub-flow.mjs', 'Canvas sourcePath metadata missing');
  assert(!card().querySelector('canvas'), 'Inspect still embeds a canvas');

  card().querySelector('.lm-settings-toggle').click();
  await until(() => card().querySelector('[aria-label="Inspector text zoom"]'), 'Reading zoom slider did not appear');
  const slider = card().querySelector('[aria-label="Inspector text zoom"]');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(slider, '125');
  slider.dispatchEvent(new Event('input', { bubbles: true }));
  await until(() => Math.abs(Number(getComputedStyle(card().querySelector('.lm-inspector-content')).zoom) - 1.25) < 1e-3, 'Text block did not zoom to 125%');
  const open = card().querySelector('.lm-preview-action');
  open.focus();
  const scroll = card().scrollTop;
  open.click();
  await waitForPreview('gateway');
  assert(getComputedStyle(card()).visibility === 'hidden', 'Inspector is visible behind preview');
  assert(!popup().querySelector('.lm-preview-note'), 'Previous note state leaked into new preview');
  const mountedReader = card(), mountedPreview = popup();
  popup().querySelector('canvas.interactive').dispatchEvent(new MouseEvent('contextmenu', {
    bubbles: true, cancelable: true, button: 2, clientX: rect.x + 40, clientY: rect.y + 50,
  }));
  await sleep(120);
  assert(popup() === mountedPreview && card() === mountedReader && !host.querySelector('.lm-item-menu'),
    'Right click in preview replaced the underlying reader');
  await dismissPreview();
  assert(document.activeElement === open && card().scrollTop === scroll, 'Closing lost the Inspector focus or position');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(slider, '100');
  slider.dispatchEvent(new Event('input', { bubbles: true }));
  card().querySelector('.lm-settings-toggle').click();

  const materialPicker = () => card().querySelector('[data-material-picker]');
  const materialOption = id => card().querySelector(`[data-material-option="${id}"]`);
  const selectMaterial = id => {
    materialPicker().click();
    materialOption(id).click();
  };
  const activePanel = () => card().querySelector('section[aria-label="Primary document"]');
  async function previewTab(id) {
    selectMaterial(id);
    await until(() => activePanel()?.dataset.materialId === id, 'Material option did not switch');
    assert(!popup(), 'Attachment loaded before preview was requested');
    activePanel().querySelector('.lm-preview-action').click();
    await waitForPreview('gateway');
    await dismissPreview();
  }
  await previewTab('canvas-sketch');
  await previewTab('canvas-map');

  // Opening the full document remains separate from previewing it.
  const headerRowsBefore = host.querySelectorAll('.lm-chain-header, .lm-document-location, .lm-route-context').length;
  card().querySelector('section[aria-label="Primary document"] .lm-canvas-open-full').click();
  await until(() => host.querySelector('.lm-view-chain')?.dataset.openCanvas === 'sub-flow', 'Full-screen locus-map canvas did not open');
  await until(() => !host.querySelector('.lm-mode button')?.disabled, 'Embedded locus-map viewer did not finish loading');
  assert(!host.querySelector('.lm-route-context'), 'Opening embedded canvas added a .lm-route-context row');
  const headerRowsDuring = host.querySelectorAll('.lm-chain-header, .lm-document-location, .lm-route-context').length;
  assert(headerRowsDuring <= headerRowsBefore, `Header rows increased from ${headerRowsBefore} to ${headerRowsDuring}`);
  const getReturnButton = () => host.querySelector('.lm-return-source');
  assert(getReturnButton()?.getAttribute('aria-label') === 'Return to Overview', `Expected Return to Overview pill, got ${getReturnButton()?.getAttribute('aria-label')}`);

  // 6b. Child readingTree rendered on Sub-Flow Root (fold button present).
  const activeChildLayer = () => host.querySelector('.lm-canvas-layer:not(.lm-canvas-suspended)');
  await until(() => activeChildLayer()?.querySelector('.lm-tree-fold'), 'Child readingTree fold button did not render');

  // 6b-fail. Simulated child view install failure must lock the canvas/toolbar/Save until returning.
  await selectInspectorItem(host, 'node:router');
  await until(() => activeChildLayer().querySelector('.lm-drilldown button[aria-label="Open diagram: Router Detail"]'), 'Child corner missing');
  failNextSubDetail = true;
  activeChildLayer().querySelector('.lm-drilldown button[aria-label="Open diagram: Router Detail"]').click();
  await until(() => Boolean(host.querySelector('.lm-chain-file-message')),
    'Failed child install error did not surface via FileMessage');
  assert(!host.querySelector('.lm-chain-file-path'), 'Failed child canvas install error must not bleed parent diagram path');
  assert(host.querySelector('.lm-shell-controls')?.hasAttribute('inert'), '.lm-shell-controls was not inert after failed child install');
  assert(activeChildLayer()?.hasAttribute('inert'), 'Child canvas layer was not inert after failed child install');
  assert(host.querySelector('.lm-mode button')?.disabled === true, 'Mode buttons remained enabled after failed child install');
  assert(host.querySelector('button[aria-label="Save chain file"]')?.disabled === true, 'Save remained enabled after failed child install');
  assert(savedBundles.length === 0, 'Save ran unexpectedly after failed child install');
  const dismissAlert = () => [...host.querySelectorAll('.lm-chain-file-message button')]
    .find(btn => (btn.getAttribute('aria-label') || btn.textContent.trim()) === 'Dismiss');
  dismissAlert()?.click();
  await until(() => !host.querySelector('.lm-chain-file-message'), 'Could not dismiss failed child install error');
  getReturnButton().click();
  await until(() => host.querySelector('.lm-chain-breadcrumb [aria-current]')?.textContent === 'Sub-Flow Root'
    && !host.querySelector('.lm-shell-controls')?.hasAttribute('inert')
    && !activeChildLayer()?.hasAttribute('inert')
    && !host.querySelector('.lm-mode button')?.disabled
    && !host.querySelector('button[aria-label="Save chain file"]')?.disabled,
  'Returning from failed child install did not restore interactive Sub-Flow Root');

  // 6c. Drill down ↘ inside child locus-map to Router Detail, then return via internal ← pill to Sub-Flow Root.
  await selectInspectorItem(host, 'node:router');
  await until(() => activeChildLayer().querySelector('.lm-drilldown button[aria-label="Open diagram: Router Detail"]'), 'Child corner missing');
  activeChildLayer().querySelector('.lm-drilldown button[aria-label="Open diagram: Router Detail"]').click();
  await until(() => host.querySelector('.lm-chain-breadcrumb [aria-current]')?.textContent === 'Router Detail', 'Child drilldown did not navigate to Router Detail');
  await until(() => getReturnButton()?.getAttribute('aria-label') === 'Return to Sub-Flow Root', 'Internal child return button did not update to Return to Sub-Flow Root');
  assert(host.querySelector('.lm-view-chain')?.dataset.openCanvas === 'sub-flow', 'Child drilldown left embedded canvas');
  getReturnButton().click();
  await until(() => host.querySelector('.lm-chain-breadcrumb [aria-current]')?.textContent === 'Sub-Flow Root', 'Internal child ← did not return to Sub-Flow Root');
  await until(() => getReturnButton()?.getAttribute('aria-label') === 'Return to Overview', 'Return button did not restore Return to Overview after internal back');
  await until(() => !host.querySelector('.lm-mode button')?.disabled, 'Sub-Flow Root did not finish loading after internal back');

  // 7. Real UI Edit -> check SceneEditPrompt target provenance -> Save -> Return on embedded locus-map.
  const modeButton = label => [...host.querySelectorAll('.lm-mode button')].find(btn => btn.textContent === label);
  modeButton('Edit').click();
  await until(() => modeButton('Edit').getAttribute('aria-pressed') === 'true', 'Child locus-map did not switch to Edit mode');
  const childSettings = host.querySelector('.lm-settings');
  childSettings.open = true;
  const sketchToggle = [...childSettings.querySelectorAll('button')].find(btn => btn.textContent.startsWith('Sketch:'));
  assert(sketchToggle, 'Child Sketch toggle not found');
  sketchToggle.click();
  childSettings.open = false;
  await until(() => session.snapshot().dirty === true, 'Editing child locus-map via UI did not mark session dirty');

  // Verify SceneEditPrompt provenance contains canvasId and sourcePath.
  const editPromptDetails = host.querySelector('.lm-chain-header .lm-edit-prompt');
  assert(editPromptDetails, 'Child SceneEditPrompt did not render in Edit mode');
  editPromptDetails.querySelector('summary').click();
  await until(() => editPromptDetails.querySelector('textarea')?.value.includes('"canvasId":"sub-flow"'), 'SceneEditPrompt missing canvasId provenance');
  const promptText = editPromptDetails.querySelector('textarea').value;
  assert(promptText.includes('"sourcePath":"diagrams/sub-flow.mjs"'), `SceneEditPrompt missing sourcePath: ${promptText}`);
  assert(promptText.includes('"attachment":"sub-flow.locus-map.json"'), `SceneEditPrompt missing attachment: ${promptText}`);
  editPromptDetails.querySelector('summary').click();

  // Click real Save button via UI and verify confirmed bundle contains edited child scene and dirty clears.
  const saveButton = host.querySelector('button[aria-label="Save chain file"]');
  assert(saveButton && !saveButton.disabled, 'Save chain file button unavailable');
  saveButton.click();
  await until(() => savedBundles.length === 1 && session.snapshot().dirty === false, 'Saving edited child locus-map did not complete and clear dirty');
  const savedSubScene = savedBundles[0]?.canvases?.['sub-flow']?.scenes?.['sub-root'];
  assert(savedSubScene && Array.isArray(savedSubScene.elements), 'Saved bundle missing edited sub-flow scene');
  const editedSketchElement = savedSubScene.elements.find(el => el.customData?.locusMap?.role === 'shape');
  assert(editedSketchElement?.roughness !== undefined, 'Saved sub-flow scene missing elements');

  // 8. Click ← Parent pill to return cleanly to Overview; verify parent never reinstalled!
  getReturnButton().click();
  await until(() => !host.querySelector('.lm-view-chain')?.dataset.openCanvas, 'Did not return to parent diagram');
  await until(() => !host.querySelector('.lm-mode button')?.disabled, 'Parent diagram controls not enabled after return');
  assert(parentReadyCount === 1, `Parent DiagramViewer reinstalled on return (onReady count=${parentReadyCount})`);
  const headerRowsAfter = host.querySelectorAll('.lm-chain-header, .lm-document-location, .lm-route-context').length;
  assert(headerRowsAfter === headerRowsBefore, `Returning to parent changed header rows from ${headerRowsBefore} to ${headerRowsAfter}`);

  // 8b-deferred. Deferred startup failure in EmbeddedExcalidrawEditor must leave status='failed' (never hang in 'loading').
  await selectInspectorItem(host, 'node:gateway');
  selectMaterial('canvas-sketch');
  await until(() => activePanel()?.dataset.materialId === 'canvas-sketch' && activePanel().querySelector('.lm-canvas-open-full'), 'Supporting Excalidraw pop-out button missing before deferred failure test');
  const realGetBoundingClientRect = Element.prototype.getBoundingClientRect;
  let injectedDeferredFailure = false;
  Element.prototype.getBoundingClientRect = function patchedRect() {
    if (!injectedDeferredFailure && this.getAttribute?.('aria-label') === 'Architecture Sketch canvas') {
      injectedDeferredFailure = true;
      Element.prototype.getBoundingClientRect = realGetBoundingClientRect;
      throw new Error('Deferred sketch camera failure.');
    }
    return realGetBoundingClientRect.apply(this, arguments);
  };
  try {
    activePanel().querySelector('.lm-canvas-open-full').click();
    await until(() => host.querySelector('.lm-chain-file-message')?.textContent.includes('Deferred sketch camera failure.'),
      'Deferred EmbeddedExcalidrawEditor failure did not surface via FileMessage');
    assert(!host.querySelector('.lm-chain-file-path'), 'Deferred EmbeddedExcalidrawEditor failure must not bleed parent diagram path');
    assert(host.querySelector('.lm-shell-controls')?.hasAttribute('inert'), '.lm-shell-controls was not inert after deferred sketch failure');
    assert(activeChildLayer()?.hasAttribute('inert'), 'Child sketch layer was not inert after deferred sketch failure');
    assert(saveButton.disabled === true, 'Save remained enabled after deferred sketch failure');
    dismissAlert()?.click();
    await until(() => !host.querySelector('.lm-chain-file-message'), 'Could not dismiss deferred sketch failure');
    getReturnButton().click();
    await until(() => !host.querySelector('.lm-view-chain')?.dataset.openCanvas, 'Did not recover from deferred sketch failure');
    await until(() => !host.querySelector('.lm-mode button')?.disabled, 'Parent controls remained disabled after deferred sketch failure');
  } finally {
    Element.prototype.getBoundingClientRect = realGetBoundingClientRect;
  }

  // 8b. Re-open gateway, switch to Excalidraw attachment tab, pop it out full-screen,
  // test native Undo, rejected drawing blocking flush/save/return, then valid edit + Save + Return.
  await selectInspectorItem(host, 'node:gateway');
  selectMaterial('canvas-sketch');
  await until(() => activePanel()?.dataset.materialId === 'canvas-sketch' && activePanel().querySelector('.lm-canvas-open-full'), 'Supporting Excalidraw pop-out button missing');
  activePanel().querySelector('.lm-canvas-open-full').click();
  await until(() => host.querySelector('.lm-view-chain')?.dataset.openCanvas === 'sketch-notes', 'Full-screen Excalidraw canvas did not open');
  await until(() => !host.querySelector('.lm-mode button')?.disabled, 'Embedded Excalidraw editor did not finish loading');
  const drawing = activeChildLayer();
  await until(() => ink(drawing).width > 0, 'Missing initial drawing');
  const wide = ink(drawing);
  host.style.width = '820px';
  await until(() => {
    const narrow = ink(drawing);
    return narrow.viewport < wide.viewport && narrow.width > 0 && narrow.width < wide.width
      && narrow.left > 0 && narrow.right < narrow.viewport - 1
      && Math.abs(narrow.left + narrow.right - narrow.viewport) < 12;
  }, () => 'Full-screen drawing was cropped or off-center after narrowing: ' + JSON.stringify({ wide, narrow: ink(drawing) }), 5000);
  host.style.width = '';
  await until(() => Math.abs(ink(drawing).width - wide.width) < 4, 'Repeated resize compounded the margin');
  modeButton('Edit').click();
  await until(() => modeButton('Edit').getAttribute('aria-pressed') === 'true', 'Embedded Excalidraw editor did not switch to Edit mode');
  assert(session.snapshot().dirty === false, 'Opening imported .excalidraw marked session dirty');

  // Draw a rectangle and trigger native Excalidraw Undo: session must return clean while preserving imported source.
  const sketchLayer = activeChildLayer();
  await until(() => sketchLayer.querySelector('[data-testid="toolbar-rectangle"]'), 'Excalidraw Rectangle tool did not appear');
  const rectTool = sketchLayer.querySelector('[data-testid="toolbar-rectangle"]');
  (rectTool.closest('label') ?? rectTool).click();
  await until(() => rectTool.checked, 'Excalidraw Rectangle tool did not become checked');
  const interactiveCanvas = sketchLayer.querySelector('canvas.interactive');
  assert(interactiveCanvas, 'Excalidraw interactive canvas not found');
  await drawRectangleInCanvas(interactiveCanvas);
  await until(() => session.snapshot().dirty === true, 'Drawing rectangle on imported .excalidraw did not mark session dirty');
  const excalidrawHost = sketchLayer.querySelector('.excalidraw');
  assert(excalidrawHost, 'Excalidraw host container not found for native Undo');
  excalidrawHost.focus();
  const undoShortcut = /Mac|iPod|iPhone|iPad/.test(navigator.platform) ? { metaKey: true } : { ctrlKey: true };
  excalidrawHost.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', code: 'KeyZ', ...undoShortcut, bubbles: true, cancelable: true }));
  await until(() => session.snapshot().dirty === false, 'Native Undo on imported .excalidraw did not clear dirty state');
  assert(session.getCanvasDrawing('sketch-notes')?.source === 'https://excalidraw.com',
    `Native Undo altered preserved imported source: ${session.getCanvasDrawing('sketch-notes')?.source}`);

  // Draw another rectangle in Edit mode while validation rejects the drawing.
  rejectNextDrawing = true;
  (rectTool.closest('label') ?? rectTool).click();
  await until(() => rectTool.checked, 'Excalidraw Rectangle tool did not stay/become checked');
  await drawRectangleInCanvas(interactiveCanvas);
  await until(() => rejectedDrawingCalls > 0 && host.querySelector('.lm-chain-file-message')?.textContent.includes('Invalid drawing geometry.'),
    () => `Rejected drawing error did not surface via FileMessage (rejectedDrawingCalls=${rejectedDrawingCalls}, fileErrorEvents=${JSON.stringify(fileErrorEvents.slice(-3))}, alerts=${host.querySelectorAll('[role="alert"]').length}, msg=${host.querySelector('.lm-chain-file-message')?.textContent ?? 'none'})`,
    5_000);
  assert(session.snapshot().dirty === false, 'Rejected drawing should not mark session dirty');

  // Save MUST be blocked and surface the rejected drawing error (not masked by generic unfinished-edit text).
  saveButton.click();
  await sleep(120);
  assert(savedBundles.length === 1, 'Save proceeded despite rejected embedded drawing');
  assert(host.querySelector('.lm-chain-file-message')?.textContent.includes('Invalid drawing geometry.'),
    `Save masked rejected drawing error: ${host.querySelector('.lm-chain-file-message')?.textContent}`);
  assert(!host.querySelector('.lm-chain-file-path'), 'Rejected embedded drawing error must not bleed parent diagram path');

  // Return button MUST also be blocked while rejected drawing persists (proves lastSerializedRef was NOT advanced!).
  getReturnButton().click();
  await sleep(120);
  assert(host.querySelector('.lm-view-chain')?.dataset.openCanvas === 'sketch-notes', 'Return button bypassed rejected drawing error');
  assert(host.querySelector('.lm-chain-file-message')?.textContent.includes('Invalid drawing geometry.'),
    'Return masked rejected drawing error');

  // Now allow valid drawing commit -> Save retries commitSnapshot because lastSerializedRef was never advanced -> saves & clears dirty!
  rejectNextDrawing = false;
  saveButton.click();
  await until(() => savedBundles.length === 2 && session.snapshot().dirty === false, 'Valid embedded .excalidraw save did not complete after clearing rejection');
  const savedSketch = savedBundles[1]?.canvases?.['sketch-notes'];
  assert(savedSketch && savedSketch.elements.filter(el => !el.isDeleted).length > 2,
    `Saved embedded .excalidraw did not include the newly drawn rectangle (elements=${savedSketch?.elements?.length})`);

  // Return cleanly from embedded Excalidraw canvas.
  getReturnButton().click();
  await until(() => !host.querySelector('.lm-view-chain')?.dataset.openCanvas, 'Did not return from embedded Excalidraw canvas');
  await until(() => !host.querySelector('.lm-mode button')?.disabled, 'Parent diagram controls not active after Excalidraw return');
  assert(parentReadyCount === 1, `Parent DiagramViewer reinstalled after Excalidraw return (count=${parentReadyCount})`);

  // 8c. Dense 160,000-point .excalidraw renders in both CanvasPreview and EmbeddedExcalidrawEditor without stack overflow.
  await selectInspectorItem(host, 'node:gateway');
  await previewTab('canvas-heavy');
  activePanel().querySelector('.lm-canvas-open-full').click();
  await until(() => host.querySelector('.lm-view-chain')?.dataset.openCanvas === 'heavy-sketch', '160,000-point Excalidraw canvas did not open');
  await until(() => !host.querySelector('.lm-mode button')?.disabled, '160,000-point EmbeddedExcalidrawEditor did not finish loading');
  assert(!host.querySelector('.lm-chain-file-message'), 'Unexpected error loading 160,000-point Excalidraw canvas');
  getReturnButton().click();
  await until(() => !host.querySelector('.lm-view-chain')?.dataset.openCanvas, 'Did not return from 160,000-point Excalidraw canvas');
  await until(() => !host.querySelector('.lm-mode button')?.disabled, 'Parent controls not active after returning from 160,000-point canvas');

  selectNode(parentApi, 'service');
  await until(() => card()?.dataset.semanticId === 'service', 'Same-file link hid the card');
  assert(!popup() && !card().querySelector('.lm-details-section'), 'Linked card offered a second destination');
  await until(() => card().querySelector('[aria-label="Primary document"]')?.textContent.includes('Primary document'),
    'A preceding sketch displaced the linked card’s Markdown');
  assert(card().querySelector('.lm-author-note-body')?.textContent.includes('Routes each order'), 'Lost note above the first Markdown');
  assert(card().querySelector('[data-material-picker]')?.dataset.materialActive === 'guide', 'File picker lost its current file');
  host.querySelector('.lm-drilldown button[aria-label="Open diagram: Order Detail"]').click();
  await until(() => host.querySelector('.lm-view-chain')?.dataset.viewId === 'detail', 'Explicit detail navigation failed');

  return {
    ok: true,
    mode: 'standalone',
    primaryCanvasPreview: true,
    supportingCanvasLazyMount: true,
    fixedNoteAndParentCamera: true,
    escapeRestoresCanvas: true,
    zoomScopedOutsideCanvasPreview: true,
    popoutZeroExtraRows: true,
    childReadingTreeRendered: true,
    childInternalDrilldownAndBack: true,
    childSceneEditPromptProvenance: true,
    childLocusMapSavedAndClearedDirty: true,
    parentPreservedWithoutReinstall: true,
    rejectedExcalidrawBlockedAndSurfaced: true,
    validExcalidrawSavedAndClearedDirty: true,
    linkedCardMarkdownAndCorner: true,
  };
}

async function runProject() {
  // Fit ProjectViewChainViewer tightly to narrow mobile viewports (390x844, 320x700).
  document.documentElement.style.height = '100%';
  document.body.style.height = '100%';
  host.style.width = '100%';
  host.style.height = '100dvh';
  host.style.margin = '0';
  output.style.display = 'none';

  const {
    parentModel,
    parentChain,
    overviewScene,
    detailScene,
    canvases,
  } = await buildSharedFixtures();

  const mainBlob = await exportChainBundleBlob({
    model: parentModel,
    chain: parentChain,
    scenes: new Map([['overview', overviewScene], ['detail', detailScene]]),
    assets: {},
    canvases: new Map([
      ['sub-flow', canvases.get('sub-flow')],
      ['sketch-notes', canvases.get('sketch-notes')],
    ]),
  });
  const mainBundle = JSON.parse(await mainBlob.text());

  const targetSource = validateDiagramSource({
    schemaVersion: 1,
    id: 'target-map',
    title: 'Target Service',
    profile: 'c4-reference-v1',
    nodes: [
      { id: 'billing', label: 'Billing API', body: 'Handles invoicing.' },
      { id: 'ledger', label: 'Ledger DB', body: 'Stores transactions.' },
    ],
    relations: [{ id: 'record', from: 'billing', to: 'ledger', label: 'persists entries' }],
    layout: { mode: 'auto' },
    page: { legend: false },
  });
  const compiledTarget = compileDiagramSource(targetSource);
  const targetViewId = compiledTarget.chain.rootViewId;
  const targetScene = await createScene(projectView(compiledTarget.model, compiledTarget.chain, targetViewId));
  const targetBlob = await exportChainBundleBlob({
    model: compiledTarget.model,
    chain: compiledTarget.chain,
    scenes: new Map([[targetViewId, targetScene]]),
    assets: {},
  });
  const targetBundle = JSON.parse(await targetBlob.text());

  const docs = new Map([
    ['main', { bundle: mainBundle, revision: 'main-1', path: 'main.locus-map.json', documentPath: '/project/main.locus-map.json' }],
    ['target', { bundle: targetBundle, revision: 'target-1', path: 'target.locus-map.json', documentPath: '/project/target.locus-map.json' }],
  ]);
  const sketches = new Map([
    ['notes-sketch', { bundle: makeExcalidrawDrawing('Project sketch'), revision: 'sk-1', path: 'notes.excalidraw', documentPath: '/project/notes.excalidraw', map: 'notes-sketch' }],
  ]);

  const documentReadCalls = new Map();
  const previewDocumentCalls = new Map();
  const saveCalls = [];
  let catalogReads = 0;

  const catalog = {
    project: 'canvas-project',
    workspace: { root: '/project', name: 'project' },
    library: { path: '/project', sketches: true },
    entry: { map: 'main', view: 'overview' },
    documents: [
      {
        id: 'main',
        modelId: parentModel.id,
        title: parentModel.title,
        status: 'available',
        path: 'main.locus-map.json',
        views: [
          { id: 'overview', title: 'Overview', family: 'semantic', depth: 0 },
          { id: 'detail', title: 'Order Detail', family: 'semantic', depth: 1 },
        ],
      },
      {
        id: 'target',
        modelId: compiledTarget.model.id,
        title: compiledTarget.model.title,
        status: 'available',
        path: 'target.locus-map.json',
        views: [
          { id: targetViewId, title: 'Target Service', family: 'semantic', depth: 0 },
        ],
      },
      {
        id: 'notes-sketch',
        kind: 'sketch',
        title: 'Notes Sketch',
        status: 'available',
        path: 'notes.excalidraw',
        views: [{ id: 'sketch', title: 'Notes Sketch', family: 'sketch', depth: 0 }],
      },
    ],
    links: [
      {
        from: { map: 'main', view: 'overview', trigger: 'worker' },
        to: { map: 'target', view: targetViewId },
      },
    ],
  };

  let previewResponse;
  const projectClient = {
    id: 'canvas-project',
    canWrite: true,
    async readCatalog() {
      catalogReads++;
      return structuredClone(catalog);
    },
    document(id) {
      return {
        async read() {
          documentReadCalls.set(id, (documentReadCalls.get(id) ?? 0) + 1);
          const doc = docs.get(id);
          if (!doc) throw new Error(`Unknown document ${id}`);
          return {
            bundle: structuredClone(doc.bundle),
            revision: doc.revision,
            path: doc.path,
            documentPath: doc.documentPath,
            readOnly: false,
          };
        },
        async save({ text }) {
          const doc = docs.get(id);
          const parsed = JSON.parse(text);
          const nextRev = `${id}-${saveCalls.length + 2}`;
          doc.bundle = parsed;
          doc.revision = nextRev;
          saveCalls.push({ id, revision: nextRev, bundle: parsed });
          return { revision: nextRev, path: doc.path };
        },
      };
    },
    sketch(id) {
      return {
        async read() {
          const sk = sketches.get(id);
          if (!sk) throw new Error(`Unknown sketch ${id}`);
          return structuredClone(sk);
        },
      };
    },
    async previewDocument(id) {
      if (previewResponse) return previewResponse;
      previewDocumentCalls.set(id, (previewDocumentCalls.get(id) ?? 0) + 1);
      if (sketches.has(id)) return { kind: 'sketch', bundle: structuredClone(sketches.get(id).bundle) };
      const doc = docs.get(id);
      if (!doc) return null;
      return { kind: 'map', bundle: structuredClone(doc.bundle) };
    },
    async openInEditor() {},
  };

  const startUrl = new URL('?project=canvas-project&map=main&view=overview&node=gateway', window.location.href).href;
  window.history.replaceState(null, '', startUrl);

  let readyApi = null;
  root.render(<ProjectViewChainViewer projectClient={projectClient} initialUrl={startUrl} onReady={value => { readyApi = value; }} />);

  const active = () => host.querySelector('.lm-project-active:has(> article[data-view-id])');
  const card = () => active()?.querySelector('.lm-inspector');
  const inspectCardButton = () => [...(active()?.querySelectorAll('.lm-route-context button') ?? [])]
    .find(btn => btn.textContent.trim() === 'Inspect card');

  await until(() => readyApi && active()?.querySelector('.lm-located-node')?.dataset.nodeId === 'gateway'
    && inspectCardButton() && !inspectCardButton().disabled,
    'Project viewer did not open main/overview with gateway locatedNode');
  assert(active().querySelector('.lm-located-node').textContent.includes('Selected card: API Gateway'),
    `Unexpected locatedNode caption: ${active().querySelector('.lm-located-node').textContent}`);

  // Reading a linked card must not fetch the target or take a write lock.
  selectNode(readyApi, 'worker');
  await until(() => card()?.dataset.semanticId === 'worker', 'Linked worker note did not open');
  assert(card().textContent.includes('Processes background jobs.'), 'The source note is missing');
  assert(!popup() && !card().querySelector('.lm-details-section'), 'Target displaced the worker note');
  assert(!previewDocumentCalls.get('target') && !documentReadCalls.get('target'), 'Reading loaded the destination');
  card().querySelector('[aria-label="Close details"]').click();
  selectNode(readyApi, 'worker', true);
  await until(() => active().querySelector('.lm-item-menu'), 'The worker menu did not open');
  assert(active().querySelector('.lm-item-menu').textContent === 'Inspect', 'Menu bypassed the preview preference or the link corner');
  active().querySelector('.lm-item-menu button').click();
  await until(() => card()?.dataset.semanticId === 'worker', 'Inspect did not return to the worker');
  card().querySelector('.lm-close').click();
  const settings = active().querySelector('button[aria-label="Viewer settings"]');
  settings.click();
  const checkbox = () => active().querySelector('.lm-vs-preview-links input');
  await until(checkbox, 'Preview preference missing');
  assert(!checkbox().checked, 'First visit opted in to previews');
  checkbox().click();
  await until(() => checkbox().checked, 'Preview preference did not change');
  settings.click();

  // Opted-in previews read the destination without opening it for editing.
  selectNode(readyApi, 'worker');
  await waitForPreview('worker');
  const popupBox = popup().getBoundingClientRect();
  assert(popupBox.left >= 0 && popupBox.right <= innerWidth, 'Preview overflowed the narrow viewport');
  for (const control of popup().querySelectorAll('.lm-preview-zoom button, .lm-preview-controls button, .lm-preview-handle')) {
    const box = control.getBoundingClientRect();
    const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    assert(control.contains(hit), `Preview control covered at ${innerWidth}px: ${control.getAttribute('aria-label')}`);
  }
  assert((previewDocumentCalls.get('target') ?? 0) >= 1, 'Cross-document ↘ did not call previewDocument(target)');
  assert((documentReadCalls.get('target') ?? 0) === 0, `Cross-document ↘ unexpectedly called document(target).read() (${documentReadCalls.get('target')})`);
  await dismissPreview();

  previewResponse = Promise.resolve(null);
  selectNode(readyApi, 'worker');
  await until(() => popup()?.querySelector('[role="status"]'), 'Missing link did not show a recoverable error');
  await dismissPreview();
  let finish;
  previewResponse = new Promise(resolve => { finish = resolve; });
  selectNode(readyApi, 'worker');
  await until(() => popup()?.dataset.semanticId === 'worker', 'Missing pending preview');
  selectNode(readyApi, 'gateway');
  await waitForPreview('gateway');
  const mounted = popup().querySelector('canvas');
  finish({ kind: 'sketch', bundle: makeExcalidrawDrawing('Obsolete') });
  await sleep(120);
  assert(popup().querySelector('canvas') === mounted && popup().dataset.semanticId === 'gateway', 'Late preview replaced new selection');
  await dismissPreview();
  previewResponse = null;

  // Open gateway via Inspect card button and pop out embedded canvas sub-flow.
  inspectCardButton().click();
  await until(() => card()?.dataset.semanticId === 'gateway', 'Inspect card button did not open gateway Inspector');
  await until(() => card()?.querySelector('.lm-canvas-open-full'), 'Gateway canvas preview pop-out button missing');

  const canvasBounds = () => active().querySelector('.lm-canvas-layer:not(.lm-canvas-suspended) .lm-viewer-stage').getBoundingClientRect();
  const beforeChild = canvasBounds();
  const header = active().querySelector('header.lm-chain-header');
  assert(header.contains(inspectCardButton()) && header.contains(active().querySelector('.lm-located-node')),
    'Linked card and inspection must be in the one header');
  assert(beforeChild.top === header.getBoundingClientRect().bottom && beforeChild.bottom === innerHeight,
    'A linked card or document build should not consume another row');
  card().querySelector('.lm-canvas-open-full').click();
  await until(() => active()?.querySelector('article')?.dataset.openCanvas === 'sub-flow', 'Embedded canvas did not open in Project mode');
  await until(() => !active()?.querySelector('.lm-mode button')?.disabled, 'Embedded canvas editor did not finish loading in Project mode');

  assert(!active().querySelector('.lm-route-context'), 'Parent selection remained visible while the child was active');
  assert(canvasBounds().top === beforeChild.top && canvasBounds().height === beforeChild.height,
    'A nested diagram moved or shortened the drawing area');
  const locationPill = active().querySelector('.lm-chain-header .lm-return-source');
  assert(locationPill, 'The header did not offer a way back to the parent');
  const pillRect = locationPill.getBoundingClientRect();
  assert(pillRect.height > 0 && pillRect.height <= 32, `Return button height ${pillRect.height}px exceeded single-line 32px limit`);
  assert(document.documentElement.scrollWidth <= window.innerWidth + 1,
    `Document overflowed viewport width (${document.documentElement.scrollWidth} > ${window.innerWidth})`);
  assert(pillRect.bottom <= beforeChild.top, 'Return button covered the drawing');

  // Click ← return button: parent returns cleanly with locatedNode caption AND Inspect card intact & working!
  locationPill.click();
  await until(() => !active()?.querySelector('article')?.dataset.openCanvas, 'Did not return to parent in Project mode');
  await until(() => active()?.querySelector('.lm-located-node')?.dataset.nodeId === 'gateway'
    && inspectCardButton() && !inspectCardButton().disabled,
    'Parent locatedNode caption or Inspect card button was lost after returning from embedded canvas');
  assert(!card(), 'Inspector should remain closed until user clicks Inspect card');
  inspectCardButton().click();
  await until(() => card()?.dataset.semanticId === 'gateway', 'Inspect card button did not open gateway Inspector after return');

  // Pop out embedded canvas AGAIN, make a real UI edit, then trigger same-route node navigation via ProjectRail!
  await until(() => card()?.querySelector('.lm-canvas-open-full'), 'Gateway pop-out button missing on second open');
  card().querySelector('.lm-canvas-open-full').click();
  await until(() => active()?.querySelector('article')?.dataset.openCanvas === 'sub-flow', 'Second pop-out of sub-flow did not open');
  await until(() => !active()?.querySelector('.lm-mode button')?.disabled, 'Second pop-out did not finish loading');

  const projectModeButton = label => [...active().querySelectorAll('.lm-mode button')].find(btn => btn.textContent === label);
  projectModeButton('Edit').click();
  await until(() => projectModeButton('Edit').getAttribute('aria-pressed') === 'true', 'Child locus-map Edit mode failed in Project mode');
  const childSettings = active().querySelector('.lm-settings');
  childSettings.open = true;
  const sketchToggle = [...childSettings.querySelectorAll('button')].find(btn => btn.textContent.startsWith('Sketch:'));
  assert(sketchToggle, 'Sketch toggle missing in Project mode child canvas');
  sketchToggle.click();
  childSettings.open = false;
  await until(() => active().querySelector('.lm-save-status')?.textContent.includes('Unsaved changes'),
    'Child canvas edit did not mark project document dirty');

  // Trigger same-route page navigation to `main/overview` via ProjectRail while openCanvas is open.
  const openRail = async () => {
    if (!active().querySelector('aside')) {
      active().querySelector('.lm-rail-toggle').click();
      await until(() => active().querySelector('aside'), 'ProjectRail did not open');
    }
  };
  await openRail();
  const mainPageRow = active().querySelector('[data-target-map-id="main"][data-target-view-id="overview"]');
  assert(mainPageRow, 'Main overview page row not found in ProjectRail');
  mainPageRow.click();
  await until(() => !active()?.querySelector('article')?.dataset.openCanvas
    && !active()?.querySelector('.lm-located-node')
    && !host.querySelector('.lm-project-pending'),
    'Same-route navigation did not close embedded canvas and clear locatedNode');
  assert(!active().querySelector('.lm-chain-file-message'), `Unexpected error after same-route navigation: ${active().querySelector('.lm-chain-file-message')?.textContent}`);
  assert(active().querySelector('.lm-save-status')?.textContent.includes('Unsaved changes'),
    'Dirty status was lost after same-route navigation');

  // Pop out embedded canvas a third time, then trigger same-route refresh (re-navigating to current page)!
  await selectInspectorItem(active(), 'node:gateway');
  await until(() => card()?.querySelector('.lm-canvas-open-full'), 'Gateway pop-out button missing on third open');
  card().querySelector('.lm-canvas-open-full').click();
  await until(() => active()?.querySelector('article')?.dataset.openCanvas === 'sub-flow', 'Third pop-out did not open');
  await until(() => !active()?.querySelector('.lm-mode button')?.disabled, 'Third pop-out did not finish loading');

  await openRail();
  const mainPageRowAgain = active().querySelector('[data-target-map-id="main"][data-target-view-id="overview"]');
  assert(mainPageRowAgain, 'Main overview page row missing for refresh test');
  const readsBeforeRefresh = documentReadCalls.get('main') ?? 0;
  mainPageRowAgain.click();
  await until(() => !active()?.querySelector('article')?.dataset.openCanvas
    && (documentReadCalls.get('main') ?? 0) > readsBeforeRefresh
    && !host.querySelector('.lm-project-pending'),
    'Same-route refresh while openCanvas was active did not close embedded canvas cleanly');
  assert(!active().querySelector('.lm-chain-file-message'), `Unexpected error after refresh: ${active().querySelector('.lm-chain-file-message')?.textContent}`);
  assert(active().querySelector('.lm-save-status')?.textContent.includes('Unsaved changes'),
    'Dirty status was lost after same-route refresh');

  // Also test Refresh library button.
  const catalogBefore = catalogReads;
  const refreshLibraryBtn = active().querySelector('button[aria-label="Refresh library"]');
  assert(refreshLibraryBtn, 'Refresh library button missing');
  refreshLibraryBtn.click();
  await until(() => catalogReads > catalogBefore && !refreshLibraryBtn.disabled, 'Refresh library did not complete');

  // Click Save chain file via UI -> writes edited bundle and clears dirty!
  const saveBtn = active().querySelector('button[aria-label="Save chain file"]');
  assert(saveBtn && !saveBtn.disabled, 'Save button missing in Project mode');
  saveBtn.click();
  await until(() => saveCalls.length === 1 && active().querySelector('.lm-save-status')?.textContent.includes('Saved to file'),
    'UI Save in Project mode did not write edited bundle and clear dirty');
  assert(saveCalls[0].bundle?.canvases?.['sub-flow']?.scenes?.['sub-root']?.elements?.length > 0,
    'Saved project bundle missing edited sub-flow canvas');

  return {
    ok: true,
    mode: 'project',
    viewport: { width: window.innerWidth, height: window.innerHeight },
    pillHeight: pillRect.height,
    scrollWidth: document.documentElement.scrollWidth,
    previewDocumentUsedWithoutFullRead: true,
    returnRestoredLocatedNodeAndInspectCard: true,
    sameRouteNavigationClosedCanvasAndSwitchedNode: true,
    sameRouteRefreshClosedCanvasCleanly: true,
    uiSaveWroteEditedBundleAndClearedDirty: true,
  };
}

try {
  const params = new URLSearchParams(window.location.search);
  const mode = params.get('mode') || 'standalone';
  const result = mode === 'project' ? await runProject() : await runStandalone();
  output.textContent = JSON.stringify(result);
} catch (error) {
  output.textContent = JSON.stringify({ ok: false, message: error.message, stack: error.stack });
}
