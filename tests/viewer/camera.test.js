import test from 'node:test';
import assert from 'node:assert/strict';
import { MIN_ZOOM, MAX_ZOOM, OPEN_ZOOM_MARGIN, ZOOM_STEP, WHEEL_ZOOM_SETTLE_MS, WHEEL_ZOOM_STEP, attachWheelZoom, fitCamera, fitZoomForBounds, readableCamera, revealCamera, sceneBounds, wheelZoomTarget, zoomAtCenter, zoomAtViewportPoint } from '../../src/viewer/camera.js';

test('step zoom preserves the viewport centre in scene coordinates and returns camera state only', () => {
  for (const zoom of [0.1, 0.67, 1, 4, 29.9]) {
    const state = { width: 807, height: 552, offsetLeft: 37, offsetTop: 104, scrollX: -1234, scrollY: 211, zoom: { value: zoom }, theme: 'dark' };
    const original = structuredClone(state);
    for (const direction of [-1, 1]) {
      const next = zoomAtCenter(state, zoom + direction * ZOOM_STEP);
      const centre = value => [state.width / (2 * value.zoom.value) - value.scrollX, state.height / (2 * value.zoom.value) - value.scrollY];
      centre(next).forEach((value, i) => assert.ok(Math.abs(value - centre(state)[i]) < 1e-9));
      assert.deepEqual(Object.keys(next).sort(), ['scrollX', 'scrollY', 'zoom']);
      assert.deepEqual(state, original);
    }
  }
});

test('camera zoom clamps to official bounds without accumulated floating point steps', () => {
  const state = { width: 1440, height: 700, scrollX: 0, scrollY: 0, zoom: { value: 1 } };
  assert.equal(zoomAtCenter(state, 0).zoom.value, MIN_ZOOM);
  assert.equal(zoomAtCenter(state, 31).zoom.value, MAX_ZOOM);
  assert.equal(zoomAtCenter(state, 0.6 + ZOOM_STEP).zoom.value, 0.65);
  assert.equal(zoomAtCenter({ ...state, zoom: { value: MIN_ZOOM } }, MIN_ZOOM).scrollX, 0);
});

const text = (fontSize, role, value = 'Example') => ({
  type: 'text', text: value, x: 20, y: 20, width: 120, height: 40, fontSize,
  customData: { locusMap: { kind: 'node', role } },
});

test('Readable matches typical body text to Contents, falling back to primary names', () => {
  const zoom = (...elements) => readableCamera(elements, { width: 1000, height: 600 }).zoom.value;
  for (const role of ['responsibility', 'outcome', 'body', 'description']) {
    assert.equal(zoom(text(28, 'name'), text(24, role), text(10, 'type')), 13 / 24);
  }
  assert.equal(zoom(text(10, 'body'), text(16, 'body'), text(16, 'body'), text(32, 'body')), 13 / 16);
  assert.equal(zoom(text(20, 'label'), text(10, 'name'), text(20, 'name')), 13 / 20);
  assert.equal(zoom(null, text(NaN, 'body'), text(0, 'body'), text(-1, 'body'), text(Infinity, 'body'),
    { ...text(14, 'body'), isDeleted: true }, { ...text(12, 'body'), opacity: 0 }, text(20, 'name')), 13 / 20);
  assert.equal(zoom(text(12, 'body')), 13 / 12);
  assert.equal(zoom(text(0.1, 'body')), MAX_ZOOM);
  assert.equal(zoom(text(200, 'name')), MIN_ZOOM);
});

test('Readable weighs Draw card text by characters, ignoring badges, free notes and edge labels', () => {
  const graph = [
    { ...text(37, 'part', 'A large page heading outside any card'), customData: {} },
    { ...text(12, 'label', 'A long relationship description'), customData: { locusMap: { kind: 'edge', role: 'label' } } },
    text(9, 'part', 'A very small badge that should not drive the camera'),
    text(28, 'part', 'News'), text(20, 'part', 'A single issuer'),
    text(30, 'part', '4'), text(30, 'part', '6'), text(30, 'part', '10'),
  ];
  assert.equal(readableCamera(graph, { width: 1600, height: 900 }).zoom.value, 13 / 20);
  assert.equal(readableCamera([...graph].reverse(), { width: 320, height: 480 }).zoom.value, 13 / 20);
});

