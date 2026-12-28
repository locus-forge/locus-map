import { requirePlantumlSource } from './plantumlSyntax.js';
import { requireAuthoringProfile, withMapSourceErrors } from './diagramSource.js';

export function printPlantumlSource(input) {
  const { printPlantumlSource: printSource } = requirePlantumlSource();
  requireAuthoringProfile(input?.profile);
  return withMapSourceErrors(() => printSource(input));
}
