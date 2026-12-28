import React from 'react';
import { createRoot } from 'react-dom/client';
import { CaptureUpdateAction } from '@excalidraw/excalidraw';
import { exportChainBundleBlob } from '../../src/bundle/chainBrowser.js';
import { generateInstallation } from '../../src/viewer/chainInstallation.js';
import { ProjectViewChainViewer } from '../../src/viewer/ProjectViewChainViewer.jsx';
import { createProjectHistory } from '../../src/viewer/projectNavigation.js';
import { checkWriteLockRetry } from '../viewer/write-lock-retry-browser.jsx';
import '../../src/app.css';

const project = 'test-project';
const home = 'support-map';
const middle = 'support-components';
const detail = 'request-sequence';
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const route = () => {
  const params = new URLSearchParams(location.search);
  return `${params.get('map')}/${params.get('view')}`;
};
const rootRoute = (map, view) => `?project=${project}&map=${map}&view=${view}`;
// The Maps section also wraps the hidden editor being prepared for the next route.
const active = () => document.querySelector('.lm-project-active:has(> article[data-view-id])');
const row = (map, view) => active()?.querySelector(`[data-target-map-id="${map}"][data-target-view-id="${view}"]:not([data-target-node-id])`)
  ?? document.querySelector(`.lm-view-chain:not([data-map-id]) [data-target-map-id="${map}"][data-target-view-id="${view}"]:not([data-target-node-id])`);
const button = (name, container = active()) => [...(container?.querySelectorAll('button') ?? [])]
  .find(item => item.getAttribute('aria-label') === name || item.textContent.trim() === name);
const status = () => (active()?.querySelector('.lm-save-status') ?? active()?.querySelector('.lm-saved-link [role="status"]'))?.textContent;
const prompt = () => document.querySelector('[aria-label="Unsaved changes"]');
const error = () => document.querySelector('.lm-chain-file-message[role="alert"]')?.textContent;
const editor = () => active()?.querySelector('.lm-viewer-stage');
const current = () => active()?.querySelector('article')?.dataset;
const post = (path, value) => fetch(path, { method: 'POST', body: JSON.stringify(value) });
const phaseKey = 'project-viewer-regression-phase';

let stage = 'startup';
let api;
async function until(predicate, message) {
  const deadline = Date.now() + 9000;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await delay(25);
  }
  throw new Error(`${message} [route=${route()}, canvas=${current()?.mapId}/${current()?.viewId}, status=${status()}, error=${error()}]`);
}

async function arrived(map, view) {
  await until(() => current()?.mapId === map && current()?.viewId === view && route() === `${map}/${view}`
    && row(map, view)?.getAttribute('aria-current') === 'page' && active().querySelector('.lm-camera button:not(:disabled)'),
  `${map}/${view} did not install with the address and sidebar selection`);
  assert(document.activeElement === editor(), 'the committed diagram did not receive focus');
}

