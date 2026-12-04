import test from 'node:test';
import assert from 'node:assert/strict';
import { compileDiagramSource } from '../../src/authoring/diagramSource.js';
import { projectedModel } from '../../src/chain/projection.js';
import { areaElementId, inspectAreaLayout } from '../../src/adapter/areas.js';
import { pageNoteElementId } from '../../src/adapter/page.js';
import { evaluateDiagramChecks, DIAGRAM_READABILITY } from '../../src/authoring/diagramChecks.js';
import { createChainBundle, loadChainBundle, saveChainBundle } from '../../src/bundle/chain.js';
import { sceneFor } from '../adapter/helpers.js';

function prepared({ area = false, cell = false, internal = false } = {}) {
  const source = {
    schemaVersion: 1, id: 'parcel-notes', title: 'Parcel notes', question: 'Where is the parcel?', profile: 'c4-reference-v1',
    nodes: [{ id: 'files', label: 'Files' }], relations: [],
    layout: { mode: 'grid', cells: { files: [0, 0] } },
    areas: [{ id: 'storage', title: 'Storage', nodes: ['files'], ...(internal ? { notes: [{ id: 'policy', text: 'Keep a receipt.' }] } : {}) }],
    page: { legend: false, notes: internal ? [] : [{ id: 'guard', text: 'Check the receipt.',
      ...(cell ? { cell: [1, 0] } : { below: 'files' }), ...(area ? { area: 'storage' } : {}) }] },
  };
  const { model, chain } = compileDiagramSource(source), projection = projectedModel(model, chain.views[0]);
  return { model, chain, projection, scene: sceneFor(projection) };
}
const note = fixture => fixture.scene.elements.find(e => e.id === pageNoteElementId(fixture.projection, 'guard'));
const boundary = fixture => fixture.scene.elements.find(e => e.id === areaElementId(fixture.projection, 'storage', 'shape'));
function evaluate(fixture) {
  return evaluateDiagramChecks({ model: fixture.projection, scene: fixture.scene, officialBrowser: true,
    browserMeasurement: { viewport: DIAGRAM_READABILITY.viewport, png: DIAGRAM_READABILITY.viewport,
      deviceScaleFactor: 1, fitZoom: 0.9, fontsAvailable: true, text: {}, overflows: [] } });
}
const result = fixture => evaluate(fixture).checks.find(row => row.code === 'AREA_NOTE_BOUNDARY');

test('below without area fails the build check with the note and area identities, without mutation', () => {
  const fixture = prepared(), before = structuredClone(fixture);
  const row = result(fixture);
  assert.equal(row?.severity, 'error');
  assert.equal(row.passed, false);
  assert(row.ids.includes('storage'));
  assert(row.ids.includes(pageNoteElementId(fixture.projection, 'guard')));
  assert.equal(evaluate(fixture).passed, false);
  assert.deepEqual(fixture, before);
  const diagnostic = inspectAreaLayout(fixture.projection, fixture.scene.elements, { checkNoteBoundaries: true })
    .find(row => row.code === 'AREA_NOTE_BOUNDARY');
  assert.match(diagnostic.message, /guard/);
  assert.match(diagnostic.message, /storage/);
  assert.match(diagnostic.message, /declare.*area|membership/i);
  assert.match(diagnostic.message, /outside/i);
  assert.deepEqual(row.diagnostics, [diagnostic], 'the failing check retains actionable diagnostics in check.json');
});

test('declaring the below note area expands its boundary and passes the build check', () => {
  const detached = prepared(), fixture = prepared({ area: true });
  assert(boundary(fixture).y + boundary(fixture).height > boundary(detached).y + boundary(detached).height);
  assert.equal(result(fixture)?.passed, true);
  assert.equal(evaluate(fixture).passed, true);
});

test('a page note wholly outside the contour passes the build check', () => {
  const fixture = prepared();
  note(fixture).y = boundary(fixture).y + boundary(fixture).height + 20;
  assert.equal(result(fixture)?.passed, true);
});

