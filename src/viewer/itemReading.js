function own(record, id) {
  return record && Object.hasOwn(record, id) ? record[id] : undefined;
}

export function itemMaterials(reading, id) {
  return own(reading?.items, id) ?? [];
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
