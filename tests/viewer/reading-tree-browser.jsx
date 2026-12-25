import React from 'react';
import { newElementWith, sceneCoordsToViewportCoords } from '@excalidraw/excalidraw';
import { createRoot } from 'react-dom/client';
import { ProjectViewChainViewer } from '../../src/viewer/ProjectViewChainViewer.jsx';
import { ViewChainViewer } from '../../src/viewer/ViewChainViewer.jsx';
import { generateInstallation } from '../../src/viewer/chainInstallation.js';
import { createChainBundle, loadChainBundle } from '../../src/bundle/chain.js';

let hb = 0; setInterval(() => hb++, 100); const errors = []; const origErr = console.error; console.error = (...a) => { errors.push(a.map(String).join(' ').slice(0, 300)); origErr(...a); }; window.addEventListener('error', e => errors.push(String(e.message)));
const output = document.querySelector('#result'), root = createRoot(document.querySelector('#root'));
const mode = name => [...document.querySelectorAll('.lm-mode button')].find(b => b.textContent === name);
const item = (api, id) => api.getSceneElements().find(el => el.id === id);
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const wait = async (test, message) => {
  const deadline = performance.now() + 15000;
  while (!test()) {
    if (performance.now() > deadline) throw new Error(message);
    await new Promise(resolve => setTimeout(resolve, 20));
  }
};
try {
  const { model, chain } = await (await fetch('/__garden-tree')).json();
  const installation = await generateInstallation(model, chain, {});
  const original = await createChainBundle({ model, chain, scenes: installation.scenes });
  installation.dispose();
  let api, saved, revision = 1;
  const client = { canWrite: true,
    read: async () => ({bundle: saved ?? original, revision: String(revision), path: 'garden.locus-map.json'}),
    save: async ({text}) => { saved = JSON.parse(text); return {revision: String(++revision)}; },
  };
  root.render(<ViewChainViewer documentClient={client} onReady={editor => { api = editor; }} />);
  const fold = () => document.querySelector('button[aria-label="Collapse Beds"]');
  const cardId = 'lm:node:beds:shape', leafId = 'lm:node:herbs:shape';
  await wait(() => api && item(api, cardId) && !mode('Edit').disabled, 'Missing tree');
  const branch = item(api, cardId);
  function centerBranch(zoom) {
    const {width, height} = api.getAppState();
    api.updateScene({appState: {zoom: {value: zoom}, scrollX: width / (2 * zoom) - branch.x - branch.width / 2,
      scrollY: height / (2 * zoom) - branch.y - branch.height / 2}});
  }
  centerBranch(0.28);
  await wait(() => api.getAppState().zoom.value === 0.28 && !document.querySelector('.lm-tree-fold'), 'Fit-sized markers remained at overview zoom');
  // The marker is a round chevron clamp(20 * zoom, 14, 24) px wide with a constant 28 px click target.
  const centre = rect => ({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 });
  for (const [zoom, size] of [[0.5, 14], [0.68, 14], [1, 20], [2, 24]]) {
    centerBranch(zoom);
    await wait(() => fold()?.firstElementChild?.getBoundingClientRect().width === size, 'Unexpected marker size at ' + zoom);
    assert(fold().getBoundingClientRect().width === 28 && fold().getBoundingClientRect().height === 28, 'The click target is not 28 px at ' + zoom);
    assert(!/[−+]/.test(fold().textContent) && fold().querySelector('svg.lm-tree-fold-icon'), 'The fold marker must be a chevron icon');
    // The port is 18 scene units beyond the right edge, centred on the card's middle.
    const state = api.getAppState(), stage = document.querySelector('.lm-viewer-stage').getBoundingClientRect();
    const port = sceneCoordsToViewportCoords({ sceneX: branch.x + branch.width + 18, sceneY: branch.y + branch.height / 2 }, state);
    const chip = centre(fold().firstElementChild.getBoundingClientRect());
    assert(Math.abs(chip.x - port.x) < 1 && Math.abs(chip.y - port.y) < 1, 'The marker is not centred on the 18 unit port at ' + zoom);
    const cardRight = sceneCoordsToViewportCoords({ sceneX: branch.x + branch.width, sceneY: branch.y }, state).x;
    // The gap is 18 * zoom - radius: 8 px at 100% and never negative while the marker is shown.
    assert(fold().firstElementChild.getBoundingClientRect().left - cardRight >= (zoom >= 1 ? 7.5 : 1.5), 'The marker overlaps the card at ' + zoom);
  }
  centerBranch(0.68);
  await wait(() => fold()?.firstElementChild?.getBoundingClientRect().width === 14, 'Reading zoom did not restore the marker');
  assert(fold().dataset.direction === 'left', 'An expanded right-side branch must point back at its card');
  // View controls form one translucent column at the top left, clear of the bottom dock.
  const column = document.querySelector('.lm-viewer-stage > .lm-camera'), stageBox = document.querySelector('.lm-viewer-stage').getBoundingClientRect();
  const columnBox = column.getBoundingClientRect(), dockBox = document.querySelector('.lm-map-controls').getBoundingClientRect();
  const nativeMenu = document.querySelector('.lm-viewer-stage .main-menu-trigger')?.getBoundingClientRect();
  assert(columnBox.left - stageBox.left <= 16 && (nativeMenu ? columnBox.top >= nativeMenu.bottom : columnBox.top - stageBox.top <= 16), 'View controls are not at the top left, clear of the native menu');
  assert(columnBox.bottom <= dockBox.top || columnBox.right <= dockBox.left, 'View controls overlap the minimap dock');
  assert(getComputedStyle(column).opacity === '0.85', 'View controls must rest at 0.85 opacity');
  const stack = [...column.children].map(child => child.getBoundingClientRect());
  assert(stack.every((box, index) => index === 0 || box.top >= stack[index - 1].bottom - 1), 'View controls are not stacked vertically');
  const zoomIn = column.querySelector('[aria-label="Zoom in"]').getBoundingClientRect(), zoomOut = column.querySelector('[aria-label="Zoom out"]').getBoundingClientRect();
  assert(zoomIn.bottom <= zoomOut.top && column.querySelector('output[aria-label="Current zoom"]'), 'Zoom in must sit above zoom out');
  const oldPosition = () => { const {x,y} = item(api,cardId); return [x,y]; };
  const camera = () => { const s = api.getAppState(); return [s.scrollX,s.scrollY,s.zoom.value]; };
  const before = JSON.stringify([oldPosition(),camera()]);
  fold().focus(); fold().click();
  await wait(() => !item(api,leafId), 'Folding left descendants on the canvas');
  assert(JSON.stringify([oldPosition(),camera()]) === before, 'Anchor or camera moved');
  assert(document.activeElement?.getAttribute('aria-expanded') === 'false', 'Fold lost keyboard focus');
  assert(document.activeElement.dataset.direction === 'right' && document.activeElement.getAttribute('aria-label') === 'Expand Beds', 'A collapsed branch must point at its hidden children');
  document.querySelector('[aria-label="Save chain file"]').click();
  await wait(() => saved, 'Save did not complete');
  const read = async () => loadChainBundle(JSON.stringify(saved));
  const loaded = await read();
  const elements = bundle => bundle.scenes[chain.rootViewId].elements;
  assert(elements(loaded).some(e => e.id === leafId), 'Hidden leaf was absent after reopen');
  mode('Edit').click();
  await wait(() => item(api,leafId), 'Edit did not restore the full drawing');
  const prompt = () => document.querySelector('.lm-edit-prompt');
  assert(!prompt(), 'Folding or zoom created a false edit');
  assert(!document.querySelector('.lm-fold-all') && !document.querySelector('.lm-viewer-stage > .lm-camera'), 'Edit mode must keep framing in the bottom dock without tree controls');
  assert(document.querySelector('.lm-map-controls .lm-camera [aria-label="Zoom in"]'), 'Edit mode lost the framing controls');
  const fullScene = structuredClone(api.getSceneElements());
  const name = fullScene.find(el => el.customData?.locusMap?.semanticId === 'herbs' && el.customData.locusMap.role === 'name');
  const revise = api.getSceneElements().map(el => el.id === name.id
    ? newElementWith(el, { text: 'Fresh herbs', originalText: 'Fresh herbs', x: el.x + 24 }) : el);
  api.updateScene({ elements: revise });
  await wait(prompt, 'Missing unsaved edits control');
  assert(!prompt().open && prompt().closest('.lm-chain-header'), 'Expected a collapsed prompt in the header');
  prompt().querySelector('summary').click();
  const preview = () => prompt()?.querySelector('textarea')?.value;
  await wait(() => preview()?.includes('Fresh herbs'), 'The changed label did not reach the prompt');
  assert(preview().includes('garden.locus-map.json') && preview().includes('24'), 'Missing target or exact displacement');
  assert(prompt().querySelector('.lm-drift') && !document.querySelector('.lm-viewer-stage .lm-drift'), 'Drift should appear in the header disclosure');
  let copied;
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => { copied = text; } } });
  prompt().querySelector('button').click();
  await wait(() => copied && prompt().textContent.includes('Prompt copied.'), 'Copy did not confirm success');
  assert(copied === preview() && item(api, name.id).text === 'Fresh herbs', 'Copy changed the draft or copied stale text');
  api.updateScene({ elements: fullScene });
  await wait(() => !prompt(), 'Reverting edits did not clear the proposal');
  const old = item(api,leafId);
  api.updateScene({elements: api.getSceneElementsIncludingDeleted().map(el => el.id === leafId ? {...el, roughness: 1} : el)});
  mode('View').click();
  await wait(fold, 'View did not return after a full-scene edit');
  fold().click(); await wait(() => !item(api,leafId),'Second fold failed');
  saved = null; document.querySelector('[aria-label="Save chain file"]').click();
  await wait(() => saved, 'Edited save did not complete');
  const edited = elements(await read()).find(e => e.id === old.id);
  assert(edited.roughness === 1, 'Save lost the edit of a hidden card');
  await wait(() => !prompt(), 'Saving did not clear the indicator');
  const savedEditor = api, savedRevision = revision;
  mode('Edit').click();
  await wait(() => item(api, leafId), 'Edit did not restore the saved drawing');
  api.updateScene({ elements: fullScene });
  await wait(prompt, 'Missing status after returning to the opening layout');
  prompt().querySelector('summary').click();
  await wait(() => preview()?.includes('differs from the latest save'), 'The prompt did not explain the unsaved revert');
  api.updateScene({ elements: api.getSceneElementsIncludingDeleted().map(el => el.id === name.id
    ? newElementWith(el, { text: 'Discard me', originalText: 'Discard me' }) : el) });
  await wait(() => preview()?.includes('Discard me'), 'The second edit did not reach the prompt');
  document.querySelector('.lm-discard').click();
  await wait(() => api !== savedEditor && !prompt() && !mode('Edit')?.disabled, 'Discard failed to reopen the saved document');
  mode('Edit').click();
  await wait(() => item(api, leafId), 'Discard lost the saved drawing');
  assert(revision === savedRevision && item(api, leafId).roughness === 1 && item(api, name.id).text === name.text,
    'Discard wrote to disk, lost an earlier save or retained draft text');
  const entry = { map: 'garden', view: chain.rootViewId };
  history.replaceState(null, '', '?project=garden&map=garden&view=' + entry.view + '&node=herbs');
  const projectClient = { id: 'garden', canWrite: false, document: () => client, readCatalog: async () => ({
    project: 'garden', entry, links: [], documents: [{ id: 'garden', modelId: model.id, title: model.title, status: 'available',
      views: chain.views.map(view => ({ id: view.id, title: view.title, family: view.family, depth: 0 })) }],
  }) };
  root.render(<ProjectViewChainViewer projectClient={projectClient} onReady={editor => { api = editor; }} />);
  const inspectLeaf = () => [...document.querySelectorAll('.lm-route-context button')].find(b => b.textContent === 'Inspect card');
  await wait(() => inspectLeaf() && !inspectLeaf().disabled, 'Project did not locate the garden leaf');
  centerBranch(.68);
  await wait(fold, 'Project did not show fold control');
  fold().click();
  await wait(() => !item(api, leafId) && !document.querySelector('.lm-highlights'), 'A folded leaf kept its neighbours highlighted');
  inspectLeaf().click();
  await wait(() => item(api, leafId) && document.querySelector('.lm-inspector')?.dataset.semanticId === 'herbs', 'Explicit inspection did not reveal the folded leaf');
  // Verify two-sided draw-scene-v1 roadmap tree folding, directional handles, count pills, and opposite-side stability.
  const roadmapBundle = await (await fetch('/__roadmap-bundle')).json();
  let roadmapApi;
  const roadmapClient = { canWrite: false, read: async () => ({ bundle: roadmapBundle, revision: '1', path: 'capabilities-roadmap.locus-map.json' }) };
  root.render(<ViewChainViewer documentClient={roadmapClient} onReady={editor => { roadmapApi = editor; }} />);
  const verifyBtn = () => document.querySelector('button[aria-label="Collapse Verification"], button[aria-label="Expand Verification"]');
  const inspectBtn = () => document.querySelector('button[aria-label="Collapse Inspector"]');
  const rootBtn = () => document.querySelector('button[aria-label="Collapse Locus Map"]');
  const bySemantic = id => roadmapApi?.getSceneElements().find(el => el.customData?.locusMap?.kind === 'node' && el.customData.locusMap.semanticId === id && el.customData.locusMap.role === 'shape');
  await wait(() => roadmapApi && verifyBtn() && inspectBtn() && rootBtn() && bySemantic('route-detours'), 'Roadmap tree fold controls did not render');
  assert(verifyBtn().dataset.side === 'left' && inspectBtn().dataset.side === 'right' && rootBtn().dataset.side === 'bottom', 'Unexpected roadmap handle sides');
  const beforeVerify = JSON.stringify([bySemantic('verification').x, bySemantic('verification').y, bySemantic('inspector').x, bySemantic('inspector').y]);
  verifyBtn().click();
  await wait(() => !bySemantic('route-detours') && verifyBtn().getAttribute('aria-expanded') === 'false', 'Roadmap branch did not collapse');
  assert(verifyBtn().querySelector('.lm-tree-fold-count')?.textContent === '6', 'Collapsed roadmap pill did not report hidden descendant count');
  assert(JSON.stringify([bySemantic('verification').x, bySemantic('verification').y, bySemantic('inspector').x, bySemantic('inspector').y]) === beforeVerify, 'Roadmap anchor or opposite side moved on fold');
  verifyBtn().click();
  await wait(() => bySemantic('route-detours') && verifyBtn().getAttribute('aria-expanded') === 'true', 'Roadmap branch did not re-expand');
  // Collapse all folds every nested branch, keeps the root and its first level, and expand all reverses it.
  const foldAll = () => document.querySelector('.lm-camera .lm-fold-all');
  assert(foldAll().getAttribute('aria-label') === 'Collapse all branches', 'A fully open tree must offer Collapse all');
  const folded = id => document.querySelector(`button[aria-label="Expand ${id}"]`);
  foldAll().focus(); foldAll().click();
  await wait(() => !bySemantic('route-detours') && !bySemantic('verification') && folded('Author & Build') && folded('Explore & Edit'), 'Collapse all did not fold the tree');
  assert(bySemantic('author-build') && bySemantic('explore-edit') && rootBtn().getAttribute('aria-expanded') === 'true', 'Collapse all must keep the root and its first level');
  assert(!document.querySelector('.lm-tree-fold[aria-label^="Collapse "]:not([aria-label="Collapse Locus Map"])'), 'Every first-level branch must be folded');
  assert(foldAll().getAttribute('aria-label') === 'Expand all branches' && document.activeElement === foldAll(), 'Collapse all lost its toggle label or focus');
  folded('Author & Build').click();
  await wait(() => bySemantic('sources') && !bySemantic('js-modules') && foldAll().getAttribute('aria-label') === 'Expand all branches', 'A branch opened after fold all must show its children folded');
  foldAll().click();
  await wait(() => bySemantic('route-detours') && verifyBtn().getAttribute('aria-expanded') === 'true', 'Expand all did not reopen the tree');
  assert(foldAll().getAttribute('aria-label') === 'Collapse all branches' && document.activeElement === foldAll(), 'Expand all lost its toggle label or focus');
  output.textContent = JSON.stringify({ok: true, markerSizing: true, anchorStable: true, fullSave: true, editOfHiddenLeaf: true, copiedDraftDelta: true, roadmapTwoSided: true});
} catch (error) {
  output.textContent = JSON.stringify({ok: false, error: error.stack ?? String(error)});
}
