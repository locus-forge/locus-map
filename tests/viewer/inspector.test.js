import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseAndValidate } from '../../src/contract/index.js';
import { clampInspectorPosition, inspectorKeyOffset, placeInspectorBeside, rectOverlapArea, resizeInspector, resolveInspectorOpenPosition } from '../../src/viewer/inspectorPosition.js';
import { createInspectorNavigationInput, prepareInspectorHarnessInput } from './inspectorFixture.js';

test('inspector browser fixture variants preserve uniform explained-v4 admission', () => {
  const source = JSON.parse(readFileSync(new URL('../fixtures/contract/component.json', import.meta.url)));
  const input = prepareInspectorHarnessInput(source);
  const navigation = createInspectorNavigationInput(input);
  for (const candidate of [input, navigation, { ...navigation, title: 'Replacement navigation fixture' }]) {
    const model = parseAndValidate(candidate);
    assert.ok(model.nodes.every(node => node.technical.presentation === 'explained-v4'));
  }
});

test('inspector clamps every edge and preserves a valid fractional position without mutating it', () => {
  const card = { width: 740, height: 360 }, stage = { width: 1200, height: 720 };
  assert.deepEqual(clampInspectorPosition({ x: -500, y: -500 }, card, stage), { x: 12, y: 12 });
  assert.deepEqual(clampInspectorPosition({ x: 2000, y: 2000 }, card, stage), { x: 448, y: 348 });
  const position = Object.freeze({ x: 180.5, y: 97.25 });
  assert.deepEqual(clampInspectorPosition(position, card, stage), position);
});

test('resizing or expanding content keeps the card in narrow and constrained containers', () => {
  const position = { x: 448, y: 348 };
  assert.deepEqual(clampInspectorPosition(position, { width: 336, height: 696 }, { width: 360, height: 720 }), { x: 12, y: 12 });
  assert.deepEqual(clampInspectorPosition(position, { width: 340, height: 400 }, { width: 350, height: 400 }), { x: 5, y: 0 });
});

test('resizing clamps moving edges at the stage and reading limits without displacing opposite edges', () => {
  const start = Object.freeze({ x: 120, y: 50, width: 600, height: 450 });
  const stage = { width: 900, height: 640 };
  assert.deepEqual(resizeInspector(start, 'nw', -500, -500, stage),
    { x: 0, y: 0, size: { width: 720, height: 500 } });
  assert.deepEqual(resizeInspector(start, 'nw', 900, 900, stage),
    { x: 440, y: 320, size: { width: 280, height: 180 } });
  assert.deepEqual(resizeInspector(start, 'se', 900, 900, stage),
    { x: 120, y: 50, size: { width: 780, height: 590 } });
  assert.deepEqual(resizeInspector(start, 'se', 1900, 1900, { width: 2000, height: 2000 }),
    { x: 120, y: 50, size: { width: 1280, height: 1200 } });
  assert.deepEqual(resizeInspector(start, 'sw', 30, 0, stage), { x: 150, y: 50, size: { width: 570 } });
  const narrow = { x: 12, y: 12, width: 236, height: 340 };
  assert.deepEqual(resizeInspector(narrow, 'ne', 20, 60, { width: 260, height: 400 }),
    { x: 12, y: 72, size: { height: 280 } });
  assert.deepEqual(resizeInspector(narrow, 's', 99, 1000, { width: 260, height: 400 }),
    { x: 12, y: 12, size: { height: 376 } });
});

