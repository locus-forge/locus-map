import { colorAlpha, visibleStroke } from './drawingStyle.js';
import { boxContainsBox, routeEntersBoxInterior } from './orthogonalRoute.js';

// The transfer has no stable event IDs. These are presentation slots inside
// this one document. Only source aliases and author-assigned edge IDs are keys
// for the Inspector. Neither slot numbers nor coordinates are binding selectors.
export const objectGroup = id => 'object:' + id;
export const eventGroup = index => 'event:' + index;
export const actorStrokes = ['body', 'arms', 'leftLeg', 'rightLeg'];
export const guardText = label => label.startsWith('[') && label.endsWith(']') ? label.slice(1, -1) : '[' + label + ']';

const centerX = e => e.x + e.width / 2;
const centerY = e => e.y + e.height / 2;
const bottom = e => e.y + e.height;
const right = e => e.x + e.width;
const near = (a, b, tolerance = 2) => Math.abs(a - b) <= tolerance;
const spans = (box, x) => x >= box.x - 1 && x <= box.x + box.width + 1;
const contains = (box, part) => spans(box, centerX(part)) && centerY(part) >= box.y && centerY(part) <= bottom(box);
const overlaps = (a, b) => a.x < right(b) && b.x < right(a) && a.y < bottom(b) && b.y < bottom(a);
const live = (e, type) => e && !e.isDeleted && e.type === type && !e.angle && e.opacity !== 0;
const painted = e => visibleStroke(e) || colorAlpha(e.backgroundColor) > 0;
const exactText = (part, text) => live(part, 'text') && visibleStroke(part) && part.text === text
  && part.originalText === text && part.width > 0 && part.height > 0 && !part.containerId;
const grouped = (part, group) => part.groupIds?.length === 1 && part.groupIds[0] === group;
function mapped(part, id, role) {
  const mapping = part.customData?.locusMap;
  return id === undefined ? !mapping : mapping?.semanticId === id && mapping.role === role;
}

function actorHeader(node, part, anchor, role, head, name) {
  const group = objectGroup(node.id);
  const own = (e, type) => live(e, type) && visibleStroke(e) && mapped(e, node.id, 'part') && grouped(e, group);
  const x = centerX(anchor), tail = role === 'tail';
  if (!own(head, 'ellipse') || head.width <= 0 || !near(head.width, head.height) || !near(centerX(head), x)
    || !own(name, 'text') || !exactText(name, node.label)
    || !spans(name, x) || !near(tail ? name.y : bottom(name), tail ? bottom(anchor) : anchor.y, 4)
    || (tail ? head.y < centerY(name) : bottom(head) > name.y)) return false;
  const strokes = actorStrokes.map(key => part(role + ':' + key));
  if (strokes.some(e => !own(e, 'line') || e.points.length !== 2 || e.startArrowhead || e.endArrowhead)) return false;
  // Use the rendered endpoints. A point edit can disconnect the actor while
  // leaving its element box and group metadata untouched.
  const [[neck, hip], [arm1, arm2], [leg1, foot1], [leg2, foot2]] = strokes.map(worldPoints);
  return near(neck.x, x) && near(neck.y, bottom(head)) && near(hip.x, x) && hip.y > neck.y
    && arm1.x < x && arm2.x > x && near(arm1.y, arm2.y) && arm1.y > neck.y && arm1.y < hip.y
    && near(x - arm1.x, arm2.x - x) && arm2.x - arm1.x <= 2 * head.width
    && [leg1, leg2].every(p => near(p.x, hip.x) && near(p.y, hip.y))
    && foot1.x < x && foot2.x > x && near(foot1.y, foot2.y) && foot1.y > hip.y
    && near(foot1.x, arm1.x) && near(foot2.x, arm2.x)
    && (tail ? near(bottom(name), head.y, 5) : near(foot1.y, name.y, 5));
}

