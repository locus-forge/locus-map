import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { recordedInvocation, rebuildCommand } from '../../scripts/lib/map-build-invocation.mjs';
import { buildTopicModule } from '../../scripts/lib/topic-map-build.mjs';
import { buildDiagram } from '../../src/authoring/buildDiagram.mjs';
import { runMjsDiagramSource } from '../../src/authoring/canvasSource.mjs';
import {
  DIAGRAM_READABILITY,
  diagramCheckReport,
  evaluateDiagramChecks,
  resolveReadingMode,
} from '../../src/authoring/diagramChecks.js';
import { parseDiagramSourceText, validateDiagramSource } from '../../src/authoring/diagramSource.js';
import { validateDrawSceneSource } from '../../src/authoring/drawSceneSource.js';
import { mindMap } from '../../src/authoring/mindMapPrimitive.js';
import { bindPlantumlScene } from '../../src/authoring/plantumlBindings.js';
import { validateSequenceSource } from '../../src/authoring/sequenceSource.js';
import { loadChainBundle } from '../../src/bundle/chain.js';
import {
  DEFAULT_CONTENTS_RAIL_WIDTH,
  DESKTOP_VIEWER_CANVAS,
  DESKTOP_VIEWER_CHROME_HEIGHT,
  DESKTOP_VIEWER_WINDOW,
} from '../../src/viewer/fit.js';
import { installSuiteStateDir, isolateStateDir } from '../helpers/local-state.mjs';

await installSuiteStateDir();

const execFileAsync = promisify(execFile);
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const CLI = path.join(ROOT, 'scripts', 'locus-map.mjs');
const BROWSER_TESTS = process.env.LOCUS_MAP_BROWSER_TESTS === '1';

const shape = (id, semanticId, x = 0, y = 0, width = 200, height = 100) => ({
  id,
  type: 'rectangle',
  x,
  y,
  width,
  height,
  angle: 0,
  isDeleted: false,
  customData: { locusMap: { kind: 'node', role: 'shape', semanticId } },
});

const textEl = (id, text, fontSize, x = 20, y = 20, extra = {}) => ({
  id,
  type: 'text',
  x,
  y,
  width: 120,
  height: Math.ceil(fontSize * 1.25),
  angle: 0,
  text,
  fontSize,
  isDeleted: false,
  ...extra,
});

function measurement(overrides = {}) {
  return {
    viewport: DIAGRAM_READABILITY.viewport,
    deviceScaleFactor: 1,
    png: { width: 1332, height: 1199, scale: 1 },
    fitZoom: 0.835556,
    fontsAvailable: true,
    text: {},
    overflows: [],
    ...overrides,
  };
}

