/** Pure shared Node/Pi policy for C4 visual-contract checks and technology-line hygiene. */
export const C4_VISUAL_CONTRACT_FIELDS = ['notation', 'referenceProfile', 'roleShapes', 'cardFieldOrder', 'boundaryCorners', 'connectorRouting'];

const ASCII_UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const ASCII_LOWER = 'abcdefghijklmnopqrstuvwxyz';
const ASCII_DIGITS = '0123456789';
const ASCII_ALNUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const PATH_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789._-';
const LOWER_PATH_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789._-';
const TOKEN_DELIMITERS = ' \t\r\n\u00a0,;()[]{}"\'<>`';
const NORMALIZE_SEPARATORS = ' \t\r\n\u00a0_';
const TRAILING_PUNCT = '.:!?';

const KNOWN_PROTOCOL_SEGMENTS = [
  'http', 'https', 'tls', 'ssl', 'mtls', 'tcp', 'udp', 'ip', 'dns', 'grpc', 'rest', 'soap', 'rpc',
  'json', 'xml', 'sse', 'ws', 'wss', 'amqp', 'mqtt', 'stomp', 'kafka', 'sql', 'graphql', 'oauth',
  'oauth2', 'oidc', 'jwt', 'saml', 'ssh', 'sftp', 'ftp', 'smtp', 'imap', 'pop3', 'ldap', 'ci',
  'cd', 'ui', 'ux', 'io', 's3', 'gcs', 'ecs', 'eks', 'k8s', 'wasm', 'html', 'css', 'dom', 'svg',
  'png', 'pdf',
];

const KNOWN_JS_FRAMEWORK_TECH = [
  'node.js', 'next.js', 'vue.js', 'nuxt.js', 'react.js', 'express.js', 'ember.js', 'backbone.js',
  'three.js', 'd3.js', 'chart.js', 'nest.js', 'fastify.js', 'astro.js', 'solid.js', 'svelte.js',
  'electron.js', 'bun.js', 'angular.js', 'alpine.js', 'preact.js', 'meteor.js', 'koa.js', 'hapi.js',
  'qwik.js', 'lit.js', 'mermaid.js', 'leaflet.js', 'handlebars.js', 'pdf.js', 'rx.js',
];

const GENERIC_JS_FILENAMES = [
  'index.js', 'main.js', 'app.js', 'server.js', 'client.js', 'worker.js', 'runner.js', 'utils.js',
  'helper.js', 'helpers.js', 'config.js', 'router.js', 'store.js', 'handler.js', 'controller.js',
  'service.js', 'model.js', 'schema.js', 'test.js', 'spec.js',
];

const SOURCE_DIR_PREFIXES = [
  'src', 'lib', 'app', 'pkg', 'cmd', 'internal', 'packages', 'scripts', 'tests', 'test', 'docs',
  'components', 'modules', 'services', 'server', 'client', 'backend', 'frontend', 'api', 'core',
  'utils', 'helpers', 'config', 'bin', 'dist', 'build',
];

const NON_JS_CODE_EXTENSIONS = [
  '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.py', '.go', '.rs', '.java', '.kt', '.rb', '.php', '.cs',
  '.cpp', '.cc', '.c', '.h', '.hpp', '.swift', '.scala', '.sh', '.bash', '.zsh', '.puml', '.sql',
  '.yaml', '.yml', '.toml',
];

const NON_JS_PATH_EXTENSIONS = [
  '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.py', '.go', '.rs', '.java', '.kt', '.rb', '.php', '.cs',
  '.cpp', '.cc', '.c', '.h', '.hpp', '.swift', '.scala', '.sh', '.bash', '.zsh', '.puml', '.sql',
  '.yaml', '.yml', '.toml', '.json', '.md', '.txt', '.css', '.scss', '.html', '.xml', '.vue', '.svelte',
];

const STANDARD_C4_NOTATIONS = [
  'c4', 'c4-context', 'c4-container', 'c4-component',
  'c4-context-diagram', 'c4-container-diagram', 'c4-component-diagram',
  'c4-system-context', 'c4-system-context-diagram', 'c4-diagram',
  'c4-reference', 'c4-reference-v1', 'standard-c4',
];
const C4_2B_NOTATIONS = ['c4-2b'];
const SCENARIO_NOTATIONS = ['scenario', 'scenario-candidate', 'scenario-candidate-v1', 'compact-b-scenario-candidate-v1'];
const ARCHIMATE_NOTATIONS = ['archimate', 'archimate-application', 'archimate-application-v1'];
const STANDARD_C4_ROLE_SHAPES = ['person', 'data-store', 'cylinder', 'store', 'boundary', 'external', 'external-system', 'software-system'];

function isDigits(value) {
  return value.length > 0 && value.split('').every(ch => ASCII_DIGITS.includes(ch));
}

