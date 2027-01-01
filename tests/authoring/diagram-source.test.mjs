import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compileDiagramSource, parseDiagramSourceText, REGISTERED_SOURCE_PRESENTATION_PROFILES, validateDiagramSource } from '../../src/authoring/diagramSource.js';
import { compileCanvasSourceFile } from '../../src/authoring/canvasSource.mjs';
import { parsePlantumlSource } from '../../src/authoring/plantumlSource.js';
import { printPlantumlSource } from '../../src/authoring/printPlantumlSource.js';
import { validateModel } from '../../src/contract/index.js';
import { createSceneSkeleton } from '../../src/adapter/skeleton.js';
import { layoutEngines } from '../setup.mjs';
import { toDrawing } from '@locus-forge/locus-draw/source';
import { projectedModel } from '../../src/chain/projection.js';

const fixture = JSON.parse(await readFile(new URL('../fixtures/authoring/diagram-source-a.map.json', import.meta.url), 'utf8'));
const has = code => error => error.diagnostics?.some(row => row.code === code);

test('public slice-b wiring compiles one packet-free semantic view through its registered profile', () => {
  const source = validateDiagramSource(fixture);
  const { model, chain } = compileDiagramSource(source);
  assert.deepEqual([model.schemaVersion, chain.schemaVersion, model.id, chain.rootViewId], [2, 3, fixture.id, fixture.id]);
  assert.equal(model.nodes.length, 3);
  assert.equal(model.edges.length, 0);
  assert.equal(chain.links.length, 0);
  assert.equal(model.description, fixture.question);
  assert(model.nodes.every(node => node.evidence.length === 0));
  assert.equal(model.presentationProfile, 'c4-reference-v1');
  assert.equal(model.layout.presentation.version, 1);
});

test('versioned source profiles are registered in the public compiler', () => {
  assert.deepEqual(REGISTERED_SOURCE_PRESENTATION_PROFILES, {
    'c4-reference-v1': 'c4-reference-v1',
    'editorial-v5': 'editorial-v5',
    'c4-modern-v2': 'c4-modern-v2',
    'c4-modern-v1': 'c4-modern-v1',
    'task-card-v1': 'task-card-v1',
  });
});

test('the presentation owner exposes bounded text slots to the browser measurement consumer', () => {
  const explicit = structuredClone(fixture);
  explicit.layout = { mode: 'explicit', positions: Object.fromEntries(explicit.nodes.map((node, index) => [node.id, { x: index * 400, y: 0 }])) };
  const { model } = compileDiagramSource(validateDiagramSource(explicit));
  let slots;
  createSceneSkeleton(model, layoutEngines, { onTextSlots: value => { slots = value; } });
  assert.ok(slots.length >= model.nodes.length * 2);
  assert(slots.every(slot => slot.width > 0 && slot.height > 0 && slot.maxLines >= 1));
});

test('source parsing normalizes LF and rejects duplicate keys, markup, controls, invisible fillers and unknown fields', () => {
  const crlf = JSON.stringify({ ...fixture, title: 'First\r\nSecond' });
  assert.equal(parseDiagramSourceText(crlf).title, 'First\nSecond');
  assert.throws(() => parseDiagramSourceText('{"schemaVersion":1,"schemaVersion":1}'), has('DUPLICATE_KEY'));
  for (const [value, code] of [['<b>hidden</b>', 'INVALID_TEXT'], ['bad\u0000text', 'INVALID_TEXT'], ['\u2063', 'INVISIBLE_TEXT'], ['[label](https://example.test)', 'INVALID_TEXT']]) {
    const source = structuredClone(fixture); source.nodes[0].label = value;
    assert.throws(() => validateDiagramSource(source), has(code), JSON.stringify(value));
  }
  const extra = structuredClone(fixture); extra.nodes[0].colour = 'red';
  assert.throws(() => validateDiagramSource(extra), has('UNKNOWN_FIELD'));
});

test('tracked C4 and editorial fixtures compile exact graph counts with explicit transcription positions', async () => {
  const root = new URL('../fixtures/authoring/', import.meta.url);
  const c4 = JSON.parse(await readFile(new URL('diagram-source-c4.map.json', root), 'utf8'));
  const editorial = JSON.parse(await readFile(new URL('diagram-source-editorial.map.json', root), 'utf8'));
  for (const source of [c4, editorial]) {
    const admitted = validateDiagramSource(source);
    const { model, chain } = compileDiagramSource(admitted);
    assert.equal(model.nodes.length, source.profile === 'c4-reference-v1' ? 12 : 9);
    assert.equal(model.edges.length, source.profile === 'c4-reference-v1' ? 14 : 11);
    assert.deepEqual(model.layout.positions, source.layout.positions);
    assert.equal(chain.views[0].edgeIds.length, model.edges.length);
    assert.equal(Object.hasOwn(source, 'areas'), false);
    assert.equal(Object.hasOwn(source, 'page'), false);
  }
});

