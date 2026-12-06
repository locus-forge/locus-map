import { ARCHIMATE_PROFILE } from '../contract/archimateNotation.js';
import { ALL_PRESENTATION_PROFILES, isPresentationProfile, structureRoleDiagnostics } from '../contract/presentationProfile.js';
import { LAYOUT_FAMILIES, ModelValidationError, parseAndValidate, validateModel } from '../contract/index.js';
import { copyJson, deepFreeze, isPlainText, isReservedKey, pointer } from '../contract/safety.js';
import { projectedModel } from './projection.js';
import { PAGE_QUESTION_CHARACTERS } from '../contract/page.js';
import { validateLayoutHints } from '../contract/layoutHints.js';
import { readingTreeProblem } from '@locus-forge/locus-draw/source';

import { readingTableProblem } from '../contract/readingTable.js';

const ROOT_FIELDS = ['schemaVersion', 'rootViewId', 'views', 'links'];
const VIEW_FIELDS = ['id', 'title', 'family', 'nodeIds', 'edgeIds'];
const VIEW_OPTIONAL_FIELDS = ['layout', 'page'];
const VIEW_LAYOUT_FIELDS = ['mode', 'direction', 'nodeHints', 'hints', 'grid', 'positions', 'routes', 'presentation'];
const LINK_FIELDS = ['fromViewId', 'trigger', 'toViewId'];
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u;
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
export const STRUCTURED_CHAIN_LIMITS = Object.freeze({ views: 32, links: 64, nodes: 500 });

export class ChainValidationError extends Error {
  constructor(diagnostics) {
    const first = diagnostics[0];
    super(`Invalid Locus Map view chain: ${first?.path || '/'}: ${first?.message || 'Validation failed.'}`);
    this.name = 'ChainValidationError';
    this.code = 'CHAIN_VALIDATION_FAILED';
    this.diagnostics = diagnostics;
  }
}

