// Purpose: Explain Locus Map and help a newcomer pick a first map
// Output format: One interactive overview and a static PNG
// Composition: A portable file between its author and reader, paired edits and a topic guide
// Authored with: Locus Draw 0.9.3
import { Scene, inspectSceneQuality } from '@locus-forge/locus-draw'

const topics = [
  ['architecture', 'system-architecture', 'System Architecture', 'How do the parts fit together?',
    'Start here for the system as a whole. Locate the builder, the file it produces and the viewer that reads it. Then choose a narrower question about editing or saving.'],
  ['sequence', 'build-and-edit-sequence', 'Build And Edit Sequence', 'What happens from build to edit?',
    'Follow one change in order. Look for the point when the builder finishes and the editor takes over, then identify what returns to disk.'],
  ['admission', 'save-and-admission', 'Save And Admission', 'Which edits can I save?',
    'Try predicting the result of moving a node, renaming it and reversing an arrow. Look for the checks that distinguish those edits from a stale file revision.'],
  ['workspace', 'workspace-and-surfaces', 'Workspace And Surfaces', 'Where do I browse and inspect maps?',
    'Use this topic to orient yourself in the workspace. Distinguish picking a project or map from inspecting one item in the open drawing.'],
  ['ownership', 'workflow-ownership', 'Workflow Ownership', 'Who is responsible for each step?',
    'Use this topic to identify the handoffs between people and tools. Ask who writes the explanation, who checks the file and who decides whether the answer is correct.'],
]