test('REQ-1 & REQ-2 (#154 2026-12-19 comment + Repro #2): Contents-open 996x718 desktop Viewer catches Fit readability failures that pass unobstructed 1600x1000 while keeping interactive 100% scale intact', () => {
  assert.deepEqual(DESKTOP_VIEWER_WINDOW, { width: 1280, height: 800 });
  assert.equal(DEFAULT_CONTENTS_RAIL_WIDTH, 284);
  assert.equal(DESKTOP_VIEWER_CHROME_HEIGHT, 82);
  assert.deepEqual(DESKTOP_VIEWER_CANVAS, { width: 996, height: 718 });
  assert.deepEqual(DIAGRAM_READABILITY.desktopViewer, {
    window: { width: 1280, height: 800 },
    contentsRailWidth: 284,
    chromeHeight: 82,
    canvas: { width: 996, height: 718 },
  });

  // 1. Exact #154#issuecomment-7874603254 scenario:
  //    A 1300x1125 sequence/architecture scene with 12 px message labels:
  //    - Unobstructed 1600x1000 (--single-screen): fitZoom = 0.835556 >= 0.70, rendered text = 10.027 px >= 9 px (PASSES!).
  //    - Realistic 1280x800 desktop Viewer with Contents rail open (996x718, --overview):
  //      viewerFit.zoom = 0.94 * (718 / 1125) = 0.599929 (>= 0.55, warns < 0.70),
  //      rendered text = 12 * 0.599929 = 7.199 px < 9 px (FAILS VIEWER_RENDERED_TEXT_MIN!).
  const drawModel = {
    presentationProfile: 'draw-scene-v1',
    nodes: [
      { id: 'client', body: 'Client service.', sources: ['src/client.js:1-10'] },
      { id: 'broker', body: 'Broker service.', sources: ['src/broker.js:1-10'] },
    ],
    edges: [],
  };
  const sequenceLikeScene = {
    elements: [
      shape('s-client', 'client', 0, 0, 220, 80),
      shape('s-broker', 'broker', 1080, 1045, 220, 80),
      textEl('t-title', 'Order sequence overview', 22, 20, 8),
      textEl('t-msg', 'Submit limit order', 12, 320, 340),
    ],
  };
  const singleScreenEval = evaluateDiagramChecks({
    model: drawModel,
    scene: sequenceLikeScene,
    browserMeasurement: measurement({ png: DIAGRAM_READABILITY.viewport, fitZoom: 0.835556 }),
    officialBrowser: true,
    singleScreen: true,
  });
  assert.equal(singleScreenEval.passed, true, 'unobstructed 1600x1000 check passes at ~10.03 px');
  assert.equal(singleScreenEval.checks.find(c => c.code === 'RENDERED_TEXT_MIN')?.passed, true);

  const overviewEval = evaluateDiagramChecks({
    model: drawModel,
    scene: sequenceLikeScene,
    browserMeasurement: measurement(),
    officialBrowser: true,
    overview: true,
  });
  assert.equal(overviewEval.passed, false, '996x718 Contents-open overview check must fail at ~7.20 px < 9 px');
  assert.deepEqual(overviewEval.fit, { zoom: 0.835556, minTextPxByRole: {} });
  assert.equal(overviewEval.viewerFit.zoom, 0.599929);
  assert.equal(overviewEval.viewerFit.minTextPx, 7.199);
  assert.deepEqual(overviewEval.viewerFit.canvas, { width: 996, height: 718 });
  assert.equal(overviewEval.checks.find(c => c.code === 'VIEWER_FIT_ZOOM_MIN')?.passed, true);
  assert.equal(overviewEval.checks.find(c => c.code === 'VIEWER_FIT_ZOOM_WARNING')?.passed, false);
  assert.equal(overviewEval.checks.find(c => c.code === 'TEXT_AT_100_PERCENT_MIN')?.passed, true);
  const renderedFail = overviewEval.checks.find(c => c.code === 'VIEWER_RENDERED_TEXT_MIN');
  assert.equal(renderedFail?.severity, 'error');
  assert.equal(renderedFail?.passed, false);
  assert.equal(renderedFail?.value, 7.199);
  assert.equal(renderedFail?.limit?.min, 9);

  const overviewReport = diagramCheckReport({
    overview: true,
    status: 'failed',
    render: 'failed',
    checks: overviewEval.checks,
    fit: overviewEval.fit,
    viewerFit: overviewEval.viewerFit,
    outputs: {},
  });
  assert.equal(overviewReport.readingMode, 'overview');
  assert.equal(overviewReport.readingZoom, undefined);
  assert.deepEqual(overviewReport.viewerFit, overviewEval.viewerFit);

  // Default interactive mode (ADR-008) and explicit --multi-screen pass the exact same scene at 100% scale.
  for (const opts of [{}, { multiScreen: true }, { overview: false }]) {
    const interactiveEval = evaluateDiagramChecks({
      model: drawModel,
      scene: sequenceLikeScene,
      browserMeasurement: measurement(),
      officialBrowser: true,
      ...opts,
    });
    assert.equal(interactiveEval.passed, true);
    assert.equal(interactiveEval.viewerFit.minTextPx, 7.199);
    for (const code of [
      'FIT_ZOOM_MIN',
      'FIT_ZOOM_WARNING',
      'RENDERED_TEXT_MIN',
      'VIEWER_FIT_ZOOM_MIN',
      'VIEWER_FIT_ZOOM_WARNING',
      'VIEWER_RENDERED_TEXT_MIN',
    ]) {
      assert.equal(interactiveEval.checks.find(c => c.code === code), undefined);
    }
  }

  // 2. Card-profile (c4-reference-v1, 1400x950 with 12 px body & relation slots):
  //    passes 1600x1000 (--single-screen) at ~11.16 px >= 10 px, fails 996x718 (--overview) at ~8.025 px < 10 px.
  const cardModel = {
    presentationProfile: 'c4-reference-v1',
    nodes: [
      { id: 'gw', body: 'API gateway details.', technical: { responsibility: 'Routes requests' }, sources: ['src/gw.js:1'] },
      { id: 'db', body: 'Primary ledger details.', technical: { responsibility: 'Stores rows' }, sources: ['src/db.js:1'] },
    ],
    edges: [],
  };
  const cardScene = {
    elements: [
      shape('lm:node:gw:shape', 'gw', 0, 0, 260, 120),
      shape('lm:node:db:shape', 'db', 1140, 830, 260, 120),
    ],
  };
  const cardMeasure = measurement({
    png: DIAGRAM_READABILITY.viewport,
    fitZoom: 0.930105,
    text: {
      name: { count: 2, minSceneUnits: 20, minRenderedPx: 18.602 },
      body: { count: 2, minSceneUnits: 12, minRenderedPx: 11.161 },
      relation: { count: 1, minSceneUnits: 12, minRenderedPx: 11.161 },
    },
  });
  assert.equal(
    evaluateDiagramChecks({
      model: cardModel,
      scene: cardScene,
      browserMeasurement: cardMeasure,
      officialBrowser: true,
      singleScreen: true,
    }).passed,
    true,
  );
  const cardOverview = evaluateDiagramChecks({
    model: cardModel,
    scene: cardScene,
    browserMeasurement: cardMeasure,
    officialBrowser: true,
    overview: true,
  });
  assert.equal(cardOverview.passed, false);
  assert.equal(cardOverview.viewerFit.zoom, 0.668743);
  assert.deepEqual(cardOverview.viewerFit.minTextPxByRole, {
    name: 13.375,
    body: 8.025,
    relation: 8.025,
  });
  assert.equal(cardOverview.viewerFit.minTextPx, 8.025);
  assert.deepEqual(
    cardOverview.checks.filter(c => c.code === 'VIEWER_RENDERED_TEXT_MIN' && !c.passed).map(c => c.ids[0]),
    ['body', 'relation'],
  );

  // 3. #154 Reproduction #2 (3804x2189 sprawling overview) fails BOTH VIEWER_FIT_ZOOM_MIN (~0.246) and VIEWER_RENDERED_TEXT_MIN.
  const sprawlingScene = {
    elements: [
      shape('s-1', 'client', 0, 0, 300, 120),
      shape('s-2', 'broker', 3504, 2069, 300, 120),
      textEl('t-1', 'Subsystem card', 18, 20, 20),
    ],
  };
  const sprawlingOverview = evaluateDiagramChecks({
    model: drawModel,
    scene: sprawlingScene,
    browserMeasurement: measurement({ fitZoom: 0.394 }),
    officialBrowser: true,
    overview: true,
  });
  assert.equal(sprawlingOverview.passed, false);
  assert.ok(sprawlingOverview.viewerFit.zoom < 0.25);
  assert.equal(sprawlingOverview.checks.find(c => c.code === 'VIEWER_FIT_ZOOM_MIN')?.passed, false);
  assert.equal(sprawlingOverview.checks.find(c => c.code === 'VIEWER_RENDERED_TEXT_MIN')?.passed, false);

  // 4. Compact high-zoom overview (300x200) still enforces TEXT_AT_100_PERCENT_MIN so 100% zoom never hides 6 px text.
  const tinyMicroOverview = evaluateDiagramChecks({
    model: drawModel,
    scene: {
      elements: [
        shape('s-client', 'client', 0, 0, 120, 80),
        shape('s-broker', 'broker', 180, 120, 120, 80),
        textEl('t-micro', 'Microscopic note', 6, 10, 10),
      ],
    },
    browserMeasurement: measurement({ fitZoom: 2.5 }),
    officialBrowser: true,
    overview: true,
  });
  assert.equal(tinyMicroOverview.passed, false);
  assert.equal(tinyMicroOverview.checks.find(c => c.code === 'VIEWER_FIT_ZOOM_MIN')?.passed, true);
  assert.equal(tinyMicroOverview.checks.find(c => c.code === 'VIEWER_RENDERED_TEXT_MIN')?.passed, true);
  assert.equal(tinyMicroOverview.checks.find(c => c.code === 'TEXT_AT_100_PERCENT_MIN')?.passed, false);

  // 5. Invalid browserMeasurement fitZoom fails closed in overview mode.
  const invalidOverview = evaluateDiagramChecks({
    model: drawModel,
    scene: sequenceLikeScene,
    browserMeasurement: measurement({ fitZoom: 0 }),
    officialBrowser: true,
    overview: true,
  });
  assert.equal(invalidOverview.passed, false);
  assert.equal(invalidOverview.viewerFit.zoom, null);
  assert.equal(invalidOverview.viewerFit.minTextPx, null);
  assert.equal(invalidOverview.checks.find(c => c.code === 'VIEWER_FIT_ZOOM_MIN')?.passed, false);
  assert.equal(invalidOverview.checks.find(c => c.code === 'VIEWER_RENDERED_TEXT_MIN')?.passed, false);
});

