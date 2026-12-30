import React from 'react';
import { createRoot } from 'react-dom/client';
import { inspectSavedSemanticScene, isGuideElement, projectView, semanticElementId } from '../../src/adapter/index.js';
import { readableCamera, REFERENCE_CANVAS, sceneBounds } from '../../src/viewer/camera.js';
import { drilldownSizing } from '../../src/viewer/geometry.js';
import { ViewChainViewer } from '../../src/viewer/ViewChainViewer.jsx';
import { exportImageBlob } from '../../src/bundle/browser.js';
import { currentScene } from '../../src/viewer/sceneState.js';

const root = createRoot(document.querySelector('#root'));
const output = document.querySelector('#result');
const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
const assert = (condition, message) => { if (!condition) throw new Error(message); };
let viewerApi = null;
async function until(predicate, message, timeout = 12_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) { if (predicate()) return; await sleep(40); }
  throw new Error(message);
}

const camera = () => {
  const state = viewerApi.getAppState();
  return { scrollX: state.scrollX, scrollY: state.scrollY, zoom: { value: state.zoom.value } };
};
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const buttonNamed = name => [...document.querySelectorAll('button')].find(button => button.textContent.trim() === name);

function assertKeyboardButton(button, name) {
  assert(button?.tagName === 'BUTTON' && !button.disabled, `${name} is not an enabled button`);
  assert(button.tabIndex === 0, `${name} is not reachable in the keyboard tab order`);
}

function assertOneRow(elements, name) {
  const rects = elements.map(element => element.getBoundingClientRect());
  const centers = rects.map(rect => rect.top + rect.height / 2);
  assert(Math.max(...centers) - Math.min(...centers) <= 2, `${name} is not vertically aligned in one row`);
  for (let index = 1; index < rects.length; index++) {
    assert(rects[index - 1].right <= rects[index].left + 1, `${name} overlaps or wraps at item ${index + 1}`);
  }
}

function assertRemovedControlsAbsent() {
  const controlNames = [...document.querySelectorAll('button,select,input')]
    .map(control => (control.getAttribute('aria-label') || control.textContent || '').trim());
  for (const name of ['Scenario', 'Open model', 'Open model folder', 'Rebuild scene', 'Open bundle', 'Save bundle']) {
    assert(!controlNames.includes(name), `removed control is present: ${name}`);
  }
  // The retired scenario menu was a select labelled "View"; the viewer's Edit/View mode buttons stay.
  assert(![...document.querySelectorAll('select')].some(select => /\b(View|Scenario)\b/.test(select.getAttribute('aria-label') || '')),
    'retired scenario menu is present');
  const pageText = [...document.querySelectorAll('.lm-chain-actions button:not(.lm-chain-back),.lm-mode,.lm-camera,.lm-appearance')].map(element => element.textContent).join(' ');
  assert(!/\p{Script=Cyrillic}/u.test(pageText), 'visible app text is not English');
  for (const title of [
    'Inside the editor',
    'From model to bundle',
    'Authorship and independent review',
    'Test: semantic',
    'Test: component',
    'Test: sequence',
    'Test: decision',
    'History: repository overview',
  ]) assert(!pageText.includes(title), `retired scenario title is visible: ${title}`);
}

async function waitForView(viewId) {
  await until(() => viewerApi && viewerApi.getSceneElements().some(element => element.customData?.locusMap?.modelId === viewId)
    && document.querySelector('.lm-camera button:not(:disabled)'), `${viewId} did not finish installing`);
  // onInstalled publishes the active editor on the frame after it enables the camera.
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
}

