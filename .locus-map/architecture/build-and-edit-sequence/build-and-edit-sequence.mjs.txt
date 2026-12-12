// From the repository root, run this module with --export-png .locus-map/renders/03-build-and-edit-sequence.png.
import { writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseAndValidate } from '../../../src/contract/index.js';
import { parseAndValidateChain } from '../../../src/chain/index.js';
import { runBrowserBuild, runBrowserRestore } from '../../../src/authoring/browserBuild.mjs';
import { readInlineMaterials } from '../../../src/authoring/readDetailsFiles.mjs';
import { loadChainBundle, saveChainBundle } from '../../../src/bundle/chain.js';
import { compareBuiltScenes } from '../../../scripts/traceability/built-scene.mjs';

const topicDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(topicDir, '../../..');
const id = 'build-and-edit-sequence';
const title = 'Build & Edit Sequence';
const question = 'How does a topic become an editable map, and what confirms that a layout change reached disk?';
const presentationProfile = 'editorial-v2';
const bundlePath = join(topicDir, id + '.locus-map.json');

const participants = [
  {
    id: 'user', label: 'User / Agent', icon: 'person', kind: 'actor', type: 'Person',
    body: 'Write a topic source, build it and open the map. Select a card to inspect its sources. Switch to **Edit** to change the layout.',
    sources: ['skills/locus-map/SKILL.md', 'docs/VIEWER-LAUNCH.md'],
  },
  {
    id: 'cli-builder', label: 'CLI & builder', icon: 'arch_terminal_03-01', kind: 'component', type: 'Component',
    body: 'The CLI selects the builder. For a namesake module the builder reads the project catalog, loads the source, packs the materials and checks the result before publishing.',
    sources: ['scripts/build-map.mjs:105-131', 'scripts/lib/topic-map-build.mjs'],
    materials: ['docs/DIAGRAM-SOURCE.md'],
  },
  {
    id: 'draw-chrome', label: 'Locus Draw & Chrome', icon: 'arch_browser_03-02', kind: 'external-system', type: 'Software System',
    body: 'Locus Draw lays out the diagram. Headless Chrome renders the scene with official Excalidraw and checks that the saved scene can be restored.',
    sources: ['src/adapter/skeleton.js:17-55', 'src/authoring/browserBuild.mjs'],
    materials: ['docs/SCENE-ADAPTER.md'],
  },
  {
    id: 'viewer', label: 'Map viewer', icon: 'arch_inspector_03-11', kind: 'component', type: 'Component',
    body: 'The local viewer opens a saved diagram on port 8181 by default. It shows the card notes and sources, keeps pending layout edits and submits the edited scene on **Save**.',
    sources: ['src/viewer/DiagramViewer.jsx', 'src/viewer/chainEditorSession.js'],
    materials: ['docs/VIEWER.md'],
  },
  {
    id: 'admission-store', label: 'Map storage', icon: 'arch_folder_03-09', kind: 'database', type: 'Data Store',
    body: 'The bundle and file checks protect the meaning of the map and its current revision. A writer holds a lock, keeps a backup and reads the replacement back before confirming the save.',
    sources: ['src/bundle/chain.js', 'src/bundle/localDocument.mjs:196-315'],
    materials: ['docs/LOCAL-DOCUMENT.md', 'docs/BUNDLE-FORMAT.md'],
  },
];

const messages = [
  ['m1-build-cmd', 'user', 'cli-builder', 'Build topic',
    'Run `locus-map build --source` with the topic module. The CLI routes a namesake module to the topic builder.', 'scripts/build-map.mjs:105-131'],
  ['m2-compile-render', 'cli-builder', 'draw-chrome', 'Render model',
    'The builder compiles nodes, relations and materials, then requests a browser render.', 'src/authoring/buildDiagram.mjs'],
  ['m3-return-scene', 'draw-chrome', 'cli-builder', 'Scene and PNG',
    'The browser returns the scene and preview. The builder checks text fit, placement and routes.', 'src/authoring/diagramChecks.js'],
  ['m4-write-restore', 'cli-builder', 'admission-store', 'Verify and publish the map',
    'The builder reopens the staged bundle and compares its restored scene. If a manual save must be preserved, it writes a separate candidate.', 'scripts/lib/topic-map-build.mjs', 'src/authoring/buildDiagram.mjs:340-375'],
  ['m5-open-viewer', 'user', 'viewer', 'Open the map',
    'Start the local workspace with `locus-map view`, select a project and open its saved page.', 'docs/VIEWER-LAUNCH.md'],
  ['m6-read-lock', 'viewer', 'admission-store', 'Request file',
    'A writable session requests a lock on the document. Another viewer can still read the saved version.', 'src/bundle/localDocument.mjs:196-242'],
  ['m7-return-geometry', 'admission-store', 'viewer', 'Map and revision',
    'The viewer restores the stored geometry and keeps the revision for its next save. Select a card to inspect its evidence.', 'src/bundle/chain.js', 'src/bundle/localDocument.mjs:224-254'],
  ['m8-edit-save', 'user', 'viewer', 'Move a card and save',
    'Switch to **Edit**, move the card and choose **Save**. The editor captures the changed scene against its last acknowledged state.', 'src/viewer/chainEditorSession.js'],
  ['m9-admit-rename', 'viewer', 'admission-store', 'Save',
    'Save requires an unchanged revision and no semantic drift. The writer preserves a backup and atomically replaces the file.', 'src/adapter/semanticAdmission.js', 'src/bundle/localDocument.mjs:255-308'],
  ['m10-confirm-readback', 'admission-store', 'viewer', 'Confirm save',
    'The writer reads the file back and returns a new revision. The editor acknowledges the saved snapshot.', 'src/bundle/localDocument.mjs:306-322', 'src/viewer/chainEditorSession.js'],
];

