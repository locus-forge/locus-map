import { TASK_CARD_PROFILE } from '../contract/diagramPresentation.js';
import { isLinkedMarkdown } from '../contract/readingMaterials.js';
import { isPortablePath } from '../contract/safety.js';

export const INSPECTOR_MODES = Object.freeze(['either', 'note', 'document', 'dedicated']);

export const INSPECTOR_POLICY_CODES = Object.freeze([
  'INSPECTOR_MIXED_DESCRIPTION',
  'INSPECTOR_MARKDOWN_DISALLOWED',
  'INSPECTOR_NOTE_DISALLOWED',
  'INSPECTOR_MARKDOWN_MISSING',
  'INSPECTOR_MARKDOWN_LOCATION',
]);

const DISALLOWED_MARKDOWN_SEGMENTS = new Set([
  'archive', 'artifacts', 'builds', 'drafts', 'helpers',
  'preflight', 'source', 'viewer-check', '__pycache__', 'node_modules',
]);

/** System/lifecycle folders where Inspector Markdown descriptions must not be authored. */
export const isDisallowedMarkdownSegment = segment => typeof segment === 'string'
  && (DISALLOWED_MARKDOWN_SEGMENTS.has(segment.toLowerCase()) || /^build-\d+$/iu.test(segment));

export function isMarkdownMaterial(file) {
  return Boolean(file && (file.kind === 'markdown' || isLinkedMarkdown(file)));
}

/** Translate deprecated `allow_note` / `markdown` settings to canonical `inspector.mode`. */
export function legacyKeysToInspectorMode({ allowNote = true, markdown = 'optional' } = {}) {
  if (markdown === 'dedicated') return 'dedicated';
  if (markdown === 'required' || allowNote === false) return 'document';
  return 'either';
}

/** Resolve canonical `inspector.mode` from either `{ mode }` or legacy `{ allow_note, markdown }`. */
export function resolveInspectorPolicyMode(inspectorPolicy = {}) {
  if (typeof inspectorPolicy?.mode === 'string' && INSPECTOR_MODES.includes(inspectorPolicy.mode)) {
    return inspectorPolicy.mode;
  }
  const markdown = inspectorPolicy?.effectiveMarkdown ?? inspectorPolicy?.markdown ?? 'optional';
  const allowNote = inspectorPolicy?.allow_note ?? true;
  return legacyKeysToInspectorMode({ allowNote, markdown });
}

function topicRelativeMarkdownPath(file, topicSourcePrefix) {
  if (file?.kind === 'markdown' && typeof file.name === 'string') return file.name;
  if (!isLinkedMarkdown(file) || typeof topicSourcePrefix !== 'string') return null;
  if (topicSourcePrefix === '') return file.sourcePath;
  const prefix = `${topicSourcePrefix}/`;
  return file.sourcePath.startsWith(prefix) ? file.sourcePath.slice(prefix.length) : null;
}

function matchesDedicatedLocation(relativePath, markdownDir) {
  if (typeof relativePath !== 'string' || !isPortablePath(relativePath)) return false;
  const segments = relativePath.split('/');
  if (segments.some(segment => !segment || segment.startsWith('.'))) return false;
  if (segments.slice(0, -1).some(isDisallowedMarkdownSegment)) return false;
  return markdownDir === '.' || relativePath.startsWith(`${markdownDir}/`);
}

/**
 * Capture which nodes explicitly authored an inline note before compilation collapses
 * card `details` and `body` (responsibility) into a single `model.node.body` string.
 */
export function captureAuthoredNoteNodeIds(source, { isDrawScene = false } = {}) {
  const ids = new Set();
  const nodes = Array.isArray(source?.nodes)
    ? source.nodes
    : (Array.isArray(source?.participants) ? source.participants : []);
  for (const node of nodes) {
    if (!node || typeof node.id !== 'string') continue;
    const hasDetails = typeof node.details === 'string' && node.details.trim().length > 0;
    const hasBody = isDrawScene && typeof node.body === 'string' && node.body.trim().length > 0;
    if (hasDetails || hasBody) ids.add(node.id);
  }
  return ids;
}

function policyCheck(code, ids) {
  return {
    code,
    severity: 'warning',
    passed: ids.length === 0,
    ids,
    value: ids.length,
    limit: 0,
  };
}

/**
 * Pure node-scoped evaluator for effective Inspector description policy.
 * Governs internal semantic nodes only; excludes relations, external nodes, and task cards.
 */