function assertFirstFrame(model, chain, viewId) {
  const projected = projectView(model, chain, viewId);
  const graph = viewerApi.getSceneElements().filter(element => !isGuideElement(projected, element));
  const state = viewerApi.getAppState(), zoom = state.zoom.value, bounds = sceneBounds(graph);
  const visible = box => {
    const left = (box.x + state.scrollX) * zoom, top = (box.y + state.scrollY) * zoom;
    return left >= -1 && top >= -1 && left + box.width * zoom <= state.width + 1 && top + box.height * zoom <= state.height + 1;
  };
  const wholeVisible = (bounds.minX + state.scrollX) * zoom >= -1 && (bounds.minY + state.scrollY) * zoom >= -1
    && (bounds.maxX + state.scrollX) * zoom <= state.width + 1 && (bounds.maxY + state.scrollY) * zoom <= state.height + 1;
  const nodeShapes = graph.filter(element => element.customData?.locusMap?.kind === 'node' && element.customData.locusMap.role === 'shape');
  for (const node of projected.nodes) {
    const shape = nodeShapes.find(element => element.customData.locusMap.semanticId === node.id);
    if (node.kind === 'actor') assert(shape?.type === 'rectangle', `${viewId}: actor ${node.id} is not a rectangular Person card`);
    const icons = graph.filter(element => element.customData?.locusMap?.kind === 'node'
      && element.customData.locusMap.semanticId === node.id && element.customData.locusMap.role.startsWith('icon-'));
    assert(icons.length > 0, `${viewId}: ${node.id} has no role glyph`);
    if (node.kind === 'decision') assert(graph.some(e => e.id === `lm:node:${node.id}:card-outline`), `${viewId}: missing decision hexagon`);
  }
  const readingZoom = readableCamera(graph, state).zoom.value;
  assert(wholeVisible, `${viewId}: default framing does not fit the whole graph`);
  assert(nodeShapes.some(visible), `${viewId}: first frame contains no complete node box`);
  return { viewId, zoom, readingZoom, wholeVisible };
}

async function assertCanvasPointerAlignment(viewId) {
  const stage = document.querySelector('.lm-viewer-stage');
  const nativeCanvas = stage.querySelector('.lm-editor canvas');
  await until(() => {
    const bounds = nativeCanvas.getBoundingClientRect(), state = viewerApi.getAppState();
    return Math.abs(bounds.left - state.offsetLeft) < 1 && Math.abs(bounds.top - state.offsetTop) < 1;
  }, `${viewId}: native canvas offsets do not follow its visible position`);
  const state = viewerApi.getAppState(), bounds = nativeCanvas.getBoundingClientRect(), zoom = state.zoom.value;
  const shape = viewerApi.getSceneElements().find(element => element.customData?.locusMap?.role === 'shape'
    && (element.x + state.scrollX) * zoom >= 0 && (element.y + state.scrollY) * zoom >= 0
    && (element.x + element.width + state.scrollX) * zoom < bounds.width
    && (element.y + element.height + state.scrollY) * zoom < bounds.height);
  assert(shape, `${viewId}: no visible card to test`);
  const before = JSON.stringify(viewerApi.getSceneElements()), savedCamera = camera();
  // Derive the click from the actual painted canvas, never its cached offset.
  const x = bounds.left + (shape.x + shape.width / 2 + state.scrollX) * zoom;
  const y = bounds.top + (shape.y + shape.height / 2 + state.scrollY) * zoom;
  for (const type of ['pointerdown', 'pointerup']) nativeCanvas.dispatchEvent(new PointerEvent(type, {
    bubbles: true, cancelable: true, pointerId: 777, pointerType: 'mouse', isPrimary: true, button: 0, clientX: x, clientY: y,
  }));
  await until(() => document.querySelector('.lm-inspector')?.dataset.semanticId === shape.customData.locusMap.semanticId,
    `${viewId}: clicking a visible card did not inspect that card`);
  const id = shape.customData.locusMap.semanticId;
  const contour = shape.strokeColor === 'transparent'
    ? ['card-cap', 'card-outline'].map(role => viewerApi.getSceneElements().find(element => element.id === semanticElementId('node', id, role))).find(Boolean)
    : shape;
  assert(contour, `${viewId}: no visible contour to test`);
  const color = contour.strokeColor.match(/[a-f\d]{2}/gi).map(value => parseInt(value, 16));
  await until(() => {
    const overlay = stage.querySelector('.lm-highlights'), ratio = overlay.width / bounds.width;
    const px = Math.round((contour.x + contour.width / 2 + state.scrollX) * zoom * ratio);
    const py = Math.round((contour.y + state.scrollY) * zoom * ratio);
    // Span a full proposed-card dash cycle, while keeping the vertical
    // tolerance at three device pixels around the real painted top edge.
    const pixels = overlay.getContext('2d').getImageData(px - 20, py - 3, 41, 7).data;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] > 100 && color.every((value, offset) => Math.abs(pixels[i + offset] - value) <= 2)) return true;
    }
    return false;
  }, `${viewId}: selected outline misses the painted card edge`);
  assert(before === JSON.stringify(viewerApi.getSceneElements()) && same(savedCamera, camera()), `${viewId}: inspection changed scene or camera`);
  const picker = document.querySelector('[aria-label="Inspect a diagram item"]');
  picker.value = ''; picker.dispatchEvent(new Event('change', { bubbles: true }));
}

