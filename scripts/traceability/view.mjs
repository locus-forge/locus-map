// One measured view: geometry read from scene elements (a fresh skeleton or a saved scene),
// the shared traceability metrics, the product's own inspectC4Layout checks, Fit and the
// coordinate checks of placement assertions.
import { inspectC4Layout, inspectSavedSemanticScene, isGuideElement, projectView } from '../../src/adapter/index.js';
import { EDGE_FONT_SIZE } from '../../src/adapter/layout.js';
import { buildSceneSkeleton } from '../../src/adapter/skeleton.js';
import { fitZoomForBounds, sceneBounds } from '../../src/viewer/camera.js';
import { measureGeometry, measureLabels, measureTrace, roundedEdge } from './metrics.mjs';
import { rect } from './geometry.mjs';
import { measureRoute } from '@locus-forge/locus-draw/geometry';

/** Canvas sizes shared with the earlier measure: the app canvas and the 1920×1080 browser canvas. */
export const CANVASES = Object.freeze({
  application: Object.freeze({ width: 1898, height: 909 }),
  browser: Object.freeze({ width: 1898, height: 843 }),
});
export function measurementCanvases(viewport) {
  if (viewport === undefined) return CANVASES;
  if (!viewport || Object.keys(viewport).sort().join(',') !== 'height,width' || !Object.values(viewport).every(value => Number.isSafeInteger(value) && value > 0)) throw new MeasureInputError('Invalid measurement viewport.', [{ code: 'INVALID_VIEWPORT', path: '/viewport', message: 'Expected positive integer CSS width and height.' }]);
  return { application: { ...viewport }, browser: { ...viewport } };
}

export const PLACES = Object.freeze(['top', 'bottom', 'left', 'right']);

/** Excalidraw's scrollToContent floors a fit zoom to its 0.1 step. */
const shownZoom = zoom => Math.floor(zoom * 10 + 1e-9) / 10;
const mappingOf = element => element?.customData?.locusMap;

function containmentAncestorPairs(model) {
  const children = new Map(model.nodes.map(node => [node.id, []]));
  for (const edge of model.edges.filter(edge => edge.kind === 'contains')) children.get(edge.from)?.push(edge.to);
  const pairs = new Set();
  for (const parent of children.keys()) {
    const pending = [...(children.get(parent) ?? [])], seen = new Set();
    while (pending.length) {
      const child = pending.pop();
      if (seen.has(child)) continue;
      seen.add(child); pairs.add(`${parent}\u0000${child}`);
      pending.push(...(children.get(child) ?? []));
    }
  }
  return pairs;
}

export class MeasureInputError extends Error {
  constructor(message, diagnostics = []) {
    super(message);
    this.name = 'MeasureInputError';
    this.diagnostics = diagnostics;
  }
}

/** Card boxes, native measured paths and arrow bindings from Locus Map scene elements. */
export function geometryFromElements(model, elements) {
  const edgeModel = new Map(model.edges.map(edge => [edge.id, edge]));
  const nodes = new Map(), edges = [], problems = [];
  for (const element of elements) {
    const mapping = mappingOf(element);
    if (!mapping || element.isDeleted) continue;
    if (mapping.kind === 'node' && mapping.role === 'shape') {
      if (nodes.has(mapping.semanticId)) problems.push(`node:${mapping.semanticId}:duplicate`);
      nodes.set(mapping.semanticId, { box: { x: element.x, y: element.y, width: element.width, height: element.height } });
    }
    if (mapping.kind === 'edge' && mapping.role === 'arrow') {
      const edge = edgeModel.get(mapping.semanticId);
      if (!edge) { problems.push(`edge:${mapping.semanticId}:unknown`); continue; }
      if (edges.some(item => item.id === edge.id)) problems.push(`edge:${edge.id}:duplicate`);
      // A skeleton names its ends with start/end; a saved Excalidraw arrow with start/endBinding.
      const bindings = [element.startBinding?.elementId ?? element.start?.id ?? null, element.endBinding?.elementId ?? element.end?.id ?? null];
      edges.push({ id: edge.id, from: edge.from, to: edge.to, points: element.points.map(([x, y]) => [element.x + x, element.y + y]),
        route: measureRoute(element),
        bindings, arrowheads: [element.startArrowhead ?? null, element.endArrowhead ?? null] });
    }
  }
  for (const node of model.nodes) if (!nodes.has(node.id)) problems.push(`node:${node.id}:missing`);
  for (const edge of model.edges) if (!edges.some(item => item.id === edge.id)) problems.push(`edge:${edge.id}:missing`);
  return { nodes, edges, problems };
}

/** Edge text of a saved scene: the bound text element of each arrow, as actually placed. */
function savedEdgeTexts(graph) {
  const texts = new Map();
  for (const element of graph) {
    const mapping = mappingOf(element);
    if (element.type !== 'text' || mapping?.kind !== 'edge' || !element.containerId) continue;
    texts.set(mapping.semanticId, element);
  }
  return texts;
}

