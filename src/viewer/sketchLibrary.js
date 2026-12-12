import { cardTemplate, sameCardTemplate } from './cardTemplate.js';
import defaultLibrary from './sketchLibraryDefaults.json' with { type: 'json' };

export const SKETCH_LIBRARY_STORAGE_KEY = 'locus-map:sketch-library:v1';
export const SKETCH_LIBRARY_STORAGE_VERSION = 1;
export const DEFAULT_SKETCH_LIBRARY = defaultLibrary;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isValidLibraryElement(element) {
  return isPlainObject(element)
    && typeof element.id === 'string'
    && element.id.length > 0
    && typeof element.type === 'string'
    && element.type.length > 0
    && typeof element.x === 'number'
    && Number.isFinite(element.x)
    && typeof element.y === 'number'
    && Number.isFinite(element.y);
}

function sanitizeLibraryItem(item) {
  if (!isPlainObject(item)) return null;
  if (typeof item.id !== 'string' || item.id.trim().length === 0) return null;
  if (!Array.isArray(item.elements) || item.elements.length === 0) return null;
  const elements = [];
  for (const element of item.elements) {
    if (!isValidLibraryElement(element)) return null;
    if (element.isDeleted !== true) elements.push(element);
  }
  if (elements.length === 0) return null;
  return {
    id: item.id,
    status: item.status === 'published' ? 'published' : 'unpublished',
    created: typeof item.created === 'number' && Number.isFinite(item.created) ? item.created : 0,
    ...(typeof item.name === 'string' ? { name: item.name } : {}),
    elements: structuredClone(elements),
  };
}

function dedupeLibraryItems(items) {
  const seen = new Set();
  const unique = [];
  for (const item of items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    unique.push(item);
  }
  return unique;
}

function sameLibraryElements(left, right) {
  if (left.elements.length !== right.elements.length) return false;
  return left.elements.every((element, index) => {
    const other = right.elements[index];
    return element.id === other.id
      && element.versionNonce !== undefined
      && element.versionNonce === other.versionNonce;
  });
}

function defaultStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export const DEFAULT_SKETCH_LIBRARY_ITEMS = Object.freeze(
  dedupeLibraryItems((defaultLibrary?.libraryItems ?? []).map(sanitizeLibraryItem).filter(Boolean)),
);

function readStoredRecord(storage) {
  if (!storage || typeof storage.getItem !== 'function') return null;
  let raw;
  try {
    raw = storage.getItem(SKETCH_LIBRARY_STORAGE_KEY);
  } catch {
    return null;
  }

  if (typeof raw !== 'string' || raw.length === 0) return null;
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  return parseRecord(parsed);
}

function parseRecord(parsed) {
  if (!isPlainObject(parsed) || parsed.version !== SKETCH_LIBRARY_STORAGE_VERSION) return null;
  if (!Array.isArray(parsed.libraryItems) || !Array.isArray(parsed.seededIds)) return null;
  const seededIds = [...new Set(parsed.seededIds.filter(id => typeof id === 'string' && id.length > 0))];
  const sanitized = [];
  for (const entry of parsed.libraryItems) {
    const valid = sanitizeLibraryItem(entry);
    if (valid) sanitized.push(valid);
  }
  // Treat a non-empty list where every entry is corrupt as a malformed record.
  if (parsed.libraryItems.length > 0 && sanitized.length === 0) return null;
  return {
    version: SKETCH_LIBRARY_STORAGE_VERSION,
    seededIds,
    libraryItems: dedupeLibraryItems(sanitized),
  };
}

/** Load persisted sketch library items, seeding unseeded defaults without duplicating or reviving deleted defaults. */
export function loadSketchLibrary({ storage = defaultStorage(), defaults = DEFAULT_SKETCH_LIBRARY_ITEMS } = {}) {
  const defaultItems = dedupeLibraryItems(defaults.map(sanitizeLibraryItem).filter(Boolean));
  const stored = readStoredRecord(storage);
  if (!stored) return structuredClone(defaultItems);
  const seeded = new Set(stored.seededIds);
  const existingIds = new Set(stored.libraryItems.map(item => item.id));
  const missingDefaults = defaultItems.filter(item =>
    !seeded.has(item.id)
    && !existingIds.has(item.id)
    && !stored.libraryItems.some(existing => sameLibraryElements(existing, item)),
  );
  return structuredClone([...stored.libraryItems, ...missingDefaults]);
}

