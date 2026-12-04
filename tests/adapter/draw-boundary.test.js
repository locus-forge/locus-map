import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildScene } from '@locus-forge/locus-draw/scene';
import { toDrawing } from '@locus-forge/locus-draw/source';
import {
  inspectPresentation,
  reconcilePresentation,
} from '@locus-forge/locus-draw/geometry';
import { compileDiagramSource } from '../../src/authoring/diagramSource.js';
import { projectView } from '../../src/adapter/chain.js';
import {
  toDrawInput,
  decodeDrawSnapshot,
  applyDrawGeometry,
} from '../../src/adapter/drawProjection.js';
import { pageGroupId, protectedSceneParts } from '../../src/adapter/page.js';
import { admitDiagramRepairGeometry, reconcileMapPresentation } from '../../src/adapter/editGeometry.js';
import { inspectSavedSemanticScene } from '../../src/adapter/semanticAdmission.js';
import { isGuideElement } from '../../src/adapter/presentation.js';
import { createChainBundle } from '../../src/bundle/chain.js';
import { sceneFor } from './helpers.js';
import { layoutEngines } from '../setup.mjs';
const source = JSON.parse(
  readFileSync(
    new URL(
      '../fixtures/authoring/diagram-source-c4-grid.map.json',
      import.meta.url,
    ),
    'utf8',
  ),
);
// This suite verifies retained orthogonal edit and admission behavior.
source.layout.routing = 'orthogonal';
const compiled = compileDiagramSource(source),
  viewId = compiled.chain.rootViewId,
  model = projectView(
    compiled.model,
    compiled.chain,
    viewId,
  );
const parts = protectedSceneParts(model);

const edgeLabel = (elements) =>
  elements.find(
    (element) =>
      element.customData?.locusMap?.kind === 'edge' &&
      element.customData.locusMap.role === 'label',
  );

function annotation(type, id = `annotation:${type}`) {
  const common = {
    id,
    type,
    x: -1000,
    y: -1000,
    width: 40,
    height: 20,
    angle: 0,
    isDeleted: false,
    groupIds: [],
    frameId: null,
    containerId: null,
    boundElements: null,
    startBinding: null,
    endBinding: null,
    opacity: 100,
    strokeColor: '#1f2937',
    backgroundColor: 'transparent',
    fillStyle: 'solid',
    strokeWidth: 1,
  };
  if (type === 'text')
    return {
      ...common,
      text: 'Portable note',
      originalText: 'Portable note',
      fontSize: 16,
      fontFamily: 2,
      lineHeight: 1.25,
      textAlign: 'left',
      verticalAlign: 'top',
    };
  if (type === 'line' || type === 'freedraw')
    return { ...common, points: [[0, 0], [40, 20]] };
  if (type === 'arrow')
    return {
      ...common,
      points: [[0, 0], [40, 20]],
      startArrowhead: null,
      endArrowhead: 'arrow',
    };
  return common;
}

function assertRepairRefused(previous, current, name, repairModel = model) {
  const label = edgeLabel(current), incomingX = label.x,
    incomingY = label.y, identities = [...current];
  let updates = 0;
  const repaired = reconcileMapPresentation(
    repairModel,
    previous,
    current,
    (element, changes) => {
      updates += 1;
      return { ...element, ...changes };
    },
  );
  assert.strictEqual(repaired, current, name);
  assert.equal(updates, 0, name);
  assert.ok(current.every((element, index) => element === identities[index]), name);
  assert.equal(edgeLabel(repaired).x, incomingX, name);
  assert.equal(edgeLabel(repaired).y, incomingY, name);
}

test('standalone and Map projections use one builder without transmitting document facts', () => {
  const input = toDrawInput(model),
    standalone = buildScene(toDrawing(source), { runtime: layoutEngines }),
    map = buildScene(input, { runtime: layoutEngines });
  assert.deepEqual(
    standalone.elements,
    map.elements.filter((element) => !element.id.startsWith('lm:guide:')),
  );
  assert.deepEqual(standalone.geometry, map.geometry);
  assert.doesNotMatch(
    JSON.stringify(input),
    /"(?:evidence|assets|schemaVersion|edgeCues)"/,
  );
  assert.doesNotMatch(JSON.stringify(map.elements), /locusMap/);
});