function checkObjects(model, byId, claim, report) {
  const { plantuml } = model;
  const labels = plantuml.kind === 'entities' ? [...byId.values()].filter(e => !e.isDeleted && e.type === 'text') : [];
  const columns = [];
  for (const node of model.nodes) {
    const group = objectGroup(node.id);
    const parts = plantuml.kind === 'sequence' ? [] : null;
    const part = key => {
      const element = claim(group + '/' + key);
      parts?.push(element);
      return element;
    };
    const anchor = part('anchor');
    if (!live(anchor, 'rectangle') || !mapped(anchor, node.id, 'shape') || !grouped(anchor, group)) {
      return report('NODE_BINDING_CHANGED', anchor, 'Keep the named object attached to its declared shape: ' + node.id);
    }
    const label = (element, value, box) => exactText(element, value) && mapped(element, node.id, 'part')
      && grouped(element, group) && boxContainsBox(box, element);
    if (plantuml.kind === 'entities') {
      const { fields, marks } = plantuml.objects[node.id];
      const texts = fields.map((_, i) => part('text:' + i));
      for (const [index, field] of fields.entries()) {
        const value = texts[index];
        if (!label(value, field, anchor)) return report('NODE_LABEL_CHANGED', value, 'Keep entity fields inside their named object: ' + node.id);
      }
      // Keep the visible owner unambiguous even outside the interactive viewer.
      if ((!marks.includes('outline') && !painted(anchor)) || labels.some(e => !grouped(e, group) && overlaps(anchor, e))) {
        return report('NODE_BINDING_CHANGED', anchor, 'Keep the named object visible and clear of other labels: ' + node.id);
      }
      for (const [index, type] of marks.entries()) {
        const mark = part('part:' + index);
        if (!insideEntity(mark, type, anchor, texts) || !grouped(mark, group) || !mapped(mark, node.id, 'part')) {
          return report('NODE_BINDING_CHANGED', mark, 'Keep the visible outline and internal marks on their named object: ' + node.id);
        }
      }
      continue;
    }
    const line = part('line');
    if (!live(line, 'line') || !visibleStroke(line) || !mapped(line, node.id, 'part') || !grouped(line, group)
      || line.points.length !== 2
      || line.startArrowhead || line.endArrowhead
      || !line.points.every(([x]) => near(line.x + x, centerX(anchor)))
      || !near(line.y + line.points[0][1], anchor.y) || !near(line.y + line.points.at(-1)[1], bottom(anchor))) {
      return report('NODE_BINDING_CHANGED', line, 'Keep each participant on its own lifeline.');
    }
    for (const role of plantuml.footbox ? ['head', 'tail'] : ['head']) {
      const tail = role === 'tail', name = part(tail ? 'footer' : 'name'), box = part(role);
      const actor = plantuml.actors?.includes(node.id);
      const matches = actor
        ? actorHeader(node, part, anchor, role, box, name)
        : live(box, 'rectangle') && painted(box) && mapped(box, node.id, 'part') && grouped(box, group)
          && near(centerX(box), centerX(anchor)) && near(tail ? box.y : bottom(box), tail ? bottom(anchor) : anchor.y, 4)
          && label(name, node.label, box);
      if (!matches) return report('NODE_LABEL_CHANGED', anchor, 'Keep the lifeline with its participant name and symbol: ' + node.id);
    }
    // A limb may extend beyond the head. Measure the actual participant,
    // including strokes with negative local coordinates.
    const xs = parts.flatMap(e => e.type === 'line' ? worldPoints(e).map(p => p.x) : [e.x, right(e)]);
    columns.push({ left: Math.min(...xs), right: Math.max(...xs) });
  }
  columns.sort((a, b) => a.left - b.left);
  if (columns.some((column, i) => i && column.left < columns[i - 1].right)) {
    return report('NODE_BINDING_CHANGED', null, 'Keep participant headers and lifelines in separate columns.');
  }
  return true;
}

function worldPoints(element) {
  return element.points.map(([x, y]) => ({ x: element.x + x, y: element.y + y }));
}

function messageMatches(event, arrow, group, byId, lifelines) {
  const from = byId.get(objectGroup(event.from) + '/anchor');
  const to = byId.get(objectGroup(event.to) + '/anchor');
  if (!live(arrow, 'arrow') || !visibleStroke(arrow) || !grouped(arrow, group) || !mapped(arrow, event.edge, 'arrow')
    || arrow.startBinding?.elementId !== from.id || arrow.endBinding?.elementId !== to.id
    || arrow.startArrowhead != null || arrow.endArrowhead !== (event.arrow.endsWith('>>') ? 'arrow' : 'triangle')
    || (event.arrow.startsWith('--') ? !['dashed', 'dotted'].includes(arrow.strokeStyle) : arrow.strokeStyle !== 'solid')) return false;
  const attached = (node, point) => near(arrow.x + point[0], centerX(node), 5)
    && arrow.y + point[1] >= node.y && arrow.y + point[1] <= bottom(node)
    && node.boundElements?.filter(ref => ref.type === 'arrow' && ref.id === arrow.id).length === 1;
  const [first] = arrow.points, last = arrow.points.at(-1);
  if (!attached(from, first) || !attached(to, last)) return false;
  if (from === to) {
    if (arrow.points.length !== 4) return false;
    const points = worldPoints(arrow);
    const [start, out, back, end] = points;
    const side = Math.sign(out.x - centerX(from));
    const xs = points.map(p => p.x);
    const min = Math.min(...xs), max = Math.max(...xs);
    return near(start.y, out.y) && near(out.x, back.x) && near(back.y, end.y)
      && Math.min(back.y, end.y) - Math.max(start.y, out.y) > 2
      && side * (out.x - start.x) > 5 && side * (back.x - end.x) > 5
      && !lifelines.some(line => line.id !== event.from && line.max >= min - 2 && line.min <= max + 2);
  }
  // A folded last segment can reverse the visible tip without changing either binding.
  const direction = Math.sign(centerX(to) - centerX(from));
  return direction !== 0 && arrow.points.every(([x, y], i) => near(y, first[1])
    && (!i || Math.sign(x - arrow.points[i - 1][0]) === direction));
}

