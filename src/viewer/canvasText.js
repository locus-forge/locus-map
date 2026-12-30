import { FONT_FAMILY, getCommonBounds, sceneCoordsToViewportCoords, viewportCoordsToSceneCoords } from '@excalidraw/excalidraw';
import { opaqueHex } from './geometry.js';
import { containsPoint, localPoint } from './interaction.js';

const graphemes = new Intl.Segmenter('und', { granularity: 'grapheme' });
const words = new Intl.Segmenter('und', { granularity: 'word' });
const paragraphBreak = '\n\n';

function fontFamily(id) {
  const family = Object.keys(FONT_FAMILY).find(name => FONT_FAMILY[name] === id);
  const fallback = id === FONT_FAMILY.Excalifont ? 'Xiaolai, "Segoe UI Emoji"' : '"Segoe UI Emoji"';
  return family ? `"${family}", ${fallback}` : fallback;
}

// Only search the line at the pointer. Measuring every character on a long
// line is quadratic in some browsers. A bidi range can have several boxes.
function nearestGlyph(text, x) {
  const range = document.createRange();
  function distance(start, end) {
    range.setStart(text, start);
    range.setEnd(text, end);
    let nearest = Infinity;
    for (const rect of range.getClientRects()) {
      nearest = Math.min(nearest, Math.max(rect.left - x, x - rect.right, 0));
    }
    return nearest;
  }
  const segments = graphemes.segment(text.data);
  let start = 0, end = text.length;
  while (true) {
    const middle = segments.containing(Math.floor((start + end) / 2));
    const split = middle.index === start ? start + middle.segment.length : middle.index;
    if (split === end) break;
    if (distance(start, split) <= distance(split, end)) end = split;
    else start = split;
  }
  range.setStart(text, start);
  range.setEnd(text, end);
  const rect = range.getBoundingClientRect();
  range.collapse(true);
  const center = rect.left + rect.width / 2;
  const rtl = range.getBoundingClientRect().left > center;
  return { rect, index: start, offset: (x < center) !== rtl ? start : end };
}

// A temporary line measures browser caret positions in scene units. The
// complete, transparent label joins the DOM only for the native selection.
function selectableLabel(host, element, state, visibleAt) {
  const { x, y, width, height, fontSize, lineHeight, textAlign, angle } = element;
  const label = document.createElement('div');
  label.className = 'lm-canvas-text';
  label.dir = 'auto';
  Object.assign(label.style, {
    width: `${width}px`, height: `${height}px`, textAlign,
    font: `${fontSize}px/${lineHeight} ${fontFamily(element.fontFamily)}`,
  });
  const probe = label.cloneNode();
  probe.style.visibility = 'hidden';
  const content = element.text.replace(/\r\n?/g, '\n');
  const text = document.createTextNode(content);
  label.append(text);
  const center = sceneCoordsToViewportCoords({ sceneX: x + width / 2, sceneY: y + height / 2 }, state);
  const bounds = host.getBoundingClientRect();
  label.style.left = `${center.x - bounds.left - width / 2}px`;
  label.style.top = `${center.y - bounds.top - height / 2}px`;
  label.style.transform = `scale(${state.zoom.value}) rotate(${angle}rad)`;

  const starts = [0];
  for (let i = 0; i < content.length; i++) if (content[i] === '\n') starts.push(i + 1);
  const step = fontSize * lineHeight || height / starts.length;

  function position(event, dragging = false) {
    const scenePoint = viewportCoordsToSceneCoords(event, state);
    const point = localPoint(element, scenePoint);
    if (!dragging && (point.x < 0 || point.x > width || !visibleAt(scenePoint))) return null;
    const row = Math.floor(point.y / step);
    if (row < 0 || row >= starts.length) return dragging ? { offset: row < 0 ? 0 : text.length } : null;
    const start = starts[row], end = row + 1 < starts.length ? starts[row + 1] - 1 : text.length;
    if (start === end) return dragging ? { offset: start } : null;
    probe.textContent = content.slice(start, end);
    host.append(probe);
    const box = probe.getBoundingClientRect();
    const px = box.left + point.x, py = box.top + point.y - row * step;
    const { rect, index, offset } = nearestGlyph(probe.firstChild, px);
    probe.remove();
    if (!dragging && (px < rect.left || px > rect.right || py < rect.top || py >= rect.bottom
      || !content[start + index].trim())) return null;
    return { offset: start + offset, index: start + index };
  }

  function selectWord(index) {
    const word = words.segment(content).containing(index);
    window.getSelection().setBaseAndExtent(text, word.index, text, word.index + word.segment.length);
  }

  return { element, label, text, position, selectWord };
}

