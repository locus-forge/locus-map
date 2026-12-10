import React from 'react';
import { createRoot } from 'react-dom/client';
import { ViewChainViewer } from '../../src/viewer/ViewChainViewer.jsx';
import { ProjectViewChainViewer } from '../../src/viewer/ProjectViewChainViewer.jsx';
import { generateInstallation } from '../../src/viewer/chainInstallation.js';
import { createChainBundle } from '../../src/bundle/chain.js';

const root = createRoot(document.querySelector('#root'));
const find = selector => document.querySelector(selector);
const button = (selector, text) => [...document.querySelectorAll(selector)].find(el => el.textContent.trim() === text);
const assert = (ok, reason) => { if (!ok) throw new Error(reason); };
async function until(test, message) {
  const end = performance.now() + 12_000;
  while (!test()) {
    if (performance.now() > end) throw new Error(message);
    await new Promise(resolve => setTimeout(resolve, 20));
  }
}

async function check() {
  const { model, chain } = await (await fetch('/__garden-tree')).json();
  const herb = model.nodes.find(node => node.id === 'herbs');
  Object.assign(herb, { body: '## Notes\n\n**Spacing** $x^2$', bodyFormat: 'commonmark-v1' });
  model.reading = { files: { guide: { kind: 'markdown', name: 'guide.md', sourcePath: 'guide.md', text: '# Growing guide', images: {} } },
    items: { herbs: ['guide'], flowers: ['guide'] } };
  chain.views[0].readingTable = {
    columns: [{ id: 'plant', label: 'Plant' }, { id: 'count', label: 'Count', align: 'right' }],
    filters: { options: [{ id: 'late', label: 'Late' }] },
    rows: [{ nodeId: 'flowers', cells: { plant: 'Asters', count: '2' }, filter: 'late' },
      { nodeId: 'herbs', cells: { plant: { text: 'Mint', subtext: 'Potted', tone: 'info' } }, dividerBefore: true }],
  };
  const narrow = new URL(location.href).searchParams.has('narrow');
  if (narrow) {
    for (const node of model.nodes) node.technical.language = 'ru';
    chain.views[0].readingTable.defaultMode = 'canvas';
  }
  const prepared = await generateInstallation(model, chain, {});
  const bundle = await createChainBundle({ model, chain, scenes: prepared.scenes });
  prepared.dispose();
  const client = { read: async () => ({ bundle, revision: '1', path: 'garden.locus-map.json' }) };
  let api;
  root.render(<ViewChainViewer documentClient={client} onReady={installed => { api = installed; }} />);
  const toggle = label => button('.lm-reading-mode button', label);
  const card = () => find('.lm-docked-inspector');
  const row = label => find('tbody button[title="' + label + '"]');
  const leaf = () => api?.getSceneElements().find(el => el.id === 'lm:node:herbs:shape');
  if (narrow) {
    await until(() => api && toggle('Связи')?.getAttribute('aria-pressed') === 'true', 'Russian diagram default missing');
    toggle('Таблица').click();
    row('Herbs').click();
    await until(() => card()?.dataset.semanticId === 'herbs', 'Narrow docked Inspector missing');
    assert(button('.lm-docked-inspector header button', 'Показать связи ↘'), 'Russian bridge label missing');
    assert(card().getBoundingClientRect().top >= find('.lm-reading-index').getBoundingClientRect().bottom - 1,
      'Narrow viewport did not stack the Inspector below the table');
    return;
  }
  await until(() => api && toggle('Table')?.getAttribute('aria-pressed') === 'true', 'Table did not open by default');
  assert(find('.lm-chain-canvas').inert && find('tbody tr[data-divider] [data-tone=info]'), 'Missing hidden canvas, divider or tone');
  row('Flowers').focus();
  row('Flowers').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await until(() => card()?.dataset.semanticId === 'flowers', 'Enter did not open the focused row');
  row('Flowers').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  await until(() => card()?.dataset.semanticId === 'herbs', 'Arrow key did not select the next row');
  assert(card().getBoundingClientRect().left >= find('.lm-reading-index').getBoundingClientRect().right - 1,
    'Wide viewport did not dock the Inspector on the right');
  assert(document.activeElement === row('Herbs'), 'Keyboard focus left the table');
  assert(card().querySelector('.katex') && card().querySelector('strong') && card().querySelector('[aria-label="Open in Zed"]')
    && card().textContent.includes('Growing guide'), 'Docked note, math or reading file missing');
  const filter = button('.lm-table-filters button', 'Late 1');
  filter.click();
  await until(() => !row('Herbs'), 'Filter left an excluded row');
  row('Flowers').click();
  const originalEditor = api;
  toggle('Diagram').click();
  await until(() => !find('.lm-chain-canvas').inert && leaf(), 'Diagram did not open');
  const beds = api.getSceneElements().find(el => el.id === 'lm:node:beds:shape');
  const { width, height } = api.getAppState();
  api.updateScene({ appState: { zoom: { value: 1 }, scrollX: width / 2 - beds.x - beds.width / 2,
    scrollY: height / 2 - beds.y - beds.height / 2 } });
  const fold = () => find('[aria-label="Collapse Beds"]');
  await until(fold, 'Beds fold control missing');
  fold().click();
  await until(() => !leaf(), 'Leaf still visible');
  toggle('Table').click();
  button('.lm-table-filters button', 'All 2').click();
  await until(() => row('Herbs'), 'All did not restore the leaf row');
  row('Herbs').click();
  await until(() => card()?.dataset.semanticId === 'herbs', 'Docked leaf missing');
  button('.lm-docked-inspector header button', 'Show in diagram ↘').click();
  await until(() => leaf() && find('.lm-inspector')?.dataset.semanticId === 'herbs', 'Bridge did not reveal and inspect the folded leaf');
  toggle('Table').click();
  filter.click();
  await until(() => !row('Herbs'), 'Late filter did not apply');
  toggle('Diagram').click();
  const picker = find('[aria-label="Inspect a diagram item"]');
  picker.value = 'node:flowers';
  picker.dispatchEvent(new Event('change', { bubbles: true }));
  await until(() => find('.lm-inspector')?.dataset.semanticId === 'flowers', 'Canvas picker failed');
  picker.value = 'node:herbs';
  picker.dispatchEvent(new Event('change', { bubbles: true }));
  await until(() => find('.lm-inspector')?.dataset.semanticId === 'herbs', 'Canvas leaf not inspected');
  toggle('Table').click();
  await until(() => row('Herbs')?.getAttribute('aria-pressed') === 'true' && card()?.dataset.semanticId === 'herbs', 'Canvas selection or filter recovery failed');
  assert(api === originalEditor, 'Editor was replaced');
  toggle('Diagram').click();
  button('.lm-mode button', 'Edit').click();
  await until(() => find('.lm-viewer[data-mode=edit]'), 'Edit did not open');
  api.updateScene({ appState: { selectedElementIds: { 'lm:node:flowers:shape': true }, activeTool: { type: 'rectangle', customType: null, locked: false, lastActiveTool: null } } });
  await until(() => api.getAppState().selectedElementIds['lm:node:flowers:shape'], 'Native selection did not settle');
  toggle('Table').click();
  await until(() => card()?.dataset.semanticId === 'flowers', 'Native editor selection did not reach the table');
  button('.lm-docked-inspector header button', 'Show in diagram ↘').click();
  await until(() => !find('.lm-chain-canvas').inert && find('.lm-inspector')?.dataset.semanticId === 'flowers'
    && api.getAppState().activeTool?.type === 'selection', 'Show in diagram did not reset non-selection tool and retain Inspector');

  const entry = { map: 'garden', view: chain.rootViewId };
  history.replaceState(null, '', '?project=garden&map=garden&view=' + entry.view + '&node=herbs');
  const projectClient = { id: 'garden', document: () => client, readCatalog: async () => ({
    project: 'garden', entry, links: [],
    documents: [{ id: 'garden', modelId: model.id, title: model.title, status: 'available',
      views: chain.views.map(view => ({ id: view.id, title: view.title, family: view.family, depth: 0 })) }],
  }) };
  root.render(<ProjectViewChainViewer projectClient={projectClient} />);
  const activeFind = selector => document.querySelector(`.lm-project-active > .lm-project-active ${selector}`);
  const activeToggle = label => [...document.querySelectorAll('.lm-project-active > .lm-project-active .lm-reading-mode button')].find(el => el.textContent.trim() === label);
  await until(() => activeToggle('Diagram')?.getAttribute('aria-pressed') === 'true' && activeFind('.lm-located-node')?.dataset.nodeId === 'herbs',
    'Explicit node route failed to open canvas');
  activeToggle('Table').click();
  await until(() => activeToggle('Table')?.getAttribute('aria-pressed') === 'true', 'Table toggle failed in project view');
  if (!activeFind('.lm-project-navigation')) {
    activeFind('.lm-rail-toggle')?.click();
    await until(() => activeFind('.lm-project-navigation'), 'ProjectRail did not open on narrow viewport');
  }
  const pageRow = activeFind(`.lm-project-navigation [data-target-map-id="garden"][data-target-view-id="${entry.view}"]`);
  assert(pageRow && pageRow.getAttribute('aria-current') === 'page', 'Active page row missing in 1-row = 1-page ProjectRail');
  pageRow.click();
  await until(() => !activeFind('.lm-located-node'), 'Clicking active page row did not clear located node');
  history.back();
  await until(() => activeToggle('Diagram')?.getAttribute('aria-pressed') === 'true' && !activeFind('.lm-chain-canvas').inert
    && activeFind('.lm-located-node')?.dataset.nodeId === 'herbs',
    'Returning to an explicit node route did not reopen the canvas from Table mode');
}

try {
  await check();
  document.querySelector('#result').textContent = JSON.stringify({ ok: true });
} catch (error) { document.querySelector('#result').textContent = JSON.stringify({ ok: false, error: error.stack }); }
