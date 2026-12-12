import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { compileDiagramSource, validateDiagramSource } from '../../src/authoring/diagramSource.js';
import { storedDiagram } from '../fixtures/storedDiagram.js';
import { projectedModel } from '../../src/chain/projection.js';
import { inspectSavedSemanticScene } from '../../src/adapter/semanticAdmission.js';
import { admitDiagramRepairGeometry } from '../../src/adapter/editGeometry.js';
import { areaGroupId, inspectAreaLayout } from '../../src/adapter/areas.js';
import { inspectPageLayout, legendStyleDiagnostics, pageGroupId, pageRoleElementId } from '../../src/adapter/page.js';
import { createChainBundle, loadChainBundle, saveChainBundle } from '../../src/bundle/chain.js';
import { canonicalJson, jsonHash } from '../../src/bundle/safety.js';
import { evaluateDiagramChecks, DIAGRAM_READABILITY } from '../../src/authoring/diagramChecks.js';
import { sceneFor } from '../adapter/helpers.js';
import { composeDslChain } from '../../src/authoring/viewTree.js';
import { parseAndValidate } from '../../src/contract/index.js';
import { parseAndValidateChain } from '../../src/chain/index.js';
import { parsePlantumlSource } from '../../src/authoring/plantumlSource.js';
import { parseDiagramSourceText } from '../../src/authoring/diagramSource.js';
import { syntheticModel } from '../chain/fixtures.js';

async function prepared(name) {
  const source = JSON.parse(await readFile(new URL(`../fixtures/authoring/${name}`, import.meta.url), 'utf8'));
  // These page snapshots exercise v1 placement, including its legacy legend.
  return preparedSource(source, name === 'diagram-source-editorial-grid.map.json' ? 'editorial-v1' : source.profile);
}

function preparedSource(source, profile = source.profile) {
  const { model, chain } = storedDiagram({
    ...source, layout: { ...source.layout, routing: source.layout.routing ?? 'orthogonal' },
  }, profile);
  const projection = projectedModel(model, chain.views[0]);
  return { model, chain, projection, viewId: chain.rootViewId, scene: sceneFor(projection) };
}

const has = code => error => error?.code === 'SEMANTIC_DRIFT' && error.diagnostics?.some(item => item.code === code);

test('a relation mask may occupy blank margins but cannot cover a centered area heading', async () => {
  const { projection, scene } = await prepared('skill-c4.map.json');
  const mask = scene.elements.find(element => element.id === 'lm:edge:customer-api:label-mask');
  const title = scene.elements.find(element => element.customData?.locusMap?.role === 'area-title');
  assert(mask.x >= title.x && mask.x + mask.width < title.x + title.width / 2);
  assert(mask.y < title.y + title.height && mask.y + mask.height > title.y);
  assert.equal(inspectSavedSemanticScene(projection, scene).valid, true);

  mask.x = title.x + (title.width - mask.width) / 2;
  const { diagnostics } = inspectSavedSemanticScene(projection, scene);
  for (const role of ['area-title', 'area-subtitle']) {
    assert(diagnostics.some(issue => issue.code === 'PAGE_PART_HIDDEN'
      && issue.message.includes(role) && issue.message.includes(mask.id)));
  }
});

test('ordinary JSON and PUML without questions compile, render and survive portable save and reopen', async () => {
  const json = { schemaVersion: 1, id: 'plain', title: 'Plain diagram', profile: 'c4-reference-v1',
    nodes: [{ id: 'api', label: 'API' }, { id: 'store', label: 'Store' }],
    relations: [{ id: 'api-store', from: 'api', to: 'store', label: 'writes', condition: 'when accepted', status: 'proposed' }],
    layout: { mode: 'auto' }, page: { notes: [{ id: 'context', text: 'Read the API first.' }], footer: 'Saved diagram', legend: { mode: 'auto' } } };
  const puml = '@startuml plain\n!include <C4/C4_Component>\ntitle Plain diagram\nComponent(api, "API")\nComponent(store, "Store")\nRel(api, store, "writes")\n@enduml';
  for (const source of [parseDiagramSourceText(JSON.stringify(json)), parsePlantumlSource(puml).source]) {
    const input = preparedSource(source);
    assert.equal(Object.hasOwn(input.model, 'description'), false);
    assert.equal(Object.hasOwn(input.chain, 'question'), false);
    assert.equal(Object.hasOwn(input.chain.views[0], 'question'), false);
    assert.equal(Object.hasOwn(input.projection, 'description'), false);
    assert.equal(Object.hasOwn(input.projection.page, 'question'), false);
    const viewWithPageQuestion = { ...input.chain.views[0], page: { ...input.chain.views[0].page, question: 'Ignored page copy' } };
    assert.equal(Object.hasOwn(projectedModel(input.model, viewWithPageQuestion).page, 'question'), false);
    assert.equal(input.scene.elements.some(element => element.id === pageRoleElementId(input.projection, 'question')), false);
    assert.equal(inspectSavedSemanticScene(input.projection, input.scene).valid, true);
    const reopened = await loadChainBundle(await saveChainBundle({ model: input.model, chain: input.chain,
      scenes: { [input.viewId]: input.scene } }));
    assert.deepEqual(reopened.model, input.model);
    const restoredChain = structuredClone(reopened.chain);
    for (const view of restoredChain.views) delete view.page.geometry;
    assert.deepEqual(restoredChain, input.chain);
    assert.equal(Object.hasOwn(reopened.chain.views[0].page.geometry.parts, pageRoleElementId(input.projection, 'question')), false);
    assert.equal(inspectSavedSemanticScene(projectedModel(reopened.model, reopened.chain.views[0]), reopened.scenes[input.viewId]).valid, true);
    for (const question of ['', null, 12]) {
      for (const root of [true, false]) {
        const invalid = structuredClone(input.chain);
        if (root) invalid.question = question;
        else invalid.views[0].question = question;
        assert.throws(() => parseAndValidateChain(invalid, input.model), error => error.diagnostics.some(row => row.path === (root ? '/question' : '/views/0/question')));
      }
    }
  }
});

async function rejectSaveAndLoad(fixture, mutate, code) {
  const changed = structuredClone(fixture.scene); mutate(changed);
  assert(inspectSavedSemanticScene(fixture.projection, changed).diagnostics.some(item => item.code === code));
  await assert.rejects(saveChainBundle({ model: fixture.model, chain: fixture.chain,
    scenes: { [fixture.viewId]: changed }, baselineScenes: { [fixture.viewId]: fixture.scene } }), has(code));

  const bundle = await createChainBundle({ model: fixture.model, chain: fixture.chain, scenes: { [fixture.viewId]: fixture.scene } });
  const rewritten = structuredClone(bundle); mutate(rewritten.scenes[fixture.viewId]);
  rewritten.manifest.scenes.find(item => item.viewId === fixture.viewId).sha256 = await jsonHash(rewritten.scenes[fixture.viewId]);
  await assert.rejects(loadChainBundle(canonicalJson(rewritten)), has(code));
}

