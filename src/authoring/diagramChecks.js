import { presentation as drawPresentation } from '@locus-forge/locus-draw/scene';
import { inspectDiagramLayout } from './diagramLayoutChecks.js';
import { inspectDrawSceneLayout } from './drawSceneLayoutChecks.js';
import { ADJACENT_DETOUR_WARN_RATIO, inspectAreaLayout, ROUTE_DETOUR_WARN_RATIO } from '../adapter/areas.js';
import { inspectPageLayout } from '../adapter/page.js';
import { isGuideElement } from '../adapter/presentation.js';
import { savedCardTemplate, supportedCardPresentation } from '../adapter/cards/template.js';
import { TASK_CARD_PROFILE, isDiagramPresentationProfile, isEditorialPresentationProfile, relationPresentation } from '../contract/diagramPresentation.js';
import { isDrawSceneProfile } from '../contract/presentationProfile.js';
import { isLinkedMarkdown } from '../contract/readingMaterials.js';
import { sceneBounds } from '../viewer/camera.js';
import { filterCanvasLegendElements } from '../viewer/canvasLegend.js';
import {
  DEFAULT_CONTENTS_RAIL_WIDTH,
  DESKTOP_VIEWER_CANVAS,
  DESKTOP_VIEWER_CHROME_HEIGHT,
  DESKTOP_VIEWER_WINDOW,
  fitZoomForBounds,
} from '../viewer/fit.js';
import { evaluateInspectorPolicy } from './inspectorPolicy.js';

const hasInspectorReadingMaterial = (model, id) => {
  const items = model.reading?.items;
  const refs = items && Object.hasOwn(items, id) ? items[id] : null;
  if (!Array.isArray(refs)) return false;
  const files = model.reading?.files;
  return refs.some(ref => {
    const file = files && Object.hasOwn(files, ref) ? files[ref] : null;
    return Boolean(file && (file.kind !== 'original' || isLinkedMarkdown(file)));
  });
};

const TEXT_PX = Object.freeze({
  name: 13,
  body: 10,
  technology: 10,
  relation: 10,
  tag: 9,
  note: 9,
  legend: 9,
  footer: 9,
  title: 22,
});

export const DIAGRAM_READABILITY = Object.freeze({
  // Reference camera for Fit statistics. Only explicit single-screen output uses its dimensions.
  viewport: Object.freeze({ width: 1600, height: 1000 }),
  // Realistic 1280x800 desktop Viewer window with the 284 px Contents rail open (996x718 visible canvas).
  desktopViewer: Object.freeze({
    window: DESKTOP_VIEWER_WINDOW,
    contentsRailWidth: DEFAULT_CONTENTS_RAIL_WIDTH,
    chromeHeight: DESKTOP_VIEWER_CHROME_HEIGHT,
    canvas: DESKTOP_VIEWER_CANVAS,
  }),
  fit: Object.freeze({ warnBelow: 0.70, failBelow: 0.55 }),
  textPx: TEXT_PX,
  sceneTextMinPx: Math.min(...Object.values(TEXT_PX)),
});

const pair = (parent, child) => `${parent}\u0000${child}`;

export function containmentAncestorPairs(model) {
  const children = new Map(model.nodes.map(node => [node.id, []]));
  for (const edge of model.edges.filter(edge => edge.kind === 'contains')) children.get(edge.from)?.push(edge.to);
  const result = new Set();
  for (const parent of children.keys()) {
    const pending = [...(children.get(parent) ?? [])], seen = new Set();
    while (pending.length) {
      const child = pending.pop();
      if (seen.has(child)) continue;
      seen.add(child); result.add(pair(parent, child));
      pending.push(...(children.get(child) ?? []));
    }
  }
  return result;
}

const check = (code, severity, passed, ids, value, limit) => ({ code, severity, passed, ids, value, limit });

/** Only Editorial semantic views ask for a missing path. Every explicitly declared card path is checked below. */
export const expectsMainPath = (profile, family = 'semantic') =>
  isEditorialPresentationProfile(profile) && family === 'semantic';

/** Resolve reading scale and Fit check mode across interactive (100% ADR-008), Contents-aware overview, and fixed single-screen delivery. */
export function resolveReadingMode({
  singleScreen,
  multiScreen,
  overview,
  sourceOverview,
  inferredOverview = false,
} = {}) {
  if (singleScreen !== undefined && typeof singleScreen !== 'boolean') {
    throw new RangeError('singleScreen must be a boolean when provided.');
  }
  if (multiScreen !== undefined && typeof multiScreen !== 'boolean') {
    throw new RangeError('multiScreen must be a boolean when provided.');
  }
  if (overview !== undefined && typeof overview !== 'boolean') {
    throw new RangeError('overview must be a boolean when provided.');
  }
  if (sourceOverview !== undefined && typeof sourceOverview !== 'boolean') {
    throw new RangeError('sourceOverview must be a boolean when provided.');
  }
  if (typeof singleScreen === 'boolean' && typeof multiScreen === 'boolean' && singleScreen === multiScreen) {
    throw new RangeError('singleScreen and multiScreen contradict each other when both are set to the same boolean.');
  }
  const strictSingle = singleScreen === true || multiScreen === false;
  if (overview === true && strictSingle) {
    throw new RangeError('overview and singleScreen select incompatible reading modes.');
  }
  if (overview === true && multiScreen === true) {
    throw new RangeError('overview and multiScreen select incompatible reading modes.');
  }
  if (strictSingle) return 'single-screen';
  if (overview === true) return 'overview';
  if (overview === false || multiScreen === true) return 'interactive';
  if (sourceOverview === true) return 'overview';
  if (sourceOverview === false) return 'interactive';
  if (inferredOverview === true) return 'overview';
  return 'interactive';
}

