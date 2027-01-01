import { supportsDecision } from '@locus-forge/locus-draw/source';
import { isLinkedMarkdown, isReadingFragment, validateReadingMaterials } from './readingMaterials.js';
import { isAdrStableId, validateNodeAdrs, validateNodeCoverage } from './adrs.js';
import { archimateModelDiagnostics } from './archimateNotation.js';
import { ALL_PRESENTATION_PROFILES, SCENARIO_PROFILE, isDrawSceneProfile, scenarioRoleDiagnostics } from './presentationProfile.js';
import { LIMITS, isPlainText, isPortablePath, isReservedKey, isSafeUrl, pointer } from './safety.js';
import {
  C4_TYPES,
  PRESENTATION_VERSION,
  RETIRED_PRESENTATION_VERSION,
  c4RoleConflict,
  isDecisionNode,
} from './c4Presentation.js';
import { validateLayoutHints } from './layoutHints.js';
import { validateLayoutAreas } from './layoutAreas.js';
import { parseRelationshipBody } from './relationshipBody.js';
import { isMarkdownText } from '@locus-forge/locus-draw/source';
import { citationDiagnostics } from './citations.js';
import { validatePage } from './page.js';
import { validatePlantuml } from './plantuml.js';
import {
  DIAGRAM_CARD_PRESENTATION,
  isDiagramPresentationProfile,
  validateDiagramPresentation,
} from './diagramPresentation.js';

