import {
  ALL_PRESENTATION_PROFILES,
  C4_REFERENCE_PROFILE,
  PRESENTATION_PROFILES,
  RETIRED_RESEARCH_PROFILES,
  STRUCTURE_PROFILE,
} from '../contract/presentationProfile.js';
import {
  hasTechnologyPathLeak,
  isStandardC4Contract,
  isVisualContractSatisfiableOnResearch,
  requiresStandardC4CardOrder,
  visualContractProfileReasons,
} from '../contract/c4VisualContract.js';

export { hasTechnologyPathLeak, isStandardC4Contract, requiresStandardC4CardOrder };

/**
 * Evaluate pre-R6 visual-contract eligibility against the selected delivery route.
 * Prevents silent fallback to retired compact-b-structure-v1 or mismatched non-C4 profiles.
 */
export function evaluateVisualContractEligibility({
  route = 'research',
  requestedNotation,
  referenceProfile,
  roleShapes,
  cardFieldOrder,
  boundaryCorners,
  connectorRouting,
  viewBoundaryCorners,
  viewRouting,
  candidateProfile,
} = {}) {
  const diagnostics = [];
  const report = (code, path, message) => diagnostics.push({ code, path, message });
  const targetProfile = candidateProfile ?? referenceProfile;

  if (RETIRED_RESEARCH_PROFILES.includes(referenceProfile) || RETIRED_RESEARCH_PROFILES.includes(candidateProfile)) {
    report(
      'PROFILE_RETIRED',
      '/presentationProfile',
      `${STRUCTURE_PROFILE} is retired for new research and authoring. Use ${C4_REFERENCE_PROFILE} for standard C4 or select a Draw composition via the Locus Draw workflow.`,
    );
    return { eligible: false, diagnostics };
  }

  if (route === 'research' && typeof targetProfile === 'string' && !PRESENTATION_PROFILES.includes(targetProfile)) {
    const known = ALL_PRESENTATION_PROFILES.includes(targetProfile);
    report(
      known ? 'ROUTE_PROFILE_CONFLICT' : 'PRESENTATION_PROFILE',
      '/presentationProfile',
      known
        ? `Profile "${targetProfile}" is unavailable on the research route; use --source for Draw-only profiles or choose an admitted research profile: ${PRESENTATION_PROFILES.join(', ')}.`
        : `Unknown presentation profile "${targetProfile}". Admitted research profiles: ${PRESENTATION_PROFILES.join(', ')}.`,
    );
    return { eligible: false, diagnostics };
  }

  if (viewBoundaryCorners !== undefined && boundaryCorners !== undefined && viewBoundaryCorners !== boundaryCorners) {
    report(
      'VISUAL_CONTRACT_MISMATCH',
      '/boundaryCorners',
      `View boundaryCorners "${viewBoundaryCorners}" contradicts visual contract boundaryCorners "${boundaryCorners}".`,
    );
  }
  if (viewRouting !== undefined && connectorRouting !== undefined && viewRouting !== connectorRouting) {
    report(
      'VISUAL_CONTRACT_MISMATCH',
      '/routing',
      `View routing "${viewRouting}" contradicts visual contract connectorRouting "${connectorRouting}".`,
    );
  }

  const contract = {
    notation: requestedNotation,
    referenceProfile,
    roleShapes,
    cardFieldOrder,
    boundaryCorners: viewBoundaryCorners ?? boundaryCorners,
    connectorRouting: viewRouting ?? connectorRouting,
  };
  if (route === 'research') {
    if (candidateProfile) {
      for (const reason of visualContractProfileReasons(contract, candidateProfile)) {
        report(reason.code, `/visualContract${reason.subpath}`, reason.message);
      }
    } else if (!isVisualContractSatisfiableOnResearch(contract, PRESENTATION_PROFILES)) {
      report(
        'VISUAL_CONTRACT_MISMATCH',
        '/visualContract',
        'No admitted research profile can satisfy the declared visualContract without silent substitution; use --source / Locus Draw visual selection or align the contract.',
      );
    }
  } else {
    if (referenceProfile && candidateProfile && referenceProfile !== candidateProfile) {
      report(
        'VISUAL_CONTRACT_MISMATCH',
        '/visualContract/referenceProfile',
        `Requested reference profile "${referenceProfile}" does not match selected profile "${candidateProfile}".`,
      );
    }
    if (isStandardC4Contract(contract) && candidateProfile && candidateProfile !== C4_REFERENCE_PROFILE) {
      report(
        'VISUAL_CONTRACT_MISMATCH',
        '/visualContract',
        `Standard C4 role shapes and card anatomy require "${C4_REFERENCE_PROFILE}" (not "${candidateProfile}") on the ${route} route.`,
      );
    }
  }
  return { eligible: diagnostics.length === 0, diagnostics };
}
