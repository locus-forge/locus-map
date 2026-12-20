import { BundleError, exactKeys, record, requireBundle } from '../bundle/safety.js';
import { ALL_PRESENTATION_PROFILES } from './presentationProfile.js';
import { deepFreeze, isReservedKey } from './safety.js';

export const PROVENANCE_SCHEMA_VERSION = 1;
export const PROVENANCE_ROUTES = Object.freeze(['source', 'research']);

const EXACT_VERSION_PATTERN = /^(\d+\.\d+\.\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/u;

function readPlainProperty(target, key) {
  if (target === null || typeof target !== 'object' || Array.isArray(target)) return undefined;
  if (![Object.prototype, null].includes(Object.getPrototypeOf(target))) return undefined;
  const descriptor = Object.getOwnPropertyDescriptor(target, key);
  if (!descriptor || !descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) return undefined;
  return descriptor.value;
}

function checkPlainArray(value, label) {
  requireBundle(Array.isArray(value), 'INVALID_MANIFEST', `${label} must be an array.`);
  const keys = Reflect.ownKeys(value);
  requireBundle(keys.length === value.length + 1, 'INVALID_JSON', `${label} must not be sparse or extended.`);
  for (let index = 0; index < value.length; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, index);
    requireBundle(
      Boolean(descriptor && descriptor.enumerable && Object.hasOwn(descriptor, 'value')),
      'INVALID_JSON',
      `${label} contains an unsafe element.`,
    );
  }
}

export function isExactPackageVersion(value) {
  if (typeof value !== 'string' || value.length > 64) return false;
  const parts = EXACT_VERSION_PATTERN.exec(value);
  if (!parts) return false;
  // Numeric core and prerelease identifiers cannot be zero-padded. Build metadata can.
  return ![...parts[1].split('.'), ...(parts[2]?.split('.') ?? [])].some(id => /^0\d+$/u.test(id));
}

export function buildCaption(tools) {
  const locusMap = readPlainProperty(tools, 'locusMap');
  const locusDraw = readPlainProperty(tools, 'locusDraw');
  if (!isExactPackageVersion(locusMap) || !isExactPackageVersion(locusDraw)) return null;
  return `Locus Map ${locusMap} · Locus Draw ${locusDraw}`;
}

export function validateBundleProvenanceShape(value) {
  exactKeys(value, ['schemaVersion', 'route', 'tools', 'views'], 'Manifest provenance');
  requireBundle(
    value.schemaVersion === PROVENANCE_SCHEMA_VERSION,
    'INVALID_MANIFEST',
    `Manifest provenance schemaVersion must be ${PROVENANCE_SCHEMA_VERSION}.`,
  );
  requireBundle(
    PROVENANCE_ROUTES.includes(value.route),
    'INVALID_MANIFEST',
    `Manifest provenance route must be one of: ${PROVENANCE_ROUTES.join(', ')}.`,
  );
  exactKeys(value.tools, ['locusMap', 'locusDraw'], 'Manifest provenance tools');
  requireBundle(
    isExactPackageVersion(value.tools.locusMap),
    'INVALID_MANIFEST',
    'Manifest provenance tools.locusMap must be an exact semver package version.',
  );
  requireBundle(
    isExactPackageVersion(value.tools.locusDraw),
    'INVALID_MANIFEST',
    'Manifest provenance tools.locusDraw must be an exact semver package version.',
  );
  checkPlainArray(value.views, 'Manifest provenance views');
  requireBundle(
    value.views.length >= 1 && value.views.length <= 32,
    'INVALID_MANIFEST',
    'Manifest provenance views must describe 1 to 32 views.',
  );
  const seen = new Set();
  for (const entry of value.views) {
    record(entry, 'Manifest provenance view');
    const allowed = Object.hasOwn(entry, 'presentationProfile') ? ['viewId', 'presentationProfile'] : ['viewId'];
    exactKeys(entry, allowed, 'Manifest provenance view');
    requireBundle(
      typeof entry.viewId === 'string' && entry.viewId.length >= 1 && entry.viewId.length <= 128 && !isReservedKey(entry.viewId),
      'INVALID_MANIFEST',
      'Manifest provenance viewId must be a non-empty string of at most 128 characters.',
    );
    requireBundle(
      !seen.has(entry.viewId),
      'INVALID_MANIFEST',
      `Duplicate manifest provenance viewId "${entry.viewId}".`,
    );
    seen.add(entry.viewId);
    if (Object.hasOwn(entry, 'presentationProfile')) {
      requireBundle(
        ALL_PRESENTATION_PROFILES.includes(entry.presentationProfile),
        'INVALID_MANIFEST',
        `Manifest provenance presentationProfile "${String(entry.presentationProfile)}" is not recognized.`,
      );
    }
  }
}

export function validateBundleProvenanceAgainstChain(provenance, chain) {
  validateBundleProvenanceShape(provenance);
  record(chain, 'Chain');
  checkPlainArray(chain.views, 'Chain views');
  if (provenance.views.length !== chain.views.length) {
    throw new BundleError('INVALID_MANIFEST', 'Manifest provenance views must match the declared chain views.');
  }
  for (const [index, view] of chain.views.entries()) {
    record(view, 'Chain view');
    const entry = provenance.views[index];
    requireBundle(
      entry.viewId === view.id,
      'INVALID_MANIFEST',
      `Manifest provenance view order mismatch at index ${index}.`,
    );
    if (view.presentationProfile !== undefined) {
      requireBundle(
        entry.presentationProfile === view.presentationProfile,
        'INVALID_MANIFEST',
        `Manifest provenance presentationProfile for view "${view.id}" must match the chain view.`,
      );
    } else {
      requireBundle(
        !Object.hasOwn(entry, 'presentationProfile'),
        'INVALID_MANIFEST',
        `Manifest provenance for unprofiled view "${view.id}" cannot declare presentationProfile.`,
      );
    }
  }
}

export function createBuildProvenance(route, tools, chain) {
  exactKeys(tools, ['locusMap', 'locusDraw'], 'Build provenance tools');
  record(chain, 'Build provenance chain');
  checkPlainArray(chain.views, 'Build provenance chain views');
  requireBundle(
    chain.views.length >= 1 && chain.views.length <= 32,
    'INVALID_MANIFEST',
    'Build provenance requires a chain with 1 to 32 views.',
  );
  const views = chain.views.map(view => {
    record(view, 'Build provenance chain view');
    return {
      viewId: view.id,
      ...(view.presentationProfile !== undefined ? { presentationProfile: view.presentationProfile } : {}),
    };
  });
  const candidate = {
    schemaVersion: PROVENANCE_SCHEMA_VERSION,
    route,
    tools: {
      locusMap: tools.locusMap,
      locusDraw: tools.locusDraw,
    },
    views,
  };
  validateBundleProvenanceAgainstChain(candidate, chain);
  return deepFreeze(candidate);
}
