function rectOf(box) {
  const left = box.x;
  const top = box.y;
  const right = box.x + box.width;
  const bottom = box.y + box.height;
  return {
    left,
    top,
    right,
    bottom,
    centerX: left + box.width / 2,
    centerY: top + box.height / 2,
  };
}

/** Return true if `inner` lies completely inside `outer` within `tolerance`. */
export function boxContainsBox(outer, inner, tolerance = 1) {
  return inner.x >= outer.x - tolerance
    && inner.y >= outer.y - tolerance
    && inner.x + inner.width <= outer.x + outer.width + tolerance
    && inner.y + inner.height <= outer.y + outer.height + tolerance;
}

/** Liang-Barsky slab intersection against the strictly shrunk interior of `box`. */
export function segmentEntersBoxInterior(p1, p2, box, inset = 1) {
  const minX = box.x + inset;
  const maxX = box.x + box.width - inset;
  const minY = box.y + inset;
  const maxY = box.y + box.height - inset;
  if (maxX <= minX || maxY <= minY) return false;
  const dx = p2[0] - p1[0];
  const dy = p2[1] - p1[1];
  let tMin = 0;
  let tMax = 1;
  if (dx === 0) {
    if (p1[0] <= minX || p1[0] >= maxX) return false;
  } else {
    const t1 = (minX - p1[0]) / dx;
    const t2 = (maxX - p1[0]) / dx;
    tMin = Math.max(tMin, Math.min(t1, t2));
    tMax = Math.min(tMax, Math.max(t1, t2));
    if (tMin >= tMax) return false;
  }
  if (dy === 0) {
    if (p1[1] <= minY || p1[1] >= maxY) return false;
  } else {
    const t1 = (minY - p1[1]) / dy;
    const t2 = (maxY - p1[1]) / dy;
    tMin = Math.max(tMin, Math.min(t1, t2));
    tMax = Math.min(tMax, Math.max(t1, t2));
    if (tMin >= tMax) return false;
  }
  return tMin < tMax;
}

/** Return true if any segment of an absolute polyline enters `box` interior. */
export function routeEntersBoxInterior(absPoints, box, inset = 1) {
  if (!Array.isArray(absPoints) || absPoints.length < 2) return false;
  for (let index = 0; index < absPoints.length - 1; index++) {
    if (segmentEntersBoxInterior(absPoints[index], absPoints[index + 1], box, inset)) return true;
  }
  return false;
}

/** Route a non-containment edge between a container and a nested child around the right wall. */
export function routeNestedBoxes(fromBox, toBox, { outerMargin = 56, headerClearance = 48 } = {}) {
  const childToParent = boxContainsBox(toBox, fromBox);
  const outer = rectOf(childToParent ? toBox : fromBox);
  const inner = rectOf(childToParent ? fromBox : toBox);
  const innerCy = inner.centerY;
  const minOuterY = outer.top + 16;
  const maxOuterY = outer.bottom - 16;
  const abovePreferred = inner.top - 32;
  const belowPreferred = inner.bottom + 32;
  let outerY;
  if (abovePreferred >= outer.top + headerClearance && Math.abs(abovePreferred - innerCy) >= 32) {
    outerY = abovePreferred;
  } else if (abovePreferred >= minOuterY && Math.abs(abovePreferred - innerCy) >= 32) {
    outerY = abovePreferred;
  } else if (belowPreferred <= maxOuterY && Math.abs(belowPreferred - innerCy) >= 32) {
    outerY = belowPreferred;
  } else {
    outerY = Math.abs(minOuterY - innerCy) >= Math.abs(maxOuterY - innerCy) ? minOuterY : maxOuterY;
  }
  const outerX = outer.right + outerMargin;
  const innerPt = [inner.right, innerCy];
  const outerPt = [outer.right, outerY];
  return {
    sourceSide: 'right',
    targetSide: 'right',
    points: childToParent
      ? [innerPt, [outerX, innerCy], [outerX, outerY], outerPt]
      : [outerPt, [outerX, outerY], [outerX, innerCy], innerPt],
  };
}

