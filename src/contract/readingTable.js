import { isPlainText, isReservedKey } from './safety.js';

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const keys = (value, allowed) => record(value) && Object.keys(value).every(key => allowed.includes(key));
const invisible = /[\u200b-\u200f\u202a-\u202e\u2060\u2063\u2066-\u2069\ufeff]/u;
const text = (value, limit) => isPlainText(value) && Boolean(value.trim()) && value.length <= limit && !invisible.test(value);
const list = (value, limit) => Array.isArray(value) && value.length >= 1 && value.length <= limit;
const stableId = id => typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u.test(id) && !isReservedKey(id);
const tones = ['ok', 'bad', 'warn', 'info', 'neutral'];

function catalogProblem(items, columns) {
  const ids = new Set();
  for (const item of items) {
    if (!keys(item, columns ? ['id', 'label', 'align'] : ['id', 'label']) || !stableId(item.id) || ids.has(item.id))
      return 'Each entry needs a unique stable id and supported fields.';
    if (!text(item.label, columns ? 120 : 64)) return 'Each entry needs a nonempty plain text label within the length limit.';
    if ('align' in item && !['left', 'right'].includes(item.align)) return 'Choose left or right alignment.';
    ids.add(item.id);
  }
  return null;
}

function validCell(value) {
  if (typeof value === 'string') return text(value, 256);
  return keys(value, ['text', 'subtext', 'tone']) && text(value.text, 256)
    && (!('subtext' in value) || text(value.subtext, 256))
    && (!('tone' in value) || tones.includes(value.tone));
}

export function readingTableProblem(table, nodeIds) {
  if (!keys(table, ['columns', 'rows', 'defaultMode', 'filters'])) return 'Expected a reading table with supported fields.';
  if ('defaultMode' in table && !['table', 'canvas'].includes(table.defaultMode)) return 'Choose table or canvas for defaultMode.';
  if (!list(table.columns, 8)) return 'Declare 1–8 columns.';
  const columnProblem = catalogProblem(table.columns, true);
  if (columnProblem) return 'Invalid columns. ' + columnProblem;
  const columns = new Set(table.columns.map(column => column.id));
  const filters = table.filters;
  if ('filters' in table) {
    if (!keys(filters, ['allLabel', 'options']) || !list(filters.options, 16)
      || ('allLabel' in filters && !text(filters.allLabel, 64))) return 'Declare 1–16 filter options and an optional plain text allLabel (at most 64 characters).';
    const filterProblem = catalogProblem(filters.options, false);
    if (filterProblem) return 'Invalid filters. ' + filterProblem;
  }
  const options = new Set(filters?.options.map(option => option.id));
  if (!list(table.rows, 500)) return 'Declare 1–500 rows.';
  const available = new Set(nodeIds);
  for (const [index, row] of table.rows.entries()) {
    const location = 'Row ' + (index + 1) + ': ';
    if (!keys(row, ['nodeId', 'cells', 'filter', 'dividerBefore']) || !available.delete(row.nodeId))
      return location + 'Use supported fields and a distinct nodeId from this view.';
    if ('filter' in row && !options.has(row.filter)) return location + 'Unknown filter.';
    if ('dividerBefore' in row && typeof row.dividerBefore !== 'boolean') return location + 'dividerBefore must be boolean.';
    if (!record(row.cells) || !Object.keys(row.cells).length) return location + 'Declare at least one cell.';
    for (const [id, cell] of Object.entries(row.cells)) {
      if (!columns.has(id)) return location + 'Unknown column ' + id + '.';
      if (!validCell(cell)) return location + 'Invalid text, subtext or tone in column ' + id + '.';
    }
  }
  return null;
}

export function validateReadingTable(table, nodeIds, path = '/readingTable') {
  const message = readingTableProblem(table, nodeIds);
  return message ? { valid: false, diagnostics: [{ code: 'INVALID_READING_TABLE', path, message }] }
    : { valid: true, diagnostics: [] };
}
