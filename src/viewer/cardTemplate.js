const shapes = new Set(['rectangle', 'ellipse', 'diamond']);
const fields = [
  'type', 'x', 'y', 'width', 'height', 'angle', 'strokeColor', 'backgroundColor',
  'fillStyle', 'strokeWidth', 'strokeStyle', 'roughness', 'opacity', 'roundness',
  'points', 'fontSize', 'fontFamily', 'lineHeight', 'textAlign', 'verticalAlign',
];

// Project only visual properties of admitted card parts. Never copy the scene
// object wholesale: it can contain source IDs, editor bindings and private text.
function appearance(element) {
  return Object.fromEntries(fields.filter(key => element[key] !== undefined).map(key => [key, structuredClone(element[key])]));
}

export function sameCardTemplate(item, template) {
  return item.id.startsWith('card-template-') && item.elements.length === template.elements.length
    && item.elements.every((part, i) => part.text === template.elements[i].text
      && JSON.stringify(appearance(part)) === JSON.stringify(appearance(template.elements[i])));
}

export function cardTemplate(elements, nodeId) {
  const parts = elements.filter(e => {
    const mapping = e.customData?.locusMap;
    return !e.isDeleted && mapping?.kind === 'node' && mapping.semanticId === nodeId;
  });
  const frame = parts.find(e => e.customData.locusMap.role === 'shape');
  if (!frame || !shapes.has(frame.type) || !parts.every(e => shapes.has(e.type) || e.type === 'text' || e.type === 'line')) return null;

  const texts = parts.filter(e => e.type === 'text');
  const title = texts.reduce((best, part) => !best || part.fontSize > best.fontSize ? part : best, null);
  const group = crypto.randomUUID();
  const created = Date.now();
  // Ignore floating-point residue from translating a whole group.
  const relative = (value, origin) => Math.round((value - origin) * 1e6) / 1e6;
  const copies = parts.map(part => {
    const visual = appearance(part);
    if (part.type === 'text') {
      const field = part === title ? 'Title' : part.y < title.y ? 'Tag' : 'Text';
      visual.text = visual.originalText = part.width < part.fontSize * 3 ? '…' : field;
      visual.height = part.fontSize * (part.lineHeight ?? 1.25);
      visual.autoResize = false;
      visual.containerId = null;
    }
    return {
      ...visual, x: relative(part.x, frame.x), y: relative(part.y, frame.y),
      id: crypto.randomUUID(), groupIds: [group], boundElements: [], frameId: null,
      locked: false, isDeleted: false, link: null, version: 1, updated: created,
      seed: crypto.getRandomValues(new Uint32Array(1))[0] >>> 1,
      versionNonce: crypto.getRandomValues(new Uint32Array(1))[0] >>> 1,
    };
  });
  return { id: 'card-template-' + crypto.randomUUID(), name: 'Card template', status: 'unpublished', created, elements: copies };
}
