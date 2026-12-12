import { printPlantumlSource as printSource } from '@locus-forge/locus-draw/source';
import { requireAuthoringProfile, withMapSourceErrors } from './diagramSource.js';

export function printPlantumlSource(input) {
  requireAuthoringProfile(input?.profile);
  return withMapSourceErrors(() => printSource(input));
}