test('Readable centers a small graph and anchors an oversized one at the same text size', () => {
  const graph = [text(22, 'body'), { type: 'rectangle', x: -100, y: -20, width: 1320, height: 810 }];
  const before = structuredClone(graph);
  const wide = { width: 1800, height: 1200 };
  const centered = readableCamera(graph, wide);
  assert.equal(centered.zoom.value, 13 / 22);
  assert.ok(Math.abs((560 + centered.scrollX) * centered.zoom.value - wide.width / 2) < 1e-9);
  assert.ok(Math.abs((385 + centered.scrollY) * centered.zoom.value - wide.height / 2) < 1e-9);
  const narrow = { width: 500, height: 320, ...centered };
  const anchored = readableCamera(graph, narrow);
  assert.equal(anchored.zoom.value, centered.zoom.value);
  assert.ok(Math.abs((-100 + anchored.scrollX) * anchored.zoom.value - 24) < 1e-9);
  assert.ok(Math.abs((-20 + anchored.scrollY) * anchored.zoom.value - 24) < 1e-9);
  assert.deepEqual(readableCamera(graph, { ...narrow, ...anchored }), anchored);
  assert.deepEqual(graph, before);
});

test('without eligible text Readable retains the bounded overview', () => {
  const state = { width: 1000, height: 600, zoom: { value: 1 }, scrollX: 0, scrollY: 0 };
  assert.deepEqual(readableCamera([], state), zoomAtCenter(state, 0.6));
  assert.equal(readableCamera([text(15, 'type')], state).zoom.value, 1);
  assert.equal(readableCamera([{ type: 'rectangle', x: 0, y: 0, width: 4000, height: 500 }], state).zoom.value, 0.6);
});

test('scene bounds include polyline points and drive the shared fit calculation', () => {
  const elements = [
    { type: 'rectangle', x: 20, y: 40, width: 100, height: 80 },
    { type: 'arrow', x: 100, y: 100, points: [[0, 0], [300, -60], [250, 200]] },
    { type: 'rectangle', x: -1000, y: -1000, width: 10, height: 10, isDeleted: true },
  ];
  const bounds = sceneBounds(elements);
  assert.deepEqual(bounds, { minX: 20, minY: 40, maxX: 400, maxY: 300 });
  assert.equal(fitZoomForBounds(bounds, { width: 760, height: 520 }), 1.88);
});


test('main framing subtracts percentage points from full fit, with stable centering and no cumulative reduction', () => {
  const elements = [{ type: 'rectangle', x: -120, y: 250, width: 1880, height: 500 }];
  const state = { width: 1220, height: 720, scrollX: 21, scrollY: 15, zoom: { value: 1 } };
  const full = fitCamera(elements, state);
  const opening = fitCamera(elements, state, { zoomMargin: OPEN_ZOOM_MARGIN });
  const fit = fitCamera(elements, { ...state, ...opening }, { zoomMargin: ZOOM_STEP });
  const plus = zoomAtCenter({ ...state, ...fit }, fit.zoom.value + ZOOM_STEP);
  assert.deepEqual([full, opening, fit, plus].map(frame => Math.round(frame.zoom.value * 100)), [61, 55, 56, 61]);
  assert.deepEqual(fitCamera(elements, { ...state, ...fit }, { zoomMargin: ZOOM_STEP }), fit);
  for (const frame of [opening, fit, plus]) {
    assert.ok(Math.abs((820 + frame.scrollX) * frame.zoom.value - 610) < 1e-8);
    assert.ok(Math.abs((500 + frame.scrollY) * frame.zoom.value - 360) < 1e-8);
  }
  assert.deepEqual(readableCamera(elements, state), full);
  assert.equal(fitZoomForBounds(sceneBounds(elements), state, 0), full.zoom.value);
  for (const zoomMargin of [OPEN_ZOOM_MARGIN, ZOOM_STEP]) {
    assert.equal(fitCamera(elements, { ...state, width: 240 }, { zoomMargin }).zoom.value, MIN_ZOOM);
  }
});

