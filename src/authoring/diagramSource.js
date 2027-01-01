import {
  DrawSourceError,
  EDITORIAL_V5_PROFILE,
  isEditorialPresentationProfile,
  toDrawing,
  parseDiagramSourceText as parseSourceText,
  validateDiagramSource as validateSource,
  REGISTERED_SOURCE_PRESENTATION_PROFILES as drawProfiles,
} from '@locus-forge/locus-draw/source';
import { parseAndValidate } from '../contract/index.js';
import { parseAndValidateChain } from '../chain/index.js';
import { C4_REFERENCE_PROFILE, RETIRED_RESEARCH_PROFILES, STRUCTURE_PROFILE } from '../contract/presentationProfile.js';
import { isValidDiagramType } from '../contract/diagramType.js';
import { DIAGRAM_CARD_PRESENTATION } from '../contract/diagramPresentation.js';
import { LIMITS, deepFreeze, duplicateJsonKeys } from '../contract/safety.js';

import { MapAuthoringError } from './mapAuthoring.js';
import {
  attachDiagramSourceNodeGovernance,
  compileAuthorNodeAdrs,
  stripDiagramSourceNodeGovernance,
} from './nodeAdrs.js';
import {
  allocateContainsEdgeId,
  attachDiagramSourceContainment,
  stripDiagramSourceContainment,
  validateDiagramSourceContainment,
} from './sourceContainment.js';

// Draw retains its specimen and Map can reopen saved documents with their original profile.
const retiredEditorial = profile => isEditorialPresentationProfile(profile) && profile !== EDITORIAL_V5_PROFILE;
const isRetiredProfile = profile => retiredEditorial(profile) || RETIRED_RESEARCH_PROFILES.includes(profile);
export const REGISTERED_SOURCE_PRESENTATION_PROFILES = Object.freeze(
  Object.fromEntries(Object.entries(drawProfiles).filter(([id]) => !isRetiredProfile(id))),
);

export function requireAuthoringProfile(profile) {
  if (RETIRED_RESEARCH_PROFILES.includes(profile)) {
    throw new MapAuthoringError([{
      code: 'PROFILE_RETIRED',
      path: '/profile',
      message: `${STRUCTURE_PROFILE} is retired for new Map builds. Open the saved .locus-map.json directly, use ${C4_REFERENCE_PROFILE} for standard C4, or select a layout through the Locus Draw workflow.`,
    }]);
  }
  if (retiredEditorial(profile)) {
    throw new MapAuthoringError([{
      code: 'PROFILE_RETIRED',
      path: '/profile',
      message: `${profile} is retired for new Map builds. Open the saved .locus-map.json directly or choose a layout for a copy of the source. For an explicit Editorial request, use ${EDITORIAL_V5_PROFILE}.`,
    }]);
  }
}

// Preserve Map's caller-visible error contract at the installed source boundary.
export function withMapSourceErrors(operation, SourceError = DrawSourceError) {
  try {
    return operation();
  } catch (error) {
    if (error instanceof SourceError)
      throw new MapAuthoringError(error.diagnostics);
    throw error;
  }
}

function stripSourceRootMeta(input) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return { stripped: input, diagramType: undefined, overview: undefined };
  }
  const hasDiagramType = Object.hasOwn(input, 'diagramType');
  const hasOverview = Object.hasOwn(input, 'overview');
  if (!hasDiagramType && !hasOverview) {
    return { stripped: input, diagramType: undefined, overview: undefined };
  }
  let diagramType;
  if (hasDiagramType) {
    const descriptor = Object.getOwnPropertyDescriptor(input, 'diagramType');
    if (!descriptor || !descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) {
      throw new MapAuthoringError([{
        code: 'INVALID_DIAGRAM_TYPE',
        path: '/diagramType',
        message: 'Expected a plain enumerable diagramType property.',
      }]);
    }
    diagramType = descriptor.value;
    if (diagramType !== undefined && !isValidDiagramType(diagramType)) {
      throw new MapAuthoringError([{
        code: 'INVALID_DIAGRAM_TYPE',
        path: '/diagramType',
        message: 'Expected a valid diagramType identifier (1-64 ASCII characters).',
      }]);
    }
  }
  let overview;
  if (hasOverview) {
    const descriptor = Object.getOwnPropertyDescriptor(input, 'overview');
    if (!descriptor || !descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) {
      throw new MapAuthoringError([{
        code: 'INVALID_OVERVIEW_MODE',
        path: '/overview',
        message: 'Expected a plain enumerable overview property.',
      }]);
    }
    overview = descriptor.value;
    if (overview !== undefined && typeof overview !== 'boolean') {
      throw new MapAuthoringError([{
        code: 'INVALID_OVERVIEW_MODE',
        path: '/overview',
        message: 'Expected overview to be a boolean when provided.',
      }]);
    }
  }
  const descriptors = Object.getOwnPropertyDescriptors(input);
  delete descriptors.diagramType;
  delete descriptors.overview;
  return {
    stripped: Object.create(Object.getPrototypeOf(input), descriptors),
    diagramType,
    overview,
  };
}

