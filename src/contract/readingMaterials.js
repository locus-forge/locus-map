import { parseStoredMarkdown, readingTextLimit, readingTokenLimit } from './readingMarkdown.js';
import { isMarkdownText } from '@locus-forge/locus-draw/source';
import { isPlainText, isPortablePath, isReservedKey } from './safety.js';

export const hasHtmlOriginal = file => (file?.kind === 'report' || file?.kind === 'original')
  && typeof file.sourcePath === 'string' && /\.html?$/iu.test(file.sourcePath);

export const isMarkdownPath = path => /\.(?:md|markdown)$/iu.test(path);
export const isLinkedMarkdown = file => file?.kind === 'original'
  && isPortablePath(file.sourcePath) && isMarkdownPath(file.sourcePath);

// Saved reports contain text, these inert elements, and references to bundle images.
export const reportTags = new Set('div p h1 h2 h3 h4 h5 h6 blockquote pre code strong em b i sub sup del ul ol li dl dt dd table caption thead tbody tfoot tr th td figure figcaption br hr'.split(' '));
export const readingLimits = Object.freeze({ files: 128, canvases: 16, perItem: 12, nodes: 12000, depth: 20, text: readingTextLimit, fragment: 512 });
export const isReadingFragment = value => typeof value === 'string' && value.length <= readingLimits.fragment
  && /^[\p{L}\p{M}\p{N}\p{Pc}-]+$/u.test(value);
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const fields = (value, allowed) => object(value) && Object.keys(value).every(k => allowed.includes(k));
const id = s => typeof s === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(s) && !isReservedKey(s);
const text = (s, max) => typeof s === 'string' && s.length <= max && isMarkdownText(s);
const own = (o, k) => typeof k === 'string' && Object.hasOwn(o, k);

