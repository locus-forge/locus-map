import pkg from '../../package.json' with { type: 'json' };

/* global __LOCUS_MAP_VERSION__ */
export const LOCUS_MAP_VERSION = typeof __LOCUS_MAP_VERSION__ === 'string' && __LOCUS_MAP_VERSION__
  ? __LOCUS_MAP_VERSION__
  : (typeof pkg?.version === 'string' ? pkg.version : '');
