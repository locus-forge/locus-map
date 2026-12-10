import { presentation } from '@locus-forge/locus-draw/scene';
import { ARCHIMATE_PROFILE } from '../contract/archimateNotation.js';
import { structureRoleDiagnostics, SCENARIO_PROFILE, scenarioRoleDiagnostics } from '../contract/presentationProfile.js';
import { isDecisionNode } from '../contract/c4Presentation.js';
import { isDiagramPresentationProfile } from '../contract/diagramPresentation.js';
import { nativeLegend,nativeRoleConflict } from './nativePresentation.js';
import { diagramLanguage,presentationLabels,PRESENTATION_LANGUAGES } from './cards/labels.js';
import { presentationInput } from './drawProjection.js';
export const {normalizedText,nodeGroupId,nodeTextTiers,nodeShape,presentationStyle,presentationEdgeLabel,guideElementId,isGuideElement,legacyCe6cadaOriginalText,wrapGuideText,glyphParts}=presentation;
export function isGuideKeyElement(model, element) {
  if (!model?.id || typeof element?.id !== 'string') return false;
  const keyId = guideElementId(model, 'key');
  return element.id === keyId || element.id.startsWith(`${keyId}:`);
}
export function presentationDiagnostics(model) {
  const diagnostics = [...structureRoleDiagnostics(model), ...scenarioRoleDiagnostics(model)];
  const scenario = model.presentationProfile === SCENARIO_PROFILE;
  const diagram = isDiagramPresentationProfile(model.presentationProfile);
  for (const node of model.nodes) {
    for (const [key, maximum, required] of [['type', 80, !scenario && !isDecisionNode(node)], ['technology', 120, false], ['responsibility', 240, !diagram]]) {
      const value = node.technical[key];
      if (!required && value === undefined) continue;
      if (typeof value !== 'string' || (!diagram && !value.trim()) || value.length > maximum) {
        diagnostics.push({
          code: 'PRESENTATION_METADATA',
          path: `$.nodes[${JSON.stringify(node.id)}].technical.${key}`,
          message: `The selected presentation needs ${required ? 'a' : 'an optional'} nonempty ${key} string of at most ${maximum} characters. Put longer detail in body.`,
        });
      }
    }
    if (node.technical.language !== undefined && !PRESENTATION_LANGUAGES.includes(node.technical.language)) {
      diagnostics.push({
        code: 'PRESENTATION_LANGUAGE',
        path: `$.nodes[${JSON.stringify(node.id)}].technical.language`,
        message: 'Card presentation supports en and ru display copy; omit technical.language for en.',
      });
    }
    if (!scenario && !diagram && nativeRoleConflict(node)) {
      diagnostics.push({
        code: 'PRESENTATION_ROLE_CONFLICT',
        path: `$.nodes[${JSON.stringify(node.id)}].technical.type`,
        message: 'The declared C4 type conflicts with its explicit kind or external role.',
      });
    }
  }
  return diagnostics;
}

function nativeGuide(model, options) {
  const legend = nativeLegend(model, options);
  const labels = presentationLabels(options?.guideLanguage ?? diagramLanguage(model), model.presentationProfile);
  const statuses = new Set([...model.nodes, ...model.edges].map(item => item.status));
  const claims = [
    statuses.has('current') ? labels.claims.current : '',
    statuses.has('proposed') ? labels.claims.proposed : '',
    statuses.has('unknown') ? labels.claims.unknown : '',
  ].filter(Boolean).join(' · ');
  const freshness = [...new Set(Object.values(model.evidence).map(item => item.freshness?.status || 'unknown'))].sort().join(', ');
  const archimateClaims = `${statuses.has('current') ? 'Claims describe the selected source snapshot; current unless marked otherwise.' : 'Claims are individually marked.'} Evidence freshness: ${freshness || 'not supplied'}. Not live execution.`;
  const familyHint = {
    sequence: labels.sequence,
    component: model.edges.some(edge => edge.kind === 'contains') ? labels.component : '',
    decision: labels.decision,
  }[model.layout?.family] || '';
  return {
    title: normalizedText(model.title),
    scope: normalizedText(model.presentationProfile === ARCHIMATE_PROFILE && options?.sourceDescription && options.sourceDescription !== model.description
      ? `${model.description || ''}\n${options.sourceDescription}` : model.description || ''),
    roles: legend.roles,
    relationKeys: legend.relations,
    fillLabel: labels.key,
    appearance: model.presentationProfile === ARCHIMATE_PROFILE ? 'ArchiMate application subset v1. Explicit symbols identify Application Process, Application Component and Data Object.' : labels.appearance,
    claims: model.presentationProfile === ARCHIMATE_PROFILE ? archimateClaims : `${claims}. ${labels.freshness}`,
    orderHint: model.presentationProfile === ARCHIMATE_PROFILE ? 'Access read: data → consumer; write: active → data. Flow transfers data, not execution order. The active endpoint owns Access. Association alone does not assert execution order.' : `${labels.order}${familyHint ? ` ${familyHint}` : ''}`,
  };
}

export function diagramGuide(model, options) {
  return nativeGuide(model, options);
}

export function createGuideSkeleton(model,boxes,elements,options) {
  return presentation.createGuideSkeleton({...presentationInput(model,options),guide:diagramGuide(model,options)},boxes,elements,options);
}
export function guideTextSource(model,id,options) {
  return presentation.guideTextSource({...presentationInput(model,options),guide:diagramGuide(model,options)},id,options);
}
