// Locus Map — Build, Inspect, Edit, Admission & Save Sequence (canonical family: "sequence")
// Rebuild with: node .locus-map/architecture/build-and-edit-sequence/build-and-edit-sequence.mjs
// Optional PNG export: node .locus-map/architecture/build-and-edit-sequence/build-and-edit-sequence.mjs --export-png .locus-map/renders/03-build-and-edit-sequence.png
// Citations verified against origin/dev commit 3dc7ff6.

import { readFile, writeFile } from 'node:fs/promises';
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
const bundlePath = join(topicDir, 'build-and-edit-sequence.locus-map.json');

const presentationProfile = 'compact-b-structure-v1';

const rawNodes = [
  {
    id: 'user',
    label: 'User / Agent',
    kind: 'actor',
    status: 'current',
    evidence: [],
    body: 'Frames a repository question, authors a namesake `.mjs` topic, runs `locus-map build`, inspects citations in the browser, and arranges cards in Edit mode.',
    bodyFormat: 'commonmark-v1',
    sources: [
      'skills/locus-map/SKILL.md:1-48',
      'docs/LOCAL-DOCUMENT.md:9-34',
    ],
    technical: {
      presentation: 'explained-v4',
      type: 'Person',
      responsibility: 'Authors topic sources, runs builds, inspects evidence, and saves layout edits.',
    },
  },
  {
    id: 'cli-builder',
    label: 'CLI & Builder',
    kind: 'component',
    status: 'current',
    evidence: [],
    body: 'Executes `scripts/locus-map.mjs build --source`, injects `{ project }` into namesake `.mjs` topics via `buildTopicModule`, compiles the canonical model, and publishes safely without overwriting manual Viewer Save edits.',
    bodyFormat: 'commonmark-v1',
    sources: [
      'scripts/locus-map.mjs:144-144',
      'scripts/lib/topic-map-build.mjs:90-264',
      'src/authoring/buildDiagram.mjs:115-220',
    ],
    technical: {
      presentation: 'explained-v4',
      type: 'Component',
      responsibility: 'Compiles topic modules, packs inline materials, and publishes verified bundles.',
    },
  },
  {
    id: 'draw-chrome',
    label: 'Locus Draw + Chrome',
    kind: 'external-system',
    status: 'current',
    evidence: [],
    body: 'Runs inside a bounded headless Chrome worker (`runBrowserBuild` / `runBrowserRestore`) with pinned `@locus-forge/locus-draw` and official Excalidraw to measure cards, route edges, export PNGs, and verify cold restore.',
    bodyFormat: 'commonmark-v1',
    sources: [
      'src/authoring/browserBuild.mjs:107-112',
      'src/adapter/index.js:21-33',
      'src/adapter/skeleton.js:15-57',
    ],
    technical: {
      presentation: 'explained-v4',
      type: 'Software System',
      external: true,
      responsibility: 'Lays out scenes, exports PNG previews, and verifies official Excalidraw restore.',
    },
  },
  {
    id: 'viewer',
    label: 'React Viewer (:8181)',
    kind: 'component',
    status: 'current',
    evidence: [],
    body: 'Serves the library catalog and mounts `DiagramViewer` with official React Excalidraw, floating Inspector cards, `↘` navigation, and `createChainEditorSession` draft tracking.',
    bodyFormat: 'commonmark-v1',
    sources: [
      'scripts/lib/map-viewer-server.mjs:80-110',
      'src/viewer/DiagramViewer.jsx:103-140',
      'src/viewer/chainEditorSession.js:79-115',
    ],
    technical: {
      presentation: 'explained-v4',
      type: 'Component',
      responsibility: 'Renders saved scenes, surfaces Inspector citations, and submits edited drafts.',
    },
  },
  {
    id: 'admission-store',
    label: 'Admission & FS Store',
    kind: 'database',
    status: 'current',
    evidence: [],
    body: 'Enforces `inspectSavedSemanticScene` drift checks, single-writer file locks (`acquireDocumentLock`), revision tokens, backup creation, atomic temp-file rename, and disk readback confirmation.',
    bodyFormat: 'commonmark-v1',
    sources: [
      'src/adapter/semanticAdmission.js:223-260',
      'src/bundle/chain.js:199-230',
      'src/bundle/localDocument.mjs:255-315',
    ],
    technical: {
      presentation: 'explained-v4',
      type: 'Data Store',
      responsibility: 'Checks semantic admission, holds file write locks, and persists bundles atomically.',
    },
  },
];

