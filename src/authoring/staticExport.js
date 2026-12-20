const active = element => element && !element.isDeleted;

/** Reserve a separate strip below an unframed Excalidraw export, also for offline measurement. */
export function captionFrame(widthPx, heightPx) {
  const fontSize = Math.max(16, Math.min(32, Math.ceil(Math.max(widthPx, heightPx) / 96)));
  const footerHeight = 2 * fontSize + 12;
  return { widthPx: Math.max(widthPx, 26 * fontSize), heightPx: heightPx + footerHeight, footerHeight, fontSize };
}

/** Keep the delivery choice explicit in the production client. */
export function selectDeliveryScene(sourceScene, exportScene, staticDelivery) {
  if (!staticDelivery) return sourceScene;
  if (!exportScene) throw Object.assign(new Error('Static delivery requires its export scene P.'), { code: 'STATIC_EXPORT_SCENE' });
  return exportScene;
}

const rotate = ([x, y], [cx, cy], angle) => [
  (x - cx) * Math.cos(angle) - (y - cy) * Math.sin(angle) + cx,
  (x - cx) * Math.sin(angle) + (y - cy) * Math.cos(angle) + cy,
];

function elementBounds(element) {
  const angle = element.angle || 0;
  if (Array.isArray(element.points) && element.points.length) {
    const localX = element.points.map(point => point[0]);
    const localY = element.points.map(point => point[1]);
    const center = [element.x + (Math.min(...localX) + Math.max(...localX)) / 2,
      element.y + (Math.min(...localY) + Math.max(...localY)) / 2];
    const points = element.points.map(point => rotate([element.x + point[0], element.y + point[1]], center, angle));
    const xs = points.map(point => point[0]);
    const ys = points.map(point => point[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }
  const center = [element.x + element.width / 2, element.y + element.height / 2];
  if (element.type === 'ellipse') {
    const halfWidth = element.width / 2, halfHeight = element.height / 2;
    const width = Math.hypot(halfWidth * Math.cos(angle), halfHeight * Math.sin(angle));
    const height = Math.hypot(halfHeight * Math.cos(angle), halfWidth * Math.sin(angle));
    return [center[0] - width, center[1] - height, center[0] + width, center[1] + height];
  }
  const points = element.type === 'diamond'
    ? [[center[0], element.y], [element.x + element.width, center[1]], [center[0], element.y + element.height], [element.x, center[1]]]
    : [[element.x, element.y], [element.x + element.width, element.y],
      [element.x + element.width, element.y + element.height], [element.x, element.y + element.height]];
  const rotated = points.map(point => rotate(point, center, angle));
  return [Math.min(...rotated.map(point => point[0])), Math.min(...rotated.map(point => point[1])),
    Math.max(...rotated.map(point => point[0])), Math.max(...rotated.map(point => point[1]))];
}

/** Apply Excalidraw's export padding, scale, and truncation to admitted P bounds.
 * The browser supplies public getCommonBounds; offline verification recomputes
 * those bounds for the admitted native primitives saved in P. */
export function staticExportGeometry(elements, { padding, scale }, commonBounds) {
  const activeElements = elements.filter(active);
  const bounds = commonBounds ?? activeElements.map(elementBounds).reduce((result, value) => [
    Math.min(result[0], value[0]), Math.min(result[1], value[1]),
    Math.max(result[2], value[2]), Math.max(result[3], value[3]),
  ], [Infinity, Infinity, -Infinity, -Infinity]);
  if (!activeElements.length || !Array.isArray(bounds) || bounds.length !== 4
      || !Number.isFinite(padding) || padding < 0 || !Number.isFinite(scale) || scale <= 0
      || bounds.some(value => !Number.isFinite(value))) {
    throw Object.assign(new Error('Static export geometry requires finite nonempty elements, padding, and scale.'), { code: 'STATIC_EXPORT_GEOMETRY' });
  }
  const [minX, minY, maxX, maxY] = bounds;
  return {
    bounds: { minX, minY, maxX, maxY },
    widthPx: Math.trunc((maxX - minX + padding * 2) * scale),
    heightPx: Math.trunc((maxY - minY + padding * 2) * scale),
  };
}
