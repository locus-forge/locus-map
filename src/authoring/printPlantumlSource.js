import { printPlantumlSource as printSource } from '@locus-forge/locus-draw/source';
import { withMapSourceErrors } from './diagramSource.js';

export const printPlantumlSource = input => withMapSourceErrors(() => printSource(input));
