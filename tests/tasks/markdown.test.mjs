import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { markdownHeadingIds } from '../../src/contract/readingMarkdown.js';

const entry = fileURLToPath(new URL('../../src/viewer/details/ReadingMarkdown.jsx', import.meta.url));
const { outputFiles } = await build({ entryPoints: [entry], bundle: true, write: false, platform: 'node',
  format: 'esm', external: ['react'] });
const react = pathToFileURL(createRequire(import.meta.url).resolve('react')).href;
const code = outputFiles[0].text.replace(/from "react"/gu, `from '${react}'`);
const { NoteMarkdownBody, ReadingMarkdown, LocalMarkdownBody } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const render = (component, props) => renderToStaticMarkup(React.createElement(component, props));

test('local task reading shares card formatting and displays only its own title once', () => {
  const body = '## Notes\n\n- **Important**\n- inline `code`\n\n> Quote\n\n```js\nconst n = 1;\n```\n\n'
    + '| Field | Value |\n| --- | --- |\n| status | review |\n\nSee [guide](https://example.test/guide).\n\n<b>literal HTML</b>';
  const shared = render(ReadingMarkdown, { file: { text: body, images: {} } });
  const local = render(LocalMarkdownBody, { body: '# W-1: Test\n\n' + body, id: 'W-1', title: 'Test' });
  assert.match(local, /data-heading-line="3"/);
  assert.equal(local.replace('data-heading-line="3"', 'data-heading-line="1"'), shared);
  for (const html of ['>Notes</h2>', '<strong>Important</strong>', '<code>code</code>', '<blockquote>', '<li>', '<pre', '<a ', '<div class="lm-table-scroll" tabindex="0"><table>', '&lt;b&gt;']) assert(local.includes(html));
  const image = render(LocalMarkdownBody, { body: '![diagram](https://example.test/image.png)', id: 'W-1', title: 'Test' });
  assert(image.includes('diagram') && !image.includes('<img'));
  assert(render(LocalMarkdownBody, { body: '---\nextra: body content\n---\n', id: 'W-1', title: 'Test' }).includes('extra: body content'));
  const title = 'Reading **a** task';
  for (const heading of ['# W-1: Reading **a** task', 'Reading **a** task\n==================']) {
    const html = render(LocalMarkdownBody, { body: heading + '\n\n## Work', id: 'W-1', title });
    assert.doesNotMatch(html, /<h1\b/);
    assert.match(html, /<h2 data-heading-id="work"[^>]*>Work<\/h2>/);
  }
  assert.match(render(LocalMarkdownBody, { body: '# Independent heading', id: 'W-1', title: 'Test' }), /<h1 [^>]*>Independent heading<\/h1>/);
});

test('a long original keeps links to late definitions and fenced blocks spanning the model-body limit', () => {
  const body = 'See [source][ref].\n\n```text\n' + 'line\n'.repeat(4000) + '```\n\n## End\n\n[ref]: https://example.test/full';
  const html = render(LocalMarkdownBody, { body, id: 'W-1', title: 'Test' });
  assert.match(html, /href="https:\/\/example.test\/full"/);
  assert.match(html, /<code>line\n(?:line\n){3999}<\/code>/);
  assert.match(html, /<h2 [^>]*>End<\/h2>/);
});

test('local task Markdown renders math in the shared reading view', () => {
  const html = render(LocalMarkdownBody, { body: '# Ratio **test** $a/b$\n\nRatio $a/b$.', id: 'W-1', title: 'Ratio test $a/b$' });
  assert.match(html, /<math\b/);
  assert.doesNotMatch(html, /<h1\b/);
});

