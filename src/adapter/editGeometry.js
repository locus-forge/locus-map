import {
  boundTextBox,
  edgeGroupId,
  reconcilePresentation,
  inspectRepairDirection,
} from '@locus-forge/locus-draw/geometry';
import {
  toDrawInput,
  decodeDrawSnapshot,
  applyDrawGeometry,
} from './drawProjection.js';
import { areaSceneParts, areaStyle } from './areas.js';
import {
  canonicalGuidePolicy,
  inspectPortableUnmappedElement,
} from './annotationPolicy.js';
import { usesSequenceCards } from '../contract/diagramPresentation.js';
import { isDrawSceneProfile } from '../contract/presentationProfile.js';
import { isPageLegendElement, modelWithoutPageLegend, protectedSceneParts, sceneCardHatches } from './page.js';
import { nodeGroupId } from './presentation.js';

const hasPageLegend = (model, previous, elements) => previous.some(element => isPageLegendElement(model, element))
  || elements.some(element => isPageLegendElement(model, element));

// Route provenance and label placement can be restored by native Undo. Text,
// semantic identity and all other custom data remain strict gesture boundaries.
function identityCustomData(element) {
  const mapping = element.customData?.locusMap;
  if (element.type !== 'arrow' || mapping?.kind !== 'edge' || mapping.role !== 'arrow') return element.customData;
  const {locusMapAutoRoute, locusMapLabelAnchor, ...identity} = element.customData;
  return identity;
}

/** Map admits identity/content before allowing Draw to repair a geometric gesture. */
export function admitDiagramRepairGeometry(model, previous, elements, options = {}) {
  // Card routing would snap sequence messages to the headers instead of their
  // lifelines. Preserve the native edit and let semantic admission check it.
  if (isDrawSceneProfile(model?.presentationProfile) || usesSequenceCards(model)) return false;
  if (!Array.isArray(previous) || !Array.isArray(elements)) return false;
  const includePageLegend = hasPageLegend(model, previous, elements);
  const pageModel = includePageLegend ? model : modelWithoutPageLegend(model);
  const protectedParts = protectedSceneParts(pageModel, sceneCardHatches(previous, model.presentationProfile)),
    areaParts = areaSceneParts(model),
    guidePolicy = canonicalGuidePolicy(model, elements),
    currentById = new Map(elements.map((element) => [element.id, element]));
  if (!guidePolicy) return false;
  const annotationPolicy = {
      guideElements: guidePolicy.elements,
      guideGroupIds: guidePolicy.groupIds,
      guideWidth: guidePolicy.guideWidth,
      template: guidePolicy.template,
      actualElements: currentById,
      areaParts,
      protectedParts,
      partStyles: new Map(
        [...areaParts]
          .filter(([, part]) => part.mapped && part.role === 'area-shape')
          .map(([id, part]) => [id, areaStyle(model, part.area)]),
      ),
      nodeGroups: new Map(
        model.nodes.map((node) => [nodeGroupId(node), node.id]),
      ),
      edgeGroups: new Map(
        model.edges.map((edge) => [edgeGroupId(edge), edge.id]),
      ),
    },
    old = new Map(previous.map((element) => [element.id, element]));
  for (const id of new Set([
    ...guidePolicy.elementIds,
    ...areaParts.keys(),
    ...protectedParts.keys(),
  ])) {
    if (!currentById.has(id) || currentById.get(id).isDeleted) return false;
  }
  for (const element of elements) {
    const before = old.get(element.id),
      mapping = element.customData?.locusMap,
      beforeMapping = before?.customData?.locusMap,
      policy = inspectPortableUnmappedElement(
        model,
        element,
        annotationPolicy,
      );
    if (!policy.commonAccepted || policy.handled && !policy.accepted)
      return false;
    if (!mapping && !beforeMapping) continue;
    if (!before || element.isDeleted || before.isDeleted) return false;
    for (const key of [
      'type',
      'text',
      'originalText',
      'fontSize',
      'fontFamily',
      'lineHeight',
      'groupIds',
      'customData',
      'angle',
    ]) {
      if (JSON.stringify(key === 'customData' ? identityCustomData(element) : element[key])
        !== JSON.stringify(key === 'customData' ? identityCustomData(before) : before[key]))
        return false;
    }
  }
  const prior = decodeDrawSnapshot(model, previous, protectedParts),
    current = decodeDrawSnapshot(model, elements, protectedParts);
  if (prior.diagnostics.length || current.diagnostics.length) return false;
  return inspectRepairDirection(
    toDrawInput(model, { includePageLegend }),
    prior.snapshot,
    current.snapshot,
    options,
  );
}

