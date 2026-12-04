import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateDiagramSource } from '@locus-forge/locus-draw/source';

const outputDir = process.argv[2];
if (!outputDir) throw new Error('Specify OUTPUT_DIR or --export-png MAP_DOCUMENT PNG_FILE.');

// The citations describe the source tree at this Git revision.
const revision = '9b143136dd700251b4729a981f91004c19202eb0';
const root = fileURLToPath(new URL('../../', import.meta.url));

const diagram = {
  "schemaVersion": 1,
  "id": "locus-map-repository",
  "title": "Inside Locus Map",
  "question": "How does a question about a repository become an editable map?",
  "profile": "editorial-v2",
  "language": "en",
  "accent": "question",
  "nodes": [
    {
      "id": "question",
      "label": "Start with a question",
      "tag": "READER REQUEST",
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
      "label": "Read code and author",
      "tag": "AUTHOR / AGENT",
      "body": "Trace the behavior and cite the files and lines that explain it.",
      "details": "A person or agent writes the authored source. The source route accepts legacy Draw .puml or schema-v1 .map.json and remains a draft. The separate research route accepts a trusted .mjs module plus independently accepted research and source bindings. This overview uses a JavaScript generator and the draft source route; its citations do not assert independent verification.",
      "detailsFormat": "commonmark-v1",
      "sources": [
        "skills/locus-map/SKILL.md:29-48",
        "src/authoring/buildDiagram.mjs:60-82",
        "src/authoring/buildMap.mjs:59-83"
      ],
      "kind": "artifact"
    },
    {
      "id": "repository",
      "label": "Target repository",
      "tag": "SOURCE WORKSPACE",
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
      "tag": "AGENTS / PI",
      "body": "Review source claims and assess reader understanding.",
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
      "label": "Compile model and view",
      "tag": "MAP / AUTHORING",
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
      "tag": "MAP / AUTHORING",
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
      "tag": "SHARED DRAWING LIBRARY",
      "body": "Own source syntax, card geometry, layout and drawing styles.",
      "details": "Map imports Draw source validation and toDrawing at the authoring boundary. Its scene adapter calls Draw buildScene with projected model data, layout engines and the selected style. Draw owns measured cards and routed geometry. Map retains responsibility for model meaning, source evidence, scene admission and portable documents.",
      "detailsFormat": "commonmark-v1",
      "sources": [
        "src/authoring/diagramSource.js:1-10",
        "src/adapter/skeleton.js:1-42"
      ],
      "kind": "library"
    },
    {
      "id": "viewer",
      "label": "View and edit",
      "tag": "MAP / REACT VIEWER",
      "body": "Inspect source references and move cards in Excalidraw.",
      "details": "DiagramViewer hosts official React Excalidraw and adds semantic selection, Inspector cards, relation exploration and framing controls. It checks the incoming scene against the model before installation. Scene changes reach the owning editor session, including drifted edits, so the export gate can refuse them. Selection and highlighting are transient UI state, not semantic claims.",
      "detailsFormat": "commonmark-v1",
      "sources": [
        "src/viewer/DiagramViewer.jsx:91-116",
        "src/viewer/DiagramViewer.jsx:236-259",
        "src/viewer/DiagramViewer.jsx:488-524"
      ],
      "kind": "component"
    },
    {
      "id": "excalidraw",
      "label": "Official Excalidraw",
      "tag": "BROWSER LIBRARY",
      "body": "Convert, restore, paint, interact and export PNGs.",
      "details": "Official Excalidraw is an in-process browser dependency, not a remote service. The browser build restores the scene with the official API and exports it to a canvas/blob. The viewer mounts the official editor. Map adds semantic interpretation and admission; it does not replace the canvas with another renderer.",
      "detailsFormat": "commonmark-v1",
      "sources": [
        "src/authoring/browserBuildClient.js:8-36",
        "src/authoring/browserBuildClient.js:145-205",
        "src/viewer/DiagramViewer.jsx:488-524"
      ],
      "kind": "library"
    },
    {
      "id": "save",
      "label": "Check edits and save",
      "tag": "MAP / EDITOR SESSION",
      "body": "Write to a writable file when the scene matches the model.",
      "details": "createChainEditorSession owns draft scenes and an acknowledged file revision. Save exports the canonical model, view chain, current scenes and assets through the admission gate. Save writes through a writable local binding with its revision. Download a copy is a separate action when a local file is open, and the available export action when no file is bound. Local file ownership rejects stale revisions and performs replacement plus disk readback. Unsaved newer edits remain in the window. The adapter checks painted elements against canonical model identities and presentation contracts. Bundle creation checks every view with its baseline scene; cold load checks every saved scene again without a live editing baseline. Moving a complete admitted card is presentation. Changing text or relation direction is not an authorized model edit. Invalid input returns no installable document.",
      "detailsFormat": "commonmark-v1",
      "sources": [
        "src/viewer/chainEditorSession.js:17-102",
        "src/bundle/localDocument.mjs:239-290",
        "src/adapter/semanticAdmission.js:1-70",
        "src/bundle/chain.js:70-98",
        "src/bundle/chain.js:232-277"
      ],
      "kind": "component"
    },
    {
      "id": "file",
      "label": "Reopen the saved map",
      "tag": "PORTABLE .LOCUS-MAP.JSON",
      "body": "Restore the saved layout with its model and sources.",
      "details": "The version-3 bundle contains semantic model, chain, scenes and portable assets. Opening validates the envelope, identities, asset safety and every scene before installing the document. It restores saved geometry rather than rerunning layout. A build also checks an official restore of its written output. Rebuilding from source creates a new candidate with a newly generated layout. It leaves the saved file in place and does not transfer its manual edits.",
      "detailsFormat": "commonmark-v1",
      "sources": [
        "src/bundle/chain.js:232-277",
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
        "src/authoring/buildDiagram.mjs:60-82",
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
        "src/adapter/skeleton.js:15-32"
      ]
    },
    {
      "id": "scene-viewer",
      "from": "scene",
      "to": "viewer",
      "label": "open .locus-map.json",
      "details": "A successful build publishes a bundle which the viewer can open; launch is a separate command.",
      "sources": [
        "src/authoring/buildDiagram.mjs:172-200",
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
        "src/viewer/DiagramViewer.jsx:488-524"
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
  ],
  "layout": {
    "mode": "auto",
    "direction": "TB",
    "routing": "orthogonal"
  },
  "page": {
    "eyebrow": "FROM REPOSITORY QUESTION TO SAVED MAP",
    "footer": "The vertical flow follows the map from request to reopening. Side arrows name source reads, review and library calls.",
    "legend": false
  }
};

if (outputDir === '--export-png') {
  const [, , , documentPath, pngPath] = process.argv;
  if (!documentPath || !pngPath) throw new Error('Specify --export-png MAP_DOCUMENT PNG_FILE.');
  const { loadChainBundle } = await import('../../src/bundle/chain.js');
  const { runBrowserBuild } = await import('../../src/authoring/browserBuild.mjs');
  const { compareBuiltScenes } = await import('../../scripts/traceability/built-scene.mjs');
  const { model, chain, scenes } = await loadChainBundle(await readFile(documentPath, 'utf8'));
  const rendered = await runBrowserBuild({ projectRoot: root, model, chain, style: 'handwritten' });
  const comparison = compareBuiltScenes(model, chain, scenes, rendered.scenes);
  if (!comparison.matches) throw new Error('The preview scene differs from the saved map.');
  await writeFile(pngPath, Buffer.from(rendered.images[chain.rootViewId], 'base64'), { flag: 'wx' });
} else {
  validateDiagramSource(diagram);
  const citations = new Set([...diagram.nodes, ...diagram.relations].flatMap(item => item.sources));
  const binding = {
    type: 'repository',
    identity: 'https://github.com/locus-forge/locus-map',
    revision,
    root,
    path: '',
  };
  const bindings = Object.fromEntries([...citations].map(citation => [citation, binding]));

  await writeFile(resolve(outputDir, 'repository.map.json'), JSON.stringify(diagram, null, 2) + '\n', { flag: 'wx' });
  await writeFile(resolve(outputDir, 'citations.json'), JSON.stringify(bindings, null, 2) + '\n', { flag: 'wx' });
}
