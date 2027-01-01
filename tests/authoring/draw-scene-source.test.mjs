import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { cyrillicName } from '../fixtures/unicode.mjs';
import { Scene, SCENE_EPOCH, MONOSPACE, PlacedBlock, boundsFor, divider, segmentBar, layout } from '@locus-forge/locus-draw';
import { DRAW_SCENE_PROFILE } from '../../src/contract/presentationProfile.js';
import { createChainBundle, loadChainBundle } from '../../src/bundle/chain.js';
import {
  findSemanticElement,
  inspectSavedSemanticScene,
  resolveSavedSemanticSelection,
  semanticElementId,
} from '../../src/adapter/index.js';
import { legendReferencedNodeIds, legendStyleDiagnostics } from '../../src/adapter/page.js';
import { inspectAreaLayout } from '../../src/adapter/areas.js';
import { resolveHit } from '../../src/viewer/interaction.js';
import { drilldownAnchor } from '../../src/viewer/geometry.js';
import { focusStrokes } from '../../src/viewer/highlight.js';
import { indexModel } from '../../src/contract/index.js';
import { runMjsDiagramSource, compileCanvasSourceFile } from '../../src/authoring/canvasSource.mjs';
import { compileDrawSceneSource, prepareDrawSceneExport, validateDrawSceneSource } from '../../src/authoring/drawSceneSource.js';
import { extractInlineMaterials } from '../../src/authoring/readDetailsFiles.mjs';
import { buildDiagram } from '../../src/authoring/buildDiagram.mjs';
import { buildTopicModule } from '../../scripts/lib/topic-map-build.mjs';
import { installSuiteStateDir } from '../helpers/local-state.mjs';

await installSuiteStateDir();

const BROWSER_TESTS = process.env.LOCUS_MAP_BROWSER_TESTS === '1';

