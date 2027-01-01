import { lstat, realpath } from 'node:fs/promises';
import { basename, dirname, extname, posix, relative, resolve, sep } from 'node:path';
import { parse } from 'parse5';
import { inferLibraryOriginalsRoot } from '../../scripts/lib/library-directory.mjs';
import { markdownHeadingIds, parseReadingMarkdown, parseStoredMarkdown, readingTokenLimit } from '../contract/readingMarkdown.js';
import { duplicateJsonKeys } from '@locus-forge/locus-draw/source';
import { isPortablePath, parseAndValidate } from '../contract/index.js';
import { isLinkedMarkdown, isMarkdownPath, isReadingFragment, readingLimits, reportTags, validateReadingMaterials } from '../contract/readingMaterials.js';
import { inspectImage } from '../bundle/assets.js';
import { compileCanvasSourceFile } from './canvasSource.mjs';
import { createChainBundle, loadChainBundle } from '../bundle/chain.js';
import { loadSketch, sketchSettings } from '../bundle/sketch.js';
import { BUNDLE_LIMITS } from '../bundle/safety.js';
import { localFileVersion, localRoot, readLocalBytes } from '../freshness/local.js';
import { MapAuthoringError } from './mapAuthoring.js';
import { isAdrMarkdownPath } from './nodeAdrs.js';

const PACKAGED_HTML_LIMIT = 4 * 1024 * 1024;
const mimeTypes = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
const blockContainers = new Set(['div', 'section', 'article', 'main', 'aside', 'header', 'footer', 'nav']);
const blockContent = new Set('div p h1 h2 h3 h4 h5 h6 blockquote pre ul ol dl table figure hr'.split(' '));
const skipTags = new Set('head script style iframe frame frameset embed object svg math template noscript form input button select textarea video audio source link meta base'.split(' '));
function fail(path, message) {
  throw new MapAuthoringError([{ code: 'INVALID_DETAILS_FILE', path, message }]);
}
function relativeMaterialPath(base, input) {
  if (typeof input !== 'string' || !input || /^\/|[\\:#?\u0000-\u001f\u007f]/u.test(input)) fail(String(input), 'Expected a relative local file.');
  const name = posix.normalize(posix.join(base, input));
  if (!isPortablePath(name)) fail(input, 'File must stay under the topic or details directory.');
  return name;
}
// Only the assigned reference can name a section. Provenance and image paths stay literal.
function materialTarget(input, element) {
  if (typeof input !== 'string') fail(element, 'Expected a material path.');
  const separator = input.indexOf('#');
  if (separator < 0) return { path: input };
  const path = input.slice(0, separator);
  if (!isMarkdownPath(path)) fail(element, 'Only Markdown materials can name a section.');
  let fragment;
  try { fragment = decodeURIComponent(input.slice(separator + 1)); }
  catch { fail(element, 'Invalid Markdown section encoding.'); }
  if (!isReadingFragment(fragment)) fail(element, 'Expected a Markdown heading ID after #.');
  return { path, fragment };
}
function decodeText(bytes, name) {
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: extname(name).toLowerCase() === '.md' }).decode(bytes); }
  catch { fail(name, 'Expected a UTF-8 text file.'); }
}
function localImagePath(owner, src) {
  let name;
  try { name = decodeURIComponent(src); } catch { fail(owner, 'Invalid image path encoding.'); }
  return relativeMaterialPath(posix.dirname(owner), name);
}

export async function inferSourceRootForFile(filePath) {
  if (!filePath) return undefined;
  const topic = dirname(resolve(filePath));
  let current = topic;
  while (dirname(current) !== current) {
    if (basename(current) === '.locus-map') {
      const root = await inferLibraryOriginalsRoot(current);
      if (!root) return undefined;
      // Only the parent of the library may have been reached through an alias.
      const expected = resolve(root.path, '.locus-map', relative(current, topic));
      if (await realpath(topic).catch(() => null) !== expected) return undefined;
      // A generator may supply source text without creating a file.
      const regularOrVirtual = await lstat(filePath).then(stat => stat.isFile(), error => error.code === 'ENOENT');
      return regularOrVirtual ? root.path : undefined;
    }
    current = dirname(current);
  }
  return undefined;
}

/**
 * Extract inline `materials` from a diagram source (root `materials`, per-node/relation
 * `materials`, and optional named export `materials`) before Draw schema validation.
 */
