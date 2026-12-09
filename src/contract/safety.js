import { SOURCE_JSON_LIMITS, citationDiagnostics, isPortablePath as isSourcePath } from '@locus-forge/locus-draw/source';
export { copyJson, duplicateJsonKeys, isPlainText, isReservedKey, pointer } from '@locus-forge/locus-draw/source';

// Document and asset policies stay in Map; JSON and citation hygiene has one owner.
export const LIMITS = Object.freeze({
  ...SOURCE_JSON_LIMITS,
  nodes: 500,
  edges: 2_000,
  evidence: 5_000,
  assets: 100,
  assetBytes: 10 * 1024 * 1024,
});

export function isSafeUrl(value, { repository = false } = {}) {
  if (typeof value !== 'string' || value.length > 2_048 || !/^https:\/\//i.test(value) || /[\s\\\u0000-\u001f\u007f]/u.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password
      && (!repository || (!url.search && !url.hash));
  } catch {
    return false;
  }
}

export function isPortablePath(value, { asset = false } = {}) {
  return isSourcePath(value) && (!asset || (value.startsWith('assets/') && value.split('/').length >= 2));
}

export function citationFilePath(value) {
  if (typeof value !== 'string' || citationDiagnostics(value).length > 0) return null;
  const match = value.match(/^(.*?)(?::(\d+)(?:-(\d+))?)?$/u);
  const filePath = match?.[1];
  return filePath && isPortablePath(filePath) ? filePath : null;
}

export function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const item of Object.values(value)) deepFreeze(item);
    Object.freeze(value);
  }
  return value;
}
