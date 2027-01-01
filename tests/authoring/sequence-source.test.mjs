import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import {
  inspectSavedSemanticScene,
  projectView,
  resolveSavedSemanticSelection,
} from '../../src/adapter/index.js';
import {
  ACTIVITY_SPAN_WIDTH,
  CONTACT_DOT_SIZE,
  sequenceArrowLastSegmentLength,
} from '../../src/adapter/sequenceNotation.js';
import { runBrowserRestore } from '../../src/authoring/browserBuild.mjs';
import { resolveBrowserExecutable } from '../../src/authoring/browserExecutable.mjs';
import { fitCamera, OPEN_ZOOM_MARGIN } from '../../src/viewer/camera.js';
import { buildDiagram } from '../../src/authoring/buildDiagram.mjs';
import { compileCanvasSourceFile, runMjsDiagramSource } from '../../src/authoring/canvasSource.mjs';
import { extractInlineMaterials } from '../../src/authoring/readDetailsFiles.mjs';
import {
  SEQUENCE_SOURCE_PROFILE,
  compileSequenceSource,
  isSequenceSource,
  validateSequenceSource,
  verifySequenceSceneGeometry,
} from '../../src/authoring/sequenceSource.js';
import { loadChainBundle, saveChainBundle } from '../../src/bundle/chain.js';
import { resolveHit } from '../../src/viewer/interaction.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const drawRoot = dirname(fileURLToPath(import.meta.resolve('@locus-forge/locus-draw/package.json')));

function algoInsightSignalSequence() {
  return {
    schemaVersion: 1,
    profile: SEQUENCE_SOURCE_PROFILE,
    id: 'signal-order-decision-flow',
    title: 'AlgoInsight Signal & Order Lifecycle',
    question: 'How does an incoming market bar become a live order or an early exit?',
    participants: [
      {
        id: 'feed',
        label: 'Market Feed',
        technology: 'WebSocket',
        details: 'Streams closed 1-minute OHLCV bars to the strategy runtime.',
        sources: ['src/feed/stream.py:12-48'],
      },
      {
        id: 'engine',
        label: 'Signal Engine',
        technology: 'Python',
        details: 'Validates bar continuity, warmup window, and model score.',
        sources: ['src/signal/evaluator.py:24-118'],
      },
      {
        id: 'risk',
        label: 'Risk Gate',
        technology: 'Policy',
        details: 'Checks exposure limits and rejects stale or oversized orders.',
        sources: ['src/risk/gate.py:15-64'],
      },
      {
        id: 'broker',
        label: 'Broker Gateway',
        technology: 'REST API',
        details: 'Submits idempotent limit orders and streams execution acknowledgements.',
        sources: ['src/broker/client.py:40-110'],
      },
    ],
    messages: [
      {
        id: 'm1',
        from: 'feed',
        to: 'engine',
        label: 'Deliver closed 1m bar snapshot',
        kind: 'async',
        order: 1,
        details: 'Emits one immutable bar record per symbol after candle close.',
        sources: ['src/feed/stream.py:34-44'],
      },
      {
        id: 'm2',
        from: 'engine',
        to: 'engine',
        label: 'Check gap & warmup window',
        kind: 'call',
        order: 2,
        details: 'Detects missing bars (GAP) or insufficient lookback (WARMUP).',
        sources: ['src/signal/evaluator.py:42-60'],
      },
      {
        id: 'm3',
        from: 'engine',
        to: 'risk',
        label: 'Authorize ReadySignal target size',
        kind: 'call',
        order: 3,
        condition: 'signal == ReadySignal',
        details: 'Requests pre-trade risk approval for the computed target position.',
        sources: ['src/signal/evaluator.py:72-86'],
      },
      {
        id: 'm4',
        from: 'risk',
        to: 'broker',
        label: 'Submit idempotent limit order',
        kind: 'call',
        order: 4,
        details: 'Sends bounded limit order with deterministic client order ID.',
        sources: ['src/risk/gate.py:48-61'],
      },
      {
        id: 'm5',
        from: 'broker',
        to: 'engine',
        label: 'Return order accepted receipt across risk gate',
        kind: 'return',
        order: 5,
        details: 'Multi-column reply crossing the intermediate Risk Gate lifeline back to Signal Engine.',
        sources: ['src/broker/client.py:82-98'],
      },
      {
        id: 'm6',
        from: 'engine',
        to: 'broker',
        label: 'Record no_order early exit audit',
        kind: 'call',
        order: 6,
        condition: 'GAP or WARMUP',
        details: 'Logs early-exit telemetry across intermediate Risk Gate without opening a position.',
        sources: ['src/signal/evaluator.py:92-104'],
      },
      {
        id: 'm7',
        from: 'broker',
        to: 'engine',
        label: 'Acknowledge audit no_order exit',
        kind: 'return',
        order: 7,
        details: 'Confirms early-exit state is recorded.',
        sources: ['src/broker/client.py:100-108'],
      },
      {
        id: 'm8',
        from: 'engine',
        to: 'feed',
        label: 'Publish cycle complete heartbeat',
        kind: 'async',
        order: 8,
        details: 'Signals bar processing completed within budget.',
        sources: ['src/signal/evaluator.py:110-118'],
      },
    ],
    frames: [
      {
        id: 'f-outcome',
        kind: 'alt',
        branches: [
          {
            guard: 'ReadySignal',
            messages: ['m3', 'm4', 'm5'],
            frames: [
              { id: 'f-opt-broker', kind: 'opt', guard: 'risk approved', messages: ['m4', 'm5'] },
            ],
          },
          {
            guard: 'GAP / WARMUP / INVALID',
            messages: ['m6', 'm7'],
            frames: [
              { id: 'f-break-exit', kind: 'break', guard: 'early exit: no_order', messages: ['m6', 'm7'] },
            ],
          },
        ],
      },
      {
        id: 'f-heartbeat',
        kind: 'opt',
        guard: 'metrics enabled',
        messages: ['m8'],
      },
    ],
    notes: [
      {
        id: 'n-left',
        message: 'm2',
        side: 'left',
        text: 'Warmup and gap checks run synchronously before any risk call.',
      },
      {
        id: 'n-right',
        message: 'm5',
        side: 'right',
        text: 'Timeout or not_sent responses trigger a bounded retry outside this frame.',
      },
    ],
  };
}