const common = { status: 'current', evidence: [], bodyFormat: 'commonmark-v1' };
const nodes = participants.map(({ icon, materials, type, ...node }) => ({
  ...common, ...node,
  technical: { presentation: 'diagram-card-v1', type, responsibility: '', language: 'en',
    ...(node.kind === 'external-system' && { external: true }) },
}));
const edges = messages.map(([id, from, to, label, body, ...sources], i) => ({
  ...common, id, from, to, label, body, sources, kind: 'sequence', order: i + 1,
  ...(id === 'm9-admit-rename' && { condition: 'same revision, no drift' }),
}));
const layout = {
  mode: 'auto',
  nodeHints: Object.fromEntries(participants.map(({ id }, lane) => [id, { lane }])),
  presentation: {
    version: 1, routing: 'orthogonal',
    nodeSizes: Object.fromEntries(nodes.map(node => [node.id, 'normal'])),
    nodeAppearance: Object.fromEntries(participants.map(({ id, icon }) => [id, { iconId: icon, shape: 'card' }])),
    relations: Object.fromEntries(edges.map(edge => [edge.id, { display: true, line: 'solid', colour: 'default' }])),
  },
};
const baseModel = parseAndValidate({
  schemaVersion: 2, presentationProfile, id, title, description: question, nodes, edges,
  layout: { family: 'sequence', ...layout }, assets: {}, evidence: {},
});
const packedMaterials = await readInlineMaterials({
  items: Object.fromEntries(participants.filter(p => p.materials).map(p => [
    p.id, p.materials.map(sourcePath => ({ sourcePath })),
  ])),
  sourcePaths: {},
}, { baseDir: topicDir, sourceRoot: repoRoot, model: baseModel });
const model = parseAndValidate({ ...baseModel, assets: packedMaterials.metadata, reading: packedMaterials.reading });
const chain = parseAndValidateChain({
  schemaVersion: 3, question, rootViewId: id,
  views: [{ id, title, question, family: 'sequence', presentationProfile, maxNodes: nodes.length,
    nodeIds: nodes.map(node => node.id), edgeIds: edges.map(edge => edge.id), layout }],
  links: [],
}, model);

const args = process.argv.slice(2);
const exportIdx = args.indexOf('--export-png');
const pngOut = exportIdx !== -1 ? resolve(args[exportIdx + 1]) : null;

const rendered = await runBrowserBuild({
  projectRoot: repoRoot,
  model,
  chain,
  staticDelivery: Boolean(pngOut),
  ...(pngOut ? {} : { frameToViewport: true }),
  viewport: { width: 1600, height: 1000 },
  timeoutMs: 90_000,
});

const viewId = chain.rootViewId;
const bundleText = await saveChainBundle({
  model,
  chain,
  scenes: rendered.scenes,
  assets: packedMaterials.assets,
});

// Verify bundle readback and official Excalidraw restore before publishing.
const loaded = await loadChainBundle(bundleText);
const restored = await runBrowserRestore({
  projectRoot: repoRoot,
  bundle: bundleText,
  viewport: { width: 1600, height: 1000 },
  timeoutMs: 90_000,
});
const comparison = compareBuiltScenes(loaded.model, loaded.chain, rendered.scenes, restored.scenes, {
  boundary: 'official-restore',
});
if (!comparison.matches) {
  throw new Error('Official restore differed from built sequence scene: ' + JSON.stringify(comparison.views));
}

await writeFile(bundlePath, `${bundleText}\n`, 'utf8');

if (pngOut) {
  await writeFile(pngOut, Buffer.from(rendered.images[viewId], 'base64'));
}

console.log(JSON.stringify({
  ok: true,
  family: 'sequence',
  bundlePath,
  ...(pngOut ? { pngOut } : {}),
  nodes: model.nodes.length,
  edges: model.edges.length,
  restoredMatches: comparison.matches,
}, null, 2));