for (const profile of ['c4-reference-v1', 'editorial-v1', 'editorial-v2']) for (const kind of ['component', 'store']) {
  test(`${profile} ${kind} legend status styles survive admission, save and cold load and reject substitution`, async () => {
    const statuses = { unknown: 'dotted', proposed: 'dashed', current: 'solid' };
    const fixture = preparedSource({
      schemaVersion: 1, id: 'map-statuses', title: 'Map statuses', question: 'Which claims are established?', profile, ...(profile === 'c4-reference-v1' ? {} : { accent: 'current' }),
      nodes: Object.keys(statuses).map(status => ({ id: status, label: `Map ${status}`, kind, status, body: 'Map claim.' })),
      layout: { mode: 'grid', cells: Object.fromEntries(Object.keys(statuses).map((status, index) => [status, [0, index]])) },
      page: { legend: { mode: 'declared', title: 'Claim status', items: Object.keys(statuses).map(status => ({
        id: status, label: status, sample: { node: status },
      })) } },
    });
    const part = (scene, status, role) => scene.elements.find(element => element.customData?.locusMap?.kind === 'node'
      && element.customData.locusMap.semanticId === status && element.customData.locusMap.role === role);
    const sample = (scene, status) => scene.elements.find(element => element.customData?.locusMap?.role === 'legend-sample'
      && element.id.includes(`:${status}:`));
    assert.equal(inspectSavedSemanticScene(fixture.projection, fixture.scene).valid, true);
    assert.deepEqual(legendStyleDiagnostics(fixture.projection), []);
    const bundle = await createChainBundle({ model: fixture.model, chain: fixture.chain, scenes: { [fixture.viewId]: fixture.scene } });
    const saved = await saveChainBundle({ model: bundle.model, chain: bundle.chain, scenes: bundle.scenes });
    const reopened = await loadChainBundle(saved);
    assert.equal(inspectSavedSemanticScene(projectedModel(reopened.model, reopened.chain.views[0]), reopened.scenes[fixture.viewId]).valid, true);
    for (const [status, strokeStyle] of Object.entries(statuses)) {
      const roles = ['shape', 'card-outline', 'card-cap'].filter(role => part(fixture.scene, status, role));
      if (kind === 'store' && profile === 'c4-reference-v1') assert.deepEqual(roles, ['shape', 'card-outline', 'card-cap']);
      assert.equal(sample(fixture.scene, status).strokeStyle, strokeStyle);
      for (const role of roles) {
        assert.equal(part(reopened.scenes[fixture.viewId], status, role).strokeStyle, strokeStyle);
        for (const replacement of ['solid', 'dotted', 'dashed'].filter(value => value !== strokeStyle)) {
          await rejectSaveAndLoad(fixture, scene => { part(scene, status, role).strokeStyle = replacement; }, 'LEGEND_OWNER_STYLE_CHANGED');
        }
      }
      const replacement = strokeStyle === 'dotted' ? 'dashed' : 'dotted';
      await rejectSaveAndLoad(fixture, scene => { sample(scene, status).strokeStyle = replacement; }, 'LEGEND_SAMPLE_CHANGED');
      await rejectSaveAndLoad(fixture, scene => {
        for (const role of roles) part(scene, status, role).strokeStyle = replacement;
        sample(scene, status).strokeStyle = replacement;
      }, 'LEGEND_OWNER_STYLE_CHANGED');
    }
  });
}

test('page and area protected parts reject copy, visibility, paint-order and group drift on save and load', async () => {
  const fixture = await prepared('diagram-source-editorial-grid.map.json');
  assert.equal(inspectSavedSemanticScene(fixture.projection, fixture.scene).valid, true);
  const titleId = pageRoleElementId(fixture.projection, 'title');
  const title = scene => scene.elements.find(element => element.id === titleId);
  await rejectSaveAndLoad(fixture, scene => { title(scene).text = 'Changed'; title(scene).originalText = 'Changed'; }, 'PAGE_TEXT_CHANGED');
  await rejectSaveAndLoad(fixture, scene => { title(scene).opacity = 0; }, 'PAGE_PART_HIDDEN');
  await rejectSaveAndLoad(fixture, scene => { title(scene).groupIds = []; }, 'PAGE_PART_CHANGED');
  await rejectSaveAndLoad(fixture, scene => { title(scene).fontSize = 1; }, 'PAGE_TEXT_STYLE_CHANGED');
  await rejectSaveAndLoad(fixture, scene => { title(scene).lineHeight = 0.1; }, 'PAGE_TEXT_STYLE_CHANGED');
  await rejectSaveAndLoad(fixture, scene => { delete title(scene).customData; }, 'PAGE_MAPPING_CHANGED');
  await rejectSaveAndLoad(fixture, scene => { title(scene).x += 50; }, 'PAGE_PART_POSITION_CHANGED');
  await rejectSaveAndLoad(fixture, scene => {
    scene.elements.find(element => element.customData?.locusMap?.role === 'note').y += 50;
  }, 'PAGE_PART_POSITION_CHANGED');
  await rejectSaveAndLoad(fixture, scene => {
    const protectedTitle = title(scene), cover = structuredClone(scene.elements.find(element => element.customData?.locusMap?.kind === 'node'
      && element.customData.locusMap.role === 'shape'));
    Object.assign(cover, { id: 'annotation:page-cover', x: protectedTitle.x, y: protectedTitle.y,
      width: protectedTitle.width, height: protectedTitle.height, groupIds: [], boundElements: null,
      backgroundColor: protectedTitle.strokeColor, strokeColor: protectedTitle.strokeColor });
    delete cover.customData;
    scene.elements.push(cover);
  }, 'PAGE_PART_HIDDEN');
  await rejectSaveAndLoad(fixture, scene => {
    const protectedTitle = title(scene), cover = structuredClone(scene.elements.find(element => element.customData?.locusMap?.kind === 'node'
      && element.customData.locusMap.role === 'shape'));
    Object.assign(cover, { id: 'annotation:partial-thick-stroke-cover', type: 'line', x: protectedTitle.x, y: protectedTitle.y,
      width: protectedTitle.width / 2, height: protectedTitle.height, angle: 0,
      points: [[0, protectedTitle.height / 2], [protectedTitle.width / 2, protectedTitle.height / 2]],
      strokeWidth: protectedTitle.height + 10, strokeColor: '#ffffff', backgroundColor: 'transparent',
      opacity: 99, fillStyle: 'solid', strokeStyle: 'solid', roughness: 0, groupIds: [], boundElements: null, roundness: null });
    delete cover.customData; scene.elements.push(cover);
  }, 'PAGE_PART_HIDDEN');
  await rejectSaveAndLoad(fixture, scene => {
    const protectedTitle = title(scene);
    const cover = structuredClone(scene.elements.find(element => element.customData?.locusMap?.kind === 'node'
      && element.customData.locusMap.role === 'shape'));
    Object.assign(cover, { id: 'annotation:thick-stroke-cover', type: 'line', x: protectedTitle.x, y: protectedTitle.y,
      width: protectedTitle.width, height: protectedTitle.height, angle: 0,
      points: [[0, protectedTitle.height / 2], [protectedTitle.width, protectedTitle.height / 2]],
      strokeWidth: protectedTitle.height + 10, strokeColor: '#ffffff', backgroundColor: 'transparent',
      opacity: 100, fillStyle: 'solid', strokeStyle: 'solid', roughness: 0, groupIds: [],
      boundElements: null, roundness: null, isDeleted: false });
    delete cover.customData;
    scene.elements.push(cover);
  }, 'PAGE_PART_HIDDEN');
  await rejectSaveAndLoad(fixture, scene => {
    const protectedTitle = title(scene), cover = structuredClone(scene.elements.find(element => element.customData?.locusMap?.kind === 'node'
      && element.customData.locusMap.role === 'shape'));
    Object.assign(cover, { id: 'annotation:partial-page-cover', type: 'line', x: protectedTitle.x, y: protectedTitle.y,
      width: 360, height: protectedTitle.height,
      points: [[0, 0], [360, 0], [360, protectedTitle.height], [0, protectedTitle.height], [0, 0]],
      groupIds: [], boundElements: null, roundness: null, opacity: 100, fillStyle: 'solid',
      backgroundColor: protectedTitle.strokeColor, strokeColor: protectedTitle.strokeColor });
    delete cover.customData;
    scene.elements.push(cover);
  }, 'PAGE_PART_HIDDEN');
});

