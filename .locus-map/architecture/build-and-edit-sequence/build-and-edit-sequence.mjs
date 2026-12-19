// Purpose: Trace one node move from a fresh build to a confirmed write
// Output format: Interactive Locus Map with a PNG preview
// Composition: Five participant lifelines, time downward, dashed replies
// Authored with: Locus Draw 0.9.4
import { readFileSync } from 'node:fs'
import { Scene } from '@locus-forge/locus-draw'

const trace = JSON.parse(readFileSync(new URL('./source/trace.json', import.meta.url), 'utf8'))
const scene = new Scene({ style: 'handwritten', seed: 42 })
const ink = '#1d3549', blue = '#1c58ac', teal = '#007663', amber = '#984711'
const title = 'From a Locus Map build to your first saved edit'
const question = 'What happens from the first .mjs build until my moved node is saved?'
const text = (x, y, width, label, size, color = ink, align = 'left') =>
  scene.text(x, y, label, { width, size, color, align })
const rect = (x, y, w, h, color, fill = color, cornerRadius = 0) =>
  scene.rect(x, y, w, h, { color, backgroundColor: fill, strokeWidth: 1, cornerRadius, roughness: 0 })

const phases = {
  build: ['01    Build the map', 'Map runs the .mjs file, links shapes to the model and checks that a browser can restore the drawing.'],
  view: ['02    Start the viewer', 'Run a separate command to open the map file for writing. Keep the printed address private.'],
  open: ['03    Load the map', 'The viewer keeps the revision it opened so the server can detect a later change on disk.'],
  move: ['04    Save the move', 'Dragging changes the drawing in memory. Save checks it against the model before sending it.']
}
const centers = new Map(trace.participants.map(({ id }, i) => [id, 132 + i * 350]))
const bands = [], rows = new Map()
let y = 140
for (const { id } of trace.messages) {
  if (phases[id]) {
    bands.push([y, ...phases[id]])
    y += 59
  }
  rows.set(id, y)
  y += 38
}
text(24, 6, 1060, title, 32)
text(24, 52, 1400, 'Save writes the new position to .locus-map.json. The model and the .mjs source stay the same.', 21, teal)
// Each pair belongs to one exchange. Other contacts are individual events.
const exchanges = {
  cli: [['build', 'result'], ['view', 'print']],
  you: [['build', 'result'], ['view', 'print'], ['open', 'show'], ['save', 'report']],
  viewer: [['open', 'show'], ['save', 'report']],
  server: [['start', 'address'], ['request', 'load'], ['submit', 'confirm']]
}
function activity(id, x) {
  const spans = (exchanges[id] ?? []).map(([first, last]) => [rows.get(first), rows.get(last)])
  const marks = spans.map(([top, bottom]) => scene.line([[x, top - 4], [x, bottom + 4]],
    { color: blue, strokeWidth: 6, roughness: 0 }))
  for (const message of trace.messages) {
    if (message.from !== id && message.to !== id) continue
    const row = rows.get(message.id)
    if (spans.some(([top, bottom]) => row >= top && row <= bottom)) continue
    const color = message.reply ? teal : blue
    marks.push(scene.ellipse(x - 4.5, row - 4.5, 9, 9,
      { color, backgroundColor: color, fillStyle: 'solid', strokeWidth: 1, roughness: 0 }))
  }
  return marks
}
const nodes = trace.participants.map(person => {
  const x = centers.get(person.id)
  const end = person.id === 'cli' ? rows.get('print') + 16 : y - 14
  // Leave space for the long publication caption before the first viewer message.
  const begin = person.id === 'viewer' ? rows.get('publish') + 17 : 132
  const line = rect(x - 0.5, begin, 1, end - begin, '#b3c4ce')
  const header = rect(x - 108, 87, 216, 46, '#9aafbe', '#f2f6f9', 9)
  const label = text(x - 104, 96, 208, person.label, 21, ink, 'center')
  const elements = [line, header, label]
  if (begin > 132) elements.push(rect(x - 0.5, 133, 1, rows.get('publish') - 150, '#b3c4ce'))
  elements.push(...activity(person.id, x))
  scene.group(elements)
  return { ...person, elements, anchorId: line.id, detailsFormat: 'commonmark-v1' }
})
for (const [top, heading, summary] of bands) {
  scene.group([
    rect(24, top, 1616, 36, '#eaf1f6'),
    text(36, top + 6, 255, heading, 19),
    text(335, top + 6, 1270, summary, 19)
  ])
}
const relations = trace.messages.map(({ reply, ...message }) => {
  const a = centers.get(message.from), b = centers.get(message.to), row = rows.get(message.id)
  const direction = Math.sign(b - a), color = reply ? teal : blue
  // Matching 32-unit end segments keep the bound caption centered and the open tip at 16.
  const start = a + direction * 4, end = b - direction * 4
  const arrow = scene.arrow([[start, row], [start + direction * 32, row], [end - direction * 32, row], [end, row]], {
    color, strokeWidth: 2, dashed: reply, endArrowhead: 'arrow', roundness: null, roughness: 0
  })
  const width = Math.abs(a - b) - 48
  const caption = text((a + b - width) / 2, row - 11, width, message.label, 19, color, 'center')
  return { ...message, kind: reply ? 'data' : 'call', detailsFormat: 'commonmark-v1',
    elements: [arrow, caption], anchorId: arrow.id }
})

function marginNote(id, x, w, heading, lines, color = ink) {
  const top = rows.get(id) - (id === 'replace' ? 31 : 9)
  const items = [rect(x, top, 3, 19 + 22 * lines.length, color), text(x + 15, top - 4, w, heading, 18, color)]
  lines.forEach((line, index) => items.push(text(x + 15, top + 21 + index * 22, w, line, 17, color)))
  scene.group(items)
}
marginNote('request', 36, 365, 'With a read-only link', ['You can inspect the map,', 'but you cannot save to this file.'])
marginNote('move', 36, 365, 'Changed a mapped label?', ['The viewer blocks Save.', 'Update the source and rebuild.'], amber)
marginNote('replace', 36, 365, 'Another window saved first?', ['The server blocks a stale revision.', 'Your draft stays in the window.'], amber)
text(24, y + 2, 1400, 'Locus Map   ·   First edit   /   Sequence', 15, '#54697c')
export default { profile: 'draw-scene-v1', id: 'build-and-edit-sequence', title, question, scene, nodes, relations }
