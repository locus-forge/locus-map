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
const { HtmlPreview } = await loadJsxModule('../../src/viewer/details/HtmlPreview.jsx');
const { htmlUrl, htmlFrameUrl, htmlMetaFor, formatByteSize } = await loadJsxModule('../../src/viewer/details/ReadingFiles.jsx');
const { ProjectLocation } = await loadJsxModule('../../src/viewer/ProjectLocation.jsx');
const { UnbuiltTopicScreen } = await loadJsxModule('../../src/viewer/UnbuiltTopicScreen.jsx');
const { projectRelativePath } = await loadJsxModule('../../src/viewer/PathActions.jsx');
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

test('linked card shows its note and sources without duplicate link controls', () => {
  const model = selfMap(), chain = selfChain();
  const overview = projectView(model, chain, chain.rootViewId);
  const node = overview.nodes.find(item => item.id === 'node-system');
  const link = chain.links.find(item => item.trigger === node.id);
  const target = chain.views.find(view => view.id === link.toViewId);
  const html = render(overview, 'node', node.id, { detailTarget: { viewId: target.id, title: target.title }, onPreview() {}, onSaveTemplate() {} });
  const order = ['header', 'note', 'sources'].map(name => sectionPosition(html, name));
  assert.ok(order.every(position => position >= 0));
  assert.deepEqual(order, [...order].sort((left, right) => left - right));
  assert.ok(html.includes(node.body), 'authored note stays visible');
  assert.ok(html.includes('<div class="lm-note-primary" data-card-section="note">'));
  assert.ok(!html.includes('lm-author-note-toggle'));
  assert.equal(html.includes('lm-body-paragraphs'), false);
  assert.equal(sectionPosition(html, 'details'), -1);
  assert.ok(!html.includes('lm-document-type') && !html.includes('data-status="current">Current'));
  for (const removed of ['Diagram details', 'Connections in this diagram', 'lm-connections', 'lm-responsibility', 'lm-card-library', 'Essence', 'Role in this view', '>Conditions<', '>Relations<']) {
    assert.equal(html.includes(removed), false, removed);
  }
  assert.equal((html.match(/Freshness not established for 1 sources/gu) || []).length, 1);
  assert.ok(html.includes('aria-label="Back to previous details"'));
  assert.ok(html.includes('aria-label="Save layout to library"') && html.includes('title="Save layout to library"'));
  assert.ok(html.includes('data-fit-height="true"'));
});

test('relationship header identifies the action and marks only a standalone note', () => {
  const model = selfMap(), chain = selfChain();
  const view = projectView(model, chain, 'request-sequence');
  const edge = view.edges.find(item => item.id === 'message-store');
  const html = render(view, 'edge', edge.id, { onSaveTemplate() {} });
  assert.ok(sectionPosition(html, 'header') >= 0);
  assert.ok(visibleText(html).includes(edge.label));
  assert.equal(html.split(edge.label).length - 1, 1, 'action appears once');
  assert.doesNotMatch(html, /lm-note-badge/);
  const annotated = structuredClone(view);
  annotated.edges.find(item => item.id === edge.id).body = 'Write the first request to storage.';
  const note = render(annotated, 'edge', edge.id);
  assert.ok(note.includes(`aria-label="Note — ${edge.label}"`));
  assert.ok(visibleText(note).includes('Write the first request to storage.'));
  assert.ok(!visibleText(note).includes(edge.label));
  for (const removed of ['Diagram details', 'Connections in this diagram', 'lm-endpoints', 'lm-condition', 'Other outcomes', 'Save layout to library']) {
    assert.equal(html.includes(removed), false, removed);
  }
  assert.equal(sectionPosition(html, 'context'), -1);
});

test('only an opted-in available target exposes a preview, never a second navigation action', () => {
  const model = selfMap(), chain = selfChain(), overview = projectView(model, chain, chain.rootViewId);
  const link = chain.links[0], target = chain.views.find(view => view.id === link.toViewId);
  const detailTarget = { viewId: target.id, title: target.title };
  const inspect = props => render(overview, 'node', link.trigger, { detailTarget, onPreview() {}, ...props });
  const disabled = inspect({ previewLinks: true, detailTarget: { ...detailTarget, disabled: true, diagnostic: 'Ambiguous link' } });
  const enabled = inspect({ previewLinks: true });
  assert.ok(enabled.includes(`Preview diagram: ${target.title}`));
  assert.ok(disabled.includes('Ambiguous link'));
  for (const html of [inspect(), disabled, inspect({ previewLinks: true, detailTarget: undefined })]) {
    assert.equal(html.includes('lm-preview-action'), false);
  }
  assert.equal(enabled.includes('lm-details-action'), false);
});

test('contract card text contains no model, edge or view IDs and no legacy display codes', () => {
  const model = selfMap(), chain = selfChain(), overview = projectView(model, chain, chain.rootViewId);
  const nodeText = visibleText(render(overview, 'node', 'node-system', { detailTarget: { viewId: 'request-sequence', title: 'Source-backed authoring' } }));
  const detail = projectView(model, chain, 'request-sequence');
  const edgeText = visibleText(render(detail, 'edge', 'message-store'));
  for (const text of [nodeText, edgeText]) {
    for (const id of [model.id, ...model.nodes.map(item => item.id), ...model.edges.map(item => item.id), ...chain.views.map(view => view.id)]) assert.equal(text.includes(id), false, id);
    assert.equal(/\b(?:V\d+|A\d{2}|G\d{2})\b/u.test(text), false);
    assert.equal(text.includes('Claim: current'), false);
  }
});

