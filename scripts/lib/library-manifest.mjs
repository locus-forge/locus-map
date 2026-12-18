import path from 'node:path';
import { parse as parseToml } from 'smol-toml';
import { DocumentError, openStableDocumentFile } from '../../src/bundle/localDocument.mjs';
import { exactKeys } from '../../src/bundle/safety.js';
import { isPortablePath, isReservedKey } from '../../src/contract/safety.js';
import { isSketchPath } from '../../src/bundle/sketch.js';
import { MAX_TOPIC_DEPTH } from '../../src/bundle/topicFolders.js';
import { parseTaskSources } from './project-tasks.mjs';
import { parseMapSources } from './project-map-inputs.mjs';

export const MANIFEST_LIMITS = Object.freeze({
  bytes: 256 * 1024,
  documents: 128,
  topics: 128,
  links: 512,
  maxDepth: MAX_TOPIC_DEPTH,
});

const validId = value => typeof value === 'string' && value.length <= 128
  && /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u.test(value) && !isReservedKey(value);
const isMapPath = value => isPortablePath(value) && value.endsWith('.locus-map.json');
const isTopicDocPath = value => isMapPath(value) || isSketchPath(value);
const isChildName = value => typeof value === 'string' && value.length > 0 && value.length <= 128
  && !value.includes('/') && !value.includes('\\') && !value.startsWith('.') && value !== '.' && value !== '..' && !isReservedKey(value);
const isPlainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

const allowedRootKeys = ['version', 'title', 'entry', 'order', 'models', 'topics', 'links', 'taskSources', 'mapSources'];
const allowedTopicKeys = ['title', 'entry', 'order', 'models', 'parent'];

function requireManifest(condition, message) {
  if (!condition) throw new DocumentError('INVALID_PROJECT', message);
}

function checkAddress(address, fields, label, pathCheck = isMapPath) {
  requireManifest(isPlainObject(address), `${label} must be an object.`);
  exactKeys(address, fields, label);
  for (const field of fields) {
    if (field === 'map') requireManifest(pathCheck(address.map), `${label} must use a portable relative document path.`);
    else requireManifest(validId(address[field]), `${label} must use stable IDs.`);
  }
}

function parseTitle(value, label) {
  requireManifest(typeof value === 'string' && value.trim() && value.length <= 256, `${label} title must be a non-empty string.`);
  return value.trim();
}

function parseOrder(value, label) {
  requireManifest(Array.isArray(value) && value.length > 0 && value.length <= MANIFEST_LIMITS.documents,
    `${label} order must be a non-empty list of child names.`);
  const seen = new Set();
  for (const name of value) {
    requireManifest(isChildName(name) && !seen.has(name), `${label} order entries must be unique child folder or file names.`);
    seen.add(name);
  }
  return value;
}

function parseModels(value, label) {
  requireManifest(isPlainObject(value), `${label} models must map relative map paths to model IDs.`);
  const entries = Object.entries(value);
  requireManifest(entries.length <= MANIFEST_LIMITS.documents, `Expected at most ${MANIFEST_LIMITS.documents} model pins.`);
  const models = new Map();
  for (const [docPath, modelId] of entries) {
    requireManifest(isMapPath(docPath) && validId(modelId), `${label} models must map portable .locus-map.json paths to stable model IDs.`);
    models.set(docPath, modelId);
  }
  return models;
}

function checkTopicPath(folder, label) {
  requireManifest(isPortablePath(folder) && folder.split('/').length <= MANIFEST_LIMITS.maxDepth
    && folder.split('/').every(seg => !seg.startsWith('.')),
    `${label} must use a portable relative folder path of at most ${MANIFEST_LIMITS.maxDepth} levels.`);
}

function parseTopicSection(folder, value) {
  requireManifest(isPlainObject(value), `Topic section "${folder}" must be a table.`);
  const unexpected = Object.keys(value).filter(key => !allowedTopicKeys.includes(key));
  requireManifest(!unexpected.length, `Unexpected setting in topic section "${folder}": ${unexpected.join(', ')}.`);
  const section = { folder };
  if (Object.hasOwn(value, 'parent')) {
    checkTopicPath(value.parent, `Parent of topic "${folder}"`);
    section.parent = value.parent;
  }
  if (Object.hasOwn(value, 'title')) section.title = parseTitle(value.title, `Topic "${folder}"`);
  if (Object.hasOwn(value, 'entry')) {
    checkAddress(value.entry, ['map', 'view'], `Topic "${folder}" entry`, isTopicDocPath);
    section.entry = value.entry;
  }
  if (Object.hasOwn(value, 'order')) section.order = parseOrder(value.order, `Topic "${folder}"`);
  section.models = Object.hasOwn(value, 'models') ? parseModels(value.models, `Topic "${folder}"`) : new Map();
  return section;
}