test('moving the whole native page or one area preserves save/reopen while member escape remains a fresh-build failure', async () => {
  const fixture = await prepared('diagram-source-editorial-grid.map.json');
  const moved = structuredClone(fixture.scene);
  for (const element of moved.elements) {
    if (element.groupIds?.includes(pageGroupId(fixture.projection))) { element.x += 18; element.y += 12; }
    if (element.groupIds?.includes(areaGroupId(fixture.projection, 'app'))) { element.x += 24; element.y += 16; }
  }
  const saved = await saveChainBundle({ model: fixture.model, chain: fixture.chain,
    scenes: { [fixture.viewId]: moved }, baselineScenes: { [fixture.viewId]: fixture.scene } });
  const reopened = await loadChainBundle(saved);
  assert.equal(inspectSavedSemanticScene(projectedModel(reopened.model, reopened.chain.views[0]), reopened.scenes[fixture.viewId]).valid, true);

  const escaped = structuredClone(fixture.scene);
  for (const element of escaped.elements.filter(item => item.groupIds?.includes(areaGroupId(fixture.projection, 'app')))) element.x += 2_000;
  const evaluation = evaluateDiagramChecks({ model: fixture.projection, scene: escaped, officialBrowser: true,
    browserMeasurement: { viewport: DIAGRAM_READABILITY.viewport, png: DIAGRAM_READABILITY.viewport,
      deviceScaleFactor: 1, fitZoom: 0.9, fontsAvailable: true, text: {}, overflows: [] } });
  assert.equal(evaluation.checks.find(item => item.code === 'AREA_MEMBER_OUTSIDE').passed, false);
  assert.equal(inspectSavedSemanticScene(fixture.projection, escaped).valid, true, 'interactive save keeps declared membership and warns in the viewer');
});

test('area title and legend samples are protected page parts', async () => {
  const fixture = await prepared('diagram-source-c4-grid.map.json');
  const areaTitle = scene => scene.elements.find(element => element.customData?.locusMap?.role === 'area-title');
  const legendSample = scene => scene.elements.find(element => element.customData?.locusMap?.role === 'legend-sample');
  await rejectSaveAndLoad(fixture, scene => { areaTitle(scene).text = 'Changed area'; areaTitle(scene).originalText = 'Changed area'; }, 'AREA_TITLE_CHANGED');
  await rejectSaveAndLoad(fixture, scene => { areaTitle(scene).x += 50; }, 'PAGE_PART_POSITION_CHANGED');
  await rejectSaveAndLoad(fixture, scene => { legendSample(scene).opacity = 0; }, 'PAGE_PART_HIDDEN');
  await rejectSaveAndLoad(fixture, scene => { legendSample(scene).width += 1; }, 'PAGE_PART_POSITION_CHANGED');
  await rejectSaveAndLoad(fixture, scene => {
    const sample = legendSample(scene), cover = structuredClone(scene.elements.find(element => element.customData?.locusMap?.kind === 'node'
      && element.customData.locusMap.role === 'shape'));
    Object.assign(cover, { id: 'annotation:partial-sample-stroke', type: 'line', x: sample.x, y: sample.y,
      width: sample.width / 2, height: sample.height, angle: 0, points: [[0, sample.height / 2], [sample.width / 2, sample.height / 2]],
      strokeWidth: sample.height + 10, strokeColor: '#ffffff', backgroundColor: 'transparent', opacity: 100,
      fillStyle: 'solid', strokeStyle: 'solid', roughness: 0, groupIds: [], boundElements: null, roundness: null });
    delete cover.customData; scene.elements.push(cover);
  }, 'PAGE_PART_HIDDEN');
  await rejectSaveAndLoad(fixture, scene => {
    const shape = scene.elements.find(element => element.customData?.locusMap?.kind === 'node'
      && element.customData.locusMap.semanticId === 'controller' && element.customData.locusMap.role === 'shape');
    shape.strokeColor = '#ff0000'; shape.backgroundColor = '#ff0000';
  }, 'LEGEND_OWNER_STYLE_CHANGED');
  await rejectSaveAndLoad(fixture, scene => {
    for (const part of scene.elements.filter(element => element.customData?.locusMap?.kind === 'node'
      && element.customData.locusMap.semanticId === 'files' && ['card-outline', 'card-cap'].includes(element.customData.locusMap.role))) {
      part.strokeColor = '#ff0000'; part.backgroundColor = '#ff0000';
    }
  }, 'LEGEND_OWNER_STYLE_CHANGED');
  const editorial = await prepared('diagram-source-editorial-grid.map.json');
  await rejectSaveAndLoad(editorial, scene => {
    const relationId = editorial.projection.page.legend.items.find(item => item.sample.relation).sample.relation;
    const arrow = scene.elements.find(element => element.customData?.locusMap?.kind === 'edge'
      && element.customData.locusMap.semanticId === relationId && element.customData.locusMap.role === 'arrow');
    arrow.strokeStyle = 'dotted'; arrow.strokeColor = '#ff0000';
  }, 'LEGEND_OWNER_STYLE_CHANGED');
  await rejectSaveAndLoad(editorial, scene => { legendSample(scene).points = [[42, 0], [0, 0]]; }, 'LEGEND_SAMPLE_CHANGED');
  await rejectSaveAndLoad(editorial, scene => {
    Object.assign(legendSample(scene), { points: [[0, 0], [0, 0]], width: 0, height: 0 });
  }, 'LEGEND_SAMPLE_CHANGED');
  await rejectSaveAndLoad(editorial, scene => {
    const sample = scene.elements.find(element => element.customData?.locusMap?.role === 'legend-sample' && element.type === 'arrow');
    const cover = structuredClone(scene.elements.find(element => element.customData?.locusMap?.kind === 'node'
      && element.customData.locusMap.role === 'shape'));
    Object.assign(cover, { id: 'annotation:arrow-sample-stroke', type: 'line', x: sample.x, y: sample.y,
      width: sample.width, height: sample.height, angle: 0, points: structuredClone(sample.points),
      strokeWidth: Math.max(8, sample.strokeWidth * 4), strokeColor: '#ffffff', backgroundColor: 'transparent', opacity: 100,
      fillStyle: 'solid', strokeStyle: 'solid', roughness: 0, groupIds: [], boundElements: null, roundness: null });
    delete cover.customData; scene.elements.push(cover);
  }, 'PAGE_PART_HIDDEN');
});

test('legacy area scenes retain their original unmapped area contract', async () => {
  const model = parseAndValidate(syntheticModel());
  const chain = composeDslChain(model, { question: 'How is input processed?', root: {
    id: 'overview', title: 'Overview', question: 'Who handles input?', nodeIds: model.nodes.map(node => node.id), maxNodes: 4,
    arrange: ({ nodes, layout }) => layout.area({ id: 'whole', title: 'Processing boundary' }, layout.row(nodes, { gap: 300 })),
  } });
  const projection = projectedModel(model, chain.views[0]), scene = sceneFor(projection);
  assert(scene.elements.filter(element => element.id.startsWith('lm:area:')).every(element => element.customData?.locusMap === undefined));
  const changed = structuredClone(scene.elements),
    changedLabel = changed.find(element => element.customData?.locusMap?.kind === 'edge'
      && element.customData.locusMap.role === 'label');
  changedLabel.x += 12;
  for (const element of changed.filter(item => item.id.startsWith('lm:area:'))) element.angle = 0.2;
  assert.equal(admitDiagramRepairGeometry(projection, scene.elements, changed), true,
    'Legacy areas retain their finite rotation while label repair remains admitted.');
  const saved = await saveChainBundle({ model, chain, scenes: { overview: scene } });
  const reopened = await loadChainBundle(saved);
  assert.equal(inspectSavedSemanticScene(projectedModel(reopened.model, reopened.chain.views[0]), reopened.scenes.overview).valid, true);
  const escapedTitle = structuredClone(scene);
  escapedTitle.elements.find(element => element.id === 'lm:area:overview:whole:title').x += 2_000;
  assert(inspectAreaLayout(projection, escapedTitle.elements).some(item => item.code === 'AREA_MEMBER_OUTSIDE'));
});

test('auto page geometry does not move when an unrelated card moves', async () => {
  const source = JSON.parse(await readFile(new URL('../fixtures/authoring/diagram-source-auto-lr.map.json', import.meta.url), 'utf8'));
  source.page = { legend: false, notes: [{ id: 'bottom', text: 'Bottom note' }] };
  const { model, chain } = compileDiagramSource(validateDiagramSource({...source, layout: {...source.layout, routing: source.layout.routing ?? 'orthogonal'}}));
  const projection = projectedModel(model, chain.views[0]);
  const fixture = { model, chain, projection, viewId: chain.rootViewId, scene: sceneFor(projection) };
  const moved = structuredClone(fixture.scene);
  for (const element of moved.elements) if (element.customData?.locusMap?.kind === 'node'
    && element.customData.locusMap.semanticId === 'store') { element.x += 1_000; element.y += 20; }
  const saved = await saveChainBundle({ model: fixture.model, chain: fixture.chain,
    scenes: { [fixture.viewId]: moved }, baselineScenes: { [fixture.viewId]: fixture.scene } });
  const reopened = await loadChainBundle(saved);
  assert.equal(inspectSavedSemanticScene(projectedModel(reopened.model, reopened.chain.views[0]), reopened.scenes[fixture.viewId]).valid, true);
});

