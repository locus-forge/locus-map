import { isPlainText, isReservedKey } from './safety.js';

const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]*$/u;
const INVISIBLE = /[\u200b-\u200f\u202a-\u202e\u2060\u2063\u2066-\u2069\ufeff]/u;
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const has = (value, key) => record(value) && Object.hasOwn(value, key);

const validId = value => typeof value === 'string' && value.length >= 1 && value.length <= 128
  && ID.test(value) && !isReservedKey(value);

function text(value, path, maximum, report) {
  if (typeof value !== 'string') return report('INVALID_TYPE', path, 'Expected a string.');
  if (!value.trim() || value.length > maximum) report('OUT_OF_RANGE', path, `Text must contain 1–${maximum} characters.`);
  if (!isPlainText(value) || INVISIBLE.test(value)) report('INVALID_TEXT', path, 'Use visible plain text without markup or control characters.');
}

function exact(value, path, required, optional, report) {
  if (!record(value)) { report('INVALID_TYPE', path, 'Expected a JSON object.'); return false; }
  for (const field of required) if (!has(value, field)) report('REQUIRED_FIELD', `${path}/${field}`, 'Required field is missing.');
  for (const field of Object.keys(value)) if (![...required, ...optional].includes(field)) report('UNKNOWN_FIELD', `${path}/${field}`, 'Unsupported page field.');
  return true;
}

/** The page draws its question on the canvas, so it keeps a bounded length. */
export const PAGE_QUESTION_CHARACTERS = 4_096;

