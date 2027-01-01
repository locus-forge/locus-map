import test from 'node:test';
import { cyrillicName, secondCyrillicName } from '../fixtures/unicode.mjs';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildDiagram, presentationWarnings, routeDetours } from '../../src/authoring/buildDiagram.mjs';
import { DIAGRAM_READABILITY, diagramCheckReport, evaluateDiagramChecks, inspectCardSlotOverload, inspectTitleWraps, inspectToneSaturation } from '../../src/authoring/diagramChecks.js';
import { recordedInvocation, rebuildCommand } from '../../scripts/lib/map-build-invocation.mjs';
import { compileDiagramSource } from '../../src/authoring/diagramSource.js';
import { createSceneSkeleton } from '../../src/adapter/skeleton.js';
import { textExceedsSlot } from '../../src/authoring/diagramText.js';

const sourcePath = new URL('../fixtures/authoring/diagram-source-a.map.json', import.meta.url).pathname;
const shape = (id, semanticId, x = 0, y = 0) => ({
  id, type: 'rectangle', x, y, width: 200, height: 100, angle: 0, isDeleted: false,
  customData: { locusMap: { kind: 'node', role: 'shape', semanticId } },
});
const arrow = (id, semanticId, x, y, points) => ({
  id, type: 'arrow', x, y, width: 100, height: 100, angle: 0, points, roundness: null, elbowed: false, isDeleted: false,
  customData: { locusMap: { kind: 'edge', role: 'arrow', semanticId } },
});
const model = { nodes: [{ id: 'n' }], edges: [] };

function passingMeasurement(overrides = {}) {
  return {
    viewport: DIAGRAM_READABILITY.viewport,
    deviceScaleFactor: 1,
    png: DIAGRAM_READABILITY.viewport,
    fitZoom: 0.8,
    fontsAvailable: true,
    text: { name: { count: 1, minSceneUnits: 18, minRenderedPx: 14.4 } },
    overflows: [],
    ...overrides,
  };
}

test('interactive reading checks text at 100% and only single-screen enforces Fit', () => {
  const scene = { elements: [shape('shape', 'n')] };
  const baseline = evaluateDiagramChecks({ model, scene, browserMeasurement: passingMeasurement(), officialBrowser: true });
  assert.equal(baseline.passed, true);
  assert.deepEqual(baseline.fit, { zoom: 0.8, minTextPxByRole: { name: 14.4 } });
  for (const code of ['FIT_ZOOM_MIN', 'FIT_ZOOM_WARNING', 'RENDERED_TEXT_MIN']) {
    assert.equal(baseline.checks.find(check => check.code === code), undefined);
  }

  const zoomable = evaluateDiagramChecks({
    model,
    scene,
    officialBrowser: true,
    browserMeasurement: passingMeasurement({ fitZoom: 0.4, text: { name: { count: 1, minSceneUnits: 18, minRenderedPx: 7.2 } } }),
  });
  assert.equal(zoomable.passed, true);
  assert.deepEqual(zoomable.fit, { zoom: 0.4, minTextPxByRole: { name: 7.2 } });
  for (const code of ['FIT_ZOOM_MIN', 'FIT_ZOOM_WARNING', 'RENDERED_TEXT_MIN']) {
    assert.equal(zoomable.checks.find(check => check.code === code), undefined);
  }
  assert.equal(zoomable.checks.find(check => check.code === 'TEXT_AT_100_PERCENT_MIN').passed, true);

  for (const browserMeasurement of [
    passingMeasurement({ fitZoom: 1.5, text: { name: { count: 1, minSceneUnits: 12, minRenderedPx: 18 } } }),
    passingMeasurement({ text: { name: { count: 1, minSceneUnits: 0, minRenderedPx: 14.4 } } }),
    passingMeasurement({ overflows: [{ id: 'name', role: 'name', measuredWidth: 101, measuredHeight: 20, allocatedWidth: 99, allocatedHeight: 20 }] }),
    passingMeasurement({ fontsAvailable: false }),
    passingMeasurement({ png: { width: 0, height: 500 } }),
    passingMeasurement({ deviceScaleFactor: 2 }),
  ]) assert.equal(evaluateDiagramChecks({ model, scene, browserMeasurement, officialBrowser: true }).passed, false);

  const portrait = passingMeasurement({ png: { width: 800, height: 2400 } });
  const evaluate = singleScreen => evaluateDiagramChecks({ model, scene, browserMeasurement: portrait, officialBrowser: true, singleScreen });
  assert.equal(evaluate(false).passed, true);
  assert.equal(evaluate(true).checks.find(row => row.code === 'PNG_VIEWPORT').passed, false);
  for (const options of [{ singleScreen: true }, { multiScreen: false }]) {
    const passing = evaluateDiagramChecks({ model, scene, browserMeasurement: passingMeasurement(), officialBrowser: true, ...options });
    assert.equal(passing.passed, true);
    assert.deepEqual(passing.fit, { zoom: 0.8, minTextPxByRole: { name: 14.4 } });
    assert.equal(passing.checks.find(check => check.code === 'FIT_ZOOM_MIN').severity, 'error');
    assert.equal(passing.checks.find(check => check.code === 'FIT_ZOOM_MIN').passed, true);
    assert.equal(passing.checks.find(check => check.code === 'FIT_ZOOM_WARNING').severity, 'warning');
    assert.equal(passing.checks.find(check => check.code === 'FIT_ZOOM_WARNING').passed, true);
    assert.equal(passing.checks.find(check => check.code === 'RENDERED_TEXT_MIN').severity, 'error');
    assert.equal(passing.checks.find(check => check.code === 'RENDERED_TEXT_MIN').passed, true);
    assert.equal(passing.checks.find(check => check.code === 'TEXT_AT_100_PERCENT_MIN'), undefined);

    const warnZoom = evaluateDiagramChecks({
      model, scene, officialBrowser: true, ...options,
      browserMeasurement: passingMeasurement({ fitZoom: 0.62, text: { name: { count: 1, minSceneUnits: 22, minRenderedPx: 13.64 } } }),
    });
    assert.equal(warnZoom.passed, true);
    assert.equal(warnZoom.checks.find(check => check.code === 'FIT_ZOOM_MIN').passed, true);
    assert.equal(warnZoom.checks.find(check => check.code === 'FIT_ZOOM_WARNING').passed, false);

    for (const browserMeasurement of [
      passingMeasurement({ fitZoom: 0.4 }),
      passingMeasurement({ text: { name: { count: 1, minSceneUnits: 18, minRenderedPx: 9.6 } } }),
    ]) assert.equal(evaluateDiagramChecks({ model, scene, browserMeasurement, officialBrowser: true, ...options }).passed, false);
  }

  const defaultReport = diagramCheckReport({ status: 'draft', render: 'passed', checks: zoomable.checks, fit: zoomable.fit, outputs: {} });
  assert.equal(defaultReport.readingMode, 'interactive');
  assert.equal(defaultReport.readingZoom, 1);
  assert.deepEqual(defaultReport.fit, { zoom: 0.4, minTextPxByRole: { name: 7.2 } });
  for (const code of ['FIT_ZOOM_MIN', 'FIT_ZOOM_WARNING', 'RENDERED_TEXT_MIN']) {
    assert.equal(defaultReport.checks.find(check => check.code === code), undefined);
  }
  const compatReport = diagramCheckReport({ multiScreen: true, status: 'draft', render: 'passed', checks: zoomable.checks, fit: zoomable.fit, outputs: {} });
  assert.equal(compatReport.readingMode, 'interactive');
  assert.equal(compatReport.readingZoom, 1);
  assert.deepEqual(compatReport.fit, { zoom: 0.4, minTextPxByRole: { name: 7.2 } });

  const singleEval = evaluateDiagramChecks({
    model, scene, singleScreen: true, officialBrowser: true,
    browserMeasurement: passingMeasurement({ fitZoom: 0.4, text: { name: { count: 1, minSceneUnits: 18, minRenderedPx: 7.2 } } }),
  });
  const singleReport = diagramCheckReport({ singleScreen: true, status: 'failed', render: 'failed', checks: singleEval.checks, fit: singleEval.fit, outputs: {} });
  assert.equal(singleReport.readingMode, 'single-screen');
  assert.equal(singleReport.readingZoom, undefined);
  assert.deepEqual(singleReport.fit, { zoom: 0.4, minTextPxByRole: { name: 7.2 } });
  const overlapping = { elements: [shape('a', 'a'), shape('b', 'b', 100, 0)] };
  assert.equal(evaluateDiagramChecks({ model: { nodes: [{ id: 'a' }, { id: 'b' }], edges: [] }, scene: overlapping,
    browserMeasurement: passingMeasurement(), officialBrowser: true }).passed, false);
});

