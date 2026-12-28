import { locatePlantumlDiagnostics, withPlantumlSource } from './plantumlSyntax.js';
import { RETIRED_RESEARCH_PROFILES } from '../contract/presentationProfile.js';
import { MapAuthoringError } from './mapAuthoring.js';
import { requireAuthoringProfile, validateDiagramSource } from './diagramSource.js';

function declaredPlantumlProfile(text) {
  if (typeof text !== 'string') return undefined;
  for (const rawLine of text.split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("'")) continue;
    const match = line.match(/^LM_Profile\s*\(\s*(?:\$profile\s*=\s*)?"([^"]+)"\s*\)\s*$/u);
    if (match) return match[1];
  }
  return undefined;
}

export function parsePlantumlSource(text, options) {
  let parsed;
  try {
    parsed = withPlantumlSource(api => api.parsePlantumlSource(text, options));
  } catch (error) {
    if (
      error instanceof MapAuthoringError
      && error.diagnostics?.some(item => item.code === 'PROFILE_KIND' && item.path === '/profile')
    ) {
      const declared = declaredPlantumlProfile(text);
      if (RETIRED_RESEARCH_PROFILES.includes(declared)) requireAuthoringProfile(declared);
    }
    throw error;
  }
  // The legacy grammar produces schema-v1 data. Admit it with the current
  // validator before any consumer (including conversion) receives the source.
  try {
    return { ...parsed, source: validateDiagramSource(parsed.source) };
  } catch (error) {
    if (!(error instanceof MapAuthoringError)) throw error;
    throw new MapAuthoringError(locatePlantumlDiagnostics(error.diagnostics, parsed.locations, options?.sourcePath ?? '<input>'));
  }
}