test('REQ-3: resolveReadingMode precedence, getter-safe source overview validation, and --record-for replay', async () => {
  assert.equal(resolveReadingMode(), 'interactive');
  assert.equal(resolveReadingMode({ overview: true }), 'overview');
  assert.equal(resolveReadingMode({ overview: false }), 'interactive');
  assert.equal(resolveReadingMode({ singleScreen: true }), 'single-screen');
  assert.equal(resolveReadingMode({ multiScreen: false }), 'single-screen');
  assert.equal(resolveReadingMode({ inferredOverview: true }), 'overview');
  assert.equal(resolveReadingMode({ inferredOverview: true, multiScreen: true }), 'interactive');
  assert.equal(resolveReadingMode({ inferredOverview: true, overview: false }), 'interactive');
  assert.equal(resolveReadingMode({ inferredOverview: true, sourceOverview: false }), 'interactive');
  assert.equal(resolveReadingMode({ inferredOverview: true, singleScreen: true }), 'single-screen');
  assert.equal(resolveReadingMode({ sourceOverview: true }), 'overview');
  assert.equal(resolveReadingMode({ sourceOverview: true, multiScreen: true }), 'interactive');
  assert.equal(resolveReadingMode({ sourceOverview: true, singleScreen: true }), 'single-screen');

  for (const invalid of [
    { overview: 'true' },
    { sourceOverview: 1 },
    { overview: true, singleScreen: true },
    { overview: true, multiScreen: false },
    { overview: true, multiScreen: true },
  ]) {
    assert.throws(() => resolveReadingMode(invalid), RangeError);
  }

  // Source validators accept boolean overview and reject non-boolean / getter overview.
  const drawValidated = validateDrawSceneSource({
    id: 'ov',
    title: 'Overview',
    overview: true,
    scene: { type: 'excalidraw', version: 2, elements: [] },
    nodes: [],
    relations: [],
  });
  assert.equal(drawValidated.overview, true);
  assert.throws(
    () => validateDrawSceneSource({
      id: 'ov',
      title: 'Overview',
      overview: 'yes',
      scene: { type: 'excalidraw', version: 2, elements: [] },
    }),
    err => err.diagnostics?.some(d => d.code === 'INVALID_OVERVIEW_MODE' && d.path === '/overview'),
  );
  const drawWithGetter = {
    id: 'ov',
    title: 'Overview',
    scene: { type: 'excalidraw', version: 2, elements: [] },
  };
  Object.defineProperty(drawWithGetter, 'overview', { enumerable: true, get: () => true });
  assert.throws(
    () => validateDrawSceneSource(drawWithGetter),
    err => err.diagnostics?.some(d => d.code === 'INVALID_OVERVIEW_MODE' && d.path === '/overview'),
  );

  const cardInput = {
    schemaVersion: 1,
    id: 'card-ov',
    title: 'Card Overview',
    overview: false,
    profile: 'c4-reference-v1',
    nodes: [{ id: 'a', label: 'A', kind: 'component' }],
    relations: [],
    layout: { mode: 'auto' },
  };
  assert.equal(validateDiagramSource(cardInput).overview, false);
  assert.equal(parseDiagramSourceText(JSON.stringify(cardInput)).overview, false);
  assert.throws(
    () => validateDiagramSource({ ...cardInput, overview: 123 }),
    err => err.diagnostics?.some(d => d.code === 'INVALID_OVERVIEW_MODE' && d.path === '/overview'),
  );

  const seqValidated = validateSequenceSource({
    schemaVersion: 1,
    profile: 'sequence-v1',
    id: 'seq-ov',
    title: 'Sequence Overview',
    overview: true,
    participants: [
      { id: 'a', label: 'Client' },
      { id: 'b', label: 'Server' },
    ],
    messages: [{ id: 'm1', from: 'a', to: 'b', label: 'Ping' }],
  });
  assert.equal(seqValidated.overview, true);

  const mmSource = mindMap({
    id: 'mm-ov',
    title: 'Mind Map Overview',
    overview: true,
    root: { id: 'r', title: 'Root', children: [{ id: 'c', title: 'Child' }] },
  });
  assert.equal(mmSource.overview, true);
  const mmExecuted = await runMjsDiagramSource({
    filePath: path.join(ROOT, 'mind-map-overview-probe.mjs'),
    bytes: Buffer.from(`export default ({ mindMap }) => mindMap({
      id: 'mm-ov',
      title: 'Mind Map Overview',
      overview: true,
      root: { id: 'r', title: 'Root', children: [{ id: 'c', title: 'Child' }] },
    });\n`, 'utf8'),
  });
  assert.equal(mmExecuted.source.overview, true);

  const pumlBound = bindPlantumlScene(
    {
      plantuml: 'diagram.puml',
      id: 'puml-ov',
      title: 'PlantUML Overview',
      overview: true,
      objects: { api: { details: 'API gateway.' } },
    },
    {
      type: 'excalidraw',
      version: 2,
      elements: [
        {
          id: 'rect-1',
          type: 'rectangle',
          x: 0,
          y: 0,
          width: 180,
          height: 80,
          groupIds: ['g1'],
          isDeleted: false,
          customData: { plantuml: { kind: 'entity', name: 'api', part: 'shape' } },
        },
        {
          id: 'txt-1',
          type: 'text',
          x: 10,
          y: 20,
          width: 100,
          height: 20,
          text: 'API Gateway',
          fontSize: 16,
          groupIds: ['g1'],
          isDeleted: false,
          customData: { plantuml: { kind: 'entity', name: 'api', part: 'label' } },
        },
      ],
      files: {},
    },
    ['@startuml', 'Container(api, "API Gateway", "Node.js", "Routes calls")', '@enduml'],
  );
  assert.equal(pumlBound.source.overview, true);

  // --record-for recipe recording and replay support --overview (including with --reading-png) and reject conflicts.
  const src = 'topic/topic.mjs';
  const doc = 'topic/topic.locus-map.json';
  const recipe = recordedInvocation({ source: src, overview: true, 'reading-png': true }, ROOT, [src], path.resolve(ROOT, doc));
  assert.deepEqual(recipe, { source: src, overview: true, 'reading-png': true });
  const cmd = rebuildCommand({ recipe, inputs: [src], document: doc }, ROOT, path.resolve(ROOT, doc), 'out', null, ROOT);
  assert.match(cmd, /--overview\b/);
  assert.match(cmd, /--reading-png\b/);
  for (const conflict of [
    { source: src, overview: true, 'single-screen': true },
    { source: src, overview: true, 'multi-screen': true },
  ]) {
    assert.throws(() => recordedInvocation(conflict, ROOT, [src], path.resolve(ROOT, doc)), /Invalid build invocation/);
    assert.equal(rebuildCommand({ recipe: conflict, inputs: [src], document: doc }, ROOT, path.resolve(ROOT, doc), 'out', null, ROOT), null);
  }
});

