import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAndValidate } from '../../src/contract/index.js';
import { ARCHIMATE_PROFILE } from '../../src/contract/archimateNotation.js';
import { createSceneSkeleton, inspectSavedSemanticScene, semanticElementId } from '../../src/adapter/index.js';
import { nativeEdgeStyle, nativeCardLayout } from '../../src/adapter/nativePresentation.js';
import { modelCardTemplate } from '../../src/adapter/cards/template.js';
import { saveBundle, loadBundle } from '../../src/bundle/index.js';
import { sceneFor } from './helpers.js';
import { admitCueModel, cueApprovalHash, resolveEdgeDisplay } from '../../src/adapter/edgeCues.js';
import { renewedModel } from './fixtures/edge-cues/helpers.js';
import { selectOfficialSceneElements } from '../../src/adapter/conversion.js';
import { isGuideElement, diagramGuide, presentationEdgeLabel } from '../../src/adapter/presentation.js';
import { layoutEngines } from '../setup.mjs';
import { measureElements } from '../../scripts/traceability/view.mjs';
import { admitDiagramRepairGeometry, reconcileMapPresentation } from '../../src/adapter/editGeometry.js';

export function archimateFixture() {
  const node = (id, type) => ({ id, label: id, body: `${id} responsibility`, kind: 'component', status: 'current', evidence: [], technical: { presentation: 'explained-v4', type: 'Component', responsibility: `${id} responsibility` }, notation: { type } });
  const edge = (id, from, to, notation) => ({ id, from, to, label: id, kind: 'data', status: 'current', evidence: [], condition: 'only when ready', notation });
  return { schemaVersion: 2, id: 'archimate-test', title: 'Application subset test', presentationProfile: ARCHIMATE_PROFILE,
    nodes: [node('p', 'application-process'), node('q', 'application-process'), node('d', 'data-object')],
    edges: [edge('flow', 'p', 'q', { type: 'flow' }), edge('read', 'd', 'p', { type: 'access', mode: 'read', owner: 'p' }), edge('write', 'q', 'd', { type: 'access', mode: 'write', owner: 'q' })],
    layout: { family: 'semantic', positions: { p: { x: 0, y: 0 }, q: { x: 700, y: 0 }, d: { x: 1400, y: 0 } } }, evidence: {}, assets: {} };
}
const part = (scene, kind, id, role) => scene.elements.find(element => element.id === semanticElementId(kind, id, role));

test('closed explicit notation validates roles, owner, profile and family without C4 inference', () => {
  assert.doesNotThrow(() => parseAndValidate(archimateFixture()));
  for (const mutate of [
    m => delete m.nodes[0].notation, m => { m.nodes[0].notation.type = 'application-service'; }, m => { m.nodes[0].notation.extra = true; },
    m => { m.edges[0].notation.owner = 'p'; }, m => { m.edges[0].to = 'd'; }, m => { m.edges[1].notation.mode = 'read-write'; },
    m => delete m.edges[1].notation.owner, m => { m.edges[1].notation.owner = 'missing'; }, m => { m.edges[1].notation.owner = 'd'; },
    m => { m.edges[1].from = 'q'; }, m => { m.edges[2].notation.mode = 'read'; }, m => { m.presentationProfile = 'c4-2b'; },
    m => { m.schemaVersion = 1; delete m.presentationProfile; }, m => { m.layout.family = 'decision'; },
    m => { delete m.nodes[0].technical; }, m => { m.nodes = null; }, m => { m.nodes[0] = null; },
  ]) { const model = archimateFixture(); mutate(model); assert.throws(() => parseAndValidate(model)); }
});

test('native notation and explicit statuses share style and survive cold saved admission', async () => {
  for (const status of ['current', 'proposed', 'unknown']) {
    const model = archimateFixture(); model.nodes.forEach(node => { node.status = status; }); model.edges.forEach(edge => { edge.status = status; });
    const scene = sceneFor(model), inspected = inspectSavedSemanticScene(model, scene);
    assert.equal(inspected.valid, true, JSON.stringify(inspected.diagnostics));
    for (const edge of model.edges) {
      const arrow = part(scene, 'edge', edge.id, 'arrow');
      for (const [key, value] of Object.entries(nativeEdgeStyle(edge, model))) assert.equal(arrow[key], value);
      if (status === 'current') assert.doesNotMatch(part(scene, 'edge', edge.id, 'label').originalText, /status:/);
      else assert.match(part(scene, 'edge', edge.id, 'label').originalText, new RegExp(`status: ${status}`));
    }
    for (const node of model.nodes) assert.equal(nativeCardLayout(node, {}, undefined, { template: modelCardTemplate(model) }).tiers.some(tier => tier.role === 'claim'), status !== 'current');
    const saved = await saveBundle({ model, scene });
    const loaded = await loadBundle(saved); assert.deepEqual(loaded.model, model);
  }
});

