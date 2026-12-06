import { printPlantumlSource as printSource } from '@locus-forge/locus-draw/source';
import { validateDiagramSource, withMapSourceErrors } from './diagramSource.js';
import { MapAuthoringError } from './mapAuthoring.js';

export function printPlantumlSource(input) {
  if (input && typeof input === 'object' && Object.hasOwn(input, 'readingTable')) {
    validateDiagramSource(input);
    throw new MapAuthoringError([{
      code: 'TEXT_NOT_REPRESENTABLE',
      path: '/readingTable',
      message: 'Keep a source with readingTable in JSON to preserve its structured table declaration.',
    }]);
  }
  return withMapSourceErrors(() => printSource(input));
}