export default function firstTour({ cardText: f }) {
  const scene = new Scene({ style: 'handwritten', seed: 106 })
  const nodes = [], relations = []
  const ink = '#142D46', slate = '#40596E', teal = '#00685F', rule = '#B7CAD5'
  const text = (x, y, value, size = f.body, color = ink, family) =>
    scene.text(x, y, value, { size, color, ...(family && { family }) })
  const frame = (x, y, w, h, focus = false) => scene.rect(x, y, w, h, {
    color: focus ? teal : rule, backgroundColor: focus ? '#F0FAF7' : '#FFFFFF',
    strokeWidth: focus ? 1.8 : 1.3, cornerRadius: 12, roughness: 0,
  })
  const line = (x, y, width) => scene.line([[x, y], [x + width, y]], { color: rule, strokeWidth: 1, roughness: 0 })
  function node(id, label, elements, details, sources) {
    scene.group(elements)
    nodes.push({ id, label, elements, anchorId: elements[0].id, details, detailsFormat: 'commonmark-v1', sources })
  }
  function transfer(id, from, to, label, x, x2, details, sources) {
    const arrow = scene.arrow([[x, 219], [x2, 219]], { color: slate, strokeWidth: 2, roughness: 0 })
    const caption = text((x + x2) / 2 - 25, 209, label, f.caption, slate)
    relations.push({ id, from, to, kind: 'data', label, elements: [arrow, caption], details, detailsFormat: 'commonmark-v1', sources })
  }

  text(20, 8, 'How Locus Map turns code into an editable map', 35)
  text(20, 62, 'Start with System Architecture to see how the builder, the saved file and the viewer fit together.', 21, slate)

  node('author', 'Author and builder', [
    frame(20, 116, 340, 206), text(42, 134, 'Author and builder', 24),
    text(42, 171, '“What happens on Save?”', 19, teal),
    text(42, 202, 'An agent traces the code and\nwrites main.mjs with references.'),
    text(42, 260, 'Locus Draw creates the scene.\nMap tests the saved scene.', f.body, slate),
  ], 'A useful first question has an observable outcome. Ask where a saved layout goes. The agent follows the code, chooses the relevant steps and cites them. In this map the authoring module declares the nodes, arrows and notes and uses Locus Draw to make the drawing. The reader can check the explanation against the cited code.',
    ['docs/DIAGRAM-COMMUNICATION.md:46-51', 'docs/DIAGRAM-SOURCE.md:8-10', 'docs/C4-AUTO-LAYOUT.md:16-23', 'src/authoring/buildDiagram.mjs:182-190', 'src/authoring/buildDiagram.mjs:350-370'])

  node('document', 'One portable file', [
    frame(496, 104, 420, 230, true), text(518, 119, 'One portable file', 25, teal),
    text(519, 161, 'main.locus-map.json', 18, slate, 3), line(518, 198, 374),
    text(518, 214, 'Model', 19, teal), text(610, 214, 'Nodes, relations and sources'),
    text(518, 252, 'Scene', 19, teal), text(610, 252, 'Shapes, arrows and positions'),
    text(518, 294, 'Shared IDs link the drawing to the model.', 17, slate),
  ], 'The **model** describes what a node means and which way a relation points. A **view** selects the items to show. Its **scene** stores how they look and where they sit. A shape and its text can share the same semantic ID. That is how selecting either part finds one explanation. The file also carries its view definitions and any packaged assets.',
    ['src/authoring/drawSceneSource.js:750-769', 'src/authoring/drawSceneSource.js:782-823', 'src/authoring/drawSceneSource.js:846-889', 'src/bundle/chain.js:176-197'])

  node('viewer', 'Local viewer', [
    frame(1052, 116, 340, 206), text(1074, 134, 'Local viewer', 24),
    text(1074, 178, 'Excalidraw displays the scene.'),
    text(1074, 217, 'Select a node or arrow to see\nnotes and sources in Inspector.'),
    text(1074, 283, 'Switch to Edit to move a node.', f.body, slate),
  ], 'Try the **builds** arrow. Its line and caption identify one relation. In View, Inspector shows the explanation for the selected item. Expand **Sources** to find the code behind it. In Edit, a drag changes the working drawing. The file stays as it was until the write succeeds.',
    ['src/viewer/DiagramViewer.jsx:644-666', 'src/viewer/DiagramViewer.jsx:792-811', 'src/viewer/Inspector.jsx:367-380', 'src/viewer/Inspector.jsx:400-404', 'src/authoring/drawSceneSource.js:434-470'])

  transfer('build', 'author', 'document', 'builds', 366, 490,
    'Locus Map runs the trusted source module and binds the Draw scene to the model. It renders the result in a browser, reloads the saved document and compares the restored drawing with the built scene. A failed comparison stops publication. Passing the checks leaves the explanation open to source review.',
    ['scripts/build-map.mjs:121-130', 'src/authoring/buildDiagram.mjs:216-226', 'src/authoring/buildDiagram.mjs:297-310', 'src/authoring/buildDiagram.mjs:350-370', 'src/authoring/buildDiagram.mjs:383-395'])
  transfer('open', 'document', 'viewer', 'opens in', 922, 1046,
    'The viewer reads the saved file, checks the model and the scenes for its views, then prepares the drawing for Excalidraw. Reopening uses the saved positions. Browsing the library does not run main.mjs. If a scene fails admission, loading stops before the viewer installs it.',
    ['src/viewer/ViewChainViewer.jsx:131-145', 'src/viewer/chainInstallation.js:6-13', 'src/bundle/chainBrowser.js:49-56', 'src/bundle/chain.js:372-381', 'docs/LOCAL-DOCUMENT.md:47'])

  node('check', 'Two edits to the same node', [
    frame(20, 363, 1372, 60), text(42, 378, 'Two edits to the same node', 23),
    text(475, 381, 'Save checks write access, file revision and edits against the model and original scene.', 19, slate),
  ], 'On a writable copy, move a node and keep its label intact. Then consider renaming that same label. Save takes a snapshot and checks it against the loaded model and original scene. The local writer also checks for changes on disk. A stale revision can block even a valid move.',
    ['src/viewer/ViewChainViewer.jsx:520-534', 'src/viewer/chainEditorSession.js:176-196', 'src/bundle/chain.js:114-127', 'src/bundle/localDocument.mjs:255-261'])
  node('move', 'Move the node', [
    frame(20, 431, 1372, 56), text(42, 446, 'Move the node', f.title, teal),
    text(325, 447, 'Only its position changes.', 19), text(821, 447, 'Save and reopen to see the move. main.mjs is intact.', 19),
  ], 'With write access and a current revision, **Save chain file** writes the updated drawing to the open map. The writer reads back the replacement before confirming success. The model and main.mjs stay unchanged. **Download a copy** lets you keep the edited version separately.',
    ['src/bundle/localDocument.mjs:24-51', 'src/bundle/localDocument.mjs:298-314', 'src/viewer/chainEditorSession.js:189-217', 'docs/LOCAL-DOCUMENT.md:168-174'])
  node('rename', 'Rename the node', [
    frame(20, 495, 1372, 56), text(42, 510, 'Rename the node', f.title, teal),
    text(325, 511, 'The text differs from the saved label.', 19), text(821, 511, 'Save stops. Send the proposal to the author.', 19),
  ], 'Changing a mapped label in the scene conflicts with its original text. Reversing a mapped arrow also fails the check. Before leaving Edit, use **Prompt** to copy the proposal or export the edits. Give the result to the author to review against the code. The proposal cannot change the saved model on its own.',
    ['src/adapter/semanticAdmission.js:381-427', 'src/bundle/chain.js:64-67', 'src/viewer/SceneEditPrompt.jsx:77-99'])
  node('rebuild', 'Rebuild after review', [
    frame(20, 559, 1372, 57), text(42, 574, 'Rebuild after review', f.title),
    text(325, 575, 'The author updates main.mjs. If the saved layout differs from the last build, Map keeps both versions.', 18, slate),
  ], 'After agreeing on a change, revise the source and rebuild. Map can publish over an untouched generated file. If the working file differs from the generated baseline, Map keeps it and produces a separate candidate. Compare both layouts and carry wanted edits into the module before choosing a replacement.',
    ['src/viewer/sceneEditPrompt.js:75-90', 'scripts/lib/topic-map-build.mjs:183-187', 'scripts/lib/topic-map-build.mjs:197-217', 'scripts/lib/topic-map-build.mjs:244-263'])

  text(20, 642, 'Choose a map by question', 25)
  text(475, 647, 'In the project library, use the arrow on a topic to open it.', 18, slate)
  topics.forEach(([id, slug, title, question, details], i) => {
    const x = i === 0 ? 20 : (i % 2 ? 472 : 940)
    const y = i < 3 ? 696 : 793
    const elements = i === 0 ? [
      frame(x, y, 436, 178, true), text(x + 23, y + 21, 'START HERE', 16, teal),
      text(x + 23, y + 60, title, 26, teal), text(x + 23, y + 116, question, 20),
    ] : [
      frame(x, y, 452, 81), text(x + 21, y + 10, title, f.title),
      text(x + 21, y + 45, question, f.body, slate),
    ]
    node(id, title, elements, details, ['architecture/' + slug + '/' + slug + '.locus-map.json'])
  })
  text(20, 896, 'Locus Map 0.6.6+local.1789b31   ·   Draw 0.9.3   ·   First tour   /   File cutaway', f.metadata, slate)
  const report = inspectSceneQuality(scene, { targetDisplayWidth: 1600 })
  if (!report.ok) console.warn('Draw quality', report.score, JSON.stringify(report.findings))
  return { profile: 'draw-scene-v1', id: 'main', title: 'How Locus Map works',
    question: 'How does Locus Map work, and which map should I open first?', scene, nodes, relations }
}
