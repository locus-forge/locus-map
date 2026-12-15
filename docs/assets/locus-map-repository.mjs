// Purpose: Show how an agent's answer becomes editable without losing its link to code
// Output format: One interactive Locus Map document with a PNG preview
// Composition: Directed handoffs around a cutaway of the portable file
// Authored with: Locus Draw 0.9.3
import { Scene, inspectSceneQuality } from '@locus-forge/locus-draw'
import { evidence } from './source/evidence.mjs'

export default function ({ cardText }) {
  const scene = new Scene({ style: 'handwritten', seed: 27 })
  const nodes = [], relations = []
  const ink = '#18304e', teal = '#066a69', muted = '#405873', border = '#a8bbc9'
  const title = 'How a repository question becomes an editable Locus Map'
  const question = 'How does Locus Map turn a repository question into an editable map? Arrows show what passes between steps or which condition applies. The two panels belong to the same file.'
  const width = 452, step = 608, wide = width + step, page = wide + step
  const text = (x,y,value,size=cardText.body,color=ink) => scene.text(x,y,value,{size,color})
  const box = (x,y,w,h,accent=false) => scene.rect(x,y,w,h,{
    color: accent ? teal : border, strokeWidth: 1.5, roughness: 0.32,
    backgroundColor: accent ? '#eef9f7' : '#ffffff',
  })
  function add(id,label,elements) {
    scene.group(elements)
    nodes.push({id,label,...evidence[id],elements,anchorId:elements[0].id})
  }
  function card(id,x,y,w,h,label,first,second) {
    const accent = id === 'check'
    add(id,label,[
      box(x,y,w,h,accent), text(x+21,y+14,label,23,accent ? teal : ink),
      text(x+21,y+53,'• '+first), text(x+21,y+82,'• '+second),
    ])
  }
  function edge(id,from,to,label,x1,y1,x2,y2) {
    const arrow = scene.arrow([[x1,y1],[x2,y2]],{color:teal,strokeWidth:2,roughness:0})
    const caption = text((x1+x2)/2,(y1+y2)/2-10,label,cardText.caption,teal)
    relations.push({id,from,to,label,kind:'flow',...evidence[id],elements:[arrow,caption],anchorId:arrow.id})
  }
  const across = (id,from,to,label,x,y) => edge(id,from,to,label,x+6,y,x+step-width-6,y)
  const down = (id,from,to,label,x,y,end) => edge(id,from,to,label,x,y+6,x,end-7)

  text(0,0,title,35)
  text(0,54,'The agent traces the code. Map links the explanation to a drawing you can rearrange without changing the source.',21,muted)
  text(1431,12,'SOURCE WALKTHROUGH',16,teal)
  card('question',0,111,width,121,'Ask about a repository',
    '“Where does Save put my edits?”','Share the code with a coding agent.')
  card('author',step,111,width,121,'Trace the answer in code',
    'The agent traces Save to storage.','It writes a map source file with citations.')
  card('build',step*2,111,width,121,'Build the map',
    'The module uses Draw to build a scene.','Map checks that the file reopens.')
  across('brief','question','author','Question',width,171)
  across('module','author','build','.mjs source',wide,171)

  const name = 'Save the new layout'
  add('document','One portable .locus-map.json file',[
    box(0,308,page,207,true),
    text(23,323,'One portable file',24,teal), text(253,326,'.locus-map.json',20,ink),
    text(872,326,'Shared IDs connect each fact to its shapes and text.',20,teal),
    box(21,370,797,125), box(849,370,798,125),
    text(44,385,'Model',23,teal), text(871,385,'Excalidraw scene',23,teal),
    text(44,421,'Nodes and arrows carry names, explanations and code references.'),
    text(871,421,'Shapes, text and arrows carry positions, styles and links to model IDs.'),
    text(44,458,'Node ID  ·  save',17,teal), text(275,458,'Label  ·  '+name,17,muted),
    text(871,458,'semanticId  ·  save',17,teal), text(1139,458,'Card parts  ·  frame and text',17,muted),
  ])
  down('output','build','document','Checks pass',step*2+width/2,232,308)
  card('viewer',0,591,wide,121,'Open the file in the local viewer',
    'Excalidraw displays the saved scene. The viewer looks up each item in the model.',
    'Select a node or arrow to inspect it, or switch to Edit to rearrange the drawing.')
  card('inspect',step*2,591,width,121,'Inspect the evidence',
    'Inspector opens the matching note.','Follow the citations back to the code.')
  down('open','document','viewer','Model and scene',wide/2,515,591)
  across('select','viewer','inspect','Selection',wide,651)
  card('check',0,788,wide,121,'Check the edit before saving',
    'Map checks the edited scene against the model and the original names, IDs and arrow directions.',
    'To write the file, Map also needs write access and the current revision.')
  card('conflict',step*2,788,width,121,'Keep the newer file',
    'Map stops the save if the file changed.','Copy your edits before reopening.')
  down('submit','viewer','check','Save edited scene',wide/2,712,788)
  across('stale','check','conflict','Stale file',wide,848)
  card('save',0,985,width,121,name,
    'Map updates the .locus-map.json file.','Reopen it to see the new position.')
  card('reject',step,985,width,121,'Block the new label',
    'The saved card keeps its original label.','You can ask the agent for a rename.')
  card('rebuild',step*2,985,width,121,'Review and rebuild',
    'The agent reviews and updates the .mjs.','If you saved edits, Map keeps both files.')
  down('moved','check','save','Move only',width/2,909,985)
  down('renamed','check','reject','Mapped name changed',step+width/2,909,985)
  across('proposal','reject','rebuild','Edit request',wide,1045)
  text(0,1134,'Locus Map 0.6.6+local.1789b31   ·   Locus Draw 0.9.3   ·   Repository walkthrough   /   Handoffs and file contents',15,muted)
  text(1336,1134,'Draft   ·   Source claims unverified',15,muted)

  const report = inspectSceneQuality(scene,{targetDisplayWidth:1600,annotatedCards:true})
  if (!report.ok) console.warn(report.findings)
  return {profile:'draw-scene-v1',id:'locus-map-repository',title,question,scene,nodes,relations}
}
