const INSET = 12;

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

export function placeInspectorBeside(anchor, card, stage, obstacles = []) {
  if (!anchor) return clampInspectorPosition({ x: stage.width - card.width - INSET, y: 16 }, card, stage);
  const gap = 16;
  const right = anchor.x + anchor.width + gap, below = anchor.y + anchor.height + gap;
  const left = anchor.x - gap, above = anchor.y - gap;
  const positions = [
    { x: right, y: anchor.y }, { x: anchor.x, y: below },
    { x: left - card.width, y: anchor.y }, { x: anchor.x, y: above - card.height },
  ];
  const overlap = (p, target) => Math.max(0, Math.min(p.x + p.width, target.x + target.width) - Math.max(p.x, target.x))
    * Math.max(0, Math.min(p.y + p.height, target.y + target.height) - Math.max(p.y, target.y));
  const candidate = (point, size = card, inset = INSET) => ({ ...clampInspectorPosition(point, size, stage, inset), ...size });
  const beside = positions.map(point => candidate(point));
  // Shrink on the constrained axis before falling back to a position over the card.
  const fitted = (spacing, inset, minWidth = 280, minHeight = 180) => {
    const r = anchor.x + anchor.width + spacing, b = anchor.y + anchor.height + spacing;
    const l = anchor.x - spacing, a = anchor.y - spacing;
    const rightWidth = Math.min(card.width, stage.width - r - inset);
    const belowHeight = Math.min(card.height, stage.height - b - inset);
    const leftWidth = Math.min(card.width, l - inset);
    const aboveHeight = Math.min(card.height, a - inset);
    return [
      { x: r, y: anchor.y, width: rightWidth, height: card.height },
      { x: anchor.x, y: b, width: card.width, height: belowHeight },
      { x: l - leftWidth, y: anchor.y, width: leftWidth, height: card.height },
      { x: anchor.x, y: a - aboveHeight, width: card.width, height: aboveHeight },
    ].filter(({ width, height }) => width >= Math.min(minWidth, card.width) && height >= Math.min(minHeight, card.height))
      .map(({ x, y, width, height }) => candidate({ x, y }, { width, height }, inset));
  };
  const corners = [
    { x: 0, y: 0 }, { x: stage.width, y: 0 },
    { x: 0, y: stage.height }, { x: stage.width, y: stage.height },
  ].map(point => candidate(point));
  const rank = points => points.map(point => ({
    point, coveredAnchor: overlap(point, anchor), lostArea: card.width * card.height - point.width * point.height,
    coveredOthers: obstacles.reduce((area, obstacle) => area + overlap(point, obstacle), 0),
  })).reduce((best, next) =>
    (next.coveredAnchor - best.coveredAnchor || next.coveredOthers - best.coveredOthers || next.lostArea - best.lostArea) < 0
      ? next : best);
  let chosen = rank([...beside, ...fitted(gap, INSET), ...corners]);
  if (chosen.coveredAnchor) chosen = rank([...fitted(3, 0, 260, 144), chosen.point]);
  if (chosen.coveredAnchor) chosen = rank([...fitted(0, 0, 260, 144), chosen.point]);
  const { x, y, width, height } = chosen.point;
  return { x, y, ...(width < card.width && { maxWidth: width }), ...(height < card.height && { maxHeight: height }) };
}
