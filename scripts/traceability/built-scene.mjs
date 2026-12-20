import { isDeepStrictEqual } from 'node:util';
import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadChainBundle } from '../../src/bundle/chain.js';
import { projectView, inspectSavedSemanticScene } from '../../src/adapter/index.js';
import { sanitizeChainScene } from '../../src/bundle/scene.js';
import { measureElements, measurementCanvases, MeasureInputError } from './view.mjs';
import { parseReaderTasks, tracesByView, parseThresholds, evaluateThresholds } from './authoring.mjs';
import { compareMeasures } from './run.mjs';
import { openJournal } from './journal.mjs';
import { measureStaticDelivery } from './static-delivery.mjs';

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = value => typeof value === 'string' && value.length > 0;
const fail = (code, path, message) => { throw new MeasureInputError(message, [{ code, path, message }]); };
const sameIds = (actual, expected) => actual.length === expected.length && new Set(actual).size === actual.length
  && actual.every(id => expected.includes(id));

export function requireViewSet(value, ids, path) {
  if (!ids.length || new Set(ids).size !== ids.length || !record(value) || !sameIds(Object.keys(value), ids)) {
    fail('BUILD_VIEW_SET', path, 'An exact non-empty set of declared views without gaps or extra entries is required.');
  }
}

/** Diagnostics of the computation that created the elements; the saved file does not restore them. */
export function requireLayoutDiagnostics(value, ids) {
  if (!Array.isArray(value) || !sameIds(value.map(row => row?.viewId), ids)) {
    fail('BUILD_DIAGNOSTIC_SET', '/layoutDiagnostics', 'Each view must have exactly one diagnostics entry of its computation.');
  }
  const result = new Map();
  for (const row of value) {
    if (!record(row) || Object.keys(row).sort().join(',') !== 'diagnostics,viewId' || !Array.isArray(row.diagnostics)
      || row.diagnostics.some(item => !record(item) || !['code', 'path', 'message'].every(key => text(item[key])))) {
      fail('BUILD_DIAGNOSTIC_SHAPE', `/layoutDiagnostics/${row?.viewId}`, 'Full diagnostics with code/path/message are required, including an explicit empty list.');
    }
    result.set(row.viewId, row.diagnostics);
  }
  return result;
}

function admittedScenes(model, chain, scenes, path) {
  requireViewSet(scenes, chain.views.map(view => view.id), path);
  return Object.fromEntries(chain.views.map(view => {
    const projected = projectView(model, chain, view.id);
    const scene = sanitizeChainScene(scenes[view.id], view);
    const admission = inspectSavedSemanticScene(projected, scene, { sourceDescription: model.description });
    if (!admission.valid) throw new MeasureInputError(`Scene ${view.id} did not pass semantic admission.`, admission.diagnostics);
    return [view.id, scene];
  }));
}

/** One saved snapshot: there is no layoutModel, createScene, or new route computation here. */
export function measureBuiltScenes({ model, chain, scenes, layoutDiagnostics, readerTasks, thresholds, viewport, staticDelivery }) {
  measurementCanvases(viewport);
  const ids = chain.views.map(view => view.id);
  const admitted = admittedScenes(model, chain, scenes, '/scenes');
  const diagnostics = requireLayoutDiagnostics(layoutDiagnostics, ids);
  const projected = new Map(chain.views.map(view => [view.id, projectView(model, chain, view.id)]));
  const tasks = parseReaderTasks(readerTasks);
  const traces = tracesByView(tasks, projected);
  const limits = parseThresholds(thresholds, projected, traces);
  requireViewSet(limits.views, ids, '/thresholds/views');
  const views = chain.views.map(view => {
    const staticMeasurement = inputStaticMeasurement({ model, scenes: admitted, staticDelivery, viewport }, projected.get(view.id), view.id);
    if (view.family === 'sequence') {
      if (Object.keys(limits.views[view.id]).length) fail('THRESHOLD_NOT_APPLICABLE', `/thresholds/views/${view.id}`,
        'Routable-graph metrics are not defined for sequence; a numeric threshold cannot be skipped as passed.');
      return { view: view.id, family: view.family, source: 'fresh', measurement: 'not-applicable', ...(staticMeasurement ? { staticDelivery: staticMeasurement } : {}),
        reason: 'Sequence is checked by semantic admission and a full scene comparison; C4/graph traceability does not apply.',
        unmeasuredTraceIds: (traces.get(view.id) ?? []).map(trace => trace.id) };
    }
    return { ...measureElements(projected.get(view.id), admitted[view.id].elements, {
      viewId: view.id, source: 'fresh', representation: 'official-scene', layout: { diagnostics: diagnostics.get(view.id) },
      traces: traces.get(view.id), viewport, sourceDescription: model.description,
    }), measurement: 'measured', ...(staticMeasurement ? { staticDelivery: staticMeasurement } : {}) };
  });
  const measurable = views.filter(view => view.measurement === 'measured');
  const applicableLimits = { ...limits, views: Object.fromEntries(measurable.map(view => [view.view, limits.views[view.view]])) };
  const evaluation = evaluateThresholds(applicableLimits, measurable);
  const configured = evaluation.checks.length > 0;
  const thresholdStatus = configured ? (evaluation.passed ? 'passed' : 'failed')
    : measurable.length ? 'not-configured' : 'not-applicable';
  return { tool: 'measure-traceability', schemaVersion: 2, basis: 'built-official-scene', input: { viewport },
    passed: configured ? evaluation.passed : null,
    thresholds: { ...evaluation, passed: configured ? evaluation.passed : null,
      status: thresholdStatus, appliedTo: 'built official scene' },
    views };
}