/** Page prose belongs to a projected view and references its admitted graph. */
export function validatePage(model, report) {
  const page = model?.page;
  if (page === undefined) return;
  if (!exact(page, '/page', ['version', 'title'], ['question', 'eyebrow', 'footer', 'notes', 'legend', 'geometry'], report)) return;
  if (page.version !== 1) report('UNSUPPORTED_PAGE_VERSION', '/page/version', 'Only page version 1 is supported.');
  text(page.title, '/page/title', 256, report);
  if (has(page, 'question')) text(page.question, '/page/question', PAGE_QUESTION_CHARACTERS, report);
  if (has(page, 'eyebrow')) text(page.eyebrow, '/page/eyebrow', 120, report);
  if (has(page, 'footer')) text(page.footer, '/page/footer', 1_024, report);
  if (has(page, 'geometry')) {
    const geometry = page.geometry;
    if (exact(geometry, '/page/geometry', ['version', 'parts'], [], report)) {
      if (geometry.version !== 1) report('UNSUPPORTED_PAGE_GEOMETRY_VERSION', '/page/geometry/version', 'Only protected page geometry version 1 is supported.');
      if (!record(geometry.parts)) report('INVALID_TYPE', '/page/geometry/parts', 'Expected an ID-keyed protected geometry catalog.');
      else {
        const entries = Object.entries(geometry.parts);
        if (entries.length > 512) report('OUT_OF_RANGE', '/page/geometry/parts', 'Protected geometry allows at most 512 parts.');
        for (const [id, value] of entries.slice(0, 512)) {
          const path = `/page/geometry/parts/${id.replaceAll('~', '~0').replaceAll('/', '~1')}`;
          if (typeof id !== 'string' || !id || id.length > 512 || isReservedKey(id)) report('INVALID_ID', path, 'Protected geometry needs a bounded scene element ID.');
          if (!exact(value, path, ['dx', 'dy', 'width', 'height'], [], report)) continue;
          for (const field of ['dx', 'dy', 'width', 'height']) if (!Number.isFinite(value[field])
            || Math.abs(value[field]) > 1_000_000 || ['width', 'height'].includes(field) && value[field] < 0) {
            report('INVALID_PAGE_GEOMETRY', `${path}/${field}`, 'Protected geometry values must be finite, bounded and nonnegative in size.');
          }
        }
      }
    }
  }

  const nodes = new Set(Array.isArray(model.nodes) ? model.nodes.map(node => node?.id) : []);
  const edges = new Set(Array.isArray(model.edges) ? model.edges.map(edge => edge?.id) : []);
  const areas = new Map((model.layout?.areas ?? []).map(area => [area?.id, area]));
  const noteIds = new Set();
  const cellNotes = [];
  if (has(page, 'notes')) {
    if (!Array.isArray(page.notes) || page.notes.length > 16) report('INVALID_PAGE_NOTES', '/page/notes', 'Declare at most 16 page notes.');
    for (const [index, note] of (Array.isArray(page.notes) ? page.notes : []).slice(0, 16).entries()) {
      const path = `/page/notes/${index}`;
      if (!exact(note, path, ['id', 'text'], ['area', 'cell', 'below', 'tone', 'groupOffset'], report)) continue;
      if (!validId(note.id)) report('INVALID_ID', `${path}/id`, 'Use a stable page-note ID.');
      if (noteIds.has(note.id)) report('DUPLICATE_ID', `${path}/id`, 'Page-note IDs must be unique.');
      noteIds.add(note.id);
      text(note.text, `${path}/text`, 1_024, report);
      if (has(note, 'tone') && !['normal', 'aside'].includes(note.tone)) report('INVALID_VALUE', `${path}/tone`, 'Expected normal or aside.');
      if (has(note, 'area') && !areas.has(note.area)) report('BROKEN_REFERENCE', `${path}/area`, 'Page note area must name a declared area.');
      if (has(note, 'below') && !nodes.has(note.below)) report('BROKEN_REFERENCE', `${path}/below`, 'Page note below must name a node in this view.');
      if (has(note, 'cell')) {
        const cell = note.cell;
        if (!Array.isArray(cell) || ![2, 3].includes(cell.length)
          || cell.some((value, cellIndex) => !Number.isInteger(value) || value < (cellIndex === 2 ? 1 : 0) || value > (cellIndex === 2 ? 64 : 63))) {
          report('INVALID_GRID_CELL', `${path}/cell`, 'A note cell is [row, column, optional span] within 0–63.');
        }
        if (model.layout?.mode !== 'grid') report('GRID_CELL_CONFLICT', `${path}/cell`, 'Page note cells require grid mode.');
        if (Array.isArray(cell) && [2, 3].includes(cell.length) && cell.every(Number.isInteger)) cellNotes.push({ note, path });
      }
      if (has(note, 'cell') && has(note, 'below')) report('GRID_CELL_CONFLICT', path, 'Page note cell and below placement are mutually exclusive.');
      if (has(note, 'groupOffset')) {
        if (!has(note, 'below')) report('LAYOUT_MODE_CONFLICT', `${path}/groupOffset`, 'Only a below-note may retain an admitted whole-group placement.');
        if (exact(note.groupOffset, `${path}/groupOffset`, ['dx', 'dy'], [], report)) {
          for (const field of ['dx', 'dy']) if (!Number.isFinite(note.groupOffset[field])
            || Math.abs(note.groupOffset[field]) > 1_000_000) {
            report('INVALID_PAGE_GEOMETRY', `${path}/groupOffset/${field}`, 'Protected note translations must be finite and bounded.');
          }
        }
      }
      if (has(note, 'area') && has(note, 'below') && areas.get(note.area)?.nodeIds?.includes(note.below) !== true) {
        report('AREA_NOTE_MEMBERSHIP', path, 'A page note attached below a node must use that node’s direct area.');
      }
    }
  }
  const gridCells = record(model.layout?.grid?.cells) ? Object.values(model.layout.grid.cells) : [];
  for (const [index, { note, path }] of cellNotes.entries()) {
    const [row, column, declaredSpan] = note.cell, span = declaredSpan ?? 1;
    if (column + span > 64) report('OUT_OF_RANGE', `${path}/cell`, 'Page note column span must stay within columns 0–63.');
    for (let covered = column; covered < Math.min(64, column + span); covered += 1) {
      if (!gridCells.some(cell => Array.isArray(cell) && cell[1] === covered)) report('LAYOUT_COVERAGE', `${path}/cell`, `Spanning note references empty column ${covered}.`);
    }
    if (gridCells.some(cell => Array.isArray(cell) && cell[0] === row && cell[1] >= column && cell[1] < column + span)) report('GRID_CELL_CONFLICT', `${path}/cell`, 'Page note cell overlaps a node cell.');
    for (const other of cellNotes.slice(0, index).map(item => item.note)) {
      const [otherRow, otherColumn, otherDeclaredSpan] = other.cell, otherSpan = otherDeclaredSpan ?? 1;
      if (row === otherRow && column < otherColumn + otherSpan && otherColumn < column + span) report('GRID_CELL_CONFLICT', `${path}/cell`, 'Page note cell overlaps another page note.');
    }
  }

  if (!has(page, 'legend') || page.legend === false) return;
  const legend = page.legend;
  if (!exact(legend, '/page/legend', ['mode'], ['title', 'position', 'items'], report)) return;
  if (!['auto', 'declared'].includes(legend.mode)) report('INVALID_VALUE', '/page/legend/mode', 'Expected auto or declared.');
  if (legend.mode === 'auto' && has(legend, 'items')) report('LAYOUT_MODE_CONFLICT', '/page/legend/items', 'Auto legend items are generated; use declared mode for authored items.');
  if (has(legend, 'title')) text(legend.title, '/page/legend/title', 120, report);
  if (has(legend, 'position') && !['bottom', 'bottom-right'].includes(legend.position)) report('INVALID_VALUE', '/page/legend/position', 'Expected bottom or bottom-right.');
  if (legend.mode === 'declared' && !Array.isArray(legend.items)) report('REQUIRED_FIELD', '/page/legend/items', 'Declared legend mode requires items.');
  if (has(legend, 'items')) {
    if (!Array.isArray(legend.items) || legend.items.length > 128) report('INVALID_LEGEND', '/page/legend/items', 'Declare at most 128 legend items.');
    const itemIds = new Set();
    for (const [index, item] of (Array.isArray(legend.items) ? legend.items : []).slice(0, 128).entries()) {
      const path = `/page/legend/items/${index}`;
      if (!exact(item, path, ['id', 'label', 'sample'], [], report)) continue;
      if (!validId(item.id)) report('INVALID_ID', `${path}/id`, 'Use a stable legend item ID.');
      if (itemIds.has(item.id)) report('DUPLICATE_ID', `${path}/id`, 'Legend item IDs must be unique.');
      itemIds.add(item.id);
      text(item.label, `${path}/label`, 256, report);
      if (!record(item.sample)) { report('INVALID_TYPE', `${path}/sample`, 'Legend sample must be an object.'); continue; }
      const keys = ['node', 'relation', 'area'].filter(key => has(item.sample, key));
      if (keys.length !== 1 || Object.keys(item.sample).length !== 1) {
        report('INVALID_LEGEND', `${path}/sample`, 'Legend sample must name exactly one node, relation, or area.');
        continue;
      }
      const [kind] = keys;
      const catalog = kind === 'node' ? nodes : kind === 'relation' ? edges : new Set(areas.keys());
      if (!catalog.has(item.sample[kind])) report('BROKEN_REFERENCE', `${path}/sample/${kind}`, `Unknown ${kind} legend sample.`);
    }
  }
}
