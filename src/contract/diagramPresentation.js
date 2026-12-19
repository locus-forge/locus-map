import { isIconId } from '@locus-forge/locus-draw/assets/browser';
import {
  supportsNodeAppearance, isPlainText, hasEditorialCardOptions, EDITORIAL_V3_PROFILE,
  EDITORIAL_V4_PROFILE, EDITORIAL_V5_PROFILE, C4_MODERN_PROFILE, C4_MODERN_V2_PROFILE,
  EDITORIAL_TONES, cardSizesForProfile, RELATION_SHAPES, effectiveRelationShape,
  C4_REFERENCE_PROFILE, EDITORIAL_PROFILE, EDITORIAL_V2_PROFILE, TASK_CARD_PROFILE,
  isEditorialPresentationProfile, supportsCardWidthControl, NODE_WIDTH_MIN, NODE_WIDTH_MAX,
  FIT_TITLE_MIN_CAP, FIT_TITLE_MAX_CAP,
} from '@locus-forge/locus-draw/source';
import { DIAGRAM_CARD_PRESENTATION } from './presentationProfile.js';
export { C4_REFERENCE_PROFILE, DIAGRAM_CARD_PRESENTATION, EDITORIAL_PROFILE, EDITORIAL_V2_PROFILE, TASK_CARD_PROFILE, isEditorialPresentationProfile };
export const DIAGRAM_PRESENTATION_PROFILES = Object.freeze([C4_REFERENCE_PROFILE, EDITORIAL_PROFILE, EDITORIAL_V2_PROFILE, EDITORIAL_V3_PROFILE, EDITORIAL_V4_PROFILE, EDITORIAL_V5_PROFILE, C4_MODERN_PROFILE, C4_MODERN_V2_PROFILE, TASK_CARD_PROFILE]);

export const isDiagramPresentationProfile = value => DIAGRAM_PRESENTATION_PROFILES.includes(value);

export const usesSequenceCards = model => model?.layout?.family === 'sequence' && !model.page
  && isDiagramPresentationProfile(model.presentationProfile);

export function relationPresentation(model, edgeId) {
  return model.layout?.presentation?.relations?.[edgeId] ?? Object.freeze({
    display: true,
    line: 'solid',
    colour: 'default',
  });
}

export function diagramRouting(model) {
  return model.layout?.presentation?.routing ?? 'orthogonal';
}

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const own = (value, key) => record(value) && Object.hasOwn(value, key);

