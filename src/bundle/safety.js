// Shared bounds and JSON hygiene. This module does not touch the DOM or network.
export const BUNDLE_LIMITS = Object.freeze({
  bundleBytes: 24 * 1024 * 1024,
  assetBytes: 10 * 1024 * 1024,
  totalAssetBytes: 16 * 1024 * 1024,
  assets: 100,
  imageDimension: 8192,
  imagePixels: 16 * 1024 * 1024,
  totalImagePixels: 32 * 1024 * 1024,
  elements: 12000,
  points: 10000,
  coordinate: 1000000,
  values: 1000000,
  depth: 32,
});

export class BundleError extends Error {
  constructor(code, message, diagnostics = []) {
    super(message);
    this.name = 'BundleError';
    this.code = code;
    this.diagnostics = diagnostics;
  }
}

export function requireBundle(condition, code, message) {
  if (!condition) throw new BundleError(code, message);
}

const reserved = new Set(['__proto__', 'constructor', 'prototype']);
export function record(value, label) {
  requireBundle(value !== null && typeof value === 'object' && !Array.isArray(value)
    && [Object.prototype, null].includes(Object.getPrototypeOf(value)), 'INVALID_JSON', `${label} must be a plain record.`);
  const properties = Object.getOwnPropertyDescriptors(value);
  for (const key of Reflect.ownKeys(properties)) {
    requireBundle(typeof key === 'string' && !reserved.has(key)
      && Object.hasOwn(properties[key], 'value') && properties[key].enumerable,
    'INVALID_JSON', `${label} contains an unsafe property.`);
  }
  return value;
}

export function exactKeys(value, allowed, label) {
  record(value, label);
  requireBundle(Object.keys(value).length === allowed.length && allowed.every(key => Object.hasOwn(value, key)),
    'INVALID_SHAPE', `${label} has missing or unexpected fields.`);
}

export function copyJson(input) {
  const ancestors = new Set();
  let count = 0;
  let characters = 0;
  function copy(value, depth) {
    requireBundle(++count <= BUNDLE_LIMITS.values && depth <= BUNDLE_LIMITS.depth,
      'LIMIT_EXCEEDED', 'JSON input exceeds the structural limit.');
    if (value === null || typeof value === 'boolean') return value;
    if (typeof value === 'number') {
      requireBundle(Number.isFinite(value), 'INVALID_JSON', 'JSON numbers must be finite.');
      return value;
    }
    if (typeof value === 'string') {
      characters += value.length;
      requireBundle(characters <= BUNDLE_LIMITS.bundleBytes, 'LIMIT_EXCEEDED', 'JSON input exceeds the character limit.');
      return value;
    }
    requireBundle(typeof value === 'object' && !ancestors.has(value), 'INVALID_JSON', 'Only acyclic JSON data is allowed.');
    const array = Array.isArray(value);
    if (!array) record(value, 'JSON record');
    const descriptors = Object.getOwnPropertyDescriptors(value);
    const keys = Reflect.ownKeys(descriptors);
    requireBundle(keys.length <= BUNDLE_LIMITS.values - count, 'LIMIT_EXCEEDED', 'JSON container is too large.');
    if (array) requireBundle(keys.length === value.length + 1, 'INVALID_JSON', 'Sparse or extended arrays are not allowed.');
    const result = array ? [] : {};
    ancestors.add(value);
    for (const key of keys) {
      if (array && key === 'length') continue;
      const descriptor = descriptors[key];
      requireBundle(typeof key === 'string' && !reserved.has(key) && descriptor.enumerable && Object.hasOwn(descriptor, 'value')
        && (!array || /^(0|[1-9][0-9]*)$/.test(key) && Number(key) < value.length),
      'INVALID_JSON', 'JSON input contains an unsafe property.');
      characters += key.length;
      result[key] = copy(descriptor.value, depth + 1);
    }
    ancestors.delete(value);
    return result;
  }
  return copy(input, 0);
}

export function freezeJson(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(freezeJson);
    Object.freeze(value);
  }
  return value;
}

export function checkSerializedSize(text) {
  requireBundle(typeof text === 'string'
    && text.length <= BUNDLE_LIMITS.bundleBytes
    && new TextEncoder().encode(text).byteLength <= BUNDLE_LIMITS.bundleBytes,
  'LIMIT_EXCEEDED', 'Bundle exceeds the maximum UTF-8 file size.');
  return text;
}

export async function readBundleInput(input) {
  if (typeof input === 'string') return checkSerializedSize(input);
  if (typeof Blob !== 'undefined' && input instanceof Blob) {
    requireBundle(input.size <= BUNDLE_LIMITS.bundleBytes, 'LIMIT_EXCEEDED', 'Bundle exceeds the maximum file size.');
    input = new Uint8Array(await input.arrayBuffer());
  }
  requireBundle(input instanceof Uint8Array, 'INVALID_INPUT', 'Open a bundle JSON string, Blob/File, or Uint8Array.');
  requireBundle(input.byteLength <= BUNDLE_LIMITS.bundleBytes, 'LIMIT_EXCEEDED', 'Bundle exceeds the maximum file size.');
  try { return new TextDecoder('utf-8', { fatal: true }).decode(input); }
  catch { throw new BundleError('INVALID_JSON', 'Bundle is not valid UTF-8.'); }
}

// Canonical key ordering makes integrity independent of JSON whitespace/key order.
export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
}

// Native JSON.parse hides repeated object keys. Scan already-valid JSON without
// recursive parsing or repeated regex groups over potentially large base64 strings.
export function rejectDuplicateJsonKeys(source) {
  const stack = [];
  for (let offset = 0; offset < source.length; offset++) {
    const char = source[offset];
    const parent = stack.at(-1);
    if (char === '"') {
      const start = offset++;
      for (; offset < source.length; offset++) {
        if (source[offset] === '\\') offset++;
        else if (source[offset] === '"') break;
      }
      if (parent?.expectingKey) {
        const key = JSON.parse(source.slice(start, offset + 1));
        requireBundle(!parent.keys.has(key), 'DUPLICATE_KEY', 'Bundle JSON object keys must not be repeated.');
        parent.keys.add(key);
        parent.expectingKey = false;
      }
    } else if (char === '{' || char === '[') {
      stack.push(char === '{' ? { keys: new Set(), expectingKey: true } : {});
      requireBundle(stack.length <= BUNDLE_LIMITS.depth, 'LIMIT_EXCEEDED', 'Bundle JSON nesting exceeds the limit.');
    } else if (char === '}' || char === ']') stack.pop();
    else if (char === ',' && parent?.keys) parent.expectingKey = true;
  }
}

export async function sha256(bytes) {
  requireBundle(Boolean(globalThis.crypto?.subtle), 'CRYPTO_UNAVAILABLE', 'SHA-256 requires Web Crypto (a secure browser context or current Node.js).');
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return `sha256:${Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')}`;
}

export const jsonHash = value => sha256(new TextEncoder().encode(canonicalJson(value)));

export function encodeBase64(bytes) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 16384) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 16384));
  }
  return btoa(binary);
}

export function decodeBase64(data) {
  requireBundle(typeof data === 'string' && data.length > 0
    && data.length <= 4 * Math.ceil(BUNDLE_LIMITS.assetBytes / 3)
    && data.length % 4 === 0 && /^[A-Za-z0-9+/]*={0,2}$/.test(data),
  'INVALID_ASSET', 'Asset data must be bounded, canonical base64.');
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  requireBundle(encodeBase64(bytes) === data, 'INVALID_ASSET', 'Asset data has noncanonical base64 padding.');
  return bytes;
}
