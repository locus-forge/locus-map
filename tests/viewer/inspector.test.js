import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseAndValidate } from '../../src/contract/index.js';
import { clampInspectorPosition, inspectorKeyOffset, placeInspectorBeside } from '../../src/viewer/inspectorPosition.js';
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

test('keyboard movement has small and large steps and leaves other keys to the host', () => {
  assert.deepEqual(inspectorKeyOffset('ArrowLeft'), { x: -16, y: 0 });
  assert.deepEqual(inspectorKeyOffset('ArrowDown', true), { x: 0, y: 48 });
  assert.equal(inspectorKeyOffset('Escape'), null);
  assert.equal(inspectorKeyOffset('Tab'), null);
});

test('inspector prefers the right and lower sides without covering the selected item', () => {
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
    const overlap = Math.max(0, Math.min(point.x + card.width, anchor.x + anchor.width) - Math.max(point.x, anchor.x))
      * Math.max(0, Math.min(point.y + card.height, anchor.y + anchor.height) - Math.max(point.y, anchor.y));
    assert.equal(overlap, 0);
  }
  assert.deepEqual(placeInspectorBeside(cases[0][0], card, stage, [{ x: 320, y: 100, width: 300, height: 120 }]),
    { x: 100, y: 276 });
  assert.deepEqual(placeInspectorBeside(cases[0][0], { width: 336, height: 300 }, { width: 360, height: 720 }), { x: 12, y: 276 });
  assert.deepEqual(placeInspectorBeside({ x: 50, y: 50, width: 270, height: 370 },
    { width: 336, height: 620 }, { width: 360, height: 644 }), { x: 12, y: 436, maxHeight: 196 });
  assert.deepEqual(placeInspectorBeside({ x: 85, y: 152, width: 190, height: 196 },
    { width: 336, height: 476 }, { width: 360, height: 500 }), { x: 24, y: 351, maxHeight: 149 });
  assert.deepEqual(placeInspectorBeside({ x: 90, y: 120, width: 224, height: 360 },
    { width: 576, height: 500 }, { width: 600, height: 600 }), { x: 317, y: 100, maxWidth: 283 });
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
