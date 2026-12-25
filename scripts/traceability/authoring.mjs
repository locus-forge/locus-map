// Author files read by the traceability measure: reader tasks, thresholds with their closed
// exception list, and placement assertions. Formats are shared with
// skills/locus-map-research/references/build-and-reading.md; they are parsed strictly (no extra fields).
import { MeasureInputError, PLACES } from './view.mjs';

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const nonEmptyString = value => typeof value === 'string' && value.length > 0;

function exactKeys(value, keys, path, diagnostics) {
  for (const key of Object.keys(value)) if (!keys.includes(key)) diagnostics.push({ code: 'UNKNOWN_FIELD', path: `${path}/${key}`, message: `Field ${key} is not part of the format.` });
  for (const key of keys) if (!(key in value)) diagnostics.push({ code: 'MISSING_FIELD', path: `${path}/${key}`, message: `Field ${key} is required.` });
}

function refuseIf(diagnostics, message) {
  if (diagnostics.length) throw new MeasureInputError(message, diagnostics);
}

/** Reader tasks: { schemaVersion: 1, tasks: [{ id, kind: 'trace', question, views, edges } | { id, kind: 'distinction', question }] }. */
export function parseReaderTasks(document) {
  const diagnostics = [];
  if (!isRecord(document)) refuseIf([{ code: 'INVALID_TASKS', path: '$', message: 'Reader tasks must be a JSON object.' }], 'Invalid reader tasks file.');
  exactKeys(document, ['schemaVersion', 'tasks'], '$', diagnostics);
  if (document.schemaVersion !== 1) diagnostics.push({ code: 'UNSUPPORTED_VERSION', path: '$/schemaVersion', message: 'Only reader tasks schemaVersion 1 is supported.' });
  const tasks = Array.isArray(document.tasks) ? document.tasks : [];
  if (!Array.isArray(document.tasks) || !tasks.length) diagnostics.push({ code: 'INVALID_TASKS', path: '$/tasks', message: 'tasks must be a non-empty array.' });
  const ids = new Set();
  tasks.forEach((task, index) => {
    const path = `$/tasks/${index}`;
    if (!isRecord(task)) { diagnostics.push({ code: 'INVALID_TASK', path, message: 'A task must be an object.' }); return; }
    if (!['trace', 'distinction'].includes(task.kind)) { diagnostics.push({ code: 'INVALID_TASK_KIND', path: `${path}/kind`, message: 'kind must be trace or distinction.' }); return; }
    exactKeys(task, task.kind === 'trace' ? ['id', 'kind', 'question', 'views', 'edges'] : ['id', 'kind', 'question'], path, diagnostics);
    for (const key of ['id', 'question']) if (!nonEmptyString(task[key])) diagnostics.push({ code: 'INVALID_TASK', path: `${path}/${key}`, message: `${key} must be a non-empty string.` });
    if (ids.has(task.id)) diagnostics.push({ code: 'DUPLICATE_TASK', path: `${path}/id`, message: `Task id ${task.id} is repeated.` });
    ids.add(task.id);
    if (task.kind !== 'trace') return;
    for (const key of ['views', 'edges']) {
      if (!Array.isArray(task[key]) || !task[key].length || !task[key].every(nonEmptyString)) {
        diagnostics.push({ code: 'INVALID_TRACE', path: `${path}/${key}`, message: `${key} must be a non-empty array of IDs.` });
      }
    }
  });
  refuseIf(diagnostics, 'Invalid reader tasks file.');
  return tasks;
}

/**
 * Check every trace against the views it names before anything is measured: each view exists,
 * each edge exists in that view, and each edge starts where the previous one ends.
 * @param {object[]} tasks parsed reader tasks
 * @param {Map<string, object>} views projected model per view id of the measured document
 * @returns {Map<string, {id:string, edges:string[]}[]>} traces per view id
 */