function inspectSequence(events, byId, report, lifelines, claim) {
  const frames = [];
  // Compare the drawing with the source's nesting and row order. Advancing
  // past "else" checks the visual partition, not causality between its arms.
  let previous = -Infinity;
  for (const [index, event] of events.entries()) {
    const group = eventGroup(index);
    const part = key => event.type === 'message' ? claim(group + '/' + key) : byId.get(group + '/' + key);
    const parent = frames.at(-1);
    if (event.type === 'message') {
      const arrow = part('arrow');
      if (!messageMatches(event, arrow, group, byId, lifelines)) {
        return report('EDGE_DIRECTION_CHANGED', arrow, 'Keep the source endpoints, stroke and arrowhead for "' + event.label + '".');
      }
      const y = arrow.y + arrow.points[0][1];
      if (arrow.points.some(([x, dy]) => arrow.y + dy <= previous || parent && !spans(parent, arrow.x + x))) {
        return report('SEQUENCE_ORDER_CHANGED', arrow, 'The message left its source row or enclosing fragment.');
      }
      const xs = arrow.points.map(([x]) => arrow.x + x);
      const left = Math.min(...xs), right = Math.max(...xs);
      const caption = (element, text, role) => {
        if (!exactText(element, text) || !grouped(element, group) || !mapped(element, event.edge, role)) return false;
        // A self-call can have a caption wider than the return loop.
        const overRoute = event.from === event.to ? element.x <= right && element.x + element.width >= left
          : centerX(element) >= left && centerX(element) <= right;
        return overRoute && centerY(element) > previous && centerY(element) < y
          && y - centerY(element) <= element.height + 3 && (!parent || spans(parent, centerX(element)));
      };
      const title = part('caption'), number = event.number === undefined ? null : part('number');
      if (!caption(title, event.label, 'label') || event.number !== undefined
        && (!caption(number, String(event.number), 'part') || number.x + number.width > title.x + 1)) {
        return report('EDGE_LABEL_CHANGED', arrow, 'Keep the original caption and number on the same row as their message.');
      }
      previous = arrow.y + Math.max(...arrow.points.map(([, dy]) => dy));
      continue;
    }
    if (event.type === 'end') {
      if (bottom(parent) <= previous) return report('SEQUENCE_ORDER_CHANGED', parent, 'A message crossed its fragment boundary.');
      previous = bottom(frames.pop());
      continue;
    }
    const divider = event.type === 'else';
    const box = divider ? parent : part('frame');
    const marker = divider ? part('divider') : part('tab');
    if (!live(box, 'rectangle') || !live(marker, divider ? 'line' : 'rectangle') || !visibleStroke(marker) || marker.y <= previous) {
      return report('SEQUENCE_FRAGMENT_CHANGED', marker, 'Keep the fragment header and branch separator in source order.');
    }
    if (divider) {
      if (marker.startArrowhead || marker.endArrowhead || marker.points.length !== 2
        || !near(marker.x + marker.points[0][0], box.x) || !near(marker.x + marker.points[1][0], box.x + box.width)
        || !marker.points.every(([, y]) => near(y, 0))) {
        return report('SEQUENCE_FRAGMENT_CHANGED', marker, 'The branch separator must span its own fragment.');
      }
    } else {
      const outline = part('outline'), title = part('title');
      if (!live(outline, 'rectangle') || !visibleStroke(outline) || Math.min(box.y, outline.y) <= previous
        || !['x', 'y', 'width', 'height'].every(key => near(box[key], outline[key]))
        || !near(marker.x, box.x) || !near(marker.y, box.y)
        || !exactText(title, event.type === 'group' ? event.label : event.type) || !contains(marker, title)
        || parent && (!spans(parent, box.x) || !spans(parent, box.x + box.width))) {
        return report('SEQUENCE_FRAGMENT_CHANGED', box, 'Keep the type, title and outline of each source fragment together.');
      }
      frames.push(box);
    }
    previous = bottom(marker);
    if (event.type !== 'group' && event.label) {
      const guard = part('guard');
      if (!exactText(guard, guardText(event.label)) || !contains(box, guard)
        || centerY(guard) < marker.y || centerY(guard) > marker.y + Math.max(marker.height, guard.height) + 2) {
        return report('CONDITION_CHANGED', guard, 'The guard must identify its original branch. Reconcile it in PlantUML.');
      }
      previous = Math.max(previous, centerY(guard));
    }
  }
  return true;
}

