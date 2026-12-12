// Reserved project main overview page (.locus-map/main/main.mjs).
// Build with: node scripts/locus-map.mjs build --source .locus-map/main/main.mjs
// Receives a deeply frozen `{ project }` catalog snapshot from `discoverLibrary` so topic
// cards stay synchronized with `.locus-map/` and automatically gain zero-boilerplate ↘
// drilldowns + Inspector mini-previews from their portable `sources` paths (#36).
import manifest from '../../package.json' with { type: 'json' };

const TOPIC_META = {
  'architecture/system-architecture': {
    tag: 'C4 · MODULES',
    technology: 'scripts/ · src/',
    summary: 'Module ownership across authoring, contracts, adapter, viewer, bundle store, Draw, and Excalidraw.',
  },
  'architecture/build-and-edit-sequence': {
    tag: 'SEQUENCE',
    technology: 'family: sequence',
    summary: 'Ordered runtime calls from locus-map build and headless Chrome to Edit, admission, and atomic Save.',
  },
  'architecture/save-and-admission': {
    tag: 'SAFETY',
    technology: 'Drift guard · :8182',
    summary: 'How layout edits pass while semantic drift is blocked, plus locks, candidate guards, and :8182 HTML.',
    tone: 'caution',
  },
  'architecture/workspace-and-surfaces': {
    tag: 'WORKSPACE UX',
    technology: ':8181 · TOML · Skills',
    summary: 'projects.toml tabs, locus-map.toml, reserved main.mjs, 1-row Contents rail, Inspector, and skills.',
    tone: 'positive',
  },
  'architecture/workflow-ownership': {
    tag: 'WORKFLOWS',
    technology: 'Map · Pi · Skills · Draw',
    summary: 'Who runs agents, checks results and supplies the scene. Dashed arrows show a proposed stage summary.',
  },
};

