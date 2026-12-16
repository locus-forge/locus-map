import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { build } from 'esbuild';

const require = createRequire(import.meta.url);
const result = await build({
  entryPoints: [new URL('../../src/viewer/ViewChainViewer.jsx', import.meta.url).pathname],
  bundle: true, write: false, platform: 'node', format: 'esm', loader: { '.css': 'empty', '.svg': 'dataurl' }, packages: 'external',
  plugins: [{ name: 'omit-browser-renderer-in-static-markup-check', setup(builder) {
    builder.onResolve({ filter: /DiagramViewer\.jsx$/ }, () => ({ path: 'diagram-viewer', namespace: 'test' }));
    builder.onLoad({ filter: /.*/, namespace: 'test' }, () => ({ contents: 'export const DiagramViewer = () => null;' }));
  } }],
});
const code = result.outputFiles[0].text.replace(/from "([^".][^"]*)"/gu, (_, specifier) => `from '${pathToFileURL(require.resolve(specifier)).href}'`);
const { ViewChainViewer } = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);

test('empty viewer markup offers an enabled opener, not a demo or endless preparation', () => {
  const html = renderToStaticMarkup(React.createElement(ViewChainViewer));
  assert.match(html, /<a [^>]*href="\/"[^>]*aria-label="Locus Map home"/u);
  assert.match(html, /Open a saved project map/);
  assert.match(html, /Choose a chain file/);
  assert.match(html, /<button type="button">Open chain file<\/button>/);
  assert.doesNotMatch(html, /Preparing|lm-view-chain|Save chain file/);
});

test('production entry dependency graph contains no examples', async () => {
  const bundle = await build({ entryPoints: [new URL('../../src/main.jsx', import.meta.url).pathname],
    bundle: true, write: false, metafile: true, format: 'esm', packages: 'external', loader: { '.css': 'empty', '.svg': 'dataurl' } });
  assert.equal(Object.keys(bundle.metafile.inputs).some(path => path.includes('/examples/') || path.startsWith('examples/')), false);
});
