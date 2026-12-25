#!/usr/bin/env node
// Traceability measure: the author's tool for following edges by eye.
// One calculation (scripts/traceability/) is shared with the tests.
import { writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { measureMatrix, runMeasure } from './traceability/run.mjs';
import { EDGE_METRICS } from './traceability/authoring.mjs';
import { MeasureInputError } from './traceability/view.mjs';

const HELP = `Usage:
  node scripts/measure-traceability.mjs --model <model.json> [--chain <chain.json>] [options]
  node scripts/measure-traceability.mjs --scene <saved file> [--model <model.json> [--chain <chain.json> --view <id>]] [options]
  node scripts/measure-traceability.mjs --begin-build --model <model.json> --chain <chain.json> --tasks <file> --thresholds <file> --journal <handoff.jsonl> [--placements <file>]
  node scripts/measure-traceability.mjs --matrix <dir|chain.json> [--matrix ...] --model <model.json> [--tasks <file>]
  npm run measure:traceability -- <same options>

Inputs
  --model <file>        canonical model (with --chain) or a single-view model with its own layout
  --chain <file>        view chain; every view except sequence views is measured (or --views)
  --views <a,b>         measure only these view IDs
  --scene <file>        saved document: chain file (bundle v3), bundle v1, or a bare .excalidraw scene
                        (a bare scene needs --model, and --chain --view for a chain view). Metrics are
                        read from the saved arrows and cards; LABEL_NO_SLOT is not known there (null).
  --viewport <W>x<H>   CSS window used by Fit/C4 measurements; old standalone defaults apply when omitted
  --tasks <file>        reader tasks; every trace is checked before measuring: each listed view exists,
                        each edge is in the view, each edge starts where the previous one ends
  --thresholds <file>   limits per view and the closed list of edge exceptions; pass/fail per item
  --placements <file>   extra placement assertions checked on final coordinates
  --journal <file>      handoff.jsonl; requires --tasks and --thresholds (refuses otherwise)
  --matrix <dir|file>   robustness matrix over ready chain variants (repeatable; a directory adds *.json).
                        Takes only --model, --tasks and --views; other options are refused. Without
                        --tasks the full-pass flags are null. labelsPassed requires every §4.1 zero:
                        the measure's counters (placed labels included) plus c4.incomplete, c4 label overlaps, c4.detourNoCorridor.
  --compare-fresh       with --scene and --tasks: also build the same model fresh and compare (S8). Every
                        metric, C4 check, Fit, reader trace and, per edge, points, bindings, arrowheads and
                        placed-label counters must be equal; LABEL_NO_SLOT is reported as incomparable and
                        replaced by the placed-label counters, never counted as a pass. Thresholds apply
                        to the fresh build; passed = fresh build passes thresholds AND saved matches fresh.
                        Without --tasks it is refused (traces would silently go uncompared).
  --begin-build         record the first build before any layout runs (S6), for example before a DSL
                        recipe that itself calls layoutModel. Needs --model, --chain, --tasks,
                        --thresholds, --journal (optional --placements). Checks every file, trace and
                        threshold metric name against the model and chain (views need no coordinates
                        yet), appends the first "build" event (via "begin-build") and exits 0 without
                        building. Later --journal runs see that event and do not write another.
  --no-shortest-paths   skip the card-to-card shortest path search (excessPath/detourCard become null)
  --out <file>          write the JSON result there and print a short summary instead
  --help

Exit codes: 0 measured and passed (or no thresholds), 1 a threshold or the journal order failed,
2 refused input (invalid file, broken trace, unknown metric, exception outside the closed list).

Fresh component views use an automatically discovered Chrome, Chromium or Edge on macOS/Linux.
Set CHROMIUM_PATH to override discovery; an invalid override is refused. No browser is downloaded.
Saved-only, --begin-build and fresh semantic/decision measurements do not require a browser.

File formats (shared with skills/locus-map-research/references/build-and-reading.md; extra fields are refused)
  reader tasks  { "schemaVersion": 1, "tasks": [
                  { "id", "kind": "trace", "question", "views": [viewId], "edges": [edgeId, ...] },
                  { "id", "kind": "distinction", "question" } ] }
  thresholds    { "schemaVersion": 1, "views": { "<viewId>": { "<metric>": <max> } },
                  "exceptions": [ { "view", "edge", "metric", "limit", "reason" } ] }
                An edge over a limit passes only if an exception names that view, edge and metric and
                the edge stays within its own limit; the rest of the view is checked without that edge.
                Exceptions apply only to per-edge metrics: ${Object.keys(EDGE_METRICS).join(', ')}.
  placements    { "schemaVersion": 1, "placements": [ { "view", "node", "place": "top|bottom|left|right" } ] }
                left/right: an outer column, the node lies wholly left (right) of every card not
                itself asserted to the same side. top/bottom: a band, no other card lies wholly above
                (below) the node, matching the product's row-based "place" hints, which are checked too.

Metric names for thresholds (all are maxima)
  view metrics  crossingPairs, crossingSites (crossings sharing an edge within 160 merge), edgesWithCrossing,
                forks (crossing closer than 16 to a bend of either line), closeParallelRuns (parallel
                segments of different edges closer than 16 over more than 30), sharedRuns, touches,
                portInversions, cardHugs, cardOverlaps, edgeForeignCard, backEnds, nonFacingEnds,
                sharedEndpointPairs, labelNoSlot, labelOnCard, labelOnLabel, labelOnForeignEdge (labels as
                placed: router boxes when fresh, bound text elements when saved), placementUnmet, reversals, spurs, uTurns, excessPathMax,
                excessPathTotal (drawn length minus the shortest L1 path between the card borders around
                other cards), detourCardMax, bendsMax, bendsTotal, bentEdges, edgesOverOneBend,
                alignedButBent (M7), zigzags (M8), leftwardEdges, lengthTotal, nodeCount, edgeCount
  trace metrics trace.<taskId>.<name>: crossings, crossingSites, internalCrossings, forks, closeParallelRuns,
                sharedRuns, touches, reversals, excessPath, bends
  product       c4.<inspectC4Layout metric> (numbers), c4.incomplete, c4.initiatorsNotOnTop
  Polyline-only definitions (crossings, forks, runs, hugs, bends/reversals and L1 detour) become null
  when a view contains native curves; applicability lists the affected fields. Trace pair metrics
  are also null, even for a polyline trace with a foreign curve. A null threshold fails.
  Curve length, bounds and label/foreign-path overlap use Draw's measured native path. Old polyline
  thresholds are not curve quality standards. Unsupported native geometry is refused.
  For polylines only coincident and same-direction collinear points are merged; a turn back stays a spur.

Journal events (one JSON object per line, appended, never rewritten)
  { "at": "<ISO time>", "event": "build", "by": "measure-traceability", "first": true, "via": "begin-build|measure",
    "tasks", "tasksModifiedAt", "thresholds", "thresholdsModifiedAt" }      first fresh build
  { "at", "event": "order-violation", "by", "file": "tasks|thresholds", "path", "modifiedAt", "firstBuildAt" }
  { "at", "event": "measure", "by", "source", "views", "passed", "failedChecks"[, "savedMatchesFresh"] }
  Order in one run: all author files, traces and threshold metric names are checked first (a refused
  run writes nothing); then the first "build" event if none exists, or an "order-violation" for each
  author file edited after it; then layout and measuring; then the "measure" event. --begin-build
  writes only the first two and stops.
  Authors append their own events with at least "at" and "event" (for example "skip" or "return" with
  "step" and "reason"); every line must parse.`;

function summaryLines(result) {
  if (result.mode === 'begin-build') {
    return [`begin-build: checked ${result.checked.views.length} views; first build ${result.journal.firstBuildAt}; appended ${result.journal.appended.join(', ') || 'nothing'}`
      + (result.journal.orderViolations.length ? `; ${result.journal.orderViolations.length} order violation(s)` : '')];
  }
  if (result.mode === 'matrix') {
    return Object.entries(result.summary).map(([view, s]) => `${view}: labelSlotsPassed ${s.labelSlotsPassed}/${s.variants}, labelsPassed ${s.labelsPassed}/${s.variants}, `
      + (s.fullPass === null ? `fullPass null (${s.fullPassReason})` : `fullPass ${s.fullPass}/${s.fullPassComputed}, fullPassLabelSlotsOnly ${s.fullPassLabelSlotsOnly}/${s.fullPassComputed}`));
  }
  const lines = result.views.map(({ view, metrics: m, fit, traces }) => `${view}: pairs ${m.crossingPairs}, sites ${m.crossingSites}, forks ${m.forks}, closeParallel ${m.closeParallelRuns}, `
    + `shared ${m.sharedRuns}, touches ${m.touches}, inversions ${m.portInversions}, hugs ${m.cardHugs}, reversals ${m.reversals}, excessMax ${m.excessPathMax}, `
    + `leftward ${m.leftwardEdges}, noSlot ${m.labelNoSlot}, fit ${fit.fitApplication}`
    + Object.entries(traces).map(([id, t]) => `\n  trace ${id}: crossings ${t.crossings}, forks ${t.forks}, closeParallel ${t.closeParallelRuns}, internal ${t.internalCrossings}, reversals ${t.reversals}, excess ${t.excessPath}`).join(''));
  if (result.thresholds) lines.push(`thresholds: ${result.thresholds.passed ? 'passed' : 'FAILED'} (${result.thresholds.checks.length} checks, ${result.thresholds.failed.length} failed)`);
  if (result.comparison) lines.push(`saved vs fresh: ${result.comparison.matches ? 'matches' : 'DIFFERS'} (${result.comparison.views.map(view => `${view.view}: ${view.different.length} different, ${view.incomparable.length} incomparable`).join('; ')})`);
  if (result.journal?.orderViolations.length) lines.push(`journal: ${result.journal.orderViolations.length} order violation(s)`);
  return lines;
}

async function main() {
  const { values } = parseArgs({
    options: {
      viewport: { type: 'string' }, model: { type: 'string' }, chain: { type: 'string' }, scene: { type: 'string' }, view: { type: 'string' }, views: { type: 'string' },
      tasks: { type: 'string' }, thresholds: { type: 'string' }, placements: { type: 'string' }, journal: { type: 'string' },
      matrix: { type: 'string', multiple: true }, 'no-shortest-paths': { type: 'boolean' }, 'compare-fresh': { type: 'boolean' }, 'begin-build': { type: 'boolean' }, out: { type: 'string' }, help: { type: 'boolean' },
    },
  });
  if (values.help) { console.log(HELP); return 0; }
  const viewport = values.viewport === undefined ? undefined : /^([1-9][0-9]*)x([1-9][0-9]*)$/u.exec(values.viewport);
  if (values.viewport !== undefined && !viewport) throw new MeasureInputError('Invalid viewport.', [{ code: 'INVALID_VIEWPORT', path: '--viewport', message: 'Use positive integer WIDTHxHEIGHT.' }]);
  const viewportValue = viewport ? { width: Number(viewport[1]), height: Number(viewport[2]) } : undefined;
  const views = values.views ? values.views.split(',').map(id => id.trim()).filter(Boolean) : undefined;
  if (values.matrix) {
    const unsupported = ['viewport', 'chain', 'scene', 'view', 'thresholds', 'placements', 'journal', 'compare-fresh', 'begin-build', 'no-shortest-paths'].filter(key => values[key] !== undefined);
    if (unsupported.length) {
      throw new MeasureInputError('These options do not apply to --matrix.', unsupported.map(key => ({ code: 'MATRIX_OPTION_UNSUPPORTED', path: `--${key}`, message: `--${key} is not used by the robustness matrix; run it separately.` })));
    }
  }
  const result = values.matrix
    ? await measureMatrix({ model: values.model, variants: values.matrix, tasks: values.tasks, views })
    : await runMeasure({ ...values, viewport: viewportValue, views, compareFresh: values['compare-fresh'], beginBuild: values['begin-build'], shortestPaths: !values['no-shortest-paths'] });
  const text = `${JSON.stringify(result, null, 1)}\n`;
  if (values.out) {
    await writeFile(values.out, text);
    console.log(summaryLines(result).join('\n'));
  } else process.stdout.write(text);
  return result.passed === false ? 1 : 0;
}

try {
  process.exitCode = await main();
} catch (error) {
  // Product refusals (bundle, contract, chain projection) carry diagnostics like the measure's own.
  if (!Array.isArray(error?.diagnostics) && error?.name !== 'BundleError') throw error;
  console.error(`measure-traceability: ${error.message}`);
  for (const diagnostic of error.diagnostics || []) console.error(`  ${diagnostic.code ?? ''} ${diagnostic.path ?? ''} ${diagnostic.message ?? JSON.stringify(diagnostic)}`);
  process.exitCode = 2;
}