test('NoteMarkdownBody renders GFM pipe tables with scroll wrapper, alignment, math and safety checks', () => {
  const tableBody = [
    '| Assumption | Policy | Scope | Constraint |',
    '| :--- | :---: | ---: | --- |',
    '| `20261012-news-development-time` | `block` | `development_only` | [ok](https://example.test/a) [bad](javascript:alert(1)) <b>raw</b> |',
  ].join('\n');
  const html = render(NoteMarkdownBody, { body: tableBody });
  assert(html.includes('<div class="lm-table-scroll" tabindex="0"><table>'));
  assert(html.includes('<th style="text-align:left">Assumption</th>'));
  assert(html.includes('<th style="text-align:center">Policy</th>'));
  assert(html.includes('<th style="text-align:right">Scope</th>'));
  assert(html.includes('<code>20261012-news-development-time</code>'));
  assert(html.includes('href="https://example.test/a"'));
  assert(!html.includes('javascript:alert'));
  assert(html.includes('&lt;b&gt;raw&lt;/b&gt;') && !html.includes('<b>raw</b>'));

  const withMath = render(NoteMarkdownBody, { body: '| Metric | Formula |\n| --- | --- |\n| Ratio | $a/b$ |' });
  assert(withMath.includes('<div class="lm-table-scroll" tabindex="0"><table>'));
  assert.match(withMath, /<math\b/);

  const ambiguousMathWithTable = render(NoteMarkdownBody, {
    body: '| Item | Rule |\n| --- | --- |\n| Cost | Price $5 then `echo x$` |',
  });
  assert(ambiguousMathWithTable.includes('<div class="lm-table-scroll" tabindex="0"><table>'));
  assert(ambiguousMathWithTable.includes('<code>echo x$</code>'));
  assert.doesNotMatch(ambiguousMathWithTable, /<math\b/);

  const oversized = render(NoteMarkdownBody, { body: '| A |\n| --- |\n| ' + 'x'.repeat(17_000) + ' |' });
  assert(oversized.includes('role="alert"') && !oversized.includes('<table>'));
});

test('displayed heading IDs and raw lines agree for original and stored Markdown', () => {
  const text = [
    '\uFEFF---', 'title: Metadata', '# Ignored', '---', '# **Overview Δ**', '## [Overview Δ](https://example.org)',
    '~~~', '# Not a heading', '~~~', '### Overview Δ-1', '#### Overview Δ', '##### !!!', '###### `A-B` and *C*',
    '', 'Setext', 'label', '------', '', '> ## ![Image](chart.png) and text',
  ].join('\r\n');
  const targets = html => [...html.matchAll(/<h(\d) data-heading-id="([^"]+)" data-heading-line="(\d+)"/gu)]
    .map(([, level, id, line]) => [Number(level), id, Number(line)]);
  const expected = [
    [1, 'overview-δ', 5], [2, 'overview-δ-1', 6], [3, 'overview-δ-1-1', 10], [4, 'overview-δ-2', 11],
    [5, 'section', 12], [6, 'a-b-and-c', 13], [2, 'setext-label', 15], [2, 'image-and-text', 19],
  ];
  assert.deepEqual([...markdownHeadingIds(text)], expected.map(([, id]) => id));
  for (const file of [{ kind: 'original', text }, { kind: 'markdown', text, images: { 'chart.png': 'chart' } }]) {
    assert.deepEqual(targets(render(ReadingMarkdown, { file })), expected);
  }
  assert.deepEqual(targets(render(ReadingMarkdown, { file: { kind: 'original', text: 'No titles' } })), []);
  const body = '# Task\n\n## Task';
  assert.deepEqual(targets(render(LocalMarkdownBody, {
    body, original: '---\nid: W-1\n---\n' + body, title: 'Task', id: 'W-1',
  })), [[2, 'task', 6]]);
});

test('the legacy display grammar retains positions and images beyond the last table column', () => {
  const text = '# Start\n\n| Name |\n| --- |\n| Row | ![Diagram](old.png) |\n\n## **Start**';
  const html = render(ReadingMarkdown, {
    file: { kind: 'markdown', text, images: { 'old.png': 'chart' } }, assetUrls: new Map([['chart', 'blob:chart']]),
  });
  assert.match(html, /data-heading-id="start" data-heading-line="1"/);
  assert.match(html, /<img src="blob:chart" alt="Diagram"/);
  assert.match(html, /data-heading-id="start-1" data-heading-line="7"[^>]*><strong>Start<\/strong>/);
});

test('unrenderable Markdown reports an alert without referencing a removed raw disclosure', () => {
  const oversized = render(ReadingMarkdown, { file: { kind: 'original', text: 'x'.repeat(600_000) } });
  assert.equal(oversized, '<p role="alert">Unable to render this Markdown.</p>');
});
