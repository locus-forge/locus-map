import { parsePlantumlSource as parseSource } from '@locus-forge/locus-draw/source';
import { withMapSourceErrors } from './diagramSource.js';

export const parsePlantumlSource = (text, options) => withMapSourceErrors(() => parseSource(text, options));
