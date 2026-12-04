import { presentation } from '@locus-forge/locus-draw/scene';
import { toDrawInput, presentationInput } from '../drawProjection.js';
export const { EDGE_LABEL_TYPOGRAPHY } = presentation;
export const defaultInitiators = (model) =>
  presentation.defaultInitiators(presentationInput(model));
export const toLayoutRequest = (model, sizes) =>
  presentation.toLayoutRequest(
    {
      ...toDrawInput(model, { includeGuide: false }),
      presentationProfile: model.presentationProfile,
    },
    sizes,
  );
export function mapDiagnostic({
  nodeId,
  edgeId,
  constraintIndex,
  baselineDiagnostics,
  ...diagnostic
}) {
  if (diagnostic.code === 'NODE_HINTS_IGNORED') {
    diagnostic.message =
      'nodeHints are ignored by semantic and decision placement. Use layout.hints instead.';
  } else if (diagnostic.code === 'PLACEMENT_FIT_DROP') {
    diagnostic.message = diagnostic.message.replace(
      '; the configured side-placement budget is exceeded.',
      '; owner acceptance is required.',
    );
  } else if (
    diagnostic.code === 'PLACEMENT_FAILED' &&
    diagnostic.message === 'Graphviz omitted a node.'
  ) {
    diagnostic.message = 'Graphviz omitted a semantic node.';
  }
  return {
    ...diagnostic,
    ...(baselineDiagnostics
      ? { baselineDiagnostics: baselineDiagnostics.map(mapDiagnostic) }
      : {}),
  };
}

export function autoLayout(model, sizes, runtime) {
  const result = presentation.autoLayout(
    {
      ...toDrawInput(model, { includeGuide: false }),
      presentationProfile: model.presentationProfile,
    },
    sizes,
    runtime,
  );
  const edges = new Map(model.edges.map((edge) => [edge.id, edge]));
  return {
    ...result,
    orderedEdges: result.orderedEdges.map((edge) => edges.get(edge.id)),
    edgeRoutes: new Map(
      [...result.edgeRoutes].map(([id, route]) => [
        id,
        { ...route, edge: edges.get(id) },
      ]),
    ),
    constraints: {
      ...result.constraints,
      diagnostics: result.constraints.diagnostics.map(mapDiagnostic),
    },
    diagnostics: result.diagnostics.map(mapDiagnostic),
  };
}
