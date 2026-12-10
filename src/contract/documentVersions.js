import { isRoleCardProfile } from '@locus-forge/locus-draw/source';
import { DRAW_SCENE_PROFILE } from './presentationProfile.js';

// Chain envelope and part mapping versions are independent of the model and chain schemas.
export const CHAIN_BUNDLE_FORMAT = 'locus-map';
export const CHAIN_BUNDLE_VERSION = 4;
export const SEMANTIC_MAPPING_VERSION = 2;

export function mappingVersionForView(view) {
  return view?.presentationProfile === DRAW_SCENE_PROFILE
    || isRoleCardProfile(view?.presentationProfile)
    || Object.keys(view?.layout?.presentation?.nodeAppearance ?? {}).length
    ? SEMANTIC_MAPPING_VERSION : 1;
}

export function versionsForDocument(model, chain) {
  if ([model, ...chain.views].every(view => mappingVersionForView(view) === 1)) return { version: 3, semanticMappingVersion: 1 };
  return { version: CHAIN_BUNDLE_VERSION, semanticMappingVersion: SEMANTIC_MAPPING_VERSION };
}

export function isChainBundleVersion(version) {
  return version === 3 || version === CHAIN_BUNDLE_VERSION;
}
