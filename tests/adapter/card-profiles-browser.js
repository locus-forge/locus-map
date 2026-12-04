import { reconcileMapPresentation } from '../../src/adapter/editGeometry.js';
import { createScene, projectView } from '../../src/adapter/index.js';
import { compileDiagramSource, validateDiagramSource } from '../../src/authoring/diagramSource.js';
import { loadChainBundle, saveChainBundle } from '../../src/bundle/chain.js';
import { exportImageBlob, exportSceneBlob } from '../../src/bundle/browser.js';
import { jsonHash } from '../../src/bundle/safety.js';
import { openChainBundle } from '../../src/viewer/chainInstallation.js';
import { createChainEditorSession } from '../../src/viewer/chainEditorSession.js';
import { imageExportData } from '../../src/bundle/scene.js';
import { exportToBlob, loadFromBlob, restore } from '@excalidraw/excalidraw';

const iconId = 'data_data_quality_check_02-11';
const architectureIcon = 'arch_build_package_03-05';
const successors = ['c4-modern-v2', 'editorial-v4'];
const assert = (ok, message) => { if (!ok) throw new Error(message); };
async function rejects(work, code) {
  try { await work(); } catch (error) {
    assert(error.code === code, `Expected ${code}, got ${error.code}: ${error.message}`);
    return;
  }
  throw new Error('Accepted a document that should fail ' + code);
}

function source(profile, appearance = {}) {
  return compileDiagramSource(validateDiagramSource({
    schemaVersion: 1, id: 'pipeline', title: 'Release checks', profile,
    nodes: [{ id: 'check', label: 'Check totals', kind: 'component', ...appearance },
      { id: 'store', label: 'Archive', kind: 'store', ...(appearance.iconId && { iconId: appearance.iconId }) }],
    relations: [{ id: 'record', from: 'check', to: 'store', label: 'Record', line: 'dashed', colour: 'muted' }],
    layout: { mode: 'grid', cells: { check: [0, 0], store: [0, 1] } },
    page: { legend: false },
  }));
}

async function saved(model, chain) {
  const scenes = {};
  for (const view of chain.views) scenes[view.id] = await createScene(projectView(model, chain, view.id));
  return JSON.parse(await saveChainBundle({ model, chain, scenes }));
}

async function altered(bundle, mutate, code) {
  const copy = structuredClone(bundle);
  const entry = copy.manifest.scenes[0], scene = copy.scenes[entry.viewId];
  mutate(scene);
  entry.sha256 = await jsonHash(scene);
  await rejects(() => loadChainBundle(JSON.stringify(copy)), code);
}

async function pixels(blob) {
  const image = await createImageBitmap(blob);
  try {
    const canvas = new OffscreenCanvas(image.width, image.height);
    const context = canvas.getContext('2d');
    context.drawImage(image, 0, 0);
    return context.getImageData(0, 0, image.width, image.height).data;
  } finally { image.close(); }
}