test('REQ-4 & REQ-5: committed .locus-map overview maps pass 996x718 overview checks and docs/skills enforce anti-crop rules', async () => {
  for (const [relPath, expectOverviewPass] of [
    ['.locus-map/main/main.locus-map.json', true],
    ['.locus-map/architecture/map/map.locus-map.json', true],
    ['.locus-map/architecture/system-architecture/system-architecture.locus-map.json', false],
    ['.locus-map/architecture/workflow-ownership/workflow-ownership.locus-map.json', false],
  ]) {
    const bundle = await loadChainBundle(await readFile(path.join(ROOT, relPath), 'utf8'));
    const viewId = bundle.chain.rootViewId;
    const scene = bundle.scenes[viewId];
    const interactiveEval = evaluateDiagramChecks({
      model: bundle.model,
      scene,
      browserMeasurement: measurement({ fitZoom: 0.8 }),
      officialBrowser: true,
    });
    assert.equal(interactiveEval.passed, true, `${relPath} must pass default interactive mode`);
    const overviewEval = evaluateDiagramChecks({
      model: bundle.model,
      scene,
      browserMeasurement: measurement({ fitZoom: 0.8 }),
      officialBrowser: true,
      overview: true,
    });
    assert.equal(overviewEval.passed, expectOverviewPass, `${relPath} overview check mismatch`);
  }

  // Anti-crop & Contents-open Fit policy documented in shipped docs and locus-map skill.
  const diagramSourceDoc = await readFile(path.join(ROOT, 'docs', 'DIAGRAM-SOURCE.md'), 'utf8');
  const communicationDoc = await readFile(path.join(ROOT, 'docs', 'DIAGRAM-COMMUNICATION.md'), 'utf8');
  const librarySkill = await readFile(path.join(ROOT, 'skills', 'locus-map', 'references', 'library-and-series.md'), 'utf8');
  const notationSkill = await readFile(path.join(ROOT, 'skills', 'locus-map', 'references', 'notation-and-review.md'), 'utf8');

  assert.match(diagramSourceDoc, /--overview/);
  assert.match(diagramSourceDoc, /996×718|996x718/);
  assert.match(diagramSourceDoc, /multi-tab|cropped/i);
  assert.match(communicationDoc, /multi-tab|cropped/i);
  assert.match(librarySkill, /--overview/);
  assert.match(notationSkill, /multi-tab|cropped/i);
});