function sequenceSceneSummary(scene) {
  const active = scene.elements.filter(el => el && !el.isDeleted);
  const arrows = active.filter(el => el.type === 'arrow' && el.customData?.locusMap?.kind === 'edge' && el.customData.locusMap.role === 'arrow');
  const dots = active.filter(el => el.type === 'ellipse' && el.customData?.locusMap?.kind === 'edge' && Math.abs(el.width - CONTACT_DOT_SIZE) <= 1);
  const spans = active.filter(el => el.type === 'rectangle' && el.customData?.locusMap?.kind === 'node' && Math.abs(el.width - ACTIVITY_SPAN_WIDTH) <= 1);
  const dashed = arrows.filter(el => el.strokeStyle === 'dashed');
  const compactOpen = arrows.filter(el => el.endArrowhead === 'arrow' && sequenceArrowLastSegmentLength(el.points) <= 32);
  const frameTexts = active.filter(el => el.type === 'text' && !el.customData?.locusMap && ['alt', 'opt', 'break'].includes(el.text));
  return {
    arrows: arrows.length,
    dots: dots.length,
    spans: spans.length,
    dashed: dashed.length,
    compactOpen: compactOpen.length,
    frameOps: frameTexts.map(el => el.text).sort(),
  };
}

test('sequence-v1 compiles AlgoInsight-style decision frames with masked multi-column labels, outer-margin notes, and clickable per-message bindings', () => {
  const raw = algoInsightSignalSequence();
  assert.equal(isSequenceSource(raw), true);
  const validated = validateSequenceSource(raw);
  const compiled = compileSequenceSource(validated, { validated: true });

  assert.equal(compiled.diagramType, 'sequence');
  assert.equal(compiled.requestedProfile, SEQUENCE_SOURCE_PROFILE);
  assert.equal(compiled.model.presentationProfile, 'draw-scene-v1');
  assert.equal(compiled.model.nodes.length, 4);
  assert.equal(compiled.model.edges.length, 8);
  assert.deepEqual(
    compiled.model.edges.map(e => [e.id, e.kind, e.order, e.messageKind]),
    [
      ['m1', 'sequence', 1, 'async'],
      ['m2', 'sequence', 2, 'call'],
      ['m3', 'sequence', 3, 'call'],
      ['m4', 'sequence', 4, 'call'],
      ['m5', 'sequence', 5, 'return'],
      ['m6', 'sequence', 6, 'call'],
      ['m7', 'sequence', 7, 'return'],
      ['m8', 'sequence', 8, 'async'],
    ],
  );
  assert.deepEqual(inspectSavedSemanticScene(compiled.model, compiled.scene), { valid: true, diagnostics: [] });

  const summary = sequenceSceneSummary(compiled.scene);
  assert.equal(summary.arrows, 8);
  assert.ok(summary.dots > 0, 'Expected contact dots for isolated events');
  assert.ok(summary.spans > 0, 'Expected activity spans for paired call/return and self-call');
  assert.equal(summary.dashed, 2, 'Expected two dashed return arrows (m5, m7)');
  assert.equal(summary.compactOpen, 8, 'Every message arrow should use a compact open arrowhead <= 32');
  assert.deepEqual(summary.frameOps, ['alt', 'break', 'opt', 'opt']);

  // Verify nested break frame inside alt else-branch opens strictly below the outer else divider and guard (F-1)
  const elseGuard = compiled.scene.elements.find(el => el.type === 'text' && el.text === '[else: GAP / WARMUP / INVALID]');
  const elseDivider = compiled.scene.elements.find(el => el.type === 'line' && el.strokeStyle === 'dashed' && !el.customData?.locusMap);
  const breakTab = compiled.scene.elements.find(el => el.type === 'text' && el.text === 'break');
  assert.ok(elseDivider && elseGuard && breakTab, 'Expected alt else divider, else guard, and nested break tab');
  assert.ok(
    elseDivider.y < elseGuard.y && elseGuard.y + elseGuard.height <= breakTab.y,
    `Nested break tab (y=${breakTab.y}) must open below outer else divider (y=${elseDivider.y}) and guard (y=${elseGuard.y}..${elseGuard.y + elseGuard.height})`,
  );

  // Verify every multi-column message crossing Risk Gate has an opaque #ffffff mask painted after lifelines + activity spans and before text
  const paintIndex = new Map(compiled.scene.elements.map((el, index) => [el.id, index]));
  const lifelineIndices = compiled.scene.elements
    .filter(el => el.type === 'line' && el.strokeStyle === 'dashed' && el.customData?.locusMap?.kind === 'node')
    .map(el => paintIndex.get(el.id));
  const spanIndices = compiled.scene.elements
    .filter(el => el.type === 'rectangle' && el.customData?.locusMap?.kind === 'node' && Math.abs(el.width - ACTIVITY_SPAN_WIDTH) <= 1)
    .map(el => paintIndex.get(el.id));
  const maxBarPaint = Math.max(...lifelineIndices, ...spanIndices);
  for (const edgeId of ['m5', 'm6', 'm7']) {
    const parts = compiled.scene.elements.filter(el => el.customData?.locusMap?.kind === 'edge' && el.customData.locusMap.semanticId === edgeId);
    const mask = parts.find(el => el.type === 'rectangle' && el.backgroundColor === '#ffffff');
    const label = parts.find(el => el.type === 'text' && el.customData?.locusMap?.role === 'label');
    assert.ok(mask && label, `${edgeId} must have opaque white mask and caption text`);
    assert.ok(paintIndex.get(mask.id) > maxBarPaint, `${edgeId} mask must paint after lifelines and activity spans`);
    assert.ok(paintIndex.get(mask.id) < paintIndex.get(label.id), `${edgeId} mask must paint before text`);
  }

  // Verify every participant header and every individual message caption/arrow resolves to its exact semantic target
  for (const node of compiled.model.nodes) {
    const shape = compiled.scene.elements.find(el => el.customData?.locusMap?.kind === 'node' && el.customData.locusMap.semanticId === node.id && el.customData.locusMap.role === 'shape');
    const hit = resolveHit(compiled.model, compiled.scene.elements, { x: shape.x + shape.width / 2, y: shape.y + shape.height / 2 }, 1, resolveSavedSemanticSelection);
    assert.deepEqual(hit.focus, { kind: 'node', id: node.id });
  }
  for (const edge of compiled.model.edges) {
    const label = compiled.scene.elements.find(el => el.customData?.locusMap?.kind === 'edge' && el.customData.locusMap.semanticId === edge.id && el.customData.locusMap.role === 'label');
    const hit = resolveHit(compiled.model, compiled.scene.elements, { x: label.x + label.width / 2, y: label.y + label.height / 2 }, 1, resolveSavedSemanticSelection);
    assert.deepEqual(hit.focus, { kind: 'edge', id: edge.id }, `Clicking caption of ${edge.id} must open its edge Inspector`);
  }
});

