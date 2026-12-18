import React from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { CaptureUpdateAction, sceneCoordsToViewportCoords } from '@excalidraw/excalidraw';
import { createScene, projectView, semanticElementId } from '../../src/adapter/index.js';
import { parseAndValidateChain } from '../../src/chain/index.js';
import { parseAndValidate } from '../../src/contract/index.js';
import { originalMaterialOpener } from '../../src/bundle/localDocumentClient.js';
import { MaterialActions, MaterialProvenance } from '../../src/viewer/details/ReadingFiles.jsx';
import { DiagramViewer } from '../../src/viewer/DiagramViewer.jsx';
import { createInspectorNavigationInput, prepareInspectorHarnessInput } from './inspectorFixture.js';
import { relationshipBody } from '../fixtures/relationship-body.mjs';

// Focused DOM integration checks, run in a supported browser. Trusted dragging
// and source-link activation remain manual or orchestrated browser QA.
const rootElement = document.querySelector('#root'), root = createRoot(rootElement);
const output = document.querySelector('#result'), results = [], callbacks = [];
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const assert = (value, message) => { if (!value) throw new Error(message); };
const card = () => document.querySelector('.lm-inspector');
const handle = () => document.querySelector('[aria-label="Move details"]');
const point = () => { const rect = card().getBoundingClientRect(); return { x: rect.x, y: rect.y }; };
const samePoint = (first, second) => Math.abs(first.x - second.x) < 1 && Math.abs(first.y - second.y) < 1;
function overlayPixels(api, x, y, radius = 0) {
  const canvas = document.querySelector('.lm-highlights');
  if (!canvas?.width) return [];
  const bounds = canvas.getBoundingClientRect();
  const viewport = sceneCoordsToViewportCoords({ sceneX: x, sceneY: y }, api.getAppState());
  const scale = canvas.width / bounds.width;
  const px = Math.round((viewport.x - bounds.left) * scale), py = Math.round((viewport.y - bounds.top) * scale);
  return canvas.getContext('2d').getImageData(px - radius, py - radius, radius * 2 + 1, radius * 2 + 1).data;
}
function hasStroke(pixels, color) {
  const rgb = color.match(/[a-f\d]{2}/gi).map(channel => parseInt(channel, 16));
  for (let index = 0; index < pixels.length; index += 4) {
    if (pixels[index + 3] > 100 && rgb.every((channel, offset) => Math.abs(pixels[index + offset] - channel) <= 2)) return true;
  }
  return false;
}
function accessibleText(control) {
  const name = control.getAttribute('aria-label') || control.innerText;
  const description = (control.getAttribute('aria-describedby') || '').split(/\s+/u).filter(Boolean).map(id => document.getElementById(id)?.innerText || '').join(' ');
  return `${name} ${description}`.trim();
}
async function until(predicate, message, timeout = 8000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) { if (predicate()) return; await sleep(25); }
  throw new Error(message);
}
function pointer(target, type, x = 0, y = 0, pointerId = 31) {
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId, pointerType: 'mouse', isPrimary: true, button: 0, clientX: x, clientY: y }));
}
function gripAt(edge) {
  const rect = card().getBoundingClientRect();
  const x = edge.includes('w') ? rect.left + 2 : edge.includes('e') ? rect.right - 2 : rect.left + rect.width / 2;
  const y = edge.includes('n') ? rect.top + 2 : edge.includes('s') ? rect.bottom - 2 : rect.top + rect.height / 2;
  const grip = document.elementFromPoint(x, y);
  assert(grip?.dataset.resizeEdge === edge, `Cannot reach ${edge} grip at ${x},${y}: ${grip?.outerHTML.slice(0, 130)}`);
  assert(getComputedStyle(grip).cursor === edge + '-resize', `Wrong cursor for ${edge}`);
  return { grip, x, y };
}
async function resizeFrom(edge, dx, dy) {
  const before = card().getBoundingClientRect();
  const { grip, x, y } = gripAt(edge);
  pointer(grip, 'pointerdown', x, y);
  pointer(window, 'pointermove', x + dx / 2, y + dy / 2);
  pointer(window, 'pointerup', x + dx, y + dy);
  const expected = {
    left: before.left + (edge.includes('w') ? dx : 0), right: before.right + (edge.includes('e') ? dx : 0),
    top: before.top + (edge.includes('n') ? dy : 0), bottom: before.bottom + (edge.includes('s') ? dy : 0),
  };
  await until(() => {
    const after = card().getBoundingClientRect();
    return Object.entries(expected).every(([side, value]) => Math.abs(after[side] - value) <= 1);
  }, `Incorrect resize from ${edge}, expected ${JSON.stringify(expected)}`, 1500);
}
const key = (value, shiftKey = false) => handle().dispatchEvent(new KeyboardEvent('keydown', { key: value, shiftKey, bubbles: true, cancelable: true }));
async function choose(value = 'node:api') {
  const select = document.querySelector('[aria-label="Inspect a diagram item"]');
  document.querySelector('.lm-settings').open = true;
  select.focus(); select.value = value; select.dispatchEvent(new Event('change', { bubbles: true }));
  await until(() => card()?.dataset.semanticId === value.split(':')[1], 'Inspector did not open');
}
function assertInsideStage(label) {
  const rect = card().getBoundingClientRect(), stage = document.querySelector('.lm-viewer-stage').getBoundingClientRect();
  assert(rect.left >= stage.left && rect.right <= stage.right + 1 && rect.top >= stage.top && rect.bottom <= stage.bottom + 1, `${label}: card escaped canvas`);
  assert(card().scrollWidth <= card().clientWidth + 1, `${label}: card has horizontal page overflow`);
}
function assertSectionOrder(expected, label) {
  const sections = [...card().querySelectorAll('[data-card-section]')].map(section => section.dataset.cardSection);
  const positions = expected.map(name => sections.indexOf(name));
  assert(positions.every(position => position >= 0), `${label}: missing section in ${sections.join(', ')}`);
  assert(positions.every((position, index) => index === 0 || positions[index - 1] < position), `${label}: wrong section order ${sections.join(', ')}`);
}
async function checkMaterialActions(input, scene) {
  const calls = [];
  const files = {
    guide: { kind: 'original', sourcePath: 'docs/guide.md' },
    notes: { kind: 'original', sourcePath: 'docs/field notes.md' },
  };
  const notes = '---\ntitle: Draft\n---\n# Guide\n## Notes\nFirst\n\n## Notes\nLast';
  const client = {
    readOriginalMarkdown: async id => id === 'notes' ? notes : '# Guide',
    openOriginal: originalMaterialOpener(location.origin + '/api/document?document=sample', async url => {
      const params = new URL(url).searchParams;
      calls.push(['file', 'source', 'line'].map(name => params.get(name)));
      return Response.json({ opened: true });
    }),
  };
  const binding = { client, originals: { guide: 'available', notes: 'available' } };
  const model = parseAndValidate({ ...input, reading: { files, items: { api: ['guide', 'notes'] } } });
  let ready = false;
  root.render(<DiagramViewer key="material-actions" model={model} scene={scene} originalBinding={binding}
    onReady={() => { ready = true; }} />);
  await until(() => ready && !document.querySelector('.lm-mode button').disabled, 'Material fixture did not install');
  await choose();
  const zed = () => card().querySelector(':is(.lm-inspector-material, .lm-material-source) [data-path-action="zed"]');
  const picker = () => card().querySelector('[data-material-picker]');
  const option = id => card().querySelector(`[data-material-option="${id}"]`);
  const selectMaterial = id => {
    picker().click();
    option(id).click();
  };
  selectMaterial('notes');
  await until(() => {
    const article = card().querySelector('[data-linked-markdown="notes"]');
    return article?.querySelector('h1')?.textContent === 'Guide'
      && article.textContent.includes('Last')
      && !article.querySelector('.lm-markdown-source');
  }, 'Wrong original');
  assert(!card().textContent.includes('View original Markdown') && !card().textContent.includes('title: Draft'),
    'Linked Markdown must omit raw disclosure and hidden frontmatter');
  const zedIcon = zed().querySelector('svg');
  const zedTip = zed().querySelector('.lm-file-action-tip');
  assert(zedIcon?.getBoundingClientRect().width > 0 && zed().innerText.trim() === ''
    && zed().previousElementSibling?.dataset.pathAction === 'copy', 'Expected a Zed icon beside Copy path');
  assert(zed().getAttribute('aria-label') === 'Open in Zed' && zedTip?.textContent === 'Open in Zed',
    'Zed icon lost its accessible name or tooltip');
  zed().focus();
  await until(() => zedTip.getBoundingClientRect().width > 0, 'Focus did not reveal the Zed tooltip');
  zed().blur();
  zed().click();
  await until(() => calls.length === 1, 'Active material did not open');
  selectMaterial('guide');
  await until(() => picker().dataset.materialActive === 'guide' && option('guide').ariaSelected === 'true', 'Guide option did not activate');
  zed().click();
  await until(() => calls.length === 2, 'Second material did not open');

  // Supply the outline owner's raw source lines directly at the receiving boundary.
  const renderBar = (id, selectedLine, access = binding) => flushSync(() => root.render(
    <div className="lm-inspector"><div className="lm-inspector-material">
      <MaterialActions key={id} file={files[id]} id={id} binding={access} selectedLine={selectedLine} />
      <MaterialProvenance file={files[id]} id={id} binding={access} />
    </div></div>));
  for (const line of [5, 8]) {
    assert(notes.split('\n')[line - 1] === '## Notes', 'Invalid repeated-heading fixture');
    renderBar('notes', line);
    flushSync(() => zed().click());
    assert(calls.at(-1)[2] === String(line), 'Wrong active heading: ' + JSON.stringify(calls));
    await until(() => !zed().hasAttribute('aria-disabled'), 'Editor action did not settle');
  }
  renderBar('guide');
  zed().click();
  await until(() => calls.length === 5, 'Unselected material did not open');
  const expected = [['notes', files.notes.sourcePath, null], ['guide', files.guide.sourcePath, null],
    ['notes', files.notes.sourcePath, '5'], ['notes', files.notes.sourcePath, '8'], ['guide', files.guide.sourcePath, null]];
  assert(JSON.stringify(calls) === JSON.stringify(expected), 'Incorrect editor requests: ' + JSON.stringify(calls));
  renderBar('notes', 8, { ...binding, shared: true });
  assert(!zed() && card().querySelector('[data-path-action="copy"]') && !card().innerText.includes('Shared link'),
    'A response without local controls must preserve Copy path without a link warning');
  renderBar('notes', 8, { ...binding, originals: { notes: 'Zed unavailable.' } });
  assert(zed().ariaDisabled === 'true' && card().innerText.includes('Zed unavailable.'), 'Missing reason for unavailable Zed');
  zed().click();
  assert(calls.length === 5, 'Unavailable Zed launched');
  results.push({ zedIconWithTooltip: true, activeMaterialRequests: calls, restrictedAndUnavailable: true });
}

