import test from 'node:test';
import { candidateModel, compactFixture } from '../fixtures/profiles.mjs';
import { parseAndValidate } from '../../src/contract/index.js';
import { sceneFor } from '../adapter/helpers.js';
import { ARCHIMATE_PROFILE } from '../../src/contract/archimateNotation.js';
import { personFixture } from '../adapter/person-fixture.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { build } from 'esbuild';

const require = createRequire(import.meta.url);
const { outputFiles } = await build({
  entryPoints: [new URL('../../src/viewer/DiagramGuide.jsx', import.meta.url).pathname],
  bundle: true, write: false, platform: 'node', format: 'esm', loader: { '.css': 'empty' },
  external: ['react'],
});
const code = outputFiles[0].text.replace(/from "react"/gu, `from '${pathToFileURL(require.resolve('react')).href}'`);
const { DiagramGuide } = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
const fixture = () => JSON.parse(readFileSync(new URL('../fixtures/layouts/semantic.json', import.meta.url)));

test('real decorative HTML key renders the selected C4 line glyph primitives', () => {
  const html = renderToStaticMarkup(React.createElement(DiagramGuide, { model: personFixture() }));
  assert.match(html, /Person/);
  assert.equal((html.match(/<ellipse /g) || []).length, 7);
  assert.ok(html.includes('<polyline'));
  assert.ok(html.includes('<rect'));
  assert.ok(html.includes('aria-hidden="true"'));
  assert.equal(html.includes('role="button"'), false);
});

test('layout fixture guide uses the one explained convention without changing model data', () => {
  const model = fixture(), before = JSON.stringify(model);
  const rendered = renderToStaticMarkup(React.createElement(DiagramGuide, { model }));
  assert.ok(rendered.includes(model.title));
  assert.ok(rendered.includes('Default key:'));
  assert.equal(rendered.includes('original convention'), false);
  assert.equal(JSON.stringify(model), before);
  assert.equal(renderToStaticMarkup(React.createElement(DiagramGuide, { model: null })), '');
});

test('viewer has model-backed reading context and fits content separately from exported guide annotations', () => {
  const viewer = readFileSync(new URL('../../src/viewer/DiagramViewer.jsx', import.meta.url), 'utf8');
  assert.ok(viewer.includes('sourceDescription={sourceDescription} template={sceneCardTemplate(scene)} />'));
  assert.ok(viewer.includes('api.getSceneElements().filter(element => !isGuideElement(model, element))'));
  assert.equal(viewer.includes('exportToSvg'), false, 'Continue using the official existing export pipeline.');
});

test('v4 guide is collapsed by default and retains the complete role/arrow key behind About this map', () => {
  const model = personFixture();
  const html = renderToStaticMarkup(React.createElement(DiagramGuide, { model }));
  assert.ok(html.startsWith('<details class="lm-diagram-guide"'));
  assert.equal(/<details[^>]*\bopen(?:=|\s|>)/.test(html), false);
  assert.ok(html.includes('About this map'));
  const key = html.slice(html.indexOf('lm-diagram-key'), html.indexOf('<h3'));
  for (const label of ['Default key:', 'Person', 'Software System', 'Container', 'Component', 'Data Store', 'Artifact', 'Call / dependency / flow', 'Data transfer']) assert.ok(key.includes(label), label);
  assert.ok(key.includes('<svg'));
  assert.ok(html.includes('Highlights are temporary and are not exported.'));
  assert.equal(html.includes('internal-software'), false);
});

test('the collapsed About this map drawer renders the bound task relationship key once', () => {
  const relationKeys = [
    { id: 'dependency', label: 'Blocks', stroke: '#4F5D75', strokeStyle: 'solid', arrowhead: 'triangle' },
    { id: 'flow', label: 'Parent of', stroke: '#4F5D75', strokeStyle: 'dashed', arrowhead: 'triangle' },
  ];
  const html = renderToStaticMarkup(React.createElement(DiagramGuide, { model: personFixture(), relationKeys }));
  assert(!/<details[^>]*\bopen(?:=|\s|>)/u.test(html));
  const key = html.slice(html.indexOf('lm-diagram-key'), html.indexOf('<h3'));
  for (const label of ['Blocks', 'Parent of']) assert.equal(key.split(label).length - 1, 1);
  assert(!key.includes('Call / dependency / flow'));
  assert.doesNotMatch(html, /solid = current claim/i);
});

