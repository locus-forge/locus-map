import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { build } from 'esbuild';
import { compileDiagramSource } from '../../src/authoring/diagramSource.js';
import { projectView } from '../../src/adapter/index.js';
import { citationFilePath, indexModel } from '../../src/contract/index.js';
const require = createRequire(import.meta.url);
async function loadJsxModule(relPath) {
  const { outputFiles } = await build({
    entryPoints: [new URL(relPath, import.meta.url).pathname],
    bundle: true, write: false, platform: 'node', format: 'esm', loader: { '.css': 'empty', '.svg': 'dataurl' },
    external: ['react'],
  });
  const code = outputFiles[0].text.replace(/from "react"/gu, `from '${pathToFileURL(require.resolve('react')).href}'`);
  return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
}
const { Inspector } = await loadJsxModule('../../src/viewer/Inspector.jsx');
const { ProjectLocation, updateLocationHint } = await loadJsxModule('../../src/viewer/ProjectLocation.jsx');
const { UnbuiltTopicScreen } = await loadJsxModule('../../src/viewer/UnbuiltTopicScreen.jsx');
const { copyableLocationPath, projectRelativePath } = await loadJsxModule('../../src/viewer/PathActions.jsx');
const fixture = () => JSON.parse(readFileSync(new URL('../fixtures/contract/component.json', import.meta.url)));
const selfMap = () => {
  const model = JSON.parse(readFileSync(new URL('../fixtures/chain/model.json', import.meta.url)));
  model.evidence=fixture().evidence;
  for(const node of model.nodes){node.id='node-'+node.id;node.body='Additional context distinguishes the element from its short responsibility.';node.evidence=['api-source'];}
  for(const edge of model.edges){edge.from='node-'+edge.from;edge.to='node-'+edge.to;if(edge.kind==='sequence')edge.condition='условие '+edge.order;}
  return model;
};
const selfChain = () => {
  const chain=JSON.parse(readFileSync(new URL('../fixtures/chain/chain.json',import.meta.url)));
  for(const view of chain.views)view.nodeIds=view.nodeIds.map(id=>'node-'+id);
  for(const link of chain.links)link.trigger='node-'+link.trigger;
  return chain;
};
function render(model, kind = 'node', id = 'api', props = {}) {
  return renderToStaticMarkup(React.createElement(Inspector, { model, indexes: indexModel(model), focus: { kind, id }, assetUrls: new Map(), onChoose() {}, onClose() {}, ...props }));
}
const visibleText = html => html.replace(/<[^>]*>/gu, ' ').replace(/&(?:amp|quot|#x27);/gu, ' ').replace(/\s+/gu, ' ').trim();
const sectionPosition = (html, name) => html.indexOf(`data-card-section="${name}"`);

test('every view uses the full canvas and keeps its accessible diagram name', () => {
  const source = readFileSync(new URL('../../src/viewer/ViewChainViewer.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /lm-chain-heading/);
  assert.match(source, /<section\s+className="lm-chain-canvas"[^<>]*?aria-label=\{`\$\{view\.title\} diagram`\}>/);
});

test('schema A node card follows the approved section order without legacy headings', () => {
  const model = selfMap(), chain = selfChain();
  const overview = projectView(model, chain, chain.rootViewId);
  const node = overview.nodes.find(item => item.id === 'node-system');
  const link = chain.links.find(item => item.trigger === node.id);
  const target = chain.views.find(view => view.id === link.toViewId);
  const html = render(overview, 'node', node.id, { detailTarget: { viewId: target.id, title: target.title }, onOpenDetails() {} });
  const order = ['header', 'note', 'description', 'connections', 'details', 'sources'].map(name => sectionPosition(html, name));
  assert.ok(order.every(position => position >= 0));
  assert.deepEqual(order, [...order].sort((left, right) => left - right));
  assert.ok(html.includes(`<p class="lm-responsibility">${node.technical.responsibility}</p>`), 'the panel repeats the short card description');
  assert.ok(html.indexOf(node.body) < html.indexOf('class="lm-responsibility"'), 'the note precedes diagram metadata');
  assert.ok(html.includes(node.body), 'additional meaning follows the short description');
  assert.ok(html.includes('<blockquote class="lm-author-note"'));
  assert.equal(html.includes('lm-body-paragraphs'), false);
  assert.ok(html.indexOf(node.body) < sectionPosition(html, 'details'));
  assert.ok(!html.includes('lm-document-type') && !html.includes('data-status="current">Current'));
  const relationCount = overview.edges.filter(edge => edge.from === node.id || edge.to === node.id).length;
  assert.ok(visibleText(html).includes(`Connections in this diagram · ${relationCount}`));
  for (const removed of ['Essence', 'Role in this view', '>Conditions<', '>Relations<']) assert.equal(html.includes(removed), false, removed);
  assert.equal((html.match(/Freshness not established for 1 sources/gu) || []).length, 1);
  assert.ok(html.includes('aria-label="Back to previous details"'));
});

test('relationship shows a complete directional title, condition, compact endpoints and sources', () => {
  const model = selfMap(), chain = selfChain();
  const view = projectView(model, chain, 'request-sequence');
  const edge = view.edges.find(item => item.id === 'message-store');
  const from = view.nodes.find(node => node.id === edge.from), to = view.nodes.find(node => node.id === edge.to);
  const html = render(view, 'edge', edge.id);
  const order = ['header', 'condition', 'endpoints'].map(name => sectionPosition(html, name));
  assert.ok(order.every(position => position >= 0));
  assert.deepEqual(order, [...order].sort((left, right) => left - right));
  assert.ok(visibleText(html).includes(edge.label));
  assert.ok(html.includes(`Open from endpoint: ${from.label}`) && html.includes(`Open to endpoint: ${to.label}`));
  assert.equal(html.split(edge.label).length - 1, 1, 'action appears once');
  assert.ok(visibleText(html).includes(`Only when ${edge.condition}`));
  assert.equal(sectionPosition(html, 'context'), -1);
  assert.equal((html.match(/lm-endpoints/gu) || []).length, 1);
  assert.equal((html.match(/Open (?:from|to) endpoint:/gu) || []).length, 2);
});

test('trigger cards expose one Details action and non-trigger cards expose none', () => {
  const model = selfMap(), chain = selfChain(), overview = projectView(model, chain, chain.rootViewId);
  const link = chain.links[0], target = chain.views.find(view => view.id === link.toViewId);
  const trigger = render(overview, 'node', link.trigger, { detailTarget: { viewId: target.id, title: target.title }, onOpenDetails() {} });
  const nonTrigger = render(overview, 'node', 'node-store');
  assert.equal((trigger.match(/class="lm-details-action"/gu) || []).length, 1);
  assert.ok(trigger.includes(`↘ ${target.title}`));
  assert.equal(nonTrigger.includes('lm-details-action'), false);
});

test('contract card text contains no model, edge or view IDs and no legacy display codes', () => {
  const model = selfMap(), chain = selfChain(), overview = projectView(model, chain, chain.rootViewId);
  const nodeText = visibleText(render(overview, 'node', 'node-system', { detailTarget: { viewId: 'request-sequence', title: 'Source-backed authoring' }, onOpenDetails() {} }));
  const detail = projectView(model, chain, 'request-sequence');
  const edgeText = visibleText(render(detail, 'edge', 'message-store'));
  for (const text of [nodeText, edgeText]) {
    for (const id of [model.id, ...model.nodes.map(item => item.id), ...model.edges.map(item => item.id), ...chain.views.map(view => view.id)]) assert.equal(text.includes(id), false, id);
    assert.equal(/\b(?:V\d+|A\d{2}|G\d{2})\b/u.test(text), false);
    assert.equal(text.includes('Claim: current'), false);
  }
});

test('node conditions stay with one-control connection rows', () => {
  const model = selfMap(), chain = selfChain(), view = projectView(model, chain, 'request-sequence');
  const html = render(view, 'node', 'node-api');
  assert.ok(sectionPosition(html, 'connections') > sectionPosition(html, 'description'));
  const conditioned = view.edges.filter(item => (item.from === 'node-api' || item.to === 'node-api') && item.condition);
  for (const edge of conditioned) {
    assert.ok(html.includes(edge.condition));
    const action = html.indexOf(`<span class="lm-relation-action">${edge.label}`);
    assert.ok(action >= 0 && html.slice(action, action + edge.label.length + edge.condition.length + 220).includes('<strong>When:</strong>'));
  }
  assert.equal((html.match(/class="lm-relations"/gu) || []).length, 1);
  const relationCount = new Set(view.edges.filter(item => item.from === 'node-api' || item.to === 'node-api').map(item => item.id)).size;
  assert.equal((html.match(/<li><button type="button" aria-label=/gu) || []).length, relationCount);
  assert.equal(sectionPosition(html, 'conditions'), -1);
});

test('many sources use one four-row preview and keep hidden warnings in the summary', () => {
  const model = fixture(), node = model.nodes.find(node => node.id === 'api');
  const base = model.evidence['api-source'];
  node.evidence = Array.from({ length: 29 }, (_, index) => {
    const id = `source-${index}`;
    model.evidence[id] = { ...base, source: { ...base.source, path: `src/file-${index}.js` }, url: `https://example.com/source/${index}`, note: `Source story ${index}.` };
    return id;
  });
  model.evidence['source-28'].freshness = { status: 'changed', checkedRevision: 'f'.repeat(40), checkedContentHash: `git-sha1:${'b'.repeat(40)}`, reason: 'Hidden file changed.' };
  const before = JSON.stringify(model), html = render(model);
  assert.equal((html.match(/data-source-type="repository"/g) || []).length, 1);
  assert.equal((html.match(/class="lm-source-reference"/g) || []).length, 4);
  assert.ok(html.includes('aria-expanded="false">Show all 29 sources'));
  assert.ok(html.includes('Changed sources: 1'));
  assert.equal((html.match(/href="https:\/\/example.com\/example\/message-service"/g) || []).length, 1);
  assert.ok(html.includes(base.source.revision));
  assert.equal(html.includes(base.source.contentHash), false);
  for (let index = 0; index < 29; index++) assert.equal(html.includes(`Source story ${index}.`), index < 4);
  const expanded = render(model, 'node', 'api', { restoreState: { sourceExpanded: true } });
  for (const id of node.evidence) {
    const { source, note } = model.evidence[id];
    assert.ok(expanded.includes(`${source.path}:12–24`));
    assert.equal(expanded.split(note).length - 1, 1);
  }
  assert.ok(expanded.includes('Hidden file changed.'));
  assert.equal(JSON.stringify(model), before);
});

test('source list groups all four references without a second details list', () => {
  const model = fixture(), node = model.nodes.find(node => node.id === 'api'), base = model.evidence['api-source'];
  const references = [
    ['first', base.source.repository, base.source.revision, 'src/first.js'],
    ['other', 'https://example.com/other/project', base.source.revision, 'src/other.js'],
    ['first-again', base.source.repository, base.source.revision, 'src/first-again.js'],
  ];
  node.evidence = references.map(([id, repository, revision, path]) => {
    model.evidence[id] = { ...base, source: { ...base.source, repository, revision, path } };
    return id;
  });
  model.evidence.document = { state: 'available', source: { type: 'document', path: 'docs/architecture.md', contentHash: `sha256:${'a'.repeat(64)}` }, freshness: { status: 'unknown' } };
  node.evidence.splice(2, 0, 'document');
  const html = render(model), visible = html;
  const groups = visible.split('class="lm-source-reference-group"').slice(1);
  assert.equal(groups.length, 3);
  assert.ok(groups[0].includes('message-service') && groups[0].includes('1111111'));
  assert.ok(groups[0].includes('src/first.js') && groups[0].includes('src/first-again.js'));
  assert.ok(groups[1].includes('project') && groups[1].includes('src/other.js'));
  assert.ok(visible.indexOf('message-service') < visible.indexOf('project'));
  assert.equal(visible.includes('Show all 4 sources'), false);
  const details = html;
  assert.ok(details.includes('Document snapshots') && details.includes('docs/architecture.md'));
});

test('repository groups use exact repository and revision identity, including nonadjacent references', () => {
  const model = fixture(), node = model.nodes.find(node => node.id === 'api'), base = model.evidence['api-source'];
  const references = [
    ['first', base.source.repository, base.source.revision],
    ['other-repository', 'https://example.com/other/project', base.source.revision],
    ['other-revision', base.source.repository, 'a'.repeat(40)],
    ['first-again', base.source.repository, base.source.revision],
  ];
  node.evidence = references.map(([id, repository, revision]) => {
    model.evidence[id] = { ...base, source: { ...base.source, repository, revision, path: `${id}.js` } };
    return id;
  });
  model.evidence['other-revision'].freshness = { status: 'changed', checkedRevision: 'f'.repeat(40), checkedContentHash: `git-sha1:${'b'.repeat(40)}`, reason: 'The checked file changed.' };
  const html = render(model), visible = html;
  const groups = visible.split('class="lm-source-reference-group"').slice(1);
  assert.equal(groups.length, 3);
  assert.ok(groups[0].includes('first.js:12–24') && groups[0].includes('first-again.js:12–24'));
  assert.ok(!groups[0].includes('other-repository.js') && !groups[0].includes('other-revision.js'));
  assert.ok(groups[1].includes('project') && groups[1].includes('other-repository.js:12–24'));
  assert.equal(visible.includes('Show all 4 sources'), false);
  const details = html;
  for (const value of ['a'.repeat(40), 'other-revision.js:12–24', 'f'.repeat(40), 'The checked file changed.']) assert.ok(details.includes(value), value);
  assert.equal(details.includes(`git-sha1:${'b'.repeat(40)}`), false);
});

test('document snapshots keep paths and observations without displaying hashes or inventing repository identity', () => {
  const model = fixture(), node = model.nodes.find(node => node.id === 'api');
  model.evidence.document = { state: 'available', source: { type: 'document', path: 'docs/design.md', contentHash: `sha256:${'a'.repeat(64)}` }, freshness: { status: 'unchanged', checkedContentHash: `sha256:${'a'.repeat(64)}`, reason: 'Snapshot bytes match.' }, note: 'Decision context.' };
  model.evidence.changed = { state: 'available', source: { type: 'document', path: 'docs/changed.md', lineRange: { start: 16, end: 126 }, contentHash: `sha256:${'b'.repeat(64)}` }, freshness: { status: 'changed', checkedContentHash: `sha256:${'c'.repeat(64)}`, reason: 'New snapshot differs.' }, url: 'https://example.com/design' };
  model.evidence.unavailable = { state: 'available', source: { type: 'document', path: 'docs/unavailable.md', contentHash: `sha256:${'d'.repeat(64)}` }, freshness: { status: 'unavailable', reason: 'Local snapshot unavailable.' } };
  node.evidence = ['document', 'changed', 'unavailable', 'design-intent'];
  const html = render(model);
  assert.equal((html.match(/data-source-type="document"/g) || []).length, 1);
  assert.ok(html.includes('Document snapshots'));
  assert.equal(html.includes('Show all 4 sources'), false);
  assert.equal(html.includes('Pinned revision'), false);
  assert.equal(html.includes('Repository metadata'), false);
  for (const text of ['docs/design.md', 'docs/changed.md:16–126', 'Snapshot bytes match.', 'Decision context.', 'New snapshot differs.', 'Local snapshot unavailable.', 'Changed sources: 1', 'Unavailable comparisons: 1']) assert.ok(html.includes(text), text);
  for (const char of ['a', 'b', 'c', 'd']) assert.equal(html.includes(`sha256:${char.repeat(64)}`), false);
  assert.ok(html.includes('<span>docs/design.md</span>'));
});

test('node description uses body alone without responsibility and de-duplicates exact text', () => {
  const model = fixture(), node = model.nodes.find(item => item.id === 'api');
  delete node.technical.responsibility;
  let html = render(model);
  assert.equal((html.match(/class="lm-body"/gu) || []).length, 1);
  assert.equal(html.includes('lm-responsibility'), false);
  assert.equal(html.split(node.body).length - 1, 1);

  node.technical.responsibility = node.body;
  html = render(model);
  assert.equal(html.includes('lm-responsibility'), false);
  assert.ok(html.includes('class="lm-body"'));
  assert.equal(html.split(node.body).length - 1, 1);
  assert.ok(render(model, 'node', 'service').includes('lm-proposal-note'));
});

test('established profiles show note paragraphs and render inline code in them', () => {
  const model = fixture(), node = model.nodes.find(item => item.id === 'api');
  node.body = 'Reads `cart` first; a lone ` stays literal.';
  const html = render(model);
  assert.ok(html.includes('<div class="lm-body"><p>Reads <code class="lm-inline-code">cart</code> first; a lone ` stays literal.</p></div>'));
});

test('diagram-profile details render Markdown blocks and inline code before the short description', () => {
  const model = fixture(), node = model.nodes.find(item => item.id === 'api'), edge = model.edges[0];
  // The panel reads only the profile name; indexing keeps validating the unprofiled fixture.
  const profiled = (kind = 'node', id = 'api') => renderToStaticMarkup(React.createElement(Inspector, {
    model: { ...model, presentationProfile: 'editorial-v2' }, indexes: indexModel(model), focus: { kind, id },
    assetUrls: new Map(), onChoose() {}, onClose() {} }));
  node.technical = { ...node.technical, responsibility: 'Accepts orders' };
  node.body = 'Reads `cart` first.\n\n## Limits\n- never calls `payments`\n- one writer\n\n```sh\nnpm start\n```';
  let html = profiled();
  const description = html.slice(sectionPosition(html, 'note'), sectionPosition(html, 'connections'));
  assert.ok(description.includes('<p class="lm-responsibility">Accepts orders</p>'));
  assert.ok(description.indexOf('lm-body-paragraphs') < description.indexOf('lm-responsibility'));
  assert.ok(description.includes('<p>Reads <code class="lm-inline-code">cart</code> first.</p>'));
  assert.ok(description.includes('<h3>Limits</h3>'));
  assert.ok(description.includes('<li>never calls <code class="lm-inline-code">payments</code></li>'));
  assert.ok(description.includes('Copy command'));
  node.body = 'Accepts orders\n\n```js\nkept as text\n```';
  html = profiled();
  assert.ok(html.includes('kept as text'), 'details outside the grammar stay visible as plain paragraphs');
  assert.equal(html.split('Accepts orders').length - 1, 1, 'a paragraph equal to the short description is not repeated');
  edge.body = 'Calls `reserve(order_id)` once; a lone ` stays literal.';
  html = profiled('edge', edge.id);
  assert.ok(html.includes('Calls <code class="lm-inline-code">reserve(order_id)</code> once; a lone ` stays literal.'));
});

test('sequence connections sort by message order while model-order cards keep a self-relation once', () => {
  const model = selfMap(), chain = selfChain(), sequence = structuredClone(projectView(model, chain, 'request-sequence'));
  sequence.edges.reverse();
  const sequenceHtml = render(sequence, 'node', 'node-api');
  const incident = sequence.edges.filter(edge => edge.from === 'node-api' || edge.to === 'node-api').sort((left, right) => left.order - right.order);
  const positions = incident.map(edge => sequenceHtml.indexOf(edge.label));
  assert.deepEqual(positions, [...positions].sort((left, right) => left - right));
  assert.equal((sequenceHtml.match(/<strong>When:<\/strong>/gu) || []).length, 2);

  const component = fixture();
  component.edges.push({ id: 'api-self', from: 'api', to: 'api', label: 'refreshes its own cache', kind: 'call', status: 'current', condition: 'cached input is stale', evidence: ['api-source'] });
  const componentHtml = render(component);
  assert.equal((componentHtml.match(/refreshes its own cache/gu) || []).length, 2);
  assert.equal((componentHtml.match(/aria-label="Self: Intake API — refreshes its own cache → Intake API"/gu) || []).length, 1);
  const actionPosition = label => componentHtml.indexOf(`<span class="lm-relation-action">${label}`);
  assert.ok(actionPosition('contains') < actionPosition('queues work') && actionPosition('queues work') < actionPosition('refreshes its own cache'));
  assert.ok(visibleText(componentHtml).includes('Connections in this diagram · 3'));
});

test('author links remain a separate Related links section before sources', () => {
  const model = fixture(), node = model.nodes.find(item => item.id === 'api');
  node.links = [{ label: 'Architecture notes', href: 'https://example.com/architecture' }];
  const html = render(model);
  assert.ok(sectionPosition(html, 'links') > sectionPosition(html, 'connections'));
  assert.ok(sectionPosition(html, 'links') < sectionPosition(html, 'sources'));
  assert.ok(html.includes('Related links') && html.includes('Architecture notes'));
});

test('public camera controls exclude annotation and Escape remains owned by the focused canvas', () => {
  const viewer = readFileSync(new URL('../../src/viewer/DiagramViewer.jsx', import.meta.url), 'utf8');
  assert.ok(viewer.includes('stageRef.current?.contains(document.activeElement)'));
  assert.ok(viewer.includes('getSceneElements().filter(element => !isGuideElement(model, element))'));
  assert.ok(viewer.includes("initialFraming = 'fit'"));
  assert.ok(viewer.includes("initialFraming === 'readable'"));
  assert.ok(viewer.includes('frameReadableGraph(api, graph, model.nodes[0]?.id)'));
  for (const label of ['Diagram framing', 'Current zoom', 'Zoom out', 'Zoom in', '>Readable<', '>Fit<']) assert.ok(viewer.includes(label), label);
});


test('accepted relationship explanation renders visible blocks without evaluating markup or commands', async () => {
  const { relationshipBody } = await import('../fixtures/relationship-body.mjs');
  const model = fixture(), edge = model.edges.find(row => row.id === 'queues-work');
  edge.body = relationshipBody;
  const html = render(model, 'edge', edge.id);
  assert.ok(html.includes('<h3>What is stored</h3>'));
  assert.ok(html.includes('<li>Writes one part to the configured directory.</li>'));
  assert.ok(html.includes('data/raw/') && html.includes('manifest.json'));
  assert.ok(html.includes('Copy command') && html.includes('python -m example --stage export'));
  assert.equal(html.includes('Work passes from the source'), false);
  assert.equal((html.match(/data-card-section="sources"/g) || []).length, 1);
  delete edge.body;
  assert.equal(render(model, 'edge', edge.id).includes('data-card-section="explanation"'), false);
});

test('the note precedes the first assigned document for both nodes and edges; supporting files follow in order', () => {
  const model = fixture(), node = model.nodes.find(item => item.id === 'api'), edge = model.edges[0];
  node.body = edge.body = 'Check the batch before writing it.';
  model.reading = { items: { [node.id]: ['report', 'guide'], [edge.id]: ['guide', 'report'] }, files: {
    guide: { kind: 'markdown', name: 'guide.md', sourcePath: 'docs/guide.md', text: '# Batch protocol', images: {} },
    report: { kind: 'report', name: 'report.html', sourcePath: 'reports/batch.html', content: ['Batch totals'] },
  } };
  for (const [item, kind, first, next] of [[node, 'node', 'Batch totals', 'Batch protocol'], [edge, 'edge', 'Batch protocol', 'Batch totals']]) {
    const html = render(model, kind, item.id);
    assert.equal(html.split(item.body).length - 1, 1);
    const primary = html.slice(html.indexOf('aria-label="Primary document"'), html.indexOf('</article>'));
    assert(primary.includes(first) && !primary.includes(next));
    assert(html.indexOf(item.body) < html.indexOf(first));
    assert(!html.includes(next), 'a closed supporting file is not mounted');
    const expanded = render(model, kind, item.id, { restoreState: { activeMaterialId: model.reading.items[item.id][1] } });
    assert(expanded.includes(next) && !expanded.includes(first), 'selecting a second material tab renders it without stacking the first');
    assert(html.includes('docs/guide.md') && html.includes('reports/batch.html'));
  }
});

test('an original-only primary report has a visible full-original action and keeps secondary materials behind the header path menu', () => {
  const model = fixture(), node = model.nodes[0];
  const token = 'Y29udGV4dA.' + 'a'.repeat(43);
  const href = `http://127.0.0.1:1234/prediction/reports/full.html?t=${token}`;
  model.reading = { files: { report: { kind: 'original', sourcePath: 'reports/full.html' },
    guide: { kind: 'markdown', name: 'guide.md', text: '# Supporting material', images: {} } }, items: { [node.id]: ['report', 'guide'] } };
  const html = render(model, 'node', node.id, { originalBinding: { originalHtmlUrls: { 'file:report': href } } });
  assert(html.includes('available as a separate original') && html.includes(`href="${href}"`));
  assert(html.includes('Open full original HTML') && html.includes('data-material-picker=""') && html.includes('aria-expanded="false"')
    && html.includes('data-material-option="guide"') && !html.includes('Supporting material'));
  assert(!html.includes('lm-material-tabs') && !html.includes('lm-material-source-top'));

  // Cited HTML sources and evidence records open through the same validated HTML URL allowlist,
  // and raw URL serialization (dot segments, backslashes, encoded traversal, legacy paths) is rejected before URL normalization.
  node.sources = ['reports/cited.html'];
  const evId = 'html-ev';
  const digest = `sha256:${'b'.repeat(64)}`;
  model.evidence[evId] = {
    state: 'available',
    source: { type: 'document', path: 'reports/full.html', contentHash: digest },
    freshness: { status: 'unchanged', checkedContentHash: digest },
  };
  node.evidence = [...node.evidence, evId];

  const validAll = render(model, 'node', node.id, {
    originalBinding: {
      originalHtmlUrls: {
        'file:report': href,
        'source:reports/cited.html': href,
        [`evidence:${evId}`]: href,
      },
    },
  });
  assert.equal(validAll.split(`href="${href}"`).length - 1, 3, 'all three Inspector link surfaces accept canonical HTML URLs');

  const malformedUrls = [
    `http://127.0.0.1:1234/report/report.${'a'.repeat(43)}`,
    `http://127.0.0.1:1234/prediction/a/../reports/full.html?t=${token}`,
    `http://127.0.0.1:1234/prediction/./reports/full.html?t=${token}`,
    `http://127.0.0.1:1234/prediction\\reports\\full.html?t=${token}`,
    `http://127.0.0.1:1234/prediction/reports//full.html?t=${token}`,
    `http://127.0.0.1:1234/prediction/%2e%2e/reports/full.html?t=${token}`,
  ];
  for (const badHref of malformedUrls) {
    const rendered = render(model, 'node', node.id, {
      originalBinding: {
        originalHtmlUrls: {
          'file:report': badHref,
          'source:reports/cited.html': badHref,
          [`evidence:${evId}`]: badHref,
        },
      },
    });
    assert(!rendered.includes('127.0.0.1:1234'), `expected all three surfaces to reject ${badHref}`);
  }
});

test('Inspector distinguishes 1 vs N>1 materials, deduplicates exact bare sources against materials, and reads linked Markdown on shared loopback bindings', () => {
  const model = fixture(), node = model.nodes[0];
  node.evidence = [];
  node.body = 'Short assumption summary.';
  node.sources = ['experiments/assumptions/a.md'];
  model.reading = {
    files: {
      a: { kind: 'original', sourcePath: 'experiments/assumptions/a.md' },
    },
    items: { [node.id]: ['a'] },
  };

  // Single material + identical bare source: static header path without menu, no tab strip, no body path bar, no redundant Sources section.
  const singleShared = render(model, 'node', node.id, {
    originalBinding: { shared: true, client: { readOriginalMarkdown: async () => '# A' } },
  });
  assert(singleShared.includes('lm-material-path-static') && singleShared.includes('experiments/assumptions/a.md'),
    'single material must show its full path in the header');
  assert(!singleShared.includes('data-material-picker') && !singleShared.includes('role="listbox"'),
    'single material must not render a material menu');
  assert(!singleShared.includes('lm-material-tabs') && !singleShared.includes('lm-material-source-top'),
    'single material must not render material tab strip or duplicate body path bar');
  assert(!singleShared.includes('Additional materials'), 'single material must not render Additional materials section');
  assert(!singleShared.includes('data-card-section="sources"'), 'identical bare source already in materials must not duplicate Sources');
  assert(singleShared.includes('data-markdown-pending'), 'shared loopback binding with readOriginalMarkdown must load linked Markdown');
  assert(!singleShared.includes('Open this map from its local workspace'), 'shared loopback binding must not show offline workspace placeholder');
  assert(singleShared.includes('lm-author-note-toggle') && singleShared.includes('aria-expanded="true"'), 'note must expose a collapsible toggle');

  // Unbound portable file and no-source-root library show accurate notices instead of fetching.
  const portable = render(model, 'node', node.id);
  assert(portable.includes('Open this map from its local workspace to read the linked Markdown.'));
  const noSourceRoot = render(model, 'node', node.id, {
    originalBinding: { shared: true, linkedMarkdownAvailable: false, client: { readOriginalMarkdown: async () => '# A' } },
  });
  assert(noSourceRoot.includes('Configure source_root for this library'));
  assert(!noSourceRoot.includes('data-markdown-pending'));

  // Multiple materials (N=4) in English: renders closed header path menu with complete directory+filename paths in assignment order, no tab strip or duplicate body path, and hides redundant Sources · 4.
  node.sources = [
    'experiments/assumptions/a.md',
    'experiments/assumptions/b.md',
    'experiments/other/a.md',
    'experiments/assumptions/d.md',
  ];
  model.reading = {
    files: {
      a: { kind: 'original', sourcePath: 'experiments/assumptions/a.md' },
      b: { kind: 'original', sourcePath: 'experiments/assumptions/b.md' },
      c: { kind: 'original', sourcePath: 'experiments/other/a.md' },
      d: { kind: 'original', sourcePath: 'experiments/assumptions/d.md' },
    },
    items: { [node.id]: ['a', 'b', 'c', 'd'] },
  };
  const multiEn = render(model, 'node', node.id, {
    originalBinding: { shared: true, client: { readOriginalMarkdown: async () => '# Doc' } },
  });
  assert(multiEn.includes('aria-haspopup="listbox"') && multiEn.includes('aria-expanded="false"'),
    'English multi-material card must render a closed header path picker');
  assert(multiEn.includes('role="listbox" aria-label="Materials" data-no-drag="" hidden=""'),
    'English multi-material card must render a hidden vertical listbox labeled Materials');
  assert(multiEn.includes('aria-selected="true" data-material-option="a"'), 'first material option starts selected');
  assert(!multiEn.includes('lm-material-tabs') && !multiEn.includes('lm-material-source-top'),
    'multi-material card must not render old wrapping tabs or duplicate body path bar');
  const optionOrder = [...multiEn.matchAll(/data-material-option="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(optionOrder, ['a', 'b', 'c', 'd'], 'dropdown options must preserve assignment order');
  assert(multiEn.includes('experiments/assumptions/</span><span class="lm-material-option-file">a.md</span>')
    && multiEn.includes('experiments/other/</span><span class="lm-material-option-file">a.md</span>'),
  'dropdown options must show complete directory paths and filenames');
  assert(!multiEn.includes('Additional materials'), 'vertical accordion section must not render');
  assert(!multiEn.includes('data-card-section="sources"'), 'all 4 bare sources duplicating materials must not render Sources · 4');

  // Multiple materials (N=4) + identical 4 bare sources (RU model): shows Russian listbox label and hides redundant Sources · 4.
  const ruModel = fixture();
  for (const item of ruModel.nodes) item.technical = { ...(item.technical ?? {}), language: 'ru' };
  const ruNode = ruModel.nodes[0];
  ruNode.evidence = [];
  ruNode.body = 'Четыре гипотезы в очереди.';
  ruNode.sources = [
    'experiments/assumptions/a.md',
    'experiments/assumptions/b.md',
    'experiments/assumptions/c.md',
    'experiments/assumptions/d.md',
  ];
  ruModel.reading = {
    files: {
      a: { kind: 'original', sourcePath: 'experiments/assumptions/a.md' },
      b: { kind: 'original', sourcePath: 'experiments/assumptions/b.md' },
      c: { kind: 'original', sourcePath: 'experiments/assumptions/c.md' },
      d: { kind: 'original', sourcePath: 'experiments/assumptions/d.md' },
    },
    items: { [ruNode.id]: ['a', 'b', 'c', 'd'] },
  };
  const multiRu = render(ruModel, 'node', ruNode.id, {
    originalBinding: { shared: true, client: { readOriginalMarkdown: async () => '# Doc' } },
  });
  assert(multiRu.includes('role="listbox" aria-label="Материалы"'), 'Russian multi-material card must label its header listbox in Russian');
  assert(!multiRu.includes('Дополнительные материалы'), 'vertical accordion section must not render');
  assert(!multiRu.includes('data-card-section="sources"'), 'all 4 bare sources duplicating materials must not render Sources · 4');

  // Partial overlap + line-range citation: keep distinct paths and line-range citations, note omitted attached files.
  ruNode.sources = [
    ...ruNode.sources,
    'experiments/assumptions/a.md:10-40',
    'src/train.py',
  ];
  const partialRu = render(ruModel, 'node', ruNode.id, {
    originalBinding: { shared: true, client: { readOriginalMarkdown: async () => '# Doc' } },
  });
  assert(partialRu.includes('Sources · 2'), 'only non-duplicate sources (line range + distinct file) should be counted in Sources');
  assert(partialRu.includes('experiments/assumptions/a.md:10-40'));
  assert(partialRu.includes('src/train.py'));
  assert(partialRu.includes('Ещё 4 указанных файла открыты выше в материалах.'));

  // Verified evidence records always stay visible even when their path matches an attached material.
  const evId = 'ev-match';
  const digest = `sha256:${'c'.repeat(64)}`;
  ruModel.evidence[evId] = {
    state: 'available',
    source: { type: 'document', path: 'experiments/assumptions/a.md', contentHash: digest },
    freshness: { status: 'unchanged', checkedContentHash: digest },
  };
  ruNode.sources = ['experiments/assumptions/a.md'];
  ruNode.evidence = [evId];
  const withEvidence = render(ruModel, 'node', ruNode.id, {
    originalBinding: { shared: true, client: { readOriginalMarkdown: async () => '# Doc' } },
  });
  assert(withEvidence.includes('Sources · 1'), 'verified evidence must never be hidden by material deduplication');
  assert(withEvidence.includes('Ещё 1 указанный файл открыт выше в материалах.'));
});

test('primary material path bar renders before the note with structured icon actions, cited source actions, and selectable external links', () => {
  const model = fixture(), node = model.nodes[0];
  node.body = 'Short note on this card.';
  node.sources = ['docs/overview.md', 'reports/summary.html'];
  node.links = [{ label: 'Architecture spec', href: 'https://example.test/spec' }];
  const token = 'Y29udGV4dA.' + 'a'.repeat(43);
  const reportHref = `http://127.0.0.1:4321/demo/.locus-map/materials/goal.html?t=${token}`;
  const sourceHtmlHref = `http://127.0.0.1:4321/demo/reports/summary.html?t=${token}`;
  model.reading = {
    files: {
      primary: { kind: 'report', name: 'materials/goal.html', sourcePath: '.locus-map/materials/goal.html', content: ['Goal report body'] },
    },
    items: { [node.id]: ['primary'] },
  };
  const html = render(model, 'node', node.id, {
    originalBinding: {
      fileManagerName: 'Finder',
      originals: { primary: 'available' },
      originalReveals: { primary: 'available' },
      originalHtmlUrls: {
        'file:primary': reportHref,
        'source:reports/summary.html': sourceHtmlHref,
      },
      sourceFiles: {
        'docs/overview.md': { zed: 'available', reveal: 'available' },
        'reports/summary.html': { zed: 'available', reveal: 'available' },
      },
      client: { openOriginal() {}, revealOriginal() {}, openSourceFile() {}, revealSourceFile() {} },
    },
  });
  assert(html.indexOf('.locus-map/materials/goal.html') < html.indexOf('Short note on this card.'), 'primary path bar must precede the note');
  const headerSlice = html.slice(html.indexOf('lm-inspector-top'), html.indexOf('lm-inspector-reader'));
  assert(headerSlice.includes('lm-material-path-static') && headerSlice.includes('.locus-map/materials/goal.html'),
    'single attachment path must render in the Inspector header');
  assert(!html.includes('lm-material-source-top'), 'reading materials must not render a duplicate body path bar');
  assert(html.includes('Packaged file <code>materials/goal.html</code>'));
  assert(html.includes('aria-label="Copy path"'));
  assert(html.includes('aria-label="Reveal in Finder"'));
  assert(html.includes('aria-label="Open in Zed"'));
  assert(html.includes(`href="${reportHref}"`));
  assert(html.includes(`href="${sourceHtmlHref}"`));
  // Related links render descriptive anchor with inline icon alongside copy action associated with the link.
  assert(html.includes('<a class="lm-link-label" href="https://example.test/spec"'));
  assert(html.includes('<span>Architecture spec</span>'));
  assert(html.includes('aria-label="Copy link — Architecture spec"'));
  // Non-HTML cited source does not render an open-in-browser link.
  const overviewRow = html.slice(html.indexOf('docs/overview.md'), html.indexOf('reports/summary.html'));
  assert(!overviewRow.includes('data-path-action="browser"'), 'non-HTML cited source should not show a browser button');
});

test('the location row identifies the configured project without tabs and keeps the real folder in the path', () => {
  const location = library => renderToStaticMarkup(React.createElement(ProjectLocation, {
    workspace: { name: 'maps', shared: true },
    library,
    relativePath: 'map-guide/map-guide.locus-map.json',
  }));
  const personal = location({ name: 'Personal', folder: 'maps' });
  assert.match(personal, />Personal<\/span>/);
  assert.match(personal, />maps\/map-guide\/map-guide\.locus-map\.json<\/code>/);
  assert.match(location({ folder: 'maps' }), />maps<\/span>/);
  assert.match(location({ name: 'topic', standalone: true }), />maps<\/span>/);
});

test('path resolution keeps display relative, copies real paths for external libraries, omits unbuilt document copy, and hides host controls on shared views', () => {
  // Inside project root: both display and copy are project-relative.
  const inside = {
    projectPath: '/projects/repo',
    libraryPath: '/projects/repo/.locus-map',
    libraryFolder: '.locus-map',
    documentPath: '/projects/repo/.locus-map/billing/billing.locus-map.json',
    relativePath: 'billing/billing.locus-map.json',
  };
  assert.equal(projectRelativePath(inside), '.locus-map/billing/billing.locus-map.json');
  assert.equal(copyableLocationPath(inside), '.locus-map/billing/billing.locus-map.json');

  // External library outside workspace.projectPath: display stays relative, copy returns the real host path.
  const external = {
    projectPath: '/projects/repo',
    libraryPath: '/libraries/maps',
    libraryFolder: 'maps',
    documentPath: '/libraries/maps/billing/billing.locus-map.json',
    relativePath: 'billing/billing.locus-map.json',
  };
  assert.equal(projectRelativePath(external), 'maps/billing/billing.locus-map.json');
  assert.equal(copyableLocationPath(external), '/libraries/maps/billing/billing.locus-map.json');
  assert.equal(projectRelativePath({ projectPath: '/projects/repo', documentPath: '/libraries/maps/billing.json' }), '');

  // Unbuilt topic in ProjectLocation: no document copy button until built, source copy button present.
  const unbuiltHtml = renderToStaticMarkup(React.createElement(ProjectLocation, {
    workspace: { name: 'repo', projectPath: '/projects/repo', projectAvailable: true, zedAvailable: true, fileManagerAvailable: true, fileManagerName: 'Finder' },
    library: { path: '/projects/repo/.locus-map', folder: '.locus-map' },
    folder: '.locus-map/pending',
    sourcePath: 'pending/pending.mjs',
    documentLabel: 'Built map not created yet',
    onOpenProject() {},
    onRevealProject() {},
    onOpenSource() {},
    onRevealSource() {},
  }));
  const docSlice = unbuiltHtml.slice(unbuiltHtml.indexOf('data-editor-action="document"'), unbuiltHtml.indexOf('data-editor-action="source"'));
  const sourceSlice = unbuiltHtml.slice(unbuiltHtml.indexOf('data-editor-action="source"'));
  assert(!docSlice.includes('data-path-action="copy"'), 'unbuilt document row must not offer a copy path button');
  assert(sourceSlice.includes('data-path-action="copy"'), 'unbuilt source row must offer a copy path button');

  // Shared ProjectLocation hides host Finder/Zed actions while preserving selectable text and portable copy.
  const sharedLocHtml = renderToStaticMarkup(React.createElement(ProjectLocation, {
    workspace: { name: 'repo', shared: true, projectAvailable: true, zedAvailable: false, fileManagerAvailable: false },
    library: { folder: '.locus-map' },
    relativePath: 'billing/billing.locus-map.json',
    onOpenProject() {},
    onRevealProject() {},
    onOpenDocument() {},
    onRevealDocument() {},
  }));
  assert(!sharedLocHtml.includes('data-path-action="reveal"'));
  assert(!sharedLocHtml.includes('data-path-action="zed"'));
  assert(sharedLocHtml.includes('data-path-action="copy"'));

  // Shared Inspector hides host Finder/Zed controls and resists prototype keys like toString/constructor.
  const model = fixture(), node = model.nodes[0];
  node.sources = ['toString', 'constructor', 'reports/summary.html'];
  const token = 'Y29udGV4dA.' + 'a'.repeat(43);
  const htmlHref = `http://127.0.0.1:4321/demo/reports/summary.html?t=${token}`;
  model.reading = {
    files: {
      toString: { kind: 'original', sourcePath: 'reports/summary.html' },
    },
    items: { [node.id]: ['toString'] },
  };
  const sharedInspectorHtml = render(model, 'node', node.id, {
    originalBinding: {
      shared: true,
      originalHtmlUrls: {
        'file:toString': htmlHref,
        'source:reports/summary.html': htmlHref,
      },
      client: { openOriginal() {}, revealOriginal() {}, openSourceFile() {}, revealSourceFile() {} },
    },
  });
  assert(!sharedInspectorHtml.includes('data-path-action="reveal"'));
  assert(!sharedInspectorHtml.includes('data-path-action="zed"'));
  assert(!sharedInspectorHtml.includes('--source-root'));
  assert(sharedInspectorHtml.includes(`href="${htmlHref}"`));
  assert(sharedInspectorHtml.includes('data-path-action="copy"'));

  // CSS hygiene: tooltip wrapping, left-aligned link tooltips, non-clipping source path label, and dead rules removed.
  const detailsCss = readFileSync(new URL('../../src/viewer/details/details.css', import.meta.url), 'utf8');
  const viewChainCss = readFileSync(new URL('../../src/viewer/viewChain.css', import.meta.url), 'utf8');
  assert(!detailsCss.includes('.lm-open-original'));
  assert(!viewChainCss.includes('.lm-editor-action-source'));
  assert(!detailsCss.includes('.lm-source-reference .lm-source-path > span {'), 'source path overflow rule must not target .lm-file-actions');
  assert(detailsCss.includes('.lm-source-reference .lm-source-path > span:not(.lm-file-actions)'));
  assert(detailsCss.includes('.lm-link-actions .lm-file-action-tip { left: 0; right: auto; }'));
  assert(viewChainCss.includes('max-width: min(240px, 70vw)'));

  // Shared unbuilt topic hides body Open source in Zed button while keeping Copy path.
  const unbuiltDoc = { id: 'pending/pending.locus-map.json', title: 'Pending', status: 'unbuilt', sourcePath: 'pending/pending.mjs' };
  const sharedUnbuiltHtml = renderToStaticMarkup(React.createElement(UnbuiltTopicScreen, {
    doc: unbuiltDoc,
    catalog: { workspace: { name: 'repo', shared: true, zedAvailable: false }, library: { folder: '.locus-map' } },
    onOpenSource() {},
  }));
  assert.match(sharedUnbuiltHtml, /aria-label="Locus Map home"/u);
  assert(!sharedUnbuiltHtml.includes('Open source in Zed'), 'shared unbuilt screen must hide body Zed button');
  assert(sharedUnbuiltHtml.includes('Copy path'), 'shared unbuilt screen must retain Copy path');
  const operatorUnbuiltHtml = renderToStaticMarkup(React.createElement(UnbuiltTopicScreen, {
    doc: unbuiltDoc,
    catalog: { workspace: { name: 'repo', shared: false, zedAvailable: true }, library: { folder: '.locus-map', path: '/projects/repo/.locus-map' } },
    onOpenSource() {},
  }));
  assert(operatorUnbuiltHtml.includes('Open source in Zed'), 'operator unbuilt screen must render body Zed button');

  // ProjectLocation hover hint resets when the copy timer fires only if that copy action is still active.
  const copiedHint = updateLocationHint(null, 'document', 'copy', 'Copied', '.locus-map/a.json', undefined);
  assert.equal(copiedHint.label, 'Copied');
  const resetHint = updateLocationHint(copiedHint, 'document', 'copy', 'Copy path — .locus-map/a.json', '.locus-map/a.json', undefined, { ifCurrent: true });
  assert.equal(resetHint.label, 'Copy path');
  const otherHint = updateLocationHint(copiedHint, 'document', 'reveal', 'Reveal in Finder — .locus-map/a.json', '.locus-map/a.json', undefined);
  assert.equal(updateLocationHint(otherHint, 'document', 'copy', 'Copy path — .locus-map/a.json', '.locus-map/a.json', undefined, { ifCurrent: true }), otherHint);
  assert.equal(updateLocationHint(null, 'document', 'copy', 'Copy path — .locus-map/a.json', '.locus-map/a.json', undefined, { ifCurrent: true }), null);

  // Citations and evidence sources past the 512 eager-probe cap retain enabled Zed and Reveal buttons.
  const tailModel = fixture(), tailNode = tailModel.nodes[0];
  const hash = 'sha256:' + 'a'.repeat(64);
  tailNode.sources = ['docs/source-513.md'];
  tailModel.evidence['ev-513'] = {
    state: 'available',
    source: { type: 'document', path: 'docs/evidence-513.md', contentHash: hash },
    freshness: { status: 'unchanged', checkedContentHash: hash },
  };
  tailNode.evidence = ['ev-513'];
  const tailHtml = render(tailModel, 'node', tailNode.id, {
    originalBinding: {
      sourceFiles: { 'docs/source-0.md': { zed: 'available', reveal: 'available' } },
      sourceActions: { zed: 'available', reveal: 'available' },
      fileManagerName: 'Finder',
      client: { openSourceFile() {}, revealSourceFile() {} },
    },
  });
  const citedStart = tailHtml.indexOf('docs/source-513.md');
  assert(citedStart !== -1, '513th cited source missing from Inspector HTML');
  const citedRow = tailHtml.slice(citedStart, tailHtml.indexOf('</li>', citedStart));
  assert(citedRow.includes('data-path-action="zed"') && !citedRow.includes('aria-disabled="true"'), '513th cited source must keep enabled Zed button');
  assert(citedRow.includes('data-path-action="reveal"'), '513th cited source must keep enabled Reveal button');
  const evidenceStart = tailHtml.indexOf('docs/evidence-513.md');
  assert(evidenceStart !== -1, '513th evidence source missing from Inspector HTML');
  const evidenceRow = tailHtml.slice(evidenceStart, tailHtml.indexOf('</li>', evidenceStart));
  assert(evidenceRow.includes('data-path-action="zed"') && !evidenceRow.includes('aria-disabled="true"'), '513th evidence source must keep enabled Zed button');
  assert(evidenceRow.includes('data-path-action="reveal"'), '513th evidence source must keep enabled Reveal button');

  // Line-range citations resolve base file paths consistently while preserving displayed/copy text and rejecting non-file citations.
  assert.equal(citationFilePath('src/authoring/buildDiagram.mjs:60-82'), 'src/authoring/buildDiagram.mjs');
  assert.equal(citationFilePath('src/authoring/buildDiagram.mjs:60'), 'src/authoring/buildDiagram.mjs');
  assert.equal(citationFilePath('docs/plain.md'), 'docs/plain.md');
  for (const invalid of [
    'https://example.com/a.js',
    '/abs/path.js',
    '../escape.js:1-2',
    'src/a.mjs:20-10',
    'src/a.mjs:0',
    'src/a.mjs:foo',
    '\u200B',
    'docs/plain\u200B.md',
  ]) {
    assert.equal(citationFilePath(invalid), null, `expected null for ${invalid}`);
  }
  const rangeModel = fixture(), rangeNode = rangeModel.nodes[0];
  rangeNode.sources = ['docs/plain.md', 'src/authoring/buildDiagram.mjs:60-82', 'reports/summary.html:10-20'];
  const rangeHtmlHref = `http://127.0.0.1:4321/demo/reports/summary.html?t=${token}`;
  const rangeHtml = render(rangeModel, 'node', rangeNode.id, {
    originalBinding: {
      sourceFiles: {
        'docs/plain.md': { zed: 'available', reveal: 'available' },
        'src/authoring/buildDiagram.mjs': { zed: 'available', reveal: 'available' },
        'reports/summary.html': { zed: 'available', reveal: 'available' },
      },
      sourceActions: { zed: 'available', reveal: 'available' },
      originalHtmlUrls: { 'source:reports/summary.html': rangeHtmlHref },
      fileManagerName: 'Finder',
      client: { openSourceFile() {}, revealSourceFile() {} },
    },
  });
  const rangeStart = rangeHtml.indexOf('src/authoring/buildDiagram.mjs:60-82');
  assert(rangeStart !== -1, 'line-range citation text must be preserved in Inspector');
  const rangeRow = rangeHtml.slice(rangeStart, rangeHtml.indexOf('</li>', rangeStart));
  assert(rangeRow.includes('aria-label="Copy path — src/authoring/buildDiagram.mjs:60-82"'), 'Copy path must preserve line-range citation');
  assert(rangeRow.includes('data-path-action="zed"') && !rangeRow.includes('aria-disabled="true"'), 'line-range citation must enable Zed');
  assert(rangeRow.includes('data-path-action="reveal"'), 'line-range citation must enable Reveal');
  const htmlRangeStart = rangeHtml.indexOf('reports/summary.html:10-20');
  const htmlRangeRow = rangeHtml.slice(htmlRangeStart, rangeHtml.indexOf('</li>', htmlRangeStart));
  assert(htmlRangeRow.includes(`href="${rangeHtmlHref}"`), 'HTML line-range citation must resolve browser link via base path');

  // Non-file and invisible-text citations (URL, absolute path, bare U+200B) must never receive fallback Finder/Zed actions.
  const nonFileModel = fixture(), nonFileIndexes = indexModel(nonFileModel);
  const fakeNode = { ...nonFileModel.nodes[0], sources: ['https://example.com/spec', '/etc/passwd', '\u200B'] };
  nonFileModel.nodes = [fakeNode, ...nonFileModel.nodes.slice(1)];
  nonFileIndexes.nodesById.set(fakeNode.id, fakeNode);
  const nonFileHtml = renderToStaticMarkup(React.createElement(Inspector, {
    model: nonFileModel,
    indexes: nonFileIndexes,
    focus: { kind: 'node', id: fakeNode.id },
    assetUrls: new Map(),
    onChoose() {},
    onClose() {},
    originalBinding: {
      sourceFiles: { 'docs/plain.md': { zed: 'available', reveal: 'available' } },
      sourceActions: { zed: 'available', reveal: 'available' },
      fileManagerName: 'Finder',
      client: { openSourceFile() {}, revealSourceFile() {} },
    },
  }));
  const nonFileSection = nonFileHtml.slice(nonFileHtml.indexOf('lm-cited-sources'), nonFileHtml.indexOf('</ul>', nonFileHtml.indexOf('lm-cited-sources')));
  assert(nonFileSection.includes('https://example.com/spec') && nonFileSection.includes('/etc/passwd'));
  assert(!nonFileSection.includes('data-path-action="zed"'), 'non-file citations must not render Zed buttons');
  assert(!nonFileSection.includes('data-path-action="reveal"'), 'non-file citations must not render Reveal buttons');
});

test('the compact header names nodes and unnamed relations, with collapsed secondary lists', () => {
  const model = fixture(), node = model.nodes[0];
  const nodeHtml = render(model, 'node', node.id, { onSetPathEndpoint() {} });
  assert.match(nodeHtml, /<details class="lm-card-section lm-connections"[^>]*><summary>Connections in this diagram/);
  assert.match(nodeHtml, /<details class="lm-card-section lm-evidence-section"[^>]*><summary>Sources/);
  assert.equal(nodeHtml.includes('>From</button>') && nodeHtml.includes('>To</button>'), true);
  assert(nodeHtml.indexOf(node.label) < nodeHtml.indexOf('lm-inspector-controls'));
  const source = JSON.parse(readFileSync(new URL('../fixtures/authoring/diagram-source-c4.map.json', import.meta.url)));
  delete source.relations[0].label;
  const diagram = compileDiagramSource(source).model;
  const unnamed = diagram.edges[0];
  const endpoints = [unnamed.from, unnamed.to].map(id => diagram.nodes.find(item => item.id === id).label);
  assert(render(diagram, 'edge', unnamed.id).includes('>' + endpoints.join(' → ') + '</h2>'));
  assert(!nodeHtml.includes('lm-inspector-material'), 'cards without attachments must not render a header material picker');
});

test('header material selector handles missing sourcePath fallbacks, initialMaterialId, assignment order, and local disabled reasons', () => {
  const model = fixture(), node = model.nodes[0];
  node.body = 'Shared card note.';
  model.reading = {
    files: {
      runbook: { kind: 'original', sourcePath: 'docs/ops/runbooks/publish-score-service.md' },
      sketch: { kind: 'canvas', name: 'sketch.excalidraw', canvasId: 'c1', format: 'excalidraw', title: 'Client / Server' },
      embedded: { kind: 'markdown', name: 'local-notes.md', text: '# Embedded notes', images: {} },
      comparison: { kind: 'original', sourcePath: 'experiments/v5-models/20261211-run9-v5-gates-comparison.md' },
    },
    items: { [node.id]: ['runbook', 'sketch', 'embedded', 'comparison'] },
  };
  const html = render(model, 'node', node.id, {
    initialMaterialId: 'comparison',
    originalBinding: {
      originals: { comparison: 'Zed is not installed.' },
      originalReveals: { comparison: 'Folder unavailable.' },
      fileManagerName: 'Finder',
    },
  });
  assert(html.includes('data-material-active="comparison"'), 'initialMaterialId must select the requested material in the header');
  assert(html.includes('aria-selected="true" data-material-option="comparison"'), 'listbox must mark initialMaterialId selected');
  const order = [...html.matchAll(/data-material-option="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(order, ['runbook', 'sketch', 'embedded', 'comparison'], 'options must stay in exact assignment order');
  assert(html.includes('title="Client / Server"') && html.includes('title="local-notes.md"'),
    'missing sourcePath must fall back to canvas title or file name');
  const sketch = render(model, 'node', node.id, { initialMaterialId: 'sketch' });
  assert(sketch.includes('class="lm-material-path-file">Client / Server</span>'),
    'a slash in a canvas title must not turn part of the title into a directory');
  assert(html.includes('aria-description="Zed is not installed."') && html.includes('Zed is not installed.'),
    'unavailable Zed must preserve disabled reason in header action and provenance');
  assert(html.includes('aria-description="Folder unavailable."'), 'unavailable Reveal must preserve disabled reason');

  // Selecting a material without sourcePath omits path actions while keeping its header fallback and packaged provenance.
  const noSourceHtml = render(model, 'node', node.id, { initialMaterialId: 'embedded' });
  const headerSlice = noSourceHtml.slice(noSourceHtml.indexOf('lm-inspector-top'), noSourceHtml.indexOf('lm-inspector-reader'));
  assert(headerSlice.includes('data-material-active="embedded"') && headerSlice.includes('local-notes.md'));
  assert(!headerSlice.includes('data-path-action="copy"') && !headerSlice.includes('data-path-action="zed"'),
    'file without sourcePath must not render path actions');
  const reader = noSourceHtml.slice(noSourceHtml.indexOf('lm-inspector-reader'));
  assert(reader.includes('Packaged file') && !reader.includes('<code>local-notes.md</code>'),
    'the body should indicate a packaged file without repeating the header name');
});

test('Markdown reading hides only the initial YAML mapping and retains tables, code and the original', () => {
  const model = fixture(), node = model.nodes[0];
  node.body = '';
  const body = '# Protocol\n\n- Check rows\n\n| Field | Rule |\n| --- | --- |\n| date | **required** |\n\n---\n\n```yaml\nstatus: visible\n```\n\nFinal paragraph.';
  const file = { kind: 'markdown', name: 'protocol.md', images: {}, text: '---\r\ntitle: Hidden title\r\nstatus: ready\r\n---\r\n' + body };
  model.reading = { files: { file }, items: { [node.id]: ['file'] } };
  const reading = () => render(model, 'node', node.id).split('class="lm-markdown-source"')[0];
  const html = reading();
  assert.match(html, /<h1 data-heading-id="protocol" data-heading-line="5"[^>]*>Protocol<\/h1>/);
  for (const text of ['<li>Check rows</li>', '<th>Field</th>', '<strong>required</strong>', '<hr', '<code>status: visible', 'Final paragraph.']) assert(html.includes(text), text);
  assert(!html.includes('Hidden title') && !html.includes('lm-author-note'));
  assert(render(model, 'node', node.id).includes('title: Hidden title'));
  for (const prefix of ['---\nOrdinary prose.\n---\n', '---\nstatus: unterminated\n', '---\nstatus: [bad YAML\n---\n']) {
    file.text = prefix + body;
    assert(reading().includes(prefix.split('\n')[1]), prefix);
  }
});

test('the reading grammar preserves saved image catalogs and supplies plain alt text', () => {
  const model = fixture(), node = model.nodes[0], asset = Object.keys(model.assets)[0];
  const file = { kind: 'markdown', name: 'image.md', images: { 'chart.png': asset }, text: '\uFEFF# Chart\n\n![**Measured** `rows`](chart.png)' };
  model.reading = { files: { f: file }, items: { [node.id]: ['f'] } };
  const show = () => render(model, 'node', node.id, { assetUrls: new Map([[asset, 'blob:chart']]) });
  assert.match(show(), /<h1 data-heading-id="chart" data-heading-line="1"[^>]*>Chart<\/h1>.*alt="Measured rows"/s);
  file.text = '---\n[chart]: chart.png\n---\n\n![Referenced plot][chart]';
  assert.match(show(), /<img src="blob:chart" alt="Referenced plot"/);
  file.text = '| Column |\n| --- |\n| One | ![Saved image](chart.png) |';
  assert.match(show(), /<img src="blob:chart" alt="Saved image"/);
  file.images['other.png'] = asset;
  file.text = '---\n[ref]: chart.png\n---\n\n![From reference][ref]\n\n| Column |\n| --- |\n| One | ![Extra cell](other.png) |';
  for (const alt of ['From reference', 'Extra cell']) assert(show().includes(`alt="${alt}"`));
});

test('Inspector renders LaTeX in notes and attached Markdown while keeping code and invalid math readable', () => {
  const model = fixture(), node = model.nodes[0], edge = model.edges[0];
  node.bodyFormat = edge.bodyFormat = 'commonmark-v1';
  node.body = String.raw`Area $A = \pi r^2$. **Read more**. \(x_i\).`;
  edge.body = String.raw`Slope $\frac{dy}{dx}$.`;
  const file = { kind: 'markdown', name: 'math.md', images: {}, text: [
    '## Equations',
    '| Expression |',
    '| --- |',
    '| $x^2$ |',
    '',
    '$$',
    String.raw`\frac{1}{2}`,
    '$$',
    '',
    String.raw`\[\sum_{i=1}^n i\]`,
    '',
    'Price: $5 or $20.',
    '',
    'Source: `$x^2$`. Escaped: \\$x^2$.',
    '',
    '```text',
    '$$ a $$',
    '```',
    '',
    String.raw`Invalid $\frac{1}$.`,
  ].join('\n') };
  model.reading = { files: { file }, items: { [node.id]: ['file'] } };

  const html = render(model, 'node', node.id).split('class="lm-markdown-source"')[0];
  assert.equal((html.match(/<math\b/gu) ?? []).length, 5);
  assert.equal((html.match(/class="katex-display"/gu) ?? []).length, 2);
  assert.match(html, /<strong>Read more<\/strong>/);
  assert.match(html, /Price: \$5 or \$20\./);
  assert.match(html, /<code>\$x\^2\$<\/code>\. Escaped: \$x\^2\$/);
  assert.match(html, /<code>\$\$ a \$\$\n<\/code>/);
  assert(html.includes(String.raw`<code>\frac{1}</code>`));
  assert.match(render(model, 'edge', edge.id), /<math\b/);
  file.text = String.raw`$\includegraphics{https://example.test/chart.png}$`;
  assert(!render(model, 'node', node.id).includes('<img'));
});

test('math recognition preserves a saved Markdown image catalog and its labels', () => {
  const model = fixture(), node = model.nodes[0], asset = Object.keys(model.assets)[0];
  const file = { kind: 'markdown', name: 'chart.md', images: { 'chart.png': asset }, text: '$![Saved chart](chart.png)$' };
  model.reading = { files: { file }, items: { [node.id]: ['file'] } };
  const show = () => render(model, 'node', node.id, { assetUrls: new Map([[asset, 'blob:chart']]) });
  assert.match(show(), /<img src="blob:chart" alt="Saved chart"/);
  file.text = 'Formula $x^2$. ![Chart for $x^2$](chart.png)';
  const html = show();
  assert.match(html, /<math\b/);
  assert.match(html, /<img src="blob:chart" alt="Chart for \$x\^2\$"/);
});

test('ambiguous math delimiters preserve Markdown code, links and literal HTML', () => {
  const model = fixture(), node = model.nodes[0];
  node.bodyFormat = 'commonmark-v1';
  const documents = [
    ['The prefix $5 leads to `echo x$` in shell.', /<code>echo x\$<\/code>/],
    ['$$\n\nExample:\n\n```text\npay $$\n```\n\nAfter.', /<code>pay \$\$\n<\/code><\/pre><p>After\.<\/p>/],
    ['Price $5 on [this page](https://example.test/fees$).', /href="https:\/\/example\.test\/fees\$"/],
    ['Literal $5 then <b>estimated$</b>.', /&lt;b&gt;<\/span>estimated\$<span>&lt;\/b&gt;/],
  ];
  for (const [text, expected] of documents) {
    node.body = text;
    assert.match(render(model, 'node', node.id), expected);
  }
});

test('Inspector renders GFM pipe tables in commonmark-v1 notes with scroll wrapper and safety intact', () => {
  const model = fixture(), node = model.nodes[0], edge = model.edges[0];
  node.bodyFormat = edge.bodyFormat = 'commonmark-v1';
  node.body = [
    '| Допущение | Политика | Область | Суть ограничения |',
    '| --- | :---: | --- | --- |',
    '| `20261012-news-development-time` | `block` | `development_only` | [doc](https://example.test/doc) ![bad](data:text/html,x) <script>bad()</script> |',
  ].join('\n');
  edge.body = '| Step | Metric |\n| --- | ---: |\n| 1 | $x^2$ |';
  const nodeHtml = render(model, 'node', node.id);
  assert(nodeHtml.includes('<blockquote class="lm-author-note"'));
  assert(nodeHtml.includes('<div class="lm-table-scroll" tabindex="0"><table>'));
  assert(nodeHtml.includes('<th>Допущение</th>'));
  assert(nodeHtml.includes('<th style="text-align:center">Политика</th>'));
  assert(nodeHtml.includes('<code>20261012-news-development-time</code>'));
  assert(nodeHtml.includes('href="https://example.test/doc"'));
  assert(!nodeHtml.includes('<img') && !nodeHtml.includes('<script>'));
  assert(nodeHtml.includes('&lt;script&gt;bad()&lt;/script&gt;'));
  const edgeHtml = render(model, 'edge', edge.id);
  assert(edgeHtml.includes('<div class="lm-table-scroll" tabindex="0"><table>'));
  assert(edgeHtml.includes('<th style="text-align:right">Metric</th>'));
  assert.match(edgeHtml, /<math\b/);
});
