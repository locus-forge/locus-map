/** Pure shared Node/Pi validation for component architectural coverage and governing ADRs. */
export const ADR_STATUSES = ['proposed', 'accepted', 'superseded', 'deprecated'];
export const ADR_MAX_PER_NODE = 16;
export const ADR_COVERS_MAX_ITEMS = 12;

const ADR_COVERAGE_MAX_LENGTH = 1024;
const ADR_COVERS_MAX_LENGTH = 512;
const ADR_ITEM_MAX_LENGTH = 256;
const ADR_TITLE_MAX_LENGTH = 256;
const ADR_SUMMARY_MAX_LENGTH = 1024;
const ADR_SOURCE_PATH_MAX_LENGTH = 512;
const ADR_FRAGMENT_MAX_LENGTH = 512;

const ADR_RESERVED_KEYS = ['__proto__', 'constructor', 'prototype'];
const ADR_ID_FIRST = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const ADR_ID_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789._:-';
const ADR_ASCII_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const ADR_FORBIDDEN_PATH_CHARS = '\\:%?#<>"|*';
const ADR_WINDOWS_RESERVED = [
  'con', 'prn', 'aux', 'nul',
  'com1', 'com2', 'com3', 'com4', 'com5', 'com6', 'com7', 'com8', 'com9',
  'lpt1', 'lpt2', 'lpt3', 'lpt4', 'lpt5', 'lpt6', 'lpt7', 'lpt8', 'lpt9',
];
const ADR_REQUIRED_KEYS = ['id', 'title', 'status'];
const ADR_AUTHOR_OPTIONAL_KEYS = ['supersededBy', 'summary', 'covers', 'sourcePath'];
const ADR_COMPILED_OPTIONAL_KEYS = ['supersededBy', 'summary', 'covers', 'sourcePath', 'fileId', 'fragment'];

function isAdrRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function isAdrDenseArray(value) {
  if (!Array.isArray(value)) return false;
  const keys = Object.keys(value);
  return keys.length === value.length
    && keys.every((key, index) => key === String(index));
}

function isAdrControlChar(code) {
  return (code >= 0x00 && code <= 0x08)
    || code === 0x0b
    || code === 0x0c
    || (code >= 0x0e && code <= 0x1f)
    || code === 0x7f;
}

function isAdrAnyControlChar(code) {
  return (code >= 0x00 && code <= 0x1f) || code === 0x7f;
}

function hasAdrHtmlTag(value) {
  return value.split('<').slice(1).some(segment => {
    const closeIndex = segment.indexOf('>');
    if (closeIndex < 0) return false;
    const trimmed = segment.slice(0, closeIndex).trimStart();
    if (!trimmed) return false;
    const first = trimmed.at(0);
    if (first === '!' || first === '?') return true;
    const afterSlash = first === '/' ? trimmed.slice(1).trimStart() : trimmed;
    return afterSlash.length > 0 && ADR_ASCII_LETTERS.includes(afterSlash.at(0));
  });
}

export function isAdrPlainText(value) {
  return typeof value === 'string'
    && value.split('').every(ch => !isAdrControlChar(ch.charCodeAt(0)))
    && !hasAdrHtmlTag(value);
}

export function isAdrStableId(value) {
  return typeof value === 'string'
    && value.length >= 1
    && value.length <= 128
    && !ADR_RESERVED_KEYS.includes(value)
    && ADR_ID_FIRST.includes(value.at(0))
    && value.split('').every(ch => ADR_ID_CHARS.includes(ch));
}

export function isAdrPortablePath(value) {
  if (typeof value !== 'string' || value.length < 1 || value.length > ADR_SOURCE_PATH_MAX_LENGTH) {
    return false;
  }
  if (value.split('').some(ch => ADR_FORBIDDEN_PATH_CHARS.includes(ch) || isAdrAnyControlChar(ch.charCodeAt(0)))) {
    return false;
  }
  return value.split('/').every(part => (
    part.length > 0
    && part !== '.'
    && part !== '..'
    && part.trim() === part
    && !part.endsWith('.')
    && !ADR_WINDOWS_RESERVED.includes(part.split('.')[0].toLowerCase())
  ));
}

function isAdrDefaultFragment(value) {
  return typeof value === 'string'
    && value.length >= 1
    && value.length <= ADR_FRAGMENT_MAX_LENGTH
    && value.trim() === value
    && value.split('').every(ch => (
      !isAdrAnyControlChar(ch.charCodeAt(0))
      && !' \t\r\n#/?<>\\"\''.includes(ch)
    ));
}