test('REQ-2 & REQ-3 (Real Chromium): library overview auto-detection, 996x718 vs 1600x1000 CLI failure, and --multi-screen / overview:false acknowledgment', {
  skip: !BROWSER_TESTS ? 'Set LOCUS_MAP_BROWSER_TESTS=1 in a Chromium-capable environment.' : false,
  timeout: 240_000,
}, async t => {
  const base = await realpath(await mkdtemp(path.join(tmpdir(), 'locus-overview-fit-')));
  t.after(() => rm(base, { recursive: true, force: true }));
  const stateDir = await isolateStateDir(t);
  const env = { ...process.env, LOCUS_MAP_STATE_DIR: stateDir };

  const repo = path.join(base, 'repo');
  const lib = path.join(repo, '.locus-map');
  await mkdir(path.join(lib, 'main'), { recursive: true });
  await mkdir(path.join(lib, 'checkout', 'overview'), { recursive: true });
  await mkdir(path.join(lib, 'checkout', 'orders'), { recursive: true });
  await writeFile(
    path.join(lib, 'locus-map.toml'),
    [
      'version = 1',
      'title = "Checkout Atlas"',
      '',
      '[topics."checkout/orders"]',
      'parent = "checkout/overview"',
      '',
    ].join('\n'),
  );

  // 1. Oversized main/main.mjs (#154 Reproduction #2: 3804x2189) fails automatically WITHOUT --overview!
  const sprawlingMainMjs = path.join(lib, 'main', 'main.mjs');
  await writeFile(
    sprawlingMainMjs,
    `import { Scene } from '@locus-forge/locus-draw';
const scene = new Scene({ style: 'default', seed: 1 });
const a = scene.rect(0, 0, 300, 120);
const ta = scene.text(20, 40, 'Gateway', { size: 18, family: 2 });
const b = scene.rect(3504, 2069, 300, 120);
const tb = scene.text(3524, 2109, 'Ledger', { size: 18, family: 2 });
export default {
  id: 'main',
  title: 'Sprawling Architecture Overview',
  profile: 'draw-scene-v1',
  scene,
  nodes: [
    { id: 'gw', label: 'Gateway', elements: [a, ta], details: 'Entry.', sources: ['src/gw.js:1'] },
    { id: 'db', label: 'Ledger', elements: [b, tb], details: 'Store.', sources: ['src/db.js:1'] },
  ],
  relations: [],
};
`,
  );
  const failedMainOut = path.join(base, 'out-main-fail');
  await assert.rejects(
    execFileAsync(process.execPath, [CLI, 'build', '--source', sprawlingMainMjs, '--out-dir', failedMainOut], { cwd: repo, env }),
    err => err.code === 2
      && /VIEWER_FIT_ZOOM_MIN/.test(err.stderr)
      && /VIEWER_RENDERED_TEXT_MIN/.test(err.stderr)
      && /--multi-screen|overview: false/.test(err.stderr),
  );
  const failedMainReport = JSON.parse(await readFile(path.join(failedMainOut, 'check.json'), 'utf8'));
  assert.equal(failedMainReport.readingMode, 'overview');
  assert.equal(failedMainReport.status, 'failed');
  assert.ok(!(await readdir(path.join(lib, 'main'))).includes('main.locus-map.json'), 'failed overview build must not publish bundle');

  // 2. Explicit --multi-screen acknowledgment builds the same file in interactive 100%-scale mode per ADR-008.
  const ackOut = path.join(base, 'out-main-ack');
  const { stdout: ackStdout } = await execFileAsync(
    process.execPath,
    [CLI, 'build', '--source', sprawlingMainMjs, '--multi-screen', '--out-dir', ackOut],
    { cwd: repo, env },
  );
  const ackRes = JSON.parse(ackStdout);
  assert.equal(ackRes.publication, 'published');
  const ackReport = JSON.parse(await readFile(path.join(ackOut, 'check.json'), 'utf8'));
  assert.equal(ackReport.readingMode, 'interactive');
  assert.equal(ackReport.readingZoom, 1);

  // 3. Parent overview topic (`[topics."checkout/orders"] parent = "checkout/overview"`) sized 1300x1125 with 12 px text:
  //    PASSES --single-screen (1600x1000), FAILS default overview build (996x718 at ~7.20 px < 9 px),
  //    and PASSES when decomposed into a compact overview!
  const parentOverviewMjs = path.join(lib, 'checkout', 'overview', 'overview.mjs');
  const borderlineSource = compact => `import { Scene } from '@locus-forge/locus-draw';
const scene = new Scene({ style: 'default', seed: 2 });
const a = scene.rect(0, 0, 220, 80);
const ta = scene.text(20, 28, 'Checkout API', { size: 16, family: 2 });
const b = scene.rect(${compact ? 520 : 1080}, ${compact ? 320 : 1045}, 220, 80);
const tb = scene.text(${compact ? 540 : 1100}, ${compact ? 348 : 1073}, 'Orders Service', { size: 16, family: 2 });
const cap = scene.text(260, 180, 'Submit validated order', { size: ${compact ? 15 : 12}, family: 2 });
export default {
  id: 'checkout-overview',
  title: 'Checkout Overview',
  profile: 'draw-scene-v1',
  scene,
  nodes: [
    { id: 'api', label: 'Checkout API', elements: [a, ta], details: 'Validates requests.', sources: ['src/api.js:1'] },
    { id: 'orders', label: 'Orders Service', elements: [b, tb, cap], details: 'Persists orders.', sources: ['src/orders.js:1'] },
  ],
  relations: [],
};
`;
  await writeFile(parentOverviewMjs, borderlineSource(false));

  // Passes unobstructed 1600x1000 --single-screen!
  const singleOut = path.join(base, 'out-parent-single');
  await buildDiagram({ sourcePath: parentOverviewMjs, outputDir: singleOut, singleScreen: true });
  const singleReport = JSON.parse(await readFile(path.join(singleOut, 'check.json'), 'utf8'));
  assert.equal(singleReport.status, 'draft');
  assert.equal(singleReport.readingMode, 'single-screen');

  // Fails default library parent overview build at 996x718 Contents-open desktop Viewer!
  const parentFailOut = path.join(base, 'out-parent-fail');
  await assert.rejects(
    buildTopicModule({ sourcePath: parentOverviewMjs, outputDir: parentFailOut }),
    err => err.diagnostics?.some(d => d.code === 'VIEWER_RENDERED_TEXT_MIN'),
  );

  // Decomposing into a compact overview passes readingMode: 'overview' with 1:1 scene PNG (not 1600x1000 slide frame)!
  await writeFile(parentOverviewMjs, borderlineSource(true));
  const parentPassOut = path.join(base, 'out-parent-pass');
  const parentBuilt = await buildTopicModule({ sourcePath: parentOverviewMjs, outputDir: parentPassOut });
  assert.equal(parentBuilt.publication, 'published');
  const parentPassReport = JSON.parse(await readFile(path.join(parentPassOut, 'check.json'), 'utf8'));
  assert.equal(parentPassReport.readingMode, 'overview');
  assert.equal(parentPassReport.status, 'draft');
  assert.notEqual(parentPassReport.png.width, 1600, 'overview mode must keep 1:1 scene PNG rather than 1600x1000 slide frame');
});