export function extractInlineMaterials(rawSource, exportedMaterials) {
  if (!rawSource || typeof rawSource !== 'object' || Array.isArray(rawSource)) {
    return { source: rawSource, materials: null };
  }
  const items = Object.create(null);
  const sourcePaths = Object.create(null);
  let hasAny = false;

  const appendEntries = (elementId, entries, location) => {
    if (!Array.isArray(entries) || !entries.length || entries.length > readingLimits.perItem) {
      fail(location, 'Expected a non-empty list of 1–12 material entries.');
    }
    hasAny = true;
    items[elementId] = [...(items[elementId] ?? []), ...entries];
  };

  const mergeContainer = (container, location) => {
    if (container === undefined) return;
    if (!container || typeof container !== 'object' || Array.isArray(container)) {
      fail(location, 'Expected materials to be an object mapping element IDs to material lists, or { items, sourcePaths }.');
    }
    if (Object.hasOwn(container, 'items')) {
      const unexpected = Object.keys(container).filter(key => !['items', 'sourcePaths'].includes(key));
      if (unexpected.length) fail(location, `Unexpected materials setting: ${unexpected.join(', ')}.`);
      if (!container.items || typeof container.items !== 'object' || Array.isArray(container.items)) {
        fail(`${location}/items`, 'Expected materials.items to map element IDs to material lists.');
      }
      for (const [elementId, entries] of Object.entries(container.items)) {
        appendEntries(elementId, entries, `${location}/items/${elementId}`);
      }
      if (container.sourcePaths !== undefined) {
        if (!container.sourcePaths || typeof container.sourcePaths !== 'object' || Array.isArray(container.sourcePaths)) {
          fail(`${location}/sourcePaths`, 'Expected sourcePaths to map material names to repository-relative paths.');
        }
        for (const [name, origin] of Object.entries(container.sourcePaths)) {
          if (!isPortablePath(name) || !isPortablePath(origin)) {
            fail(name, 'Expected portable material and repository-relative source paths.');
          }
          sourcePaths[name] = origin;
        }
      }
      return;
    }
    for (const [elementId, entries] of Object.entries(container)) {
      appendEntries(elementId, entries, `${location}/${elementId}`);
    }
  };

  const stripElementMaterials = (list, kind) => {
    if (!Array.isArray(list)) return list;
    let changed = false;
    const cleaned = list.map((item, index) => {
      if (!item || typeof item !== 'object' || Array.isArray(item) || !Object.hasOwn(item, 'materials')) return item;
      changed = true;
      const { materials, ...rest } = item;
      const id = typeof item.id === 'string' && item.id ? item.id : `${kind}[${index}]`;
      appendEntries(id, materials, `/${kind}/${id}/materials`);
      return rest;
    });
    return changed ? cleaned : list;
  };

  const { materials: rootMaterials, ...rest } = rawSource;
  const cleanedNodes = stripElementMaterials(rest.nodes, 'nodes');
  const cleanedRelations = stripElementMaterials(rest.relations, 'relations');
  const cleanedParticipants = stripElementMaterials(rest.participants, 'participants');
  const cleanedMessages = stripElementMaterials(rest.messages, 'messages');
  mergeContainer(rootMaterials, '/materials');
  mergeContainer(exportedMaterials, '/materials');

  const source = Object.hasOwn(rawSource, 'materials')
    || cleanedNodes !== rest.nodes
    || cleanedRelations !== rest.relations
    || cleanedParticipants !== rest.participants
    || cleanedMessages !== rest.messages
    ? {
      ...rest,
      ...(rest.nodes !== undefined && { nodes: cleanedNodes }),
      ...(rest.relations !== undefined && { relations: cleanedRelations }),
      ...(rest.participants !== undefined && { participants: cleanedParticipants }),
      ...(rest.messages !== undefined && { messages: cleanedMessages }),
    }
    : rawSource;

  return {
    source,
    materials: hasAny ? { items, sourcePaths } : null,
  };
}

async function importReport(html, name, image, { originalHint }) {
  const document = parse(html);
  let count = 0;
  const content = [];
  async function walk(n, into, depth) {
    if (++count > readingLimits.nodes || depth > readingLimits.depth + 8) fail(name, 'HTML report exceeds the structure limit.');
    if (n.nodeName === '#text') {
      const tableStructure = ['table', 'thead', 'tbody', 'tfoot', 'tr'].includes(n.parentNode?.tagName);
      if (n.value.trim() || (!tableStructure && n.parentNode?.tagName !== 'body')) into.push(n.value);
      return;
    }
    const tag = n.tagName;
    if (skipTags.has(tag) || (n.namespaceURI && n.namespaceURI !== 'http://www.w3.org/1999/xhtml')) return;
    const attr = key => n.attrs?.find(a => a.name === key)?.value;
    if (attr('hidden') !== undefined) return;
    if (blockContainers.has(tag)) {
      const children = [];
      for (const child of n.childNodes ?? []) await walk(child, children, depth + 1);
      // Notebook exporters nest layout wrappers around tables and figures. Keep
      // block boundaries around prose without retaining the full layout tree.
      const hasInline = children.some(child => typeof child === 'string' ? child.trim() : !blockContent.has(child.tag));
      if (hasInline) into.push({ tag: 'div', children });
      else into.push(...children);
      return;
    }
    if (tag === 'img') {
      const src = attr('src'), alt = attr('alt') || '';
      if (!src) { if (alt) into.push(alt); return; }
      const asset = await image(name, src, alt);
      into.push({ tag, asset, alt }); return;
    }
    if (reportTags.has(tag)) {
      const node = { tag, children: [] };
      if (tag === 'ol' || tag === 'li') {
        const key = tag === 'ol' ? 'start' : 'value';
        const raw = attr(key);
        if (/^-?\d+$/.test(raw ?? '') && Number.isSafeInteger(Number(raw))) node[key] = Number(raw);
        if (tag === 'ol' && attr('reversed') !== undefined) node.reversed = true;
      }
      if (tag === 'td' || tag === 'th') {
        for (const key of ['colSpan', 'rowSpan']) {
          const attribute = attr(key.toLowerCase());
          if (attribute === undefined || !/^\d+$/.test(attribute)) continue;
          const value = Number(attribute);
          if ((key === 'rowSpan' && value === 0) || (value > 1 && value <= 1000)) node[key] = value;
        }
      }
      into.push(node); into = node.children;
    }
    for (const child of n.childNodes ?? []) await walk(child, into, depth + 1);
  }
  await walk(document, content, 0);
  const readable = node => typeof node === 'string' ? Boolean(node.trim())
    : node.tag === 'img' || node.children.some(readable);
  if (!content.some(readable)) {
    fail(
      name,
      `The report has no static reading content. For script-rendered or interactive HTML reports, link the original instead using ${originalHint}.`,
    );
  }
  return content;
}