test('neutral label reconciliation matches the editor adapter and applies each element once', () => {
  const previous = sceneFor(model).elements,
    current = structuredClone(previous);
  const label = current.find(
    (element) =>
      element.customData?.locusMap?.kind === 'edge' &&
      element.customData.locusMap.role === 'label',
  );
  label.x += 12;
  const a = decodeDrawSnapshot(model, previous, parts).snapshot,
    b = decodeDrawSnapshot(model, current, parts).snapshot;
  assert.ok(
    b.elements.every((element) => !Object.hasOwn(element, 'customData')),
  );
  const neutral = reconcilePresentation(toDrawInput(model), a, b);
  assert.equal(neutral.status, 'repaired');
  const calls = new Map();
  const updated = reconcileMapPresentation(
    model,
    previous,
    current,
    (element, changes) => {
      calls.set(element.id, (calls.get(element.id) ?? 0) + 1);
      return { ...element, ...changes };
    },
  );
  assert.deepEqual(updated, applyDrawGeometry(current, neutral));
  assert.ok([...calls.values()].every((count) => count === 1));
  const checked = inspectPresentation(
    toDrawInput(model),
    decodeDrawSnapshot(model, updated, parts).snapshot,
  );
  assert.equal(checked.valid, true, JSON.stringify(checked.diagnostics));
  for (const element of updated)
    if (element.customData?.locusMapLabelAnchor)
      assert.equal(
        Object.hasOwn(element.customData.locusMapLabelAnchor, 'version'),
        false,
      );
});

test('semantic or identity metadata edits do not receive geometry repair', () => {
  const previous = sceneFor(model).elements;
  for (const alter of [
    (elements) => {
      elements.find(
        (element) => element.customData?.locusMap?.role === 'name',
      ).text = 'Changed meaning';
    },
    (elements) => {
      elements.find(
        (element) => element.customData?.locusMapLabelAnchor,
      ).customData.locusMap.version = 2;
    },
  ]) {
    const current = structuredClone(previous);
    alter(current);
    assert.strictEqual(
      reconcileMapPresentation(model, previous, current),
      current,
    );
  }
});

test('mixed semantic refusal preserves the exact incoming edit and Save still refuses', async () => {
  const previousScene = sceneFor(model),
    current = structuredClone(previousScene.elements),
    label = edgeLabel(current),
    unsupported = annotation('rectangle', 'foreign');
  label.x += 12;
  const incomingX = label.x;
  current.push(unsupported);
  const identities = [...current];
  let updates = 0;
  const repaired = reconcileMapPresentation(
    model,
    previousScene.elements,
    current,
    (element, changes) => {
      updates += 1;
      return { ...element, ...changes };
    },
  );
  assert.strictEqual(repaired, current);
  assert.equal(updates, 0);
  assert.ok(current.every((element, index) => element === identities[index]));
  assert.equal(edgeLabel(repaired).x, incomingX);
  assert.strictEqual(repaired.at(-1), unsupported);
  const admission = inspectSavedSemanticScene(model, repaired);
  assert.equal(admission.valid, false);
  assert.ok(
    admission.diagnostics.some(
      (diagnostic) => diagnostic.code === 'UNSUPPORTED_SEMANTIC_ELEMENT',
    ),
  );
  await assert.rejects(
    createChainBundle({
      model: compiled.model,
      chain: compiled.chain,
      scenes: {
        [viewId]: { ...previousScene, elements: repaired },
      },
    }),
    (error) =>
      error.code === 'SEMANTIC_DRIFT' &&
      error.diagnostics?.some(
        (diagnostic) => diagnostic.code === 'UNSUPPORTED_SEMANTIC_ELEMENT',
      ),
  );
});

test('an invalid shape retained from the previous frame never becomes a repair baseline', () => {
  const previous = structuredClone(sceneFor(model).elements);
  previous.push(annotation('rectangle', 'retained-invalid'));
  const current = structuredClone(previous),
    label = edgeLabel(current);
  label.x += 12;
  const incomingX = label.x,
    identities = [...current];
  let updates = 0;
  const repaired = reconcileMapPresentation(
    model,
    previous,
    current,
    (element, changes) => {
      updates += 1;
      return { ...element, ...changes };
    },
  );
  assert.strictEqual(repaired, current);
  assert.equal(updates, 0);
  assert.ok(current.every((element, index) => element === identities[index]));
  assert.equal(edgeLabel(repaired).x, incomingX);
  assert.equal(repaired.at(-1).id, 'retained-invalid');
});