export function tracesByView(tasks, views) {
  const diagnostics = [], result = new Map([...views.keys()].map(id => [id, []]));
  for (const task of tasks.filter(item => item.kind === 'trace')) {
    for (const viewId of task.views) {
      const model = views.get(viewId);
      if (!model) { diagnostics.push({ code: 'TRACE_VIEW_UNKNOWN', path: `${task.id}/${viewId}`, message: `Trace ${task.id} names view ${viewId}, which is not in the measured document.` }); continue; }
      const edges = new Map(model.edges.map(edge => [edge.id, edge]));
      let valid = true;
      task.edges.forEach((id, index) => {
        if (!edges.has(id)) {
          valid = false;
          diagnostics.push({ code: 'TRACE_EDGE_MISSING', path: `${task.id}/${viewId}/${id}`, message: `Trace ${task.id} edge ${id} is not in view ${viewId}.` });
          return;
        }
        if (task.edges.indexOf(id) !== index) {
          valid = false;
          diagnostics.push({ code: 'TRACE_REPEATED_EDGE', path: `${task.id}/${viewId}/${id}`, message: `Trace ${task.id} uses edge ${id} twice.` });
        }
        const previous = edges.get(task.edges[index - 1]);
        if (index > 0 && previous && previous.to !== edges.get(id).from) {
          valid = false;
          diagnostics.push({ code: 'TRACE_BROKEN', path: `${task.id}/${viewId}/${id}`, message: `Trace ${task.id} breaks in view ${viewId}: ${task.edges[index - 1]} ends at ${previous.to}, ${id} starts at ${edges.get(id).from}.` });
        }
      });
      if (valid) result.get(viewId).push({ id: task.id, edges: task.edges });
    }
  }
  refuseIf(diagnostics, 'A reader trace is not a connected directed path in its view.');
  return result;
}

/** Placement assertions: { schemaVersion: 1, placements: [{ view, node, place: top|bottom|left|right }] }. */
export function parsePlacements(document, views) {
  const diagnostics = [];
  if (!isRecord(document)) refuseIf([{ code: 'INVALID_PLACEMENTS', path: '$', message: 'Placements must be a JSON object.' }], 'Invalid placements file.');
  exactKeys(document, ['schemaVersion', 'placements'], '$', diagnostics);
  if (document.schemaVersion !== 1) diagnostics.push({ code: 'UNSUPPORTED_VERSION', path: '$/schemaVersion', message: 'Only placements schemaVersion 1 is supported.' });
  const result = new Map([...views.keys()].map(id => [id, []]));
  (Array.isArray(document.placements) ? document.placements : []).forEach((item, index) => {
    const path = `$/placements/${index}`;
    if (!isRecord(item)) { diagnostics.push({ code: 'INVALID_PLACEMENT', path, message: 'A placement must be an object.' }); return; }
    exactKeys(item, ['view', 'node', 'place'], path, diagnostics);
    const model = views.get(item.view);
    if (!model) diagnostics.push({ code: 'PLACEMENT_VIEW_UNKNOWN', path: `${path}/view`, message: `View ${item.view} is not in the measured document.` });
    else if (!model.nodes.some(node => node.id === item.node)) diagnostics.push({ code: 'PLACEMENT_NODE_UNKNOWN', path: `${path}/node`, message: `Node ${item.node} is not in view ${item.view}.` });
    if (!PLACES.includes(item.place)) diagnostics.push({ code: 'INVALID_PLACE', path: `${path}/place`, message: `place must be one of ${PLACES.join(', ')}.` });
    if (model && PLACES.includes(item.place)) result.get(item.view).push({ node: item.node, place: item.place, source: 'placements file' });
  });
  if (!Array.isArray(document.placements)) diagnostics.push({ code: 'INVALID_PLACEMENTS', path: '$/placements', message: 'placements must be an array.' });
  refuseIf(diagnostics, 'Invalid placements file.');
  return result;
}

const count = predicate => ({ value: predicate, aggregate: 'sum' });
/** Metrics that belong to single edges, so a named edge exception can apply to them. */
export const EDGE_METRICS = Object.freeze({
  reversals: { value: edge => edge.reversals, aggregate: 'sum' },
  spurs: { value: edge => edge.spurs, aggregate: 'sum' },
  uTurns: { value: edge => edge.uTurns, aggregate: 'sum' },
  excessPathMax: { value: edge => edge.excessPath, aggregate: 'max' },
  excessPathTotal: { value: edge => edge.excessPath, aggregate: 'sum' },
  detourCardMax: { value: edge => edge.detourCard, aggregate: 'max' },
  lengthTotal: { value: edge => edge.length, aggregate: 'sum' },
  bendsMax: { value: edge => edge.bends, aggregate: 'max' },
  bendsTotal: { value: edge => edge.bends, aggregate: 'sum' },
  cardHugs: { value: edge => edge.hugs, aggregate: 'sum' },
  edgesWithCrossing: count(edge => Number(edge.crossings > 0)),
  bentEdges: count(edge => Number(edge.bends > 0)),
  edgesOverOneBend: count(edge => Number(edge.bends > 1)),
  alignedButBent: count(edge => Number(edge.alignedButBent)),
  zigzags: count(edge => Number(edge.zigzag)),
  leftwardEdges: count(edge => Number(edge.leftward)),
  edgeForeignCard: { value: edge => edge.foreignCards, aggregate: 'sum' },
  backEnds: { value: edge => edge.backEnds, aggregate: 'sum' },
  nonFacingEnds: { value: edge => edge.nonFacingEnds, aggregate: 'sum' },
  labelNoSlot: { value: edge => edge.labelNoSlot, aggregate: 'sum' },
  labelOnCard: { value: edge => edge.labelOnCard, aggregate: 'sum' },
  labelOnForeignEdge: { value: edge => edge.labelOnForeignEdge, aggregate: 'sum' },
});