export function evaluateInspectorPolicy({ model, authoredNoteNodeIds = new Set(), inspectorPolicy, topicSourcePrefix } = {}) {
  if (!inspectorPolicy || !model || model.presentationProfile === TASK_CARD_PROFILE) return [];
  const mode = resolveInspectorPolicyMode(inspectorPolicy);
  const markdownDir = inspectorPolicy.markdown_dir ?? 'materials';
  const authoredSet = authoredNoteNodeIds instanceof Set
    ? authoredNoteNodeIds
    : new Set(authoredNoteNodeIds);
  const governedNodes = (Array.isArray(model.nodes) ? model.nodes : [])
    .filter(node => node.technical?.external !== true);
  const own = (record, id) => (record && Object.hasOwn(record, id) ? record[id] : undefined);
  const itemIdsOf = id => {
    const list = own(model.reading?.items, id);
    return Array.isArray(list) ? list : [];
  };
  const itemFilesOf = id => itemIdsOf(id)
    .map(fileId => own(model.reading?.files, fileId))
    .filter(Boolean);
  const primaryFileOf = id => {
    const [firstId] = itemIdsOf(id);
    return firstId !== undefined ? own(model.reading?.files, firstId) ?? null : null;
  };
  const hasMarkdownMaterial = id => itemFilesOf(id).some(isMarkdownMaterial);
  const checks = [];

  if (mode === 'either') {
    const mixed = governedNodes
      .filter(node => authoredSet.has(node.id) && hasMarkdownMaterial(node.id))
      .map(node => node.id);
    checks.push(policyCheck('INSPECTOR_MIXED_DESCRIPTION', mixed));
    return checks;
  }

  if (mode === 'note') {
    const disallowedMarkdown = governedNodes
      .filter(node => hasMarkdownMaterial(node.id))
      .map(node => node.id);
    checks.push(policyCheck('INSPECTOR_MARKDOWN_DISALLOWED', disallowedMarkdown));
    return checks;
  }

  if (mode === 'document' || mode === 'dedicated') {
    const disallowedNote = governedNodes.filter(node => authoredSet.has(node.id)).map(node => node.id);
    checks.push({
      ...policyCheck('INSPECTOR_NOTE_DISALLOWED', disallowedNote),
      mode,
    });

    const missing = governedNodes
      .filter(node => !isMarkdownMaterial(primaryFileOf(node.id)))
      .map(node => node.id);
    checks.push({
      ...policyCheck('INSPECTOR_MARKDOWN_MISSING', missing),
      mode,
    });

    if (mode === 'dedicated') {
      const missingSet = new Set(missing);
      const wrongLocation = governedNodes
        .filter(node => !missingSet.has(node.id))
        .filter(node => {
          const relativePath = topicRelativeMarkdownPath(primaryFileOf(node.id), topicSourcePrefix);
          return !matchesDedicatedLocation(relativePath, markdownDir);
        })
        .map(node => node.id);
      checks.push({
        ...policyCheck('INSPECTOR_MARKDOWN_LOCATION', wrongLocation),
        markdownDir,
      });
    }
  }

  return checks;
}

const POLICY_MESSAGES = {
  INSPECTOR_MIXED_DESCRIPTION: ids => `Node mixes inline Inspector details with a Markdown material (mode = "either") on node(s): ${ids}. `
    + 'Keep one text owner per element: either inline details (with no .md in materials) or a primary Markdown file in materials[0] without details.',
  INSPECTOR_MARKDOWN_DISALLOWED: ids => `Markdown materials are disallowed by settings.toml (mode = "note") on node(s): ${ids}. `
    + 'Keep node descriptions in inline details instead of attaching .md files.',
  INSPECTOR_NOTE_DISALLOWED: (ids, row) => `Inline Inspector note is disallowed by settings.toml (mode = "${row.mode ?? 'document'}") on node(s): ${ids}. `
    + 'Move the description into materials[0] Markdown or remove the explicit details field.',
  INSPECTOR_MARKDOWN_MISSING: (ids, row) => `Primary Markdown description is required by settings.toml (mode = "${row.mode ?? 'document'}") on node(s): ${ids}. `
    + 'Assign a qualifying Markdown file as materials[0] (either a relevant existing repo doc via { sourcePath } or a topic-local .md file).',
  INSPECTOR_MARKDOWN_LOCATION: (ids, row) => {
    const dir = row.markdownDir ?? 'materials';
    const target = dir === '.'
      ? 'inside this topic folder (outside reserved lifecycle folders)'
      : `under "${dir}/"`;
    return `Primary Markdown must be a topic-local Markdown file ${target} (mode = "dedicated") on node(s): ${ids}.`;
  },
};

/** Promote failing INSPECTOR_* policy checks to warning diagnostics for stderr and CLI results. */
export function inspectorPolicyWarnings(checks) {
  return checks
    .filter(row => Object.hasOwn(POLICY_MESSAGES, row.code) && !row.passed)
    .map(row => {
      const ids = row.ids?.length ? row.ids.join(', ') : 'unknown';
      return {
        code: row.code,
        severity: 'warning',
        path: row.ids?.length === 1 ? `/nodes/${row.ids[0]}` : '/nodes',
        ids: row.ids ?? [],
        message: POLICY_MESSAGES[row.code](ids, row),
      };
    });
}
