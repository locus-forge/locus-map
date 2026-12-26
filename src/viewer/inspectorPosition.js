const INSET = 12;
const OVERLAP_RELOCATE_RATIO = 0.35;
export const inspectorSizeLimits = {
  width: { min: 280, max: 1280 },
  height: { min: 180, max: 1200 },
};

// Work from the pointer-down rectangle. A viewport-clamped axis that did
// not move must not replace the reader's larger saved preference.
export function resizeInspector(start, edge, dx, dy, stage, options = {}) {
  const reachViewerBottom = Boolean(options?.reachViewerBottom);
  const size = {};
  function resizeAxis(name, origin, delta, available, leading, trailing) {
    if (!delta || (!edge.includes(leading) && !edge.includes(trailing))) return origin;
    const fromStart = edge.includes(leading);
    const anchor = origin + start[name];
    const { min, max } = inspectorSizeLimits[name];
    const edgeLimit = fromStart ? anchor : available - origin;
    const limit = Math.floor(name === 'height' && reachViewerBottom
      ? Math.min(available, edgeLimit)
      : Math.min(max, available - 2 * INSET, edgeLimit));
    if (limit < min) return origin;
    const growth = fromStart ? -delta : delta;
    const requested = Math.round(start[name] + growth);
    const next = Math.min(limit, Math.max(min, requested));
    // A fractional viewport cap may be larger than the last whole pixel.
    if (growth > 0 ? next <= start[name] : next >= start[name]) return origin;
    size[name] = next;
    return fromStart ? anchor - next : origin;
  }
  return {
    x: resizeAxis('width', start.x, dx, stage.width, 'w', 'e'),
    y: resizeAxis('height', start.y, dy, stage.height, 'n', 's'),
    size,
  };
}

/** Coordinates are local to the viewer stage, never part of a saved scene. */
export function clampInspectorPosition(position, card, stage, padding = INSET) {
  const clampAxis = (value, size, available) => {
    const space = Math.max(0, available - size);
    const inset = Math.min(padding, space / 2);
    return Math.min(Math.max(value, inset), space - inset);
  };
  return {
    x: clampAxis(position.x, card.width, stage.width),
    y: clampAxis(position.y, card.height, stage.height),
  };
}

// Releasing at the last few visible pixels works even with a grip in the middle
// of the header. Away from the edge the card follows the exact pointer delta.
export function releasedInspectorPosition(drag, pointer, card, stage) {
  const dx = pointer.clientX - drag.clientX, dy = pointer.clientY - drag.clientY;
  let x = drag.x + dx, y = drag.y + dy, parked = false;
  const edge = 4;
  if (dx < -edge && pointer.clientX <= stage.left + edge) { x = -card.width; parked = true; }
  if (dx > edge && pointer.clientX >= stage.right - edge) { x = stage.width; parked = true; }
  if (dy < -edge && pointer.clientY <= stage.top + edge) { y = -card.height; parked = true; }
  if (dy > edge && pointer.clientY >= stage.bottom - edge) { y = stage.height; parked = true; }
  return { x, y, parked };
}

export function inspectorKeyOffset(key, largeStep = false) {
  const step = largeStep ? 48 : 16;
  return { ArrowLeft: { x: -step, y: 0 }, ArrowRight: { x: step, y: 0 },
    ArrowUp: { x: 0, y: -step }, ArrowDown: { x: 0, y: step } }[key] || null;
}

export function rectOverlapArea(first, second) {
  if (!first || !second) return 0;
  return Math.max(0, Math.min(first.x + first.width, second.x + second.width) - Math.max(first.x, second.x))
    * Math.max(0, Math.min(first.y + first.height, second.y + second.height) - Math.max(first.y, second.y));
}

/** Place the full preferred card size inside the stage, minimizing anchor overlap
 * instead of shrinking the reading card into a narrow gap. */
export function placeInspectorBeside(anchor, card, stage, obstacles = []) {
  if (!anchor) return clampInspectorPosition({ x: stage.width - card.width - INSET, y: 16 }, card, stage);
  const gap = 16;
  const right = anchor.x + anchor.width + gap, below = anchor.y + anchor.height + gap;
  const left = anchor.x - gap, above = anchor.y - gap;
  const positions = [
    { x: right, y: anchor.y }, { x: anchor.x, y: below },
    { x: left - card.width, y: anchor.y }, { x: anchor.x, y: above - card.height },
  ];
  const candidate = point => ({ ...clampInspectorPosition(point, card, stage, INSET), ...card });
  const beside = positions.map(candidate);
  const corners = [
    { x: 0, y: 0 }, { x: stage.width, y: 0 },
    { x: 0, y: stage.height }, { x: stage.width, y: stage.height },
  ].map(candidate);
  const effectiveAnchor = {
    x: anchor.x,
    y: anchor.y,
    width: Math.max(1, anchor.width),
    height: Math.max(1, anchor.height),
  };
  const chosen = [...beside, ...corners].map(point => ({
    point,
    coveredAnchor: rectOverlapArea(point, effectiveAnchor),
    coveredOthers: obstacles.reduce((area, obstacle) => area + rectOverlapArea(point, obstacle), 0),
  })).reduce((best, next) =>
    (next.coveredAnchor - best.coveredAnchor || next.coveredOthers - best.coveredOthers) < 0 ? next : best);
  return { x: chosen.point.x, y: chosen.point.y };
}

/** Reuse the diagram's remembered window placement when reopening unless it
 * significantly covers the clicked item and a clearer position is available. */
export function resolveInspectorOpenPosition(saved, anchor, card, stage, obstacles = [], manualBox = null) {
  if (!saved) {
    return { ...placeInspectorBeside(anchor, card, stage, obstacles), manual: false, reused: false };
  }
  const padding = saved.manual ? 0 : INSET;
  const reuseCard = saved.manual && manualBox ? manualBox.card : card;
  const reuseStage = saved.manual && manualBox ? manualBox.stage : stage;
  const clamped = clampInspectorPosition(saved, reuseCard, reuseStage, padding);
  if (!anchor) {
    return { ...clamped, manual: Boolean(saved.manual), reused: true };
  }
  const effectiveAnchor = {
    x: anchor.x,
    y: anchor.y,
    width: Math.max(1, anchor.width),
    height: Math.max(1, anchor.height),
  };
  const anchorArea = effectiveAnchor.width * effectiveAnchor.height;
  const savedOverlap = rectOverlapArea({ ...clamped, ...reuseCard }, effectiveAnchor);
  if (savedOverlap / anchorArea <= OVERLAP_RELOCATE_RATIO) {
    return { ...clamped, manual: Boolean(saved.manual), reused: true };
  }
  const fresh = placeInspectorBeside(anchor, card, stage, obstacles);
  const freshOverlap = rectOverlapArea({ ...fresh, ...card }, effectiveAnchor);
  if (freshOverlap < savedOverlap) {
    return { ...fresh, manual: false, reused: false };
  }
  return { ...clamped, manual: Boolean(saved.manual), reused: true };
}
