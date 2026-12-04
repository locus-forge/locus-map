import {
  normalizeConvertedElements as normalize,
  selectOfficialSceneElements,
} from '@locus-forge/locus-draw/scene';
import { decodeDrawSnapshot } from './drawProjection.js';
import { hydrateSnapshot } from '@locus-forge/locus-draw/scene';
export { selectOfficialSceneElements };
export const normalizeConvertedElements = (elements, skeleton) =>
  normalize(
    elements,
    skeleton
      ? hydrateSnapshot(decodeDrawSnapshot(null, skeleton).snapshot)
      : undefined,
  );