const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};
const camera = () => {
  const { scrollX, scrollY, zoom } = api.getAppState();
  return [scrollX, scrollY, zoom.value];
};
// At a fixed zoom, the scene origin determines every object's screen position.
const screenCamera = () => {
  const [x, y, zoom] = camera();
  const { left, top } = editor().querySelector('canvas.interactive').getBoundingClientRect();
  return [left + x * zoom, top + y * zoom, zoom];
};
async function checkStationary(before) {
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const after = screenCamera();
  assert(after.every((value, index) => Math.abs(value - before[index]) < 1e-6),
    `Contents moved the drawing: ${before} -> ${after}`);
}
const color = () => api.getAppState().viewBackgroundColor;
async function paint(value) {
  api.updateScene({ appState: { viewBackgroundColor: value }, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
  await until(() => color() === value && status()?.includes('Unsaved changes'), 'native edit did not mark the active file dirty');
}

async function choose(id) {
  const inspect = active().querySelector('.lm-settings');
  inspect.open = true;
  const picker = inspect.querySelector('select');
  picker.focus();
  picker.value = `node:${id}`;
  picker.dispatchEvent(new Event('change', { bubbles: true }));
  await until(() => active().querySelector('.lm-inspector')?.dataset.semanticId === id, 'Inspect picker did not open its floating card');
  return active().querySelector('.lm-inspector');
}

async function clickNode(id) {
  const shape = api.getSceneElements().find(element => element.customData?.locusMap?.semanticId === id
    && element.customData?.locusMap.role === 'shape');
  const state = api.getAppState();
  const canvas = editor().querySelector('canvas.interactive') ?? editor().querySelector('.lm-editor canvas');
  const rect = canvas.getBoundingClientRect();
  const x = rect.left + (shape.x + shape.width / 2 + state.scrollX) * state.zoom.value;
  const y = rect.top + (shape.y + shape.height / 2 + state.scrollY) * state.zoom.value;
  for (const type of ['pointerdown', 'pointerup']) canvas.dispatchEvent(new PointerEvent(type, {
    bubbles: true, pointerType: 'mouse', pointerId: 1, button: 0, isPrimary: true, clientX: x, clientY: y,
  }));
  await until(() => active().querySelector('.lm-inspector')?.dataset.semanticId === id, 'ordinary canvas click did not inspect its node');
  return active().querySelector('.lm-inspector');
}

async function runPhone(client, catalog, saved) {
  stage = 'narrow contents must not turn automatic Fit into a manual camera';
  history.replaceState(null, '', rootRoute('overview', home));
  const root = createRoot(document.getElementById('root'));
  root.render(<ProjectViewChainViewer projectClient={client} onReady={next => { api = next; }} />);
  const query = selector => active()?.querySelector(selector);
  const at = (map, view = home) => current()?.mapId === map && current()?.viewId === view
    && !query('aside') && !document.querySelector('.lm-project-pending');
  const openRail = async () => {
    const before = screenCamera();
    query('.lm-rail-toggle').click();
    await until(() => query('aside') && editor().clientWidth <= innerWidth / 2 + 1, 'phone rail did not occupy half the screen');
    await checkStationary(before);
  };
  const checkFit = async () => {
    const actual = camera()[2];
    button('Fit').click();
    await delay(60);
    const commanded = camera()[2];
    assert(Math.abs(actual - Math.max(.1, commanded - .01)) < .001,
      `Narrow rail changed the opening margin: ${actual} at entry, ${commanded} on Fit`);
    return commanded;
  };
  await until(() => at('overview', home) && api && !button('Fit')?.disabled, 'phone overview did not open');
  const bounds = selector => query(selector).getBoundingClientRect();
  const header = bounds('.lm-chain-header');
  assert(header.height <= 40 && query('.lm-chain-header').scrollWidth <= innerWidth,
    'phone header must fit one row');
  const disclosures = ['.lm-settings', '.lm-path-finder', '.lm-saved-link'].map(query);
  for (const disclosure of disclosures) {
    disclosure.querySelector('summary').click();
    assert(disclosures.filter(panel => panel.open).length === 1 && disclosure.open, 'toolbar panels must open exclusively');
  }
  disclosures.at(-1).querySelector('summary').click();
  const dock = bounds('.lm-map-controls'), canvas = editor().getBoundingClientRect();
  assert(dock.left - canvas.left <= 4 && canvas.bottom - dock.bottom <= 4 && dock.width < canvas.width / 2,
    'the minimap must keep a compact bottom-left dock');
  const framing = bounds('.lm-viewer-stage > .lm-camera');
  assert(framing.left - canvas.left <= 12 && framing.top - canvas.top <= 12 && framing.bottom <= dock.top, 'framing must stack at the top left above the dock');
  const reachable = control => {
    const box = control.getBoundingClientRect();
    return control.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
  };
  const checkNativeMenu = async () => {
    const trigger = query('.App-bottom-bar .main-menu-trigger');
    assert(reachable(trigger), 'the native menu must be reachable beside the minimap');
    trigger.click();
    await until(() => query('.dropdown-menu--mobile'), 'the drawing menu did not open');
    assert(reachable(trigger) && reachable(query('.dropdown-menu--mobile button')), 'the open native menu or its trigger is covered');
    trigger.click();
    await until(() => !query('.dropdown-menu--mobile'), 'the drawing menu did not close');
  };
  await checkNativeMenu();
  const toggle = query('.lm-minimap-toggle');
  toggle.click();
  await until(() => toggle.getAttribute('aria-expanded') === 'false', 'minimap did not collapse');
  assert(!query('.lm-minimap-surface') && bounds('.lm-map-controls').height < dock.height
    && ['Zoom in', 'Zoom out', 'Readable', 'Fit'].every(name => button(name)?.offsetWidth > 0),
    'collapsed minimap must shrink the dock while all four framing buttons stay visible');
  toggle.click();
  await openRail();
  await checkNativeMenu();
  toggle.click();
  await until(() => toggle.getAttribute('aria-expanded') === 'false', 'minimap did not collapse with contents open');
  await checkNativeMenu();
  assert(['Zoom in', 'Zoom out', 'Readable', 'Fit'].every(name => reachable(button(name))), 'framing is covered with contents open');
  toggle.click();
  query('.lm-rail-toggle').click();
  await until(() => !query('aside'), 'phone rail did not close');
  await checkFit();
  for (const targetView of [middle, home]) {
    await openRail();
    if (targetView === home) saved.get('overview').revision++;
    row('overview', targetView).click();
    await until(() => at('overview', targetView), 'same-file phone route did not settle');
    await checkFit();
  }
  await openRail();
  row('details', home).click();
  await until(() => at('details', home), 'phone did not cross documents');
  history.back();
  await until(() => at('overview', home), 'phone Back did not restore overview');
  const currentFull = await checkFit();
  api.updateScene({ appState: { zoom: { value: .73 } } });
  await until(() => camera()[2] === .73, 'manual phone zoom did not settle');
  const manual = screenCamera();
  for (const updated of [false, true]) {
    const previous = api;
    if (updated) saved.get('overview').revision++;
    await openRail();
    row('overview', home).click();
    await until(() => at('overview', home), 'manual same-canvas visit failed');
    assert((api !== previous) === updated, 'only a newer page revision should replace the editor');
    await checkStationary(manual);
  }
  await openRail();
  row('details', home).click();
  await until(() => at('details', home), 'second phone departure failed');
  history.back();
  await until(() => at('overview', home), 'manual Back failed');
  await checkStationary(manual);
  root.unmount();
  await post('/__project-result', { ok: true, phoneFit: currentFull });
}

async function runViewer() {
  stage = 'prepare saved fixture';
  const [model, chain] = await Promise.all(['model', 'chain'].map(name => fetch(`/tests/fixtures/chain/${name}.json`).then(response => response.json())));
  const original = '---\nowner: local\n---\n\n# Linked runbook\n\n' + 'Run the preflight check.\n\n'.repeat(24) + '- Final section\n';
  let originalAvailable = true;
  let originalGate;
  model.nodes.find(node => node.id === 'api').body = 'Graph note';
  model.reading = {
    files: {
      runbook: { kind: 'original', sourcePath: 'docs/runbook.md' },
      appendix: { kind: 'original', sourcePath: 'docs/appendix.md' },
    },
    items: { api: ['runbook', 'appendix'] },
  };
  // The middle view also links onward, so a return must distinguish two views in the same file.
  chain.links.push({ fromViewId: middle, trigger: 'api', toViewId: detail });
  const fixture = await generateInstallation(model, chain, {});
  const blob = await exportChainBundleBlob({ model, chain, scenes: fixture.scenes, assets: fixture.assets });
  fixture.dispose();
  const bundle = JSON.parse(await blob.text());
  const catalog = {
    project, entry: { map: 'overview', view: home },
    documents: ['overview', 'details'].map(id => ({
      id, title: id === 'overview' ? chain.views[0].title : 'Details file', modelId: model.id, status: 'available',
      relativePath: `nested/${id}.locus-map.json`,
      views: chain.views.map((view, index) => ({
        id: view.id, family: view.family, depth: Number(index > 0),
        title: id === 'details' && view.id === middle ? 'Support  components' : view.title,
      })),
    })),
    links: [
      { from: { map: 'overview', view: home, trigger: 'api' }, to: { map: 'details', view: home } },
      { from: { map: 'overview', view: home, trigger: 'system' }, to: { map: 'details', view: home } },
      { from: { map: 'details', view: home, trigger: 'api' }, to: { map: 'overview', view: home, node: 'api' } },
    ],
  };
  const saved = new Map(catalog.documents.map(doc => [doc.id, { revision: 1, path: doc.relativePath, bundle }]));
  let readHook = () => {};
  let writeHook = () => {};
  const writes = [];
  const client = {
    id: project, canWrite: true, readCatalog: async () => catalog,
    document: map => ({
      async readOriginalMarkdown(id, sourcePath) {
        await delay(50);
        if (id === 'appendix' && sourcePath === 'docs/appendix.md') return '# Linked appendix\n';
        assert(id === 'runbook' && sourcePath === 'docs/runbook.md', 'Inspector requested the wrong original');
        await originalGate;
        if (!originalAvailable) throw new Error('The original file is unavailable.');
        return original;
      },
      async read() {
        await readHook(map);
        const snapshot = saved.get(map);
        return { ...snapshot, revision: String(snapshot.revision), readOnly: false };
      },
      async save({ revision, text }) {
        const before = saved.get(map);
        assert(revision === String(before.revision), 'Save did not use its active revision');
        writes.push({ map, revision });
        await writeHook();
        const next = { ...before, bundle: JSON.parse(text), revision: before.revision + 1 };
        saved.set(map, next);
        return { ...next, revision: String(next.revision) };
      },
    }),
  };
  if (innerWidth <= 600) return runPhone(client, catalog, saved);
  history.replaceState(null, '', rootRoute('unknown-map', home));
  const root = createRoot(document.getElementById('root'));
  root.render(<main className="lm-app"><div className="lm-stage">
    <ProjectViewChainViewer projectClient={client} onReady={next => { api = next; }} />
  </div></main>);
  stage = 'bad cold route and separate Inspector action';
  await until(() => (document.querySelector('.lm-missing-screen[data-missing-map="unknown-map"]')?.textContent.includes('unknown-map') || error()?.includes('unknown-map')) && row('overview', home), 'bad address did not keep available rows');
  const rail = row('overview', home).closest('nav');
  assert(rail.querySelectorAll('[data-target-map-id="overview"][data-target-view-id="' + home + '"]').length === 1
    && rail.querySelectorAll('[data-target-map-id="details"][data-target-view-id="' + home + '"]').length === 1,
    'each root canvas must appear only once');
  for (const map of ['overview', 'details']) {
    assert(row(map, middle).getAttribute('aria-description').includes(`Document: ${map} (view: ${middle})`),
      'visually identical titles must identify their separate destinations');
    assert(row(map, middle).querySelector('.lm-tree-disambiguator')?.textContent.includes(map),
      'visually identical titles must show a visible disambiguator');
  }
  row('overview', home).click();
  await arrived('overview', home);
  stage = 'Contents covers and reveals the drawing without moving it';
  const divider = active().querySelector('.lm-rail-resize');
  const opening = screenCamera();
  for (const key of ['End', 'Home']) {
    divider.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    const width = key === 'End' ? innerWidth / 2 : 160;
    await until(() => active().querySelector('aside').offsetWidth === width, `divider did not reach ${width}`);
    await checkStationary(opening);
  }
  for (const open of [false, true]) {
    active().querySelector('.lm-rail-toggle').click();
    await until(() => Boolean(active().querySelector('aside')) === open, 'Contents toggle did not settle');
    await checkStationary(opening);
  }
  stage = 'Readable matches the page list before returning to Fit';
  const contentsSize = parseFloat(getComputedStyle(row('overview', detail).querySelector('strong')).fontSize);
  const bodyText = api.getSceneElements().find(element => element.customData?.locusMap?.role === 'responsibility');
  assert(bodyText && contentsSize === 13, 'Expected body text and a standard Contents row');
  button('Readable').click();
  await until(() => Math.abs(bodyText.fontSize * camera()[2] - contentsSize) < 1e-5, 'Card body size differs from Contents');
  const readingZoom = camera()[2];
  button('Fit').click();
  await until(() => camera()[2] !== readingZoom && camera()[2] !== opening[2], 'explicit Fit did not use the available width');
  const card = await clickNode('api');
  assert(route() === `overview/${home}` && card.getAttribute('aria-modal') === 'false'
    && document.activeElement.getAttribute('aria-label') === 'Close details', 'ordinary click changed route or lost Inspector focus');
  const primary = card.querySelector('[aria-label="Primary document"]');
  await until(() => primary.querySelector('h1')?.textContent === 'Linked runbook', 'the assigned Markdown did not render on selection');
  assert(primary.querySelector('li')?.textContent === 'Final section', 'the rendered document is incomplete');
  assert(!document.querySelector('.lm-viewer-version'), 'viewer version must stay inside settings');
  assert(card.querySelector('[data-card-section="note"]')?.textContent.includes('Graph note'), 'opening the original removed the graph note');
  const noteToggle = () => card.querySelector('.lm-author-note-toggle');
  assert(noteToggle()?.getAttribute('aria-expanded') === 'true', 'note toggle should start expanded');
  noteToggle().click();
  await until(() => noteToggle()?.getAttribute('aria-expanded') === 'false' && !card.querySelector('.lm-author-note-body'), 'clicking note toggle did not collapse the note');
  assert(localStorage.getItem('locus-map.inspector.notesHidden') === '1', 'collapsed note preference did not persist to localStorage');
  noteToggle().click();
  await until(() => noteToggle()?.getAttribute('aria-expanded') === 'true' && card.querySelector('.lm-author-note-body')?.textContent.includes('Graph note'), 'clicking note toggle did not expand the note');
  assert(localStorage.getItem('locus-map.inspector.notesHidden') === null, 're-expanding note did not clear persisted hidden state');
  const picker = () => card.querySelector('[data-material-picker]');
  const option = id => card.querySelector(`[data-material-option="${id}"]`);
  const selectMaterial = id => {
    picker().click();
    option(id).click();
  };
  assert(picker()?.getAttribute('aria-expanded') === 'false' && option('runbook')?.getAttribute('aria-selected') === 'true'
    && option('appendix')?.getAttribute('aria-selected') === 'false',
  'header material path picker did not render closed with runbook active');
  assert(!card.querySelector('.lm-material-tabs') && !card.querySelector('.lm-material-source-top'),
    'old wrapping tabs or duplicate body path bar should not render');
  assert(!card.querySelector('.lm-supporting-materials'), 'vertical supporting materials accordion should not render');
  assert(!primary.querySelector('.lm-markdown-source') && !primary.textContent.includes('View original Markdown'),
    'linked Markdown must not render a raw Markdown disclosure');
  assert(!primary.textContent.includes('owner: local'), 'hidden YAML frontmatter must not render in the linked Markdown view');
  assert(!card.querySelector('.lm-connections') && !card.querySelector('[data-card-section="description"]'), 'simplified Inspector must omit Connections and Diagram details');
  const openRelationAndBack = async () => {
    const itemPicker = document.querySelector('[aria-label="Inspect a diagram item"]');
    const edgeOption = [...itemPicker.options].find(item => item.value.startsWith('edge:'));
    assert(edgeOption, 'diagram item picker is missing a relationship option');
    itemPicker.value = edgeOption.value;
    itemPicker.dispatchEvent(new Event('change', { bubbles: true }));
    await until(() => card.dataset.semanticKind === 'edge', 'the Inspector did not open the selected relation');
    card.querySelector('[aria-label="Back to previous details"]').click();
    await until(() => card.dataset.semanticId === 'api', 'Back did not restore the node card');
  };
  const waitForOriginals = () => until(() => !card.querySelector('[data-markdown-pending]'), 'original Markdown did not settle');
  card.scrollTop = 120;
  const sourceScroll = card.scrollTop;
  await openRelationAndBack();
  await waitForOriginals();
  assert(sourceScroll > 0 && Math.abs(card.scrollTop - sourceScroll) < 1, 'Back did not restore scroll after the Markdown loaded');
  assert(picker()?.dataset.materialActive === 'runbook' && option('runbook')?.getAttribute('aria-selected') === 'true'
    && card.querySelector('[aria-label="Primary document"] h1')?.textContent === 'Linked runbook'
    && !card.querySelector('.lm-markdown-source'),
  'Back did not restore active material');
  selectMaterial('appendix');
  await until(() => card.querySelector('[aria-label="Primary document"] h1')?.textContent === 'Linked appendix', 'switching header material option did not load the appendix Markdown');
  assert(picker()?.querySelector('.lm-material-path-text')?.textContent === 'docs/appendix.md', 'header path picker did not update to active material');
  await openRelationAndBack();
  await waitForOriginals();
  assert(picker()?.dataset.materialActive === 'appendix' && option('appendix')?.getAttribute('aria-selected') === 'true'
    && card.querySelector('[aria-label="Primary document"] h1')?.textContent === 'Linked appendix'
    && !card.querySelector('.lm-markdown-source'),
  'Back did not restore second material');
  selectMaterial('runbook');
  await until(() => card.querySelector('[aria-label="Primary document"] h1')?.textContent === 'Linked runbook', 'switching back to primary material did not reload runbook');

  const delayedOriginal = deferred();
  originalGate = delayedOriginal.promise;
  await openRelationAndBack();
  assert(card.querySelector('[aria-label="Primary document"] [data-markdown-pending]'), 'the test must interact during a pending read');
  const settings = card.querySelector('[aria-label="Reading settings"]');
  settings.focus();
  settings.click();
  noteToggle().click();
  card.scrollTop = 0;
  delayedOriginal.resolve();
  await waitForOriginals();
  originalGate = undefined;
  assert(document.activeElement === settings && card.scrollTop === 0 && noteToggle().getAttribute('aria-expanded') === 'false',
    'the late original undid the reader’s focus, scroll, or note toggle changes');
  settings.click();
  noteToggle().click();

  originalAvailable = false;
  await openRelationAndBack();
  await waitForOriginals();
  assert(card.querySelector('[aria-label="Primary document"] [role="status"]')?.textContent.includes('unavailable'),
    'an unavailable original did not report its error');
  selectMaterial('appendix');
  await until(() => card.querySelector('[aria-label="Primary document"] h1')?.textContent === 'Linked appendix',
    'switching to another material after an error did not load it');
  assert(!card.querySelector('[aria-label="Primary document"] .lm-markdown-source'),
    'switching to another material tab must not render a raw Markdown disclosure');
  originalAvailable = true;
  assert(!active().querySelector('.lm-project-navigation [aria-label="Map links"]'), 'Contents duplicated cross-map links');
  assert(!active().querySelector('.lm-chain-heading'), 'a page header displaced the canvas');
  assert(!card.querySelector('.lm-details-section') && !active().querySelector('.lm-canvas-preview'),
    'Reading a linked card exposed the destination in the Inspector');
  const drilldown = active().querySelector('.lm-drilldown button[aria-label="Open diagram: Details file › Support map"]');
  assert(drilldown, 'overlay lacks equivalent accessible action');
  const fold = drilldown.querySelector('svg.lm-page-corner');
  assert(fold && getComputedStyle(drilldown).borderTopWidth === '0px', 'missing borderless folded corner');
  const drilldownBox = drilldown.getBoundingClientRect();
  assert(drilldownBox.width === 36 && drilldownBox.height === 36, 'a full card needs a 36px hit area');
  assert(fold.getBoundingClientRect().width * 24 / 32 === 24, 'unexpected resting fold size');
  card.querySelector('[aria-label="Close details"]').click();
  assert(document.activeElement === editor(), 'closing mouse Inspector did not return to the canvas');
  api.updateScene({ appState: { gridModeEnabled: true } });
  await until(() => drilldown.querySelector('.lm-drilldown-badge') && !drilldown.querySelector('.lm-page-corner'),
    'the corner mask covered the grid');
  api.updateScene({ appState: { gridModeEnabled: false } });
  await until(() => drilldown.querySelector('.lm-page-corner'), 'the fold did not return after disabling the grid');
  const zoomBeforeWheel = api.getAppState().zoom.value;
  const wheelCanvas = active().querySelector('.lm-editor canvas');
  const wheelRect = wheelCanvas.getBoundingClientRect();
  wheelCanvas.dispatchEvent(new WheelEvent('wheel', {
    deltaY: -100,
    metaKey: true,
    clientX: wheelRect.left + wheelRect.width / 2,
    clientY: wheelRect.top + wheelRect.height / 2,
    bubbles: true,
    cancelable: true,
  }));
  await until(() => Math.abs(api.getAppState().zoom.value - zoomBeforeWheel * 1.05) < 0.01,
    `Cmd+wheel zoom jumped unexpectedly: before=${zoomBeforeWheel}, after=${api.getAppState().zoom.value}`);
  drilldown.focus();
  await until(() => active().querySelector('.lm-drilldown-tooltips [role="tooltip"]'), 'drilldown tooltip did not render in its top layer');
  assert(Number(getComputedStyle(active().querySelector('.lm-drilldown-tooltips')).zIndex)
    > Number(getComputedStyle(active().querySelector('.lm-drilldowns')).zIndex),
    'drilldown tooltip layer must sit above drilldown buttons');
  const tooltipBeforePan = active().querySelector('.lm-drilldown-tooltips [role="tooltip"]').getBoundingClientRect().left;
  const scrollBeforePan = api.getAppState().scrollX;
  api.updateScene({ appState: { scrollX: scrollBeforePan + 80 } });
  await until(() => {
    const tooltip = active().querySelector('.lm-drilldown-tooltips [role="tooltip"]');
    return tooltip && Math.abs(tooltip.getBoundingClientRect().left - tooltipBeforePan) > 10;
  }, 'drilldown tooltip did not stay aligned during canvas pan');
  // Panning the active target completely offscreen must clear active state so panning back does not resurrect a stuck tooltip.
  api.updateScene({ appState: { scrollX: scrollBeforePan - 5000 } });
  await until(() => !active().querySelector('.lm-drilldown button[aria-label="Open diagram: Details file › Support map"]')
    && !active().querySelector('.lm-drilldown-tooltips [role="tooltip"]'),
  'offscreen pan did not hide the drilldown button and tooltip');
  api.updateScene({ appState: { scrollX: scrollBeforePan } });
  await until(() => active().querySelector('.lm-drilldown button[aria-label="Open diagram: Details file › Support map"]'),
    'panning back did not restore the drilldown button');
  await delay(60);
  assert(!active().querySelector('.lm-drilldown-tooltips [role="tooltip"]'),
    'panning a previously active drilldown back into view resurrected a stuck tooltip');
  editor().focus();
  let editorChanges = 0;
  const stopObserving = api.onChange(() => { editorChanges++; });
  const plain = await choose('store');
  stopObserving();
  assert(editorChanges === 0, `Opening Inspector triggered ${editorChanges} unrelated native editor updates`);
  assert(!plain.querySelector('.lm-details-action'), 'an ordinary card invented a project link');

  row('overview', home).click();
  await until(() => !active().querySelector('.lm-inspector'), 'selecting a whole page retained the previous ordinary card');
  assert(!new URL(location.href).searchParams.has('node'), 'whole page navigation created a card address');

  stage = 'same-file navigation and draft';
  await paint('#eeeeef');
  const corner = title => active().querySelector(`.lm-drilldown button[aria-label="Open diagram: ${title}"]`);
  await until(() => corner('Support components'), 'external link displaced an in-file link');
  corner('Support components').click();
  await arrived('overview', middle);
  await until(() => corner('Request sequence'), 'missing second in-file destination');
  corner('Request sequence').click();
  await arrived('overview', detail);
  active().querySelector('.lm-return-source').click();
  await arrived('overview', middle);
  assert(new URL(location.href).searchParams.get('node') === 'api', 'return did not locate the internal source block');
  active().querySelector('.lm-return-source').click();
  await arrived('overview', home);
  assert(new URL(location.href).searchParams.get('node') === 'system', 'return formed a loop in the middle view');
  row('overview', middle).click();
  await arrived('overview', middle);
  await paint('#eaeaea');
  row('overview', home).click();
  await arrived('overview', home);
  assert(color() === '#eeeeef', 'in-file trip lost the source scene draft');
  assert(button('Discard all (2)'), 'The toolbar must disclose when discard affects multiple views');
  active().querySelector('[aria-label="Save chain file"]').click();
  await until(() => status()?.includes('Saved to file'), 'source file did not confirm Save');
  assert(writes.length === 1 && writes[0].map === 'overview', 'Save used the wrong document binding');
  const overviewScenes = saved.get('overview').bundle.scenes;
  assert(Object.values(overviewScenes).some(scene => scene.appState?.viewBackgroundColor === '#eeeeef')
    && Object.values(overviewScenes).some(scene => scene.appState?.viewBackgroundColor === '#eaeaea'), 'Save did not include both edited scenes');
  api.updateScene({ appState: { scrollX: 97, scrollY: 23, zoom: { value: .8 } } });
  await until(() => camera()[0] === 97, 'overview camera did not update');
  const overviewCamera = camera();
  button('Edit').click();
  await until(() => !api.getAppState().viewModeEnabled, 'Edit did not open');
  const manual = screenCamera();
  for (const key of ['ArrowRight', 'ArrowLeft']) {
    const handle = active().querySelector('.lm-rail-resize');
    const width = editor().clientWidth;
    handle.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    await until(() => editor().clientWidth !== width, 'Contents did not resize in Edit');
    await checkStationary(manual);
  }
  button('View').click();
  await until(() => api.getAppState().viewModeEnabled, 'View did not reopen');

  stage = 'ready target stage and successful promotion';
  const cap = await choose('api');
  let detailReads = 0;
  const targetGate = deferred();
  readHook = map => map === 'details' && ++detailReads === 2 ? targetGate.promise : undefined;
  corner('Details file › Support map').click();
  await until(() => detailReads === 2 && document.querySelector('.lm-project-staged .lm-camera button:not(:disabled)'), 'target did not stage a framed official editor');
  assert(current().mapId === 'overview' && route() === `overview/${home}` && cap.isConnected, 'unconfirmed target replaced source');
  targetGate.resolve();
  await arrived('details', home);
  await until(() => active().querySelector('.lm-drilldown button[aria-label^="Return to "]'),
    'the card pointing back to the source needs a return control');
  readHook = () => {};
  api.updateScene({ appState: { scrollX: 177, scrollY: 47, zoom: { value: .9 } } });
  await until(() => camera()[0] === 177, 'details camera did not update');
  const detailsCamera = camera();

  stage = 'cancel Back, Save race, and Forward';
  await paint('#dadada');
  const visits = history.length;
  history.back();
  await until(prompt, 'dirty Back did not ask what to do');
  button('Stay', prompt()).click();
  await until(() => route() === `details/${home}` && !prompt(), 'cancelled Back did not restore public address');
  assert(current().mapId === 'details' && history.length === visits && color() === '#dadada', 'cancelled Back lost draft or added a visit');
  history.back();
  await until(prompt, 'second Back did not prompt once');
  const writeGate = deferred();
  writeHook = () => writeGate.promise;
  button('Save and open', prompt()).click();
  await until(() => writes.length === 2, 'Save and open did not use the target file binding');
  await paint('#cccccc');
  writeGate.resolve();
  await until(prompt, 'a newer edit during Save did not require another choice');
  assert(current().mapId === 'details' && color() === '#cccccc' && writes[1].map === 'details', 'old Save acknowledgement replaced new edits');
  button('Discard and open', prompt()).click();
  await arrived('overview', home);
  assert(JSON.stringify(camera()) === JSON.stringify(overviewCamera), 'Back restored the camera for a different map');
  history.forward();
  await arrived('details', home);
  assert(JSON.stringify(camera()) === JSON.stringify(detailsCamera) && color() === '#dadada', 'Forward did not restore confirmed details and its qualified camera');

  stage = 'target recheck and superseded response';
  let rechecks = 0;
  readHook = map => {
    if (map !== 'overview') return;
    rechecks++;
    if (rechecks === 2) saved.get(map).revision++;
    if (rechecks === 3) throw new Error('Target was removed during admission.');
  };
  await paint('#e4e4e5');
  const sourceCard = await choose('api');
  const sourceEditor = editor();
  const sourceCamera = camera();
  row('overview', home).click();
  await until(prompt, 'opening an admitted target bypassed the departure choice');
  button('Save and open', prompt()).click();
  await until(() => error()?.includes('Target was removed'), 'fresh read refusal after Save was not visible');
  assert(active().querySelector('.lm-chain-file-path code')?.textContent === 'nested/overview.locus-map.json',
    'target read failure did not show the target diagram path');
  assert(active().querySelector('.lm-chain-copy-path[aria-label="Copy file path"]'),
    'target read failure lacked a copy-path button');
  assert(sourceEditor === editor() && sourceCard.isConnected && route() === `details/${home}`
    && JSON.stringify(camera()) === JSON.stringify(sourceCamera), 'target refusal replaced source state');
  assert(writes.at(-1).map === 'details' && writes.at(-1).revision === '2' && status()?.includes('Saved to file'),
    'target refusal did not retain the confirmed source revision');
  const slow = deferred();
  let readStarted = false;
  readHook = map => {
    if (map === 'overview') { readStarted = true; return slow.promise; }
  };
  row('overview', home).click();
  await until(() => readStarted, 'superseded read never started');
  row('details', detail).click();
  await arrived('details', detail);
  slow.resolve();
  await delay(120);
  assert(route() === `details/${detail}` && !document.querySelector('.lm-project-staged'), 'superseded response became visible');
  readHook = () => {};

  stage = 'A->B departure save failure attributes path strictly to source A';
  await paint('#f1f1f2');
  writeHook = () => { throw new TypeError('Failed to fetch'); };
  row('overview', home).click();
  await until(prompt, 'dirty A->B switch did not prompt before departure save');
  button('Save and open', prompt()).click();
  await until(() => error()?.includes('Failed to fetch'), 'departure save network failure was not visible');
  assert(error()?.includes('The local viewer server may be unreachable or stopped.'),
    'network fetch failure did not include local viewer server guidance');
  assert(active().querySelector('.lm-chain-file-path code')?.textContent === 'nested/details.locus-map.json',
    `A->B save failure attributed wrong file path: ${active().querySelector('.lm-chain-file-path code')?.textContent}`);
  assert(route() === `details/${detail}`, 'failed A->B departure save left diagram A');
  button('Dismiss', active().querySelector('.lm-chain-file-message')).click();
  await until(() => !error(), 'failed A->B error did not dismiss');
  writeHook = () => {};

  stage = 'reopen the active project document after a conflicting save';
  const visitCount = history.length;
  await paint('#fafafa');
  writeHook = () => { throw Object.assign(new Error('Another tab saved.'), { code: 'DOCUMENT_CHANGED' }); };
  active().querySelector('[aria-label="Save chain file"]').click();
  await until(() => error()?.includes('DOCUMENT_CHANGED'), 'save conflict was not visible');
  button('Reopen file', active()).click();
  await until(prompt, 'reopening a conflicting file bypassed the dirty draft');
  button('Stay', prompt()).click();
  await until(() => !prompt(), 'Stay did not cancel the reopen');
  assert(color() === '#fafafa' && error()?.includes('DOCUMENT_CHANGED'), 'Stay lost the draft or conflict explanation');
  button('Reopen file', active()).click();
  await until(prompt, 'reopening did not offer the departure choice again');
  button('Discard and open', prompt()).click();
  await until(() => !prompt() && !active().querySelector('[aria-label="Save chain file"]').disabled, 'fresh document is not writable');
  assert(!error() && history.length === visitCount, 'reopening did not reuse the current visit');
  writeHook = () => {};

  stage = 'select an externally rebuilt current page';
  const currentEditor = editor();
  saved.get('details').revision++;
  row('details', detail).click();
  await until(() => editor() !== currentEditor && !document.querySelector('.lm-project-staged'), 'the rebuilt active page was not reopened');
  assert(route() === `details/${detail}` && history.length === visitCount, 'refresh created another route or history visit');
  await paint('#fafafb');
  const dirtyEditor = editor();
  saved.get('details').revision++;
  row('details', detail).click();
  await until(prompt, 'refresh did not protect the unsaved edit');
  button('Stay', prompt()).click();
  await until(() => !prompt(), 'Stay did not keep the draft');
  assert(editor() === dirtyEditor && color() === '#fafafb', 'refresh lost the unsaved edit');
  row('details', detail).click();
  await until(prompt, 'second refresh did not offer a choice');
  button('Discard and open', prompt()).click();
  await until(() => editor() !== dirtyEditor && !prompt(), 'could not open the new disk revision');
  assert(history.length === visitCount && !error(), 'refresh changed history or left an error');

  stage = 'discard only the reviewed version';
  const beforeDiscard = editor(), savedColor = color(), writeCount = writes.length;
  await paint('#fbdfdc');
  const releaseRead = deferred(), startedRead = deferred();
  readHook = () => { startedRead.resolve(); return releaseRead.promise; };
  button('Discard').click();
  await startedRead.promise;
  await paint('#fefdec');
  readHook = () => {};
  releaseRead.resolve();
  await until(() => error()?.includes('draft changed while reopening'), 'late edit lost during discard');
  assert(editor() === beforeDiscard && color() === '#fefdec', 'discard lost a newer edit');
  button('Discard').click();
  await until(() => editor() !== beforeDiscard && !status()?.includes('Unsaved changes'), 'direct discard did not reopen the saved version');
  assert(!prompt() && !error() && color() === savedColor && history.length === visitCount && writes.length === writeCount,
    'discard prompted, wrote to the file, changed history or restored the wrong revision');

  stage = 'guarded manual import';
  await paint('#fafafb');
  const input = document.querySelector('input[type="file"]');
  Object.defineProperty(input, 'files', { value: [new File([blob], 'independent.locus-map.json')] });
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await until(prompt, 'manual import bypassed dirty departure');
  button('Stay', prompt()).click();
  await until(() => !prompt(), 'Stay did not close the manual import prompt');
  assert(route() === `details/${detail}` && color() === '#fafafb', 'cancelled manual import lost the source');
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await until(prompt, 'second manual import bypassed dirty departure');
  button('Discard and open', prompt()).click();
  await until(() => current()?.viewId === home && !current()?.mapId && !location.search
    && !active().querySelector('.lm-document-location'), 'manual import kept project address or Save binding');

  assert(active().querySelector('.lm-saved-link code')?.textContent === 'locus-map view FILE'
    && !active().querySelector('.lm-saved-link a'), 'manual import did not explain how to share the file');

  stage = 'discard edits in a manually imported view';
  active().querySelector('[data-target-view-id="' + middle + '"]').click();
  await until(() => current()?.viewId === middle && editor().querySelector('.excalidraw'), 'imported view missing');
  await until(() => active().querySelector('.lm-mode button:not(:disabled)'), 'imported view still loading');
  await paint('#fbdfdc');
  button('Discard').click();
  await until(() => !button('Discard') && color() !== '#fbdfdc', 'manual import did not reset');
  assert(current()?.viewId === middle && !current()?.mapId && !location.search, 'discard lost the selected imported view');

  stage = 'Back and Forward before the first project editor installs';
  root.unmount();
  const previousVisits = createProjectHistory(window, project);
  previousVisits.start();
  previousVisits.commit({ route: { map: 'overview', view: home } });
  previousVisits.commit({ route: { map: 'details', view: detail } });
  const catalogRequested = deferred();
  const catalogResponse = deferred();
  const overviewRequested = deferred();
  const overviewResponse = deferred();
  readHook = map => {
    if (map === 'overview') { overviewRequested.resolve(); return overviewResponse.promise; }
  };
  const coldClient = { ...client, readCatalog() { catalogRequested.resolve(); return catalogResponse.promise; } };
  const coldRoot = createRoot(document.getElementById('root'));
  coldRoot.render(<ProjectViewChainViewer projectClient={coldClient} />);
  await catalogRequested.promise;
  history.back();
  await until(() => route() === `overview/${home}`, 'Back did not reach the overview URL during startup');
  catalogResponse.resolve(catalog);
  await overviewRequested.promise;
  history.forward();
  await arrived('details', detail);
  overviewResponse.resolve();
  await delay(60);
  assert(current().mapId === 'details' && !document.querySelector('.lm-project-staged'), 'the obsolete overview replaced the cold detail');
  coldRoot.unmount();

  stage = 'card links, refreshed revisions and 1-row = 1-page Contents';
  const cardCatalog = { ...catalog, links: [...catalog.links, { from: { map: 'details', view: home, trigger: 'api' },
    to: { map: 'overview', view: home, node: 'api' }, targetNodeLabel: 'Old target label' }] };
  const cardClient = { ...client, readCatalog: async () => cardCatalog };
  readHook = () => {};
  writeHook = () => {};
  const nodeParam = () => new URL(location.href).searchParams.get('node');
  const locatedNode = () => !active()?.querySelector('.lm-inspector') && active()?.querySelector('.lm-located-node')?.dataset.nodeId;
  history.replaceState(null, '', rootRoute('overview', home) + '&node=actor');
  const cardRoot = createRoot(document.getElementById('root'));
  cardRoot.render(<ProjectViewChainViewer projectClient={cardClient} onReady={next => { api = next; }} />);
  await until(() => locatedNode() === 'actor', 'cold node address did not locate its card');
  assert(active().querySelector('[aria-label="Document title"]').innerText === model.title, 'cold route replaced the document title');
  assert(row('overview', home).getAttribute('aria-current') === 'page',
    'cold card route must highlight its containing page row in 1-row = 1-page Contents');
  const coldZoom = camera()[2];
  button('Fit', active()).click();
  await delay(50);
  assert(Math.abs(Math.max(.1, camera()[2] - .01) - coldZoom) < .001, 'Cold node address lost its opening margin');
  button('Inspect card', active()).click();
  await until(() => active().querySelector('.lm-inspector')?.dataset.semanticId === 'actor', 'explicit inspection lost its located card');
  active().querySelector('[aria-label="Close details"]').click();
  api.updateScene({ appState: { zoom: { value: .73 } } });
  await until(() => camera()[2] === .73, 'manual zoom did not settle');
  const renamedModel = structuredClone(model), renamedLabel = 'Renamed API';
  renamedModel.nodes.find(node => node.id === 'api').label = renamedLabel;
  const renamed = await generateInstallation(renamedModel, chain, {});
  saved.get('overview').bundle = JSON.parse(await (await exportChainBundleBlob({ model: renamedModel, chain, scenes: renamed.scenes, assets: renamed.assets })).text());
  renamed.dispose();
  saved.get('overview').revision++;
  row('overview', home).click();
  await until(() => !nodeParam() && !locatedNode(), 'new file revision did not commit active page route');
  assert(Math.abs(camera()[2] - .73) < .001, 'new file revision reset the reader zoom');
  history.back();
  await until(() => nodeParam() === 'actor' && locatedNode() === 'actor', 'Back lost the previous card address');
  const heldState = history.state;
  button('Inspect card', active()).click();
  await until(() => active().querySelector('.lm-inspector')?.dataset.semanticId === 'actor', 'previous card was not open');
  const heldCard = active().querySelector('.lm-inspector'), heldCamera = camera();
  readHook = () => history.replaceState(null, '', location.href);
  row('overview', home).click();
  await until(() => error()?.includes('browser address changed'), 'an unowned history entry accepted a same-canvas visit');
  assert(active().querySelector('.lm-inspector') === heldCard && JSON.stringify(camera()) === JSON.stringify(heldCamera)
    && nodeParam() === 'actor', 'refused navigation mutated the active editor');
  history.replaceState(heldState, '', location.href);
  readHook = () => {};
  active().querySelector('[aria-label="Close details"]').click();
  assert(!active().querySelector('.lm-chain-file-path'),
    'browser history error must stay pathless rather than showing a file path');
  button('Dismiss', active().querySelector('.lm-chain-file-message')).click();
  await paint('#fafafb');
  row('details', home).click();
  await until(prompt, 'label check did not protect the dirty source');
  button('Discard and open', prompt()).click();
  await arrived('details', home);
  assert(active().querySelector('.lm-return-source').getAttribute('aria-label').includes(renamedLabel), 'return kept the source label from the old revision');
  await until(() => active().querySelector(`.lm-drilldown button[aria-label*="${renamedLabel}"]`),
    'next action kept the target label from the old revision');
  cardRoot.unmount();

  const firstMap = 'workspace-components/workspace-components.locus-map.json';
  const parentArchMap = 'system-architecture/system-architecture.locus-map.json';
  const secondMap = 'system-architecture/draw/draw.locus-map.json';
  const library = {
    ...catalog, library: { name: 'test library project', path: '/fixture/library', folder: 'library', zedAvailable: true, fileManagerAvailable: true, fileManagerName: 'Finder' },
    workspace: { sourceDeclared: true, name: 'source', projectPath: '/fixture/source', projectAvailable: true, zedAvailable: true, fileManagerAvailable: true, fileManagerName: 'Finder' },
    entry: { map: firstMap, view: home },
    documents: [
      { ...catalog.documents[0], id: firstMap, relativePath: firstMap, title: 'Workspace Components' },
      { ...catalog.documents[1], id: parentArchMap, relativePath: parentArchMap, title: 'System Architecture', views: [catalog.documents[1].views[0]] },
      { ...catalog.documents[1], id: secondMap, relativePath: secondMap, title: 'Draw Architecture' },
    ],
    links: [],
  };
  const openedInZed = [];
  const revealedInFileManager = [];
  let releasePendingZed = null;
  const libraryClient = {
    ...client, readCatalog: async () => library,
    openInEditor: async map => {
      openedInZed.push(map);
      if (releasePendingZed) {
        const wait = releasePendingZed;
        releasePendingZed = null;
        await wait;
      }
    },
    revealInFileManager: async map => { revealedInFileManager.push(map); },
    document: map => ({ read: async () => ({ path: map, documentPath: '/fixture/library/' + map, revision: '1', readOnly: true, bundle }) }),
  };
  history.replaceState(null, '', `?project=${project}`);
  stage = 'declared inputs change while an ordinary project diagram stays open';
  const observationRoot = createRoot(document.getElementById('root'));
  let observedInputs = { status: 'unchanged-since-open' }, inputReads = 0;
  const inputWorkspace = {
    list: async () => [{ id: project, name: 'Library', inputMaps: [firstMap] }],
    client: () => libraryClient,
    readMapInputs: async (owner, map) => {
      assert(owner === project && map === firstMap, 'Input notice requested a different diagram');
      inputReads++;
      return observedInputs;
    },
  };
  observationRoot.render(<main className="lm-app"><div className="lm-stage">
    <ProjectViewChainViewer projectClient={libraryClient} workspace={inputWorkspace} />
  </div></main>);
  await arrived(firstMap, home);
  await until(() => inputReads > 0, 'Configured map inputs were not checked on open');
  const openedEditor = editor();
  observedInputs = { status: 'changed', sinceBuild: true, inputs: ['diagram.mjs'] };
  window.dispatchEvent(new Event('focus'));
  await until(() => document.querySelector('.lm-map-input-notice')?.textContent.includes('diagram.mjs'), 'The visible map did not report its edited source');
  assert(editor() === openedEditor && route() === firstMap + '/' + home, 'An input warning replaced the open editor or route');
  observationRoot.unmount();
  history.replaceState(null, '', `?project=${project}`);
  const shortRail = document.createElement('style');
  shortRail.textContent = '.lm-project-navigation nav { flex: none; height: 85px; }';
  document.head.append(shortRail);
  const libraryRoot = createRoot(document.getElementById('root'));
  libraryRoot.render(<main className="lm-app"><div className="lm-stage">
    <ProjectViewChainViewer projectClient={libraryClient} />
  </div></main>);
  await arrived(firstMap, home);
  const group = name => [...active().querySelectorAll('.lm-library-group')].find(item => item.querySelector('.lm-section-location')?.textContent.endsWith(name) || item.querySelector('[data-target-map-id]')?.dataset.targetMapId.startsWith(name + '/'))?.querySelector('.lm-library-group-toggle');
  const textX = control => control.querySelector('strong').getBoundingClientRect().left;
  assert(textX(row(firstMap, middle)) > textX(row(firstMap, home)), 'child title started before the root title');
  assert(group('workspace-components').closest('.lm-library-group').contains(row(firstMap, middle)), 'a view must be grouped under its map folder');
  const locationStrip = active().querySelector('.lm-document-location');
  const locations = locationStrip.querySelector('.lm-project-location');
  const locationLabels = [...locations.querySelectorAll('.lm-location-name')];
  const projectItem = active().querySelector('[data-editor-action="project"]');
  const documentItem = locations.querySelector('[data-editor-action="document"]');
  const editorButtons = [...locations.querySelectorAll('button')];
  const canvasTop = editor().getBoundingClientRect().top;
  await until(() => locations.offsetWidth > 0, 'file locations did not open');
  assert(locationStrip.parentElement.previousElementSibling?.getAttribute('aria-label') === 'Contents'
    && projectItem.closest('.lm-project-location').nextElementSibling?.querySelector('h2')?.textContent === 'library/',
    'the named root must precede the tree and the current file must follow it');
  assert(projectItem.querySelector('.lm-location-name').textContent === 'test library project'
    && documentItem.querySelector('.lm-location-name').textContent === 'library/' + firstMap,
    'an external file must show its library folder without a host prefix');
  assert(locationLabels.every(label => !label.closest('button')), 'location labels must not be clickable buttons');
  assert(!locationStrip.innerText.includes('/fixture/'), 'the host prefix does not belong in Contents');
  assert(projectItem.querySelector('[data-path-action="copy"]') && projectItem.querySelector('[data-path-action="reveal"]') && projectItem.querySelector('[data-path-action="editor"]'),
    'project location needs copy, file manager, and Zed action icons');
  assert(documentItem.querySelector('[data-path-action="copy"]') && documentItem.querySelector('[data-path-action="reveal"]') && documentItem.querySelector('[data-path-action="editor"]'),
    'document location needs copy, file manager, and Zed action icons');
  assert(editorButtons.every(control => control.getAttribute('aria-label').includes(control.closest('[data-editor-action]').querySelector('.lm-location-name').textContent)),
    'accessible action names must include their visible labels');
  const fileTools = active().querySelector('.lm-chain-actions');
  const sharing = fileTools.querySelector('.lm-saved-link');
  sharing.querySelector('summary').click();
  assert(fileTools.querySelector('[role="status"]').textContent === 'Read-only' && sharing.open
    && new URL(sharing.querySelector('a').href).searchParams.get('map') === firstMap, 'file actions lost read-only state or the saved address');
  sharing.querySelector('summary').click();
  locations.style.width = '150px';
  const icons = editorButtons.map(control => control.querySelector('svg').getBoundingClientRect());
  const buttonRects = editorButtons.map(control => control.getBoundingClientRect());
  const overlaps = (a, b) => a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5;
  assert(buttonRects.every((rect, i) => buttonRects.every((other, j) => i === j || !overlaps(rect, other))),
    'narrow location action buttons must never overlap');
  assert(icons.every(icon => icon.width > 0 && icon.right <= locations.getBoundingClientRect().right + 1)
    && locationLabels.every(label => label.getBoundingClientRect().height < 20)
    && locations.scrollWidth <= locations.clientWidth + 1
    && editor().getBoundingClientRect().top === canvasTop,
    'narrow Contents must keep paths and actions in one line without shifting the canvas');
  const docZed = documentItem.querySelector('[data-path-action="editor"]');
  const docReveal = documentItem.querySelector('[data-path-action="reveal"]');
  const projectZed = projectItem.querySelector('[data-path-action="editor"]');
  assert(docZed.title.includes('library/' + firstMap), 'document action must identify its library path');
  assert(projectItem.querySelector('.lm-location-name').title === '/fixture/source', 'project folder path was lost');
  locations.style.removeProperty('width');
  projectItem.querySelector('[data-path-action="editor"]').click();
  await until(() => openedInZed.length === 1, 'project Zed call did not fire');
  // While a host action is in flight, both Zed and Reveal on that row disable and reject duplicate clicks.
  let resolveSlowZed;
  releasePendingZed = new Promise(resolve => { resolveSlowZed = resolve; });
  docZed.click();
  await until(() => docZed.getAttribute('aria-disabled') === 'true' && docReveal.getAttribute('aria-disabled') === 'true',
    'pending host action must disable all host buttons on the row');
  docZed.click();
  docReveal.click();
  assert(openedInZed.length === 2 && revealedInFileManager.length === 0, 'duplicate clicks fired while host action was pending');
  resolveSlowZed();
  await until(() => !docZed.hasAttribute('aria-disabled') && !docReveal.hasAttribute('aria-disabled'),
    'host action buttons did not re-enable after promise settled');
  projectItem.querySelector('[data-path-action="reveal"]').click();
  docReveal.click();
  await until(() => revealedInFileManager.length === 2, 'reveal calls did not complete');
  let copiedPath;
  const origClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => { copiedPath = text; } } });
  try {
    const docCopy = documentItem.querySelector('[data-path-action="copy"]');
    docCopy.focus();
    docCopy.click();
    await until(() => docCopy.title === 'Copied', 'copy feedback did not appear');
    assert(copiedPath === '/fixture/library/' + firstMap, 'local copy must return the complete host path');
    await until(() => docCopy.title.startsWith('Copy full path'), 'copy feedback did not clear');
  } finally {
    if (origClipboard) Object.defineProperty(navigator, 'clipboard', origClipboard);
    else delete navigator.clipboard;
  }
  group('workspace-components').click();
  await until(() => group('workspace-components').getAttribute('aria-expanded') === 'false' && row(firstMap, home) && !row(firstMap, middle),
    'collapsed group still shows views');
  // Expand nested Draw Architecture branch under System Architecture, then open its middle view.
  const drawToggle = row(secondMap, home).closest('.lm-tree-row').querySelector('.lm-library-group-toggle');
  if (drawToggle.getAttribute('aria-expanded') === 'false') drawToggle.click();
  await until(() => Boolean(row(secondMap, middle)), 'expanding Draw Architecture did not reveal its subviews');
  row(secondMap, middle).click();
  await arrived(secondMap, middle);
  await until(() => active().querySelector('[data-editor-action="document"]')?.offsetWidth > 0, 'missing files for next document');
  const fileZedButton = active().querySelector('[data-editor-action="document"] [data-path-action="editor"]');
  assert(fileZedButton.title.includes('library/' + secondMap),
    'file action retained the previous page path');
  const currentRow = row(secondMap, middle);
  const viewport = currentRow.closest('nav').getBoundingClientRect();
  const bounds = currentRow.getBoundingClientRect();
  assert(currentRow.getAttribute('aria-current') === 'page' && bounds.top >= viewport.top - 1 && bounds.bottom <= viewport.bottom + 1,
    'a committed deep destination must be visibly selected in the new editor slot');
  group('system-architecture').click();
  await until(() => group('system-architecture').closest('.lm-tree-row').hasAttribute('data-active-branch'), 'collapsed active branch lacks a marker');
  group('system-architecture').click();
  assert(group('workspace-components').getAttribute('aria-expanded') === 'false', 'navigation reset the collapsed group');
  active().querySelector('[data-editor-action="document"] [data-path-action="editor"]').click();
  active().querySelector('[data-editor-action="document"] [data-path-action="reveal"]').click();
  assert(openedInZed.length === 3 && openedInZed[0] === undefined && openedInZed[1] === firstMap
    && openedInZed[2] === secondMap, 'Zed actions did not follow the committed document');
  assert(revealedInFileManager.length === 3 && revealedInFileManager[0] === undefined && revealedInFileManager[1] === firstMap
    && revealedInFileManager[2] === secondMap, 'File manager actions did not follow the committed document');
  // Cold visit to a valid card beneath nested real parent pages must auto-expand ancestors
  // and keep nested indentation visible even at minimum rail width.
  libraryRoot.unmount();
  history.replaceState(null, '', rootRoute(secondMap, detail) + '&node=actor');
  const deepRoot = createRoot(document.getElementById('root'));
  deepRoot.render(<ProjectViewChainViewer projectClient={libraryClient} />);
  await until(() => active()?.querySelector('.lm-located-node')?.dataset.nodeId === 'actor'
    && row(secondMap, detail)?.getAttribute('aria-current') === 'page', 'unlisted card did not reveal its containing page');
  active().querySelector('[role="separator"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }));
  await until(() => active().querySelector('aside').offsetWidth === 160, 'could not reach minimum width');
  const nestedRows = [row(parentArchMap, home), row(secondMap, home), row(secondMap, detail)];
  assert(nestedRows.every((el, index) => index === 0 || textX(el) > textX(nestedRows[index - 1])),
    'nested real pages lost their indent at minimum width');
  assert(row(secondMap, detail).getBoundingClientRect().bottom <= row(secondMap, detail).closest('nav').getBoundingClientRect().bottom + 1,
    'unlisted card containing page is below the rail');
  deepRoot.unmount();
  history.replaceState(null, '', rootRoute('unknown-map', home));
  const failedRoot = createRoot(document.getElementById('root'));
  failedRoot.render(<ProjectViewChainViewer projectClient={libraryClient} />);
  await until(() => (document.querySelector('.lm-missing-screen[data-missing-map="unknown-map"]') || error()) && document.querySelector('[data-editor-action="project"]'), 'missing workspace when initial route fails');
  assert(!document.querySelector('[data-editor-action="document"]'), 'missing document must not be offered when no document is active');
  document.querySelector('[data-editor-action="project"] [data-path-action="editor"]').click();
  document.querySelector('[data-editor-action="project"] [data-path-action="reveal"]').click();
  assert(openedInZed.length === 4 && openedInZed[3] === undefined, 'could not open the project without an active document');
  assert(revealedInFileManager.length === 4 && revealedInFileManager[3] === undefined, 'could not reveal the project without an active document');
  failedRoot.unmount();
  shortRail.remove();

  stage = 'project write lock banner and guarded retry';
  await checkWriteLockRetry({ catalog, bundle });

  await post('/__project-fixture', { catalog, bundle });
  sessionStorage.setItem(phaseKey, 'write-launch');
  location.assign('/' + rootRoute('overview', home) + '#write=regression-token');
}

