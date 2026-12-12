import { compileDiagramSource, validateDiagramSource } from './diagramSource.js';
import { projectView } from '../adapter/chain.js';
import { modelCardTemplate } from '../adapter/cards/template.js';
import { nativeCardLayout } from '../adapter/nativePresentation.js';
import { taskCardStatus } from '../adapter/cards/taskStatus.js';
import { buildDrawScene } from '../adapter/skeleton.js';

export function compileSourceView(source) {
  const { model, chain } = compileDiagramSource(validateDiagramSource(source));
  return projectView(model, chain, chain.rootViewId);
}

// Available to a project author that wants to place native cards explicitly.
export const sourcePrimitives = {
  cardText: Object.freeze({ title: 21, body: 18, metadata: 14, caption: 16 }),
  taskCardStatus,
  measureCards(source) {
    const model = compileSourceView(source);
    const template = modelCardTemplate(model);
    return new Map(model.nodes.map(node => [node.id, nativeCardLayout(node, {}, undefined, { template })]));
  },
  checkGeometry(source) { buildDrawScene(compileSourceView(source)); },
};