/** Replace orthogonal 90-degree corners with smooth quadratic fillet arcs. */
export function filletOrthogonalPoints(points, radius = 12, steps = 4) {
  if (!Array.isArray(points) || points.length < 3) return points;
  const out = [points[0]];
  for (let index = 1; index < points.length - 1; index++) {
    const prev = points[index - 1];
    const curr = points[index];
    const next = points[index + 1];
    const v1x = prev[0] - curr[0];
    const v1y = prev[1] - curr[1];
    const v2x = next[0] - curr[0];
    const v2y = next[1] - curr[1];
    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);
    if (len1 === 0 || len2 === 0) continue;
    const u1x = v1x / len1;
    const u1y = v1y / len1;
    const u2x = v2x / len2;
    const u2y = v2y / len2;
    if (Math.abs(u1x * u2y - u1y * u2x) < 1e-6) {
      out.push(curr);
      continue;
    }
    const r = Math.min(radius, len1 / 2, len2 / 2);
    if (r < 2) {
      out.push(curr);
      continue;
    }
    const entry = [curr[0] + u1x * r, curr[1] + u1y * r];
    const exit = [curr[0] + u2x * r, curr[1] + u2y * r];
    for (let step = 0; step <= steps; step++) {
      const t = step / steps;
      const mt = 1 - t;
      out.push([
        mt * mt * entry[0] + 2 * mt * t * curr[0] + t * t * exit[0],
        mt * mt * entry[1] + 2 * mt * t * curr[1] + t * t * exit[1],
      ]);
    }
  }
  out.push(points[points.length - 1]);
  return out;
}

/**
 * Choose an exit/entry point on `box` facing `point` based on actual rectangle
 * separation so explicit-waypoint connectors never start or terminate inside a card.
 */
export function anchorPointForTarget(box, point) {
  const r = rectOf(box);
  const [px, py] = point;
  const outsideRight = px >= r.right ? px - r.right : -1;
  const outsideLeft = px <= r.left ? r.left - px : -1;
  const outsideBottom = py >= r.bottom ? py - r.bottom : -1;
  const outsideTop = py <= r.top ? r.top - py : -1;
  const bestX = Math.max(outsideRight, outsideLeft);
  const bestY = Math.max(outsideBottom, outsideTop);
  if (bestX >= 0 && bestX >= bestY) {
    return outsideRight >= outsideLeft ? [r.right, r.centerY] : [r.left, r.centerY];
  }
  if (bestY >= 0) {
    return outsideBottom >= outsideTop ? [r.centerX, r.bottom] : [r.centerX, r.top];
  }
  const dx = px - r.centerX;
  const dy = py - r.centerY;
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? [r.right, r.centerY] : [r.left, r.centerY];
  return dy >= 0 ? [r.centerX, r.bottom] : [r.centerX, r.top];
}

/**
 * Compute an orthogonal connector between two axis-aligned rectangles using actual
 * non-overlapping separation so terminal segments always leave and enter from outside.
 */
