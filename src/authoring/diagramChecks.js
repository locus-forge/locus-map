import { isModernProfile } from '@locus-forge/locus-draw/source';
import { inspectDiagramLayout } from './diagramLayoutChecks.js';
import { ADJACENT_DETOUR_WARN_RATIO, inspectAreaLayout, ROUTE_DETOUR_WARN_RATIO } from '../adapter/areas.js';
import { inspectPageLayout } from '../adapter/page.js';
import { C4_REFERENCE_PROFILE, isDiagramPresentationProfile, isEditorialPresentationProfile, relationPresentation } from '../contract/diagramPresentation.js';

export const DIAGRAM_READABILITY = Object.freeze({
  viewport: Object.freeze({ width: 1600, height: 1000 }),
  fit: Object.freeze({ warnBelow: 0.70, failBelow: 0.55 }),
  textPx: Object.freeze({
    name: 13,
    body: 10,
    technology: 10,
    relation: 10,
    tag: 9,
    note: 9,
    legend: 9,
    footer: 9,
    title: 22,
  }),
});

const pair = (parent, child) => `${parent}\u0000${child}`;

export function containmentAncestorPairs(model) {
  const children = new Map(model.nodes.map(node => [node.id, []]));
  for (const edge of model.edges.filter(edge => edge.kind === 'contains')) children.get(edge.from)?.push(edge.to);
  const result = new Set();
  for (const parent of children.keys()) {
    const pending = [...(children.get(parent) ?? [])], seen = new Set();
    while (pending.length) {
      const child = pending.pop();
      if (seen.has(child)) continue;
      seen.add(child); result.add(pair(parent, child));
      pending.push(...(children.get(child) ?? []));
    }
  }
  return result;
}

const check = (code, severity, passed, ids, value, limit) => ({ code, severity, passed, ids, value, limit });

/** C4 and editorial views tell one flow, so a source build reports whether its path is declared. */
export const expectsMainPath = profile => profile === C4_REFERENCE_PROFILE || isModernProfile(profile) || isEditorialPresentationProfile(profile);

// Authoring-only path: geometry comes from the final card shapes, never source cells.
function mainPathChecks(model, scene, mainPath) {
  const declared = Array.isArray(mainPath) && mainPath.length > 0;
  const missing = expectsMainPath(model.presentationProfile)
    ? [check('MAIN_PATH_MISSING', 'warning', declared, [], declared, true)] : [];
  if (!declared) return missing;
  const cards = new Map(scene.elements.filter(element => {
    const mapping = element.customData?.locusMap;
    return !element.isDeleted && mapping?.kind === 'node' && mapping.role === 'shape';
  }).map(element => [element.customData.locusMap.semanticId, element]));
  const center = (card, axis) => card[axis] + card[axis === 'x' ? 'width' : 'height'] / 2;
  const path = mainPath.map(id => cards.get(id));
  const entry = path[0], result = path.at(-1);
  const axis = Math.abs(center(result, 'x') - center(entry, 'x')) >= Math.abs(center(result, 'y') - center(entry, 'y')) ? 'x' : 'y';
  const transverse = axis === 'x' ? 'y' : 'x', size = transverse === 'x' ? 'width' : 'height';
  const sign = delta => Math.abs(delta) <= 8 ? 0 : Math.sign(delta);
  const steps = path.slice(1).map((card, i) => {
    const previous = path[i];
    const overlap = Math.max(card[transverse] + card[size] * 0.1, previous[transverse] + previous[size] * 0.1)
      <= Math.min(card[transverse] + card[size] * 0.9, previous[transverse] + previous[size] * 0.9);
    return [sign(center(card, axis) - center(previous, axis)),
      overlap ? 0 : Math.sign(center(card, transverse) - center(previous, transverse))];
  });
  const turns = mainPath.slice(1, -1).filter((_, i) => steps[i].some((sign, j) => sign !== steps[i + 1][j]));
  const before = model.nodes.filter(node => center(cards.get(node.id), axis) < center(entry, axis) - 8).map(node => node.id);
  const after = model.nodes.filter(node => center(cards.get(node.id), axis) > center(result, axis) + 8).map(node => node.id);
  const links = new Set(model.edges.flatMap(edge => [pair(edge.from, edge.to), pair(edge.to, edge.from)]));
  const gaps = mainPath.slice(1).flatMap((id, i) => links.has(pair(mainPath[i], id)) ? [] : [[mainPath[i], id]]);
  return [
    check('MAIN_PATH_TURNS', 'warning', turns.length === 0, turns, turns.length, 0),
    check('MAIN_PATH_ENTRY_NOT_FIRST', 'warning', before.length === 0, before, before.length, 0),
    check('MAIN_PATH_RESULT_NOT_LAST', 'warning', after.length === 0, after, after.length, 0),
    check('MAIN_PATH_GAP', 'warning', gaps.length === 0, [...new Set(gaps.flat())], gaps.length, 0),
    ...missing,
  ];
}

