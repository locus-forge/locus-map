import { boundTextBox } from '@locus-forge/locus-draw/geometry';
import { presentation as drawPresentation } from '@locus-forge/locus-draw/scene';

const pair = (left, right) => `${left}\u0000${right}`;

function finiteBox(element) {
  return Boolean(
    element
    && Number.isFinite(element.x)
    && Number.isFinite(element.y)
    && Number.isFinite(element.width)
    && Number.isFinite(element.height)
    && element.width >= 0
    && element.height >= 0,
  );
}

function boxesOverlap(left, right, inset = 1) {
  const leftMinX = left.x + inset;
  const leftMaxX = left.x + left.width - inset;
  const leftMinY = left.y + inset;
  const leftMaxY = left.y + left.height - inset;
  const rightMinX = right.x + inset;
  const rightMaxX = right.x + right.width - inset;
  const rightMinY = right.y + inset;
  const rightMaxY = right.y + right.height - inset;
  if (leftMinX >= leftMaxX || leftMinY >= leftMaxY || rightMinX >= rightMaxX || rightMinY >= rightMaxY) {
    return false;
  }
  return leftMinX < rightMaxX && rightMinX < leftMaxX && leftMinY < rightMaxY && rightMinY < leftMaxY;
}

function boxEncloses(outer, inner, tolerance = 1) {
  return (
    inner.x >= outer.x - tolerance
    && inner.y >= outer.y - tolerance
    && inner.x + inner.width <= outer.x + outer.width + tolerance
    && inner.y + inner.height <= outer.y + outer.height + tolerance
  );
}

function segmentIntersectsBox(p1, p2, box, inset = 2) {
  const minX = box.x + inset;
  const maxX = box.x + box.width - inset;
  const minY = box.y + inset;
  const maxY = box.y + box.height - inset;
  if (minX >= maxX || minY >= maxY) return false;
  let t0 = 0;
  let t1 = 1;
  const dx = p2[0] - p1[0];
  const dy = p2[1] - p1[1];
  for (const [p, q] of [
    [-dx, p1[0] - minX],
    [dx, maxX - p1[0]],
    [-dy, p1[1] - minY],
    [dy, maxY - p1[1]],
  ]) {
    if (p === 0) {
      if (q < 0) return false;
    } else {
      const ratio = q / p;
      if (p < 0) {
        if (ratio > t1) return false;
        if (ratio > t0) t0 = ratio;
      } else {
        if (ratio < t0) return false;
        if (ratio < t1) t1 = ratio;
      }
    }
  }
  return t0 <= t1;
}

function polylineIntersectsBox(points, box, inset = 2) {
  for (let index = 0; index < points.length - 1; index += 1) {
    if (segmentIntersectsBox(points[index], points[index + 1], box, inset)) return true;
  }
  return false;
}

function sampleArrowRoute(arrow) {
  const rawPoints = Array.isArray(arrow?.points) ? arrow.points : [];
  const world = rawPoints
    .filter(pt => Array.isArray(pt) && pt.length >= 2 && Number.isFinite(pt[0]) && Number.isFinite(pt[1]))
    .map(([px, py]) => [arrow.x + px, arrow.y + py]);
  if (!arrow?.roundness || world.length <= 2) return world;

  // Catmull-Rom sampling approximates Excalidraw curved multi-point routes deterministically.
  const sampled = [world[0]];
  const steps = 12;
  for (let i = 0; i < world.length - 1; i += 1) {
    const p0 = world[Math.max(0, i - 1)];
    const p1 = world[i];
    const p2 = world[i + 1];
    const p3 = world[Math.min(world.length - 1, i + 2)];
    for (let step = 1; step <= steps; step += 1) {
      const t = step / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      const x = 0.5 * (
        (2 * p1[0])
        + (-p0[0] + p2[0]) * t
        + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2
        + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3
      );
      const y = 0.5 * (
        (2 * p1[1])
        + (-p0[1] + p2[1]) * t
        + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2
        + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3
      );
      sampled.push([x, y]);
    }
  }
  return sampled;
}