async function collectReadingMaterials({ root, indexLabel, itemsSpec, sourcePaths = {}, sourceRoot, model, buildCanvas, deferCanvasBuilds = false, initialRemaining = 32 * 1024 * 1024, observe }) {
  let remaining = initialRemaining;
  async function read(name, limit, { onSizeLimit } = {}) {
    let observedSize;
    const bytes = await readLocalBytes(root, name, Math.min(remaining, limit), {
      singleLink: true,
      onStat: stat => { observedSize = stat.size; },
    }).catch(error => {
      if (error?.code === 'SOURCE_SIZE_LIMIT' && onSizeLimit && (limit <= remaining || observedSize > limit)) {
        fail(name, onSizeLimit());
      }
      fail(name, error.message);
    });
    if (!bytes) fail(name, 'Referenced file does not exist.');
    observe?.(root, name, bytes);
    remaining -= bytes.length;
    return bytes;
  }
  const canonicalSourceRoot = sourceRoot ? await realpath(resolve(sourceRoot)).catch(() => null) : null;
  function autoSourcePath(materialName) {
    if (!canonicalSourceRoot) return undefined;
    const abs = resolve(root, materialName);
    const rel = relative(canonicalSourceRoot, abs).split(sep).join('/');
    return isPortablePath(rel) ? rel : undefined;
  }

  const members = new Set([...model.nodes, ...model.edges].map(element => element.id));
  const files = {}, items = {}, metadata = {};
  const assets = new Map();
  const reservedPaths = new Set(Object.values(model.assets).map(asset => asset.path));
  let nextImage = 1;
  const documents = new Map(), originals = new Map(), imageIds = new Map();
  let assetBytes = 0, imagePixels = 0, textSize = 0, reportNodes = 0, extendedMarkdownTokens = 0;
  async function image(owner, src, alt) {
    const embedded = src.startsWith('data:');
    const key = embedded ? src : localImagePath(owner, src);
    if (imageIds.has(key)) return imageIds.get(key);
    if (imageIds.size >= BUNDLE_LIMITS.assets) fail(owner, 'Too many reading images.');
    let mime, bytes;
    if (embedded) {
      const data = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\s]+)$/u.exec(src);
      if (!data || data[2].length > BUNDLE_LIMITS.assetBytes * 1.5) fail(owner, 'Expected a bounded embedded PNG, JPEG or WebP.');
      mime = data[1];
      bytes = Buffer.from(data[2], 'base64');
    } else {
      mime = mimeTypes[extname(key).toLowerCase()];
      if (!mime) fail(key, 'Expected a PNG, JPEG or WebP file.');
      bytes = await read(key, BUNDLE_LIMITS.assetBytes);
    }
    const { width, height } = inspectImage(bytes, mime);
    assetBytes += bytes.length;
    imagePixels += width * height;
    if (assetBytes > BUNDLE_LIMITS.totalAssetBytes || imagePixels > BUNDLE_LIMITS.totalImagePixels) fail(owner, 'Image collection exceeds bundle limits.');
    let id, path;
    do {
      id = 'reading-image-' + nextImage++;
      path = 'assets/' + id + '.' + mime.slice(6);
    } while (Object.hasOwn(model.assets, id) || reservedPaths.has(path));
    metadata[id] = { path, mimeType: mime, alt: alt.trim() || 'Report image' };
    imageIds.set(key, id);
    assets.set(id, bytes);
    return id;
  }
  function nextFileId(name) {
    const count = documents.size + originals.size;
    if (count >= readingLimits.files) fail(name, 'Too many reading files.');
    return 'reading-' + (count + 1);
  }
  function addOriginal(sourcePath) {
    if (originals.has(sourcePath)) return originals.get(sourcePath);
    const id = nextFileId(sourcePath);
    files[id] = { kind: 'original', sourcePath };
    originals.set(sourcePath, id);
    return id;
  }
  const canvases = new Map();
  const pending = [];
  const canvasExtensions = [
    ['.locus-map.json', 'locus-map'], ['.map.json', 'map-json'], ['.excalidraw', 'excalidraw'],
    ['.puml', 'puml'], ['.mjs', 'mjs'],
  ];
  async function addCanvas(id, name, extension, sourceFormat) {
    const n = canvases.size + pending.length + 1;
    if (n > readingLimits.canvases) fail(name, 'Too many canvas attachments.');
    const canvasId = 'canvas-' + n;
    const bytes = await read(name, BUNDLE_LIMITS.bundleBytes);
    const format = sourceFormat === 'excalidraw' ? 'excalidraw' : 'locus-map';
    let title;
    if (sourceFormat === 'locus-map') {
      const loaded = await loadChainBundle(bytes, { nested: true });
      title = loaded.model.title;
      canvases.set(canvasId, { format, bundle: loaded.bundle });
    } else if (sourceFormat === 'excalidraw') {
      const drawing = loadSketch(decodeText(bytes, name));
      drawing.appState = sketchSettings(drawing.appState);
      title = basename(name).slice(0, -extension.length).trim() || 'Drawing';
      canvases.set(canvasId, { format, drawing });
    } else {
      const filePath = resolve(root, name);
      const compiled = await compileCanvasSourceFile({ filePath, bytes, sourceFormat });
      title = compiled.title;
      pending.push({
        name, filePath, canvasId, sourceFormat, source: compiled.source, model: compiled.model, chain: compiled.chain,
        ...(compiled.scene ? { scene: compiled.scene } : {}),
        ...(compiled.diagramType !== undefined ? { diagramType: compiled.diagramType } : {}),
        ...(compiled.requestedProfile !== undefined ? { requestedProfile: compiled.requestedProfile } : {}),
      });
    }
    files[id] = { kind: 'canvas', name, canvasId, format, title, sourceFormat };
  }
  async function addFile(request, explicitSourcePath) {
    const name = relativeMaterialPath('.', request);
    if (name.length > 256) fail(name, 'Reading file path exceeds 256 characters.');
    if (documents.has(name)) {
      const existingId = documents.get(name);
      if (explicitSourcePath && files[existingId].sourcePath && files[existingId].sourcePath !== explicitSourcePath) {
        fail(name, 'Conflicting sourcePath overrides for the same reading file.');
      }
      return existingId;
    }
    const id = nextFileId(name);
    const ext = extname(name).toLowerCase();
    const canvas = canvasExtensions.find(([suffix]) => name.toLowerCase().endsWith(suffix));
    if (canvas) {
      try { await addCanvas(id, name, ...canvas); }
      catch (error) {
        if (error instanceof MapAuthoringError) throw error;
        fail(name, error.message);
      }
    } else {
      if (!['.md', '.html', '.htm'].includes(ext)) fail(name, 'Unsupported reading file extension.');
      const originalHint = canonicalSourceRoot
        ? `{ original: '${name}' } or { sourcePath: '...' }`
        : '{"sourcePath":"..."}';
      const source = decodeText(
        await read(
          name,
          ext === '.md' ? readingLimits.text * 4 : PACKAGED_HTML_LIMIT,
          ext === '.md'
            ? undefined
            : {
              onSizeLimit: () => `HTML report exceeds the 4 MiB packaged HTML limit. For large or interactive HTML reports, link the original instead using ${originalHint}.`,
            },
        ),
        name,
      );
      if (ext === '.md') {
        const parsed = parseReadingMarkdown(source);
        if (!parsed || !source.trim()) fail(name, 'Invalid or oversized Markdown document.');
        if (source.length > 16_384) extendedMarkdownTokens += parsed.count;
        if (extendedMarkdownTokens > readingTokenLimit) fail(name, 'Markdown documents exceed the reading structure limit.');
        const images = Object.create(null);
        for (const node of parsed.images) {
          images[node.destination] = await image(name, node.destination, node.alt);
        }
        textSize += source.length;
        files[id] = { kind: 'markdown', name, text: source, images };
      } else {
        const content = await importReport(source, name, image, { originalHint });
        const count = n => { ++reportNodes; if (typeof n === 'string') textSize += n.length; else n.children?.forEach(count); };
        content.forEach(count);
        files[id] = { kind: 'report', name, content };
      }
    }
    if (reportNodes > readingLimits.nodes || textSize > readingLimits.text) fail(name, 'Reading collection exceeds the content limit.');
    const resolvedSourcePath = explicitSourcePath
      ?? (Object.hasOwn(sourcePaths, name) ? sourcePaths[name] : autoSourcePath(name));
    if (resolvedSourcePath !== undefined) files[id].sourcePath = resolvedSourcePath;
    documents.set(name, id);
    return id;
  }
  async function assignMaterial(entry, element) {
    if (typeof entry === 'string') entry = { file: entry };
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      fail(element, 'Expected a packaged path or {sourcePath} / {original} reference.');
    }
    const keys = Object.keys(entry);
    if (Object.hasOwn(entry, 'file')) {
      if (keys.some(k => !['file', 'sourcePath'].includes(k))
        || (entry.sourcePath !== undefined && !isPortablePath(entry.sourcePath))) {
        fail(element, 'Expected { file, sourcePath? } with portable relative paths.');
      }
      const { path, fragment } = materialTarget(entry.file, element);
      return { id: await addFile(path, entry.sourcePath), fragment };
    }
    const [key] = keys;
    if (keys.length !== 1 || !['sourcePath', 'original'].includes(key)) {
      fail(element, 'Expected a packaged path or {sourcePath} with a repository-relative original path.');
    }
    const { path, fragment } = materialTarget(entry[key], element);
    const sourcePath = key === 'original' ? autoSourcePath(relativeMaterialPath('.', path)) : path;
    if (!sourcePath && key === 'original') {
      fail(element, `Cannot compute sourcePath for original "${path}" without a source root containing the topic folder.`);
    }
    if (!isPortablePath(sourcePath)) fail(element, 'Expected a repository-relative original path.');
    return { id: addOriginal(sourcePath), fragment };
  }
  const reading = { items, files };
  for (const [element, paths] of Object.entries(itemsSpec)) {
    if (!members.has(element) || !Array.isArray(paths) || !paths.length || paths.length > readingLimits.perItem) {
      fail(element, 'Expected an existing node or relationship and one or more files.');
    }
    const assigned = [], targets = {};
    for (const entry of paths) {
      const { id, fragment } = await assignMaterial(entry, element);
      if (assigned.includes(id)) fail(element, 'Duplicate reading file for this element.');
      assigned.push(id);
      if (fragment !== undefined) targets[id] = fragment;
    }
    items[element] = assigned;
    if (Object.keys(targets).length) (reading.fragments ??= {})[element] = targets;
  }
  for (const name of Object.keys(sourcePaths)) {
    if (!documents.has(name)) fail(name, 'Source path refers to an unassigned material.');
  }
  validateReadingMaterials(reading, { ...model, assets: { ...model.assets, ...metadata } },
    (_code, path, message) => fail(path, message));
  async function buildAll(builder) {
    if (pending.length && typeof builder !== 'function') fail(indexLabel, 'Canvas sources require a canvas builder.');
    for (const entry of pending) {
      try {
        const result = await builder(entry);
        const bundle = result.bundle ?? await createChainBundle(result, { nested: true });
        const loaded = await loadChainBundle(typeof bundle === 'string' ? bundle : JSON.stringify(bundle), { nested: true });
        canvases.set(entry.canvasId, { format: 'locus-map', bundle: loaded.bundle });
      } catch (error) {
        const prefix = `/canvases/${entry.name}`;
        if (error instanceof MapAuthoringError && error.diagnostics.length
          && error.diagnostics.every(item => typeof item.path === 'string' && (item.path === prefix || item.path.startsWith(`${prefix}/`)))) {
          throw error;
        }
        const diagnostics = error instanceof MapAuthoringError && error.diagnostics.length
          ? error.diagnostics.map(item => {
            const path = String(item.path ?? '/');
            const suffix = path !== '/' ? (path.startsWith('/') ? path : `/${path}`) : '';
            const message = String(item.message ?? '');
            return {
              ...item,
              path: path === prefix || path.startsWith(`${prefix}/`) ? path : `${prefix}${suffix}`,
              message: message.startsWith(`[${entry.name}`) ? message : `[${entry.name}] ${message}`,
            };
          })
          : [{
            code: String(error?.code ?? 'INVALID_DETAILS_FILE'),
            path: prefix,
            message: `[${entry.name}] ${error?.message ?? 'Child canvas build failed.'}`,
          }];
        throw new MapAuthoringError(diagnostics);
      }
    }
  }
  let building;
  const buildPendingCanvases = builder => building ??= buildAll(builder);
  if (!deferCanvasBuilds) await buildPendingCanvases(buildCanvas);
  return { reading, metadata, assets, canvases, pendingCanvases: pending, buildPendingCanvases };
}