test('Fit uses the available viewport precisely, retaining fractional zoom and centering both axes', () => {
  const elements = [{type:'rectangle',x:-500,y:200,width:5000,height:1000}];
  const state = {width:1000,height:600,scrollX:99,scrollY:13,zoom:{value:.6}};
  const result = fitCamera(elements,state);
  assert.ok(Math.abs(result.zoom.value-.188)<1e-12);
  assert.ok(Math.abs(5000*result.zoom.value-940)<1e-9, 'six percent total horizontal margin');
  assert.ok(Math.abs((2000+result.scrollX)*result.zoom.value-500)<1e-9);
  assert.ok(Math.abs((700+result.scrollY)*result.zoom.value-300)<1e-9);
  assert.deepEqual(Object.keys(result).sort(),['scrollX','scrollY','zoom']);
  assert.equal(state.zoom.value,.6);
});


test('Fit and Readable use painted bound-label geometry after an arrow reshape, retaining stored coordinates', () => {
  const arrow={id:'arrow',type:'arrow',x:1000,y:0,width:0,height:500,angle:0,roundness:null,points:[[0,0],[0,500]]};
  const label={id:'label',type:'text',containerId:'arrow',x:0,y:0,width:100,height:30,angle:0};
  const elements=[arrow,label],before=JSON.stringify(elements);
  assert.deepEqual(sceneBounds(elements),{minX:950,minY:0,maxX:1050,maxY:500});
  const state={width:800,height:600,scrollX:0,scrollY:0,zoom:{value:1}};
  assert.ok(Math.abs(fitCamera(elements,state).zoom.value-1.128)<1e-9);
  assert.deepEqual(readableCamera(elements,state), { zoom: { value: 1 }, scrollX: -600, scrollY: 50 });
  assert.equal(JSON.stringify(elements),before);
});

test('locating a target preserves zoom and pans by only its viewport overflow', () => {
  const viewport = { width: 400, height: 300 };
  const camera = { zoom: { value: 0.5 }, scrollX: 0, scrollY: 0 };
  assert.deepEqual(revealCamera({ minX: 30, maxX: 100, minY: 50, maxY: 80 }, camera, viewport), camera);
  assert.deepEqual(revealCamera({ minX: 720, maxX: 820, minY: 50, maxY: 80 }, camera, viewport), { ...camera, scrollX: -44 });
  assert.deepEqual(revealCamera({ minX: -100, maxX: 900, minY: -100, maxY: 900 }, camera, viewport), camera);
  assert.deepEqual(revealCamera({ minX: -1200, maxX: -300, minY: -900, maxY: -120 }, camera, viewport),
    { ...camera, scrollX: 1224, scrollY: 924 });
});

test('readable task framing leaves the first title at the leading edge despite distant arrow lanes', () => {
  const card = { type: 'rectangle', x: 0, y: 0, width: 800, height: 120 };
  const far = { type: 'rectangle', x: -2100, y: 8500, width: 10, height: 50 };
  for (const width of [390, 768, 1440]) {
    const camera = readableCamera([card, far], { width, height: 650 }, card);
    const left = (card.x + camera.scrollX) * camera.zoom.value;
    assert(left >= 0 && left <= 72);
    if (card.width * camera.zoom.value <= width - 24) assert(left + card.width * camera.zoom.value <= width - 12);
  }
});

test('sceneBounds and fitCamera handle 160,000 points across admitted lines without stack overflow', () => {
  const points = Array.from({ length: 10_000 }, (_, idx) => [idx * 0.25, (idx % 20) * 2]);
  const elements = Array.from({ length: 16 }, (_, lineIdx) => ({
    id: `line-${lineIdx}`,
    type: 'line',
    x: 10,
    y: lineIdx * 50,
    width: 2499.75,
    height: 38,
    angle: 0,
    points,
  }));
  const bounds = sceneBounds(elements);
  assert.deepEqual(bounds, { minX: 10, minY: 0, maxX: 2509.75, maxY: 788 });
  const camera = fitCamera(elements, { width: 800, height: 600, scrollX: 0, scrollY: 0, zoom: { value: 1 } });
  assert.ok(Number.isFinite(camera.zoom.value) && camera.zoom.value > 0);
  assert.ok(Number.isFinite(camera.scrollX) && Number.isFinite(camera.scrollY));
});