test('node inspector omits auto-generated connection rows and condition summaries while preserving note and sources', () => {
  const model = selfMap(), chain = selfChain(), view = projectView(model, chain, 'request-sequence');
  const html = render(view, 'node', 'node-api');
  assert.equal(sectionPosition(html, 'connections'), -1);
  assert.equal(sectionPosition(html, 'description'), -1);
  assert.equal(sectionPosition(html, 'conditions'), -1);
  assert.equal(html.includes('lm-relations'), false);
  assert.ok(sectionPosition(html, 'header') >= 0);
  assert.ok(sectionPosition(html, 'note') > sectionPosition(html, 'header'));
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
  node.sources = ['docs/context.md'];
  const html = render(model);
  assert(html.includes('Sources · 5') && html.includes('>docs/context.md</code>'));
  assert(!html.includes('Cited, not verified'));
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

test('diagram-profile note renders Markdown blocks and inline code without repeating technical metadata', () => {
  const model = fixture(), node = model.nodes.find(item => item.id === 'api'), edge = model.edges[0];
  // The panel reads only the profile name; indexing keeps validating the unprofiled fixture.
  const profiled = (kind = 'node', id = 'api') => renderToStaticMarkup(React.createElement(Inspector, {
    model: { ...model, presentationProfile: 'editorial-v2' }, indexes: indexModel(model), focus: { kind, id },
    assetUrls: new Map(), onClose() {} }));
  node.technical = { ...node.technical, responsibility: 'Accepts orders' };
  node.body = 'Reads `cart` first.\n\n## Limits\n- never calls `payments`\n- one writer\n\n```sh\nnpm start\n```';
  let html = profiled();
  assert.equal(html.includes('lm-responsibility'), false);
  assert.equal(html.includes('Diagram details'), false);
  assert.ok(html.includes('<p>Reads <code class="lm-inline-code">cart</code> first.</p>'));
  assert.ok(html.includes('<h3>Limits</h3>'));
  assert.ok(html.includes('<li>never calls <code class="lm-inline-code">payments</code></li>'));
  assert.ok(html.includes('Copy command'));
  node.body = 'Accepts orders\n\n```js\nkept as text\n```';
  html = profiled();
  assert.ok(html.includes('kept as text'), 'details outside the grammar stay visible as plain paragraphs');
  assert.equal(html.split('Accepts orders').length - 1, 1);
  edge.body = 'Calls `reserve(order_id)` once; a lone ` stays literal.';
  html = profiled('edge', edge.id);
  assert.ok(html.includes('Calls <code class="lm-inline-code">reserve(order_id)</code> once; a lone ` stays literal.'));
});

test('inspector body omits Connections and Related links while preserving Sources', () => {
  const model = fixture(), node = model.nodes.find(item => item.id === 'api');
  node.links = [{ label: 'Architecture notes', href: 'https://example.com/architecture' }];
  const html = render(model);
  assert.equal(sectionPosition(html, 'connections'), -1);
  assert.equal(sectionPosition(html, 'description'), -1);
  assert.equal(sectionPosition(html, 'links'), -1);
  assert.ok(sectionPosition(html, 'sources') > sectionPosition(html, 'note'));
  assert.equal(html.includes('Related links'), false);
  assert.equal(html.includes('Connections in this diagram'), false);
  assert.equal(html.includes('Diagram details'), false);
});

test('public camera controls exclude annotation and Escape remains owned by the focused canvas', () => {
  const viewer = readFileSync(new URL('../../src/viewer/DiagramViewer.jsx', import.meta.url), 'utf8');
  const zoomButtons = readFileSync(new URL('../../src/viewer/ZoomButtons.jsx', import.meta.url), 'utf8');
  assert.ok(viewer.includes('stageRef.current?.contains(document.activeElement)'));
  assert.ok(viewer.includes('getSceneElements().filter(element => !isGuideElement(model, element))'));
  assert.ok(viewer.includes("initialFraming = 'fit'"));
  assert.ok(viewer.includes("initialFraming === 'readable'"));
  assert.ok(viewer.includes('frameReadableGraph(api, graph, model.nodes[0]?.id)'));
  assert.ok(viewer.includes('<ZoomButtons'));
  for (const label of ['Diagram framing', '>Readable<', '>Fit<']) assert.ok(viewer.includes(label), label);
  for (const label of ['Current zoom', 'Zoom out', 'Zoom in']) assert.ok(zoomButtons.includes(label), label);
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
  const href = `/html/prediction/reports/full.html?t=${token}`;
  const frameHref = `/html-frame/prediction/reports/full.html?t=${token}`;
  model.reading = { files: { report: { kind: 'original', sourcePath: 'reports/full.html' },
    guide: { kind: 'markdown', name: 'guide.md', text: '# Supporting material', images: {} } }, items: { [node.id]: ['report', 'guide'] } };
  const html = render(model, 'node', node.id, {
    originalBinding: {
      originalHtmlUrls: { 'file:report': href },
      originalHtmlFrameUrls: { 'file:report': frameHref },
      originalHtmlMeta: { 'file:report': { size: 59392 } },
    },
  });
  assert(html.includes('available as a separate original') && html.includes(`href="${href}"`));
  assert(html.includes('lm-reading-html-actions') && html.includes('data-html-preview-action=""')
    && html.includes('Preview HTML · 58 KB') && html.includes('lm-html-open-browser')
    && html.includes('Open in browser ↗'));
  assert(html.includes('Open full original HTML') && html.includes('data-material-picker=""') && html.includes('aria-expanded="false"')
    && html.includes('data-material-option="guide"') && !html.includes('Supporting material'));
  assert(!html.includes('lm-material-tabs') && !html.includes('lm-material-source-top'));

  // Cited HTML sources and evidence records open through the same validated HTML URL allowlist,
  // and raw URL serialization (dot segments, backslashes, encoded traversal, absolute/legacy URLs) is rejected before URL normalization.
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
  // file:report renders in header action + body "Open in browser ↗", plus cited source + evidence.
  assert.equal(validAll.split(`href="${href}"`).length - 1, 4, 'all Inspector HTML link surfaces accept canonical relative HTML URLs');

  // Encoded non-ASCII filenames (e.g. UTF-8 bytes) remain valid while non-canonical/malformed encodings stay rejected.
  const utf8Href = `/html/prediction/reports/%D0%BE%D1%82%D1%87%D0%B5%D1%82.html?t=${token}`;
  const utf8FrameHref = `/html-frame/prediction/reports/%D0%BE%D1%82%D1%87%D0%B5%D1%82.html?t=${token}`;
  assert.equal(htmlUrl(utf8Href), utf8Href);
  assert.equal(htmlFrameUrl(utf8FrameHref), utf8FrameHref);
  assert.equal(htmlUrl(utf8FrameHref), undefined, 'htmlUrl must reject /html-frame/ paths');
  assert.equal(htmlFrameUrl(utf8Href), undefined, 'htmlFrameUrl must reject /html/ paths');

  const malformedUrls = [
    `http://127.0.0.1:1234/prediction/reports/full.html?t=${token}`,
    `http://127.0.0.1:1234/html/prediction/reports/full.html?t=${token}`,
    `http://127.0.0.1:1234/report/report.${'a'.repeat(43)}`,
    `/html/prediction/a/../reports/full.html?t=${token}`,
    `/html/prediction/./reports/full.html?t=${token}`,
    `/html/prediction\\reports\\full.html?t=${token}`,
    `/html/prediction/reports//full.html?t=${token}`,
    `/html/prediction/%2e%2e/reports/full.html?t=${token}`,
    `/html/prediction/%2E%2E/reports/full.html?t=${token}`,
    `/html/prediction/%25/reports/full.html?t=${token}`,
    `/html/prediction/%252e%252e/reports/full.html?t=${token}`,
    `/html/prediction/%2f/reports/full.html?t=${token}`,
    `/html/prediction/%5c/reports/full.html?t=${token}`,
    `/html/prediction/reports/%61.html?t=${token}`,
    `/html/prediction/reports/%ZZ.html?t=${token}`,
    `/html/prediction/reports/%00.html?t=${token}`,
    `/html/prediction/reports/full.html?t=${token}#frag`,
    `/html/prediction/reports/full.html?t=${token}&extra=1`,
    `//127.0.0.1/html/prediction/reports/full.html?t=${token}`,
    'javascript:alert(1)',
  ];
  for (const badHref of malformedUrls) {
    assert.equal(htmlUrl(badHref), undefined, `expected htmlUrl to reject ${badHref}`);
    assert.equal(htmlFrameUrl(badHref.replace('/html/', '/html-frame/')), undefined, `expected htmlFrameUrl to reject ${badHref}`);
    const rendered = render(model, 'node', node.id, {
      originalBinding: {
        originalHtmlUrls: {
          'file:report': badHref,
          'source:reports/cited.html': badHref,
          [`evidence:${evId}`]: badHref,
        },
        originalHtmlFrameUrls: {
          'file:report': badHref.replace('/html/', '/html-frame/'),
        },
      },
    });
    assert(!rendered.includes(`href="${badHref}"`), `expected all surfaces to reject ${badHref}`);
    assert(!rendered.includes('data-html-preview-action'), `expected Preview HTML button omitted for ${badHref}`);
  }
});

test('originalHtmlMeta renders byte sizes and unavailable reasons across original, report, cited source, and evidence surfaces', () => {
  assert.equal(formatByteSize(0), '0 B');
  assert.equal(formatByteSize(512), '512 B');
  assert.equal(formatByteSize(1024), '1 KB');
  assert.equal(formatByteSize(1536), '1.5 KB');
  assert.equal(formatByteSize(59392), '58 KB');
  assert.equal(formatByteSize(5_347_738), '5.1 MB');
  assert.equal(htmlMetaFor({}, 'file', 'toString'), undefined);
  assert.equal(htmlMetaFor({ 'file:r': { size: 2048 } }, 'file', 'r').size, 2048);

  const model = fixture(), node = model.nodes[0];
  const token = 'Y29udGV4dA.' + 'a'.repeat(43);
  const reportHref = `/html/demo/reports/summary.html?t=${token}`;
  const reportFrameHref = `/html-frame/demo/reports/summary.html?t=${token}`;
  const oversizeReason = 'This HTML file exceeds the 24 MiB viewer limit.';
  node.sources = ['reports/cited.html'];
  const evId = 'ev-html';
  const digest = `sha256:${'d'.repeat(64)}`;
  model.evidence[evId] = {
    state: 'available',
    source: { type: 'document', path: 'reports/evidence.html', contentHash: digest },
    freshness: { status: 'unchanged', checkedContentHash: digest },
  };
  node.evidence = [evId];

  // 1. Static report with available canonical URL and byte size renders action bar above static content.
  model.reading = {
    files: {
      rep: { kind: 'report', name: 'summary.html', sourcePath: 'reports/summary.html', content: ['Static snapshot paragraph'] },
    },
    items: { [node.id]: ['rep'] },
  };
  const availableReport = render(model, 'node', node.id, {
    originalBinding: {
      originalHtmlUrls: { 'file:rep': reportHref },
      originalHtmlFrameUrls: { 'file:rep': reportFrameHref },
      originalHtmlMeta: { 'file:rep': { size: 5_347_738 } },
    },
  });
  assert(availableReport.includes('Static HTML view. Interactive content and the original layout are omitted.'));
  assert(availableReport.includes('Preview HTML · 5.1 MB'));
  assert(availableReport.includes(`class="lm-html-open-browser" href="${reportHref}"`));
  assert(availableReport.indexOf('lm-reading-html-actions') < availableReport.indexOf('Static snapshot paragraph'));

  // 2. Unavailable HTML surfaces display custom originalHtmlMeta reasons and omit Preview HTML / Open in browser links.
  const unavailableReport = render(model, 'node', node.id, {
    originalBinding: {
      sourceFiles: {
        'reports/cited.html': { editor: 'available', reveal: 'available' },
        'reports/evidence.html': { editor: 'available', reveal: 'available' },
      },
      originalHtmlMeta: {
        'file:rep': { reason: oversizeReason, size: 30_000_000 },
        'source:reports/cited.html': { reason: 'Cited HTML exceeds limit.' },
        [`evidence:${evId}`]: { reason: 'Evidence HTML exceeds limit.' },
      },
      client: { openSourceFile() {}, revealSourceFile() {} },
    },
  });
  assert(!unavailableReport.includes('lm-reading-html-actions'));
  assert(unavailableReport.includes(oversizeReason));
  assert(unavailableReport.includes('aria-description="Cited HTML exceeds limit."'));
  assert(unavailableReport.includes('aria-description="Evidence HTML exceeds limit."'));
  assert(unavailableReport.includes('Static snapshot paragraph'));

  // 3. Original-only unavailable HTML shows custom reason in both body notice and header browser action.
  model.reading.files.rep = { kind: 'original', sourcePath: 'reports/summary.html' };
  const unavailableOriginal = render(model, 'node', node.id, {
    originalBinding: {
      originalHtmlMeta: { 'file:rep': { reason: oversizeReason, size: 30_000_000 } },
    },
  });
  assert(!unavailableOriginal.includes('lm-reading-html-actions'));
  assert(unavailableOriginal.includes(`This document is available as a separate original. ${oversizeReason}`));
  assert(unavailableOriginal.includes(`aria-description="${oversizeReason}"`));
});

test('HtmlPreview renders a strictly sandboxed iframe with safe chrome and rejects non-canonical URLs', () => {
  const model = fixture(), node = model.nodes[0];
  node.body = 'Distinct author note for the report.';
  const token = 'Y29udGV4dA.' + 'a'.repeat(43);
  const href = `/html/demo/reports/interactive.html?t=${token}`;
  const frameHref = `/html-frame/demo/reports/interactive.html?t=${token}`;
  const file = { kind: 'original', sourcePath: 'reports/interactive.html' };

  const html = renderToStaticMarkup(React.createElement(HtmlPreview, {
    file,
    frameHref,
    href,
    title: 'interactive.html',
    item: node,
    kind: 'node',
    model,
    onClose() {},
  }));
  assert(html.includes('class="lm-html-preview"'));
  assert(html.includes('aria-label="HTML preview: interactive.html"'));
  assert(html.includes('Return HTML</button>'));
  assert(html.includes('Loading interactive HTML…'));
  assert(html.includes(`src="${frameHref}"`));
  assert(html.includes('sandbox="allow-scripts"'));
  assert(html.includes('referrerPolicy="no-referrer"') || html.includes('referrerpolicy="no-referrer"'));
  for (const forbidden of ['allow-same-origin', 'allow-top-navigation', 'allow-popups', 'allow-modals', 'allow-forms']) {
    assert(!html.includes(forbidden), `HtmlPreview iframe must never include ${forbidden}`);
  }
  assert(html.includes(`class="lm-html-preview-open" href="${href}" target="_blank" rel="noopener noreferrer"`));
  assert(html.includes('Open in browser ↗'));
  assert(html.includes('Note</button>'));

  const rejected = renderToStaticMarkup(React.createElement(HtmlPreview, {
    file,
    frameHref: `http://127.0.0.1:4321/demo/reports/interactive.html?t=${token}`,
    href: `http://127.0.0.1:4321/demo/reports/interactive.html?t=${token}`,
    title: 'interactive.html',
    item: node,
    kind: 'node',
    model,
    onClose() {},
  }));
  assert(!rejected.includes('<iframe'), 'HtmlPreview must not mount iframe for non-canonical URLs');
  assert(rejected.includes('HTML preview is unavailable.'));

  const shellAsFrame = renderToStaticMarkup(React.createElement(HtmlPreview, {
    file,
    frameHref: href,
    href,
    title: 'interactive.html',
    item: node,
    kind: 'node',
    model,
    onClose() {},
  }));
  assert(!shellAsFrame.includes('<iframe'), 'HtmlPreview must reject /html/ shell URLs in frameHref');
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

  // Multiple materials (N=4) + identical 4 bare sources (RU model): keeps English service chrome while preserving Russian authored text.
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
  assert(multiRu.includes('role="listbox" aria-label="Materials"'), 'Russian multi-material card must keep English listbox label');
  assert(multiRu.includes('aria-label="Choose material: experiments/assumptions/a.md"'), 'Russian multi-material card must keep English picker trigger label');
  assert(multiRu.includes('<strong>Note</strong>'), 'Russian card must keep English Note chrome');
  assert(multiRu.includes('Четыре гипотезы в очереди.'), 'Russian authored note content must be preserved');
  assert(!multiRu.includes('Материалы') && !multiRu.includes('Выбрать материал') && !multiRu.includes('Заметка'));
  assert(!multiRu.includes('Дополнительные материалы'), 'vertical accordion section must not render');
  assert(!multiRu.includes('data-card-section="sources"'), 'all 4 bare sources duplicating materials must not render Sources · 4');

  // Partial overlap + line-range citation: keep distinct paths and line-range citations, note omitted attached files in English.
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
  assert(partialRu.includes('4 other cited files are attached in materials above.'));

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
  assert(withEvidence.includes('1 other cited file is attached in materials above.'));
});

test('Sources lists citations directly under a single total for nodes and relations', () => {
  const model = fixture();
  for (const [kind, item] of [['node', model.nodes[0]], ['edge', model.edges[0]]]) {
    item.evidence = [];
    for (const sources of [['src/one.js:10-20'], ['src/one.js:10-20', 'docs/two.md', 'src/three.js:4']]) {
      item.sources = sources;
      const html = render(model, kind, item.id);
      assert(html.includes(`<summary>Sources · ${sources.length}</summary>`));
      assert.doesNotMatch(html, /Cited, not verified|lm-citation-state|No source evidence was supplied/);
      for (const source of sources) assert(html.includes(`>${source}</code>`), source);
    }
  }
});

test('primary material path bar renders before the note with structured icon actions and cited source actions without Related links', () => {
  const model = fixture(), node = model.nodes[0];
  node.body = 'Short note on this card.';
  node.sources = ['docs/overview.md', 'reports/summary.html'];
  node.links = [{ label: 'Architecture spec', href: 'https://example.test/spec' }];
  const token = 'Y29udGV4dA.' + 'a'.repeat(43);
  const reportHref = `/html/demo/.locus-map/materials/goal.html?t=${token}`;
  const sourceHtmlHref = `/html/demo/reports/summary.html?t=${token}`;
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
      colocatedMaterialIds: ['primary'],
      originalReveals: { primary: 'available' },
      originalHtmlUrls: {
        'file:primary': reportHref,
        'source:reports/summary.html': sourceHtmlHref,
      },
      sourceFiles: {
        'docs/overview.md': { editor: 'available', reveal: 'available' },
        'reports/summary.html': { editor: 'available', reveal: 'available' },
      },
      client: { openOriginal() {}, revealOriginal() {}, openSourceFile() {}, revealSourceFile() {} },
    },
  });
  assert(html.indexOf('.locus-map/materials/goal.html') < html.indexOf('Short note on this card.'), 'primary path bar must precede the note');
  const headerSlice = html.slice(html.indexOf('lm-inspector-top'), html.indexOf('lm-inspector-reader'));
  assert(headerSlice.includes('lm-material-path-static') && headerSlice.includes('.locus-map/materials/goal.html'),
    'single attachment path must render in the Inspector header');
  assert(!html.includes('lm-material-source-top'), 'reading materials must not render a duplicate body path bar');
  assert(!html.includes('lm-material-packaged'), 'packaged material whose sourcePath matches its topic-relative name must omit the redundant Packaged file banner');
  assert(html.includes('aria-label="Copy path"'));
  assert(html.includes('aria-label="Reveal in Finder"'));
  assert(html.includes('aria-label="Open in Zed"'));
  assert(html.includes(`href="${reportHref}"`));
  assert(html.includes(`href="${sourceHtmlHref}"`));
  assert(!html.includes('lm-related-links') && !html.includes('Related links'), 'Related links must stay omitted from the simplified body');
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
  assert.ok(personal.includes('title="maps/map-guide/map-guide.locus-map.json"'));
  assert.match(location({ folder: 'maps' }), />maps<\/span>/);
  assert.match(location({ name: 'topic', standalone: true }), />maps<\/span>/);
});