function inputStaticMeasurement(input, projected, viewId) {
  if (!input.staticDelivery) return null;
  return measureStaticDelivery(projected, input.scenes[viewId], input.staticDelivery.exportScenes[viewId],
    input.staticDelivery.images[viewId], input.viewport, { sourceDescription: input.model.description, captioned: input.staticDelivery.captioned });
}

function firstDifference(left, right, path = '') {
  if (isDeepStrictEqual(left, right)) return null;
  if (left && right && typeof left === 'object' && typeof right === 'object'
      && Array.isArray(left) === Array.isArray(right)) {
    const keys = [...new Set([...Object.keys(left), ...Object.keys(right)])].sort();
    for (const key of keys) {
      const found = firstDifference(left[key], right[key], `${path}/${key.replaceAll('~', '~0').replaceAll('/', '~1')}`);
      if (found) return found;
    }
  }
  const preview = value => value === undefined ? '[absent]' : JSON.stringify(value).slice(0, 200);
  return { field: path || '/', built: preview(left), observed: preview(right) };
}

/** A full valid image matters more than equality of separate numeric counters. */
export function compareBuiltScenes(model, chain, builtScenes, observedScenes, { boundary = 'file' } = {}) {
  const built = admittedScenes(model, chain, builtScenes, '/builtScenes');
  const observed = admittedScenes(model, chain, observedScenes, '/observedScenes');
  const views = chain.views.map(view => {
    const expected = built[view.id], actual = observed[view.id];
    if (boundary === 'official-restore') {
      // Restore recomputes linear bounds. Identical outline points may produce
      // a dimension one or two floating-point units away from the saved value.
      for (const [index, part] of actual.elements.entries()) {
        const original = expected.elements[index];
        if (!['line', 'arrow'].includes(part.type) || part.id !== original?.id) continue;
        for (const field of ['width', 'height']) {
          const tolerance = 4 * Number.EPSILON * Math.max(1, original[field]);
          if (Math.abs(part[field] - original[field]) <= tolerance) part[field] = original[field];
        }
      }
    }
    const different = firstDifference(expected, actual);
    return { view: view.id, matches: different === null, different: different ? [different] : [] };
  });
  return { basis: 'built-official-scene', boundary, matches: views.every(view => view.matches), views };
}

export function compareBuiltMeasures(input, measurement, observedScenes) {
  requireViewSet(observedScenes, input.chain.views.map(view => view.id), '/observedScenes');
  const fresh = measurement.views.filter(view => view.measurement === 'measured');
  const projected = new Map(input.chain.views.map(view => [view.id, projectView(input.model, input.chain, view.id)]));
  const traces = tracesByView(parseReaderTasks(input.readerTasks), projected);
  const saved = fresh.map(row => measureElements(projected.get(row.view), observedScenes[row.view].elements,
    { viewId: row.view, source: 'scene', viewport: input.viewport, traces: traces.get(row.view), sourceDescription: input.model.description }));
  const compared = fresh.length ? compareMeasures(fresh, saved).views : [];
  return { matches: compared.every(view => view.matches), views: input.chain.views.map(view => compared.find(row => row.view === view.id)
    ?? { view: view.id, matches: null, measurement: 'not-applicable', reason: 'Sequence: preservation is confirmed by the full scene image, not by C4/graph metrics.' }) };
}

/** After the actual read/restore; the original scenes are not taken from observed. */
function inspectPreservation(input, measurement, observedScenes, boundary) {
  const sceneComparison = compareBuiltScenes(input.model, input.chain, input.scenes, observedScenes, { boundary });
  const metricComparison = compareBuiltMeasures(input, measurement, observedScenes);
  return { tool: 'measure-traceability', schemaVersion: 2, basis: 'built-official-scene', input: { viewport: input.viewport },
    passed: measurement.passed !== false && sceneComparison.matches && metricComparison.matches,
    thresholds: measurement.thresholds, comparison: sceneComparison, metricComparison };
}