test('unsupported arrows, bindings, and guide-looking IDs refuse before repair', () => {
  const cases = [
    annotation('arrow', 'foreign-arrow'),
    {
      ...annotation('text', 'bound-annotation'),
      containerId: 'lm:node:foreign',
    },
    annotation(
      'rectangle',
      `lm:guide:${encodeURIComponent(model.id)}:key:invented:sample`,
    ),
  ];
  for (const added of cases) {
    const previous = sceneFor(model).elements,
      current = structuredClone(previous),
      label = edgeLabel(current);
    label.x += 12;
    current.push(added);
    let updates = 0;
    const repaired = reconcileMapPresentation(
      model,
      previous,
      current,
      (element, changes) => {
        updates += 1;
        return { ...element, ...changes };
      },
    );
    assert.strictEqual(repaired, current, added.id);
    assert.equal(updates, 0, added.id);
  }
});

test('portable annotations keep label repair, canonical parts, and Save behavior', async () => {
  for (const type of ['text', 'line', 'freedraw']) {
    const previousScene = sceneFor(model),
      current = structuredClone(previousScene.elements),
      added = annotation(type),
      label = edgeLabel(current);
    assert.ok(
      current.some(
        (element) =>
          !element.customData?.locusMap &&
          element.id.startsWith(`lm:guide:${encodeURIComponent(model.id)}:`) &&
          !['text', 'line', 'freedraw'].includes(element.type),
      ),
      'The fixture retains canonical structural guide exceptions.',
    );
    assert.ok(
      current.some(
        (element) => element.customData?.locusMap?.kind === 'page',
      ),
      'The fixture retains canonical page and area parts.',
    );
    label.x += 12;
    current.push(added);
    const repaired = reconcileMapPresentation(
      model,
      previousScene.elements,
      current,
    );
    assert.notStrictEqual(repaired, current, type);
    assert.strictEqual(repaired.at(-1), added, type);
    assert.equal(inspectSavedSemanticScene(model, repaired).valid, true, type);
    await assert.doesNotReject(
      createChainBundle({
        model: compiled.model,
        chain: compiled.chain,
        scenes: {
          [viewId]: { ...previousScene, elements: repaired },
        },
      }),
      type,
    );
  }
});

test('reserved metadata and canonical guide semantics refuse before repair, including retained invalid frames', () => {
  const cases = [
    ['presentation marker', 'SCENE_PRESENTATION_CHANGED', (elements) => {
      const added = annotation('text', 'annotation:presentation-marker');
      added.customData = { locusMapPresentation: 'c4-reference-v1' };
      elements.push(added);
    }],
    ['inactive presentation marker', 'SCENE_PRESENTATION_CHANGED', (elements) => {
      const added = annotation('text', 'annotation:inactive-presentation-marker');
      added.isDeleted = true;
      added.customData = { locusMapPresentation: 'c4-reference-v1' };
      elements.push(added);
    }],
    ['guide copy', 'GUIDE_TEXT_CHANGED', (elements) => {
      const guide = elements.find(element => isGuideElement(model, element) && element.type === 'text');
      guide.text += ' changed';
      guide.originalText = `${guide.originalText} changed`;
    }],
    ['guide type', 'GUIDE_TYPE_CHANGED', (elements) => {
      elements.find(element => isGuideElement(model, element)).type = 'rectangle';
    }],
    ['guide group', 'GUIDE_GROUP_CHANGED', (elements) => {
      elements.find(element => isGuideElement(model, element) && element.groupIds?.length).groupIds = [];
    }],
    ['guide mapping', 'SCENE_PRESENTATION_CHANGED', (elements) => {
      const guide = elements.find(element => isGuideElement(model, element));
      guide.customData = { locusMap: { version: 1, modelId: model.id, kind: 'node', semanticId: model.nodes[0].id, role: 'shape' } };
    }],
    ['guide binding', 'GUIDE_BINDING_CHANGED', (elements) => {
      const guide = elements.find(element => isGuideElement(model, element) && element.type === 'text');
      guide.boundElements = [{ id: edgeLabel(elements).id, type: 'text' }];
    }],
    ['guide symbol', 'GUIDE_SYMBOL_CHANGED', (elements) => {
      const guide = elements.find(element => isGuideElement(model, element) && element.type === 'arrow');
      guide.endArrowhead = guide.endArrowhead === 'arrow' ? null : 'arrow';
    }],
  ];
  for (const [name, code, mutate] of cases) {
    const previous = sceneFor(model).elements,
      current = structuredClone(previous);
    edgeLabel(current).x += 19;
    edgeLabel(current).y -= 7;
    mutate(current);
    assertRepairRefused(previous, current, name);
    assert.ok(inspectSavedSemanticScene(model, current).diagnostics.some(diagnostic => diagnostic.code === code), name);

    const retainedPrevious = structuredClone(previous);
    mutate(retainedPrevious);
    const retainedCurrent = structuredClone(retainedPrevious);
    edgeLabel(retainedCurrent).x += 19;
    edgeLabel(retainedCurrent).y -= 7;
    assertRepairRefused(retainedPrevious, retainedCurrent, `retained ${name}`);
  }
});