/** Interactive source maps default to zoomable/pannable readiness; opt into fixed single-screen framing explicitly. */
export function isSingleScreenMode(options = {}) {
  return resolveReadingMode(options) === 'single-screen';
}

// Authoring-only path: geometry comes from the final card shapes, never source cells.
function mainPathChecks(model, scene, mainPath) {
  const declared = Array.isArray(mainPath) && mainPath.length > 0;
  const hasEdges = Array.isArray(model?.edges) && model.edges.length > 0;
  const missing = expectsMainPath(model.presentationProfile, model.layout?.family ?? 'semantic') && (declared || hasEdges)
    ? [check('MAIN_PATH_MISSING', 'warning', declared, [], declared, true)] : [];
  if (!declared) return missing;
  const cards = new Map(scene.elements.filter(element => {
    const mapping = element.customData?.locusMap;
    return !element.isDeleted && mapping?.kind === 'node' && mapping.role === 'shape';
  }).map(element => [element.customData.locusMap.semanticId, element]));
  const center = (card, axis) => card[axis] + card[axis === 'x' ? 'width' : 'height'] / 2;
  const path = mainPath.map(id => cards.get(id));
  const entry = path[0], result = path.at(-1);
  const axis = Math.abs(center(result, 'x') - center(entry, 'x')) >= Math.abs(center(result, 'y') - center(entry, 'y')) ? 'x' : 'y';
  const transverse = axis === 'x' ? 'y' : 'x', size = transverse === 'x' ? 'width' : 'height';
  const sign = delta => Math.abs(delta) <= 8 ? 0 : Math.sign(delta);
  const steps = path.slice(1).map((card, i) => {
    const previous = path[i];
    const overlap = Math.max(card[transverse] + card[size] * 0.1, previous[transverse] + previous[size] * 0.1)
      <= Math.min(card[transverse] + card[size] * 0.9, previous[transverse] + previous[size] * 0.9);
    return [sign(center(card, axis) - center(previous, axis)),
      overlap ? 0 : Math.sign(center(card, transverse) - center(previous, transverse))];
  });
  const turns = mainPath.slice(1, -1).filter((_, i) => steps[i].some((sign, j) => sign !== steps[i + 1][j]));
  const before = model.nodes.filter(node => center(cards.get(node.id), axis) < center(entry, axis) - 8).map(node => node.id);
  const after = model.nodes.filter(node => center(cards.get(node.id), axis) > center(result, axis) + 8).map(node => node.id);
  const links = new Set(model.edges.flatMap(edge => [pair(edge.from, edge.to), pair(edge.to, edge.from)]));
  const gaps = mainPath.slice(1).flatMap((id, i) => links.has(pair(mainPath[i], id)) ? [] : [[mainPath[i], id]]);
  return [
    check('MAIN_PATH_TURNS', 'warning', turns.length === 0, turns, turns.length, 0),
    check('MAIN_PATH_ENTRY_NOT_FIRST', 'warning', before.length === 0, before, before.length, 0),
    check('MAIN_PATH_RESULT_NOT_LAST', 'warning', after.length === 0, after, after.length, 0),
    check('MAIN_PATH_GAP', 'warning', gaps.length === 0, [...new Set(gaps.flat())], gaps.length, 0),
    ...missing,
  ];
}

const normalizedConditionText = text => text.normalize('NFC').toLowerCase().replace(/\s+/gu, ' ').trim();