const normalizedConditionText = text => text.normalize('NFC').toLowerCase().replace(/\s+/gu, ' ').trim();

function conditionInLabel(edge) {
  const condition = normalizedConditionText(edge.condition).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}\\p{M}\\p{Pc}])${condition}(?![\\p{L}\\p{N}\\p{M}\\p{Pc}])`, 'u');
  return pattern.test(normalizedConditionText(edge.label ?? ''));
}

/** Fixed reader-facing checks over the official restored scene and browser measurements. */
export function evaluateDiagramChecks({ model, scene, browserMeasurement, layoutDiagnostics = [], officialBrowser, mainPath, multiScreen = false }) {
  const checks = mainPathChecks(model, scene, mainPath);
  const viewport = browserMeasurement?.viewport;
  checks.push(check('OFFICIAL_RENDER', 'error', officialBrowser === true, [], officialBrowser === true, true));
  checks.push(check('PNG_VIEWPORT', 'error', viewport?.width === DIAGRAM_READABILITY.viewport.width
    && viewport?.height === DIAGRAM_READABILITY.viewport.height
    && browserMeasurement?.png?.width === DIAGRAM_READABILITY.viewport.width
    && browserMeasurement?.png?.height === DIAGRAM_READABILITY.viewport.height, [],
  browserMeasurement?.png ?? null, DIAGRAM_READABILITY.viewport));
  checks.push(check('DEVICE_SCALE', 'error', browserMeasurement?.deviceScaleFactor === 1, [],
    browserMeasurement?.deviceScaleFactor ?? null, 1));

  const zoom = browserMeasurement?.fitZoom;
  checks.push(check('FIT_ZOOM_MIN', multiScreen === true ? 'warning' : 'error', Number.isFinite(zoom) && zoom >= DIAGRAM_READABILITY.fit.failBelow,
    [], Number.isFinite(zoom) ? zoom : null, { min: DIAGRAM_READABILITY.fit.failBelow }));
  checks.push(check('FIT_ZOOM_WARNING', 'warning', Number.isFinite(zoom) && zoom >= DIAGRAM_READABILITY.fit.warnBelow,
    [], Number.isFinite(zoom) ? zoom : null, { min: DIAGRAM_READABILITY.fit.warnBelow }));

  for (const [role, minimum] of Object.entries(DIAGRAM_READABILITY.textPx)) {
    const metric = browserMeasurement?.text?.[role];
    if (!metric) continue; // Empty tiers are excluded.
    checks.push(check('RENDERED_TEXT_MIN', multiScreen === true ? 'warning' : 'error', metric.minRenderedPx >= minimum, [role], metric.minRenderedPx, { min: minimum }));
    if (multiScreen === true) {
      checks.push(check('TEXT_AT_100_PERCENT_MIN', 'error', Number.isFinite(metric.minSceneUnits) && metric.minSceneUnits >= minimum,
        [role], metric.minSceneUnits, { min: minimum }));
    }
  }
  checks.push(check('FONT_MEASUREMENT', 'error', browserMeasurement?.fontsAvailable === true, [], browserMeasurement?.fontsAvailable ?? null, true));
  const overflows = browserMeasurement?.overflows ?? [];
  checks.push(check('CARD_TEXT_OVERFLOW', 'error', overflows.length === 0, overflows.map(row => row.id), overflows.length, 0));

  if (isDiagramPresentationProfile(model.presentationProfile)) {
    const missingDetails = [
      ...model.nodes.filter(node => node.technical?.external !== true && node.body === (node.technical?.responsibility ?? '')).map(node => node.id),
      ...model.edges.filter(edge => relationPresentation(model, edge.id).display && (edge.label || edge.technology) && edge.body === undefined).map(edge => edge.id),
    ].filter(id => !model.reading?.items[id]?.some(ref => model.reading.files[ref].kind !== 'original'));
    const missingSources = [...model.nodes, ...model.edges].filter(item => !Array.isArray(item.sources) || item.sources.length === 0).map(item => item.id);
    const hiddenConditions = model.edges.filter(edge => typeof edge.condition === 'string' && edge.condition.trim()
      && (!relationPresentation(model, edge.id).display || !conditionInLabel(edge))).map(edge => edge.id);
    checks.push(check('DETAILS_MISSING', 'warning', missingDetails.length === 0, missingDetails, missingDetails.length, 0));
    checks.push(check('SOURCES_MISSING', 'warning', missingSources.length === 0, missingSources, missingSources.length, 0));
    checks.push(check('CONDITION_NOT_VISIBLE', 'warning', hiddenConditions.length === 0, hiddenConditions, hiddenConditions.length, 0));
  }

  const endpoints = new Map(model.edges.map(edge => [edge.id, [edge.from, edge.to]]));
  const layout = inspectDiagramLayout(scene, { ancestorPairs: containmentAncestorPairs(model), edgeEndpoints: endpoints });
  const countCheck = (code, key, ids = layout.diagnostics.filter(row => row.kind === key).flatMap(row => row.ids)) => {
    const value = layout.counts[key] ?? layout.readerCounts[key];
    checks.push(check(code, 'error', value === 0, ids, value, 0));
  };
  countCheck('CARD_OVERLAP', 'nodeOverlaps');
  countCheck('LABEL_CARD_COLLISION', 'labelNodeOverlaps');
  countCheck('LABEL_LABEL_COLLISION', 'labelLabelOverlaps');
  countCheck('LABEL_EDGE_COLLISION', 'labelEdgeOverlaps');
  countCheck('EDGE_CARD_CROSSING', 'edgeNodeIntersections');
  countCheck('EDGE_TEXT_CROSSING', 'edgeTextIntersections');
  countCheck('GLYPH_TEXT_OVERLAP', 'glyphTextOverlaps');

  const areaDiagnostics = inspectAreaLayout(model, scene.elements, { checkNoteBoundaries: true });
  const escaped = areaDiagnostics.filter(item => item.code === 'AREA_MEMBER_OUTSIDE');
  const enclosed = areaDiagnostics.filter(item => item.code === 'AREA_NONMEMBER_INSIDE');
  checks.push(check('AREA_MEMBER_OUTSIDE', 'error', escaped.length === 0, escaped.flatMap(item => item.ids ?? []), escaped.length, 0));
  checks.push(check('AREA_NONMEMBER_INSIDE', 'warning', enclosed.length === 0, enclosed.flatMap(item => item.ids ?? []), enclosed.length, 0));
  const noteBoundaries = areaDiagnostics.filter(item => item.code === 'AREA_NOTE_BOUNDARY');
  checks.push({ ...check('AREA_NOTE_BOUNDARY', 'error', noteBoundaries.length === 0,
    noteBoundaries.flatMap(item => item.ids ?? []), noteBoundaries.length, 0),
    diagnostics: noteBoundaries });
  for (const code of ['AREA_ROUTE_OUTSIDE', 'AREA_LABEL_BOUNDARY']) {
    const rows = areaDiagnostics.filter(item => item.code === code);
    checks.push(check(code, 'warning', rows.length === 0, rows.flatMap(item => item.ids ?? []), rows.length, 0));
  }
  const detours = areaDiagnostics.filter(item => item.code === 'EDGE_ROUTE_DETOUR');
  checks.push(check('EDGE_ROUTE_DETOUR', 'warning', detours.length === 0, detours.flatMap(item => item.ids ?? []),
    { count: detours.length, maxRatio: detours.length ? Math.max(...detours.map(item => item.value)) : 0 },
    { maxRatio: ROUTE_DETOUR_WARN_RATIO }));
  const adjacentDetours = areaDiagnostics.filter(item => item.code === 'ADJACENT_EDGE_DETOUR');
  checks.push(check('ADJACENT_EDGE_DETOUR', 'warning', adjacentDetours.length === 0,
    adjacentDetours.flatMap(item => item.ids ?? []),
    { count: adjacentDetours.length, maxRatio: adjacentDetours.length ? Math.max(...adjacentDetours.map(item => item.value)) : 0 },
    { maxRatio: adjacentDetours[0]?.limit ?? ADJACENT_DETOUR_WARN_RATIO }));
  const pageCollisions = inspectPageLayout(model, scene.elements);
  checks.push(check('PAGE_GRAPH_COLLISION', 'error', pageCollisions.length === 0,
    pageCollisions.flatMap(item => item.ids ?? []), pageCollisions.length, 0));

  const noSlots = layoutDiagnostics.filter(row => row.code === 'LABEL_NO_SLOT');
  checks.push(check('LABEL_NO_SLOT', 'error', noSlots.length === 0,
    noSlots.map(row => row.path?.split('/').at(-1)).filter(Boolean), noSlots.length, 0));
  const crossingPairs = layout.counts.edgeCrossings;
  let relationPairs = 0;
  for (let left = 0; left < model.edges.length; left += 1) for (let right = left + 1; right < model.edges.length; right += 1) {
    if (![model.edges[left].from, model.edges[left].to].some(id => id === model.edges[right].from || id === model.edges[right].to)) relationPairs += 1;
  }
  const readerCrossingPairs = crossingPairs + layout.readerCounts.sharedEndpointCrossings;
  checks.push(check('EDGE_CROSSING_WARNING', 'warning', readerCrossingPairs === 0,
    layout.diagnostics.filter(row => ['edgeCrossings', 'sharedEndpointCrossings'].includes(row.kind)).flatMap(row => row.ids), readerCrossingPairs, 0));
  checks.push(check('EDGE_CROSSING_LIMIT', 'error', crossingPairs <= 4 && (relationPairs === 0 || crossingPairs / relationPairs <= 0.20),
    layout.diagnostics.filter(row => row.kind === 'edgeCrossings').flatMap(row => row.ids),
    { pairs: crossingPairs, share: relationPairs ? Number((crossingPairs / relationPairs).toFixed(4)) : 0 },
    { maxPairs: 4, maxShare: 0.20 }));
  checks.push(check('COLLINEAR_SHARED_RUN', 'warning', layout.readerCounts.sharedEdgeRuns === 0,
    layout.diagnostics.filter(row => row.kind === 'sharedEdgeRuns').flatMap(row => row.ids), layout.readerCounts.sharedEdgeRuns, 0));
  const supplementaryComplete = ![...areaDiagnostics, ...pageCollisions].some(item => ['LAYOUT_RESOURCE_LIMIT', 'UNSUPPORTED_ROUTE_GEOMETRY'].includes(item.code));
  checks.push(check('MEASUREMENT_COMPLETE', 'error', layout.complete === true && supplementaryComplete, layout.unsupported,
    { complete: layout.complete && supplementaryComplete, limited: layout.limited || !supplementaryComplete, unsupported: layout.unsupported.length },
    { complete: true, limited: false, unsupported: 0 }));
  return { checks, passed: checks.filter(row => row.severity === 'error').every(row => row.passed), layout };
}

export function diagramCheckReport({ multiScreen = false, status, render, checks, outputs, diagnostics = [], citationChecks = [] }) {
  const retained = diagnostics.slice(0, 100);
  return {
    schemaVersion: 1,
    status,
    claims: 'unverified',
    citationChecks,
    render,
    viewport: DIAGRAM_READABILITY.viewport,
    ...(multiScreen === true ? { readingMode: 'multi-screen', readingZoom: 1 } : {}),
    fit: {
      zoom: checks.find(row => row.code === 'FIT_ZOOM_MIN')?.value ?? null,
      minTextPxByRole: Object.fromEntries(checks.filter(row => row.code === 'RENDERED_TEXT_MIN').map(row => [row.ids[0], row.value])),
    },
    checks,
    outputs,
    diagnostics: retained,
    diagnosticCount: diagnostics.length,
    omittedDiagnosticCount: Math.max(0, diagnostics.length - retained.length),
  };
}