function validateAdrTextOrList(value, path, maxStringLength, maxItems, label) {
  if (typeof value === 'string') {
    const bounds = (!value.trim() || value.length > maxStringLength)
      ? [{ code: 'OUT_OF_RANGE', path, message: `${label} must contain 1–${maxStringLength} characters.` }]
      : [];
    const text = !isAdrPlainText(value)
      ? [{ code: 'INVALID_TEXT', path, message: 'Use plain text without HTML markup or control characters.' }]
      : [];
    return bounds.concat(text);
  }
  if (!Array.isArray(value)) {
    return [{ code: 'INVALID_TYPE', path, message: `${label} must be a plain text string or non-empty string array.` }];
  }
  if (!isAdrDenseArray(value)) {
    return [{ code: 'INVALID_TYPE', path, message: `${label} must be a dense array of plain text strings.` }];
  }
  const lengthIssues = (value.length < 1 || value.length > maxItems)
    ? [{ code: 'OUT_OF_RANGE', path, message: `Expected 1–${maxItems} items.` }]
    : [];
  const itemIssues = value.slice(0, maxItems).flatMap((entry, index) => {
    const itemPath = `${path}/${index}`;
    if (typeof entry !== 'string') {
      return [{ code: 'INVALID_TYPE', path: itemPath, message: 'Expected a string.' }];
    }
    const bounds = (!entry.trim() || entry.length > ADR_ITEM_MAX_LENGTH)
      ? [{ code: 'OUT_OF_RANGE', path: itemPath, message: `Text must contain 1–${ADR_ITEM_MAX_LENGTH} characters.` }]
      : [];
    const text = !isAdrPlainText(entry)
      ? [{ code: 'INVALID_TEXT', path: itemPath, message: 'Use plain text without HTML markup or control characters.' }]
      : [];
    return bounds.concat(text);
  });
  return lengthIssues.concat(itemIssues);
}

export function validateNodeCoverage(value, path) {
  return validateAdrTextOrList(value, path, ADR_COVERAGE_MAX_LENGTH, ADR_COVERS_MAX_ITEMS, 'Coverage');
}

export function validateAdrCovers(value, path) {
  return validateAdrTextOrList(value, path, ADR_COVERS_MAX_LENGTH, ADR_COVERS_MAX_ITEMS, 'ADR covers');
}

