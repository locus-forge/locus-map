// Draw and Excalidraw use a slightly offset midpoint to disambiguate sides.
export const normalizePortRatio = value => Math.abs(value - 0.5) < 0.0001 ? 0.5001 : value;

const validPoint = p => Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]);

// Excalidraw rotates linear elements around the center of all their points.
function worldTip(arrow, index) {
  const { x, y, points, angle = 0 } = arrow;
  if (![x, y, angle].every(Number.isFinite) || !Array.isArray(points) || points.length < 2) return null;
  const tip = points.at(index);
  if (!validPoint(tip)) return null;
  if (!angle) return [x + tip[0], y + tip[1]];
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const point of points) {
    if (!validPoint(point)) return null;
    left = Math.min(left, point[0]);
    right = Math.max(right, point[0]);
    top = Math.min(top, point[1]);
    bottom = Math.max(bottom, point[1]);
  }
  const cx = (left + right) / 2, cy = (top + bottom) / 2;
  const dx = tip[0] - cx, dy = tip[1] - cy;
  const cos = Math.cos(angle), sin = Math.sin(angle);
  return [x + cx + dx * cos - dy * sin, y + cy + dx * sin + dy * cos];
}

function cardOffset([x, y], card) {
  const dx = x - card.x - card.width / 2, dy = y - card.y - card.height / 2;
  const cos = Math.cos(card.angle || 0), sin = Math.sin(card.angle || 0);
  return [dx * cos + dy * sin, dy * cos - dx * sin];
}

export function drawArrowPoint(arrow, field, card) {
  if (!arrow || !card || (field !== 'startBinding' && field !== 'endBinding')) return null;
  const { x, y, width, height, angle = 0 } = card;
  if (![x, y, width, height, angle].every(Number.isFinite) || width <= 0 || height <= 0) return null;
  const tip = worldTip(arrow, field === 'startBinding' ? 0 : -1);
  if (!tip) return null;
  const [dx, dy] = cardOffset(tip, card);
  const raw = [!angle && tip[0] === x + width ? 1 : dx / width + 0.5,
    !angle && tip[1] === y + height ? 1 : dy / height + 0.5];
  // A manually drawn gap is outside the shape. The inside port is on its border.
  return raw.every(Number.isFinite) ? raw.map(ratio => normalizePortRatio(Math.min(1, Math.max(0, ratio)))) : null;
}

// Use declared node identity for binding. Geometry can refute that direction
// when both tips are at the opposite cards, never select the nodes for us.
export function reversedDrawArrow(arrow, from, to) {
  if (arrow.startArrowhead != null && arrow.endArrowhead == null) return true;
  if (!from || !to || from === to) return false;
  const start = worldTip(arrow, 0), end = worldTip(arrow, -1);
  if (!start || !end) return false;
  const distance = (point, card) => {
    const [dx, dy] = cardOffset(point, card);
    return Math.hypot(Math.max(Math.abs(dx) - card.width / 2, 0), Math.max(Math.abs(dy) - card.height / 2, 0));
  };
  return distance(start, to) < distance(start, from) && distance(end, from) < distance(end, to);
}