test('references, route ports, explicit coverage, accent ownership and area cycles fail closed', () => {
  const brokenReference = structuredClone(fixture);
  brokenReference.relations = [{ id: 'r', from: 'entry', to: 'missing' }];
  assert.throws(() => validateDiagramSource(brokenReference), has('BROKEN_REFERENCE'));

  const route = structuredClone(fixture);
  route.relations = [{ id: 'r', from: 'entry', to: 'model', route: { waypoints: [{ x: 1, y: 2 }] } }];
  assert.throws(() => validateDiagramSource(route), has('PORT_CONFLICT'));

  const explicit = structuredClone(fixture);
  explicit.layout = { mode: 'explicit', positions: { entry: { x: 0, y: 0 } } };
  assert.throws(() => validateDiagramSource(explicit), has('LAYOUT_COVERAGE'));

  for (const profile of ['editorial-v1', 'editorial-v2']) {
    const editorial = structuredClone(fixture);
    editorial.profile = profile; editorial.accent = 'entry'; editorial.nodes[0].external = true;
    assert.throws(() => validateDiagramSource(editorial), has('ACCENT_EXTERNAL'));
  }

  const cycle = structuredClone(fixture);
  cycle.areas = [
    { id: 'a', title: 'A', nodes: ['entry'], parent: 'b' },
    { id: 'b', title: 'B', nodes: ['model'], parent: 'a' },
  ];
  assert.throws(() => validateDiagramSource(cycle), has('AREA_CYCLE'));

  const legend = structuredClone(fixture);
  legend.page = { legend: { mode: 'declared', items: [{ id: 'ghost', label: 'Ghost', sample: { node: 'missing' } }] } };
  assert.throws(() => validateDiagramSource(legend), has('BROKEN_REFERENCE'));

  const conflictingHints = structuredClone(fixture);
  conflictingHints.layout.hints = [{ row: ['entry', 'model'] }, { column: ['entry', 'model'] }];
  assert.throws(() => validateDiagramSource(conflictingHints), has('LAYOUT_MODE_CONFLICT'));

  const cyclicHints = structuredClone(fixture);
  cyclicHints.layout.hints = [{ node: 'entry', rightOf: 'model' }, { node: 'model', rightOf: 'entry' }];
  assert.throws(() => validateDiagramSource(cyclicHints), has('LAYOUT_MODE_CONFLICT'));

  for (const mode of ['toString', 'valueOf', 'hasOwnProperty']) {
    const inheritedMode = structuredClone(fixture); inheritedMode.layout = { mode };
    assert.throws(() => validateDiagramSource(inheritedMode), error => error.diagnostics?.some(row => row.code === 'INVALID_VALUE' && row.path === '/layout/mode'), mode);
  }

  const directed = structuredClone(fixture); directed.layout.direction = 'LR';
  assert.equal(compileDiagramSource(validateDiagramSource(directed)).model.layout.direction, 'LR');

  const relation = structuredClone(fixture);
  relation.relations = [{ id: 'entry-model', from: 'entry', to: 'model', label: 'hands off' }];
  assert.equal(compileDiagramSource(validateDiagramSource(relation)).model.edges.length, 1);
});

test('details and cited sources preserve authored repetition and reject unsafe paths', async () => {
  const source = JSON.parse(await readFile(new URL('../fixtures/authoring/diagram-source-details.map.json', import.meta.url), 'utf8'));
  const { model } = compileDiagramSource(validateDiagramSource(source));
  assert.notEqual(model.nodes[0].body, model.nodes[0].technical.responsibility);
  assert.equal(model.nodes[0].sources[0], 'src/gateway.js:18-64');
  assert.match(model.edges[0].body, /WorkRequest/);
  assert.equal(model.edges[0].sources[0], 'src/gateway.js:52-58');

  const repeated = structuredClone(source); repeated.nodes[0].details = repeated.nodes[0].body;
  assert.equal(compileDiagramSource(validateDiagramSource(repeated)).model.nodes[0].body, repeated.nodes[0].body);
  const unsafe = structuredClone(source); unsafe.relations[0].sources = ['../secret.js:1'];
  assert.throws(() => validateDiagramSource(unsafe), has('UNSAFE_PATH'));

  for (const citation of ['\u200b', 'src/\u2063gateway.js:1']) {
    const hiddenSource = structuredClone(source); hiddenSource.nodes[0].sources = [citation];
    assert.throws(() => validateDiagramSource(hiddenSource), has('INVISIBLE_TEXT'));
    const hiddenModel = structuredClone(model); hiddenModel.nodes[0].sources = [citation];
    assert.equal(validateModel(hiddenModel).diagnostics.some(row => row.code === 'INVISIBLE_TEXT'), true);
  }
});


