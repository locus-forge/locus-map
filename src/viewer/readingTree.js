import { compactTreeCaption, compactTreeCard } from '@locus-forge/locus-draw/geometry';
import { readingTreeProblem } from '@locus-forge/locus-draw/source';
import { DRAW_SCENE_PROFILE } from '../contract/presentationProfile.js';
import { createPageLayer, isPageLegendElement, modelWithoutPageLegend } from '../adapter/page.js';

// Mirrors the tree port contract of Locus Draw (TREE_PORT_OFFSET): a fold port
// sits this many scene units beyond the card edge, centred on that side.
export const TREE_PORT_OFFSET = 18;
const TREE_PORT_CURVE_SAMPLES = 16;
const CURVE_RUN = 46;
const CAPTIONED_CURVE_RUN = 40;
const CAPTION_MARGIN = 7;
const SIBLING_GAP = 12;

const mapping = element => element.customData?.locusMap;
const point = (x, y) => ({ x, y });
const graphExtent = boxes => ({
  x: Math.min(...boxes.map(b => b.x)), y: Math.min(...boxes.map(b => b.y)),
  right: Math.max(...boxes.map(b => b.x + b.width)), bottom: Math.max(...boxes.map(b => b.y + b.height)),
});
const textRoles = new Set(['name', 'technology', 'responsibility', 'tag', 'type', 'claim', 'outcome', 'external']);
const pageRoles = new Set(['eyebrow', 'title', 'question', 'footer']);
const isSupportedPageRole = role => pageRoles.has(role) || (typeof role === 'string' && role.startsWith('legend-'));
const HEX_COLOR = /^#(?:[\da-f]{3}|[\da-f]{6})$/iu;
const isVisibleColor = color => typeof color === 'string' && color.trim() !== '' && color !== 'transparent';
const safeAccentHex = color => (typeof color === 'string' && HEX_COLOR.test(color.trim()) ? color.trim() : null);

function parseHexRgb(hex) {
  if (!hex) return null;
  const raw = hex.length === 4 ? hex.slice(1).split('').map(c => c + c).join('') : hex.slice(1);
  return [
    parseInt(raw.slice(0, 2), 16),
    parseInt(raw.slice(2, 4), 16),
    parseInt(raw.slice(4, 6), 16),
  ];
}

