import { BundleError, exactKeys, record, requireBundle } from '../bundle/safety.js';
import { DIAGRAM_TYPE_MAX_LENGTH, isValidDiagramType } from './diagramType.js';
import { ALL_PRESENTATION_PROFILES } from './presentationProfile.js';
import { deepFreeze, isPlainText, isReservedKey } from './safety.js';

export { DIAGRAM_TYPE_MAX_LENGTH, isValidDiagramType };
export const PROVENANCE_SCHEMA_VERSION = 1;
export const PROVENANCE_ROUTES = Object.freeze(['source', 'research']);
export const PROVENANCE_STYLES = Object.freeze(['default', 'handwritten']);
export const PROVENANCE_HANDWRITTEN_FILLS = Object.freeze(['solid', 'hachure']);

const OPTIONAL_VIEW_KEYS = Object.freeze([
  'presentationProfile',
  'requestedProfile',
  'diagramType',
  'style',
  'handwrittenCardFill',
]);
const VIEW_OPTION_KEYS = Object.freeze(['diagramType', 'requestedProfile', 'style', 'handwrittenCardFill']);
const BUILD_OPTION_KEYS = Object.freeze(['views', 'style', 'handwrittenCardFill']);

const EXACT_VERSION_PATTERN = /^(\d+\.\d+\.\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/u;

export function isValidRequestedProfile(value) {
  return typeof value === 'string'
    && value.length >= 1
    && value.length <= 64
    && value.trim() === value
    && isPlainText(value)
    && !isReservedKey(value);
}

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
    const presentOptional = OPTIONAL_VIEW_KEYS.filter(key => Object.hasOwn(entry, key));
    exactKeys(entry, ['viewId', ...presentOptional], 'Manifest provenance view');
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
    if (Object.hasOwn(entry, 'requestedProfile')) {
      requireBundle(
        isValidRequestedProfile(entry.requestedProfile),
        'INVALID_MANIFEST',
        `Manifest provenance requestedProfile "${String(entry.requestedProfile)}" is not valid.`,
      );
    }
    if (Object.hasOwn(entry, 'diagramType')) {
      requireBundle(
        isValidDiagramType(entry.diagramType),
        'INVALID_MANIFEST',
        `Manifest provenance diagramType "${String(entry.diagramType)}" is not valid.`,
      );
    }
    if (Object.hasOwn(entry, 'style')) {
      requireBundle(
        PROVENANCE_STYLES.includes(entry.style),
        'INVALID_MANIFEST',
        `Manifest provenance style must be one of: ${PROVENANCE_STYLES.join(', ')}.`,
      );
    }
    if (Object.hasOwn(entry, 'handwrittenCardFill')) {
      requireBundle(
        entry.style === 'handwritten' && PROVENANCE_HANDWRITTEN_FILLS.includes(entry.handwrittenCardFill),
        'INVALID_MANIFEST',
        `Manifest provenance handwrittenCardFill requires style "handwritten" and must be one of: ${PROVENANCE_HANDWRITTEN_FILLS.join(', ')}.`,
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

function parseViewOptions(viewsOption, chainViewIds) {
  const byId = new Map();
  if (viewsOption === undefined) return byId;
  if (Array.isArray(viewsOption)) {
    checkPlainArray(viewsOption, 'Build provenance view options');
    for (const item of viewsOption) {
      record(item, 'Build provenance view option');
      const present = VIEW_OPTION_KEYS.filter(key => Object.hasOwn(item, key));
      exactKeys(item, ['viewId', ...present], 'Build provenance view option');
      requireBundle(
        typeof item.viewId === 'string' && item.viewId.length >= 1 && item.viewId.length <= 128 && !isReservedKey(item.viewId),
        'INVALID_MANIFEST',
        'Build provenance view option viewId must be a non-empty string of at most 128 characters.',
      );
      requireBundle(
        !byId.has(item.viewId),
        'INVALID_MANIFEST',
        `Duplicate build provenance view option "${item.viewId}".`,
      );
      requireBundle(
        chainViewIds.has(item.viewId),
        'INVALID_MANIFEST',
        `Unknown build provenance viewId "${item.viewId}".`,
      );
      byId.set(item.viewId, item);
    }
    return byId;
  }
  record(viewsOption, 'Build provenance view options');
  for (const [viewId, item] of Object.entries(viewsOption)) {
    requireBundle(
      chainViewIds.has(viewId),
      'INVALID_MANIFEST',
      `Unknown build provenance viewId "${viewId}".`,
    );
    record(item, 'Build provenance view option');
    const present = VIEW_OPTION_KEYS.filter(key => Object.hasOwn(item, key));
    exactKeys(item, present, 'Build provenance view option');
    byId.set(viewId, item);
  }
  return byId;
}

export function createBuildProvenance(route, tools, chain, options = {}) {
  exactKeys(tools, ['locusMap', 'locusDraw'], 'Build provenance tools');
  record(chain, 'Build provenance chain');
  checkPlainArray(chain.views, 'Build provenance chain views');
  requireBundle(
    chain.views.length >= 1 && chain.views.length <= 32,
    'INVALID_MANIFEST',
    'Build provenance requires a chain with 1 to 32 views.',
  );
  record(options, 'Build provenance options');
  const presentOptionKeys = BUILD_OPTION_KEYS.filter(key => Object.hasOwn(options, key));
  exactKeys(options, presentOptionKeys, 'Build provenance options');

  const chainViews = chain.views.map(view => {
    record(view, 'Build provenance chain view');
    return view;
  });
  const chainViewIds = new Set(chainViews.map(view => view.id));
  const viewOptionsById = parseViewOptions(options.views, chainViewIds);
  const defaultStyle = options.style;
  const defaultFill = options.handwrittenCardFill;

  const views = chainViews.map(view => {
    const perView = viewOptionsById.get(view.id);
    const requestedProfile = perView && Object.hasOwn(perView, 'requestedProfile') ? perView.requestedProfile : undefined;
    const diagramType = perView && Object.hasOwn(perView, 'diagramType') ? perView.diagramType : undefined;
    const effectiveStyle = perView && Object.hasOwn(perView, 'style') && perView.style !== undefined
      ? perView.style
      : defaultStyle;
    const effectiveFill = perView && Object.hasOwn(perView, 'handwrittenCardFill') && perView.handwrittenCardFill !== undefined
      ? perView.handwrittenCardFill
      : (perView && Object.hasOwn(perView, 'style') && perView.style !== undefined && perView.style !== 'handwritten'
        ? undefined
        : defaultFill);
    return {
      viewId: view.id,
      ...(view.presentationProfile !== undefined ? { presentationProfile: view.presentationProfile } : {}),
      ...(requestedProfile !== undefined && requestedProfile !== view.presentationProfile ? { requestedProfile } : {}),
      ...(diagramType !== undefined ? { diagramType } : {}),
      ...(effectiveStyle !== undefined ? { style: effectiveStyle } : {}),
      ...(effectiveFill !== undefined ? { handwrittenCardFill: effectiveFill } : {}),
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