test('a cell note intersected by a contour fails without relying on below', () => {
  const fixture = prepared({ cell: true }), text = note(fixture), shape = boundary(fixture);
  shape.height = text.y + text.height / 2 - shape.y;
  assert.equal(fixture.projection.page.notes[0].below, undefined);
  assert.equal(result(fixture)?.passed, false);
});

test('an area note inside its contour passes; crossing another area contour fails', () => {
  const fixture = prepared({ internal: true });
  assert.equal(result(fixture)?.passed, true);
  const text = fixture.scene.elements.find(e => e.customData?.locusMap?.role === 'area-note');
  fixture.projection = structuredClone(fixture.projection);
  fixture.projection.layout.areas.push({ id: 'foreign', title: 'Foreign', nodeIds: [] });
  fixture.scene.elements.push({ ...boundary(fixture), id: areaElementId(fixture.projection, 'foreign', 'shape'),
    x: text.x - 10, y: text.y - 10, width: 1000, height: 10 + text.height / 2 });
  assert.equal(result(fixture)?.passed, false);
});

test('a crossing note remains readable and saveable; interactive inspection does not enable the build check', async () => {
  const fixture = prepared(), viewId = fixture.chain.rootViewId;
  assert.equal(result(fixture)?.passed, false);
  assert.equal(inspectAreaLayout(fixture.projection, fixture.scene.elements).some(row => row.code === 'AREA_NOTE_BOUNDARY'), false);
  const scenes = { [viewId]: fixture.scene };
  const bundle = await createChainBundle({ model: fixture.model, chain: fixture.chain, scenes });
  const loaded = await loadChainBundle(JSON.stringify(bundle));
  const saved = await saveChainBundle({ model: loaded.model, chain: loaded.chain,
    scenes: loaded.scenes, baselineScenes: loaded.scenes });
  const reopened = await loadChainBundle(saved);
  assert.deepEqual(reopened.scenes[viewId].elements, loaded.scenes[viewId].elements);
  assert.deepEqual(reopened.model, loaded.model);
});

for (const textAlign of ['left', 'center', 'right']) test(`build check tests each ${textAlign}-aligned painted line, not the whole block`, () => {
  const fixture = prepared(), text = note(fixture), shape = boundary(fixture);
  Object.assign(text, { x: 80, y: 80, width: 400, height: 40, fontSize: 16, fontFamily: 3,
    text: 'MMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMMM\nOK', originalText: 'Unwrapped source', textAlign });
  Object.assign(shape, { x: textAlign === 'right' ? 120 : 350, y: 105, width: 10, height: 5 });
  assert.equal(result(fixture)?.passed, true, 'the empty corner is safe');
  shape.y = 85;
  assert.equal(result(fixture)?.passed, false, 'the longer painted line is still protected');
});

test('F-01 generated multiline grid corner passes all build checks without changing the scene', () => {
  const source = {
    schemaVersion: 1, id: 'multiline-corner', title: 'Receipt', question: 'Where?', profile: 'c4-reference-v1',
    nodes: [{ id: 'files', label: 'Files' }, { id: 'request', label: 'Request' }], relations: [],
    layout: { mode: 'grid', cells: { files: [1, 1], request: [2, 0] }, gap: [72, 30] },
    areas: [{ id: 'storage', title: 'Storage', nodes: ['files'] }],
    page: { legend: false, notes: [{ id: 'guard', text: 'Receipt processing finishes before the archive is updated.\nOK', cell: [0, 0, 2] }] },
  };
  const { model, chain } = compileDiagramSource(source), projection = projectedModel(model, chain.views[0]);
  const fixture = { model, chain, projection, scene: sceneFor(projection) }, before = structuredClone(fixture);
  assert.equal(result(fixture)?.passed, true);
  assert.equal(evaluate(fixture).passed, true);
  assert.deepEqual(fixture, before);
});
