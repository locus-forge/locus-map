import { compileDiagramSource, validateDiagramSource } from '../../src/authoring/diagramSource.js';

// Build a portable model for reader tests. Only the saved model and view carry
// the old presentation ID. The public authoring path must reject those IDs.
export function storedDiagram(input, profile = input.profile) {
  if (!/^editorial-v[1-4]$/.test(profile)) return compileDiagramSource(validateDiagramSource(input));
  const source = { ...input, profile: 'editorial-v5' };
  const result = compileDiagramSource(validateDiagramSource(source));
  const { model, chain } = structuredClone(result);
  model.presentationProfile = profile;
  chain.views[0].presentationProfile = profile;
  return { model, chain };
}