async function runReload() {
  const save = () => active()?.querySelector('[aria-label="Save chain file"]');
  switch (sessionStorage.getItem(phaseKey)) {
    case 'write-launch':
      stage = 'production entry consumes the write key';
      await arrived('overview', home);
      assert(!location.hash && !save().disabled, 'writable launch failed to consume the key into memory');
      row('details', detail).click();
      await arrived('details', detail);
      assert(!save().disabled, 'the opened detail did not inherit the launch right');
      const share = new URL(active().querySelector('.lm-saved-link a').href);
      assert(share.search === rootRoute('details', detail) && !share.hash, 'saved link does not identify the public active view');
      sessionStorage.setItem(phaseKey, 'read-only-reload');
      location.reload();
      break;
    case 'read-only-reload':
      stage = 'clean production reload and pre-reload Back/Forward';
      await arrived('details', detail);
      assert(performance.getEntriesByType('navigation')[0].type === 'reload', 'the detail did not perform a document reload');
      assert(save().disabled && status() === 'Read-only', 'reload retained a write right');
      sessionStorage.setItem(phaseKey, 'back-after-reload');
      history.back();
      await backAfterReload();
      break;
    case 'back-after-reload':
      await backAfterReload();
      break;
    case 'forward-after-reload':
      await forwardAfterReload();
      break;
    default: throw new Error('Missing browser history test phase.');
  }

  async function backAfterReload() {
    await arrived('overview', home);
    assert(save().disabled, 'a pre-reload Back entry recovered the old write right');
    sessionStorage.setItem(phaseKey, 'forward-after-reload');
    history.forward();
    await forwardAfterReload();
  }

  async function forwardAfterReload() {
    await arrived('details', detail);
    assert(save().disabled && !location.hash, 'Forward recovered the old write capability');
    sessionStorage.removeItem(phaseKey);
    await post('/__project-result', { ok: true });
  }
}

try { await (location.pathname === '/' ? runReload() : runViewer()); }
catch (error) { await post('/__project-result', { ok: false, stage, message: error.stack || error.message }); }