test('inspector vertical resize reaches actual viewer bottom over inset and tall-window limits while keeping opposite edges fixed', () => {
  const start = Object.freeze({ x: 120, y: 12, width: 600, height: 300 });
  const bounds = { width: 900, height: 820 };
  assert.deepEqual(resizeInspector(start, 's', 0, 1200, bounds, { reachViewerBottom: true }),
    { x: 120, y: 12, size: { height: 808 } });
  assert.deepEqual(resizeInspector(start, 'se', 80, 1200, bounds, { reachViewerBottom: true }),
    { x: 120, y: 12, size: { width: 680, height: 808 } });
  assert.deepEqual(resizeInspector(start, 'sw', -40, 1200, bounds, { reachViewerBottom: true }),
    { x: 80, y: 12, size: { width: 640, height: 808 } });
  // Tall window (> 1200px): vertical drag reaches bottom while width retains its readable 1280px cap.
  const tall = { width: 2000, height: 1600 };
  assert.deepEqual(resizeInspector({ x: 120, y: 50, width: 600, height: 450 }, 'se', 1900, 1900, tall, { reachViewerBottom: true }),
    { x: 120, y: 50, size: { width: 1280, height: 1550 } });
  // Top edge resize from a bottom-aligned tall card reaches y = 0 while keeping bottom fixed.
  assert.deepEqual(resizeInspector({ x: 120, y: 50, width: 600, height: 1550 }, 'n', 0, -200, tall, { reachViewerBottom: true }),
    { x: 120, y: 0, size: { height: 1600 } });
  // Fractional viewer bottom never shrinks a blocked outward drag.
  const fractional = { width: 640.5, height: 800.75 };
  assert.deepEqual(resizeInspector({ x: 12, y: 0, width: 616.5, height: 800.75 }, 's', 0, 40, fractional, { reachViewerBottom: true }),
    { x: 12, y: 0, size: {} });
});

test('a fractional viewport cap never rounds a blocked outward resize into a smaller preference', () => {
  const stage = { width: 640.5, height: 500.75 };
  const start = { x: 12, y: 12, width: 616.5, height: 476.75 };
  assert.deepEqual(resizeInspector(start, 'nw', -80, -40, stage), { x: 12, y: 12, size: {} });
  assert.deepEqual(resizeInspector(start, 'ne', 40, 10, stage), { x: 12, y: 21.75, size: { height: 467 } });
});

test('keyboard movement has small and large steps and leaves other keys to the host', () => {
  assert.deepEqual(inspectorKeyOffset('ArrowLeft'), { x: -16, y: 0 });
  assert.deepEqual(inspectorKeyOffset('ArrowDown', true), { x: 0, y: 48 });
  assert.equal(inspectorKeyOffset('Escape'), null);
  assert.equal(inspectorKeyOffset('Tab'), null);
});

test('inspector prefers the right and lower sides and keeps its full preferred size without shrinking', () => {
  const card = { width: 420, height: 240 }, stage = { width: 1200, height: 900 };
  const cases = [
    [{ x: 100, y: 100, width: 200, height: 160 }, { x: 316, y: 100 }], // right
    [{ x: 850, y: 100, width: 200, height: 160 }, { x: 768, y: 276 }], // below, shifted left
    [{ x: 400, y: 100, width: 400, height: 160 }, { x: 400, y: 276 }], // below
    [{ x: 400, y: 750, width: 400, height: 130 }, { x: 400, y: 494 }], // above
  ];
  for (const [anchor, expected] of cases) {
    const point = placeInspectorBeside(anchor, card, stage);
    assert.deepEqual(point, expected);
    assert.equal(rectOverlapArea({ ...point, ...card }, anchor), 0);
  }
  assert.deepEqual(placeInspectorBeside(cases[0][0], card, stage, [{ x: 320, y: 100, width: 300, height: 120 }]),
    { x: 100, y: 276 });
  assert.deepEqual(placeInspectorBeside(cases[0][0], { width: 336, height: 300 }, { width: 360, height: 720 }), { x: 12, y: 276 });

  // When a full 760x720 card cannot fit beside an anchor with zero gap, keep full size clamped inside stage and minimize anchor overlap.
  const wideCard = { width: 760, height: 720 }, desktop = { width: 1200, height: 800 };
  const rightAnchor = { x: 760, y: 200, width: 220, height: 140 };
  const leftEdge = placeInspectorBeside(rightAnchor, wideCard, desktop);
  assert.deepEqual(leftEdge, { x: 12, y: 68 });
  assert.equal('maxWidth' in leftEdge, false);
  assert.equal('maxHeight' in leftEdge, false);
  assert.equal(rectOverlapArea({ ...leftEdge, ...wideCard }, rightAnchor), 12 * 140);
});