function buildSevenFamilyRealCaseModule({ useCreateRequire = false } = {}) {
  const importHeader = useCreateRequire
    ? `import { createRequire } from 'node:module';
const { Scene, SCENE_EPOCH, MONOSPACE, PlacedBlock, boundsFor, divider, segmentBar } = createRequire(import.meta.url)('@locus-forge/locus-draw');`
    : `import { Scene, SCENE_EPOCH, MONOSPACE, PlacedBlock, boundsFor, divider, segmentBar } from '@locus-forge/locus-draw';`;

  return `${importHeader}

export default () => {
  const scene = new Scene({ style: 'default', seed: 503, now: SCENE_EPOCH, background: '#ffffff' });
  const INK = '#0f172a', MUTED = '#64748b', BORDER = '#cbd5e1', LIGHT_BG = '#f8fafc', LINE_COLOR = '#94a3b8';
  const STATUS = {
    closed: { dot: '#94a3b8', border: '#cbd5e1', bg: '#f8fafc', badgeText: '#475569' },
    pivot: { dot: '#2563eb', border: '#2563eb', bg: '#eff6ff', badgeText: '#1d4ed8' },
    revisit: { dot: '#0f766e', border: '#0f766e', bg: '#f0fdfa', badgeText: '#115e59' },
    blocked: { dot: '#d97706', border: '#d97706', bg: '#fffbeb', badgeText: '#92400e' },
  };
  scene.text(32, 18, 'ML and algorithmic experiment families', { size: 24, color: INK, family: 2 });
  scene.text(32, 50, 'Seven families in one row · Click a verdict ↗', { size: 12.5, color: MUTED, family: 2 });

  const families = [
    { id: 'f1', title: '1. M5/H1 and 2d bars', sub: 'Ridge, CatBoost · 36', status: 'closed', what: 'M5 and H1 forecasts', milestones: '• M5 baseline\\n• H1 rank', forecast: 'M5 <= 0 · H1 0.072', backtest: 'H1 -20.2%', verdictTag: 'Closed', verdictText: 'Trading costs exceed signal gains.' },
    { id: 'f2', title: '2. Horizons of 1–30 days', sub: 'Ridge · 49', status: 'closed', what: 'Test 1–30 days', milestones: '• 1–30 days\\n• New features', forecast: 'below mean', backtest: 'H1 -250.7 bp', verdictTag: 'Stopped', verdictText: 'Ridge trails the mean.' },
    { id: 'f3', title: '3. Daily D1 selection', sub: 'Ridge · 6', status: 'pivot', what: 'Market breadth and close', milestones: '• Close feature\\n• Dec 6 review', forecast: 'close rejected', backtest: 'Old target retired', verdictTag: 'New direction', verdictText: 'Use executable forward_exec_* targets.' },
    { id: 'f4', title: '4. Risk timing, D1 to 5d', sub: 'Volatility · 3', status: 'pivot', what: 'Tail risk and rebalancing', milestones: '• Tail 10%\\n• 5d vs 1d', forecast: '349 vs 207', backtest: '5d +376.5k RUB', verdictTag: 'Partial value', verdictText: 'ADR-010 v3 uses a 5d baseline.' },
    { id: 'f5', title: '5. Foundation Kronos', sub: 'D1 zero-shot · 4', status: 'revisit', what: 'Mini / Base without tuning', milestones: '• Mini and Base\\n• Backtest', forecast: 'RMSE 1186 vs 238', backtest: '-9.3% vs +0.5%', verdictTag: 'Needs tuning', verdictText: 'Requires fine-tuning on MOEX.' },
    { id: 'f6', title: '6. News pipeline', sub: '65.5k articles · 67', status: 'blocked', what: 'Labels and entry vetoes', milestones: '• 65.5k stories\\n• 54 vetoes', forecast: 'trails Ridge', backtest: '9/9 CI', verdictTag: 'On hold', verdictText: 'Fix timestamps and ISIN first.' },
    { id: 'f7', title: '7. Rules without ML', sub: 'SMA and breakout · 24', status: 'closed', what: 'SMA and turnover breakout', milestones: '• SMA filter\\n• B4 breakout', forecast: 'breakout > p95', backtest: 'stress 44%/21%', verdictTag: 'Rejected (wave 4)', verdictText: 'Relied on one stock and one week.' },
  ];

  const x0 = 32, colW = 232, colGap = 18;
  const totalW = families.length * colW + (families.length - 1) * colGap;
  const rootW = 490, rootH = 40, rootX = x0 + Math.round((totalW - rootW) / 2), rootY = 86;
  scene.rect(rootX, rootY, rootW, rootH, { color: '#2563eb', backgroundColor: '#eff6ff', strokeWidth: 1.5, cornerRadius: 10, roughness: 0 });
  scene.text(rootX, rootY + 11, 'Research program · 7 families · 189 cards.', { size: 14, color: '#1e3a8a', family: 2, width: rootW, align: 'center' });

  const headerY = 156, headerH = 54, busY = Math.round((rootY + rootH + headerY) / 2);
  const firstCenterX = x0 + Math.round(colW / 2), lastCenterX = x0 + totalW - Math.round(colW / 2);
  scene.line([[rootX + Math.round(rootW / 2), rootY + rootH], [rootX + Math.round(rootW / 2), busY]], { color: LINE_COLOR, strokeWidth: 1.2, roughness: 0, roundness: null });
  scene.line([[firstCenterX, busY], [lastCenterX, busY]], { color: LINE_COLOR, strokeWidth: 1.2, roughness: 0, roundness: null });

  const slotIndent = 16, slotW = colW - slotIndent;
  const y1 = headerY + headerH + 12, h1 = 64;
  const y2 = y1 + h1 + 8, h2 = 74;
  const y3 = y2 + h2 + 8, h3 = 48;
  const y4 = y3 + h3 + 8, h4 = 52;
  const y5 = y4 + h4 + 14, h5 = 88;
  const verdictBlocks = {};

  for (let i = 0; i < families.length; i++) {
    const f = families[i];
    const st = STATUS[f.status];
    const cx = x0 + i * (colW + colGap);
    const centerX = cx + Math.round(colW / 2);
    scene.line([[centerX, busY], [centerX, headerY]], { color: LINE_COLOR, strokeWidth: 1.2, roughness: 0, roundness: null });
    scene.rect(cx, headerY, colW, headerH, { color: '#475569', backgroundColor: LIGHT_BG, strokeWidth: 1.3, cornerRadius: 8, roughness: 0 });
    scene.text(cx + 10, headerY + 9, f.title, { size: 13.5, color: INK, family: 2, width: colW - 20 });
    scene.text(cx + 10, headerY + 31, f.sub, { size: 11, color: MUTED, family: 2, width: colW - 20 });

    const spineX = cx + 8, sx = cx + slotIndent;
    scene.line([[spineX, headerY + headerH], [spineX, y5 + Math.round(h5 / 2)]], { color: BORDER, strokeWidth: 1.2, roughness: 0, roundness: null });
    for (const [sy, sh] of [[y1, h1], [y2, h2], [y3, h3], [y4, h4], [y5, h5]]) {
      const midY = sy + Math.round(sh / 2);
      scene.line([[spineX, midY], [sx, midY]], { color: BORDER, strokeWidth: 1.2, roughness: 0, roundness: null });
    }
    scene.rect(sx, y1, slotW, h1, { color: '#e2e8f0', backgroundColor: '#ffffff', strokeWidth: 1, cornerRadius: 6, roughness: 0 });
    scene.text(sx + 10, y1 + 6, 'SCOPE', { size: 9, color: '#94a3b8', family: 2 });
    scene.text(sx + 10, y1 + 20, f.what, { size: 11, color: '#334155', family: 2, width: slotW - 18 });
    scene.rect(sx, y2, slotW, h2, { color: '#e2e8f0', backgroundColor: '#ffffff', strokeWidth: 1, cornerRadius: 6, roughness: 0 });
    scene.text(sx + 10, y2 + 6, 'MILESTONES', { size: 9, color: '#94a3b8', family: 2 });
    scene.text(sx + 10, y2 + 20, f.milestones, { size: 11, color: '#334155', family: 2, width: slotW - 18 });
    scene.rect(sx, y3, slotW, h3, { color: '#e2e8f0', backgroundColor: LIGHT_BG, strokeWidth: 1, cornerRadius: 6, roughness: 0 });
    scene.text(sx + 10, y3 + 6, 'FORECAST / SIGNAL', { size: 9, color: '#94a3b8', family: 2 });
    scene.text(sx + 10, y3 + 22, f.forecast, { size: 11, color: INK, family: MONOSPACE, width: slotW - 18 });
    scene.rect(sx, y4, slotW, h4, { color: '#e2e8f0', backgroundColor: LIGHT_BG, strokeWidth: 1, cornerRadius: 6, roughness: 0 });
    scene.text(sx + 10, y4 + 6, 'BACKTEST AFTER FEES', { size: 9, color: '#94a3b8', family: 2 });
    scene.text(sx + 10, y4 + 23, f.backtest, { size: 10.8, color: INK, family: MONOSPACE, width: slotW - 18 });

    const vRect = scene.rect(sx, y5, slotW, h5, { color: st.border, backgroundColor: st.bg, strokeWidth: f.status === 'closed' ? 1.2 : 1.5, cornerRadius: 8, roughness: 0 });
    const vDot = scene.ellipse(sx + 10, y5 + 11, 8, 8, { color: st.dot, backgroundColor: st.dot, strokeWidth: 1, roughness: 0 });
    const vTitle = scene.text(sx + 23, y5 + 8, \`VERDICT · \${f.verdictTag}\`, { size: 10.5, color: st.badgeText, family: 2, width: slotW - 44 });
    const vArrow = scene.text(sx + slotW - 22, y5 + 7, '↗', { size: 13, color: st.badgeText, family: 2, width: 16, align: 'right' });
    const vDiv = divider(scene, sx + 10, y5 + 26, slotW - 20, { color: f.status === 'closed' ? '#e2e8f0' : st.border, opacity: 45, strokeWidth: 1 });
    const vText = scene.text(sx + 10, y5 + 32, f.verdictText, { size: 11.2, color: INK, family: 2, width: slotW - 18 });
    const vDivEls = Array.isArray(vDiv?.elements) ? vDiv.elements : [vDiv];
    verdictBlocks[f.id] = scene.group([vRect, vDot, vTitle, vArrow, ...vDivEls, vText])
      .withBindingTarget(vRect)
      .withSemanticId({ kind: 'node', id: f.id, title: \`\${f.title} — Verdict\` });
  }

  const bottomY = y5 + h5 + 56, bottomGap = 24;
  const leftW = Math.round(verdictBlocks.f4.bounds.right - x0);
  const rightW = totalW - leftW - bottomGap, bottomH = 102;
  const courseRect = scene.rect(x0, bottomY, leftW, bottomH, { color: '#2563eb', backgroundColor: '#ffffff', strokeWidth: 1.4, cornerRadius: 8, roughness: 0 });
  const courseTitle = scene.text(x0 + 16, bottomY + 12, 'Findings and direction since Dec 6, 2026', { size: 14.5, color: INK, family: 2 });
  courseRect.customData = { locusSemanticId: { kind: 'node', id: 'course', anchor: true } };
  courseTitle.customData = { locusSemanticId: 'course' };

  const bx = x0 + leftW + bottomGap;
  const pendingRect = scene.rect(bx, bottomY, rightW, bottomH, { color: '#d97706', backgroundColor: '#ffffff', strokeWidth: 1.3, cornerRadius: 8, roughness: 0 });
  const pendingTitle = scene.text(bx + 16, bottomY + 12, 'Pending assumptions (4 of 39)', { size: 14.5, color: INK, family: 2 });
  segmentBar(scene, bx + 16, bottomY + 38, rightW - 32, 3, 4, { height: 9, filledColor: '#d97706', emptyColor: '#f1f5f9', emptyStrokeColor: BORDER, label: '3 block / 1 allow_dev', labelColor: '#92400e', labelSize: 11.5, labelFamily: MONOSPACE, roughness: 0 });
  const pendingBlock = new PlacedBlock([pendingRect, pendingTitle], boundsFor([pendingRect, pendingTitle])).withBindingTarget(pendingRect);

  const ax3 = Math.round(verdictBlocks.f3.bounds.centerX);
  const arrowF3 = scene.arrow([[ax3, Math.round(verdictBlocks.f3.bounds.bottom + 2)], [ax3, bottomY - 2]], { color: '#2563eb', strokeWidth: 1.5, roughness: 0 });
  const labelF3 = scene.text(ax3 + 10, Math.round((verdictBlocks.f3.bounds.bottom + bottomY) / 2) - 8, 'Dec 6 change', { size: 11.5, color: '#2563eb', family: 2 });

  return {
    schemaVersion: 1,
    id: 'ml-experiment-families',
    title: 'ML and algorithmic experiment families',
    question: 'Which hypothesis families were tested and why did no candidates reach Engine?',
    scene,
    nodes: [
      ...families.map(f => ({
        id: f.id,
        label: \`\${f.title} — Verdict\`,
        details: \`## \${f.verdictTag}\\n\\n\${f.verdictText}\`,
        detailsFormat: 'commonmark-v1',
        sources: [\`experiments/\${f.id}/summary.md:1-20\`],
        ...(f.id === 'f1' ? { materials: ['materials/f1-verdict.md'] } : {}),
      })),
      {
        id: 'course',
        label: 'Findings and direction since Dec 6, 2026',
        details: 'Switch to executable forward_exec_* targets and the ADR-010 v3 baseline.',
        detailsFormat: 'commonmark-v1',
        sources: ['docs/adr/ADR-010.md:1-50'],
      },
      {
        id: 'pending',
        label: 'Pending assumptions',
        block: pendingBlock,
        details: 'Three block assumptions and one allow_dev.',
        sources: ['docs/assumptions.md:1-40'],
      },
    ],
    relations: [
      {
        id: 'f3-to-course',
        from: 'f3',
        to: 'course',
        label: 'Dec 6 change',
        elements: [arrowF3, labelF3],
        details: 'The Dec 6 review retired forward_close_return.',
        sources: ['docs/adr/ADR-010.md:10-25'],
      },
    ],
  };
};
`;
}