test('wheelZoomTarget steps ~5% per wheel tick and bounds multi-event smooth scroll flicks', () => {
  assert.equal(WHEEL_ZOOM_STEP, 0.05);
  assert.equal(wheelZoomTarget(1, -100), 1.05);
  assert.equal(wheelZoomTarget(1, 100), 0.95);
  assert.equal(wheelZoomTarget(1, -120), 1.05);
  assert.equal(wheelZoomTarget(1, 500), 0.95);
  assert.equal(wheelZoomTarget(1, -3, { deltaMode: 1 }), 1.048);
  assert.equal(wheelZoomTarget(1, 0), null);
  assert.equal(wheelZoomTarget(MIN_ZOOM, 100), MIN_ZOOM);
  assert.equal(wheelZoomTarget(MAX_ZOOM, -100), MAX_ZOOM);

  // Six smooth-scroll events totalling ~96px produce ~5% total zoom instead of a 60% jump.
  let zoom = 1;
  for (let i = 0; i < 6; i++) zoom = wheelZoomTarget(zoom, -16);
  assert.ok(zoom > 1.045 && zoom < 1.055, `expected ~1.05 after 96px flick, got ${zoom}`);
});

test('zoomAtViewportPoint keeps the scene point beneath the cursor fixed', () => {
  const state = { width: 1000, height: 700, offsetLeft: 40, offsetTop: 60, scrollX: -250, scrollY: 120, zoom: { value: 1 } };
  const clientX = 340;
  const clientY = 260;
  const before = [(clientX - state.offsetLeft) / state.zoom.value - state.scrollX, (clientY - state.offsetTop) / state.zoom.value - state.scrollY];
  const next = zoomAtViewportPoint(state, 1.05, clientX, clientY);
  const after = [(clientX - state.offsetLeft) / next.zoom.value - next.scrollX, (clientY - state.offsetTop) / next.zoom.value - next.scrollY];
  assert.ok(Math.abs(after[0] - before[0]) < 1e-9);
  assert.ok(Math.abs(after[1] - before[1]) < 1e-9);
  assert.equal(next.zoom.value, 1.05);
});

test('attachWheelZoom filters non-canvas targets and excluded containers while preventing default on canvas Ctrl/Cmd+wheel', () => {
  class FakeCanvas {
    constructor(excluded = false) { this.excluded = excluded; }
    closest() { return this.excluded ? {} : null; }
  }
  const prevCanvas = globalThis.HTMLCanvasElement;
  globalThis.HTMLCanvasElement = FakeCanvas;
  try {
    let listener = null;
    const container = {
      addEventListener(type, fn, opts) { assert.equal(type, 'wheel'); assert.equal(opts.capture, true); assert.equal(opts.passive, false); listener = fn; },
      removeEventListener(type, fn) { if (type === 'wheel' && listener === fn) listener = null; },
    };
    const applied = [];
    let enabled = true;
    const api = { getAppState: () => ({ width: 800, height: 600, offsetLeft: 0, offsetTop: 0, scrollX: 0, scrollY: 0, zoom: { value: 1 } }) };
    const detach = attachWheelZoom(container, {
      getApi: () => api,
      isEnabled: () => enabled,
      applyCamera: (_api, next) => applied.push(next),
    });
    const dispatch = (overrides = {}) => {
      let prevented = false, stopped = false;
      listener({
        metaKey: true, ctrlKey: false, deltaY: -100, deltaMode: 0, clientX: 400, clientY: 300,
        target: new FakeCanvas(false),
        preventDefault() { prevented = true; },
        stopPropagation() { stopped = true; },
        ...overrides,
      });
      return { prevented, stopped };
    };
    // Plain wheel without modifier is untouched.
    assert.deepEqual(dispatch({ metaKey: false }), { prevented: false, stopped: false });
    // Non-canvas or excluded canvas (Inspector / minimap / preview) is untouched.
    assert.deepEqual(dispatch({ target: {} }), { prevented: false, stopped: false });
    assert.deepEqual(dispatch({ target: new FakeCanvas(true) }), { prevented: false, stopped: false });
    // Disabled guard leaves event untouched.
    enabled = false;
    assert.deepEqual(dispatch(), { prevented: false, stopped: false });
    enabled = true;
    // Active canvas Cmd+wheel applies ~5% zoom, enables zoom cache reuse, and cancels Excalidraw's handler.
    assert.deepEqual(dispatch(), { prevented: true, stopped: true });
    assert.equal(applied.length, 1);
    assert.equal(applied[0].zoom.value, 1.05);
    assert.equal(applied[0].shouldCacheIgnoreZoom, true);
    detach();
    assert.equal(listener, null);
  } finally {
    if (prevCanvas === undefined) delete globalThis.HTMLCanvasElement;
    else globalThis.HTMLCanvasElement = prevCanvas;
  }
});

