import { projectReadingMaterials } from '../contract/readingMaterials.js';

/** Build the canonical-model projection shared by chain admission and rendering. */
export function projectedModel(model, view) {
  const nodeIds = new Set(view.nodeIds);
  const edgeIds = new Set(view.edgeIds);
  const nodes = model.nodes.filter(node => nodeIds.has(node.id));
  const edges = model.edges.filter(edge => edgeIds.has(edge.id));
  const evidenceIds = new Set([...nodes, ...edges].flatMap(item => item.evidence));
  const assetIds = new Set(nodes.map(node => node.imageRef).filter(Boolean));
  const reading = projectReadingMaterials(model.reading, [...nodes, ...edges], assetIds);
  const { question: _question, ...page } = view.page ?? {};
  return {
    schemaVersion: model.schemaVersion,
    ...(model.schemaVersion === 2 ? { presentationProfile: view.presentationProfile } : {}),
    id: view.id,
    title: view.title,
    ...(view.question === undefined ? {} : { description: view.question }),
    ...(view.page === undefined ? {} : { page: { ...page, title: view.title,
      ...(view.question === undefined ? {} : { question: view.question }) } }),
    nodes,
    edges,
    ...(model.plantuml && { plantuml: model.plantuml }),
    ...(reading && { reading }),
    layout: { ...(view.layout || {}), family: view.family },
    assets: Object.fromEntries(Object.entries(model.assets).filter(([id]) => assetIds.has(id))),
    evidence: Object.fromEntries(Object.entries(model.evidence).filter(([id]) => evidenceIds.has(id))),
  };
}
