import React from 'react';
import { createRoot } from 'react-dom/client';
import { parseCommonMarkBody, commonMarkVisibleText } from '@locus-forge/locus-draw/markdown';
import { validateDiagramSource, compileDiagramSource } from '../../src/authoring/diagramSource.js';
import { createScene } from '../../src/adapter/index.js';
import { projectView } from '../../src/adapter/chain.js';
import { loadChainBundle, saveChainBundle } from '../../src/bundle/chain.js';
import { DiagramViewer } from '../../src/viewer/DiagramViewer.jsx';
import { checkTaskInspector } from '../tasks/inspector-reading.jsx';

const host = document.querySelector('#root'), root = createRoot(host), output = document.querySelector('#result');
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(predicate, message) {
  for (let tries = 0; tries < 400; tries += 1) { if (predicate()) return; await sleep(30); }
  throw new Error(message);
}
let api;
const body = '# Heading\n\nsoft\nline  \nhard\\\nnext\n\n7. **ordered**\n   - *nested* [safe](https://example.test/path)\n\n> quoted\n\n- loose\n\n  second paragraph\n\n  1. nested loose\n\n- next item\n\n```python\npath.split(\'/\')\n<node/>\n' + 'long'.repeat(100) + '\n```\n\n'
  + '[unsafe](javascript:alert) [data](data:text/html,never) ![image alt](data:text/html,never)\n\n<script>window.__commonMarkExecuted = true</script>\n\ninline <b onmouseover="window.__commonMarkExecuted=true">literal</b>';
const source = validateDiagramSource({ schemaVersion: 1, id: 'markdown', title: 'CommonMark', profile: 'c4-reference-v1',
  nodes: [{ id: 'api', label: 'Request admission service', body: 'Receives input', details: body, detailsFormat: 'commonmark-v1' },
    { id: 'db', label: 'Store', body: 'Saves input' }],
  relations: [{ id: 'write', from: 'api', to: 'db', label: 'writes the complete accepted request', details: body, detailsFormat: 'commonmark-v1' }],
  layout: { mode: 'grid', cells: { api: [0, 0], db: [0, 1] } }, page: { legend: false } });
