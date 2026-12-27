import { convertToExcalidrawElements, exportToSvg, getCommonBounds, restore } from '@excalidraw/excalidraw';
import { filterCanvasLegendElements } from './canvasLegend.js';

const MAX_EDGE = 1600;
const PADDING = 32;
const active = scene => scene.elements.filter(element => !element.isDeleted);

function geometry(elements, byId) {
  const bounds = new Map();
  for (const element of elements) {
    const [left, top, right, bottom] = getCommonBounds([element], byId);
    const stroke = 4 + Math.max(0, element.strokeWidth ?? 0) * 2;
    bounds.set(element.id, [left - stroke, top - stroke, right + stroke, bottom + stroke]);
  }
  return bounds;
}

function previewArea(changes, before, after) {
  const ids = new Set();
  for (const change of changes) {
    if (change.id) ids.add(change.id);
    else if (change.action === 'reorder') {
      let start = 0, end = change.from.length;
      while (start < end && change.from[start] === change.to[start]) start++;
      while (start < end && change.from[end - 1] === change.to[end - 1]) end--;
      for (const id of change.from.slice(start, end)) ids.add(id);
    }
  }
  const files = new Set([...Object.keys(before.files), ...Object.keys(after.files)]
    .filter(id => before.files[id]?.dataURL !== after.files[id]?.dataURL));
  if (files.size) {
    for (const element of [...before.elements, ...after.elements]) {
      if (files.has(element.fileId)) ids.add(element.id);
    }
  }
  return {
    ids,
    whole: !ids.size || (before.appState.viewBackgroundColor ?? '#ffffff') !== (after.appState.viewBackgroundColor ?? '#ffffff'),
  };
}

function frameFor(sides, area) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const { bounds } of sides) {
    for (const [id, [x1, y1, x2, y2]] of bounds) {
      if (!area.whole && !area.ids.has(id)) continue;
      left = Math.min(left, x1); top = Math.min(top, y1);
      right = Math.max(right, x2); bottom = Math.max(bottom, y2);
    }
  }
  if (left === Infinity) left = top = right = bottom = 0;
  const x = Math.floor(left) - PADDING, y = Math.floor(top) - PADDING;
  const width = Math.ceil(right) + PADDING - x, height = Math.ceil(bottom) + PADDING - y;
  if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) {
    throw new Error('Drawing bounds are too large to render.');
  }
  const scale = Math.min(1, MAX_EDGE / Math.max(width, height));
  const pixelWidth = Math.min(MAX_EDGE, Math.ceil(width * scale));
  const pixelHeight = Math.min(MAX_EDGE, Math.ceil(height * scale));
  return { bounds: { x, y, width: pixelWidth / scale, height: pixelHeight / scale }, scale, pixelWidth, pixelHeight };
}

function contextElements({ elements, byId, bounds }, frame) {
  const { x, y, width, height } = frame.bounds;
  const included = new Set();
  const queue = [];
  const add = id => {
    if (byId.has(id) && !included.has(id)) {
      included.add(id);
      queue.push(byId.get(id));
    }
  };
  for (const [id, [left, top, right, bottom]] of bounds) {
    if (left <= x + width && right >= x && top <= y + height && bottom >= y) add(id);
  }
  for (const element of queue) {
    add(element.frameId);
    add(element.containerId);
    add(element.startBinding?.elementId);
    add(element.endBinding?.elementId);
    for (const binding of element.boundElements ?? []) {
      if (binding.type === 'text') add(binding.id);
    }
  }
  return elements.filter(element => included.has(element.id));
}

async function decodeImage(url) {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}

async function renderCanvas(side, frame) {
  const canvas = document.createElement('canvas');
  canvas.width = frame.pixelWidth;
  canvas.height = frame.pixelHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('The browser could not create a preview canvas.');
  ctx.fillStyle = side.scene.appState.viewBackgroundColor ?? '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const elements = contextElements(side, frame).map(element => ({ ...element, link: null }));
  if (elements.length) {
    const appState = { exportBackground: false, exportEmbedScene: false, exportWithDarkMode: false,
      frameRendering: { enabled: true, outline: true, name: true, clip: true } };
    const restored = restore({ elements, appState }, null, null).elements;
    const frames = new Set(restored.filter(element => element.type === 'frame' || element.type === 'magicframe').map(element => element.id));
    const roots = restored.filter(element => !frames.has(element.frameId) || frames.has(element.id));
    let [left, top, right, bottom] = getCommonBounds(roots);
    const marker = frames.size && convertToExcalidrawElements([{
      type: 'rectangle', x: right + PADDING, y: bottom + PADDING, width: 1, height: 1,
      strokeColor: 'transparent', backgroundColor: 'transparent', opacity: 0,
    }])[0];

    const files = Object.create(null);
    for (const { type, fileId } of restored) {
      if (type !== 'image' || Object.hasOwn(files, fileId)) continue;
      const file = side.scene.files[fileId];
      if (!file?.dataURL?.startsWith('data:image/')) throw new Error('A preview image has no portable image data.');
      await decodeImage(file.dataURL);
      files[fileId] = file;
    }
    const svg = await exportToSvg({ elements: marker ? [...restored, marker] : restored, files, appState, exportPadding: 0 });
    if (marker) {
      // Excalidraw adds frame titles above the scene during export. The invisible
      // lower-right marker makes the export origin recoverable from its SVG size.
      const [, , width, height] = svg.getAttribute('viewBox').split(/\s+/).map(Number);
      left = marker.x + marker.width - width;
      top = marker.y + marker.height - height;
    }
    // Crop the official vector output before rasterizing. A large frame crossing
    // the crop must not force a large temporary canvas or reduce its scale.
    const { x, y, width, height } = frame.bounds;
    svg.setAttribute('viewBox', [x - left, y - top, width, height].join(' '));
    svg.setAttribute('width', String(canvas.width));
    svg.setAttribute('height', String(canvas.height));
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
    try { ctx.drawImage(await decodeImage(url), 0, 0); }
    finally { URL.revokeObjectURL(url); }
  }
  return canvas;
}

async function previewDataUrl(side, frame) {
  const png = (await renderCanvas(side, frame)).toDataURL('image/png');
  if (!png.startsWith('data:image/png;base64,')) throw new Error('The browser could not encode a PNG preview.');
  return png;
}

function previewSide(scene) {
  const elements = active(scene);
  const byId = new Map(elements.map(element => [element.id, element]));
  return { scene, elements, byId, bounds: geometry(elements, byId) };
}

export async function renderDraftPng(scene, model) {
  const side = previewSide(model ? { ...scene, elements: filterCanvasLegendElements(model, scene.elements) } : scene);
  const canvas = await renderCanvas(side, frameFor([side], { whole: true }));
  return new Promise((resolve, reject) => canvas.toBlob(blob => {
    if (blob) resolve(blob);
    else reject(new Error('The browser could not encode the draft PNG.'));
  }, 'image/png'));
}

export async function renderEditHandoffPreview({ before, after, changes }) {
  try {
    const sides = [before, after].map(previewSide);
    const area = previewArea(changes, before, after);
    const frame = frameFor(sides, area);
    return { ...frame, area: area.whole ? 'whole-scene' : 'changed-area',
      before: await previewDataUrl(sides[0], frame), after: await previewDataUrl(sides[1], frame) };
  } catch (error) {
    return { error: error.message };
  }
}