const rawEdges = [
  {
    id: 'm1-build-cmd',
    from: 'user',
    to: 'cli-builder',
    label: 'Run locus-map build',
    kind: 'sequence',
    order: 1,
    status: 'current',
    evidence: [],
    body: 'User or agent invokes `locus-map build --source .locus-map/<topic>/<topic>.mjs`. `scripts/build-map.mjs` detects a namesake `.mjs` topic and routes it to `buildTopicModule`, which acquires a build lock and snapshots `{ project }`.',
    bodyFormat: 'commonmark-v1',
    sources: [
      'scripts/locus-map.mjs:144-144',
      'scripts/build-map.mjs:105-131',
      'scripts/lib/topic-map-build.mjs:90-138',
    ],
  },
  {
    id: 'm2-compile-render',
    from: 'cli-builder',
    to: 'draw-chrome',
    label: 'Compile model & render in Chrome',
    kind: 'sequence',
    order: 2,
    status: 'current',
    evidence: [],
    body: '`buildDiagram` executes the `.mjs` source in an isolated worker, extracts inline `materials`, compiles the canonical model/chain, and runs `runBrowserBuild` so Locus Draw and Excalidraw lay out and render the official scene.',
    bodyFormat: 'commonmark-v1',
    sources: [
      'src/authoring/buildDiagram.mjs:136-185',
      'src/authoring/buildDiagram.mjs:249-271',
      'src/authoring/browserBuild.mjs:107-109',
    ],
  },
  {
    id: 'm3-return-scene',
    from: 'draw-chrome',
    to: 'cli-builder',
    label: 'Return admitted scene & PNG',
    kind: 'sequence',
    order: 3,
    status: 'current',
    evidence: [],
    body: 'Headless Chrome returns the built scene, browser measurements, layout diagnostics, and 1600×1000 preview PNG. `evaluateDiagramChecks` checks fit, text overflow, collisions, and route diagnostics.',
    bodyFormat: 'commonmark-v1',
    sources: [
      'src/authoring/buildDiagram.mjs:250-280',
      'src/authoring/diagramChecks.js:1-60',
    ],
  },
  {
    id: 'm4-write-restore',
    from: 'cli-builder',
    to: 'admission-store',
    label: 'Write bundle & cold-restore check',
    kind: 'sequence',
    order: 4,
    status: 'current',
    evidence: [],
    body: 'Packages reading assets via `saveChainBundle`, writes the staged `.locus-map.json`, re-reads it with `loadChainBundle`, runs `runBrowserRestore` + `compareBuiltScenes`, and publishes safely (or writes a candidate in `artifacts/` if manual Viewer Save edits exist).',
    bodyFormat: 'commonmark-v1',
    sources: [
      'src/authoring/buildDiagram.mjs:288-320',
      'scripts/lib/topic-map-build.mjs:157-190',
    ],
  },
  {
    id: 'm5-open-viewer',
    from: 'user',
    to: 'viewer',
    label: 'Open library on :8181 & inspect',
    kind: 'sequence',
    order: 5,
    status: 'current',
    evidence: [],
    body: 'User opens the local viewer (`locus-map view` on `:8181`). `discoverLibrary` scans `.locus-map/` and `locus-map.toml`, pins `main` as default entry, and renders Inspector details, `path:line` citations, and `:8182` original HTML links.',
    bodyFormat: 'commonmark-v1',
    sources: [
      'scripts/locus-map.mjs:151-155',
      'scripts/lib/project-catalog.mjs:1173-1285',
      'src/viewer/Inspector.jsx:66-140',
    ],
  },
  {
    id: 'm6-read-lock',
    from: 'viewer',
    to: 'admission-store',
    label: 'Read bundle & acquire write lock',
    kind: 'sequence',
    order: 6,
    status: 'current',
    evidence: [],
    body: 'Project mode opens the member via `openStableDocumentFile` and acquires a single-writer lock (`acquireDocumentLock`) when writable; a second viewer still opens read-only.',
    bodyFormat: 'commonmark-v1',
    sources: [
      'scripts/lib/project-catalog.mjs:1372-1390',
      'src/bundle/localDocument.mjs:124-158',
      'src/bundle/localDocument.mjs:226-239',
    ],
  },
  {
    id: 'm7-return-geometry',
    from: 'admission-store',
    to: 'viewer',
    label: 'Return saved geometry & revision',
    kind: 'sequence',
    order: 7,
    status: 'current',
    evidence: [],
    body: '`loadChainBundle` re-validates envelope, model, chain, assets, and saved scenes without rerunning layout, returning exact saved geometry plus an acknowledged revision UUID.',
    bodyFormat: 'commonmark-v1',
    sources: [
      'src/bundle/chain.js:309-382',
      'src/bundle/localDocument.mjs:233-254',
    ],
  },
  {
    id: 'm8-edit-save',
    from: 'user',
    to: 'viewer',
    label: 'Move cards in Edit & click Save',
    kind: 'sequence',
    order: 8,
    status: 'current',
    evidence: [],
    body: 'User switches to Edit mode, repositions complete card groups or restyles elements in official Excalidraw, and triggers Save. `createChainEditorSession` snapshots the current scenes and baseline.',
    bodyFormat: 'commonmark-v1',
    sources: [
      'src/viewer/DiagramViewer.jsx:315-326',
      'src/viewer/chainEditorSession.js:176-195',
    ],
  },
  {
    id: 'm9-admit-rename',
    from: 'viewer',
    to: 'admission-store',
    label: 'Admit scene & atomic rename',
    kind: 'sequence',
    order: 9,
    condition: 'expected revision & no semantic drift',
    status: 'current',
    evidence: [],
    body: '`saveChainBundle` runs `inspectSavedSemanticScene` against the canonical model (blocking text, role, identity, or direction drift). `localDocument.save` checks the revision token, writes a sibling `.tmp` and backup, and atomically renames over the target.',
    bodyFormat: 'commonmark-v1',
    sources: [
      'src/adapter/semanticAdmission.js:223-260',
      'src/bundle/chain.js:199-230',
      'src/bundle/localDocument.mjs:255-310',
    ],
  },
  {
    id: 'm10-confirm-readback',
    from: 'admission-store',
    to: 'viewer',
    label: 'Confirm new revision after readback',
    kind: 'sequence',
    order: 10,
    status: 'current',
    evidence: [],
    body: 'Reads the replaced file back from disk to verify byte equality with the sent snapshot, rotates the revision UUID, and acknowledges the saved state in `createChainEditorSession`.',
    bodyFormat: 'commonmark-v1',
    sources: [
      'src/bundle/localDocument.mjs:310-315',
      'src/viewer/chainEditorSession.js:194-216',
    ],
  },
];

