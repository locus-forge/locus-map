import { enumerateSeedLayouts, checkPlacementHints, areaGeometries } from '@locus-forge/locus-draw/graph-layout';
import { parseAndValidate } from '../contract/index.js';
import { nodeSize } from '../adapter/layout.js';
import { modelCardTemplate } from '../adapter/cards/template.js';
import { toLayoutRequest } from '../adapter/autoLayout/shared.js';
import { buildSceneSkeleton } from '../adapter/skeleton.js';
import { parseReaderTasks, tracesByView, parseThresholds, evaluateThresholds } from '../../scripts/traceability/authoring.mjs';
import { measureElements, CANVASES } from '../../scripts/traceability/view.mjs';

const OBJECTIVES = Object.freeze({ fit: 'maximize', area: 'minimize', detour: 'minimize', pathLength: 'minimize', crossings: 'minimize' });
const contains = (outer, inner) => inner.x >= outer.x && inner.y >= outer.y
  && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;
const reject = (code, message, details = {}) => Object.assign(new Error(message), { code, diagnostics: [{ code, path: '/layout', message }], ...details });
const FIT_WARNINGS = new Set(['PLACEMENT_FIT_DROP', 'PLACEMENT_FIT_UNVERIFIED', 'PLACEMENT_FIT_UNAVAILABLE']);
const hardDiagnostics = rows => rows.filter(row => !FIT_WARNINGS.has(row.code));

/** Transparent no-worse reduction; tradeoffs keep the declared candidate order. */
export function nondominatedCandidates(candidates) {
  return candidates.filter(candidate => !candidates.some(other => other !== candidate
    && Object.entries(OBJECTIVES).every(([key, goal]) => goal === 'maximize' ? other.metrics[key] >= candidate.metrics[key] : other.metrics[key] <= candidate.metrics[key])
    && Object.entries(OBJECTIVES).some(([key, goal]) => goal === 'maximize' ? other.metrics[key] > candidate.metrics[key] : other.metrics[key] < candidate.metrics[key])));
}

function checkAreas(request, boxes) {
  const areas = areaGeometries(request.areas, boxes);
  for (const area of request.areas) {
    const outer = areas.get(area.id);
    if (!outer || area.nodeIds.some(id => !boxes.has(id) || !contains(outer, boxes.get(id)))
      || area.parentId && (!areas.has(area.parentId) || !contains(areas.get(area.parentId), outer))) {
      throw reject('AUTOMATIC_AREA_CONTAINMENT', `Area ${area.id} did not retain its declared containment.`);
    }
  }
}

