import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compileDiagramSource, validateDiagramSource } from '../../src/authoring/diagramSource.js';
import { projectedModel } from '../../src/chain/projection.js';
import { validateModel } from '../../src/contract/index.js';
import { validateChain } from '../../src/chain/validation.js';

const source = JSON.parse(await readFile(new URL('../fixtures/authoring/diagram-source-editorial-grid.map.json', import.meta.url), 'utf8'));

test('page prose, legend, notes and styled partial areas survive the view projection', () => {
  const { model, chain } = compileDiagramSource(validateDiagramSource(source));
  const projection = projectedModel(model, chain.views[0]);
  assert.equal(validateModel(projection).valid, true);
  assert.equal(projection.page.title, source.title);
  assert.equal(projection.page.question, source.question);
  assert.equal(projection.page.legend.items.length, 3);
  assert.equal(projection.page.notes.length, 2);
  assert.equal(projection.layout.mode, 'grid');
  assert.deepEqual(projection.layout.grid.cells, source.layout.cells);
  assert.equal(projection.layout.areas[0].style, 'tinted');
  assert.equal(projection.layout.areas[0].nodeIds.includes('station'), false, 'partial coverage remains declared');
});

test('model admission rejects page reference, grouping and grid drift independently of source parsing', () => {
  const { model, chain } = compileDiagramSource(validateDiagramSource(source));
  const projection = projectedModel(model, chain.views[0]);
  const cases = [
    candidate => { candidate.page.legend.items[0].sample = { node: 'missing' }; },
    candidate => { candidate.page.notes[0].area = 'missing'; },
    candidate => { candidate.page.notes[0].cell = [64, 0, 1]; },
    candidate => { delete candidate.layout.grid.cells.budget; },
    candidate => { candidate.layout.grid.cells.sender = [...candidate.layout.grid.cells.budget]; },
    candidate => { candidate.page.geometry = { version: 1, parts: {}, origins: { group: { x: 0, y: 0 } },
      translations: { group: { dx: Number.NaN, dy: 0 } } }; },
    candidate => { candidate.page.geometry = { version: 1, parts: {}, translations: { group: { dx: 1, dy: 1 } } }; },
  ];
  for (const mutate of cases) {
    const candidate = structuredClone(projection); mutate(candidate);
    assert.equal(validateModel(candidate).valid, false);
  }
  const authoredAuto = structuredClone(source);
  authoredAuto.page.legend.mode = 'auto';
  assert.throws(() => validateDiagramSource(authoredAuto), error => error.diagnostics?.some(item => item.code === 'LAYOUT_MODE_CONFLICT'));
});