test('sequence-v1 refuses depth > 2, invalid frames, non-monotonic orders, unknown fields, getters, and layout collisions', () => {
  const expectCode = (mutate, code) => {
    const candidate = algoInsightSignalSequence();
    mutate(candidate);
    assert.throws(
      () => validateSequenceSource(candidate),
      error => error.diagnostics?.some(d => d.code === code),
      `Expected ${code}`,
    );
  };

  // Depth > 2 refused with SEQUENCE_FRAME_DEPTH_EXCEEDED
  expectCode(s => {
    s.frames[0].branches[0].frames[0].frames = [
      { id: 'f-too-deep', kind: 'opt', guard: 'depth 3', messages: ['m4'] },
    ];
  }, 'SEQUENCE_FRAME_DEPTH_EXCEEDED');

  // opt or break with multiple branches refused
  expectCode(s => {
    s.frames = [{ id: 'bad-opt', kind: 'opt', branches: [{ guard: 'a', messages: ['m1'] }, { guard: 'b', messages: ['m2'] }] }];
  }, 'SEQUENCE_FRAME_INVALID');
  expectCode(s => {
    s.frames = [{ id: 'bad-break', kind: 'break', branches: [{ guard: 'a', messages: ['m1'] }, { guard: 'b', messages: ['m2'] }] }];
  }, 'SEQUENCE_FRAME_INVALID');

  // Non-contiguous or overlapping alt branches refused
  expectCode(s => {
    s.frames = [{ id: 'gap-alt', kind: 'alt', branches: [{ guard: 'a', messages: ['m1'] }, { guard: 'b', messages: ['m3'] }] }];
  }, 'SEQUENCE_FRAME_INVALID');
  expectCode(s => {
    s.frames = [{ id: 'overlap-alt', kind: 'alt', branches: [{ guard: 'a', messages: ['m1', 'm2'] }, { guard: 'b', messages: ['m2', 'm3'] }] }];
  }, 'SEQUENCE_FRAME_INVALID');

  // Non-contiguous single branch messages refused
  expectCode(s => {
    s.frames = [{ id: 'non-contig', kind: 'opt', guard: 'skip m2', messages: ['m1', 'm3'] }];
  }, 'SEQUENCE_FRAME_INVALID');

  // Overlapping sibling frames refused
  expectCode(s => {
    s.frames = [
      { id: 'f1', kind: 'opt', guard: 'a', messages: ['m1', 'm2'] },
      { id: 'f2', kind: 'opt', guard: 'b', messages: ['m2', 'm3'] },
    ];
  }, 'SEQUENCE_FRAME_INVALID');

  // Duplicate, non-monotonic, and implicit-past-MAX_ORDER message order refused
  expectCode(s => { s.messages[2].order = 2; }, 'INVALID_SEQUENCE');
  expectCode(s => { s.messages[1].order = 5; s.messages[2].order = 4; }, 'INVALID_SEQUENCE');
  expectCode(s => { s.messages[0].order = 1000; delete s.messages[1].order; }, 'INVALID_SEQUENCE');

  // Unknown participant and note message refused
  expectCode(s => { s.messages[0].to = 'missing'; }, 'BROKEN_REFERENCE');
  expectCode(s => { s.notes[0].message = 'missing'; }, 'BROKEN_REFERENCE');

  // Unknown field and accessor getter refused
  expectCode(s => { s.unexpected = true; }, 'UNKNOWN_FIELD');
  let ran = false;
  const withGetter = algoInsightSignalSequence();
  Object.defineProperty(withGetter, 'title', { enumerable: true, get() { ran = true; return 'x'; } });
  assert.throws(() => validateSequenceSource(withGetter));
  assert.equal(ran, false);

  // Built-in collision verifier refuses all 5 collision invariants with SEQUENCE_LAYOUT_COLLISION
  const collisionCases = [
    {
      name: 'header overlap',
      input: {
        elements: [],
        headerBoxes: [{ id: 'a', x: 0, y: 0, width: 100, height: 50 }, { id: 'b', x: 80, y: 0, width: 100, height: 50 }],
        lifelineXs: [50, 130],
        lifelineIds: [],
        textBoxes: [],
        messageLabels: [],
        noteBoxes: [],
        arrowYs: [],
      },
    },
    {
      name: 'text overlap',
      input: {
        elements: [],
        headerBoxes: [],
        lifelineXs: [],
        lifelineIds: [],
        textBoxes: [
          { id: 'frame', path: '/frames/f1', x: 50, y: 100, width: 120, height: 24 },
          { id: 'msg', path: '/messages/m1', x: 80, y: 110, width: 120, height: 24 },
        ],
        messageLabels: [],
        noteBoxes: [],
        arrowYs: [],
      },
    },
    {
      name: 'unmasked intermediate lifeline crossing',
      input: {
        elements: [{ id: 'life1', type: 'line' }, { id: 'lbl1', type: 'text' }],
        headerBoxes: [],
        lifelineXs: [100, 300, 500],
        lifelineIds: ['life1'],
        textBoxes: [],
        messageLabels: [{
          messageId: 'm5',
          labelBox: { x: 240, y: 200, width: 120, height: 20 },
          mask: null,
          label: { id: 'lbl1' },
          intermediateLifelineXs: [300],
        }],
        noteBoxes: [],
        arrowYs: [],
      },
    },
    {
      name: 'note intersecting vertical lifeline',
      input: {
        elements: [],
        headerBoxes: [],
        lifelineXs: [100, 300],
        lifelineIds: [],
        textBoxes: [],
        messageLabels: [],
        noteBoxes: [{ id: 'n1', x: 250, y: 180, width: 180, height: 48 }],
        arrowYs: [],
      },
    },
    {
      name: 'non-monotonic arrow Y',
      input: {
        elements: [],
        headerBoxes: [],
        lifelineXs: [],
        lifelineIds: [],
        textBoxes: [],
        messageLabels: [],
        noteBoxes: [],
        arrowYs: [{ id: 'm1', y: 240 }, { id: 'm2', y: 220 }],
      },
    },
    {
      name: 'activity span painted over frame guard label',
      input: {
        elements: [
          { id: 'life1', type: 'line' },
          { id: 'gmask1', type: 'rectangle', backgroundColor: '#ffffff', fillStyle: 'solid', opacity: 100, x: 96, y: 198, width: 88, height: 20 },
          { id: 'glbl1', type: 'text' },
          { id: 'span1', type: 'rectangle' },
        ],
        headerBoxes: [],
        lifelineXs: [100],
        lifelineIds: ['life1'],
        activitySpanIds: ['span1'],
        textBoxes: [],
        messageLabels: [],
        frameGuards: [{
          id: 'frame-guard:f1:0',
          path: '/frames/f1',
          guardBox: { x: 100, y: 200, width: 80, height: 16 },
          mask: { id: 'gmask1', type: 'rectangle', backgroundColor: '#ffffff', fillStyle: 'solid', opacity: 100, x: 96, y: 198, width: 88, height: 20 },
          label: { id: 'glbl1' },
        }],
        noteBoxes: [],
        arrowYs: [],
      },
    },
    {
      name: 'nested frame opening above parent else divider',
      input: {
        elements: [],
        headerBoxes: [],
        lifelineXs: [],
        lifelineIds: [],
        textBoxes: [],
        messageLabels: [],
        frames: [
          {
            id: 'f-outer',
            kind: 'alt',
            depth: 1,
            left: 50,
            right: 500,
            top: 200,
            bottom: 700,
            branches: [
              { branchIndex: 0, dividerY: 200, childIds: [] },
              { branchIndex: 1, dividerY: 450, childIds: ['f-inner'] },
            ],
          },
          {
            id: 'f-inner',
            kind: 'break',
            depth: 2,
            left: 70,
            right: 480,
            top: 410,
            bottom: 660,
            branches: [{ branchIndex: 0, dividerY: 410, childIds: [] }],
          },
        ],
        noteBoxes: [],
        arrowYs: [],
      },
    },
  ];
  for (const { name, input } of collisionCases) {
    assert.throws(
      () => verifySequenceSceneGeometry(input),
      error => error.diagnostics?.some(d => d.code === 'SEQUENCE_LAYOUT_COLLISION'),
      name,
    );
  }
});

