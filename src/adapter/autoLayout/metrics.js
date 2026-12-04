import { inspectC4Geometry } from '@locus-forge/locus-draw/geometry';
import { presentationInput, decodeDrawSnapshot } from '../drawProjection.js';
import {
  REFERENCE_CANVAS,
  MIN_ZOOM,
  MAX_ZOOM,
  VIEWPORT_ZOOM_FACTOR,
} from '../../viewer/fit.js';
/** Map retains its final viewport and readability warning policy. */
export function inspectC4Layout(
  model,
  elements,
  { viewport = REFERENCE_CANVAS, labelBoxes = null } = {},
) {
  const result = inspectC4Geometry(
    presentationInput(model),
    decodeDrawSnapshot(model, elements).snapshot,
    {
      labelBoxes,
      fitPolicy: {
        viewport,
        minZoom: MIN_ZOOM,
        maxZoom: MAX_ZOOM,
        paddingFraction: VIEWPORT_ZOOM_FACTOR,
      },
    },
  );
  return {
    ...result,
    metrics: { ...result.metrics, fitWarning: result.metrics.fit < 0.45 },
  };
}
