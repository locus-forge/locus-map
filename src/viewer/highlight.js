import { presentation } from '@locus-forge/locus-draw/scene';
import { boundTextBox, findSemanticElement, semanticElementId } from '../adapter/index.js';
import { rotationCenter } from './geometry.js';

const visibleText = element => element?.type === 'text' && !element.isDeleted && element.text?.trim()
  && element.opacity !== 0 && element.strokeColor !== 'transparent';

function edgeLabelClip(byId, edgeId, arrow, getBounds) {
  const mask = byId.get(semanticElementId('edge', edgeId, 'label-mask'));
  if (mask) return { x: mask.x, y: mask.y, width: mask.width, height: mask.height };
  const label = findSemanticElement(byId, 'edge', edgeId, 'label');
  if (!visibleText(label) || label.containerId !== arrow.id || arrow.type !== 'arrow'
    || !(label.width > 0 && label.height > 0) || !(arrow.points?.length >= 2)) return null;

  // Only the live renderer knows the painted position of a curved label after
  // reshaping. Supply its container map so Excalidraw ignores stale text x/y.
  let box = boundTextBox(label, arrow);
  if (!box && getBounds) {
    const [x, y, right, bottom] = getBounds([label], byId);
    box = { x, y, width: right - x, height: bottom - y };
  }
  const { x, y, width, height } = box ?? label;
  if (![x, y, width, height].every(Number.isFinite)) return null;
  return { x: x - 4, y: y - 4, width: width + 8, height: height + 8 };
}

/** Viewport rectangles only; strict comparison preserves the corner tie order. */
export function pathPanelCorner(panelRects = {}, nodeRects = []) {
  let chosen = 'top-left', minimum = Infinity;
  for (const corner of ['top-left', 'top-right', 'bottom-right']) {
    const panel = panelRects[corner];
    if (!panel) continue;
    const overlap = nodeRects.reduce((area, node) => area
      + Math.max(0, Math.min(panel.x + panel.width, node.x + node.width) - Math.max(panel.x, node.x))
      * Math.max(0, Math.min(panel.y + panel.height, node.y + node.height) - Math.max(panel.y, node.y)), 0);
    if (overlap < minimum) { chosen = corner; minimum = overlap; }
  }
  return chosen;
}

/** Shared by badge painting and panel avoidance, including rotated shapes. */
export function pathBadgeCircle(item, zoom) {
  const center = rotationCenter(item), angle = item.angle || 0;
  return {
    x: center.x - center.localX * Math.cos(angle) + center.localY * Math.sin(angle),
    y: center.y - center.localX * Math.sin(angle) - center.localY * Math.cos(angle),
    radius: Math.max(12, 5 + String(item.badge ?? '').length * 4) / zoom,
  };
}

export function neighbourhood(indexes, focus) {
  const nodeIds = new Set(), edgeIds = new Set();
  if (!focus) return { nodeIds, edgeIds };
  if (focus.kind === 'node') {
    nodeIds.add(focus.id);
    for (const edge of [...(indexes.incomingByNodeId.get(focus.id) || []), ...(indexes.outgoingByNodeId.get(focus.id) || [])]) {
      edgeIds.add(edge.id); nodeIds.add(edge.from); nodeIds.add(edge.to);
    }
  } else {
    const edge = indexes.edgesById.get(focus.id);
    if (edge) { edgeIds.add(edge.id); nodeIds.add(edge.from); nodeIds.add(edge.to); }
  }
  return { nodeIds, edgeIds };
}