/**
 * Apply packaged reading materials (including any ADR `fileId` bindings) to a
 * compiled model and revalidate the canonical contract.
 */
export function applyReadingMaterialsToModel(model, materials) {
  if (!materials) return model;
  const bindings = materials.adrFileBindings;
  const nodes = bindings?.size
    ? model.nodes.map(node => {
      if (!Array.isArray(node.adrs)) return node;
      let changed = false;
      const nextAdrs = node.adrs.map((adr, index) => {
        const bound = bindings.get(`${node.id}\0${index}`);
        if (!bound) return adr;
        changed = true;
        return {
          ...adr,
          sourcePath: bound.sourcePath,
          fileId: bound.fileId,
        };
      });
      return changed ? { ...node, adrs: nextAdrs } : node;
    })
    : model.nodes;
  return parseAndValidate({
    ...model,
    nodes,
    assets: { ...model.assets, ...materials.metadata },
    reading: materials.reading,
  });
}

function failAdr(path, message) {
  throw new MapAuthoringError([{ code: 'INVALID_ADR_FILE', path, message }]);
}

/**
 * Package referenced node ADR `.md` files into `model.reading.files` (separate
 * from `reading.items`) while sharing bundle Markdown limits and image assets
 * with existing reading materials.
 */
export async function packageNodeAdrFiles({
  model,
  baseDir,
  sourceRoot,
  explicitSourceRoot = false,
  manifestAdrKeys = new Set(),
  existingMaterials = null,
  observe,
}) {
  const hasAnyAdrPath = (model?.nodes ?? []).some(node =>
    Array.isArray(node.adrs) && node.adrs.some(adr => typeof adr?.sourcePath === 'string'));
  if (!hasAnyAdrPath) return existingMaterials;

  const safeSourceRoot = sourceRoot ? await localRoot(resolve(sourceRoot)).catch(() => null) : null;
  if (explicitSourceRoot && !safeSourceRoot) {
    failAdr(String(sourceRoot), 'The declared source root is unavailable.');
  }
  const canonicalSourceRoot = safeSourceRoot ? await realpath(safeSourceRoot).catch(() => safeSourceRoot) : null;
  const safeBaseDir = baseDir ? await localRoot(resolve(baseDir)).catch(() => null) : null;

  const files = { ...(existingMaterials?.reading?.files ?? {}) };
  const items = { ...(existingMaterials?.reading?.items ?? {}) };
  const fragments = existingMaterials?.reading?.fragments
    ? structuredClone(existingMaterials.reading.fragments)
    : undefined;
  const metadata = { ...(existingMaterials?.metadata ?? {}) };
  const assets = new Map(existingMaterials?.assets ?? []);
  const reservedPaths = new Set([
    ...Object.values(model.assets ?? {}).map(asset => asset.path),
    ...Object.values(metadata).map(asset => asset.path),
  ]);

  let remaining = 32 * 1024 * 1024;
  let assetBytes = 0;
  let imagePixels = 0;
  let textSize = 0;
  let extendedMarkdownTokens = 0;
  let nextImage = 1;
  while (Object.hasOwn(model.assets ?? {}, `reading-image-${nextImage}`) || Object.hasOwn(metadata, `reading-image-${nextImage}`)) {
    nextImage += 1;
  }
  for (const bytes of assets.values()) {
    assetBytes += bytes.length;
    remaining = Math.max(0, remaining - bytes.length);
  }
  for (const file of Object.values(files)) {
    if (file?.kind === 'markdown') {
      textSize += file.text.length;
      if (file.text.length > 16_384) {
        const parsed = parseStoredMarkdown(file);
        if (parsed) extendedMarkdownTokens += parsed.count;
      }
    } else if (file?.kind === 'report') {
      const count = n => {
        if (typeof n === 'string') textSize += n.length;
        else n?.children?.forEach(count);
      };
      file.content?.forEach(count);
    }
  }

  let nextAdrId = 1;
  const allocateAdrFileId = path => {
    if (Object.keys(files).length >= readingLimits.files) {
      failAdr(path, 'Too many reading files.');
    }
    let id;
    do {
      id = `adr-${nextAdrId++}`;
    } while (Object.hasOwn(files, id));
    return id;
  };

  const existingMarkdownBySourcePath = new Map();
  for (const [id, file] of Object.entries(files)) {
    if (file?.kind === 'markdown' && typeof file.sourcePath === 'string') {
      existingMarkdownBySourcePath.set(file.sourcePath, id);
    }
  }

  const packagedByLocation = new Map();
  const imageIds = new Map();
  const adrFileBindings = new Map(existingMaterials?.adrFileBindings ?? []);
  let packagedAny = false;

  const readAdrBytes = async (rootDir, relPath, limit) => {
    const bytes = await readLocalBytes(rootDir, relPath, Math.min(remaining, limit), { singleLink: true })
      .catch(error => failAdr(relPath, error.message));
    if (bytes) {
      observe?.(rootDir, relPath, bytes);
      remaining = Math.max(0, remaining - bytes.length);
    }
    return bytes;
  };

  const packageAdrImage = async (rootDir, owner, src, alt) => {
    const embedded = src.startsWith('data:');
    const key = embedded ? src : `${rootDir}\0${localImagePath(owner, src)}`;
    if (imageIds.has(key)) return imageIds.get(key);
    if (Object.keys(metadata).length >= BUNDLE_LIMITS.assets) failAdr(owner, 'Too many reading images.');
    let mime;
    let bytes;
    if (embedded) {
      const data = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=\s]+)$/u.exec(src);
      if (!data || data[2].length > BUNDLE_LIMITS.assetBytes * 1.5) failAdr(owner, 'Expected a bounded embedded PNG, JPEG or WebP.');
      mime = data[1];
      bytes = Buffer.from(data[2], 'base64');
    } else {
      const imageRel = localImagePath(owner, src);
      mime = mimeTypes[extname(imageRel).toLowerCase()];
      if (!mime) failAdr(imageRel, 'Expected a PNG, JPEG or WebP file.');
      bytes = await readAdrBytes(rootDir, imageRel, BUNDLE_LIMITS.assetBytes);
      if (!bytes) failAdr(imageRel, 'Referenced ADR image does not exist.');
    }
    const { width, height } = inspectImage(bytes, mime);
    assetBytes += bytes.length;
    imagePixels += width * height;
    if (assetBytes > BUNDLE_LIMITS.totalAssetBytes || imagePixels > BUNDLE_LIMITS.totalImagePixels) {
      failAdr(owner, 'Image collection exceeds bundle limits.');
    }
    let id;
    let assetPath;
    do {
      id = `reading-image-${nextImage++}`;
      assetPath = `assets/${id}.${mime.slice(6)}`;
    } while (Object.hasOwn(model.assets ?? {}, id) || Object.hasOwn(metadata, id) || reservedPaths.has(assetPath));
    metadata[id] = { path: assetPath, mimeType: mime, alt: alt.trim() || 'ADR image' };
    reservedPaths.add(assetPath);
    imageIds.set(key, id);
    assets.set(id, bytes);
    return id;
  };

  for (const node of model.nodes) {
    if (!Array.isArray(node.adrs)) continue;
    for (let index = 0; index < node.adrs.length; index += 1) {
      const adr = node.adrs[index];
      if (typeof adr?.sourcePath !== 'string') continue;
      if (!isAdrMarkdownPath(adr.sourcePath)) {
        failAdr(adr.sourcePath, 'ADR sourcePath must reference a .md file.');
      }
      const required = explicitSourceRoot || manifestAdrKeys.has(`${node.id}:${adr.id}`);

      let resolvedRoot = null;
      let canonicalRel = adr.sourcePath;
      let storedSourcePath = adr.sourcePath;
      let bytes = null;

      if (safeSourceRoot) {
        bytes = await readAdrBytes(safeSourceRoot, adr.sourcePath, readingLimits.text * 4);
        if (bytes) {
          resolvedRoot = safeSourceRoot;
        } else if (safeBaseDir) {
          bytes = await readAdrBytes(safeBaseDir, adr.sourcePath, readingLimits.text * 4);
          if (bytes) {
            resolvedRoot = safeBaseDir;
            const abs = resolve(safeBaseDir, adr.sourcePath);
            const rel = relative(canonicalSourceRoot, abs).split(sep).join('/');
            if (isPortablePath(rel)) storedSourcePath = rel;
          }
        }
      } else if (safeBaseDir) {
        bytes = await readAdrBytes(safeBaseDir, adr.sourcePath, readingLimits.text * 4);
        if (bytes) resolvedRoot = safeBaseDir;
      }

      if (!bytes) {
        if (required) {
          failAdr(adr.sourcePath, `ADR Markdown file "${adr.sourcePath}" was not found under the source root.`);
        }
        continue;
      }

      const locationKey = `${resolvedRoot}\0${canonicalRel}`;
      let fileId = packagedByLocation.get(locationKey) ?? existingMarkdownBySourcePath.get(storedSourcePath);
      if (!fileId) {
        const text = decodeText(bytes, canonicalRel);
        const parsed = parseReadingMarkdown(text);
        if (!parsed || !text.trim()) failAdr(canonicalRel, 'Invalid or oversized Markdown document.');
        if (text.length > 16_384) extendedMarkdownTokens += parsed.count;
        if (extendedMarkdownTokens > readingTokenLimit) failAdr(canonicalRel, 'Markdown documents exceed the reading structure limit.');
        if (textSize + text.length > readingLimits.text) failAdr(canonicalRel, 'Reading collection exceeds the content limit.');
        const images = Object.create(null);
        for (const imgNode of parsed.images) {
          images[imgNode.destination] = await packageAdrImage(resolvedRoot, canonicalRel, imgNode.destination, imgNode.alt);
        }
        textSize += text.length;
        fileId = allocateAdrFileId(canonicalRel);
        const fileName = canonicalRel.length <= 256 ? canonicalRel : basename(canonicalRel);
        files[fileId] = {
          kind: 'markdown',
          name: fileName,
          text,
          images,
          sourcePath: storedSourcePath,
        };
        packagedByLocation.set(locationKey, fileId);
        existingMarkdownBySourcePath.set(storedSourcePath, fileId);
      }
      adrFileBindings.set(`${node.id}\0${index}`, { fileId, sourcePath: storedSourcePath });
      packagedAny = true;
    }
  }

  if (!packagedAny && !existingMaterials) return null;
  if (!packagedAny) return existingMaterials;

  const reading = {
    items,
    files,
    ...(fragments ? { fragments } : {}),
  };
  const merged = {
    ...(existingMaterials ?? {
      canvases: new Map(),
      pendingCanvases: [],
      buildPendingCanvases: async () => {},
    }),
    reading,
    metadata,
    assets,
    adrFileBindings,
  };
  const validatedModel = applyReadingMaterialsToModel(model, merged);
  validateReadingMaterials(reading, validatedModel, (_code, path, message) => failAdr(path, message));
  return merged;
}