test('custom scenes check their smallest visible text without assigning card roles', () => {
  const scene = { elements: [shape('shape', 'n')] };
  const drawModel = { presentationProfile: 'draw-scene-v1', nodes: [{ id: 'n', body: 'Details', sources: ['a.js:1'] }], edges: [] };
  const textEl = (id, text, fontSize, extra = {}) => ({
    id, type: 'text', x: 10, y: 10, width: 100, height: 20, angle: 0, text, fontSize, isDeleted: false, ...extra,
  });
  const wideDraw = passingMeasurement({ fitZoom: 0.45, text: {} });

  const drawNoText = evaluateDiagramChecks({ model: drawModel, scene, browserMeasurement: wideDraw, officialBrowser: true });
  assert.equal(drawNoText.passed, true);
  assert.deepEqual(drawNoText.fit, { zoom: 0.45, minTextPxByRole: {} });
  for (const code of ['FIT_ZOOM_MIN', 'FIT_ZOOM_WARNING', 'RENDERED_TEXT_MIN', 'TEXT_AT_100_PERCENT_MIN']) {
    assert.equal(drawNoText.checks.find(check => check.code === code), undefined);
  }
  const drawNoTextSingle = evaluateDiagramChecks({ model: drawModel, scene, browserMeasurement: wideDraw, officialBrowser: true, singleScreen: true });
  assert.equal(drawNoTextSingle.passed, false);
  assert.deepEqual(drawNoTextSingle.fit, { zoom: 0.45, minTextPxByRole: {} });
  assert.equal(drawNoTextSingle.checks.find(check => check.code === 'FIT_ZOOM_MIN').severity, 'error');
  assert.equal(drawNoTextSingle.checks.find(check => check.code === 'FIT_ZOOM_WARNING').severity, 'warning');
  assert.equal(drawNoTextSingle.checks.find(check => check.code === 'RENDERED_TEXT_MIN'), undefined);
  assert.equal(drawNoTextSingle.checks.find(check => check.code === 'TEXT_AT_100_PERCENT_MIN'), undefined);

  const readableDrawScene = {
    elements: [
      shape('shape', 'n'),
      textEl('t-head', 'Heading', 24),
      textEl('t-body', 'Readable note', 15),
      textEl('t-deleted', 'Ignored deleted', 4, { isDeleted: true }),
      textEl('t-blank', '   \n\t  ', 4),
    ],
  };
  const drawReadableInteractive = evaluateDiagramChecks({ model: drawModel, scene: readableDrawScene, browserMeasurement: wideDraw, officialBrowser: true });
  assert.equal(drawReadableInteractive.passed, true);
  for (const code of ['FIT_ZOOM_MIN', 'FIT_ZOOM_WARNING', 'RENDERED_TEXT_MIN']) {
    assert.equal(drawReadableInteractive.checks.find(check => check.code === code), undefined);
  }
  assert.deepEqual(drawReadableInteractive.checks.find(check => check.code === 'TEXT_AT_100_PERCENT_MIN'), {
    code: 'TEXT_AT_100_PERCENT_MIN', severity: 'error', passed: true, ids: [], value: 15, limit: { min: DIAGRAM_READABILITY.sceneTextMinPx },
  });
  assert.deepEqual(drawReadableInteractive.fit, { zoom: 0.45, minTextPxByRole: {} });
  const drawInteractiveReport = diagramCheckReport({
    status: 'draft', render: 'passed', checks: drawReadableInteractive.checks, fit: drawReadableInteractive.fit, outputs: {},
  });
  assert.deepEqual(drawInteractiveReport.fit, { zoom: 0.45, minTextPxByRole: {} });

  // Boundary 9px passes interactive at 100%, while microscopic 6px fails interactive even at high zoom.
  const boundaryDraw = evaluateDiagramChecks({
    model: drawModel,
    scene: { elements: [shape('shape', 'n'), textEl('t-min', 'Label', 9)] },
    browserMeasurement: wideDraw,
    officialBrowser: true,
  });
  assert.equal(boundaryDraw.passed, true);
  assert.equal(boundaryDraw.checks.find(check => check.code === 'TEXT_AT_100_PERCENT_MIN').passed, true);

  const microDraw = evaluateDiagramChecks({
    model: drawModel,
    scene: { elements: [shape('shape', 'n'), textEl('t-head', 'Heading', 20), textEl('t-micro', 'Tiny caption', 6)] },
    browserMeasurement: passingMeasurement({ fitZoom: 1.6, text: {} }),
    officialBrowser: true,
  });
  assert.equal(microDraw.passed, false);
  assert.deepEqual(microDraw.fit, { zoom: 1.6, minTextPxByRole: {} });
  for (const code of ['FIT_ZOOM_MIN', 'FIT_ZOOM_WARNING', 'RENDERED_TEXT_MIN']) {
    assert.equal(microDraw.checks.find(check => check.code === code), undefined);
  }
  assert.deepEqual(microDraw.checks.find(check => check.code === 'TEXT_AT_100_PERCENT_MIN'), {
    code: 'TEXT_AT_100_PERCENT_MIN', severity: 'error', passed: false, ids: [], value: 6, limit: { min: DIAGRAM_READABILITY.sceneTextMinPx },
  });

  // Malformed fontSize on active text fails instead of being silently skipped.
  for (const invalidSize of [0, -8, Number.NaN, '12', null]) {
    const badFontDraw = evaluateDiagramChecks({
      model: drawModel,
      scene: { elements: [shape('shape', 'n'), textEl('t-bad', 'Broken', invalidSize)] },
      browserMeasurement: passingMeasurement({ fitZoom: 0.9, text: {} }),
      officialBrowser: true,
    });
    assert.equal(badFontDraw.passed, false);
    assert.equal(badFontDraw.checks.find(check => check.code === 'TEXT_AT_100_PERCENT_MIN').value, null);
  }

  // Single-screen draw-scene-v1 fails RENDERED_TEXT_MIN at Fit even when fitZoom itself is >= 0.55, and omits TEXT_AT_100_PERCENT_MIN.
  const fitTextFailScene = { elements: [shape('shape', 'n'), textEl('t-ten', 'Caption', 10)] };
  const moderateZoom = passingMeasurement({ fitZoom: 0.75, text: {} });
  const interactiveModerate = evaluateDiagramChecks({ model: drawModel, scene: fitTextFailScene, browserMeasurement: moderateZoom, officialBrowser: true });
  assert.equal(interactiveModerate.passed, true);
  assert.equal(interactiveModerate.checks.find(check => check.code === 'RENDERED_TEXT_MIN'), undefined);
  for (const singleOpts of [{ singleScreen: true }, { multiScreen: false }]) {
    const drawSingleText = evaluateDiagramChecks({ model: drawModel, scene: fitTextFailScene, browserMeasurement: moderateZoom, officialBrowser: true, ...singleOpts });
    assert.equal(drawSingleText.passed, false);
    assert.equal(drawSingleText.checks.find(check => check.code === 'FIT_ZOOM_MIN').passed, true);
    assert.equal(drawSingleText.checks.find(check => check.code === 'FIT_ZOOM_WARNING').passed, true);
    assert.deepEqual(drawSingleText.checks.find(check => check.code === 'RENDERED_TEXT_MIN'), {
      code: 'RENDERED_TEXT_MIN', severity: 'error', passed: false, ids: [], value: 7.5, limit: { min: DIAGRAM_READABILITY.sceneTextMinPx },
    });
    assert.equal(drawSingleText.checks.find(check => check.code === 'TEXT_AT_100_PERCENT_MIN'), undefined);
  }
});

test('reading options must be boolean and select one mode across checks and reports', () => {
  const scene = { elements: [shape('shape', 'n')] };
  const browserMeasurement = passingMeasurement({ fitZoom: 0.4 });
  for (const singleScreen of [true, false]) {
    const options = { singleScreen, multiScreen: !singleScreen };
    const result = evaluateDiagramChecks({ model, scene, browserMeasurement, officialBrowser: true, ...options });
    assert.equal(result.passed, !singleScreen);
    assert.equal(Boolean(result.checks.find(row => row.code === 'FIT_ZOOM_MIN')), singleScreen);
    assert.equal(Boolean(result.checks.find(row => row.code === 'FIT_ZOOM_WARNING')), singleScreen);
    assert.equal(Boolean(result.checks.find(row => row.code === 'RENDERED_TEXT_MIN')), singleScreen);
    assert.equal(Boolean(result.checks.find(row => row.code === 'TEXT_AT_100_PERCENT_MIN')), !singleScreen);
    const report = diagramCheckReport({ ...options, status: 'draft', render: 'passed', checks: result.checks, fit: result.fit, outputs: {} });
    assert.equal(report.readingMode, singleScreen ? 'single-screen' : 'interactive');
    assert.deepEqual(report.fit, { zoom: 0.4, minTextPxByRole: { name: 14.4 } });
  }

  for (const invalid of [
    { singleScreen: true, multiScreen: true },
    { singleScreen: false, multiScreen: false },
    { singleScreen: 'true' },
    { multiScreen: 0 },
    { singleScreen: null },
  ]) {
    assert.throws(() => evaluateDiagramChecks({ model, scene, browserMeasurement: passingMeasurement(), officialBrowser: true, ...invalid }), RangeError);
    assert.throws(() => diagramCheckReport({ status: 'draft', render: 'passed', checks: [], outputs: {}, ...invalid }), RangeError);
  }
});

test('tall canvas with normal cards passes interactive without Fit rows and fails manual single-screen delivery', () => {
  const tallModel = {
    nodes: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
    edges: [{ id: 'e1', from: 'a', to: 'b' }, { id: 'e2', from: 'b', to: 'c' }],
  };
  const tallScene = {
    elements: [
      shape('shape-a', 'a', 80, 80),
      shape('shape-b', 'b', 80, 1400),
      shape('shape-c', 'c', 80, 2800),
    ],
  };
  const tallMeasurement = passingMeasurement({
    fitZoom: 0.28,
    text: {
      title: { count: 1, minSceneUnits: 28, minRenderedPx: 7.84 },
      name: { count: 3, minSceneUnits: 18, minRenderedPx: 5.04 },
      body: { count: 3, minSceneUnits: 12, minRenderedPx: 3.36 },
      relation: { count: 2, minSceneUnits: 12, minRenderedPx: 3.36 },
      tag: { count: 3, minSceneUnits: 11, minRenderedPx: 3.08 },
    },
  });
  const expectedFit = {
    zoom: 0.28,
    minTextPxByRole: { name: 5.04, body: 3.36, relation: 3.36, tag: 3.08, title: 7.84 },
  };

  for (const interactiveOpts of [{}, { multiScreen: true }]) {
    const result = evaluateDiagramChecks({
      model: tallModel, scene: tallScene, browserMeasurement: tallMeasurement, officialBrowser: true, ...interactiveOpts,
    });
    assert.equal(result.passed, true);
    assert.deepEqual(result.fit, expectedFit);
    for (const code of ['FIT_ZOOM_MIN', 'FIT_ZOOM_WARNING', 'RENDERED_TEXT_MIN']) {
      assert.equal(result.checks.find(row => row.code === code), undefined);
    }
    const textRows = result.checks.filter(row => row.code === 'TEXT_AT_100_PERCENT_MIN');
    assert.deepEqual(textRows.map(row => row.ids[0]), ['name', 'body', 'relation', 'tag', 'title']);
    assert.ok(textRows.every(row => row.severity === 'error' && row.passed === true));
    const report = diagramCheckReport({
      ...interactiveOpts, status: 'draft', render: 'passed', checks: result.checks, fit: result.fit, outputs: {},
    });
    assert.equal(report.readingMode, 'interactive');
    assert.equal(report.readingZoom, 1);
    assert.deepEqual(report.fit, expectedFit);
  }

  const shortBodyInteractive = evaluateDiagramChecks({
    model: tallModel,
    scene: tallScene,
    officialBrowser: true,
    browserMeasurement: passingMeasurement({
      fitZoom: 1.4,
      text: {
        name: { count: 3, minSceneUnits: 18, minRenderedPx: 25.2 },
        body: { count: 3, minSceneUnits: 9, minRenderedPx: 12.6 },
        tag: { count: 3, minSceneUnits: 8, minRenderedPx: 11.2 },
      },
    }),
  });
  assert.equal(shortBodyInteractive.passed, false);
  assert.deepEqual(
    shortBodyInteractive.checks.filter(row => row.code === 'TEXT_AT_100_PERCENT_MIN' && !row.passed).map(row => row.ids[0]),
    ['body', 'tag'],
  );

  const single = evaluateDiagramChecks({
    model: tallModel, scene: tallScene, browserMeasurement: tallMeasurement, officialBrowser: true, singleScreen: true,
  });
  assert.equal(single.passed, false);
  assert.deepEqual(single.fit, expectedFit);
  assert.equal(single.checks.find(row => row.code === 'FIT_ZOOM_MIN').severity, 'error');
  assert.equal(single.checks.find(row => row.code === 'FIT_ZOOM_MIN').passed, false);
  assert.equal(single.checks.find(row => row.code === 'FIT_ZOOM_WARNING').severity, 'warning');
  assert.equal(single.checks.find(row => row.code === 'FIT_ZOOM_WARNING').passed, false);
  const renderedRows = single.checks.filter(row => row.code === 'RENDERED_TEXT_MIN');
  assert.deepEqual(renderedRows.map(row => row.ids[0]), ['name', 'body', 'relation', 'tag', 'title']);
  assert.ok(renderedRows.every(row => row.severity === 'error' && row.passed === false));
  assert.equal(single.checks.find(row => row.code === 'TEXT_AT_100_PERCENT_MIN'), undefined);
});