test('saved scene rejects notation pattern, direction, glyph, status, guard and legend drift', () => {
  const model = archimateFixture(); model.nodes[0].status = 'unknown'; const scene = sceneFor(model);
  for (const mutate of [
    s => { part(s, 'edge', 'read', 'arrow').strokeStyle = 'dashed'; },
    s => { part(s, 'edge', 'flow', 'arrow').endArrowhead = 'arrow'; },
    s => { part(s, 'edge', 'write', 'arrow').startArrowhead = 'arrow'; },
    s => { part(s, 'edge', 'read', 'arrow').startBinding.elementId = semanticElementId('node', 'q'); },
    s => { part(s, 'node', 'd', 'icon-detail').isDeleted = true; },
    s => { part(s, 'node', 'd', 'icon-detail').opacity = 0; },
    s => { part(s, 'edge', 'read', 'arrow').strokeColor = 'transparent'; },
    s => { part(s, 'node', 'p', 'icon-body').points[1][0] += 20; },
    s => { part(s, 'node', 'p', 'claim').text = 'Proposed'; },
    s => { part(s, 'node', 'p', 'claim').opacity = 0; },
    s => { part(s, 'node', 'p', 'claim').strokeColor = '#ffffff'; },
    s => { part(s, 'edge', 'read', 'label').opacity = 0; },
    s => { part(s, 'edge', 'read', 'label').strokeColor = 'transparent'; },
    s => { part(s, 'edge', 'read', 'label').text = 'read'; },
    s => { s.elements.find(e => e.id.includes('key:relation:') && e.type === 'arrow').strokeStyle = 'solid'; },
  ]) { const altered = structuredClone(scene); mutate(altered); assert.equal(inspectSavedSemanticScene(model, altered).valid, false); }
  assert.equal(createSceneSkeleton(model, layoutEngines).some(e => e.type === 'arrow'), true);
});

test('ArchiMate guide symbols refuse before an otherwise valid label repair', () => {
  const model = archimateFixture(), previous = sceneFor(model).elements,
    current = structuredClone(previous),
    label = current.find(element => element.customData?.locusMap?.kind === 'edge'
      && element.customData.locusMap.role === 'label');
  label.x += 12;
  assert.equal(admitDiagramRepairGeometry(model, previous, current), true);
  const guide = current.find(element => isGuideElement(model, element) && element.type === 'arrow');
  guide.strokeStyle = guide.strokeStyle === 'solid' ? 'dotted' : 'solid';
  assert.equal(inspectSavedSemanticScene(model, current).valid, false);
  assert.equal(admitDiagramRepairGeometry(model, previous, current), false);
  let updates = 0;
  const repaired = reconcileMapPresentation(model, previous, current, () => { updates += 1; });
  assert.strictEqual(repaired, current);
  assert.equal(updates, 0);
});

test('notation is covered by cue approval identity and cue display keeps status independently', async () => {
  const raw = await renewedModel(archimateFixture());
  const admitted = await admitCueModel(raw);
  assert.doesNotMatch(resolveEdgeDisplay(admitted, admitted.edges[0]), /status:/);
  const changed = structuredClone(raw);
  // Change a behavior/object interpretation coherently, preserving contract validity.
  changed.nodes[2].notation.type = 'application-process';
  changed.edges[1].notation = { type: 'flow' }; changed.edges[2].notation = { type: 'flow' };
  assert.notEqual(await cueApprovalHash(changed), raw.layout.edgeCues.sourcePacketHash);
  await assert.rejects(admitCueModel(changed), e => e.code === 'CUE_APPROVAL_HASH_MISMATCH');
});

