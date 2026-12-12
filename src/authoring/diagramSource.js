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
import { DIAGRAM_CARD_PRESENTATION } from '../contract/diagramPresentation.js';

import { MapAuthoringError } from './mapAuthoring.js';

// Draw retains its specimen and Map can reopen saved documents with their original profile.
const retiredEditorial = profile => isEditorialPresentationProfile(profile) && profile !== EDITORIAL_V5_PROFILE;
export const REGISTERED_SOURCE_PRESENTATION_PROFILES = Object.freeze(
  Object.fromEntries(Object.entries(drawProfiles).filter(([id]) => !retiredEditorial(id))),
);

export function requireAuthoringProfile(profile) {
  if (retiredEditorial(profile)) {
    throw new MapAuthoringError([{
      code: 'PROFILE_RETIRED',
      path: '/profile',
      message: `${profile} is retired for new Map builds. Open the saved .locus-map.json directly or choose a layout for a copy of the source. For an explicit Editorial request, use ${EDITORIAL_V5_PROFILE}.`,
    }]);
  }
}

// Preserve Map's caller-visible error contract at the installed source boundary.
export function withMapSourceErrors(operation) {
  try {
    return operation();
  } catch (error) {
    if (error instanceof DrawSourceError)
      throw new MapAuthoringError(error.diagnostics);
    throw error;
  }
}

export function parseDiagramSourceText(text) {
  const source = withMapSourceErrors(() => parseSourceText(text));
  requireAuthoringProfile(source.profile);
  return source;
}

export function validateDiagramSource(input) {
  const source = withMapSourceErrors(() => validateSource(input));
  requireAuthoringProfile(source.profile);
  return source;
}

export function compileDiagramSource(
  source,
  {
    profileResolver = (profile) =>
      REGISTERED_SOURCE_PRESENTATION_PROFILES[profile],
  } = {},
) {
  requireAuthoringProfile(source.profile);
  const presentationProfile = profileResolver(source.profile);
  requireAuthoringProfile(presentationProfile);
  if (typeof presentationProfile !== 'string')
    throw new MapAuthoringError([
      {
        code: 'PROFILE_COMPILER_UNAVAILABLE',
        path: '/profile',
        message: `Profile ${source.profile} is admitted but unavailable in this compiler installation.`,
      },
    ]);
  const drawing = withMapSourceErrors(() => toDrawing(source));
  const authoredNodes = new Map(source.nodes.map((node) => [node.id, node]));
  const nodes = drawing.nodes.map((node) => {
    const authored = authoredNodes.get(node.id);
    return {
      id: node.id,
      label: node.label,
      body: authored.details ?? authored.body ?? '',
      ...(authored.detailsFormat === undefined ? {} : { bodyFormat: authored.detailsFormat }),
      kind: node.kind,
      status: node.status,
      evidence: [],
      ...(authored.sources ? { sources: authored.sources } : {}),
      technical: { presentation: DIAGRAM_CARD_PRESENTATION, ...node.technical },
    };
  });
  const authoredEdges = new Map(
    (source.relations ?? []).map((edge) => [edge.id, edge]),
  );
  const edges = drawing.edges.map(({ displayText, authoredText, ...edge }) => {
    const authored = authoredEdges.get(edge.id);
    return {
      ...edge,
      evidence: [],
      ...(authored.details === undefined ? {} : { body: authored.details }),
      ...(authored.detailsFormat === undefined ? {} : { bodyFormat: authored.detailsFormat }),
      ...(authored.sources === undefined ? {} : { sources: authored.sources }),
    };
  });
  const layout = {
    ...drawing.layout,
    presentation: { version: 1, ...drawing.layout.presentation },
  };
  const model = parseAndValidate({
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
  // The view owns these semantic fields; projectedModel adds them to the page.
  const { title: _title, question: _question, ...page } = drawing.page;
  const chain = parseAndValidateChain(
    {
      schemaVersion: 3,
      ...(source.question === undefined ? {} : { question: source.question }),
      rootViewId: source.id,
      views: [
        {
          id: source.id,
          title: source.title,
          ...(source.question === undefined ? {} : { question: source.question }),
          family: 'semantic',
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
          page: { version: 1, ...page },
        },
      ],
      links: [],
    },
    model,
  );
  return { model, chain };
}