test('whole-page translation remains portable after an unrelated automatic card move', async () => {
  const source = JSON.parse(await readFile(new URL('../fixtures/authoring/diagram-source-auto-lr.map.json', import.meta.url), 'utf8'));
  source.page = { legend: false, notes: [{ id: 'below-store', text: 'Below store note', below: 'store' }] };
  const fixture = preparedSource(source);
  const bundle = await createChainBundle({ model: fixture.model, chain: fixture.chain,
    scenes: { [fixture.viewId]: fixture.scene } });
  const movedCard = structuredClone(bundle.scenes[fixture.viewId]);
  for (const element of movedCard.elements.filter(item => item.customData?.locusMap?.kind === 'node'
    && item.customData.locusMap.semanticId === 'worker')) { element.x -= 1_000; element.y += 20; }
  const firstSave = await saveChainBundle({ model: bundle.model, chain: bundle.chain,
    scenes: { [fixture.viewId]: movedCard }, baselineScenes: bundle.scenes });
  const firstReopen = await loadChainBundle(firstSave), projection = projectedModel(firstReopen.model, firstReopen.chain.views[0]);
  const movedPage = structuredClone(firstReopen.scenes[fixture.viewId]);
  for (const element of movedPage.elements.filter(item => item.groupIds?.includes(pageGroupId(projection)))) {
    element.x += 18; element.y += 12;
  }
  assert.equal(inspectSavedSemanticScene(projection, movedPage, { baselineScene: firstReopen.scenes[fixture.viewId] }).valid, true);
  const secondSave = await saveChainBundle({ model: firstReopen.model, chain: firstReopen.chain,
    scenes: { [fixture.viewId]: movedPage }, baselineScenes: firstReopen.scenes });
  const secondReopen = await loadChainBundle(secondSave);
  const movedNote = movedPage.elements.find(element => element.customData?.locusMap?.semanticId === 'note:below-store');
  const movedTitle = movedPage.elements.find(element => element.customData?.locusMap?.role === 'title');
  assert.deepEqual(secondReopen.chain.views[0].page.notes[0].groupOffset,
    { dx: movedNote.x - movedTitle.x, dy: movedNote.y - movedTitle.y });
});

test('first whole-page translation onto a card is refused before save publishes an unreadable offset', async () => {
  const source = JSON.parse(await readFile(new URL('../fixtures/authoring/diagram-source-auto-lr.map.json', import.meta.url), 'utf8'));
  source.page = { legend: false, notes: [{ id: 'below-store', text: 'Below store note', below: 'store' }] };
  const fixture = preparedSource(source);
  assert.equal(fixture.chain.views[0].page.notes[0].groupOffset, undefined);
  const moved = structuredClone(fixture.scene);
  const note = moved.elements.find(element => element.customData?.locusMap?.semanticId === 'note:below-store');
  const api = moved.elements.find(element => element.customData?.locusMap?.kind === 'node'
    && element.customData.locusMap.semanticId === 'api' && element.customData.locusMap.role === 'shape');
  const dx = api.x + 16 - note.x, dy = api.y + 55 - note.y;
  for (const element of moved.elements.filter(item => item.groupIds?.includes(pageGroupId(fixture.projection)))) {
    element.x += dx; element.y += dy;
  }

  const live = inspectSavedSemanticScene(fixture.projection, moved, { baselineScene: fixture.scene });
  assert.equal(live.valid, false);
  assert(live.diagnostics.some(item => item.code === 'PAGE_GRAPH_COLLISION' && item.path.includes(note.id)));
  await assert.rejects(saveChainBundle({ model: fixture.model, chain: fixture.chain,
    scenes: { [fixture.viewId]: moved }, baselineScenes: { [fixture.viewId]: fixture.scene } }), has('PAGE_GRAPH_COLLISION'));
});

test('coordinated protected geometry metadata edits do not authorize individual movement', async () => {
  const fixture = await prepared('diagram-source-editorial-grid.map.json');
  for (const role of ['question', 'note', 'footer']) await rejectSaveAndLoad(fixture, scene => {
    const element = scene.elements.find(candidate => candidate.customData?.locusMap?.role === role);
    element.x += 50; element.customData.locusMapGroupGeometry.dx += 50;
  }, 'PAGE_PART_POSITION_CHANGED');
  await rejectSaveAndLoad(fixture, scene => {
    for (const element of scene.elements.filter(candidate => ['legend-title', 'legend-sample', 'legend-label', 'footer']
      .includes(candidate.customData?.locusMap?.role))) {
      element.y += 50; element.customData.locusMapGroupGeometry.dy += 50;
    }
  }, 'PAGE_PART_POSITION_CHANGED');

  const belowSource = JSON.parse(await readFile(new URL('../fixtures/authoring/diagram-source-auto-lr.map.json', import.meta.url), 'utf8'));
  belowSource.page = { legend: false, notes: [{ id: 'below-store', text: 'Below store note', below: 'store' }] };
  const belowFixture = preparedSource(belowSource);
  const belowNote = belowFixture.scene.elements.find(candidate => candidate.customData?.locusMap?.semanticId === 'note:below-store');
  const store = belowFixture.scene.elements.find(candidate => candidate.customData?.locusMap?.semanticId === 'store'
    && candidate.customData.locusMap.role === 'shape');
  assert.equal(belowNote.y, store.y + store.height + 12);
  await rejectSaveAndLoad(belowFixture, scene => {
    const element = scene.elements.find(candidate => candidate.customData?.locusMap?.semanticId === 'note:below-store');
    element.y += 50; element.customData.locusMapGroupGeometry.dy += 50;
  }, 'PAGE_PART_POSITION_CHANGED');
  const belowBundle = await createChainBundle({ model: belowFixture.model, chain: belowFixture.chain,
    scenes: { [belowFixture.viewId]: belowFixture.scene } });
  const belowLoaded = await loadChainBundle(canonicalJson(belowBundle));
  const movedPage = structuredClone(belowLoaded.scenes[belowFixture.viewId]);
  const originalNote = movedPage.elements.find(candidate => candidate.customData?.locusMap?.semanticId === 'note:below-store');
  const originalPosition = [originalNote.x, originalNote.y];
  for (const element of movedPage.elements.filter(candidate => candidate.groupIds?.includes(pageGroupId(belowFixture.projection)))) {
    element.x += 18; element.y += 12;
  }
  const translatedNote = movedPage.elements.find(candidate => candidate.id === originalNote.id);
  assert.deepEqual([translatedNote.x, translatedNote.y], [originalPosition[0] + 18, originalPosition[1] + 12]);
  assert.equal(inspectSavedSemanticScene(belowFixture.projection, movedPage, { baselineScene: belowLoaded.scenes[belowFixture.viewId] }).valid, true);
  const movedSaved = await saveChainBundle({ model: belowLoaded.model, chain: belowLoaded.chain,
    scenes: { [belowFixture.viewId]: movedPage }, baselineScenes: { [belowFixture.viewId]: belowLoaded.scenes[belowFixture.viewId] } });
  const movedReopened = await loadChainBundle(movedSaved);
  const reopenedNote = movedReopened.scenes[belowFixture.viewId].elements.find(candidate => candidate.id === originalNote.id);
  assert.deepEqual([reopenedNote.x, reopenedNote.y], [translatedNote.x, translatedNote.y]);

  const areaSource = JSON.parse(await readFile(new URL('../fixtures/authoring/diagram-source-auto-branching-area.map.json', import.meta.url), 'utf8'));
  areaSource.page = { legend: false, notes: [{ id: 'core-note', text: 'Core note', area: 'core' }] };
  await rejectSaveAndLoad(preparedSource(areaSource), scene => {
    const element = scene.elements.find(candidate => candidate.customData?.locusMap?.semanticId === 'note:core-note');
    element.y += 50; element.customData.locusMapGroupGeometry.dy += 50;
  }, 'PAGE_PART_POSITION_CHANGED');

  const combinedSource = structuredClone(areaSource);
  combinedSource.page.notes = [{ id: 'core-below', text: 'Core store note', area: 'core', below: 'store' }];
  const combinedFixture = preparedSource(combinedSource);
  assert.equal(inspectSavedSemanticScene(combinedFixture.projection, combinedFixture.scene).valid, true);
  const combinedNote = combinedFixture.scene.elements.find(candidate => candidate.customData?.locusMap?.semanticId === 'note:core-below');
  const combinedStore = combinedFixture.scene.elements.find(candidate => candidate.customData?.locusMap?.semanticId === 'store'
    && candidate.customData.locusMap.role === 'shape');
  assert.equal(combinedNote.y, combinedStore.y + combinedStore.height + 12);
  const combinedBundle = await createChainBundle({ model: combinedFixture.model, chain: combinedFixture.chain,
    scenes: { [combinedFixture.viewId]: combinedFixture.scene } });
  const combinedLoaded = await loadChainBundle(canonicalJson(combinedBundle));
  const movedArea = structuredClone(combinedLoaded.scenes[combinedFixture.viewId]);
  const areaShape = movedArea.elements.find(element => element.customData?.locusMap?.role === 'area-shape');
  for (const element of movedArea.elements.filter(candidate => candidate.groupIds?.includes(areaShape.groupIds[0]))) {
    element.x += 17; element.y += 9;
  }
  assert.equal(inspectSavedSemanticScene(projectedModel(combinedLoaded.model, combinedLoaded.chain.views[0]), movedArea,
    { baselineScene: combinedLoaded.scenes[combinedFixture.viewId] }).valid, true);
  const movedAreaSaved = await saveChainBundle({ model: combinedLoaded.model, chain: combinedLoaded.chain,
    scenes: { [combinedFixture.viewId]: movedArea }, baselineScenes: { [combinedFixture.viewId]: combinedLoaded.scenes[combinedFixture.viewId] } });
  const movedAreaReopened = await loadChainBundle(movedAreaSaved);
  const movedAreaNote = movedArea.elements.find(element => element.id === combinedNote.id);
  const reopenedAreaNote = movedAreaReopened.scenes[combinedFixture.viewId].elements.find(element => element.id === combinedNote.id);
  assert.deepEqual([reopenedAreaNote.x, reopenedAreaNote.y], [movedAreaNote.x, movedAreaNote.y]);
});