test('invalid Fit measurements cannot pass fixed size checks or invent overview statistics', () => {
  const scene = { elements: [shape('shape', 'n')] };
  for (const invalid of [0, -0.5, NaN, Infinity, '0.8', null, undefined]) {
    const browserMeasurement = passingMeasurement({
      fitZoom: invalid, text: { name: { count: 1, minSceneUnits: 18, minRenderedPx: invalid } },
    });
    const fixed = evaluateDiagramChecks({ model, scene, browserMeasurement, officialBrowser: true, singleScreen: true });
    assert.deepEqual(fixed.fit, { zoom: null, minTextPxByRole: { name: null } });
    for (const code of ['FIT_ZOOM_MIN', 'FIT_ZOOM_WARNING', 'RENDERED_TEXT_MIN']) {
      const row = fixed.checks.find(item => item.code === code);
      assert.equal(row.passed, false);
      assert.equal(row.value, null);
    }
  }
});

for (const { name, condition = 'only after approval', label, display = true, hidden, ...extra } of [
  { name: 'exact condition', label: 'only after approval', hidden: false },
  { name: 'condition within an action', label: 'Send only after approval: continue', hidden: false },
  { name: 'case and wrapped whitespace', label: 'SEND ONLY\n AFTER\tAPPROVAL', hidden: false },
  { name: 'Cyrillic and nonbreaking spaces', condition: `${cyrillicName.toLowerCase()} to ${secondCyrillicName}`, label: `Route ${cyrillicName.toUpperCase()}\u00a0to\n${secondCyrillicName}`, hidden: false },
  { name: 'canonical Unicode', condition: 'résumé reviewed', label: 'Send re\u0301sume\u0301 reviewed', hidden: false },
  { name: 'literal operators and punctuation', condition: 'count >= 2 && ready()', label: 'Send (count >= 2 && ready())', hidden: false },
  { name: 'word after a partial match', condition: 'ready', label: 'already; ready', hidden: false },
  { name: 'absent from label', label: 'Send', hidden: true },
  { name: 'partial condition', label: 'Send only after', hidden: true },
  { name: 'different guard', label: 'Send only after rejection', hidden: true },
  { name: 'different operator', condition: 'count >= 2', label: 'Send count > 2', hidden: true },
  { name: 'word suffix', condition: 'ready', label: 'already', hidden: true },
  { name: 'identifier prefix', condition: 'ready', label: 'ready_state', hidden: true },
  { name: 'Cyrillic word suffix', condition: cyrillicName.slice(0, -1), label: `Route to ${cyrillicName}`, hidden: true },
  { name: 'hidden matching label', label: 'Send only after approval', display: false, hidden: true },
  { name: 'details only', label: 'Send', body: 'only after approval', hidden: true },
  { name: 'technology only', label: '', technology: 'only after approval', hidden: true },
  { name: 'missing label', hidden: true },
  { name: 'empty condition', condition: '', label: 'Send', hidden: false },
  { name: 'blank condition', condition: ' \n\t', label: 'Send', hidden: false },
]) test(`condition visibility: ${name}`, () => {
  const candidate = {
    nodes: [],
    edges: [{ id: 'guarded', from: 'sender', to: 'receiver', label, condition, ...extra }],
    presentationProfile: 'c4-reference-v1',
    layout: { presentation: { relations: { guarded: { display } } } },
  };
  const scene = { elements: [] }, before = structuredClone({ candidate, scene });
  const result = evaluateDiagramChecks({ model: candidate, scene });
  const warning = result.checks.find(row => row.code === 'CONDITION_NOT_VISIBLE');
  assert.deepEqual(warning, { code: 'CONDITION_NOT_VISIBLE', severity: 'warning', passed: !hidden,
    ids: hidden ? ['guarded'] : [], value: hidden ? 1 : 0, limit: 0 });
  assert.deepEqual({ candidate, scene }, before, 'readability checks preserve the condition and presentation');
});

test('packaged reading files satisfy the details check for nodes and labeled relations', () => {
  const model = {
    presentationProfile: 'c4-reference-v1',
    nodes: [{ id: 'intake', body: '' }, { id: 'publish', body: '' }],
    edges: [{ id: 'accept', from: 'intake', to: 'publish', label: 'Accept' }],
    reading: {
      items: { intake: ['note'], publish: ['full'], accept: ['note', 'full'] },
      files: { note: { kind: 'markdown', name: 'note.md', text: 'Explanation', images: {} },
        full: { kind: 'original', sourcePath: 'reports/complete.html' } },
    },
  };
  const { checks } = evaluateDiagramChecks({ model, scene: { elements: [] } });
  assert.deepEqual(checks.find(row => row.code === 'DETAILS_MISSING').ids, ['publish']);
});

test('condition visibility applies to all diagram profiles and ignores absent conditions', () => {
  for (const presentationProfile of ['c4-reference-v1', 'editorial-v1', 'editorial-v2', 'editorial-v4', 'c4-modern-v2']) {
    const candidate = { nodes: [], presentationProfile, edges: [
      { id: 'visible', label: 'Send only after approval', condition: 'only after approval' },
      { id: 'hidden', label: 'Send', condition: 'only after approval' },
      { id: 'unconditional', label: 'Send' },
    ] };
    const result = evaluateDiagramChecks({ model: candidate, scene: { elements: [] } });
    assert.deepEqual(result.checks.find(row => row.code === 'CONDITION_NOT_VISIBLE').ids, ['hidden']);
  }
});

test('painted glyph-over-text is a failing reader check', () => {
  const glyph = { id: 'glyph', type: 'ellipse', x: 20, y: 20, width: 24, height: 24, angle: 0, isDeleted: false,
    customData: { locusMap: { kind: 'node', role: 'icon-body', semanticId: 'n' } } };
  const label = { id: 'label', type: 'text', x: 20, y: 20, width: 80, height: 24, angle: 0, isDeleted: false,
    text: 'Name', fontSize: 19, textAlign: 'left', customData: { locusMap: { kind: 'node', role: 'name', semanticId: 'n' } } };
  const result = evaluateDiagramChecks({ model, scene: { elements: [shape('shape', 'n'), glyph, label] },
    browserMeasurement: passingMeasurement(), officialBrowser: true });
  const overlap = result.checks.find(row => row.code === 'GLYPH_TEXT_OVERLAP');
  assert.equal(overlap.passed, false);
  assert.deepEqual(overlap.ids, ['glyph', 'label']);
});

test('browser-measured text is judged against the presentation-owned slot and line budget', () => {
  const slot = { width: 100, height: 40, maxLines: 2 };
  assert.equal(textExceedsSlot({ width: 100.5, height: 40.5, lines: 2 }, slot), false);
  assert.equal(textExceedsSlot({ width: 101.1, height: 40, lines: 2 }, slot), true);
  assert.equal(textExceedsSlot({ width: 100, height: 41.1, lines: 2 }, slot), true);
  assert.equal(textExceedsSlot({ width: 100, height: 40, lines: 3 }, slot), true);
  assert.equal(textExceedsSlot({ width: 10, height: 10, lines: 1 }, null), true);
});

test('declared containment excludes nesting from card overlap but siblings still fail', () => {
  const scene = { elements: [shape('parent', 'parent', 0, 0), { ...shape('child', 'child', 20, 20), width: 60, height: 40 }] };
  const nested = { nodes: [{ id: 'parent' }, { id: 'child' }], edges: [{ id: 'owns', from: 'parent', to: 'child', kind: 'contains' }] };
  const siblings = { nodes: nested.nodes, edges: [] };
  assert.equal(evaluateDiagramChecks({ model: nested, scene, browserMeasurement: passingMeasurement(), officialBrowser: true }).passed, true);
  assert.equal(evaluateDiagramChecks({ model: siblings, scene, browserMeasurement: passingMeasurement(), officialBrowser: true }).passed, false);

  const escaped = { elements: [shape('parent', 'parent', 0, 0), { ...shape('child', 'child', 90, 90), width: 30, height: 30 }] };
  assert.equal(evaluateDiagramChecks({ model: nested, scene: escaped, browserMeasurement: passingMeasurement(), officialBrowser: true }).passed, false);
});

test('crossing share uses only relation pairs eligible for crossing checks', () => {
  const crossingModel = {
    nodes: ['a', 'b', 'c', 'd'].map(id => ({ id })),
    edges: [
      { id: 'one', from: 'a', to: 'b' }, { id: 'two', from: 'c', to: 'd' },
      { id: 'three', from: 'a', to: 'c' }, { id: 'four', from: 'a', to: 'd' },
    ],
  };
  const scene = { elements: [
    ...crossingModel.nodes.map((node, index) => shape(`shape-${node.id}`, node.id, -1000 - index * 300, -1000)),
    arrow('one', 'one', 0, 0, [[0, 0], [100, 100]]),
    arrow('two', 'two', 0, 100, [[0, 0], [100, -100]]),
    arrow('three', 'three', 200, 0, [[0, 0], [100, 0]]),
    arrow('four', 'four', 200, 100, [[0, 0], [100, 0]]),
  ] };
  const result = evaluateDiagramChecks({ model: crossingModel, scene, browserMeasurement: passingMeasurement(), officialBrowser: true });
  const limit = result.checks.find(row => row.code === 'EDGE_CROSSING_LIMIT');
  assert.deepEqual(limit.value, { pairs: 1, share: 1 });
  assert.equal(limit.passed, false);
});

