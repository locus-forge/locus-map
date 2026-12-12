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
      "details": "A person or agent writes the authored source. The source route accepts a Draw scene module, PlantUML or schema-v1 JSON and produces a draft. The separate research route accepts a trusted .mjs module plus independently accepted research and source bindings. This overview uses a Draw scene with source references. Its claims remain unverified.",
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
      "details": "Pi orchestrates bounded agent duties and return paths; it is not the browser renderer or the ordinary source build. Source review accepts or returns the researched mechanism before author/build. A fresh reader receives public questions and the real map; the assessor evaluates those answers. This diagram depicts that route without executing it.",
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
      "details": "The canonical model carries node and relation identities, labels, bodies, sources and evidence. The chain selects the view family and member IDs and holds presentation choices. Source drafts compile to one semantic view and empty verified evidence. The model is the authority used to detect semantic drift from the painted scene; citations alone cannot verify the facts. The ordinary source build compiles the authored draft. The research build reads an accepted packet and invokes a trusted author module.",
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
      "details": "buildDiagram parses the Draw source and compiles a canonical model plus one semantic view. The research buildMap route instead checks the accepted packet and runs the author module. Both reach the browser build and Map adapter. createScene delegates layout and drawing to Locus Draw, attaches semantic identities, and admits the resulting scene. The build renders a PNG, reads back the written bundle and independently restores it before publishing outputs.",
      "detailsFormat": "commonmark-v1",
      "sources": [
        "src/authoring/diagramSource.js:30-124",
        "src/adapter/index.js:20-30",
        "src/authoring/buildDiagram.mjs:114-200"
      ],
      "kind": "component"
    },
    {
      "id": "draw",
      "label": "Locus Draw",
      "body": "Lay out shapes, labels and connections.",
      "details": "Map validates the selected input and compiles its model. Custom scenes keep the geometry supplied by the author. Its scene adapter calls Draw buildScene with projected model data, layout engines and the selected style. Draw owns measured cards and routed geometry. Map retains responsibility for model meaning, source evidence, scene admission and portable documents.",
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
      "details": "DiagramViewer hosts official React Excalidraw and adds semantic selection, Inspector cards, relation exploration and framing controls. It checks the incoming scene against the model before installation. Scene changes reach the owning editor session, including drifted edits, so the export gate can refuse them. Selection and highlighting are transient UI state, not semantic claims.",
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
      "details": "Official Excalidraw is an in-process browser dependency, not a remote service. The browser build restores the scene with the official API and exports it to a canvas/blob. The viewer mounts the official editor. Map adds semantic interpretation and admission; it does not replace the canvas with another renderer.",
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
      "details": "createChainEditorSession owns draft scenes and an acknowledged file revision. Save exports the canonical model, view chain, current scenes and assets through the admission gate. Save writes through a writable local binding with its revision. Download a copy is a separate action when a local file is open, and the available export action when no file is bound. Local file ownership rejects stale revisions and performs replacement plus disk readback. Unsaved newer edits remain in the window. The adapter checks painted elements against canonical model identities and presentation contracts. Bundle creation checks every view with its baseline scene; cold load checks every saved scene again without a live editing baseline. Moving a complete admitted card is presentation. Changing text or relation direction is not an authorized model edit. Invalid input returns no installable document.",
      "detailsFormat": "commonmark-v1",
      "sources": [
        "src/viewer/chainEditorSession.js:17-102",
        "src/bundle/localDocument.mjs:239-290",
        "src/adapter/semanticAdmission.js:443-486",
        "src/bundle/chain.js:70-98",
        "src/bundle/chain.js:313-391"
      ],
      "kind": "component"
    },
    {
      "id": "file",
      "label": "Reopen the saved map",
      "body": "Restore the saved layout with its model and sources.",
      "details": "The version-3 bundle contains semantic model, chain, scenes and portable assets. Opening validates the envelope, identities, asset safety and every scene before installing the document. It restores saved geometry rather than rerunning layout. A build also checks an official restore of its written output. Rebuilding from source creates a new candidate with a newly generated layout. It leaves the saved file in place and does not transfer its manual edits.",
      "detailsFormat": "commonmark-v1",
      "sources": [
        "src/bundle/chain.js:313-391",
        "src/authoring/browserBuildClient.js:145-151",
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
      "details": "The adapter calls Draw buildScene with the projected semantic model and selected style.",
      "sources": [
        "src/adapter/skeleton.js:48-82"
      ]
    },
    {
      "id": "scene-viewer",
      "from": "scene",
      "to": "viewer",
      "label": "open .locus-map.json",
      "details": "A successful build publishes a bundle which the viewer can open; launch is a separate command.",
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
