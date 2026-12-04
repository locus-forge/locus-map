import { measureRoute } from '@locus-forge/locus-draw/geometry';
import { inspectLayout } from '../adapter/layoutDiagnostics.js';

/** Run Draw's clearance checks on an admitted scene. Disjoint rows of axis-aligned cards
 * cannot collide, so the same checks can be completed without comparing distant rows. */
export function inspectDiagramLayout(scene, options) {
  const result = inspectLayout(scene, options);
  if (!result.limited || result.unsupported.length) return result;
  const active = scene.elements.filter(element => !element.isDeleted);
  if (active.some(el => el.angle !== 0 || !Number.isFinite(el.y) || !Number.isFinite(el.height) || el.height < 0)) return result;

  // Keep every route and its bound text in one band. Draw's label and foreign-card
  // clearance checks use up to four scene units beyond the painted bounds.
  const arrows = active.filter(el => el.type === 'arrow');
  if (arrows.some(el => el.customData?.locusMap?.kind !== 'edge')) return result;
  const arrowIds = new Set(arrows.map(el => el.id));
  const edgeParts = active.filter(el => arrowIds.has(el.id) || arrowIds.has(el.containerId) || el.customData?.locusMap?.kind === 'edge');
  const routes = arrows.map(el => measureRoute(el).bounds);
  const labelHeight = Math.max(0, ...edgeParts.filter(el => el.type === 'text').map(el => el.height));
  const edgeTop = Math.min(...routes.map(box => box.top - labelHeight), ...edgeParts.map(el => el.y)) - 4;
  const edgeBottom = Math.max(...routes.map(box => box.bottom + labelHeight), ...edgeParts.map(el => el.y + el.height)) + 4;
  const edgeSet = new Set(edgeParts);
  const top = el => edgeSet.has(el) ? edgeTop : el.y;
  const end = el => edgeSet.has(el) ? edgeBottom : el.y + el.height;

  const bands = [];
  let bottom = -Infinity;
  for (const element of active.sort((a, b) => top(a) - top(b))) {
    if (top(element) > bottom) bands.push([]);
    bands.at(-1).push(element);
    bottom = Math.max(bottom, end(element));
  }
  // Bound the work of all retries together, including text/glyph comparisons.
  if (bands.length < 2 || bands.reduce((sum, band) => sum + band.length ** 2, 0) > 250_000) return result;

  const reports = bands.map(band => inspectLayout(band, options));
  if (reports.some(report => !report.complete)) return result;
  const totals = key => Object.fromEntries(Object.keys(result[key]).map(name =>
    [name, reports.reduce((sum, report) => sum + report[key][name], 0)]));
  const diagnostics = reports.flatMap(report => report.diagnostics);
  return {
    complete: true, limited: false, unsupported: [],
    counts: totals('counts'), readerCounts: totals('readerCounts'),
    diagnostics: diagnostics.slice(0, 100),
    omittedDiagnostics: Math.max(0, diagnostics.length - 100) + reports.reduce((sum, report) => sum + report.omittedDiagnostics, 0),
  };
}
