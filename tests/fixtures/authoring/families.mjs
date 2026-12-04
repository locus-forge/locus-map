import { readFileSync } from 'node:fs';
import { buildAcceptedPacket, fixtureRevision } from '../../research/fixtures.mjs';

export const familyContract = JSON.parse(readFileSync(new URL('../../../skills/locus-map-research/references/stages.json', import.meta.url), 'utf8'));
export const familyRevision = fixtureRevision;
export const familyPacket = family => buildAcceptedPacket(familyContract, familyRevision, { family });

export function familyLayout(family, nodeIds) {
  return { ...(family === 'component' ? { direction: 'LR' } : {}),
    nodeHints: Object.fromEntries(nodeIds.map((id, index) => [id, { lane: index < 2 ? 1 : 0, order: nodeIds.length - index }])) };
}

/** Deterministic R0–R7 fixture, never evidence of a live research/model run. */
export function declareFamily(map, family, rootLayout) {
  const packet = familyPacket(family).projection;
  map.diagram({ id: `${family}-authoring`, title: `${family} authoring`, rootViewId: packet.views[0].id });
  for (const { sourceIds, ...node } of packet.components) map.node({ ...node, evidence: sourceIds });
  for (const { action, sourceIds, ...edge } of packet.relations) map.edge({ ...edge, label: action, evidence: sourceIds });
  for (const claim of packet.claims) map.claim(claim);
  for (const [index, { level, readingOrder, placementIntent, ...view }] of packet.views.entries()) {
    map.view({ ...view, layout: index === 0 && rootLayout !== undefined ? rootLayout : familyLayout(family, view.nodeIds) });
  }
  for (const link of packet.links) map.link(link);
}
