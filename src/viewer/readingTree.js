import { compactTreeCaption, compactTreeCard, layoutCompactTree } from '@locus-forge/locus-draw/geometry';
import { createPageLayer, isPageLegendElement, modelWithoutPageLegend } from '../adapter/page.js';

const mapping = element => element.customData?.locusMap;
const point = (x, y) => ({ x, y });
const graphExtent = boxes => ({
  x: Math.min(...boxes.map(b => b.x)), y: Math.min(...boxes.map(b => b.y)),
  right: Math.max(...boxes.map(b => b.x + b.width)), bottom: Math.max(...boxes.map(b => b.y + b.height)),
});
const textRoles = new Set(['name', 'technology', 'responsibility', 'tag', 'type', 'claim', 'outcome', 'external']);
const pageRoles = new Set(['eyebrow', 'title', 'question', 'footer']);
const isSupportedPageRole = role => pageRoles.has(role) || (typeof role === 'string' && role.startsWith('legend-'));

/** A reading projection can only be created from an already admitted full scene. */
export function prepareReadingTree(model, declaration, elements, beforeFold = new Map()) {
  if (!declaration) return null;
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
  const owners = new Set(parent.values());
  const original = graphExtent([...cards.values()].map(c => c.shape));
  const origin = point(original.x, original.y);
  const edgeById = new Map(edges.map(e => [e.id, e]));

  function project(collapsed = new Set(), pins = new Map(), savedLayout) {
    const layout = savedLayout ?? layoutCompactTree(declaration.rootId, [...cards.values()], edges, collapsed, pins, origin);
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
        const [x, y] = route.points[0];
        const ys = route.points.map(p => p[1]);
        return { ...el, x, y, points: route.points.map(([px, py]) => [px - x, py - y]),
          width: route.points.at(-1)[0] - x, height: Math.max(...ys) - Math.min(...ys),
          angle: 0, roundness: null, elbowed: false, boundElements: [] };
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
  return { owners, project, toggle, reveal, restyle: styled => prepareReadingTree(model, declaration, styled, beforeFold) };
}