function conditionInLabel(edge) {
  const condition = normalizedConditionText(edge.condition).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}\\p{M}\\p{Pc}])${condition}(?![\\p{L}\\p{N}\\p{M}\\p{Pc}])`, 'u');
  return pattern.test(normalizedConditionText(edge.label ?? ''));
}

const TITLE_ORPHAN_LINE_RATIO = 0.35;
const TITLE_SINGLE_WORD_BALANCE_RATIO = 0.55;
const TITLE_NAME_ROLES = new Set(['name', 'label']);
const COMPOSITE_CARD_ROLES = new Set(['card-outline', 'card-fold', 'card-cap']);

function profileWiderCardOption(profile) {
  if (!profile || !supportedCardPresentation(profile)) return null;
  const template = savedCardTemplate(profile);
  const baseWidth = template?.card?.width;
  if (!Number.isFinite(baseWidth)) return null;
  if (Number.isFinite(template?.extraWide?.width) && template.extraWide.width > baseWidth) {
    return { size: 'extra-wide', width: template.extraWide.width };
  }
  if (Number.isFinite(template?.card?.wideWidth) && template.card.wideWidth > baseWidth) {
    return { size: 'wide', width: template.card.wideWidth };
  }
  return null;
}

/** Flag awkward automatic title wraps without nagging over intentional breaks or balanced two-line titles. */
export function inspectTitleWraps(model, scene) {
  const elements = Array.isArray(scene?.elements) ? scene.elements : [];
  const shapesById = new Map();
  const compositeIds = new Set();
  const outlinesById = new Map();
  const foldsById = new Set();
  const glyphIds = new Set();
  for (const element of elements) {
    const mapping = element?.customData?.locusMap;
    if (element?.isDeleted || mapping?.kind !== 'node') continue;
    if (mapping.role === 'shape') shapesById.set(mapping.semanticId, element);
    if (COMPOSITE_CARD_ROLES.has(mapping.role)) compositeIds.add(mapping.semanticId);
    if (mapping.role === 'card-outline') outlinesById.set(mapping.semanticId, element);
    if (mapping.role === 'card-fold') foldsById.add(mapping.semanticId);
    if (typeof mapping.role === 'string' && mapping.role.startsWith('icon-')) glyphIds.add(mapping.semanticId);
  }
  const nodesById = new Map((model?.nodes ?? []).map(node => [node.id, node]));
  const profile = model?.presentationProfile;
  const widerOption = profileWiderCardOption(profile);
  const templateCard = profile && supportedCardPresentation(profile) ? savedCardTemplate(profile)?.card : null;
  const findings = [];
  for (const element of elements) {
    const mapping = element?.customData?.locusMap;
    if (element?.type !== 'text' || element.isDeleted || mapping?.kind !== 'node' || !TITLE_NAME_ROLES.has(mapping.role)) continue;
    if (typeof element.text !== 'string' || !Number.isFinite(element.fontSize) || element.fontSize <= 0) continue;
    const lines = element.text.replace(/\r\n?/gu, '\n').split('\n').map(line => line.trim()).filter(Boolean);
    if (lines.length <= 1) continue;
    const modelNode = nodesById.get(mapping.semanticId);
    const explicitBreak = (typeof modelNode?.label === 'string' && /[\r\n]/u.test(modelNode.label))
      || (typeof element.originalText === 'string' && /[\r\n]/u.test(element.originalText));
    if (explicitBreak) continue;

    const rawSingleLine = typeof element.originalText === 'string' && element.originalText.trim()
      ? element.originalText
      : typeof modelNode?.label === 'string' && modelNode.label.trim()
        ? modelNode.label
        : lines.join(' ');
    const singleLineText = rawSingleLine.replace(/\s+/gu, ' ').trim();
    const singleLineWidth = drawPresentation.renderedTextWidth(singleLineText, element.fontSize, element.fontFamily);
    const lineWidths = lines.map(line => drawPresentation.renderedTextWidth(line, element.fontSize, element.fontFamily));
    const firstLineWidth = Math.max(1, lineWidths[0] ?? 0);
    const lastLine = lines.at(-1) ?? '';
    const lastLineWords = lastLine ? lastLine.split(/\s+/u) : [];
    const lastLineWidth = lineWidths.at(-1) ?? 0;

    const shape = shapesById.get(mapping.semanticId);
    const cardWidth = Number.isFinite(shape?.width) ? shape.width : null;
    let recoveredSlotWidth = 0;
    const needsSlotRecovery = (element.textAlign === 'center' && drawPresentation.isTitleFirstProfile(profile))
      || (Boolean(profile) && !isDiagramPresentationProfile(profile));
    if (needsSlotRecovery && cardWidth !== null && templateCard && Number.isFinite(templateCard.padding)) {
      const cut = Math.min(24, cardWidth * 0.12);
      const outline = outlinesById.get(mapping.semanticId);
      const hasFold = foldsById.has(mapping.semanticId);
      const isHexagon = Boolean(outline && Number.isFinite(shape?.x) && outline.x > shape.x + 0.5);
      const iconSpace = glyphIds.has(mapping.semanticId) && Number.isFinite(templateCard.glyphSize)
        ? templateCard.glyphSize + (templateCard.glyphGap ?? 0)
        : 0;
      recoveredSlotWidth = Math.max(0, cardWidth - 2 * (templateCard.padding + (isHexagon ? cut : 0)) - (hasFold ? cut : 0) - iconSpace);
    }
    const allocatedWidth = Math.max(
      Number.isFinite(element.width) && element.width > 0 ? element.width : 0,
      recoveredSlotWidth,
      firstLineWidth,
    );
    const extraWidthPx = Math.max(1, Math.ceil(singleLineWidth - allocatedWidth));

    const isStandardRect = shape?.type === 'rectangle'
      && shape.strokeColor !== 'transparent'
      && !compositeIds.has(mapping.semanticId);
    const hasWiderOption = Boolean(widerOption && isStandardRect && cardWidth !== null && widerOption.width > cardWidth + 1);
    const widerSizeFits = hasWiderOption && extraWidthPx <= widerOption.width - cardWidth;

    const referenceWidth = Math.max(allocatedWidth, firstLineWidth);
    const slotRatio = lastLineWidth / referenceWidth;
    const singleWordOrphan = lastLineWords.length === 1
      && lastLineWidth / firstLineWidth < TITLE_SINGLE_WORD_BALANCE_RATIO;

    const reasons = [];
    if (lines.length >= 3) reasons.push('many-lines');
    if (lines.length === 2 && widerSizeFits) reasons.push('wider-size-fits');
    if (lines.length === 2 && (singleWordOrphan || slotRatio < TITLE_ORPHAN_LINE_RATIO)) {
      reasons.push('orphan-wrap');
    }
    if (!reasons.length) continue;

    findings.push({
      id: mapping.semanticId,
      lines: lines.length,
      reasons,
      cardWidth: cardWidth === null ? null : Math.round(cardWidth),
      extraWidthPx,
      ...(hasWiderOption ? { suggestedSize: widerOption.size } : {}),
    });
  }
  return findings;
}

const TONE_SATURATION_LIMITS = Object.freeze({
  minNodes: 4,
  maxAlertShare: 0.5,
  maxColoredShare: 0.6,
});
const MAX_UPPERCASE_TAG_CHARS = 18;
const DENSE_BODY_LINES = 3;
const DENSE_BODY_CHARS = 120;

/** Flag editorial boards flooded with negative/caution or colored card fills instead of a neutral base. */
export function inspectToneSaturation(model) {
  const nodes = Array.isArray(model?.nodes) ? model.nodes : [];
  const total = nodes.length;
  const presentation = model?.layout?.presentation ?? {};
  const nodeTones = presentation.nodeTones ?? {};
  const accent = presentation.accent;
  const negativeIds = [];
  const cautionIds = [];
  const positiveIds = [];
  const accentIds = [];
  for (const node of nodes) {
    const tone = nodeTones[node.id];
    if (tone === 'negative') negativeIds.push(node.id);
    else if (tone === 'caution') cautionIds.push(node.id);
    else if (tone === 'positive') positiveIds.push(node.id);
    else if (accent && node.id === accent) accentIds.push(node.id);
  }
  const alertIds = [...negativeIds, ...cautionIds];
  const coloredIds = [...alertIds, ...positiveIds, ...accentIds];
  const alertShare = total > 0 ? alertIds.length / total : 0;
  const coloredShare = total > 0 ? coloredIds.length / total : 0;
  const saturated = total >= TONE_SATURATION_LIMITS.minNodes
    && (alertShare >= TONE_SATURATION_LIMITS.maxAlertShare || coloredShare >= TONE_SATURATION_LIMITS.maxColoredShare);
  return {
    saturated,
    ids: saturated ? (alertShare >= TONE_SATURATION_LIMITS.maxAlertShare ? alertIds : coloredIds) : [],
    value: {
      negative: negativeIds.length,
      caution: cautionIds.length,
      colored: coloredIds.length,
      total,
      alertShare: Number(alertShare.toFixed(4)),
      coloredShare: Number(coloredShare.toFixed(4)),
    },
    limit: TONE_SATURATION_LIMITS,
  };
}

/** Flag cards that stack tag/badge + technology + dense body together or use overlong ALL-CAPS tags. */
export function inspectCardSlotOverload(model) {
  const nodes = Array.isArray(model?.nodes) ? model.nodes : [];
  const nodeAppearance = model?.layout?.presentation?.nodeAppearance ?? {};
  const findings = [];
  for (const node of nodes) {
    const tag = typeof node?.technical?.tag === 'string' ? node.technical.tag.trim() : '';
    const technology = typeof node?.technical?.technology === 'string' ? node.technical.technology.trim() : '';
    const badge = typeof nodeAppearance?.[node.id]?.badge === 'string' ? nodeAppearance[node.id].badge.trim() : '';
    const body = typeof node?.technical?.responsibility === 'string' ? node.technical.responsibility.trim() : '';
    const bodyLines = body ? body.replace(/\r\n?/gu, '\n').split('\n').filter(line => line.trim()).length : 0;
    const bodyChars = [...body].length;
    const denseBody = bodyLines >= DENSE_BODY_LINES || bodyChars >= DENSE_BODY_CHARS;
    const reasons = [];
    if (tag && [...tag].length > MAX_UPPERCASE_TAG_CHARS && tag === tag.toUpperCase() && /\p{Lu}/u.test(tag)) {
      reasons.push('overlong-uppercase-tag');
    }
    if ((tag || badge) && technology && denseBody) reasons.push('stacked-slots');
    if (tag && badge && technology) reasons.push('stacked-metadata');
    if (!reasons.length) continue;
    findings.push({
      id: node.id,
      reasons,
      slots: {
        hasTag: Boolean(tag),
        hasBadge: Boolean(badge),
        hasTechnology: Boolean(technology),
        bodyLines,
        bodyChars,
      },
    });
  }
  return findings;
}

const positiveFinite = value => (Number.isFinite(value) && value > 0 ? value : null);

const OVERVIEW_REMEDIATION_HINT =
  'Decompose dense detail into a compact overview plus linked child views or maps (locus-map.toml [[links]] / parent, or multi-view chain.links), '
  + 'or pass --multi-screen (or overview: false in the source) to explicitly acknowledge a scrollable 100%-scale detail map.';

function measureDesktopViewerFit(model, scene, browserMeasurement) {
  const { window: viewerWindow, canvas } = DIAGRAM_READABILITY.desktopViewer;
  const referenceZoom = positiveFinite(browserMeasurement?.fitZoom);
  const elements = Array.isArray(scene?.elements) ? scene.elements : [];
  const visible = referenceZoom !== null
    ? filterCanvasLegendElements(model, elements).filter(element => element && !element.isDeleted && !isGuideElement(model, element))
    : [];
  const bounds = visible.length ? sceneBounds(visible) : null;
  const zoom = bounds
    ? positiveFinite(Number(fitZoomForBounds(bounds, canvas, 0).toFixed(6)))
    : null;
  return {
    window: viewerWindow,
    canvas,
    zoom,
    minTextPx: null,
    minTextPxByRole: {},
  };
}

function viewportAndFitChecks({ browserMeasurement, officialBrowser, readingMode, viewerFit }) {
  const strictSingleScreen = readingMode === 'single-screen';
  const strictOverview = readingMode === 'overview';
  const viewport = browserMeasurement?.viewport, png = browserMeasurement?.png;
  const zoom = positiveFinite(browserMeasurement?.fitZoom);
  const rows = [
    check('OFFICIAL_RENDER', 'error', officialBrowser === true, [], officialBrowser === true, true),
    strictSingleScreen
      ? check('PNG_VIEWPORT', 'error', viewport?.width === DIAGRAM_READABILITY.viewport.width
        && viewport?.height === DIAGRAM_READABILITY.viewport.height
        && png?.width === viewport.width && png?.height === viewport.height, [], png ?? null, DIAGRAM_READABILITY.viewport)
      : check('PNG_DIMENSIONS', 'error', Number.isSafeInteger(png?.width) && png.width > 0
        && Number.isSafeInteger(png?.height) && png.height > 0, [], png ?? null, { minSide: 1 }),
    check('DEVICE_SCALE', 'error', browserMeasurement?.deviceScaleFactor === 1, [],
      browserMeasurement?.deviceScaleFactor ?? null, 1),
  ];
  if (strictSingleScreen) {
    rows.push(
      check('FIT_ZOOM_MIN', 'error', zoom !== null && zoom >= DIAGRAM_READABILITY.fit.failBelow,
        [], zoom, { min: DIAGRAM_READABILITY.fit.failBelow }),
      check('FIT_ZOOM_WARNING', 'warning', zoom !== null && zoom >= DIAGRAM_READABILITY.fit.warnBelow,
        [], zoom, { min: DIAGRAM_READABILITY.fit.warnBelow }),
    );
  } else if (strictOverview) {
    const viewerZoom = viewerFit.zoom;
    const { canvas } = DIAGRAM_READABILITY.desktopViewer;
    const minPassed = viewerZoom !== null && viewerZoom >= DIAGRAM_READABILITY.fit.failBelow;
    rows.push(
      {
        ...check('VIEWER_FIT_ZOOM_MIN', 'error', minPassed, [], viewerZoom, { min: DIAGRAM_READABILITY.fit.failBelow, canvas }),
        ...(!minPassed ? {
          message: `Overview Fit zoom (${viewerZoom ?? 'unavailable'}) is below ${DIAGRAM_READABILITY.fit.failBelow} `
            + `in a 1280x800 desktop Viewer with Contents open (${canvas.width}x${canvas.height} canvas). ${OVERVIEW_REMEDIATION_HINT}`,
        } : {}),
      },
      check('VIEWER_FIT_ZOOM_WARNING', 'warning', viewerZoom !== null && viewerZoom >= DIAGRAM_READABILITY.fit.warnBelow,
        [], viewerZoom, { min: DIAGRAM_READABILITY.fit.warnBelow, canvas }),
    );
  }
  return rows;
}

function textReadabilityCheck({ ids, minRenderedPx, minSceneUnits, minimum, strictSingleScreen }) {
  const value = positiveFinite(strictSingleScreen ? minRenderedPx : minSceneUnits);
  return check(strictSingleScreen ? 'RENDERED_TEXT_MIN' : 'TEXT_AT_100_PERCENT_MIN', 'error',
    value !== null && value >= minimum, ids, value, { min: minimum });
}

function viewerRenderedTextCheck({ ids, minRenderedPx, minimum }) {
  const value = positiveFinite(minRenderedPx);
  const passed = value !== null && value >= minimum;
  const { canvas } = DIAGRAM_READABILITY.desktopViewer;
  const roleLabel = ids.length ? ` (${ids.join(', ')})` : '';
  return {
    ...check('VIEWER_RENDERED_TEXT_MIN', 'error', passed, ids, value, { min: minimum, canvas }),
    ...(!passed ? {
      message: `Overview text${roleLabel} renders at ${value ?? 'unavailable'} px (minimum ${minimum} px) `
        + `at Fit zoom in a 1280x800 desktop Viewer with Contents open (${canvas.width}x${canvas.height} canvas). ${OVERVIEW_REMEDIATION_HINT}`,
    } : {}),
  };
}

/** Measure used (non-deleted, non-blank) text on a custom draw-scene-v1 scene without inventing card roles. */
function inspectDrawSceneText(scene, zoom) {
  let minimum = Infinity;
  for (const element of scene.elements) {
    if (element.type !== 'text' || element.isDeleted || typeof element.text !== 'string' || !element.text.trim()) continue;
    const fontSize = positiveFinite(element.fontSize);
    if (fontSize === null) {
      return { minSceneUnits: null, minRenderedPx: null };
    }
    minimum = Math.min(minimum, fontSize);
  }
  if (minimum === Infinity) return null;
  const validZoom = positiveFinite(zoom);
  return {
    minSceneUnits: minimum,
    minRenderedPx: validZoom !== null ? Number((minimum * validZoom).toFixed(3)) : null,
  };
}

/** Fixed reader-facing checks over the official restored scene and browser measurements. */
export function evaluateDiagramChecks({
  model,
  scene,
  browserMeasurement,
  layoutDiagnostics = [],
  officialBrowser,
  mainPath,
  multiScreen,
  singleScreen,
  overview,
  sourceOverview,
  inferredOverview = false,
  authoredNoteNodeIds,
  inspectorPolicy,
  topicSourcePrefix,
}) {
  const readingMode = resolveReadingMode({ singleScreen, multiScreen, overview, sourceOverview, inferredOverview });
  const strictSingleScreen = readingMode === 'single-screen';
  const strictOverview = readingMode === 'overview';
  // Both the 1600x1000 reference camera and the realistic 996x718 Contents-open desktop Viewer are measured across all modes.
  const fit = { zoom: positiveFinite(browserMeasurement?.fitZoom), minTextPxByRole: {} };
  const viewerFit = measureDesktopViewerFit(model, scene, browserMeasurement);
  const renderChecks = viewportAndFitChecks({ browserMeasurement, officialBrowser, readingMode, viewerFit });
  if (isDrawSceneProfile(model.presentationProfile)) {
    const checks = renderChecks;
    const sceneText = inspectDrawSceneText(scene, browserMeasurement?.fitZoom);
    const viewerSceneText = inspectDrawSceneText(scene, viewerFit.zoom);
    viewerFit.minTextPx = viewerSceneText ? viewerSceneText.minRenderedPx : null;
    if (sceneText) {
      checks.push(textReadabilityCheck({
        ids: [],
        ...sceneText,
        minimum: DIAGRAM_READABILITY.sceneTextMinPx,
        strictSingleScreen,
      }));
      if (strictOverview) {
        checks.push(viewerRenderedTextCheck({
          ids: [],
          minRenderedPx: viewerFit.minTextPx,
          minimum: DIAGRAM_READABILITY.sceneTextMinPx,
        }));
      }
    }
    const { layout, areaDiagnostics } = inspectDrawSceneLayout(model, scene, {
      ancestorPairs: containmentAncestorPairs(model),
    });
    const countCheck = (code, key) => {
      const value = layout.counts[key];
      const ids = layout.diagnostics.filter(row => row.kind === key).flatMap(row => row.ids);
      checks.push(check(code, 'error', value === 0, ids, value, 0));
    };
    countCheck('CARD_OVERLAP', 'nodeOverlaps');
    countCheck('LABEL_CARD_COLLISION', 'labelNodeOverlaps');
    countCheck('LABEL_LABEL_COLLISION', 'labelLabelOverlaps');
    countCheck('LABEL_EDGE_COLLISION', 'labelEdgeOverlaps');
    countCheck('EDGE_CARD_CROSSING', 'edgeNodeIntersections');

    const escaped = areaDiagnostics.filter(item => item.code === 'AREA_MEMBER_OUTSIDE');
    const enclosed = areaDiagnostics.filter(item => item.code === 'AREA_NONMEMBER_INSIDE');
    checks.push(check('AREA_MEMBER_OUTSIDE', 'error', escaped.length === 0, escaped.flatMap(item => item.ids ?? []), escaped.length, 0));
    checks.push(check('AREA_NONMEMBER_INSIDE', 'warning', enclosed.length === 0, enclosed.flatMap(item => item.ids ?? []), enclosed.length, 0));

    const missingDetails = [
      ...model.nodes.filter(node => !String(node.body ?? '').trim()).map(node => node.id),
      ...model.edges.filter(edge => edge.kind !== 'contains' && !String(edge.body ?? '').trim()).map(edge => edge.id),
    ].filter(id => !hasInspectorReadingMaterial(model, id));
    const missingSources = [
      ...model.nodes,
      ...model.edges.filter(edge => edge.kind !== 'contains'),
    ].filter(item => !Array.isArray(item.sources) || item.sources.length === 0).map(item => item.id);
    checks.push(check('DETAILS_MISSING', 'warning', missingDetails.length === 0, missingDetails, missingDetails.length, 0));
    checks.push(check('SOURCES_MISSING', 'warning', missingSources.length === 0, missingSources, missingSources.length, 0));
    checks.push(...evaluateInspectorPolicy({ model, authoredNoteNodeIds, inspectorPolicy, topicSourcePrefix }));
    return { checks, passed: checks.filter(row => row.severity === 'error').every(row => row.passed), layout, fit, viewerFit };
  }
  const checks = [...mainPathChecks(model, scene, mainPath), ...renderChecks];

  for (const [role, minimum] of Object.entries(DIAGRAM_READABILITY.textPx)) {
    const metric = browserMeasurement?.text?.[role];
    if (!metric) continue; // Empty tiers are excluded.
    fit.minTextPxByRole[role] = positiveFinite(metric.minRenderedPx);
    const minSceneUnits = positiveFinite(metric.minSceneUnits);
    const viewerRenderedPx = viewerFit.zoom !== null && minSceneUnits !== null
      ? positiveFinite(Number((minSceneUnits * viewerFit.zoom).toFixed(3)))
      : null;
    viewerFit.minTextPxByRole[role] = viewerRenderedPx;
    checks.push(textReadabilityCheck({
      ids: [role],
      minRenderedPx: metric.minRenderedPx,
      minSceneUnits: metric.minSceneUnits,
      minimum,
      strictSingleScreen,
    }));
    if (strictOverview) {
      checks.push(viewerRenderedTextCheck({
        ids: [role],
        minRenderedPx: viewerRenderedPx,
        minimum,
      }));
    }
  }
  const roleValues = Object.values(viewerFit.minTextPxByRole);
  viewerFit.minTextPx = roleValues.length && roleValues.every(value => value !== null)
    ? Math.min(...roleValues)
    : null;
  checks.push(check('FONT_MEASUREMENT', 'error', browserMeasurement?.fontsAvailable === true, [], browserMeasurement?.fontsAvailable ?? null, true));
  const overflows = browserMeasurement?.overflows ?? [];
  checks.push(check('CARD_TEXT_OVERFLOW', 'error', overflows.length === 0, overflows.map(row => row.id), overflows.length, 0));

  const titleWraps = inspectTitleWraps(model, scene);
  checks.push({
    ...check(
      'TITLE_WRAP_WARNING',
      'warning',
      titleWraps.length === 0,
      titleWraps.map(row => row.id),
      {
        count: titleWraps.length,
        maxLines: titleWraps.length ? Math.max(...titleWraps.map(row => row.lines)) : 1,
        maxExtraWidthPx: titleWraps.length ? Math.max(...titleWraps.map(row => row.extraWidthPx)) : 0,
      },
      { maxCount: 0 },
    ),
    ...(titleWraps.length ? { details: titleWraps } : {}),
  });

  if (isDiagramPresentationProfile(model.presentationProfile)) {
    const missingDetails = [
      ...model.nodes.filter(node => node.technical?.external !== true && node.body === (node.technical?.responsibility ?? '')).map(node => node.id),
      ...model.edges.filter(edge => relationPresentation(model, edge.id).display && (edge.label || edge.technology) && edge.body === undefined).map(edge => edge.id),
    ].filter(id => !hasInspectorReadingMaterial(model, id));
    const missingSources = [
      ...model.nodes,
      ...model.edges.filter(edge => edge.kind !== 'contains'),
    ].filter(item => !Array.isArray(item.sources) || item.sources.length === 0).map(item => item.id);
    const hiddenConditions = model.edges.filter(edge => typeof edge.condition === 'string' && edge.condition.trim()
      && (!relationPresentation(model, edge.id).display || !conditionInLabel(edge))).map(edge => edge.id);
    checks.push(check('DETAILS_MISSING', 'warning', missingDetails.length === 0, missingDetails, missingDetails.length, 0));
    checks.push(check('SOURCES_MISSING', 'warning', missingSources.length === 0, missingSources, missingSources.length, 0));
    checks.push(check('CONDITION_NOT_VISIBLE', 'warning', hiddenConditions.length === 0, hiddenConditions, hiddenConditions.length, 0));
    if (isEditorialPresentationProfile(model.presentationProfile)) {
      const toneSaturation = inspectToneSaturation(model);
      checks.push(check(
        'TONE_SATURATION_WARNING',
        'warning',
        !toneSaturation.saturated,
        toneSaturation.ids,
        toneSaturation.value,
        toneSaturation.limit,
      ));
    }
    if (model.presentationProfile !== TASK_CARD_PROFILE) {
      const slotOverloads = inspectCardSlotOverload(model);
      checks.push({
        ...check(
          'CARD_SLOT_OVERLOAD_WARNING',
          'warning',
          slotOverloads.length === 0,
          slotOverloads.map(row => row.id),
          { count: slotOverloads.length },
          { maxCount: 0 },
        ),
        ...(slotOverloads.length ? { details: slotOverloads } : {}),
      });
    }
  }

  const endpoints = new Map(model.edges.map(edge => [edge.id, [edge.from, edge.to]]));
  const containsEdgeIds = new Set(model.edges.filter(edge => edge.kind === 'contains').map(edge => edge.id));
  const layout = inspectDiagramLayout(scene, {
    ancestorPairs: containmentAncestorPairs(model),
    edgeEndpoints: endpoints,
    containsEdgeIds,
  });
  const countCheck = (code, key, ids = layout.diagnostics.filter(row => row.kind === key).flatMap(row => row.ids)) => {
    const value = layout.counts[key] ?? layout.readerCounts[key];
    checks.push(check(code, 'error', value === 0, ids, value, 0));
  };
  countCheck('CARD_OVERLAP', 'nodeOverlaps');
  countCheck('LABEL_CARD_COLLISION', 'labelNodeOverlaps');
  countCheck('LABEL_LABEL_COLLISION', 'labelLabelOverlaps');
  countCheck('LABEL_EDGE_COLLISION', 'labelEdgeOverlaps');
  countCheck('EDGE_CARD_CROSSING', 'edgeNodeIntersections');
  countCheck('EDGE_TEXT_CROSSING', 'edgeTextIntersections');
  countCheck('GLYPH_TEXT_OVERLAP', 'glyphTextOverlaps');

  const areaDiagnostics = inspectAreaLayout(model, scene.elements, { checkNoteBoundaries: true });
  const escaped = areaDiagnostics.filter(item => item.code === 'AREA_MEMBER_OUTSIDE');
  const enclosed = areaDiagnostics.filter(item => item.code === 'AREA_NONMEMBER_INSIDE');
  checks.push(check('AREA_MEMBER_OUTSIDE', 'error', escaped.length === 0, escaped.flatMap(item => item.ids ?? []), escaped.length, 0));
  checks.push(check('AREA_NONMEMBER_INSIDE', 'warning', enclosed.length === 0, enclosed.flatMap(item => item.ids ?? []), enclosed.length, 0));
  const noteBoundaries = areaDiagnostics.filter(item => item.code === 'AREA_NOTE_BOUNDARY');
  checks.push({ ...check('AREA_NOTE_BOUNDARY', 'error', noteBoundaries.length === 0,
    noteBoundaries.flatMap(item => item.ids ?? []), noteBoundaries.length, 0),
    diagnostics: noteBoundaries });
  for (const code of ['AREA_ROUTE_OUTSIDE', 'AREA_LABEL_BOUNDARY']) {
    const rows = areaDiagnostics.filter(item => item.code === code);
    checks.push(check(code, 'warning', rows.length === 0, rows.flatMap(item => item.ids ?? []), rows.length, 0));
  }
  const detours = areaDiagnostics.filter(item => item.code === 'EDGE_ROUTE_DETOUR');
  checks.push(check('EDGE_ROUTE_DETOUR', 'warning', detours.length === 0, detours.flatMap(item => item.ids ?? []),
    { count: detours.length, maxRatio: detours.length ? Math.max(...detours.map(item => item.value)) : 0 },
    { maxRatio: ROUTE_DETOUR_WARN_RATIO }));
  const adjacentDetours = areaDiagnostics.filter(item => item.code === 'ADJACENT_EDGE_DETOUR');
  checks.push(check('ADJACENT_EDGE_DETOUR', 'warning', adjacentDetours.length === 0,
    adjacentDetours.flatMap(item => item.ids ?? []),
    { count: adjacentDetours.length, maxRatio: adjacentDetours.length ? Math.max(...adjacentDetours.map(item => item.value)) : 0 },
    { maxRatio: adjacentDetours[0]?.limit ?? ADJACENT_DETOUR_WARN_RATIO }));
  const pageCollisions = inspectPageLayout(model, scene.elements);
  checks.push(check('PAGE_GRAPH_COLLISION', 'error', pageCollisions.length === 0,
    pageCollisions.flatMap(item => item.ids ?? []), pageCollisions.length, 0));

  const noSlots = layoutDiagnostics.filter(row => row.code === 'LABEL_NO_SLOT');
  checks.push(check('LABEL_NO_SLOT', 'error', noSlots.length === 0,
    noSlots.map(row => row.path?.split('/').at(-1)).filter(Boolean), noSlots.length, 0));
  const crossingPairs = layout.counts.edgeCrossings;
  let relationPairs = 0;
  for (let left = 0; left < model.edges.length; left += 1) for (let right = left + 1; right < model.edges.length; right += 1) {
    if (![model.edges[left].from, model.edges[left].to].some(id => id === model.edges[right].from || id === model.edges[right].to)) relationPairs += 1;
  }
  const readerCrossingPairs = crossingPairs + layout.readerCounts.sharedEndpointCrossings;
  checks.push(check('EDGE_CROSSING_WARNING', 'warning', readerCrossingPairs === 0,
    layout.diagnostics.filter(row => ['edgeCrossings', 'sharedEndpointCrossings'].includes(row.kind)).flatMap(row => row.ids), readerCrossingPairs, 0));
  checks.push(check('EDGE_CROSSING_LIMIT', 'error', crossingPairs <= 4 && (relationPairs === 0 || crossingPairs / relationPairs <= 0.20),
    layout.diagnostics.filter(row => row.kind === 'edgeCrossings').flatMap(row => row.ids),
    { pairs: crossingPairs, share: relationPairs ? Number((crossingPairs / relationPairs).toFixed(4)) : 0 },
    { maxPairs: 4, maxShare: 0.20 }));
  checks.push(check('COLLINEAR_SHARED_RUN', 'warning', layout.readerCounts.sharedEdgeRuns === 0,
    layout.diagnostics.filter(row => row.kind === 'sharedEdgeRuns').flatMap(row => row.ids), layout.readerCounts.sharedEdgeRuns, 0));
  const supplementaryComplete = ![...areaDiagnostics, ...pageCollisions].some(item => ['LAYOUT_RESOURCE_LIMIT', 'UNSUPPORTED_ROUTE_GEOMETRY'].includes(item.code));
  checks.push(check('MEASUREMENT_COMPLETE', 'error', layout.complete === true && supplementaryComplete, layout.unsupported,
    { complete: layout.complete && supplementaryComplete, limited: layout.limited || !supplementaryComplete, unsupported: layout.unsupported.length },
    { complete: true, limited: false, unsupported: 0 }));
  checks.push(...evaluateInspectorPolicy({ model, authoredNoteNodeIds, inspectorPolicy, topicSourcePrefix }));
  return { checks, passed: checks.filter(row => row.severity === 'error').every(row => row.passed), layout, fit, viewerFit };
}

export function diagramCheckReport({
  multiScreen,
  singleScreen,
  overview,
  sourceOverview,
  inferredOverview = false,
  status,
  render,
  checks,
  fit,
  viewerFit,
  png,
  outputs,
  diagnostics = [],
  citationChecks = [],
  inspectorPolicy,
  provenance,
}) {
  const readingMode = resolveReadingMode({ singleScreen, multiScreen, overview, sourceOverview, inferredOverview });
  const retained = diagnostics.slice(0, 100);
  return {
    schemaVersion: 1,
    status,
    claims: 'unverified',
    citationChecks,
    ...(inspectorPolicy ? { inspectorPolicy } : {}),
    ...(provenance ? { provenance } : {}),
    render,
    viewport: DIAGRAM_READABILITY.viewport,
    ...(png && { png }),
    readingMode,
    ...(readingMode === 'interactive' ? { readingZoom: 1 } : {}),
    fit: fit ?? { zoom: null, minTextPxByRole: {} },
    ...(viewerFit ? { viewerFit } : {}),
    checks,
    outputs,
    diagnostics: retained,
    diagnosticCount: diagnostics.length,
    omittedDiagnosticCount: Math.max(0, diagnostics.length - retained.length),
  };
}
