// Purpose: Explore Locus Map capabilities in a two-sided foldable roadmap tree.
// Output format: One interactive foldable map (.locus-map.json) and a landscape PNG.
// Composition: Two-sided roadmapTree built with Locus Draw 0.9.8 and readingTree folding.
import { Scene, SCENE_EPOCH, layout } from '@locus-forge/locus-draw';

const item = (id, title, details, sources, children = []) => ({
  id,
  title,
  details,
  sources,
  children,
});

const authorAndBuild = item(
  'author-build',
  'Author & Build',
  'Compile trusted diagram sources into verified, self-contained `.locus-map.json` documents.',
  ['scripts/build-map.mjs:1-40', 'src/authoring/buildDiagram.mjs:147-190'],
  [
    item(
      'sources',
      'Sources',
      'Supported authoring inputs that the CLI builder compiles into canonical models and scenes.',
      ['src/authoring/canvasSource.mjs:45-75', 'src/authoring/buildDiagram.mjs:147-180'],
      [
        item(
          'js-modules',
          'JavaScript modules',
          'Trusted `.mjs` modules run in an isolated worker subprocess to emit Draw scenes or schema-v1 specs.',
          ['src/authoring/canvasSource.mjs:45-75', 'src/authoring/drawSceneSource.js:216-265'],
        ),
        item(
          'plantuml',
          'PlantUML diagrams',
          'Text-first `.puml` diagrams parsed into canonical models and routed through Locus Draw.',
          ['src/authoring/plantumlSource.js:17-33'],
        ),
        item(
          'schema-json',
          'Schema JSON',
          'Declarative `schemaVersion: 1` JSON sources defining nodes, relations, layout and optional `readingTree`.',
          ['src/authoring/diagramSource.js:20-65'],
        ),
        item(
          'inline-materials',
          'Inline materials',
          'Attached Markdown notes, tables and local references exported beside `.mjs` sources for Inspector reading.',
          ['src/authoring/readDetailsFiles.mjs:68-110', 'src/authoring/readDetailsFiles.mjs:464-505'],
        ),
      ],
    ),
    item(
      'layouts',
      'Layouts',
      'Presentation profiles and view structures supported over the shared semantic contract.',
      ['src/contract/presentationProfile.js:3-35', 'src/chain/validation.js:17-60'],
      [
        item(
          'c4-cards',
          'C4 & editorial cards',
          'Structured card templates for system context, container and component maps.',
          ['src/adapter/cards/template.js:2-14', 'src/contract/presentationProfile.js:3-20'],
        ),
        item(
          'draw-scenes',
          'Draw scenes',
          'Free-form Excalidraw scenes authored with Locus Draw primitives and bound to semantic IDs.',
          ['src/authoring/drawSceneSource.js:84-100', 'src/authoring/drawSceneSource.js:515-560'],
        ),
        item(
          'foldable-trees',
          'Foldable trees',
          'Single-root hierarchies declared with `readingTree` that collapse and expand smoothly in View mode.',
          ['src/viewer/readingTree.js:545-590', 'src/viewer/FoldButtons.jsx:26-85'],
        ),
        item(
          'view-chains',
          'Multi-view chains',
          'Multiple linked views over one canonical model with drilldown triggers and strict membership checks.',
          ['src/chain/validation.js:17-80', 'src/chain/projection.js:4-28'],
        ),
      ],
    ),
    item(
      'verification',
      'Verification',
      'Deterministic build checks that validate schema, geometry and browser restoration before publication.',
      ['src/authoring/buildDiagram.mjs:100-146', 'src/authoring/browserBuild.mjs:56-100'],
      [
        item(
          'contract-checks',
          'Contract checks',
          'Validate node/edge identities, required fields, URL safety and version constraints.',
          ['src/contract/validation.js:25-70'],
        ),
        item(
          'browser-restore',
          'Browser restore',
          'Renders the scene in headless Chromium, reloads the staged file and verifies official Excalidraw restore.',
          ['src/authoring/browserBuild.mjs:56-120'],
        ),
        item(
          'geometry-checks',
          'Geometry checks',
          'Measure rendered text overflow, label legibility and connector routing before publishing.',
          ['src/adapter/layoutDiagnostics.js:11-50', 'src/authoring/buildDiagram.mjs:100-130'],
          [
            item(
              'route-detours',
              'Route detours',
              'Flag connectors whose paths detour excessively around cards or abandon facing ports.',
              ['src/authoring/buildDiagram.mjs:100-115'],
            ),
            item(
              'reading-scale',
              'Reading scale',
              'Check rendered font legibility at viewport framing and export reading-scale PNG previews.',
              ['src/authoring/browserBuild.mjs:56-95'],
            ),
          ],
        ),
        item(
          'safe-publish',
          'Safe publication',
          'Stage output into a fresh build directory and preserve edited layouts as separate candidates on rebuild.',
          ['src/authoring/buildDelivery.mjs:19-70'],
        ),
      ],
    ),
    item(
      'bundle',
      'Bundle',
      'Portable single-file packaging separating semantic facts, view chain and Excalidraw scene geometry.',
      ['src/bundle/chain.js:161-220'],
      [
        item(
          'portable-file',
          'One portable file',
          'Stores manifest, canonical model, view chain, scenes and assets together in `.locus-map.json`.',
          ['src/bundle/chain.js:161-230'],
        ),
        item(
          'semantic-ids',
          'Semantic IDs',
          'Attach `customData.locusMap` metadata linking drawn shapes and arrows back to model items.',
          ['src/adapter/identity.js:5-45'],
        ),
        item(
          'provenance',
          'Build provenance',
          'Record Locus Map and Locus Draw versions alongside build metadata for reproducibility.',
          ['src/contract/provenance.js:5-50'],
        ),
      ],
    ),
  ],
);