/**
 * Place assertions over final coordinates.
 * - left/right: an outer column (plan §2 A4): the node lies wholly left (right) of every card that is
 *   not itself asserted to the same side in this view.
 * - top/bottom: a band, as the product's existing `place` hints are row-based: no other card lies
 *   wholly above (below) the node. A stricter "wholly above every card" would fail every top row that
 *   holds more than one card.
 */
export function checkPlacements(nodes, assertions) {
  const sameSide = place => new Set(assertions.filter(item => item.place === place).map(item => item.node));
  return assertions.map(({ node, place, source }) => {
    if (!nodes.has(node)) return { node, place, source, met: false, offenders: [], problem: 'unknown node' };
    const own = rect(nodes.get(node).box);
    const group = sameSide(place);
    const offending = {
      top: (id, other) => other.bottom <= own.top,
      bottom: (id, other) => other.top >= own.bottom,
      left: (id, other) => !group.has(id) && other.left < own.right,
      right: (id, other) => !group.has(id) && other.right > own.left,
    }[place];
    const offenders = [...nodes].filter(([id, other]) => id !== node && offending(id, rect(other.box))).map(([id]) => id).sort();
    return { node, place, source, met: offenders.length === 0, offenders };
  });
}

/** `place` hints the product already accepts (semantic and decision views). */
export function modelPlacementAssertions(model) {
  return (model.layout?.hints || []).filter(hint => typeof hint.node === 'string' && PLACES.includes(hint.place))
    .map(hint => ({ node: hint.node, place: hint.place, source: 'model hint' }));
}

/**
 * Fit and label size on the earlier definition: bounds of the graph without edge label text, so a
 * fresh skeleton (labels nested in arrows) and a saved scene (labels as text elements) agree.
 */
function fitOf(graph, canvases, geometry) {
  // Curve overshoot can lie outside the editable point hull used by sceneBounds.
  const bounds = sceneBounds([
    ...graph.filter(element => element.type !== 'arrow' && !(element.type === 'text' && mappingOf(element)?.kind === 'edge')),
    ...geometry.edges.map(edge => {
      const b = edge.route.bounds;
      return { x: b.left, y: b.top, width: b.right - b.left, height: b.bottom - b.top };
    }),
  ]);
  const fonts = [];
  for (const element of graph) {
    const mapping = mappingOf(element);
    if (mapping?.kind !== 'edge') continue;
    if (element.type === 'text' && Number.isFinite(element.fontSize)) fonts.push(element.fontSize);
    if (element.type === 'arrow' && Number.isFinite(element.label?.fontSize)) fonts.push(element.label.fontSize);
  }
  const labelFont = fonts.length ? Math.min(...fonts) : EDGE_FONT_SIZE;
  const application = fitZoomForBounds(bounds, canvases.application), browser = fitZoomForBounds(bounds, canvases.browser);
  return {
    width: bounds ? Math.round(bounds.maxX - bounds.minX) : 0, height: bounds ? Math.round(bounds.maxY - bounds.minY) : 0,
    fitApplication: Number(application.toFixed(3)), fitBrowser: Number(browser.toFixed(3)), fitBrowserShown: shownZoom(browser),
    edgeLabelFont: labelFont, edgeLabelPxBrowserShown: Number((labelFont * shownZoom(browser)).toFixed(1)),
  };
}

/** Per-edge attribution of the product's inspectC4Layout notes. */
function attributeC4(perEdge, diagnostics) {
  const byId = new Map(perEdge.map(edge => [edge.id, edge]));
  for (const edge of perEdge) Object.assign(edge, { backEnds: 0, nonFacingEnds: 0, foreignCards: 0 });
  const field = { backExits: 'backEnds', backEntries: 'backEnds', nonFacingEnds: 'nonFacingEnds', edgeForeignCardIntersections: 'foreignCards' };
  for (const note of diagnostics) {
    const edge = field[note.metric] && byId.get(note.ids[0]);
    if (edge) edge[field[note.metric]] += 1;
  }
}

/**
 * Measure one view from its projected model and scene elements.
 * @param {object} model projected single-view model
 * @param {object[]} elements skeleton or saved scene elements (guide elements are excluded here)
 * @param {{viewId?: string, source: 'fresh'|'scene', layout?: object, traces?: {id:string, edges:string[]}[],
 *   placements?: {node:string, place:string, source?:string}[], shortestPaths?: boolean,
 *   sourceDescription?: string}} options
 */
