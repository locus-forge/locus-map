import { isDiagramPresentationProfile } from '../contract/diagramPresentation.js';
import { isLinkedMarkdown } from '../contract/readingMaterials.js';

function own(record, id) {
  return record && Object.hasOwn(record, id) ? record[id] : undefined;
}

const trimmed = value => (typeof value === 'string' ? value.trim() : '');

export function itemMaterials(reading, id) {
  return own(reading?.items, id) ?? [];
}

export function canReadLinkedMarkdownBinding(binding) {
  return Boolean(
    binding?.linkedMarkdownAvailable !== false
    && typeof binding?.client?.readOriginalMarkdown === 'function',
  );
}

export function isCardFaceFallbackNote({ model, focusKind, item }) {
  if (focusKind !== 'node' || !model || !item) return false;
  if (!isDiagramPresentationProfile(model.presentationProfile)) return false;
  if (item.bodyFormat) return false;
  const body = trimmed(item.body);
  return Boolean(body && body === trimmed(item.technical?.responsibility));
}

/**
 * Suppress fallback card-face Note text only when it merely repeats responsibility
 * above readable non-canvas documentation on a diagram card profile.
 */
export function hasRedundantCardFaceNote({
  model,
  focusKind,
  item,
  readingIds = itemMaterials(model?.reading, item?.id),
  canReadLinkedMarkdown = false,
  failedLinkedMarkdownIds = null,
}) {
  if (!isCardFaceFallbackNote({ model, focusKind, item })) return false;
  return readingIds.some(id => {
    const file = own(model.reading?.files, id);
    if (!file) return false;
    if (file.kind === 'markdown' || file.kind === 'report') return true;
    return Boolean(isLinkedMarkdown(file) && canReadLinkedMarkdown && !failedLinkedMarkdownIds?.has(id));
  });
}

/** Direct selection respects author order. Explicit Inspect always opens the reader. */
export function primaryPreview(reading, id, target) {
  const [first] = itemMaterials(reading, id);
  if (first !== undefined) {
    const file = own(reading.files, first);
    return file?.kind === 'canvas' ? { file } : null;
  }
  return target && !target.disabled ? { target } : null;
}

export function itemSources(reading, readingIds, item) {
  const assigned = new Set(readingIds.map(id => own(reading?.files, id)?.sourcePath?.trim()).filter(Boolean));
  const all = Array.isArray(item.sources) ? item.sources : [];
  const citedSources = all.filter(source => typeof source !== 'string' || !assigned.has(source.trim()));
  return {
    citedSources,
    attachedCitedCount: all.length - citedSources.length,
    sourceCount: citedSources.length + item.evidence.length,
  };
}
