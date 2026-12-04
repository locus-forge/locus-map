import { isChainBundleVersion } from '../../src/contract/documentVersions.js';
// Orchestration shared by the CLI and the tests: open a document (fresh model/chain or a saved
// Locus Map file), check author files, measure views, evaluate thresholds, keep the journal.
import { readFile, readdir, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { admitCueModel, initLayoutEngines, inspectSavedSemanticScene, projectView } from '../../src/adapter/index.js';
import { loadBundle, loadChainBundle } from '../../src/bundle/index.js';
import { evaluateThresholds, parsePlacements, parseReaderTasks, parseThresholds, tracesByView, viewValue } from './authoring.mjs';
import { openJournal, requireAuthorFiles } from './journal.mjs';
import { DEFINITIONS } from './metrics.mjs';
import { MeasureInputError, freshView, measureElements, measurementCanvases } from './view.mjs';
import { runBrowserBuild } from '../../src/authoring/browserBuild.mjs';

export const MEASURE_SCHEMA_VERSION = 1;
/**
 * §4.1 zero checks; "labels passed" in the robustness matrix requires every one of them.
 * The measure's own counters (placed-label overlaps included) plus the inspectC4Layout zeros of §4.1
 * (complete, nonFacingEnds, its estimated label overlaps, detourNoCorridor). inspectC4Layout runs on every measured view (sequence views are
 * not measured), so these apply to every measured model alike. Non-zero §4.1 limits (detourMax
 * ≤ 1.6, bends per edge, initiatorsOnTop with its side-node exception) stay in thresholds files.
 */
export const HARD_ZERO_METRICS = Object.freeze([
  'edgeForeignCard', 'cardOverlaps', 'labelNoSlot', 'labelOnCard', 'labelOnLabel', 'labelOnForeignEdge',
  'sharedEndpointPairs', 'backEnds', 'portInversions', 'cardHugs', 'nonFacingEnds',
  'c4.incomplete', 'c4.labelCardOverlaps', 'c4.labelLabelOverlaps', 'c4.labelForeignEdgeOverlaps', 'c4.detourNoCorridor',
]);

export async function readJson(path) {
  let text;
  try { text = await readFile(path, 'utf8'); } catch (error) {
    throw new MeasureInputError(`Cannot read ${path}.`, [{ code: 'FILE_UNREADABLE', path, message: error.message }]);
  }
  try { return { text, json: JSON.parse(text) }; } catch (error) {
    throw new MeasureInputError(`${path} is not JSON.`, [{ code: 'INVALID_JSON', path, message: error.message }]);
  }
}

let enginesPromise;
const engines = () => (enginesPromise ||= initLayoutEngines());

function chainViews(model, chain) {
  return new Map(chain.views.map(view => [view.id, projectView(model, chain, view.id)]));
}

/** Default view selection: every view except sequence views, which libavoid does not route. */
function selectViews(views, requested) {
  if (requested?.length) {
    const unknown = requested.filter(id => !views.has(id));
    if (unknown.length) throw new MeasureInputError('Unknown view requested.', unknown.map(id => ({ code: 'VIEW_UNKNOWN', path: id, message: `View ${id} is not in the document.` })));
    return requested;
  }
  return [...views].filter(([, model]) => model.layout?.family !== 'sequence').map(([id]) => id);
}

/**
 * Open the document to measure.
 * Fresh: { model, chain? } paths (a chain projects each view; without it the model is one view).
 * Saved: { scene } path to a chain file (bundle v3/v4), a bundle v1 or a bare .excalidraw scene; a bare
 * scene needs { model } and, for a chain view, { chain, view }.
 */
export async function openDocument({ model: modelPath, chain: chainPath, scene: scenePath, view }) {
  if (scenePath) {
    const { text, json } = await readJson(scenePath);
    if (isChainBundleVersion(json?.manifest?.version)) {
      const loaded = await loadChainBundle(text);
      const views = chainViews(loaded.model, loaded.chain);
      return { kind: 'scene', format: `chain-bundle-v${json.manifest.version}`, views, elementsFor: id => loaded.scenes[id].elements, fresh: { model: loaded.model, chain: loaded.chain } };
    }
    if (json?.manifest?.version === 1) {
      const loaded = await loadBundle(text);
      return { kind: 'scene', format: 'bundle-v1', views: new Map([[loaded.model.id, loaded.model]]), elementsFor: () => loaded.scene.elements, fresh: { model: loaded.model, chain: null } };
    }
    if (json?.type === 'excalidraw' && Array.isArray(json.elements)) {
      if (!modelPath) throw new MeasureInputError('A bare scene needs its model.', [{ code: 'SCENE_NEEDS_MODEL', path: scenePath, message: 'Pass --model (and --chain with --view for a chain view).' }]);
      if (chainPath && !view) throw new MeasureInputError('A bare chain-view scene needs its view ID.', [{ code: 'SCENE_NEEDS_VIEW', path: scenePath, message: 'Pass --view with --chain.' }]);
      const model = (await readJson(modelPath)).json;
      const chain = chainPath ? (await readJson(chainPath)).json : null;
      const projected = chain ? projectView(model, chain, view) : model;
      // A bare scene has passed no loader: apply the same semantic admission the bundle loaders use
      // (bindings to the right cards, arrowheads, bound labels, identities).
      const admission = inspectSavedSemanticScene(await admitCueModel(projected), json);
      if (!admission.valid) throw new MeasureInputError(`Scene ${scenePath} does not match its model.`, admission.diagnostics);
      return { kind: 'scene', format: 'excalidraw', views: new Map([[projected.id, projected]]), elementsFor: () => json.elements,
        fresh: { model, chain, views: chain ? [view] : undefined } };
    }
    throw new MeasureInputError('Unsupported saved document.', [{ code: 'UNSUPPORTED_DOCUMENT', path: scenePath, message: 'Expected a chain file (bundle v3/v4), a bundle v1 or an Excalidraw scene.' }]);
  }
  if (!modelPath) throw new MeasureInputError('Nothing to measure.', [{ code: 'NO_INPUT', path: '$', message: 'Pass --model [--chain] or --scene.' }]);
  const model = (await readJson(modelPath)).json;
  const chain = chainPath ? (await readJson(chainPath)).json : null;
  return { kind: 'fresh', format: chain ? 'model+chain' : 'model', model, chain, views: chain ? chainViews(model, chain) : new Map([[model.id, model]]) };
}

/** Measure one opened document's selected views. */
export async function measureViews(document, { views: requested, traces = new Map(), placements = new Map(), shortestPaths = true,
  chromiumPath, viewport, browserBuilder = runBrowserBuild, browserResolver = browserBuilder.resolveExecutable } = {}) {
  measurementCanvases(viewport);
  const records = [];
  const selectedViews = selectViews(document.views, requested);
  let browser;
  for (const viewId of selectedViews) {
    const options = { viewId, traces: traces.get(viewId) || [], placements: placements.get(viewId) || [], shortestPaths, viewport };
    if (document.kind === 'fresh') {
      const component = document.views.get(viewId).layout?.family === 'component';
      const fresh = freshView(document.model, document.chain, viewId, component ? undefined : await engines());
      let elements = fresh.elements;
      if (component) {
        browser ??= await browserResolver?.({ chromiumPath });
        // Independently render this projection, never the loaded saved elements.
        // Native component labels have no router box; only the official scene
        // supplies their actual dimensions and placement.
        const result = await browserBuilder({ projectRoot: fileURLToPath(new URL('../../', import.meta.url)),
          model: fresh.model, browser, chromiumPath, viewport });
        elements = result.scenes?.[viewId]?.elements;
      }
      records.push(measureElements(fresh.model, elements, { ...options, source: 'fresh', layout: fresh.layout }));
    } else {
      records.push(measureElements(document.views.get(viewId), document.elementsFor(viewId), { ...options, source: 'scene' }));
    }
  }
  return records;
}

/** Fields compared between a saved scene and its fresh build (S8). */
const UNCOMPARABLE = Object.freeze({
  labelNoSlot: 'A saved scene carries no router diagnostics; the placed labels are compared instead (labelOnCard, labelOnLabel, labelOnForeignEdge, labelPlaced).',
});

/**
 * Compare a saved scene's measure with the fresh build of the same model (S8). Every metric, the
 * inspectC4Layout checks, Fit, and per edge the drawn points, bindings, arrowheads and placed-label
 * counters must be equal. LABEL_NO_SLOT is reported as incomparable and never counts as a pass; its
 * equivalent is the placed-label comparison above.
 */
export function compareMeasures(freshRecords, savedRecords) {
  const freshIds = freshRecords.map(row => row.view), savedIds = savedRecords.map(row => row.view);
  if (!freshIds.length || new Set(freshIds).size !== freshIds.length || new Set(savedIds).size !== savedIds.length
      || JSON.stringify([...freshIds].sort()) !== JSON.stringify([...savedIds].sort())) {
    throw new MeasureInputError('Comparison needs the same nonempty set of distinct measured views.', [
      { code: 'COMPARE_VIEW_SET', path: '/views', message: 'Empty, omitted, extra or duplicate measurements cannot prove preservation.' },
    ]);
  }
  const views = savedRecords.map(saved => {
    const fresh = freshRecords.find(record => record.view === saved.view);
    const rows = [];
    const add = (field, a, b) => rows.push({ field, fresh: a, saved: b, status: JSON.stringify(a) === JSON.stringify(b) ? 'equal' : 'different' });
    for (const key of Object.keys(fresh.metrics)) {
      if (UNCOMPARABLE[key]) rows.push({ field: `metrics.${key}`, fresh: fresh.metrics[key], saved: saved.metrics[key], status: 'incomparable', note: UNCOMPARABLE[key] });
      else add(`metrics.${key}`, fresh.metrics[key], saved.metrics[key]);
    }
    for (const key of Object.keys(fresh.c4)) add(`c4.${key}`, fresh.c4[key], saved.c4[key]);
    for (const key of Object.keys(fresh.fit)) add(`fit.${key}`, fresh.fit[key], saved.fit[key]);
    for (const edge of fresh.edges) {
      const other = saved.edges.find(item => item.id === edge.id);
      for (const key of ['points', 'bindings', 'arrowheads', 'labelPlaced', 'labelOnCard', 'labelOnForeignEdge']) add(`edges.${edge.id}.${key}`, edge[key], other?.[key]);
    }
    for (const [id, trace] of Object.entries(fresh.traces)) add(`traces.${id}`, trace, saved.traces[id]);
    return { view: saved.view, matches: rows.every(row => row.status === 'equal' || row.status === 'incomparable'),
      different: rows.filter(row => row.status === 'different'), incomparable: rows.filter(row => row.status === 'incomparable') };
  });
  return { matches: views.every(view => view.matches), views };
}

function refuse(code, message, path = '$') {
  throw new MeasureInputError(message, [{ code, path, message }]);
}

/**
 * The full measure run used by the CLI. Order of effects:
 * 1. refuse missing journal inputs and unsupported option combinations (nothing written);
 * 2. open the document, check reader tasks and traces, placements, and thresholds including every
 *    metric name (nothing written on refusal);
 * 3. journal: the first `build` event, or an order violation for author files edited after it;
 * 4. begin-build stops here: no layout, exit 0;
 * 5. build and measure (and, with compareFresh, the saved scene and its fresh build);
 * 6. thresholds (on the fresh build when comparing), comparison, journal `measure` event.
 * passed = thresholds pass && saved matches fresh (when comparing) && no journal order violation.
 * @param {{model?:string, chain?:string, scene?:string, view?:string, views?:string[], tasks?:string,
 *   thresholds?:string, placements?:string, journal?:string, compareFresh?:boolean, beginBuild?:boolean,
 *   shortestPaths?:boolean, now?:Date}} options
 * @param {{measureViews?: Function}} seams test seam: replaces the build-and-measure step
 */
export async function runMeasure(options, { measureViews: measure = measureViews } = {}) {
  measurementCanvases(options.viewport);
  if (options.journal) requireAuthorFiles(options.journal, options);
  if (options.beginBuild) {
    if (!options.journal) refuse('BEGIN_BUILD_NEEDS_JOURNAL', '--begin-build records the first build in a journal: pass --journal, --tasks and --thresholds.');
    if (options.scene || options.compareFresh) refuse('BEGIN_BUILD_NEEDS_MODEL', '--begin-build takes the canonical --model and --chain, not a saved scene.');
  }
  if (options.compareFresh) {
    if (!options.scene) refuse('COMPARE_NEEDS_SCENE', '--compare-fresh compares a saved --scene with its fresh build.');
    // Traces are part of what S8 compares; a comparison without them would silently skip that part.
    if (!options.tasks) refuse('COMPARE_NEEDS_TASKS', '--compare-fresh needs --tasks so the reader traces are compared too.');
  }
  const document = await openDocument(options);
  const tasks = options.tasks ? parseReaderTasks((await readJson(options.tasks)).json) : [];
  const traces = tracesByView(tasks, document.views);
  const placements = options.placements ? parsePlacements((await readJson(options.placements)).json, document.views) : new Map();
  const thresholds = options.thresholds ? parseThresholds((await readJson(options.thresholds)).json, document.views, traces) : null;
  const builds = document.kind === 'fresh' || Boolean(options.compareFresh);
  // The first build event is written here, after every author file passed and before any layout runs.
  const journal = options.journal
    ? await openJournal(options.journal, { tasks: options.tasks, thresholds: options.thresholds, builds, via: options.beginBuild ? 'begin-build' : 'measure', now: options.now })
    : null;
  const input = { source: document.kind, format: document.format, model: options.model ?? null, chain: options.chain ?? null, scene: options.scene ?? null,
    tasks: options.tasks ?? null, thresholds: options.thresholds ?? null, placements: options.placements ?? null, ...(options.viewport ? { viewport: options.viewport } : {}) };
  const journalSummary = () => ({ path: journal.path, firstBuildAt: journal.firstBuildAt, orderViolations: journal.violations, appended: journal.appended.map(event => event.event) });
  if (options.beginBuild) {
    return { tool: 'measure-traceability', mode: 'begin-build', schemaVersion: MEASURE_SCHEMA_VERSION, input, passed: journal.violations.length === 0,
      checked: { views: [...document.views.keys()], traces: Object.fromEntries([...traces].map(([id, list]) => [id, list.map(trace => trace.id)])) },
      journal: journalSummary() };
  }
  const shortestPaths = options.shortestPaths ?? true;
  const records = await measure(document, { views: options.views, traces, placements, shortestPaths, chromiumPath: options.chromiumPath, viewport: options.viewport });
  let comparison = null, freshRecords = null;
  if (options.compareFresh) {
    const fresh = { kind: 'fresh', model: document.fresh.model, chain: document.fresh.chain, views: document.views };
    freshRecords = await measure(fresh, { views: options.views ?? document.fresh.views, traces, placements, shortestPaths, chromiumPath: options.chromiumPath, viewport: options.viewport });
    comparison = compareMeasures(freshRecords, records);
    comparison.tracesCompared = Object.fromEntries(records.map(record => [record.view, Object.keys(record.traces)]));
  }
  // Thresholds judge the build the author made: the fresh build when comparing. A saved scene
  // cannot report LABEL_NO_SLOT; it has to match the fresh build instead.
  const evaluation = thresholds ? evaluateThresholds(thresholds, freshRecords ?? records) : null;
  const passed = (evaluation ? evaluation.passed : true) && !(journal?.violations.length) && (comparison ? comparison.matches : true);
  const result = {
    tool: 'measure-traceability', schemaVersion: MEASURE_SCHEMA_VERSION, input,
    definitions: DEFINITIONS,
    passed,
    thresholds: evaluation ? { appliedTo: freshRecords ? 'fresh build' : document.kind === 'fresh' ? 'fresh build' : 'saved scene', ...evaluation } : null,
    comparison,
    journal: null,
    views: records,
    ...(freshRecords ? { freshViews: freshRecords } : {}),
  };
  if (journal) {
    await journal.finish({ source: document.kind, views: records.map(record => record.view), passed,
      failedChecks: evaluation ? evaluation.failed.map(check => `${check.view}/${check.metric}`) : [],
      ...(comparison ? { savedMatchesFresh: comparison.matches } : {}) });
    result.journal = journalSummary();
  }
  return result;
}

/** Collect variant chain files: each directory contributes its *.json files in name order. */
export async function variantFiles(paths) {
  const files = [];
  for (const path of paths) {
    if ((await stat(path)).isDirectory()) files.push(...(await readdir(path)).filter(name => name.endsWith('.json')).sort().map(name => join(path, name)));
    else files.push(path);
  }
  return files;
}

/**
 * Robustness matrix over ready chain variants of one model (plan §2 A1). Per variant and view:
 * - labelSlotsPassed: LABEL_NO_SLOT = 0 (the research definition, kept as a diagnostic);
 * - labelsPassed: every §4.1 zero holds (HARD_ZERO_METRICS), LABEL_NO_SLOT included;
 * - fullPass: labelsPassed and every trace of the view has 0 forks, 0 close parallel runs and
 *   0 internal crossings; fullPassLabelSlotsOnly uses labelSlotsPassed instead.
 * Full pass needs traces: without a reader tasks file, or for a view with no trace, both full-pass
 * flags are null with fullPassReason ('no reader tasks file' / 'no traces in this view'), never true.
 */
export async function measureMatrix({ model: modelPath, variants: variantPaths, tasks: tasksPath, views, chromiumPath },
  { browserBuilder = runBrowserBuild, browserResolver = browserBuilder.resolveExecutable } = {}) {
  const model = (await readJson(modelPath)).json;
  const tasks = tasksPath ? parseReaderTasks((await readJson(tasksPath)).json) : null;
  const rows = [];
  let browserSelection;
  const resolveBrowser = options => browserSelection ??= Promise.resolve(browserResolver?.(options));
  for (const path of await variantFiles(variantPaths)) {
    const chain = (await readJson(path)).json;
    const document = { kind: 'fresh', model, chain, views: chainViews(model, chain) };
    const records = await measureViews(document, { views, traces: tracesByView(tasks || [], document.views), shortestPaths: false,
      chromiumPath, browserBuilder, browserResolver: resolveBrowser });
    const row = { variant: basename(path, '.json'), views: {} };
    for (const record of records) {
      const hardZeroFailures = HARD_ZERO_METRICS.filter(metric => viewValue(record, metric) !== 0);
      const traceCount = Object.keys(record.traces).length;
      const fullPassReason = !tasks ? 'no reader tasks file' : traceCount === 0 ? 'no traces in this view' : null;
      const traceClean = fullPassReason ? null : Object.values(record.traces).every(trace => trace.forks === 0 && trace.closeParallelRuns === 0 && trace.internalCrossings === 0);
      const labelSlotsPassed = record.metrics.labelNoSlot === 0, labelsPassed = hardZeroFailures.length === 0;
      row.views[record.view] = {
        labelSlotsPassed, labelsPassed,
        fullPass: fullPassReason ? null : labelsPassed && traceClean,
        fullPassLabelSlotsOnly: fullPassReason ? null : labelSlotsPassed && traceClean,
        ...(fullPassReason ? { fullPassReason } : {}),
        hardZeroFailures, traceClean, traceCount,
        labelNoSlotEdges: record.product.labelNoSlotEdges,
        crossingPairs: record.metrics.crossingPairs, crossingSites: record.metrics.crossingSites, forks: record.metrics.forks,
        fitApplication: record.fit.fitApplication,
        traces: Object.fromEntries(Object.entries(record.traces).map(([id, trace]) => [id, { crossings: trace.crossings, forks: trace.forks, closeParallelRuns: trace.closeParallelRuns, internalCrossings: trace.internalCrossings }])),
      };
    }
    rows.push(row);
  }
  // A full-pass count covers only variants where it was computed; when none was, it is null with the reason.
  const summary = {};
  for (const row of rows) for (const [viewId, cell] of Object.entries(row.views)) {
    const entry = summary[viewId] ||= { variants: 0, labelSlotsPassed: 0, labelsPassed: 0, fullPass: 0, fullPassLabelSlotsOnly: 0, fullPassComputed: 0, fullPassReasons: [] };
    entry.variants += 1;
    entry.labelSlotsPassed += Number(cell.labelSlotsPassed);
    entry.labelsPassed += Number(cell.labelsPassed);
    if (cell.fullPass === null) { if (!entry.fullPassReasons.includes(cell.fullPassReason)) entry.fullPassReasons.push(cell.fullPassReason); continue; }
    entry.fullPassComputed += 1;
    entry.fullPass += Number(cell.fullPass);
    entry.fullPassLabelSlotsOnly += Number(cell.fullPassLabelSlotsOnly);
  }
  for (const entry of Object.values(summary)) {
    if (entry.fullPassComputed === 0) Object.assign(entry, { fullPass: null, fullPassLabelSlotsOnly: null, fullPassReason: entry.fullPassReasons.join('; ') });
    delete entry.fullPassReasons;
  }
  return { tool: 'measure-traceability', mode: 'matrix', schemaVersion: MEASURE_SCHEMA_VERSION, model: modelPath, tasks: tasksPath ?? null,
    hardZeroMetrics: HARD_ZERO_METRICS, summary, variants: rows };
}
