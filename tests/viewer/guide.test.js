import test from 'node:test';
import { cyrillicName } from '../fixtures/unicode.mjs';
import { candidateModel, compactFixture } from '../fixtures/profiles.mjs';
import { parseAndValidate } from '../../src/contract/index.js';
import { compileDiagramSource, validateDiagramSource } from '../../src/authoring/diagramSource.js';
import { projectedModel } from '../../src/chain/projection.js';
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
const { DiagramGuide, diagramGuideTriggerLabel } = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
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

test('viewer has model-backed reading context inside camera controls and fits content separately from exported guide annotations', () => {
  const viewer = readFileSync(new URL('../../src/viewer/DiagramViewer.jsx', import.meta.url), 'utf8');
  assert.ok(viewer.includes('sourceDescription={sourceDescription}'));
  assert.ok(viewer.includes('template={sceneCardTemplate(scene)}'));
  assert.ok(viewer.includes('className="lm-legend-toggle"'));
  assert.ok(viewer.includes('api.getSceneElements().filter(element => !isGuideElement(model, element))'));
  assert.equal(viewer.includes('exportToSvg'), false, 'Continue using the official existing export pipeline.');
});

test('v4 guide retains the complete vertical role/arrow key with reading hints', () => {
  const model = personFixture();
  const html = renderToStaticMarkup(React.createElement(DiagramGuide, { model }));
  assert.ok(html.startsWith('<section class="lm-diagram-guide"'));
  assert.equal(diagramGuideTriggerLabel(model), 'About this map');
  const key = html.slice(html.indexOf('lm-diagram-key'), html.indexOf('<h3'));
  for (const label of ['Default key:', 'Person', 'Software System', 'Container', 'Component', 'Data Store', 'Artifact', 'Call / dependency / flow', 'Data transfer']) assert.ok(html.includes(label), label);
  assert.ok(key.includes('<svg'));
  assert.ok(html.includes('Highlights are temporary and are not exported.'));
  assert.equal(html.includes('internal-software'), false);
});

test('bound task relationship key renders once without claim-status prose', () => {
  const relationKeys = [
    { id: 'dependency', label: 'Blocks', stroke: '#4F5D75', strokeStyle: 'solid', arrowhead: 'triangle' },
    { id: 'flow', label: 'Parent of', stroke: '#4F5D75', strokeStyle: 'dashed', arrowhead: 'triangle' },
  ];
  const html = renderToStaticMarkup(React.createElement(DiagramGuide, { model: personFixture(), relationKeys }));
  const key = html.slice(html.indexOf('lm-diagram-key'), html.indexOf('<h3'));
  for (const label of ['Blocks', 'Parent of']) assert.equal(key.split(label).length - 1, 1);
  assert(!key.includes('Call / dependency / flow'));
  assert.doesNotMatch(html, /solid = current claim/i);
});

