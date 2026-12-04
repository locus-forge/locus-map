import { SCENARIO_PROFILE } from '../contract/presentationProfile.js';
import { parseAndValidate } from '../contract/index.js';
import { jsonHash } from '../bundle/safety.js';
import { edgeLabel } from './identity.js';
import { normalizedText, presentationEdgeLabel } from './presentation.js';
import { isDiagramPresentationProfile } from '../contract/diagramPresentation.js';
import { relationLabelText } from './relationLabels.js';

// Only this process capability authorizes synchronous cue consumers. Nothing
// serializable in a model/scene can manufacture admission for another object.
const admitted = new WeakMap();
const graphemes = new Intl.Segmenter('und', { granularity: 'grapheme' });
const whitespace = /\s/u;
const emojiPart = /[\p{Extended_Pictographic}\p{Emoji_Presentation}\p{Regional_Indicator}\p{Emoji_Modifier}\u200d\ufe0f\u20e3]/u;

function rendererWordSplitPoints(authored) {
  const characters = [...authored];
  const graphemeBoundaries = new Set([0]);
  let boundary = 0;
  for (const { segment } of graphemes.segment(authored)) {
    boundary += [...segment].length;
    graphemeBoundaries.add(boundary);
  }
  const splitBefore = Array(characters.length).fill(false);
  let start = 0;
  while (start < characters.length) {
    if (whitespace.test(characters[start])) { start++; continue; }
    let end = start + 1;
    while (end < characters.length && !whitespace.test(characters[end])) end++;
    if (!emojiPart.test(characters.slice(start, end).join(''))) {
      for (let index = start + 1; index < end; index++) splitBefore[index] = graphemeBoundaries.has(index);
    }
    start = end;
  }
  return splitBefore;
}

// Native wrapping may replace one authored ASCII space with one line feed, or
// split a renderer-breakable word at a grapheme boundary. Emoji-bearing words
// remain whole, and no retained whitespace can acquire an adjacent line feed.
// No horizontal character is normalized: class and run length remain authored.
function matchesRendererReflow(authored, visible) {
  const expected = [...authored];
  const rendered = [...visible.replace(/\r\n?/gu, '\n')];
  const splitBefore = rendererWordSplitPoints(authored);
  let expectedIndex = 0;
  let renderedIndex = 0;
  while (expectedIndex < expected.length && renderedIndex < rendered.length) {
    if (rendered[renderedIndex] === expected[expectedIndex]) {
      expectedIndex++;
      renderedIndex++;
      continue;
    }
    if (expected[expectedIndex] === ' ' && rendered[renderedIndex] === '\n') {
      expectedIndex++;
      renderedIndex++;
      continue;
    }
    if (rendered[renderedIndex] === '\n' && splitBefore[expectedIndex]
      && rendered[renderedIndex + 1] === expected[expectedIndex]) {
      expectedIndex++;
      renderedIndex += 2;
      continue;
    }
    return false;
  }
  return expectedIndex === expected.length && renderedIndex === rendered.length;
}
export function hasEdgeCues(model) {
  // Raw callers still reach the contract's descriptor-based JSON checks; do not
  // invoke a hostile layout/catalog getter just to choose an admission route.
  if (!model || typeof model !== 'object') return false;
  const layout = Object.getOwnPropertyDescriptor(model, 'layout')?.value;
  return Boolean(layout && typeof layout === 'object' && Object.getOwnPropertyDescriptor(layout, 'edgeCues')?.value);
}

export class CueAdmissionError extends Error {
  constructor(code, message) { super(message); this.name = 'CueAdmissionError'; this.code = code; this.diagnostics = [{ code, path: '/layout/edgeCues', message }]; }
}

export function requireCueAdmission(model) {
  if (hasEdgeCues(model) && !admitted.has(model)) throw new CueAdmissionError('CUE_ADMISSION_REQUIRED', 'Use await admitCueModel or an asynchronous scene/bundle entrypoint before a synchronous cue operation.');
  return model;
}

/** Non-circular approval identity; geometry is deliberately outside this domain. */
export async function cueApprovalHash(input) {
  const model = parseAndValidate(input);
  if (!hasEdgeCues(model)) throw new CueAdmissionError('CUE_MODE_REQUIRED', 'The model has no reviewed cue catalog.');
  const { layout, ...semantic } = model;
  const { sourcePacketHash, ...edgeCues } = layout.edgeCues;
  return jsonHash({ model: semantic, edgeCues });
}

/** Detach and freeze before hashing, then admit the exact returned model object.
 * Integrity is not authenticated source-review acceptance. */
export async function admitCueModel(input) {
  if (admitted.has(input)) return input;
  const model = parseAndValidate(input);
  if (!hasEdgeCues(model)) return model;
  if (await cueApprovalHash(model) !== model.layout.edgeCues.sourcePacketHash) throw new CueAdmissionError('CUE_APPROVAL_HASH_MISMATCH', 'The cue review snapshot differs from its declared approval hash. Renew author and independent source-review acceptance.');
  const display = Object.freeze(Object.fromEntries(model.edges.map(edge => {
    const text = edgeLabel({ ...edge, condition: model.layout.edgeCues.entries[edge.id]?.cue ?? edge.condition }, model.layout.family);
    return [edge.id, Object.freeze({ display: presentationEdgeLabel(model, text), authored: normalizedText(text).replace(/\n/gu, ' ') })];
  })));
  admitted.set(model, display);
  return model;
}

// A copied branch condition remains canonical, but need not be printed twice.
// This rule is deliberately limited to the unaccepted scenario candidate.
function scenarioEdgeText(model, edge) {
  return model.presentationProfile === SCENARIO_PROFILE && edge.condition === edge.label
    ? edge.label : edgeLabel(edge, model.layout.family);
}

/** Shared input for corridor sizing, native labels and expected drift text. */
export function resolveEdgeDisplay(model, edge) {
  requireCueAdmission(model);
  if (isDiagramPresentationProfile(model.presentationProfile)) return relationLabelText(model, edge);
  return hasEdgeCues(model) ? admitted.get(model)[edge.id].display : presentationEdgeLabel(model, scenarioEdgeText(model, edge));
}

/** Stable semantic copy for persistence checks; presentation wrapping is not part of it. */
export function resolveEdgeAuthoredText(model, edge) {
  requireCueAdmission(model);
  if (isDiagramPresentationProfile(model.presentationProfile)) return relationLabelText(model, edge);
  return hasEdgeCues(model)
    ? admitted.get(model)[edge.id].authored
    : normalizedText(scenarioEdgeText(model, edge)).replace(/\n/gu, ' ');
}

/** Guarded visible-text equivalence; exact authored originalText is checked by
 * cue coherence separately. This is not the legacy no-cue drift normalizer. */
export function matchesCueReflow(model, edge, text) {
  requireCueAdmission(model);
  return typeof text === 'string' && matchesRendererReflow(admitted.get(model)[edge.id].authored, text);
}