export const STATUSES = Object.freeze(['current', 'proposed', 'unknown']);
export const LAYOUT_FAMILIES = Object.freeze(['semantic', 'component', 'sequence', 'decision']);
export const EDGE_KINDS = Object.freeze(['data', 'call', 'dependency', 'flow', 'sequence', 'contains', 'decision']);
export const SEQUENCE_MESSAGE_KINDS = Object.freeze(['call', 'return', 'async']);
export const FRESHNESS_STATUSES = Object.freeze(['unchanged', 'changed', 'unavailable', 'unknown']);
const commitPattern = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/;
const hashPattern = /^(?:git-sha1:[a-f0-9]{40}|git-sha256:[a-f0-9]{64}|sha256:[a-f0-9]{64})$/;
const has = (value, key) => Object.hasOwn(value, key);
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// Small, explicit validators keep field policy here, independent of rendering.
export function checkModel(model, report) {
  const at = pointer;
  function object(value, path, required, optional = []) {
    if (!isRecord(value)) {
      report('INVALID_TYPE', path, 'Expected a JSON object.');
      return false;
    }
    for (const key of required) if (!has(value, key)) report('REQUIRED_FIELD', at(path, key), 'Required field is missing.');
    for (const key of Object.keys(value)) if (![...required, ...optional].includes(key)) report('UNKNOWN_FIELD', at(path, key), 'Field is not supported by schema version 1.');
    return true;
  }
  function text(value, path, maximum = 1_024, allowEmpty = false) {
    if (typeof value !== 'string') return report('INVALID_TYPE', path, 'Expected a string.');
    if ((!allowEmpty && !value.trim()) || value.length > maximum) report('OUT_OF_RANGE', path, `Text must contain ${allowEmpty ? '0' : '1'}–${maximum} characters.`);
    if (!isPlainText(value)) report('INVALID_TEXT', path, 'Use plain text without HTML markup or control characters.');
  }
  function id(value, path) {
    if (typeof value !== 'string' || value.length > 128 || !/^[A-Za-z0-9][A-Za-z0-9._:-]*$/.test(value) || isReservedKey(value)) report('INVALID_ID', path, 'Expected a stable identifier of 1–128 letters, digits, dots, underscores, colons or hyphens.');
  }
  function oneOf(value, path, values) {
    if (!values.includes(value)) report('INVALID_VALUE', path, `Expected one of: ${values.join(', ')}.`);
  }
  function integer(value, path, min, max) {
    if (!Number.isInteger(value) || value < min || value > max) report('OUT_OF_RANGE', path, `Expected an integer from ${min} to ${max}.`);
  }
  function array(value, path, max, visit, min = 0) {
    if (!Array.isArray(value)) return report('INVALID_TYPE', path, 'Expected an array.');
    if (value.length < min || value.length > max) report('OUT_OF_RANGE', path, `Expected ${min}–${max} items.`);
    value.slice(0, max).forEach((item, i) => visit(item, at(path, i)));
  }
  function catalog(value, path, maximum, visit) {
    if (!isRecord(value)) return report('INVALID_TYPE', path, 'Expected an ID-keyed catalog.');
    const entries = Object.entries(value);
    if (entries.length > maximum) report('OUT_OF_RANGE', path, `Catalog allows at most ${maximum} entries.`);
    for (const [key, item] of entries.slice(0, maximum)) {
      id(key, at(path, key));
      visit(item, at(path, key));
    }
  }
  function references(value, path) {
    const seen = new Set();
    array(value, path, 100, (reference, p) => {
      id(reference, p);
      if (seen.has(reference)) report('DUPLICATE_ID', p, 'Evidence reference is repeated.');
      seen.add(reference);
    });
  }
  function citations(value, path) {
    array(value, path, 16, (citation, p) => {
      for (const diagnostic of citationDiagnostics(citation)) report(diagnostic.code, p, diagnostic.message);
    }, 1);
  }
  function hash(value, path) {
    if (typeof value !== 'string' || !hashPattern.test(value)) report('INVALID_HASH', path, 'Expected git-sha1:<40 hex>, git-sha256:<64 hex> or sha256:<64 hex>.');
  }
  function revision(value, path) {
    if (typeof value !== 'string' || !commitPattern.test(value)) report('INVALID_REVISION', path, 'Repository revision must be a full lowercase 40- or 64-digit commit hash.');
  }
  function source(value, path) {
    if (!isRecord(value)) return report('INVALID_TYPE', path, 'Expected a source record.');
    const repository = value.type === 'repository';
    if (!object(value, path, repository ? ['type', 'repository', 'revision', 'path', 'lineRange', 'contentHash'] : ['type', 'path', 'contentHash'], repository ? [] : ['lineRange'])) return;
    oneOf(value.type, at(path, 'type'), ['repository', 'document']);
    if (!isPortablePath(value.path)) report('UNSAFE_PATH', at(path, 'path'), 'Source path must be a portable relative path without traversal or URL encoding.');
    hash(value.contentHash, at(path, 'contentHash'));
    if (repository) {
      if (!isSafeUrl(value.repository, { repository: true })) report('UNSAFE_URL', at(path, 'repository'), 'Repository identity must be an HTTPS URL without credentials, query or fragment.');
      revision(value.revision, at(path, 'revision'));
      if (typeof value.contentHash === 'string' && !value.contentHash.startsWith('git-')) report('INVALID_HASH', at(path, 'contentHash'), 'Repository evidence requires a Git blob hash.');
    } else if (value.type === 'document' && typeof value.contentHash === 'string' && !value.contentHash.startsWith('sha256:')) {
      report('INVALID_HASH', at(path, 'contentHash'), 'Document evidence requires a SHA-256 snapshot hash.');
    }
    if (has(value, 'lineRange') && object(value.lineRange, at(path, 'lineRange'), ['start', 'end'])) {
      integer(value.lineRange.start, at(at(path, 'lineRange'), 'start'), 1, 10_000_000);
      integer(value.lineRange.end, at(at(path, 'lineRange'), 'end'), 1, 10_000_000);
      if (Number.isInteger(value.lineRange.start) && Number.isInteger(value.lineRange.end) && value.lineRange.end < value.lineRange.start) report('INVALID_RANGE', at(path, 'lineRange'), 'Line range end must not precede its start.');
    }
  }
  function freshness(value, path, evidenceSource) {
    if (!object(value, path, ['status'], ['checkedRevision', 'checkedContentHash', 'reason'])) return;
    oneOf(value.status, at(path, 'status'), FRESHNESS_STATUSES);
    if (has(value, 'reason')) text(value.reason, at(path, 'reason'), 2_048);
    const compared = value.status === 'unchanged' || value.status === 'changed';
    if (compared) {
      hash(value.checkedContentHash, at(path, 'checkedContentHash'));
      if (evidenceSource?.type === 'repository') revision(value.checkedRevision, at(path, 'checkedRevision'));
      else if (has(value, 'checkedRevision')) report('INVALID_FRESHNESS', at(path, 'checkedRevision'), 'Document observations do not have a repository revision.');
      const baseHash = evidenceSource?.contentHash;
      if (typeof baseHash === 'string' && typeof value.checkedContentHash === 'string') {
        if (baseHash.split(':')[0] !== value.checkedContentHash.split(':')[0]) report('INVALID_FRESHNESS', path, 'Compared content hashes must use the same algorithm.');
        if ((baseHash === value.checkedContentHash) !== (value.status === 'unchanged')) report('INVALID_FRESHNESS', path, 'Freshness status contradicts the supplied content hashes.');
      }
    } else {
      if (has(value, 'checkedContentHash') || has(value, 'checkedRevision')) report('INVALID_FRESHNESS', path, 'Unresolved freshness must not include a successful comparison target.');
      if (value.status === 'unavailable' && !has(value, 'reason')) report('REQUIRED_FIELD', at(path, 'reason'), 'Unavailable freshness needs a reason.');
    }
  }
  function evidence(value, path) {
    if (!isRecord(value)) return report('INVALID_TYPE', path, 'Expected an evidence record.');
    oneOf(value.state, at(path, 'state'), ['available', 'missing']);
    if (value.state === 'missing') {
      if (object(value, path, ['state', 'reason'], ['note'])) text(value.reason, at(path, 'reason'), 2_048);
    } else if (object(value, path, ['state', 'source', 'freshness'], ['url', 'note'])) {
      source(value.source, at(path, 'source'));
      freshness(value.freshness, at(path, 'freshness'), value.source);
      if (has(value, 'url') && !isSafeUrl(value.url)) report('UNSAFE_URL', at(path, 'url'), 'Evidence links must use HTTPS without credentials.');
    }
    if (has(value, 'note')) text(value.note, at(path, 'note'), 4_096, true);
  }
  function asset(value, path) {
    if (!object(value, path, ['path', 'mimeType', 'alt'], ['caption', 'byteLength', 'width', 'height', 'contentHash'])) return;
    if (!isPortablePath(value.path, { asset: true })) report('UNSAFE_PATH', at(path, 'path'), 'Image path must stay inside assets/ and contain no URL, traversal, query or fragment.');
    const extensions = { 'image/png': /\.png$/i, 'image/jpeg': /\.jpe?g$/i, 'image/webp': /\.webp$/i };
    oneOf(value.mimeType, at(path, 'mimeType'), Object.keys(extensions));
    if (typeof value.mimeType === 'string' && has(extensions, value.mimeType) && (typeof value.path !== 'string' || !extensions[value.mimeType].test(value.path))) report('INVALID_VALUE', at(path, 'path'), 'Image file extension must agree with its declared MIME type.');
    text(value.alt, at(path, 'alt'), 1_024);
    if (has(value, 'caption')) text(value.caption, at(path, 'caption'), 2_048, true);
    if (has(value, 'byteLength')) integer(value.byteLength, at(path, 'byteLength'), 1, LIMITS.assetBytes);
    for (const key of ['width', 'height']) if (has(value, key)) integer(value[key], at(path, key), 1, 8_192);
    if (has(value, 'contentHash') && (typeof value.contentHash !== 'string' || !/^sha256:[a-f0-9]{64}$/.test(value.contentHash))) report('INVALID_HASH', at(path, 'contentHash'), 'Asset digest must be a SHA-256 hash.');
  }
  function technical(value, path) {
    catalog(value, path, 32, (item, p) => {
      if (Array.isArray(item)) array(item, p, 32, (entry, ep) => text(entry, ep, 1_024));
      else if (typeof item === 'string') text(item, p, 2_048, true);
      else if (typeof item !== 'boolean' && !(typeof item === 'number' && Number.isFinite(item))) report('INVALID_TYPE', p, 'Technical metadata values must be text, finite numbers, booleans or text arrays.');
    });
  }
  function node(value, path) {
    if (!object(value, path, ['id', 'label', 'body', 'status', 'evidence'], ['kind', 'category', 'technical', 'imageRef', 'links', 'notation', 'sources', 'bodyFormat', 'coverage', 'adrs'])) return;
    id(value.id, at(path, 'id'));
    text(value.label, at(path, 'label'), 256);
    bodyFormat(value, path);
    if (value.bodyFormat === 'commonmark-v1') markdown(value.body, at(path, 'body'), true);
    else text(value.body, at(path, 'body'), 16_384, true);
    oneOf(value.status, at(path, 'status'), STATUSES);
    references(value.evidence, at(path, 'evidence'));
    if (has(value, 'kind')) id(value.kind, at(path, 'kind'));
    if (has(value, 'category')) text(value.category, at(path, 'category'), 256);
    if (has(value, 'technical')) technical(value.technical, at(path, 'technical'));
    if (has(value, 'sources')) citations(value.sources, at(path, 'sources'));
    if (has(value, 'coverage')) {
      for (const diagnostic of validateNodeCoverage(value.coverage, at(path, 'coverage'))) {
        report(diagnostic.code, diagnostic.path, diagnostic.message);
      }
    }
    if (has(value, 'adrs')) {
      for (const diagnostic of validateNodeAdrs(value.adrs, at(path, 'adrs'), { allowCompiledFileBinding: true, isFragment: isReadingFragment })) {
        report(diagnostic.code, diagnostic.path, diagnostic.message);
      }
    }
    if (has(value, 'imageRef')) id(value.imageRef, at(path, 'imageRef'));
    if (has(value, 'links')) array(value.links, at(path, 'links'), 20, (link, p) => {
      if (!object(link, p, ['label', 'href'])) return;
      text(link.label, at(p, 'label'), 256);
      if (!isSafeUrl(link.href)) report('UNSAFE_URL', at(p, 'href'), 'Links must use HTTPS without credentials.');
    });
  }
  function edge(value, path) {
    if (!object(value, path, ['id', 'from', 'to', 'label', 'kind', 'status', 'evidence'], ['condition', 'order', 'messageKind', 'body', 'bodyFormat', 'notation', 'technology', 'sources'])) return;
    for (const key of ['id', 'from', 'to']) id(value[key], at(path, key));
    text(value.label, at(path, 'label'), 256, isDiagramPresentationProfile(model.presentationProfile) || isDrawSceneProfile(model.presentationProfile));
    if (has(value, 'technology')) text(value.technology, at(path, 'technology'), 120, true);
    if (has(value, 'sources')) citations(value.sources, at(path, 'sources'));
    bodyFormat(value, path);
    if (has(value, 'bodyFormat') && !has(value, 'body')) report('REQUIRED_FIELD', at(path, 'body'), 'bodyFormat requires body.');
    if (value.bodyFormat === 'commonmark-v1') markdown(value.body, at(path, 'body'));
    else if (has(value, 'body')) {
      const { error } = parseRelationshipBody(value.body);
      if (error) report('INVALID_RELATION_BODY', at(path, 'body'), error);
    }
    oneOf(value.kind, at(path, 'kind'), EDGE_KINDS);
    oneOf(value.status, at(path, 'status'), STATUSES);
    references(value.evidence, at(path, 'evidence'));
    if (has(value, 'condition')) text(value.condition, at(path, 'condition'), 2_048);
    if (value.kind === 'decision' && !has(value, 'condition')) report('REQUIRED_FIELD', at(path, 'condition'), 'A decision edge needs an explicit guard or outcome condition.');
    if (value.kind === 'sequence') {
      integer(value.order, at(path, 'order'), 1, LIMITS.edges);
      if (has(value, 'messageKind')) oneOf(value.messageKind, at(path, 'messageKind'), SEQUENCE_MESSAGE_KINDS);
    } else {
      if (has(value, 'order')) report('INVALID_SEQUENCE', at(path, 'order'), 'Only sequence messages can declare semantic order.');
      if (has(value, 'messageKind')) report('INVALID_SEQUENCE', at(path, 'messageKind'), 'Only sequence messages can declare messageKind.');
    }
  }
  function bodyFormat(value, path) {
    if (!has(value, 'bodyFormat')) return;
    oneOf(value.bodyFormat, at(path, 'bodyFormat'), ['commonmark-v1']);
  }
  function markdown(value, path, allowEmpty = false) {
    if (typeof value !== 'string') return report('INVALID_TYPE', path, 'Expected a string.');
    if ((!allowEmpty && !value.trim()) || value.length > 16_384) report('OUT_OF_RANGE', path, 'CommonMark body exceeds its text bounds.');
    if (!isMarkdownText(value)) report('INVALID_TEXT', path, 'Use text without control characters.');
  }
  function layout(value, path) {
    if (!object(value, path, ['family'], ['mode', 'direction', 'nodeHints', 'hints', 'grid', 'positions', 'routes', 'edgeCues', 'areas', 'presentation'])) return;
    oneOf(value.family, at(path, 'family'), LAYOUT_FAMILIES);
    if (isDiagramPresentationProfile(model.presentationProfile) && !has(value, 'mode')) {
      report('REQUIRED_FIELD', at(path, 'mode'), 'Diagram presentation profiles require an explicit placement mode.');
    }
    if (has(value, 'mode')) oneOf(value.mode, at(path, 'mode'), ['auto', 'grid', 'explicit']);
    if (has(value, 'direction')) oneOf(value.direction, at(path, 'direction'), ['LR', 'TB']);
    for (const key of ['positions', 'routes']) if (has(value, key) && !['semantic', 'decision'].includes(value.family)) report('UNSUPPORTED_LAYOUT', at(path, key), 'Explicit positions and routes are supported only by semantic and decision layouts.');
    function point(value, p) {
      if (!object(value, p, ['x', 'y'])) return;
      for (const key of ['x', 'y']) if (!Number.isFinite(value[key]) || Math.abs(value[key]) > 100_000) report('OUT_OF_RANGE', at(p, key), 'Expected a finite coordinate between -100000 and 100000 scene units.');
    }
    if (has(value, 'positions')) catalog(value.positions, at(path, 'positions'), LIMITS.nodes, point);
    if (has(value, 'grid')) {
      const grid = value.grid, p = at(path, 'grid');
      if (object(grid, p, ['cells'], ['gap'])) {
        if (value.mode !== 'grid') report('LAYOUT_MODE_CONFLICT', p, 'Grid data requires layout.mode grid.');
        catalog(grid.cells, at(p, 'cells'), LIMITS.nodes, (cell, cp) => {
          if (!Array.isArray(cell) || cell.length !== 2) return report('INVALID_GRID_CELL', cp, 'A grid cell is [row, column].');
          cell.forEach((coordinate, index) => integer(coordinate, at(cp, index), 0, 63));
        });
        if (grid.gap !== undefined && (!Array.isArray(grid.gap) || grid.gap.length !== 2)) report('INVALID_GRID_GAP', at(p, 'gap'), 'Grid gap is [horizontal, vertical].');
        else grid.gap?.forEach((gap, index) => {
          if (!Number.isFinite(gap) || gap < 24 || gap > 240) report('OUT_OF_RANGE', at(at(p, 'gap'), index), 'Grid gaps must be 24–240 scene units.');
        });
      }
    }
    if (value.mode === 'grid') {
      if (!has(value, 'grid')) report('REQUIRED_FIELD', at(path, 'grid'), 'Grid mode requires grid cells and gaps.');
      for (const key of ['direction', 'hints', 'positions']) if (has(value, key)) report('LAYOUT_MODE_CONFLICT', at(path, key), `${key} is not available in grid mode.`);
    }
    if (value.mode === 'explicit') {
      if (!has(value, 'positions')) report('REQUIRED_FIELD', at(path, 'positions'), 'Explicit mode requires positions.');
      for (const key of ['direction', 'hints', 'grid']) if (has(value, key)) report('LAYOUT_MODE_CONFLICT', at(path, key), `${key} is not available in explicit mode.`);
    }
    if (value.mode === 'auto') for (const key of ['grid', 'positions']) if (has(value, key)) report('LAYOUT_MODE_CONFLICT', at(path, key), `${key} is not available in auto mode.`);
    if (has(value, 'routes')) catalog(value.routes, at(path, 'routes'), LIMITS.edges, (route, p) => {
      if (!object(route, p, ['sourceSide', 'targetSide'], ['waypoints'])) return;
      for (const key of ['sourceSide', 'targetSide']) oneOf(route[key], at(p, key), ['top', 'right', 'bottom', 'left']);
      if (has(route, 'waypoints')) array(route.waypoints, at(p, 'waypoints'), 16, point, 1);
    });
    if (has(value, 'nodeHints')) catalog(value.nodeHints, at(path, 'nodeHints'), LIMITS.nodes, (hint, p) => {
      if (!object(hint, p, [], ['rank', 'order', 'lane'])) return;
      if (!Object.keys(hint).length) report('INVALID_VALUE', p, 'A node hint must specify rank, order or lane.');
      for (const key of ['rank', 'order', 'lane']) if (has(hint, key)) integer(hint[key], at(p, key), 0, LIMITS.nodes - 1);
    });
    if (has(value, 'edgeCues')) {
      const cues = value.edgeCues, p = at(path, 'edgeCues');
      if (!object(cues, p, ['version', 'mode', 'modelId', 'reviewId', 'sourcePacketHash', 'entries'])) return;
      if (cues.version !== 1) report('UNSUPPORTED_CUE_VERSION', at(p, 'version'), 'Only reviewed cue catalog version 1 is supported.');
      oneOf(cues.mode, at(p, 'mode'), ['reviewed-condition-cues']);
      id(cues.modelId, at(p, 'modelId')); text(cues.reviewId, at(p, 'reviewId'), 256);
      if (typeof cues.sourcePacketHash !== 'string' || !/^sha256:[a-f0-9]{64}$/.test(cues.sourcePacketHash)) report('INVALID_HASH', at(p, 'sourcePacketHash'), 'Cue approval needs sha256:<64 lowercase hex>.');
      catalog(cues.entries, at(p, 'entries'), LIMITS.edges, (entry, ep) => {
        if (!object(entry, ep, ['cue', 'condition', 'relation', 'evidenceIds', 'evidencePins'], ['approvalClass'])) return;
        text(entry.cue, at(ep, 'cue'), 96);
        if (typeof entry.cue === 'string' && (/[\r\n\t]/u.test(entry.cue) || new TextEncoder().encode(entry.cue).byteLength > 96)) report('INVALID_CUE', at(ep, 'cue'), 'A final reviewed cue is one line of at most 96 UTF-8 bytes.');
        text(entry.condition, at(ep, 'condition'), 2_048);
        object(entry.relation, at(ep, 'relation'), ['from', 'to', 'label', 'kind', 'status'], ['order']);
        references(entry.evidenceIds, at(ep, 'evidenceIds'));
        catalog(entry.evidencePins, at(ep, 'evidencePins'), 100, evidence);
        if (has(entry, 'approvalClass')) oneOf(entry.approvalClass, at(ep, 'approvalClass'), ['reviewed-gap']);
      });
    }
  }

  if (!object(model, '', ['schemaVersion', 'id', 'title', 'nodes', 'edges', 'layout', ...(model?.schemaVersion === 2 ? ['presentationProfile'] : [])], ['description', 'page', 'assets', 'evidence', 'reading', 'plantuml'])) return;
  if (![1, 2].includes(model.schemaVersion)) report('UNSUPPORTED_VERSION', '/schemaVersion', 'Only schemaVersion 1 or 2 is supported.');
  for (const item of archimateModelDiagnostics(model)) report(item.code, item.path, item.message);
  if (model.schemaVersion === 2) oneOf(model.presentationProfile, '/presentationProfile', ALL_PRESENTATION_PROFILES);
  id(model.id, '/id');
  text(model.title, '/title', 256);
  // A projected view carries its complete question as the model description.
  if (has(model, 'description')) text(model.description, '/description', Infinity, true);
  array(model.nodes, '/nodes', LIMITS.nodes, node, 1);
  array(model.edges, '/edges', LIMITS.edges, edge);
  layout(model.layout, '/layout');
  if (has(model, 'plantuml')) validatePlantuml(model, report);
  if (has(model, 'reading')) validateReadingMaterials(model.reading, model, report);
  if (has(model, 'assets')) catalog(model.assets, '/assets', LIMITS.assets, asset);
  if (has(model, 'evidence')) catalog(model.evidence, '/evidence', LIMITS.evidence, evidence);
  checkPresentation(model, report);
  validateDiagramPresentation(model, report);
  checkReferences(model, report);
  validateLayoutAreas(model.layout, Array.isArray(model.nodes) ? model.nodes.map(node => node?.id) : [], report, model.presentationProfile);
  validateLayoutHints({
    hints: model.layout?.hints,
    nodeIds: Array.isArray(model.nodes) ? model.nodes.map(node => node?.id).filter(id => typeof id === 'string') : [],
    family: model.layout?.family,
    presentationProfile: model.presentationProfile,
    direction: model.layout?.direction,
    report,
  });
  validatePage(model, report);
  checkEdgeCuePins(model, report);
}

