import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Scene, SCENE_EPOCH } from '@locus-forge/locus-draw';

// Source references describe the repository snapshot used for this example.
const revision = 'e199d8086cbc52d487af8e4153576a7206f740ee';
const root = fileURLToPath(new URL('../../', import.meta.url));

const diagram = {
  "id": "locus-map-repository",
  "title": "Inside Locus Map",
  "question": "How does a question about a repository become an editable map?",
  "nodes": [
    {
      "id": "question",
      "label": "Start with a question",
      "body": "Name the repository and what you want to understand.",
      "details": "A person asks one bounded question about a repository. The author records that question before investigating code or selecting the diagram.",
      "detailsFormat": "commonmark-v1",
      "sources": [
        "skills/locus-map/SKILL.md:15-27"
      ],
      "kind": "component"
    },
    {
      "id": "author",
      "label": "Read the code and cite it",
      "body": "Trace the behavior and cite the files and lines that explain it.",
      "details": "An author follows calls through the code and records their sources. A Draw scene module, PlantUML or schema-v1 JSON can produce a draft. This overview uses a Draw scene. Its citations identify source locations and its claims remain unverified.",
      "detailsFormat": "commonmark-v1",
      "sources": [
        "skills/locus-map/SKILL.md:29-48",
        "src/authoring/buildDiagram.mjs:144-222",
        "src/authoring/buildMap.mjs:59-83"
      ],
      "kind": "artifact"
    },
    {
      "id": "repository",
      "label": "Target repository",
      "kind": "artifact",
      "body": "Code and docs support the answer.",
      "details": "The author follows relevant calls and records exact file paths or line ranges. A build can check that cited ranges exist at a specified local Git revision when citation bindings are supplied. Research adds a separate review of what the cited code actually supports.",
      "detailsFormat": "commonmark-v1",
      "sources": [
        "skills/locus-map/SKILL.md:15-48",
        "src/authoring/citationChecks.mjs:52-76"
      ]
    },
    {
      "id": "pi",
      "label": "Optional research",
      "body": "Review the evidence and test understanding.",
      "details": "For the research route, Pi assigns separate duties for source review, authoring and a reader trial. A reviewer checks the sources. A reader receives only public questions and the map. The assessor compares the answers to the evidence. This example illustrates the route without running it.",
      "detailsFormat": "commonmark-v1",
      "sources": [
        ".locus-pi/workflows/locus-map-compact/locus-map-compact.workflow.mjs:245-260",
        ".locus-pi/workflows/locus-map-compact/locus-map-compact.workflow.mjs:390-400"
      ],
      "kind": "external"
    },
    {
      "id": "build",
      "label": "Compile the model and view",
      "body": "Map validates the model and selects what the view shows.",
      "details": "The model holds the entities, relations and evidence. A view selects members and presentation choices. Map checks the selected source and compiles a draft. A research build also requires an accepted packet and a trusted author module.",
      "detailsFormat": "commonmark-v1",
      "sources": [
        "src/authoring/diagramSource.js:47-124",
        "src/bundle/chain.js:70-98",
        "src/authoring/buildMap.mjs:59-83"
      ],
      "kind": "component"
    },
    {
      "id": "scene",
      "label": "Build the scene",
      "body": "Draw lays out the scene. Map checks it and writes the file.",
      "details": "For a custom scene, Map binds the authored geometry to the model. For a card source it asks Draw to compute the layout. The browser renders a PNG. Map reads the saved bundle and checks that official Excalidraw can restore the scene before publishing.",
      "detailsFormat": "commonmark-v1",
      "sources": [
        "src/authoring/drawSceneSource.js:746-830",
        "src/adapter/index.js:20-30",
        "src/authoring/buildDiagram.mjs:114-200"
      ],
      "kind": "component"
    },
    {
      "id": "draw",
      "label": "Locus Draw",
      "body": "Lay out shapes, labels and connections.",
      "details": "The author uses Draw primitives to place the numbered steps and the supporting calls in this example. For card profiles the adapter delegates measurement, layout and routing to Draw. Map checks the semantic bindings in both cases.",
      "detailsFormat": "commonmark-v1",
      "sources": [
        "src/authoring/diagramSource.js:1-10",
        "src/adapter/skeleton.js:48-82"
      ],
      "kind": "library"
    },
    {
      "id": "viewer",
      "label": "View and edit",
      "body": "Inspect source references and move cards in Excalidraw.",
      "details": "DiagramViewer hosts React Excalidraw. Select a step or a connection to open its evidence in the Inspector. Moving an element edits the scene. Selection and highlights stay in the viewer.",
      "detailsFormat": "commonmark-v1",
      "sources": [
        "src/viewer/DiagramViewer.jsx:91-116",
        "src/viewer/DiagramViewer.jsx:236-259",
        "src/viewer/DiagramViewer.jsx:790-815"
      ],
      "kind": "component"
    },
    {
      "id": "excalidraw",
      "label": "Official Excalidraw",
      "body": "Restore, render and edit the scene.",
      "details": "Official Excalidraw runs in the browser. It restores scene elements for the preview and provides the canvas used to inspect and edit the saved map.",
      "detailsFormat": "commonmark-v1",
      "sources": [
        "src/authoring/browserBuildClient.js:8-36",
        "src/authoring/browserBuildClient.js:145-205",
        "src/viewer/DiagramViewer.jsx:790-815"
      ],
      "kind": "library"
    },
    {
      "id": "save",
      "label": "Check edits and save",
      "body": "Write to a writable file when the scene matches the model.",
      "details": "Save checks the document revision and the semantic bindings. It rejects stale writes and changes to mapped text or arrow direction. Moving or resizing a shape can still change the apparent meaning of a lane or bar. Compare the geometry against the underlying facts. Download a copy when a writable file is unavailable.",
      "detailsFormat": "commonmark-v1",
      "sources": [
        "src/viewer/chainEditorSession.js:17-102",
        "src/bundle/localDocument.mjs:239-290",
        "src/adapter/semanticAdmission.js:381-462",
        "src/bundle/chain.js:70-98",
        "src/bundle/chain.js:313-391"
      ],
      "kind": "component"
    },
    {
      "id": "file",
      "label": "Reopen the saved map",
      "body": "Restore the saved layout with its model and sources.",
      "details": "The portable document contains the semantic model, views, scenes and assets. Opening checks their identities and restores the saved geometry. Building this example into a fresh output directory leaves the original intact. A library topic build can update an unedited document in place. When it detects manual edits, it writes a separate candidate. Compare the two before replacing the original.",
      "detailsFormat": "commonmark-v1",
      "sources": [
        "src/bundle/chain.js:313-391",
        "src/authoring/browserBuildClient.js:145-151",
        "scripts/lib/topic-map-build.mjs:214-258",
        "docs/LOCAL-DOCUMENT.md"
      ],
      "kind": "artifact"
    }
  ],
  "relations": [
    {
      "id": "question-author",
      "from": "question",
      "to": "author",
      "label": "start the investigation",
      "details": "The repository and the question set the scope of the source investigation.",
      "sources": [
        "skills/locus-map/SKILL.md:15-27"
      ]
    },
    {
      "id": "author-repository",
      "from": "author",
      "to": "repository",
      "label": "read code and docs",
      "details": "The author reads the project to answer a specific question and records the paths and lines that support the explanation.",
      "sources": [
        "skills/locus-map/SKILL.md:15-48"
      ]
    },
    {
      "id": "author-pi",
      "from": "author",
      "to": "pi",
      "label": "optional review",
      "details": "The optional research route supplies independently reviewed research before author/build.",
      "sources": [
        ".locus-pi/workflows/locus-map-compact/locus-map-compact.workflow.mjs:245-260"
      ],
      "line": "dashed"
    },
    {
      "id": "author-build",
      "from": "author",
      "to": "build",
      "label": "authored input",
      "details": "The source route compiles a diagram draft. The research route builds a trusted JavaScript author module with an accepted research packet and its source bindings.",
      "sources": [
        "src/authoring/buildDiagram.mjs:144-222",
        "src/authoring/buildMap.mjs:59-83"
      ]
    },
    {
      "id": "build-scene",
      "from": "build",
      "to": "scene",
      "label": "model and view",
      "details": "The typed model and its projected view feed the scene adapter.",
      "sources": [
        "src/adapter/index.js:20-30",
        "src/authoring/buildDiagram.mjs:114-200"
      ]
    },
    {
      "id": "scene-draw",
      "from": "scene",
      "to": "draw",
      "label": "layout and routing",
      "details": "The author uses Draw primitives for a custom scene. For a card source, the adapter calls Draw with the projected model and selected style.",
      "sources": [
        "src/adapter/skeleton.js:48-82"
      ]
    },
    {
      "id": "scene-viewer",
      "from": "scene",
      "to": "viewer",
      "label": "open .locus-map.json",
      "details": "A successful build publishes a portable document. Launch the viewer to inspect it.",
      "sources": [
        "src/authoring/buildDiagram.mjs:340-375",
        "docs/LOCAL-DOCUMENT.md"
      ]
    },
    {
      "id": "viewer-excalidraw",
      "from": "viewer",
      "to": "excalidraw",
      "label": "host editor",
      "details": "DiagramViewer mounts official Excalidraw and overlays semantic navigation.",
      "sources": [
        "src/viewer/DiagramViewer.jsx:790-815"
      ]
    },
    {
      "id": "viewer-save",
      "from": "viewer",
      "to": "save",
      "label": "submit edited scene",
      "details": "The editor session captures current scenes; semantic drift is refused by export.",
      "sources": [
        "src/viewer/chainEditorSession.js:65-83"
      ],
      "condition": "Writable file and semantic admission"
    },
    {
      "id": "save-file",
      "from": "save",
      "to": "file",
      "label": "open saved file",
      "details": "Save writes the revision-checked file when the binding permits it. Use Download a copy to export a separate portable document.",
      "sources": [
        "src/viewer/chainEditorSession.js:74-90"
      ]
    }
  ],
  "mainPath": [
    "question",
    "author",
    "build",
    "scene",
    "viewer",
    "save",
    "file"
  ]
};