test('overview components admit Flow, read/write Access and only bounded directed Association', async () => {
  const model = archimateFixture(); model.nodes[0].notation.type = 'application-component'; model.nodes[1].notation.type = 'application-component';
  model.edges.push({ ...model.edges[0], id: 'call', kind: 'call', notation: { type: 'association' } });
  for (const type of ['application-process', 'application-component']) {
    const mixed = archimateFixture(); mixed.nodes[0].notation.type = type;
    assert.doesNotThrow(() => parseAndValidate(mixed), 'mixed active Flow and Access remain admitted');
  }
  const scene = sceneFor(model);
  assert.equal(inspectSavedSemanticScene(model, scene).valid, true);
  assert.equal(part(scene, 'node', 'p', 'icon-body').type, 'rectangle');
  assert.equal(part(scene, 'node', 'p', 'icon-tab').type, 'rectangle');
  assert.equal(part(scene, 'edge', 'call', 'arrow').strokeStyle, 'solid');
  assert.equal(part(scene, 'edge', 'call', 'arrow').endArrowhead, 'arrow');
  assert.deepEqual((await loadBundle(await saveBundle({ model, scene }))).model, model);
  for (const mutate of [
    m => { m.edges[3].kind = 'data'; }, m => { m.edges[3].to = 'd'; },
    m => { m.nodes[0].notation.type = 'application-process'; }, m => { m.edges[3].notation.owner = 'p'; },
    m => { m.edges[3].notation.mode = 'write'; }, m => { m.edges[3].notation.directed = true; }, m => { m.edges[3].notation.type = 'serving'; },
  ]) { const altered = structuredClone(model); mutate(altered); assert.throws(() => parseAndValidate(altered)); }
  for (const id of ['flow', 'read', 'call']) {
    const altered = structuredClone(scene); const arrow = part(altered, 'edge', id, 'arrow');
    arrow.strokeStyle = arrow.strokeStyle === 'solid' ? 'dotted' : 'solid';
    assert.equal(inspectSavedSemanticScene(model, altered).valid, false);
  }
  for (const select of [s => part(s, 'node', 'p', 'shape'), s => s.elements.find(e => e.id.includes('key:role:application-component') && e.id.endsWith(':sample'))]) {
    const altered = structuredClone(scene); select(altered).roundness = { type: 3, value: 12 };
    assert.equal(inspectSavedSemanticScene(model, altered).valid, false);
  }
  const lost = structuredClone(scene); part(lost, 'node', 'p', 'icon-tab').isDeleted = true;
  assert.equal(inspectSavedSemanticScene(model, lost).valid, false);
});


test('official conversion input retains the required application key while old profiles keep their exact exclusion', () => {
  const model = archimateFixture();
  const skeleton = createSceneSkeleton(model, layoutEngines);
  assert.deepEqual(selectOfficialSceneElements(model, skeleton), skeleton);
  assert.ok(selectOfficialSceneElements(model, skeleton).filter(element => isGuideElement(model, element)).length > 0);
  const scene = sceneFor(model);
  scene.elements = scene.elements.filter(element => !isGuideElement(model, element));
  assert.ok(inspectSavedSemanticScene(model, scene).diagnostics.some(d => d.code === 'MISSING_GUIDE_ELEMENT'));
  const old = structuredClone(model); old.presentationProfile = 'c4-2b';
  old.nodes.forEach(node => { delete node.notation; }); old.edges.forEach(edge => { delete edge.notation; });
  const oldSkeleton = createSceneSkeleton(old, layoutEngines);
  assert.deepEqual(selectOfficialSceneElements(old, oldSkeleton), oldSkeleton.filter(element => !isGuideElement(old, element)));
});

// Current status is a model-backed common declaration, not repeated graph noise.
test('refined guide is above graph and preserves freshness independently', () => {
  const model = archimateFixture(); model.evidence = { source: { type: 'document', path: 'source.txt', freshness: { status: 'unknown' } } };
  assert.match(diagramGuide(model, { template: modelCardTemplate(model) }).claims, /Evidence freshness: unknown/);
  // Geometry uses the ordinary admitted fixture independently of the copy probe.
  const plain = archimateFixture(), elements = createSceneSkeleton(plain, layoutEngines);
  const guide = elements.filter(e => isGuideElement(plain, e));
  const nodes = elements.filter(e => e.id.startsWith('lm:node:') && e.id.endsWith(':shape'));
  assert.ok(Math.max(...guide.map(e => e.y + (e.height ?? (e.text?.split('\n').length ?? 1) * (e.fontSize ?? 0) * 1.25))) < Math.min(...nodes.map(e => e.y)));
  const key = guide.find(e => e.id.endsWith(':key'));
  assert.match(key.originalText, /selected source snapshot/);
  assert.match(key.originalText, /Evidence freshness: not supplied/);
  assert.match(key.originalText, /Not live execution/);
});