const exploreAndEdit = item(
  'explore-edit',
  'Explore & Edit',
  'Browse project libraries, read verified code evidence and rearrange layouts safely in Excalidraw.',
  ['src/viewer/ViewChainViewer.jsx:121-170', 'src/viewer/DiagramViewer.jsx:110-160'],
  [
    item(
      'workspace',
      'Workspace',
      'Local multi-project viewer on port 8181 powered by `~/.locus-map/projects.toml` and `locus-map.toml`.',
      ['scripts/lib/map-settings.mjs:10-45', 'src/viewer/ProjectRail.jsx:4-55'],
      [
        item(
          'project-tabs',
          'Project tabs',
          'Switch between configured project libraries from the workspace header without restarting the server.',
          ['src/viewer/ProjectTabs.jsx:3-23', 'scripts/lib/map-settings.mjs:10-45'],
        ),
        item(
          'contents-tree',
          'Contents tree',
          'Discover namesake topic folders, nested pages and active drafts in one collapsible sidebar.',
          ['src/viewer/ProjectRail.jsx:4-60', 'src/viewer/projectContents.js:221-275'],
        ),
        item(
          'linked-views',
          'Linked views',
          'Navigate across connected maps and multi-view chains via card drilldown markers.',
          ['src/viewer/ViewChainViewer.jsx:261-310'],
        ),
        item(
          'task-boards',
          'Task boards',
          'Inspect project task collections alongside diagrams when `taskSources` are configured.',
          ['src/viewer/ProjectTasks.jsx:20-70', 'src/tasks/taskIndex.js:5-47'],
        ),
      ],
    ),
    item(
      'inspector',
      'Inspector',
      'Non-modal floating reader displaying card explanations, code citations and attached previews.',
      ['src/viewer/Inspector.jsx:128-185'],
      [
        item(
          'card-notes',
          'Card notes',
          'Render CommonMark explanations, code blocks, tables and math formulas for any selected node or edge.',
          ['src/viewer/Inspector.jsx:128-175', 'src/viewer/details/CommonMarkBody.jsx:58-95'],
        ),
        item(
          'code-sources',
          'Code sources',
          'Group verifiable `file:line` references and open them directly in Zed from local workspaces.',
          ['src/viewer/details/SourceEvidence.jsx:10-55', 'src/viewer/details/SourceEvidence.jsx:148-174'],
        ),
        item(
          'previews',
          'Previews',
          'Open rich interactive attachments inline without leaving the diagram.',
          ['src/viewer/details/ReadingFiles.jsx:62-95'],
          [
            item(
              'canvas-previews',
              'Canvas previews',
              'Pop open linked `.locus-map.json` or `.excalidraw` canvases right from the Inspector.',
              ['src/viewer/details/CanvasPreview.jsx:53-110'],
            ),
            item(
              'sandboxed-html',
              'Sandboxed HTML',
              'Render attached HTML reports inside an isolated sandboxed iframe on the local server.',
              ['src/viewer/details/HtmlPreview.jsx:12-65'],
            ),
          ],
        ),
        item(
          'path-finder',
          'Path finder',
          'Trace shortest directed paths between any two nodes and highlight every hop on the canvas.',
          ['src/viewer/directedPath.js:7-36'],
        ),
      ],
    ),
    item(
      'canvas',
      'Canvas',
      'Interactive official Excalidraw reading surface with camera framing, folding and visual themes.',
      ['src/viewer/DiagramViewer.jsx:110-165', 'src/viewer/camera.js:7-45'],
      [
        item(
          'fold-branches',
          'Fold branches',
          'Collapse or expand subtrees around a pinned anchor path while keeping Edit and Save intact.',
          ['src/viewer/FoldButtons.jsx:26-95', 'src/viewer/readingTree.js:545-610'],
        ),
        item(
          'zoom-minimap',
          'Zoom & minimap',
          'Smooth wheel zoom, readable framing, fit-to-viewport and a live minimap overview.',
          ['src/viewer/camera.js:7-55', 'src/viewer/Minimap.jsx:129-140'],
        ),
        item(
          'sketch-theme',
          'Sketch & theme',
          'Toggle hand-drawn roughness and light or dark mode without mutating semantic identity.',
          ['src/adapter/drawingStyle.js:3-20'],
        ),
      ],
    ),
    item(
      'safe-edits',
      'Safe edits',
      'Allow visual rearrangement in Excalidraw while guarding semantic labels and arrow directions.',
      ['src/adapter/semanticAdmission.js:444-490', 'src/bundle/localDocument.mjs:163-215'],
      [
        item(
          'move-excalidraw',
          'Move in Excalidraw',
          'Switch to Edit mode to reposition cards and adjust ports while preserving native arrow bindings.',
          ['src/viewer/DiagramViewer.jsx:640-675', 'src/adapter/editGeometry.js:115-160'],
        ),
        item(
          'drift-guard',
          'Drift guard',
          'Block Save whenever a mapped label changes, an arrow reverses or a semantic shape is deleted.',
          ['src/adapter/semanticAdmission.js:444-500'],
        ),
        item(
          'revision-lock',
          'Revision lock',
          'Acquire a writer lock and check disk revisions before replacing `.locus-map.json` atomically.',
          ['src/bundle/localDocument.mjs:127-215'],
        ),
        item(
          'edit-prompt',
          'Edit prompt',
          'Turn semantic draft changes into a structured handoff prompt for source review instead of silent drift.',
          ['src/viewer/SceneEditPrompt.jsx:50-105'],
        ),
      ],
    ),
  ],
);