export default function mainPage({ project }) {
  const topics = project?.topics ?? [];
  const title = cleanText(project?.title || 'How Locus Map Works', 140) || 'How Locus Map Works';
  const question = 'How does a repository question become an evidence-backed, editable architecture map?';

  const stageNodes = [
    {
      id: 'stage-author',
      label: 'Ask & Author',
      tag: 'STEP 1 · SOURCE',
      kind: 'component',
      technology: 'skills/ · .mjs',
      body: 'Frame one question, inspect real files, and cite path:line in a namesake .mjs topic.',
      details: 'An engineer or coding agent starts with one bounded question, inspects the real repository, and writes a namesake `<topic>/<topic>.mjs` module (or `.puml` / `.map.json`, or an independently reviewed research packet) with `path:line` citations and inline `materials`.',
      detailsFormat: 'commonmark-v1',
      sources: [
        'skills/locus-map/SKILL.md:1-48',
        'docs/DIAGRAM-SOURCE.md:1-64',
      ],
      materials: [
        { sourcePath: 'skills/README.md' },
      ],
    },
    {
      id: 'stage-build',
      label: 'Compile & Layout',
      tag: 'STEP 2 · DRAW',
      kind: 'component',
      technology: `Chrome · Draw ${manifest.dependencies['@locus-forge/locus-draw']}`,
      body: 'Validate model/chain, lay out cards with Locus Draw, and verify official restore.',
      details: '`locus-map build --source` validates the semantic contract, injects `{ project }` for library modules, builds the scene in headless Chrome through Locus Draw + official Excalidraw, checks layout/text overflow, and verifies a cold official restore before publishing.',
      detailsFormat: 'commonmark-v1',
      sources: [
        'package.json:30',
        'scripts/lib/topic-map-build.mjs:90-235',
        'src/authoring/buildDiagram.mjs:115-320',
      ],
      materials: [
        { sourcePath: 'docs/DIAGRAM-SOURCE.md' },
      ],
    },
    {
      id: 'stage-view',
      label: 'View & Edit',
      tag: 'STEP 3 · :8181',
      kind: 'component',
      technology: 'React 18 · Excalidraw',
      body: 'Inspect details, citations, and materials on :8181; arrange cards freely in Edit mode.',
      details: 'The local workspace viewer opens `.locus-map/` on `127.0.0.1:8181` with a 1-row-per-page `Contents` rail, automatic `↘` drilldowns, floating Inspector cards, Zed source links, and origin-isolated `:8182` HTML originals. Switching to Edit lets readers move and restyle cards directly in official Excalidraw.',
      detailsFormat: 'commonmark-v1',
      sources: [
        'scripts/lib/map-viewer-server.mjs:80-110',
        'src/viewer/DiagramViewer.jsx:103-140',
        'src/viewer/Inspector.jsx:66-140',
      ],
      materials: [
        { sourcePath: 'docs/VIEWER-LAUNCH.md' },
      ],
    },
    {
      id: 'stage-save',
      label: 'Check & Save',
      tag: 'STEP 4 · ADMISSION',
      kind: 'store',
      technology: 'Lock · Atomic rename',
      tone: 'positive',
      body: 'Allow layout moves, block semantic drift, and save atomically to .locus-map.json.',
      details: 'Before Save writes to disk, `inspectSavedSemanticScene` confirms that labels, identities, roles, and relation directions still match the canonical model. `localDocument.mjs` then verifies the file write lock and revision token, writes a sibling temporary file and backup, renames atomically, and checks disk readback.',
      detailsFormat: 'commonmark-v1',
      sources: [
        'src/adapter/semanticAdmission.js:223-260',
        'src/bundle/localDocument.mjs:255-315',
      ],
      materials: [
        { sourcePath: 'docs/LOCAL-DOCUMENT.md' },
      ],
    },
  ];

  const stageRelations = [
    {
      id: 'flow-author-build',
      from: 'stage-author',
      to: 'stage-build',
      label: 'build source',
      details: '`locus-map build --source` compiles the authored topic into a verified `.locus-map.json` bundle.',
      sources: ['scripts/locus-map.mjs:144-144', 'scripts/build-map.mjs:122-139'],
    },
    {
      id: 'flow-build-view',
      from: 'stage-build',
      to: 'stage-view',
      label: 'open in viewer',
      details: 'The local workspace server discovers the published `.locus-map.json` without rerunning layout.',
      sources: ['scripts/lib/project-catalog.mjs:330-423', 'docs/LOCAL-DOCUMENT.md:37-50'],
    },
    {
      id: 'flow-view-save',
      from: 'stage-view',
      to: 'stage-save',
      label: 'admit & save',
      details: '`createChainEditorSession` exports edited scenes through semantic admission and writes with revision locking.',
      sources: ['src/viewer/chainEditorSession.js:176-215', 'src/bundle/localDocument.mjs:255-315'],
    },
  ];

  const usedIds = new Set(['main', '__proto__', 'prototype', 'constructor', ...stageNodes.map(n => n.id)]);
  const nodeIdFor = (slug, index) => {
    const base = String(slug ?? '')
      .replace(/^architecture\//u, 'topic-')
      .replace(/[^A-Za-z0-9._:-]+/gu, '-')
      .replace(/^[^A-Za-z0-9]+/u, '') || `topic-${index + 1}`;
    let candidate = base.slice(0, 120);
    let suffix = 2;
    while (usedIds.has(candidate)) {
      candidate = `${base.slice(0, 110)}-${suffix++}`;
    }
    usedIds.add(candidate);
    return candidate;
  };

  const topicNodes = topics.map((topic, index) => {
    const id = nodeIdFor(topic.slug, index);
    const meta = TOPIC_META[topic.slug] ?? {};
    const label = cleanText(topic.title || topic.slug, 120) || `Topic ${index + 1}`;
    const body = cleanText(meta.summary || describeTopic(topic), 200);
    const details = [
      topic.question ? `**Reader question:** ${topic.question}` : null,
      meta.summary || null,
      topic.mapPath ? `Select the \`↘\` action on this card to drill directly into \`${topic.mapPath}\`.` : null,
    ].filter(Boolean).join('\n\n');

    return {
      id,
      label,
      tag: meta.tag ?? kindLabel(topic).toUpperCase(),
      kind: 'component',
      technology: meta.technology ?? kindLabel(topic),
      ...(meta.tone && { tone: meta.tone }),
      ...(body && { body }),
      ...(details && { details, detailsFormat: 'commonmark-v1' }),
      // Unambiguous portable diagram path triggers automatic #36 ↘ drilldown & Inspector preview.
      ...(topic.mapPath && { sources: [topic.mapPath] }),
    };
  });

  const topicCols = Math.min(5, Math.max(1, topicNodes.length));
  const lastCol = Math.max(3, topicCols - 1);
  const cells = {
    'stage-author': [0, 0],
    'stage-build': [0, 1],
    'stage-view': [0, lastCol - 1],
    'stage-save': [0, lastCol],
  };

  topicNodes.forEach((node, index) => {
    cells[node.id] = [1 + Math.floor(index / topicCols), index % topicCols];
  });

  const areas = [
    {
      id: 'core-value-loop',
      title: 'Core Value Loop (Start Left → Follow Right)',
      nodes: stageNodes.map(node => node.id),
    },
    ...(topicNodes.length
      ? [{
        id: 'architecture-deep-dives',
        title: 'Architecture Deep Dives (Select Any Card for ↘ Drilldown)',
        nodes: topicNodes.map(node => node.id),
      }]
      : []),
  ];

  return {
    schemaVersion: 1,
    id: 'main',
    title,
    question,
    profile: 'editorial-v4',
    language: 'en',
    nodes: [...stageNodes, ...topicNodes],
    relations: stageRelations,
    areas,
    mainPath: ['stage-author', 'stage-build', 'stage-view', 'stage-save'],
    layout: {
      mode: 'grid',
      gap: [56, 96],
      cells,
    },
    page: {
      eyebrow: 'LOCUS MAP ARCHITECTURE LIBRARY · OVERVIEW',
      footer: 'Select a topic above to explore its map. Select a card or arrow to inspect the supporting sources.',
      legend: false,
    },
  };
}

function kindLabel(topic) {
  if (topic.status === 'unbuilt') return 'Unbuilt source';
  if (topic.status === 'unavailable') return 'Unavailable';
  return topic.kind === 'sketch' ? 'Drawing' : 'Map';
}

function describeTopic(topic) {
  const parts = [];
  if (topic.question) parts.push(topic.question);
  if (topic.children?.length) {
    const names = topic.children.map(child => child.title || child.slug).slice(0, 4).join(', ');
    const extra = topic.children.length > 4 ? ` +${topic.children.length - 4} more` : '';
    parts.push(`Subtopics: ${names}${extra}.`);
  }
  return cleanText(parts.join(' '), 220);
}

function cleanText(text, max) {
  if (typeof text !== 'string') return '';
  const clean = text
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060\u2063\u2066-\u2069\ufeff]/gu, ' ')
    .replace(/[<>\[\]`]/gu, ch => ({ '<': '‹', '>': '›', '[': '⟦', ']': '⟧', '`': '′' })[ch])
    .replace(/\s+/gu, ' ')
    .trim();
  if (!clean) return '';
  return clean.length > max ? `${clean.slice(0, max - 1).replace(/[\ud800-\udbff]$/u, '')}…` : clean;
}