test('authored page.legend.items preserves custom area, relation and node labels in authored order across profiles', async () => {
  const { savedCardTemplate } = await import('../../src/adapter/cards/template.js');
  for (const profile of ['editorial-v5', 'c4-reference-v1']) {
    const source = validateDiagramSource({
      schemaVersion: 1,
      id: `deploy-${profile}`,
      title: 'Release delivery',
      question: 'How does a release cross the delivery boundary?',
      profile,
      ...(profile.startsWith('editorial') ? { accent: 'release' } : {}),
      language: 'ru',
      nodes: [
        { id: 'build', label: 'Build', kind: 'component' },
        { id: 'release', label: 'Release', kind: 'component' },
      ],
      relations: [
        { id: 'handoff', from: 'build', to: 'release', label: 'OK signal', colour: 'accent', line: 'solid' },
      ],
      areas: [
        { id: 'delivery', title: 'Delivery stage', style: profile === 'c4-reference-v1' ? 'dashed' : 'outline', nodes: ['build', 'release'] },
      ],
      layout: { mode: 'grid', routing: 'orthogonal', cells: { build: [0, 0], release: [0, 1] } },
      page: {
        legend: {
          mode: 'declared',
          title: `Delivery key · ${cyrillicName}`,
          items: [
            { id: 'boundary', label: 'Delivery boundary', sample: { area: 'delivery' } },
            { id: 'ok-signal', label: 'Verified handoff / OK signal', sample: { relation: 'handoff' } },
            { id: 'release-step', label: 'Key release step', sample: { node: 'release' } },
          ],
        },
      },
    });
    const { model, chain } = compileDiagramSource(source);
    const projection = projectedModel(model, chain.views[0]);
    const scene = sceneFor(projection, { includePageLegend: false });

    const html = renderToStaticMarkup(React.createElement(DiagramGuide, {
      model: projection,
      elements: scene.elements,
      template: savedCardTemplate(profile),
    }));
    const boundaryPos = html.indexOf('Delivery boundary');
    const handoffPos = html.indexOf('Verified handoff / OK signal');
    const releasePos = html.indexOf('Key release step');
    assert.ok(boundaryPos > 0 && handoffPos > boundaryPos && releasePos > handoffPos, `${profile}: authored legend order must be preserved`);
    assert.equal(html.includes('>Area<'), false, `${profile}: custom area label must not revert to generic Area`);
    assert.equal(html.includes('>Standard card<'), false, `${profile}: declared legend must not append undeclared generic card rows`);
    assert.equal(diagramGuideTriggerLabel(projection), 'Diagram key', `${profile}: trigger label stays English on Russian map`);
    assert.ok(html.includes('aria-label="About this map"'), `${profile}: guide region label stays English`);
    assert.ok(html.includes('How to read this diagram'), `${profile}: guide reading heading stays English`);
    assert.ok(html.includes(source.page.legend.title), `${profile}: authored Cyrillic legend title must be preserved`);
    assert.doesNotMatch(html.replaceAll(source.page.legend.title, ''), /\p{Script=Cyrillic}/u,
      `${profile}: only the authored legend title may contain Cyrillic text`);
    const arrow = scene.elements.find(el => el.customData?.locusMap?.kind === 'edge' && el.customData.locusMap.semanticId === 'handoff');
    assert.ok(html.includes(`stroke="${arrow.strokeColor}"`), `${profile}: arrow sample must match actual relation color`);
    assert.ok(html.includes('M21 6 L30 12 L21 18 Z'), `${profile}: arrow sample must render filled triangle arrowhead`);

    // Also verify unprefixed area semanticId lookup normalization.
    const unprefixed = structuredClone(scene.elements);
    const areaEl = unprefixed.find(el => el.customData?.locusMap?.role === 'area-shape');
    areaEl.customData.locusMap.semanticId = 'delivery';
    const normalizedHtml = renderToStaticMarkup(React.createElement(DiagramGuide, {
      model: projection,
      elements: unprefixed,
      template: savedCardTemplate(profile),
    }));
    assert.ok(normalizedHtml.includes('Delivery boundary'), `${profile}: unprefixed area semanticId must match authored legend item`);
  }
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

test('installed host exposes one closed legend toggle for generated profiles and none for a custom Draw scene', t => {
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
    const stageStart = html.indexOf('<div class="lm-viewer-stage"');
    const toggleStart = html.indexOf('class="lm-legend-toggle"');
    assert.ok(stageStart >= 0 && toggleStart > stageStart, 'legend toggle lives inside the stage camera controls');
    assert.equal((html.match(/class="lm-legend-toggle"/g) || []).length, 1);
    assert.equal(html.includes('<details class="lm-diagram-guide"'), false, 'no standalone top or bottom guide disclosure remains');
    assert.equal(html.includes('class="lm-diagram-guide-popover"'), false, 'legend popover is closed by default');
    assert.match(html.slice(toggleStart, toggleStart + 260), /aria-expanded="false"/);
    assert.match(html.slice(stageStart, stageStart + 200), /tabindex="0" role="region"/);
    assert.match(html, /data-official-editor-placeholder="true"/);
  }
  const example = new URL('../../.locus-map/architecture/build-and-edit-sequence/build-and-edit-sequence.locus-map.json', import.meta.url);
  const { model, chain, scenes } = JSON.parse(readFileSync(example, 'utf8'));
  const view = projectedModel(model, chain.views[0]);
  assert.equal(view.presentationProfile, 'draw-scene-v1');
  const html = renderToStaticMarkup(React.createElement(InstalledViewer, { model: view, scene: scenes[view.id] }));
  assert.match(html, /class="lm-map-controls"/);
  assert.doesNotMatch(html, /class="lm-legend-toggle"/);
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

test('service chrome in DiagramGuide and EditorialKey stays English on Russian maps while preserving authored Russian text', async () => {
  const { savedCardTemplate } = await import('../../src/adapter/cards/template.js');
  const source = validateDiagramSource({
    schemaVersion: 1,
    id: 'ru-editorial-service-ui',
    title: `Payments in ${cyrillicName}`,
    question: 'How does a payment reach settlement?',
    profile: 'editorial-v5',
    accent: 'pay',
    language: 'ru',
    nodes: [
      { id: 'api', label: 'Gateway', kind: 'component' },
      { id: 'pay', label: 'Payment', kind: 'component' },
    ],
    relations: [
      { id: 'send', from: 'api', to: 'pay', label: 'request', colour: 'accent', line: 'solid' },
    ],
    areas: [
      { id: 'zone', title: 'Settlement area', style: 'outline', nodes: ['api', 'pay'] },
    ],
    layout: { mode: 'grid', routing: 'orthogonal', cells: { api: [0, 0], pay: [0, 1] } },
    page: { legend: false },
  });
  const { model, chain } = compileDiagramSource(source);
  const projection = projectedModel(model, chain.views[0]);
  const scene = sceneFor(projection, { includePageLegend: false });
  // Trigger hatched fill explanation row to verify English service copy.
  const shape = scene.elements.find(el => el.customData?.locusMap?.kind === 'node' && el.customData.locusMap.role === 'shape');
  shape.fillStyle = 'hachure';

  assert.equal(diagramGuideTriggerLabel(projection), 'Diagram key');
  const html = renderToStaticMarkup(React.createElement(DiagramGuide, {
    model: projection,
    elements: scene.elements,
    template: savedCardTemplate('editorial-v5'),
    onClose: () => {},
  }));
  for (const text of [
    'lang="en"',
    'aria-label="About this map"',
    'aria-label="Close legend"',
    'Area',
    'Action',
    'Action · Accent',
    'Diagonal hatching is the card fill.',
    'How to read this diagram',
    source.title,
    source.question,
  ]) {
    assert.ok(html.includes(text), `Missing expected text ${JSON.stringify(text)}:\n${html}`);
  }
  assert.doesNotMatch(html.replaceAll(source.title, ''), /\p{Script=Cyrillic}/u);

  // Uniform component maps keep the English "Components" badge even on Russian maps.
  const ruCompact = compactFixture('model');
  ruCompact.title = `Payments · ${cyrillicName}`;
  for (const node of ruCompact.nodes) {
    node.kind = 'component';
    node.technical = { ...(node.technical ?? {}), type: 'Component', external: false, language: 'ru' };
  }
  const compactHtml = renderToStaticMarkup(React.createElement(DiagramGuide, {
    model: ruCompact,
    template: savedCardTemplate(ruCompact.presentationProfile),
    onClose: () => {},
  }));
  assert.ok(compactHtml.includes('class="lm-diagram-guide-badge">Components</strong>'), compactHtml);
  assert.ok(compactHtml.includes(ruCompact.title));
  assert.doesNotMatch(compactHtml.replaceAll(ruCompact.title, ''), /\p{Script=Cyrillic}/u);

  // Retained C4 Russian model keeps English role/arrow labels and About trigger.
  const ruC4 = personFixture();
  ruC4.title = `Components in ${cyrillicName}`;
  for (const node of ruC4.nodes) node.technical = { ...(node.technical ?? {}), language: 'ru' };
  assert.equal(diagramGuideTriggerLabel(ruC4), 'About this map');
  const c4Html = renderToStaticMarkup(React.createElement(DiagramGuide, { model: ruC4, onClose: () => {} }));
  for (const label of [ruC4.title, 'Default key:', 'Person', 'Component', 'Data Store', 'Call / dependency / flow', 'Close legend']) {
    assert.ok(c4Html.includes(label), `C4 guide missing ${JSON.stringify(label)}`);
  }
  assert.doesNotMatch(c4Html.replaceAll(ruC4.title, ''), /\p{Script=Cyrillic}/u);
});