for (const curved of [false, true]) test(`shared-card crossings warn without failing the build (${curved ? 'curved' : 'orthogonal'})`, () => {
  const crossingModel = { nodes: ['hub', 'a', 'b'].map(id => ({ id })), edges: [
    { id: 'one', from: 'hub', to: 'a' }, { id: 'two', from: 'hub', to: 'b' },
  ] };
  const one = arrow('one', 'one', 0, 0, [[100, 0], [100, 100], [50, 100], [50, 200]]);
  if (curved) { one.roundness = { type: 2 }; one.roughness = 0; }
  const hub = { ...shape('hub', 'hub', 40, -100), width: 100, height: 90,
    customData: { locusMap: { kind: 'node', role: 'shape', semanticId: 'hub' }, locusMapPresentation: 'c4-reference-v1' } };
  const scene = { elements: [hub,
    { ...shape('a', 'a', -50, 160), width: 90, height: 80 },
    { ...shape('b', 'b', 40, 260), width: 100, height: 90 },
    one, arrow('two', 'two', 0, 0, [[77, 0], [77, 250]])] };
  const before = structuredClone(scene);
  const result = evaluateDiagramChecks({ model: crossingModel, scene, browserMeasurement: passingMeasurement(), officialBrowser: true });
  const warning = result.checks.find(row => row.code === 'EDGE_CROSSING_WARNING');
  assert.equal(warning.passed, false);
  assert.equal(warning.value, 1);
  assert.deepEqual(warning.ids, ['one', 'two']);
  assert.equal(result.layout.counts.edgeCrossings, 0);
  assert.equal(result.layout.readerCounts.sharedEndpointCrossings, 1);
  const limit = result.checks.find(row => row.code === 'EDGE_CROSSING_LIMIT');
  assert.equal(limit.passed, true);
  assert.deepEqual(limit.value, { pairs: 0, share: 0 });
  assert.deepEqual(limit.ids, []);
  assert.equal(result.passed, true);
  assert.deepEqual(scene, before);
});

test('crossing warning combines both pair types while the error share excludes shared-card pairs', () => {
  const crossingModel = { nodes: [], edges: [
    { id: 'one', from: 'hub', to: 'a' }, { id: 'two', from: 'hub', to: 'b' },
    { id: 'three', from: 'c', to: 'd' },
  ] };
  const scene = { elements: [
    arrow('one', 'one', 0, 0, [[100, 0], [100, 100], [50, 100], [50, 200]]),
    arrow('two', 'two', 0, 0, [[77, 0], [77, 250]]),
    arrow('three', 'three', 0, 0, [[25, 150], [60, 150]]),
  ] };
  const result = evaluateDiagramChecks({ model: crossingModel, scene, browserMeasurement: passingMeasurement(), officialBrowser: true });
  const warning = result.checks.find(row => row.code === 'EDGE_CROSSING_WARNING');
  assert.equal(warning.value, 2);
  assert.deepEqual(warning.ids, ['one', 'two', 'one', 'three']);
  const limit = result.checks.find(row => row.code === 'EDGE_CROSSING_LIMIT');
  assert.equal(limit.passed, false);
  assert.deepEqual(limit.value, { pairs: 1, share: 0.5 });
  assert.deepEqual(limit.ids, ['one', 'three']);
});

for (const [name, one, two] of [
  ['fan', [[0, 0], [100, 50]], [[0, 0], [100, -50]]],
  ['same port', [[0, 0], [100, 0]], [[0, 0], [0, 100]]],
  ['shared run', [[0, 0], [50, 0], [50, 100]], [[0, 0], [100, 0], [100, -100]]],
  ['touch', [[0, 0], [100, 0]], [[0, 50], [50, 0], [100, 50]]],
  ['opposite directions', [[0, 0], [100, 0]], [[100, 0], [0, 0]]],
]) test(`shared-card ${name} does not warn about crossings`, () => {
  const crossingModel = { nodes: [], edges: [
    { id: 'one', from: 'hub', to: 'a' },
    { id: 'two', from: name === 'opposite directions' ? 'a' : 'hub', to: name === 'opposite directions' ? 'hub' : 'b' },
  ] };
  const result = evaluateDiagramChecks({ model: crossingModel,
    scene: { elements: [arrow('one', 'one', 0, 0, one), arrow('two', 'two', 0, 0, two)] },
    browserMeasurement: passingMeasurement(), officialBrowser: true });
  const warning = result.checks.find(row => row.code === 'EDGE_CROSSING_WARNING');
  assert.equal(warning.passed, true);
  assert.equal(warning.value, 0);
  assert.deepEqual(warning.ids, []);
  assert.equal(result.passed, true);
});

test('a browser double cannot pass rendering and publishes failed check plus diagnostic PNG without a bundle', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'diagram-build-failure-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const outputDir = join(directory, 'output');
  const browserBuilder = async ({ chain }) => {
    const viewId = chain.rootViewId;
    return {
      ok: true, mode: 'build', viewport: DIAGRAM_READABILITY.viewport, staticDelivery: false,
      scenes: { [viewId]: { elements: [shape('shape', 'entry')], appState: {}, files: {} } },
      images: { [viewId]: Buffer.from('diagnostic-png').toString('base64') },
      checks: [{ viewId, testDouble: true }],
      layoutDiagnostics: [{ viewId, diagnostics: [] }],
      diagramMeasurements: { [viewId]: passingMeasurement() },
    };
  };
  await assert.rejects(buildDiagram({ sourcePath, outputDir, chromiumPath: '/unused' }, {
    browserBuilder, browserRestorer: async () => null,
  }));
  assert.deepEqual((await readdir(outputDir)).sort(), ['check.json', 'slice-a-draft.png']);
  const check = JSON.parse(await readFile(join(outputDir, 'check.json'), 'utf8'));
  assert.deepEqual([check.status, check.claims, check.render], ['failed', 'unverified', 'failed']);
  assert.equal(check.checks.find(row => row.code === 'OFFICIAL_RENDER').passed, false);
});

test('invalid source exits before browser work and does not publish an output directory', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'diagram-build-invalid-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const invalidSource = JSON.parse(await readFile(sourcePath, 'utf8'));
  invalidSource.page = { footer: 'Footer', unsupported: true };
  const invalid = join(directory, 'invalid.map.json');
  await writeFile(invalid, JSON.stringify(invalidSource));
  let called = false;
  await assert.rejects(buildDiagram({ sourcePath: invalid, outputDir: join(directory, 'output'), chromiumPath: '/unused' }, {
    browserBuilder: async () => { called = true; },
  }), error => error.diagnostics.some(row => row.code === 'UNKNOWN_FIELD'));
  assert.equal(called, false);
  assert.deepEqual(await readdir(directory), ['invalid.map.json']);
});

test('source CLI invalid input writes stderr only and never creates output', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'diagram-cli-invalid-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const invalidSource = JSON.parse(await readFile(sourcePath, 'utf8'));
  invalidSource.layout = { mode: 'grid', cells: Object.fromEntries(invalidSource.nodes.map(node => [node.id, [0, 0]])) };
  const invalid = join(directory, 'invalid.map.json');
  await writeFile(invalid, JSON.stringify(invalidSource));
  await assert.rejects(promisify(execFile)(process.execPath, ['scripts/build-map.mjs', '--source', invalid, '--out-dir', join(directory, 'output')], {
    cwd: new URL('../../', import.meta.url).pathname,
  }), error => {
    assert.equal(error.code, 2);
    assert.equal(error.stdout, '');
    assert.match(error.stderr, /GRID_CELL_CONFLICT/);
    return true;
  });
  assert.deepEqual(await readdir(directory), ['invalid.map.json']);
});

test('public source CLI rejects oversized relational hints within a bounded deadline', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'diagram-cli-hostile-hints-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const hostile = JSON.parse(await readFile(sourcePath, 'utf8'));
  hostile.layout = { mode: 'auto', hints: [{ row: Array(90_000).fill('entry') }] };
  const input = join(directory, 'hostile.map.json'), output = join(directory, 'output');
  await writeFile(input, JSON.stringify(hostile));
  const started = performance.now();
  await assert.rejects(promisify(execFile)(process.execPath, ['scripts/build-map.mjs', '--source', input, '--out-dir', output], {
    cwd: new URL('../../', import.meta.url).pathname, timeout: 2_000, maxBuffer: 2 * 1024 * 1024,
  }), error => {
    assert.equal(error.code, 2);
    assert.notEqual(error.code, 'ETIMEDOUT');
    assert.equal(error.stdout, '');
    assert.match(error.stderr, /OUT_OF_RANGE \/layout\/hints\/0\/row/);
    assert.ok(performance.now() - started < 2_000);
    return true;
  });
  await assert.rejects(readFile(output), { code: 'ENOENT' });
});

test('public source CLI gives structured refusals for inherited layout mode names', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'diagram-cli-mode-names-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const base = JSON.parse(await readFile(sourcePath, 'utf8'));
  for (const mode of ['toString', 'valueOf', 'hasOwnProperty']) {
    const input = join(directory, `${mode}.map.json`), output = join(directory, `${mode}-output`);
    await writeFile(input, JSON.stringify({ ...base, layout: { mode } }));
    await assert.rejects(promisify(execFile)(process.execPath, ['scripts/build-map.mjs', '--source', input, '--out-dir', output], {
      cwd: new URL('../../', import.meta.url).pathname,
    }), error => error.code === 2 && error.stdout === '' && /INVALID_VALUE \/layout\/mode/.test(error.stderr) && !/BUILD_FAILED: allowed\.includes/u.test(error.stderr));
    await assert.rejects(readFile(output), { code: 'ENOENT' });
  }
});

test('public source CLI compiles direction and page before requiring the browser', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'diagram-cli-later-slices-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const base = JSON.parse(await readFile(sourcePath, 'utf8'));
  const cases = [
    ['direction', { ...base, layout: { mode: 'auto', direction: 'LR' } }, /BROWSER_REQUIRED \/browser/],
    ['page', { ...base, page: { footer: 'Native page footer.' } }, /BROWSER_REQUIRED \/browser/],
  ];
  for (const [name, source, pattern] of cases) {
    const input = join(directory, `${name}.map.json`), output = join(directory, `${name}-output`);
    await writeFile(input, JSON.stringify(source));
    await assert.rejects(promisify(execFile)(process.execPath, ['scripts/build-map.mjs', '--source', input, '--out-dir', output, '--chromium', join(directory, 'missing-chromium')], {
      cwd: new URL('../../', import.meta.url).pathname,
    }), error => error.code === 2 && error.stdout === '' && pattern.test(error.stderr));
    assert.deepEqual(await readdir(output), ['check.json']);
  }
});

test('public source CLI admits the profile before requiring a real browser', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'diagram-cli-profile-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await assert.rejects(promisify(execFile)(process.execPath, ['scripts/build-map.mjs', '--source', sourcePath, '--out-dir', join(directory, 'output'), '--chromium', join(directory, 'missing-chromium')], {
    cwd: new URL('../../', import.meta.url).pathname,
  }), error => {
    assert.equal(error.code, 2);
    assert.equal(error.stdout, '');
    assert.match(error.stderr, /BROWSER_REQUIRED \/browser/);
    return true;
  });
  assert.deepEqual(await readdir(directory), ['output']);
  assert.deepEqual(await readdir(join(directory, 'output')), ['check.json']);
});