test('editable geometry catalogs cannot authorize hidden legend copy or a detached auto below-note', async () => {
  const legendFixture = await prepared('diagram-source-auto-lr.map.json');
  const legendBundle = structuredClone(await createChainBundle({ model: legendFixture.model, chain: legendFixture.chain,
    scenes: { [legendFixture.viewId]: legendFixture.scene } }));
  const legendView = legendBundle.chain.views.find(view => view.id === legendFixture.viewId);
  const legendScene = legendBundle.scenes[legendFixture.viewId];
  const label = legendScene.elements.find(element => element.customData?.locusMap?.role === 'legend-label');
  label.height = 0;
  label.customData.locusMapGroupGeometry.height = 0;
  legendView.page.geometry.parts[label.id].height = 0;
  const cover = structuredClone(legendScene.elements.find(element => element.customData?.locusMap?.kind === 'node'
    && element.customData.locusMap.role === 'shape'));
  Object.assign(cover, { id: 'catalog-tamper-cover', x: label.x - 2, y: label.y - 2, width: label.width + 4,
    height: 30, angle: 0, opacity: 100, groupIds: [], boundElements: null, backgroundColor: '#ffffff', strokeColor: '#ffffff' });
  delete cover.customData;
  legendScene.elements.push(cover);
  legendBundle.manifest.chain.sha256 = await jsonHash(legendBundle.chain);
  legendBundle.manifest.scenes.find(item => item.viewId === legendFixture.viewId).sha256 = await jsonHash(legendScene);
  await assert.rejects(loadChainBundle(canonicalJson(legendBundle)), has('PAGE_PART_POSITION_CHANGED'));

  const belowSource = JSON.parse(await readFile(new URL('../fixtures/authoring/diagram-source-auto-lr.map.json', import.meta.url), 'utf8'));
  belowSource.page = { legend: false, notes: [{ id: 'below-store', text: 'Below store note', below: 'store' }] };
  const belowFixture = preparedSource(belowSource);
  const belowBundle = structuredClone(await createChainBundle({ model: belowFixture.model, chain: belowFixture.chain,
    scenes: { [belowFixture.viewId]: belowFixture.scene } }));
  const belowView = belowBundle.chain.views.find(view => view.id === belowFixture.viewId);
  const note = belowBundle.scenes[belowFixture.viewId].elements
    .find(element => element.customData?.locusMap?.semanticId === 'note:below-store');
  note.y += 500;
  note.customData.locusMapGroupGeometry.dy += 500;
  belowView.page.geometry.parts[note.id].dy += 500;
  belowBundle.manifest.chain.sha256 = await jsonHash(belowBundle.chain);
  belowBundle.manifest.scenes.find(item => item.viewId === belowFixture.viewId).sha256 = await jsonHash(belowBundle.scenes[belowFixture.viewId]);
  await assert.rejects(loadChainBundle(canonicalJson(belowBundle)), has('PAGE_PART_POSITION_CHANGED'));

  const refuseForgedOffset = async ({ width, overStore = false, cover = false }, expectedCodes) => {
    const forged = structuredClone(await createChainBundle({ model: belowFixture.model, chain: belowFixture.chain,
      scenes: { [belowFixture.viewId]: belowFixture.scene } }));
    const view = forged.chain.views.find(candidate => candidate.id === belowFixture.viewId);
    const scene = forged.scenes[belowFixture.viewId], forgedNote = scene.elements
      .find(element => element.customData?.locusMap?.semanticId === 'note:below-store');
    const title = scene.elements.find(element => element.customData?.locusMap?.role === 'title');
    const owner = scene.elements.find(element => element.customData?.locusMap?.semanticId === 'store'
      && element.customData.locusMap.role === 'shape');
    if (overStore) { forgedNote.x = owner.x + 16; forgedNote.y = owner.y + 55; }
    forgedNote.width = width;
    forgedNote.customData.locusMapGroupGeometry = { version: 1, dx: forgedNote.x - title.x, dy: forgedNote.y - title.y,
      width: forgedNote.width, height: forgedNote.height };
    const sourceNote = view.page.notes.find(candidate => candidate.id === 'below-store');
    sourceNote.groupOffset = { dx: forgedNote.x - title.x, dy: forgedNote.y - title.y };
    view.page.geometry.parts[forgedNote.id] = { dx: forgedNote.x - title.x, dy: forgedNote.y - title.y,
      width: forgedNote.width, height: forgedNote.height };
    if (cover) {
      const shape = structuredClone(owner);
      Object.assign(shape, { id: 'forged-offset-cover', x: forgedNote.x - 2, y: forgedNote.y - 2,
        width: forgedNote.width + 4, height: 30, groupIds: [], boundElements: null,
        backgroundColor: '#ffffff', strokeColor: '#ffffff', fillStyle: 'solid', opacity: 100 });
      delete shape.customData; scene.elements.push(shape);
    }
    forged.manifest.chain.sha256 = await jsonHash(forged.chain);
    forged.manifest.scenes.find(item => item.viewId === belowFixture.viewId).sha256 = await jsonHash(scene);
    const rejects = error => error?.code === 'SEMANTIC_DRIFT'
      && expectedCodes.every(code => error.diagnostics?.some(item => item.code === code));
    await assert.rejects(saveChainBundle({ model: forged.model, chain: forged.chain, scenes: forged.scenes }), rejects);
    await assert.rejects(loadChainBundle(canonicalJson(forged)), rejects);
  };
  await refuseForgedOffset({ width: 1, cover: true }, ['PAGE_PART_POSITION_CHANGED', 'PAGE_PART_HIDDEN']);
  await refuseForgedOffset({ width: belowFixture.scene.elements.find(element => element.customData?.locusMap?.semanticId === 'store'
    && element.customData.locusMap.role === 'shape').width, overStore: true }, ['PAGE_GRAPH_COLLISION']);

  const headerSource = JSON.parse(await readFile(new URL('../fixtures/authoring/diagram-source-auto-lr.map.json', import.meta.url), 'utf8'));
  headerSource.page = { legend: false };
  const headerFixture = preparedSource(headerSource);
  const headerBundle = structuredClone(await createChainBundle({ model: headerFixture.model, chain: headerFixture.chain,
    scenes: { [headerFixture.viewId]: headerFixture.scene } }));
  const headerView = headerBundle.chain.views.find(view => view.id === headerFixture.viewId);
  const headerScene = headerBundle.scenes[headerFixture.viewId];
  for (const element of headerScene.elements.filter(item => ['title', 'question'].includes(item.customData?.locusMap?.role))) {
    element.width = 1;
    element.customData.locusMapGroupGeometry.width = 1;
    headerView.page.geometry.parts[element.id].width = 1;
  }
  headerBundle.manifest.chain.sha256 = await jsonHash(headerBundle.chain);
  headerBundle.manifest.scenes.find(item => item.viewId === headerFixture.viewId).sha256 = await jsonHash(headerScene);
  await assert.rejects(loadChainBundle(canonicalJson(headerBundle)), has('PAGE_PART_POSITION_CHANGED'));

  const areaSource = JSON.parse(await readFile(new URL('../fixtures/authoring/diagram-source-auto-branching-area.map.json', import.meta.url), 'utf8'));
  const areaFixture = preparedSource(areaSource);
  const areaBundle = structuredClone(await createChainBundle({ model: areaFixture.model, chain: areaFixture.chain,
    scenes: { [areaFixture.viewId]: areaFixture.scene } }));
  const areaView = areaBundle.chain.views.find(view => view.id === areaFixture.viewId);
  const areaScene = areaBundle.scenes[areaFixture.viewId];
  const areaShape = areaScene.elements.find(element => element.customData?.locusMap?.role === 'area-shape');
  const areaGroup = areaShape.groupIds[0];
  for (const element of areaScene.elements.filter(item => item.id === areaShape.id
    || item.type === 'text' && item.groupIds?.includes(areaGroup))) {
    element.width += 100;
    element.customData.locusMapGroupGeometry.width += 100;
    areaView.page.geometry.parts[element.id].width += 100;
  }
  areaBundle.manifest.chain.sha256 = await jsonHash(areaBundle.chain);
  areaBundle.manifest.scenes.find(item => item.viewId === areaFixture.viewId).sha256 = await jsonHash(areaScene);
  const reopenedArea = await loadChainBundle(canonicalJson(areaBundle));
  assert.deepEqual(reopenedArea.scenes[areaFixture.viewId].elements, areaScene.elements);
  await assert.rejects(saveChainBundle({ model: areaFixture.model, chain: areaFixture.chain,
    scenes: { [areaFixture.viewId]: areaScene }, baselineScenes: { [areaFixture.viewId]: areaFixture.scene } }),
    has('PAGE_PART_POSITION_CHANGED'));
  for (const [index, mutate] of [
    bundle => {
      const parts = bundle.chain.views.find(view => view.id === areaFixture.viewId).page.geometry.parts;
      for (const element of bundle.scenes[areaFixture.viewId].elements.filter(item => item.id === areaShape.id
        || item.type === 'text' && item.groupIds?.includes(areaGroup))) {
        element.width = element.id === areaShape.id ? 207 : 159;
        element.customData.locusMapGroupGeometry.width = element.width;
        parts[element.id].width = element.width;
      }
    },
    bundle => { bundle.scenes[areaFixture.viewId].elements.find(item => item.id === areaShape.id).width += 10; },
  ].entries()) {
    const bad = structuredClone(areaBundle); mutate(bad);
    bad.manifest.chain.sha256 = await jsonHash(bad.chain);
    bad.manifest.scenes.find(item => item.viewId === areaFixture.viewId).sha256 = await jsonHash(bad.scenes[areaFixture.viewId]);
    await assert.rejects(loadChainBundle(canonicalJson(bad)), error => has('PAGE_PART_POSITION_CHANGED')(error)
      && (index !== 0 || error.diagnostics.some(row => row.message.includes('must fit its canonical header'))));
  }
});

