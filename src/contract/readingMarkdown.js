import MarkdownIt from 'markdown-it';
import { load, FAILSAFE_SCHEMA } from 'js-yaml';
import { parseCommonMarkBody } from '@locus-forge/locus-draw/markdown';
import { isMarkdownText } from '@locus-forge/locus-draw/source';

// Packaged files have a document budget, independent of the short element body.
export const readingTextLimit = 512_000;
export const readingTokenLimit = 32_000;
const markdownParser = new MarkdownIt('commonmark', { maxNesting: 100 }).enable('table');
const legacyParser = new MarkdownIt('commonmark', { maxNesting: 100 });
// Collect every authored destination. Asset admission and the React link renderer
// decide which destinations can actually be opened.
markdownParser.validateLink = legacyParser.validateLink = () => true;

function withoutFrontMatter(raw) {
  const source = raw.startsWith('\uFEFF') ? raw.slice(1) : raw;
  const match = /^---[ \t]*\r?\n([\s\S]*?\n)(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/u.exec(source);
  if (!match) return source;
  try {
    const metadata = load(match[1], { schema: FAILSAFE_SCHEMA });
    if (metadata && typeof metadata === 'object' && !Array.isArray(metadata)) return source.slice(match[0].length);
  } catch { /* Unrecognized metadata remains ordinary Markdown. */ }
  return source;
}

export function parseReadingMarkdown(source, parser = markdownParser, { frontMatter = true } = {}) {
  if (typeof source !== 'string' || source.length > readingTextLimit || !isMarkdownText(source)) return null;
  try {
    const body = frontMatter ? withoutFrontMatter(source) : source;
    const env = {};
    // Reference definitions are document-wide, including those inside a
    // metadata mapping in an older CommonMark file.
    const prefix = source.slice(0, source.length - body.length);
    if (prefix.includes(']:')) parser.parse(prefix, env);
    const tokens = parser.parse(body, env);
    const limit = Math.min(readingTokenLimit, 1024 + source.length * 2);
    const images = [];
    let count = 0;
    const pending = tokens.slice();
    while (pending.length) {
      const token = pending.pop();
      // The block parser can stop at its nesting limit. Refuse that file instead
      // of presenting the surviving prefix as the whole document.
      if (++count > limit || token.level >= parser.options.maxNesting - 1) return null;
      if (token.type === 'image') {
        token.meta = { alt: parser.renderer.renderInlineAsText(token.children ?? [], parser.options, {}) };
        images.push({ destination: token.attrGet('src'), alt: token.meta.alt });
      }
      if (token.children) for (const child of token.children) pending.push(child);
    }
    return { tokens, images, count };
  } catch { return null; }
}

// Old bundles cataloged images with CommonMark, even inside front matter and
// in cells outside a pipe table's header. Use the same grammar for admission
// and display if the current grammar would orphan one of those images.
export function parseStoredMarkdown(file) {
  const matches = destinations => destinations.size === Object.keys(file.images).length
    && [...destinations].every(destination => Object.hasOwn(file.images, destination));
  const parsed = parseReadingMarkdown(file.text);
  if (parsed && matches(new Set(parsed.images.map(image => image.destination)))) return parsed;
  const legacy = parseCommonMarkBody(file.text);
  if (legacy.error) return null;
  const pending = legacy.nodes.slice(), destinations = new Set();
  while (pending.length) {
    const node = pending.pop();
    if (node.type === 'image') destinations.add(node.destination);
    for (const child of node.children) pending.push(child);
  }
  if (!matches(destinations)) return null;
  const body = withoutFrontMatter(file.text);
  // A legacy body can use definitions in its hidden metadata AND have images
  // that would be outside the new table's columns. Resolve both together.
  if (body !== file.text) {
    const plain = parseReadingMarkdown(file.text, legacyParser);
    if (plain) return plain;
  }
  return { legacyBody: body };
}
