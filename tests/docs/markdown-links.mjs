import path from 'node:path';

const blank = (value) => value.replace(/[^\n]/g, ' ');
const unescape = (value) => value.replace(/\\([!"#$%&'()*+,\-./:;<=>?@[\]\\^_`{|}~])/g, '$1');
const entities = (value) => value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (all, key) => {
  if (key[0] === '#') return String.fromCodePoint(key[1].toLowerCase() === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1)));
  return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' }[key.toLowerCase()] ?? all;
});

// A code span stays within one paragraph: it never crosses a blank line.
const CODE_SPAN = /(?<!`)(`+)(?!`)(?:(?!\n[ \t]*\n)[^])*?(?<!`)\1(?!`)/g;
const LIST_ITEM = /^\s*(?:[-*+]|\d{1,9}[.)])(?:\s|$)/;

// Preserve offsets so diagnostics always refer to the original source line.
export function prose(markdown) {
  let fence, inList = false, previousBlank = true, indentedCode = false;
  const withoutBlocks = markdown.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, blank).split('\n').map((line) => {
    // Inside a list item, fences may be indented further than three spaces.
    const marker = line.match(inList ? /^\s*(`{3,}(?!.*`)|~{3,})/ : /^ {0,3}(`{3,}(?!.*`)|~{3,})/);
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && /^\s*(?:`+|~+)\s*$/.test(line)) fence = undefined;
      return blank(line);
    }
    if (marker) { fence = marker[1]; previousBlank = false; return blank(line); }
    const isBlank = !line.trim();
    if (!isBlank && LIST_ITEM.test(line)) inList = true;
    else if (!isBlank && !/^\s/.test(line)) inList = false;
    // Indented code cannot interrupt a paragraph and does not exist inside list items.
    indentedCode = !isBlank && !inList && /^(?: {4}|\t)/.test(line) && (previousBlank || indentedCode);
    previousBlank = isBlank;
    return indentedCode ? blank(line) : line;
  }).join('\n');
  // Comment markers inside inline code are text, not comments.
  return withoutBlocks.replace(new RegExp(`${CODE_SPAN.source}|<!--[^]*?-->`, 'g'), (match) => match.startsWith('<!--') ? blank(match) : match);
}

const normalizeReference = (value) => unescape(value).trim().replace(/\s+/g, ' ').toLowerCase();

function destination(text, start) {
  let i = start;
  while (/\s/.test(text[i] ?? '') && i < text.length) i++;
  if (text[i] === '<') {
    const end = text.indexOf('>', i + 1);
    return end < 0 ? null : text.slice(i + 1, end);
  }
  const begin = i;
  let depth = 0;
  for (; i < text.length; i++) {
    if (text[i] === '\\') { i++; continue; }
    if (text[i] === '(') depth++;
    if (text[i] === ')') { if (!depth) break; depth--; }
    if (/\s/.test(text[i]) && !depth) break;
  }
  return text.slice(begin, i);
}

export function links(markdown) {
  const text = prose(markdown).replace(CODE_SPAN, blank);
  const definitions = new Map();
  for (const match of text.matchAll(/^ {0,3}\[([^\]]+)\]:\s*(.*)$/gm)) {
    definitions.set(normalizeReference(match[1]), destination(match[2], 0));
  }
  const result = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\\') { i++; continue; }
    if (text[i] !== '[') continue;
    const start = i;
    let depth = 1;
    while (++i < text.length && depth) {
      if (text[i] === '\\') { i++; continue; }
      if (text[i] === '[') depth++;
      if (text[i] === ']') depth--;
    }
    // An unmatched bracket is literal text; keep scanning after it.
    if (depth) { i = start; continue; }
    const label = text.slice(start + 1, i - 1);
    let target;
    if (text[i] === '(') target = destination(text, i + 1);
    else if (text[i] === '[') {
      const end = text.indexOf(']', i + 1);
      if (end >= 0) {
        target = definitions.get(normalizeReference(text.slice(i + 1, end) || label));
        i = end + 1;
      }
    } else if (text[i] !== ':') target = definitions.get(normalizeReference(label));
    if (target !== undefined && target !== null) result.push({ target: entities(unescape(target)), line: text.slice(0, start).split('\n').length });
    i--;
  }
  for (const match of text.matchAll(/<(?:a|img)\b[^>]*?\b(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)')[^>]*>/gi)) {
    result.push({ target: entities(match[1] ?? match[2]), line: text.slice(0, match.index).split('\n').length });
  }
  return result;
}

function headingText(value) {
  const code = [];
  return entities(unescape(value
    .replace(/(`+)([^]*?)\1/g, (_, ticks, content) => `\u0000${code.push(content.replace(/\n/g, ' ')) - 1}\u0000`)
    .replace(/<[^>]*>/g, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/!?\[([^\]]*)\]\[[^\]]*\]/g, '$1')
    .replace(/\*|~{2}/g, '')
    .replace(/(^|\W)_+|_+(?=\W|$)/g, '$1')
    .replace(/\u0000(\d+)\u0000/g, (_, index) => code[index])));
}

export function headingAnchors(markdown) {
  const used = new Set();
  const lines = prose(markdown).split('\n');
  for (let i = 0; i < lines.length; i++) {
    const atx = lines[i].match(/^ {0,3}#{1,6}(?:\s+(.*?)\s*|$)$/);
    const setext = i + 1 < lines.length && /^ {0,3}(?:=+|-+)\s*$/.test(lines[i + 1]) && lines[i].trim();
    if (!atx && !setext) continue;
    const text = atx ? (atx[1] ?? '').replace(/\s+#+\s*$/, '') : lines[i++].trim();
    // GitHub section links: rendered text, lowercase, punctuation removed,
    // ASCII spaces replaced individually; preserve Unicode word characters and _/-.
    // https://docs.github.com/en/get-started/writing-on-github/getting-started-with-writing-and-formatting-on-github/basic-writing-and-formatting-syntax#section-links
    const base = headingText(text).toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '').replace(/ /g, '-');
    let anchor = base;
    for (let suffix = 1; used.has(anchor); suffix++) anchor = `${base}-${suffix}`;
    used.add(anchor);
  }
  return used;
}

export function checkLinks(file, markdown, tracked, read) {
  const failures = [];
  for (const { target, line } of links(markdown)) {
    if (/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(target)) continue;
    const fail = (reason) => failures.push(`${file}:${line} → ${target}: ${reason}`);
    let pathname, anchor;
    try {
      const hash = target.indexOf('#');
      pathname = decodeURIComponent((hash < 0 ? target : target.slice(0, hash)).split('?')[0]);
      anchor = hash < 0 ? '' : decodeURIComponent(target.slice(hash + 1));
    } catch { fail('invalid URL encoding'); continue; }
    const resolved = pathname ? path.posix.normalize(pathname.startsWith('/') ? pathname.slice(1) : path.posix.join(path.posix.dirname(file), pathname)) : file;
    if (!tracked.has(resolved)) { fail('target is not a committable repository file'); continue; }
    if (anchor && !headingAnchors(read(resolved)).has(anchor)) fail('heading anchor not found');
  }
  return failures;
}
