import { citationDiagnostics, copyJson, duplicateJsonKeys } from '@locus-forge/locus-draw/source';
import { readFile } from 'node:fs/promises';
import { isPortablePath, isSafeUrl } from '../contract/index.js';
import { absoluteRoot, fullRevision, ObservationError } from '../freshness/local.js';
import { MapAuthoringError } from './mapAuthoring.js';
import { readSourceRange } from './sourceEvidence.mjs';

const invalid = message => new MapAuthoringError([{ code: 'INVALID_CITATION_BINDINGS', path: '/citationBindings', message }]);
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const citationParts = citation => {
  const [, path, start, end] = citation.match(/^(.*?)(?::(\d+)(?:-(\d+))?)?$/u);
  return { path, lines: start === undefined ? undefined : { start: Number(start), end: Number(end ?? start) } };
};

/** Validate the entire explicit mapping before any cited source is opened. */
export function validateCitationBindings(value = {}) {
  let descriptors;
  try {
    if (!record(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw new Error();
    descriptors = Object.getOwnPropertyDescriptors(value);
  } catch { throw invalid('Citation bindings must be a plain JSON object keyed by exact citation strings.'); }
  const entries = Reflect.ownKeys(descriptors).map(key => {
    const descriptor = descriptors[key];
    if (typeof key !== 'string' || !descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) throw invalid('Citation bindings must use enumerable data properties.');
    return [key, descriptor.value];
  });
  // Citation keys are paths, including literal names such as "constructor".
  const bindings = Object.fromEntries(copyJson(entries, () => { throw invalid('Citation bindings must be plain JSON data.'); }));
  for (const [citation, binding] of Object.entries(bindings)) {
    if (citationDiagnostics(citation).length || !record(binding)
        || Object.keys(binding).length !== 5 || !['type', 'identity', 'revision', 'root', 'path'].every(key => Object.hasOwn(binding, key))
        || !absoluteRoot(binding.root) || typeof binding.path !== 'string'
        || !(binding.path === '' && binding.type === 'repository' || isPortablePath(binding.path))
        || /[\u0000-\u001f\u007f]/u.test(binding.path)) throw invalid('Each citation requires { type, identity, revision, root, path } with an absolute root and a portable path.');
    if (binding.type === 'repository') {
      if (!isSafeUrl(binding.identity, { repository: true }) || !fullRevision(binding.revision)) throw invalid('Repository bindings require a safe HTTPS identity and a full lowercase commit ID.');
    } else if (binding.type === 'document') {
      if (binding.identity !== citationParts(citation).path || typeof binding.revision !== 'string' || !/^sha256:[a-f0-9]{64}$/u.test(binding.revision)) throw invalid('Document bindings require the exact citation path and the accepted snapshot revision.');
    } else throw invalid('Binding type must be repository or document.');
  }
  return bindings;
}

export async function readCitationBindings(file) {
  let value;
  try {
    const text = await readFile(file, 'utf8');
    value = JSON.parse(text);
    if (duplicateJsonKeys(text).length) throw new Error();
  } catch { throw invalid('The citation bindings file must be readable JSON with unique keys.'); }
  return validateCitationBindings(value);
}

/** Range existence is an observation only; it never verifies the associated claim. */
export async function checkCitationRanges(citations, citationBindings) {
  const bindings = validateCitationBindings(citationBindings);
  const cited = new Set(citations);
  // Keys are exact citation strings of this diagram; a stray key is a typo or a stale file, not a valid input.
  const unknown = Object.keys(bindings).filter(key => !cited.has(key));
  if (unknown.length) throw invalid(`Citation bindings contain keys that no source of this diagram cites: ${unknown.map(key => JSON.stringify(key)).join(', ')}.`);
  const checks = [];
  for (const citation of cited) {
    const binding = Object.hasOwn(bindings, citation) ? bindings[citation] : undefined;
    const base = { citation, ...(binding ? { identity: binding.identity, revision: binding.revision } : {}), meaning: 'unverified' };
    if (!binding) {
      checks.push({ ...base, rangeStatus: 'unbound', reasonCode: 'CITATION_BINDING_REQUIRED', reason: 'No explicit binding was supplied; the citation range was not checked.' });
      continue;
    }
    const { path, lines } = citationParts(citation);
    try {
      await readSourceRange(binding, path, lines);
      checks.push({ ...base, rangeStatus: 'valid', reasonCode: lines ? 'SOURCE_RANGE_VALID' : 'SOURCE_FILE_AVAILABLE', reason: lines ? 'The complete range exists at the bound revision; meaning is unverified.' : 'The whole supported text file is available at the bound revision; no line range was asserted.' });
    } catch (error) {
      if (!(error instanceof MapAuthoringError) && !(error instanceof ObservationError)) throw error;
      const diagnostic = error.diagnostics?.[0] ?? error;
      checks.push({ ...base, rangeStatus: diagnostic.code === 'SOURCE_RANGE' ? 'invalid' : 'unavailable', reasonCode: diagnostic.code, reason: diagnostic.message });
    }
  }
  return checks;
}
