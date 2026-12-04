// Editable project author source. The task build supplies facts and ordinary Map geometry primitives.
export default function taskMap({ tasks, relations }, { measureCards, checkGeometry, taskCardStatus }) {
  const rows = taskRows(tasks, relations);
  const items = rows.map(row => row.task);
  const key = id => 'task:' + id;
  const source = {
    schemaVersion: 1, id: 'local-tasks', title: 'Tasks', profile: 'task-card-v1', language: 'en',
    nodes: items.map(task => ({ id: key(task.id), label: canvasText(task.title, 200) || task.id,
      sources: [task.locator], tag: canvasText(task.id, 48), ...(task.description && { body: canvasText(task.description, 240) }),
      technology: taskCardStatus(task.status, task.archived) })),
    relations: relations.map(({ from, to, type }, i) => ({ id: 'link-' + i, from: key(from), to: key(to),
      label: type === 'blocks' ? 'Blocks' : 'Parent of', line: type === 'blocks' ? 'solid' : 'dashed',
      kind: type === 'blocks' ? 'dependency' : 'flow' })),
    layout: { mode: 'auto', direction: 'TB', routing: 'curved' },
    page: { legend: false },
  };
  const sizes = measureCards(source);
  source.layout = arrange(source, rows, sizes);
  try {
    checkGeometry(source);
    return source;
  } catch (error) {
    const recoverable = new Set(['LAYOUT_RESOURCE_LIMIT', 'ROUTE_POINT_LIMIT', 'CURVE_UNREADABLE', 'DECLARED_ROUTE_OBSTRUCTED']);
    if (!recoverable.has(error.code) && !error.diagnostics?.some(item => recoverable.has(item.code))) throw error;
    // Keep source-backed relationships readable when a family has too many curves.
    const incoming = Map.groupBy(source.relations, edge => edge.to);
    for (const node of source.nodes) {
      const refs = incoming.get(node.id)?.map(edge => (edge.kind === 'flow' ? 'Child of ' : 'Requires ') + edge.from.slice(5));
      if (!refs) continue;
      const text = refs.join(' · ');
      node.body = canvasText([text.length > 200 ? refs[0] + ' · +' + (refs.length - 1) + ' more' : text, node.body].filter(Boolean).join(' · '), 240);
    }
    source.relations = [];
    source.question = 'Cards list their parents and prerequisites where curves would be unreadable.';
    source.layout = arrange(source, rows, measureCards(source));
    return source;
  }
}