function hasLowerLetter(value) {
  return value.split('').some(ch => ASCII_LOWER.includes(ch));
}

function isLowerPathSegment(value) {
  return value.length > 0 && hasLowerLetter(value) && value.split('').every(ch => LOWER_PATH_CHARS.includes(ch));
}

function hasSuffix(lower, extensions) {
  return extensions.some(ext => lower.length > ext.length && lower.endsWith(ext));
}

function isBrandJsToken(segment) {
  return segment.length >= 5
    && segment.length <= 28
    && segment.endsWith('.js')
    && ASCII_UPPER.includes(segment.at(0))
    && segment.slice(0, -3).split('').every(ch => ASCII_ALNUM.includes(ch))
    && !GENERIC_JS_FILENAMES.includes(segment.toLowerCase());
}

function isJsFrameworkToken(segment) {
  return KNOWN_JS_FRAMEWORK_TECH.includes(segment.toLowerCase()) || isBrandJsToken(segment);
}

function stripLineAnchor(rawToken) {
  const parts = rawToken.split('#');
  if (parts.length < 2) return rawToken;
  const anchor = parts.at(-1).toLowerCase();
  const isLineRange = anchor.startsWith('l')
    && anchor.slice(1).split('-').every(part => isDigits(part.startsWith('l') ? part.slice(1) : part));
  return isLineRange ? parts.slice(0, -1).join('#') : rawToken;
}

function isVersionSegment(value) {
  return value.length > 0 && ASCII_DIGITS.includes(value.at(0)) && value.split('').every(ch => ASCII_DIGITS.includes(ch) || ch === '.');
}

function isKnownProtocolOrVersion(value) {
  return isVersionSegment(value) || KNOWN_PROTOCOL_SEGMENTS.includes(value.toLowerCase());
}

function stripOneTrailingPunct(text) {
  return text.length > 0 && TRAILING_PUNCT.includes(text.at(-1)) ? text.slice(0, -1) : text;
}

function stripTrailingPunct(text) {
  return stripOneTrailingPunct(stripOneTrailingPunct(stripOneTrailingPunct(text)));
}

function stripColonLocation(text) {
  const index = text.indexOf(':');
  if (index <= 0) return text;
  const after = text.slice(index + 1);
  return after.length > 0 && ASCII_DIGITS.includes(after.at(0)) ? text.slice(0, index) : text;
}

function stripLocationSuffix(rawToken) {
  return stripTrailingPunct(stripColonLocation(stripLineAnchor(stripTrailingPunct(rawToken))));
}

export function normalizeVisualContractToken(value) {
  if (typeof value !== 'string') return '';
  return value
    .split('')
    .map(ch => NORMALIZE_SEPARATORS.includes(ch) ? '-' : ch)
    .join('')
    .split('-')
    .filter(part => part !== '')
    .join('-')
    .toLowerCase();
}

function isPathLeakToken(rawToken) {
  const cleaned = stripTrailingPunct(rawToken);
  const token = stripLocationSuffix(rawToken);
  const hadSourceLocation = token !== cleaned;
  if (!token) return false;
  if (
    token.startsWith('./')
    || token.startsWith('../')
    || token.includes('\\')
    || (token.startsWith('/') && token.length > 1 && PATH_CHARS.includes(token.at(1)))
  ) {
    return true;
  }
  if (token !== '/' && token.includes('/')) {
    const segments = token.split('/');
    if (segments.some(seg => seg === '')) return true;
    if (hadSourceLocation) return true;
    if (
      SOURCE_DIR_PREFIXES.includes(segments.at(0))
      && (isLowerPathSegment(segments.at(1)) || isVersionSegment(segments.at(1)))
    ) {
      return true;
    }
    if (segments.some(seg => hasSuffix(seg.toLowerCase(), NON_JS_PATH_EXTENSIONS))) return true;
    if (segments.some(seg => seg.toLowerCase().endsWith('.js'))) {
      const validJsCombo = !SOURCE_DIR_PREFIXES.includes(segments.at(0)) && segments.every(seg => (
        isJsFrameworkToken(seg)
        || isKnownProtocolOrVersion(seg)
        || (
          !seg.toLowerCase().endsWith('.js')
          && !SOURCE_DIR_PREFIXES.includes(seg.toLowerCase())
          && !seg.includes('.')
          && ASCII_UPPER.includes(seg.at(0))
        )
      ));
      return !validJsCombo;
    }
    if (segments.length >= 3) {
      return segments.some(seg => (
        !isKnownProtocolOrVersion(seg)
        && (isLowerPathSegment(seg) || SOURCE_DIR_PREFIXES.includes(seg.toLowerCase()))
      ));
    }
  }
  if (hasSuffix(token.toLowerCase(), NON_JS_CODE_EXTENSIONS)) return true;
  if (token.toLowerCase().endsWith('.js')) return !isJsFrameworkToken(token);
  return false;
}