function insideFrame(element, point, state, byId) {
  const frame = byId.get(element.frameId);
  if (!frame) return true;
  const clipped = state.frameRendering?.enabled && state.frameRendering.clip;
  return frame.opacity !== 0 && (!clipped || containsPoint(frame, point, 0));
}

function* sceneLabels(api, state) {
  const elements = api.getSceneElements();
  const byId = new Map(elements.map(el => [el.id, el]));
  // Walk front to back. Keep covers for the case where a pointer moves
  // from the exposed part of a label to a covered part after the pause.
  const covers = [];
  for (let i = elements.length - 1; i >= 0; i--) {
    let el = elements[i];
    if (el.isDeleted || el.opacity === 0) continue;
    if (['rectangle', 'ellipse', 'diamond'].includes(el.type)
      && el.opacity === 100 && el.fillStyle === 'solid' && opaqueHex.test(el.backgroundColor)) {
      covers.push(el);
      continue;
    }
    if (el.type !== 'text' || !el.text?.trim() || el.strokeColor === 'transparent'
      || /^#(?:[\da-f]{3}0|[\da-f]{6}00)$/i.test(el.strokeColor)) continue;
    const container = byId.get(el.containerId);
    if (container?.type === 'arrow') {
      if (!(container.points?.length >= 2)) continue;
      // Bound labels move when their arrow is reshaped, even if x/y did not.
      const [left, top, right, bottom] = getCommonBounds([el], byId);
      el = { ...el, x: (left + right - el.width) / 2, y: (top + bottom - el.height) / 2 };
    }
    const coverCount = covers.length;
    const visibleAt = point => {
      if (!insideFrame(el, point, state, byId)) return false;
      for (let j = 0; j < coverCount; j++) {
        const shape = covers[j];
        if (shape !== container && containsPoint(shape, point, 0) && insideFrame(shape, point, state, byId)) return false;
      }
      return true;
    };
    yield { element: el, visibleAt };
  }
}

export function textAtPointer(host, api, event) {
  const state = api.getAppState();
  const point = viewportCoordsToSceneCoords(event, state);
  for (const { element, visibleAt } of sceneLabels(api, state)) {
    if (!containsPoint(element, point, 0)) continue;
    const candidate = selectableLabel(host, element, state, visibleAt);
    if (candidate.position(event)) return candidate;
  }
  return null;
}

// A fixed-width box may span several columns or have its entire caption
// behind a shape while its empty margin is exposed. Measure aligned words
// on a hidden copy so the user's selection is never disturbed.
function visibleSpan(host, label, visibleAt, state) {
  const probe = label.cloneNode(true);
  probe.style.visibility = 'hidden';
  host.append(probe);
  const text = probe.firstChild, range = document.createRange();
  let left = Infinity, right = -Infinity;
  for (const word of text.data.matchAll(/\S+/gu)) {
    range.setStart(text, word.index);
    range.setEnd(text, word.index + word[0].length);
    const rect = range.getBoundingClientRect();
    const center = viewportCoordsToSceneCoords({
      clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2,
    }, state);
    if (!visibleAt(center)) continue;
    const radius = rect.width / (2 * state.zoom.value);
    left = Math.min(left, center.x - radius);
    right = Math.max(right, center.x + radius);
  }
  probe.remove();
  return { left, right };
}

// Paint order decides direct hits. Reading order follows the layout.
function paragraphRange(host, api, anchor, state) {
  const origin = anchor.element;
  const labels = [...sceneLabels(api, state)];
  const ordered = [...labels].sort(({ element: a }, { element: b }) => a.y - b.y || a.x - b.x);
  const first = ordered.findIndex(({ element }) => element.id === origin.id);
  if (first < 0) return () => ({ end: anchor, blocks: [anchor] });
  const cache = new Map([[origin.id, anchor]]);
  function block({ element, visibleAt }) {
    if (!cache.has(element.id)) cache.set(element.id, selectableLabel(host, element, state, visibleAt));
    return cache.get(element.id);
  }
  function span(item) {
    return item.span ??= visibleSpan(host, block(item).label, item.visibleAt, state);
  }
  const start = span(ordered[first]);
  function inColumn(item, target = start) {
    // Use both endpoints so dragging upward includes the same indented rows.
    const { x, width } = item.element;
    const left = Math.min(start.left, target.left), right = Math.max(start.right, target.right);
    if (x >= right || x + width <= left) return false;
    const bounds = span(item);
    return bounds.left < right && bounds.right > left;
  }
  function endpoint(point) {
    const direct = labels.find(item => containsPoint(item.element, point, 0) && item.visibleAt(point)
      && point.x >= span(item).left && point.x <= span(item).right);
    if (direct) return ordered.indexOf(direct);
    // In a gap, keep the last paragraph reached in the starting column.
    if (point.y >= origin.y + origin.height) {
      return ordered.findLastIndex((item, i) => i === first || (i > first && item.element.y <= point.y && inColumn(item)));
    }
    if (point.y < origin.y) {
      return ordered.findIndex((item, i) => i === first || (i < first && item.element.y + item.element.height > point.y && inColumn(item)));
    }
    return first;
  }
  let previous;
  return point => {
    const last = endpoint(point);
    if (previous?.last === last) return previous;
    const range = ordered.slice(Math.min(first, last), Math.max(first, last) + 1);
    const included = range.filter(item => item === ordered[first] || item === ordered[last] || inColumn(item, span(ordered[last])));
    previous = { last, end: block(ordered[last]), blocks: included.map(block) };
    return previous;
  };
}

export function startTextDrag(host, api, anchor, hit) {
  const state = api.getAppState(), selection = window.getSelection();
  host.replaceChildren(anchor.label);
  selection.collapse(anchor.text, hit.offset);
  let range, end = anchor;
  return (event, finish = false) => {
    const point = viewportCoordsToSceneCoords(event, state);
    if (containsPoint(anchor.element, point, 0)) {
      if (end !== anchor) host.replaceChildren(anchor.label);
      end = anchor;
    } else {
      range ??= paragraphRange(host, api, anchor, state);
      const next = range(point);
      if (next.end !== end) {
        // Positioned blocks have no automatic separator in the browser range.
        host.replaceChildren(...next.blocks.flatMap((item, i) => i ? [paragraphBreak, item.label] : [item.label]));
      }
      end = next.end;
    }
    const { offset } = end.position(event, true);
    if (finish && end === anchor && offset === hit.offset) anchor.selectWord(hit.index);
    else selection.setBaseAndExtent(anchor.text, hit.offset, end.text, offset);
  };
}

export function selectedCanvasText(host) {
  const selection = window.getSelection();
  if (selection.isCollapsed || !host.contains(selection.anchorNode) || !host.contains(selection.focusNode)) return '';
  const range = selection.getRangeAt(0);
  if (range.startContainer === range.endContainer) return range.toString();
  // A caret just outside the text can leave an empty endpoint. Only separate
  // paragraphs that contributed text, without trimming authored whitespace.
  const start = range.startOffset === range.startContainer.length ? paragraphBreak.length : 0;
  return range.toString().slice(start, range.endOffset === 0 ? -paragraphBreak.length : undefined);
}