test('attachWheelZoom coalesces intra-frame wheel bursts, reuses element cache during scroll, and settles cleanly', async () => {
  class FakeCanvas {
    closest() { return null; }
  }
  const prevCanvas = globalThis.HTMLCanvasElement;
  globalThis.HTMLCanvasElement = FakeCanvas;
  try {
    let listener = null;
    const container = {
      addEventListener(_type, fn) { listener = fn; },
      removeEventListener(_type, fn) { if (listener === fn) listener = null; },
    };
    const state = { width: 800, height: 600, offsetLeft: 0, offsetTop: 0, scrollX: 0, scrollY: 0, zoom: { value: 1 }, shouldCacheIgnoreZoom: false };
    const applied = [];
    const frames = new Map();
    let nextFrameId = 1;
    const flushFrames = () => {
      const batch = [...frames.values()];
      frames.clear();
      for (const fn of batch) fn();
    };
    assert.equal(WHEEL_ZOOM_SETTLE_MS, 300);
    const detach = attachWheelZoom(container, {
      getApi: () => ({ getAppState: () => state }),
      applyCamera: (_api, next) => {
        applied.push(next);
        Object.assign(state, next);
      },
      scheduleFrame: fn => {
        const id = nextFrameId++;
        frames.set(id, fn);
        return id;
      },
      cancelFrame: id => frames.delete(id),
      settleMs: 25,
    });
    const fire = (deltaY, clientX = 400, clientY = 300) => {
      let prevented = false, stopped = false;
      listener({
        ctrlKey: true, metaKey: false, deltaY, deltaMode: 0, clientX, clientY,
        target: new FakeCanvas(),
        preventDefault() { prevented = true; },
        stopPropagation() { stopped = true; },
      });
      return { prevented, stopped };
    };

    // Six intra-frame smooth-scroll events collapse into one camera update anchored on the latest cursor.
    for (let i = 0; i < 6; i++) {
      assert.deepEqual(fire(-16, 300 + i * 20, 250), { prevented: true, stopped: true });
    }
    assert.equal(frames.size, 1);
    assert.equal(applied.length, 0);
    flushFrames();
    assert.equal(applied.length, 1);
    assert.equal(applied[0].shouldCacheIgnoreZoom, true);
    assert.ok(applied[0].zoom.value > 1.045 && applied[0].zoom.value < 1.055);
    assert.equal(state.shouldCacheIgnoreZoom, true);

    // Waiting past settleMs restores crisp rendering once without touching camera coordinates.
    await new Promise(resolve => setTimeout(resolve, 60));
    assert.equal(applied.length, 2);
    assert.deepEqual(applied[1], { shouldCacheIgnoreZoom: false });
    assert.equal(state.shouldCacheIgnoreZoom, false);

    // Scrolling beyond MIN_ZOOM still prevents browser zoom without applying redundant updates.
    state.zoom = { value: MIN_ZOOM };
    assert.deepEqual(fire(100), { prevented: true, stopped: true });
    assert.equal(frames.size, 0);
    flushFrames();
    assert.equal(applied.length, 2);

    // Direction reversals at MIN_ZOOM and MAX_ZOOM within one frame preserve bounded sequential steps.
    state.zoom = { value: MIN_ZOOM };
    state.scrollX = 0; state.scrollY = 0;
    assert.deepEqual(fire(100, 400, 300), { prevented: true, stopped: true });
    assert.deepEqual(fire(-100, 400, 300), { prevented: true, stopped: true });
    flushFrames();
    assert.equal(applied.at(-1).zoom.value, 0.105);

    state.zoom = { value: MAX_ZOOM };
    state.scrollX = 0; state.scrollY = 0;
    assert.deepEqual(fire(-100, 400, 300), { prevented: true, stopped: true });
    assert.deepEqual(fire(100, 400, 300), { prevented: true, stopped: true });
    flushFrames();
    assert.equal(applied.at(-1).zoom.value, 28.5);

    // Multiple anchors in one frame match sequential zoomAtViewportPoint exactly.
    state.zoom = { value: 1 };
    state.scrollX = -120; state.scrollY = 45;
    const seq1 = zoomAtViewportPoint(state, wheelZoomTarget(1, -100), 100, 200);
    const seq2 = zoomAtViewportPoint({ ...state, ...seq1 }, wheelZoomTarget(seq1.zoom.value, -100), 600, 400);
    fire(-100, 100, 200);
    fire(-100, 600, 400);
    flushFrames();
    assert.equal(applied.at(-1).zoom.value, seq2.zoom.value);
    assert.ok(Math.abs(applied.at(-1).scrollX - seq2.scrollX) < 1e-9);
    assert.ok(Math.abs(applied.at(-1).scrollY - seq2.scrollY) < 1e-9);

    // Explicit cancel() drops queued wheel input before commands like Fit.
    const countBeforeCancel = applied.length;
    fire(-100, 400, 300);
    assert.equal(frames.size, 1);
    detach.cancel();
    assert.equal(frames.size, 0);
    flushFrames();
    assert.equal(applied.length, countBeforeCancel);

    // An external camera change before rAF also discards stale queued wheel input.
    fire(-100, 400, 300);
    assert.equal(frames.size, 1);
    state.zoom = { value: 0.75 };
    state.scrollX = 12; state.scrollY = -34;
    flushFrames();
    assert.equal(applied.length, countBeforeCancel);
    assert.equal(state.zoom.value, 0.75);

    // Detaching mid-zoom cancels pending frames and clears active shouldCacheIgnoreZoom.
    state.zoom = { value: 1 };
    state.shouldCacheIgnoreZoom = false;
    fire(-100);
    flushFrames();
    assert.equal(state.shouldCacheIgnoreZoom, true);
    fire(-100);
    assert.equal(frames.size, 1);
    detach();
    assert.equal(frames.size, 0);
    assert.equal(state.shouldCacheIgnoreZoom, false);
    assert.deepEqual(applied.at(-1), { shouldCacheIgnoreZoom: false });
  } finally {
    if (prevCanvas === undefined) delete globalThis.HTMLCanvasElement;
    else globalThis.HTMLCanvasElement = prevCanvas;
  }
});

test('Readable ignores peripheral captions and preserves a five-card reading row', () => {
  const cards = Array.from({ length: 5 }, (_, i) => ({
    type: 'rectangle', x: i * 348, y: 100, width: 260, height: 246,
    customData: { locusMap: { kind: 'node', role: 'shape' } },
  }));
  const parts = cards.flatMap(card => [14, 21, 14, 18].map(fontSize => ({
    ...card, type: 'text', fontSize, customData: { locusMap: { kind: 'node', role: 'part' } },
  })));
  const elements = [...cards, ...parts, { type: 'text', fontSize: 11, x: 3040, y: 0, width: 40, height: 14 }];
  const camera = readableCamera(elements, { width: 1356, height: 912 }, cards[0]);
  assert.equal(camera.zoom.value * 18, 13);
  assert.ok((cards[4].x + cards[4].width + camera.scrollX) * camera.zoom.value <= 1356);
});