test('draw-scene-v1 compiles real 7-family Draw Scene with withSemanticId, customData, block, relations and materials', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'locus-draw-scene-real-'));
  try {
    const filePath = join(dir, 'ml-experiment-families.mjs');
    const sourceText = buildSevenFamilyRealCaseModule({ useCreateRequire: false });
    await writeFile(filePath, sourceText, 'utf8');

    const executed = await runMjsDiagramSource({
      filePath,
      bytes: Buffer.from(sourceText, 'utf8'),
      extractMaterials: extractInlineMaterials,
    });
    assert.ok(executed.materials);
    assert.deepEqual(executed.materials.items.f1, ['materials/f1-verdict.md']);

    const { model, chain, scene } = compileDrawSceneSource(executed.source, executed.drawBindings, { validated: true });
    assert.equal(model.presentationProfile, DRAW_SCENE_PROFILE);
    assert.equal(model.nodes.length, 9);
    assert.equal(model.edges.length, 1);
    assert.equal(model.nodes[0].technical?.language, undefined);
    const localized = compileDrawSceneSource({ ...executed.source, title: cyrillicName }, executed.drawBindings, { validated: true });
    assert.equal(localized.model.nodes[0].technical?.language, 'ru');
    assert.equal(chain.views[0].presentationProfile, DRAW_SCENE_PROFILE);

    // Every arrow gets explicit elbowed: false so Excalidraw restore never introduces undefined own keys.
    const arrowEl = scene.elements.find(el => el.type === 'arrow');
    assert.equal(arrowEl.elbowed, false);

    // Build and round-trip portable bundle.
    const bundle = await createChainBundle({ model, chain, scenes: { [model.id]: scene } });
    assert.equal(bundle.manifest.version, 4);
    assert.equal(bundle.manifest.semanticMappingVersion, 2);
    const loaded = await loadChainBundle(JSON.stringify(bundle));
    assert.equal(loaded.model.id, 'ml-experiment-families');
    const loadedScene = loaded.scenes[model.id];

    // Guarded template-only helpers do not crash on draw-scene-v1.
    assert.deepEqual(legendStyleDiagnostics(loaded.model), []);
    assert.equal(legendReferencedNodeIds(loaded.model).size, 0);
    assert.deepEqual(inspectAreaLayout(loaded.model, loadedScene.elements), []);

    // Clicking verdict card text opens f1 Inspector via resolveHit.
    const f1Text = loadedScene.elements.find(el => el.type === 'text' && el.text.includes('VERDICT · Closed'));
    assert.ok(f1Text);
    const hit = resolveHit(loaded.model, loadedScene.elements, { x: f1Text.x + 10, y: f1Text.y + 5 });
    assert.equal(hit.valid, true);
    assert.deepEqual(hit.focus, { kind: 'node', id: 'f1' });

    // Edge label was promoted to role: 'label', so edge drilldownAnchor and focusStrokes work.
    const byId = new Map(loadedScene.elements.map(el => [el.id, el]));
    const edgeLabelEl = findSemanticElement(byId, 'edge', 'f3-to-course', 'label');
    assert.ok(edgeLabelEl);
    assert.ok(drilldownAnchor(byId, 'f1', 1));
    assert.ok(drilldownAnchor(byId, 'f3-to-course', 1));

    const indexes = indexModel(loaded.model);
    const strokes = focusStrokes(loadedScene.elements, indexes, { kind: 'node', id: 'f3' });
    assert.ok(strokes.length >= 2); // f3 shape + f3-to-course arrow + course shape
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('canvas-source-worker resolves createRequire("@locus-forge/locus-draw") from an external directory and shares PlacedBlock', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'locus-draw-scene-cjs-'));
  try {
    const filePath = join(dir, 'external-cjs.mjs');
    const sourceText = buildSevenFamilyRealCaseModule({ useCreateRequire: true });
    await writeFile(filePath, sourceText, 'utf8');

    const executed = await runMjsDiagramSource({
      filePath,
      bytes: Buffer.from(sourceText, 'utf8'),
      extractMaterials: extractInlineMaterials,
    });
    const { model, scene } = compileDrawSceneSource(executed.source, executed.drawBindings, { validated: true });
    assert.equal(model.nodes.length, 9);
    // f1..f7 were bound via PlacedBlock.withSemanticId inside the createRequire module!
    assert.ok(findSemanticElement(scene.elements, 'node', 'f1'));
    assert.ok(findSemanticElement(scene.elements, 'node', 'f7'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('draw-scene-v1 semantic admission protects identity, text and arrow direction across Edit/Save/Reopen while permitting cosmetic edits', async () => {
  const scene = new Scene({ style: 'default', seed: 11, now: SCENE_EPOCH });
  const aRect = scene.rect(20, 20, 180, 70, { color: '#2563eb', backgroundColor: '#eff6ff', roughness: 0 });
  const aTitle = scene.text(30, 35, 'Alpha Card', { size: 14, color: '#0f172a', family: 2 });
  const aBlock = scene.group([aRect, aTitle]).withBindingTarget(aRect);
  const bRect = scene.rect(280, 20, 180, 70, { color: '#0f766e', backgroundColor: '#f0fdfa', roughness: 0 });
  const arrow = scene.arrow([[200, 55], [280, 55]], { color: '#2563eb', strokeWidth: 1.5, roughness: 0 });
  const deco = scene.rect(20, 140, 100, 40, { color: '#94a3b8', roughness: 0 });

  const prepared = prepareDrawSceneExport({
    id: 'edit-check',
    title: 'Edit Check',
    scene,
    nodes: [
      { id: 'alpha', label: 'Alpha', block: aBlock, details: 'Alpha details' },
      { id: 'beta', label: 'Beta', elements: [bRect], details: 'Beta details' },
    ],
    relations: [
      { id: 'a-to-b', from: 'alpha', to: 'beta', label: 'feeds', elements: [arrow] },
    ],
  });
  const { model, chain, scene: compiledScene } = compileDrawSceneSource(prepared.source, prepared.drawBindings);
  const savedBundle = await createChainBundle({ model, chain, scenes: { [model.id]: compiledScene } });
  const baseline = savedBundle.scenes[model.id];

  // 1. Cosmetic edits (move, resize, restyle, add/delete decorative element) pass Save & Reopen.
  const cosmetic = structuredClone(baseline);
  const movedA = cosmetic.elements.find(el => el.id === aRect.id);
  movedA.x += 50;
  movedA.y += 30;
  movedA.width += 20;
  movedA.backgroundColor = '#dbeafe';
  cosmetic.elements = cosmetic.elements.filter(el => el.id !== deco.id);
  cosmetic.elements.push({
    ...structuredClone(deco),
    id: 'user-added-note',
    x: 40,
    y: 200,
  });
  const savedCosmetic = await createChainBundle({ model, chain, scenes: { [model.id]: cosmetic }, baselineScenes: { [model.id]: baseline } });
  const reopenedCosmetic = await loadChainBundle(JSON.stringify(savedCosmetic));
  assert.equal(reopenedCosmetic.scenes[model.id].elements.find(el => el.id === aRect.id).x, aRect.x + 50);

  // 2. Editing text on a mapped text element is rejected under baseline.
  const textDrift = structuredClone(baseline);
  const editedTitle = textDrift.elements.find(el => el.id === aTitle.id);
  editedTitle.text = 'Tampered';
  editedTitle.originalText = 'Tampered';
  const textResult = inspectSavedSemanticScene(model, textDrift, { baselineScene: baseline });
  assert.equal(textResult.valid, false);
  assert.ok(textResult.diagnostics.some(d => d.code === 'NODE_LABEL_CHANGED'));

  // 3. Reversing a mapped arrow's arrowheads is rejected under baseline.
  const arrowDrift = structuredClone(baseline);
  const reversedArrow = arrowDrift.elements.find(el => el.id === arrow.id);
  reversedArrow.startArrowhead = 'arrow';
  reversedArrow.endArrowhead = null;
  const arrowResult = inspectSavedSemanticScene(model, arrowDrift, { baselineScene: baseline });
  assert.equal(arrowResult.valid, false);
  assert.ok(arrowResult.diagnostics.some(d => d.code === 'EDGE_DIRECTION_CHANGED'));

  // 4. Duplicating a mapped non-anchor part (Cmd+D) is rejected under baseline.
  const dupPart = structuredClone(baseline);
  dupPart.elements.push({ ...structuredClone(aTitle), id: 'cloned-part-id', customData: structuredClone(baseline.elements.find(el => el.id === aTitle.id).customData) });
  const dupResult = inspectSavedSemanticScene(model, dupPart, { baselineScene: baseline });
  assert.equal(dupResult.valid, false);
  assert.ok(dupResult.diagnostics.some(d => d.code === 'DUPLICATE_MAPPING'));

  // 5. Soft-deleting a mapped part and stripping its customData is rejected under baseline.
  const strippedDelete = structuredClone(baseline);
  const targetPart = strippedDelete.elements.find(el => el.id === aTitle.id);
  targetPart.isDeleted = true;
  delete targetPart.customData;
  const delResult = inspectSavedSemanticScene(model, strippedDelete, { baselineScene: baseline });
  assert.equal(delResult.valid, false);
  assert.ok(delResult.diagnostics.some(d => d.code === 'DELETED_MAPPING'));

  // 6. Grouping an unmapped child with a mapped anchor resolves clicks on the child to the anchor's node.
  const grouped = structuredClone(baseline);
  const groupId = 'shared-group-1';
  grouped.elements.find(el => el.id === bRect.id).groupIds = [groupId];
  grouped.elements.push({ ...structuredClone(deco), id: 'grouped-child', groupIds: [groupId] });
  const sel = resolveSavedSemanticSelection(model, grouped, ['grouped-child']);
  assert.equal(sel.valid, true);
  assert.deepEqual(sel.nodeIds, ['beta']);

  // 7. Decorative element with a spoofed canonical ID cannot hijack findSemanticElement.
  const spoofed = structuredClone(baseline);
  spoofed.elements.unshift({ ...structuredClone(deco), id: semanticElementId('node', 'alpha') });
  assert.equal(findSemanticElement(spoofed.elements, 'node', 'alpha')?.id, aRect.id);
  assert.equal(findSemanticElement(new Map(spoofed.elements.map(el => [el.id, el])), 'node', 'alpha')?.id, aRect.id);

  // 8. Edge without explicit text label still resolves a drilldownAnchor via arrow midpoint.
  const byId = new Map(baseline.elements.map(el => [el.id, el]));
  assert.ok(drilldownAnchor(byId, 'a-to-b', 1));
});

test('draw-scene-v1 tolerates indentedTree slash-IDs in passive bindings and rejects bad bindings/conflicts cleanly', () => {
  const scene = new Scene({ style: 'default', seed: 19, now: SCENE_EPOCH });
  const tree = layout.indentedTree(scene, {
    id: 'overview',
    name: 'Overview/',
    kind: 'folder',
    children: [
      { id: 'src/app.js', name: 'src/app.js', kind: 'file' },
    ],
  }, { x: 20, y: 20 });
  assert.ok(tree.rows['src/app.js']);

  // Passive slash-ID `src/app.js` does not break validation when explicit valid nodes are declared.
  const prepared = prepareDrawSceneExport({
    id: 'tree-check',
    title: 'Tree Check',
    scene,
    nodes: [{ id: 'overview', label: 'Overview', details: 'Root folder.' }],
  });
  const compiled = compileDrawSceneSource(prepared.source, prepared.drawBindings);
  assert.equal(compiled.model.nodes.length, 1);

  // Conflicting aliases on relations are rejected identically to nodes.
  const rScene = new Scene({ style: 'default', seed: 21, now: SCENE_EPOCH });
  const n1 = rScene.rect(0, 0, 100, 50);
  const n2 = rScene.rect(180, 0, 100, 50);
  const arr = rScene.arrow([[100, 25], [180, 25]]);
  assert.throws(
    () => compileDrawSceneSource(prepareDrawSceneExport({
      id: 'rel-conflict',
      title: 'Rel Conflict',
      scene: rScene,
      nodes: [
        { id: 'n1', label: 'N1', elements: [n1] },
        { id: 'n2', label: 'N2', elements: [n2] },
      ],
      relations: [
        { id: 'e1', from: 'n1', to: 'n2', label: 'One', title: 'Two', elements: [arr] },
      ],
    }).source),
    error => error.diagnostics?.some(d => d.code === 'CONFLICTING_FIELDS'),
  );

  // Unbound node fails with DRAW_SCENE_UNBOUND_NODE.
  assert.throws(
    () => compileDrawSceneSource(prepareDrawSceneExport({
      id: 'unbound-check',
      title: 'Unbound',
      scene: rScene,
      nodes: [{ id: 'missing', label: 'Missing' }],
    }).source),
    error => error.diagnostics?.some(d => d.code === 'DRAW_SCENE_UNBOUND_NODE'),
  );

  // Overlapping bindings across two nodes fail with DRAW_SCENE_OVERLAPPING_BINDING.
  assert.throws(
    () => compileDrawSceneSource(prepareDrawSceneExport({
      id: 'overlap-check',
      title: 'Overlap',
      scene: rScene,
      nodes: [
        { id: 'n1', label: 'N1', elements: [n1] },
        { id: 'n2', label: 'N2', elements: [n1] },
      ],
    }).source),
    error => error.diagnostics?.some(d => d.code === 'DRAW_SCENE_OVERLAPPING_BINDING'),
  );
});

test('compileCanvasSourceFile rejects duplicate JSON keys in CLI mode and admits draw-scene-v1 attachments', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'locus-draw-scene-attach-'));
  try {
    const dupScript = `process.stdout.write('{"id":"x","title":"A","title":"B","scene":{"type":"excalidraw","version":2,"elements":[]}}');`;
    const dupPath = join(dir, 'dup.mjs');
    await assert.rejects(
      () => compileCanvasSourceFile({ filePath: dupPath, bytes: Buffer.from(dupScript, 'utf8'), sourceFormat: 'mjs' }),
      error => error.diagnostics?.some(d => d.code === 'DUPLICATE_JSON_KEY'),
    );

    const validScript = `import { Scene, SCENE_EPOCH } from '@locus-forge/locus-draw';
export default () => {
  const scene = new Scene({ style: 'default', seed: 3, now: SCENE_EPOCH });
  const r = scene.rect(0, 0, 120, 60);
  return { id: 'child-draw', title: 'Child Draw', scene, nodes: [{ id: 'c1', label: 'Child 1', elements: [r] }] };
};`;
    const compiled = await compileCanvasSourceFile({
      filePath: join(dir, 'child-draw.mjs'),
      bytes: Buffer.from(validScript, 'utf8'),
      sourceFormat: 'mjs',
    });
    assert.equal(compiled.model.presentationProfile, DRAW_SCENE_PROFILE);
    assert.ok(compiled.scene);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('buildDiagram enforces draw-scene-v1 text size at 100% in interactive mode and at Fit under singleScreen', async t => {
  const root = await mkdtemp(join(tmpdir(), 'locus-draw-scene-check-boundary-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const sourcePath = join(root, 'micro.mjs');
  await writeFile(sourcePath, `import { Scene, SCENE_EPOCH } from '@locus-forge/locus-draw';
export default () => {
  const scene = new Scene({ style: 'default', seed: 5, now: SCENE_EPOCH, background: '#ffffff' });
  const box = scene.rect(20, 20, 320, 120, { color: '#1f4f6b', backgroundColor: '#edf4f9', roughness: 0 });
  const tiny = scene.text(40, 50, 'Microscopic caption', { size: 6, family: 2, color: '#0f2738' });
  return {
    id: 'micro-boundary',
    title: 'Microscopic boundary',
    scene,
    nodes: [{ id: 'n1', label: 'Node 1', elements: [box, tiny], details: 'Details', sources: ['a.js:1'] }],
  };
};
`, 'utf8');
  const makeDouble = fitZoom => async ({ chain, scenes }) => {
    const viewId = chain.rootViewId;
    return {
      ok: true, mode: 'build', viewport: { width: 1600, height: 1000 }, staticDelivery: false,
      scenes: { [viewId]: scenes[viewId] },
      images: { [viewId]: Buffer.from('diagnostic-png').toString('base64') },
      checks: [{ viewId, testDouble: true }],
      layoutDiagnostics: [{ viewId, diagnostics: [] }],
      diagramMeasurements: {
        [viewId]: {
          viewport: { width: 1600, height: 1000 },
          png: { width: 1600, height: 1000 },
          deviceScaleFactor: 1,
          fitZoom,
          fontsAvailable: true,
          text: {},
          overflows: [],
        },
      },
    };
  };

  const interactiveOut = join(root, 'out-interactive');
  await assert.rejects(
    buildDiagram({ sourcePath, outputDir: interactiveOut, chromiumPath: '/unused' }, {
      browserBuilder: makeDouble(1.6),
      browserRestorer: async () => null,
    }),
    error => error.diagnostics?.some(row => row.code === 'TEXT_AT_100_PERCENT_MIN' && row.severity === 'error'),
  );
  const interactiveReport = JSON.parse(await readFile(join(interactiveOut, 'check.json'), 'utf8'));
  assert.equal(interactiveReport.readingMode, 'interactive');
  assert.equal(interactiveReport.readingZoom, 1);
  assert.deepEqual(interactiveReport.fit, { zoom: 1.6, minTextPxByRole: {} });
  for (const code of ['FIT_ZOOM_MIN', 'FIT_ZOOM_WARNING', 'RENDERED_TEXT_MIN']) {
    assert.equal(interactiveReport.checks.find(row => row.code === code), undefined);
  }
  assert.deepEqual(interactiveReport.checks.find(row => row.code === 'TEXT_AT_100_PERCENT_MIN'), {
    code: 'TEXT_AT_100_PERCENT_MIN', severity: 'error', passed: false, ids: [], value: 6, limit: { min: 9 },
  });

  const singleOut = join(root, 'out-single');
  await assert.rejects(
    buildDiagram({ sourcePath, outputDir: singleOut, singleScreen: true, chromiumPath: '/unused' }, {
      browserBuilder: makeDouble(0.8),
      browserRestorer: async () => null,
    }),
    error => error.diagnostics?.some(row => row.code === 'RENDERED_TEXT_MIN' && row.severity === 'error'),
  );
  const singleReport = JSON.parse(await readFile(join(singleOut, 'check.json'), 'utf8'));
  assert.equal(singleReport.readingMode, 'single-screen');
  assert.equal(singleReport.readingZoom, undefined);
  assert.deepEqual(singleReport.fit, { zoom: 0.8, minTextPxByRole: {} });
  assert.equal(singleReport.checks.find(row => row.code === 'FIT_ZOOM_MIN').severity, 'error');
  assert.equal(singleReport.checks.find(row => row.code === 'FIT_ZOOM_MIN').passed, true);
  assert.equal(singleReport.checks.find(row => row.code === 'FIT_ZOOM_WARNING').severity, 'warning');
  assert.equal(singleReport.checks.find(row => row.code === 'FIT_ZOOM_WARNING').passed, true);
  assert.deepEqual(singleReport.checks.find(row => row.code === 'RENDERED_TEXT_MIN'), {
    code: 'RENDERED_TEXT_MIN', severity: 'error', passed: false, ids: [], value: 4.8, limit: { min: 9 },
  });
  assert.equal(singleReport.checks.find(row => row.code === 'TEXT_AT_100_PERCENT_MIN'), undefined);
});

test('real Chromium buildDiagram and namesake buildTopicModule publish, protect manual Save edits, and pass official restore', { skip: !BROWSER_TESTS }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'locus-draw-scene-e2e-'));
  try {
    const topicDir = join(root, '.locus-map', 'ml-experiment-families');
    await mkdir(join(topicDir, 'materials'), { recursive: true });
    await writeFile(join(topicDir, 'materials', 'f1-verdict.md'), '# F1 Verdict\n\nDetailed backtest breakdown.\n', 'utf8');
    const sourcePath = join(topicDir, 'ml-experiment-families.mjs');
    await writeFile(sourcePath, buildSevenFamilyRealCaseModule({ useCreateRequire: false }), 'utf8');

    // 1. Official buildDiagram with --out-dir (PNG + check.json + .locus-map.json + official Chromium restore).
    const outDir = join(root, 'build-out');
    const built = await buildDiagram({ sourcePath, outputDir: outDir });
    assert.equal(built.render, 'passed');
    const check = JSON.parse(await readFile(built.checkPath, 'utf8'));
    assert.equal(check.status, 'draft');
    assert.equal(check.readingMode, 'interactive');
    assert.equal(check.readingZoom, 1);
    assert.equal(typeof check.fit.zoom, 'number');
    assert.ok(check.fit.zoom > 0);
    assert.deepEqual(check.fit.minTextPxByRole, {});
    assert.deepEqual(check.checks.find(row => row.code === 'TEXT_AT_100_PERCENT_MIN'), {
      code: 'TEXT_AT_100_PERCENT_MIN', severity: 'error', passed: true, ids: [], value: 9, limit: { min: 9 },
    });
    for (const code of ['FIT_ZOOM_MIN', 'FIT_ZOOM_WARNING', 'RENDERED_TEXT_MIN']) {
      assert.equal(check.checks.find(row => row.code === code), undefined);
    }
    assert.ok(check.checks.some(row => row.code === 'OFFICIAL_RESTORE' && row.passed));
    const pngBytes = await readFile(built.pngPath);
    assert.ok(pngBytes.length > 5000);

    // 2. Namesake topic publication via buildTopicModule + Edit/Save protection.
    const firstPub = await buildTopicModule({ sourcePath });
    assert.equal(firstPub.publication, 'published');
    const publishedText = await readFile(firstPub.publishedBundlePath, 'utf8');
    const loaded = await loadChainBundle(publishedText);
    assert.equal(loaded.model.presentationProfile, DRAW_SCENE_PROFILE);
    assert.equal(loaded.model.nodes.length, 9);
    assert.ok(loaded.model.reading?.items?.f1?.length === 1);

    // Simulate a manual Viewer Save (moving f1 card by +40px) and verify rebuild preserves it as a candidate!
    const movedScene = structuredClone(loaded.scenes[loaded.model.id]);
    const f1Anchor = findSemanticElement(movedScene.elements, 'node', 'f1');
    f1Anchor.x += 40;
    const manualBundle = await createChainBundle({
      model: loaded.model,
      chain: loaded.chain,
      scenes: { [loaded.model.id]: movedScene },
      baselineScenes: loaded.scenes,
      assets: loaded.assets,
    });
    await writeFile(firstPub.publishedBundlePath, `${JSON.stringify(manualBundle)}\n`, 'utf8');

    const secondPub = await buildTopicModule({ sourcePath });
    assert.equal(secondPub.publication, 'candidate');
    assert.ok(secondPub.candidateBundlePath);
    const preserved = await loadChainBundle(await readFile(firstPub.publishedBundlePath, 'utf8'));
    assert.equal(findSemanticElement(preserved.scenes[preserved.model.id].elements, 'node', 'f1').x, f1Anchor.x);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('real Chromium draw-scene-v1 refuses microscopic text at 100% and enforces Fit text size under singleScreen', { skip: !BROWSER_TESTS }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'locus-draw-scene-text-min-'));
  try {
    // 1. Microscopic 6px text fails default interactive build via TEXT_AT_100_PERCENT_MIN without publishing a bundle.
    const microPath = join(root, 'micro.mjs');
    await writeFile(microPath, `import { Scene, SCENE_EPOCH } from '@locus-forge/locus-draw';
export default () => {
  const scene = new Scene({ style: 'default', seed: 7, now: SCENE_EPOCH, background: '#ffffff' });
  const box = scene.rect(20, 20, 420, 140, { color: '#1f4f6b', backgroundColor: '#edf4f9', roughness: 0 });
  const title = scene.text(40, 40, 'Service Node', { size: 18, family: 2, color: '#0f2738' });
  const tiny = scene.text(40, 90, 'Microscopic footnote', { size: 6, family: 2, color: '#526b7c' });
  return {
    id: 'micro-scene',
    title: 'Microscopic text check',
    scene,
    nodes: [{ id: 'svc', label: 'Service Node', elements: [box, title, tiny], details: 'Details', sources: ['src/app.js:1'] }],
  };
};
`, 'utf8');
    const microOut = join(root, 'out-micro');
    await assert.rejects(
      buildDiagram({ sourcePath: microPath, outputDir: microOut, readingPng: true }),
      error => error.diagnostics?.some(row => row.code === 'TEXT_AT_100_PERCENT_MIN'),
    );
    const microReport = JSON.parse(await readFile(join(microOut, 'check.json'), 'utf8'));
    assert.equal(microReport.status, 'failed');
    assert.equal(microReport.readingMode, 'interactive');
    assert.equal(microReport.readingZoom, 1);
    assert.equal(typeof microReport.fit.zoom, 'number');
    assert.ok(microReport.fit.zoom > 0);
    assert.deepEqual(microReport.fit.minTextPxByRole, {});
    for (const code of ['FIT_ZOOM_MIN', 'FIT_ZOOM_WARNING', 'RENDERED_TEXT_MIN']) {
      assert.equal(microReport.checks.find(row => row.code === code), undefined);
    }
    assert.deepEqual(microReport.checks.find(row => row.code === 'TEXT_AT_100_PERCENT_MIN'), {
      code: 'TEXT_AT_100_PERCENT_MIN', severity: 'error', passed: false, ids: [], value: 6, limit: { min: 9 },
    });
    assert.ok(!('readingPng' in microReport.outputs));
    await assert.rejects(readFile(join(microOut, 'micro-scene.reading.png')), { code: 'ENOENT' });
    await assert.rejects(readFile(join(microOut, 'micro-scene.locus-map.json')), { code: 'ENOENT' });

    // 2. 10px text on a 2000px-wide canvas (~0.75 Fit zoom -> ~7.5px at Fit): passes interactive without Fit rows, fails singleScreen on RENDERED_TEXT_MIN while FIT_ZOOM_MIN passes.
    const mediumPath = join(root, 'fit-text.mjs');
    await writeFile(mediumPath, `import { Scene, SCENE_EPOCH } from '@locus-forge/locus-draw';
export default () => {
  const scene = new Scene({ style: 'default', seed: 9, now: SCENE_EPOCH, background: '#ffffff' });
  const left = scene.rect(20, 20, 320, 120, { color: '#1f4f6b', backgroundColor: '#edf4f9', roughness: 0 });
  const leftText = scene.text(40, 50, 'Left Component', { size: 10, family: 2, color: '#0f2738' });
  const right = scene.rect(1700, 20, 320, 120, { color: '#1f4f6b', backgroundColor: '#edf4f9', roughness: 0 });
  const rightText = scene.text(1720, 50, 'Right Component', { size: 16, family: 2, color: '#0f2738' });
  return {
    id: 'fit-text-scene',
    title: 'Fit text check',
    scene,
    nodes: [
      { id: 'left', label: 'Left Component', elements: [left, leftText], details: 'Left', sources: ['src/left.js:1'] },
      { id: 'right', label: 'Right Component', elements: [right, rightText], details: 'Right', sources: ['src/right.js:1'] },
    ],
  };
};
`, 'utf8');
    const interactiveOut = join(root, 'out-fit-interactive');
    const interactiveBuilt = await buildDiagram({ sourcePath: mediumPath, outputDir: interactiveOut });
    assert.equal(interactiveBuilt.render, 'passed');
    const interactiveReport = JSON.parse(await readFile(interactiveBuilt.checkPath, 'utf8'));
    assert.equal(interactiveReport.checks.find(row => row.code === 'TEXT_AT_100_PERCENT_MIN').passed, true);
    for (const code of ['FIT_ZOOM_MIN', 'FIT_ZOOM_WARNING', 'RENDERED_TEXT_MIN']) {
      assert.equal(interactiveReport.checks.find(row => row.code === code), undefined);
    }
    assert.equal(typeof interactiveReport.fit.zoom, 'number');
    assert.ok(interactiveReport.fit.zoom > 0);
    assert.deepEqual(interactiveReport.fit.minTextPxByRole, {});

    const singleOut = join(root, 'out-fit-single');
    await assert.rejects(
      buildDiagram({ sourcePath: mediumPath, outputDir: singleOut, singleScreen: true }),
      error => error.diagnostics?.some(row => row.code === 'RENDERED_TEXT_MIN'),
    );
    const singleReport = JSON.parse(await readFile(join(singleOut, 'check.json'), 'utf8'));
    assert.equal(singleReport.status, 'failed');
    assert.equal(singleReport.readingMode, 'single-screen');
    assert.equal(singleReport.readingZoom, undefined);
    assert.equal(singleReport.checks.find(row => row.code === 'FIT_ZOOM_MIN').passed, true);
    assert.equal(singleReport.checks.find(row => row.code === 'FIT_ZOOM_WARNING').severity, 'warning');
    assert.equal(singleReport.checks.find(row => row.code === 'RENDERED_TEXT_MIN').severity, 'error');
    assert.equal(singleReport.checks.find(row => row.code === 'RENDERED_TEXT_MIN').passed, false);
    assert.equal(singleReport.checks.find(row => row.code === 'TEXT_AT_100_PERCENT_MIN'), undefined);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('draw-scene-v1 rejects removed readingTable field', () => {
  const scene = new Scene({ style: 'default', seed: 1 });
  const box = scene.rect(0, 0, 120, 60);
  const label = scene.text(12, 16, 'Alpha');
  scene.group([box, label]);
  const prepared = prepareDrawSceneExport({
    profile: DRAW_SCENE_PROFILE,
    id: 'no-reading-table',
    title: 'No Reading Table',
    scene,
    nodes: [{ id: 'a', label: 'Alpha', elements: [box, label] }],
    readingTable: { columns: [{ id: 'name', label: 'Name' }], rows: [{ nodeId: 'a', cells: { name: 'Alpha' } }] },
  });
  assert.throws(
    () => compileDrawSceneSource(prepared.source, prepared.drawBindings),
    error => error.diagnostics?.some(item => item.code === 'UNKNOWN_FIELD' && item.path === '/readingTable'),
  );
});

test('native Draw arrows bind both ways, preserve author choices and keep one editable caption', async () => {
  const scene = new Scene({ style: 'default', seed: 31, now: SCENE_EPOCH });
  const a = scene.rect(20, 20, 180, 80);
  const b = scene.rect(320, 20, 180, 80);
  const c = scene.ellipse(320, 220, 180, 80);
  const forward = scene.arrow([[203, 60], [317, 60]]);
  const label = scene.text(240, 30, 'Copy', { size: 16 });
  const down = scene.arrow([[410, 103], [410, 217]]);
  const note = scene.text(422, 148, 'Policy', { size: 16 });
  forward.startBinding = { elementId: a.id, focus: 0.2, gap: 3 };
  a.boundElements = [{ type: 'arrow', id: forward.id }];
  const input = {
    id: 'connected', title: 'Connected', scene,
    nodes: [a, b, c].map((element, i) => ({ id: 'card' + i, label: 'Card ' + i, elements: [element] })),
    relations: [
      { id: 'copy', from: 'card0', to: 'card1', label: 'Copy', elements: [forward, label] },
      { id: 'verify', from: 'card1', to: 'card2', label: 'Verify policy', elements: [down, note] },
    ],
  };
  const compile = () => {
    const prepared = prepareDrawSceneExport(input);
    return compileDrawSceneSource(prepared.source, prepared.drawBindings);
  };
  const { model, chain, scene: baseline } = compile();
  const packet = await createChainBundle({ model, chain, scenes: { connected: baseline } });
  const reopened = (await loadChainBundle(JSON.stringify(packet))).scenes.connected;
  const find = (el, source = reopened) => source.elements.find(part => part.id === el.id);
  assert.deepEqual(find(forward).startBinding, { elementId: a.id, focus: 0.2, gap: 3 });
  assert.deepEqual(find(forward).endBinding, { elementId: b.id, fixedPoint: [0, 0.5001], mode: 'inside' });
  assert.deepEqual(find(down).startBinding, { elementId: b.id, fixedPoint: [0.5001, 1], mode: 'inside' });
  assert.deepEqual(find(down).endBinding, { elementId: c.id, fixedPoint: [0.5001, 0], mode: 'inside' });
  assert.equal(find(b).boundElements.length, 2);
  for (const [arrow, start, end, caption] of [[forward, a, b, label], [down, b, c, note]]) {
    assert.equal(find(arrow).startBinding.elementId, start.id);
    assert.equal(find(arrow).endBinding.elementId, end.id);
    for (const card of [start, end]) assert.equal(find(card).boundElements.filter(ref => ref.id === arrow.id).length, 1);
    assert.deepEqual(find(arrow).boundElements, [{ id: caption.id, type: 'text' }]);
    assert.equal(find(caption).containerId, arrow.id);
    assert.equal(find(caption).originalText, caption.originalText);
    assert.equal(reopened.elements.filter(e => e.containerId === arrow.id).length, 1);
  }
  for (const change of [
    lookup => { lookup(forward).endBinding = null; },
    lookup => { lookup(forward).angle = Math.PI; },
    lookup => { lookup(c).boundElements.push({ type: 'text', id: label.id }); },
    lookup => { lookup(down).startBinding.elementId = a.id; },
    lookup => { lookup(b).boundElements = []; },
    lookup => { lookup(note).containerId = forward.id; },
    lookup => { lookup(label).containerId = null; },
  ]) {
    const modified = structuredClone(reopened);
    change(element => find(element, modified));
    assert.equal(inspectSavedSemanticScene(model, modified, { baselineScene: reopened }).valid, false);
  }
  for (const extra of [
    { ...find(label), id: 'extra', customData: {} },
    { ...find(a), id: 'third', customData: {} },
  ]) {
    const modified = { ...reopened, elements: [...reopened.elements, extra] };
    assert.equal(inspectSavedSemanticScene(model, modified).valid, false);
  }
  assert.equal(forward.endBinding ?? null, null, 'the source remains unchanged');
  const previous = { points: forward.points, x: forward.x, startArrowhead: forward.startArrowhead, endArrowhead: forward.endArrowhead };
  Object.assign(forward, { x: 317, points: [[0, 0], [-114, 0]] });
  assert.throws(compile, /points against/);
  Object.assign(forward, previous, { startArrowhead: 'arrow', endArrowhead: null });
  assert.throws(compile, /points against/);
  Object.assign(forward, previous);
  forward.startBinding.elementId = c.id;
  assert.throws(compile, error => error.diagnostics?.some(d => d.code === 'DRAW_SCENE_INVALID_BINDING'));
});

test('draw-scene-v1 validates optional diagramType, rejects invalid values/getters, and forwards it through compilation', () => {
  const scene = new Scene({ style: 'default', seed: 3 });
  const box = scene.rect(20, 20, 180, 80, { strokeColor: '#475569' });
  const label = scene.text(40, 48, 'Gateway', { width: 140, size: 16, family: 2 });
  scene.group([box, label]);
  const base = {
    profile: 'draw-scene-v1',
    id: 'scene-dt',
    title: 'Scene Diagram Type',
    scene: scene.toSnapshot(),
    nodes: [{ id: 'gateway', label: 'Gateway', elementIds: [box.id, label.id], anchorId: box.id }],
    relations: [],
  };

  const validated = validateDrawSceneSource({ ...base, diagramType: 'dataflow' });
  assert.equal(validated.diagramType, 'dataflow');
  const compiled = compileDrawSceneSource(validated, null, { validated: true });
  assert.equal(compiled.diagramType, 'dataflow');

  const withUndefined = validateDrawSceneSource({ ...base, diagramType: undefined });
  assert.equal(Object.hasOwn(withUndefined, 'diagramType'), false);

  for (const bad of ['', ' dataflow', '__proto__', '<bad>', 'a'.repeat(65), null, 7]) {
    assert.throws(
      () => validateDrawSceneSource({ ...base, diagramType: bad }),
      error => error.diagnostics?.some(row => row.code === 'INVALID_DIAGRAM_TYPE' && row.path === '/diagramType'),
      String(bad),
    );
  }

  let getterRan = false;
  const withGetter = { ...base };
  Object.defineProperty(withGetter, 'diagramType', {
    enumerable: true,
    get() {
      getterRan = true;
      return 'dataflow';
    },
  });
  assert.throws(
    () => validateDrawSceneSource(withGetter),
    error => error.diagnostics?.some(row => row.code === 'INVALID_DIAGRAM_TYPE' && row.path === '/diagramType'),
  );
  assert.equal(getterRan, false);
});
