import { parsePlantumlSource as parseSource } from '@locus-forge/locus-draw/source';
import { requireAuthoringProfile, withMapSourceErrors } from './diagramSource.js';

export function parsePlantumlSource(text, options) {
  const parsed = withMapSourceErrors(() => parseSource(text, options));
  requireAuthoringProfile(parsed.source.profile);
  return parsed;
}