test('Map adds only document fields around the Draw page and restores semantic headings in its projection', () => {
  for (const page of [
    undefined,
    { legend: false },
    { eyebrow: 'Dispatch', footer: 'Prepared view', notes: [{ id: 'context', text: 'Read the entry first.', below: 'entry' }], legend: { mode: 'auto', title: 'Reading key', position: 'bottom-right' } },
    { notes: [{ id: 'context', text: 'Read the entry first.', below: 'entry' }], legend: { mode: 'declared', title: 'Reading key', items: [{ id: 'entry-key', label: 'Entry', sample: { node: 'entry' } }] } },
  ]) {
    const input = structuredClone(fixture);
    if (page !== undefined) input.page = page;
    const source = validateDiagramSource(input), before = structuredClone(source);
    const drawing = toDrawing(source), { model, chain } = compileDiagramSource(source);
    const view = chain.views[0];
    const { version, ...projectedPage } = projectedModel(model, view).page;
    assert.equal(version, 1);
    assert.deepEqual(projectedPage, drawing.page);
    assert.equal(Object.hasOwn(view.page, 'title'), false);
    assert.equal(Object.hasOwn(view.page, 'question'), false);
    assert.deepEqual(source, before);
  }
});

for (const profile of ['c4-modern-v1', 'editorial-v5', 'c4-modern-v2']) {
  test(`role-card decisions and per-view appearance use the selected node IDs in ${profile}`, () => {
    const source = structuredClone(fixture);
    source.profile = profile;
    Object.assign(source.nodes[0], { kind: 'decision', shape: 'hexagon', badge: 'Review' });
    const { model } = compileDiagramSource(validateDiagramSource(source));
    assert.equal(model.nodes[0].kind, 'decision');
    assert(!Object.hasOwn(model.nodes[0].technical, 'type'));
    for (const change of [
      copy => { copy.nodes[0].technical.external = true; },
      copy => { copy.nodes[0].technical.type = 'Component'; },
      copy => { delete copy.nodes[0].technical; },
      copy => { copy.presentationProfile = 'editorial-v2'; },
      copy => { copy.layout.presentation.nodeAppearance.missing = { badge: 'X' }; },
      copy => { copy.layout.presentation.nodeAppearance.entry = {}; },
      copy => { copy.layout.presentation.nodeAppearance.entry = { iconId: 'unknown-icon' }; },
      copy => { copy.layout.presentation.nodeAppearance.entry = { badge: 'Two\nlines' }; },
      copy => { copy.layout.presentation.nodeAppearance.entry = { shape: 'document' }; },
    ]) {
      const candidate = structuredClone(model);
      change(candidate);
      assert.equal(validateModel(candidate).valid, false);
    }
  });
}

test('retired editorial sources fail before conversion or compilation without silently changing layout', async () => {
  const puml = await readFile(new URL('../fixtures/authoring/plantuml/library-flow.puml', import.meta.url), 'utf8');
  const active = parsePlantumlSource(puml).source;
  assert.equal(compileDiagramSource(active).model.presentationProfile, 'editorial-v5');
  for (const profile of ['editorial-v1', 'editorial-v2', 'editorial-v3', 'editorial-v4']) {
    const source = { ...fixture, profile, accent: 'entry' };
    const retired = error => error.diagnostics?.some(row => row.code === 'PROFILE_RETIRED'
      && row.path === '/profile' && row.message.includes(profile) && row.message.includes('editorial-v5'));
    assert.throws(() => parseDiagramSourceText(JSON.stringify(source)), retired);
    assert.throws(() => validateDiagramSource(source), retired);
    assert.throws(() => compileDiagramSource(source), retired);
    assert.throws(() => compileDiagramSource(fixture, { profileResolver: () => profile }), retired);
    assert.throws(() => printPlantumlSource(source), retired);
    assert.throws(() => parsePlantumlSource(puml.replace('editorial-v5', profile)), retired);
  }
});