export function parseLibraryManifest(text) {
  let manifest;
  try { manifest = parseToml(text); }
  catch (error) { throw new DocumentError('INVALID_PROJECT', `Invalid locus-map.toml: ${error.message}`); }
  requireManifest(isPlainObject(manifest), 'Library manifest must be a TOML document.');
  const unexpected = Object.keys(manifest).filter(key => !allowedRootKeys.includes(key));
  requireManifest(!unexpected.length, `Unexpected setting in locus-map.toml: ${unexpected.join(', ')}.`);
  if (Object.hasOwn(manifest, 'version')) {
    requireManifest(manifest.version === 1, 'Expected a version 1 library manifest.');
  }

  const title = Object.hasOwn(manifest, 'title') ? parseTitle(manifest.title, 'Library') : undefined;
  let entry;
  if (Object.hasOwn(manifest, 'entry')) {
    checkAddress(manifest.entry, ['map', 'view'], 'Library entry', isTopicDocPath);
    entry = manifest.entry;
  }
  const order = Object.hasOwn(manifest, 'order') ? parseOrder(manifest.order, 'Library') : undefined;
  const models = Object.hasOwn(manifest, 'models') ? parseModels(manifest.models, 'Library') : new Map();

  const topics = new Map();
  if (Object.hasOwn(manifest, 'topics')) {
    requireManifest(isPlainObject(manifest.topics), 'Library topics must be a table of topic sections.');
    const entries = Object.entries(manifest.topics);
    requireManifest(entries.length <= MANIFEST_LIMITS.topics, `Expected at most ${MANIFEST_LIMITS.topics} topic sections.`);
    for (const [folder, sectionValue] of entries) {
      checkTopicPath(folder, `Topic section "${folder}"`);
      topics.set(folder, parseTopicSection(folder, sectionValue));
    }
  }

  const links = [];
  if (Object.hasOwn(manifest, 'links')) {
    requireManifest(Array.isArray(manifest.links) && manifest.links.length <= MANIFEST_LIMITS.links,
      `Expected at most ${MANIFEST_LIMITS.links} library links.`);
    for (const link of manifest.links) {
      requireManifest(isPlainObject(link), 'Library link must be a table.');
      exactKeys(link, ['from', 'to'], 'Library link');
      checkAddress(link.from, ['map', 'view', 'trigger'], 'Library link source', isMapPath);
      const hasTargetNode = isPlainObject(link.to) && Object.hasOwn(link.to, 'node');
      checkAddress(link.to, hasTargetNode ? ['map', 'view', 'node'] : ['map', 'view'], 'Library link target', hasTargetNode ? isMapPath : isTopicDocPath);
      links.push(link);
    }
  }

  let taskSources = [];
  let mapSources = [];
  try {
    if (Object.hasOwn(manifest, 'taskSources')) taskSources = parseTaskSources(manifest.taskSources);
    if (Object.hasOwn(manifest, 'mapSources')) mapSources = parseMapSources(manifest.mapSources);
  } catch (error) {
    throw new DocumentError('INVALID_PROJECT', error.message);
  }

  return {
    version: 1,
    ...(title !== undefined && { title }),
    ...(entry !== undefined && { entry }),
    ...(order !== undefined && { order }),
    models,
    topics,
    links,
    taskSources,
    mapSources,
  };
}

/** Read `<library>/locus-map.toml` via openStableDocumentFile (rejecting symlinks and hardlinks). */
export async function readLibraryManifest(library) {
  if (!library?.identity) return { exists: false, manifest: null };
  const filePath = path.join(library.path, 'locus-map.toml');
  try {
    const file = await openStableDocumentFile({ filePath, projectRoot: library, maxBytes: MANIFEST_LIMITS.bytes });
    const { text } = await file.read();
    return { exists: true, manifest: parseLibraryManifest(text), filePath };
  } catch (error) {
    if (error.code === 'ENOENT') return { exists: false, manifest: null };
    return { exists: true, manifest: null, error, filePath };
  }
}