export function focusStrokes(elements, indexes, focus, getBounds) {
  if (!focus) return [];
  const { nodeIds, edgeIds } = neighbourhood(indexes, focus);
  const byId = new Map(elements.filter(element => !element.isDeleted).map(element => [element.id, element]));
  const strokes = [];
  const add = (id, selected, clip) => {
    const element = byId.get(id);
    if (!element || element.strokeColor === 'transparent') return;
    const strokeWidth = element.strokeWidth + (selected ? 2.5 : 1);
    strokes.push({ source: element, strokeWidth, clip });
  };
  for (const id of nodeIds) {
    const selected = focus.kind === 'node' && focus.id === id;
    const canonicalNodeId = semanticElementId('node', id);
    const canonicalNode = byId.get(canonicalNodeId);
    const isCanonicalCard = canonicalNode?.customData?.locusMap?.kind === 'node'
      && canonicalNode.customData.locusMap.semanticId === id
      && canonicalNode.customData.locusMap.role === 'shape';
    if (isCanonicalCard) {
      add(canonicalNodeId, selected);
      add(semanticElementId('node', id, 'lifeline'), selected);
      const capId = semanticElementId('node', id, 'card-cap'), cap = byId.get(capId);
      add(semanticElementId('node', id, 'card-outline'), selected, cap);
      add(capId, selected);
      add(semanticElementId('node', id, 'card-fold'), selected);
    } else {
      const anchor = findSemanticElement(byId, 'node', id);
      if (anchor && anchor.type !== 'text' && anchor.strokeColor !== 'transparent') {
        add(anchor.id, selected);
      } else {
        const visiblePart = [...byId.values()].find(el =>
          el.customData?.locusMap?.kind === 'node' && el.customData.locusMap.semanticId === id
          && el.type !== 'text' && el.strokeColor !== 'transparent');
        if (visiblePart) add(visiblePart.id, selected);
      }
    }
  }
  for (const id of edgeIds) {
    const arrow = findSemanticElement(byId, 'edge', id);
    if (!arrow || arrow.type === 'text') continue;
    add(arrow.id, focus.kind === 'edge' && focus.id === id, edgeLabelClip(byId, id, arrow, getBounds));
  }
  // Paint in native order so a highlighted line never crosses a later outline.
  const order = new Map(elements.map((element, index) => [element.id, index]));
  return strokes.sort((a, b) => order.get(a.source.id) - order.get(b.source.id));
}

/** Path order is independent of scene paint order. Badges belong to node shapes,
 * while sequence lifelines remain highlighted without duplicate numbers. */
export function pathPrimitives(elements, path, getBounds) {
  if (path?.status !== 'found') return [];
  const byId = new Map(elements.filter(element => !element.isDeleted).map(element => [element.id, element]));
  const primitives = [];
  const add = (id, badge, edgeId) => {
    const element = byId.get(id);
    if (!element) return;
    const clip = element.type === 'arrow' && edgeId !== undefined
      ? edgeLabelClip(byId, edgeId, element, getBounds) : null;
    primitives.push({ id, type: element.type, x: element.x, y: element.y, width: element.width,
      height: element.height, angle: element.angle || 0, points: element.points?.map(point => [...point]),
      color: '#6035b5', lineWidth: 6, dashed: false, badge,
      arrowhead: element.type === 'arrow',
      ...(element.type === 'arrow' ? { clipRects: clip ? [clip] : [] } : {}),
    });
  };
  path.nodeIds.forEach((id, index) => {
    const nodeAnchor = findSemanticElement(byId, 'node', id);
    add(nodeAnchor?.id ?? semanticElementId('node', id), index + 1);
    add(semanticElementId('node', id, 'lifeline'));
    if (index < path.edgeIds.length) {
      const edgeId = path.edgeIds[index];
      const edgeAnchor = findSemanticElement(byId, 'edge', edgeId);
      add(edgeAnchor?.id ?? semanticElementId('edge', edgeId), undefined, edgeId);
    }
  });
  return primitives;
}

// A fixed-width heading can span several lifelines. Only the words should
// interrupt the highlight, including on shorter lines in the same column.
export function clearStandaloneText(context, elements) {
  for (const element of elements) {
    if (element.containerId || !visibleText(element)) continue;
    const { x, y, width, height, angle, text, textAlign, fontSize, fontFamily } = element;
    if (angle) {
      context.save();
      context.translate(x + width / 2, y + height / 2);
      context.rotate(angle);
    }
    const left = angle ? -width / 2 : x, top = angle ? -height / 2 : y;
    const lines = text.split('\n'), lineHeight = height / lines.length;
    const measure = (!element.autoResize || lines.length > 1) && Number.isFinite(fontSize) && fontSize > 0;
    const align = textAlign === 'center' ? 0.5 : textAlign === 'right' ? 1 : 0;
    lines.forEach((line, index) => {
      if (!line.trim()) return;
      const span = measure ? Math.min(width, presentation.renderedTextWidth(line, fontSize, fontFamily)) : width;
      context.clearRect(left + (width - span) * align, top + index * lineHeight, span, lineHeight);
    });
    if (angle) context.restore();
  }
}