test('reopening reuses the diagram position unless it substantially covers the clicked item', () => {
  const card = { width: 760, height: 720 }, stage = { width: 1280, height: 800 };
  const savedLeft = { x: 12, y: 40, manual: true };

  // First open with no saved position auto-places beside the clicked card.
  const first = resolveInspectorOpenPosition(undefined, { x: 900, y: 200, width: 220, height: 140 }, card, stage);
  assert.equal(first.reused, false);
  assert.equal(first.manual, false);
  assert.equal(rectOverlapArea({ ...first, ...card }, { x: 900, y: 200, width: 220, height: 140 }), 0);

  // Clicked card is clear of savedLeft -> reuse savedLeft exactly.
  const clearAnchor = { x: 920, y: 200, width: 220, height: 140 };
  assert.deepEqual(resolveInspectorOpenPosition(savedLeft, clearAnchor, card, stage),
    { x: 12, y: 40, manual: true, reused: true });

  // Clicked card is only slightly grazed (50px of 220px width ~= 22.7% <= 35%) -> keep savedLeft.
  const grazedAnchor = { x: 722, y: 200, width: 220, height: 140 };
  assert.deepEqual(resolveInspectorOpenPosition(savedLeft, grazedAnchor, card, stage),
    { x: 12, y: 40, manual: true, reused: true });

  // Clicked card was hidden underneath savedLeft -> relocate to the clear right side at full size.
  const coveredAnchor = { x: 120, y: 200, width: 220, height: 140 };
  const relocated = resolveInspectorOpenPosition(savedLeft, coveredAnchor, card, stage);
  assert.equal(relocated.reused, false);
  assert.equal(relocated.manual, false);
  assert.equal(rectOverlapArea({ ...relocated, ...card }, coveredAnchor), 0);
  assert.ok(relocated.x >= coveredAnchor.x + coveredAnchor.width);

  // Tight viewport where no clearer placement exists -> keep clamped saved position without jumping.
  const narrowStage = { width: 360, height: 640 }, narrowCard = { width: 336, height: 616 };
  const narrowReused = resolveInspectorOpenPosition({ x: 12, y: 12, manual: true }, { x: 60, y: 100, width: 220, height: 140 }, narrowCard, narrowStage);
  assert.deepEqual(narrowReused, { x: 12, y: 12, manual: true, reused: true });

  // Manual full-height placement extending over a footer strip preserves exact y when uncovered and relocates to stage when covered.
  const viewerBounds = { width: 1280, height: 820 };
  const fullHeightCard = { width: 760, height: 800 };
  const savedExtended = { x: 12, y: 20, manual: true };
  assert.deepEqual(
    resolveInspectorOpenPosition(savedExtended, clearAnchor, card, stage, [], { card: fullHeightCard, stage: viewerBounds }),
    { x: 12, y: 20, manual: true, reused: true },
  );
  const relocatedExtended = resolveInspectorOpenPosition(savedExtended, coveredAnchor, card, stage, [], { card: fullHeightCard, stage: viewerBounds });
  assert.equal(relocatedExtended.reused, false);
  assert.equal(relocatedExtended.manual, false);
  assert.ok(relocatedExtended.y + card.height <= stage.height - 12);
});


// Exercise the real card consumer, rather than searching its JSX source.
const React = (await import('react')).default;
const { renderToStaticMarkup } = await import('react-dom/server');
const { build } = await import('esbuild');
const { createRequire } = await import('node:module');
const { pathToFileURL } = await import('node:url');
const { indexModel } = await import('../../src/contract/index.js');
const require = createRequire(import.meta.url);
const cardBuild = await build({ entryPoints: [new URL('../../src/viewer/details/MeaningFirst.jsx', import.meta.url).pathname], bundle: true, write: false, platform: 'node', format: 'esm', external: ['react'] });
const cardCode = cardBuild.outputFiles[0].text.replaceAll('from "react"', `from '${pathToFileURL(require.resolve('react')).href}'`);
const { MeaningFirst } = await import(`data:text/javascript;base64,${Buffer.from(cardCode).toString('base64')}`);
const settingsBuild = await build({ entryPoints: [new URL('../../src/viewer/details/InspectorReadingSettings.jsx', import.meta.url).pathname], bundle: true, write: false, platform: 'node', format: 'esm', external: ['react'] });
const settingsCode = settingsBuild.outputFiles[0].text.replaceAll('from "react"', `from '${pathToFileURL(require.resolve('react')).href}'`);
const { DEFAULT_DOCK_WIDTH, DEFAULT_NOTE_WIDTH, resolveInspectorDockWidth, resolveInspectorNoteWidth, resolveInspectorReadingPreferences } = await import(`data:text/javascript;base64,${Buffer.from(settingsCode).toString('base64')}`);