test('canonical page and area descriptors cannot bypass common pre-repair policy', () => {
  const cases = [
    ['page mapping', 'PAGE_MAPPING_CHANGED', (elements) => {
      delete elements.find(element => element.customData?.locusMap?.kind === 'page').customData.locusMap;
    }],
    ['page type', 'PAGE_PART_CHANGED', (elements) => {
      elements.find(element => element.customData?.locusMap?.role === 'title').type = 'rectangle';
    }],
    ['page copy', 'PAGE_TEXT_CHANGED', (elements) => {
      const title = elements.find(element => element.customData?.locusMap?.role === 'title');
      title.text += ' changed'; title.originalText += ' changed';
    }],
    ['page group', 'PAGE_PART_CHANGED', (elements) => {
      elements.find(element => element.customData?.locusMap?.role === 'title').groupIds = [];
    }],
    ['page binding', 'PAGE_PART_CHANGED', (elements) => {
      elements.find(element => element.customData?.locusMap?.role === 'title').containerId = edgeLabel(elements).id;
    }],
    ['page text style', 'PAGE_TEXT_STYLE_CHANGED', (elements) => {
      elements.find(element => element.customData?.locusMap?.role === 'title').fontSize += 1;
    }],
    ['legend sample style', 'LEGEND_SAMPLE_CHANGED', (elements) => {
      elements.find(element => element.customData?.locusMap?.role === 'legend-sample').strokeColor = '#ff0000';
    }],
    ['area style', 'AREA_STYLE_CHANGED', (elements) => {
      elements.find(element => element.customData?.locusMap?.role === 'area-shape').strokeStyle = 'solid';
    }],
    ['protected group member', 'PAGE_GROUP_CHANGED', (elements) => {
      const added = annotation('text', 'annotation:page-group-member');
      added.groupIds = [...elements.find(element => element.customData?.locusMap?.role === 'title').groupIds];
      elements.push(added);
    }],
    ['unknown area part', 'UNKNOWN_AREA_PART', (elements) => {
      elements.push(annotation('text', `lm:area:${model.id}:unknown:title`));
    }],
    ['page title missing x', 'INVALID_PAGE_GEOMETRY', (elements) => {
      delete elements.find(element => element.id.startsWith('lm:page:')
        && element.customData?.locusMap?.role === 'title').x;
    }],
    ['page title string width', 'INVALID_PAGE_GEOMETRY', (elements) => {
      const title = elements.find(element => element.id.startsWith('lm:page:')
        && element.customData?.locusMap?.role === 'title');
      title.width = String(title.width);
    }],
    ['page title negative width', 'INVALID_PAGE_GEOMETRY', (elements) => {
      elements.find(element => element.id.startsWith('lm:page:')
        && element.customData?.locusMap?.role === 'title').width = -1;
    }],
    ['area shape zero width', 'INVALID_AREA_GEOMETRY', (elements) => {
      elements.find(element => element.customData?.locusMap?.role === 'area-shape').width = 0;
    }],
    ['area shape missing y', 'INVALID_AREA_GEOMETRY', (elements) => {
      delete elements.find(element => element.customData?.locusMap?.role === 'area-shape').y;
    }],
    ['area shape string x', 'INVALID_AREA_GEOMETRY', (elements) => {
      const area = elements.find(element => element.customData?.locusMap?.role === 'area-shape');
      area.x = String(area.x);
    }],
    ['area shape nonfinite angle', 'INVALID_AREA_GEOMETRY', (elements) => {
      elements.find(element => element.customData?.locusMap?.role === 'area-shape').angle = Infinity;
    }],
  ];
  for (const [name, code, mutate] of cases) {
    const previous = sceneFor(model).elements,
      current = structuredClone(previous);
    edgeLabel(current).x += 19;
    edgeLabel(current).y -= 7;
    mutate(current);
    assertRepairRefused(previous, current, name);
    assert.ok(inspectSavedSemanticScene(model, current).diagnostics.some(diagnostic => diagnostic.code === code), name);
  }

  for (const [name, mutate] of [
    ['retained page missing x', elements => {
      delete elements.find(element => element.id.startsWith('lm:page:')
        && element.customData?.locusMap?.role === 'title').x;
    }],
    ['retained area zero width', elements => {
      elements.find(element => element.customData?.locusMap?.role === 'area-shape').width = 0;
    }],
  ]) {
    const previous = structuredClone(sceneFor(model).elements);
    mutate(previous);
    const current = structuredClone(previous);
    edgeLabel(current).x += 19; edgeLabel(current).y -= 7;
    assertRepairRefused(previous, current, name);
  }
});

