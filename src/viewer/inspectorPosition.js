const INSET = 12;

/** Coordinates are local to the viewer stage, never part of a saved scene. */
export function clampInspectorPosition(position, card, stage) {
  const clampAxis = (value, size, available) => {
    const space = Math.max(0, available - size);
    const inset = Math.min(INSET, space / 2);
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

export function placeInspectorBeside(anchor, card, stage) {
  if (stage.width <= 600) return clampInspectorPosition({ x: 12, y: stage.height - card.height - 12 }, card, stage);
  if (!anchor) return clampInspectorPosition({ x: stage.width - card.width - 12, y: 16 }, card, stage);
  const gap = 16;
  const candidates = [
    { x: anchor.x + anchor.width + gap, y: anchor.y },
    { x: anchor.x - card.width - gap, y: anchor.y },
    { x: anchor.x, y: anchor.y + anchor.height + gap },
    { x: anchor.x, y: anchor.y - card.height - gap },
    { x: 12, y: 12 }, { x: stage.width - card.width - 12, y: 12 },
    { x: 12, y: stage.height - card.height - 12 }, { x: stage.width - card.width - 12, y: stage.height - card.height - 12 },
  ].map(candidate => clampInspectorPosition(candidate, card, stage));
  const overlap = point => Math.max(0, Math.min(point.x + card.width, anchor.x + anchor.width) - Math.max(point.x, anchor.x))
    * Math.max(0, Math.min(point.y + card.height, anchor.y + anchor.height) - Math.max(point.y, anchor.y));
  return candidates.reduce((best, candidate) => overlap(candidate) < overlap(best) ? candidate : best);
}