test('Sketch uses official element updates, never rebuilds or resets presentation/theme, and reports mixed style', () => {
  const viewer = readFileSync(new URL('../../src/viewer/DiagramViewer.jsx', import.meta.url), 'utf8');
  const toggle = viewer.slice(viewer.indexOf('  const toggleSketch ='), viewer.indexOf('  const toggleTheme ='));
  assert.ok(toggle.includes('newElementWith'));
  assert.ok(toggle.includes('CaptureUpdateAction.IMMEDIATELY'));
  assert.equal(/createScene|resetScene|appState|setFocus|setTheme/.test(toggle), false);
  assert.ok(viewer.includes('setDrawingStyle(sketchState(elements, legendNodes))'));
  assert.ok(viewer.includes("aria-pressed={drawingStyle === 'mixed' ? 'mixed'"));
  assert.ok(viewer.includes('aria-label="Dark theme"'));
});

test('HTML key follows the installed old/new presentation rather than silently choosing the current palette', async () => {
  const { savedCardTemplate } = await import('../../src/adapter/cards/template.js');
  const model = personFixture();
  const oldHtml = renderToStaticMarkup(React.createElement(DiagramGuide, { model, template: savedCardTemplate('e2') }));
  const newHtml = renderToStaticMarkup(React.createElement(DiagramGuide, { model, template: savedCardTemplate('c4-2b') }));
  assert.ok(oldHtml.includes('#F1F3F5'));
  assert.ok(newHtml.includes('#E7E7EA'));
  assert.equal(oldHtml.includes('M0 5 V21'), false);
  assert.ok(newHtml.includes('M0 5 V21'), 'new data store sample has the full cylinder');
  for (const label of ['Person', 'Component', 'Data Store']) assert.ok(oldHtml.includes(label) && newHtml.includes(label));
});


// Render the actual installed host's JSX. Only the third-party editor is a
// placeholder: this checks host DOM/tab-order semantics, not browser geometry.
const viewerSource = readFileSync(new URL('../../src/viewer/DiagramViewer.jsx', import.meta.url), 'utf8');
const hostBuild = await build({
  stdin: { contents: viewerSource + '\nexport { InstalledViewer };', resolveDir: new URL('../../src/viewer/', import.meta.url).pathname, loader: 'jsx' },
  bundle: true, write: false, platform: 'node', format: 'esm', loader: { '.css': 'empty' }, conditions: ['development'], external: ['react', 'react-dom'],
  plugins: [{ name: 'external-editor-placeholder', setup(builder) {
    builder.onResolve({ filter: /^@excalidraw\/excalidraw$/ }, () => ({ path: 'editor', namespace: 'editor-placeholder' }));
    builder.onLoad({ filter: /.*/, namespace: 'editor-placeholder' }, () => ({ contents: `import React from 'react';
      export const Excalidraw = () => React.createElement('div', {'data-official-editor-placeholder':true});
      export const CaptureUpdateAction = { NEVER:'never', IMMEDIATELY:'immediately' };
      export const FONT_FAMILY = { Virgil: 1 };
      export const newElementWith = () => { throw new Error('Unexpected editor execution'); };
      export const viewportCoordsToSceneCoords = newElementWith, sceneCoordsToViewportCoords = newElementWith;
      export const exportToCanvas = newElementWith, exportToSvg = newElementWith, restore = newElementWith, convertToExcalidrawElements = newElementWith;
      export const getCommonBounds = newElementWith, hashElementsVersion = newElementWith;`, loader: 'js' }));
  } }],
});
let hostCode = hostBuild.outputFiles[0].text;
for (const name of ['react', 'react-dom']) hostCode = hostCode.replaceAll(`from "${name}"`, `from '${pathToFileURL(require.resolve(name)).href}'`);
const { InstalledViewer } = await import(`data:text/javascript;base64,${Buffer.from(hostCode).toString('base64')}`);