test('existing source output is refused before browser work and preserved', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'diagram-build-existing-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const outputDir = join(directory, 'output');
  await mkdir(outputDir);
  let called = false;
  await assert.rejects(buildDiagram({ sourcePath, outputDir, chromiumPath: '/unused' }, {
    browserBuilder: async () => { called = true; },
  }), error => error.diagnostics.some(row => row.code === 'OUTPUT_EXISTS'));
  assert.equal(called, false);
  assert.deepEqual(await readdir(directory), ['output']);
});

for (const shared of [false, true]) {
 for (const [name, one, two, expected, curved = false] of [
  ['split first', [[100,0],[100,100],[77,100],[50,100],[50,200]], [[77,0],[77,250]], 1],
  ['split both', [[100,0],[100,50],[100,100],[77,100],[50,100],[50,200]], [[77,0],[77,100],[77,150],[77,250]], 1],
  ['bend crossing', [[0,0],[50,50],[100,30]], [[50,0],[50,50],[50,100]], 1],
  ['bend touching', [[0,0],[50,50],[0,100]], [[50,0],[50,50],[50,100]], 0],
  ['curve vertex', [[0,0],[50,80],[100,0]], [[50,-20],[50,80],[50,120]], 1, true],
 ]) test(`whole-path crossing warning: ${name} (${shared ? 'shared' : 'unrelated'})`, () => {
  const model = {nodes: [], edges: [{id:'one', from:'a', to:'b'}, {id:'two', from:shared ? 'a' : 'c', to:'d'}]};
  const first = arrow('one', 'one', 0, 0, one);
  if (curved) {first.roundness = {type:2}; first.roughness = 0;}
  const profile = {...shape('profile', 'profile', -1000, -1000),
   customData: {locusMap: {kind:'node',role:'shape',semanticId:'profile'}, locusMapPresentation:'c4-reference-v1'}};
  const scene = {elements:[profile, first, arrow('two', 'two', 0, 0, two)]}, before = structuredClone(scene);
  const result = evaluateDiagramChecks({model, scene, browserMeasurement:passingMeasurement(), officialBrowser:true});
  const warning = result.checks.find(row => row.code === 'EDGE_CROSSING_WARNING');
  assert.equal(warning.value, expected);
  assert.deepEqual(warning.ids, expected ? ['one','two'] : []);
  assert.equal(result.layout.counts.edgeCrossings, shared ? 0 : expected);
  assert.equal(result.layout.readerCounts.sharedEndpointCrossings, shared ? expected : 0);
  const limit = result.checks.find(row => row.code === 'EDGE_CROSSING_LIMIT');
  assert.deepEqual(limit.value, {pairs:shared ? 0 : expected, share:shared ? 0 : expected});
  assert.equal(limit.passed, shared || expected === 0);
  assert.deepEqual(scene, before);
 });
}

test('buildDiagram surfaces EDGE_ROUTE_DETOUR warnings when a relation detours >4x direct distance and stays silent on a clean direct route', async t => {
  const c4Source = {
    schemaVersion: 1,
    id: 'detour-check',
    title: 'Detour surfacing check',
    question: 'Does a large route detour surface in diagnostics?',
    profile: 'c4-reference-v1',
    mainPath: ['a', 'b'],
    nodes: [
      { id: 'a', kind: 'component', label: 'A', body: 'Source component.' },
      { id: 'b', kind: 'component', label: 'B', body: 'Target component.' },
    ],
    relations: [
      { id: 'r-ab', from: 'a', to: 'b', label: 'calls' },
    ],
    layout: { mode: 'explicit', positions: { a: { x: 80, y: 80 }, b: { x: 520, y: 80 } } },
    page: { legend: false },
  };
  const directory = await mkdtemp(join(tmpdir(), 'diagram-build-detour-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const inputPath = join(directory, 'detour.map.json');
  await writeFile(inputPath, JSON.stringify(c4Source));

  for (const [name, points, expectWarning, fitZoom, singleScreen] of [
    ['detoured-restore-fail', [[0, 0], [0, -900], [440, -900], [440, 0]], true, 0.8, false],
    ['detoured-reader-fail', [[0, 0], [0, -900], [440, -900], [440, 0]], true, 0.3, true],
    ['direct', [[0, 0], [176, 0]], false, 0.8, false],
  ]) {
    const outDir = join(directory, name);
    let capturedViewId;
    const browserBuilder = async ({ chain }) => {
      const viewId = chain.rootViewId;
      capturedViewId = viewId;
      return {
        ok: true, mode: 'build', viewport: DIAGRAM_READABILITY.viewport, staticDelivery: false,
        scenes: {
          [viewId]: {
            elements: [
              { ...shape('lm:node:a:shape', 'a', 80, 80), width: 264, height: 112, customData: { locusMap: { kind: 'node', role: 'shape', semanticId: 'a' }, locusMapPresentation: 'c4-reference-v1' } },
              { ...shape('lm:node:b:shape', 'b', 520, 80), width: 264, height: 112, customData: { locusMap: { kind: 'node', role: 'shape', semanticId: 'b' }, locusMapPresentation: 'c4-reference-v1' } },
              arrow('lm:edge:r-ab:arrow', 'r-ab', 344, 136, points),
            ],
            appState: {}, files: {},
          },
        },
        images: { [viewId]: Buffer.from('diagnostic-png').toString('base64') },
        checks: [{ viewId, testDouble: true }],
        layoutDiagnostics: [{ viewId, diagnostics: [] }],
        diagramMeasurements: { [viewId]: passingMeasurement({ fitZoom }) },
      };
    };
    const emitted = [];
    let caught;
    await assert.rejects(
      buildDiagram({ sourcePath: inputPath, outputDir: outDir, singleScreen, chromiumPath: '/unused' }, {
        browserBuilder,
        browserRestorer: async () => ({
          ok: false, mode: 'restore', viewport: { width: 1600, height: 1000 },
          scenes: { [capturedViewId]: { elements: [], appState: {}, files: {} } }, checks: [],
        }),
        onDiagnostic: item => emitted.push(item),
      }),
      error => { caught = error; return true; },
    );
    const report = JSON.parse(await readFile(join(outDir, 'check.json'), 'utf8'));
    const checkRow = report.checks.find(row => row.code === 'EDGE_ROUTE_DETOUR');
    const adjacentRow = report.checks.find(row => row.code === 'ADJACENT_EDGE_DETOUR');
    assert.equal(checkRow.passed, !expectWarning);
    assert.deepEqual(adjacentRow.limit, { maxRatio: 2.5 });
    const expectedCount = expectWarning ? 1 : 0;
    assert.equal(caught.diagnostics.filter(row => row.code === 'EDGE_ROUTE_DETOUR' && row.severity === 'warning').length, expectedCount);
    assert.equal(report.diagnostics.filter(row => row.code === 'EDGE_ROUTE_DETOUR' && row.severity === 'warning').length, expectedCount);
    assert.equal(emitted.filter(row => row.code === 'EDGE_ROUTE_DETOUR').length, 0);
    if (fitZoom < 0.55) {
      assert.ok(caught.diagnostics.some(row => row.code === 'DIAGRAM_CHECK_FAILED'));
      assert.ok(caught.diagnostics.some(row => row.code === 'FIT_ZOOM_MIN'));
    } else {
      assert.ok(caught.diagnostics.some(row => row.code === 'OFFICIAL_RENDER'));
    }
    if (expectWarning) {
      const diag = report.diagnostics.find(row => row.code === 'EDGE_ROUTE_DETOUR');
      assert.equal(diag.path, '/relations/r-ab');
      assert.deepEqual(diag.ids, ['r-ab']);
    }
  }
});

test('routeDetours formats ADJACENT_EDGE_DETOUR warnings alongside EDGE_ROUTE_DETOUR', () => {
  const diagnostics = routeDetours([
    { code: 'EDGE_ROUTE_DETOUR', severity: 'warning', passed: true, ids: [], value: { count: 0, maxRatio: 0 }, limit: { maxRatio: 4 } },
    { code: 'ADJACENT_EDGE_DETOUR', severity: 'warning', passed: false, ids: ['r-engine-server'], value: { count: 1, maxRatio: 3.12 }, limit: { maxRatio: 2.5 } },
  ]);
  assert.deepEqual(diagnostics.map(d => ({ code: d.code, severity: d.severity, path: d.path, ids: d.ids })), [
    { code: 'ADJACENT_EDGE_DETOUR', severity: 'warning', path: '/relations/r-engine-server', ids: ['r-engine-server'] },
  ]);
  assert.match(diagnostics[0].message, /2\.5× card gap.*3\.12×.*r-engine-server/);
});

test('passing source CLI build calls onDiagnostic for EDGE_ROUTE_DETOUR and omits it for direct routes', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'diagram-cli-detour-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const exec = promisify(execFile);
  const base = {
    schemaVersion: 1,
    id: 'detour-cli',
    title: 'Detour CLI surfacing',
    question: 'Does a passing build report EDGE_ROUTE_DETOUR?',
    profile: 'c4-reference-v1',
    mainPath: ['a', 'b'],
    nodes: [
      { id: 'a', kind: 'component', label: 'A', body: 'Source component.' },
      { id: 'b', kind: 'component', label: 'B', body: 'Target component.' },
    ],
    layout: { mode: 'explicit', routing: 'orthogonal', positions: { a: { x: 80, y: 80 }, b: { x: 520, y: 80 } } },
    page: { legend: false },
  };
  for (const [name, relations, expectWarning] of [
    ['detoured', [{ id: 'r-ab', from: 'a', to: 'b', label: 'calls', ports: { from: { side: 'bottom', at: 0.5 }, to: { side: 'bottom', at: 0.5 } }, route: { waypoints: [{ x: 212, y: 1200 }, { x: 652, y: 1200 }] } }], true],
    ['direct', [{ id: 'r-ab', from: 'a', to: 'b', label: 'calls', ports: { from: { side: 'right', at: 0.5 }, to: { side: 'left', at: 0.5 } } }], false],
  ]) {
    const input = join(directory, `${name}.map.json`), output = join(directory, `${name}-out`);
    await writeFile(input, JSON.stringify({ ...base, relations }));
    const { stderr } = await exec(process.execPath, [
      '--loader', new URL('../helpers/default-routing-loader.mjs', import.meta.url).pathname,
      'scripts/build-map.mjs', '--source', input, '--out-dir', output,
    ], { cwd: new URL('../../', import.meta.url).pathname, timeout: 30000, maxBuffer: 2 * 1024 * 1024 });
    const report = JSON.parse(await readFile(join(output, 'check.json'), 'utf8'));
    assert.equal(report.render, 'passed');
    const expectedCount = expectWarning ? 1 : 0;
    assert.equal(report.diagnostics.filter(row => row.code === 'EDGE_ROUTE_DETOUR' && row.severity === 'warning').length, expectedCount);
    assert.equal(stderr.match(/EDGE_ROUTE_DETOUR/g)?.length ?? 0, expectedCount);
  }
});

test('late restore failure after passing reader checks emits EDGE_ROUTE_DETOUR and MAIN_PATH_MISSING once without duplicates', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'diagram-cli-late-fail-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const exec = promisify(execFile);
  const { pathToFileURL } = await import('node:url');
  const helperBrowserUrl = new URL('../helpers/default-routing-browser.mjs', import.meta.url).href;
  const browserDoublePath = join(directory, 'restore-fail-browser.mjs');
  const loaderPath = join(directory, 'restore-fail-loader.mjs');
  await writeFile(browserDoublePath, [
    `export { runBrowserBuild } from ${JSON.stringify(helperBrowserUrl)};`,
    'export async function runBrowserRestore({ viewport }) {',
    '  return { ok: false, mode: "restore", viewport, scenes: {}, checks: [] };',
    '}',
  ].join('\n'));
  await writeFile(loaderPath, [
    'export async function resolve(specifier, context, nextResolve) {',
    '  if (specifier === "./browserBuild.mjs" && /\\/buildDiagram\\.mjs$/.test(context.parentURL ?? ""))',
    `    return { url: ${JSON.stringify(pathToFileURL(browserDoublePath).href)}, shortCircuit: true };`,
    '  return nextResolve(specifier, context);',
    '}',
  ].join('\n'));
  const input = join(directory, 'late-fail.map.json'), output = join(directory, 'out');
  await writeFile(input, JSON.stringify({
    schemaVersion: 1,
    id: 'detour-late-fail',
    title: 'Late restore failure check',
    question: 'Does a late restore error duplicate warnings?',
    profile: 'editorial-v5',
    nodes: [
      { id: 'a', kind: 'component', label: 'A', body: 'Source component.' },
      { id: 'b', kind: 'component', label: 'B', body: 'Target component.' },
    ],
    relations: [
      { id: 'r-ab', from: 'a', to: 'b', label: 'calls', ports: { from: { side: 'bottom', at: 0.5 }, to: { side: 'bottom', at: 0.5 } }, route: { waypoints: [{ x: 212, y: 1200 }, { x: 652, y: 1200 }] } },
    ],
    layout: { mode: 'explicit', routing: 'orthogonal', positions: { a: { x: 80, y: 80 }, b: { x: 520, y: 80 } } },
    page: { legend: false },
  }));
  let failed;
  try {
    await exec(process.execPath, [
      '--loader', loaderPath, 'scripts/build-map.mjs', '--source', input, '--out-dir', output,
    ], { cwd: new URL('../../', import.meta.url).pathname, timeout: 30000, maxBuffer: 2 * 1024 * 1024 });
  } catch (error) { failed = error; }
  assert.ok(failed && failed.code !== 0);
  const report = JSON.parse(await readFile(join(output, 'check.json'), 'utf8'));
  assert.equal(report.status, 'failed');
  assert.equal(report.diagnostics.filter(row => row.code === 'EDGE_ROUTE_DETOUR').length, 1);
  assert.equal(report.diagnostics.filter(row => row.code === 'MAIN_PATH_MISSING').length, 1);
  assert.equal((failed.stderr.match(/EDGE_ROUTE_DETOUR/g) ?? []).length, 1);
  assert.equal((failed.stderr.match(/MAIN_PATH_MISSING/g) ?? []).length, 1);
  assert.ok(failed.stderr.includes('BUILD_FAILURE') || failed.stderr.includes('VIEW') || failed.stderr.includes('BROWSER_RESTORE'));
});

