import test from 'node:test';
import assert from 'node:assert/strict';
import { gardenSource } from '../../examples/compact-tree/map.mjs';
import { compileDiagramSource, parseDiagramSourceText, validateDiagramSource } from '../../src/authoring/diagramSource.js';
import { printPlantumlSource } from '../../src/authoring/printPlantumlSource.js';
import { MapAuthoringError } from '../../src/authoring/mapAuthoring.js';

const table = { columns: [{ id: 'name', label: 'Plant' }], rows: [{ nodeId: 'herbs', cells: { name: 'Mint' } }] };
const source = () => ({ ...gardenSource(), readingTable: structuredClone(table) });

test('source parsing and direct compilation admit a detached table on the view', () => {
  const input = source();
  for (const value of [validateDiagramSource(input), parseDiagramSourceText(JSON.stringify(input)), input]) {
    const { model, chain } = compileDiagramSource(value);
    assert.deepEqual(chain.views[0].readingTable, table);
    assert.notEqual(chain.views[0].readingTable, input.readingTable);
    assert.deepEqual(chain.views[0].readingTree, input.readingTree);
    assert.equal(model.readingTable, undefined);
  }
});

test('Map keeps the Draw parser diagnostics and validates table input before compilation', () => {
  const input = source();
  const text = JSON.stringify(input).replace('"Plant"', '"Plant","label":"Other"');
  assert.throws(() => parseDiagramSourceText(text), error => error instanceof MapAuthoringError
    && error.diagnostics[0].path === '/readingTable/columns/0/label');
  input.readingTable.rows[0].nodeId = 'missing';
  for (const action of [() => compileDiagramSource(input), () => validateDiagramSource(input), () => parseDiagramSourceText(JSON.stringify(input))]) {
    assert.throws(action, error => error instanceof MapAuthoringError && error.diagnostics[0].code === 'INVALID_READING_TABLE');
  }
  Object.defineProperty(input, 'readingTable', { get() { assert.fail('Accessor executed'); } });
  assert.throws(() => validateDiagramSource(input), error => error instanceof MapAuthoringError && error.diagnostics[0].code === 'JSON_VALUE_REQUIRED');
});

test('validateDiagramSource deep-freezes readingTable and printPlantumlSource reports TEXT_NOT_REPRESENTABLE', () => {
  const validated = validateDiagramSource(source());
  assert.equal(Object.isFrozen(validated.readingTable), true);
  assert.equal(Object.isFrozen(validated.readingTable.rows[0].cells), true);
  assert.throws(() => printPlantumlSource(source()), error => error instanceof MapAuthoringError
    && error.diagnostics[0].code === 'TEXT_NOT_REPRESENTABLE'
    && error.diagnostics[0].path === '/readingTable');
});
