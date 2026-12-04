import { hasEdgeCues, requireCueAdmission, resolveEdgeAuthoredText, matchesCueReflow } from './edgeCues.js';
import { edgeLabel, semanticElementId } from './identity.js';
import { legacyCe6cadaOriginalText } from './presentation.js';
import { segmentEntersBox, segmentTouchesBox } from './routeGeometry.js';
import { isDiagramPresentationProfile } from '../contract/diagramPresentation.js';
import { nativeTextWidth } from './cards/text.js';

import {inspectSceneLayout,boundTextBox,firstPointY,containsBox,supportedArrow,absolutePoints,distanceToPath} from '@locus-forge/locus-draw/geometry';
import {decodeDrawSnapshot} from './drawProjection.js';
export {boundTextBox,firstPointY,containsBox};
export function inspectLayout(scene,options) {
  if(!Array.isArray(scene) && !Array.isArray(scene?.elements))throw new TypeError('Expected converted scene elements.');
  return inspectSceneLayout(decodeDrawSnapshot(null,scene).snapshot,options);
}
const opaqueStroke = element => element.opacity === 100 && typeof element.strokeColor === 'string'
  && /^#(?:[a-f0-9]{3}|[a-f0-9]{6}|[a-f0-9]{3}f|[a-f0-9]{6}ff)$/iu.test(element.strokeColor);

/** Guarded cue certification. Scene-only clearance never certifies admission. */
export function inspectCueLayout(model, scene) {
  requireCueAdmission(model);
  if (!hasEdgeCues(model)) throw new TypeError('inspectCueLayout requires a reviewed cue-mode model.');
  const elements = Array.isArray(scene) ? scene : scene?.elements;
  const diagnostics = [], associations = [];
  const report = (code, id, message) => diagnostics.push({ code, path: `$.elements[${JSON.stringify(id)}]`, message });
  if (!Array.isArray(elements)) return { valid: false, complete: false, diagnostics: [{ code: 'INVALID_SCENE', path: '$.elements', message: 'Expected scene elements.' }], associations };
  if (elements.some(element => !element || typeof element !== 'object')) return { valid: false, complete: false, diagnostics: [{ code: 'INVALID_SCENE', path: '$.elements', message: 'Every cue scene element must be an object.' }], associations };
  const byId = new Map(elements.map(element => [element.id, element]));
  const arrows = elements.filter(element => element.type === 'arrow' && !element.isDeleted);
  let comparisons = 0, limited = false;
  for (const edge of model.edges.filter(edge => edge.condition)) {
    const id = semanticElementId('edge', edge.id), labelId = semanticElementId('edge', edge.id, 'label');
    const arrow = byId.get(id), label = byId.get(labelId);
    for (const [element, role] of [[arrow, 'arrow'], [label, 'label']]) {
      const mapping = element?.customData?.locusMap;
      if (!mapping || mapping.modelId !== model.id || mapping.semanticId !== edge.id || mapping.kind !== 'edge' || mapping.role !== role) report('CUE_IDENTITY_CHANGED', element?.id ?? labelId, 'The reviewed cue and arrow must retain their canonical edge identity.');
    }
    if (!arrow || arrow.isDeleted || !label || label.isDeleted || !opaqueStroke(label) || !opaqueStroke(arrow)
      || label.containerId !== id || arrow.boundElements?.filter(item => item.type === 'text').length !== 1
      || !arrow.boundElements?.some(item => item.type === 'text' && item.id === labelId)) {
      report('CUE_BINDING_INVALID', labelId, 'A reviewed cue must be active, fully visible and reciprocally bound to its canonical arrow.'); continue;
    }
    const expected = resolveEdgeAuthoredText(model, edge);
    const legacyEdge = { ...edge, condition: model.layout.edgeCues.entries[edge.id]?.cue ?? edge.condition };
    const legacyOriginalText = legacyCe6cadaOriginalText(
      edgeLabel(legacyEdge, model.layout.family), model.layout.family === 'sequence' ? 42 : 28,
    );
    if ((label.originalText !== expected && label.originalText !== legacyOriginalText)
      || !matchesCueReflow(model, edge, label.text)) {
      report('CUE_TEXT_CHANGED', labelId, 'Canvas cue differs from the reviewed final display; only native line wrapping may vary.');
    }
    const box = boundTextBox(label, arrow);
    if (!box || !Number.isFinite(label.fontSize) || arrows.some(other => !supportedArrow(other))) {
      report('CUE_GEOMETRY_UNSUPPORTED', labelId, 'Cue association needs unrotated active text and finite nonrounded nonelbow polylines with 2–18 points.'); continue;
    }
    const center = [box.x + box.width / 2, box.y + box.height / 2];
    const ownDistance = distanceToPath(center, absolutePoints(arrow));
    const foreignDistances = [];
    for (const other of arrows) {
      if (other.id === id) continue;
      if (++comparisons > 250_000) { limited = true; break; }
      foreignDistances.push(distanceToPath(center, absolutePoints(other)));
    }
    const foreignDistance = Math.min(Infinity, ...foreignDistances);
    associations.push({ edgeId: edge.id, labelId, box, ownDistance, foreignDistance: Number.isFinite(foreignDistance) ? foreignDistance : null });
    if (ownDistance > Math.max(16, 0.75 * label.fontSize) || foreignDistance <= ownDistance + 2) report('CUE_ASSOCIATION_AMBIGUOUS', labelId, 'The cue is outside its own relation corridor or too close to a foreign arrow.');
  }
  const clearance = inspectLayout(elements);
  if (!clearance.complete) report('CUE_DIAGNOSTIC_INCOMPLETE', null, 'Unsupported geometry or the diagnostic budget prevents cue certification.');
  for (const key of ['edgeNodeIntersections', 'edgeTextIntersections', 'nodeOverlaps', 'textOverlaps', 'textNodeOverlaps']) {
    if (clearance.counts[key]) report('CUE_CLEARANCE_FAILED', null, `${key}: ${clearance.counts[key]}.`);
  }
  let foreignTextNodeIntersections = 0;
  const nodes = elements.filter(element => !element.isDeleted && element.customData?.locusMap?.kind === 'node' && element.customData.locusMap.role === 'shape');
  for (const text of elements.filter(element => !element.isDeleted && element.type === 'text')) {
    const box = text.containerId && byId.get(text.containerId)?.type === 'arrow' ? boundTextBox(text, byId.get(text.containerId)) : text;
    if (!box) continue;
    for (const node of nodes) {
      if (++comparisons > 250_000) { limited = true; break; }
      if (text.customData?.locusMap?.kind === 'node' && text.customData.locusMap.semanticId === node.customData.locusMap.semanticId) continue;
      if (box.x < node.x + node.width && node.x < box.x + box.width && box.y < node.y + node.height && node.y < box.y + box.height) foreignTextNodeIntersections++;
    }
    if (limited) break;
  }
  if (limited) report('CUE_DIAGNOSTIC_INCOMPLETE', null, 'Cue association exceeded its comparison budget.');
  if (foreignTextNodeIntersections) report('CUE_CLEARANCE_FAILED', null, `foreignTextNodeIntersections: ${foreignTextNodeIntersections}.`);
  return { valid: diagnostics.length === 0, complete: clearance.complete && !limited && !diagnostics.some(item => item.code === 'CUE_GEOMETRY_UNSUPPORTED'), diagnostics, associations, clearance, foreignTextNodeIntersections };
}