let api;
try {
  // Isolate reading preferences so repeat runs in the same browser profile stay deterministic.
  for (const storageKey of ['locus-map.inspector.reading.v1', 'locus-map.inspector.reading.v2']) {
    try { window.localStorage.removeItem(storageKey); } catch { /* Storage is optional. */ }
    try { document.cookie = `${storageKey}=; Path=/; Max-Age=0; SameSite=Strict`; } catch { /* Cookies are optional. */ }
  }
  if (document.hidden) await new Promise(resolve => { const visible = () => { if (!document.hidden) { document.removeEventListener('visibilitychange', visible); resolve(); } }; document.addEventListener('visibilitychange', visible); });
  const input = prepareInspectorHarnessInput(await (await fetch('/tests/fixtures/contract/component.json')).json());
  const model = parseAndValidate(input), scene = await createScene(model), source = model.evidence['api-source'].source;
  const originalModel = JSON.stringify(model), originalScene = JSON.stringify(scene);
  root.render(<DiagramViewer model={model} scene={scene} onReady={value => { api = value; }} onSceneChange={value => callbacks.push(value)} />);
  await until(() => api && !document.querySelector('.lm-mode button').disabled, 'Viewer did not install');
  await choose();
  const editor = document.querySelector('.lm-editor canvas'), initialElements = JSON.stringify(api.getSceneElements());
  const initial = point(), callbackCount = callbacks.length;
  const initialCardBounds = card().getBoundingClientRect(), initialStageBounds = document.querySelector('.lm-viewer-stage').getBoundingClientRect();
  const shape = api.getSceneElements().find(element => element.id === semanticElementId('node', 'api'));
  const shapeStart = sceneCoordsToViewportCoords({ sceneX: shape.x, sceneY: shape.y }, api.getAppState());
  const shapeEnd = sceneCoordsToViewportCoords({ sceneX: shape.x + shape.width, sceneY: shape.y + shape.height }, api.getAppState());
  const shapeOverlap = Math.max(0, Math.min(initialCardBounds.right, shapeEnd.x) - Math.max(initialCardBounds.left, shapeStart.x))
    * Math.max(0, Math.min(initialCardBounds.bottom, shapeEnd.y) - Math.max(initialCardBounds.top, shapeStart.y));
  const shapeArea = Math.max(1, (shapeEnd.x - shapeStart.x) * (shapeEnd.y - shapeStart.y));
  assert(shapeOverlap / shapeArea <= 0.2, 'Inspector substantially covers the selected card');
  await until(() => hasStroke(overlayPixels(api, shape.x + shape.width / 2, shape.y, 5), shape.strokeColor), 'Selected card contour did not paint in its native color');
  assert(shape.roundness && !overlayPixels(api, shape.x, shape.y)[3], 'A rounded card acquired a square outline');
  assert(!overlayPixels(api, shape.x + shape.width / 2, shape.y + shape.height / 2)[3], 'Selection filled the card interior');
  const desktopWidth = rootElement.getBoundingClientRect().width;
  const width = initialCardBounds.width, stageWidth = initialStageBounds.width;
  assert(Math.abs(width - Math.min(760, stageWidth - 24)) <= 2, 'Card did not open at its standard desktop width');
  assert(initialCardBounds.height <= initialStageBounds.height - 24 + 1, 'Desktop card escaped its canvas height cap');
  assert(initialCardBounds.height < 360 && card().scrollHeight <= card().clientHeight + 1, 'Short note card left unnecessary empty space or scrolled');
  assert(window.localStorage.getItem('locus-map.inspector.reading.v2') === null, 'Opening inspector without customization persisted preferences eagerly');
  assert(card().scrollHeight >= card().clientHeight, 'Card reports an invalid scroll extent');
  assert(document.activeElement.getAttribute('aria-label') === 'Close details', 'Opening lost close-button focus');
  assert(!card().querySelector('.lm-source-details').open, 'Source metadata should be secondary and collapsed');
  assertSectionOrder(['header', 'note', 'sources'], 'Node card');
  assert(!card().querySelector('[data-card-section="description"]') && !card().querySelector('.lm-connections') && !card().querySelector('.lm-related-links') && !card().querySelector('.lm-card-library'), 'Removed sections leaked into simplified Inspector');
  assert(card().querySelector('h2.lm-inspector-title').getBoundingClientRect().width > 1, 'Element title is hidden');
  assert(getComputedStyle(card().querySelector('.lm-body')).fontSize === '14px', 'Node body is not 14px');
  assert(getComputedStyle(card()).scrollbarGutter.includes('stable'), 'Inspector must reserve stable scrollbar gutter');

  // Toggling Note and Sources keeps content width and Note toggle position stable (no text reflow or jump).
  const noteToggle = card().querySelector('.lm-author-note-toggle');
  const beforeNoteCollapse = {
    cardClientWidth: card().clientWidth,
    contentWidth: card().querySelector('.lm-inspector-content').offsetWidth,
    toggleRect: noteToggle.getBoundingClientRect(),
  };
  noteToggle.click();
  await until(() => noteToggle.getAttribute('aria-expanded') === 'false', 'Note toggle did not collapse');
  const collapsedNoteRect = noteToggle.getBoundingClientRect();
  assert(Math.abs(collapsedNoteRect.left - beforeNoteCollapse.toggleRect.left) < 0.5 && Math.abs(collapsedNoteRect.top - beforeNoteCollapse.toggleRect.top) < 0.5, 'Collapsing Note shifted the Note toggle');
  noteToggle.click();
  await until(() => noteToggle.getAttribute('aria-expanded') === 'true', 'Note toggle did not expand');
  const expandedNoteRect = noteToggle.getBoundingClientRect();
  assert(Math.abs(expandedNoteRect.left - beforeNoteCollapse.toggleRect.left) < 0.5 && Math.abs(expandedNoteRect.top - beforeNoteCollapse.toggleRect.top) < 0.5, 'Expanding Note shifted the Note toggle');
  assert(card().clientWidth === beforeNoteCollapse.cardClientWidth && card().querySelector('.lm-inspector-content').offsetWidth === beforeNoteCollapse.contentWidth, 'Toggling Note changed text width');

  assert(!card().querySelector('.lm-evidence-section').open, 'Sources should start closed');
  const beforeSourcesWidth = card().querySelector('.lm-inspector-content').offsetWidth;
  card().querySelector('.lm-evidence-section > summary').click();
  await until(() => card().querySelector('.lm-evidence-section').open, 'Sources did not open');
  assert(card().querySelector('.lm-inspector-content').offsetWidth === beforeSourcesWidth, 'Expanding Sources reflowed text width');
  const settingsButton = card().querySelector('.lm-inspector-controls button[aria-expanded]');
  settingsButton.click();
  await until(() => card().querySelector('[aria-label="Inspector text zoom"]'), 'Missing keyboard reading controls');
  const canvasZoom = api.getAppState().zoom.value;
  const setZoom = async value => {
    const slider = card().querySelector('[aria-label="Inspector text zoom"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(slider, String(value));
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    await until(() => Number(getComputedStyle(card().querySelector('.lm-inspector-content')).zoom) === value / 100, 'Inspector zoom did not change');
  };
  await setZoom(125);
  assert(api.getAppState().zoom.value === canvasZoom, 'Reading zoom changed the canvas camera');
  assert(JSON.parse(window.localStorage.getItem('locus-map.inspector.reading.v2') || '{}').zoom === 125, 'Customizing reading zoom did not persist preferences');
  await setZoom(100);
  settingsButton.click();
  await until(() => !card().querySelector('fieldset.lm-reading-settings'), 'Reading controls did not close');

  pointer(handle(), 'pointerdown', 100, 100); pointer(window, 'pointermove', 180, 160); await sleep(40);
  assert(!samePoint(point(), initial), 'Handle did not move card');
  pointer(window, 'pointercancel', 180, 160); await sleep(30);
  const cancelled = point(); pointer(window, 'pointermove', 250, 250); await sleep(30);
  assert(samePoint(point(), cancelled) && !card().dataset.dragging, 'Cancelled drag continued');
  key('Home'); await until(() => samePoint(point(), initial), 'Home did not reset position', 2000);
  key('ArrowLeft'); await sleep(30); assert(Math.abs(point().x - initial.x + 16) < 1, 'Arrow key did not nudge card');
  key('ArrowLeft', true); await sleep(30);
  assert(Math.abs(point().x - initial.x + 64) < 1, 'Shift nudge did not respect its step');
  key('Home'); await sleep(30);

  for (const target of [ card().querySelector('.lm-body'), card().querySelector('.lm-evidence-section > summary'), card().querySelector('.lm-close')]) {
    pointer(target, 'pointerdown', 100, 100); pointer(window, 'pointermove', 170, 170); pointer(window, 'pointerup', 170, 170); await sleep(20);
    assert(samePoint(point(), initial), 'Content or close button started a drag');
  }
  const stage = document.querySelector('.lm-viewer-stage'), canvas = stage.getBoundingClientRect();
  const openedCard = card(), address = location.href, beforeMove = api.getAppState();
  const originalCamera = { x: beforeMove.scrollX, y: beforeMove.scrollY, zoom: beforeMove.zoom.value };
  const getReturn = () => stage.querySelector('.lm-inspector-return[data-needed]');
  const center = () => {
    const rect = handle().getBoundingClientRect();
    return [rect.left + rect.width / 2, rect.top + rect.height / 2];
  };
  for (const side of ['right', 'left', 'bottom', 'top']) {
    const [cx, cy] = center();
    const x = side === 'right' ? canvas.right - 1 : side === 'left' ? canvas.left + 1 : cx;
    const y = side === 'bottom' ? canvas.bottom - 1 : side === 'top' ? canvas.top + 1 : cy;
    pointer(handle(), 'pointerdown', cx, cy); pointer(window, 'pointermove', x, y); pointer(window, 'pointerup', x, y);
    await until(() => card().inert && document.activeElement === getReturn(), side + ' did not park and focus the return action');
    const box = card().getBoundingClientRect();
    assert(box.left >= canvas.right || box.right <= canvas.left || box.top >= canvas.bottom || box.bottom <= canvas.top, side + ' left part of the card inside');
    getReturn().click();
    await until(() => !getReturn() && document.activeElement === handle(), side + ' did not return focus to the handle');
    assertInsideStage(side + ' recovery');
    assert(card() === openedCard && location.href === address && card().querySelector('.lm-evidence-section').open, side + ' reset the open card');
  }
  const [cx, cy] = center();
  pointer(handle(), 'pointerdown', cx, cy); pointer(window, 'pointermove', canvas.right - 20, canvas.bottom - 20);
  await until(() => getReturn() && !card().inert, 'Free movement did not show recovery for partial clipping');
  window.dispatchEvent(new Event('blur')); await sleep(20);
  const blurred = point(); pointer(window, 'pointermove', 150, 150); await sleep(20);
  assert(samePoint(point(), blurred) && !card().dataset.dragging, 'Blur did not finish drag');
  key('Home'); await until(() => !getReturn(), 'Home did not recover partial parking');
  pointer(handle(), 'pointerdown', cx, cy); pointer(window, 'pointermove', canvas.right - 20, cy);
  await until(() => getReturn() && card().dataset.dragging, 'Missing recovery during a drag');
  getReturn().click();
  await until(() => !getReturn() && !card().dataset.dragging, 'Recovery retained the old pointer gesture');
  pointer(window, 'pointerup', canvas.right - 1, cy); await sleep(25);
  assertInsideStage('Release after recovery');
  for (let steps = 0; steps < 40 && !handle().inert; steps++) {
    key('ArrowUp', true); await sleep(18);
  }
  assert(handle().inert && !card().inert && document.activeElement === getReturn(), 'An offscreen header kept keyboard focus while the body remained visible');
  for (let steps = 0; steps < 40 && getReturn(); steps++) {
    getReturn().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true, bubbles: true, cancelable: true }));
    await sleep(18);
  }
  assert(!getReturn() && document.activeElement === handle(), 'Returning the header with arrow keys lost focus');
  key('Home'); await sleep(30);
  assertInsideStage('Header recovery');
  const after = api.getAppState();
  assert(after.scrollX === originalCamera.x && after.scrollY === originalCamera.y && after.zoom.value === originalCamera.zoom, 'Parking changed the camera');
  results.push({ handleOnly: true, keyboardMovement: true, pointerCancellation: true, blurCleanup: true, fourEdgeRecovery: true });

  card().querySelector('.lm-source-details > summary').click(); await sleep(40);
  assertInsideStage('Expanded content');
  assert(card().querySelector('.lm-evidence a').href === input.evidence['api-source'].url, 'Evidence source link was lost');
  const revisionCode = [...card().querySelectorAll('.lm-source-provenance code')].find(code => code.textContent === source.revision);
  assert(revisionCode, 'Source provenance lost the exact pinned revision');
  assert(!card().textContent.includes(source.contentHash), 'File hashes must not be displayed');
  assert(card().querySelectorAll('.lm-source-details').length === 1, 'Source metadata was split across disclosures');
  assert(getComputedStyle(revisionCode).whiteSpace === 'nowrap', 'Full revision wraps');
  results.push({ compactSource: true, exactRevisionInOneDisclosure: true, sourceLink: true });

  rootElement.style.width = '360px';
  // ResizeObserver and the native editor settle asynchronously; bound the wait
  // on the actual invariant instead of assuming a 100ms rendering schedule.
  await until(() => {
    const rect = card().getBoundingClientRect(), stage = document.querySelector('.lm-viewer-stage').getBoundingClientRect();
    return rect.width <= 336 && rect.left >= stage.left && rect.right <= stage.right + 1
      && rect.top >= stage.top && rect.bottom <= stage.bottom + 1;
  }, 'Narrow resized container did not settle within canvas', 2000);
  assertInsideStage('Narrow resized container');
  assert(card().getBoundingClientRect().width <= 336, 'Narrow card is too wide');
  assert(getComputedStyle(revisionCode).overflowX === 'auto', 'Full revision must remain accessible in a narrow card');
  rootElement.style.width = `${desktopWidth}px`; await sleep(80);
  assert(JSON.stringify(model) === originalModel && JSON.stringify(scene) === originalScene, 'Popup changed semantic or scene inputs');
  assert(JSON.stringify(api.getSceneElements()) === initialElements && callbacks.length === callbackCount, 'Popup movement/evidence changed native scene or callback');

  const defaultPoint = point();
  const moveX = defaultPoint.x - stage.getBoundingClientRect().left > 50 ? -30 : 30;
  const [dragCx, dragCy] = center();
  pointer(handle(), 'pointerdown', dragCx, dragCy);
  pointer(window, 'pointermove', dragCx + moveX, dragCy);
  pointer(window, 'pointerup', dragCx + moveX, dragCy);
  await until(() => Math.abs(point().x - defaultPoint.x - moveX) < 1, 'Position did not settle after drag');
  const moved = point();
  pointer(handle(), 'pointerdown', dragCx + moveX, dragCy);
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  await until(() => !card(), 'Escape did not close during drag');
  assert(document.activeElement.getAttribute('aria-label') === 'Inspect a diagram item', 'Escape did not restore picker focus');
  pointer(window, 'pointermove', 400, 400); pointer(window, 'pointerup', 400, 400);
  await choose(); assert(samePoint(point(), moved), 'Reopen lost the diagram position');
  const closedPosition = point(); pointer(window, 'pointermove', 600, 600); await sleep(20);
  assert(samePoint(point(), closedPosition), 'Unmount left active drag listeners');
  // Switching items while the inspector is already open keeps the window stationary.
  await choose('node:worker');
  assert(samePoint(point(), moved), 'Switching items while open moved the inspector');
  assert(card().querySelectorAll('[data-source-type="missing"]').length === 1, 'Missing evidence needs one heading');
  assert(card().querySelector('.lm-proposal-note').textContent.startsWith('Proposed:'), 'Proposed node status is not visible');
  await choose();
  assert(samePoint(point(), moved), 'Switching back while open moved the inspector');
  // Closing and reopening a card that lies underneath the remembered window relocates it instead of covering the card.
  const workerShape = api.getSceneElements().find(element => element.id === semanticElementId('node', 'worker'));
  const workerStart = sceneCoordsToViewportCoords({ sceneX: workerShape.x, sceneY: workerShape.y }, api.getAppState());
  const stageBox = stage.getBoundingClientRect();
  const cardRect = card().getBoundingClientRect();
  const targetLeft = Math.min(Math.max(workerStart.x, stageBox.left + 12), stageBox.right - cardRect.width - 12);
  const targetTop = Math.min(Math.max(workerStart.y, stageBox.top + 12), stageBox.bottom - cardRect.height - 12);
  const dragOverX = targetLeft - point().x;
  const dragOverY = targetTop - point().y;
  const [overCx, overCy] = center();
  pointer(handle(), 'pointerdown', overCx, overCy);
  pointer(window, 'pointermove', overCx + dragOverX, overCy + dragOverY);
  pointer(window, 'pointerup', overCx + dragOverX, overCy + dragOverY);
  await until(() => Math.abs(point().x - targetLeft) < 2 && Math.abs(point().y - targetTop) < 2, 'Could not drag inspector over worker card');
  const coveringWorker = point(), coveringWidth = card().getBoundingClientRect().width;
  document.querySelector('.lm-close').click(); await until(() => !card(), 'Close button failed');
  await choose('node:worker');
  await sleep(60); // Allow ResizeObserver initial delivery to settle.
  const relocatedWorkerPoint = point();
  assert(!samePoint(relocatedWorkerPoint, coveringWorker), 'Reopening a covered card did not relocate the inspector');
  assert(Math.abs(card().getBoundingClientRect().width - coveringWidth) <= 2, 'Relocating changed the preferred inspector width');
  // Reopening an auto-relocated (non-manual) diagram position on an uncovered card keeps it even after ResizeObserver fires.
  document.querySelector('.lm-close').click(); await until(() => !card(), 'Close after relocation failed');
  await choose('node:worker');
  await sleep(60);
  assert(samePoint(point(), relocatedWorkerPoint), 'ResizeObserver clobbered the remembered non-manual diagram position on reopen');
  // Parking the inspector at an edge and then choosing another item unparks it cleanly and restores Close focus.
  const [parkCx, parkCy] = center();
  pointer(handle(), 'pointerdown', parkCx, parkCy);
  pointer(window, 'pointermove', stageBox.right - 1, parkCy);
  pointer(window, 'pointerup', stageBox.right - 1, parkCy);
  await until(() => card().inert, 'Parking before cross-item switch failed');
  await choose();
  await until(() => !card().inert, 'Selecting another item while parked did not unpark the inspector');
  assertInsideStage('Unpark on cross-item selection');
  assert(document.activeElement?.getAttribute('aria-label') === 'Close details', 'Unparking on cross-item selection lost Close focus');
  key('Home');
  await until(() => samePoint(point(), defaultPoint), 'Home did not reset the remembered position');
  const reset = point();
  card().querySelector('.lm-close').click();
  await choose();
  assert(samePoint(point(), reset), 'Reopen returned to the position cleared by Home');
  for (const label of ['Edit', 'View']) {
    [...document.querySelectorAll('.lm-mode button')].find(button => button.textContent === label).click(); await sleep(30);
    await choose();
    // Edit places its camera controls below the canvas, reducing the usable height.
    // Compare against Home's default for this mode and its actual stage bounds.
    const openedAt = point();
    key('Home'); await sleep(30);
    assert(samePoint(point(), openedAt), `${label} did not use default popup position`);
    assertInsideStage(label);
    assert(document.querySelector('.lm-editor canvas') === editor, `${label} remounted official renderer`);
  }
  assert(JSON.stringify(api.getSceneElements()) === initialElements && callbacks.length === callbackCount, 'Mode/close flow changed native scene');
  results.push({ narrowResize: true, unmountCleanup: true, closeEscapeFocus: true, missingStatus: true, modeContinuity: true, inputsAndCallbacksUnchanged: true });

  const relationId = model.edges[0].id;
  const relationArrow = api.getSceneElements().find(element => element.id === semanticElementId('edge', relationId));
  assert(relationArrow.type === 'arrow', 'Generated relation must be an Excalidraw arrow');
  const clickArrow = () => {
    const [start, next] = relationArrow.points;
    const hit = sceneCoordsToViewportCoords({
      sceneX: relationArrow.x + start[0] * 0.75 + next[0] * 0.25,
      sceneY: relationArrow.y + start[1] * 0.75 + next[1] * 0.25,
    }, api.getAppState());
    const canvas = document.querySelector('.lm-editor canvas.interactive');
    pointer(canvas, 'pointerdown', hit.x, hit.y);
    pointer(canvas, 'pointerup', hit.x, hit.y);
  };
  const mode = name => [...document.querySelectorAll('.lm-mode button')].find(button => button.textContent === name);
  mode('Edit').click();
  await until(() => !api.getAppState().viewModeEnabled && !card(), 'Edit did not clear the Inspector');
  const nodeShape = api.getSceneElements().find(element => element.id === semanticElementId('node', model.nodes[0].id));
  const nodeHit = sceneCoordsToViewportCoords({
    sceneX: nodeShape.x + nodeShape.width / 2,
    sceneY: nodeShape.y + nodeShape.height / 2,
  }, api.getAppState());
  const clickNode = () => {
    const canvas = document.querySelector('.lm-editor canvas.interactive');
    pointer(canvas, 'pointerdown', nodeHit.x, nodeHit.y);
    pointer(canvas, 'pointerup', nodeHit.x, nodeHit.y);
  };
  clickNode();
  await sleep(60);
  assert(!card(), 'Clicking a node in Edit opened an Inspector over the canvas');
  api.updateScene({ appState: { selectedElementIds: { [nodeShape.id]: true } }, captureUpdate: CaptureUpdateAction.NEVER });
  await until(() => api.getAppState().selectedElementIds[nodeShape.id], 'Node was not selected');
  await sleep(60);
  assert(!card(), 'Native node selection in Edit opened an Inspector over the canvas');
  await choose();
  clickNode();
  await until(() => !card(), 'Clicking the Edit canvas did not dismiss the explicitly opened Inspector');
  clickArrow();
  await sleep(60);
  assert(!card(), 'Clicking an arrow in Edit opened an Inspector over the canvas');
  api.updateScene({ appState: { selectedElementIds: {} }, captureUpdate: CaptureUpdateAction.NEVER });
  await until(() => !Object.keys(api.getAppState().selectedElementIds).length, 'Previous selection was not cleared');
  api.updateScene({ appState: { selectedElementIds: { [relationArrow.id]: true } }, captureUpdate: CaptureUpdateAction.NEVER });
  await until(() => api.getAppState().selectedElementIds[relationArrow.id], 'Arrow was not selected');
  await sleep(60);
  assert(!card(), 'Native arrow selection in Edit opened an Inspector over the canvas');
  await choose(`edge:${relationId}`);
  mode('View').click();
  await until(() => api.getAppState().viewModeEnabled && !card(), 'View did not clear the Inspector');
  clickArrow();
  await until(() => card()?.dataset.semanticId === relationId, 'Clicking an arrow in View did not open relation details');
  const [lineStart, lineNext] = relationArrow.points;
  await until(() => hasStroke(overlayPixels(api,
    relationArrow.x + lineStart[0] * .75 + lineNext[0] * .25,
    relationArrow.y + lineStart[1] * .75 + lineNext[1] * .25, 5), relationArrow.strokeColor), 'Selected arrow did not paint in its native color');
  card().querySelector('.lm-close').click();
  await choose();
  results.push({ nodeEditKeepsCanvasClear: true, arrowEditKeepsCanvasClear: true, explicitRelationDetailsInEdit: true, arrowInspectorInView: true });

  const navigationInput = createInspectorNavigationInput(input);
  const navigationNode = navigationInput.nodes.find(node => node.id === 'api');
  for (let index = 2; index <= 5; index += 1) {
    const id = `navigation-source-${index}`;
    navigationInput.evidence[id] = { ...navigationInput.evidence['api-source'], source: { ...navigationInput.evidence['api-source'].source, path: `src/navigation-${index}.js`, contentHash: `git-sha1:${String(index).repeat(40)}` }, url: `https://example.com/navigation/${index}` };
    navigationNode.evidence.push(id);
  }
  const navigationEdge = navigationInput.edges.find(edge => edge.id === 'queues-work');
  navigationEdge.body = relationshipBody;
  navigationEdge.evidence.push('api-source'); // Exercise edge disclosure restoration with available metadata.
  const navigationModel = parseAndValidate(navigationInput), navigationScene = await createScene(navigationModel);
  let installedNavigation;
  async function showNavigation(model = navigationModel, scene = navigationScene) {
    const replacingFocusedCard = card()?.contains(document.activeElement);
    installedNavigation = null;
    root.render(<DiagramViewer model={model} scene={scene} onSceneChange={value => { installedNavigation = scene; callbacks.push(value); }} />);
    await until(() => installedNavigation === scene && !document.querySelector('.lm-mode button').disabled, 'Navigation fixture did not install');
    if (replacingFocusedCard) await until(() => document.activeElement?.getAttribute('aria-label') === 'Inspect a diagram item', 'Replacement did not restore original opener');
    await choose();
  }
  const camera = () => { const state = api.getAppState(); return JSON.stringify([state.zoom.value, state.scrollX, state.scrollY]); };
  const backButton = () => card().querySelector('[aria-label="Back to previous details"]');
  const activate = button => { button.focus({ preventScroll: true }); button.click(); };
  const waitForItem = id => until(() => card()?.dataset.semanticId === id, `Missing navigation item ${id}`);
  await showNavigation();
  card().querySelector('.lm-evidence-section > summary').click();
  assert(card().querySelector('.lm-body').textContent === navigationInput.nodes.find(node => node.id === 'api').body.trim(), 'Full node body is not visible');
  assert(!card().querySelector('.lm-connections') && !card().querySelector('[data-card-section="description"]'), 'Removed sections appeared on navigation node');
  assert(card().querySelector('.lm-source-details > summary').getBoundingClientRect().height >= 34, 'Source details summary hit area is shorter than 34px');
  const beforeNavigationCamera = camera(), beforeNavigationCallbacks = callbacks.length;
  card().querySelector('.lm-source-details > summary').click();
  card().querySelector('.lm-source-toggle').click();
  await until(() => card().querySelectorAll('.lm-source-reference').length === 5, 'Navigation source expansion did not reveal all rows');
  const sourceDetailsSummary = () => card().querySelector('.lm-source-details > summary');
  sourceDetailsSummary().focus({ preventScroll: true });
  // Resize briefly to verify cancelled resize preserves scroll position and sticky header.
  const scrollTarget = card().scrollHeight > card().clientHeight ? 100 : 0;
  card().scrollTop = scrollTarget;
  const nodeScroll = card().scrollTop;
  const west = gripAt('w');
  const scrolledBounds = card().getBoundingClientRect();
  pointer(west.grip, 'pointerdown', west.x, west.y);
  pointer(window, 'pointermove', west.x + 45, west.y);
  await until(() => Math.abs(card().getBoundingClientRect().left - scrolledBounds.left - 45) < 1, 'West drag did not preview');
  pointer(window, 'pointercancel', west.x + 45, west.y);
  pointer(window, 'pointermove', west.x + 90, west.y);
  await until(() => samePoint(point(), scrolledBounds) && !card().dataset.dragging, 'Cancelled resize remained active');
  assert(card().scrollTop === nodeScroll, 'Cancelled resize lost the reader position');
  const top = card().querySelector('.lm-inspector-top').getBoundingClientRect(), cardBounds = card().getBoundingClientRect();
  assert(top.top >= cardBounds.top && top.bottom <= cardBounds.bottom, 'Back/Close header is not sticky while content scrolls');
  await choose('edge:queues-work'); await waitForItem('queues-work');
  assertSectionOrder(['header', 'note', 'sources'], 'Relation card');
  assert(card().querySelector('h2').textContent === navigationEdge.label, 'Relationship header must use its own title');
  assert(!card().querySelector('.lm-endpoints') && !card().querySelector('.lm-condition') && !card().querySelector('[data-card-section="notation"]'), 'Relation card must omit auto-generated endpoints, condition, and diagram details');
  card().querySelector('.lm-evidence-section > summary').click();
  assert(card().querySelector('.lm-relationship-body pre').textContent.includes('manifest.json'), 'Visible storage tree is missing');
  assert(card().querySelector('.lm-relationship-body ul').children.length === 2, 'Explanation points must be real list items');
  const commandButton = card().querySelector('.lm-command-toolbar button');
  const clipboardDescriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  try {
    for (const scenario of ['success', 'denied', 'absent']) {
      let copied;
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: scenario === 'absent' ? undefined : { writeText: async text => { if (scenario === 'denied') throw new Error('denied'); copied = text; } } });
      commandButton.click();
      await until(() => card().querySelector('.lm-copy-status')?.textContent === (scenario === 'success' ? 'Copied' : 'Could not copy. Select the command and copy it manually.'), 'Copy outcome is not truthful');
      if (scenario === 'success') assert(copied === 'python -m example --stage export', 'Copy changed the command');
    }
  } finally {
    if (clipboardDescriptor) Object.defineProperty(navigator, 'clipboard', clipboardDescriptor);
    else delete navigator.clipboard;
  }
  results.push({ relationshipBodyBlocks: true, clipboardControlledSuccessDenialAbsence: true });
  assert(!backButton().disabled, 'Direct item switch while Inspector is open must record Back history');
  card().querySelector('.lm-source-details > summary').click();
  card().scrollTop = 120;
  const edgeScroll = card().scrollTop;
  await choose('node:worker'); await waitForItem('worker');
  activate(backButton()); await waitForItem('queues-work');
  assert(card().querySelector('.lm-source-details').open && Math.abs(card().scrollTop - edgeScroll) < 1, 'Back lost edge source disclosure/scroll');
  activate(backButton()); await waitForItem('api');
  assert(backButton().disabled && Math.abs(card().scrollTop - nodeScroll) < 1, 'Back lost node history boundary/scroll');
  assert(card().querySelector('.lm-evidence-section').open && card().querySelector('.lm-source-details').open, 'Back lost node disclosures');
  assert(card().querySelector('.lm-source-toggle').getAttribute('aria-expanded') === 'true' && card().querySelectorAll('.lm-source-reference').length === 5, 'Back lost the expanded source list');
  assert([...card().querySelectorAll('.lm-source-provenance code')].some(code => code.textContent === source.revision), 'Back changed exact source revision');
  assert(camera() === beforeNavigationCamera && callbacks.length === beforeNavigationCallbacks, 'Relation traversal changed camera or persisted scene');
  await choose('edge:queues-work'); await waitForItem('queues-work');
  await choose('node:worker'); await waitForItem('worker');
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  await until(() => !card(), 'Escape did not clear navigation');
  assert(document.activeElement.getAttribute('aria-label') === 'Inspect a diagram item', 'Escape lost original external opener');
  await choose(); assert(backButton().disabled, 'Reopen retained closed history');
  await choose('edge:queues-work'); await waitForItem('queues-work');
  [...document.querySelectorAll('.lm-mode button')].find(button => button.textContent === 'Edit').click();
  await until(() => !card(), 'Mode replacement did not close history');
  await choose(); assert(backButton().disabled, 'Mode replacement retained history');
  await choose('edge:queues-work'); await waitForItem('queues-work');
  const replacedScene = structuredClone(navigationScene);
  await showNavigation(navigationModel, replacedScene);
  assert(backButton().disabled, 'Scene replacement retained history');
  await choose('edge:queues-work'); await waitForItem('queues-work');
  const replacedModel = parseAndValidate({ ...navigationInput, title: 'Replacement navigation fixture' });
  await showNavigation(replacedModel, await createScene(replacedModel));
  assert(backButton().disabled, 'Model replacement retained history');
  await choose('edge:queues-work'); await waitForItem('queues-work');
  activate(card().querySelector('.lm-close')); await until(() => !card(), 'Close did not close traversal');
  assert(document.activeElement.getAttribute('aria-label') === 'Inspect a diagram item', 'Close lost original external opener');
  await choose(); assert(backButton().disabled, 'Close retained history');
  results.push({ explainFirstBodyAndCondition: true, interfaceRetained: true, nodeEdgeNodeBackPath: true, scrollAndFocusRestored: true, sourceDisclosureExpansionAndIdentityRestored: true, stickyControls: true, cameraAndPersistenceUnchanged: true, closeEscapeHistoryCleared: true, modelSceneModeHistoryCleared: true });
  const invalidModel = { ...navigationModel, schemaVersion: 999 }, invalidScene = { ...navigationScene, version: 1 };
  const refusalResults = [];
  for (const [label, refusedModel, refusedScene, moveFocus] of [
    ['invalid model', invalidModel, navigationScene, false],
    ['invalid scene', navigationModel, invalidScene, false],
    ['reader moved focus', navigationModel, invalidScene, true],
  ]) {
    await choose('edge:queues-work'); await waitForItem('queues-work');
    await choose('node:worker'); await waitForItem('worker');
    assert(!backButton().disabled && card().contains(document.activeElement), `${label}: test did not start with focused history`);
    const cameraBeforeRefusal = camera(), elementsBeforeRefusal = JSON.stringify(api.getSceneElements()), callbacksBeforeRefusal = callbacks.length;
    const otherControl = document.createElement('button'); otherControl.textContent = 'Reader-selected external control'; rootElement.before(otherControl);
    root.render(<DiagramViewer model={refusedModel} scene={refusedScene} onSceneChange={value => callbacks.push(value)} />);
    if (moveFocus) requestAnimationFrame(() => otherControl.focus({ preventScroll: true }));
    await until(() => document.querySelector('.lm-drift') && !document.querySelector('.lm-mode button').disabled, `${label}: refusal UI did not settle`);
    const expectedFocus = moveFocus ? otherControl : document.querySelector('.lm-viewer-stage');
    await until(() => document.activeElement === expectedFocus, `${label}: refusal lost meaningful focus`);
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    assert(document.activeElement === expectedFocus, `${label}: deferred restoration stole reader focus`);
    assert(!card() && !document.querySelector('.lm-highlights') && document.querySelector('[aria-label="Inspect a diagram item"]').disabled, `${label}: refusal retained stale inspection`);
    assert(camera() === cameraBeforeRefusal && JSON.stringify(api.getSceneElements()) === elementsBeforeRefusal && callbacks.length === callbacksBeforeRefusal, `${label}: refusal changed native camera/elements or persistent callbacks`);
    otherControl.remove();
    await showNavigation();
    assert(backButton().disabled, `${label}: recovery retained refused history`);
    refusalResults.push({ input: label, meaningfulFocus: true, readerFocusPreserved: true, historyCleared: true, cameraElementsCallbacksUnchanged: true });
  }
  const opener = document.querySelector('[aria-label="Inspect a diagram item"]'), fallbackCamera = camera(), fallbackCallbacks = callbacks.length;
  for (const property of ['disabled', 'hidden']) {
    opener[property] = true;
    activate(card().querySelector('.lm-close')); await until(() => !card(), `${property}: Close did not clear details`);
    assert(document.activeElement === document.querySelector('.lm-viewer-stage'), `${property}: unusable opener did not fall back to stage`);
    opener[property] = false;
    await choose(); assert(backButton().disabled, `${property}: fallback retained history`);
  }
  assert(camera() === fallbackCamera && callbacks.length === fallbackCallbacks, 'Opener fallback changed camera or persistent callbacks');
  results.push({ invalidReplacementRefusal: refusalResults, disabledAndUnfocusableOpenerFallback: true });
  const refusalEvidence = document.createElement('output');
  refusalEvidence.setAttribute('aria-label', 'Invalid replacement focus evidence');
  refusalEvidence.style.cssText = 'display:block;overflow-wrap:anywhere';
  refusalEvidence.textContent = JSON.stringify({ refusalCasesPassed: refusalResults.length, modelAndScene: true, meaningfulFocus: true, readerFocusPreserved: true, historyCleared: true, cameraElementsCallbacksUnchanged: true, disabledAndHiddenOpenerFallback: true });
  output.after(refusalEvidence);
  // These fixtures exercise the real inspector rather than a parallel mock.
  // Buttons remain available for trusted keyboard, link and screenshot QA.
  const manyInput = JSON.parse(JSON.stringify(input)), manyNode = manyInput.nodes.find(node => node.id === 'api');
  manyNode.label = 'Repository evidence scan'; manyNode.body = 'Find the file and lines supporting each claim.'; manyInput.edges = [];
  // explained-v4 requires a responsibility; an identical one must be shown once (the no-responsibility case is a node test).
  manyNode.technical.responsibility = manyNode.body;
  manyNode.evidence = Array.from({ length: 29 }, (_, index) => {
    const id = `scan-${index + 1}`;
    manyInput.evidence[id] = { state: 'available', source: { ...source, path: `src/reference-${String(index + 1).padStart(2, '0')}.js`, lineRange: { start: 16 + index, end: 126 + index }, contentHash: `git-sha1:${String(index + 1).padStart(40, '0')}` }, freshness: { status: 'unknown' }, url: `https://example.com/source/${index + 1}`, note: `Supports request step ${index + 1}.` };
    return id;
  });
  manyInput.evidence['scan-1'].source.path = `src/${'deeply-nested-segment/'.repeat(5)}reference-01.js`;
  const documentInput = JSON.parse(JSON.stringify(manyInput)), documentNode = documentInput.nodes.find(node => node.id === 'api');
  documentNode.label = 'Document snapshot scan'; documentNode.evidence = ['snapshot', 'snapshot-range'];
  documentInput.evidence.snapshot = { state: 'available', source: { type: 'document', path: 'docs/architecture.md', contentHash: `sha256:${'a'.repeat(64)}` }, freshness: { status: 'unknown' }, note: 'Snapshot context without a repository revision.' };
  documentInput.evidence['snapshot-range'] = { state: 'available', source: { type: 'document', path: 'docs/review.md', lineRange: { start: 16, end: 126 }, contentHash: `sha256:${'b'.repeat(64)}` }, freshness: { status: 'unchanged', checkedContentHash: `sha256:${'b'.repeat(64)}`, reason: 'Recorded snapshot bytes match.' }, url: 'https://example.com/review' };
  const mixedInput = JSON.parse(JSON.stringify(documentInput)), mixedNode = mixedInput.nodes.find(node => node.id === 'api');
  mixedNode.label = 'Multiple source identities'; mixedNode.evidence = ['scan-1', 'other-repository', 'other-revision', 'scan-2', 'snapshot', 'design-intent'];
  mixedInput.evidence['other-repository'] = { ...manyInput.evidence['scan-1'], source: { ...source, repository: 'https://example.com/other/repository', path: 'src/other.js' }, freshness: { status: 'changed', checkedRevision: 'f'.repeat(40), checkedContentHash: `git-sha1:${'3'.repeat(40)}`, reason: 'The checked repository source changed.' } };
  mixedInput.evidence['other-revision'] = { ...manyInput.evidence['scan-1'], source: { ...source, revision: 'a'.repeat(40), path: 'src/revised.js' }, freshness: { status: 'unavailable', reason: 'The repository could not be checked.' } };
  const fixtures = await Promise.all([manyInput, documentInput, mixedInput].map(async value => {
    const model = parseAndValidate(value);
    return { model, scene: await createScene(model) };
  }));
  let installedEvidenceFixture;
  async function showSources(index) {
    const fixture = fixtures[index];
    root.render(<DiagramViewer model={fixture.model} scene={fixture.scene} onSceneChange={value => { installedEvidenceFixture = fixture; callbacks.push(value); }} />);
    await until(() => installedEvidenceFixture === fixture && !document.querySelector('.lm-mode button').disabled, 'Source fixture did not install');
    await choose();
    await sleep(40);
    card().scrollTop = 0;
    return card();
  }
  const controls = document.createElement('nav'); controls.setAttribute('aria-label', 'Source evidence fixtures'); controls.style.cssText = 'display:flex;gap:8px;padding:8px;flex-wrap:wrap';
  const activation = document.createElement('output'); activation.setAttribute('aria-label', 'Last source activation');
  activation.style.cssText = 'display:block;overflow-wrap:anywhere';
  output.after(activation);
  rootElement.addEventListener('click', event => {
    const link = event.target.closest('.lm-source-reference > a');
    if (link) activation.textContent = JSON.stringify({ href: link.href, target: link.target, trusted: event.isTrusted });
  });
  for (const [index, label] of ['29 repository references', 'Document snapshots', 'Multiple repositories and revisions'].entries()) {
    const button = document.createElement('button'); button.textContent = label; button.type = 'button';
    button.addEventListener('click', () => { showSources(index).catch(error => { output.textContent = JSON.stringify({ ok: false, error: error.stack, results }); }); });
    controls.append(button);
  }
  rootElement.before(controls);
  const navigationControl = document.createElement('button'); navigationControl.textContent = 'Long details and navigation'; navigationControl.type = 'button';
  navigationControl.addEventListener('click', () => { showNavigation().catch(error => { output.textContent = JSON.stringify({ ok: false, error: error.stack, results }); }); });
  controls.append(navigationControl);
  const viewportResult = document.createElement('output'), viewportControl = document.createElement('button');
  viewportResult.setAttribute('aria-label', 'Viewport overflow evidence');
  viewportResult.style.cssText = 'display:block;overflow-wrap:anywhere';
  viewportControl.textContent = 'Check viewport overflow'; viewportControl.type = 'button';
  viewportControl.addEventListener('click', () => {
    viewportResult.textContent = JSON.stringify({ innerWidth: window.innerWidth, devicePixelRatio: window.devicePixelRatio,
      pageWidth: document.documentElement.clientWidth, pageScrollWidth: document.documentElement.scrollWidth,
      cardWidth: card()?.clientWidth, cardScrollWidth: card()?.scrollWidth,
      guideReachable: Boolean(document.querySelector('.lm-legend-toggle')),
      controls: [...(card()?.querySelectorAll('.lm-inspector-top button') || [])].map(button => ({ label: button.getAttribute('aria-label'), x: button.getBoundingClientRect().x, right: button.getBoundingClientRect().right })),
    });
  });
  controls.append(viewportControl); output.after(viewportResult);
  const keyboardTrace = document.createElement('output'), keyboardEvents = [];
  keyboardTrace.setAttribute('aria-label', 'Navigation keyboard evidence');
  keyboardTrace.style.cssText = 'display:block;overflow-wrap:anywhere';
  output.after(keyboardTrace);
  rootElement.addEventListener('keydown', event => {
    if (!event.isTrusted) return;
    const before = { item: card()?.dataset.semanticId, scroll: card()?.scrollTop, focus: document.activeElement?.getAttribute('aria-label') || document.activeElement?.textContent, camera: camera() };
    requestAnimationFrame(() => {
      keyboardEvents.push({ key: event.key, trusted: event.isTrusted, before, after: { item: card()?.dataset.semanticId, scroll: card()?.scrollTop, focus: document.activeElement?.getAttribute('aria-label') || document.activeElement?.textContent, camera: camera() } });
      keyboardTrace.textContent = JSON.stringify(keyboardEvents);
    });
  });
  await showSources(0);
  card().querySelector('.lm-evidence-section > summary').click();
  assert(card().querySelectorAll('[data-source-type="repository"]').length === 1, 'Single repository was not grouped once');
  assert(card().querySelectorAll('.lm-source-reference').length === 4, 'Many-reference preview does not show exactly four rows');
  const longPath = card().querySelector('.lm-source-reference a');
  assert(getComputedStyle(longPath).overflowWrap === 'anywhere' && card().scrollWidth <= card().clientWidth + 1, 'Long source path does not wrap inside the card');
  const showAll = card().querySelector('.lm-source-toggle');
  assert(showAll?.textContent === 'Show all 29 sources' && showAll.getAttribute('aria-expanded') === 'false', 'Many sources lack an explicit collapsed Show all action');
  assert(card().querySelector('.lm-body')?.textContent === manyNode.body && !card().querySelector('.lm-responsibility'), 'Identical responsibility and body are not shown once');
  assert(card().querySelectorAll('.lm-source-details').length === 1, 'Source metadata was split across disclosures');
  assert([...card().querySelectorAll('.lm-source-reference')].every(row => !row.textContent.includes('Repository') && !row.textContent.includes('Pinned revision')), 'Rows repeat shared provenance');
  card().scrollTop = card().querySelector('.lm-evidence-section').offsetTop;
  await sleep(20);
  const bounds = card().getBoundingClientRect(), visibleTop = card().querySelector('.lm-inspector-top').getBoundingClientRect().bottom;
  const visibleRows = [...card().querySelectorAll('.lm-source-reference')].filter(row => {
    const rowBounds = row.getBoundingClientRect();
    return rowBounds.top >= visibleTop - 1 && rowBounds.bottom <= bounds.bottom + 1;
  }).length;
  assert(visibleRows >= 3, 'Bounded source viewport does not show three complete short-reference rows');
  showAll.click(); await until(() => card().querySelectorAll('.lm-source-reference').length === 29, 'Show all did not reveal every source row');
  assert(showAll.getAttribute('aria-expanded') === 'true', 'Show all did not expose its expanded state');
  const repository = card().querySelector('.lm-source-group-heading a');
  assert(repository.href === source.repository && repository.target === '_blank' && repository.rel === 'noopener noreferrer', 'Repository identity/link safety changed');
  card().querySelector('.lm-source-details > summary').click(); await sleep(20);
  assert([...card().querySelectorAll('.lm-source-provenance code')].some(code => code.textContent === source.revision), 'Grouped repository metadata lost exact revision');
  assertInsideStage('Grouped repository metadata');
  results.push({ groupedRepository: true, sourcePreview: 4, referencesAfterShowAll: 29, completeRowsInBoundedSourceViewport: visibleRows, exactGroupRevision: true, longPathWraps: true, identicalResponsibilityAndBodyShownOnce: true, fileLinePrimary: true });
  await showSources(2);
  card().querySelector('.lm-source-toggle').click(); await until(() => card().querySelectorAll('.lm-source-reference').length === 6, 'Mixed source Show all did not reveal every row');
  const groups = [...card().querySelectorAll('[data-source-type="repository"]')];
  assert(groups.length === 3, 'Distinct repository/revision pairs were merged');
  assert(groups[0].querySelectorAll('.lm-source-reference').length === 2, 'Nonadjacent matching identities did not share a group');
  assert(groups[1].textContent.includes('src/other.js') && !groups[1].textContent.includes('src/revised.js'), 'Reference attributed to wrong repository');
  assert(groups[2].textContent.includes('src/revised.js'), 'Reference lost its revision group');
  assert(card().querySelector('[data-source-type="document"]')?.textContent.includes('docs/architecture.md'), 'Mixed-source fixture lost its document group');
  const freshness = card().querySelector('.lm-source-warning').textContent;
  assert(freshness.includes('Changed sources: 1') && freshness.includes('Unavailable comparisons: 1') && freshness.includes('Freshness not established'), 'Freshness/status line lost missing, changed, unavailable, or unknown states');
  assert(card().textContent.includes('Unavailable evidence'), 'Expanded source list hides missing evidence');
  results.push({ exactRepositoryRevisionGroups: 3, mixedDocumentGroup: true, missingChangedUnavailableFreshness: true });
  await showSources(1);
  const documentGroup = card().querySelector('[data-source-type="document"]');
  assert(documentGroup && !documentGroup.textContent.includes('Pinned revision') && !documentGroup.querySelector('.lm-source-provenance'), 'Document acquired repository metadata');
  assert(documentGroup.querySelectorAll('.lm-source-reference').length === 2, 'Document references lost');
  assert(!card().textContent.includes(`sha256:${'a'.repeat(64)}`) && documentGroup.textContent.includes('Recorded snapshot bytes match.'), 'Document observation must stay with its source without file hashes');
  assertInsideStage('Document evidence');
  results.push({ documentSnapshots: true, optionalUrlAndRange: true, documentObservationPreserved: true });

  const selfInput = await (await fetch('/tests/fixtures/chain/model.json')).json();
  for(const node of selfInput.nodes)node.body+=' Дополнительное объяснение в подробностях.';
  for(const edge of selfInput.edges)if(edge.kind==='sequence')edge.condition='Условие '+edge.order;
  const selfModel = parseAndValidate(selfInput);
  const selfChain = parseAndValidateChain(await (await fetch('/tests/fixtures/chain/chain.json')).json(), selfModel);
  async function showSelfMapView(viewId) {
    const view = selfChain.views.find(item => item.id === viewId);
    const projected = projectView(selfModel, selfChain, viewId), projectedScene = await createScene(projected);
    const viewById = new Map(selfChain.views.map(item => [item.id, item]));
    const detailTargets = new Map(selfChain.links.filter(link => link.fromViewId === viewId).map(link => {
      const target = viewById.get(link.toViewId);
      return [link.trigger, { viewId: target.id, title: target.title }];
    }));
    let installedSelfMap = false;
    root.render(<DiagramViewer model={projected} scene={projectedScene} detailTargets={detailTargets} onOpenDetails={() => {}} onReady={value => { api = value; }} onSceneChange={() => { installedSelfMap = true; }} />);
    await until(() => installedSelfMap && document.querySelector(`.lm-viewer-stage[aria-label="${view.title} canvas"]`) && !document.querySelector('.lm-mode button').disabled, `${view.title} did not install`);
    return projected;
  }

  await showSelfMapView(selfChain.rootViewId);
  await choose('node:system');
  assertSectionOrder(['header', 'note', 'details'], 'Overview Browser editor');
  assert(card().querySelectorAll('.lm-details-action').length === 1 && card().querySelector('.lm-details-action').textContent === '↘ ' + selfChain.views.find(view => view.id === 'support-components').title, 'Browser editor lost its real chain Details action');
  await choose('node:store');
  assert(!card().querySelector('.lm-details-action'), 'Official Excalidraw invented a Details action in Overview');
  const headerTitle = card().querySelector('h2.lm-inspector-title');
  assert(headerTitle && headerTitle.getBoundingClientRect().width > 1 && getComputedStyle(headerTitle).fontSize === '14px'
    && getComputedStyle(card().querySelector('.lm-body')).fontSize === '14px', 'Minimalist header title or body type sizes changed');
  assert(getComputedStyle(card().querySelector('.lm-close')).borderTopWidth === '0px'
    && getComputedStyle(card().querySelector('.lm-path-actions')).backgroundColor === 'rgb(241, 245, 249)',
    'Minimalist Variant B borderless icon buttons or soft Path pill missing');
  // Use the actual hit targets before any header drag. Orthogonal motion must not affect an edge.
  const startBox = card().getBoundingClientRect();
  await resizeFrom('se', 700 - startBox.width, 420 - startBox.height);
  key('Home');
  await sleep(30);
  const directions = ['n', 's', 'e', 'w', 'ne', 'nw', 'sw', 'se'];
  for (const edge of directions) {
    await resizeFrom(edge, edge.includes('w') ? 10 : -10, edge.includes('n') ? 8 : -8);
    assertInsideStage(edge);
  }
  const resized = card().getBoundingClientRect();
  card().querySelector('.lm-close').click();
  await until(() => !card(), 'Resized card did not close');
  await choose('node:store');
  await until(() => {
    const box = card().getBoundingClientRect();
    return samePoint(box, resized) && Math.abs(box.width - resized.width) <= 1 && Math.abs(box.height - resized.height) <= 1;
  }, 'Reopen lost the resized dimensions or manual position');
  await resizeFrom('se', 700 - resized.width, 420 - resized.height);
  results.push({ resizedFrom: directions, sizeAndPositionRestored: true, resizeCancelledAfterScroll: true });
  key('Home');
  await until(() => Math.abs(card().getBoundingClientRect().height - 420) <= 2, 'Home broke after resize');
  assert(!card().querySelector('[data-card-section="connections"]') && !card().querySelector('[data-card-section="description"]'), 'Overview card must omit Connections and Diagram details');

  const sequence = await showSelfMapView('request-sequence');
  await choose('node:api');
  assert(!card().querySelector('.lm-connections') && !card().querySelector('[data-card-section="description"]'), 'Sequence node must omit Connections and Diagram details');
  await choose('edge:message-store');
  const sceneRequest = sequence.edges.find(edge => edge.id === 'message-store');
  assertSectionOrder(['header'], 'Sequence relation');
  assert(card().querySelector('h2').textContent.includes(sceneRequest.label), 'Relation phrase lost the full action');
  assert(!card().querySelector('[data-card-section="notation"]') && !card().querySelector('.lm-condition') && !card().querySelector('.lm-endpoints'), 'Sequence relation must omit Diagram details, condition, and endpoints');
  assert(!card().querySelector('.lm-view-context'), 'Relation repeats the current diagram context');
  assert(!card().querySelector('.lm-details-action'), 'Sequence relation invented a Details action without a chain link');
  results.push({ simplifiedReaderSections: true, visibleHeaderTitleBody14: true, minimalistHeaderVariantB: true, immediateResizeWithoutDrag: true, realDetailsOnly: true });

  // Shared positions map keeps parent and embedded canvas attachments isolated even with identical model/view IDs,
  // and ResizeObserver initial delivery does not clobber a non-manual remembered position on reopen.
  const sharedPositions = new Map();
  const parentDiagramKey = JSON.stringify([null, model.id, model.id]);
  sharedPositions.set(parentDiagramKey, { x: 12, y: 28, manual: false });
  let installedParent = false;
  root.render(<DiagramViewer key="parent-shared" model={model} scene={scene} inspectorPositions={sharedPositions}
    editSource={{ elements: scene.elements, target: { modelId: model.id, viewId: model.id, title: model.title } }}
    onReady={value => { api = value; }} onSceneChange={() => { installedParent = true; }} />);
  await until(() => installedParent && !document.querySelector('.lm-mode button').disabled, 'Parent shared-positions fixture did not install');
  await choose('node:worker');
  await sleep(80);
  const parentStageBox = document.querySelector('.lm-viewer-stage').getBoundingClientRect();
  assert(Math.abs(point().x - (parentStageBox.left + 12)) <= 2 && Math.abs(point().y - (parentStageBox.top + 28)) <= 2,
    'Non-manual remembered position was clobbered after ResizeObserver initial delivery');
  let installedAttachment = false;
  root.render(<DiagramViewer key="child-attachment" model={model} scene={scene} inspectorPositions={sharedPositions}
    editSource={{ elements: scene.elements, target: { canvasId: 'child-canvas', modelId: model.id, viewId: model.id, title: model.title } }}
    onReady={value => { api = value; }} onSceneChange={() => { installedAttachment = true; }} />);
  await until(() => installedAttachment && !document.querySelector('.lm-mode button').disabled, 'Attachment shared-positions fixture did not install');
  await choose('node:api');
  const [attCx, attCy] = center();
  pointer(handle(), 'pointerdown', attCx, attCy);
  pointer(window, 'pointermove', attCx - 24, attCy + 16);
  pointer(window, 'pointerup', attCx - 24, attCy + 16);
  await sleep(40);
  key('Home');
  await sleep(40);
  assert(sharedPositions.get(parentDiagramKey)?.x === 12 && sharedPositions.get(parentDiagramKey)?.y === 28,
    'Embedded canvas attachment overwrote or cleared the parent diagram inspector position');
  results.push({ nonManualReopenStable: true, attachmentPositionIsolated: true });

  await checkMaterialActions(input, scene);
  await showSources(0);
  output.textContent = JSON.stringify({ ok: true, results }, null, 2);
} catch (error) {
  output.textContent = JSON.stringify({ ok: false, message: error.message, error: error.stack, results }, null, 2);
}

// Opt-in loopback receipt for native-browser verification; never product data.
if (new URLSearchParams(location.search).has('receipt')) fetch('http://127.0.0.1:4190/inspector', { method:'POST', headers:{'Content-Type':'application/json'}, body:output.textContent }).catch(() => {});