// Use the same seven stops for the drawing and the inspector links. The
// supporting calls branch off the spine without adding steps to the path.
export default function repositoryMap() {
  const scene = new Scene({ seed: 7, now: SCENE_EPOCH, style: 'default' });
  const ink = '#162d44', muted = '#435c70', blue = '#185990', teal = '#146d63';
  const label = (x, y, text, size, color) => scene.text(x, y, text, { size, color, family: 2 });
  const stepY = index => 112 + index * 120;
  const support = {
    repository: stepY(1) - 55,
    pi: stepY(1) + 55,
    draw: stepY(3),
    excalidraw: stepY(4),
  };
  const anchors = new Map();
  label(14, 6, 'From a question to a saved map', 34, ink);
  label(830, 16, 'TOOLS & EVIDENCE', 16, teal);
  scene.line([[14, 60], [1248, 60]], { color: '#cbd9e0', strokeWidth: 1, roughness: 0 });

  const nodes = diagram.nodes.map(({ id, label: name, kind, body, details, detailsFormat, sources }) => {
    const index = diagram.mainPath.indexOf(id);
    const side = index < 0;
    const y = side ? support[id] : stepY(index);
    const elements = [];
    let anchor;
    if (side) {
      anchor = scene.rect(830, y - 40, 423, 80, {
        color: '#d3e6e2', backgroundColor: '#eff7f5', roughness: 0, cornerRadius: 10,
      });
      elements.push(anchor, label(848, y - 28, name, 21, teal), label(848, y + 6, body, 16, muted));
    } else {
      const color = index === diagram.mainPath.length - 1 ? teal : blue;
      // Use the entire row as the attachment area, including its right edge for side calls.
      anchor = scene.rect(10, y - 36, 595, 72, { color: 'transparent', roughness: 0 });
      const number = scene.ellipse(14, y - 24, 48, 48, { color, backgroundColor: color, roughness: 0 });
      elements.push(anchor, number, label(32, y - 13, String(index + 1), 21, '#ffffff'),
        label(87, y - 32, name, 25, ink), label(87, y + 6, body, 17, muted));
    }
    scene.group(elements);
    anchors.set(id, { y, side });
    return { id, label: name, kind, details, detailsFormat, sources, elements, anchorId: anchor.id };
  });

  const relations = diagram.relations.map(({ line, ...edge }) => {
    const from = anchors.get(edge.from), to = anchors.get(edge.to);
    const points = to.side
      ? [[608, from.y], [827, to.y]]
      : [[38, from.y + 39], [38, to.y - 39]];
    const arrow = scene.arrow(points, { color: to.side ? teal : blue, dashed: line === 'dashed', strokeWidth: 2, roughness: 0 });
    const elements = [arrow];
    if (to.side) elements.push(label(620, from.y, edge.label, 16, teal));
    return { ...edge, elements };
  });
  return { profile: 'draw-scene-v1', id: diagram.id, title: diagram.title, question: diagram.question, scene, nodes, relations };
}

if (process.argv[2] === '--citations') {
  const citations = new Set([...diagram.nodes, ...diagram.relations].flatMap(item => item.sources));
  const binding = { type: 'repository', identity: 'https://github.com/locus-forge/locus-map', revision, root, path: '' };
  const bindings = Object.fromEntries([...citations].map(citation => [citation, binding]));
  await writeFile(process.argv[3], JSON.stringify(bindings, null, 2) + '\n', { flag: 'wx' });
}