const card = () => host.querySelector('.lm-inspector');
function insideStage() {
  const bounds = card()?.getBoundingClientRect(), stage = host.querySelector('.lm-viewer-stage')?.getBoundingClientRect();
  return bounds && stage && bounds.left >= stage.left - 1 && bounds.right <= stage.right + 1 && bounds.bottom <= stage.bottom + 1;
}
async function choose(value) {
  host.querySelector('.lm-settings').open = true;
  const picker = host.querySelector('[aria-label="Inspect a diagram item"]');
  picker.value = value; picker.dispatchEvent(new Event('change', { bubbles: true }));
  await until(() => card()?.dataset.semanticId === value.split(':')[1], 'Inspector did not select ' + value);
  host.querySelector('.lm-settings').open = false;
  await until(insideStage, 'Inspector position did not settle inside its stage');
}
function inspect() {
  const element = card().querySelector('.lm-commonmark-body');
  assert(element.querySelector('h1')?.textContent === 'Heading', 'Heading level/text changed');
  assert(element.querySelector('ol')?.start === 7 && element.querySelector('ol > li > ul > li'), 'Nested ordered/unordered lists were flattened');
  assert(element.querySelector('strong')?.textContent === 'ordered' && element.querySelector('em')?.textContent === 'nested', 'Inline formatting missing');
  const paragraph = element.querySelector('p');
  assert(getComputedStyle(paragraph).whiteSpace === 'normal' && paragraph.querySelectorAll('br').length === 2, 'Soft/hard breaks use legacy pre-wrap');
  assert(paragraph.innerText === commonMarkVisibleText(parseCommonMarkBody('soft\nline  \nhard\\\nnext').nodes), 'Visible text API differs from the rendered breaks');
  const visibleText = commonMarkVisibleText(parseCommonMarkBody(body).nodes);
  assert(element.innerText === visibleText, 'Whole-body visible text differs: ' + JSON.stringify({ rendered: element.innerText, extracted: visibleText }));
  assert(element.querySelector('a')?.href === 'https://example.test/path', 'Safe link missing');
  assert(element.querySelectorAll('a').length === 1 && !element.querySelector('img'), 'Unsafe link or image became active');
  assert(!element.querySelector('script, b[onmouseover]') && !window.__commonMarkExecuted, 'Raw HTML became executable DOM');
  assert(element.textContent.includes('<script>window.__commonMarkExecuted') && element.textContent.includes('<b onmouseover='), 'Raw HTML was lost instead of shown literally');
  const code = element.querySelector('pre code');
  assert(code.textContent.startsWith("path.split('/')\n<node/>\n"), 'Fenced code text changed');
  assert(code.parentElement.scrollWidth > code.parentElement.clientWidth, 'Long code did not get a scrollable viewport');
  const bounds = card().getBoundingClientRect(), stage = host.querySelector('.lm-viewer-stage').getBoundingClientRect();
  assert(card().scrollWidth <= card().clientWidth + 1, 'Inspector has horizontal page overflow');
  assert(bounds.left >= stage.left - 1 && bounds.right <= stage.right + 1 && bounds.bottom <= stage.bottom + 1, 'Inspector escaped its stage');
  return { width: bounds.width, height: bounds.height, codeScrollWidth: code.parentElement.scrollWidth, codeWidth: code.parentElement.clientWidth };
}
try {
  const { model, chain } = compileDiagramSource(source), scene = await createScene(projectView(model, chain, 'markdown'));
  const reopened = await loadChainBundle(await saveChainBundle({ model, chain, scenes: { markdown: scene }, assets: {} }));
  const canvasName = scene.elements.find(element => element.type === 'text' && element.customData?.locusMap?.semanticId === 'api' && element.customData.locusMap.role === 'name');
  assert(canvasName && canvasName.originalText === source.nodes[0].label, 'Canvas wrapping lost the authored node name');
  assert(reopened.model.nodes[0].body === body && reopened.model.edges[0].bodyFormat === 'commonmark-v1', 'Official scene save/open lost Markdown');
  const before = JSON.stringify(scene);
  root.render(<DiagramViewer model={projectView(reopened.model, reopened.chain, 'markdown')} scene={reopened.scenes.markdown} onReady={value => { api = value; }} />);
  await until(() => api && !host.querySelector('.lm-mode button')?.disabled, 'Official viewer did not install');
  await choose('node:api');
  const wide = inspect();
  host.style.width = '360px';
  await until(() => card().getBoundingClientRect().width <= 336 && insideStage(), 'Inspector did not narrow inside its stage');
  const narrow = inspect();
  await choose('edge:write');
  inspect();
  assert(card().querySelectorAll('[data-card-section="explanation"]').length === 1, 'Relationship explanation was duplicated');
  assert(JSON.stringify(scene) === before, 'Inspecting Markdown changed the scene');
  const mathModel = structuredClone(reopened.model);
  mathModel.nodes[0].body = String.raw`Ratio $\frac{a}{b}$.` + '\n\n$$\n' + 'x^2+'.repeat(100) + 'x^2\n$$';
  api = null;
  root.render(<DiagramViewer key="math" model={projectView(mathModel, chain, 'markdown')} scene={scene} onReady={value => { api = value; }} />);
  await until(() => api, 'Math viewer did not install');
  await choose('node:api');
  const formula = card().querySelector('.lm-math-block');
  assert(card().querySelectorAll('math').length === 2, 'Inline and display math are missing');
  assert(getComputedStyle(card().querySelector('.katex')).fontFamily.includes('KaTeX_Main'), 'Math stylesheet is missing');
  await document.fonts.ready;
  assert([...document.fonts].some(font => font.family === 'KaTeX_Main' && font.status === 'loaded'), 'Local math font did not load');
  assert(formula.scrollWidth > formula.clientWidth, 'Wide math does not scroll inside the card');
  assert(card().scrollWidth <= card().clientWidth + 1, 'Wide math caused card overflow');
  const emptySource = structuredClone(source); emptySource.nodes[0].details = 'placeholder';
  const emptyModel = structuredClone(compileDiagramSource(emptySource).model); emptyModel.nodes[0].body = '';
  api = null;
  root.render(<DiagramViewer key="empty" model={projectView(emptyModel, chain, 'markdown')} scene={scene} onReady={value => { api = value; }} />);
  await until(() => api, 'Empty-node viewer did not install');
  await choose('node:api');
  assert(!card().querySelector('.lm-author-note') && !card().querySelector('[role="alert"]'), 'Admissible empty CommonMark node produced an error');
  const tableModel = structuredClone(reopened.model);
  tableModel.nodes[0].body = [
    'Ограничения переноса до закрытия допущений:',
    '',
    '| Допущение | Политика | Область | Суть ограничения |',
    '| --- | :---: | --- | --- |',
    '| `20261012-news-development-time` | `block` | `development_only` | Новостные признаки не подтверждены для онлайн-инференса без утечки будущего. |',
    '| `20261206-adr010-v3-price-return-account-conditions` | `block` | `account_slice` | Доходность по барам считается без комиссий; [bad](javascript:alert(1)) <b>literal</b>. |',
    '',
    'Текст после таблицы остаётся в ширине заметки.',
  ].join('\n');
  tableModel.reading = {
    files: { guide: { kind: 'markdown', name: 'guide.md', images: {}, text: '| Поле | Значение |\n| --- | --- |\n| `status` | `ready` |' } },
    items: { api: ['guide'] },
  };
  api = null;
  root.render(<DiagramViewer key="table" model={projectView(tableModel, chain, 'markdown')} scene={scene} onReady={value => { api = value; }} />);
  await until(() => api, 'Table viewer did not install');
  await choose('node:api');
  function inspectNoteTable(label) {
    const note = card().querySelector('.lm-author-note .lm-commonmark-body');
    const scroll = note?.querySelector('.lm-table-scroll');
    const table = scroll?.querySelector('table');
    assert(scroll && table, `${label}: note pipe table did not render inside .lm-table-scroll`);
    assert(scroll.tabIndex === 0, `${label}: .lm-table-scroll is not keyboard focusable`);
    const headers = [...table.querySelectorAll('thead th')];
    assert(headers.length === 4, `${label}: expected 4 table columns`);
    for (const th of headers) {
      assert(th.getBoundingClientRect().width >= 56, `${label}: header "${th.textContent}" collapsed to ${th.getBoundingClientRect().width}px`);
    }
    const cells = [...table.querySelectorAll('tbody tr:nth-child(2) td')];
    assert(cells[0].getBoundingClientRect().width >= 160, `${label}: identifier column collapsed`);
    assert(cells[3].getBoundingClientRect().width >= 160, `${label}: description column collapsed`);
    const shortCodes = [...table.querySelectorAll('tbody td:nth-child(2) code, tbody td:nth-child(3) code')];
    for (const tag of shortCodes) {
      assert(tag.getClientRects().length === 1, `${label}: short code tag "${tag.textContent}" broke across lines`);
    }
    assert(!table.querySelector('a, b'), `${label}: unsafe link or raw HTML became active DOM inside table`);
    assert(table.textContent.includes('<b>literal</b>'), `${label}: literal HTML text inside table was lost`);
    assert(card().scrollWidth <= card().clientWidth + 1, `${label}: table caused Inspector card overflow`);
    assert(note.scrollWidth <= note.clientWidth + 1, `${label}: note body scrolled horizontally instead of .lm-table-scroll`);
    const trailing = note.querySelector('p:last-of-type');
    assert(trailing.getBoundingClientRect().width <= scroll.getBoundingClientRect().width + 1, `${label}: prose expanded to table scroll width`);
    const readingTable = card().querySelector('.lm-reading-files .lm-table-scroll > table');
    assert(readingTable && readingTable.getBoundingClientRect().width >= readingTable.parentElement.clientWidth - 2, `${label}: reading Markdown table missing or not filling container`);
    return {
      cardWidth: Math.round(card().getBoundingClientRect().width),
      scrollClientWidth: scroll.clientWidth,
      scrollWidth: scroll.scrollWidth,
      headerWidths: headers.map(th => Math.round(th.getBoundingClientRect().width)),
    };
  }
  const narrowTable = inspectNoteTable('narrow');
  assert(narrowTable.scrollWidth > narrowTable.scrollClientWidth, 'Narrow Inspector table did not activate horizontal scroll');
  host.style.width = '1280px';
  await until(() => card().getBoundingClientRect().width >= 600 && insideStage(), 'Inspector did not widen for table check');
  const wideTable = inspectNoteTable('wide');
  await checkTaskInspector({ root, host, assert, until });
  output.textContent = JSON.stringify({ ok: true, taskOriginalOnSelection: true, wide, narrow, narrowTable, wideTable, canvasNameLines: canvasName.text.split('\n').length, canvasNamePreserved: true, nodeAndRelation: true, math: true, htmlLiteral: true, safeLinks: true, visibleTextParity: true, officialSaveOpen: true, emptyNode: true, sceneUnchanged: true });
} catch (error) {
  output.textContent = JSON.stringify({ ok: false, message: error.message, stack: error.stack, diagnostics: error.diagnostics });
}