export function parseDiagramSourceText(text) {
  let parseText = text;
  let diagramType;
  let overview;
  let nodeGovernance = null;
  let containment = null;
  if (typeof text === 'string' && text.length <= LIMITS.inputCharacters && duplicateJsonKeys(text).length === 0) {
    let raw;
    try { raw = JSON.parse(text); } catch { raw = null; }
    if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) {
      let cleaned = raw;
      let mutated = false;
      if (Object.hasOwn(cleaned, 'diagramType')) {
        if (!isValidDiagramType(cleaned.diagramType)) {
          throw new MapAuthoringError([{
            code: 'INVALID_DIAGRAM_TYPE',
            path: '/diagramType',
            message: 'Expected a valid diagramType identifier (1-64 ASCII characters).',
          }]);
        }
        diagramType = cleaned.diagramType;
        const { diagramType: _removed, ...rest } = cleaned;
        cleaned = rest;
        mutated = true;
      }
      if (Object.hasOwn(cleaned, 'overview')) {
        if (typeof cleaned.overview !== 'boolean') {
          throw new MapAuthoringError([{
            code: 'INVALID_OVERVIEW_MODE',
            path: '/overview',
            message: 'Expected overview to be a boolean when provided.',
          }]);
        }
        overview = cleaned.overview;
        const { overview: _removedOverview, ...rest } = cleaned;
        cleaned = rest;
        mutated = true;
      }
      const strippedGovernance = stripDiagramSourceNodeGovernance(cleaned);
      if (strippedGovernance.nodeGovernance) {
        cleaned = strippedGovernance.stripped;
        nodeGovernance = strippedGovernance.nodeGovernance;
        mutated = true;
      }
      const strippedContainment = stripDiagramSourceContainment(cleaned);
      if (strippedContainment.containment) {
        cleaned = strippedContainment.stripped;
        containment = strippedContainment.containment;
        mutated = true;
      }
      if (mutated) parseText = JSON.stringify(cleaned);
    }
  }
  let source;
  try {
    source = withMapSourceErrors(() => parseSourceText(parseText));
  } catch (error) {
    if (
      typeof parseText === 'string'
      && error instanceof MapAuthoringError
      && error.diagnostics?.some(item => item.code === 'PROFILE_KIND' && item.path === '/profile')
    ) {
      let raw;
      try { raw = JSON.parse(parseText); } catch { raw = null; }
      if (raw && typeof raw === 'object' && !Array.isArray(raw)) requireAuthoringProfile(raw.profile);
    }
    throw error;
  }
  requireAuthoringProfile(source.profile);
  validateDiagramSourceContainment(source, containment);
  const withExtensions = attachDiagramSourceContainment(
    attachDiagramSourceNodeGovernance(source, nodeGovernance),
    containment,
  );
  if (diagramType !== undefined || overview !== undefined) {
    return deepFreeze({
      ...withExtensions,
      ...(diagramType !== undefined ? { diagramType } : {}),
      ...(overview !== undefined ? { overview } : {}),
    });
  }
  return (nodeGovernance || containment) ? deepFreeze(withExtensions) : source;
}

