import { printPlantumlSource as printSource } from '@locus-forge/locus-draw/source';
import { withMapSourceErrors } from './diagramSource.js';

export function printPlantumlSource(input) {
  return withMapSourceErrors(() => printSource(input));
}