test('CQ-F-002: actual installed host keeps retained DOM/tab order and moves only ArchiMate guide first', t => {
  const report = console.error;
  // SSR cannot execute layout effects. Keep other warnings/errors visible;
  // actual focus, scroll and bounds remain browser-harness obligations.
  t.mock.method(console, 'error', (message, ...args) => {
    if (typeof message === 'string' && message.startsWith('Warning: useLayoutEffect does nothing on the server')) return;
    report(message, ...args);
  });
  const archimate = personFixture();
  archimate.schemaVersion = 2; archimate.presentationProfile = ARCHIMATE_PROFILE;
  archimate.nodes.forEach(node => { node.notation = { type: 'application-component' }; });
  archimate.edges.forEach(edge => { edge.notation = { type: 'flow' }; });
  const models = [personFixture(), compactFixture('model'), candidateModel(), archimate].map(parseAndValidate);
  const cases = models.map(model => ({ model, scene: sceneFor(model) }));
  for (const name of ['e2', 'pre-e2']) {
    const retained = JSON.parse(readFileSync(new URL(`../fixtures/native-v4/${name}.json`, import.meta.url)));
    cases.push({ model: parseAndValidate(retained.model), scene: retained.scene });
  }
  for (const { model, scene } of cases) {
    const html = renderToStaticMarkup(React.createElement(InstalledViewer, { model, scene }));
    const guideStart = html.indexOf('<details class="lm-diagram-guide"');
    const stageStart = html.indexOf('<div class="lm-viewer-stage"');
    assert.ok(guideStart >= 0 && stageStart >= 0);
    assert.equal((html.match(/class="lm-diagram-guide"/g) || []).length, 1);
    assert.equal(guideStart < stageStart, model.presentationProfile === ARCHIMATE_PROFILE);
    assert.match(html.slice(stageStart, stageStart + 200), /tabindex="0" role="region"/);
    assert.match(html.slice(guideStart), /<summary>/, 'The disclosure remains a native focusable summary');
    assert.doesNotMatch(html.slice(guideStart, html.indexOf('>', guideStart)), /\bopen(?:=|\s|>)/);
    assert.match(html, /data-official-editor-placeholder="true"/);
  }
});


test('CQ-F-001: actual HTML guide shows both complete independent texts only for ArchiMate', () => {
  const model = personFixture();
  model.schemaVersion = 2; model.presentationProfile = ARCHIMATE_PROFILE;
  model.nodes.forEach(node => { node.notation = { type: 'application-component' }; });
  model.edges.forEach(edge => { edge.notation = { type: 'flow' }; });
  for (const size of [2500, 4096]) {
    model.description = 'q'.repeat(size);
    const html = renderToStaticMarkup(React.createElement(DiagramGuide, { model, sourceDescription: 'd'.repeat(size) }));
    assert.ok(html.includes(`${'q'.repeat(size)}\n${'d'.repeat(size)}`));
  }
  model.description = 'Same';
  assert.match(renderToStaticMarkup(React.createElement(DiagramGuide, { model, sourceDescription: 'Same' })), /class="lm-diagram-scope">Same<\/p>/);
  for (const sourceDescription of [undefined, '']) assert.match(renderToStaticMarkup(React.createElement(DiagramGuide, { model, sourceDescription })), /class="lm-diagram-scope">Same<\/p>/);
  const retained = personFixture(); retained.description = 'Retained scope';
  assert.equal(renderToStaticMarkup(React.createElement(DiagramGuide, { model: retained, sourceDescription: 'Ignored context' })), renderToStaticMarkup(React.createElement(DiagramGuide, { model: retained })));
});