/**
 * Every metric name a thresholds file may use, known before anything is built. Tests check these
 * lists against the keys a measured view actually reports.
 */
export const METRIC_NAMES = Object.freeze({
  view: Object.freeze(['nodeCount', 'edgeCount', 'crossingPairs', 'crossingSites', 'edgesWithCrossing', 'forks', 'closeParallelRuns',
    'sharedRuns', 'touches', 'portInversions', 'cardHugs', 'cardOverlaps', 'reversals', 'spurs', 'uTurns', 'excessPathMax',
    'excessPathTotal', 'detourCardMax', 'lengthTotal', 'bendsMax', 'bendsTotal', 'bentEdges', 'edgesOverOneBend', 'straightShare',
    'atMostOneBendShare', 'alignedButBent', 'zigzags', 'leftwardEdges', 'labelOnCard', 'labelOnLabel', 'labelOnForeignEdge',
    'edgeForeignCard', 'backEnds', 'nonFacingEnds', 'sharedEndpointPairs', 'labelNoSlot', 'placementUnmet']),
  trace: Object.freeze(['crossings', 'crossingSites', 'internalCrossings', 'forks', 'closeParallelRuns', 'sharedRuns', 'touches',
    'reversals', 'excessPath', 'bends', 'researchAmbiguousForks']),
  /** Numeric inspectC4Layout metrics, plus the two booleans as 0/1 failure counts. */
  c4: Object.freeze(['sharedEndpointPairs', 'edgeForeignCardIntersections', 'backExits', 'backEntries', 'nonFacingEnds', 'detourMax',
    'detourNoCorridor', 'labelCardOverlaps', 'labelLabelOverlaps', 'labelForeignEdgeOverlaps', 'bendsTotal', 'bendsMax',
    'edgesOverBendLimit', 'fit', 'incomplete', 'initiatorsNotOnTop']),
});

/** Why a threshold metric name is unknown for a view, or null when it is valid. */
function unknownMetric(metric, viewTraces) {
  if (metric.startsWith('trace.')) {
    const [, taskId, name, ...rest] = metric.split('.');
    if (rest.length || !taskId || !name) return 'Use trace.<taskId>.<name>.';
    if (viewTraces && !viewTraces.some(trace => trace.id === taskId)) return `No reader trace ${taskId} is measured in this view.`;
    return METRIC_NAMES.trace.includes(name) ? null : `Unknown trace metric ${name}; use one of ${METRIC_NAMES.trace.join(', ')}.`;
  }
  if (metric.startsWith('c4.')) return METRIC_NAMES.c4.includes(metric.slice(3)) ? null : `Unknown inspectC4Layout check ${metric.slice(3)}; use one of ${METRIC_NAMES.c4.join(', ')}.`;
  return METRIC_NAMES.view.includes(metric) ? null : `Unknown metric ${metric}.`;
}

/** Resolve a threshold metric name to its value in one measured view; undefined = unknown name. */
export function viewValue(record, metric) {
  if (metric.startsWith('trace.')) {
    const [, taskId, name] = metric.split('.');
    return record.traces[taskId]?.[name];
  }
  if (metric.startsWith('c4.')) {
    const name = metric.slice(3);
    if (name === 'incomplete') return Number(!record.c4.complete);
    if (name === 'initiatorsNotOnTop') return Number(!record.c4.initiatorsOnTop);
    return record.c4[name] === null || typeof record.c4[name] === 'number' ? record.c4[name] : undefined;
  }
  return record.metrics[metric];
}

/** Thresholds v1 uses numeric maxima. V2 uses {min?,max?}; edge exceptions still relax only maxima. */
/**
 * @param {object} document thresholds JSON
 * @param {Map<string, object>} views projected model per view id
 * @param {Map<string, {id:string}[]>} [traces] checked reader traces per view id (tracesByView). The measure
 *   always passes them, so trace.<taskId> must name a trace of that view; a caller that omits them (a
 *   format check without a model) gets only the metric name checks.
 */