async function verifyIcons(bundle, expectedId, tinted) {
  const opened = await openChainBundle(bundle);
  try {
    const viewId = opened.chain.rootViewId, scene = opened.scenes.get(viewId);
    const images = scene.elements.filter(part => part.type === 'image');
    const keys = [...new Set(images.map(part => part.fileId))];
    assert(images.length === 2 && keys.length === (tinted ? 2 : 1), 'Expected shared artwork in the requested tints');
    assert(Object.keys(scene.files).length === keys.length, 'Unexpected number of hydrated files');
    for (const key of keys) {
      const file = scene.files[key];
      assert(file?.id === key && file.dataURL.startsWith('data:image/svg+xml;base64,'), 'Missing catalog SVG');
      if (tinted) {
        const ink = key.split(':').at(-1);
        assert(key === 'draw-icon:v1:' + expectedId + ':' + ink && /^[0-9a-f]{6}$/.test(ink), 'Wrong tinted file ID');
        assert(atob(file.dataURL.split(',')[1]).includes('stroke="#' + ink + '"'), 'SVG ink differs from its file ID');
      } else assert(key === 'draw-icon:v1:' + expectedId, 'Legacy file ID changed');
    }
    const restored = restore(structuredClone(scene), null, null, { repairBindings: true, refreshDimensions: true });
    const session = createChainEditorSession(opened);
    session.change(viewId, { ...scene, files: restored.files });
    assert(!session.hasChanged(viewId), 'Hydration marked the document dirty');
    const moved = structuredClone(scene);
    const group = moved.elements.filter(element => element.customData?.locusMap?.kind === 'node'
      && element.customData.locusMap.semanticId === 'check');
    for (const element of group) element.x += 12;
    moved.elements = reconcileMapPresentation(opened.projected.get(viewId), scene.elements, moved.elements, undefined, { restoreBoundEndpoints: true });
    session.change(viewId, moved);
    assert(session.hasChanged(viewId), 'Move was lost');
    const text = await saveChainBundle({ ...opened, scenes: session.scenes, baselineScenes: opened.scenes });
    const reopened = await openChainBundle(text);
    const reopenedParts = new Map(reopened.scenes.get(viewId).elements.map(element => [element.id, element]));
    assert(group.every(element => reopenedParts.get(element.id)?.x === element.x), 'Card move did not survive cold reopen');
    reopened.dispose();
    const input = { model: opened.projected.get(viewId), scene: moved };
    const standalone = JSON.parse(await (await exportSceneBlob(input)).text());
    for (const key of keys) assert(standalone.files[key]?.dataURL === scene.files[key].dataURL, 'Standalone scene lost its icon');
    const svg = new DOMParser().parseFromString(await (await exportImageBlob(input)).text(), 'image/svg+xml');
    for (const key of keys) assert([...svg.querySelectorAll('image')].some(image => [...image.attributes].some(attr => attr.value === scene.files[key].dataURL)), 'Exported SVG lost its catalog artwork');
    const embedded = await loadFromBlob(await exportImageBlob(input, { format: 'svg', embedScene: true }), null, null);
    for (const key of keys) assert(embedded.files[key]?.id === key && embedded.files[key].dataURL === scene.files[key].dataURL, 'Embedded SVG scene lost the canonical file ID');
    const forged = structuredClone(moved);
    forged.files[keys[0]].dataURL = 'data:image/svg+xml,<svg/>';
    await rejects(() => saveChainBundle({ ...opened, scenes: new Map([[viewId, forged]]) }), 'UNSUPPORTED_SCENE_ASSETS');
    const png = await pixels(await exportImageBlob(input, { format: 'png' }));
    const render = imageExportData(moved, { view: input.model });
    const control = await pixels(await exportToBlob({ ...render, files: moved.files, mimeType: 'image/png', maxWidthOrHeight: 4096 }));
    const without = await pixels(await exportToBlob({ ...render, elements: render.elements.filter(e => e.type !== 'image'), files: {}, mimeType: 'image/png', maxWidthOrHeight: 4096 }));
    assert(png.length === control.length && png.every((value, i) => value === control[i]) && png.some((value, i) => value !== without[i]), 'PNG pixels must include the packaged icons');
  } finally { opened.dispose(); }
}