test('sequence-v1 works through .mjs worker, inline materials extraction, and child canvas compilation', async t => {
  const dir = await realpath(await mkdtemp(join(tmpdir(), 'locus-map-t55-seq-source-')));
  t.after(() => rm(dir, { recursive: true, force: true }));

  const spec = algoInsightSignalSequence();
  spec.participants[0].materials = ['materials/feed.md'];
  spec.messages[4].materials = ['materials/receipt.md'];

  const extracted = extractInlineMaterials(spec);
  assert.deepEqual(extracted.materials.items.feed, ['materials/feed.md']);
  assert.deepEqual(extracted.materials.items.m5, ['materials/receipt.md']);
  assert.equal(Object.hasOwn(extracted.source.participants[0], 'materials'), false);
  assert.equal(Object.hasOwn(extracted.source.messages[4], 'materials'), false);
  assert.ok(validateSequenceSource(extracted.source));

  const mjsFile = join(dir, 'signal-order.mjs');
  const mjsText = `export default ${JSON.stringify(spec, null, 2)};\n`;
  await writeFile(mjsFile, mjsText);
  const executed = await runMjsDiagramSource({
    filePath: mjsFile,
    bytes: Buffer.from(mjsText, 'utf8'),
    extractMaterials: extractInlineMaterials,
  });
  assert.equal(executed.source.profile, SEQUENCE_SOURCE_PROFILE);
  assert.deepEqual(executed.materials.items.m5, ['materials/receipt.md']);

  const childFile = join(dir, 'child.map.json');
  const plainJson = JSON.stringify(algoInsightSignalSequence());
  const child = await compileCanvasSourceFile({
    filePath: childFile,
    bytes: Buffer.from(plainJson, 'utf8'),
    sourceFormat: 'map-json',
  });
  assert.equal(child.diagramType, 'sequence');
  assert.equal(child.requestedProfile, SEQUENCE_SOURCE_PROFILE);
  assert.equal(child.model.edges.length, 8);
});