test('TITLE_WRAP_WARNING flags awkward wraps without failing builds or nagging over balanced/explicit breaks', () => {
  const cardShape = (semanticId, width, x = 0, type = 'rectangle') => ({
    id: `shape_${semanticId}`, type, x, y: 0, width, height: 160, angle: 0, isDeleted: false,
    customData: { locusMap: { kind: 'node', role: 'shape', semanticId } },
  });
  const titleText = (semanticId, text, width, { fontSize = 20, originalText = text.replace(/\n/gu, ' '), x = 0 } = {}) => ({
    id: `name_${semanticId}`, type: 'text', x: x + 18, y: 18, width, height: text.split('\n').length * fontSize * 1.25,
    angle: 0, text, originalText, fontSize, isDeleted: false,
    customData: { locusMap: { kind: 'node', role: 'name', semanticId } },
  });

  const editorialModel = {
    presentationProfile: 'editorial-v4',
    nodes: [
      { id: 'single', label: 'Prediction study, 208 trials' },
      { id: 'balanced', label: 'Across 208 trials, RMSE ≠ profit' },
      { id: 'balanced_wide_rect', label: 'Chapter 3. Comparing models by prediction quality' },
      { id: 'explicit', label: 'First line\nSecond' },
      { id: 'narrow_fits_wide', label: 'Chapter 1. Early market M5' },
      { id: 'orphan_wide', label: 'Chapter 7. Daily h1 forecasts (series T-376)' },
      { id: 'three_lines', label: 'This long card title has too many words to fit within two lines of text' },
    ],
    edges: [],
  };
  const scene = {
    elements: [
      cardShape('single', 420, 0),
      titleText('single', 'Prediction study, 208 trials', 356, { x: 0 }),

      cardShape('balanced', 320, 500, 'line'),
      titleText('balanced', 'Across 208 trials,\nRMSE ≠ profit', 236, { x: 500 }),

      cardShape('balanced_wide_rect', 420, 900),
      titleText('balanced_wide_rect', 'Chapter 3. Comparing models\nby prediction quality', 356, { x: 900 }),

      cardShape('explicit', 320, 1400),
      titleText('explicit', 'First line\nSecond', 256, { originalText: 'First line\nSecond', x: 1400 }),

      cardShape('narrow_fits_wide', 320, 1800),
      titleText('narrow_fits_wide', 'Chapter 1. Early\nmarket M5', 256, { x: 1800 }),

      cardShape('orphan_wide', 420, 2200),
      titleText('orphan_wide', 'Chapter 7. Daily h1 forecasts (series\nT-376)', 356, { x: 2200 }),

      cardShape('three_lines', 320, 2700),
      titleText('three_lines', 'This long card title\nhas too many words to\nfit within two lines of text', 256, { x: 2700 }),
    ],
  };

  const result = evaluateDiagramChecks({
    model: editorialModel,
    scene,
    browserMeasurement: passingMeasurement(),
    officialBrowser: true,
  });
  assert.equal(result.passed, true, 'TITLE_WRAP_WARNING must remain a warning and never fail the build');
  const warning = result.checks.find(row => row.code === 'TITLE_WRAP_WARNING');
  assert.equal(warning.severity, 'warning');
  assert.equal(warning.passed, false);
  assert.deepEqual(warning.ids, ['narrow_fits_wide', 'orphan_wide', 'three_lines']);
  assert.equal(warning.value.count, 3);
  assert.equal(warning.value.maxLines, 3);
  assert.ok(warning.value.maxExtraWidthPx > 0);

  const byId = new Map(warning.details.map(item => [item.id, item]));
  assert.ok(byId.get('narrow_fits_wide').reasons.includes('wider-size-fits'));
  assert.equal(byId.get('narrow_fits_wide').suggestedSize, 'extra-wide');
  assert.deepEqual(byId.get('orphan_wide').reasons, ['orphan-wrap']);
  assert.equal(byId.get('orphan_wide').suggestedSize, undefined);
  assert.ok(byId.get('orphan_wide').extraWidthPx > 0);
  assert.deepEqual(byId.get('three_lines').reasons, ['many-lines']);
  assert.equal(byId.get('three_lines').suggestedSize, 'extra-wide');

  const clean = evaluateDiagramChecks({
    model: { presentationProfile: 'editorial-v4', nodes: [{ id: 'single', label: 'Short title' }], edges: [] },
    scene: { elements: [cardShape('single', 420, 0), titleText('single', 'Short title', 356, { x: 0 })] },
    browserMeasurement: passingMeasurement(),
    officialBrowser: true,
  });
  const cleanWarning = clean.checks.find(row => row.code === 'TITLE_WRAP_WARNING');
  assert.deepEqual(cleanWarning, {
    code: 'TITLE_WRAP_WARNING',
    severity: 'warning',
    passed: true,
    ids: [],
    value: { count: 0, maxLines: 1, maxExtraWidthPx: 0 },
    limit: { maxCount: 0 },
  });
});