export function reconcileMapPresentation(model, previous, elements, update, options = {}) {
  if (!admitDiagramRepairGeometry(model, previous, elements, options)) return elements;
  const includePageLegend = hasPageLegend(model, previous, elements);
  const pageModel = includePageLegend ? model : modelWithoutPageLegend(model);
  const parts = protectedSceneParts(pageModel, sceneCardHatches(previous, model.presentationProfile)),
    prior = decodeDrawSnapshot(model, previous, parts),
    current = decodeDrawSnapshot(model, elements, parts);
  const result = reconcilePresentation(
    toDrawInput(model, { includePageLegend }),
    prior.snapshot,
    current.snapshot,
    options,
  );
  return applyDrawGeometry(elements, result, update);
}

// The editor slides ordinary arrow ends along the outline when either card moves.
// For Draw's fixed inside ports, translate the previous tips with their own cards.
// Keep the editor's intermediate points, manual edits and native elbow routing.
export function followDrawPorts(source, previous, elements, update) {
  const ends = ['startBinding', 'endBinding'];
  const before = new Map(previous.map(element => [element.id, element]));
  const current = new Map(elements.map(element => [element.id, element]));
  const changes = new Map();
  for (const binding of source) {
    if (binding.type !== 'arrow' || !ends.some(field => binding[field]?.mode === 'inside')) continue;
    const arrow = current.get(binding.id), old = before.get(binding.id);
    if (!arrow || !old || arrow.isDeleted || old.isDeleted || arrow.elbowed || arrow.angle || old.angle
      || arrow.type !== 'arrow' || old.type !== 'arrow'
      || !(arrow.points?.length >= 2 && old.points?.length >= 2)) continue;
    let moved = false;
    const tips = ends.map((field, end) => {
      const id = binding[field]?.elementId;
      if (!id || arrow[field]?.elementId !== id || old[field]?.elementId !== id) return null;
      const card = current.get(id), prior = before.get(id);
      if (!card || !prior || card.isDeleted || prior.isDeleted || card.angle !== prior.angle
        || card.width !== prior.width || card.height !== prior.height) return null;
      const dx = card.x - prior.x, dy = card.y - prior.y;
      // The opposite card can make a stationary inside port slide even
      // when the moving end uses orbit, skip or a legacy binding.
      if (dx || dy) moved = true;
      if (binding[field].mode !== 'inside') return null;
      const [x, y] = end ? old.points.at(-1) : old.points[0];
      return [old.x + x + dx, old.y + y + dy];
    });
    if (!moved || !tips.some(Boolean)) continue;
    const points = arrow.points.map(([x, y]) => [arrow.x + x, arrow.y + y]);
    if (tips[0]) points[0] = tips[0];
    if (tips[1]) points[points.length - 1] = tips[1];
    const [x, y] = points[0];
    const xs = points.map(point => point[0]), ys = points.map(point => point[1]);
    const next = update(arrow, {
      x, y, points: points.map(([px, py]) => [px - x, py - y]),
      width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys),
    });
    changes.set(arrow.id, next);
    const label = current.get(arrow.boundElements?.find(ref => ref.type === 'text')?.id);
    const box = !label?.isDeleted && label?.containerId === arrow.id && boundTextBox(label, next);
    if (box) changes.set(label.id, update(label, box));
  }
  return changes.size ? elements.map(element => changes.get(element.id) ?? element) : elements;
}