function checkPresentation(model, report) {
  if (!Array.isArray(model.nodes)) return;
  if (isDrawSceneProfile(model.presentationProfile)) {
    model.nodes.slice(0, LIMITS.nodes).forEach((node, index) => {
      if (isRecord(node?.technical) && has(node.technical, 'presentation')) {
        report('UNSUPPORTED_PRESENTATION', `/nodes/${index}/technical/presentation`, 'Draw Scene nodes do not carry card-template technical.presentation markers.');
      }
    });
    return;
  }
  if (model.presentationProfile === SCENARIO_PROFILE) {
    for (const item of scenarioRoleDiagnostics(model)) report(item.code, item.path, item.message);
    return;
  }
  if (isDiagramPresentationProfile(model.presentationProfile)) {
    model.nodes.slice(0, LIMITS.nodes).forEach((node, index) => {
      if (!isRecord(node)) return;
      const path = `/nodes/${index}`;
      if (!isRecord(node.technical)) {
        report('REQUIRED_FIELD', path + '/technical', 'A diagram card requires technical presentation metadata.');
        return;
      }
      if (node.technical.presentation !== DIAGRAM_CARD_PRESENTATION) report('UNSUPPORTED_PRESENTATION', `${path}/technical/presentation`, `Diagram profiles require ${DIAGRAM_CARD_PRESENTATION}.`);
      if (!has(node, 'kind')) report('REQUIRED_FIELD', `${path}/kind`, 'Diagram cards require an explicit node kind.');
      if (node.kind === 'decision') {
        if (!supportsDecision(model.presentationProfile) || has(node.technical, 'type') || node.technical.external === true)
          report('PRESENTATION_ROLE_CONFLICT', path, 'A diagram decision must be internal, use a role-card profile and omit its C4 type.');
      } else if (!has(node.technical, 'type') || !C4_TYPES.includes(node.technical.type)) report('UNSUPPORTED_C4_TYPE', `${path}/technical/type`, `Expected one of: ${C4_TYPES.join(', ')}.`);
      if (typeof node.technical.responsibility !== 'string' || node.technical.responsibility.length > 240) report('PRESENTATION_METADATA', `${path}/technical/responsibility`, 'Diagram card responsibility must contain 0–240 characters.');
      if (model.presentationProfile === 'task-card-v1' && has(node.technical, 'outcome')
        && (typeof node.technical.outcome !== 'string' || !node.technical.outcome.trim() || node.technical.outcome.length > 240)) report('PRESENTATION_METADATA', `${path}/technical/outcome`, 'Task outcome must contain 1–240 characters.');
      if (has(node.technical, 'technology') && (typeof node.technical.technology !== 'string' || node.technical.technology.length > 120)) report('PRESENTATION_METADATA', `${path}/technical/technology`, 'Diagram card technology must contain 0–120 characters.');
      if (has(node.technical, 'tag') && (typeof node.technical.tag !== 'string' || !node.technical.tag.trim() || node.technical.tag.length > 48)) report('PRESENTATION_METADATA', `${path}/technical/tag`, 'Diagram card tag must contain 1–48 characters.');
      if (has(node.technical, 'size')) report('PRESENTATION_METADATA', `${path}/technical/size`, 'Diagram card size belongs to layout.presentation.nodeSizes.');
      const externalStore = node.technical.external === true && ['Data Store', 'Artifact'].includes(node.technical.type);
      if (has(node.technical, 'external') && typeof node.technical.external !== 'boolean') report('INVALID_C4_EXTERNAL', `${path}/technical/external`, 'Diagram external must be a boolean.');
      if (!externalStore && has(node, 'kind') && C4_TYPES.includes(node.technical.type) && c4RoleConflict(node, { independentExternal: true })) report('PRESENTATION_ROLE_CONFLICT', `${path}/technical/type`, 'The declared C4 type conflicts with the explicit node kind or external role.');
    });
    return;
  }
  const markers = [];
  let unsupported = false;
  model.nodes.slice(0, LIMITS.nodes).forEach((node, index) => {
    if (!isRecord(node) || !isRecord(node.technical) || !has(node.technical, 'presentation')) return;
    const marker = node.technical.presentation;
    if (marker === RETIRED_PRESENTATION_VERSION) {
      unsupported = true;
      report('RETIRED_PRESENTATION', `/nodes/${index}/technical/presentation`, 'explained-v3 is retired; re-author the model with explained-v4 and the closed C4 type vocabulary.');
    } else if (marker !== PRESENTATION_VERSION) {
      unsupported = true;
      report('UNSUPPORTED_PRESENTATION', `/nodes/${index}/technical/presentation`, 'The only supported presentation marker is explained-v4.');
    }
    markers.push(marker);
    if (marker !== PRESENTATION_VERSION) return;
    const path = `/nodes/${index}`;
    if (!has(node, 'kind')) report('REQUIRED_FIELD', `${path}/kind`, 'explained-v4 requires an explicit node kind.');
    const decision = isDecisionNode(node);
    if (decision && has(node.technical, 'type')) {
      report('PRESENTATION_ROLE_CONFLICT', `${path}/technical/type`, 'Decision nodes keep the decision diamond and must not declare a C4 type.');
    } else if (!decision && !has(node.technical, 'type')) {
      report('REQUIRED_FIELD', `${path}/technical/type`, 'Every non-decision explained-v4 node requires a C4 type.');
    } else if (!decision && !C4_TYPES.includes(node.technical.type)) {
      report('UNSUPPORTED_C4_TYPE', `${path}/technical/type`, `Expected one of: ${C4_TYPES.join(', ')}.`);
    }
    if (node.technical.external === true && !['Person', 'Software System'].includes(node.technical.type)) {
      report('INVALID_C4_EXTERNAL', `${path}/technical/external`, 'technical.external: true is allowed only for Person and Software System.');
    }
    if (has(node.technical, 'external') && typeof node.technical.external !== 'boolean') {
      report('INVALID_C4_EXTERNAL', `${path}/technical/external`, 'technical.external must be a boolean when present.');
    }
    if ((!decision && has(node, 'kind') && C4_TYPES.includes(node.technical.type)) && c4RoleConflict(node)) {
      report('PRESENTATION_ROLE_CONFLICT', `${path}/technical/type`, 'The declared C4 type conflicts with the explicit node kind or external role.');
    }
  });
  if (!markers.length && model.nodes.length) {
    report('PRESENTATION_REQUIRED', '/nodes', 'Every node must use the expected technical.presentation marker explained-v4.');
    return;
  }
  if (!unsupported && markers.length && (markers.length !== model.nodes.length || new Set(markers).size > 1)) {
    report('PRESENTATION_INCOMPLETE', '/nodes', 'Use the same supported technical.presentation marker on every node.');
  }
}