export function paintHighlights(context, primitives, appState, bounds, pixelRatio = 1, elements = []) {
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  context.clearRect(0, 0, bounds.width, bounds.height);
  const zoom = appState.zoom?.value || 1;
  context.translate((appState.offsetLeft || 0) - bounds.left, (appState.offsetTop || 0) - bounds.top);
  context.scale(zoom, zoom);
  context.translate(appState.scrollX || 0, appState.scrollY || 0);
  for (const item of primitives) {
    context.save();
    if (item.clipRects?.length) {
      context.beginPath();
      context.rect((bounds.left - (appState.offsetLeft || 0)) / zoom - (appState.scrollX || 0),
        (bounds.top - (appState.offsetTop || 0)) / zoom - (appState.scrollY || 0), bounds.width / zoom, bounds.height / zoom);
      for (const box of item.clipRects) context.rect(box.x, box.y, box.width, box.height);
      context.clip('evenodd');
    }
    const center = rotationCenter(item);
    context.translate(center.x, center.y);
    context.rotate(item.angle);
    context.translate(-center.localX, -center.localY);
    context.strokeStyle = item.color; context.lineWidth = item.lineWidth / zoom;
    context.setLineDash(item.dashed ? [7 / zoom, 5 / zoom] : []);
    context.beginPath();
    if (item.points?.length) {
      item.points.forEach(([x, y], index) => index ? context.lineTo(x, y) : context.moveTo(x, y));
    } else if (item.type === 'diamond') {
      context.moveTo(item.width / 2, 0); context.lineTo(item.width, item.height / 2);
      context.lineTo(item.width / 2, item.height); context.lineTo(0, item.height / 2); context.closePath();
    } else if (item.type === 'ellipse') {
      context.ellipse(item.width / 2, item.height / 2, item.width / 2, item.height / 2, 0, 0, Math.PI * 2);
    } else context.rect(0, 0, item.width, item.height);
    context.stroke();
    if (item.arrowhead && item.points?.length > 1) {
      const end = item.points.at(-1);
      const previous = item.points.slice(0, -1).reverse().find(point => point[0] !== end[0] || point[1] !== end[1]);
      if (previous) {
        const angle = Math.atan2(end[1] - previous[1], end[0] - previous[0]), size = 12 / zoom;
        context.beginPath();
        context.moveTo(end[0] - size * Math.cos(angle - Math.PI / 6), end[1] - size * Math.sin(angle - Math.PI / 6));
        context.lineTo(...end);
        context.lineTo(end[0] - size * Math.cos(angle + Math.PI / 6), end[1] - size * Math.sin(angle + Math.PI / 6));
        context.stroke();
      }
    }
    context.restore();
  }
  clearStandaloneText(context, elements);
  for (const item of primitives) {
    if (item.badge !== undefined) {
      // Keep text upright and screen-sized, including rotated node shapes.
      context.save();
      const { x, y, radius } = pathBadgeCircle(item, zoom);
      context.translate(x, y);
      context.beginPath(); context.arc(0, 0, radius, 0, Math.PI * 2);
      context.fillStyle = '#fff'; context.fill();
      context.strokeStyle = item.color; context.lineWidth = 2 / zoom; context.setLineDash([]); context.stroke();
      context.fillStyle = '#23103f'; context.font = `bold ${13 / zoom}px sans-serif`;
      context.textAlign = 'center'; context.textBaseline = 'middle'; context.fillText(String(item.badge), 0, 0);
      context.restore();
    }
  }
}
