// Purpose: Show how Locus Map turns trusted sources into portable interactive topics and closes the edit-handoff loop.
// Output format: One interactive Locus Map (.locus-map.json) and a landscape PNG.
// Composition: Three-zone horizontal atlas (Author & Build -> Portable Topic & Local Runtime -> Browser Viewer & Reader) with a bottom edit-handoff loop and deep-dive topic strip.
// Authored with: Locus Draw 0.9.8
import { Scene, layout, nodeCard, inspectSceneQuality } from '@locus-forge/locus-draw';

const INK = '#142D46';
const SLATE = '#40596E';
const TEAL = '#00685F';
const TEAL_BG = '#F0FAF7';
const RULE = '#B7CAD5';
const ZONE_BG = '#F8FAFC';
const ZONE_BORDER = '#D2DEE7';

const DEEP_DIVES = [
  ['deep-sequence', 'Build and edit sequence', 'From .mjs build to first saved move',
    'Traces one source build, separate viewer launch, card move and revision-checked save in sequence.',
    '.locus-map/architecture/build-and-edit-sequence/build-and-edit-sequence.locus-map.json'],
  ['deep-admission', 'Save and admission', 'Which edits Save allows or blocks',
    'Compares a valid layout move against a renamed label, reversed arrow or stale disk revision.',
    '.locus-map/architecture/save-and-admission/save-and-admission.locus-map.json'],
  ['deep-workspace', 'Workspace and surfaces', 'Library discovery and Contents tree',
    'Shows how projects.toml and .locus-map/ folders map onto project tabs, Contents groups and open views.',
    '.locus-map/architecture/workspace-and-surfaces/workspace-and-surfaces.locus-map.json'],
  ['deep-research', 'Workflow ownership', 'Research and verification roles',
    'Separates source authoring from the isolated Pi research workflow that verifies evidence packets.',
    '.locus-map/architecture/workflow-ownership/workflow-ownership.locus-map.json'],
];

// Soft orthogonal polyline with crisp 18px corner bevels (never balloons like 4-point splines).
function beveledOrthogonal(points, r = 18) {
  if (points.length < 3) return points;
  const out = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const [px, py] = points[i - 1];
    const [cx, cy] = points[i];
    const [nx, ny] = points[i + 1];
    const dx1 = cx - px, dy1 = cy - py;
    const dx2 = nx - cx, dy2 = ny - cy;
    const len1 = Math.hypot(dx1, dy1), len2 = Math.hypot(dx2, dy2);
    if (!len1 || !len2) {
      out.push([cx, cy]);
      continue;
    }
    const d = Math.min(r, len1 / 2, len2 / 2);
    out.push([cx - (dx1 / len1) * d, cy - (dy1 / len1) * d]);
    out.push([cx + (dx2 / len2) * d, cy + (dy2 / len2) * d]);
  }
  out.push(points[points.length - 1]);
  return out;
}