test('inspectTitleWraps aligns with real Draw 0.4.0 composite shapes, balanced wraps, hyphens, C4 wide, and handwritten metrics', () => {
  const renderScene = (profile, nodes, style) => {
    const compiled = compileDiagramSource({
      schemaVersion: 1,
      id: 'wrap-draw-check',
      title: 'Title wrap real Draw check',
      question: 'Do title wrap diagnostics match real Draw 0.4.0 output?',
      profile: profile === 'editorial-v4' ? 'editorial-v5' : profile,
      nodes,
      relations: [],
      layout: {
        mode: 'explicit',
        positions: Object.fromEntries(nodes.map((node, index) => [node.id, { x: index * 480, y: 0 }])),
      },
      page: { legend: false },
    });
    // Exercise the original title metrics of saved v4 documents independently of source admission.
    const model = { ...compiled.model, presentationProfile: profile };
    const elements = createSceneSkeleton(model, {}, style ? { style } : undefined);
    return { model, scene: { elements } };
  };

  // 1. Canonical C4 data store (cylinder composite card): never classified as standard rectangle -> no wider-size-fits or suggestedSize.
  const c4Store = renderScene('c4-reference-v1', [
    { id: 'store', kind: 'store', label: 'Customer payment routing log', body: 'Stores routing log.' },
  ]);
  assert.deepEqual(inspectTitleWraps(c4Store.model, c4Store.scene), []);

  // 2. Editorial composite cards (decision hexagon, artifact document) + hyphen wrap + balanced single-word wraps + short orphan.
  const editorial = renderScene('editorial-v4', [
    { id: 'dec', kind: 'decision', label: 'Should we halt trading?', body: 'Gate.' },
    { id: 'doc', kind: 'artifact', label: 'Customer payment routing log', body: 'Spec.' },
    { id: 'hyph', kind: 'component', label: 'Management-Authorization-Reconciliation', body: 'Sync.' },
    { id: 'bal_en', kind: 'component', size: 'extra-wide', label: 'CustomerTransaction AuthorizationService', body: 'Auth.' },
    { id: 'bal_ru_1', kind: 'component', size: 'extra-wide', label: `Rail connections for ${cyrillicName}–${secondCyrillicName}`, body: 'Check.' },
    { id: 'bal_ru_2', kind: 'component', size: 'extra-wide', label: `${secondCyrillicName}-${cyrillicName} interconnections`, body: 'Route.' },
    { id: 'orphan', kind: 'component', size: 'extra-wide', label: 'Chapter 7. Daily h1 forecasts (series T-376)', body: 'Tail.' },
  ]);
  for (const id of ['bal_en', 'bal_ru_1', 'bal_ru_2']) {
    const title = editorial.scene.elements.find(el => el.customData?.locusMap?.role === 'name'
      && el.customData.locusMap.semanticId === id);
    assert.match(title.text, /^[^\n]+\n\S+$/u, `${id} must wrap with a single word on the second line`);
  }
  const editorialFindings = inspectTitleWraps(editorial.model, editorial.scene);
  assert.deepEqual(editorialFindings.map(item => item.id).sort(), ['hyph', 'orphan']);
  const hyphFinding = editorialFindings.find(item => item.id === 'hyph');
  assert.ok(hyphFinding.reasons.includes('wider-size-fits'));
  assert.equal(hyphFinding.suggestedSize, 'extra-wide');
  assert.ok(hyphFinding.extraWidthPx <= 100, `hyphen title deficit (${hyphFinding.extraWidthPx}) must reflect originalText without a synthetic space`);
  const orphanFinding = editorialFindings.find(item => item.id === 'orphan');
  assert.deepEqual(orphanFinding.reasons, ['orphan-wrap']);
  assert.equal(orphanFinding.suggestedSize, undefined);

  // Confirm Draw actually fits the hyphen title on 1 line at extra-wide.
  const editorialWideHyph = renderScene('editorial-v4', [
    { id: 'hyph', kind: 'component', size: 'extra-wide', label: 'Management-Authorization-Reconciliation', body: 'Sync.' },
  ]);
  assert.deepEqual(inspectTitleWraps(editorialWideHyph.model, editorialWideHyph.scene), []);

  // Verify recovered slot width on centered decision hexagon avoids inflated extraWidthPx when a hexagon title has 3+ lines.
  const hexThreeLines = renderScene('editorial-v4', [
    { id: 'hex_long', kind: 'decision', label: 'Decision to halt all active trading strategies', body: 'Gate.' },
  ]);
  const hexFinding = inspectTitleWraps(hexThreeLines.model, hexThreeLines.scene);
  assert.equal(hexFinding.length, 1);
  assert.deepEqual(hexFinding[0].reasons, ['many-lines']);
  assert.equal(hexFinding[0].suggestedSize, undefined);

  // 3. C4 modern-v2 positive and negative cases verified against actual Draw rendering at normal (280) and wide (360).
  const c4Normal = renderScene('c4-modern-v2', [
    { id: 'fits_wide', kind: 'component', label: 'Payment Settlement Hub', body: 'Routes payments.' },
    { id: 'still_wraps', kind: 'component', label: 'Payment Settlement Gateway', body: 'Routes payments.' },
  ]);
  const c4NormalFindings = new Map(inspectTitleWraps(c4Normal.model, c4Normal.scene).map(item => [item.id, item]));
  assert.deepEqual(c4NormalFindings.get('fits_wide').reasons, ['wider-size-fits']);
  assert.equal(c4NormalFindings.get('fits_wide').suggestedSize, 'wide');
  assert.deepEqual(c4NormalFindings.get('still_wraps').reasons, ['many-lines']);
  assert.equal(c4NormalFindings.get('still_wraps').suggestedSize, 'wide');

  const c4Wide = renderScene('c4-modern-v2', [
    { id: 'fits_wide', kind: 'component', size: 'wide', label: 'Payment Settlement Hub', body: 'Routes payments.' },
    { id: 'still_wraps', kind: 'component', size: 'wide', label: 'Payment Settlement Gateway', body: 'Routes payments.' },
    { id: 'bal_c4', kind: 'component', size: 'wide', label: 'Authentication Microservice', body: 'Handles auth.' },
  ]);
  const c4WideFindings = inspectTitleWraps(c4Wide.model, c4Wide.scene);
  assert.deepEqual(c4WideFindings.map(item => item.id), ['still_wraps']);
  assert.deepEqual(c4WideFindings[0].reasons, ['orphan-wrap']);
  assert.equal(c4WideFindings[0].suggestedSize, undefined);

  // 4. Handwritten style (Excalifont fontFamily: 5) uses handwritten metrics consistently.
  const handwritten = renderScene('editorial-v4', [
    { id: 'hw_fits_wide', kind: 'component', label: 'Chapter 1. Early market sales', body: 'Notes.' },
  ], 'handwritten');
  const hwName = handwritten.scene.elements.find(el => el.customData?.locusMap?.role === 'name');
  assert.equal(hwName.fontFamily, 5);
  assert.ok(hwName.text.includes('\n'), 'handwritten title should wrap at 320px');
  const hwFindings = inspectTitleWraps(handwritten.model, handwritten.scene);
  assert.equal(hwFindings.length, 1);
  assert.ok(hwFindings[0].reasons.includes('wider-size-fits'));
  assert.equal(hwFindings[0].suggestedSize, 'extra-wide');
  const handwrittenWide = renderScene('editorial-v4', [
    { id: 'hw_fits_wide', kind: 'component', size: 'extra-wide', label: 'Chapter 1. Early market sales', body: 'Notes.' },
  ], 'handwritten');
  assert.deepEqual(inspectTitleWraps(handwrittenWide.model, handwrittenWide.scene), []);
});

test('TONE_SATURATION_WARNING flags traffic-light editorial boards while allowing calm neutral boards', () => {
  const makeBoard = (presentationProfile, nodeTones = {}, accent) => ({
    presentationProfile,
    nodes: ['a', 'b', 'c', 'd', 'e', 'f'].map(id => ({ id, label: `Card ${id}`, body: 'Summary.' })),
    edges: [],
    layout: {
      presentation: {
        ...(accent ? { accent } : {}),
        ...(Object.keys(nodeTones).length ? { nodeTones } : {}),
        relations: {},
      },
    },
  });
  const scene = { elements: ['a', 'b', 'c', 'd', 'e', 'f'].map((id, index) => shape(`shape-${id}`, id, index * 240, 0)) };

  // Calm board: 1 accent + 1 caution out of 6 cards stays passing.
  const calm = evaluateDiagramChecks({
    model: makeBoard('editorial-v5', { b: 'caution' }, 'a'),
    scene,
    browserMeasurement: passingMeasurement(),
    officialBrowser: true,
  });
  const calmRow = calm.checks.find(row => row.code === 'TONE_SATURATION_WARNING');
  assert.equal(calmRow.severity, 'warning');
  assert.equal(calmRow.passed, true);
  assert.deepEqual(calmRow.ids, []);
  assert.deepEqual(presentationWarnings(calm.checks), []);

  // Traffic-light board: 3 negative + 1 caution out of 6 cards (66.7% alert) warns without failing the build.
  const saturated = evaluateDiagramChecks({
    model: makeBoard('editorial-v5', { a: 'negative', b: 'negative', c: 'negative', d: 'caution' }),
    scene,
    browserMeasurement: passingMeasurement(),
    officialBrowser: true,
  });
  assert.equal(saturated.passed, true);
  const satRow = saturated.checks.find(row => row.code === 'TONE_SATURATION_WARNING');
  assert.equal(satRow.severity, 'warning');
  assert.equal(satRow.passed, false);
  assert.deepEqual(satRow.ids, ['a', 'b', 'c', 'd']);
  assert.equal(satRow.value.negative, 3);
  assert.equal(satRow.value.caution, 1);
  const warnings = presentationWarnings(saturated.checks);
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0].code, 'TONE_SATURATION_WARNING');
  assert.match(warnings[0].message, /neutral by default/i);

  // Colored saturation via positive/accent >= 60% also warns.
  const multiColored = inspectToneSaturation(makeBoard('editorial-v4', { a: 'positive', b: 'positive', c: 'caution' }, 'd'));
  assert.equal(multiColored.saturated, true);
  assert.deepEqual(multiColored.ids, ['c', 'a', 'b', 'd']);

  // Small boards (< 4 nodes) do not trigger saturation, and non-editorial profiles omit the check.
  const tiny = inspectToneSaturation({
    presentationProfile: 'editorial-v5',
    nodes: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
    edges: [],
    layout: { presentation: { nodeTones: { a: 'negative', b: 'caution' } } },
  });
  assert.equal(tiny.saturated, false);

  const c4 = evaluateDiagramChecks({
    model: makeBoard('c4-reference-v1'),
    scene,
    browserMeasurement: passingMeasurement(),
    officialBrowser: true,
  });
  assert.equal(c4.checks.find(row => row.code === 'TONE_SATURATION_WARNING'), undefined);
});

test('CARD_SLOT_OVERLOAD_WARNING catches stacked metadata and overlong ALL-CAPS tags while allowing clean 3-slot cards', () => {
  const overloadModel = {
    presentationProfile: 'editorial-v5',
    nodes: [
      {
        id: 'clean_workflow',
        label: 'Step 1 · Validate submission',
        body: 'Details.',
        technical: {
          technology: 'Code: :quiz-api -> SubmitUseCase :: execute()',
          responsibility: '• Checks active attempt\n• Rejects duplicate answers\n• Persists payload',
        },
      },
      {
        id: 'stacked_dense',
        label: 'Return Horizons 1–30d',
        body: 'Details.',
        technical: {
          tag: 'CLOSED',
          technology: '49 cards · Ridge / CatBoost',
          responsibility: '• Line 1 forecast\n• Line 2 account\n• Line 3 stop verdict',
        },
      },
      {
        id: 'long_caps_tag',
        label: 'News Signals Pipeline',
        body: 'Details.',
        technical: {
          tag: 'PAUSED · NO CANDIDATE · WAVE 4',
          responsibility: 'Awaiting point-in-time fix.',
        },
      },
      {
        id: 'triple_meta',
        label: 'Daily Risk Overlay',
        body: 'Details.',
        technical: {
          tag: 'PIVOT',
          technology: '9 cards · ADR-010 v3',
          responsibility: 'Short summary.',
        },
      },
    ],
    edges: [],
    layout: {
      presentation: {
        nodeAppearance: {
          triple_meta: { badge: 'ACTIVE' },
        },
        relations: {},
      },
    },
  };
  const findings = inspectCardSlotOverload(overloadModel);
  assert.deepEqual(findings.map(item => item.id), ['stacked_dense', 'long_caps_tag', 'triple_meta']);
  assert.deepEqual(findings[0].reasons, ['stacked-slots']);
  assert.deepEqual(findings[1].reasons, ['overlong-uppercase-tag']);
  assert.deepEqual(findings[2].reasons, ['stacked-metadata']);

  const scene = { elements: overloadModel.nodes.map((node, index) => shape(`shape-${node.id}`, node.id, index * 240, 0)) };
  const evaluated = evaluateDiagramChecks({
    model: overloadModel,
    scene,
    browserMeasurement: passingMeasurement(),
    officialBrowser: true,
  });
  assert.equal(evaluated.passed, true);
  const row = evaluated.checks.find(item => item.code === 'CARD_SLOT_OVERLOAD_WARNING');
  assert.equal(row.severity, 'warning');
  assert.equal(row.passed, false);
  assert.deepEqual(row.ids, ['stacked_dense', 'long_caps_tag', 'triple_meta']);
  assert.equal(presentationWarnings(evaluated.checks).some(item => item.code === 'CARD_SLOT_OVERLOAD_WARNING'), true);

  // task-card-v1 omits CARD_SLOT_OVERLOAD_WARNING because its card schema owns fixed header metadata.
  const taskModel = { ...overloadModel, presentationProfile: 'task-card-v1' };
  const taskEval = evaluateDiagramChecks({
    model: taskModel,
    scene,
    browserMeasurement: passingMeasurement(),
    officialBrowser: true,
  });
  assert.equal(taskEval.checks.find(item => item.code === 'CARD_SLOT_OVERLOAD_WARNING'), undefined);
});

