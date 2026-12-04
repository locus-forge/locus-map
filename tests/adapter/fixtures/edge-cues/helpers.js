import { jsonHash } from '../../../../src/bundle/safety.js';
import { sceneFor } from '../../helpers.js';

// Synthetic policy fixture. It does not claim independently reviewed source truth.
export function baseModel() {
  return {
    schemaVersion: 1, id: 'cue-fixture', title: 'A bounded guarded call', description: 'Synthetic admission fixture.',
    nodes: ['source', 'target'].map(id => ({ id, label: id, body: 'Synthetic component.', kind: 'module', status: 'current', evidence: ['source-code'],
      technical: { presentation: 'explained-v4', type: 'Component', responsibility: 'Handles the synthetic call.' } })),
    edges: [{ id: 'call', from: 'source', to: 'target', label: 'calls', kind: 'call', status: 'current', evidence: ['source-code'], condition: 'The input must be valid and its reviewed source identity must agree.' }],
    layout: { family: 'semantic', direction: 'LR' }, assets: {},
    evidence: { 'source-code': { state: 'available', source: { type: 'document', path: 'source.txt', contentHash: `sha256:${'1'.repeat(64)}` }, freshness: { status: 'unknown' } } },
  };
}

export function catalogFor(model, cues) {
  const entries = {};
  for (const edge of model.edges.filter(edge => edge.condition)) {
    const relation = Object.fromEntries(['from', 'to', 'label', 'kind', 'status', 'order'].filter(key => Object.hasOwn(edge, key)).map(key => [key, edge[key]]));
    const evidencePins = Object.fromEntries(edge.evidence.map(id => {
      const record = model.evidence[id];
      return [id, structuredClone(record.state === 'missing' ? { ...record } : { state: record.state, source: record.source, freshness: record.freshness })];
    }));
    entries[edge.id] = { cue: cues?.[edge.id] ?? 'valid input + reviewed source', condition: edge.condition, relation, evidenceIds: [...edge.evidence], evidencePins,
      ...(edge.evidence.some(id => model.evidence[id].state === 'missing') ? { approvalClass: 'reviewed-gap' } : {}) };
  }
  return { version: 1, mode: 'reviewed-condition-cues', modelId: model.id, reviewId: 'synthetic-review-1', sourcePacketHash: `sha256:${'0'.repeat(64)}`, entries };
}

export async function renewedModel(input = baseModel(), cues) {
  const model = structuredClone(input);
  model.assets ??= {}; model.evidence ??= {};
  model.layout.edgeCues ??= catalogFor(model, cues);
  const { layout, ...semantic } = model;
  const { sourcePacketHash, ...edgeCues } = layout.edgeCues;
  model.layout.edgeCues.sourcePacketHash = await jsonHash({ model: semantic, edgeCues });
  return model;
}

/** Small Node scene double, never evidence of official rendered dimensions. */
export function cueSceneFor(model) {
  const scene = sceneFor(model);
  for (const element of scene.elements) {
    if (element.type !== 'text') continue;
    element.opacity = 100;
    element.strokeColor ??= '#334155';
    if (!element.customData?.locusMap || element.containerId) {
      element.width = Math.max(...element.text.split('\n').map(line => [...line].length)) * element.fontSize * 0.52;
      element.height = element.text.split('\n').length * element.fontSize * 1.25;
    }
  }
  return scene;
}
