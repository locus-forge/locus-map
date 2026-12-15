// Purpose: Match files in the Shop library to their visible pages.
// Output format: One source-authored, interactive Locus Map canvas.
// Composition: Aligned disk, discovery and workspace panels with a refresh path.
// Authored with: Locus Draw 0.9.3, Locus Map 0.6.6+local.1789b31
const ink = '#142e46', muted = '#425f75', teal = '#006c63'
const border = '#b2c6d3', wash = '#d9f1ec', white = '#ffffff'

export function drawWorkspace(scene, title, evidence) {
  const nodes = [], relations = []
  const text = (x,y,value,size=18,color=ink,family=5) => scene.text(x,y,value,{size,color,family})
  const box = (x,y,w,h,stroke=border,fill=white) =>
    scene.rect(x,y,w,h,{color:stroke,backgroundColor:fill,strokeWidth:1.5,roughness:0,cornerRadius:10})
  const line = points => scene.line(points,{color:border,strokeWidth:1.3,roughness:0})
  const bounds = {}
  function panel(id,x,y,w,h,content) {
    const frame = box(x,y,w,h)
    const elements = [frame, text(x+20,y+14,evidence[id].label,23), line([[x+1,y+54],[x+w-1,y+54]])]
    const put = (dy,value,size=18,color=ink,dx=20,family=5) =>
      elements.push(text(x+dx,y+dy,value,size,color,family))
    const code = (dy,value,dx=20,color=ink,size=17) => put(dy,value,size,color,dx,3)
    const mark = (dy,dx,width,height) => elements.push(box(x+dx,y+dy,width,height,wash,wash))
    const branch = coords => elements.push(line(coords.map(([a,b])=>[x+a,y+b])))
    content(put,code,mark,branch)
    scene.group(elements)
    nodes.push({...evidence[id],detailsFormat:'commonmark-v1',anchorId:frame.id,elements})
    bounds[id]={left:[x-5,y+h/2],right:[x+w+5,y+h/2],top:[x+w/2,y-5],bottom:[x+w/2,y+h+5]}
  }
  function edge(id,from,to,port,other) {
    const a=bounds[from][port], b=bounds[to][other]
    const arrow=scene.arrow([a,b],{color:muted,strokeWidth:2,roughness:0})
    const caption=scene.text((a[0]+b[0])/2-86,(a[1]+b[1])/2-10,evidence[id].label,
      {size:16,width:172,align:'center',color:muted})
    relations.push({...evidence[id],detailsFormat:'commonmark-v1',from,to,elements:[arrow,caption]})
  }

  text(20,6,title,34)
  text(20,55,'Example   /   Run locus-map view from ~/shop/src. Follow the highlighted Orders map from disk to the Shop tab.',19,muted)
  const left=20, middle=558, right=1112
  const w=416, wide=432
  const top=108, topH=195, row=389, rowH=336, bottom=811, bottomH=169

  panel('registry',left,top,w,topH,(put,code)=>{
    code(66,'~/.locus-map/projects.toml',20,muted)
    code(94,'[[projects]]')
    code(117,'name = "Shop"')
    code(140,'folder = "~/shop/.locus-map"')
    code(163,'source_root = "~/shop"')
  })
  panel('tabs',middle,top,wide,topH,(put)=>{
    put(67,'The launcher picks the closest matching')
    put(92,'folder or optional source_root. Here,')
    put(117,'~/shop/src falls under Shop’s source_root.')
    put(155,'No match? Open the first registered tab.',17,muted)
  })
  panel('defaults',right,top,w,topH,(put,code)=>{
    put(67,'Show Personal. Also add and select the')
    put(92,'launch folder’s .locus-map/ if present.')
    put(132,'To skip the registry, run this at the root',17,muted)
    code(158,'locus-map view --local',20,muted,17)
  })
  panel('folder',left,row,w,rowH,(put,code,mark,branch)=>{
    code(71,'~/shop/.locus-map/',19,muted,18)
    branch([[28,100],[28,304],[47,304]])
    for (const y of [119,155,252,281]) branch([[28,y],[47,y]])
    branch([[64,170],[64,218],[80,218]])
    branch([[64,186],[80,186]])
    code(108,'locus-map.toml',55,muted)
    code(144,'orders/',55)
    code(175,'orders.mjs',89)
    mark(203,82,286,32)
    code(207,'orders.locus-map.json',89,teal,18)
    code(241,'plan/plan.excalidraw',55)
    code(270,'returns/returns.mjs',55)
    code(294,'artifacts/',55,muted)
  })
  panel('scan',middle,row,wide,rowH,(put)=>{
    put(68,'Match file names to topic folders',20)
    put(99,'The server walks up to 8 levels deep.')
    put(124,'It skips loose root files, hidden entries,')
    put(149,'symlinks and folders like artifacts/.')
    put(187,'A map and its source share one entry.')
    put(212,'Maps supply titles and views.')
    put(237,'Browsing never runs source code.')
    put(276,'Optional locus-map.toml sets titles,',17,muted)
    put(300,'order, links and the opening page.',17,muted)
  })
  panel('contents',right,row,w,rowH,(put,code,mark,branch)=>{
    put(72,'The browser lists pages from the catalog.',17,muted)
    mark(111,17,382,40)
    put(119,'Orders',20,teal,30)
    put(120,'saved map',17,teal,253)
    put(165,'plan',20,ink,30)
    put(167,'drawing',17,muted,253)
    put(209,'returns',20,ink,30)
    code(212,'UNBUILT',253,muted,16)
    branch([[20,253],[396,253]])
    put(268,'A lone .mjs or .puml opens source details.',17,muted)
    put(292,'Folders without a page get no row.',17,muted)
  })
  panel('change',left,bottom,w,bottomH,(put,code)=>{
    put(68,'The orders topic was UNBUILT until')
    put(95,'a build saved orders.locus-map.json')
    put(122,'beside orders.mjs.')
  })
  panel('refresh',middle,bottom,wide,bottomH,(put)=>{
    put(68,'The scan replaces the UNBUILT row')
    put(94,'with Orders. Unsaved edits stay open.')
    put(126,'Changed projects.toml? Restart the viewer.',17,muted)
  })
  panel('canvas',right,bottom,w,bottomH,(put)=>{
    put(68,'The viewer loads the saved map and')
    put(94,'shows its selected view in Excalidraw.')
    put(126,'Click a node or arrow for its Inspector.',17,muted)
  })

  edge('configured','registry','tabs','right','left')
  edge('fallback','defaults','tabs','left','right')
  edge('root','registry','folder','bottom','top')
  edge('request','tabs','scan','bottom','top')
  edge('files','folder','scan','right','left')
  edge('pages','scan','contents','right','left')
  edge('select','contents','canvas','bottom','top')
  edge('manual','change','refresh','right','left')
  edge('rescan','refresh','scan','top','bottom')
  text(20,1002,'Locus Map 0.6.6+local.1789b31   ·   Workspace discovery   ·   Folder to workspace',15,muted)
  return {nodes,relations}
}