const nodeHints = {
  user: { lane: 0 },
  'cli-builder': { lane: 1 },
  'draw-chrome': { lane: 2 },
  viewer: { lane: 3 },
  'admission-store': { lane: 4 },
};

const inlineMaterialsSpec = {
  items: {
    'cli-builder': [{ sourcePath: 'docs/DIAGRAM-SOURCE.md' }],
    'draw-chrome': [{ sourcePath: 'docs/SCENE-ADAPTER.md' }],
    viewer: [{ sourcePath: 'docs/VIEWER.md' }],
    'admission-store': [{ sourcePath: 'docs/LOCAL-DOCUMENT.md' }, { sourcePath: 'docs/BUNDLE-FORMAT.md' }],
  },
  sourcePaths: {},
};

const baseModel = parseAndValidate({
  schemaVersion: 2,
  presentationProfile,
  id: 'build-and-edit-sequence',
  title: 'Build & Edit Sequence',
  description: 'What exact call sequence turns a topic source into an inspected, edited, and revision-checked saved map?',
  nodes: rawNodes,
  edges: rawEdges,
  layout: {
    family: 'sequence',
    nodeHints,
  },
  assets: {},
  evidence: {},
});

const packedMaterials = await readInlineMaterials(inlineMaterialsSpec, {
  baseDir: topicDir,
  sourceRoot: repoRoot,
  model: baseModel,
});

const model = parseAndValidate({
  ...baseModel,
  assets: { ...baseModel.assets, ...packedMaterials.metadata },
  reading: packedMaterials.reading,
});

const chain = parseAndValidateChain(
  {
    schemaVersion: 3,
    question: 'What exact call sequence turns a topic source into an inspected, edited, and revision-checked saved map?',
    rootViewId: 'build-and-edit-sequence',
    views: [
      {
        id: 'build-and-edit-sequence',
        title: 'Build & Edit Sequence',
        question: 'What exact call sequence turns a topic source into an inspected, edited, and revision-checked saved map?',
        family: 'sequence',
        presentationProfile,
        maxNodes: model.nodes.length,
        nodeIds: model.nodes.map(node => node.id),
        edgeIds: model.edges.map(edge => edge.id),
        layout: { nodeHints },
      },
    ],
    links: [],
  },
  model,
);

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