/** Closed model-side presentation contract for packet-free diagram profiles. */
export function validateDiagramPresentation(model, report) {
  const presentation = model?.layout?.presentation;
  const supportsWidths = supportsCardWidthControl(model?.presentationProfile);
  if (!supportsWidths) {
    for (const field of ['nodeWidths', 'cardWidthPolicy']) {
      if (own(presentation, field)) report('PROFILE_KIND', `/layout/presentation/${field}`, 'This profile does not support card width controls.');
    }
  }
  if (!isDiagramPresentationProfile(model?.presentationProfile)) {
    if (own(presentation, 'nodeAppearance')) report('INVALID_NODE_APPEARANCE', '/layout/presentation/nodeAppearance', 'Node appearance requires a supported diagram profile.');
    if (['straight', 'curved'].includes(presentation?.routing)
      || record(presentation?.relations) && Object.values(presentation.relations).some(choice => ['straight', 'curved'].includes(choice?.shape)))
      report('UNSUPPORTED_ROUTE_STYLE', '/layout/presentation', 'Straight and curved shapes require a C4 or editorial profile.');
    return;
  }
  const fail = (code, path, message) => report(code, path, message);
  const exact = (value, path, required, optional = []) => {
    if (!record(value)) { fail('INVALID_TYPE', path, 'Expected a JSON object.'); return false; }
    for (const key of required) if (!own(value, key)) fail('REQUIRED_FIELD', `${path}/${key}`, 'Required field is missing.');
    for (const key of Object.keys(value)) if (![...required, ...optional].includes(key)) fail('UNKNOWN_FIELD', `${path}/${key}`, 'Field is not supported by the diagram presentation contract.');
    return true;
  };
  const oneOf = (value, path, values) => {
    if (!values.includes(value)) fail('INVALID_VALUE', path, `Expected one of: ${values.join(', ')}.`);
  };
  if (!exact(presentation, '/layout/presentation', ['version', 'nodeSizes', 'relations', 'routing'], ['accent', 'nodeTones', 'nodeAppearance', 'cardWidthPolicy', 'nodeWidths', 'boundaryCorners'])) return;
  if (presentation.version !== 1) fail('UNSUPPORTED_VERSION', '/layout/presentation/version', 'Only diagram presentation version 1 is supported.');
  oneOf(presentation.routing, '/layout/presentation/routing', RELATION_SHAPES);
  if (['straight', 'curved'].includes(presentation.routing) && model.layout.family !== 'semantic') fail('UNSUPPORTED_ROUTE_STYLE', '/layout/presentation/routing', 'New shapes require the semantic family.');
  if (own(presentation, 'boundaryCorners')) {
    if (model.presentationProfile !== C4_REFERENCE_PROFILE) fail('PROFILE_KIND', '/layout/presentation/boundaryCorners', 'Boundary corner style is supported only on c4-reference-v1.');
    else oneOf(presentation.boundaryCorners, '/layout/presentation/boundaryCorners', ['square', 'rounded']);
  }

  const nodeIds = new Set(Array.isArray(model.nodes) ? model.nodes.map(node => node?.id) : []);
  const nodes = new Map(Array.isArray(model.nodes) ? model.nodes.map(node => [node?.id, node]) : []);
  if (!record(presentation.nodeSizes)) fail('INVALID_TYPE', '/layout/presentation/nodeSizes', 'Expected an ID-keyed node-size catalog.');
  else {
    for (const [id, size] of Object.entries(presentation.nodeSizes)) {
      if (!nodeIds.has(id)) fail('BROKEN_REFERENCE', `/layout/presentation/nodeSizes/${id}`, 'Node size references an unknown node.');
      oneOf(size, `/layout/presentation/nodeSizes/${id}`, cardSizesForProfile(model.presentationProfile));
    }
    for (const id of nodeIds) if (!own(presentation.nodeSizes, id)) fail('LAYOUT_COVERAGE', '/layout/presentation/nodeSizes', `Node size is missing for ${String(id)}.`);
  }

  if (supportsWidths && own(presentation, 'cardWidthPolicy')) {
    const policy = presentation.cardWidthPolicy, path = '/layout/presentation/cardWidthPolicy';
    if (exact(policy, path, ['mode'], ['maxWidth', 'hexagonMaxWidth'])) {
      oneOf(policy.mode, path + '/mode', ['tier', 'fit-title']);
      for (const key of ['maxWidth', 'hexagonMaxWidth']) {
        if (!own(policy, key)) continue;
        if (policy.mode !== 'fit-title') fail('INVALID_VALUE', path + '/' + key, 'Only fit-title accepts width limits.');
        else if (!Number.isFinite(policy[key]) || policy[key] < FIT_TITLE_MIN_CAP || policy[key] > FIT_TITLE_MAX_CAP)
          fail('OUT_OF_RANGE', path + '/' + key, `Expected a width limit from ${FIT_TITLE_MIN_CAP} to ${FIT_TITLE_MAX_CAP}.`);
      }
    }
  }
  if (supportsWidths && own(presentation, 'nodeWidths')) {
    const path = '/layout/presentation/nodeWidths';
    if (!record(presentation.nodeWidths)) fail('INVALID_TYPE', path, 'Expected an ID-keyed card width catalog.');
    else for (const [id, width] of Object.entries(presentation.nodeWidths)) {
      if (!nodeIds.has(id)) fail('BROKEN_REFERENCE', path + '/' + id, 'Card width references a node outside this view.');
      if (!Number.isFinite(width) || width < NODE_WIDTH_MIN || width > NODE_WIDTH_MAX)
        fail('OUT_OF_RANGE', path + '/' + id, `Expected a card width from ${NODE_WIDTH_MIN} to ${NODE_WIDTH_MAX}.`);
    }
  }

  if (own(presentation, 'nodeAppearance')) {
    const path = '/layout/presentation/nodeAppearance';
    if (!supportsNodeAppearance(model.presentationProfile) || !record(presentation.nodeAppearance)) {
      fail('INVALID_NODE_APPEARANCE', path, 'Node appearance needs an ID-keyed catalog on a supported profile.');
    } else for (const [id, appearance] of Object.entries(presentation.nodeAppearance)) {
      const node = nodes.get(id), entry = path + '/' + id;
      if (!node) fail('BROKEN_REFERENCE', entry, 'Appearance references a node outside this view.');
      if (!exact(appearance, entry, [], ['iconId', 'badge', 'shape'])) continue;
      if (!Object.keys(appearance).length) fail('INVALID_NODE_APPEARANCE', entry, 'Supply at least one appearance field.');
      if (own(appearance, 'iconId') && !isIconId(appearance.iconId)) fail('INVALID_ICON', entry + '/iconId', 'Use a canonical Draw icon ID.');
      if (own(appearance, 'badge')) {
        const badge = appearance.badge;
        if (!isPlainText(badge) || !badge || badge !== badge.trim() || [...badge].length > 24
          || /[\p{Cc}\p{Zl}\p{Zp}\u200b-\u200f\u202a-\u202e\u2060\u2063\u2066-\u2069\ufeff]/u.test(badge))
          fail('INVALID_BADGE', entry + '/badge', 'Use 1–24 trimmed single-line characters.');
      }
      if (own(appearance, 'shape')) {
        const shape = appearance.shape;
        if (!(shape === 'card' || shape === 'cylinder' && node?.technical?.type === 'Data Store'
          || shape === 'document' && node?.technical?.type === 'Artifact'
          || shape === 'hexagon' && ['component', 'decision'].includes(node?.kind)))
          fail('INVALID_NODE_SHAPE', entry + '/shape', 'Card shape conflicts with the declared node role.');
      }
    }
  }
  if (own(presentation, 'nodeTones')) {
    const path = '/layout/presentation/nodeTones';
    if (!hasEditorialCardOptions(model.presentationProfile) || !record(presentation.nodeTones)) {
      fail('INVALID_TONES', path, 'Card tones require an ID-keyed catalog on an editorial profile that supports tones.');
    } else for (const [id, tone] of Object.entries(presentation.nodeTones)) {
      if (!nodeIds.has(id)) fail('BROKEN_REFERENCE', path, 'Tone references an unknown node.');
      if (id === presentation.accent) fail('TONE_CONFLICT', path, 'Choose either a tone or an accent for this card.');
      oneOf(tone, path + '/' + id, EDITORIAL_TONES);
    }
  }
  const edges = new Map(Array.isArray(model.edges) ? model.edges.map(edge => [edge?.id, edge]) : []);
  if (!record(presentation.relations)) fail('INVALID_TYPE', '/layout/presentation/relations', 'Expected an ID-keyed relation presentation catalog.');
  else {
    for (const [id, choice] of Object.entries(presentation.relations)) {
      const path = `/layout/presentation/relations/${id}`;
      if (!edges.has(id)) fail('BROKEN_REFERENCE', path, 'Relation presentation references an unknown edge.');
      if (!exact(choice, path, ['display', 'line', 'colour'], ['labelPosition', 'ports', 'shape'])) continue;
      if (own(choice, 'shape')) oneOf(choice.shape, `${path}/shape`, RELATION_SHAPES);
      const shape = effectiveRelationShape(choice, presentation.routing);
      if (['straight', 'curved'].includes(shape) && model.layout.family !== 'semantic') fail('UNSUPPORTED_ROUTE_STYLE', `${path}/shape`, 'New shapes require the semantic family.');
      if (shape === 'straight' && model.layout.routes?.[id]?.waypoints !== undefined) fail('SHAPE_ROUTE_CONFLICT', `/layout/routes/${id}/waypoints`, 'Straight relations cannot declare waypoints.');
      if (typeof choice.display !== 'boolean') fail('INVALID_TYPE', `${path}/display`, 'display must be boolean.');
      const edge = edges.get(id);
      if (choice.display === true && edge && !edge.label && !edge.technology) fail('LABEL_EMPTY', `${path}/display`, 'A visible relation label needs label or technology text.');
      oneOf(choice.line, `${path}/line`, ['solid', 'dashed', 'dotted']);
      oneOf(choice.colour, `${path}/colour`, ['default', 'api', 'accent', 'muted']);
      if (own(choice, 'labelPosition')) {
        if (choice.labelPosition !== 'auto') {
          const anchor = choice.labelPosition, anchorPath = `${path}/labelPosition`;
          if (exact(anchor, anchorPath, ['at', 'side', 'gap'])) {
            if (!Number.isFinite(anchor.at) || anchor.at < 0.1 || anchor.at > 0.9) fail('OUT_OF_RANGE', `${anchorPath}/at`, 'Label anchor fraction must be from 0.1 to 0.9.');
            oneOf(anchor.side, `${anchorPath}/side`, ['above', 'below', 'left', 'right']);
            if (!Number.isFinite(anchor.gap) || anchor.gap < 8 || anchor.gap > 24) fail('OUT_OF_RANGE', `${anchorPath}/gap`, 'Label anchor gap must be from 8 to 24.');
          }
        }
      }
      if (own(choice, 'ports') && exact(choice.ports, `${path}/ports`, [], ['from', 'to'])) for (const end of ['from', 'to']) {
        if (!own(choice.ports, end)) continue;
        const port = choice.ports[end], portPath = `${path}/ports/${end}`;
        if (exact(port, portPath, ['side', 'at'])) {
          oneOf(port.side, `${portPath}/side`, ['top', 'right', 'bottom', 'left']);
          if (!Number.isFinite(port.at) || port.at < 0.1 || port.at > 0.9) fail('OUT_OF_RANGE', `${portPath}/at`, 'Port fraction must be from 0.1 to 0.9.');
        }
      }
    }
    for (const id of edges.keys()) if (!own(presentation.relations, id)) fail('LAYOUT_COVERAGE', '/layout/presentation/relations', `Relation presentation is missing for ${String(id)}.`);
  }

  if (isEditorialPresentationProfile(model.presentationProfile)) {
    if (!own(presentation, 'accent')) {
      if (model.presentationProfile === EDITORIAL_PROFILE) fail('ACCENT_REQUIRED', '/layout/presentation/accent', 'Editorial presentation requires one accent node.');
    } else if (!nodeIds.has(presentation.accent)) fail('BROKEN_REFERENCE', '/layout/presentation/accent', 'Accent references an unknown node.');
    else if (nodes.get(presentation.accent)?.technical?.external === true) fail('ACCENT_EXTERNAL', '/layout/presentation/accent', 'Editorial accent must reference an internal node.');
  } else if (own(presentation, 'accent')) fail('PROFILE_KIND', '/layout/presentation/accent', 'C4 presentation does not accept an accent node.');
}