/** Detect implementation file or module paths leaked into a C4 technology line. */
export function hasTechnologyPathLeak(value) {
  if (typeof value !== 'string' || !value.trim()) return false;
  return value
    .split('')
    .map(ch => TOKEN_DELIMITERS.includes(ch) ? ' ' : ch)
    .join('')
    .split(' ')
    .filter(part => part !== '')
    .some(token => isPathLeakToken(token));
}

function canonicalCardField(entry) {
  const token = normalizeVisualContractToken(entry);
  if (['type', 'tag', 'stereotype', 'role', 'eyebrow'].includes(token)) return 'type';
  if (['name', 'title', 'label'].includes(token)) return 'name';
  if (['technology', 'tech'].includes(token)) return 'technology';
  if (['responsibility', 'description', 'summary'].includes(token)) return 'responsibility';
  return token;
}

export function requiresStandardC4CardOrder(cardFieldOrder) {
  if (!Array.isArray(cardFieldOrder)) return false;
  const normalized = cardFieldOrder.map(entry => canonicalCardField(entry));
  if (normalized.includes('technology')) return true;
  const typeIndex = normalized.indexOf('type');
  const nameIndex = normalized.indexOf('name');
  return typeIndex >= 0 && nameIndex >= 0 && typeIndex < nameIndex;
}

export function isStandardC4Contract(visualContract) {
  if (visualContract === null || typeof visualContract !== 'object' || Array.isArray(visualContract)) return false;
  if (visualContract.referenceProfile === 'c4-reference-v1') return true;
  if (typeof visualContract.notation === 'string' && STANDARD_C4_NOTATIONS.includes(normalizeVisualContractToken(visualContract.notation))) {
    return true;
  }
  if (Array.isArray(visualContract.roleShapes) && visualContract.roleShapes.some(shape => typeof shape === 'string' && STANDARD_C4_ROLE_SHAPES.includes(normalizeVisualContractToken(shape)))) {
    return true;
  }
  return requiresStandardC4CardOrder(visualContract.cardFieldOrder);
}

function profileVisualSpec(profile) {
  if (profile === 'c4-reference-v1') {
    return {
      shapes: ['person', 'data-store', 'cylinder', 'store', 'boundary', 'external', 'external-system', 'software-system', 'container', 'component', 'artifact', 'card', 'rectangle'],
      fieldOrder: ['type', 'name', 'technology', 'responsibility'],
    };
  }
  if (profile === 'c4-2b') {
    return {
      shapes: ['card', 'rectangle', 'decision', 'hexagon', 'component', 'container'],
      fieldOrder: ['name', 'type', 'responsibility'],
    };
  }
  if (profile === 'compact-b-scenario-candidate-v1') {
    return {
      shapes: ['card', 'rectangle', 'decision', 'hexagon', 'action', 'artifact', 'store', 'service', 'outcome'],
      fieldOrder: ['name', 'responsibility', 'type'],
    };
  }
  if (profile === 'archimate-application-v1') {
    return {
      shapes: ['application-component', 'application-process', 'data-object', 'card', 'rectangle'],
      fieldOrder: ['name', 'type', 'responsibility'],
    };
  }
  return null;
}

function matchesProfileCardOrder(cardFieldOrder, allowedOrder) {
  if (cardFieldOrder === undefined) return true;
  if (!Array.isArray(cardFieldOrder) || cardFieldOrder.length === 0) return false;
  return cardFieldOrder.map(entry => canonicalCardField(entry)).every((slot, index, slots) => (
    allowedOrder.includes(slot)
    && (index === 0 || allowedOrder.indexOf(slot) > allowedOrder.indexOf(slots.at(index - 1)))
  ));
}

function notationMismatchReasons(notation, profile) {
  const normalized = normalizeVisualContractToken(notation);
  if (ARCHIMATE_NOTATIONS.includes(normalized)) {
    return profile === 'archimate-application-v1'
      ? []
      : [{ code: 'VISUAL_CONTRACT_MISMATCH', subpath: '/notation', message: `Notation "${notation}" requires "archimate-application-v1" instead of "${profile}".` }];
  }
  if (SCENARIO_NOTATIONS.includes(normalized)) {
    return profile === 'compact-b-scenario-candidate-v1'
      ? []
      : [{ code: 'VISUAL_CONTRACT_MISMATCH', subpath: '/notation', message: `Notation "${notation}" requires "compact-b-scenario-candidate-v1" instead of "${profile}".` }];
  }
  if (C4_2B_NOTATIONS.includes(normalized)) {
    return profile === 'c4-2b'
      ? []
      : [{ code: 'VISUAL_CONTRACT_MISMATCH', subpath: '/notation', message: `Notation "${notation}" requires "c4-2b" instead of "${profile}".` }];
  }
  if (STANDARD_C4_NOTATIONS.includes(normalized)) {
    return profile === 'c4-reference-v1'
      ? []
      : [{ code: 'VISUAL_CONTRACT_MISMATCH', subpath: '/notation', message: `Standard C4 notation "${notation}" requires "c4-reference-v1" instead of "${profile}".` }];
  }
  return [{ code: 'VISUAL_CONTRACT_MISMATCH', subpath: '/notation', message: `Notation "${notation}" is unsupported on the research route; use --source / Locus Draw visual selection.` }];
}