function inspectChain(input, modelInput) {
  const diagnostics = [];
  let truncated = false;
  const report = (code, path, message) => {
    if (diagnostics.length < 100) diagnostics.push({ code, path, message });
    else truncated = true;
  };
  let model;
  try {
    model = parseAndValidate(modelInput);
  } catch (error) {
    if (error instanceof ModelValidationError) {
      for (const diagnostic of error.diagnostics) report('INVALID_MODEL', `/model${diagnostic.path}`, `${diagnostic.code}: ${diagnostic.message}`);
    } else report('INVALID_MODEL', '/model', 'The canonical model could not be validated.');
    return finish(undefined, diagnostics, truncated);
  }
  const chain = copyJson(input, report);
  if (chain === undefined) return finish(undefined, diagnostics, truncated);

  const exactRecord = (value, path, fields, optional = []) => {
    if (!isRecord(value)) {
      report('INVALID_TYPE', path, 'Expected a JSON object.');
      return false;
    }
    for (const field of fields) if (!Object.hasOwn(value, field)) report('REQUIRED_FIELD', pointer(path, field), 'Required field is missing.');
    for (const field of Object.keys(value)) if (![...fields, ...optional].includes(field)) report('UNKNOWN_FIELD', pointer(path, field), 'Field is not supported by this chain schema version.');
    return true;
  };
  const validId = (value, path) => {
    const valid = typeof value === 'string' && value.length <= 128 && ID.test(value) && !isReservedKey(value);
    if (!valid) report('INVALID_ID', path, 'Expected a stable identifier of 1–128 letters, digits, dots, underscores, colons or hyphens.');
    return valid;
  };
  const validText = (value, path, maximum) => {
    const valid = typeof value === 'string' && Boolean(value.trim()) && (maximum === undefined || value.length <= maximum) && isPlainText(value);
    if (!valid) report('INVALID_TEXT', path, maximum === undefined ? 'Expected nonempty plain text.' : `Expected nonempty plain text of at most ${maximum} characters.`);
    return valid;
  };
  const idList = (value, path, maximum) => {
    if (!Array.isArray(value)) {
      report('INVALID_TYPE', path, 'Expected an array of semantic IDs.');
      return { ids: [], valid: false };
    }
    let valid = true;
    if (value.length > maximum) {
      report('OUT_OF_RANGE', path, `Expected at most ${maximum} IDs.`);
      valid = false;
    }
    const seen = new Set();
    value.slice(0, maximum).forEach((id, index) => {
      if (!validId(id, pointer(path, index))) valid = false;
      if (seen.has(id)) {
        report('DUPLICATE_ID', pointer(path, index), `Semantic ID ${String(id)} is repeated in this view.`);
        valid = false;
      }
      seen.add(id);
    });
    return { ids: value.slice(0, maximum), valid };
  };

  if (!exactRecord(chain, '', [...ROOT_FIELDS, ...(chain?.schemaVersion === 3 ? [] : ['question'])], ['question'])) return finish(chain, diagnostics, truncated);
  if (![1, 2, 3].includes(chain.schemaVersion)) report('UNSUPPORTED_VERSION', '/schemaVersion', 'Only chain schemaVersion 1, 2 or 3 is supported.');
  const profiled = chain.schemaVersion === 3;
  if (profiled !== (model.schemaVersion === 2)) report('MODEL_CHAIN_VERSION', '/schemaVersion', 'Chain v3 requires model v2; chain v1/v2 requires model v1.');
  const structured = chain.schemaVersion >= 2, maxViews = structured ? STRUCTURED_CHAIN_LIMITS.views : 4, maxLinks = structured ? STRUCTURED_CHAIN_LIMITS.links : 32;
  const minViews = 1;
  if (Object.hasOwn(chain, 'question')) validText(chain.question, '/question');
  validId(chain.rootViewId, '/rootViewId');
  if (!Array.isArray(chain.views)) report('INVALID_TYPE', '/views', `Expected an array of ${minViews}–${maxViews} views.`);
  else if (chain.views.length < minViews || chain.views.length > maxViews) report('OUT_OF_RANGE', '/views', `The chain must contain ${minViews}–${maxViews} views.`);
  if (!Array.isArray(chain.links)) report('INVALID_TYPE', '/links', 'Expected an array of links.');
  else if (chain.links.length > maxLinks) report('OUT_OF_RANGE', '/links', `A view chain allows at most ${maxLinks} links.`);

  const nodes = new Map(model.nodes.map(node => [node.id, node]));
  const edges = new Map(model.edges.map(edge => [edge.id, edge]));
  const modelElementIds = new Set([...nodes.keys(), ...edges.keys()]);
  const views = new Map();
  const viewRecords = [];
  for (const [index, view] of (Array.isArray(chain.views) ? chain.views : []).slice(0, maxViews).entries()) {
    const path = `/views/${index}`;
    let projectable = exactRecord(view, path, [...VIEW_FIELDS, ...(structured ? ['maxNodes'] : []), ...(profiled ? ['presentationProfile'] : ['question'])], [...VIEW_OPTIONAL_FIELDS, 'question', ...(profiled ? ['readingTree', 'readingTable'] : [])]);
    if (!projectable) continue;
    if (profiled && !isPresentationProfile(view.presentationProfile)) report('PRESENTATION_PROFILE', `${path}/presentationProfile`, `Choose one of: ${ALL_PRESENTATION_PROFILES.join(', ')}.`);
    if ((model.presentationProfile === ARCHIMATE_PROFILE || view.presentationProfile === ARCHIMATE_PROFILE) && (view.presentationProfile !== model.presentationProfile || view.family !== 'semantic')) report('ARCHIMATE_PROFILE', path, 'ArchiMate views must retain the canonical profile and semantic layout.');
    if (!validId(view.id, `${path}/id`)) projectable = false;
    if (!validText(view.title, `${path}/title`, 256)) projectable = false;
    // A view question has no own limit; a paged view also draws it, so the page bound applies.
    if (Object.hasOwn(view, 'question') && !validText(view.question, `${path}/question`, view.page === undefined ? undefined : PAGE_QUESTION_CHARACTERS)) projectable = false;
    if (!LAYOUT_FAMILIES.includes(view.family)) {
      report('INVALID_FAMILY', `${path}/family`, `Expected one of: ${LAYOUT_FAMILIES.join(', ')}.`);
      projectable = false;
    }
    if (Object.hasOwn(view, 'layout')) {
      if (!isRecord(view.layout)) {
        report('INVALID_TYPE', `${path}/layout`, 'Expected a presentation-only layout object.');
        projectable = false;
      } else {
        for (const field of Object.keys(view.layout)) if (![...VIEW_LAYOUT_FIELDS, ...(structured ? ['areas'] : [])].includes(field)) {
          report('UNKNOWN_FIELD', pointer(`${path}/layout`, field), 'Use only the presentation layout fields supported by this chain version.');
          projectable = false;
        }
        if (Object.hasOwn(view.layout, 'hints')) {
          const hintResult = validateLayoutHints({
            hints: view.layout.hints,
            nodeIds: Array.isArray(view.nodeIds) ? view.nodeIds : [],
            family: view.family,
            presentationProfile: view.presentationProfile ?? model.presentationProfile,
            direction: view.layout.direction,
            path: `${path}/layout/hints`,
            report,
          });
          if (!hintResult.valid) projectable = false;
        }
      }
    }
    const nodeList = idList(view.nodeIds, `${path}/nodeIds`, 500);
    // Technical model maximum; the author declares a sufficient budget for each specific view.
    const nodeLimit = STRUCTURED_CHAIN_LIMITS.nodes;
    if (structured && (!Number.isInteger(view.maxNodes) || view.maxNodes < 1 || view.maxNodes > nodeLimit)) report('VIEW_BUDGET', `${path}/maxNodes`, `Declare a node budget from 1 to ${nodeLimit}.`);
    if (structured && nodeList.ids.length > view.maxNodes) report('VIEW_BUDGET_EXCEEDED', `${path}/nodeIds`, `The view exceeds the declared maxNodes=${view.maxNodes}; reconcile the membership or the budget within ${nodeLimit}.`);
    const edgeList = idList(view.edgeIds, `${path}/edgeIds`, 2_000);
    projectable &&= nodeList.valid && edgeList.valid;
    if (views.has(view.id)) {
      report('DUPLICATE_ID', `${path}/id`, `View ID ${String(view.id)} is repeated.`);
      projectable = false;
    } else views.set(view.id, view);
    if (modelElementIds.has(view.id)) {
      report('ID_COLLISION', `${path}/id`, `View ID ${view.id} collides with a canonical node or edge ID.`);
      projectable = false;
    }
    const selectedNodes = new Set(nodeList.ids);
    for (const [itemIndex, id] of nodeList.ids.entries()) if (!nodes.has(id)) {
      report('UNKNOWN_ID', `${path}/nodeIds/${itemIndex}`, `Unknown canonical node ID: ${String(id)}.`);
      projectable = false;
    }
    for (const [itemIndex, id] of edgeList.ids.entries()) {
      const edge = edges.get(id);
      if (!edge) {
        report('UNKNOWN_ID', `${path}/edgeIds/${itemIndex}`, `Unknown canonical edge ID: ${String(id)}.`);
        projectable = false;
      } else if (!selectedNodes.has(edge.from) || !selectedNodes.has(edge.to)) {
        report('EDGE_OUTSIDE_VIEW', `${path}/edgeIds/${itemIndex}`, `Edge ${id} has an endpoint outside view ${view.id}.`);
        projectable = false;
      }
    }
    viewRecords.push({ view, path, projectable });
    if (profiled && projectable && Object.hasOwn(view, 'readingTable')) {
      const problem = readingTableProblem(view.readingTable, nodeList.ids);
      if (problem) report('INVALID_READING_TABLE', path + '/readingTable', problem);
    }
    if (projectable && Object.hasOwn(view, 'readingTree')) {
      const problem = view.family !== 'semantic' ? 'A reading tree requires a semantic view.'
        : readingTreeProblem(view.readingTree, nodeList.ids, edgeList.ids.map(id => edges.get(id)));
      if (problem) report('INVALID_READING_TREE', path + '/readingTree', problem);
    }
  }

  if (profiled && views.has(chain.rootViewId) && views.get(chain.rootViewId).presentationProfile !== model.presentationProfile) report('ROOT_PROFILE_MISMATCH', '/rootViewId', 'The root view profile must match the canonical model profile.');
  if (!views.has(chain.rootViewId)) report('MISSING_ROOT', '/rootViewId', 'rootViewId must name one declared view.');
  const adjacency = new Map([...views.keys()].map(id => [id, []]));
  const linkKeys = new Set();
  const triggerKeys = new Set();
  for (const [index, link] of (Array.isArray(chain.links) ? chain.links : []).slice(0, maxLinks).entries()) {
    const path = `/links/${index}`;
    if (!exactRecord(link, path, LINK_FIELDS)) continue;
    validId(link.fromViewId, `${path}/fromViewId`);
    validId(link.trigger, `${path}/trigger`);
    validId(link.toViewId, `${path}/toViewId`);
    const from = views.get(link.fromViewId);
    if (!from) report('UNKNOWN_VIEW', `${path}/fromViewId`, `Link source view ${String(link.fromViewId)} does not exist.`);
    if (!views.has(link.toViewId)) report('UNKNOWN_VIEW', `${path}/toViewId`, `Link target view ${String(link.toViewId)} does not exist.`);
    if (from && !from.nodeIds.includes(link.trigger) && !from.edgeIds.includes(link.trigger)) {
      report('UNKNOWN_TRIGGER', `${path}/trigger`, `Trigger ${String(link.trigger)} is not present in source view ${link.fromViewId}.`);
    }
    const triggerKey = `${String(link.fromViewId)}\u0000${String(link.trigger)}`;
    if (triggerKeys.has(triggerKey)) {
      report('DUPLICATE_TRIGGER', `${path}/trigger`, `Source view ${String(link.fromViewId)} already uses trigger ${String(link.trigger)}; each source-view trigger must have exactly one target.`);
    }
    triggerKeys.add(triggerKey);
    const key = `${triggerKey}\u0000${String(link.toViewId)}`;
    if (linkKeys.has(key)) report('DUPLICATE_LINK', path, 'The same view link is repeated.');
    linkKeys.add(key);
    if (adjacency.has(link.fromViewId) && views.has(link.toViewId)) adjacency.get(link.fromViewId).push(link.toViewId);
  }

  if (views.has(chain.rootViewId)) {
    const reached = new Set();
    const active = new Set();
    let cycleReported = false;
    const visit = viewId => {
      if (active.has(viewId)) {
        if (!cycleReported) report('LINK_CYCLE', '/links', `View links contain a cycle through ${viewId}.`);
        cycleReported = true;
        return;
      }
      if (reached.has(viewId)) return;
      reached.add(viewId);
      active.add(viewId);
      for (const target of adjacency.get(viewId) || []) visit(target);
      active.delete(viewId);
    };
    visit(chain.rootViewId);
    for (const [id] of views) if (!reached.has(id)) report('UNREACHABLE_VIEW', '/views', `View ${id} is unreachable from rootViewId ${chain.rootViewId}.`);
  }

  const shownEdges = new Set((Array.isArray(chain.views) ? chain.views : []).flatMap(view => Array.isArray(view?.edgeIds) ? view.edgeIds : []));
  if (structured) {
    const shownNodes = new Set((Array.isArray(chain.views) ? chain.views : []).flatMap(view => Array.isArray(view?.nodeIds) ? view.nodeIds : []));
    for (const node of model.nodes) if (!shownNodes.has(node.id)) report('UNREACHABLE_NODE', '/views', `Node ${node.id} appears in no view.`);
    for (const edge of model.edges) if (!shownEdges.has(edge.id)) report('UNREACHABLE_EDGE', '/views', `Edge ${edge.id} appears in no view.`);
  }
  for (const edge of model.edges) if (typeof edge.condition === 'string' && edge.condition.trim() && !shownEdges.has(edge.id)) {
    report('UNREACHABLE_CONDITION', '/views', `Conditioned model edge ${edge.id} appears in no view.`);
  }

  for (const { view, path, projectable } of viewRecords) if (projectable) {
    const projection = projectedModel(model, view);
    const result = validateModel(projection);
    if (profiled && result.valid) for (const diagnostic of structureRoleDiagnostics(projection)) report(diagnostic.code, `${path}/projection${diagnostic.path}`, diagnostic.message);
    for (const diagnostic of result.diagnostics) {
      report('INVALID_VIEW_MODEL', `${path}/projection${diagnostic.path}`, `${diagnostic.code}: ${diagnostic.message}`);
    }
  }
  return finish(chain, diagnostics, truncated);
}

function finish(chain, diagnostics, truncated) {
  if (truncated) diagnostics.push({ code: 'DIAGNOSTIC_LIMIT', path: '', message: 'Further diagnostics omitted after the first 100 errors.' });
  diagnostics.sort((left, right) => left.path.localeCompare(right.path) || left.code.localeCompare(right.code));
  return { chain, diagnostics: deepFreeze(diagnostics) };
}

/** Validate a chain companion without mutating it or changing the canonical model. */
export function validateChain(chain, model) {
  const result = inspectChain(chain, model);
  return { valid: result.diagnostics.length === 0, diagnostics: result.diagnostics };
}

/** Detach and freeze an admitted chain for product consumers. */
export function parseAndValidateChain(chain, model) {
  const result = inspectChain(chain, model);
  if (result.diagnostics.length) throw new ChainValidationError(result.diagnostics);
  return deepFreeze(result.chain);
}