test('an external library and its namesake subfolder remain distinct in local and shared paths', () => {
  for (const shared of [false, true]) {
    for (const prefix of ['', 'maps/']) {
      const topic = prefix + 'billing/billing';
      const html = renderToStaticMarkup(React.createElement(ProjectLocation, {
        workspace: { projectPath: '/repo', shared }, showProject: false,
        library: { path: '/data/maps', folder: 'maps' },
        relativePath: topic + '.locus-map.json', documentPath: '/data/maps/' + topic + '.locus-map.json',
        sourcePath: topic + '.mjs',
      }));
      for (const extension of ['.locus-map.json', '.mjs']) {
        const path = 'maps/' + topic + extension;
        assert.ok(html.includes(`title="${path}"`), path);
        if (shared) assert.ok(html.includes(`Copy path — ${path}`));
      }
    }
  }
});

test('Contents uses project paths, omits unbuilt document copy and hides host paths on shared views', () => {
  // Portable links retain a library-relative path even on a local host.
  const inside = {
    projectPath: '/projects/repo',
    libraryPath: '/projects/repo/.locus-map',
    libraryFolder: '.locus-map',
    documentPath: '/projects/repo/.locus-map/billing/billing.locus-map.json',
    relativePath: 'billing/billing.locus-map.json',
  };
  assert.equal(projectRelativePath(inside), '.locus-map/billing/billing.locus-map.json');

  // A portable external link can still identify its library folder.
  const external = {
    projectPath: '/projects/repo',
    libraryPath: '/libraries/maps',
    libraryFolder: 'maps',
    documentPath: '/libraries/maps/billing/billing.locus-map.json',
    relativePath: 'billing/billing.locus-map.json',
  };
  assert.equal(projectRelativePath(external), 'maps/billing/billing.locus-map.json');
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

  const windowsLocation = available => renderToStaticMarkup(React.createElement(ProjectLocation, {
    workspace: { name: 'repo', projectPath: 'C:\\repo', projectAvailable: true, zedAvailable: false,
      editors: [{ id: 'zed', name: 'Zed', available: false }, { id: 'vscode', name: 'VS Code', available }],
      fileManagerAvailable: true, fileManagerName: 'File Explorer' },
    library: { path: 'C:\\repo\\maps' }, documentPath: 'C:\\repo\\maps\\app.json', sourcePath: 'app.mjs',
    onOpenProject() {}, onRevealProject() {}, onOpenDocument() {}, onRevealDocument() {}, onOpenSource() {}, onRevealSource() {},
  }));
  const windows = windowsLocation(true);
  assert.match(windows, /Open in File Explorer — repo/);
  assert.match(windows, /Reveal in File Explorer — maps\/app.json/);
  assert.match(windows, /Open active JSON in VS Code — maps\/app.json/);
  assert.match(windows, /Open source in VS Code — maps\/app.mjs/);
  const missing = windowsLocation(false);
  assert.match(missing, /data-path-action="editor"[^>]*aria-disabled="true"/);
  assert.doesNotMatch(missing, /data-path-action="(?:copy|reveal)"[^>]*aria-disabled/);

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
  assert(!sharedLocHtml.includes('data-path-action="editor"'));
  assert(sharedLocHtml.includes('data-path-action="copy"'));

  // Shared Inspector hides host Finder/Zed controls and resists prototype keys like toString/constructor.
  const model = fixture(), node = model.nodes[0];
  node.sources = ['toString', 'constructor', 'reports/summary.html'];
  const token = 'Y29udGV4dA.' + 'a'.repeat(43);
  const htmlHref = `/html/demo/reports/summary.html?t=${token}`;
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
  assert(!sharedInspectorHtml.includes('data-path-action="editor"'));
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

  const registered = renderToStaticMarkup(React.createElement(ProjectLocation, {
    workspace: { name: 'repo', projectPath: '/projects/repo', projectAvailable: true, zedAvailable: true },
    library: { path: inside.libraryPath, folder: inside.libraryFolder },
    relativePath: inside.relativePath, documentPath: inside.documentPath,
  }));
  assert.ok(registered.includes('title=".locus-map/billing/billing.locus-map.json"'));
  assert.ok(registered.includes('Copy full path — .locus-map/billing/billing.locus-map.json'));
  assert.ok(!registered.includes(inside.documentPath));
  const nested = renderToStaticMarkup(React.createElement(ProjectLocation, {
    showProject: false, workspace: { projectPath: '/projects/repo', sourceDeclared: true },
    library: { path: '/projects/repo/diagrams/maps', folder: 'maps' },
    relativePath: inside.relativePath, sourcePath: 'billing/billing.mjs',
  }));
  assert.ok(nested.includes('title="diagrams/maps/billing/billing.locus-map.json"'));
  assert.ok(nested.includes('title="diagrams/maps/billing/billing.mjs"'));
  assert.ok(!nested.includes('/projects/repo'));
  assert.equal(projectRelativePath({ projectPath: 'C:\\repo', libraryPath: 'C:\\repo\\diagrams\\maps', relativePath: 'a/a.mjs' }), 'diagrams/maps/a/a.mjs');
  assert.equal(projectRelativePath({ projectPath: '/repo', libraryPath: '/repo-copy/maps', relativePath: 'a/a.mjs' }), 'maps/a/a.mjs');
  assert.equal(projectRelativePath({ projectPath: '/maps', libraryPath: '/maps', relativePath: 'a/a.mjs' }), 'a/a.mjs');
  const shared = renderToStaticMarkup(React.createElement(ProjectLocation, {
    workspace: { name: 'repo', projectPath: '/projects/repo', shared: true },
    library: { path: inside.libraryPath, folder: inside.libraryFolder },
    relativePath: inside.relativePath, documentPath: inside.documentPath, sourcePath: 'billing/billing.mjs',
  }));
  assert.ok(!shared.includes('/projects/repo'), 'a shared location must not expose a host path');
  assert.match(shared, /Copy path — \.locus-map\/billing\/billing\.locus-map\.json/);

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
      sourceFiles: { 'docs/source-0.md': { editor: 'available', reveal: 'available' } },
      sourceActions: { editor: 'available', reveal: 'available' },
      fileManagerName: 'Finder',
      client: { openSourceFile() {}, revealSourceFile() {} },
    },
  });
  const citedStart = tailHtml.indexOf('docs/source-513.md');
  assert(citedStart !== -1, '513th cited source missing from Inspector HTML');
  const citedRow = tailHtml.slice(citedStart, tailHtml.indexOf('</li>', citedStart));
  assert(citedRow.includes('data-path-action="editor"') && !citedRow.includes('aria-disabled="true"'), '513th cited source must keep enabled Zed button');
  assert(citedRow.includes('data-path-action="reveal"'), '513th cited source must keep enabled Reveal button');
  const evidenceStart = tailHtml.indexOf('docs/evidence-513.md');
  assert(evidenceStart !== -1, '513th evidence source missing from Inspector HTML');
  const evidenceRow = tailHtml.slice(evidenceStart, tailHtml.indexOf('</li>', evidenceStart));
  assert(evidenceRow.includes('data-path-action="editor"') && !evidenceRow.includes('aria-disabled="true"'), '513th evidence source must keep enabled Zed button');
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
  const rangeHtmlHref = `/html/demo/reports/summary.html?t=${token}`;
  const rangeHtml = render(rangeModel, 'node', rangeNode.id, {
    originalBinding: {
      sourceFiles: {
        'docs/plain.md': { editor: 'available', reveal: 'available' },
        'src/authoring/buildDiagram.mjs': { editor: 'available', reveal: 'available' },
        'reports/summary.html': { editor: 'available', reveal: 'available' },
      },
      sourceActions: { editor: 'available', reveal: 'available' },
      originalHtmlUrls: { 'source:reports/summary.html': rangeHtmlHref },
      fileManagerName: 'Finder',
      client: { openSourceFile() {}, revealSourceFile() {} },
    },
  });
  const rangeStart = rangeHtml.indexOf('src/authoring/buildDiagram.mjs:60-82');
  assert(rangeStart !== -1, 'line-range citation text must be preserved in Inspector');
  const rangeRow = rangeHtml.slice(rangeStart, rangeHtml.indexOf('</li>', rangeStart));
  assert(rangeRow.includes('aria-label="Copy path — src/authoring/buildDiagram.mjs:60-82"'), 'Copy path must preserve line-range citation');
  assert(rangeRow.includes('data-path-action="editor"') && !rangeRow.includes('aria-disabled="true"'), 'line-range citation must enable Zed');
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
      sourceFiles: { 'docs/plain.md': { editor: 'available', reveal: 'available' } },
      sourceActions: { editor: 'available', reveal: 'available' },
      fileManagerName: 'Finder',
      client: { openSourceFile() {}, revealSourceFile() {} },
    },
  }));
  const nonFileSection = nonFileHtml.slice(nonFileHtml.indexOf('lm-cited-sources'), nonFileHtml.indexOf('</ul>', nonFileHtml.indexOf('lm-cited-sources')));
  assert(nonFileSection.includes('https://example.com/spec') && nonFileSection.includes('/etc/passwd'));
  assert(!nonFileSection.includes('data-path-action="editor"'), 'non-file citations must not render Zed buttons');
  assert(!nonFileSection.includes('data-path-action="reveal"'), 'non-file citations must not render Reveal buttons');
});

