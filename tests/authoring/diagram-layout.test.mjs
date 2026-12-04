import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compileDiagramSource, validateDiagramSource } from '../../src/authoring/diagramSource.js';
import { inspectDiagramLayout } from '../../src/authoring/diagramLayoutChecks.js';
import { projectedModel } from '../../src/chain/projection.js';
import { buildSceneSkeleton, SceneAdapterError } from '../../src/adapter/skeleton.js';
import { layoutEngines } from '../setup.mjs';
import { normalizeConvertedElements } from '../../src/adapter/conversion.js';
import { inspectAreaLayout } from '../../src/adapter/areas.js';
import { toDrawInput } from '../../src/adapter/drawProjection.js';
import { buildScene, DrawSceneError, LayoutEngineError } from '@locus-forge/locus-draw/scene';
import { AutoLayoutError } from '@locus-forge/locus-draw/graph-layout';

async function build(name) {
  const source = JSON.parse(await readFile(new URL(`../fixtures/authoring/${name}`, import.meta.url), 'utf8'));
  source.layout.routing ??= 'orthogonal'; // Placement and admission fixtures retain their original geometry.
  const { model, chain } = compileDiagramSource(validateDiagramSource(source));
  let diagnostics;
  const projection = projectedModel(model, chain.views[0]);
  const built = buildSceneSkeleton(projection, layoutEngines, { onLayoutDiagnostics: value => { diagnostics = value; } });
  return { source, projection, built, diagnostics };
}

test('grid placement uses measured column widths, row tops and exact declared coverage', async () => {
  for (const name of ['diagram-source-c4-grid.map.json', 'diagram-source-editorial-grid.map.json']) {
    const { source, built, diagnostics } = await build(name);
    assert.equal(diagnostics.some(item => item.severity !== 'warning'), false);
    const byRow = new Map(), byColumn = new Map();
    for (const [id, [row, column]] of Object.entries(source.layout.cells)) {
      const box = built.layout.boxes.get(id);
      if (!byRow.has(row)) byRow.set(row, []);
      if (!byColumn.has(column)) byColumn.set(column, []);
      byRow.get(row).push(box.y);
      byColumn.get(column).push(box.x + box.width / 2);
    }
    for (const values of byRow.values()) assert(values.every(value => Math.abs(value - values[0]) < 1e-6));
    for (const values of byColumn.values()) assert(values.every(value => Math.abs(value - values[0]) < 1e-6));
  }
});

test('overlapping relation labels report the exhausted layout budget and visible label count', async () => {
  const built = await build('diagram-source-editorial-grid.map.json');
  const projection = structuredClone(built.projection);
  const edge = projection.edges.find(candidate => candidate.label);
  projection.edges = Array.from({ length: 45 }, (_, index) => ({
    ...structuredClone(edge), id: `dense-${index}`, label: `Dense visible relation ${index}`,
  }));
  projection.layout.presentation.relations = Object.fromEntries(projection.edges.map(candidate => [candidate.id, {
    display: true, line: 'solid', colour: 'default', labelPosition: 'auto',
  }]));
  projection.layout.routes = Object.fromEntries(projection.edges.map(candidate => [candidate.id, {
    sourceSide: 'right', targetSide: 'left',
  }]));
  projection.page.legend = false;
  let drawFailure;
  assert.throws(() => buildScene(toDrawInput(projection), { runtime: layoutEngines }), error => {
    drawFailure = error;
    assert.ok(error instanceof DrawSceneError);
    const limit = error.diagnostics.find(item => item.code === 'LAYOUT_RESOURCE_LIMIT' && item.path.startsWith('/layout/labels/'));
    assert.ok(limit, 'The error should identify the actual label search');
    assert.match(limit.message, /45 visible relation labels across 45 relations/);
    assert.match(limit.message, /separate corridors/);
    assert.doesNotMatch(limit.message, /\borthogonal\b/i);
    return true;
  });
  assert.throws(() => buildSceneSkeleton(projection, layoutEngines), error => {
    assert.ok(error instanceof SceneAdapterError);
    assert.equal(error.name, 'SceneAdapterError');
    assert.equal(error.message, drawFailure.message);
    assert.deepEqual(error.diagnostics, drawFailure.diagnostics);
    return true;
  });
});

test('auto LR placement enforces row, column and direction-relative lane hints', async () => {
  const { built, projection, diagnostics } = await build('diagram-source-auto-lr.map.json');
  assert.equal(projection.layout.direction, 'LR');
  assert.deepEqual(diagnostics, []);
  const center = id => {
    const value = built.layout.boxes.get(id);
    return { x: value.x + value.width / 2, y: value.y + value.height / 2 };
  };
  assert(Math.abs(center('entry').y - center('api').y) <= 2);
  assert(Math.abs(center('api').x - center('worker').x) <= 2);
  assert(Math.abs(center('worker').y - center('store').y) <= 2);
  assert(center('entry').x < center('api').x);
  assert(center('api').y < center('worker').y);
  assert(center('worker').x < center('store').x);
  assert.equal(built.elements.find(element => element.customData?.locusMap?.role === 'title').width, 990);
});