export function validateDiagramSource(input) {
  const { stripped: withoutRootMeta, diagramType, overview } = stripSourceRootMeta(input);
  const { stripped: withoutGovernance, nodeGovernance } = stripDiagramSourceNodeGovernance(withoutRootMeta);
  const { stripped, containment } = stripDiagramSourceContainment(withoutGovernance);
  let source;
  try {
    source = withMapSourceErrors(() => validateSource(stripped));
  } catch (error) {
    if (
      stripped && typeof stripped === 'object' && !Array.isArray(stripped)
      && error instanceof MapAuthoringError
      && error.diagnostics?.some(item => item.code === 'PROFILE_KIND' && item.path === '/profile')
    ) {
      const descriptor = Object.getOwnPropertyDescriptor(stripped, 'profile');
      if (descriptor && Object.hasOwn(descriptor, 'value') && !descriptor.get && !descriptor.set && RETIRED_RESEARCH_PROFILES.includes(descriptor.value)) {
        requireAuthoringProfile(descriptor.value);
      }
    }
    throw error;
  }
  requireAuthoringProfile(source.profile);
  validateDiagramSourceContainment(source, containment);
  const withExtensions = attachDiagramSourceContainment(
    attachDiagramSourceNodeGovernance(source, nodeGovernance),
    containment,
  );
  if (diagramType !== undefined || overview !== undefined) {
    return deepFreeze({
      ...withExtensions,
      ...(diagramType !== undefined ? { diagramType } : {}),
      ...(overview !== undefined ? { overview } : {}),
    });
  }
  return (nodeGovernance || containment) ? deepFreeze(withExtensions) : source;
}

