// Purpose: Identify the owner and acceptance conditions of each research handoff
// Output format: One interactive Locus Map document and its PNG
// Composition: Vertical owner and duty rows with paired alternatives
// Authored with: Locus Draw 0.9.3
import { Scene, inspectSceneQuality } from '@locus-forge/locus-draw'

const files = {
  doc: 'docs/PI-WORKFLOW.md',
  launch: 'scripts/prepare-locus-map-run.mjs',
  pi: '.locus-pi/workflows/locus-map-compact/locus-map-compact.workflow.mjs',
  core: 'src/research/admission-body.js',
  route: 'scripts/lib/workflow/compact-route.mjs',
  reader: 'scripts/lib/workflow/compact-reader.mjs',
  prefix: 'scripts/lib/workflow/compact-prefix.mjs',
  native: 'scripts/lib/workflow/compact-native.mjs',
  admission: 'scripts/lib/workflow/compact-admission.mjs',
  report: 'scripts/lib/workflow/compact-report.mjs',
  final: 'scripts/lib/workflow/compact-final.mjs',
  access: 'scripts/lib/workflow/compact-access.mjs',
  handoff: 'scripts/lib/workflow/compact-handoff.mjs',
  unit: 'scripts/lib/workflow/route-body.js',
  build: 'scripts/lib/workflow/build-native-map.mjs'
}
const assignments = [
  ["intake", "Coordinator", "Before launch", "Turn the user’s question into a research brief", "Set the scope, source access, audience, delivery format and research mode.", "The coordinator resolves questions that could change the map and selects permitted executors. The launch preparer validates the inputs, available paths and limits. A new investigation starts at R0.", "doc:12-15 launch:45-61 route:14-27 handoff:542-552"],
  ["scope", "Research author", "R0–R3 · researchAuthor", "Identify components, boundaries and research questions", "Keep the user’s question intact, check the sources and decide how deeply to study each component.", "R0 defines what a reader should be able to answer. R1 identifies sources in scope and R2 draws component boundaries. R3 connects the questions to components. Each component marked expand must have at least one question.", "doc:25-28 pi:494-503 core:686-691 unit:44-56"],
  ["single", "Research author", "R4 · researchAuthor", "Study all selected components", "Write every dossier in the same call.", "In single mode, the research author handles R0 through R6 in one call. The dossier work adds evidence and unresolved gaps to the same research packet. The author continues directly to synthesis.", "doc:29-31 doc:40-43 core:705-715 route:146-158"],
  ["parallel", "Unit author", "R4 · researchUnitAuthor", "Study one assigned component", "Cite facts or gaps for each question.", "In parallel mode, each new dossier gets its own call. The unit author can add sources, facts, gaps and answers for the assigned component. Each answer must name at least one local fact or gap. The research author retains responsibility for synthesis.", "pi:505-520 admission:357-369 unit:137-157"],
  ["synthesis", "Research author", "R5–R6 · researchAuthor", "Connect the findings and choose what the map will show", "Link claims to evidence, seal the answer key and explain what the chosen view leaves out.", "R5 connects facts into relations and claims. Its private key covers each reader task once, including dangerous inferences. R6 selects the view and explains coverage and exclusions while preserving the tasks, key and meaning of the evidence.", "doc:30-31 core:473-484 core:839-848 pi:516-521"],
  ["review", "Source reviewer", "R7 · sourceReviewer", "Check the facts, original question and proposed view independently", "Read the cited lines. Missing evidence blocks the build. Send factual errors back to research.", "The reviewer must be independent of the research author. Acceptance requires three positive decisions and coverage of the sources behind the selected view. A request for revision reopens the specified research stage and invalidates downstream approval. Blocked work cannot advance.", "core:880-888 admission:74-81 access:141-162 route:174-181 doc:441-448"],
  ["build", "Map author", "authorBuild · mapAuthor", "Build the approved view and check the result", "Produce the editable source, portable map and previews. Changes in meaning go back to research.", "The map author writes author/map.mjs and invokes the assigned builder. The returned paths must match the last successful build. The author may correct presentation within the build allowance. If the approved view cannot express the facts, the author must request research changes.", "doc:33-33 doc:66-73 doc:398-402 build:86-117 build:120-133"],
  ["reader", "Fresh reader", "reader", "Answer the questions from the public map alone", "Record first answers once, including uncertainty. The reader sees no key, prior answers or research files.", "The reader opens the assigned public surface and records the first answer for every task, with the view and reading conditions. A complete but mistaken answer is still useful. The reader cannot revise it or grade it.", "doc:298-302 doc:398-402 doc:413-418 handoff:522-527 admission:288-327"],
  ["limit", "Current Pi host", "incomplete", "Stop before assessment", "Pi can’t confirm what the reader saw first.", "The ordinary Pi host in this copy cannot attest the reader’s complete starting context. Even if every public PNG was opened, the run remains incomplete. Use of a forbidden tool makes the answers unusable.", "reader:5-27 reader:31-54 reader:125-148 route:354-362"],
  ["assess", "Assessor", "assessor", "Compare first answers with the key", "Send errors to research or the map author.", "This is a separate, conditional call. The assessor receives the unchanged answers, private key, reader tasks and delivery conditions. A presentation problem can return to the map author. A factual problem can reopen research, requiring another review. The original answers stay intact.", "handoff:533-541 admission:329-352 route:174-181 route:210-236 doc:441-448"],
  ["verify", "Run verifier", "Post-run check", "Verify the run and report any missing evidence", "Acceptance requires independent calls, source checks, a verified map, a valid reading and a passing assessment.", "The verification tool reconstructs the run and rechecks the built document. It compares observed calls and access with the recorded decisions. Missing proof leaves an incomplete result and a list of gaps. Even a correct assessment alone cannot establish acceptance.", "report:45-72 final:4-50 doc:563-573"]
]
const transfers = [
  ["brief", "intake", "scope", "Question and scope", "The research author receives the request verbatim with the audience, language, delivery conditions and source limits. The workflow rejects a change to this frame at R0.", "admission:54-73 pi:494-502"],
  ["same", "scope", "single", "Single mode", "The launch setting researchMode = single keeps the entire R0–R6 investigation with researchAuthor. No unit author is called.", "doc:40-48 route:146-158"],
  ["split", "scope", "parallel", "Parallel mode", "With researchMode = parallel, accepted R3 decisions define one unit for each expanded component. The workflow sends each fresh unit and its assigned questions to a separate researchUnitAuthor call.", "admission:255-263 unit:44-56 pi:505-513"],
  ["kept", "single", "synthesis", "Same call continues", "Within the research call, R5 uses the facts and gaps from R4. The workflow checks the ordered stage results before moving to review.", "core:691-693 admission:231-252 doc:40-43"],
  ["collected", "parallel", "synthesis", "All units accepted", "Each assigned unit must return exactly once. One blocked unit stops the run. Otherwise, revision requests send work to the earliest requested stage. Only the complete accepted group reaches the research author for synthesis.", "route:261-293 admission:372-398 pi:513-521"],
  ["proposal", "synthesis", "review", "Proposed view", "Both modes send the selected view and its supporting research to a separate reviewer. The reviewer checks the original question, the claims and the actual sources behind the selection.", "route:245-254 core:693-694 core:880-888 pi:523-528"],
  ["release", "review", "build", "R7 passed", "The workflow checks the source ranges the reviewer actually read. A positive decision without coverage cannot start the guarded build.", "prefix:316-335 access:141-151 build:86-89"],
  ["public", "build", "reader", "Public copy", "The workflow checks the built output, copies the document and images and publishes questions without the private key. The reader opens this public copy separately. A successful build alone says nothing about comprehension.", "handoff:475-503 native:69-81 doc:62-64"],
  ["halt", "reader", "limit", "Context unverified", "The current reader check reports reader_capability_gap even for an otherwise complete answer set. This decision stops the route before the assessor can run.", "native:42-53 admission:401-408 reader:5-27 route:354-362"],
  ["answers", "reader", "assess", "If reading is verified", "The intended route preserves the first answers exactly. The assessor receives the key separately from the research packet. The ordinary Pi host in this copy cannot establish the required reading conditions.", "handoff:522-541 reader:125-145 route:245-257 pi:544-548"],
  ["gaps", "limit", "verify", "Missing evidence", "The verifier reports the missing reader evidence against the run record. It cannot turn the presence of a built file into an accepted result.", "report:45-71 final:11-35"],
  ["candidate", "assess", "verify", "Passing result", "A successful assessment makes the result a candidate. The separate verification step still checks the source review, build, reader evidence and independent calls.", "admission:329-352 route:245-259 final:27-49 report:52-66"]
]
const sources = refs => refs.split(' ').map(ref => {
  const [key, lines] = ref.split(':')
  return files[key] + ':' + lines
})

