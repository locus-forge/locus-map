import { TASK_CARD_PROFILE } from '../contract/diagramPresentation.js';
import { isLinkedMarkdown } from '../contract/readingMaterials.js';

export const INSPECTOR_POLICY_CODES = Object.freeze([
  'INSPECTOR_NOTE_DISALLOWED',
  'INSPECTOR_MARKDOWN_MISSING',
  'INSPECTOR_MARKDOWN_LOCATION',
]);

/**
 * Capture which nodes explicitly authored an inline note before compilation collapses
 * card `details` and `body` (responsibility) into a single `model.node.body` string.
 */
export function captureAuthoredNoteNodeIds(source, { isDrawScene = false } = {}) {
  const ids = new Set();
  const nodes = Array.isArray(source?.nodes) ? source.nodes : [];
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
export function evaluateInspectorPolicy({ model, authoredNoteNodeIds = new Set(), inspectorPolicy } = {}) {
  if (!inspectorPolicy || !model || model.presentationProfile === TASK_CARD_PROFILE) return [];
  const allowNote = inspectorPolicy.allow_note ?? true;
  const markdown = inspectorPolicy.markdown ?? 'optional';
  const markdownDir = inspectorPolicy.markdown_dir ?? 'materials';
  const effectiveMarkdown = inspectorPolicy.effectiveMarkdown
    ?? (!allowNote && markdown === 'optional' ? 'required' : markdown);
  const authoredSet = authoredNoteNodeIds instanceof Set
    ? authoredNoteNodeIds
    : new Set(authoredNoteNodeIds);
  const governedNodes = (Array.isArray(model.nodes) ? model.nodes : [])
    .filter(node => node.technical?.external !== true);
  const primaryFileOf = id => {
    const firstId = model.reading?.items?.[id]?.[0];
    return firstId !== undefined ? model.reading?.files?.[firstId] ?? null : null;
  };
  const checks = [];

  if (!allowNote) {
    const disallowed = governedNodes.filter(node => authoredSet.has(node.id)).map(node => node.id);
    checks.push(policyCheck('INSPECTOR_NOTE_DISALLOWED', disallowed));
  }

  if (effectiveMarkdown === 'required' || effectiveMarkdown === 'dedicated') {
    const missing = governedNodes
      .filter(node => {
        const file = primaryFileOf(node.id);
        return !(file && (file.kind === 'markdown' || isLinkedMarkdown(file)));
      })
      .map(node => node.id);
    checks.push(policyCheck('INSPECTOR_MARKDOWN_MISSING', missing));

    if (effectiveMarkdown === 'dedicated') {
      const missingSet = new Set(missing);
      const prefix = `${markdownDir}/`;
      const wrongLocation = governedNodes
        .filter(node => !missingSet.has(node.id))
        .filter(node => {
          const file = primaryFileOf(node.id);
          return !(file?.kind === 'markdown' && typeof file.name === 'string' && file.name.startsWith(prefix));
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
  INSPECTOR_NOTE_DISALLOWED: ids => `Inline Inspector note is disallowed by settings.toml (allow_note = false) on node(s): ${ids}. `
    + 'Move the description into a Markdown file in materials or remove the explicit details field.',
  INSPECTOR_MARKDOWN_MISSING: ids => `Primary Markdown description is required by settings.toml on node(s): ${ids}. `
    + 'Assign a qualifying Markdown file as materials[0] (either a relevant existing repo doc via { sourcePath } or a topic-local .md file).',
  INSPECTOR_MARKDOWN_LOCATION: (ids, row) => `Primary Markdown must be a packaged topic-local .md file under "${row.markdownDir ?? 'materials'}/" `
    + `(markdown = "dedicated") on node(s): ${ids}.`,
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
