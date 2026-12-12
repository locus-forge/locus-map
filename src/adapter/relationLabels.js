import { edgeLabel } from './identity.js';
import { C4_REFERENCE_PROFILE,isDiagramPresentationProfile,relationPresentation,usesSequenceCards } from '../contract/diagramPresentation.js';
import { reconcileLabelGeometry,diagramRoute as route,relationLabelGeometry as labelGeometry,selectRelationPair as select } from '@locus-forge/locus-draw/geometry';
import { toDrawInput,presentationInput,decodeDrawSnapshot,applyDrawGeometry } from './drawProjection.js';
export { anchoredLabelBox,distanceBoxToPolyline,edgeGroupId } from '@locus-forge/locus-draw/geometry';
export { admitDiagramRepairGeometry,reconcileMapPresentation as reconcileDiagramEndpoints,reconcileMapPresentation as reconcileDiagramBindings } from './editGeometry.js';
export function relationLabelText(model, edge) {
  if (!isDiagramPresentationProfile(model.presentationProfile)) return null;
  const choice = relationPresentation(model, edge.id);
  if (!choice.display) return '';
  if (usesSequenceCards(model)) return edgeLabel(edge, 'sequence');
  const technology = edge.technology
    ? model.presentationProfile === C4_REFERENCE_PROFILE ? `[${edge.technology}]` : edge.technology
    : '';
  return [edge.label, technology].filter(Boolean).join('\n');
}


export const diagramRoute=(model,...args)=>route(presentationInput(model),...args);
export const relationLabelGeometry=(model,edge,...args)=>labelGeometry(presentationInput(model),{...edge,displayText:relationLabelText(model,edge)},...args);
export const selectRelationPair=(model,edge,...args)=>select(presentationInput(model),{...edge,displayText:relationLabelText(model,edge)},...args);
export const reanchorDiagramLabels=(elements,update)=>applyDrawGeometry(elements,reconcileLabelGeometry(null,decodeDrawSnapshot(null,elements).snapshot),update);
export const reconcileDiagramLabels=(previous,elements,update)=>applyDrawGeometry(elements,reconcileLabelGeometry(decodeDrawSnapshot(null,previous).snapshot,decodeDrawSnapshot(null,elements).snapshot),update);
