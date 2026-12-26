import { compileDiagramSource, validateDiagramSource } from './diagramSource.js';
import { projectView } from '../adapter/chain.js';
import { modelCardTemplate } from '../adapter/cards/template.js';
import { nativeCardLayout } from '../adapter/nativePresentation.js';
import { taskCardStatus } from '../adapter/cards/taskStatus.js';
import { buildDrawScene } from '../adapter/skeleton.js';
import {
  C4_REFERENCE_PALETTE,
  c4Arrow,
  c4Boundary,
  c4Component,
  c4External,
  c4Person,
  c4Store,
  createC4SceneHelpers,
} from './c4ScenePrimitives.js';
import { MIND_MAP_TONES, mindMap } from './mindMapPrimitive.js';

export function compileSourceView(source) {
  const { model, chain } = compileDiagramSource(validateDiagramSource(source));
  return projectView(model, chain, chain.rootViewId);
}

// Available to a project author that wants to place native cards explicitly.
export const sourcePrimitives = {
  cardText: Object.freeze({ title: 21, body: 18, metadata: 14, caption: 16 }),
  taskCardStatus,
  mindMap,
  MIND_MAP_TONES,
  measureCards(source) {
    const model = compileSourceView(source);
    const template = modelCardTemplate(model);
    return new Map(model.nodes.map(node => [node.id, nativeCardLayout(node, {}, undefined, { template })]));
  },
  checkGeometry(source) { buildDrawScene(compileSourceView(source)); },
  c4: Object.freeze({
    C4_REFERENCE_PALETTE,
    createC4SceneHelpers,
    c4Person,
    c4Store,
    c4Component,
    c4External,
    c4Boundary,
    c4Arrow,
  }),
};
