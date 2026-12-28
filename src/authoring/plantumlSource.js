import { requirePlantumlSource } from './plantumlSyntax.js';
import { RETIRED_RESEARCH_PROFILES } from '../contract/presentationProfile.js';
import { MapAuthoringError } from './mapAuthoring.js';
import { requireAuthoringProfile, withMapSourceErrors } from './diagramSource.js';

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
  const { parsePlantumlSource: parseSource } = requirePlantumlSource();
  let parsed;
  try {
    parsed = withMapSourceErrors(() => parseSource(text, options));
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
  requireAuthoringProfile(parsed.source.profile);
  return parsed;
}