export function parseThresholds(document, views, traces = null) {
  const diagnostics = [];
  if (!isRecord(document)) refuseIf([{ code: 'INVALID_THRESHOLDS', path: '$', message: 'Thresholds must be a JSON object.' }], 'Invalid thresholds file.');
  exactKeys(document, ['schemaVersion', 'views', 'exceptions'], '$', diagnostics);
  if (![1, 2].includes(document.schemaVersion)) diagnostics.push({ code: 'UNSUPPORTED_VERSION', path: '$/schemaVersion', message: 'Only thresholds schemaVersion 1 or 2 is supported.' });
  if (!isRecord(document.views)) diagnostics.push({ code: 'INVALID_THRESHOLDS', path: '$/views', message: 'views must be an object.' });
  if (!Array.isArray(document.exceptions)) diagnostics.push({ code: 'INVALID_THRESHOLDS', path: '$/exceptions', message: 'exceptions must be an array.' });
  refuseIf(diagnostics, 'Invalid thresholds file.');
  for (const [viewId, limits] of Object.entries(document.views)) {
    if (!views.has(viewId)) diagnostics.push({ code: 'THRESHOLD_VIEW_UNKNOWN', path: `$/views/${viewId}`, message: `View ${viewId} is not in the measured document.` });
    if (!isRecord(limits)) { diagnostics.push({ code: 'INVALID_THRESHOLDS', path: `$/views/${viewId}`, message: 'Limits must be an object.' }); continue; }
    for (const [metric, limit] of Object.entries(limits)) {
      const path = `$/views/${viewId}/${metric}`;
      if (document.schemaVersion === 1) {
        if (!Number.isFinite(limit)) diagnostics.push({ code: 'INVALID_LIMIT', path, message: 'A schema-v1 limit must be a finite numeric maximum.' });
      } else if (!isRecord(limit)) diagnostics.push({ code: 'INVALID_LIMIT', path, message: 'A schema-v2 limit must be an object with min, max, or both.' });
      else {
        exactKeys(limit, [...(Object.hasOwn(limit, 'min') ? ['min'] : []), ...(Object.hasOwn(limit, 'max') ? ['max'] : [])], path, diagnostics);
        if (!Object.hasOwn(limit, 'min') && !Object.hasOwn(limit, 'max')) diagnostics.push({ code: 'INVALID_LIMIT', path, message: 'A schema-v2 limit needs min, max, or both.' });
        for (const key of ['min', 'max']) if (Object.hasOwn(limit, key) && !Number.isFinite(limit[key])) diagnostics.push({ code: 'INVALID_LIMIT', path: `${path}/${key}`, message: `${key} must be finite.` });
        if (Number.isFinite(limit.min) && Number.isFinite(limit.max) && limit.min > limit.max) diagnostics.push({ code: 'INVALID_LIMIT', path, message: 'Threshold min must not exceed max.' });
      }
      const reason = unknownMetric(metric, traces ? traces.get(viewId) || [] : null);
      if (reason) diagnostics.push({ code: 'THRESHOLD_UNKNOWN_METRIC', path: `$/views/${viewId}/${metric}`, message: reason });
    }
  }
  const seen = new Set();
  document.exceptions.forEach((exception, index) => {
    const path = `$/exceptions/${index}`;
    if (!isRecord(exception)) { diagnostics.push({ code: 'INVALID_EXCEPTION', path, message: 'An exception must be an object.' }); return; }
    exactKeys(exception, ['view', 'edge', 'metric', 'limit', 'reason'], path, diagnostics);
    const limits = document.views[exception.view];
    if (!isRecord(limits) || !(exception.metric in limits)) {
      diagnostics.push({ code: 'EXCEPTION_WITHOUT_THRESHOLD', path, message: `Exception for ${exception.view}/${exception.metric} has no threshold to relax.` });
    }
    const threshold = limits?.[exception.metric];
    if (document.schemaVersion === 2 && (!isRecord(threshold) || !Object.hasOwn(threshold, 'max') || Object.hasOwn(threshold, 'min'))) {
      diagnostics.push({ code: 'INVALID_EXCEPTION', path, message: 'Edge exceptions require a schema-v2 max threshold without min.' });
    }
    if (!EDGE_METRICS[exception.metric]) {
      diagnostics.push({ code: 'EXCEPTION_METRIC_NOT_PER_EDGE', path: `${path}/metric`, message: `Metric ${exception.metric} is not a per-edge metric; only ${Object.keys(EDGE_METRICS).join(', ')} take edge exceptions.` });
    }
    const model = views.get(exception.view);
    if (model && !model.edges.some(edge => edge.id === exception.edge)) {
      diagnostics.push({ code: 'EXCEPTION_EDGE_UNKNOWN', path: `${path}/edge`, message: `Edge ${exception.edge} is not in view ${exception.view}.` });
    }
    if (!Number.isFinite(exception.limit)) diagnostics.push({ code: 'INVALID_LIMIT', path: `${path}/limit`, message: 'An exception limit must be a finite number.' });
    if (!nonEmptyString(exception.reason)) diagnostics.push({ code: 'INVALID_EXCEPTION', path: `${path}/reason`, message: 'An exception needs a reason.' });
    const key = `${exception.view}|${exception.edge}|${exception.metric}`;
    if (seen.has(key)) diagnostics.push({ code: 'DUPLICATE_EXCEPTION', path, message: `Exception ${key} is repeated.` });
    seen.add(key);
  });
  refuseIf(diagnostics, 'Invalid thresholds file.');
  return document;
}