// Pins compare the facts already validated above. They never derive a cue from
// prose or treat a digest as evidence that an author/reviewer approved a claim.
function checkEdgeCuePins(model, report) {
  const cues = model.layout?.edgeCues;
  if (!isRecord(cues)) return;
  const path = '/layout/edgeCues';
  if (cues.modelId !== model.id) report('CUE_MODEL_MISMATCH', `${path}/modelId`, 'Cue catalog belongs to another model.');
  if (!['semantic', 'decision'].includes(model.layout.family) || !Array.isArray(model.nodes) || !model.nodes.every(node => node?.technical?.presentation === PRESENTATION_VERSION)) report('UNSUPPORTED_CUE_PRESENTATION', path, 'Cue mode requires semantic/decision and explained-v4 on every node.');
  if (!isRecord(cues.entries) || !Array.isArray(model.edges)) return;
  const conditioned = new Map(model.edges.filter(edge => isRecord(edge) && typeof edge.condition === 'string' && edge.condition.trim()).map(edge => [edge.id, edge]));
  for (const id of conditioned.keys()) if (!has(cues.entries, id)) report('CUE_COVERAGE', pointer(`${path}/entries`, id), 'Every conditioned edge needs exactly one final cue.');
  const stable = value => JSON.stringify(value, function (_key, item) {
    return isRecord(item) ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item;
  });
  for (const [id, entry] of Object.entries(cues.entries)) {
    const p = pointer(`${path}/entries`, id), edge = conditioned.get(id);
    if (!edge) { report('CUE_COVERAGE', p, 'Cue entries must reference conditioned canonical edges only.'); continue; }
    if (!isRecord(entry)) continue;
    const relation = Object.fromEntries(['from', 'to', 'label', 'kind', 'status', 'order'].filter(key => has(edge, key)).map(key => [key, edge[key]]));
    for (const [key, expected] of [['condition', edge.condition], ['relation', relation], ['evidenceIds', edge.evidence]]) {
      if (stable(entry[key]) !== stable(expected)) report('CUE_PIN_MISMATCH', pointer(p, key), 'Cue pin must match the canonical edge exactly.');
    }
    if (!Array.isArray(edge.evidence) || !isRecord(entry.evidencePins)) continue;
    if (stable(Object.keys(entry.evidencePins).sort()) !== stable([...edge.evidence].sort())) report('CUE_PIN_MISMATCH', `${p}/evidencePins`, 'Cue source pins must cover exactly the referenced evidence IDs.');
    let hasGap = false;
    for (const evidenceId of edge.evidence) {
      const record = model.evidence?.[evidenceId], pinPath = pointer(`${p}/evidencePins`, evidenceId);
      if (!isRecord(record)) { report('CUE_SOURCE_UNAVAILABLE', pinPath, 'Referenced source record is absent.'); continue; }
      hasGap ||= record.state === 'missing';
      const expected = record.state === 'missing' ? record : { state: record.state, source: record.source, freshness: record.freshness };
      if (stable(entry.evidencePins[evidenceId]) !== stable(expected)) report('CUE_PIN_MISMATCH', pinPath, 'Source, freshness or reviewed-gap pin differs from the canonical evidence.');
      if (record.state === 'available' && (!record.source || record.freshness?.status === 'unavailable')) report('CUE_SOURCE_UNAVAILABLE', pinPath, 'Unavailable sources cannot activate reviewed cue mode.');
    }
    if (hasGap ? edge.status !== 'unknown' || entry.approvalClass !== 'reviewed-gap' : has(entry, 'approvalClass')) report('CUE_GAP_NOT_REVIEWED', `${p}/approvalClass`, 'Missing evidence requires an exact reviewed-gap approval on an unknown edge.');
  }
}