test('model and projected-chain admission close every page and placement mode boundary', async () => {
  const { model, chain } = compileDiagramSource(validateDiagramSource(source));
  const projection = projectedModel(model, chain.views[0]);
  const cases = [
    ['REQUIRED_FIELD', candidate => {
      delete candidate.layout.mode; delete candidate.layout.grid; candidate.page.notes = [];
    }],
    ['REQUIRED_FIELD', candidate => { delete candidate.layout.grid; }],
    ['LAYOUT_MODE_CONFLICT', candidate => { candidate.layout.direction = 'LR'; }],
    ['LAYOUT_COVERAGE', candidate => {
      candidate.layout.mode = 'explicit'; delete candidate.layout.grid;
      candidate.layout.positions = { [candidate.nodes[0].id]: { x: 0, y: 0 } };
    }],
    ['LAYOUT_COVERAGE', candidate => { candidate.page.notes[0].cell = [3, 5, 2]; }],
    ['GRID_CELL_CONFLICT', candidate => { candidate.page.notes[0].cell = [...candidate.layout.grid.cells.budget]; }],
    ['LAYOUT_MODE_CONFLICT', candidate => { candidate.page.legend.mode = 'auto'; }],
  ];
  for (const [code, mutate] of cases) {
    const candidate = structuredClone(projection); mutate(candidate);
    const result = validateModel(candidate);
    assert.equal(result.valid, false, code);
    assert(result.diagnostics.some(item => item.code === code), code);
  }

  const changedChain = structuredClone(chain);
  changedChain.views[0].layout.direction = 'LR';
  const result = validateChain(changedChain, model);
  assert.equal(result.valid, false);
  assert(result.diagnostics.some(item => item.code === 'INVALID_VIEW_MODEL' && item.message.includes('LAYOUT_MODE_CONFLICT')));

  const missingModeChain = structuredClone(chain);
  delete missingModeChain.views[0].layout.mode;
  delete missingModeChain.views[0].layout.grid;
  missingModeChain.views[0].page.notes = [];
  const missingMode = validateChain(missingModeChain, model);
  assert.equal(missingMode.valid, false);
  assert(missingMode.diagnostics.some(item => item.code === 'INVALID_VIEW_MODEL' && item.message.includes('REQUIRED_FIELD')));

  const autoSource = JSON.parse(await readFile(new URL('../fixtures/authoring/diagram-source-auto-lr.map.json', import.meta.url), 'utf8'));
  const auto = compileDiagramSource(validateDiagramSource(autoSource));
  const invalidAuto = structuredClone(projectedModel(auto.model, auto.chain.views[0]));
  delete invalidAuto.layout.mode; delete invalidAuto.layout.direction; delete invalidAuto.layout.hints;
  assert(validateModel(invalidAuto).diagnostics.some(item => item.code === 'REQUIRED_FIELD' && item.path === '/layout/mode'));

  const c4Source = JSON.parse(await readFile(new URL('../fixtures/authoring/diagram-source-c4-grid.map.json', import.meta.url), 'utf8'));
  const c4 = compileDiagramSource(validateDiagramSource(c4Source));
  const invalidC4 = structuredClone(projectedModel(c4.model, c4.chain.views[0]));
  invalidC4.layout.areas[0].style = 'tinted';
  assert(validateModel(invalidC4).diagnostics.some(item => item.code === 'INVALID_AREA_STYLE'));
});

test('nested areas may own children while unrelated nodes remain outside every area', () => {
  const nested = structuredClone(source);
  nested.page.notes = [];
  nested.areas = [
    { id: 'outer', title: 'Outer reading area', nodes: [] },
    { id: 'core', title: 'Core', nodes: ['reader', 'scheduler', 'budget'], parent: 'outer', style: 'outline' },
  ];
  const { model, chain } = compileDiagramSource(validateDiagramSource(nested));
  const projection = projectedModel(model, chain.views[0]);
  assert.equal(validateModel(projection).valid, true);
  assert.deepEqual(projection.layout.areas.find(area => area.id === 'outer').nodeIds, []);
  assert.equal(projection.layout.areas.find(area => area.id === 'core').parentId, 'outer');
});

test('source routes compile a native page and admit auto LR with a valid area forest', async () => {
  const autoSource = JSON.parse(await readFile(new URL('../fixtures/authoring/diagram-source-auto-lr.map.json', import.meta.url), 'utf8'));
  assert.equal(autoSource.page, undefined);
  const compiled = compileDiagramSource(validateDiagramSource(autoSource));
  const projection = projectedModel(compiled.model, compiled.chain.views[0]);
  assert.equal(projection.page.title, autoSource.title);
  assert.equal(projection.page.question, autoSource.question);
  assert.equal(projection.page.legend.mode, 'auto');

  const withArea = structuredClone(autoSource);
  withArea.areas = [{ id: 'core', title: 'Core', nodes: ['api', 'worker'] }];
  const withAreaCompiled = compileDiagramSource(validateDiagramSource(withArea));
  assert.equal(validateModel(projectedModel(withAreaCompiled.model, withAreaCompiled.chain.views[0])).valid, true);
  const invalidModel = structuredClone(projection);
  invalidModel.layout.areas = [{ id: 'core', title: 'Core', nodeIds: ['api', 'worker'], parentId: 'missing', style: 'dashed' }];
  assert.equal(validateModel(invalidModel).valid, false);
});