/** Persist the current native Excalidraw library items and remember every seeded default template ID. */
export function saveSketchLibrary(libraryItems, { storage = defaultStorage(), defaults = DEFAULT_SKETCH_LIBRARY_ITEMS } = {}) {
  if (!Array.isArray(libraryItems)) return false;
  if (!storage || typeof storage.setItem !== 'function') return false;
  const stored = readStoredRecord(storage);
  const defaultIds = defaults.map(item => item?.id).filter(id => typeof id === 'string' && id.length > 0);
  const seededIds = [...new Set([...(stored?.seededIds ?? []), ...defaultIds])];
  const sanitized = dedupeLibraryItems(libraryItems.map(sanitizeLibraryItem).filter(Boolean));
  const payload = {
    version: SKETCH_LIBRARY_STORAGE_VERSION,
    seededIds,
    libraryItems: sanitized,
  };
  try {
    storage.setItem(SKETCH_LIBRARY_STORAGE_KEY, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

async function withLibraryLock(operation) {
  const locks = globalThis.window?.navigator?.locks;
  return locks ? locks.request(SKETCH_LIBRARY_STORAGE_KEY, operation) : operation();
}

export async function addCardTemplate(elements, nodeId, { storage = defaultStorage() } = {}) {
  const template = cardTemplate(elements, nodeId);
  if (!template) return 'unsupported';
  try {
    return await withLibraryLock(() => {
      // Do not repair, drop or overwrite an unreadable personal palette.
      const raw = storage.getItem(SKETCH_LIBRARY_STORAGE_KEY);
      if (raw !== null) {
        const existing = JSON.parse(raw);
        const record = parseRecord(existing);
        if (!record || record.libraryItems.length !== existing.libraryItems.length) return 'failed';
        if (record.libraryItems.some(item => sameCardTemplate(item, template))) return 'duplicate';
        // Preserve the user's original items and deleted defaults verbatim.
        existing.libraryItems.unshift(template);
        storage.setItem(SKETCH_LIBRARY_STORAGE_KEY, JSON.stringify(existing));
      } else {
        storage.setItem(SKETCH_LIBRARY_STORAGE_KEY, JSON.stringify({
          version: SKETCH_LIBRARY_STORAGE_VERSION,
          seededIds: DEFAULT_SKETCH_LIBRARY_ITEMS.map(item => item.id),
          libraryItems: [template, ...DEFAULT_SKETCH_LIBRARY_ITEMS],
        }));
      }
      return 'added';
    });
  } catch {
    return 'failed';
  }
}

/** A workspace can keep multiple native editors mounted with different library snapshots. */
export function sketchLibraryBinding(initialData, options) {
  const initial = loadSketchLibrary(options).flatMap(item => {
    try { return options?.restoreItem ? options.restoreItem(item) : [item]; }
    catch { return []; }
  });
  let previous = new Map(initial.map(item => [item.id, item]));
  let initializing = true;
  return {
    initialData: { ...initialData, libraryItems: initial },
    async onLibraryChange(items) {
      const next = new Map(items.map(item => [item.id, item]));
      if (initializing) {
        // The SDK reports its restored palette on mount, including when it is empty.
        initializing = false;
        previous = next;
        return;
      }
      const persist = () => {
        const latest = new Map(loadSketchLibrary(options).map(item => [item.id, item]));
        for (const id of previous.keys()) {
          if (!next.has(id)) latest.delete(id);
        }
        const merged = [];
        for (const [id, item] of next) {
          if (!previous.has(id) || JSON.stringify(item) !== JSON.stringify(previous.get(id))) merged.push(item);
          else if (latest.has(id)) merged.push(latest.get(id));
          latest.delete(id);
        }
        const saved = saveSketchLibrary([...merged, ...latest.values()], options);
        if (saved) previous = next;
        return saved;
      };
      try {
        const saved = await withLibraryLock(persist);
        if (!saved) options?.onWriteError?.();
      } catch { options?.onWriteError?.(); }
    },
  };
}