test('C4 grid checks disclose area route escapes, extreme detours and label-boundary clearance', async () => {
  const fixture = await prepared('diagram-source-c4-grid.map.json');
  const detour = fixture.scene.elements.find(element => element.id === 'lm:edge:sender-budget:arrow');
  const first = detour.points[0], last = detour.points.at(-1), outside = Math.max(first[0], last[0]) + 4000;
  detour.points = [first, [outside, first[1]], [outside, last[1]], last];
  const diagnostics = inspectAreaLayout(fixture.projection, fixture.scene.elements);
  assert(diagnostics.some(item => item.code === 'AREA_ROUTE_OUTSIDE' && item.ids.includes('sender-budget')));
  assert(diagnostics.some(item => item.code === 'EDGE_ROUTE_DETOUR' && item.ids.includes('sender-budget') && item.value > 14));
  assert.equal(diagnostics.some(item => item.code === 'AREA_LABEL_BOUNDARY' && item.ids.some(id => id.includes('weather-station:label'))), false);

  const source = JSON.parse(await readFile(new URL('../fixtures/authoring/diagram-source-c4-grid.map.json', import.meta.url), 'utf8'));
  source.relations.find(relation => relation.id === 'weather-station').labelPosition = { at: 0.5, side: 'right', gap: 8 };
  const authored = preparedSource(source);
  assert(inspectAreaLayout(authored.projection, authored.scene.elements)
    .some(item => item.code === 'AREA_LABEL_BOUNDARY' && item.ids.some(id => id.includes('weather-station:label'))));
});

test('nested parent areas accept child members and declared legends report omitted treatments', async () => {
  const fixture = await prepared('diagram-source-editorial-grid.map.json');
  const child = fixture.projection.layout.areas[0];
  fixture.projection.layout.areas = [
    { id: 'outer', title: 'Outer', nodeIds: [], style: 'outline' },
    { ...child, parentId: 'outer' },
  ];
  const scene = sceneFor(fixture.projection);
  assert.equal(inspectAreaLayout(fixture.projection, scene.elements).some(item =>
    item.code === 'AREA_NONMEMBER_INSIDE' && item.ids?.[0] === 'outer' && child.nodeIds.includes(item.ids?.[1])), false);
  assert(legendStyleDiagnostics(fixture.projection).some(item => item.code === 'LEGEND_STYLE_MISSING'));
});

test('page collision checks use painted segments rather than an arrow bounding box', async () => {
  const fixture = await prepared('diagram-source-editorial-grid.map.json');
  const title = fixture.scene.elements.find(element => element.id === pageRoleElementId(fixture.projection, 'title'));
  const left = title.x - 4, top = title.y - 4;
  const arrow = {
    id: 'diagonal-near-title', type: 'arrow', x: left - 10, y: top + 10, width: 20, height: 20,
    points: [[0, 0], [20, -20]], angle: 0, isDeleted: false,
    customData: { locusMap: { kind: 'edge', role: 'arrow', semanticId: fixture.projection.edges[0].id } },
  };
  assert.deepEqual(inspectPageLayout(fixture.projection, [title, arrow]), []);
});