function paintedTextBox(element) {
  if (!finiteBox(element)) return null;
  const text = typeof element.text === 'string' ? element.text : '';
  if (!text.trim() || !Number.isFinite(element.fontSize) || element.fontSize <= 0) {
    return { x: element.x, y: element.y, width: element.width, height: element.height };
  }
  const lines = text.replace(/\r\n?/gu, '\n').split('\n');
  const measuredWidth = Math.max(
    0,
    ...lines.map(line => drawPresentation.renderedTextWidth(line, element.fontSize, element.fontFamily ?? 2)),
  );
  const width = element.width > 0 ? Math.min(element.width, measuredWidth) : measuredWidth;
  const height = element.height > 0
    ? element.height
    : lines.length * element.fontSize * (Number.isFinite(element.lineHeight) ? element.lineHeight : 1.25);
  let x = element.x;
  if (element.width > width) {
    if (element.textAlign === 'center') x = element.x + (element.width - width) / 2;
    else if (element.textAlign === 'right') x = element.x + (element.width - width);
  }
  return { x, y: element.y, width, height };
}

function resolveEdgeLabelBox(label, ownerArrow) {
  if (label.containerId && ownerArrow && label.containerId === ownerArrow.id && !ownerArrow.roundness) {
    try {
      const computed = boundTextBox(label, ownerArrow);
      if (computed && finiteBox(computed) && computed.width > 0 && computed.height > 0) {
        return computed;
      }
    } catch {
      // Fall back to element geometry when boundTextBox cannot evaluate an exotic route.
    }
  }
  return paintedTextBox(label);
}

function isLifelineAnchor(shape, node, model) {
  if (!finiteBox(shape)) return false;
  if (shape.width <= 16 && shape.height > Math.max(48, shape.width * 4)) return true;
  if (model?.plantuml?.kind === 'sequence' && (node?.kind === 'participant' || node?.kind === 'actor')) {
    return true;
  }
  return false;
}