export function measureElements(model, elements, { viewId = model.id, source, layout = null, representation, traces = [], placements = [], shortestPaths = true, viewport, sourceDescription }) {
  const canvases = measurementCanvases(viewport);
  const nativeFresh = source === 'fresh' && (representation === 'official-scene' || model.layout?.family === 'component');
  if (nativeFresh) {
    const admission = inspectSavedSemanticScene(model, elements, { sourceDescription });
    if (!admission.valid) throw new MeasureInputError(`Fresh view ${viewId} needs its own admitted official scene.`, [
      { code: model.layout?.family === 'component' ? 'FRESH_COMPONENT_SCENE_REQUIRED' : 'FRESH_OFFICIAL_SCENE_REQUIRED', path: viewId, message: 'Render this view with the official browser before measuring its native labels.' },
      ...admission.diagnostics,
    ]);
  }
  const graph = elements.filter(element => !element.isDeleted && !isGuideElement(model, element));
  const geometry = geometryFromElements(model, graph);
  if (geometry.problems.length) throw new MeasureInputError(`View ${viewId} scene does not match its model.`, geometry.problems);
  const measured = measureGeometry(geometry.nodes, geometry.edges, { shortestPaths, ancestorPairs: containmentAncestorPairs(model) });
  // Labels as placed: the router's boxes (fresh) or the saved bound text elements (scene).
  const texts = source === 'scene' || nativeFresh ? savedEdgeTexts(graph) : null;
  const labelBoxes = new Map(texts
    ? [...texts].map(([id, text]) => [id, { left: text.x, top: text.y, right: text.x + text.width, bottom: text.y + text.height }])
    : [...(layout?.edgeRoutes || [])].filter(([, route]) => route.labelBox).map(([id, route]) => [id, route.labelBox]));
  const labels = measureLabels(geometry.nodes, geometry.edges, labelBoxes);
  // inspectC4Layout reads label text from arrow.label (skeleton form); give saved arrows their bound text.
  const inspectedGraph = texts ? graph.map(element => {
    const text = element.type === 'arrow' && texts.get(mappingOf(element)?.semanticId);
    return text && !element.label ? { ...element, label: {
      text: text.text,
      originalText: text.originalText,
      fontSize: text.fontSize,
    } } : element;
  }) : graph;
  const inspected = inspectC4Layout(model, inspectedGraph, { viewport: canvases.application, labelBoxes });
  attributeC4(measured.perEdge, inspected.diagnostics);
  const noSlot = layout ? layout.diagnostics.filter(diagnostic => diagnostic.code === 'LABEL_NO_SLOT').map(diagnostic => diagnostic.path.split('/').at(-1)) : null;
  const byId = new Map(geometry.edges.map(edge => [edge.id, edge]));
  for (const edge of measured.perEdge) {
    Object.assign(edge, labels.perEdge.get(edge.id), {
      labelPlaced: labelBoxes.has(edge.id),
      labelNoSlot: noSlot ? Number(noSlot.includes(edge.id)) : null,
      bindings: byId.get(edge.id).bindings, arrowheads: byId.get(edge.id).arrowheads,
    });
  }
  const placementResults = checkPlacements(geometry.nodes, [...modelPlacementAssertions(model), ...placements]);
  const c4 = { ...inspected.metrics };
  const c4NotApplicable = measured.applicability.nativeCurveEdges.length
    ? ['bendsTotal', 'bendsMax', 'edgesOverBendLimit', 'detourMax', 'detourNoCorridor'] : [];
  for (const key of c4NotApplicable) c4[key] = null;
  Object.assign(measured.metrics, labels.metrics, {
    edgeForeignCard: c4.edgeForeignCardIntersections,
    backEnds: c4.backExits + c4.backEntries,
    nonFacingEnds: c4.nonFacingEnds,
    sharedEndpointPairs: c4.sharedEndpointPairs,
    labelNoSlot: noSlot ? noSlot.length : null,
    placementUnmet: placementResults.filter(result => !result.met).length,
  });
  return {
    view: viewId, family: model.layout?.family ?? null, source,
    metrics: measured.metrics,
    applicability: { ...measured.applicability, c4NotApplicable },
    traces: Object.fromEntries(traces.map(trace => [trace.id, measureTrace(measured, trace.edges)])),
    placements: placementResults,
    c4: { complete: inspected.complete, ...c4, unsupported: inspected.unsupported },
    fit: fitOf(graph, canvases, geometry),
    product: layout ? {
      labelNoSlotEdges: noSlot,
      otherDiagnostics: layout.diagnostics.filter(diagnostic => diagnostic.code !== 'LABEL_NO_SLOT').map(diagnostic => diagnostic.code),
    } : null,
    edges: measured.perEdge.map(roundedEdge),
    detail: { ...measured.detail, labels: labels.detail },
  };
}

/** Projection and one skeleton computation together with its geometry and diagnostics. */
export function freshView(model, chain, viewId, engines) {
  const projected = chain ? projectView(model, chain, viewId) : model;
  const { layout, elements } = buildSceneSkeleton(projected, engines);
  return { model: projected, elements, layout };
}