test('the compact header names nodes and unnamed relations, with header Save layout icon and collapsed Sources', () => {
  const model = fixture(), node = model.nodes[0];
  const nodeHtml = render(model, 'node', node.id, { onSetPathEndpoint() {}, onSaveTemplate() {} });
  assert.equal(nodeHtml.includes('lm-connections'), false);
  assert.equal(nodeHtml.includes('Diagram details'), false);
  assert.equal(nodeHtml.includes('lm-card-library'), false);
  assert.match(nodeHtml, /<details class="lm-card-section lm-evidence-section"[^>]*><summary>Sources/);
  assert.equal(nodeHtml.includes('>From</button>') && nodeHtml.includes('>To</button>'), true);
  assert.ok(nodeHtml.includes('class="lm-save-template"') && nodeHtml.includes('aria-label="Save layout to library"') && nodeHtml.includes('title="Save layout to library"'));
  assert(nodeHtml.indexOf(node.label) < nodeHtml.indexOf('lm-inspector-controls'));
  assert(nodeHtml.indexOf('lm-save-template') > nodeHtml.indexOf('lm-inspector-controls') && nodeHtml.indexOf('lm-save-template') < nodeHtml.indexOf('lm-settings-toggle'));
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
  assert(!headerSlice.includes('data-path-action="copy"') && !headerSlice.includes('data-path-action="editor"'),
    'file without sourcePath must not render path actions');
  const reader = noSourceHtml.slice(noSourceHtml.indexOf('lm-inspector-reader'));
  assert(reader.includes('Packaged file') && !reader.includes('<code>local-notes.md</code>'),
    'the body should indicate a packaged file without repeating the header name');

  // Packaged Markdown with a matching topic-relative sourcePath omits the redundant Packaged file banner,
  // while an explicit distinct sourcePath alias preserves Packaged file <code>file.name</code>.
  model.reading = {
    files: {
      colocated: { kind: 'markdown', name: 'direction/note.md', sourcePath: '.locus-map/experiment-list/direction/note.md', text: '# Direction\n', images: {} },
      aliased: { kind: 'markdown', name: 'materials/summary.md', sourcePath: 'docs/spec.md', text: '# Summary\n', images: {} },
    },
    items: { [node.id]: ['colocated', 'aliased'] },
  };
  const bound = {
    colocatedMaterialIds: ['colocated'],
    originals: { colocated: 'available', aliased: 'available' },
    originalReveals: { colocated: 'available', aliased: 'available' },
    fileManagerName: 'Finder',
    client: { openOriginal() {}, revealOriginal() {} },
  };
  const colocatedHtml = render(model, 'node', node.id, { initialMaterialId: 'colocated', originalBinding: bound });
  assert(!colocatedHtml.includes('lm-material-provenance'),
    'packaged topic-local Markdown with matching sourcePath and available host actions must omit the redundant provenance banner');
  for (const [name, sourcePath] of [
    ['materials/summary.md', 'docs/spec.md'],
    ['summary.md', 'docs/summary.md'],
    ['direction/note.md', '.locus-map/other-topic/direction/note.md'],
  ]) {
    Object.assign(model.reading.files.aliased, { name, sourcePath });
    const alias = render(model, 'node', node.id, { initialMaterialId: 'aliased', originalBinding: bound });
    assert(alias.includes(`Packaged file <code>${name}</code>`), `keep the packaged path for alias ${sourcePath}`);
  }
});