test('inspector reading preferences default to 760x720, migrate customized v1 fields, and preserve explicit v2 values', () => {
  assert.deepEqual(resolveInspectorReadingPreferences(null, null), { width: 760, height: 720, zoom: 100 });
  // Uncustomized auto-written v1 defaults upgrade cleanly to 760x720.
  assert.deepEqual(resolveInspectorReadingPreferences(null, { width: 640, height: 500, zoom: 100 }),
    { width: 760, height: 720, zoom: 100 });
  // Partially customized v1 preserves only customized fields and upgrades untouched dimensions.
  assert.deepEqual(resolveInspectorReadingPreferences(null, { width: 640, height: 380, zoom: 125 }),
    { width: 760, height: 380, zoom: 125 });
  assert.deepEqual(resolveInspectorReadingPreferences(null, { width: 820, height: 680, zoom: 100 }),
    { width: 820, height: 680, zoom: 100 });
  // Explicit v2 settings (even if equal to old defaults) are preserved verbatim.
  assert.deepEqual(resolveInspectorReadingPreferences({ width: 640, height: 500, zoom: 100 }, { width: 900, height: 800, zoom: 150 }),
    { width: 640, height: 500, zoom: 100 });
  // Tall-window heights above 1200px survive reload while extreme values stay bounded.
  assert.deepEqual(resolveInspectorReadingPreferences({ width: 900, height: 1480, zoom: 100 }, null),
    { width: 900, height: 1480, zoom: 100 });
  assert.equal(resolveInspectorReadingPreferences({ width: 900, height: 99999, zoom: 100 }, null).height, 8192);
  // Docked width defaults to 480px and clamps independently of floating width.
  assert.equal(resolveInspectorDockWidth(null), DEFAULT_DOCK_WIDTH);
  assert.equal(resolveInspectorDockWidth({ width: 760 }), 480);
  assert.equal(resolveInspectorDockWidth({ dockWidth: 640 }), 640);
  assert.equal(resolveInspectorDockWidth({ dockWidth: 120 }), 280);
  assert.equal(resolveInspectorDockWidth({ dockWidth: 5000 }), 1280);
  // Standalone note width defaults to 440px and clamps independently of document and docked widths.
  assert.equal(resolveInspectorNoteWidth(null), DEFAULT_NOTE_WIDTH);
  assert.equal(DEFAULT_NOTE_WIDTH, 440);
  assert.equal(resolveInspectorNoteWidth({ width: 1100, dockWidth: 640 }), 440);
  assert.equal(resolveInspectorNoteWidth({ noteWidth: 520 }), 520);
  assert.equal(resolveInspectorNoteWidth({ noteWidth: 120 }), 280);
  assert.equal(resolveInspectorNoteWidth({ noteWidth: 5000 }), 1280);
});
function accessibleFixture() {
  const node = (id, label, kind, notation, type) => ({ id, label, kind, status: 'current', body: label + ' full explanation.', evidence: [], notation: { type: notation },
    technical: { presentation: 'explained-v4', responsibility: label + ' responsibility.', ...(type ? { type } : {}) } });
  return parseAndValidate({ schemaVersion: 2, id: 'accessible-notation', title: 'Accessible notation', presentationProfile: 'archimate-application-v1',
    nodes: [node('reader', 'Active reader', 'component', 'application-process', 'Component'), node('data', 'Saved data', 'artifact', 'data-object', 'Artifact'), node('decision', 'Review decision', 'decision', 'application-process')],
    edges: [{ id: 'read', from: 'data', to: 'reader', label: 'loads approved input', condition: 'only after approval', kind: 'data', status: 'current', evidence: [], notation: { type: 'access', mode: 'read', owner: 'reader' } }],
    layout: { family: 'semantic' }, evidence: {}, assets: {} });
}
function nodeMarkup(model, id) {
  return renderToStaticMarkup(React.createElement(MeaningFirst, { item: model.nodes.find(node => node.id === id), model, indexes: indexModel(model), onChoose() {} }));
}
test('CQ-F-003: Access control exposes active reader, data object, direction and guard through its description', () => {
  const html = nodeMarkup(accessibleFixture(), 'reader');
  const button = html.match(/<button[^>]*aria-label="Incoming: Saved data — loads approved input → Active reader"[^>]*>/)?.[0];
  assert.ok(button, html);
  const ids = button.match(/aria-describedby="([^"]+)"/)[1].split(' ');
  assert.deepEqual(ids, ['lm-relation-notation-reader-read', 'lm-relation-condition-reader-read']);
  const descriptions = ids.map(id => html.match(new RegExp(`<span id="${id}"[^>]*>(.*?)</span>`, 's'))?.[1]);
  assert.ok(descriptions.every(Boolean), 'Every accessible description resolves to rendered content');
  assert.match(descriptions[0], /Active reader reads Saved data/);
  assert.match(descriptions[0], /Metamodel source: Active reader; target: Saved data/);
  assert.match(descriptions[0], /From\/To retain data-flow direction/);
  assert.match(descriptions[1], /only after approval/);
});
test('CQ-F-003: admitted decision without technical.type has no empty technical-context label', () => {
  const model = accessibleFixture(), decision = model.nodes.find(node => node.id === 'decision');
  assert.equal(Object.hasOwn(decision.technical, 'type'), false);
  const html = nodeMarkup(model, 'decision');
  assert.match(html, /Application Process/); assert.match(html, /Status: current/);
  assert.doesNotMatch(html, /Technical context:/);
  assert.match(nodeMarkup(model, 'reader'), /Technical context: Component/);
});

