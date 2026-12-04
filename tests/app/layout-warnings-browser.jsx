import React from 'react';
import { createRoot } from 'react-dom/client';
import { ViewChainViewer } from '../../src/viewer/ViewChainViewer.jsx';
import { initLayoutEngines } from '../../src/adapter/index.js';

const assert = (condition, message) => { if (!condition) throw new Error(message); };
const until = async predicate => {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) { if (predicate()) return; await new Promise(resolve => setTimeout(resolve, 40)); }
  throw new Error(`Viewer did not reach the expected warning state: ${document.querySelector('.lm-chain-host')?.textContent}`);
};
try {
  await initLayoutEngines();
  const model = await (await fetch('/tests/fixtures/layouts/semantic.json')).json();
  const view = (id, layout) => ({ id, title: id, question: 'Can placement warnings be inspected?', family: 'semantic',
    nodeIds: model.nodes.map(node => node.id), edgeIds: model.edges.map(edge => edge.id), layout });
  const chain = { schemaVersion: 1, question: 'Inspect layout warnings', rootViewId: 'warning-overview', views: [
    view('warning-overview', { hints: [{ row: ['api', 'worker', 'store'] }, { node: 'client', place: 'left' }] }),
    view('warning-detail', { direction: 'LR', hints: [{ row: ['api', 'worker'] }], nodeHints: { client: { order: 0 } } }),
  ], links: [{ fromViewId: 'warning-overview', trigger: 'client', toViewId: 'warning-detail' }] };
  let api;
  createRoot(document.querySelector('#root')).render(<ViewChainViewer model={model} chain={chain} onReady={value => { api = value; }} />);
  await until(() => api && document.querySelector('.lm-layout-warnings')?.textContent.includes('PLACEMENT_FIT_DROP'));
  let warning = document.querySelector('.lm-layout-warnings');
  assert(warning.textContent.includes('/layout/hints') && /baseline \d+\.\d+, actual \d+\.\d+/.test(warning.textContent),
    'The visible warning lost its path or numerical comparison.');
  warning.open = true;
  assert(!JSON.stringify(api.getSceneElements()).includes('PLACEMENT_FIT_DROP'), 'Warnings were stored in scene elements.');
  let saved;
  const createUrl = URL.createObjectURL;
  URL.createObjectURL = blob => { if (blob.type.includes('json')) saved = blob; return createUrl.call(URL, blob); };
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () { if (!this.download) click.call(this); };
  [...document.querySelectorAll('button')].find(button => button.getAttribute('aria-label') === 'Download a copy').click();
  await until(() => saved);
  assert(!(await saved.text()).includes('PLACEMENT_FIT_DROP'), 'Warnings leaked into the portable bundle.');
  document.querySelector('[data-target-view-id="warning-detail"]').click();
  await until(() => document.querySelector('.lm-view-chain')?.dataset.viewId === 'warning-detail'
    && document.querySelector('.lm-layout-warnings')?.textContent.includes('NODE_HINTS_IGNORED'));
  warning = document.querySelector('.lm-layout-warnings');
  assert(warning.textContent.includes('LAYOUT_DIRECTION_IGNORED') && warning.textContent.includes('/layout/nodeHints'),
    'The selected view did not receive its own complete warnings.');
  assert(!warning.textContent.includes('PLACEMENT_FIT_DROP'), 'The previous view warning leaked into another view.');
  document.querySelector('#result').textContent = JSON.stringify({ ok: true, visibleFit: true, warningPaths: true,
    viewIsolation: true, sceneClean: true, bundleClean: true });
} catch (error) {
  document.querySelector('#result').textContent = JSON.stringify({ ok: false, error: error.stack });
}
