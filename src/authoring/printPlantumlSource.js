import { withPlantumlSource } from './plantumlSyntax.js';
import { requireAuthoringProfile } from './diagramSource.js';

export function printPlantumlSource(input) {
  return withPlantumlSource(api => {
    requireAuthoringProfile(input?.profile);
    return api.printPlantumlSource(input);
  });
}