function isReadableAccentHex(hex) {
  const rgb = parseHexRgb(hex);
  if (!rgb) return false;
  // Reject very pale/white strokes that lose contrast on a light canvas.
  const luminance = (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255;
  return luminance <= 0.72;
}

function isChromaticHex(hex) {
  const rgb = parseHexRgb(hex);
  if (!rgb) return false;
  const [r, g, b] = rgb;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  // Skip near-black ink, near-white text, and neutral grays when picking a label accent.
  return isReadableAccentHex(hex) && max > 64 && min < 230 && (max - min) >= 24;
}

function countDescendants(rootId, childrenByParent) {
  const counts = new Map();
  function walk(id) {
    let total = 0;
    for (const edge of childrenByParent.get(id) ?? []) total += 1 + walk(edge.to);
    counts.set(id, total);
    return total;
  }
  walk(rootId);
  return counts;
}

/** Smooth S-curve connector matching Locus Draw's horizontal/roadmap shallow curve. */
export function smoothRoadmapCurve(fromBox, toBox, side) {
  const startX = side === 'right' ? fromBox.x + fromBox.width : fromBox.x;
  const startY = fromBox.y + fromBox.height / 2;
  const endX = side === 'right' ? toBox.x : toBox.x + toBox.width;
  const endY = toBox.y + toBox.height / 2;
  const forward = side === 'right' ? 1 : -1;
  const advance = forward * (endX - startX);
  const offset = endY - startY;
  if (advance <= 0 || Math.abs(offset) <= 1.5) return [[startX, startY], [endX, endY]];
  const lead = Math.min(26, advance / 6);
  const points = [[startX, startY]];
  for (let i = 0; i < 25; i++) {
    const t = i / 24;
    points.push([
      startX + forward * (lead + (advance - 2 * lead) * t),
      startY + offset * t * t * (3 - 2 * t),
    ]);
  }
  points.push([endX, endY]);
  return points;
}

/** Stem to the parent's outgoing port, then a tangent-aligned cubic to the child. */
export function treePortRoute(parent, child, {
  side = 'right',
  portOffset = TREE_PORT_OFFSET,
  samples = TREE_PORT_CURVE_SAMPLES,
  leadIn = 0,
} = {}) {
  if (side === 'bottom') {
    const startX = parent.x + parent.width / 2;
    const startY = parent.y + parent.height;
    const endX = child.x + child.width / 2;
    const endY = child.y;
    const available = (endY - startY) - leadIn;
    const effOffset = available >= portOffset ? portOffset : Math.max(0, available * 0.45);
    const portY = startY + effOffset;
    const curveEndY = endY - Math.min(leadIn, Math.max(0, endY - portY));
    const half = (curveEndY - portY) / 2;
    const c1y = portY + half, c2y = curveEndY - half;
    const points = effOffset > 0 ? [[startX, startY], [startX, portY]] : [[startX, startY]];
    for (let i = 1; i <= samples; i++) {
      const t = i / samples, u = 1 - t;
      const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
      points.push([
        (a + b) * startX + (c + d) * endX,
        a * portY + b * c1y + c * c2y + d * curveEndY,
      ]);
    }
    if (curveEndY !== endY) points.push([endX, endY]);
    return points;
  }
  const forward = side === 'left' ? -1 : 1;
  const startX = side === 'left' ? parent.x : parent.x + parent.width;
  const startY = parent.y + parent.height / 2;
  const endX = side === 'left' ? child.x + child.width : child.x;
  const endY = child.y + child.height / 2;
  const available = forward * (endX - startX) - leadIn;
  const effOffset = available >= portOffset ? portOffset : Math.max(0, available * 0.45);
  const portX = startX + forward * effOffset;
  const curveEndX = endX - forward * Math.min(leadIn, Math.max(0, forward * (endX - portX)));
  const half = (curveEndX - portX) / 2;
  const c1x = portX + half, c2x = curveEndX - half;
  const points = effOffset > 0 ? [[startX, startY], [portX, startY]] : [[startX, startY]];
  for (let i = 1; i <= samples; i++) {
    const t = i / samples, u = 1 - t;
    const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
    points.push([
      a * portX + b * c1x + c * c2x + d * curveEndX,
      (a + b) * startY + (c + d) * endY,
    ]);
  }
  if (curveEndX !== endX) points.push([endX, endY]);
  return points;
}

function layoutPortReadingTree(rootId, nodes, edges, collapsed, pins = new Map(), origin = { x: 0, y: 0 }, vertical = false) {
  const problem = readingTreeProblem({ rootId, edgeIds: edges.map(e => e.id) }, nodes.map(n => n.id), edges);
  if (problem) throw new Error(problem);
  const finiteSize = size => Number.isFinite(size.width) && size.width > 0 && Number.isFinite(size.height) && size.height > 0;
  if (!Number.isFinite(origin.x) || !Number.isFinite(origin.y) || nodes.some(n => !finiteSize(n))
    || edges.some(e => e.caption && !finiteSize(e.caption))) {
    throw new RangeError('Tree boxes and captions need finite positive dimensions and a finite origin.');
  }
  const byId = new Map(nodes.map(n => [n.id, n]));
  const children = new Map(nodes.map(n => [n.id, []]));
  const incoming = new Map(edges.map(e => [e.to, e]));
  for (const edge of edges) children.get(edge.from).push(edge);
  if (pins.size) {
    const pathParents = new Set();
    for (const [id, position] of pins) {
      const parentId = incoming.get(id)?.from;
      if (!byId.has(id) || !Number.isFinite(position.x) || !Number.isFinite(position.y)
        || (parentId !== undefined && (!pins.has(parentId) || pathParents.has(parentId) || collapsed.has(parentId)))) {
        throw new Error('Pins must form a visible path from the root to one selected card.');
      }
      if (parentId !== undefined) pathParents.add(parentId);
    }
  }
  if (vertical) {
    const topByRow = new Map();
    const rowGap = SIBLING_GAP + 4;
    function rows(id, y) {
      topByRow.set(id, y);
      for (const e of children.get(id)) {
        const gapY = TREE_PORT_OFFSET + (e.caption ? CAPTIONED_CURVE_RUN + e.caption.height + 2 * CAPTION_MARGIN : CURVE_RUN);
        rows(e.to, y + byId.get(id).height + gapY);
      }
    }
    rows(rootId, origin.y);
    for (const [id, position] of pins) {
      if (position.y !== topByRow.get(id)) {
        throw new RangeError('A pinned card must retain its vertical row position from the same tree layout.');
      }
    }
    const boxes = new Map(), routes = new Map();
    function packRow(id) {
      const n = byId.get(id), pinned = pins.get(id);
      const x = pinned?.x ?? -n.width / 2;
      const caption = incoming.get(id)?.caption;
      // The caption mask sits to the right of the vertical stem (endX + 4 .. endX + caption.width + 8).
      const ownRight = Math.max(x + n.width, caption ? x + n.width / 2 + caption.width + 12 : x + n.width);
      const bands = (collapsed.has(id) ? [] : children.get(id)).map(e => packRow(e.to));
      const fixed = bands.findIndex(b => pins.has(b.id));
      if (bands.length) {
        if (fixed < 0) {
          let cursor = 0;
          for (let i = 0; i < bands.length; i++) {
            const b = bands[i];
            b.offset = cursor - b.left;
            cursor = b.right + b.offset + rowGap;
          }
          const childrenCardLeft = Math.min(...bands.map(b => b.cardLeft + b.offset));
          const childrenCardRight = Math.max(...bands.map(b => b.cardRight + b.offset));
          const shift = (x + n.width / 2) - (childrenCardLeft + childrenCardRight) / 2;
          for (const b of bands) b.offset += shift;
        } else {
          let cursor = bands[fixed].left;
          for (let i = fixed - 1; i >= 0; i--) {
            const b = bands[i];
            b.offset = cursor - rowGap - b.right;
            cursor = b.left + b.offset;
          }
          cursor = bands[fixed].right + rowGap;
          for (let i = fixed + 1; i < bands.length; i++) {
            const b = bands[i];
            b.offset = cursor - b.left;
            cursor = b.right + b.offset + rowGap;
          }
        }
      }
      return {
        id,
        x,
        left: Math.min(x, ...bands.map(b => b.left + b.offset)),
        right: Math.max(ownRight, ...bands.map(b => b.right + b.offset)),
        cardLeft: Math.min(x, ...bands.map(b => b.cardLeft + b.offset)),
        cardRight: Math.max(x + n.width, ...bands.map(b => b.cardRight + b.offset)),
        offset: 0,
        children: bands,
      };
    }
    function placeRow(b, shift) {
      const n = byId.get(b.id), y = pins.get(b.id)?.y ?? topByRow.get(b.id);
      boxes.set(b.id, { x: b.x + shift, y, width: n.width, height: n.height });
      for (const child of b.children) placeRow(child, shift + child.offset);
    }
    const rootBand = packRow(rootId);
    placeRow(rootBand, pins.has(rootId) ? 0 : origin.x - rootBand.left);
    for (const [id, box] of boxes) {
      for (const edge of children.get(id)) {
        const child = boxes.get(edge.to);
        if (!child) continue;
        const caption = edge.caption;
        const points = treePortRoute(box, child, {
          side: 'bottom',
          leadIn: caption ? caption.height + 2 * CAPTION_MARGIN : 0,
        });
        const endX = child.x + child.width / 2;
        routes.set(edge.id, {
          points,
          ...(caption && { caption: { x: endX + 6, y: child.y - CAPTION_MARGIN - caption.height } }),
        });
      }
    }
    return { boxes, routes };
  }
  const left = new Map();
  function columns(id, x) {
    left.set(id, x);
    for (const e of children.get(id)) {
      const gapX = TREE_PORT_OFFSET + (e.caption ? CAPTIONED_CURVE_RUN + e.caption.width + 2 * CAPTION_MARGIN : CURVE_RUN);
      columns(e.to, x + byId.get(id).width + gapX);
    }
  }
  columns(rootId, origin.x);
  for (const [id, position] of pins) {
    if (position.x !== left.get(id)) {
      throw new RangeError('A pinned card must retain its horizontal position from the same tree layout.');
    }
  }
  const boxes = new Map(), routes = new Map();
  function pack(id) {
    const n = byId.get(id), pinned = pins.get(id);
    const y = pinned?.y ?? -n.height / 2;
    const caption = incoming.get(id)?.caption;
    const ownTop = Math.min(y, y + n.height / 2 - (caption ? caption.height + 5 : 0));
    const bands = (collapsed.has(id) ? [] : children.get(id)).map(e => pack(e.to));
    const fixed = bands.findIndex(b => pins.has(b.id));
    const span = bands.reduce((s, b) => s + b.bottom - b.top, 0) + Math.max(0, bands.length - 1) * SIBLING_GAP;
    let cursor = fixed < 0 ? y + (n.height - span) / 2 : bands[fixed].top;
    for (let i = fixed - 1; i >= 0; i--) {
      const b = bands[i];
      b.offset = cursor - SIBLING_GAP - b.bottom;
      cursor = b.top + b.offset;
    }
    if (fixed >= 0) cursor = bands[fixed].bottom + SIBLING_GAP;
    for (let i = fixed + 1; i < bands.length; i++) {
      const b = bands[i];
      b.offset = cursor - b.top;
      cursor = b.bottom + b.offset + SIBLING_GAP;
    }
    return {
      id,
      y,
      top: Math.min(ownTop, ...bands.map(b => b.top + b.offset)),
      bottom: Math.max(y + n.height, ...bands.map(b => b.bottom + b.offset)),
      offset: 0,
      children: bands,
    };
  }
  function place(b, shift) {
    const n = byId.get(b.id), x = pins.get(b.id)?.x ?? left.get(b.id);
    boxes.set(b.id, { x, y: b.y + shift, width: n.width, height: n.height });
    for (const child of b.children) place(child, shift + child.offset);
  }
  const root = pack(rootId);
  place(root, pins.has(rootId) ? 0 : origin.y - root.top);
  for (const [id, box] of boxes) {
    for (const edge of children.get(id)) {
      const child = boxes.get(edge.to);
      if (!child) continue;
      const caption = edge.caption;
      const points = treePortRoute(box, child, { leadIn: caption ? caption.width + 2 * CAPTION_MARGIN : 0 });
      const endY = child.y + child.height / 2;
      routes.set(edge.id, {
        points,
        ...(caption && { caption: { x: child.x - CAPTION_MARGIN - caption.width, y: endY - 5 - caption.height } }),
      });
    }
  }
  return { boxes, routes };
}

function normalizedArrowFields(el, points, preserveRoundness) {
  const [x, y] = points[0];
  const xs = points.map(p => p[0]);
  const ys = points.map(p => p[1]);
  return {
    ...el,
    x,
    y,
    points: points.map(([px, py]) => [px - x, py - y]),
    width: Math.max(...xs) - Math.min(...xs),
    height: Math.max(...ys) - Math.min(...ys),
    angle: 0,
    roundness: preserveRoundness ? (points.length > 2 ? null : el.roundness) : null,
    elbowed: false,
    startBinding: null,
    endBinding: null,
    boundElements: [],
  };
}

function sameBox(a, b) {
  return Boolean(a && b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function interpolateBox(fromBox, toBox, t) {
  return {
    x: lerp(fromBox.x, toBox.x, t),
    y: lerp(fromBox.y, toBox.y, t),
    width: lerp(fromBox.width, toBox.width, t),
    height: lerp(fromBox.height, toBox.height, t),
  };
}

function pullTowardAnchor(box, anchorBox, factor) {
  if (!anchorBox) return box;
  const targetX = anchorBox.x + (anchorBox.width - box.width) / 2;
  const targetY = anchorBox.y + (anchorBox.height - box.height) / 2;
  return {
    x: lerp(box.x, targetX, factor),
    y: lerp(box.y, targetY, factor),
    width: box.width,
    height: box.height,
  };
}

function createInterpolator({
  elements,
  cards,
  edges,
  edgeById,
  edgeSideById,
  ownerPortStems = null,
  preserved,
  model,
}) {
  return function interpolate(fromState, toState, anchorId, rawT) {
    const t = Math.max(0, Math.min(1, rawT));
    if (t >= 1) return { boxes: toState.boxes, elements: toState.elements };
    if (t <= 0) {
      const survivingBoxes = new Map();
      for (const id of toState.boxes.keys()) {
        const box = fromState.boxes.get(id);
        if (box) survivingBoxes.set(id, box);
      }
      return { boxes: survivingBoxes, elements: fromState.elements };
    }
    const anchorBox = toState.boxes.get(anchorId) ?? fromState.boxes.get(anchorId);
    const frameBoxes = new Map();
    const nodeOpacity = new Map();

    for (const [id, toBox] of toState.boxes) {
      const fromBox = fromState.boxes.get(id);
      if (fromBox) {
        frameBoxes.set(id, interpolateBox(fromBox, toBox, t));
        nodeOpacity.set(id, 100);
      } else {
        // Entering branch glides smoothly from closer to its parent while fading in.
        const startBox = pullTowardAnchor(toBox, anchorBox, 0.28);
        frameBoxes.set(id, interpolateBox(startBox, toBox, t));
        nodeOpacity.set(id, Math.max(0, Math.min(100, Math.round(100 * Math.pow(t, 0.72)))));
      }
    }
    for (const [id, fromBox] of fromState.boxes) {
      if (toState.boxes.has(id)) continue;
      // Collapsing branch glides slightly toward its parent and fades out cleanly.
      const endBox = pullTowardAnchor(fromBox, anchorBox, 0.28);
      frameBoxes.set(id, interpolateBox(fromBox, endBox, t));
      nodeOpacity.set(id, Math.max(0, Math.min(100, Math.round(100 * Math.pow(1 - t, 1.45)))));
    }

    const frameRoutes = new Map();
    const edgeOpacity = new Map();
    for (const edge of edges) {
      const inFrom = fromState.routes.has(edge.id);
      const inTo = toState.routes.has(edge.id);
      if (!inFrom && !inTo) continue;
      const fromBox = frameBoxes.get(edge.from);
      const toBox = frameBoxes.get(edge.to);
      if (!fromBox || !toBox) continue;
      const opacity = Math.min(nodeOpacity.get(edge.from) ?? 100, nodeOpacity.get(edge.to) ?? 100);
      edgeOpacity.set(edge.id, opacity);
      if (inFrom && inTo && sameBox(fromState.boxes.get(edge.from), toState.boxes.get(edge.from))
        && sameBox(fromState.boxes.get(edge.to), toState.boxes.get(edge.to))) {
        frameRoutes.set(edge.id, toState.routes.get(edge.id));
        continue;
      }
      if (preserved) {
        const side = edgeSideById.get(edge.id) ?? 'right';
        const points = side === 'bottom'
          ? treePortRoute(fromBox, toBox, { side: 'bottom', portOffset: ownerPortStems?.has(edge.from) ? TREE_PORT_OFFSET : 0 })
          : (ownerPortStems?.has(edge.from)
            ? treePortRoute(fromBox, toBox, { side })
            : smoothRoadmapCurve(fromBox, toBox, side));
        frameRoutes.set(edge.id, { points });
      } else {
        const side = edgeSideById.get(edge.id) ?? 'right';
        const caption = edgeById.get(edge.id)?.caption;
        if (side === 'bottom') {
          const points = treePortRoute(fromBox, toBox, {
            side: 'bottom',
            leadIn: caption ? caption.height + 2 * CAPTION_MARGIN : 0,
          });
          const endX = toBox.x + toBox.width / 2;
          frameRoutes.set(edge.id, {
            points,
            ...(caption && { caption: { x: endX + 6, y: toBox.y - CAPTION_MARGIN - caption.height } }),
          });
        } else {
          const points = treePortRoute(fromBox, toBox, { leadIn: caption ? caption.width + 2 * CAPTION_MARGIN : 0 });
          const endY = toBox.y + toBox.height / 2;
          frameRoutes.set(edge.id, {
            points,
            ...(caption && { caption: { x: toBox.x - CAPTION_MARGIN - caption.width, y: endY - 5 - caption.height } }),
          });
        }
      }
    }

    const page = new Map((!preserved && model.page
      ? createPageLayer(modelWithoutPageLegend(model), { boxes: frameBoxes, edgeRoutes: frameRoutes }).pageElements
      : []).map(part => [part.id, part]));

    const visibleIds = new Set(elements.filter(el => {
      const m = mapping(el);
      return m && !el.isDeleted && !isPageLegendElement(model, el)
        && (m.kind === 'page' || (m.kind === 'node' ? frameBoxes : frameRoutes).has(m.semanticId));
    }).map(el => el.id));

    const result = elements.filter(el => visibleIds.has(el.id)).map(el => {
      const { kind, role, semanticId: id } = mapping(el);
      if (kind === 'page') {
        const part = page.get(el.id);
        if (!part) return el;
        const { x, y, width, height } = part;
        return { ...el, x, y, width, height, ...(part.text !== undefined && { text: part.text }) };
      }
      if (kind === 'node') {
        const box = frameBoxes.get(id), card = cards.get(id);
        const baseOpacity = typeof el.opacity === 'number' ? el.opacity : 100;
        const opacity = Math.round(baseOpacity * (nodeOpacity.get(id) ?? 100) / 100);
        if (role === 'shape') {
          return { ...el, ...box, opacity, boundElements: el.boundElements?.filter(b => visibleIds.has(b.id)) };
        }
        const slot = card.parts?.get(role);
        return slot
          ? { ...el, ...slot, x: box.x + slot.x, y: box.y + slot.y, opacity, textAlign: 'left', autoResize: false }
          : { ...el, x: box.x + el.x - card.shape.x, y: box.y + el.y - card.shape.y, opacity };
      }
      const route = frameRoutes.get(id);
      const baseOpacity = typeof el.opacity === 'number' ? el.opacity : 100;
      const opacity = Math.round(baseOpacity * (edgeOpacity.get(id) ?? 100) / 100);
      if (role === 'arrow') {
        if (preserved && route.original) return { ...el, boundElements: [], opacity };
        return { ...normalizedArrowFields(el, route.points, preserved), opacity };
      }
      if (preserved) {
        const targetBox = frameBoxes.get(edgeById.get(id).to);
        const origTarget = cards.get(edgeById.get(id).to).shape;
        return {
          ...el,
          x: targetBox.x + el.x - origTarget.x,
          y: targetBox.y + el.y - origTarget.y,
          opacity,
          ...(role === 'label' ? { containerId: null, autoResize: false } : {}),
        };
      }
      const caption = edgeById.get(id).caption;
      if (role === 'label') return { ...el, ...caption, ...route.caption, opacity, containerId: null, autoResize: false };
      return { ...el, x: route.caption.x - 2, y: route.caption.y - 2, width: caption.width + 4, height: caption.height + 4, opacity };
    });

    // FoldButtons only track nodes that remain visible in the target layout.
    const buttonBoxes = new Map();
    for (const id of toState.boxes.keys()) {
      const box = frameBoxes.get(id);
      if (box) buttonBoxes.set(id, box);
    }
    return { boxes: buttonBoxes, elements: result };
  };
}

/** Collapse only nested owners (descendants of another owner) so the root and
 * its first level stay visible, or expand the whole tree. A tree without nested
 * owners has nothing to fold all. The root is pinned where it stands so the
 * camera keeps the map in view. Saved `beforeFold` layouts belong to single
 * toggles and are dropped. */
function createFoldAll({ rootId, owners, beforeFold, project }) {
  const nested = [...owners].filter(id => id !== rootId);
  return {
    hasNestedBranches: nested.length > 0,
    foldAll(state, collapse) {
      const collapsed = new Set(collapse ? nested : []);
      if (collapsed.size === state.collapsed.size && [...collapsed].every(id => state.collapsed.has(id))) return state;
      beforeFold.clear();
      return project(collapsed, collapse ? new Map([[rootId, state.boxes.get(rootId)]]) : new Map());
    },
  };
}

function preparePreservedDrawTree(model, declaration, elements, beforeFold) {
  const nodeShapes = new Map();
  const nodeLabelColor = new Map();
  const edgeArrows = new Map();
  for (const el of elements) {
    if (el.isDeleted) continue;
    const m = mapping(el);
    // Keep the full static drawing if unmapped positional annotations or frames are present.
    if (!m || el.frameId || el.angle || (m.kind === 'page' && !isSupportedPageRole(m.role))) return null;
    if (m.kind === 'node') {
      if (m.role === 'shape') nodeShapes.set(m.semanticId, el);
      else if (el.type === 'text' && !nodeLabelColor.has(m.semanticId)) {
        const hex = safeAccentHex(el.strokeColor);
        if (isChromaticHex(hex)) nodeLabelColor.set(m.semanticId, hex);
      }
    } else if (m.kind === 'edge') {
      if (!['arrow', 'label', 'part'].includes(m.role)) return null;
      if (m.role === 'arrow') edgeArrows.set(m.semanticId, el);
    } else if (m.kind !== 'page') return null;
  }

  const cards = new Map();
  const origBoxes = new Map();
  for (const node of model.nodes) {
    const shape = nodeShapes.get(node.id);
    if (!shape) return null;
    const box = { x: shape.x, y: shape.y, width: shape.width, height: shape.height };
    origBoxes.set(node.id, box);
    cards.set(node.id, { id: node.id, width: box.width, height: box.height, parts: null, shape });
  }

  const edgesById = new Map(model.edges.map(e => [e.id, e]));
  const edges = declaration.edgeIds.map(id => edgesById.get(id));
  if (edges.some(edge => !edge || !edgeArrows.has(edge.id))) return null;

  const edgeById = new Map(edges.map(e => [e.id, e]));
  const parent = new Map(edges.map(e => [e.to, e.from]));
  const childrenByParent = new Map(model.nodes.map(n => [n.id, []]));
  for (const edge of edges) childrenByParent.get(edge.from).push(edge);
  const owners = new Set(parent.values());

  // Top-down column/fan tree: every child sits strictly below its parent, its
  // authored connector leaves the parent's bottom edge and enters the child's
  // top edge, and sibling subtrees stay horizontally separable. If any check
  // fails, fall through to horizontal / two-sided detection.
  const verticalPreserved = (() => {
    if (edges.length === 0) return null;
    for (const edge of edges) {
      const fromBox = origBoxes.get(edge.from);
      const toBox = origBoxes.get(edge.to);
      if (toBox.y < fromBox.y + fromBox.height - 1) return null;
      const arrow = edgeArrows.get(edge.id);
      if (!Array.isArray(arrow.points) || arrow.points.length < 2) return null;
      const p0 = [arrow.x + arrow.points[0][0], arrow.y + arrow.points[0][1]];
      const last = arrow.points.at(-1);
      const pEnd = [arrow.x + last[0], arrow.y + last[1]];
      const leavesBottom = p0[0] >= fromBox.x - 4 && p0[0] <= fromBox.x + fromBox.width + 4
        && Math.abs(p0[1] - (fromBox.y + fromBox.height)) <= 6;
      const entersTop = pEnd[0] >= toBox.x - 4 && pEnd[0] <= toBox.x + toBox.width + 4
        && Math.abs(pEnd[1] - toBox.y) <= 6;
      if (!leavesBottom || !entersTop) return null;
    }
    const sortedChildren = new Map(
      [...childrenByParent.entries()].map(([id, list]) => [
        id,
        [...list].sort((a, b) => origBoxes.get(a.to).x - origBoxes.get(b.to).x),
      ]),
    );
    const origHorizontalExtent = new Map();
    function measureHorizontalExtent(id) {
      const box = origBoxes.get(id);
      let left = box.x, right = box.x + box.width;
      for (const edge of sortedChildren.get(id)) {
        const childExt = measureHorizontalExtent(edge.to);
        left = Math.min(left, childExt.left);
        right = Math.max(right, childExt.right);
      }
      const ext = { left, right };
      origHorizontalExtent.set(id, ext);
      return ext;
    }
    measureHorizontalExtent(declaration.rootId);
    for (const list of sortedChildren.values()) {
      for (let i = 1; i < list.length; i++) {
        const prev = origHorizontalExtent.get(list[i - 1].to);
        const next = origHorizontalExtent.get(list[i].to);
        if (next.left < prev.right - 4) return null;
      }
    }
    const siblingGapBefore = new Map();
    for (const list of sortedChildren.values()) {
      for (let i = 1; i < list.length; i++) {
        const prev = origHorizontalExtent.get(list[i - 1].to);
        const next = origHorizontalExtent.get(list[i].to);
        siblingGapBefore.set(list[i].to, Math.max(6, Math.round((next.left - prev.right) * 100) / 100));
      }
    }
    const dyFromParent = new Map();
    const edgeSideById = new Map();
    const origRoutes = new Map();
    for (const edge of edges) {
      dyFromParent.set(edge.to, origBoxes.get(edge.to).y - origBoxes.get(edge.from).y);
      edgeSideById.set(edge.id, 'bottom');
      const arrow = edgeArrows.get(edge.id);
      const worldPoints = arrow.points.map(([px, py]) => [arrow.x + px, arrow.y + py]);
      origRoutes.set(edge.id, { points: worldPoints, original: true });
    }
    const descendants = countDescendants(declaration.rootId, sortedChildren);
    const ownerPortStems = new Set();
    const handles = new Map();
    for (const id of owners) {
      const shape = nodeShapes.get(id);
      const boxed = isVisibleColor(shape.strokeColor) || isVisibleColor(shape.backgroundColor);
      const outgoing = sortedChildren.get(id);
      const box = origBoxes.get(id);
      const hasPortStem = outgoing.length > 0 && outgoing.every(edge => {
        const pts = origRoutes.get(edge.id)?.points;
        if (!pts || pts.length < 2) return false;
        const midX = box.x + box.width / 2;
        const bottomY = box.y + box.height;
        return Math.abs(pts[0][0] - midX) <= 2.5 && Math.abs(pts[0][1] - bottomY) <= 2.5
          && Math.abs(pts[1][0] - midX) <= 2.5 && Math.abs(pts[1][1] - (bottomY + TREE_PORT_OFFSET)) <= 2.5;
      });
      if (hasPortStem) ownerPortStems.add(id);
      const offset = hasPortStem ? TREE_PORT_OFFSET : (boxed ? 0 : 10);
      const shapeHex = safeAccentHex(shape.strokeColor);
      const edgeColors = [...new Set(outgoing.map(e => safeAccentHex(edgeArrows.get(e.id)?.strokeColor)).filter(isReadableAccentHex))];
      const accent = (isReadableAccentHex(shapeHex) ? shapeHex : null)
        ?? nodeLabelColor.get(id)
        ?? (edgeColors.length === 1 ? edgeColors[0] : null);
      handles.set(id, {
        side: 'bottom',
        offset,
        accent,
        boxed,
        descendantCount: descendants.get(id) ?? 0,
      });
    }
    function layoutVerticalPreserved(collapsed, pins) {
      const rootPin = pins.get(declaration.rootId);
      const origRoot = origBoxes.get(declaration.rootId);
      if (collapsed.size === 0 && (!rootPin || (rootPin.x === origRoot.x && rootPin.y === origRoot.y))) {
        return { boxes: new Map(origBoxes), routes: new Map(origRoutes) };
      }
      const boxes = new Map();
      const rootBox = pins.get(declaration.rootId) ?? origBoxes.get(declaration.rootId);
      boxes.set(declaration.rootId, { ...rootBox });

      function packColumns(bands, anchorX, anchorWidth) {
        const fixed = bands.findIndex(b => pins.has(b.id));
        let span = 0;
        for (let i = 0; i < bands.length; i++) {
          if (i > 0) span += siblingGapBefore.get(bands[i].id) ?? 14;
          span += bands[i].right - bands[i].left;
        }
        let cursor = fixed < 0 ? anchorX + (anchorWidth - span) / 2 : bands[fixed].left;
        for (let i = fixed - 1; i >= 0; i--) {
          const gap = siblingGapBefore.get(bands[i + 1].id) ?? 14;
          const b = bands[i];
          b.offset = cursor - gap - b.right;
          cursor = b.left + b.offset;
        }
        if (fixed >= 0) cursor = bands[fixed].right;
        for (let i = fixed + 1; i < bands.length; i++) {
          const gap = i === 0 ? 0 : (siblingGapBefore.get(bands[i].id) ?? 14);
          const b = bands[i];
          b.offset = cursor + (fixed >= 0 || i > 0 ? gap : 0) - b.left;
          cursor = b.right + b.offset;
        }
      }

      function packSubtree(id) {
        const box = origBoxes.get(id);
        const pinned = pins.get(id);
        const x = pinned?.x ?? -box.width / 2;
        const list = collapsed.has(id) ? [] : sortedChildren.get(id);
        const bands = list.map(edge => packSubtree(edge.to));
        packColumns(bands, x, box.width);
        return {
          id,
          x,
          left: Math.min(x, ...bands.map(b => b.left + b.offset)),
          right: Math.max(x + box.width, ...bands.map(b => b.right + b.offset)),
          offset: 0,
          children: bands,
        };
      }

      function placeBand(band, parentY, shiftX) {
        const orig = origBoxes.get(band.id);
        const x = band.x + shiftX;
        const y = pins.get(band.id)?.y ?? (parentY + dyFromParent.get(band.id));
        boxes.set(band.id, { x, y, width: orig.width, height: orig.height });
        for (const child of band.children) placeBand(child, y, shiftX + child.offset);
      }

      if (!collapsed.has(declaration.rootId)) {
        const rootBands = sortedChildren.get(declaration.rootId).map(edge => packSubtree(edge.to));
        packColumns(rootBands, rootBox.x, rootBox.width);
        for (const band of rootBands) placeBand(band, rootBox.y, band.offset);
      }

      const routes = new Map();
      for (const edge of edges) {
        const fromBox = boxes.get(edge.from);
        const toBox = boxes.get(edge.to);
        if (!fromBox || !toBox) continue;
        if (sameBox(fromBox, origBoxes.get(edge.from)) && sameBox(toBox, origBoxes.get(edge.to))) {
          routes.set(edge.id, origRoutes.get(edge.id));
        } else {
          routes.set(edge.id, {
            points: treePortRoute(fromBox, toBox, {
              side: 'bottom',
              portOffset: ownerPortStems.has(edge.from) ? TREE_PORT_OFFSET : 0,
            }),
          });
        }
      }
      return { boxes, routes };
    }

    function projectVertical(collapsed = new Set(), pins = new Map(), savedLayout) {
      const layout = savedLayout ?? layoutVerticalPreserved(collapsed, pins);
      const visibleIds = new Set(elements.filter(el => {
        const m = mapping(el);
        return m && !el.isDeleted && !isPageLegendElement(model, el)
          && (m.kind === 'page' || (m.kind === 'node' ? layout.boxes : layout.routes).has(m.semanticId));
      }).map(el => el.id));
      const result = elements.filter(el => visibleIds.has(el.id)).map(el => {
        const { kind, role, semanticId: id } = mapping(el);
        if (kind === 'page') return el;
        if (kind === 'node') {
          const box = layout.boxes.get(id), card = cards.get(id);
          if (role === 'shape') return { ...el, ...box, boundElements: el.boundElements?.filter(b => visibleIds.has(b.id)) };
          return { ...el, x: box.x + el.x - card.shape.x, y: box.y + el.y - card.shape.y };
        }
        const route = layout.routes.get(id);
        if (role === 'arrow') {
          if (route.original) return { ...el, boundElements: [] };
          return normalizedArrowFields(el, route.points, true);
        }
        const targetBox = layout.boxes.get(edgeById.get(id).to);
        const origTarget = cards.get(edgeById.get(id).to).shape;
        return {
          ...el,
          x: targetBox.x + el.x - origTarget.x,
          y: targetBox.y + el.y - origTarget.y,
          ...(role === 'label' ? { containerId: null, autoResize: false } : {}),
        };
      });
      return { ...layout, collapsed, elements: result };
    }

    function toggleVertical(state, id) {
      if (!owners.has(id) || !state.boxes.has(id)) return state;
      const collapsed = new Set(state.collapsed);
      const pins = new Map();
      for (let ancestor = id; ancestor !== undefined; ancestor = parent.get(ancestor)) {
        pins.set(ancestor, state.boxes.get(ancestor));
      }
      if (!collapsed.has(id)) {
        beforeFold.set(id, { boxes: state.boxes, routes: state.routes, collapsed: state.collapsed });
        collapsed.add(id);
      } else {
        collapsed.delete(id);
        const previous = beforeFold.get(id);
        beforeFold.delete(id);
        if (previous && previous.collapsed.size === collapsed.size && [...collapsed].every(key => previous.collapsed.has(key))
          && [...pins].every(([key, box]) => previous.boxes.get(key)?.x === box.x && previous.boxes.get(key)?.y === box.y)) {
          return projectVertical(collapsed, pins, { boxes: previous.boxes, routes: previous.routes });
        }
      }
      return projectVertical(collapsed, pins);
    }

    function revealVertical(state, id) {
      if (state.boxes.has(id)) return state;
      const collapsed = new Set(state.collapsed);
      for (let key = parent.get(id); key !== undefined; key = parent.get(key)) collapsed.delete(key);
      return projectVertical(collapsed);
    }

    const interpolateVertical = createInterpolator({
      elements,
      cards,
      edges,
      edgeById,
      edgeSideById,
      ownerPortStems,
      preserved: true,
      model,
    });

    return {
      owners,
      handles,
      project: projectVertical,
      toggle: toggleVertical,
      reveal: revealVertical,
      ...createFoldAll({ rootId: declaration.rootId, owners, beforeFold, project: projectVertical }),
      interpolate: interpolateVertical,
      restyle: styled => prepareReadingTree(model, declaration, styled, beforeFold),
    };
  })();
  if (verticalPreserved) return verticalPreserved;

  // Infer left/right branch side from authored horizontal separation.
  const edgeSideById = new Map();
  const nodeSide = new Map();
  const childrenBySide = new Map(model.nodes.map(n => [n.id, { left: [], right: [] }]));
  for (const edge of edges) {
    const fromBox = origBoxes.get(edge.from);
    const toBox = origBoxes.get(edge.to);
    const fromCenter = fromBox.x + fromBox.width / 2;
    const toCenter = toBox.x + toBox.width / 2;
    const side = toCenter < fromCenter ? 'left' : 'right';
    const horizontallyClear = side === 'right'
      ? toBox.x >= fromBox.x + fromBox.width - 1
      : toBox.x + toBox.width <= fromBox.x + 1;
    if (!horizontallyClear) return null;
    edgeSideById.set(edge.id, side);
    childrenBySide.get(edge.from)[side].push(edge);
  }
  // Verify each non-root subtree stays consistently on its side of the root.
  function verifySides(id, expectedSide) {
    if (expectedSide) nodeSide.set(id, expectedSide);
    const split = childrenBySide.get(id);
    if (expectedSide) {
      const opposite = expectedSide === 'left' ? 'right' : 'left';
      if (split[opposite].length > 0) return false;
    }
    split.left.sort((a, b) => origBoxes.get(a.to).y - origBoxes.get(b.to).y);
    split.right.sort((a, b) => origBoxes.get(a.to).y - origBoxes.get(b.to).y);
    for (const edge of split.left) if (!verifySides(edge.to, 'left')) return false;
    for (const edge of split.right) if (!verifySides(edge.to, 'right')) return false;
    return true;
  }
  if (!verifySides(declaration.rootId, null)) return null;

  const dxFromParent = new Map();
  for (const edge of edges) {
    dxFromParent.set(edge.to, origBoxes.get(edge.to).x - origBoxes.get(edge.from).x);
  }

  // Measure authored subtree vertical bounds and consecutive sibling gaps.
  const origSubtreeExtent = new Map();
  function measureExtent(id) {
    const box = origBoxes.get(id);
    let top = box.y, bottom = box.y + box.height;
    const split = childrenBySide.get(id);
    for (const edge of [...split.left, ...split.right]) {
      const childExtent = measureExtent(edge.to);
      top = Math.min(top, childExtent.top);
      bottom = Math.max(bottom, childExtent.bottom);
    }
    const extent = { top, bottom };
    origSubtreeExtent.set(id, extent);
    return extent;
  }
  measureExtent(declaration.rootId);

  const siblingGapBefore = new Map();
  for (const split of childrenBySide.values()) {
    for (const list of [split.left, split.right]) {
      for (let i = 1; i < list.length; i++) {
        const prev = origSubtreeExtent.get(list[i - 1].to);
        const next = origSubtreeExtent.get(list[i].to);
        siblingGapBefore.set(list[i].to, Math.max(4, Math.round((next.top - prev.bottom) * 100) / 100));
      }
    }
  }

  const origRoutes = new Map();
  for (const edge of edges) {
    const arrow = edgeArrows.get(edge.id);
    const worldPoints = Array.isArray(arrow.points) && arrow.points.length >= 2
      ? arrow.points.map(([px, py]) => [arrow.x + px, arrow.y + py])
      : smoothRoadmapCurve(origBoxes.get(edge.from), origBoxes.get(edge.to), edgeSideById.get(edge.id));
    origRoutes.set(edge.id, { points: worldPoints, original: true });
  }

  const descendants = countDescendants(declaration.rootId, childrenByParent);
  const ownerPortStems = new Set();
  const handles = new Map();
  for (const id of owners) {
    const shape = nodeShapes.get(id);
    const split = childrenBySide.get(id);
    const side = split.left.length && split.right.length ? 'bottom' : (split.left.length ? 'left' : 'right');
    const boxed = isVisibleColor(shape.strokeColor) || isVisibleColor(shape.backgroundColor);
    const outgoing = childrenByParent.get(id);
    const box = origBoxes.get(id);
    const hasPortStem = side !== 'bottom' && outgoing.length > 0 && outgoing.every(edge => {
      const pts = origRoutes.get(edge.id)?.points;
      if (!pts || pts.length < 2) return false;
      const edgeX = side === 'right' ? box.x + box.width : box.x;
      const midY = box.y + box.height / 2;
      const portX = side === 'right' ? edgeX + TREE_PORT_OFFSET : edgeX - TREE_PORT_OFFSET;
      return Math.abs(pts[0][0] - edgeX) <= 2.5 && Math.abs(pts[0][1] - midY) <= 2.5
        && Math.abs(pts[1][0] - portX) <= 2.5 && Math.abs(pts[1][1] - midY) <= 2.5;
    });
    if (hasPortStem) ownerPortStems.add(id);
    const offset = hasPortStem ? TREE_PORT_OFFSET : (side === 'bottom' || boxed ? 0 : 10);
    const shapeHex = safeAccentHex(shape.strokeColor);
    const edgeColors = [...new Set(outgoing.map(e => safeAccentHex(edgeArrows.get(e.id)?.strokeColor)).filter(isReadableAccentHex))];
    const accent = (isReadableAccentHex(shapeHex) ? shapeHex : null)
      ?? nodeLabelColor.get(id)
      ?? (edgeColors.length === 1 ? edgeColors[0] : null);
    handles.set(id, {
      side,
      offset,
      accent,
      boxed,
      descendantCount: descendants.get(id) ?? 0,
    });
  }

  function layoutPreserved(collapsed, pins, preservedSideBoxes) {
    const rootPin = pins.get(declaration.rootId);
    const origRoot = origBoxes.get(declaration.rootId);
    if (collapsed.size === 0 && (!rootPin || (rootPin.x === origRoot.x && rootPin.y === origRoot.y))) {
      return { boxes: new Map(origBoxes), routes: new Map(origRoutes) };
    }
    const boxes = new Map();
    const rootBox = pins.get(declaration.rootId) ?? origBoxes.get(declaration.rootId);
    boxes.set(declaration.rootId, { ...rootBox });

    function packSiblingBands(bands, anchorY, anchorHeight) {
      const fixed = bands.findIndex(b => pins.has(b.id));
      let span = 0;
      for (let i = 0; i < bands.length; i++) {
        if (i > 0) span += siblingGapBefore.get(bands[i].id) ?? 10;
        span += bands[i].bottom - bands[i].top;
      }
      let cursor = fixed < 0 ? anchorY + (anchorHeight - span) / 2 : bands[fixed].top;
      for (let i = fixed - 1; i >= 0; i--) {
        const gap = siblingGapBefore.get(bands[i + 1].id) ?? 10;
        const b = bands[i];
        b.offset = cursor - gap - b.bottom;
        cursor = b.top + b.offset;
      }
      if (fixed >= 0) cursor = bands[fixed].bottom;
      for (let i = fixed + 1; i < bands.length; i++) {
        const gap = i === 0 ? 0 : (siblingGapBefore.get(bands[i].id) ?? 10);
        const b = bands[i];
        b.offset = cursor + (fixed >= 0 || i > 0 ? gap : 0) - b.top;
        cursor = b.bottom + b.offset;
      }
    }

    function packSubtree(id, side) {
      const box = origBoxes.get(id);
      const pinned = pins.get(id);
      const y = pinned?.y ?? -box.height / 2;
      const list = collapsed.has(id) ? [] : childrenBySide.get(id)[side];
      const bands = list.map(edge => packSubtree(edge.to, side));
      packSiblingBands(bands, y, box.height);
      return {
        id,
        y,
        top: Math.min(y, ...bands.map(b => b.top + b.offset)),
        bottom: Math.max(y + box.height, ...bands.map(b => b.bottom + b.offset)),
        offset: 0,
        children: bands,
      };
    }

    function placeBand(band, parentX, shift) {
      const orig = origBoxes.get(band.id);
      const x = pins.get(band.id)?.x ?? (parentX + dxFromParent.get(band.id));
      const y = band.y + shift;
      boxes.set(band.id, { x, y, width: orig.width, height: orig.height });
      for (const child of band.children) placeBand(child, x, shift + child.offset);
    }

    function copySubtree(id, side, sourceBoxes) {
      const list = collapsed.has(id) ? [] : childrenBySide.get(id)[side];
      for (const edge of list) {
        const prevBox = sourceBoxes.get(edge.to);
        if (!prevBox) return false;
        boxes.set(edge.to, { ...prevBox });
        if (!copySubtree(edge.to, side, sourceBoxes)) return false;
      }
      return true;
    }

    const rootSplit = childrenBySide.get(declaration.rootId);
    for (const side of ['left', 'right']) {
      if (collapsed.has(declaration.rootId) || !rootSplit[side].length) continue;
      if (preservedSideBoxes?.side === side && copySubtree(declaration.rootId, side, preservedSideBoxes.boxes)) {
        continue;
      }
      const bands = rootSplit[side].map(edge => packSubtree(edge.to, side));
      packSiblingBands(bands, rootBox.y, rootBox.height);
      for (const band of bands) placeBand(band, rootBox.x, band.offset);
    }

    const routes = new Map();
    for (const edge of edges) {
      const fromBox = boxes.get(edge.from);
      const toBox = boxes.get(edge.to);
      if (!fromBox || !toBox) continue;
      if (sameBox(fromBox, origBoxes.get(edge.from)) && sameBox(toBox, origBoxes.get(edge.to))) {
        routes.set(edge.id, origRoutes.get(edge.id));
      } else {
        const side = edgeSideById.get(edge.id);
        const points = ownerPortStems.has(edge.from)
          ? treePortRoute(fromBox, toBox, { side })
          : smoothRoadmapCurve(fromBox, toBox, side);
        routes.set(edge.id, { points });
      }
    }
    return { boxes, routes };
  }

  function project(collapsed = new Set(), pins = new Map(), savedLayout, preservedSideBoxes = null) {
    const layout = savedLayout ?? layoutPreserved(collapsed, pins, preservedSideBoxes);
    const visibleIds = new Set(elements.filter(el => {
      const m = mapping(el);
      return m && !el.isDeleted && !isPageLegendElement(model, el)
        && (m.kind === 'page' || (m.kind === 'node' ? layout.boxes : layout.routes).has(m.semanticId));
    }).map(el => el.id));

    const result = elements.filter(el => visibleIds.has(el.id)).map(el => {
      const { kind, role, semanticId: id } = mapping(el);
      if (kind === 'page') return el;
      if (kind === 'node') {
        const box = layout.boxes.get(id), card = cards.get(id);
        if (role === 'shape') return { ...el, ...box, boundElements: el.boundElements?.filter(b => visibleIds.has(b.id)) };
        return { ...el, x: box.x + el.x - card.shape.x, y: box.y + el.y - card.shape.y };
      }
      const route = layout.routes.get(id);
      if (role === 'arrow') {
        if (route.original) return { ...el, boundElements: [] };
        return normalizedArrowFields(el, route.points, true);
      }
      const targetBox = layout.boxes.get(edgeById.get(id).to);
      const origTarget = cards.get(edgeById.get(id).to).shape;
      return {
        ...el,
        x: targetBox.x + el.x - origTarget.x,
        y: targetBox.y + el.y - origTarget.y,
        ...(role === 'label' ? { containerId: null, autoResize: false } : {}),
      };
    });
    return { ...layout, collapsed, elements: result };
  }

  function toggle(state, id) {
    if (!owners.has(id) || !state.boxes.has(id)) return state;
    const collapsed = new Set(state.collapsed);
    const pins = new Map();
    for (let ancestor = id; ancestor !== undefined; ancestor = parent.get(ancestor)) pins.set(ancestor, state.boxes.get(ancestor));
    const toggledSide = nodeSide.get(id);
    const preservedSideBoxes = toggledSide
      ? { side: toggledSide === 'left' ? 'right' : 'left', boxes: state.boxes }
      : null;

    if (!collapsed.has(id)) {
      beforeFold.set(id, { boxes: state.boxes, routes: state.routes, collapsed: state.collapsed });
      collapsed.add(id);
    } else {
      collapsed.delete(id);
      const previous = beforeFold.get(id);
      beforeFold.delete(id);
      if (previous && previous.collapsed.size === collapsed.size && [...collapsed].every(key => previous.collapsed.has(key))
        && [...pins].every(([key, box]) => previous.boxes.get(key)?.x === box.x && previous.boxes.get(key)?.y === box.y)) {
        return project(collapsed, pins, { boxes: previous.boxes, routes: previous.routes });
      }
    }
    return project(collapsed, pins, undefined, preservedSideBoxes);
  }

  function reveal(state, id) {
    if (state.boxes.has(id)) return state;
    const collapsed = new Set(state.collapsed);
    for (let key = parent.get(id); key !== undefined; key = parent.get(key)) collapsed.delete(key);
    return project(collapsed);
  }

  const interpolate = createInterpolator({
    elements,
    cards,
    edges,
    edgeById,
    edgeSideById,
    ownerPortStems,
    preserved: true,
    model,
  });

  return {
    owners,
    handles,
    project,
    toggle,
    reveal,
    ...createFoldAll({ rootId: declaration.rootId, owners, beforeFold, project }),
    interpolate,
    restyle: styled => prepareReadingTree(model, declaration, styled, beforeFold),
  };
}

/** A reading projection can only be created from an already admitted full scene. */
export function prepareReadingTree(model, declaration, elements, beforeFold = new Map()) {
  if (!declaration) return null;
  if (model.presentationProfile === DRAW_SCENE_PROFILE) {
    return preparePreservedDrawTree(model, declaration, elements, beforeFold);
  }
  const groups = new Map(model.nodes.map(n => [n.id, new Map()]));
  const edgeParts = new Map(model.edges.map(e => [e.id, new Map()]));
  for (const el of elements) {
    if (el.isDeleted) continue;
    const m = mapping(el);
    // A free annotation or area can depend on its physical position. Keep the full drawing.
    if (!m || el.frameId || el.angle || (m.kind === 'page' && !isSupportedPageRole(m.role))) return null;
    if (m.kind === 'node') groups.get(m.semanticId)?.set(m.role, el);
    else if (m.kind === 'edge') {
      if (!['arrow', 'label', 'label-mask'].includes(m.role)) return null;
      edgeParts.get(m.semanticId)?.set(m.role, el);
    } else if (m.kind !== 'page') return null;
  }
  const cards = new Map();
  for (const [id, group] of groups) {
    const shape = group.get('shape');
    if (!shape) return null;
    const canFit = shape.type === 'rectangle' && shape.width > 12 && [...group.keys()].every(role => role === 'shape' || textRoles.has(role));
    const slots = canFit && [...group].filter(([role]) => role !== 'shape').map(([role, el]) => ({
      role, text: role === 'technology' && model.presentationProfile === 'c4-reference-v1' ? '[' + el.originalText + ']' : el.originalText,
      fontSize: el.fontSize, fontFamily: el.fontFamily, lineHeight: el.lineHeight,
    }));
    let fitted = { width: shape.width, height: shape.height, parts: null };
    if (slots) {
      try { fitted = compactTreeCard(slots, shape.width); }
      catch (error) { if (!(error instanceof RangeError)) throw error; }
    }
    cards.set(id, { id, ...fitted, shape });
  }
  const edgesById = new Map(model.edges.map(e => [e.id, e]));
  const edges = declaration.edgeIds.map(id => {
    const edge = edgesById.get(id), label = edgeParts.get(id).get('label');
    if (!label) return edge;
    return { ...edge, caption: compactTreeCaption(label) };
  });
  const parent = new Map(edges.map(e => [e.to, e.from]));
  const childrenByParent = new Map(model.nodes.map(n => [n.id, []]));
  for (const edge of edges) childrenByParent.get(edge.from).push(edge);
  const owners = new Set(parent.values());
  const descendants = countDescendants(declaration.rootId, childrenByParent);
  const isVertical = model?.layout?.direction === 'TB';
  const defaultSide = isVertical ? 'bottom' : 'right';
  const handles = new Map([...owners].map(id => [id, {
    side: defaultSide,
    offset: TREE_PORT_OFFSET,
    accent: null,
    boxed: true,
    descendantCount: descendants.get(id) ?? 0,
  }]));
  const original = graphExtent([...cards.values()].map(c => c.shape));
  const origin = point(original.x, original.y);
  const edgeById = new Map(edges.map(e => [e.id, e]));
  const edgeSideById = new Map(edges.map(e => [e.id, defaultSide]));

  function project(collapsed = new Set(), pins = new Map(), savedLayout) {
    const layout = savedLayout ?? layoutPortReadingTree(declaration.rootId, [...cards.values()], edges, collapsed, pins, origin, isVertical);
    const page = new Map((model.page ? createPageLayer(modelWithoutPageLegend(model), { boxes: layout.boxes, edgeRoutes: layout.routes }).pageElements : [])
      .map(part => [part.id, part]));
    const visibleIds = new Set(elements.filter(el => {
      const m = mapping(el);
      return m && !el.isDeleted && !isPageLegendElement(model, el) && (m.kind === 'page' || (m.kind === 'node' ? layout.boxes : layout.routes).has(m.semanticId));
    }).map(el => el.id));
    const result = elements.filter(e => visibleIds.has(e.id)).map(el => {
      const { kind, role, semanticId: id } = mapping(el);
      if (kind === 'page') {
        const part = page.get(el.id);
        if (!part) return el;
        const { x, y, width, height } = part;
        return { ...el, x, y, width, height, ...(part.text !== undefined && { text: part.text }) };
      }
      if (kind === 'node') {
        const box = layout.boxes.get(id), card = cards.get(id);
        if (role === 'shape') return { ...el, ...box, boundElements: el.boundElements?.filter(b => visibleIds.has(b.id)) };
        const slot = card.parts?.get(role);
        return slot ? { ...el, ...slot, x: box.x + slot.x, y: box.y + slot.y, textAlign: 'left', autoResize: false }
          : { ...el, x: box.x + el.x - card.shape.x, y: box.y + el.y - card.shape.y };
      }
      const route = layout.routes.get(id);
      if (role === 'arrow') {
        return normalizedArrowFields(el, route.points, false);
      }
      const caption = edgeById.get(id).caption;
      if (role === 'label') return { ...el, ...caption, ...route.caption, containerId: null, autoResize: false };
      return { ...el, x: route.caption.x - 2, y: route.caption.y - 2, width: caption.width + 4, height: caption.height + 4 };
    });
    return { ...layout, collapsed, elements: result };
  }

  function toggle(state, id) {
    if (!owners.has(id) || !state.boxes.has(id)) return state;
    const collapsed = new Set(state.collapsed);
    const pins = new Map();
    for (let ancestor = id; ancestor !== undefined; ancestor = parent.get(ancestor)) pins.set(ancestor, state.boxes.get(ancestor));
    if (!collapsed.has(id)) {
      beforeFold.set(id, { boxes: state.boxes, routes: state.routes, collapsed: state.collapsed });
      collapsed.add(id);
    } else {
      collapsed.delete(id);
      const previous = beforeFold.get(id);
      beforeFold.delete(id);
      if (previous && previous.collapsed.size === collapsed.size && [...collapsed].every(key => previous.collapsed.has(key))
        && [...pins].every(([key, box]) => previous.boxes.get(key)?.x === box.x && previous.boxes.get(key)?.y === box.y))
        return project(collapsed, pins, {boxes: previous.boxes, routes: previous.routes});
    }
    return project(collapsed, pins);
  }
  function reveal(state, id) {
    if (state.boxes.has(id)) return state;
    const collapsed = new Set(state.collapsed);
    for (let key = parent.get(id); key !== undefined; key = parent.get(key)) collapsed.delete(key);
    return project(collapsed);
  }
  const interpolate = createInterpolator({
    elements,
    cards,
    edges,
    edgeById,
    edgeSideById,
    preserved: false,
    model,
  });
  return {
    owners, handles, project, toggle, reveal,
    ...createFoldAll({ rootId: declaration.rootId, owners, beforeFold, project }),
    interpolate,
    restyle: styled => prepareReadingTree(model, declaration, styled, beforeFold),
  };
}
