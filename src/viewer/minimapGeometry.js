const aspect = 1.5;

/** Both the drawing and all visible empty canvas use this same scene-space frame. */
export function minimapFrame([left, top, right, bottom], viewport) {
  left = Math.min(left, viewport.x);
  top = Math.min(top, viewport.y);
  right = Math.max(right, viewport.x + viewport.width);
  bottom = Math.max(bottom, viewport.y + viewport.height);
  const width = 1.08 * Math.max(1, right - left, (bottom - top) * aspect);
  const height = width / aspect;
  return { left: (left + right - width) / 2, top: (top + bottom - height) / 2, width, height };
}

export function minimapRect([left, top, right, bottom], frame) {
  return {
    left: (left - frame.left) / frame.width * 100 + '%',
    top: (top - frame.top) / frame.height * 100 + '%',
    width: (right - left) / frame.width * 100 + '%',
    height: (bottom - top) / frame.height * 100 + '%',
  };
}