const pickerChoose = async value => {
  const picker = document.querySelector('[aria-label="Inspect a diagram item"]');
  picker.value = value; picker.dispatchEvent(new Event('change', { bubbles: true }));
  await until(() => value ? document.querySelector('.lm-inspector')?.dataset.semanticId === value.split(':')[1] : !document.querySelector('.lm-inspector'), `picker ${value} failed`);
};

async function assertDrilldownAttachment(chain) {
  const viewId = document.querySelector('.lm-view-chain').dataset.viewId;
  const links = chain.links.filter(link => link.fromViewId === viewId);
  await until(() => {
    const state = viewerApi.getAppState(), zoom = state.zoom.value;
    const canvas = document.querySelector('.lm-editor canvas').getBoundingClientRect();
    let checked = 0;
    for (const link of links) {
      const shape = viewerApi.getSceneElements().find(element => element.customData?.locusMap?.role === 'shape'
        && element.customData.locusMap.semanticId === link.trigger);
      if (!shape) continue;
      const cx = canvas.left + (shape.x + shape.width / 2 + state.scrollX) * zoom;
      const cy = canvas.top + (shape.y + shape.height / 2 + state.scrollY) * zoom;
      const angle = shape.angle || 0;
      const corners = [-1, 1].map(side => {
        const dx = side * shape.width * zoom / 2, dy = -shape.height * zoom / 2;
        return {x:cx + dx * Math.cos(angle) - dy * Math.sin(angle),y:cy + dx * Math.sin(angle) + dy * Math.cos(angle)};
      });
      const { hit: size } = drilldownSizing(shape, zoom);
      if (!corners.some(p => p.x-size/2>=canvas.left && p.x+size/2<=canvas.right
        && p.y-size/2>=canvas.top && p.y+size/2<=canvas.bottom)) continue;
      const title = chain.views.find(view => view.id === link.toViewId).title;
      const button = [...document.querySelectorAll('.lm-drilldown button')].find(b => b.getAttribute('aria-label') === `Open diagram: ${title}`);
      if (!button) return false;
      if (getComputedStyle(button).borderTopWidth !== '0px') return false;
      const box = button.getBoundingClientRect();
      if (box.width < 22 || box.height < 22) return false;
      const fold = button.querySelector('svg.lm-page-corner');
      if (fold) {
        const left = button.dataset.corner === 'left';
        const edge = corners[left ? 0 : 1];
        const art = fold.getBoundingClientRect();
        // The SVG's border intersection is (28, 4) in its 32-unit viewBox, mirrored at the left edge.
        const anchorX = left ? art.left + art.width / 8 : art.right - art.width / 8;
        if (Math.hypot(edge.x - anchorX, edge.y - art.top - art.height / 8) >= 1) return false;
      } else if (!button.querySelector('svg.lm-drilldown-icon')
        || !corners.some(p => Math.hypot(p.x - box.left - box.width / 2, p.y - box.top - box.height / 2) < 1)) return false;
      checked++;
    }
    return checked > 0;
  }, 'drilldown action detached from its painted card corner');
}
try {
  if (document.hidden) await new Promise(resolve => { const visible = () => { if (!document.hidden) { document.removeEventListener('visibilitychange', visible); resolve(); } }; document.addEventListener('visibilitychange', visible); });
  await document.fonts.ready;
  const [model, chain] = await Promise.all([
    fetch('/tests/fixtures/chain/model.json').then(response => response.json()),
    fetch('/tests/fixtures/chain/chain.json').then(response => response.json()),
  ]);
  chain.links[0].trigger='api';
  chain.links[1] = {fromViewId:'support-components',trigger:'api',toViewId:'request-sequence'};
  model.edges.find(edge=>edge.id==='contains-api').condition='Declared relationship';
  const host = document.querySelector('#root');
  const narrow=new URLSearchParams(location.search).has('narrow');
  const reference=narrow?{width:1024,height:768}:{width:1440,height:1000};
  host.style.width=reference.width+'px'; host.style.maxWidth='none'; host.style.height=reference.height+'px';
  root.render(<ViewChainViewer model={model} chain={chain} onReady={value => { viewerApi = value; }} />);
  await waitForView(chain.rootViewId);
  await until(() => viewerApi.getAppState().width > (narrow?600:1100), 'reference canvas did not resize');
  // Opening Contents on a narrow screen clips the left side without reframing the graph.
  const openingFrame = assertFirstFrame(model, chain, chain.rootViewId);
  const railToggle = document.querySelector('[aria-label="Toggle diagram navigation"]');
  if (railToggle.getAttribute('aria-expanded') !== 'true') { railToggle.click(); await sleep(50); }
  const nav = document.querySelector('[aria-label="All diagrams"]');
  assert(nav?.querySelectorAll('button').length === chain.views.length, 'tree omits an admitted diagram');
  assert(!document.querySelector('[aria-label="Views in this chain"]'), 'retired tiles remain');
  // Compact headers hide the brand but keep the navigation toggle beside the controls.
  const leadingControl = narrow ? railToggle : document.querySelector('.lm-chain-brand');
  assertOneRow([leadingControl, document.querySelector('.lm-shell-controls'), document.querySelector('.lm-chain-actions')], 'viewer header');
  assertKeyboardButton(document.querySelector('[aria-label="Download a copy"]'), 'Save');
  assertKeyboardButton(document.querySelector('[aria-label="Open chain file"]'), 'Open');
  const hierarchyPath = id => [chain.rootViewId,
    ...(id === 'request-sequence' ? ['support-components'] : []),
    ...(id === chain.rootViewId ? [] : [id]),
  ];
  const assertHierarchy = id => {
    const path = hierarchyPath(id);
    const items = [...document.querySelectorAll('.lm-chain-breadcrumb button,.lm-chain-breadcrumb [aria-current="page"]')];
    assert(same(items.map(item => item.title), path.map(viewId => chain.views.find(view => view.id === viewId).title)), `${id}: breadcrumb shows visits instead of ancestors`);
    const row = nav.querySelector(`[data-target-view-id="${id}"]`);
    assert(Number(row.style.getPropertyValue('--view-depth')) === path.length - 1, `${id}: sidebar and breadcrumb hierarchy disagree`);
  };
  const checks = [];
  for (const view of chain.views) {
    if (document.querySelector('.lm-view-chain').dataset.viewId !== view.id) document.querySelector(`[data-target-view-id="${view.id}"]`).click();
    await waitForView(view.id);
    assertHierarchy(view.id);
    const projected = projectView(model, chain, view.id);
    assert(!viewerApi.getSceneElements().some(element => isGuideElement(projected, element)), `${view.id}: duplicate native reading guide`);
    assert(inspectSavedSemanticScene(projected, {elements: viewerApi.getSceneElements(), appState: viewerApi.getAppState()}).valid, `${view.id}: official conversion is not semantically admissible`);
    assert(viewerApi.getAppState().gridSize === null && !viewerApi.getAppState().gridModeEnabled, 'grid was enabled');
    checks.push(view.id === chain.rootViewId ? openingFrame : assertFirstFrame(model, chain, view.id));
    buttonNamed('Fit').click(); await sleep(50);
    await assertCanvasPointerAlignment(view.id);
    if (new URLSearchParams(location.search).has('images')) {
      const image = await exportImageBlob({model:projected,scene:currentScene(viewerApi.getSceneElements(),viewerApi.getAppState(),viewerApi.getFiles())}, {format:'png'});
      const receipt = await fetch(`http://127.0.0.1:4190/image/${view.id}`, {method:'POST',headers:{'Content-Type':'image/png'},body:image});
      assert(receipt.ok, `${view.id}: image receipt failed`);
    }
  }
  // Repeat unrelated selections, then jump to a descendant whose parent was
  // not the last visit. The header must stay a location, not grow a click log.
  for (const id of ['request-sequence','support-map','request-sequence','support-map','request-sequence']) {
    nav.querySelector(`[data-target-view-id="${id}"]`).click();
    await waitForView(id);
    assertHierarchy(id);
  }
  const leafCamera = camera();
  const parentTitle = chain.views.find(view => view.id === 'support-components').title;
  const parent = [...document.querySelectorAll('.lm-chain-breadcrumb button')].find(button => button.title === parentTitle);
  assertKeyboardButton(parent, 'Breadcrumb parent');
  parent.click(); await waitForView('support-components'); assertHierarchy('support-components');
  document.querySelector('.lm-chain-back').click(); await waitForView('request-sequence');
  assert(same(camera(), leafCamera), 'Back after ancestor selection lost the departed camera');
  assertHierarchy('request-sequence');
  document.querySelector(`[data-target-view-id="${chain.rootViewId}"]`).click(); await waitForView(chain.rootViewId);
  assertHierarchy(chain.rootViewId);
  const zoom = viewerApi.getAppState().zoom.value;
  document.querySelector('[aria-label="Zoom in"]').click(); await sleep(50);
  assert(Math.abs(viewerApi.getAppState().zoom.value - zoom - .05) < 1e-6, 'zoom increment is not 5 percentage points');
  const target = chain.links.find(link => link.fromViewId === chain.rootViewId);
  await assertDrilldownAttachment(chain);
  buttonNamed('Readable').click();
  await until(() => Math.abs(viewerApi.getAppState().zoom.value - openingFrame.readingZoom) < 1e-6, 'Readable camera did not apply');
  await assertDrilldownAttachment(chain);
  const panned = {scrollX:viewerApi.getAppState().scrollX+30,scrollY:viewerApi.getAppState().scrollY+12};
  viewerApi.updateScene({appState:panned});
  await until(() => viewerApi.getAppState().scrollX === panned.scrollX && viewerApi.getAppState().scrollY === panned.scrollY, 'pan did not apply');
  await assertDrilldownAttachment(chain);
  const originalCamera = camera();
  const targetView = chain.views.find(view => view.id === target.toViewId);
  await pickerChoose(`node:${target.trigger}`);
  const card = document.querySelector('.lm-inspector');
  const inspectorX = () => document.querySelector('.lm-inspector').getBoundingClientRect().left
    - document.querySelector('.lm-viewer-stage').getBoundingClientRect().left;
  const positionBeforeDrag = inspectorX(), dx = positionBeforeDrag > 12 ? -8 : 8;
  const handle = card.querySelector('[aria-label="Move details"]');
  const grip = handle.getBoundingClientRect();
  for (const type of ['pointerdown', 'pointermove', 'pointerup']) {
    const recipient = type === 'pointerdown' ? handle : window;
    recipient.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerId: 78,
      pointerType: 'mouse', isPrimary: true, clientX: grip.left + grip.width / 2 + (type === 'pointerdown' ? 0 : dx), clientY: grip.top + grip.height / 2 }));
  }
  await until(() => Math.abs(inspectorX() - positionBeforeDrag - dx) < 1, 'Inspector drag did not settle');
  const rememberedX = inspectorX();
  assert(!card.querySelector('[data-card-section="description"]') && !card.querySelector('[data-card-section="connections"]'), 'Simplified Inspector must omit Diagram details and Connections');
  assert(!card.querySelector('.lm-details-section'), 'Inspector duplicated link navigation');
  const detail = document.querySelector(`.lm-drilldown button[aria-label="Open diagram: ${targetView.title}"]`);
  assert(detail, 'drilldown does not name its destination');
  detail.click(); await waitForView(targetView.id);
  const conditioned = projectView(model, chain, targetView.id).edges.find(edge => edge.condition);
  await pickerChoose(`edge:${conditioned.id}`);
  const edgeCard = document.querySelector('.lm-inspector');
  assert(edgeCard.querySelector('h2[data-card-section="header"]')?.textContent.includes(conditioned.label), 'Relation title missing');
  assert(!edgeCard.querySelector('.lm-condition') && !edgeCard.querySelector('.lm-endpoints'), 'Relation card must omit auto-generated endpoint and condition sections');
  document.querySelector('.lm-chain-back').click(); await waitForView(chain.rootViewId);
  await until(() => same(camera(), originalCamera), 'Back did not restore the camera');
  assert(!document.querySelector('.lm-inspector'), 'view change retained old popup');
  await pickerChoose(`node:${target.trigger}`);
  assert(Math.abs(inspectorX() - rememberedX) < 1, 'Same card lost its position after returning from another view');
  await pickerChoose('');
  // Test pointer alignment again after camera and view-mode transitions.
  buttonNamed('Edit').click(); await sleep(50); buttonNamed('View').click(); await sleep(50);
  buttonNamed('Fit').click(); await sleep(50); await assertCanvasPointerAlignment(chain.rootViewId);
  await assertDrilldownAttachment(chain);
  const options = document.querySelector('.lm-settings'); options.open = true;
  const sketch = [...document.querySelectorAll('.lm-appearance button')].find(button => button.textContent.startsWith('Sketch:'));
  assert(sketch, 'Sketch control missing'); sketch.click(); await sleep(50); sketch.click();
  const dark = document.querySelector('[aria-label="Dark theme"]'); dark.click(); await sleep(50); dark.click();
  options.open = false;
  // Actual viewport width controls the media query; host checks test stage resize.
  host.style.width = '800px';
  await until(() => {
    const width = document.querySelector('.lm-viewer-stage').getBoundingClientRect().width;
    return width <= 800 && Math.abs(viewerApi.getAppState().width - width) < 1;
  }, 'narrow stage did not resize');
  if (railToggle.getAttribute('aria-expanded') === 'true') railToggle.click();
  buttonNamed('Fit').click(); await sleep(50); await assertCanvasPointerAlignment(chain.rootViewId);
  await assertDrilldownAttachment(chain);
  const savedScene = JSON.stringify(viewerApi.getSceneElements()), savedCamera = camera();
  const scroller = document.createElement('div'); scroller.style.cssText = 'height:700px;overflow:auto'; host.before(scroller); scroller.append(host); scroller.scrollTop = 100;
  await until(() => { const b=document.querySelector('.lm-editor canvas').getBoundingClientRect(), a=viewerApi.getAppState(); return scroller.scrollTop>0 && Math.abs(b.top-a.offsetTop)<1; }, 'ancestor scroll left stale offsets');
  assert(same(camera(), savedCamera) && JSON.stringify(viewerApi.getSceneElements()) === savedScene, 'ancestor scroll changed document/camera');
  scroller.before(host); scroller.remove(); host.style.width=reference.width+'px';
  output.textContent = JSON.stringify({ok:true, reference, treeViews:checks.length, hierarchicalBreadcrumbs:true, breadcrumbBackCamera:true, officialAdmission:true, noDuplicateCanvasGuide:true, allViewsPointerAndOutline:true, drilldownCornerAttachment:true, zoomStep:.05, node3b:true, edge4a:true, backCamera:true, viewEdit:true, themeSketch:true, narrowStage:true, ancestorScroll:true, checks}, null, 2);
} catch (error) { output.textContent = JSON.stringify({ok:false,error:error.stack}, null, 2); }

// Opt-in loopback receipt for native-browser verification; never product data.
if (new URLSearchParams(location.search).has('receipt')) fetch('http://127.0.0.1:4190/chain', { method:'POST', headers:{'Content-Type':'application/json'}, body:output.textContent }).catch(() => {});