/** Node-only bounded policy over the paired library, not a routing implementation. */
export function selectAutomaticLayout(input, options, engines, accepted = null) {
  if (!['semantic', 'decision'].includes(input.layout?.family)) throw reject('AUTOMATIC_LAYOUT_FAMILY', 'Fresh layout selection supports semantic and decision only.');
  if (Object.hasOwn(input.layout, 'routes')) throw reject('AUTOMATIC_LAYOUT_PINNED', 'Fresh selection refuses explicit routes.');
  const model = parseAndValidate(input);
  if (!engines?.graphviz || !engines?.Avoid) throw reject('LAYOUT_ENGINES_REQUIRED', 'Initialize the existing layout engines in the layout phase.');
  // Only accepted task budgets enter this policy; never synthesize or relax limits.
  const context = accepted === null ? null : structuredClone(accepted);
  const views = new Map([[context?.viewId ?? model.id, model]]);
  const traces = context ? tracesByView(parseReaderTasks({ schemaVersion: 1, tasks: context.readerTasks }), views) : new Map();
  const thresholds = context ? parseThresholds(context.thresholds, views, traces) : null;
  const sizes = new Map(model.nodes.map(node => [node.id, nodeSize(node, model.layout.family, false, modelCardTemplate(model))]));
  const request = toLayoutRequest(model, sizes);
  // Map request builders retain optional undefined keys; absence is already checked above.
  delete request.routes;
  const enumeration = enumerateSeedLayouts(request, { movableIds: options.movableIds, maxCandidates: 8 });
  const reports = enumeration.rejections.map(record => ({ ...record, status: 'rejected', code: 'AUTOMATIC_LAYOUT_CONSTRAINT' }));
  const admissible = [];
  for (const candidate of enumeration.candidates) {
    const { id, move } = candidate;
    const available = {};
    try {
      const positions = candidate.request.positions;
      // Only declared fresh positions may change; persisted semantics and constraints are retained.
      for (const node of model.nodes) if (!options.movableIds.includes(node.id)
        && JSON.stringify(positions[node.id]) !== JSON.stringify(model.layout.positions[node.id])) throw reject('AUTOMATIC_LAYOUT_IMMOVABLE', 'Candidate changed an undeclared node.');
      const persisted = parseAndValidate({ ...model, layout: { ...model.layout, positions } });
      // Use the production Draw scene builder, including final route/label selection.
      const { layout: geometry, elements } = buildSceneSkeleton(persisted, engines);
      available.warnings = geometry.diagnostics.filter(row => FIT_WARNINGS.has(row.code));
      available.fitComparison = geometry.fitComparison ?? null;
      const problems = [...hardDiagnostics(geometry.diagnostics), ...checkPlacementHints(geometry.boxes, geometry.constraints, 'error')];
      checkAreas(request, geometry.boxes);
      const measured = measureElements(persisted, elements, { source: 'fresh', layout: geometry, viewId: context?.viewId ?? model.id, traces: traces.get(context?.viewId ?? model.id) ?? [] });
      const metrics = { fit: measured.c4.fit, area: measured.fit.width * measured.fit.height,
        detour: measured.c4.detourMax, pathLength: measured.metrics.lengthTotal, crossings: measured.metrics.crossingPairs,
        bends: measured.c4.bendsTotal, fitWarning: measured.c4.fitWarning };
      available.metrics = metrics;
      if (problems.length) throw Object.assign(reject('AUTOMATIC_LAYOUT_CANDIDATE', 'Persisted candidate failed native allocation or placement.'), { diagnostics: problems });
      const collisions = ['cardOverlaps', 'labelOnCard', 'labelOnLabel', 'labelOnForeignEdge', 'edgeForeignCard'];
      if (!measured.c4.complete || collisions.some(key => measured.metrics[key] !== 0)) throw reject('AUTOMATIC_LAYOUT_COLLISION', 'Native-reservation geometry has unresolved collisions.', { measurements: measured.metrics });
      const taskEvaluation = thresholds ? evaluateThresholds(thresholds, [measured]) : null;
      if (taskEvaluation && !taskEvaluation.passed) throw reject('AUTOMATIC_LAYOUT_TASK_BUDGET', 'Candidate exceeds accepted reader-task budgets.', { taskEvaluation });
      if (Object.keys(OBJECTIVES).some(key => !Number.isFinite(metrics[key]))) throw reject('AUTOMATIC_LAYOUT_METRICS', 'Candidate metrics are unavailable.');
      const record = { id, move, status: 'native-feasible', ...available, taskEvaluation };
      reports.push(record); admissible.push({ ...record, model: persisted });
    } catch (error) {
      reports.push({ id, move, ...available, status: 'rejected', code: error.code ?? 'AUTOMATIC_LAYOUT_CANDIDATE',
        diagnostics: error.diagnostics ?? [{ message: error.message }], ...(error.measurements ? { measurements: error.measurements } : {}), ...(error.taskEvaluation ? { taskEvaluation: error.taskEvaluation } : {}) });
    }
  }
  const seedId = enumeration.candidates[0]?.id;
  const seedMetrics = reports.find(record => record.id === seedId)?.metrics;
  const noWorse = admissible.filter(candidate => {
    const pass = seedMetrics && candidate.metrics.fit >= seedMetrics.fit && candidate.metrics.area <= seedMetrics.area;
    if (!pass) Object.assign(reports.find(record => record.id === candidate.id), { status: 'rejected', code: 'AUTOMATIC_LAYOUT_SEED_REGRESSION', reason: 'Reference Fit and graph area must not worsen relative to the fresh seed.' });
    return pass;
  });
  const frontier = nondominatedCandidates(noWorse).sort((a, b) => a.metrics.crossings - b.metrics.crossings
    || b.metrics.fit - a.metrics.fit || a.metrics.detour - b.metrics.detour || a.metrics.pathLength - b.metrics.pathLength
    || enumeration.candidates.findIndex(item => item.id === a.id) - enumeration.candidates.findIndex(item => item.id === b.id));
  const selected = frontier[0];
  const candidateOrder = ['seed', ...Array.from({length:enumeration.attempted-1}, (_,index) => `column-${index+1}`)];
  reports.sort((left,right) => candidateOrder.indexOf(left.id)-candidateOrder.indexOf(right.id));
  const report = { schemaVersion: 1, viewId: context?.viewId ?? model.id, measurementBasis: 'draw-scene-skeleton',
    routing: model.layout.presentation?.routing ?? 'orthogonal', candidateOrder, mode: 'fresh-seed-v1', maxCandidates: 8, objectives: OBJECTIVES,
    tieBreak: 'crossings ascending, Fit descending, detour ascending, path length ascending, declared candidate order',
    seedEligibility: 'reference Fit must not decrease; graph area must not increase', seedMetrics: seedMetrics ?? null,
    attempted: enumeration.attempted, truncated: enumeration.truncated,
    units: { fit: 'reference zoom including label reservations', area: 'graph bounds scene pixels squared', pathLength: 'scene pixels', detour: 'ratio', crossings: 'pairs', bends: 'turns' },
    referenceViewport: CANVASES.application, actualViewportVerified: false,
    acceptedThresholds: thresholds, candidates: reports, nondominated: frontier.map(candidate => candidate.id), selected: selected?.id ?? null,
    selectionReason: selected ? 'First by the declared tie break on the no-worse feasible Pareto frontier.'
      : admissible.length ? 'No feasible candidate preserves seed Fit and graph area.' : 'No candidate passed the feasibility checks; see each candidate code.' };
  if (!selected) {
    // Name each refusal here: the full report does not reach the command line.
    const refusals = reports.map(record => `${record.id}: ${record.diagnostics?.[0]?.code ?? record.code}`).join(', ');
    throw reject('AUTOMATIC_LAYOUT_EXHAUSTED', `No bounded fresh candidate satisfies native allocation and placement (${refusals}); revise the fresh seed or its explicit movable ownership.`, { selectionReport: report });
  }
  return { model: selected.model, report };
}