/**
 * Pass or fail per threshold. The thresholds file's exceptions are the closed list: an edge over a
 * limit passes only if an exception names that view, edge and metric, and stays within its limit.
 * @param {object} thresholds parsed thresholds
 * @param {object[]} records measured views
 */
export function evaluateThresholds(thresholds, records) {
  const checks = [], diagnostics = [], skippedViews = [];
  const warnings = [];
  for (const [viewId, limits] of Object.entries(thresholds.views)) {
    const record = records.find(item => item.view === viewId);
    if (!record) { skippedViews.push(viewId); continue; }
    for (const [metric, limit] of Object.entries(limits)) {
      const value = viewValue(record, metric);
      if (value === undefined) {
        diagnostics.push({ code: 'THRESHOLD_UNKNOWN_METRIC', path: `$/views/${viewId}/${metric}`, message: `Metric ${metric} is not reported for view ${viewId}.` });
        continue;
      }
      const exceptions = thresholds.exceptions.filter(item => item.view === viewId && item.metric === metric);
      const definition = EDGE_METRICS[metric];
      const bounds = thresholds.schemaVersion === 1 ? { max: limit } : limit;
      if (thresholds.schemaVersion === 1 && metric === 'c4.fit') warnings.push({
        code: 'LEGACY_FIT_UPPER_BOUND', severity: 'warning', path: `$/views/${viewId}/${metric}`,
        message: 'Numeric c4.fit keeps its legacy upper-bound meaning; use thresholds schemaVersion 2 with {min} for readability.',
      });
      if (value === null) { checks.push({ view: viewId, metric, limit, value, pass: false, note: 'not measured in this mode' }); continue; }
      const within = candidate => (bounds.min === undefined || candidate >= bounds.min) && (bounds.max === undefined || candidate <= bounds.max);
      if (!definition || bounds.min !== undefined) {
        checks.push({ view: viewId, metric, limit, value, pass: within(value), ...(thresholds.schemaVersion === 2 ? { min: bounds.min, max: bounds.max } : {}) });
        continue;
      }
      const excepted = new Set(exceptions.map(item => item.edge));
      const values = record.edges.map(edge => ({ id: edge.id, value: definition.value(edge) ?? 0 }));
      const rest = values.filter(item => !excepted.has(item.id)).map(item => item.value);
      const restValue = definition.aggregate === 'sum' ? rest.reduce((sum, item) => sum + item, 0) : Math.max(0, ...rest);
      const exceptionResults = exceptions.map(item => {
        const edgeValue = values.find(entry => entry.id === item.edge).value;
        const needed = definition.aggregate === 'sum' ? edgeValue > 0 : edgeValue > bounds.max;
        return { edge: item.edge, value: edgeValue, limit: item.limit, reason: item.reason, pass: edgeValue <= item.limit, used: needed };
      });
      const offenders = values.filter(item => !excepted.has(item.id) && (definition.aggregate === 'sum' ? item.value > 0 : item.value > bounds.max));
      checks.push({
        view: viewId, metric, limit, value: Number.isFinite(value) ? value : null, valueWithoutExceptions: Number(restValue.toFixed(3)),
        pass: restValue <= bounds.max && exceptionResults.every(item => item.pass),
        ...(exceptionResults.length ? { exceptions: exceptionResults } : {}),
        ...(offenders.length ? { edges: offenders } : {}),
      });
    }
  }
  refuseIf(diagnostics, 'Thresholds name metrics the measure does not report.');
  const unusedExceptions = checks.flatMap(check => (check.exceptions || []).filter(item => !item.used).map(item => ({ view: check.view, metric: check.metric, edge: item.edge })));
  return { passed: checks.every(check => check.pass), checks, failed: checks.filter(check => !check.pass), warnings, unusedExceptions, skippedViews };
}