function checkSequence(model, byId, claim, report) {
  const { events, legend } = model.plantuml;
  if (legend) {
    const frame = byId.get('legend/frame');
    let y = -Infinity;
    for (const [index, value] of legend.entries()) {
      const line = byId.get('legend/line:' + index);
      if (!live(frame, 'rectangle') || !exactText(line, value) || !contains(frame, line) || centerY(line) <= y) {
        return report('SEQUENCE_LEGEND_CHANGED', line, 'Keep the original legend lines in order and inside their frame.');
      }
      y = centerY(line);
    }
  }
  let arrows = 0;
  for (const element of byId.values()) if (!element.isDeleted && element.type === 'arrow') arrows++;
  if (arrows !== events.filter(event => event.type === 'message').length) {
    return report('SEQUENCE_ORDER_CHANGED', null, 'Each source message needs exactly one arrow. Rebuild after changing the sequence.');
  }
  // A loop must clear the painted lifelines, which need not coincide with the
  // centers of their transparent binding rectangles.
  const lifelines = model.nodes.map(({ id }) => {
    const xs = worldPoints(byId.get(objectGroup(id) + '/line')).map(p => p.x);
    return { id, min: Math.min(...xs), max: Math.max(...xs) };
  });
  return inspectSequence(events, byId, report, lifelines, claim);
}

function insideEntity(element, type, anchor, fields) {
  const outline = type === 'outline';
  if (!live(element, outline ? 'line' : type) || !painted(element) || element.startArrowhead || element.endArrowhead) return false;
  const points = element.type === 'line' ? worldPoints(element)
    : [element, { x: element.x + element.width, y: bottom(element) }];
  if (!points.every(({ x, y }) => spans(anchor, x) && y >= anchor.y - 1 && y <= bottom(anchor) + 1)) return false;
  if (element.type !== 'line') return true;
  const closed = near(points[0].x, points.at(-1).x) && near(points[0].y, points.at(-1).y);
  if (!outline) {
    if (visibleStroke(element)) return points.some(p => p.x !== points[0].x || p.y !== points[0].y);
    // A class glyph may be a filled path. A divider has no area to fill.
    return closed && points.length > 3 && element.points.reduce((area, [x, y], i, route) => {
      const [a, b] = route.at(i - 1);
      return area + a * y - x * b;
    }, 0) !== 0;
  }
  // A database has an invisible binding frame. Its visible path must still
  // enclose the same object, even if the file is reopened without a baseline.
  const xs = points.map(p => p.x), ys = points.map(p => p.y);
  const path = [...points, points[0]].map(p => [p.x, p.y]);
  // An enclosing path has an odd number of crossings to the right of each
  // field center and no segment passing through any part of the field.
  function surrounds(field) {
    // Native rounded caps can graze a text box by a fraction of a unit.
    if (routeEntersBoxInterior(path, field)) return false;
    const x = centerX(field), y = centerY(field);
    let inside = false;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const a = points[j], b = points[i];
      if ((a.y > y) === (b.y > y)) continue;
      if (x < a.x + (y - a.y) * (b.x - a.x) / (b.y - a.y)) inside = !inside;
    }
    return inside;
  }
  return closed && visibleStroke(element) && near(Math.min(...xs), anchor.x) && near(Math.max(...xs), right(anchor))
    && near(Math.min(...ys), anchor.y) && near(Math.max(...ys), bottom(anchor))
    && fields.every(surrounds);
}

// Selection also inherits a unique group target. Protect both direct mappings
// and indirect hits, even with no author module or live baseline on cold load.
export function inspectPlantuml(model, byId, report) {
  const checked = new Set(), groups = new Set();
  const claim = id => {
    const part = byId.get(id);
    checked.add(id);
    if (part?.customData?.locusMap) groups.add(id.split('/')[0]);
    return part;
  };
  if (checkObjects(model, byId, claim, report) !== true) return;
  if (model.plantuml.kind === 'sequence' && checkSequence(model, byId, claim, report) !== true) return;
  for (const element of byId.values()) {
    if (element.isDeleted || checked.has(element.id)) continue;
    if (!element.customData?.locusMap && (!Array.isArray(element.groupIds) || !element.groupIds.some(id => groups.has(id)))) continue;
    return report('UNKNOWN_MAPPING', element, 'A transferred Inspector target cannot gain unrelated parts or leave its own shape.');
  }
}