/**
 * Non-blocking build check for linked `{ sourcePath }` / `{ original }` files under `sourceRoot`.
 * Warns when a linked file is missing/unreadable or a linked Markdown `#heading-id` does not match.
 */
export async function checkOriginalMaterials(reading, sourceRoot, model = null) {
  if (!reading?.files || !sourceRoot) return [];
  const safeRoot = await localRoot(resolve(sourceRoot)).catch(() => null);
  if (!safeRoot) return [];

  const owners = new Map();
  for (const [elementId, refs] of Object.entries(reading.items ?? {})) {
    for (const fileId of refs ?? []) {
      const list = owners.get(fileId) ?? [];
      list.push(elementId);
      owners.set(fileId, list);
    }
  }
  for (const node of model?.nodes ?? []) {
    if (!Array.isArray(node?.adrs)) continue;
    for (const adr of node.adrs) {
      if (typeof adr?.fileId !== 'string') continue;
      const list = owners.get(adr.fileId) ?? [];
      if (!list.includes(node.id)) list.push(node.id);
      owners.set(adr.fileId, list);
    }
  }

  const diagnostics = [];
  const utf8Decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  for (const [fileId, file] of Object.entries(reading.files)) {
    if (file?.kind !== 'original' || !isPortablePath(file.sourcePath)) continue;
    const ids = owners.get(fileId) ?? [];
    const referencedBy = ids.length ? ` (referenced by ${ids.join(', ')})` : '';
    const markdown = isLinkedMarkdown(file);
    const missing = reason => diagnostics.push({
      code: 'ORIGINAL_MATERIAL_MISSING',
      severity: 'warning',
      path: `/reading/files/${fileId}`,
      ids,
      message: `Linked ${markdown ? 'Markdown' : 'material'} "${file.sourcePath}" ${reason}${referencedBy}.`,
    });

    // Only Markdown needs its content checked. Other originals may be large binary files.
    let bytes;
    try {
      if (!markdown) {
        if (!await localFileVersion(safeRoot, file.sourcePath)) missing('was not found under the source root');
        continue;
      }
      bytes = await readLocalBytes(safeRoot, file.sourcePath, readingLimits.text * 4, { singleLink: true });
    } catch (error) {
      missing(`is unreadable under the source root (${error.message})`);
      continue;
    }
    if (!bytes) {
      missing('was not found under the source root');
      continue;
    }

    let text;
    try { text = utf8Decoder.decode(bytes); } catch { text = null; }
    const headings = text === null ? null : markdownHeadingIds(text);
    if (!headings) {
      missing('could not be parsed as readable UTF-8 Markdown within reader limits');
      continue;
    }
    for (const elementId of ids) {
      const elementFragments = reading.fragments && Object.hasOwn(reading.fragments, elementId)
        ? reading.fragments[elementId]
        : null;
      const fragment = elementFragments && Object.hasOwn(elementFragments, fileId)
        ? elementFragments[fileId]
        : undefined;
      if (fragment && !headings.has(fragment)) {
        diagnostics.push({
          code: 'ORIGINAL_MATERIAL_HEADING_MISSING',
          severity: 'warning',
          path: `/reading/fragments/${elementId}/${fileId}`,
          ids: [elementId],
          message: `Linked Markdown "${file.sourcePath}" has no heading matching "#${fragment}" (referenced by ${elementId}).`,
        });
      }
    }
  }
  return diagnostics;
}