const inspectorBuild = await build({
  entryPoints: [new URL('../../src/viewer/Inspector.jsx', import.meta.url).pathname],
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
  external: ['react', 'react-dom'],
  plugins: [{
    name: 'stub-css',
    setup(pluginBuild) {
      pluginBuild.onLoad({ filter: /\.css$/ }, () => ({ contents: '', loader: 'js' }));
    },
  }],
});
const inspectorCode = inspectorBuild.outputFiles[0].text
  .replaceAll('from "react"', `from '${pathToFileURL(require.resolve('react')).href}'`)
  .replaceAll('from "react-dom"', `from '${pathToFileURL(require.resolve('react-dom')).href}'`);
const { Inspector } = await import(`data:text/javascript;base64,${Buffer.from(inspectorCode).toString('base64')}`);

test('Inspector SSR suppresses redundant fallback Note for packaged docs and keeps it for offline linked Markdown, distinct details, and commonmark-v1', async () => {
  const { compileDiagramSource } = await import('../../src/authoring/diagramSource.js');
  const { model: compiled } = compileDiagramSource({
    schemaVersion: 1,
    id: 'ssr-note-test',
    title: 'SSR Note Test',
    profile: 'editorial-v5',
    layout: { mode: 'auto' },
    nodes: [
      { id: 'pkg', label: 'Packaged', kind: 'component', body: 'Validates input' },
      { id: 'linked', label: 'Linked', kind: 'component', body: 'Validates input' },
      { id: 'distinct', label: 'Distinct', kind: 'component', body: 'Validates input', details: 'Extra author note' },
      { id: 'cm', label: 'CommonMark', kind: 'component', body: 'Validates input', details: 'Validates input', detailsFormat: 'commonmark-v1' },
    ],
    relations: [],
  });
  const base = parseAndValidate({
    ...compiled,
    reading: {
      files: {
        fPkg: { kind: 'markdown', name: 'materials/pkg.md', text: '# Packaged doc\n', images: {} },
        fLinked: { kind: 'original', sourcePath: 'docs/linked.md' },
      },
      items: {
        pkg: ['fPkg'],
        linked: ['fLinked'],
        distinct: ['fPkg'],
        cm: ['fPkg'],
      },
    },
  });
  const indexes = indexModel(base);
  const renderNode = (id, originalBinding) => renderToStaticMarkup(React.createElement(Inspector, {
    model: base,
    indexes,
    focus: { kind: 'node', id },
    originalBinding,
    assetUrls: {},
    getPlacement: () => ({ width: 760, height: 720, x: 12, y: 12 }),
    positions: new Map(),
    historyLength: 0,
    onClose() {},
    onBack() {},
  }));

  assert.doesNotMatch(renderNode('pkg', undefined), /data-card-section="note"/);
  assert.match(renderNode('linked', undefined), /data-card-section="note"/);
  assert.match(renderNode('linked', { linkedMarkdownAvailable: false, client: { readOriginalMarkdown: async () => '# Hi' } }), /data-card-section="note"/);
  assert.match(renderNode('distinct', undefined), /data-card-section="note"/);
  assert.match(renderNode('cm', undefined), /data-card-section="note"/);
});
