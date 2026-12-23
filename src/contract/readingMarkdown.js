import MarkdownIt from 'markdown-it';
import { tex } from '@mdit/plugin-tex';
import { load, FAILSAFE_SCHEMA } from 'js-yaml';
import { parseCommonMarkBody } from '@locus-forge/locus-draw/markdown';
import { isMarkdownText } from '@locus-forge/locus-draw/source';

// Packaged files have a document budget, independent of the short element body.
export const readingTextLimit = 512_000;
export const readingTokenLimit = 32_000;
export const noteTextLimit = 16_384;
function readingParser({ tables = false, math = false } = {}) {
  const parser = new MarkdownIt('commonmark', { maxNesting: 100 });
  // Collect authored destinations. The asset and link renderers decide which to open.
  parser.validateLink = () => true;
  if (tables) parser.enable('table');
  // The React reader consumes tokens instead of invoking MarkdownIt's HTML renderer.
  if (math) parser.use(tex, { delimiters: 'all', render: () => '' });
  return parser;
}

const markdownParser = readingParser({ tables: true });
const legacyParser = readingParser();
const mathParser = readingParser({ tables: true, math: true });
const commonMarkMathParser = readingParser({ math: true });
const literalMarkdown = new Set(['code_inline', 'code_block', 'fence', 'html_inline', 'html_block', 'link_open', 'image']);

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

// The reader strips metadata, but editor coordinates refer to the whole file.
export function markdownLineOffset(source, body) {
  return source.slice(0, source.length - body.length).split(/\r\n?|\n/u).length - 1;
}

function parseMarkdown(source, parser, { frontMatter = true, maxLength = readingTextLimit } = {}) {
  if (typeof source !== 'string' || source.length > maxLength || !isMarkdownText(source)) return null;
  try {
    const body = frontMatter ? withoutFrontMatter(source) : source;
    const env = {};
    // Reference definitions are document-wide, including those inside a
    // metadata mapping in an older CommonMark file.
    const prefix = source.slice(0, source.length - body.length);
    if (prefix.includes(']:')) parser.parse(prefix, env);
    const tokens = parser.parse(body, env);
    const limit = Math.min(readingTokenLimit, 1024 + source.length * 2);
    const images = [], literalTokens = [];
    let count = 0, hasMath = false, hasTable = false;
    const pending = tokens.slice();
    while (pending.length) {
      const token = pending.pop();
      // The block parser can stop at its nesting limit. Refuse that file instead
      // of presenting the surviving prefix as the whole document.
      if (++count > limit || token.level >= parser.options.maxNesting - 1) return null;
      if (token.type === 'math_inline' || token.type === 'math_block') hasMath = true;
      if (token.type === 'table_open') hasTable = true;
      if (literalMarkdown.has(token.type)) literalTokens.push([token.type, token.content, token.attrs, token.info]);
      if (token.type === 'image') {
        // Keep the plain Markdown reading of image labels, including math delimiters.
        const label = parser === mathParser || parser === commonMarkMathParser
          ? legacyParser.parseInline(token.content, env)[0].children : token.children;
        token.meta = { alt: parser.renderer.renderInlineAsText(label ?? [], parser.options, {}) };
        images.push({ destination: token.attrGet('src'), alt: token.meta.alt });
      }
      if (token.children) for (const child of token.children) pending.push(child);
    }
    return { tokens, images, count, hasMath, hasTable, literalTokens, lineOffset: markdownLineOffset(source, body) };
  } catch { return null; }
}

function parseMathMarkdown(source, parser, fallback, options) {
  const parsed = parseMarkdown(source, parser, options);
  if (!parsed?.hasMath) return parsed;
  // An ambiguous dollar delimiter can absorb code, HTML or a link before the
  // Markdown rule sees it. Preserve those tokens when the grammars disagree.
  const plain = parseMarkdown(source, fallback, options);
  return plain && JSON.stringify(parsed.literalTokens) === JSON.stringify(plain.literalTokens) ? parsed : plain;
}

export function parseReadingMarkdown(source, { frontMatter = true, math = false } = {}) {
  const options = { frontMatter };
  return math ? parseMathMarkdown(source, mathParser, markdownParser, options) : parseMarkdown(source, markdownParser, options);
}

/** Shared slug algorithm for Markdown heading targets across the viewer and build checks. */
function headingSlug(text) {
  return String(text ?? '').trim().toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\s-]/gu, '')
    .trim()
    .replace(/\s+/gu, '-') || 'section';
}

export function headingText(inline) {
  return inline.children.map(token => {
    if (token.type === 'image') return token.meta.alt;
    if (token.type === 'softbreak' || token.type === 'hardbreak') return ' ';
    if (token.type === 'math_inline') return token.markup === '$' ? '$' + token.content + '$' : '(' + token.content + ')';
    return token.content;
  }).join('');
}

// Allocate in reading order so collisions with authored suffixes stay stable.
export function createHeadingIds() {
  const used = new Set(), suffixes = new Map();
  function add(text) {
    const base = headingSlug(text);
    let id = base, suffix = suffixes.get(base) ?? 1;
    while (used.has(id)) id = `${base}-${suffix++}`;
    used.add(id);
    suffixes.set(base, suffix);
    return id;
  }
  return { add, used };
}

export function markdownHeadingIds(source) {
  const parsed = parseReadingMarkdown(source, { math: true });
  if (!parsed) return null;
  const headingIds = createHeadingIds();
  for (const [index, token] of parsed.tokens.entries()) {
    if (token.type === 'heading_open') headingIds.add(headingText(parsed.tokens[index + 1]));
  }
  return headingIds.used;
}

export function parseNoteMarkdown(body) {
  return parseMathMarkdown(body, mathParser, markdownParser, { frontMatter: false, maxLength: noteTextLimit });
}

export const parseNoteMath = parseNoteMarkdown;

// Old bundles cataloged images with CommonMark, even inside front matter and
// in cells outside a pipe table's header. Use the same grammar for admission
// and display if the current grammar would orphan one of those images.
export function parseStoredMarkdown(file, { math = false } = {}) {
  const matches = destinations => destinations.size === Object.keys(file.images).length
    && [...destinations].every(destination => Object.hasOwn(file.images, destination));
  const matchesImages = parsed => parsed && matches(new Set(parsed.images.map(image => image.destination)));
  // Try the display grammar only if it preserves the bundle's admitted images.
  if (math) {
    const rendered = parseReadingMarkdown(file.text, { math: true });
    if (matchesImages(rendered)) return rendered;
  }
  const parsed = parseReadingMarkdown(file.text);
  if (matchesImages(parsed)) return parsed;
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
  if (math) {
    const rendered = parseMathMarkdown(file.text, commonMarkMathParser, legacyParser);
    if (rendered?.hasMath && matchesImages(rendered)) return rendered;
  }
  // A legacy body can use definitions in its hidden metadata AND have images
  // that would be outside the new table's columns. Resolve both together.
  if (body !== file.text) {
    const plain = parseMarkdown(file.text, legacyParser);
    if (plain) return plain;
  }
  return { legacyBody: body, lineOffset: markdownLineOffset(file.text, body) };
}