test('source CLI and API validate --single-screen exclusivity and map-build-invocation round-trips', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'diagram-cli-reading-mode-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const exec = promisify(execFile);
  for (const args of [
    ['--single-screen', '--out-dir', join(directory, 'no-source')],
    ['--multi-screen', '--out-dir', join(directory, 'no-source-multi')],
    ['--source', sourcePath, '--single-screen', '--multi-screen', '--out-dir', join(directory, 'both')],
    ['--tasks-dir', directory, '--single-screen'],
    ['--tasks-dir', directory, '--multi-screen'],
    ['--author', sourcePath, '--research', sourcePath, '--source-bindings', sourcePath, '--single-screen', '--out-dir', join(directory, 'author-single')],
    ['--author', sourcePath, '--research', sourcePath, '--source-bindings', sourcePath, '--multi-screen', '--out-dir', join(directory, 'author-multi')],
  ]) {
    await assert.rejects(
      exec(process.execPath, ['scripts/build-map.mjs', ...args], { cwd: new URL('../../', import.meta.url).pathname }),
      error => error.code === 2 && /INVALID_INVOCATION/.test(error.stderr),
      args.join(' '),
    );
  }
  for (const invalid of [
    { singleScreen: true, multiScreen: true },
    { singleScreen: false, multiScreen: false },
    { singleScreen: 'true' },
    { multiScreen: 0 },
    { singleScreen: null },
  ]) {
    await assert.rejects(
      buildDiagram({ sourcePath: join(directory, 'unreached.map.json'), outputDir: join(directory, 'never-created'), ...invalid }),
      error => error.diagnostics?.some(item => item.code === 'INVALID_INVOCATION'),
    );
  }
  // recordedInvocation / rebuildCommand round-trip interactive (default), --multi-screen, and --single-screen, and reject malformed combinations.
  const repo = directory;
  const srcRel = 'diagram.map.json';
  const docPath = join(repo, 'diagram.locus-map.json');
  const defaultRecipe = recordedInvocation({ source: join(repo, srcRel) }, repo, [srcRel], docPath);
  assert.deepEqual(defaultRecipe, { source: srcRel });
  const defaultCmd = rebuildCommand({ recipe: defaultRecipe, inputs: [srcRel], document: 'diagram.locus-map.json' }, repo, docPath, 'out', null, repo);
  assert.doesNotMatch(defaultCmd, /--single-screen|--multi-screen/);

  const multiRecipe = recordedInvocation({ source: join(repo, srcRel), 'multi-screen': true }, repo, [srcRel], docPath);
  assert.deepEqual(multiRecipe, { source: srcRel, 'multi-screen': true });
  assert.match(rebuildCommand({ recipe: multiRecipe, inputs: [srcRel], document: 'diagram.locus-map.json' }, repo, docPath, 'out', null, repo), /--multi-screen/);

  const singleRecipe = recordedInvocation({ source: join(repo, srcRel), 'single-screen': true }, repo, [srcRel], docPath);
  assert.deepEqual(singleRecipe, { source: srcRel, 'single-screen': true });
  assert.match(rebuildCommand({ recipe: singleRecipe, inputs: [srcRel], document: 'diagram.locus-map.json' }, repo, docPath, 'out', null, repo), /--single-screen/);

  assert.throws(() => recordedInvocation({ source: join(repo, srcRel), 'single-screen': true, 'multi-screen': true }, repo, [srcRel], docPath));
  assert.throws(() => recordedInvocation({ source: join(repo, srcRel), 'single-diagram': true }, repo, [srcRel], docPath));
  assert.throws(() => recordedInvocation({ author: join(repo, 'a.mjs'), research: join(repo, 'r.json'), 'source-bindings': join(repo, 'b.json'), 'single-screen': true }, repo, ['a.mjs', 'r.json', 'b.json'], docPath));
  assert.equal(rebuildCommand({ recipe: { source: srcRel, 'single-screen': true, 'multi-screen': true }, inputs: [srcRel], document: 'diagram.locus-map.json' }, repo, docPath, 'out', null, repo), null);
  assert.equal(rebuildCommand({ recipe: { source: srcRel, 'single-diagram': true }, inputs: [srcRel], document: 'diagram.locus-map.json' }, repo, docPath, 'out', null, repo), null);
  assert.equal(rebuildCommand({ recipe: { author: 'a.mjs', research: 'r.json', 'source-bindings': 'b.json', 'single-screen': true }, inputs: ['a.mjs', 'r.json', 'b.json'], document: 'diagram.locus-map.json' }, repo, docPath, 'out', null, repo), null);
  assert.equal(rebuildCommand({ recipe: { author: 'a.mjs', research: 'r.json', 'source-bindings': 'b.json', 'multi-screen': true }, inputs: ['a.mjs', 'r.json', 'b.json'], document: 'diagram.locus-map.json' }, repo, docPath, 'out', null, repo), null);
});

test('source build emits matching provenance in check.json on post-compile failure and in diagramCheckReport', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'diagram-build-provenance-'));
  t.after(() => rm(directory, { recursive: true, force: true }));

  // diagramCheckReport omits provenance when absent and preserves it when provided.
  const withoutProv = diagramCheckReport({ status: 'draft', render: 'passed', checks: [], outputs: {} });
  assert.equal(Object.hasOwn(withoutProv, 'provenance'), false);
  const sampleProv = {
    schemaVersion: 1,
    route: 'source',
    tools: { locusMap: '0.7.41', locusDraw: '0.13.0' },
    views: [{ viewId: 'v', presentationProfile: 'c4-reference-v1', diagramType: 'c4-component', style: 'handwritten', handwrittenCardFill: 'hachure' }],
  };
  const withProv = diagramCheckReport({ status: 'draft', render: 'passed', checks: [], outputs: {}, provenance: sampleProv });
  assert.deepEqual(withProv.provenance, sampleProv);

  const source = { ...JSON.parse(await readFile(sourcePath, 'utf8')), diagramType: 'c4-component' };
  const inputPath = join(directory, 'with-type.map.json');
  await writeFile(inputPath, JSON.stringify(source));
  const outputDir = join(directory, 'out-fail');
  let capturedProvenance = null;
  const browserBuilder = async ({ chain, provenance }) => {
    capturedProvenance = provenance;
    const viewId = chain.rootViewId;
    return {
      ok: true, mode: 'build', viewport: DIAGRAM_READABILITY.viewport, staticDelivery: false,
      scenes: { [viewId]: { elements: [shape('shape', 'entry')], appState: {}, files: {} } },
      images: { [viewId]: Buffer.from('diagnostic-png').toString('base64') },
      checks: [{ viewId, testDouble: true }],
      layoutDiagnostics: [{ viewId, diagnostics: [] }],
      diagramMeasurements: { [viewId]: passingMeasurement() },
    };
  };
  await assert.rejects(
    buildDiagram(
      { sourcePath: inputPath, outputDir, style: 'handwritten', handwrittenCardFill: 'hachure', chromiumPath: '/unused' },
      {
        browserBuilder,
        browserRestorer: async () => null,
        profileResolver: () => 'editorial-v5',
      },
    ),
  );
  const check = JSON.parse(await readFile(join(outputDir, 'check.json'), 'utf8'));
  assert.equal(check.status, 'failed');
  assert.deepEqual(check.provenance, capturedProvenance);
  assert.equal(check.provenance.route, 'source');
  assert.deepEqual(check.provenance.views, [{
    viewId: source.id,
    presentationProfile: 'editorial-v5',
    requestedProfile: 'c4-reference-v1',
    diagramType: 'c4-component',
    style: 'handwritten',
    handwrittenCardFill: 'hachure',
  }]);
});

test('source build writes identical provenance to check.json, source.map.json, and bundle in a real browser', {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' && 'Set LOCUS_MAP_BROWSER_TESTS=1.',
  timeout: 120000,
}, async t => {
  const { loadChainBundle } = await import('../../src/bundle/chain.js');
  const directory = await mkdtemp(join(tmpdir(), 'diagram-build-provenance-browser-'));
  t.after(() => rm(directory, { recursive: true, force: true }));

  const mjsPath = join(directory, 'prov-topic.mjs');
  await writeFile(mjsPath, `export default {
  schemaVersion: 1,
  id: 'prov-topic',
  title: 'Provenance Topic',
  question: 'How does intake reach storage?',
  profile: 'c4-reference-v1',
  diagramType: 'c4-component',
  nodes: [
    { id: 'api', label: 'API', technology: 'Node.js', body: 'Handles requests.', details: 'Validates incoming HTTP traffic.', sources: ['src/api.js:1-10'] },
    { id: 'db', label: 'Store', technology: 'SQLite', body: 'Persists rows.', details: 'Stores validated records.', sources: ['src/db.js:1-10'] },
  ],
  relations: [
    { id: 'r1', from: 'api', to: 'db', label: 'writes', details: 'Persists row.', sources: ['src/api.js:5-8'] },
  ],
  layout: { mode: 'auto', direction: 'LR' },
};\n`);
  const outputDir = join(directory, 'out-pass');
  const result = await buildDiagram({
    sourcePath: mjsPath,
    outputDir,
    style: 'handwritten',
    handwrittenCardFill: 'hachure',
  });
  assert.equal(result.status, 'draft');
  const check = JSON.parse(await readFile(result.checkPath, 'utf8'));
  const savedSource = JSON.parse(await readFile(result.sourcePath, 'utf8'));
  const loaded = await loadChainBundle(await readFile(result.bundlePath, 'utf8'));
  assert.equal(savedSource.diagramType, 'c4-component');
  assert.deepEqual(check.provenance, loaded.provenance);
  assert.equal(check.provenance.route, 'source');
  assert.deepEqual(check.provenance.views, [{
    viewId: 'prov-topic',
    presentationProfile: 'c4-reference-v1',
    diagramType: 'c4-component',
    style: 'handwritten',
    handwrittenCardFill: 'hachure',
  }]);
});