test('ordinary ArchiMate guide clears an area title above its nodes', () => {
  const model = archimateFixture();
  model.layout.areas = [{ id: 'application', title: 'Application services', nodeIds: ['p', 'q', 'd'] }];
  const elements = createSceneSkeleton(model, layoutEngines);
  const guide = elements.filter(element => isGuideElement(model, element));
  const area = elements.filter(element => element.id.startsWith(`lm:area:${encodeURIComponent(model.id)}:`));
  const guideBottom = Math.max(...guide.map(element => element.y + (element.height
    ?? (element.points?.length ? Math.max(...element.points.map(point => point[1])) : 0))));
  assert.ok(guideBottom < Math.min(...area.map(element => element.y)));
});

test('built-scene measurement keeps the map source description distinct from the view question', () => {
  const model = archimateFixture();
  model.description = 'Which application relation answers this view?';
  const sourceDescription = 'Pinned source context for the whole map.';
  const scene = sceneFor(model, { sourceDescription });
  assert.throws(
    () => measureElements(model, scene.elements, { source: 'fresh', representation: 'official-scene' }),
    error => error.diagnostics?.some(row => row.code === 'GUIDE_TEXT_CHANGED'),
  );
  assert.doesNotThrow(() => measureElements(model, scene.elements, {
    source: 'fresh', representation: 'official-scene', sourceDescription,
  }));
});

test('application labels defer wrapping to actual native capacity without splitting a short guard early', () => {
 const text = 'writes predictions [input + mode valid]';
 assert.equal(presentationEdgeLabel(archimateFixture(), text), text);
 assert.match(presentationEdgeLabel({ layout: { family: 'semantic' } }, text), /\n/);
});


test('saved-scene object and string admission both refuse invalid notation without throwing', () => {
  const original = archimateFixture(), scene = sceneFor(original);
  for (const mutate of [
    model => { model.edges[1].notation.owner = 'd'; },
    model => { model.nodes[0].notation.extra = true; },
    model => { delete model.nodes[0].notation; },
    model => { model.presentationProfile = 'c4-2b'; },
  ]) {
    const model = structuredClone(original); mutate(model);
    for (const input of [model, JSON.stringify(model)]) {
      const result = inspectSavedSemanticScene(input, scene);
      assert.equal(result.valid, false);
      assert.ok(result.diagnostics.some(row => ['ARCHIMATE_NOTATION', 'ARCHIMATE_PROFILE'].includes(row.code)));
    }
  }
});

test('guide composes independent context after admission and preserves raw distinct semantics', async () => {
  const { normalizeSavedAuthoredText } = await import('../../src/adapter/semanticAdmission.js');
  for (const [question, sourceDescription, expected] of [
    ['q'.repeat(2500), 'd'.repeat(2500), `${'q'.repeat(2500)}\n${'d'.repeat(2500)}`],
    ['q'.repeat(4096), 'd'.repeat(4096), `${'q'.repeat(4096)}\n${'d'.repeat(4096)}`],
    ['Question', undefined, 'Question'], ['Question', '', 'Question'], ['Same', 'Same', 'Same'],
    ['Question', 'Source', 'Question\nSource'],
    ['Line\ntext', 'Line\r\ntext', 'Line\ntext\nLine\ntext'],
    ['A        B', 'A\tB', 'A        B\nA        B'],
  ]) {
    const model = parseAndValidate({ ...archimateFixture(), description: question });
    const before = JSON.stringify(model), options = { sourceDescription };
    assert.equal(diagramGuide(model, options).scope, expected);
    const skeleton = createSceneSkeleton(model, layoutEngines, options);
    assert.equal(skeleton.find(e => e.id.endsWith(':scope')).originalText, expected);
    // Reuse the existing deterministic conversion double; replace only guide
    // skeleton fields. These estimates are not official renderer evidence.
    const scene = sceneFor(model);
    const guide = new Map(skeleton.filter(e => isGuideElement(model, e)).map(e => [e.id, e]));
    scene.elements = scene.elements.map(e => guide.has(e.id) ? { ...e, ...guide.get(e.id) } : e);
    assert.equal(inspectSavedSemanticScene(model, scene, options).valid, true);
    const original = structuredClone(scene);
    normalizeSavedAuthoredText(model, scene, options);
    assert.deepEqual(scene, original);
    const scope = scene.elements.find(e => e.id.endsWith(':scope'));
    scope.originalText = scope.text = 'Tampered context';
    assert.equal(inspectSavedSemanticScene(model, scene, options).valid, false);
    assert.equal(JSON.stringify(model), before);
  }
});