test('ordinary customData and inactive portable elements preserve allowed repair', () => {
  const previous = sceneFor(model).elements,
    current = structuredClone(previous),
    portable = annotation('text', 'annotation:ordinary-custom-data'),
    inactive = annotation('rectangle', 'annotation:inactive');
  portable.customData = { plugin: { retained: true } };
  inactive.isDeleted = true;
  inactive.containerId = edgeLabel(current).id;
  current.push(portable, inactive);
  edgeLabel(current).x += 12;
  const repaired = reconcileMapPresentation(model, previous, current);
  assert.notStrictEqual(repaired, current);
  assert.strictEqual(repaired.at(-2), portable);
  assert.strictEqual(repaired.at(-1), inactive);
  assert.equal(inspectSavedSemanticScene(model, repaired).valid, true);
});

test('canonical relation sample signature refuses before repair without binding page x/y', () => {
  const autoSource = structuredClone(source);
  autoSource.page = { ...autoSource.page, legend: { mode: 'auto' } };
  const autoCompiled = compileDiagramSource(autoSource),
    autoModel = projectView(autoCompiled.model, autoCompiled.chain, autoCompiled.chain.rootViewId),
    previous = sceneFor(autoModel).elements;
  const sample = (elements) => elements.find(element =>
    element.customData?.locusMap?.role === 'legend-sample' && element.type === 'arrow');
  const fixedSample = (elements) => elements.find(element =>
    element.customData?.locusMap?.role === 'legend-sample' && element.type !== 'arrow');
  const label = (elements) => elements.find(element =>
    element.customData?.locusMap?.kind === 'edge' && element.customData.locusMap.role === 'label');
  assert.deepEqual(sample(previous).points, [[0, 0], [42, 0]]);
  assert.ok(fixedSample(previous), 'Fixture needs one non-arrow fixed legend-row sample.');

  for (const [name, mutate] of [
    ['reversed points', element => { element.points.reverse(); }],
    ['changed relative point', element => { element.points[1][0] += 0.02; }],
    ['changed canonical width', element => { element.width += 0.02; }],
    ['changed canonical height', element => { element.height += 0.02; }],
  ]) {
    const current = structuredClone(previous);
    label(current).x += 19; label(current).y -= 5;
    mutate(sample(current));
    let updates = 0;
    const repaired = reconcileMapPresentation(autoModel, previous, current, () => { updates += 1; });
    assert.strictEqual(repaired, current, name);
    assert.equal(updates, 0, name);
    assert.ok(inspectSavedSemanticScene(autoModel, current).diagnostics
      .some(diagnostic => diagnostic.code === 'LEGEND_SAMPLE_CHANGED'), name);
  }

  const retainedPrevious = structuredClone(previous);
  sample(retainedPrevious).points.reverse();
  const retainedCurrent = structuredClone(retainedPrevious);
  label(retainedCurrent).x += 19; label(retainedCurrent).y -= 5;
  let retainedUpdates = 0;
  assert.strictEqual(reconcileMapPresentation(autoModel, retainedPrevious, retainedCurrent,
    () => { retainedUpdates += 1; }), retainedCurrent);
  assert.equal(retainedUpdates, 0);

  const tolerated = structuredClone(previous);
  label(tolerated).x += 12;
  fixedSample(tolerated).width += 0.25;
  fixedSample(tolerated).height += 0.25;
  const toleratedRepair = reconcileMapPresentation(autoModel, previous, tolerated);
  assert.notStrictEqual(toleratedRepair, tolerated,
    'The existing 0.25 fixed-row extent tolerance remains accepted.');
  assert.equal(inspectSavedSemanticScene(autoModel, toleratedRepair).valid, true);

  for (const [name, mutate] of [
    ['changed fixed-sample width', element => { element.width += 0.26; }],
    ['changed fixed-sample height', element => { element.height += 0.26; }],
  ]) {
    const current = structuredClone(previous);
    label(current).x += 19; label(current).y -= 5;
    mutate(fixedSample(current));
    let updates = 0;
    assert.strictEqual(reconcileMapPresentation(autoModel, previous, current,
      () => { updates += 1; }), current, name);
    assert.equal(updates, 0, name);
    assert.ok(inspectSavedSemanticScene(autoModel, current).diagnostics
      .some(diagnostic => diagnostic.code === 'PAGE_PART_POSITION_CHANGED'), name);
  }

  for (const [name, mutate] of [
    ['missing width', element => { delete element.width; }],
    ['string width', element => { element.width = String(element.width); }],
    ['nonfinite width', element => { element.width = Infinity; }],
    ['negative height', element => { element.height = -0.001; }],
    ['missing x', element => { delete element.x; }],
    ['nonfinite y', element => { element.y = Infinity; }],
    ['string y', element => { element.y = String(element.y); }],
  ]) {
    const current = structuredClone(previous);
    label(current).x += 19; label(current).y -= 5;
    mutate(sample(current));
    assertRepairRefused(previous, current, name, autoModel);
    assert.ok(inspectSavedSemanticScene(autoModel, current).diagnostics
      .some(diagnostic => diagnostic.code === 'INVALID_PAGE_GEOMETRY'), name);
  }

  for (const [name, points] of [
    ['missing points', undefined],
    ['sparse points', Object.assign(new Array(2), { 0: [0, 0] })],
    ['short point tuple', [[0, 0], [42]]],
    ['sparse point tuple', [[0, 0], Object.assign(new Array(2), { 1: 0 })]],
    ['NaN point coordinate', [[0, 0], [NaN, 0]]],
    ['string point coordinate', [[0, 0], ['42', 0]]],
  ]) {
    const current = structuredClone(previous);
    label(current).x += 19; label(current).y -= 5;
    if (points === undefined) delete sample(current).points;
    else sample(current).points = points;
    assertRepairRefused(previous, current, name, autoModel);
  }

  const retainedDomainPrevious = structuredClone(previous);
  sample(retainedDomainPrevious).width = '42';
  const retainedDomainCurrent = structuredClone(retainedDomainPrevious);
  label(retainedDomainCurrent).x += 19; label(retainedDomainCurrent).y -= 5;
  assertRepairRefused(retainedDomainPrevious, retainedDomainCurrent, 'retained string width', autoModel);

  const signedWithinTolerance = structuredClone(previous);
  label(signedWithinTolerance).x += 12;
  sample(signedWithinTolerance).width += 0.005;
  sample(signedWithinTolerance).height = 0.005;
  sample(signedWithinTolerance).points[0][0] = -0.01;
  const signedRepair = reconcileMapPresentation(autoModel, previous, signedWithinTolerance);
  assert.notStrictEqual(signedRepair, signedWithinTolerance,
    'Finite nonnegative extents and signed points inside tolerance remain accepted.');
  assert.equal(inspectSavedSemanticScene(autoModel, signedRepair).valid, true);

  const translated = structuredClone(previous), groupId = pageGroupId(autoModel);
  label(translated).x += 12;
  for (const element of translated.filter(item => item.groupIds?.includes(groupId))) {
    element.x += 18; element.y += 12;
  }
  assert.equal(sample(translated).x, sample(previous).x + 18);
  assert.equal(sample(translated).y, sample(previous).y + 12);
  assert.equal(admitDiagramRepairGeometry(autoModel, previous, translated), true,
    'Whole-page x/y translation remains a repairable geometric gesture.');
});