const root = item(
  'locus-map',
  'Locus Map',
  'Evidence-backed editable architecture maps on official React Excalidraw. Click any branch marker to collapse or expand subtrees while keeping the anchor stable.',
  ['scripts/locus-map.mjs:1-50', 'src/viewer/DiagramViewer.jsx:110-165'],
  [authorAndBuild, exploreAndEdit],
);

function toTreeSpec(node) {
  return {
    id: node.id,
    title: node.title,
    ...(node.children.length ? { children: node.children.map(toTreeSpec) } : {}),
  };
}

function collectMetadata(node, list = [], byId = new Map()) {
  list.push(node);
  byId.set(node.id, node);
  for (const child of node.children) collectMetadata(child, list, byId);
  return { list, byId };
}

export default () => {
  const scene = new Scene({ seed: 804, now: SCENE_EPOCH, background: '#ffffff' });
  const tree = layout.roadmapTree(scene, { root: toTreeSpec(root) });
  const { list, byId } = collectMetadata(root);

  const nodes = list.map(entry => ({
    id: entry.id,
    label: entry.title,
    details: entry.details,
    sources: entry.sources,
    block: tree.nodes[entry.id],
  }));

  const relations = tree.primaryEdges.map(edge => {
    const parent = byId.get(edge.from);
    const child = byId.get(edge.to);
    return {
      id: `${edge.from}-${edge.to}`,
      from: edge.from,
      to: edge.to,
      label: `${parent.title} → ${child.title}`,
      details: `${child.title} belongs under ${parent.title}.`,
      sources: child.sources,
      elementIds: [edge.arrow.id],
    };
  });

  return {
    schemaVersion: 1,
    profile: 'draw-scene-v1',
    id: 'capabilities-roadmap',
    title: 'Locus Map capabilities roadmap',
    question: 'How do authoring, verification, workspace browsing and safe editing fit together in Locus Map?',
    scene,
    nodes,
    relations,
    readingTree: {
      rootId: root.id,
      edgeIds: relations.map(rel => rel.id),
    },
  };
};