export function validateReadingMaterials(reading, model, report) {
  const error = (path, message) => report('INVALID_READING_MATERIAL', '/reading' + path, message);
  if (!fields(reading, ['files','items','fragments']) || !object(reading.files) || !object(reading.items)) {
    error('', 'Expected reading files and element assignments.'); return;
  }
  const files = Object.entries(reading.files), assets = model.assets ?? {};
  if (!files.length || files.length > readingLimits.files) error('/files', 'Invalid number of reading files.');
  const elements = new Set([...(Array.isArray(model.nodes) ? model.nodes : []), ...(Array.isArray(model.edges) ? model.edges : [])].map(v => v?.id));
  const used = new Set();
  for (const [element, refs] of Object.entries(reading.items)) {
    if (!elements.has(element) || !Array.isArray(refs) || !refs.length || refs.length > readingLimits.perItem
      || new Set(refs).size !== refs.length || refs.some(k => !id(k) || !own(reading.files, k))) {
      error('/items/' + element, 'Expected an existing element and distinct assigned file IDs.'); continue;
    }
    for (const ref of refs) used.add(ref);
  }
  for (const node of Array.isArray(model.nodes) ? model.nodes : []) {
    if (!Array.isArray(node?.adrs)) continue;
    for (const adr of node.adrs) {
      if (!object(adr) || !id(adr.fileId) || !own(reading.files, adr.fileId)) continue;
      const file = reading.files[adr.fileId];
      if (file?.kind === 'markdown' || isLinkedMarkdown(file)) used.add(adr.fileId);
    }
  }
  const fragments = object(reading.fragments) ? Object.entries(reading.fragments) : [];
  if (own(reading, 'fragments') && !fragments.length) {
    error('/fragments', 'Expected a nonempty map of element IDs to Markdown targets.');
  }
  for (const [element, targets] of fragments) {
    const refs = own(reading.items, element) && reading.items[element];
    const entries = object(targets) ? Object.entries(targets) : [];
    if (!Array.isArray(refs) || refs.length > readingLimits.perItem || !entries.length || entries.length > refs.length) {
      error('/fragments/' + element, 'Expected Markdown targets for an assigned element.');
      continue;
    }
    for (const [key, fragment] of entries) {
      const file = own(reading.files, key) && reading.files[key];
      if (!refs.includes(key) || (file?.kind !== 'markdown' && !isLinkedMarkdown(file)) || !isReadingFragment(fragment)) {
        error('/fragments/' + element + '/' + key, 'Expected a heading ID for an assigned Markdown file.');
      }
    }
  }
  let nodes = 0, characters = 0, extendedMarkdownTokens = 0;
  const hasAsset = key => id(key) && own(assets, key);
  function validNode(n, depth) {
    if (++nodes > readingLimits.nodes || depth > readingLimits.depth) return false;
    if (typeof n === 'string') { characters += n.length; return text(n, readingLimits.text); }
    if (n?.tag === 'img') return fields(n, ['tag','asset','alt']) && hasAsset(n.asset) && text(n.alt, 1024);
    if (!object(n) || !reportTags.has(n.tag) || !Array.isArray(n.children)) return false;
    if (['br', 'hr'].includes(n.tag) && n.children.length) return false;
    const cell = n.tag === 'td' || n.tag === 'th';
    const attributes = cell ? ['colSpan', 'rowSpan']
      : n.tag === 'ol' ? ['start', 'reversed'] : n.tag === 'li' ? ['value'] : [];
    if (!fields(n, ['tag', 'children', ...attributes])) return false;
    if (own(n, 'reversed') && n.reversed !== true) return false;
    for (const key of ['start', 'value']) if (own(n, key) && !Number.isSafeInteger(n[key])) return false;
    for (const field of ['colSpan', 'rowSpan']) {
      const min = field === 'rowSpan' ? 0 : 1;
      if (own(n, field) && !(Number.isInteger(n[field]) && n[field] >= min && n[field] <= 1000)) return false;
    }
    return n.children.every(child => validNode(child, depth + 1));
  }
  const canvasIds = new Set();
  for (const [key, f] of files) {
    if (f?.kind === 'original') {
      if (!id(key) || !used.has(key) || !fields(f, ['kind', 'sourcePath']) || !isPortablePath(f.sourcePath)) {
        error('/files/' + key, 'Expected an assigned, path-only reference to a repository original.');
      }
      continue;
    }
    let valid = id(key) && used.has(key) && object(f) && text(f.name,256) && Boolean(f.name.trim())
      && (!own(f, 'sourcePath') || isPortablePath(f.sourcePath));
    if (valid && f.kind === 'markdown') {
      valid = fields(f,['kind','name','text','images','sourcePath']) && text(f.text, readingLimits.text - characters) && object(f.images)
        && Object.entries(f.images).every(([src, asset]) => text(src,2048) && hasAsset(asset));
      if (valid) {
        const parsed = parseStoredMarkdown(f);
        // Files beyond the previous short-body limit also share a structural
        // budget across the saved map. Older admitted collections stay readable.
        if (parsed && f.text.length > 16_384) extendedMarkdownTokens += parsed.count;
        valid = Boolean(parsed) && extendedMarkdownTokens <= readingTokenLimit;
        characters += f.text.length;
      }
    } else if (valid && f.kind === 'canvas') {
      valid = fields(f, ['kind', 'name', 'canvasId', 'format', 'title', 'sourceFormat', 'sourcePath'])
        && id(f.canvasId) && !canvasIds.has(f.canvasId) && canvasIds.size < readingLimits.canvases
        && ['locus-map', 'excalidraw'].includes(f.format)
        && typeof f.title === 'string' && Boolean(f.title.trim()) && f.title.length <= 256 && isPlainText(f.title)
        && (!own(f, 'sourceFormat') || ['mjs', 'puml', 'map-json', 'locus-map', 'excalidraw'].includes(f.sourceFormat));
      canvasIds.add(f.canvasId);
    } else if (valid) {
      valid = f.kind === 'report' && fields(f,['kind','name','content','sourcePath']) && Array.isArray(f.content)
        && f.content.length > 0 && f.content.every(n => validNode(n, 0));
    }
    if (!valid || characters > readingLimits.text) error('/files/'+key, 'Invalid, unused or oversized reading file.');
  }
}

export function readingCanvasEntries(model) {
  return Object.entries(model?.reading?.files ?? {})
    .filter(([, file]) => file?.kind === 'canvas')
    .map(([id, { canvasId, format, title, name, sourceFormat, sourcePath }]) =>
      ({ id, canvasId, format, title, name, sourceFormat, sourcePath }))
    .sort((a, b) => a.canvasId < b.canvasId ? -1 : Number(a.canvasId > b.canvasId));
}

export function projectReadingMaterials(reading, elements, assetIds) {
  if (!reading) return;
  const items = {}, files = {};
  const projected = { items, files };
  const copyFile = fileId => {
    if (Object.hasOwn(files, fileId) || !own(reading.files, fileId)) return;
    const file = reading.files[fileId];
    files[fileId] = file;
    if (file.kind === 'markdown') {
      for (const asset of Object.values(file.images)) assetIds.add(asset);
    } else if (file.kind === 'report') {
      const collect = n => {
        if (n?.tag === 'img') assetIds.add(n.asset);
        else if (n?.children) n.children.forEach(collect);
      };
      file.content.forEach(collect);
    }
  };
  for (const element of elements) {
    if (Object.hasOwn(reading.items, element.id)) {
      items[element.id] = reading.items[element.id];
      if (reading.fragments && own(reading.fragments, element.id)) {
        (projected.fragments ??= {})[element.id] = reading.fragments[element.id];
      }
      for (const fileId of items[element.id]) copyFile(fileId);
    }
    if (Array.isArray(element.adrs)) {
      for (const adr of element.adrs) {
        if (object(adr) && typeof adr.fileId === 'string') copyFile(adr.fileId);
      }
    }
  }
  return Object.keys(items).length || Object.keys(files).length ? projected : undefined;
}
