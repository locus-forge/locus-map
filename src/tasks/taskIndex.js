import { taskCardStatus } from '../adapter/cards/taskStatus.js';
import { nativeEdgeStyle } from '../adapter/nativePresentation.js';

// Use the bottom diagram guide's normal samples, with only the relations present.
export function taskRelationKey(model) {
  const samples = new Map();
  for (const edge of model.edges) {
    if (samples.has(edge.kind)) continue;
    const style = nativeEdgeStyle(edge, model);
    samples.set(edge.kind, { id: edge.kind, label: edge.label, stroke: style.strokeColor,
      arrowhead: style.endArrowhead, strokeStyle: style.strokeStyle });
  }
  return [...samples.values()];
}

function taskPreview(task, relations) {
  const neighbors = relations.filter(edge => edge.from === task.id || edge.to === task.id).map(edge => {
    const outgoing = edge.from === task.id;
    const role = edge.type === 'parent' ? (outgoing ? 'Parent of' : 'Child of') : (outgoing ? 'Blocks' : 'Requires');
    return role + ' ' + (outgoing ? edge.to : edge.from);
  });
  const lines = [...neighbors, ...task.unresolved.slice(0, 24).map(value => value + ' (unresolved)')];
  return { id: task.id, title: task.title, archived: task.archived, status: task.status, locator: task.locator,
    references: lines, remaining: Math.max(0, task.unresolved.length - 24) };
}

// Task references join the authored graph to current local originals by stable ID and path.
export function bindTaskIndex(model, { tasks, relations }) {
  const records = new Map(tasks.map(task => ['task:' + task.id, task]));
  const index = [];
  for (const node of model.nodes) {
    if (!node.id.startsWith('task:')) continue;
    const task = records.get(node.id);
    if (!task || !node.sources?.includes(task.locator)) return { status: 'outdated' };
    const status = node.technical?.technology;
    if (model.presentationProfile === 'task-card-v1' && status !== taskCardStatus(task.status, task.archived)) return { status: 'outdated' };
    index.push(taskPreview(task, relations));
  }
  if (!index.length) return { status: 'outdated' };
  const sourceEdges = new Set(relations.map(edge => JSON.stringify([edge.type, 'task:' + edge.from, 'task:' + edge.to])));
  for (const edge of model.edges) {
    if (!records.has(edge.from) || !records.has(edge.to)) continue;
    const type = edge.kind === 'dependency' ? 'blocks' : edge.kind === 'flow' ? 'parent' : null;
    if (type && !sourceEdges.has(JSON.stringify([type, edge.from, edge.to]))) return { status: 'outdated' };
  }
  return { status: 'ready', count: index.length, model, tasks: index };
}