function validateAdrEntry(adr, index, bounded, path, options) {
  const itemPath = `${path}/${index}`;
  if (!isAdrRecord(adr)) {
    return [{ code: 'INVALID_TYPE', path: itemPath, message: 'Expected an ADR object.' }];
  }
  const allowCompiledFileBinding = options?.allowCompiledFileBinding === true;
  const isFragment = typeof options?.isFragment === 'function' ? options.isFragment : isAdrDefaultFragment;
  const allowedKeys = ADR_REQUIRED_KEYS.concat(allowCompiledFileBinding ? ADR_COMPILED_OPTIONAL_KEYS : ADR_AUTHOR_OPTIONAL_KEYS);
  const missing = ADR_REQUIRED_KEYS
    .filter(key => !Object.hasOwn(adr, key))
    .map(key => ({ code: 'REQUIRED_FIELD', path: `${itemPath}/${key}`, message: 'Required field is missing.' }));
  const unknown = Object.keys(adr)
    .filter(key => !allowedKeys.includes(key))
    .map(key => ({ code: 'UNKNOWN_FIELD', path: `${itemPath}/${key}`, message: `Field "${key}" is not supported on an ADR entry.` }));

  const idIssues = !Object.hasOwn(adr, 'id')
    ? []
    : !isAdrStableId(adr.id)
      ? [{ code: 'INVALID_ID', path: `${itemPath}/id`, message: 'Expected a stable ADR identifier of 1–128 letters, digits, dots, underscores, colons or hyphens.' }]
      : bounded.findIndex(other => isAdrRecord(other) && other.id === adr.id) !== index
        ? [{ code: 'DUPLICATE_ID', path: `${itemPath}/id`, message: `Duplicate ADR identifier "${adr.id}" on the same node.` }]
        : [];

  const titleIssues = !Object.hasOwn(adr, 'title')
    ? []
    : typeof adr.title !== 'string'
      ? [{ code: 'INVALID_TYPE', path: `${itemPath}/title`, message: 'Expected a string.' }]
      : ((!adr.title.trim() || adr.title.length > ADR_TITLE_MAX_LENGTH)
        ? [{ code: 'OUT_OF_RANGE', path: `${itemPath}/title`, message: `ADR title must contain 1–${ADR_TITLE_MAX_LENGTH} characters.` }]
        : [])
        .concat(!isAdrPlainText(adr.title)
          ? [{ code: 'INVALID_TEXT', path: `${itemPath}/title`, message: 'Use plain text without HTML markup or control characters.' }]
          : []);

  const statusIssues = Object.hasOwn(adr, 'status') && !ADR_STATUSES.includes(adr.status)
    ? [{ code: 'INVALID_VALUE', path: `${itemPath}/status`, message: `Expected one of: ${ADR_STATUSES.join(', ')}.` }]
    : [];

  const supersededByIssues = !Object.hasOwn(adr, 'supersededBy')
    ? []
    : !isAdrStableId(adr.supersededBy)
      ? [{ code: 'INVALID_ID', path: `${itemPath}/supersededBy`, message: 'Expected a stable ADR identifier for supersededBy.' }]
      : adr.supersededBy === adr.id
        ? [{ code: 'INVALID_VALUE', path: `${itemPath}/supersededBy`, message: 'ADR supersededBy must not reference its own ID.' }]
        : [];

  const summaryIssues = !Object.hasOwn(adr, 'summary')
    ? []
    : typeof adr.summary !== 'string'
      ? [{ code: 'INVALID_TYPE', path: `${itemPath}/summary`, message: 'Expected a string.' }]
      : ((!adr.summary.trim() || adr.summary.length > ADR_SUMMARY_MAX_LENGTH)
        ? [{ code: 'OUT_OF_RANGE', path: `${itemPath}/summary`, message: `ADR summary must contain 1–${ADR_SUMMARY_MAX_LENGTH} characters.` }]
        : [])
        .concat(!isAdrPlainText(adr.summary)
          ? [{ code: 'INVALID_TEXT', path: `${itemPath}/summary`, message: 'Use plain text without HTML markup or control characters.' }]
          : []);

  const coversIssues = Object.hasOwn(adr, 'covers')
    ? validateAdrCovers(adr.covers, `${itemPath}/covers`)
    : [];

  const sourcePathIssues = !Object.hasOwn(adr, 'sourcePath')
    ? []
    : typeof adr.sourcePath !== 'string'
      ? [{ code: 'INVALID_TYPE', path: `${itemPath}/sourcePath`, message: 'Expected a portable relative path string.' }]
      : !isAdrPortablePath(adr.sourcePath)
        ? [{ code: 'UNSAFE_PATH', path: `${itemPath}/sourcePath`, message: 'ADR sourcePath must be a portable relative path without traversal, query, or fragment.' }]
        : [];

  const fileIdIssues = allowCompiledFileBinding && Object.hasOwn(adr, 'fileId') && !isAdrStableId(adr.fileId)
    ? [{ code: 'INVALID_ID', path: `${itemPath}/fileId`, message: 'Expected a stable reading file identifier for fileId.' }]
    : [];

  const fragmentIssues = !allowCompiledFileBinding || !Object.hasOwn(adr, 'fragment')
    ? []
    : typeof adr.fragment !== 'string'
      ? [{ code: 'INVALID_TYPE', path: `${itemPath}/fragment`, message: 'Expected a Markdown heading ID string.' }]
      : !isFragment(adr.fragment)
        ? [{ code: 'INVALID_VALUE', path: `${itemPath}/fragment`, message: 'Expected a valid Markdown heading ID for fragment.' }]
        : (!Object.hasOwn(adr, 'sourcePath') && !Object.hasOwn(adr, 'fileId'))
          ? [{ code: 'INVALID_VALUE', path: `${itemPath}/fragment`, message: 'ADR fragment requires sourcePath or fileId.' }]
          : [];

  return missing.concat(
    unknown,
    idIssues,
    titleIssues,
    statusIssues,
    supersededByIssues,
    summaryIssues,
    coversIssues,
    sourcePathIssues,
    fileIdIssues,
    fragmentIssues,
  );
}

export function validateNodeAdrs(value, path, options) {
  if (!Array.isArray(value) || !isAdrDenseArray(value)) {
    return [{ code: 'INVALID_TYPE', path, message: 'Expected a dense array of ADR entries.' }];
  }
  const lengthIssues = (value.length < 1 || value.length > ADR_MAX_PER_NODE)
    ? [{ code: 'OUT_OF_RANGE', path, message: `Expected 1–${ADR_MAX_PER_NODE} ADR entries.` }]
    : [];
  const bounded = value.slice(0, ADR_MAX_PER_NODE);
  const entryIssues = bounded.flatMap((adr, index) => validateAdrEntry(adr, index, bounded, path, options));
  return lengthIssues.concat(entryIssues);
}