test('sequence-v1 keeps outer activity spans behind inner frame guard masks, validates the DIAGRAM-SOURCE flagship example, and wraps unbroken long tokens', async () => {
  // F-3 reproduction: outer call/return brackets an inner opt [cache miss] frame across the active middle lifeline
  const bracketed = compileSequenceSource({
    schemaVersion: 1,
    profile: SEQUENCE_SOURCE_PROFILE,
    id: 'bracketed-cache-flow',
    title: 'Bracketed Cache Lookup',
    participants: [
      { id: 'client', label: 'ClientGatewayServiceWithVeryLongUnbrokenIdentifierNameForHeaderWrapCheck' },
      { id: 'api', label: 'Order API' },
      { id: 'db', label: 'Database' },
    ],
    messages: [
      { id: 'm1', from: 'client', to: 'api', label: 'Fetch order summary', kind: 'call' },
      { id: 'm2', from: 'api', to: 'db', label: 'Load order row', kind: 'call' },
      { id: 'm3', from: 'db', to: 'api', label: 'Order row', kind: 'return' },
      { id: 'm4', from: 'api', to: 'client', label: 'Order summary', kind: 'return' },
    ],
    frames: [
      { id: 'f-cache', kind: 'opt', guard: 'cache miss on active Order API lifeline', messages: ['m2', 'm3'] },
    ],
    notes: [
      {
        id: 'n1',
        message: 'm2',
        side: 'right',
        text: 'https://repo.example.internal/services/order-api/cache/miss/handler/very-long-unbroken-endpoint-token',
      },
    ],
  });

  const paintIndex = new Map(bracketed.scene.elements.map((el, index) => [el.id, index]));
  const apiSpans = bracketed.scene.elements.filter(
    el => el.type === 'rectangle' && el.customData?.locusMap?.kind === 'node' && el.customData.locusMap.semanticId === 'api' && Math.abs(el.width - ACTIVITY_SPAN_WIDTH) <= 1,
  );
  assert.equal(apiSpans.length, 1);
  const guardLabel = bracketed.scene.elements.find(el => el.type === 'text' && el.text === '[cache miss on active Order API lifeline]');
  assert.ok(guardLabel);
  const guardMask = bracketed.scene.elements.find(
    el => el.type === 'rectangle'
      && el.backgroundColor === '#ffffff'
      && !el.customData?.locusMap
      && el.x <= guardLabel.x
      && el.y <= guardLabel.y
      && el.x + el.width >= guardLabel.x + guardLabel.width
      && el.y + el.height >= guardLabel.y + guardLabel.height,
  );
  assert.ok(guardMask, 'Expected opaque #ffffff mask behind frame guard');
  assert.ok(
    paintIndex.get(apiSpans[0].id) < paintIndex.get(guardMask.id) && paintIndex.get(guardMask.id) < paintIndex.get(guardLabel.id),
    'Activity span must paint behind opaque #ffffff frame guard mask and guard text',
  );

  // Verify unbroken long tokens wrapped inside header (<= 256px) and note (<= 236px) bounds
  const clientHeaderShape = bracketed.scene.elements.find(
    el => el.customData?.locusMap?.kind === 'node' && el.customData.locusMap.semanticId === 'client' && el.customData.locusMap.role === 'shape',
  );
  assert.ok(clientHeaderShape && clientHeaderShape.width <= 256);
  const clientHeaderText = bracketed.scene.elements.find(
    el => el.type === 'text' && el.groupIds?.length && clientHeaderShape.groupIds?.includes(el.groupIds[0]),
  );
  assert.ok(clientHeaderText && clientHeaderText.text.includes('\n'), 'Expected unbroken long header token to wrap across lines');

  // F-1 doc verification: parse and compile the exact sequence-v1 snippet in docs/DIAGRAM-SOURCE.md
  const docMd = await readFile(join(root, 'docs', 'DIAGRAM-SOURCE.md'), 'utf8');
  const snippetMatch = docMd.match(/```js\n(export default \{\n\s+schemaVersion: 1,\n\s+profile: 'sequence-v1',[\s\S]*?\n\};\n)```/u);
  assert.ok(snippetMatch, 'Expected flagship sequence-v1 example in docs/DIAGRAM-SOURCE.md');
  const docDir = await realpath(await mkdtemp(join(tmpdir(), 'locus-map-t55-doc-seq-')));
  try {
    const docMjs = join(docDir, 'order-decision-flow.mjs');
    await writeFile(docMjs, snippetMatch[1]);
    const loaded = await runMjsDiagramSource({ filePath: docMjs, bytes: Buffer.from(snippetMatch[1], 'utf8') });
    const docCompiled = compileSequenceSource(loaded.source);
    const docElseDivider = docCompiled.scene.elements.find(el => el.type === 'line' && el.strokeStyle === 'dashed' && !el.customData?.locusMap);
    const docElseGuard = docCompiled.scene.elements.find(el => el.type === 'text' && el.text === '[else: warmup or gap]');
    const docBreakTab = docCompiled.scene.elements.find(el => el.type === 'text' && el.text === 'break');
    assert.ok(docElseDivider && docElseGuard && docBreakTab);
    assert.ok(docElseDivider.y < docElseGuard.y && docElseGuard.y + docElseGuard.height <= docBreakTab.y);
  } finally {
    await rm(docDir, { recursive: true, force: true });
  }
});

