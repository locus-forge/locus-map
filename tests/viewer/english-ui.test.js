import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { cyrillicName, secondCyrillicName } from '../fixtures/unicode.mjs';
import { pathToFileURL } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { build } from 'esbuild';

const require = createRequire(import.meta.url);

async function loadComponent(relativePath, { stubEditor = false } = {}) {
  const plugins = stubEditor ? [{
    name: 'external-editor-placeholder',
    setup(builder) {
      builder.onResolve({ filter: /^@excalidraw\/excalidraw$/ }, () => ({ path: 'editor', namespace: 'editor-placeholder' }));
      builder.onLoad({ filter: /.*/, namespace: 'editor-placeholder' }, () => ({
        contents: `import React from 'react';
          export const Excalidraw = () => React.createElement('div', { 'data-editor': true });
          export const CaptureUpdateAction = { NEVER: 'never', IMMEDIATELY: 'immediately' };
          export const restore = x => x;
          export const FONT_FAMILY = {};
          const measure = () => { throw new Error('Static UI rendering cannot measure the canvas.'); };
          export { measure as getCommonBounds, measure as sceneCoordsToViewportCoords, measure as viewportCoordsToSceneCoords };`,
        loader: 'js',
      }));
    },
  }] : [];
  const { outputFiles } = await build({
    entryPoints: [new URL(relativePath, import.meta.url).pathname],
    bundle: true,
    write: false,
    platform: 'node',
    format: 'esm',
    loader: { '.css': 'empty' },
    external: ['react'],
    plugins,
  });
  const code = outputFiles[0].text.replace(/from "react"/gu, `from '${pathToFileURL(require.resolve('react')).href}'`);
  return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
}

const { RegenerationComparison } = await loadComponent('../../src/viewer/RegenerationComparison.jsx');
const { CanvasPreview } = await loadComponent('../../src/viewer/details/CanvasPreview.jsx', { stubEditor: true });

test('RegenerationComparison renders English service labels and actions across available and unavailable states', () => {
  const comparison = {
    status: 'available',
    previous: { path: 'maps/prev.locus-map.json', url: 'https://example.test/prev' },
    report: {
      semantic: {
        equal: false,
        model: {
          fields: [{ field: 'title', previous: cyrillicName, candidate: secondCyrillicName }],
          catalogueOrder: [],
          nodes: { added: ['n2'], removed: [], changed: [] },
          edges: { added: [], removed: [], changed: [] },
        },
        chain: {
          fields: [],
          views: { added: [], removed: [], changed: [] },
          links: { added: [], removed: [], changed: [] },
        },
        assets: { added: [], removed: [], changed: [] },
      },
      presentation: {
        status: 'compared',
        equal: false,
        viewOrder: false,
        views: { added: [], removed: [], changed: [] },
      },
      untransferred: {
        elements: [{ viewId: 'root', elementIds: ['a', 'b'], unmappedElementIds: ['b'] }],
      },
    },
  };
  const html = renderToStaticMarkup(React.createElement(RegenerationComparison, {
    comparison,
    candidatePath: 'maps/candidate.locus-map.json',
  }));
  for (const label of [
    'New candidate vs. previous version',
    'Candidate:',
    'Previous version:',
    'Semantic changes found.',
    'Semantic differences',
    'Saved presentation differences',
    'Previous presentation saved separately',
    'Open previous version — read-only',
    'Continue with candidate',
  ]) {
    assert.ok(html.includes(label), `Missing English label ${JSON.stringify(label)}:\n${html}`);
  }
  assert.doesNotMatch(html, /\p{Script=Cyrillic}/u, 'RegenerationComparison chrome must not contain Cyrillic text');

  const unverifiedHtml = renderToStaticMarkup(React.createElement(RegenerationComparison, {
    comparison: {
      ...comparison,
      report: {
        ...comparison.report,
        semantic: { ...comparison.report.semantic, equal: true },
        presentation: { status: 'unverified', reason: 'different-model-identity' },
        untransferred: {},
      },
    },
    candidatePath: 'maps/candidate.locus-map.json',
  }));
  assert.ok(unverifiedHtml.includes('No semantic changes.'));
  assert.ok(unverifiedHtml.includes('Presentation not compared: the documents have different model identities.'));

  const unavailableHtml = renderToStaticMarkup(React.createElement(RegenerationComparison, {
    comparison: { status: 'unavailable' },
    candidatePath: 'maps/candidate.locus-map.json',
  }));
  assert.ok(unavailableHtml.includes('Comparison is unavailable. Open it again.'));
  assert.doesNotMatch(unavailableHtml, /\p{Script=Cyrillic}/u);
});

test('CanvasPreview renders English Note control even when the map model is Russian', t => {
  const report = console.error;
  t.mock.method(console, 'error', (message, ...args) => {
    if (typeof message === 'string' && message.startsWith('Warning: useLayoutEffect does nothing on the server')) return;
    report(message, ...args);
  });
  const ruModel = {
    id: 'ru-map',
    title: 'Orders by country',
    nodes: [{ id: 'orders', label: cyrillicName, body: 'Orders for this destination.', technical: { type: 'Component', language: 'ru' } }],
    edges: [],
    evidence: {},
  };
  const html = renderToStaticMarkup(React.createElement(CanvasPreview, {
    attachment: null,
    title: ruModel.nodes[0].label,
    item: ruModel.nodes[0],
    kind: 'node',
    model: ruModel,
    onClose: () => {},
  }));
  assert.ok(html.includes('Note</button>'), `CanvasPreview should render English Note toggle:\n${html}`);
  assert.ok(html.includes(`aria-label="Canvas preview: ${cyrillicName}"`), 'Authored Russian title must be preserved');
  assert.doesNotMatch(html.replaceAll(cyrillicName, ''), /\p{Script=Cyrillic}/u);
});
