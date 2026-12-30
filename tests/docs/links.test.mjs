import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkLinks, headingAnchors, links } from './markdown-links.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const gitFiles = (...args) => execFileSync('git', ['ls-files', '-z', ...args], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
const read = (file) => readFileSync(new URL(file, new URL('../../', import.meta.url)), 'utf8');
// Sources and targets are the files a commit can contain: tracked or untracked but not ignored,
// and present on disk. Ignored local files never satisfy a link. The pre-push hook refuses
// untracked non-ignored files, so a pushed commit links only to committed files.
const files = new Set([...gitFiles('--cached'), ...gitFiles('--others', '--exclude-standard')]
  .filter((file) => existsSync(new URL(file, new URL('../../', import.meta.url)))));
const sources = [...files].filter((file) => /^(?:README\.md|AGENTS\.md|CONTRIBUTING\.md|(?:docs|skills)\/.*\.md|tests\/(?!fixtures\/).*\.md)$/.test(file));

test('documentation relative links resolve to committable files and heading anchors', () => {
  const failures = sources.flatMap((file) => checkLinks(file, read(file), files, read));
  assert.deepEqual(failures, [], failures.join('\n'));
});

// Every document under docs/ must be reachable from the index by following relative Markdown links,
// so a future subdirectory (specifications, decisions) can be listed by its own index page.
test('documentation index reaches every reference document', () => {
  const documents = sources.filter((file) => file.startsWith('docs/') && !['docs/index.md', 'docs/AGENTS.md'].includes(file));
  assert.ok(documents.includes('docs/MODEL-CONTRACT.md'), 'The canonical model reference must be present');
  const reached = new Set(['docs/index.md']);
  for (const queue = ['docs/index.md']; queue.length;) {
    const file = queue.shift();
    for (const { target } of links(read(file))) {
      if (/^(?:[a-z][a-z\d+.-]*:|\/\/|#)/i.test(target)) continue;
      const next = path.posix.normalize(path.posix.join(path.posix.dirname(file), decodeURIComponent(target.split('#')[0])));
      if (next.endsWith('.md') && files.has(next) && !reached.has(next)) { reached.add(next); queue.push(next); }
    }
  }
  assert.deepEqual(documents.filter((file) => !reached.has(file)), []);
});

for (const [name, markdown, expected] of [
  ['code and punctuation', '# `src/foo_bar.js`: API (v2)!', ['srcfoo_barjs-api-v2']],
  ['formatting and links', '# **Bold** *word* _emphasis_ [API](api.md) <em>text</em>', ['bold-word-emphasis-api-text']],
  ['Unicode and symbols', '# Overview Δ non-latin 東京 😄 + ©', ['overview-δ-non-latin-東京---']],
  ['spaces and underscores', '# A  B foo_bar - baz', ['a--b-foo_bar---baz']],
  ['duplicate collisions', '# Foo\n# Foo\n# Foo-1\n# Foo', ['foo', 'foo-1', 'foo-1-1', 'foo-2']],
  ['closing hashes and setext', '# Title ###\nOther `code`\n---', ['title', 'other-code']],
  ['entities', '# A &amp; B &#33; &lt;tag&gt;', ['a--b--tag']],
  ['excluded examples', '---\ntitle: metadata\n---\n```md\n# No\n```\n~~~md\n# Neither\n~~~\n<!--\n# Hidden\n-->\n    # Indented\n# Yes', ['yes']],
]) test(`GitHub heading anchors: ${name}`, () => assert.deepEqual([...headingAnchors(markdown)], expected));

test('link extraction handles references, images, titles, escapes and balanced paths', () => {
  assert.deepEqual(links('[inline](a(b).md "title") ![image](<a%20b.png>)\n[ref][id] [id][] [id]\n[id]: target.md#section\n`[ignored](missing)`\n\\[escaped](missing)\n```md\n[fenced](missing)\n```').map(({ target }) => target),
    ['a(b).md', 'a%20b.png', 'target.md#section', 'target.md#section', 'target.md#section']);
});

test('missing files, untracked targets and anchors report original file, line and target', () => {
  const files = new Set(['docs/source.md', 'docs/ok.md', 'docs/a b.md']);
  const content = '# API\n# API\n';
  assert.deepEqual(checkLinks('docs/source.md', '```\nignored\n```\n[bad](missing.md)\n[bad anchor](ok.md#missing)', files, () => content), [
    'docs/source.md:4 → missing.md: target is not a committable repository file',
    'docs/source.md:5 → ok.md#missing: heading anchor not found',
  ]);
  assert.deepEqual(checkLinks('docs/source.md', '[self](#api-1) [root](/docs/ok.md#api) [encoded](a%20b.md#api) [external](https://example.org/no)', files, () => content), []);
  assert.equal(checkLinks('docs/source.md', '[local](untracked.md)', files, () => content).length, 1);
});

test('link extraction keeps checking after literal brackets, lone backticks and inline comment markers', () => {
  assert.deepEqual(links([
    'An unmatched [bracket before a link.', '', '[after bracket](one.md)',
    'A lone ` backtick.', '', '[after backtick](two.md)',
    'Inline `<!--` marker.', '', '[after comment marker](three.md)',
    '```x``` is inline code, not a fence.', '[after inline fence](four.md)',
  ].join('\n')).map(({ target }) => target), ['one.md', 'two.md', 'three.md', 'four.md']);
});

test('indented list continuations are prose; indented code and fences inside lists are not', () => {
  assert.deepEqual(links([
    '- item', '    continuation with [a link](list.md)', '',
    '1. step', '', '       ```sh', '       [fenced in list](ignored.md)', '       ```', '',
    'Paragraph', '', '    [indented code](ignored.md)', '',
    'Paragraph line', '    [lazy continuation](lazy.md)',
  ].join('\n')).map(({ target }) => target), ['list.md', 'lazy.md']);
});

test('relative HTML links and images are checked outside examples', () => {
  assert.deepEqual(links('<a href="target.md#api">API</a>\n<img src="image.png">\n`<a href="ignored">`\n<!-- <a href="hidden"> -->'), [
    { target: 'target.md#api', line: 1 }, { target: 'image.png', line: 2 },
  ]);
});