test('Markdown reading hides only the initial YAML mapping, retains tables and code, and omits raw Markdown disclosure', () => {
  const model = fixture(), node = model.nodes[0];
  node.body = '';
  const body = '# Protocol\n\n- Check rows\n\n| Field | Rule |\n| --- | --- |\n| date | **required** |\n\n---\n\n```yaml\nstatus: visible\n```\n\nFinal paragraph.';
  const file = { kind: 'markdown', name: 'protocol.md', images: {}, text: '---\r\ntitle: Hidden title\r\nstatus: ready\r\n---\r\n' + body };
  model.reading = { files: { file }, items: { [node.id]: ['file'] } };
  const reading = () => render(model, 'node', node.id);
  const html = reading();
  assert.match(html, /<h1 data-heading-id="protocol" data-heading-line="5"[^>]*>Protocol<\/h1>/);
  for (const text of ['<li>Check rows</li>', '<th>Field</th>', '<strong>required</strong>', '<hr', '<code>status: visible', 'Final paragraph.']) assert(html.includes(text), text);
  assert(!html.includes('Hidden title') && !html.includes('lm-author-note'));
  assert(!html.includes('lm-markdown-source') && !html.includes('View original Markdown'));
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

  const html = render(model, 'node', node.id);
  assert(!html.includes('lm-markdown-source') && !html.includes('View original Markdown'));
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
  assert(nodeHtml.includes('<div class="lm-note-primary" data-card-section="note">'));
  assert(!nodeHtml.includes('<blockquote class="lm-author-note"'));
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

test('standalone notes show a marker and keep an authored opening title exactly once', () => {
  const model = fixture(), node = model.nodes[0];
  node.label = 'Import archived quotes';
  node.body = `**${node.label}**\n\nKeep the original frame order.`;
  node.bodyFormat = 'commonmark-v1';
  const html = render(model, 'node', node.id);
  assert.ok(html.includes('aria-label="Note — Import archived quotes"'));
  assert.match(html, /class="lm-note-badge"[^>]*>Note<\/span>/);
  assert.equal(visibleText(html).split(node.label).length - 1, 1);
  assert.ok(html.includes('<strong>Import archived quotes</strong>'));

  const preview = { id: node.id, title: 'Task statement', references: [] };
  const task = render(model, 'node', node.id, { originalBinding: { previews: new Map([[node.id, preview]]) } });
  assert.doesNotMatch(task, /lm-note-badge|lm-note-primary/);
  assert.match(task, /Task statement/);
  node.body = ' ';
  assert.doesNotMatch(render(model, 'node', node.id), /lm-note-badge/);
});

test('Inspector renders unwrapped prose on note-only cards, scopes Card note to materials[0], and exposes Dock right toggle', () => {
  const previousStorage = globalThis.localStorage;
  const store = new Map([['locus-map.inspector.notesHidden', '1']]);
  globalThis.localStorage = {
    getItem: key => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: key => store.delete(key),
  };
  try {
    const model = fixture(), node = model.nodes[0];
    node.body = 'Primary note on a note-only card.';
    node.bodyFormat = 'commonmark-v1';
    const noteOnlyHtml = render(model, 'node', node.id);
    assert.match(noteOnlyHtml, /class="lm-note-primary"\s+data-card-section="note"/);
    assert.doesNotMatch(noteOnlyHtml, /lm-author-note-toggle/);
    assert.doesNotMatch(noteOnlyHtml, /<blockquote class="lm-author-note"/);
    assert.match(noteOnlyHtml, /Primary note on a note-only card\./);
    assert.match(noteOnlyHtml, /class="lm-dock-toggle"[^>]*aria-pressed="false"/);

    // Cards WITH attached reading materials render collapsible Note on materials[0] and honor persisted notesHidden.
    model.reading = {
      files: { guide: { kind: 'original', sourcePath: 'docs/guide.md' } },
      items: { [node.id]: ['guide'] },
    };
    const withMaterialHtml = render(model, 'node', node.id);
    assert.doesNotMatch(withMaterialHtml, /lm-note-badge/);
    assert.match(withMaterialHtml, /class="lm-author-note-toggle"[^>]*aria-expanded="false"/);
    assert.doesNotMatch(withMaterialHtml, /Primary note on a note-only card\./);

    // Docked preference renders data-docked="right", aria-pressed="true", omits floating drag ARIA/handles,
    // and exposes the left-edge docked resize separator.
    store.set('locus-map.inspector.docked', '1');
    const dockedHtml = render(model, 'node', node.id);
    assert.match(dockedHtml, /data-docked="right"/);
    assert.match(dockedHtml, /class="lm-dock-toggle"[^>]*aria-pressed="true"/);
    assert.doesNotMatch(dockedHtml, /aria-label="Move details"/);
    assert.doesNotMatch(dockedHtml, /lm-inspector-resize/);
    assert.match(dockedHtml, /class="lm-inspector-dock-resize"[^>]*role="separator"[^>]*aria-label="Docked inspector width"/);

    // Multi-file cards render the header count pill, collapsible Attached files section, and scope Note strictly to materials[0].
    model.reading = {
      files: {
        guide: { kind: 'original', sourcePath: 'docs/guide.md' },
        report: { kind: 'original', sourcePath: 'reports/summary.html' },
      },
      items: { [node.id]: ['guide', 'report'] },
    };
    const multiExpanded = render(model, 'node', node.id);
    assert.match(multiExpanded, /class="lm-material-picker-count"[^>]*>1\/2</);
    assert.match(multiExpanded, /class="lm-attached-files-toggle"[^>]*aria-expanded="true"/);
    assert.match(multiExpanded, /Attached files · 2/);
    assert.match(multiExpanded, /data-attached-file="guide"[^>]*aria-current="true"/);
    assert.match(multiExpanded, /data-attached-file="report"/);
    assert.match(multiExpanded, /class="lm-attached-file-kind">MD</);
    assert.match(multiExpanded, /class="lm-attached-file-kind">HTML</);

    // Opening materials[1] (initialMaterialId: 'report') suppresses primary-only Card note above secondary files.
    store.delete('locus-map.inspector.notesHidden');
    const secondaryHtml = render(model, 'node', node.id, { initialMaterialId: 'report' });
    assert.match(secondaryHtml, /class="lm-material-picker-count"[^>]*>2\/2</);
    assert.doesNotMatch(secondaryHtml, /lm-author-note/);
    assert.doesNotMatch(secondaryHtml, /Primary note on a note-only card\./);

    // Persisted filesHidden collapses Attached files without affecting Note visibility on materials[0].
    store.set('locus-map.inspector.filesHidden', '1');
    const filesCollapsed = render(model, 'node', node.id);
    assert.match(filesCollapsed, /class="lm-attached-files-toggle"[^>]*aria-expanded="false"/);
    assert.doesNotMatch(filesCollapsed, /class="lm-attached-files-list"/);
    assert.match(filesCollapsed, /class="lm-author-note-toggle"[^>]*aria-expanded="true"/);
  } finally {
    globalThis.localStorage = previousStorage;
  }
});
