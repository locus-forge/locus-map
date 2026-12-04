// Run from a checkout: node examples/compact-tree/map.mjs > tree.map.json
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const root = {
  id: 'garden', label: 'Plan the garden', body: 'Choose a bed and a watering method.',
  children: [
    { id: 'beds', label: 'Beds', via: 'Prepare', body: 'Compare planted areas.', children: [
      { id: 'herbs', label: 'Herbs', via: 'Plant herbs', technology: 'Ready', body: 'Use the sunny bed.',
        details: 'Mint needs a separate pot. Leave the bed edge clear.' },
      { id: 'flowers', label: 'Flowers', via: 'Sow flowers', technology: 'Waiting for warmer nights',
        body: 'Keep a separate row for late seedlings.' },
    ] },
    { id: 'water', label: 'Water', via: 'Supply', children: [
      { id: 'barrel', label: 'Rain barrel', via: 'Collect', technology: 'Ready' },
      { id: 'hose', label: 'Soaker hose', via: 'Distribute', body: 'Use slow watering along the bed.' },
    ] },
  ],
};

export function gardenSource() {
  const nodes = [], relations = [];
  function visit({ children = [], via, ...card }, parentId) {
    nodes.push({ kind: 'component', tag: null, ...card });
    if (parentId) relations.push({ id: parentId + '-' + card.id, from: parentId, to: card.id, label: via });
    for (const child of children) visit(child, card.id);
  }
  visit(root);
  return {
    schemaVersion: 1, id: 'garden-plan', title: 'Plan the garden', profile: 'c4-reference-v1',
    nodes, relations, readingTree: { rootId: root.id, edgeIds: relations.map(e => e.id) },
    layout: { mode: 'auto', direction: 'LR', routing: 'straight' }, page: { legend: false },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  process.stdout.write(JSON.stringify(gardenSource(), null, 2) + '\n');
}