test('diagram-profile LR with only a hard row is compiled instead of warned as ignored', async () => {
  const source = JSON.parse(await readFile(new URL('../fixtures/authoring/diagram-source-auto-lr.map.json', import.meta.url), 'utf8'));
  source.layout.hints = [{ row: ['entry', 'api'] }];
  source.relations.push({ id: 'api-worker', from: 'api', to: 'worker', displayLabel: false });
  source.layout.routing ??= 'orthogonal'; // Placement and admission fixtures retain their original geometry.
  const { model, chain } = compileDiagramSource(validateDiagramSource(source));
  let diagnostics;
  const built = buildSceneSkeleton(projectedModel(model, chain.views[0]), layoutEngines, { onLayoutDiagnostics: value => { diagnostics = value; } });
  assert.equal(diagnostics.some(item => item.code === 'LAYOUT_DIRECTION_IGNORED'), false);
  const entry = built.layout.boxes.get('entry'), api = built.layout.boxes.get('api');
  assert(Math.abs(entry.y + entry.height / 2 - api.y - api.height / 2) <= 2);
  assert(entry.x + entry.width <= api.x);
  const worker = built.layout.boxes.get('worker');
  assert(api.x + api.width < worker.x, 'the unconstrained successor must continue in LR flow direction');
});

