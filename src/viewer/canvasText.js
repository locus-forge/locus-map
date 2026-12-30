import { FONT_FAMILY, getCommonBounds, sceneCoordsToViewportCoords, viewportCoordsToSceneCoords } from '@excalidraw/excalidraw';
import { opaqueHex } from './geometry.js';
import { containsPoint, localPoint } from './interaction.js';

const graphemes = new Intl.Segmenter('und', { granularity: 'grapheme' });
const words = new Intl.Segmenter('und', { granularity: 'word' });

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

  function select(start, end) {
    if (!label.isConnected) host.append(label);
    window.getSelection().setBaseAndExtent(text, start, text, end);
  }

  function selectWord(index) {
    const word = words.segment(content).containing(index);
    select(word.index, word.index + word.segment.length);
  }

  return { label, position, select, selectWord };
}

function insideFrame(element, point, state, byId) {
  const frame = byId.get(element.frameId);
  if (!frame) return true;
  const clipped = state.frameRendering?.enabled && state.frameRendering.clip;
  return frame.opacity !== 0 && (!clipped || containsPoint(frame, point, 0));
}

export function textAtPointer(host, api, event) {
  const state = api.getAppState();
  const point = viewportCoordsToSceneCoords(event, state);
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
    const { x, y } = localPoint(el, point);
    if (x < 0 || x > el.width || y < 0 || y > el.height) continue;
    const visibleAt = p => insideFrame(el, p, state, byId)
      && !covers.some(shape => shape !== container && containsPoint(shape, p, 0) && insideFrame(shape, p, state, byId));
    const candidate = selectableLabel(host, el, state, visibleAt);
    if (candidate.position(event)) return candidate;
  }
  return null;
}
