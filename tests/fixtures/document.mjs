import { projectView } from '../../src/adapter/chain.js';
import { sceneFor } from '../adapter/helpers.js';
import { minimalScenarioModel } from './authoring/sufficient.mjs';
import { saveChainBundle } from '../../src/bundle/chain.js';

/** Малый договор файла и условного пути; не карта какого-либо проекта. */
export function documentInput() {
  const model = minimalScenarioModel();
  const chain = { schemaVersion: 3, question: 'Как условие выбирает исход?', rootViewId: 'overview',
    views: [{ id: 'overview', title: 'Условие', question: 'Какой исход выбран?', family: 'semantic',
      presentationProfile: model.presentationProfile, maxNodes: model.nodes.length,
      nodeIds: model.nodes.map(node => node.id), edgeIds: model.edges.map(edge => edge.id) }], links: [] };
  return { model, chain, scenes: { overview: sceneFor(projectView(model, chain, 'overview')) }, assets: {} };
}

export const documentText = () => saveChainBundle(documentInput());

export async function styledDocument(input = documentInput(), color = '#ff0000') {
  const changed = structuredClone(input);
  const shape = changed.scenes.overview.elements.find(element => element.type === 'rectangle' && element.customData?.locusMap?.kind === 'node');
  shape.strokeColor = color;
  return saveChainBundle(changed);
}