function checkReferences(model, report) {
  const nodes = Array.isArray(model.nodes) ? model.nodes.filter(isRecord) : [];
  const edges = Array.isArray(model.edges) ? model.edges.filter(isRecord) : [];
  const nodeIds = new Set(nodes.map((node) => node.id));
  const semanticIds = new Set([model.id]);
  const sourceIds = new Set(isRecord(model.evidence) ? Object.keys(model.evidence) : []);
  const assetIds = new Set(isRecord(model.assets) ? Object.keys(model.assets) : []);
  const sequenceOrders = new Set();
  const parents = new Map();
  for (const [collection, values] of [['nodes', model.nodes], ['edges', model.edges]]) {
    if (!Array.isArray(values)) continue;
    values.forEach((item, i) => {
      if (!isRecord(item)) return;
      const path = `/${collection}/${i}`;
      if (semanticIds.has(item.id)) report('DUPLICATE_ID', `${path}/id`, 'Diagram, node and edge IDs must be unique across the model.');
      semanticIds.add(item.id);
      if (Array.isArray(item.evidence)) item.evidence.forEach((ref, index) => {
        if (!sourceIds.has(ref)) report('BROKEN_REFERENCE', `${path}/evidence/${index}`, 'Evidence reference is absent from the catalog.');
      });
      if (collection === 'nodes') {
        if (has(item, 'imageRef') && !assetIds.has(item.imageRef)) report('BROKEN_REFERENCE', `${path}/imageRef`, 'Image reference is absent from the asset catalog.');
        if (Array.isArray(item.adrs)) {
          const readingFiles = isRecord(model.reading?.files) ? model.reading.files : null;
          item.adrs.forEach((adr, index) => {
            if (!isRecord(adr) || !has(adr, 'fileId') || !isAdrStableId(adr.fileId)) return;
            const file = readingFiles && has(readingFiles, adr.fileId) ? readingFiles[adr.fileId] : null;
            if (!file || (file.kind !== 'markdown' && !isLinkedMarkdown(file))) {
              report('INVALID_READING_MATERIAL', `${path}/adrs/${index}/fileId`, 'ADR fileId must reference a Markdown file in model.reading.files.');
            }
          });
        }
      } else {
        for (const endpoint of ['from', 'to']) if (!nodeIds.has(item[endpoint])) report('BROKEN_REFERENCE', `${path}/${endpoint}`, 'Edge endpoint must reference an existing node.');
        if (model.layout?.family === 'sequence' && item.kind !== 'sequence') report('INVALID_SEQUENCE', `${path}/kind`, 'The sequence family supports only explicitly ordered sequence messages.');
        if (item.kind === 'sequence') {
          if (sequenceOrders.has(item.order)) report('INVALID_SEQUENCE', `${path}/order`, 'Sequence messages must have unique semantic order values.');
          sequenceOrders.add(item.order);
        }
        if (item.kind === 'contains') {
          if (parents.has(item.to)) report('INVALID_CONTAINMENT', `${path}/to`, 'A component can have only one declared parent.');
          parents.set(item.to, item.from);
        }
      }
    });
  }
  for (let i = 0; i < edges.length; i += 1) {
    const edge = edges[i];
    if (edge.kind !== 'contains') continue;
    const visited = new Set([edge.to]);
    let ancestor = edge.from;
    while (parents.has(ancestor) || ancestor === edge.to) {
      if (visited.has(ancestor)) {
        // Locate the original index even if malformed entries were skipped above.
        report('INVALID_CONTAINMENT', `/edges/${model.edges.indexOf(edge)}`, 'Component containment must be acyclic.');
        break;
      }
      visited.add(ancestor);
      ancestor = parents.get(ancestor);
    }
  }
  for (const [key, ids] of [['positions', nodeIds], ['routes', new Set(edges.map(edge => edge.id))]]) {
    if (isRecord(model.layout?.[key])) for (const ref of Object.keys(model.layout[key])) {
      if (!ids.has(ref)) report('BROKEN_REFERENCE', pointer(`/layout/${key}`, ref), 'Explicit layout must reference an existing semantic ID.');
      if (key === 'routes') {
        const edge = edges.find(edge => edge.id === ref), route = model.layout.routes[ref];
        if (edge?.from === edge?.to && edge && isRecord(route) && route.sourceSide === route.targetSide && !route.waypoints?.length) report('DEGENERATE_ROUTE', pointer('/layout/routes', ref), 'A self-relation using the same side needs interior waypoints.');
      }
    }
  }
  if (isRecord(model.layout?.grid?.cells)) {
    const occupied = new Set();
    for (const [ref, cell] of Object.entries(model.layout.grid.cells)) {
      if (!nodeIds.has(ref)) report('BROKEN_REFERENCE', pointer('/layout/grid/cells', ref), 'Grid placement must reference an existing node.');
      if (Array.isArray(cell) && cell.length === 2) {
        const key = `${cell[0]},${cell[1]}`;
        if (occupied.has(key)) report('GRID_CELL_CONFLICT', pointer('/layout/grid/cells', ref), `Grid cell ${key} is occupied more than once.`);
        occupied.add(key);
      }
    }
    for (const nodeId of nodeIds) if (!Object.hasOwn(model.layout.grid.cells, nodeId)) report('LAYOUT_COVERAGE', '/layout/grid/cells', `Grid is missing node ${nodeId}.`);
  }
  if (model.layout?.mode === 'explicit' && isRecord(model.layout?.positions)) {
    for (const nodeId of nodeIds) if (!Object.hasOwn(model.layout.positions, nodeId)) report('LAYOUT_COVERAGE', '/layout/positions', `Explicit layout is missing node ${nodeId}.`);
  }
  if (isRecord(model.layout?.nodeHints)) for (const nodeId of Object.keys(model.layout.nodeHints)) {
    if (!nodeIds.has(nodeId)) report('BROKEN_REFERENCE', pointer('/layout/nodeHints', nodeId), 'Layout hint must reference an existing node.');
  }
}