export default function systemArchitecture({ cardText }) {
  const scene = new Scene({ style: 'handwritten', seed: 46 });
  const nodes = [];
  const relations = [];

  const title = 'Locus Map architecture';
  const question = 'Which parts build a portable topic, check semantic drift, render notes and previews, and send edit proposals back to the author?';

  const col1X = 148, colW = 408;
  const gapX = 200;
  const col2X = col1X + colW + gapX, midW = 444;
  const col3X = col2X + midW + gapX;
  const rightEdge = col3X + colW;
  const totalSpan = rightEdge - col1X;

  scene.text(col1X, 16, title, { size: 34, color: INK, width: totalSpan });
  scene.text(col1X, 62, 'Author and build on the left, one portable topic and admission guard in the center, interactive viewer and reader on the right.', {
    size: 19, color: SLATE, width: totalSpan,
  });

  function addCard(id, label, opts, details, sources, style = {}) {
    const card = nodeCard(scene, {
      id,
      x: opts.x,
      y: opts.y,
      width: opts.width,
      title: label,
      titleSize: opts.titleSize ?? cardText.title,
      strict: true,
      rows: opts.rows.map(row => (typeof row === 'string'
        ? { text: '• ' + row, size: cardText.body, minSize: cardText.body, maxLines: 2 }
        : { size: cardText.body, minSize: cardText.body, maxLines: 2, ...row })),
    });
    card.frame.backgroundColor = style.bg ?? '#FFFFFF';
    card.frame.strokeColor = style.border ?? RULE;
    card.frame.strokeWidth = style.strokeWidth ?? 1.5;
    nodes.push({ id, label, block: card.block, details, detailsFormat: 'commonmark-v1', sources });
    return card;
  }

  function bindConn(id, fromId, toId, fromBlock, toBlock, label, details, sources, opts = {}) {
    const conn = layout.connectRouted(scene, fromBlock, toBlock, {
      color: opts.color ?? SLATE,
      strokeWidth: opts.strokeWidth ?? 2,
      label,
      labelSize: cardText.caption,
      bindings: true,
      ...opts,
    });
    const elements = [conn.arrow, ...(conn.label ? [conn.label] : [])];
    relations.push({ id, from: fromId, to: toId, kind: opts.kind ?? 'flow', label, elements, details, detailsFormat: 'commonmark-v1', sources });
    return conn;
  }

  // --- Top row (y=118): External actors + Center Hero ---
  const topY = 118;
  const author = addCard('author', 'Author or agent', {
    x: col1X, y: topY, width: colW,
    rows: [
      'Writes .mjs Scene, .puml or .tasks/',
      'Attaches notes, .md files and sources',
    ],
  },
    'A person or coding agent authors a trusted `.mjs` module (`draw-scene-v1` free `Scene` or declarative C4), a `.puml` file, or exports local `.tasks/` records. Inline `materials` attach topic-local `.md` notes, repo docs, or interactive HTML reports alongside exact `path:line` citations.',
    ['skills/locus-map/SKILL.md:1-79', 'scripts/build-map.mjs:8-16', 'src/tasks/locus.mjs:48-120', 'docs/DIAGRAM-COMMUNICATION.md:46-55']
  );

  const documentCard = addCard('document', 'One portable topic', {
    x: col2X, y: topY - 4, width: midW, titleSize: 23,
    rows: [
      { text: '.locus-map.json (model + saved scene)', family: 3, size: 15, minSize: 15, maxLines: 1, color: TEAL },
      'Linked or packaged .md & HTML files',
      'Shared IDs bind shapes to evidence',
    ],
  },
    'A self-contained `.locus-map.json` bundle stores the canonical model, view chain, saved Excalidraw scene, and packaged assets. Topic folders can pair the bundle with linked Markdown notes and original HTML reports. Reopening restores exact saved positions without re-running `.mjs` or layout.',
    ['docs/BUNDLE-FORMAT.md:21-108', 'src/bundle/chain.js:161-215', 'src/authoring/readDetailsFiles.mjs:75-120'],
    { bg: TEAL_BG, border: TEAL, strokeWidth: 2.2 }
  );

  const reader = addCard('reader', 'Reader', {
    x: col3X, y: topY, width: colW,
    rows: [
      'Explores maps and checks citations',
      'Moves cards in Edit or proposes edits',
    ],
  },
    'Navigates across project tabs and linked maps, inspects card notes, Markdown docs, and interactive HTML previews, verifies cited source lines in Zed or Finder, and optionally rearranges layout in Edit mode.',
    ['docs/VIEWER.md:113-155', 'docs/VIEWER.md:239-275']
  );

  // --- Middle row: Dynamically positioned cleanly below the tallest top card ---
  const topBottom = Math.max(
    author.frame.y + author.frame.height,
    documentCard.frame.y + documentCard.frame.height,
    reader.frame.y + reader.frame.height
  );
  // Leave generous room so vertical arrow labels clear the section top borders cleanly.
  const midY = Math.round(topBottom + 174);

  const builder = addCard('builder', 'Map builder · Node.js CLI', {
    x: col1X, y: midY, width: colW,
    rows: [
      'Compiles sources and binds model IDs',
      'Checks 100% scale & browser restore',
    ],
  },
    'Compiles trusted `.mjs`, `.puml`, or `--tasks-dir` inputs into a canonical model and view chain. Restores the Excalidraw scene in headless Chromium, enforces 100% reading-scale diagnostics and build policy checks, and writes a candidate instead of overwriting manual Viewer edits.',
    ['src/authoring/buildDiagram.mjs:362-455', 'src/authoring/drawSceneSource.js:84-240', 'src/authoring/diagramChecks.js:340-430', 'scripts/lib/topic-map-build.mjs:37-180']
  );

  const server = addCard('server', 'Local server & Catalog · Node.js', {
    x: col2X, y: midY, width: midW,
    rows: [
      'Discovers .locus-map/ and projects.toml',
      'Revision-locked writes & HTML sandbox',
    ],
  },
    'Serves the local workspace on `127.0.0.1:8181`, scans configured project libraries without executing author modules, enforces write locks and file-revision checks with readback verification, and serves original HTML materials in a single-port sandbox.',
    ['scripts/lib/map-viewer-server.mjs:85-125', 'scripts/lib/original-html-server.mjs:1-90', 'scripts/lib/project-catalog.mjs:188-255', 'src/bundle/localDocument.mjs:258-317']
  );

  const viewer = addCard('viewer', 'Map viewer · React + Excalidraw', {
    x: col3X, y: midY, width: colW,
    rows: [
      'Restores saved scene in View or Edit',
      'Tree folding, warnings and sketches',
    ],
  },
    'Embeds official React Excalidraw while keeping navigation, highlights, tree folding, library warnings, and Edit sessions separate from saved semantic data. Also supports standalone `.excalidraw` drawings and Personal Library card templates.',
    ['src/viewer/ViewChainViewer.jsx:103-195', 'src/viewer/DiagramViewer.jsx:111-185', 'src/viewer/chainEditorSession.js:15-70', 'docs/VIEWER.md:15-60']
  );

  // --- Lower row: Dynamically spaced with generous 76px arrow corridor ---
  const midBottom = Math.max(
    builder.frame.y + builder.frame.height,
    server.frame.y + server.frame.height,
    viewer.frame.y + viewer.frame.height
  );
  const lowY = Math.round(midBottom + 76);

  const draw = addCard('draw', 'Locus Draw · Scene engine', {
    x: col1X, y: lowY, width: colW,
    rows: [
      'Free Scene API, cards & bound arrows',
      'Measures text and layout quality',
    ],
  },
    'First-class drawing library (`@locus-forge/locus-draw`) providing measured `nodeCard` primitives, sections, native bound connectors, and `inspectSceneQuality`. Card profiles are optional guidance; any `Scene` builds straight into an interactive `.locus-map.json` with full Inspector and Save protection.',
    ['src/adapter/drawProjection.js:44-110', 'src/authoring/drawSceneSource.js:213-245']
  );

  const admission = addCard('admission', 'Semantic admission', {
    x: col2X, y: lowY, width: midW,
    rows: [
      'Allows moves and cosmetic edits on Save',
      'Blocks label drift and reversed arrows',
    ],
  },
    'Shared admission contract executed by both Builder and Local server. Cosmetic canvas edits (repositioning cards, resizing, free annotations) pass Save; edits that rename mapped text, drop bound parts, or reverse mapped arrows fail closed with `SEMANTIC_DRIFT`.',
    ['src/adapter/semanticAdmission.js:444-510', 'src/bundle/chain.js:118-160', 'docs/LOCAL-DOCUMENT.md:230-264']
  );

  const inspector = addCard('inspector', 'Inspector', {
    x: col3X, y: lowY, width: colW,
    rows: [
      'Notes, .md outline and HTML preview',
      'Exact path:line links to Zed/Finder',
    ],
  },
    'Resolves the selected shape, arrow, or caption ID to its explanation, linked or packaged Markdown materials (with outline and header path picker), sandboxed interactive HTML previews, floating diagram previews, and `path:line` source citations with freshness checks.',
    ['src/viewer/Inspector.jsx:128-295', 'src/viewer/details/ReadingFiles.jsx:272-309', 'src/viewer/details/HtmlPreview.jsx:12-105', 'src/freshness/index.js:119-156']
  );

  const buildSection = layout.fitPanel(scene, [...builder.block.elements, ...draw.block.elements], {
    title: 'Build pipeline',
    titleColor: SLATE,
    padding: 20,
    titleSize: cardText.metadata,
    color: ZONE_BORDER,
    backgroundColor: ZONE_BG,
  });

  const viewerSection = layout.fitPanel(scene, [...viewer.block.elements, ...inspector.block.elements], {
    title: 'Browser viewer',
    titleColor: SLATE,
    padding: 20,
    titleSize: cardText.metadata,
    color: ZONE_BORDER,
    backgroundColor: ZONE_BG,
  });

  // --- Bottom Closed Loop: Edit Handoff ---
  const lowBottom = Math.max(
    buildSection.bounds.y + buildSection.bounds.height,
    admission.frame.y + admission.frame.height,
    viewerSection.bounds.y + viewerSection.bounds.height
  );
  const handoffY = Math.round(lowBottom + 56);

  const handoff = addCard('handoff', 'Edit handoff · SceneEditPrompt', {
    x: col2X, y: handoffY, width: midW,
    rows: [
      'Exports blocked edits & layout diffs',
      'Author revises .mjs; keeps candidate',
    ],
  },
    'Closes the loop from Viewer back to Author or agent. When Save blocks a semantic change (or a reader wants layout edits carried back into source), the toolbar exports a structured prompt/diff so the author updates `.mjs` and rebuilds without silently overwriting prior edits.',
    ['src/viewer/SceneEditPrompt.jsx:6-100', 'src/viewer/sceneEditPrompt.js:32-175', 'docs/LOCAL-DOCUMENT.md:265-305']
  );

  // --- Primary Flows (zero crossings) ---
  bindConn('submit', 'author', 'builder', author.block, builder.block, 'Supplies source',
    'Author runs `locus-map build --source` on a trusted `.mjs`/`.puml` file or `--tasks-dir` on local tasks.',
    ['scripts/build-map.mjs:8-16', 'src/tasks/locus.mjs:48-120'],
    { from: 'bottom', to: 'top', kind: 'call' }
  );

  bindConn('layout-scene', 'builder', 'draw', builder.block, draw.block, 'Lays out scene',
    'Builder runs the module against `@locus-forge/locus-draw`, checks layout diagnostics, and attaches stable model IDs.',
    ['src/authoring/drawSceneSource.js:213-245', 'src/adapter/drawProjection.js:44-110'],
    { from: 'bottom', to: 'top', kind: 'call' }
  );

  bindConn('write-bundle', 'builder', 'document', builder.block, documentCard.block, 'Writes bundle',
    'After browser restore and 100% reading-scale checks pass, Builder writes `.locus-map.json` beside its topic materials (or preserves a candidate on manual edit conflict).',
    ['src/authoring/buildDiagram.mjs:362-455', 'scripts/lib/topic-map-build.mjs:144-180'],
    { from: 'right', to: 'left', kind: 'data', path: 'orthogonal' }
  );

  bindConn('check-build', 'builder', 'admission', builder.block, admission.block, 'Checks scene',
    'Builder validates every view scene against the semantic model before publishing.',
    ['src/bundle/chain.js:118-160', 'src/adapter/semanticAdmission.js:444-510'],
    { from: 'right', to: 'left', kind: 'call', path: 'orthogonal' }
  );

  bindConn('read-write', 'server', 'document', server.block, documentCard.block, 'Reads & writes file',
    'Local server reads `.locus-map.json` and topic materials on open; on valid Save it acquires the lock, swaps atomically, and verifies on readback.',
    ['src/bundle/localDocument.mjs:258-317', 'docs/LOCAL-DOCUMENT.md:230-264'],
    { from: 'top', to: 'bottom', kind: 'data' }
  );

  bindConn('recheck-save', 'server', 'admission', server.block, admission.block, 'Rechecks edits',
    'Before writing a saved Edit snapshot to disk, Local server re-runs semantic admission against the original file.',
    ['src/bundle/localDocument.mjs:258-317', 'src/bundle/chain.js:118-160'],
    { from: 'bottom', to: 'top', kind: 'call' }
  );

  bindConn('open-save', 'viewer', 'server', viewer.block, server.block, 'Opens & saves',
    'Viewer fetches the saved document, revision, catalog entries, and sandboxed HTML previews, and submits checked Edit snapshots on Save.',
    ['scripts/lib/map-viewer-server.mjs:532-636', 'src/viewer/chainEditorSession.js:190-240'],
    { from: 'left', to: 'right', kind: 'call' }
  );

  bindConn('interact', 'reader', 'viewer', reader.block, viewer.block, 'Explores or edits',
    'Reader pans, zooms, folds branches, or switches to Edit to move cards without changing model meaning.',
    ['docs/VIEWER.md:113-155', 'src/viewer/DiagramViewer.jsx:111-185'],
    { from: 'bottom', to: 'top', kind: 'call' }
  );

  bindConn('select-item', 'viewer', 'inspector', viewer.block, inspector.block, 'Selected item',
    'Selecting a bound shape, arrow, or caption opens its notes, Markdown materials, HTML preview, and cited code lines in Inspector.',
    ['src/viewer/DiagramViewer.jsx:765-826', 'src/viewer/Inspector.jsx:128-200'],
    { from: 'bottom', to: 'top', kind: 'data' }
  );

  // Outer return loop (Viewer -> Edit Handoff -> Author) with beveled orthogonal rails outside all sections
  const outerLeftX = 48;
  const outerRightX = viewerSection.bounds.x + viewerSection.bounds.width + 88;
  const vMidY = Math.round(viewer.frame.y + viewer.frame.height / 2);
  const hMidY = Math.round(handoff.frame.y + handoff.frame.height / 2);
  const aMidY = Math.round(author.frame.y + author.frame.height / 2);

  const proposeArrow = scene.arrow(beveledOrthogonal([
    [viewer.frame.x + viewer.frame.width + 4, vMidY],
    [outerRightX, vMidY],
    [outerRightX, hMidY],
    [handoff.frame.x + handoff.frame.width + 6, hMidY],
  ]), { color: TEAL, strokeWidth: 2, strokeStyle: 'dashed', roughness: 0, roundness: null });
  const proposeCaption = scene.text(outerRightX - 58, Math.round((vMidY + hMidY) / 2) - 20, 'Blocked or\nproposed edit', {
    size: cardText.caption, color: TEAL, width: 120, align: 'center',
  });
  relations.push({
    id: 'propose-edit', from: 'viewer', to: 'handoff', kind: 'flow', label: 'Blocked or proposed edit',
    elements: [proposeArrow, proposeCaption],
    details: 'When Save detects semantic drift or a reader wants visual adjustments reflected in source, the toolbar opens Edit Handoff (`SceneEditPrompt`) to copy or export the structured diff.',
    detailsFormat: 'commonmark-v1',
    sources: ['src/viewer/SceneEditPrompt.jsx:50-115', 'docs/VIEWER.md:122-160'],
  });

  const reviseArrow = scene.arrow(beveledOrthogonal([
    [handoff.frame.x - 4, hMidY],
    [outerLeftX, hMidY],
    [outerLeftX, aMidY],
    [author.frame.x - 6, aMidY],
  ]), { color: TEAL, strokeWidth: 2, strokeStyle: 'dashed', roughness: 0, roundness: null });
  const reviseCaption = scene.text(outerLeftX - 56, Math.round((aMidY + hMidY) / 2) - 20, 'Updates .mjs\n& rebuilds', {
    size: cardText.caption, color: TEAL, width: 116, align: 'center',
  });
  relations.push({
    id: 'revise-source', from: 'handoff', to: 'author', kind: 'flow', label: 'Updates .mjs & rebuilds',
    elements: [reviseArrow, reviseCaption],
    details: 'The author or agent verifies the proposed change against real source code, updates the `.mjs` module, and rebuilds while preserving prior manual layouts as candidates.',
    detailsFormat: 'commonmark-v1',
    sources: ['src/viewer/sceneEditPrompt.js:155-198', 'scripts/lib/topic-map-build.mjs:144-185'],
  });

  // --- Deep-Dive Topic Navigation Strip (bottom, cleanly below handoff) ---
  const stripY = Math.round(handoff.frame.y + handoff.frame.height + 52);
  scene.line([[col1X, stripY - 18], [rightEdge, stripY - 18]], { color: ZONE_BORDER, strokeWidth: 1, roughness: 0 });
  scene.text(col1X, stripY - 2, 'Deep-dive maps — select a card to open its detailed diagram', { size: cardText.metadata, color: SLATE, width: 1000 });

  const cardGap = 24;
  const cardW = Math.floor((totalSpan - cardGap * (DEEP_DIVES.length - 1)) / DEEP_DIVES.length);
  DEEP_DIVES.forEach(([id, label, subtitle, details, target], idx) => {
    const x = col1X + idx * (cardW + cardGap);
    addCard(id, label, {
      x, y: stripY + 26, width: cardW, titleSize: 18,
      rows: [{ text: subtitle, size: 15, minSize: 15, maxLines: 2, color: SLATE }],
    }, details, [target], { bg: '#FFFFFF', border: ZONE_BORDER, strokeWidth: 1.2 });
  });

  const quality = inspectSceneQuality(scene, { targetDisplayWidth: 1600 });
  if (!quality.ok || quality.findings?.length) {
    console.warn('Draw scene quality:', quality.score, JSON.stringify(quality.findings));
  }

  return {
    schemaVersion: 1,
    profile: 'draw-scene-v1',
    id: 'system-architecture',
    title,
    question,
    scene,
    nodes,
    relations,
  };
}
