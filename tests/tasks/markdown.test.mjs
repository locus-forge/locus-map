import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const entry = fileURLToPath(new URL('../../src/viewer/details/ReadingMarkdown.jsx', import.meta.url));
const { outputFiles } = await build({ entryPoints: [entry], bundle: true, write: false, platform: 'node',
  format: 'esm', external: ['react'] });
const react = pathToFileURL(createRequire(import.meta.url).resolve('react')).href;
const code = outputFiles[0].text.replace(/from "react"/gu, `from '${react}'`);
const { ReadingMarkdown, LocalMarkdownBody } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const render = (component, props) => renderToStaticMarkup(React.createElement(component, props));

test('local task reading shares card formatting and displays only its own title once', () => {
  const body = '## Notes\n\n- **Important**\n- inline `code`\n\n> Quote\n\n```js\nconst n = 1;\n```\n\n'
    + '| Field | Value |\n| --- | --- |\n| status | review |\n\nSee [guide](https://example.test/guide).\n\n<b>literal HTML</b>';
  const shared = render(ReadingMarkdown, { file: { text: body, images: {} } });
  const local = render(LocalMarkdownBody, { body: '# W-1: Test\n\n' + body, id: 'W-1', title: 'Test' });
  assert.equal(local, shared);
  for (const html of ['<h2>Notes</h2>', '<strong>Important</strong>', '<code>code</code>', '<blockquote>', '<li>', '<pre', '<a ', '<table>', '&lt;b&gt;']) assert(local.includes(html));
  const image = render(LocalMarkdownBody, { body: '![diagram](https://example.test/image.png)', id: 'W-1', title: 'Test' });
  assert(image.includes('diagram') && !image.includes('<img'));
  assert(render(LocalMarkdownBody, { body: '---\nextra: body content\n---\n', id: 'W-1', title: 'Test' }).includes('extra: body content'));
  const title = 'Reading **a** task';
  for (const heading of ['# W-1: Reading **a** task', 'Reading **a** task\n==================']) {
    const html = render(LocalMarkdownBody, { body: heading + '\n\n## Work', id: 'W-1', title });
    assert(!html.includes('<h1>'));
    assert(html.includes('<h2>Work</h2>'));
  }
  assert.match(render(LocalMarkdownBody, { body: '# Independent heading', id: 'W-1', title: 'Test' }), /<h1>Independent heading<\/h1>/);
});

test('a long original keeps links to late definitions and fenced blocks spanning the model-body limit', () => {
  const body = 'See [source][ref].\n\n```text\n' + 'line\n'.repeat(4000) + '```\n\n## End\n\n[ref]: https://example.test/full';
  const html = render(LocalMarkdownBody, { body, id: 'W-1', title: 'Test' });
  assert.match(html, /href="https:\/\/example.test\/full"/);
  assert.match(html, /<code>line\n(?:line\n){3999}<\/code>/);
  assert.match(html, /<h2>End<\/h2>/);
});

test('local task Markdown renders math in the shared reading view', () => {
  const html = render(LocalMarkdownBody, { body: '# Ratio **test** $a/b$\n\nRatio $a/b$.', id: 'W-1', title: 'Ratio test $a/b$' });
  assert.match(html, /<math\b/);
  assert.doesNotMatch(html, /<h1>/);
});
