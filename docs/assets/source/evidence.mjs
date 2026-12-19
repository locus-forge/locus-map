// Purpose: Give each part of the map a traceable explanation
// Output format: Inspector notes and repository citations
// Composition: Node and transfer records keyed by semantic ID
// Authored with: Locus Draw 0.9.3
export const evidence = {
  question: {
    details: 'The reader gives a coding agent a repository and a question. Here the useful answer starts at the Save action and ends with what a reader sees after reopening the map.',
    sources: ['docs/DIAGRAM-COMMUNICATION.md:46-51', 'skills/locus-map/SKILL.md:6-24'],
  },
  author: {
    details: 'The agent follows the calls that explain the answer and decides which facts belong on the canvas. In this source route the agent writes a JavaScript module that pairs shapes and arrows with named nodes and relations. Each can carry a note and precise code references.',
    sources: ['skills/locus-map/SKILL.md:52-58', 'docs/DIAGRAM-COMMUNICATION.md:45-50', 'docs/DIAGRAM-SOURCE.md:132-141', 'docs/DIAGRAM-SOURCE.md:273-284'],
  },
  build: {
    details: 'Map runs the trusted module with its installed Draw library. The compiler checks references to scene elements, creates the model and view, and attaches the model IDs to the drawing. An unknown binding or an arrow that contradicts its declared direction can stop the build.',
    sources: ['src/authoring/canvas-source-worker.mjs:136-159', 'src/authoring/buildDiagram.mjs:217-226', 'src/authoring/drawSceneSource.js:688-722', 'src/authoring/drawSceneSource.js:432-455', 'src/authoring/drawSceneSource.js:806-840'],
  },
  document: {
    details: 'The portable file holds the semantic model, a view that selects its nodes and relations, and the editable scene. Every bound part of a card points to its model entry. The two panes show the same item from this map.',
    materials: ['materials/inside-the-file.md'],
    sources: ['src/authoring/drawSceneSource.js:750-771', 'src/authoring/drawSceneSource.js:782-825', 'src/authoring/drawSceneSource.js:846-882', 'src/bundle/chain.js:176-198'],
  },
  viewer: {
    details: 'The local viewer loads the document and projects the model into the current view. Excalidraw displays the saved drawing in the browser. A reader can inspect an item in View or rearrange its group in Edit. Until Save succeeds, the latest positions are a draft.',
    sources: ['docs/VIEWER.md:110-117', 'src/viewer/chainInstallation.js:6-15', 'src/viewer/DiagramViewer.jsx:792-811', 'src/viewer/chainEditorSession.js:176-196'],
  },
  inspect: {
    details: 'Inspector looks up the selected node or relation in the model, displays its explanation and lists the cited sources. On this map, try the arrow marked “Move only” to see why the writer needs the current file revision.',
    sources: ['src/viewer/Inspector.jsx:221', 'src/viewer/Inspector.jsx:367-380', 'src/viewer/Inspector.jsx:400-403', 'src/viewer/Inspector.jsx:73-78'],
  },
  check: {
    details: 'Map compares bound parts with the scene as opened. A text substitution, a changed identity or a reversed arrow fails this check. For a local write, the file owner also checks the revision, the file on disk and the original model before replacing anything.',
    sources: ['src/viewer/ViewChainViewer.jsx:260-267', 'src/adapter/semanticAdmission.js:381-424', 'src/bundle/localDocument.mjs:24-51', 'src/bundle/localDocument.mjs:255-262'],
  },
  conflict: {
    details: 'A different save or an external file change can make this window stale. The file owner refuses the write. Preserve unsaved work before reopening the current version and deciding which changes to reapply.',
    sources: ['src/bundle/localDocument.mjs:255-261', 'docs/LOCAL-DOCUMENT.md:174', 'src/viewer/SceneEditPrompt.jsx:89-99'],
  },
  save: {
    details: 'The local writer prepares a replacement, keeps a restore copy and reads the file back before confirming a fresh revision. On reopen, the viewer displays the stored coordinates. The agent’s original .mjs file stays as authored.',
    sources: ['docs/LOCAL-DOCUMENT.md:165-172', 'src/bundle/localDocument.mjs:305-314', 'src/bundle/chain.js:372-381'],
  },
  reject: {
    details: 'A mapped title belongs to the authored explanation. If the drawing changes that title, the check reports NODE_LABEL_CHANGED. The proposed label is still useful as feedback and can be copied from the draft.',
    sources: ['src/adapter/semanticAdmission.js:409-416', 'src/bundle/chain.js:64-68', 'src/viewer/SceneEditPrompt.jsx:63-73'],
  },
  rebuild: {
    details: 'The agent compares the proposed change with the repository, updates the agreed source and reruns the build. If the active file has diverged from its generated version, the builder preserves it and reports a separate candidate. The reader can compare both before choosing a replacement.',
    sources: ['src/viewer/sceneEditPrompt.js:83-93', 'scripts/lib/topic-map-build.mjs:183-188', 'scripts/lib/topic-map-build.mjs:203-218', 'scripts/lib/topic-map-build.mjs:253-264'],
  },
  brief: {
    details: 'The question tells the agent what to trace. For this example the reader needs to know which file changes, which checks run and what happens if the proposed name differs.',
    sources: ['docs/DIAGRAM-COMMUNICATION.md:46-51', 'skills/locus-map/SKILL.md:19-24'],
  },
  module: {
    details: 'The agent invokes locus-map build --source with a module named after its topic folder. The CLI routes it to the topic builder, which runs the module and reads the exported declarations. A module that fails to execute stops the build.',
    sources: ['scripts/build-map.mjs:105-130', 'scripts/lib/topic-map-build.mjs:302-312', 'src/authoring/buildDiagram.mjs:167-190', 'src/authoring/canvasSource.mjs:45-70'],
  },
  output: {
    condition: 'The model, scene, saved bundle and separate restore pass the build checks.',
    details: 'Map reads back the file and compares the restored scene with the built scene. The editable document travels separately from the PNG preview and check.json. These checks establish that the map can be rendered and restored. The source claims remain unverified.',
    sources: ['src/authoring/buildDiagram.mjs:350-370', 'src/authoring/buildDiagram.mjs:378-398', 'docs/DIAGRAM-SOURCE.md:242-250', 'docs/DIAGRAM-SOURCE.md:259-261'],
  },
  open: {
    details: 'Opening a saved file loads its model, view and scene without executing the authoring module. A bound local session also receives the path, revision and write permission. A manually imported file can be downloaded as a copy.',
    sources: ['src/viewer/ViewChainViewer.jsx:132-146', 'src/viewer/chainInstallation.js:6-15', 'src/bundle/chain.js:372-381', 'docs/LOCAL-DOCUMENT.md:199'],
  },
  select: {
    details: 'Map converts the click to a scene position and resolves the element’s semantic ID. A bound arrow and its caption identify the same relation. The selected item determines which explanation the Inspector displays.',
    sources: ['src/viewer/DiagramViewer.jsx:646-666', 'src/adapter/semanticAdmission.js:1296-1309', 'src/viewer/Inspector.jsx:221'],
  },
  submit: {
    details: 'Save finishes the active edit and takes a snapshot. The export includes the original model and uses the opened scene as the comparison baseline. A writable local session sends the resulting document and revision to the file owner.',
    sources: ['src/viewer/ViewChainViewer.jsx:528-539', 'src/viewer/chainEditorSession.js:176-196', 'src/bundle/chainBrowser.js:80-83', 'src/bundle/chain.js:114-127'],
  },
  stale: {
    condition: 'The expected revision or the file on disk no longer matches the open document.',
    details: 'The local writer rejects the stale snapshot with DOCUMENT_CHANGED. Even a valid move cannot replace a newer file with an older revision.',
    sources: ['src/bundle/localDocument.mjs:255-261'],
  },
  moved: {
    condition: 'Only position changed and the bound file is current and writable.',
    details: 'New coordinates can preserve every mapped name and connection. The writer needs the current revision so that another window’s saved work cannot be silently replaced. After readback, the new revision becomes the basis for the next save.',
    sources: ['docs/LOCAL-DOCUMENT.md:170-172', 'src/bundle/localDocument.mjs:255-262', 'src/bundle/localDocument.mjs:305-314'],
  },
  renamed: {
    condition: 'A mapped name differs from the admitted scene.',
    details: 'Map compares the mapped text with the original text before the local write. A mismatch prevents export of that edited semantic document, so the old name on disk survives.',
    sources: ['src/adapter/semanticAdmission.js:409-416', 'src/bundle/chain.js:64-68', 'src/viewer/chainEditorSession.js:189-195'],
  },
  proposal: {
    condition: 'The reader chooses to send a change to the authoring agent.',
    details: 'The reader can use Copy prompt or Export edits and give the result to the agent. This transfers a proposal and its diagnostics. It does not send anything automatically or update the source on its own.',
    sources: ['src/viewer/SceneEditPrompt.jsx:89-99', 'src/viewer/sceneEditPrompt.js:83-93', 'docs/LOCAL-DOCUMENT.md:165-166'],
  },
}