const scene = new Scene({ style: 'handwritten', seed: 64 })
const ink = '#162b43', teal = '#006c69', dim = '#435970', rule = '#b6c7d5'
const text = (x, y, value, size, color = ink, options = {}) =>
  scene.text(x, y, value, { size, color, ...options })
const title = 'Who does what in Locus Map research?'
const question = 'Who owns each step in a fresh Pi investigation? Follow the arrows down to see what changes hands and which checks allow the next step.'
const width = 1360, gap = 28, half = (width - gap) / 2
const h = 76, spacing = 58, first = 119
const panels = [
  ['intake'], ['scope'], ['single', 'parallel'], ['synthesis'], ['review'],
  ['build'], ['reader'], ['limit', 'assess'], ['verify']
]
const boxes = new Map()
for (const [level, ids] of panels.entries()) {
  ids.forEach((id, index) => boxes.set(id, {
    x: index * (half + gap), y: first + level * (h + spacing),
    w: ids.length === 1 ? width : half
  }))
}
text(0, 0, 'LOCUS MAP   /   PI WORKFLOW', 17, teal)
text(0, 0, 'locus-map-compact', 16, dim, { width, align: 'right', family: 3 })
text(0, 30, title, 35)
text(0, 82, 'The research author leads both modes. In parallel mode, each selected component gets its own investigator.', 18, dim)

