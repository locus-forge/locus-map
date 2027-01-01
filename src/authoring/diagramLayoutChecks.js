import { boundTextBox, elementBounds, measureRoute } from '@locus-forge/locus-draw/geometry';
import { presentation as drawPresentation } from '@locus-forge/locus-draw/scene';
import { inspectLayout } from '../adapter/layoutDiagnostics.js';

const overlapBounds = (left, right, minimum = 0) =>
  Math.min(left.right, right.right) - Math.max(left.left, right.left) > minimum
  && Math.min(left.bottom, right.bottom) - Math.max(left.top, right.top) > minimum;

const enclosedBounds = (parent, child, tolerance = 1) =>
  child.left >= parent.left - tolerance
  && child.right <= parent.right + tolerance
  && child.top >= parent.top - tolerance
  && child.bottom <= parent.bottom + tolerance;

const expandBounds = (box, gap) => ({
  left: box.left - gap,
  top: box.top - gap,
  right: box.right + gap,
  bottom: box.bottom + gap,
});

function finiteAxisAligned(element) {
  return Boolean(
    element
    && !element.isDeleted
    && element.angle === 0
    && Number.isFinite(element.x)
    && Number.isFinite(element.y)
    && Number.isFinite(element.width)
    && Number.isFinite(element.height)
    && element.width >= 0
    && element.height >= 0,
  );
}

function measureContainerHeaderTextBounds(text) {
  if (!finiteAxisAligned(text) || text.type !== 'text') return null;
  if (typeof text.text !== 'string' || !text.text.trim() || !Number.isFinite(text.fontSize) || text.fontSize <= 0) {
    return elementBounds(text);
  }
  const lines = text.text.replace(/\r\n?/gu, '\n').split('\n');
  const maxWidth = Math.max(
    0,
    ...lines.map(line => drawPresentation.renderedTextWidth(line, text.fontSize, text.fontFamily ?? 2)),
  );
  const width = text.width > 0 ? Math.min(text.width, maxWidth) : maxWidth;
  let x = text.x;
  if (text.width > width) {
    if (text.textAlign === 'center') x = text.x + (text.width - width) / 2;
    else if (text.textAlign === 'right') x = text.x + (text.width - width);
  }
  return elementBounds({ x, y: text.y, width, height: text.height });
}

/**
 * Exact, non-truncated clearance checks for declared container node shapes
 * (`ancestorPairs`), evaluated separately from Draw's 100-row diagnostic slice
 * so enclosing containers never flood or skew counts while sibling overlaps,
 * foreign container crossings, and container-header label collisions still fail.
 */