export function routeOrthogonalBetweenBoxes(fromBox, toBox) {
  if (boxContainsBox(toBox, fromBox) || boxContainsBox(fromBox, toBox)) {
    return routeNestedBoxes(fromBox, toBox);
  }
  const from = rectOf(fromBox);
  const to = rectOf(toBox);
  const gapX = to.left >= from.right
    ? to.left - from.right
    : from.left >= to.right ? from.left - to.right : -1;
  const gapY = to.top >= from.bottom
    ? to.top - from.bottom
    : from.top >= to.bottom ? from.top - to.bottom : -1;

  if (gapX > 0 && (gapY <= 0 || gapX >= gapY)) {
    if (to.left >= from.right) {
      const start = [from.right, from.centerY];
      const end = [to.left, to.centerY];
      const midX = (from.right + to.left) / 2;
      return {
        sourceSide: 'right',
        targetSide: 'left',
        points: start[1] === end[1] ? [start, end] : [start, [midX, start[1]], [midX, end[1]], end],
      };
    }
    const start = [from.left, from.centerY];
    const end = [to.right, to.centerY];
    const midX = (to.right + from.left) / 2;
    return {
      sourceSide: 'left',
      targetSide: 'right',
      points: start[1] === end[1] ? [start, end] : [start, [midX, start[1]], [midX, end[1]], end],
    };
  }

  if (gapY > 0) {
    if (to.top >= from.bottom) {
      const start = [from.centerX, from.bottom];
      const end = [to.centerX, to.top];
      const midY = (from.bottom + to.top) / 2;
      return {
        sourceSide: 'bottom',
        targetSide: 'top',
        points: start[0] === end[0] ? [start, end] : [start, [start[0], midY], [end[0], midY], end],
      };
    }
    const start = [from.centerX, from.top];
    const end = [to.centerX, to.bottom];
    const midY = (to.bottom + from.top) / 2;
    return {
      sourceSide: 'top',
      targetSide: 'bottom',
      points: start[0] === end[0] ? [start, end] : [start, [start[0], midY], [end[0], midY], end],
    };
  }

  const margin = 24;
  if (gapX === 0) {
    const outerY = Math.min(from.top, to.top) - margin;
    return {
      sourceSide: 'top',
      targetSide: 'top',
      points: [[from.centerX, from.top], [from.centerX, outerY], [to.centerX, outerY], [to.centerX, to.top]],
    };
  }
  if (gapY === 0) {
    const outerX = Math.max(from.right, to.right) + margin;
    return {
      sourceSide: 'right',
      targetSide: 'right',
      points: [[from.right, from.centerY], [outerX, from.centerY], [outerX, to.centerY], [to.right, to.centerY]],
    };
  }

  const outerTop = Math.min(from.top, to.top) - margin;
  const outerBottom = Math.max(from.bottom, to.bottom) + margin;
  const outerRight = Math.max(from.right, to.right) + margin;
  const outerLeft = Math.min(from.left, to.left) - margin;
  const uncoveredAnchor = (box, other, side) => {
    if (side === 'top' || side === 'bottom') {
      const y = side === 'top' ? box.top : box.bottom;
      if (box.left < other.left) return [Math.min(box.right - 8, (box.left + Math.min(box.right, other.left)) / 2), y];
      if (box.right > other.right) return [Math.max(box.left + 8, (Math.max(box.left, other.right) + box.right) / 2), y];
      return null;
    }
    const x = side === 'left' ? box.left : box.right;
    if (box.top < other.top) return [x, Math.min(box.bottom - 8, (box.top + Math.min(box.bottom, other.top)) / 2)];
    if (box.bottom > other.bottom) return [x, Math.max(box.top + 8, (Math.max(box.top, other.bottom) + box.bottom) / 2)];
    return null;
  };
  const outerPort = (pt, side) => {
    if (side === 'top') return [pt[0], outerTop];
    if (side === 'bottom') return [pt[0], outerBottom];
    if (side === 'right') return [outerRight, pt[1]];
    return [outerLeft, pt[1]];
  };
  const cornerBetween = (a, b, sideA, sideB) => {
    const horiz = new Set(['left', 'right']);
    if (horiz.has(sideA) && !horiz.has(sideB)) return [[a[0], b[1]]];
    if (!horiz.has(sideA) && horiz.has(sideB)) return [[b[0], a[1]]];
    return [];
  };
  const sides = ['top', 'bottom', 'right', 'left'];
  const candidates = [];
  for (const fromSide of sides) {
    const start = uncoveredAnchor(from, to, fromSide);
    if (!start) continue;
    for (const toSide of sides) {
      const end = uncoveredAnchor(to, from, toSide);
      if (!end) continue;
      const pStart = outerPort(start, fromSide);
      const pEnd = outerPort(end, toSide);
      const bridge = fromSide === toSide ? [] : cornerBetween(pStart, pEnd, fromSide, toSide);
      const points = [start, pStart, ...bridge, pEnd, end];
      if (!routeEntersBoxInterior(points, fromBox, 1) && !routeEntersBoxInterior(points, toBox, 1)) {
        candidates.push({ sourceSide: fromSide, targetSide: toSide, points });
      }
    }
  }
  if (candidates.length > 0) return candidates[0];
  return {
    sourceSide: 'top',
    targetSide: 'top',
    points: [[from.centerX, from.top], [from.centerX, outerTop], [to.centerX, outerTop], [to.centerX, to.top]],
  };
}