test('connected hard columns resolve together and survive final placement', async () => {
  const source = JSON.parse(await readFile(new URL('../fixtures/authoring/diagram-source-auto-lr.map.json', import.meta.url), 'utf8'));
  source.layout = { mode: 'auto', direction: 'TB', hints: [
    { column: ['entry', 'api'] }, { column: ['api', 'worker'] }, { row: ['worker', 'store'] },
  ] };
  source.layout.routing ??= 'orthogonal'; // Placement and admission fixtures retain their original geometry.
  const { model, chain } = compileDiagramSource(validateDiagramSource(source));
  const built = buildSceneSkeleton(projectedModel(model, chain.views[0]), layoutEngines);
  const center = id => {
    const box = built.layout.boxes.get(id);
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  assert(Math.abs(center('entry').x - center('api').x) <= 2);
  assert(Math.abs(center('api').x - center('worker').x) <= 2);
  assert(center('entry').y < center('api').y && center('api').y < center('worker').y);
  assert(Math.abs(center('worker').y - center('store').y) <= 2);
  assert(center('worker').x < center('store').x);
});

test('labelled branching auto fixture carries mixed hints, an area, and a default native page', async () => {
  const { source, projection, built, diagnostics } = await build('diagram-source-auto-branching-area.map.json');
  assert(source.nodes.length >= 5 && source.relations.length >= 4);
  assert.equal(projection.layout.areas.length, 1);
  assert.equal(projection.page.title, source.title);
  assert.equal(built.elements.filter(element => element.customData?.locusMap?.role === 'title').length, 1);
  assert.equal(built.elements.filter(element => element.customData?.locusMap?.kind === 'edge'
    && element.customData.locusMap.role === 'label').length, source.relations.length);
  const area = built.elements.find(element => element.customData?.locusMap?.role === 'area-shape');
  const frame = built.layout.areas.get(projection.layout.areas[0].id);
  assert.deepEqual({ x: area.x, y: area.y, width: area.width, height: area.height },
    { x: frame.x, y: frame.y, width: frame.width, height: frame.height });
  const title = built.elements.find(element => element.customData?.locusMap?.role === 'area-title');
  assert.equal(title.width, area.width - 48);
  for (const id of projection.layout.areas[0].nodeIds) {
    const card = built.layout.boxes.get(id);
    assert(card.x >= area.x + 24 && card.x + card.width <= area.x + area.width - 24);
    assert(card.y >= area.y + frame.headerHeight && card.y + card.height <= area.y + area.height - 24);
  }
  const pageTitle = built.elements.find(element => element.customData?.locusMap?.role === 'title');
  assert(pageTitle.y + pageTitle.height < Math.min(area.y, ...[...built.layout.boxes.values()].map(box => box.y)));
  assert.equal(inspectAreaLayout(projection, built.elements).some(item =>
    ['AREA_MEMBER_OUTSIDE', 'AREA_NONMEMBER_INSIDE', 'AREA_LABEL_BOUNDARY'].includes(item.code)), false);
  assert.equal(diagnostics.some(item => item.code === 'HARD_ALIGNMENT_UNMET'), false);
});

test('automatic area dimensions include vertical hints without a connecting relation', async () => {
  const source = JSON.parse(await readFile(new URL('../fixtures/authoring/diagram-source-auto-branching-area.map.json', import.meta.url), 'utf8'));
  source.relations = source.relations.filter(relation => relation.id !== 'entry-router');
  source.areas[0].nodes = ['entry', 'router'];
  for (const hints of [
    [{ column: ['entry', 'router'] }],
    [{ node: 'router', below: 'entry' }],
    [{ node: 'entry', place: 'top' }],
    [{ node: 'router', place: 'bottom' }],
    [{ node: 'entry', place: 'top' }, { node: 'router', place: 'bottom' }],
  ]) {
    source.layout.hints = hints;
    source.layout.routing ??= 'orthogonal'; // Placement and admission fixtures retain their original geometry.
    const { model, chain } = compileDiagramSource(validateDiagramSource(source));
    const projection = projectedModel(model, chain.views[0]);
    const built = buildSceneSkeleton(projection, layoutEngines);
    assert.equal(inspectAreaLayout(projection, built.elements).some(item => item.code === 'AREA_MEMBER_OUTSIDE'), false,
      JSON.stringify(hints));
  }
});

test('a sparse valid note row stays finite and retains every intervening grid gap', async () => {
  const source = JSON.parse(await readFile(new URL('../fixtures/authoring/diagram-source-editorial-grid.map.json', import.meta.url), 'utf8'));
  source.page.notes[0].cell = [63, 1, 2];
  source.layout.routing ??= 'orthogonal'; // Placement and admission fixtures retain their original geometry.
  const { model, chain } = compileDiagramSource(validateDiagramSource(source));
  const built = buildSceneSkeleton(projectedModel(model, chain.views[0]), layoutEngines);
  assert.equal(built.layout.grid.rows.length, 64);
  assert(Number.isFinite(built.layout.grid.noteCells.get(source.page.notes[0].id).y));
  assert(built.layout.grid.rows.slice(3, 63).every(row => row.height === 0));
});

test('fresh editorial conversion retains allocated tier boxes for portable viewer fonts', async () => {
  const { built } = await build('diagram-source-editorial-grid.map.json');
  const converted = structuredClone(built.elements), technology = converted.find(element => element.id === 'lm:node:reader:technology');
  technology.width = 10; technology.height = 10; technology.autoResize = true;
  const normalized = normalizeConvertedElements(converted, built.elements).find(element => element.id === technology.id);
  const source = built.elements.find(element => element.id === technology.id);
  assert.deepEqual([normalized.x, normalized.y, normalized.width, normalized.height, normalized.autoResize],
    [source.x, source.y, source.width, source.height, false]);
});


test('Map preserves runtime, layout and unexpected error classes at the builder boundary', async () => {
  const raw = JSON.parse(await readFile(new URL('../fixtures/authoring/diagram-source-auto-lr.map.json', import.meta.url), 'utf8'));
  const { model, chain } = compileDiagramSource(validateDiagramSource(raw));
  const projection = projectedModel(model, chain.views[0]);
  assert.throws(() => buildSceneSkeleton(projection), error => error instanceof LayoutEngineError
    && !(error instanceof SceneAdapterError) && error.code === 'LAYOUT_ENGINES_REQUIRED');
  const failingRuntime = { ...layoutEngines, graphviz: { layout() { throw new Error('layout runtime unavailable'); } } };
  assert.throws(() => buildSceneSkeleton(projection, failingRuntime), error => error instanceof AutoLayoutError
    && !(error instanceof SceneAdapterError) && error.diagnostics.some(row => row.code === 'PLACEMENT_FAILED'));
  const unexpected = new Error('measurement callback failed');
  assert.throws(() => buildSceneSkeleton(projection, layoutEngines, { onTextSlots() { throw unexpected; } }), error => error === unexpected);
});

test('sparse row inspection finds collisions in the last row and preserves dense limits', () => {
  const elements = Array.from({ length: 800 }, (_, i) => ({
    id: 'text-' + i, type: 'text', x: 0, y: i * 40, angle: 0, width: 20, height: 10,
  }));
  elements.at(-1).y = elements.at(-2).y;
  const measured = inspectDiagramLayout({ elements }, { edgeEndpoints: new Map() });
  assert.equal(measured.complete, true);
  assert.equal(measured.counts.textOverlaps, 1);
  assert.deepEqual(measured.diagnostics, [{ kind: 'textOverlaps', ids: ['text-798', 'text-799'] }]);
  for (const el of elements) el.y = 0;
  assert.equal(inspectDiagramLayout({ elements }, { edgeEndpoints: new Map() }).complete, false);
});