test('Chromium buildDiagram on sequence-v1 (.mjs and .json) preserves frames/markers through Edit/Save/Reopen and opens per-message Inspector in Viewer', {
  skip: process.env.LOCUS_MAP_BROWSER_TESTS !== '1' ? 'Set LOCUS_MAP_BROWSER_TESTS=1 in a Chromium-capable environment.' : false,
  timeout: 240_000,
}, async t => {
  const workDir = await realpath(await mkdtemp(join(tmpdir(), 'locus-map-t55-seq-browser-')));
  t.after(() => rm(workDir, { recursive: true, force: true }));

  const topicDir = join(workDir, 'signal-flow');
  await mkdir(join(topicDir, 'materials'), { recursive: true });
  await writeFile(join(topicDir, 'materials', 'receipt.md'), '# Receipt Note\n\nVerified return receipt details.\n');

  const spec = algoInsightSignalSequence();
  spec.messages[4].materials = ['materials/receipt.md'];
  const mjsPath = join(topicDir, 'signal-flow.mjs');
  await writeFile(mjsPath, `export default ${JSON.stringify(spec, null, 2)};\n`);
  const jsonPath = join(topicDir, 'signal-flow.json');
  await writeFile(jsonPath, `${JSON.stringify(spec, null, 2)}\n`);

  const outMjs = join(workDir, 'out-mjs');
  const builtMjs = await buildDiagram({
    sourcePath: mjsPath,
    outputDir: outMjs,
    timeoutMs: 90_000,
  });
  assert.equal(builtMjs.render, 'passed');
  const pngBytes = await readFile(builtMjs.pngPath);
  assert.ok(pngBytes.byteLength > 2000, 'Expected rendered PNG output');
  const checkJson = JSON.parse(await readFile(builtMjs.checkPath, 'utf8'));
  assert.equal(checkJson.provenance.views[0].diagramType, 'sequence');
  assert.equal(checkJson.provenance.views[0].requestedProfile, SEQUENCE_SOURCE_PROFILE);

  const outJson = join(workDir, 'out-json');
  const builtJson = await buildDiagram({
    sourcePath: jsonPath,
    outputDir: outJson,
    timeoutMs: 90_000,
  });
  assert.equal(builtJson.render, 'passed');

  // Verify bundle readback, cosmetic Edit move, Save, cold reopen, and official restore()
  const bundleText = await readFile(builtMjs.bundlePath, 'utf8');
  const opened = await loadChainBundle(bundleText);
  const viewId = opened.chain.rootViewId;
  const viewModel = projectView(opened.model, opened.chain, viewId);
  const beforeSummary = sequenceSceneSummary(opened.scenes[viewId]);
  assert.equal(beforeSummary.arrows, 8);
  assert.ok(beforeSummary.dots > 0 && beforeSummary.spans > 0);
  assert.equal(beforeSummary.dashed, 2);
  assert.equal(beforeSummary.compactOpen, 8);
  assert.deepEqual(beforeSummary.frameOps, ['alt', 'break', 'opt', 'opt']);
  assert.ok(opened.model.reading?.items?.m5?.length === 1, 'Inline material packaged on message m5');

  const editedScene = structuredClone(opened.scenes[viewId]);
  for (const el of editedScene.elements) {
    el.x += 20;
    el.y += 14;
  }
  const savedEdited = await saveChainBundle({
    model: opened.model,
    chain: opened.chain,
    scenes: { [viewId]: editedScene },
    baselineScenes: opened.scenes,
    provenance: opened.provenance,
    assets: opened.assets,
  });
  const reopened = await loadChainBundle(savedEdited);
  assert.deepEqual(sequenceSceneSummary(reopened.scenes[viewId]), beforeSummary);

  const restored = await runBrowserRestore({
    projectRoot: root,
    bundle: savedEdited,
    viewport: { width: 1600, height: 1000 },
    timeoutMs: 90_000,
  });
  assert.equal(restored.ok, true);
  assert.equal(inspectSavedSemanticScene(viewModel, restored.scenes[viewId], { baselineScene: reopened.scenes[viewId] }).valid, true);
  assert.deepEqual(sequenceSceneSummary(restored.scenes[viewId]), beforeSummary);

  // Open the built bundle in the real standalone Viewer via Playwright and click message m5 to verify Inspector details & sources
  const server = await createServer({
    root,
    logLevel: 'error',
    cacheDir: join(workDir, 'vite-cache'),
    server: { host: '127.0.0.1', port: 0 },
  });
  const { chromium } = createRequire(join(drawRoot, 'package.json'))('playwright-core');
  const executablePath = (await resolveBrowserExecutable()).path;
  let browser;
  try {
    await server.listen();
    const { port } = server.httpServer.address();
    browser = await chromium.launch({ executablePath, args: ['--disable-gpu', '--use-mock-keychain', '--no-sandbox'] });
    const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'networkidle' });
    await page.locator('input[aria-label="Choose a chain file"]').setInputFiles(builtMjs.bundlePath);
    await page.waitForSelector('.lm-viewer-stage canvas', { timeout: 30_000 });
    await page.waitForFunction(() => document.querySelector('.lm-view-chain')?.dataset.viewId && document.querySelector('.lm-mode button')?.disabled === false, { timeout: 30_000 });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)))));

    // Click message m5 label on the fitted canvas and verify per-message Inspector card opens with details, sources, and material
    const m5Label = opened.scenes[viewId].elements.find(
      el => el.customData?.locusMap?.kind === 'edge' && el.customData.locusMap.semanticId === 'm5' && el.customData.locusMap.role === 'label',
    );
    assert.ok(m5Label, 'Expected mapped label element for message m5');

    const stageBox = await page.locator('.lm-viewer-stage').boundingBox();
    assert.ok(stageBox && stageBox.width > 200 && stageBox.height > 200);
    const camera = fitCamera(opened.scenes[viewId].elements, { width: stageBox.width, height: stageBox.height }, { zoomMargin: OPEN_ZOOM_MARGIN });
    const clickX = stageBox.x + (m5Label.x + m5Label.width / 2 + camera.scrollX) * camera.zoom.value;
    const clickY = stageBox.y + (m5Label.y + m5Label.height / 2 + camera.scrollY) * camera.zoom.value;

    await page.mouse.click(clickX, clickY);
    const inspector = page.locator('.lm-inspector[data-semantic-id="m5"]');
    await inspector.waitFor({ state: 'visible', timeout: 15_000 });
    assert.equal(await inspector.getAttribute('data-semantic-kind'), 'edge');
    const sourcesSummary = inspector.locator('.lm-evidence-section > summary');
    await sourcesSummary.waitFor({ state: 'visible', timeout: 10_000 });
    await sourcesSummary.click();
    const inspectorText = await inspector.innerText();
    assert.ok(inspectorText.includes('Multi-column reply crossing the intermediate Risk Gate lifeline back to Signal Engine.'), 'Expected per-message details in Inspector');
    assert.ok(inspectorText.includes('src/broker/client.py:82-98') || inspectorText.includes('client.py'), 'Expected per-message source citation in Inspector');
    assert.ok(inspectorText.includes('receipt.md') || inspectorText.includes('Receipt Note'), 'Expected per-message inline material in Inspector');
  } finally {
    await browser?.close();
    server.httpServer?.closeAllConnections();
    await server.close();
  }
});
