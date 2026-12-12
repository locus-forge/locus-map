// Use declared node identity for binding. Geometry can refute that direction
// when both tips are at the opposite cards, never select the nodes for us.
export function reversedDrawArrow(arrow, from, to) {
  if (arrow.startArrowhead != null && arrow.endArrowhead == null) return true;
  if (!from || !to || from === to || !Array.isArray(arrow.points) || arrow.points.length < 2) return false;
  const start = arrow.points[0], end = arrow.points.at(-1);
  if (!Array.isArray(start) || !Array.isArray(end)) return false;
  // Excalidraw rotates linear elements around their point-bounds center.
  let cx = 0, cy = 0;
  if (arrow.angle) {
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    for (const point of arrow.points) {
      if (!Array.isArray(point)) return false;
      left = Math.min(left, point[0]);
      right = Math.max(right, point[0]);
      top = Math.min(top, point[1]);
      bottom = Math.max(bottom, point[1]);
    }
    cx = (left + right) / 2;
    cy = (top + bottom) / 2;
  }
  const cos = Math.cos(arrow.angle || 0), sin = Math.sin(arrow.angle || 0);
  const distance = ([x, y], card) => {
    const dx = arrow.x + cx + (x - cx) * cos - (y - cy) * sin - card.x - card.width / 2;
    const dy = arrow.y + cy + (x - cx) * sin + (y - cy) * cos - card.y - card.height / 2;
    const c = Math.cos(card.angle || 0), s = Math.sin(card.angle || 0);
    return Math.hypot(Math.max(Math.abs(dx * c + dy * s) - card.width / 2, 0),
      Math.max(Math.abs(dy * c - dx * s) - card.height / 2, 0));
  };
  return distance(start, to) < distance(start, from) && distance(end, from) < distance(end, to);
}