function canvasText(text, max) {
  const clean = text.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060\u2063\u2066-\u2069\ufeff]/gu, ' ')
    .replace(/[<>\[\]`]/gu, char => ({ '<': '‹', '>': '›', '[': '⟦', ']': '⟧', '`': '′' })[char]).replace(/\s+/gu, ' ').trim();
  // A leading Markdown list or heading marker is allowed inside quoted canvas copy.
  const quote = /^(?:#{1,6}|[-+*]|\d+\.)\s/u.test(clean);
  const budget = quote ? max - 2 : max;
  const value = clean.length > budget ? clean.slice(0, budget - 1).replace(/[\ud800-\udbff]$/u, '') + '…' : clean;
  return quote ? '“' + value + '”' : value;
}

// Keep each connected family together. Visit prerequisites before their dependents;
// an edge back to an ancestor remains a real, upward-pointing edge on the canvas.
function taskRows(tasks, relations) {
  const records = new Map(tasks.map((task, index) => [task.id, { task, index, incoming: [], outgoing: [] }]));
  for (const edge of relations) {
    records.get(edge.to).incoming.push(edge);
    records.get(edge.from).outgoing.push(edge);
  }
  const components = [], assigned = new Set();
  for (const start of records.values()) {
    if (assigned.has(start)) continue;
    const members = [], stack = [start];
    assigned.add(start);
    while (stack.length) {
      const row = stack.pop();
      members.push(row);
      const neighbors = [...row.incoming.map(e => e.from), ...row.outgoing.map(e => e.to)];
      for (const id of neighbors) {
        const neighbor = records.get(id);
        if (!assigned.has(neighbor)) { assigned.add(neighbor); stack.push(neighbor); }
      }
    }
    const archive = members.every(row => row.task.archived);
    components.push({ members: members.sort((a, b) => a.index - b.index), rank: (archive ? 2 : 0) + (members.length === 1 ? 1 : 0) });
  }

  const rows = [], visited = new Set(), depth = new Map();
  for (const { members } of components.sort((a, b) => a.rank - b.rank)) {
    const first = rows.length;
    function visit(row) {
      if (visited.has(row)) return;
      visited.add(row);
      let indent = 0;
      for (const edge of row.incoming) {
        const parent = records.get(edge.from);
        visit(parent);
        if (depth.has(parent)) {
          const branch = edge.type === 'parent' || parent.outgoing.length > 1;
          indent = Math.max(indent, depth.get(parent) + Number(branch));
        }
      }
      depth.set(row, Math.min(3, indent));
      rows.push({ task: row.task, x: depth.get(row) * 64, componentStart: rows.length === first });
    }
    members.forEach(visit);
  }
  return rows;
}

function arrange(source, rows, sizes) {
  const positions = {}, boxes = new Map();
  let y = 0;
  for (const [i, node] of source.nodes.entries()) {
    const { width, height } = sizes.get(node.id);
    if (i && rows[i].componentStart) y += 24;
    const x = rows[i].x;
    positions[node.id] = { x, y };
    boxes.set(node.id, { index: i, x, width, height });
    y += height + 64;
  }
  // A long column can use the full signed coordinate range of a Map scene.
  for (const point of Object.values(positions)) point.y -= Math.round(y / 2);

  const lanes = { left: [], right: [] };
  const rightEdge = Math.max(...[...boxes.values()].map(box => box.x + box.width));
  const sideFor = edge => edge.kind === 'flow' ? 'left' : 'right';
  const adjacent = edge => edge.kind === 'dependency' && boxes.get(edge.to).index === boxes.get(edge.from).index + 1;
  const sideEdges = source.relations.filter(edge => !adjacent(edge));
  const outgoing = Map.groupBy(sideEdges, edge => edge.from + '/' + sideFor(edge));
  const incoming = Map.groupBy(sideEdges, edge => edge.to + '/' + sideFor(edge));
  // Give shared endpoints separate, ordered attachment points on their card face.
  for (const peers of outgoing.values()) peers.sort((a, b) => boxes.get(b.to).index - boxes.get(a.to).index);
  for (const peers of incoming.values()) peers.sort((a, b) => boxes.get(a.from).index - boxes.get(b.from).index);
  const fraction = (peers, edge) => 0.12 + 0.76 * (peers.indexOf(edge) + 1) / (peers.length + 1);

  // Inner branches take the nearer corridor; longer siblings fan outside them.
  const span = edge => Math.abs(boxes.get(edge.to).index - boxes.get(edge.from).index);
  for (const edge of [...source.relations].sort((a, b) => span(a) - span(b))) {
    const from = boxes.get(edge.from), to = boxes.get(edge.to);
    let sourceSide, targetSide, fromAt, toAt, waypoints;
    if (adjacent(edge)) {
      sourceSide = 'bottom'; targetSide = 'top';
      fromAt = 0.48; toAt = 0.52;
      const sx = from.x + from.width * fromAt, tx = to.x + to.width * toAt;
      const sy = positions[edge.from].y + from.height, ty = positions[edge.to].y;
      waypoints = [{ x: sx + (tx - sx) * 0.1, y: sy + (ty - sy) * 0.33 },
        { x: tx - (tx - sx) * 0.1, y: ty - (ty - sy) * 0.33 }];
    } else {
      const side = sideFor(edge), sign = side === 'left' ? -1 : 1;
      sourceSide = targetSide = side;
      fromAt = fraction(outgoing.get(edge.from + '/' + side), edge);
      toAt = fraction(incoming.get(edge.to + '/' + side), edge);
      const start = Math.min(from.index, to.index), end = Math.max(from.index, to.index);
      let lane = lanes[side].findIndex(spans => spans.every(span => end < span.start || start > span.end));
      if (lane < 0) { lane = lanes[side].length; lanes[side].push([]); }
      lanes[side][lane].push({ start, end });
      const sx = from.x + (sign > 0 ? from.width : 0), tx = to.x + (sign > 0 ? to.width : 0);
      const sy = positions[edge.from].y + from.height * fromAt, ty = positions[edge.to].y + to.height * toAt;
      const outer = (sign < 0 ? 0 : rightEdge) + sign * (72 + 48 * lane);
      // An open arc bows away from intervening rows, with a horizontal tangent at each card.
      waypoints = [1, 2, 3, 4, 5, 6, 7].map(i => {
        const angle = i * Math.PI / 8, t = (1 - Math.cos(angle)) / 2;
        return { x: sx + (tx - sx) * t + (outer - (sx + tx) / 2) * Math.sin(angle),
          y: sy + (ty - sy) * t };
      });
    }
    edge.ports = { from: { side: sourceSide, at: fromAt }, to: { side: targetSide, at: toAt } };
    edge.route = { waypoints };
  }
  return { mode: 'explicit', routing: 'curved', positions };
}