export function visualContractProfileReasons(effective, profile) {
  if (effective === null || typeof effective !== 'object' || Array.isArray(effective)) return [];
  const spec = profileVisualSpec(profile);
  const refReasons = typeof effective.referenceProfile === 'string' && effective.referenceProfile !== profile
    ? [{ code: 'VISUAL_CONTRACT_MISMATCH', subpath: '/referenceProfile', message: `Requested reference profile "${effective.referenceProfile}" does not match selected profile "${profile}".` }]
    : [];
  const notationReasons = typeof effective.notation === 'string' && effective.notation.trim()
    ? notationMismatchReasons(effective.notation, profile)
    : [];
  const shapeReasons = Array.isArray(effective.roleShapes) && spec !== null
    && effective.roleShapes.some(shape => !spec.shapes.includes(normalizeVisualContractToken(shape)))
    ? [{ code: 'VISUAL_CONTRACT_MISMATCH', subpath: '/roleShapes', message: `Requested role shapes [${effective.roleShapes.join(', ')}] are not supported by "${profile}".` }]
    : [];
  const orderReasons = effective.cardFieldOrder !== undefined && (spec === null || !matchesProfileCardOrder(effective.cardFieldOrder, spec.fieldOrder))
    ? [{ code: 'VISUAL_CONTRACT_MISMATCH', subpath: '/cardFieldOrder', message: `Requested card field order [${Array.isArray(effective.cardFieldOrder) ? effective.cardFieldOrder.join(', ') : 'invalid'}] cannot be rendered by "${profile}".` }]
    : [];
  const overrideReasons = (effective.boundaryCorners !== undefined || effective.connectorRouting !== undefined) && profile !== 'c4-reference-v1'
    ? [{
      code: 'VISUAL_CONTRACT_MISMATCH',
      subpath: effective.boundaryCorners !== undefined ? '/boundaryCorners' : '/connectorRouting',
      message: `Boundary corner and connector routing overrides require "c4-reference-v1" instead of "${profile}".`,
    }]
    : [];
  return refReasons.concat(notationReasons, shapeReasons, orderReasons, overrideReasons);
}

export function isVisualContractSatisfiableOnResearch(vc, admittedProfiles) {
  if (!Array.isArray(admittedProfiles) || !admittedProfiles.length) return false;
  return admittedProfiles.some(profile => visualContractProfileReasons(vc, profile).length === 0);
}

export function hasVisualContractRequirement(effective) {
  return effective !== null
    && typeof effective === 'object'
    && !Array.isArray(effective)
    && C4_VISUAL_CONTRACT_FIELDS.some(key => effective[key] !== undefined);
}

function pickVisualContractField(requestContract, viewContract, key) {
  const hasReq = requestContract !== null && typeof requestContract === 'object' && !Array.isArray(requestContract);
  const hasView = viewContract !== null && typeof viewContract === 'object' && !Array.isArray(viewContract);
  return hasView && Object.hasOwn(viewContract, key) && viewContract[key] !== undefined
    ? viewContract[key]
    : (hasReq && Object.hasOwn(requestContract, key) ? requestContract[key] : undefined);
}

export function mergeVisualContracts(requestContract, viewContract) {
  const hasReq = requestContract !== null && typeof requestContract === 'object' && !Array.isArray(requestContract);
  const hasView = viewContract !== null && typeof viewContract === 'object' && !Array.isArray(viewContract);
  if (!hasReq && !hasView) return undefined;
  return {
    notation: pickVisualContractField(requestContract, viewContract, 'notation'),
    referenceProfile: pickVisualContractField(requestContract, viewContract, 'referenceProfile'),
    roleShapes: pickVisualContractField(requestContract, viewContract, 'roleShapes'),
    cardFieldOrder: pickVisualContractField(requestContract, viewContract, 'cardFieldOrder'),
    boundaryCorners: pickVisualContractField(requestContract, viewContract, 'boundaryCorners'),
    connectorRouting: pickVisualContractField(requestContract, viewContract, 'connectorRouting'),
  };
}