try {
  const cases = [['editorial-v2', {}, 3], ['editorial-v2', { badge: 'QA' }, 4],
    ['editorial-v2', { shape: 'hexagon' }, 4], ...['editorial-v2', 'editorial-v3', 'c4-modern-v1']
      .map(profile => [profile, { badge: 'QA', shape: 'hexagon', iconId }, 4]),
    ...successors.flatMap(profile => [
      [profile, {}, 4],
      [profile, { badge: 'QA', technology: 'Node.js', iconId: architectureIcon }, 4],
    ])];
  for (const [profile, appearance, version] of cases) {
    const { model, chain } = source(profile, appearance);
    const bundle = await saved(model, chain);
    const scene = bundle.scenes.pipeline;
    assert(bundle.manifest.version === version && bundle.manifest.semanticMappingVersion === version - 2, 'Wrong envelope');
    assert(Object.keys(scene.files).length === 0 && scene.elements.every(e => !e.customData?.locusMap || e.customData.locusMap.version === version - 2), 'Wrong wire mapping or files');
    await loadChainBundle(JSON.stringify(bundle));
    if (successors.includes(profile)) {
      const parts = scene.elements.filter(e => e.customData?.locusMap?.semanticId === 'check');
      const part = role => parts.find(e => e.customData.locusMap.role === role);
      assert(model.nodes[0].technical.type === 'Component', 'Lost semantic Component');
      assert(!part('icon-badge'), 'Unexpected backing badge');
      if (profile === 'c4-modern-v2') {
        const metadata = appearance.technology ? 'Component: Node.js' : 'Component';
        assert(part('type').originalText === metadata && part('type').text === '[' + metadata + ']'
          && part('name').y < part('type').y && !part('technology'), 'Wrong C4 card anatomy');
      } else {
        assert(!part('type') && part('technology')?.originalText === appearance.technology, 'Wrong editorial metadata');
        if (!appearance.iconId) assert(!parts.some(e => e.customData.locusMap.role.startsWith('icon-')), 'Unexpected action glyph');
      }
    }
    if (!appearance.iconId) continue;
    await verifyIcons(bundle, appearance.iconId, successors.includes(profile));
    await altered(bundle, s => { s.files.extra = { mimeType: 'image/svg+xml', dataURL: 'data:image/svg+xml,<svg/>' }; }, 'UNSUPPORTED_SCENE_ASSETS');
    await altered(bundle, s => { s.elements.find(e => e.type === 'image').fileId = 'draw-icon:v1:trading_order_book_01-15'; }, 'SEMANTIC_DRIFT');
    await altered(bundle, s => { s.elements.find(e => e.customData?.locusMap?.semanticId === 'check' && e.customData.locusMap.role === 'shape').backgroundColor = '#000000'; }, 'SEMANTIC_DRIFT');
    await altered(bundle, s => { s.elements.find(e => e.type === 'image').x += 12; }, 'SEMANTIC_DRIFT');
    await altered(bundle, s => { s.elements.find(e => e.customData?.locusMap?.role === 'badge').originalText = 'Other'; }, 'SEMANTIC_DRIFT');
    await altered(bundle, s => { const a = s.elements.find(e => e.type === 'arrow' && e.startBinding); a.endBinding = a.startBinding; }, 'SEMANTIC_DRIFT');
    await altered(bundle, s => { s.elements.find(e => e.customData?.locusMap?.role === 'name').text = 'Changed'; }, 'SEMANTIC_DRIFT');
    if (successors.includes(profile)) {
      await altered(bundle, s => {
        const part = role => s.elements.find(e => e.customData?.locusMap?.semanticId === 'check' && e.customData.locusMap.role === role);
        const metadata = part('type') ?? part('technology');
        metadata.y = part('name').y + part('name').height - 3;
      }, 'SEMANTIC_DRIFT');
      if (profile === 'c4-modern-v2') await altered(bundle, s => {
        const type = s.elements.find(e => e.customData?.locusMap?.role === 'type');
        type.text = type.originalText;
      }, 'SEMANTIC_DRIFT');
      await altered(bundle, s => { const images = s.elements.filter(e => e.type === 'image'); images[0].fileId = images[1].fileId; }, 'SEMANTIC_DRIFT');
    }
    if (profile.startsWith('c4-modern-')) await altered(bundle, s => { s.elements.find(e => e.type === 'arrow' && e.startBinding).strokeWidth += 1; }, 'SEMANTIC_DRIFT');
  }
  const { model, chain } = source('editorial-v2');
  const detail = structuredClone(chain.views[0]);
  detail.id = 'detail';
  detail.layout.presentation.nodeAppearance = { check: { badge: 'Child only' } };
  const mixed = { ...chain, views: [...chain.views, detail], links: [{ fromViewId: 'pipeline', trigger: 'check', toViewId: 'detail' }] };
  const bundle = await saved(model, mixed);
  assert(bundle.manifest.version === 4 && bundle.scenes.pipeline.elements.find(e => e.customData?.locusMap).customData.locusMap.version === 1
    && bundle.scenes.detail.elements.find(e => e.customData?.locusMap).customData.locusMap.version === 2, 'Mixed view versions');
  await loadChainBundle(JSON.stringify(bundle));
  await altered(bundle, s => { s.elements.find(e => e.customData?.locusMap).customData.locusMap.version = 2; }, 'SEMANTIC_DRIFT');
  document.querySelector('#result').textContent = JSON.stringify({ ok: true });
} catch (error) {
  document.querySelector('#result').textContent = JSON.stringify({ ok: false, message: error.message, diagnostics: error.diagnostics, stack: error.stack });
}