function mergeContainerShapeClearance(baseResult, allElements, { ancestorPairs, edgeEndpoints, containsEdgeIds, containerNodeIds }) {
  const active = allElements.filter(finiteAxisAligned);
  const byId = new Map(active.map(el => [el.id, el]));
  const containerShapes = [];
  const nonContainerShapes = [];
  const containerTextsByNode = new Map();
  const nonContainsArrows = [];
  const edgeLabels = [];

  for (const el of active) {
    const mapping = el.customData?.locusMap;
    if (mapping?.kind === 'node') {
      if (mapping.role === 'shape') {
        const entry = { element: el, id: mapping.semanticId, box: elementBounds(el) };
        if (containerNodeIds.has(mapping.semanticId)) containerShapes.push(entry);
        else nonContainerShapes.push(entry);
      } else if (el.type === 'text' && containerNodeIds.has(mapping.semanticId)) {
        const textBox = measureContainerHeaderTextBounds(el);
        if (textBox) {
          const list = containerTextsByNode.get(mapping.semanticId) ?? [];
          list.push(textBox);
          containerTextsByNode.set(mapping.semanticId, list);
        }
      }
      continue;
    }
    if (mapping?.kind === 'edge' && !containsEdgeIds?.has(mapping.semanticId)) {
      if (el.type === 'arrow' && Array.isArray(el.points) && el.points.length >= 2) {
        try {
          nonContainsArrows.push({
            element: el,
            edgeId: mapping.semanticId,
            route: measureRoute(el),
          });
        } catch {
          // Unsupported route geometry is already reported on baseResult by inspectLayout.
        }
      } else if (mapping.role === 'label' && el.type === 'text') {
        const owner = el.containerId ? byId.get(el.containerId) : null;
        const resolved = (owner?.type === 'arrow' ? boundTextBox(el, owner) : null) ?? el;
        edgeLabels.push({
          element: el,
          edgeId: mapping.semanticId,
          box: elementBounds(resolved),
        });
      }
    }
  }

  const isAncestorOfEndpoint = (edgeId, containerId) => {
    const endpoints = edgeEndpoints?.get(edgeId);
    return Boolean(endpoints?.some(endpointId => ancestorPairs.has(`${containerId}\u0000${endpointId}`)));
  };

  let extraNodeOverlaps = 0;
  let extraEdgeNode = 0;
  let extraTextNode = 0;
  let extraLabelNode = 0;
  const extraDiagnostics = [];
  const pushDiag = (kind, leftEl, rightEl) => {
    if (baseResult.diagnostics.length + extraDiagnostics.length < 100) {
      extraDiagnostics.push({ kind, ids: [leftEl.id, rightEl.id] });
    }
  };

  for (let i = 0; i < containerShapes.length; i += 1) {
    const left = containerShapes[i];
    for (let j = i + 1; j < containerShapes.length; j += 1) {
      const right = containerShapes[j];
      if ((ancestorPairs.has(`${left.id}\u0000${right.id}`) && enclosedBounds(left.box, right.box, 1))
        || (ancestorPairs.has(`${right.id}\u0000${left.id}`) && enclosedBounds(right.box, left.box, 1))) {
        continue;
      }
      if (overlapBounds(left.box, right.box, 1)) {
        extraNodeOverlaps += 1;
        pushDiag('nodeOverlaps', left.element, right.element);
      }
    }
    for (const right of nonContainerShapes) {
      if (ancestorPairs.has(`${left.id}\u0000${right.id}`) && enclosedBounds(left.box, right.box, 1)) {
        continue;
      }
      if (overlapBounds(left.box, right.box, 1)) {
        extraNodeOverlaps += 1;
        pushDiag('nodeOverlaps', left.element, right.element);
      }
    }
  }

  for (const arrow of nonContainsArrows) {
    const endpoints = edgeEndpoints?.get(arrow.edgeId) ?? [];
    const endpointElIds = [arrow.element.startBinding?.elementId, arrow.element.endBinding?.elementId].filter(Boolean);
    for (const container of containerShapes) {
      if (isAncestorOfEndpoint(arrow.edgeId, container.id)) continue;
      const isEndpoint = endpoints.includes(container.id) || endpointElIds.includes(container.element.id);
      const collides = isEndpoint
        ? arrow.route.intersectsBox(container.box)
        : arrow.route.touchesBox(container.box, 4);
      if (collides) {
        extraEdgeNode += 1;
        pushDiag('edgeNodeIntersections', arrow.element, container.element);
      }
    }
  }

  for (const label of edgeLabels) {
    for (const container of containerShapes) {
      if (isAncestorOfEndpoint(label.edgeId, container.id)) {
        const headerBoxes = containerTextsByNode.get(container.id) ?? [];
        const expandedLabel = expandBounds(label.box, 4);
        if (headerBoxes.some(headerBox => overlapBounds(expandedLabel, headerBox, 0))) {
          extraLabelNode += 1;
          pushDiag('labelNodeOverlaps', label.element, container.element);
        }
        continue;
      }
      if (overlapBounds(label.box, container.box, 0)) {
        extraTextNode += 1;
        pushDiag('textNodeOverlaps', label.element, container.element);
      }
      if (overlapBounds(expandBounds(label.box, 4), container.box, 0)) {
        extraLabelNode += 1;
        pushDiag('labelNodeOverlaps', label.element, container.element);
      }
    }
  }

  if (!extraNodeOverlaps && !extraEdgeNode && !extraTextNode && !extraLabelNode) return baseResult;
  const combinedDiagnostics = [...baseResult.diagnostics, ...extraDiagnostics].slice(0, 100);
  const counts = {
    ...baseResult.counts,
    nodeOverlaps: (baseResult.counts.nodeOverlaps ?? 0) + extraNodeOverlaps,
    edgeNodeIntersections: (baseResult.counts.edgeNodeIntersections ?? 0) + extraEdgeNode,
    textNodeOverlaps: (baseResult.counts.textNodeOverlaps ?? 0) + extraTextNode,
  };
  const readerCounts = {
    ...baseResult.readerCounts,
    labelNodeOverlaps: (baseResult.readerCounts.labelNodeOverlaps ?? 0) + extraLabelNode,
  };
  const totalCount = [...Object.values(counts), ...Object.values(readerCounts)].reduce((sum, n) => sum + n, 0);
  return {
    ...baseResult,
    counts,
    readerCounts,
    diagnostics: combinedDiagnostics,
    omittedDiagnostics: Math.max(0, totalCount - combinedDiagnostics.length),
  };
}

function runCoreLayoutInspection(scene, options) {
  const result = inspectLayout(scene, options);
  if (!result.limited || result.unsupported.length) return result;
  const elements = Array.isArray(scene) ? scene : scene.elements;
  const active = elements.filter(element => !element.isDeleted);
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

/** Run Draw's clearance checks on an admitted scene. Disjoint rows of axis-aligned cards
 * cannot collide, so the same checks can be completed without comparing distant rows. */
export function inspectDiagramLayout(scene, options = {}) {
  const rawElements = Array.isArray(scene) ? scene : scene?.elements;
  const ancestorPairs = options?.ancestorPairs;
  const containsEdgeIds = options?.containsEdgeIds;
  if ((!ancestorPairs?.size && !containsEdgeIds?.size) || !Array.isArray(rawElements)) {
    return runCoreLayoutInspection(scene, options);
  }
  const containerNodeIds = new Set(
    [...(ancestorPairs ?? [])].map(entry => entry.split('\u0000')[0]),
  );
  const filteredElements = rawElements.filter(el => {
    const mapping = el?.customData?.locusMap;
    if (mapping?.kind === 'edge' && containsEdgeIds?.has(mapping.semanticId)) return false;
    if (mapping?.kind === 'node' && mapping.role === 'shape' && containerNodeIds.has(mapping.semanticId)) return false;
    return true;
  });
  const preparedScene = Array.isArray(scene) ? filteredElements : { ...scene, elements: filteredElements };
  const coreResult = runCoreLayoutInspection(preparedScene, options);
  if (!coreResult.complete || !containerNodeIds.size) return coreResult;
  return mergeContainerShapeClearance(coreResult, rawElements, {
    ancestorPairs,
    edgeEndpoints: options.edgeEndpoints,
    containsEdgeIds,
    containerNodeIds,
  });
}
