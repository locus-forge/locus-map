import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { admitCueModel, inspectSemanticDrift, projectView } from '../../../src/adapter/index.js';
import { resolveEdgeAuthoredText, resolveEdgeDisplay } from '../../../src/adapter/edgeCues.js';
import { guideElementId, guideTextSource, isGuideElement } from '../../../src/adapter/presentation.js';
import { exportSceneBlob } from '../../../src/bundle/browser.js';
import { loadBundle, loadChainBundle, saveBundle, saveChainBundle } from '../../../src/bundle/index.js';
import { canonicalJson, jsonHash } from '../../../src/bundle/safety.js';

function geometry(scene) {
  return scene.elements.map(element => ({
    id: element.id,
    type: element.type,
    x: element.x,
    y: element.y,
    width: element.width,
    height: element.height,
    angle: element.angle,
    points: element.points,
  }));
}

function noncanonicalAuthoredText(model, scene, edgeText = resolveEdgeAuthoredText) {
  const edges = new Map(model.edges.map(edge => [edge.id, edge]));
  return scene.elements.filter(element => {
    if (element.type !== 'text') return false;
    const mapping = element.customData?.locusMap;
    if (mapping?.kind === 'edge' && mapping.role === 'label') {
      const edge = edges.get(mapping.semanticId);
      return edge && element.originalText !== edgeText(model, edge);
    }
    if (!mapping && isGuideElement(model, element)) {
      const source = guideTextSource(model, element.id);
      return source !== undefined && element.originalText !== source;
    }
    return false;
  }).length;
}

async function checkView(model, before, after, assets) {
  assert.deepEqual(inspectSemanticDrift(model, before), { valid: true, diagnostics: [] });
  const exported = await exportSceneBlob({ model, scene: before, assets });
  assert.equal(exported.type, 'application/json');
  assert.ok(exported.size > 0);
  assert.deepEqual(geometry(after), geometry(before), 'canonical re-save must preserve exact geometry');
  assert.deepEqual(inspectSemanticDrift(model, after), { valid: true, diagnostics: [] });
  assert.equal(noncanonicalAuthoredText(model, after, resolveEdgeDisplay), 0, 're-save must use exact native wrapped text; legacy counts retain their historical unwrapped baseline');
}

function wrapForeign(text, limit) {
  return text.split('\n').flatMap(line => {
    const characters = [...line];
    if (!characters.length) return [''];
    const lines = [];
    while (characters.length > limit) {
      const candidate = characters.slice(0, limit + 1).join('');
      const space = candidate.lastIndexOf(' ');
      const cut = space >= limit / 2 ? space : limit;
      lines.push(characters.splice(0, cut).join(''));
      if (characters[0] === ' ') characters.shift();
    }
    lines.push(characters.join(''));
    return lines;
  }).join('\n');
}

const guideTextFailure = error => error?.code === 'SEMANTIC_DRIFT'
  && error.diagnostics?.some(diagnostic => diagnostic.code === 'GUIDE_TEXT_CHANGED');

async function checkForeignBreaks({ name, raw, model, scene, assets, save, open }) {
  if (!name.includes('-long-')) return 0;
  const role = name.includes('-long-title') ? 'title' : 'scope';
  const limits = role === 'title' ? [27, 38] : [47, 65];
  const source = guideTextSource(model, guideElementId(model, role));
  const legacy = scene.elements.find(element => element.id === guideElementId(model, role));
  assert.equal(legacy?.type, 'text');
  let refusals = 0;
  for (const limit of limits) {
    const changed = structuredClone(scene);
    const element = changed.elements.find(candidate => candidate.id === legacy.id);
    element.originalText = wrapForeign(source, limit);
    assert.notEqual(element.originalText, source, 'foreign form is not canonical');
    assert.notEqual(element.originalText, legacy.originalText, 'foreign form is not ce6cada');
    const viewed = inspectSemanticDrift(model, changed);
    assert.equal(viewed.valid, false, 'view refuses a foreign line-break form');
    assert.ok(viewed.diagnostics.some(diagnostic => diagnostic.code === 'GUIDE_TEXT_CHANGED'));
    refusals += 1;
    await assert.rejects(save(changed), guideTextFailure, 'save refuses a foreign line-break form');
    refusals += 1;
    await assert.rejects(open(raw, changed), guideTextFailure, 'open refuses a foreign line-break form');
    refusals += 1;
    await assert.rejects(exportSceneBlob({ model, scene: changed, assets }), guideTextFailure,
      'export refuses a foreign line-break form');
    refusals += 1;
  }
  return refusals;
}

async function checkFixture(path) {
  const source = await readFile(path, 'utf8');
  const raw = JSON.parse(source);
  if (raw.manifest.version === 1) {
    const opened = await loadBundle(source);
    const legacyTextCount = noncanonicalAuthoredText(opened.model, opened.scene);
    const reopened = await loadBundle(await saveBundle(opened));
    await checkView(opened.model, opened.scene, reopened.scene, opened.assets);
    const foreignRefusals = await checkForeignBreaks({
      name: path.split('/').at(-1), raw, model: opened.model, scene: opened.scene, assets: opened.assets,
      save: scene => saveBundle({ ...opened, scene }),
      open: async (bundle, scene) => {
        const forged = structuredClone(bundle);
        forged.scene = scene;
        forged.manifest.scene.sha256 = await jsonHash(scene);
        return loadBundle(canonicalJson(forged));
      },
    });
    return { views: 1, exports: 1, legacyTextCount, foreignRefusals };
  }
  assert.equal(raw.manifest.version, 3);
  const opened = await loadChainBundle(source);
  const reopened = await loadChainBundle(await saveChainBundle(opened));
  let legacyTextCount = 0;
  for (const view of opened.chain.views) {
    const model = await admitCueModel(projectView(opened.model, opened.chain, view.id));
    legacyTextCount += noncanonicalAuthoredText(model, opened.scenes[view.id]);
    await checkView(model, opened.scenes[view.id], reopened.scenes[view.id], opened.assets);
  }
  const name = path.split('/').at(-1);
  const role = name.includes('-long-title') ? 'title' : 'scope';
  const family = name.includes('-decision-') ? 'decision' : 'semantic';
  const viewId = name.includes('-long-')
    ? opened.chain.views.find(view => view.family === family
      && [...view[role === 'title' ? 'title' : 'question']].length === 239)?.id
    : opened.chain.rootViewId;
  assert.equal(typeof viewId, 'string', 'long-text target view is present');
  const model = await admitCueModel(projectView(opened.model, opened.chain, viewId));
  const foreignRefusals = await checkForeignBreaks({
    name, raw, model, scene: opened.scenes[viewId], assets: opened.assets,
    save: scene => saveChainBundle({ ...opened, scenes: { ...opened.scenes, [viewId]: scene } }),
    open: async (bundle, scene) => {
      const forged = structuredClone(bundle);
      forged.scenes[viewId] = scene;
      forged.manifest.scenes.find(entry => entry.viewId === viewId).sha256 = await jsonHash(scene);
      return loadChainBundle(canonicalJson(forged));
    },
  });
  return {
    views: opened.chain.views.length,
    exports: opened.chain.views.length,
    legacyTextCount,
    foreignRefusals,
  };
}

const results = [];
for (const path of process.argv.slice(2)) {
  const name = path.split('/').at(-1);
  try {
    results.push({ name, pass: true, ...await checkFixture(path) });
  } catch (error) {
    results.push({ name, pass: false, error: `${error?.code ? `${error.code}: ` : ''}${error?.message || error}` });
  }
}
process.stdout.write(JSON.stringify(results));