test('two-caller C4 PlantUML fixture keeps type, interface and technology distinct without requiring a main path', async () => {
  const { source, diagnostics } = parsePlantumlSource(
    await readFile(new URL('../fixtures/authoring/plantuml/library-c4.puml', import.meta.url), 'utf8'),
  );
  assert.deepEqual(diagnostics, []);
  const { model, chain } = compileDiagramSource(validateDiagramSource(source));
  const [view] = chain.views;
  assert.equal(view.title, 'Library · C4 · Lending API components');
  assert.equal(model.title, view.title);
  assert.match(view.question, /\?$/);
  assert.equal(source.mainPath, undefined);

  const contractText = await readFile(new URL('../fixtures/authoring/plantuml/loan-contract.json', import.meta.url), 'utf8');
  const contract = JSON.parse(contractText);
  const intake = model.nodes.find(node => node.id === 'intake');
  assert.equal(intake.technical.tag, '«component»');
  assert.equal(intake.label, contract.ledger.writer);
  assert.equal(intake.technical.technology, contract.components[intake.label].language);
  assert.equal(intake.technical.responsibility, 'Checks reader and copy IDs to register a loan');
  assert.notEqual(intake.body, intake.technical.responsibility);

  const { positions, areas } = view.layout;
  assert.deepEqual(areas[0].nodeIds, ['intake', 'lookup']);
  assert.ok(positions.librarian.y < positions.intake.y);
  assert.ok(positions.membership.x < positions.intake.x && positions.lookup.x < positions.portal.x);
  assert.ok(positions.catalog.y > positions.intake.y && positions.records.y > positions.lookup.y);
  assert.ok(model.edges.some(edge => edge.from === 'portal' && edge.to === 'lookup' && edge.label === 'GET /loans'));
  const readCatalog = model.edges.find(edge => edge.from === 'intake' && edge.to === 'catalog');
  assert.equal(readCatalog.label, `reads ${contract.catalog.file}`);
  const [file, line] = readCatalog.sources[0].split(':');
  assert.equal(file, 'loan-contract.json');
  assert.ok(contractText.split('\n')[Number(line) - 1].includes(contract.catalog.file));
});

test('the trusted module and JSON canvas entries reject retired profiles before preview', async () => {
  const source = JSON.stringify({ ...fixture, profile: 'editorial-v2', accent: 'entry' });
  for (const [sourceFormat, text] of [['mjs', 'export default ' + source], ['map-json', source]]) {
    await assert.rejects(compileCanvasSourceFile({
      sourceFormat, bytes: Buffer.from(text), filePath: new URL('retired.' + sourceFormat, import.meta.url).pathname,
    }), has('PROFILE_RETIRED'));
  }
});

test('schema-v1 sources accept optional diagramType, preserve duplicate/retirement errors, and surface distinct requestedProfile', () => {
  const withType = { ...fixture, diagramType: 'c4-component' };
  const validated = validateDiagramSource(withType);
  assert.equal(validated.diagramType, 'c4-component');
  assert.equal(Object.isFrozen(validated), true);

  const parsed = parseDiagramSourceText(JSON.stringify(withType));
  assert.equal(parsed.diagramType, 'c4-component');
  assert.equal(Object.isFrozen(parsed), true);

  const compiled = compileDiagramSource(validated);
  assert.equal(compiled.diagramType, 'c4-component');
  assert.equal(Object.hasOwn(compiled, 'requestedProfile'), false);

  const resolvedDistinct = compileDiagramSource(validated, {
    profileResolver: () => 'editorial-v5',
  });
  assert.equal(resolvedDistinct.model.presentationProfile, 'editorial-v5');
  assert.equal(resolvedDistinct.requestedProfile, 'c4-reference-v1');
  assert.equal(resolvedDistinct.diagramType, 'c4-component');

  // Duplicate keys and retired profiles remain rejected even when diagramType is present.
  assert.throws(
    () => parseDiagramSourceText(JSON.stringify(withType).replace('"diagramType":"c4-component"', '"diagramType":"c4-component","diagramType":"sequence"')),
    has('DUPLICATE_KEY'),
  );
  assert.throws(
    () => parseDiagramSourceText(JSON.stringify({ ...withType, profile: 'editorial-v2' })),
    has('PROFILE_RETIRED'),
  );

  // Invalid diagramType values and getters fail closed with INVALID_DIAGRAM_TYPE at /diagramType.
  for (const bad of ['', ' c4', '__proto__', '<bad>', 'a'.repeat(65), null, 42]) {
    assert.throws(
      () => validateDiagramSource({ ...fixture, diagramType: bad }),
      error => error.diagnostics?.some(row => row.code === 'INVALID_DIAGRAM_TYPE' && row.path === '/diagramType'),
      String(bad),
    );
    assert.throws(
      () => parseDiagramSourceText(JSON.stringify({ ...fixture, diagramType: bad })),
      error => error.diagnostics?.some(row => row.code === 'INVALID_DIAGRAM_TYPE' && row.path === '/diagramType'),
      String(bad),
    );
  }

  let getterRan = false;
  const withGetter = { ...fixture };
  Object.defineProperty(withGetter, 'diagramType', {
    enumerable: true,
    get() {
      getterRan = true;
      return 'c4-component';
    },
  });
  assert.throws(
    () => validateDiagramSource(withGetter),
    error => error.diagnostics?.some(row => row.code === 'INVALID_DIAGRAM_TYPE' && row.path === '/diagramType'),
  );
  assert.equal(getterRan, false);
});