test('grid area header collision emits actionable minimum vertical gap hint without duplicating or leaking to non-grid/opacity/contrast', async () => {
  const makeGridCollision = (gapY, areas) => preparedSource({
    schemaVersion: 1,
    id: 'grid-area-collision',
    profile: 'editorial-v1',
    title: 'Grid Area Collision',
    accent: 'bottom_card',
    nodes: [
      { id: 'top_card', label: 'Top Card', body: 'Row 0 card' },
      { id: 'bottom_card', label: 'Bottom Card', body: 'Row 1 card' },
    ],
    relations: [{ id: 'r1', from: 'top_card', to: 'bottom_card', kind: 'data' }],
    areas,
    layout: {
      mode: 'grid',
      routing: 'orthogonal',
      gap: [48, gapY],
      cells: { top_card: [0, 0], bottom_card: [1, 0] },
    },
  });

  const shiftSavedLowerRow = (fixture, targetGapY, anchorElementId = 'lm:node:bottom_card:shape') => {
    const scene = structuredClone(fixture.scene);
    const topShape = scene.elements.find(element => element.id === 'lm:node:top_card:shape');
    const anchor = scene.elements.find(element => element.id === anchorElementId);
    const deltaY = (topShape.y + topShape.height + targetGapY) - anchor.y;
    for (const element of scene.elements) {
      const mapping = element.customData?.locusMap;
      if (mapping?.semanticId === 'bottom_card' || mapping?.semanticId === 'area_lower' || mapping?.semanticId === 'note:n1'
        || element.id === anchorElementId || element.id.includes(':area_lower:')) {
        element.y += deltaY;
      }
    }
    return scene;
  };

  // 1. Single lower area overlapped by a node in the row above (saved/unwidened scene; fresh Draw 0.5+ widens rows automatically).
  const singleArea = [{ id: 'area_lower', title: 'Lower Area', nodes: ['bottom_card'] }];
  const single = makeGridCollision(24, singleArea);
  assert.equal(inspectSavedSemanticScene(single.projection, single.scene).valid, true);
  const singleCollidingScene = shiftSavedLowerRow(single, 24);
  const singleCheck = inspectSavedSemanticScene(single.projection, singleCollidingScene);
  assert.equal(singleCheck.valid, false);
  const singleHidden = singleCheck.diagnostics.filter(item => item.code === 'PAGE_PART_HIDDEN');
  const singleHints = singleHidden.filter(item => item.message.includes('layout.grid.gap[1]'));
  assert.equal(singleHints.length, 1, 'should emit the grid gap hint once per overlapped element');
  assert.match(
    singleHints[0].message,
    /Protected page role area-title is fully painted behind opaque shape lm:node:top_card:shape\. \(grid row collision above area "area_lower": increase layout\.grid\.gap\[1\] to at least (\d+) px, or separate the areas across rows\)/,
  );
  const singleMinGap = Number(singleHints[0].message.match(/at least (\d+) px/)[1]);
  assert(singleMinGap > 24);
  const singleFixed = makeGridCollision(singleMinGap, singleArea);
  assert.equal(inspectSavedSemanticScene(singleFixed.projection, singleFixed.scene).valid, true);

  // 2. Stacked upper + lower areas include upper area bottom padding in the suggested gap.
  const stackedAreas = [
    { id: 'area_upper', title: 'Upper Area', nodes: ['top_card'] },
    { id: 'area_lower', title: 'Lower Area', nodes: ['bottom_card'] },
  ];
  const stacked = makeGridCollision(24, stackedAreas);
  assert.equal(inspectSavedSemanticScene(stacked.projection, stacked.scene).valid, true);
  const stackedCheck = inspectSavedSemanticScene(stacked.projection, shiftSavedLowerRow(stacked, 24));
  assert.equal(stackedCheck.valid, false);
  const stackedHints = stackedCheck.diagnostics.filter(
    item => item.code === 'PAGE_PART_HIDDEN' && item.message.includes('layout.grid.gap[1]'),
  );
  assert.equal(stackedHints.length, 1);
  const stackedMinGap = Number(stackedHints[0].message.match(/at least (\d+) px/)[1]);
  assert(stackedMinGap > singleMinGap, 'upper area bottom padding increases required minimum gap');
  const stackedFixed = makeGridCollision(stackedMinGap, stackedAreas);
  assert.equal(inspectSavedSemanticScene(stackedFixed.projection, stackedFixed.scene).valid, true);

  // 3. Opacity and contrast PAGE_PART_HIDDEN errors on a grid area header never include the pixel-gap hint.
  const opacityScene = structuredClone(singleFixed.scene);
  opacityScene.elements.find(element => element.customData?.locusMap?.role === 'area-title').opacity = 0;
  const opacityCheck = inspectSavedSemanticScene(singleFixed.projection, opacityScene);
  const opacityErrors = opacityCheck.diagnostics.filter(item => item.code === 'PAGE_PART_HIDDEN');
  assert(opacityErrors.some(item => item.message === 'Protected page role area-title must remain effectively visible.'));
  assert.equal(opacityErrors.some(item => item.message.includes('layout.grid.gap[1]')), false);

  const contrastScene = structuredClone(singleFixed.scene);
  const areaShape = contrastScene.elements.find(element => element.customData?.locusMap?.role === 'area-shape');
  const areaTitle = contrastScene.elements.find(element => element.customData?.locusMap?.role === 'area-title');
  areaTitle.strokeColor = areaShape.backgroundColor;
  const contrastCheck = inspectSavedSemanticScene(singleFixed.projection, contrastScene);
  const contrastErrors = contrastCheck.diagnostics.filter(item => item.code === 'PAGE_PART_HIDDEN');
  assert(contrastErrors.some(item => item.message === 'Protected page role area-title must visibly contrast with its painted background.'));
  assert.equal(contrastErrors.some(item => item.message.includes('layout.grid.gap[1]')), false);

  // 4. Non-grid (auto) layout area header overlap keeps the clean existing message without a grid gap hint.
  const autoFixture = preparedSource({
    schemaVersion: 1,
    id: 'auto-area-collision',
    profile: 'editorial-v1',
    title: 'Auto Area Collision',
    accent: 'bottom_card',
    nodes: [
      { id: 'top_card', label: 'Top Card', body: 'Card A' },
      { id: 'bottom_card', label: 'Bottom Card', body: 'Card B' },
    ],
    relations: [{ id: 'r1', from: 'top_card', to: 'bottom_card', kind: 'data' }],
    areas: [{ id: 'area_lower', title: 'Lower Area', nodes: ['bottom_card'] }],
    layout: { mode: 'auto', routing: 'orthogonal' },
  });
  const autoScene = structuredClone(autoFixture.scene);
  const autoAreaTitle = autoScene.elements.find(element => element.customData?.locusMap?.role === 'area-title');
  const autoTopShape = autoScene.elements.find(element => element.id === 'lm:node:top_card:shape');
  autoTopShape.x = autoAreaTitle.x - 4;
  autoTopShape.y = autoAreaTitle.y - 4;
  const autoCheck = inspectSavedSemanticScene(autoFixture.projection, autoScene);
  const autoHidden = autoCheck.diagnostics.filter(item => item.code === 'PAGE_PART_HIDDEN');
  assert(autoHidden.some(item => item.message === 'Protected page role area-title is fully painted behind opaque shape lm:node:top_card:shape.'));
  assert.equal(autoHidden.some(item => item.message.includes('layout.grid.gap[1]')), false);

  // 5. Missing lower area shape omits numeric gap target and gives only separation guidance.
  const missingShapeScene = structuredClone(singleCollidingScene);
  missingShapeScene.elements.find(element => element.customData?.locusMap?.role === 'area-shape').isDeleted = true;
  const missingShapeCheck = inspectSavedSemanticScene(single.projection, missingShapeScene);
  const missingShapeHints = missingShapeCheck.diagnostics.filter(
    item => item.code === 'PAGE_PART_HIDDEN' && item.message.includes('separate the areas across rows'),
  );
  assert.equal(missingShapeHints.length, 1);
  assert.equal(missingShapeHints[0].message.includes('layout.grid.gap[1]'), false);

  // 6. Required gap exceeding the 240 px schema limit never suggests an invalid gap number.
  const capped = makeGridCollision(240, singleArea);
  const cappedScene = structuredClone(capped.scene);
  const cappedTitle = cappedScene.elements.find(element => element.customData?.locusMap?.role === 'area-title');
  const cappedShape = cappedScene.elements.find(element => element.customData?.locusMap?.role === 'area-shape');
  const cappedTop = cappedScene.elements.find(element => element.id === 'lm:node:top_card:shape');
  cappedTitle.y = cappedTop.y + cappedTop.height - 10;
  cappedShape.y = cappedTitle.y - 14;
  const cappedCheck = inspectSavedSemanticScene(capped.projection, cappedScene);
  const cappedHints = cappedCheck.diagnostics.filter(
    item => item.code === 'PAGE_PART_HIDDEN' && item.message.includes('240 px grid limit'),
  );
  assert.equal(cappedHints.length, 1);
  assert.equal(cappedHints[0].message.includes('layout.grid.gap[1]'), false);

  // 7. Upper area spanning rows 0..1 above row-2 area uses (areaMinRow - upperMaxRow) rather than coverCell[0].
  const multiRowUpper = preparedSource({
    schemaVersion: 1,
    id: 'multi-row-upper-area',
    profile: 'editorial-v1',
    title: 'Multi-Row Upper Area',
    accent: 'bottom_card',
    nodes: [
      { id: 'r0_card', label: 'Row 0 Card', body: 'Top' },
      { id: 'r1_card', label: 'Row 1 Card', body: 'Middle' },
      { id: 'bottom_card', label: 'Row 2 Card', body: 'Bottom' },
    ],
    relations: [
      { id: 'r1', from: 'r0_card', to: 'r1_card', kind: 'data' },
      { id: 'r2', from: 'r1_card', to: 'bottom_card', kind: 'data' },
    ],
    areas: [
      { id: 'area_upper', title: 'Upper Area', nodes: ['r0_card', 'r1_card'] },
      { id: 'area_lower', title: 'Lower Area', subtitle: 'Row 2 header', nodes: ['bottom_card'] },
    ],
    layout: {
      mode: 'grid',
      routing: 'orthogonal',
      gap: [48, 24],
      cells: { r0_card: [0, 0], r1_card: [1, 0], bottom_card: [2, 0] },
    },
  });
  const multiScene = structuredClone(multiRowUpper.scene);
  const multiLowerTitle = multiScene.elements.find(element => element.id === 'lm:area:multi-row-upper-area:area_lower:title');
  const multiLowerShape = multiScene.elements.find(element => element.id === 'lm:area:multi-row-upper-area:area_lower:shape');
  const multiUpperShape = multiScene.elements.find(element => element.id === 'lm:area:multi-row-upper-area:area_upper:shape');
  const multiR0 = multiScene.elements.find(element => element.id === 'lm:node:r0_card:shape');
  // Simulate cover by row-0 shape while upper area extends through row 1.
  multiR0.height = (multiLowerTitle.y + 8) - multiR0.y;
  const multiCheck = inspectSavedSemanticScene(multiRowUpper.projection, multiScene);
  const multiHint = multiCheck.diagnostics.find(
    item => item.code === 'PAGE_PART_HIDDEN' && item.message.includes('layout.grid.gap[1]'),
  );
  assert(multiHint);
  const expectedByUpperRow = Math.ceil(24 + (multiUpperShape.y + multiUpperShape.height - multiLowerShape.y) / 1);
  const suggestedMultiGap = Number(multiHint.message.match(/at least (\d+) px/)[1]);
  assert(suggestedMultiGap >= expectedByUpperRow, `expected >= ${expectedByUpperRow}, got ${suggestedMultiGap}`);

  // 8. Omitted layout.grid.gap uses the effective resolved vertical gap (never shrinks below auto-widened gap).
  const autoWidened = preparedSource({
    schemaVersion: 1,
    id: 'auto-widened-grid-gap',
    profile: 'editorial-v1',
    title: 'Auto Widened Grid Gap',
    accent: 'bottom_card',
    nodes: [
      { id: 'top_card', label: 'Top Card', body: 'Row 0' },
      { id: 'bottom_card', label: 'Bottom Card', body: 'Row 1' },
    ],
    relations: [
      { id: 'r1', from: 'top_card', to: 'bottom_card', kind: 'data', label: 'Line 1\nLine 2\nLine 3\nLine 4\nLine 5\nLine 6' },
    ],
    areas: [
      { id: 'area_upper', title: 'Upper Area', nodes: ['top_card'] },
      { id: 'area_lower', title: 'Lower Area', subtitle: 'Subtitle 1\nSubtitle 2\nSubtitle 3\nSubtitle 4\nSubtitle 5', nodes: ['bottom_card'] },
    ],
    layout: {
      mode: 'grid',
      routing: 'orthogonal',
      cells: { top_card: [0, 0], bottom_card: [1, 0] },
    },
  });
  const widenedTop = autoWidened.scene.elements.find(element => element.id === 'lm:node:top_card:shape');
  const widenedBottom = autoWidened.scene.elements.find(element => element.id === 'lm:node:bottom_card:shape');
  const effectiveGap = widenedBottom.y - (widenedTop.y + widenedTop.height);
  assert(effectiveGap > 64, `expected auto-widened gap > 64, got ${effectiveGap}`);
  // Shift the lower row to the label-auto-widened band (121 px, before area row widening) so a fallback to 64 px would suggest < 121 and fail.
  const labelAutoGap = 121;
  const widenedCollidingScene = shiftSavedLowerRow(autoWidened, labelAutoGap);
  const widenedCheck = inspectSavedSemanticScene(autoWidened.projection, widenedCollidingScene);
  const widenedHint = widenedCheck.diagnostics.find(
    item => item.code === 'PAGE_PART_HIDDEN' && item.message.includes('layout.grid.gap[1]'),
  );
  assert(widenedHint, `expected PAGE_PART_HIDDEN gap hint on auto-widened grid (effectiveGap=${effectiveGap}, diagnostics=${JSON.stringify(widenedCheck.diagnostics)})`);
  const suggestedWidenedGap = Number(widenedHint.message.match(/at least (\d+) px/)[1]);
  assert(suggestedWidenedGap > labelAutoGap, `expected > labelAutoGap ${labelAutoGap}, got ${suggestedWidenedGap}`);

  // 9. Attached grid page note determines an area's top row; rebuilding with suggested minGap clears the collision.
  const makeNoteAnchoredArea = gapY => preparedSource({
    schemaVersion: 1,
    id: 'note-anchored-area',
    profile: 'editorial-v1',
    title: 'Note Anchored Area',
    accent: 'bottom_card',
    nodes: [
      { id: 'top_card', label: 'Top Card', body: 'Row 0' },
      { id: 'bottom_card', label: 'Bottom Card', body: 'Row 2' },
    ],
    relations: [{ id: 'r1', from: 'top_card', to: 'bottom_card', kind: 'data' }],
    areas: [{ id: 'area_lower', title: 'Lower Area', nodes: ['bottom_card'] }],
    page: { notes: [{ id: 'n1', area: 'area_lower', cell: [1, 0], text: 'Attached grid note in row 1' }] },
    layout: {
      mode: 'grid',
      routing: 'orthogonal',
      gap: [48, gapY],
      cells: { top_card: [0, 0], bottom_card: [2, 0] },
    },
  });
  const noteCollision = makeNoteAnchoredArea(24);
  assert.equal(inspectSavedSemanticScene(noteCollision.projection, noteCollision.scene).valid, true);
  const noteAnchorId = noteCollision.scene.elements.find(element => element.customData?.locusMap?.semanticId === 'note:n1').id;
  const noteCheck = inspectSavedSemanticScene(noteCollision.projection, shiftSavedLowerRow(noteCollision, 24, noteAnchorId));
  const noteHint = noteCheck.diagnostics.find(
    item => item.code === 'PAGE_PART_HIDDEN' && item.message.includes('layout.grid.gap[1]'),
  );
  assert(noteHint, 'expected PAGE_PART_HIDDEN gap hint for note-anchored area');
  const noteMinGap = Number(noteHint.message.match(/at least (\d+) px/)[1]);
  assert(noteMinGap > 44, `expected note-anchored minGap > 44, got ${noteMinGap}`);
  const noteFixed = makeNoteAnchoredArea(noteMinGap);
  assert.equal(inspectSavedSemanticScene(noteFixed.projection, noteFixed.scene).valid, true);
});