/** Read inline materials declared inside `<topic>/<topic>.mjs`, resolving paths relative to `baseDir` and auto-computing `sourcePath` relative to `sourceRoot`. */
export async function readInlineMaterials(spec, { baseDir, sourceRoot, model, buildCanvas, deferCanvasBuilds = false, observe }) {
  const root = await localRoot(resolve(baseDir));
  return collectReadingMaterials({
    root,
    indexLabel: `${resolve(baseDir)}/materials`,
    itemsSpec: spec.items,
    sourcePaths: spec.sourcePaths ?? {},
    observe,
    sourceRoot,
    model,
    buildCanvas,
    deferCanvasBuilds,
  });
}

/** Local build input only. Bundle readers receive documents and validated asset bytes, never a filesystem resolver. */
export async function readDetailsFiles(indexPath, model, { buildCanvas, deferCanvasBuilds = false } = {}) {
  const indexFile = resolve(indexPath), root = await localRoot(dirname(indexFile));
  const indexBytes = await readLocalBytes(root, basename(indexFile), 256 * 1024, { singleLink: true })
    .catch(error => fail(basename(indexFile), error.message));
  if (!indexBytes) fail(basename(indexFile), 'Referenced file does not exist.');
  const indexText = decodeText(indexBytes, indexFile);
  let index;
  try { index = JSON.parse(indexText); } catch { fail(indexFile, 'Invalid details index JSON.'); }
  if (duplicateJsonKeys(indexText).length || !index || index.version !== 1 || Object.keys(index).some(key => !['version', 'items', 'sourcePaths'].includes(key)) ||
    !index.items || typeof index.items !== 'object' || Array.isArray(index.items) || !Object.keys(index.items).length) {
    fail(indexFile, 'Expected {version: 1, items: {elementId: [materials]}} with unique keys. List packaged paths or {sourcePath} references.');
  }
  const sourcePaths = index.sourcePaths === undefined ? {} : index.sourcePaths;
  if (!sourcePaths || typeof sourcePaths !== 'object' || Array.isArray(sourcePaths)) {
    fail(indexFile, 'Expected sourcePaths to map material names to repository-relative paths.');
  }
  for (const [name, origin] of Object.entries(sourcePaths)) {
    if (!isPortablePath(name) || !isPortablePath(origin)) fail(name, 'Expected portable material and repository-relative source paths.');
  }
  return collectReadingMaterials({
    root,
    indexLabel: indexFile,
    itemsSpec: index.items,
    sourcePaths,
    model,
    buildCanvas,
    deferCanvasBuilds,
    initialRemaining: 32 * 1024 * 1024 - indexBytes.length,
  });
}
