import { presentation } from '@locus-forge/locus-draw/scene';
export const {currentCardTemplate,supportedCardPresentation,savedCardTemplate,cardTemplate,contextualCardTemplate}=presentation;
/** Installed scene is the authority. Never infer a template from colors or text. */
export function sceneCardTemplate(scene) {
  const elements = Array.isArray(scene) ? scene : scene?.elements ?? [];
  const markers = new Set(elements.filter(e => e.customData?.locusMap?.kind === 'node'
    && e.customData.locusMap.role === 'shape').map(e => e.customData.locusMapPresentation));
  if (markers.size > 1) throw new Error('A saved scene cannot mix native card presentations.');
  return savedCardTemplate(markers.values().next().value);
}

export function modelCardTemplate(model) {
  return contextualCardTemplate(model, model.schemaVersion === 2 ? savedCardTemplate(model.presentationProfile) : currentCardTemplate());
}