function backgroundAlpha(rawColor) {
  if (typeof rawColor !== 'string') return 0;
  const bg = rawColor.trim().toLowerCase();
  if (!bg || bg === 'transparent' || bg === 'none') return 0;
  if (/^#[0-9a-f]{3}$/u.test(bg) || /^#[0-9a-f]{6}$/u.test(bg)) return 1;
  if (/^#[0-9a-f]{4}$/u.test(bg)) return parseInt(bg[4] + bg[4], 16) / 255;
  if (/^#[0-9a-f]{8}$/u.test(bg)) return parseInt(bg.slice(7, 9), 16) / 255;
  const rgba = /^rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/u.exec(bg);
  if (rgba) {
    if (!rgba[1]) return 1;
    return rgba[1].endsWith('%') ? Number(rgba[1].slice(0, -1)) / 100 : Number(rgba[1]);
  }
  return 1;
}

function isOpaqueMaskShape(element) {
  if (!element || element.isDeleted || !['rectangle', 'ellipse', 'diamond'].includes(element.type)) return false;
  if (!finiteBox(element)) return false;
  if ((element.fillStyle ?? 'solid') !== 'solid') return false;
  if (backgroundAlpha(element.backgroundColor) < 0.95) return false;
  return (element.opacity ?? 100) >= 95;
}

function hasOpaqueMaskBetween(arrowPaintIndex, textPaintIndex, textBox, activeElements) {
  if (arrowPaintIndex >= textPaintIndex) return false;
  for (let idx = arrowPaintIndex + 1; idx < textPaintIndex; idx += 1) {
    const candidate = activeElements[idx];
    if (isOpaqueMaskShape(candidate) && boxEncloses(candidate, textBox, 2)) {
      return true;
    }
  }
  return false;
}

function buildDrawSceneAncestorPairs(model, baseAncestorPairs) {
  const result = new Set(baseAncestorPairs);
  if (model?.plantuml?.kind === 'entities' && Array.isArray(model.nodes)) {
    const ids = model.nodes.map(node => node.id);
    for (const parent of ids) {
      const prefix = `${parent}.`;
      for (const child of ids) {
        if (child !== parent && child.startsWith(prefix)) {
          result.add(pair(parent, child));
        }
      }
    }
  }
  return result;
}

function computeTransitiveAreaMembers(areas, ancestorPairs) {
  const byId = new Map(areas.map(area => [area.id, area]));
  const childrenByArea = new Map(areas.map(area => [area.id, []]));
  for (const area of areas) {
    if (area.parentId && childrenByArea.has(area.parentId)) {
      childrenByArea.get(area.parentId).push(area.id);
    }
  }
  const nodeIds = [];
  for (const entry of ancestorPairs) {
    const [, child] = entry.split('\u0000');
    nodeIds.push(child);
  }
  const uniqueDescendants = [...new Set(nodeIds)];
  const result = new Map();

  for (const area of areas) {
    const members = new Set();
    const stack = [area.id];
    const seenAreas = new Set();
    while (stack.length) {
      const currentId = stack.pop();
      if (seenAreas.has(currentId)) continue;
      seenAreas.add(currentId);
      const current = byId.get(currentId);
      for (const nodeId of current?.nodeIds ?? []) {
        members.add(nodeId);
        for (const descId of uniqueDescendants) {
          if (ancestorPairs.has(pair(nodeId, descId))) members.add(descId);
        }
      }
      for (const childAreaId of childrenByArea.get(currentId) ?? []) {
        stack.push(childAreaId);
      }
    }
    result.set(area.id, members);
  }
  return result;
}

/**
 * Deterministic geometric and container-membership inspection for `draw-scene-v1`
 * scenes, supporting curved (`roundness`) and high-vertex polylines, thin sequence
 * lifelines, declared container nodes (`contains`), and bound boundary `areas`.
 */
export function inspectDrawSceneLayout(model, scene, { ancestorPairs: baseAncestorPairs = new Set() } = {}) {
  const active = Array.isArray(scene?.elements)
    ? scene.elements.filter(element => element && !element.isDeleted)
    : [];
  const paintIndex = new Map(active.map((element, index) => [element.id, index]));
  const nodesById = new Map((model?.nodes ?? []).map(node => [node.id, node]));
  const edgesById = new Map((model?.edges ?? []).map(edge => [edge.id, edge]));
  const ancestorPairs = buildDrawSceneAncestorPairs(model, baseAncestorPairs);
  const containerNodeIds = new Set();
  for (const entry of ancestorPairs) {
    const [parentId] = entry.split('\u0000');
    containerNodeIds.add(parentId);
  }

  const nodeShapes = new Map();
  const nodeTextParts = new Map();
  const areaShapes = new Map();
  const edgeArrows = new Map();
  const edgeLabels = new Map();
  const standaloneTexts = [];
  const allArrows = [];

  for (const element of active) {
    const mapping = element.customData?.locusMap;
    if (element.type === 'arrow' && Array.isArray(element.points) && element.points.length >= 2 && Number.isFinite(element.x) && Number.isFinite(element.y)) {
      const semanticEdgeId = mapping?.kind === 'edge' && mapping.role === 'arrow' ? mapping.semanticId : null;
      const route = {
        element,
        id: semanticEdgeId ?? element.id,
        semanticEdgeId,
        edge: semanticEdgeId ? edgesById.get(semanticEdgeId) : null,
        points: sampleArrowRoute(element),
        index: paintIndex.get(element.id) ?? 0,
      };
      allArrows.push(route);
      if (semanticEdgeId && !edgeArrows.has(semanticEdgeId)) {
        edgeArrows.set(semanticEdgeId, route);
      }
      continue;
    }

    if (mapping?.kind === 'node') {
      if (mapping.role === 'shape' && finiteBox(element) && !nodeShapes.has(mapping.semanticId)) {
        nodeShapes.set(mapping.semanticId, element);
      } else if (element.type === 'text' && finiteBox(element)) {
        const list = nodeTextParts.get(mapping.semanticId) ?? [];
        list.push(element);
        nodeTextParts.set(mapping.semanticId, list);
      }
      continue;
    }

    if (mapping?.kind === 'page' && mapping.role === 'area-shape' && typeof mapping.semanticId === 'string' && mapping.semanticId.startsWith('area:')) {
      const areaId = mapping.semanticId.slice('area:'.length);
      if (finiteBox(element) && !areaShapes.has(areaId)) {
        areaShapes.set(areaId, element);
      }
      continue;
    }

    if (mapping?.kind === 'edge' && mapping.role === 'label' && element.type === 'text' && finiteBox(element)) {
      if (!edgeLabels.has(mapping.semanticId)) {
        edgeLabels.set(mapping.semanticId, element);
      }
      continue;
    }

    if (!mapping && element.type === 'text' && !element.containerId && typeof element.text === 'string' && element.text.trim() && finiteBox(element)) {
      standaloneTexts.push(element);
    }
  }

  const sharesContainment = (leftId, rightId) =>
    ancestorPairs.has(pair(leftId, rightId)) || ancestorPairs.has(pair(rightId, leftId));

  const diagnostics = [];
  const nodeOverlaps = [];
  const labelNodeOverlaps = [];
  const labelLabelOverlaps = [];
  const labelEdgeOverlaps = [];
  const edgeNodeIntersections = [];

  const nodeEntries = [...nodeShapes.entries()];
  for (let i = 0; i < nodeEntries.length; i += 1) {
    const [leftId, leftShape] = nodeEntries[i];
    if (isLifelineAnchor(leftShape, nodesById.get(leftId), model)) continue;
    for (let j = i + 1; j < nodeEntries.length; j += 1) {
      const [rightId, rightShape] = nodeEntries[j];
      if (isLifelineAnchor(rightShape, nodesById.get(rightId), model)) continue;
      if (sharesContainment(leftId, rightId)) continue;
      if (boxesOverlap(leftShape, rightShape, 1)) {
        const row = { kind: 'nodeOverlaps', code: 'CARD_OVERLAP', ids: [leftId, rightId] };
        nodeOverlaps.push(row);
        diagnostics.push(row);
      }
    }
  }

  for (const [edgeId, route] of edgeArrows.entries()) {
    const edge = route.edge;
    if (edge?.kind === 'contains') continue;
    for (const [nodeId, shape] of nodeEntries) {
      if (nodeId === edge?.from || nodeId === edge?.to) continue;
      if (isLifelineAnchor(shape, nodesById.get(nodeId), model)) continue;
      if (edge && (ancestorPairs.has(pair(nodeId, edge.from)) || ancestorPairs.has(pair(nodeId, edge.to)))) {
        continue;
      }
      if (polylineIntersectsBox(route.points, shape, 2)) {
        const row = { kind: 'edgeNodeIntersections', code: 'EDGE_CARD_CROSSING', ids: [edgeId, nodeId] };
        edgeNodeIntersections.push(row);
        diagnostics.push(row);
      }
    }
  }

  const resolvedLabels = [...edgeLabels.entries()]
    .map(([edgeId, element]) => {
      const ownerRoute = edgeArrows.get(edgeId);
      const box = resolveEdgeLabelBox(element, ownerRoute?.element);
      return box ? { edgeId, element, box, index: paintIndex.get(element.id) ?? 0 } : null;
    })
    .filter(Boolean);

  for (let i = 0; i < resolvedLabels.length; i += 1) {
    const labelItem = resolvedLabels[i];
    const edge = edgesById.get(labelItem.edgeId);

    for (const [nodeId, shape] of nodeEntries) {
      if (isLifelineAnchor(shape, nodesById.get(nodeId), model)) continue;
      const isEnclosingContainer = Boolean(
        containerNodeIds.has(nodeId)
        && edge
        && (ancestorPairs.has(pair(nodeId, edge.from)) || ancestorPairs.has(pair(nodeId, edge.to))),
      );
      if (isEnclosingContainer) {
        const intersectsHeaderText = (nodeTextParts.get(nodeId) ?? []).some(part => {
          const partBox = paintedTextBox(part);
          return Boolean(partBox && boxesOverlap(labelItem.box, partBox, 1));
        });
        const crossesContainerBorder = boxesOverlap(labelItem.box, shape, 1) && !boxEncloses(shape, labelItem.box, 1);
        if (intersectsHeaderText || crossesContainerBorder) {
          const row = { kind: 'labelNodeOverlaps', code: 'LABEL_CARD_COLLISION', ids: [labelItem.edgeId, nodeId] };
          labelNodeOverlaps.push(row);
          diagnostics.push(row);
        }
        continue;
      }
      if (boxesOverlap(labelItem.box, shape, 1)) {
        const row = { kind: 'labelNodeOverlaps', code: 'LABEL_CARD_COLLISION', ids: [labelItem.edgeId, nodeId] };
        labelNodeOverlaps.push(row);
        diagnostics.push(row);
      }
    }

    for (let j = i + 1; j < resolvedLabels.length; j += 1) {
      const otherLabel = resolvedLabels[j];
      if (boxesOverlap(labelItem.box, otherLabel.box, 1)) {
        const row = { kind: 'labelLabelOverlaps', code: 'LABEL_LABEL_COLLISION', ids: [labelItem.edgeId, otherLabel.edgeId] };
        labelLabelOverlaps.push(row);
        diagnostics.push(row);
      }
    }

    for (const route of allArrows) {
      const isBoundOwnerArrow = Boolean(labelItem.element.containerId && labelItem.element.containerId === route.element.id);
      if (isBoundOwnerArrow) continue;
      if (!polylineIntersectsBox(route.points, labelItem.box, 1)) continue;
      if (hasOpaqueMaskBetween(route.index, labelItem.index, labelItem.box, active)) continue;
      const ids = route.id === labelItem.edgeId ? [labelItem.edgeId] : [labelItem.edgeId, route.id];
      const row = { kind: 'labelEdgeOverlaps', code: 'LABEL_EDGE_COLLISION', ids };
      labelEdgeOverlaps.push(row);
      diagnostics.push(row);
    }
  }

  for (const textEl of standaloneTexts) {
    const box = paintedTextBox(textEl);
    if (!box || box.width <= 0 || box.height <= 0) continue;
    const textIdx = paintIndex.get(textEl.id) ?? 0;
    for (const route of allArrows) {
      if (!polylineIntersectsBox(route.points, box, 1)) continue;
      if (hasOpaqueMaskBetween(route.index, textIdx, box, active)) continue;
      const row = { kind: 'labelEdgeOverlaps', code: 'LABEL_EDGE_COLLISION', ids: [textEl.id, route.id] };
      labelEdgeOverlaps.push(row);
      diagnostics.push(row);
    }
  }

  const areaDiagnostics = [];
  for (const edge of model?.edges ?? []) {
    if (edge.kind !== 'contains') continue;
    const parentShape = nodeShapes.get(edge.from);
    const childShape = nodeShapes.get(edge.to);
    if (parentShape && childShape && !boxEncloses(parentShape, childShape, 1)) {
      areaDiagnostics.push({ code: 'AREA_MEMBER_OUTSIDE', ids: [edge.from, edge.to] });
    }
  }

  for (const containerId of containerNodeIds) {
    const containerShape = nodeShapes.get(containerId);
    if (!containerShape || isLifelineAnchor(containerShape, nodesById.get(containerId), model)) continue;
    for (const [nodeId, nodeShape] of nodeEntries) {
      if (nodeId === containerId || sharesContainment(containerId, nodeId)) continue;
      if (isLifelineAnchor(nodeShape, nodesById.get(nodeId), model)) continue;
      if (boxEncloses(containerShape, nodeShape, 1)) {
        areaDiagnostics.push({ code: 'AREA_NONMEMBER_INSIDE', ids: [containerId, nodeId] });
      }
    }
  }

  const declaredAreas = Array.isArray(model?.layout?.areas) ? model.layout.areas : [];
  if (declaredAreas.length) {
    const transitiveMembers = computeTransitiveAreaMembers(declaredAreas, ancestorPairs);
    for (const area of declaredAreas) {
      const areaShape = areaShapes.get(area.id);
      if (!areaShape) continue;
      for (const memberId of area.nodeIds ?? []) {
        const childShape = nodeShapes.get(memberId);
        if (childShape && !boxEncloses(areaShape, childShape, 1)) {
          areaDiagnostics.push({ code: 'AREA_MEMBER_OUTSIDE', ids: [area.id, memberId] });
        }
      }
      if (area.parentId) {
        const parentAreaShape = areaShapes.get(area.parentId);
        if (parentAreaShape && !boxEncloses(parentAreaShape, areaShape, 1)) {
          areaDiagnostics.push({ code: 'AREA_MEMBER_OUTSIDE', ids: [area.parentId, area.id] });
        }
      }
      const members = transitiveMembers.get(area.id) ?? new Set();
      for (const [nodeId, nodeShape] of nodeEntries) {
        if (members.has(nodeId)) continue;
        if (isLifelineAnchor(nodeShape, nodesById.get(nodeId), model)) continue;
        const enclosesAnyMember = [...members].some(memberId => ancestorPairs.has(pair(nodeId, memberId)));
        if (enclosesAnyMember) continue;
        if (boxEncloses(areaShape, nodeShape, 1)) {
          areaDiagnostics.push({ code: 'AREA_NONMEMBER_INSIDE', ids: [area.id, nodeId] });
        }
      }
    }
  }

  const layout = {
    complete: true,
    limited: false,
    unsupported: [],
    counts: {
      nodeOverlaps: nodeOverlaps.length,
      labelNodeOverlaps: labelNodeOverlaps.length,
      labelLabelOverlaps: labelLabelOverlaps.length,
      labelEdgeOverlaps: labelEdgeOverlaps.length,
      edgeNodeIntersections: edgeNodeIntersections.length,
      edgeCrossings: 0,
    },
    readerCounts: {
      edgeTextIntersections: 0,
      glyphTextOverlaps: 0,
      sharedEndpointCrossings: 0,
      sharedEdgeRuns: 0,
    },
    diagnostics,
  };

  return { layout, areaDiagnostics };
}