export function inspectBuiltOutput(input, loaded, restoredScenes) {
  const expected = { model: input.model, chain: input.chain, assets: input.assets };
  const observed = { model: loaded.model, chain: loaded.chain, assets: loaded.bundle.assets };
  const difference = firstDifference(expected, observed);
  if (difference) fail('BUILT_DOCUMENT_CHANGED', difference.field, JSON.stringify(difference));
  const measurement = measureBuiltScenes(input.staticDelivery
    ? { ...input, staticDelivery: { ...input.staticDelivery, captioned: Boolean(loaded.provenance) } }
    : input);
  const file = inspectPreservation(input, measurement, loaded.scenes, 'file');
  const restored = inspectPreservation(input, measurement, restoredScenes, 'official-restore');
  return { measurement, comparison: { tool: 'measure-traceability', schemaVersion: 2, basis: 'built-official-scene',
    input: { viewport: input.viewport }, passed: file.passed && restored.passed, file, restored } };
}

const readJson = async filename => JSON.parse(await readFile(filename, 'utf8'));
export async function readBuiltScenes(directory, ids) {
  const names = await readdir(directory);
  if (!ids.length || new Set(ids).size !== ids.length || !sameIds(names, ids.map(id => `${id}.excalidraw`))) fail('BUILD_VIEW_SET', '/scenes', 'The scene directory must contain only one file for each declared view.');
  return Object.fromEntries(await Promise.all(ids.map(async id => [id, await readJson(resolve(directory, `${id}.excalidraw`))])));
}

export async function readBuiltInput(directory, viewport) {
  const [model, chain, layoutDiagnostics, readerTasks, thresholds, assets, packet] = await Promise.all(
    ['model.json', 'chain.json', 'layout-diagnostics.json', 'reader-tasks.json', 'thresholds.json', 'built-assets.json', 'private/research-packet.json']
      .map(name => readJson(resolve(directory, name))));
  const ids = chain.views.map(view => view.id);
  const scenes = await readBuiltScenes(resolve(directory, 'scenes'), ids);
  let staticDelivery;
  if (packet.request.delivery.surfaces.includes('static-images')) {
    const exportScenes = await readBuiltScenes(resolve(directory, 'export-scenes'), ids);
    const names = await readdir(resolve(directory, 'images'));
    if (!sameIds(names, ids.map(id => `${id}.png`))) fail('BUILD_VIEW_SET', '/images', 'The image directory must contain only one PNG for each declared view.');
    const images = Object.fromEntries(await Promise.all(ids.map(async id => [id, await readFile(resolve(directory, 'images', `${id}.png`))])));
    staticDelivery = { exportScenes, images };
  }
  return { model, chain, scenes, layoutDiagnostics, readerTasks, thresholds, assets, viewport, ...(staticDelivery ? { staticDelivery } : {}) };
}

// Internal bounded process for expensive metrics. Its stdout is not
// acceptance on its own: buildMap/verifier check the actual artifacts.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [phase, directory, viewportText, argument] = process.argv.slice(2);
    const captioned = phase === 'measure' && argument === '--captioned';
    if (!['measure', 'compare'].includes(phase) || !directory || !viewportText
      || process.argv.length !== (phase === 'measure' && !captioned ? 5 : 6)) fail('BUILD_PROOF_INVOCATION', '/', 'Invalid internal measurement operation.');
    const input = await readBuiltInput(resolve(directory), JSON.parse(viewportText));
    if (captioned && input.staticDelivery) input.staticDelivery.captioned = true;
    const journal = await openJournal('handoff.jsonl', { tasks: 'reader-tasks.json', thresholds: 'thresholds.json', builds: false });
    let result;
    if (phase === 'measure') result = measureBuiltScenes(input);
    else {
      const loaded = await loadChainBundle(await readFile(resolve(directory, argument), 'utf8'));
      const restored = await readBuiltScenes(resolve(directory, 'restored-scenes'), input.chain.views.map(view => view.id));
      result = inspectBuiltOutput(input, loaded, restored).comparison;
    }
    if (journal.violations.length) result.passed = false;
    await journal.finish({ source: 'built-official-scene', views: input.chain.views.map(view => view.id),
      passed: result.passed, failedChecks: result.thresholds?.failed?.map(row => `${row.view}/${row.metric}`) ?? [],
      ...(phase === 'compare' ? { savedMatchesBuilt: result.passed } : {}) });
    result.journal = { firstBuildAt: journal.firstBuildAt, orderViolations: journal.violations };
    process.stdout.write(JSON.stringify(result));
    if (result.passed === false) process.exitCode = 2;
  } catch (error) {
    process.stderr.write(JSON.stringify({ message: error.message, diagnostics: error.diagnostics ?? [] }));
    process.exitCode = 2;
  }
}