const levelField = id => ['limit', 'assess'].includes(id) ? 216 : 245
const nodes = assignments.map(([id, owner, stage, action, note, details, refs]) => {
  const { x, y, w } = boxes.get(id)
  const col = x + (w === width ? 298 : levelField(id))
  const frame = scene.rect(x, y, w, h, {
    color: rule, strokeWidth: 1.4, backgroundColor: '#fbfcfe', roughness: 0, cornerRadius: 10
  })
  const elements = [
    frame, text(x + 19, y + 10, owner, 22, teal),
    text(x + 19, y + 44, stage, 15, dim, { family: 3 }),
    text(col, y + 10, action, 22), text(col, y + 43, note, 18, dim)
  ]
  scene.group(elements)
  const node = { id, label: owner + ' · ' + action, anchorId: frame.id, elements, details, sources: sources(refs) }
  if (id === 'intake') node.materials = [{ sourcePath: files.doc + '#phases' }]
  if (id === 'verify') node.materials = [{ sourcePath: files.doc + '#post-launch-check-and-acceptance' }]
  return node
})
const relations = transfers.map(([id, from, to, label, details, refs]) => {
  const a = boxes.get(from), b = boxes.get(to)
  const narrow = a.w < b.w ? a : b
  const x = narrow.x + narrow.w / 2, start = a.y + h, end = b.y
  const arrow = scene.arrow([[x, start + 4], [x, end - 4]], {
    color: '#415d74', endArrowhead: 'triangle', strokeWidth: 1.8, roughness: 0
  })
  const caption = text(x - 240, (start + end) / 2 - 11, label, 17, ink, { width: 480, align: 'center' })
  return { id, from, to, kind: 'flow', label, elements: [arrow, caption], details, sources: sources(refs) }
})
text(0, first + panels.length * (h + spacing) - 40,
  'Locus Map 0.6.6+local.1789b31  ·  Research roles  ·  Source draft', 15, dim)
const quality = inspectSceneQuality(scene, { targetDisplayWidth: width, annotatedCards: true })
if (!quality.ok) console.warn('Draw quality', quality.score, JSON.stringify(quality.findings))
export default { profile: 'draw-scene-v1', id: 'workflow-ownership', title, question, scene, nodes, relations }
