import { buildScene, DrawSceneError } from '@locus-forge/locus-draw/scene';
import { parseAndValidate } from '../contract/index.js';
import { isDrawSceneProfile } from '../contract/presentationProfile.js';
import { hasEdgeCues, requireCueAdmission } from './edgeCues.js';
import { legendStyleDiagnostics } from './page.js';
import { presentationDiagnostics } from './presentation.js';
import { toDrawInput, attachDrawMetadata } from './drawProjection.js';
import { semanticElementId, stableSeed } from './identity.js';
import { usesSequenceCards } from '../contract/diagramPresentation.js';
import { relationLabelGeometry } from './relationLabels.js';
import { mapDiagnostic } from './autoLayout/shared.js';
export class SceneAdapterError extends Error {
  constructor(message, diagnostics) {
    super(message);
    this.name = 'SceneAdapterError';
    this.diagnostics = diagnostics;
  }
}

// Draw supplies sequence messages as fixed lifeline geometry, without the routed
// edge records its diagram-card label pass consumes. Use Draw's label placement
// on those same points before official conversion. Never replace an existing label.
function addSequenceLabels(model, build) {
  const byId = new Map(build.elements.map(element => [element.id, element]));
  for (const edge of build.layout.orderedEdges) {
    const arrow = byId.get(semanticElementId('edge', edge.id));
    if (!arrow || byId.has(semanticElementId('edge', edge.id, 'label'))) continue;
    const points = arrow.points.map(([x, y]) => [x + arrow.x, y + arrow.y]);
    const label = relationLabelGeometry(model, edge, points, build.layout.boxes);
    if (!label) continue;
    if (label.noSlot) throw new SceneAdapterError('No room for the message label.', [
      { code: 'LABEL_NO_SLOT', edgeId: edge.id, path: '/edges', message: 'Shorten the message or its condition.' },
    ]);
    const { box, text, fontSize, fontFamily, anchor } = label;
    build.geometry.labelAnchors[arrow.id] = anchor;
    const add = (role, shape) => {
      const id = semanticElementId('edge', edge.id, role);
      build.geometry.parts.push({ elementId: id, kind: 'edge', subjectId: edge.id, role, groupId: arrow.groupIds[0] });
      build.elements.push({ id, seed: stableSeed(id), groupIds: arrow.groupIds, fillStyle: 'solid',
        strokeStyle: 'solid', roughness: 0, opacity: 100, ...shape });
    };
    add('label-mask', { type: 'rectangle', x: box.x - 4, y: box.y - 4, width: box.width + 8, height: box.height + 8,
      strokeColor: 'transparent', backgroundColor: '#ffffff', strokeWidth: 0, roundness: null });
    add('label', { type: 'text', ...box, text, originalText: text, fontSize, fontFamily, lineHeight: 1.25,
      textAlign: 'center', verticalAlign: 'top', strokeColor: arrow.strokeColor, backgroundColor: 'transparent', strokeWidth: 1 });
  }
}

export function buildDrawScene(input, engines, options = {}) {
  requireCueAdmission(input);
  const model = hasEdgeCues(input) ? input : parseAndValidate(input);
  if (isDrawSceneProfile(model.presentationProfile)) {
    throw new SceneAdapterError(
      'Draw Scene views are authored imperatively via locus-draw Scene and cannot be regenerated from model alone.',
      [{ code: 'DRAW_SCENE_REBUILD_UNSUPPORTED', path: '/presentationProfile', message: 'Rebuild from the authoring .mjs source instead of regenerating from model.' }],
    );
  }
  const diagnostics = presentationDiagnostics(model);
  if (diagnostics.length)
    throw new SceneAdapterError(
      'Invalid explained presentation convention.',
      diagnostics,
    );
  try {
    const build = buildScene(toDrawInput(model, options), { runtime: engines, style: options.style, handwrittenCardFill: options.handwrittenCardFill });
    if (usesSequenceCards(model)) addSequenceLabels(model, build);
    // Keep coverage and collision checks when the interactive scene omits the painted page legend.
    const legendDiagnostics = options.includePageLegend === false
      ? legendStyleDiagnostics(model).map(mapDiagnostic)
      : [];
    const layout = {
      ...build.layout,
      diagnostics: [...build.layout.diagnostics.map(mapDiagnostic), ...legendDiagnostics],
      constraints: build.layout.constraints
        ? {
            ...build.layout.constraints,
            diagnostics:
              build.layout.constraints.diagnostics.map(mapDiagnostic),
          }
        : build.layout.constraints,
    };
    if (!build.layout.constraints) delete layout.constraints;
    const mapped = {
      ...build,
      layout,
      diagnostics: [...build.diagnostics.map(mapDiagnostic), ...legendDiagnostics],
    };
    options.onLayoutDiagnostics?.(structuredClone(mapped.diagnostics));
    options.onTextSlots?.(structuredClone(mapped.textSlots));
    return { model, build: mapped };
  } catch (error) {
    if (error.diagnostics)
      error.diagnostics = error.diagnostics.map(mapDiagnostic);
    if (error.message === 'Graphviz omitted a node.')
      error.message = 'Graphviz omitted a semantic node.';
    // Keep the distinct runtime/layout error classes; only the presentation
    // builder's own error crosses back into Map's adapter error contract.
    if (error instanceof DrawSceneError && error.constructor === DrawSceneError)
      throw new SceneAdapterError(error.message, error.diagnostics);
    throw error;
  }
}
export function buildSceneSkeleton(input, engines, options = {}) {
  const { model, build } = buildDrawScene(input, engines, options);
  // Measurement callers retain the established Map projection and model identities.
  const edges = new Map(model.edges.map((edge) => [edge.id, edge]));
  const layout = {
    ...build.layout,
    orderedEdges: build.layout.orderedEdges.map((edge) => edges.get(edge.id)),
    ...(build.layout.edgeRoutes
      ? {
          edgeRoutes: new Map(
            [...build.layout.edgeRoutes].map(([id, route]) => [
              id,
              { ...route, edge: edges.get(id) },
            ]),
          ),
        }
      : {}),
  };
  return {
    layout,
    elements: attachDrawMetadata(model, build.elements, build.geometry),
  };
}
export function createSceneSkeleton(input, engines, options) {
  return buildSceneSkeleton(input, engines, options).elements;
}
