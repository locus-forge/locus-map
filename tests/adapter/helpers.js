import { createSceneSkeleton } from '../../src/adapter/index.js';
import { layoutEngines } from '../setup.mjs';

/** A deterministic test double for pure drift/bundle tests, NOT a renderer.
 * Browser tests separately exercise the real official conversion. */
export function sceneFor(model, options = {}) {
  const elements = [];
  for (const skeleton of createSceneSkeleton(model, layoutEngines, options)) {
    const { label, start, end, ...shape } = skeleton;
    const point = shape.points?.at(-1);
    const element = { angle: 0, width: Math.abs(point?.[0] || 0), height: Math.abs(point?.[1] || 0), version: 1, versionNonce: 1, updated: 1, isDeleted: false, boundElements: [], groupIds: [], frameId: null, roundness: null, link: null, locked: false, ...shape };
    if (start) element.startBinding = { elementId: start.id, focus: 0, gap: 1 };
    if (end) element.endBinding = { elementId: end.id, focus: 0, gap: 1 };
    if (element.type === 'text') {
      const tier = element.customData?.locusMap?.kind === 'node';
      const page = element.customData?.locusMap?.kind === 'page';
      const groupedRelationLabel = element.customData?.locusMap?.kind === 'edge' && element.customData.locusMap.role === 'label' && element.containerId == null;
      // Bounded estimates for ownership regressions, never renderer metrics.
      // Official centered text interprets skeleton x as the horizontal center.
      const width = tier || page || groupedRelationLabel || element.id.startsWith('lm:area:') ? element.width || Math.max(...element.text.split('\n').map(line => [...line].length)) * element.fontSize * 0.6 : 600;
      Object.assign(element, { x: element.x, width, height: element.text.split('\n').length * element.fontSize * 1.25, originalText: element.originalText ?? element.text, containerId: null, boundElements: null });
    }
    elements.push(element);
    if (label) {
      element.boundElements.push({ id: label.id, type: 'text' });
      elements.push({ ...label, type: 'text', x: element.x + 10, y: element.y + 10, width: 100, height: 25,
        angle: 0, isDeleted: false, containerId: element.id, originalText: label.originalText ?? label.text,
        groupIds: [], frameId: null, boundElements: null });
    }
  }
  const byId = new Map(elements.map(element => [element.id, element]));
  for (const element of elements.filter(element => element.type === 'arrow' && element.startBinding && element.endBinding)) {
    for (const binding of [element.startBinding, element.endBinding]) {
      const endpoint = byId.get(binding.elementId);
      if (!endpoint.boundElements.some(bound => bound.id === element.id)) endpoint.boundElements.push({ id: element.id, type: 'arrow' });
    }
  }
  return { type: 'excalidraw', version: 2, source: 'locus-map', elements, appState: { exportEmbedScene: false, viewBackgroundColor: '#ffffff' }, files: {} };
}