export function compileDiagramSource(
  source,
  {
    profileResolver = (profile) =>
      REGISTERED_SOURCE_PRESENTATION_PROFILES[profile],
  } = {},
) {
  const { stripped: withoutRootMeta, diagramType } = stripSourceRootMeta(source);
  const { stripped: withoutGovernance, nodeGovernance } = stripDiagramSourceNodeGovernance(withoutRootMeta);
  const { stripped, containment } = stripDiagramSourceContainment(withoutGovernance);
  requireAuthoringProfile(stripped.profile);
  const presentationProfile = profileResolver(stripped.profile);
  requireAuthoringProfile(presentationProfile);
  if (typeof presentationProfile !== 'string')
    throw new MapAuthoringError([
      {
        code: 'PROFILE_COMPILER_UNAVAILABLE',
        path: '/profile',
        message: `Profile ${stripped.profile} is admitted but unavailable in this compiler installation.`,
      },
    ]);
  if (containment) {
    const validatedStripped = withMapSourceErrors(() => validateSource(stripped));
    validateDiagramSourceContainment(validatedStripped, containment);
  }
  const drawing = withMapSourceErrors(() => toDrawing(stripped));
  const authoredNodes = new Map(
    (source.nodes ?? []).map((node, index) => [node.id, { node, governance: nodeGovernance?.[index] }]),
  );
  const nodes = drawing.nodes.map((node, index) => {
    const entry = authoredNodes.get(node.id);
    const authored = entry?.node ?? {};
    const governance = entry?.governance;
    return {
      id: node.id,
      label: node.label,
      body: authored.details ?? authored.body ?? '',
      ...(authored.detailsFormat === undefined ? {} : { bodyFormat: authored.detailsFormat }),
      kind: node.kind,
      status: node.status,
      evidence: [],
      ...(authored.sources ? { sources: authored.sources } : {}),
      ...(governance && Object.hasOwn(governance, 'coverage') ? { coverage: governance.coverage } : {}),
      ...(governance && Object.hasOwn(governance, 'adrs')
        ? { adrs: compileAuthorNodeAdrs(governance.adrs, `/nodes/${index}/adrs`) }
        : {}),
      technical: { presentation: DIAGRAM_CARD_PRESENTATION, ...node.technical },
    };
  });
  const authoredEdges = new Map(
    (source.relations ?? []).map((edge, index) => [edge.id, { edge, index }]),
  );
  const explicitContainsTargets = new Set();
  const relationPresentationOverrides = {};
  const edges = drawing.edges.map(({ displayText, authoredText, ...edge }) => {
    const entry = authoredEdges.get(edge.id);
    const authored = entry?.edge ?? {};
    const containsMeta = entry ? containment?.containsRelations?.get(entry.index) : undefined;
    if (containsMeta) {
      explicitContainsTargets.add(`${edge.from}\u0000${edge.to}`);
      const rawChoice = drawing.layout.presentation?.relations?.[edge.id] ?? { line: 'solid', colour: 'default' };
      const { labelPosition, shape, ...restChoice } = rawChoice;
      const display = containsMeta.explicitDisplay ?? false;
      relationPresentationOverrides[edge.id] = {
        ...restChoice,
        ...(shape && !['straight', 'curved'].includes(shape) ? { shape } : {}),
        display,
        ...(display && labelPosition !== undefined ? { labelPosition } : {}),
      };
    }
    return {
      ...edge,
      ...(containsMeta ? { kind: 'contains' } : {}),
      evidence: [],
      ...(authored.details === undefined ? {} : { body: authored.details }),
      ...(authored.detailsFormat === undefined ? {} : { bodyFormat: authored.detailsFormat }),
      ...(authored.sources === undefined ? {} : { sources: authored.sources }),
    };
  });

  if (containment?.nodeParents) {
    const usedIds = new Set([
      source.id,
      ...nodes.map(node => node.id),
      ...edges.map(edge => edge.id),
    ]);
    nodes.forEach((node, index) => {
      const parentId = containment.nodeParents[index];
      if (parentId === undefined || explicitContainsTargets.has(`${parentId}\u0000${node.id}`)) return;
      const edgeId = allocateContainsEdgeId(parentId, node.id, usedIds);
      edges.push({
        id: edgeId,
        from: parentId,
        to: node.id,
        label: 'contains',
        kind: 'contains',
        status: node.status ?? 'current',
        evidence: [],
      });
      relationPresentationOverrides[edgeId] = {
        display: false,
        line: 'solid',
        colour: 'default',
      };
    });
  }

  const effectiveFamily = containment?.effectiveFamily ?? 'semantic';
  const defaultComponentRouting = effectiveFamily === 'component'
    && ['straight', 'curved'].includes(drawing.layout.presentation?.routing);
  const baseRelations = Object.fromEntries(
    Object.entries(drawing.layout.presentation?.relations ?? {}).map(([edgeId, choice]) => {
      if (effectiveFamily === 'component' && ['straight', 'curved'].includes(choice?.shape)) {
        const { shape: _omitted, ...rest } = choice;
        return [edgeId, rest];
      }
      return [edgeId, choice];
    }),
  );
  const layout = {
    ...drawing.layout,
    family: effectiveFamily,
    presentation: {
      version: 1,
      ...drawing.layout.presentation,
      ...(defaultComponentRouting ? { routing: 'orthogonal' } : {}),
      relations: {
        ...baseRelations,
        ...relationPresentationOverrides,
      },
    },
  };
  let model;
  try {
    model = parseAndValidate({
      schemaVersion: 2,
      presentationProfile,
      id: source.id,
      title: source.title,
      ...(source.question === undefined ? {} : { description: source.question }),
      nodes,
      edges,
      layout,
      assets: {},
      evidence: {},
    });
  } catch (error) {
    if (error.diagnostics) throw new MapAuthoringError(error.diagnostics);
    throw error;
  }
  // The view owns these semantic fields; projectedModel adds them to the page.
  const { title: _title, question: _question, ...page } = drawing.page;
  let chain;
  try {
    chain = parseAndValidateChain(
      {
        schemaVersion: 3,
        ...(source.question === undefined ? {} : { question: source.question }),
        rootViewId: source.id,
        views: [
          {
            id: source.id,
            title: source.title,
            ...(source.question === undefined ? {} : { question: source.question }),
            family: effectiveFamily,
            presentationProfile,
            maxNodes: nodes.length,
            nodeIds: nodes.map((node) => node.id),
            edgeIds: edges.map((edge) => edge.id),
            ...(source.readingTree && { readingTree: source.readingTree }),
            ...(Object.keys(layout).length > 1
              ? {
                  layout: Object.fromEntries(
                    Object.entries(layout).filter(([key]) => key !== 'family'),
                  ),
                }
              : {}),
            ...(effectiveFamily === 'component' ? {} : { page: { version: 1, ...page } }),
          },
        ],
        links: [],
      },
      model,
    );
  } catch (error) {
    if (error.diagnostics) throw new MapAuthoringError(error.diagnostics);
    throw error;
  }
  return {
    model,
    chain,
    ...(diagramType !== undefined ? { diagramType } : {}),
    ...(typeof stripped.profile === 'string' && stripped.profile !== presentationProfile
      ? { requestedProfile: stripped.profile }
      : {}),
  };
}
