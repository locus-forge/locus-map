import { LIMITS, isPlainText } from './safety.js';
import { isDrawSceneProfile } from './presentationProfile.js';

const record = value => value && typeof value === 'object' && !Array.isArray(value);
const text = value => typeof value === 'string' && value.length <= 1024 && isPlainText(value);
const only = (value, keys) => Object.keys(value).every(key => keys.includes(key));
export const fragmentTypes = ['group', 'alt', 'par', 'opt', 'loop', 'break', 'critical'];
export const maxSequenceEvents = 4 * LIMITS.edges;

// Both binding and cold admission use source nesting. Labels on successive
// arms of an alt or par select branches, never an execution order across them.
export function sequenceStructure(events) {
  if (!Array.isArray(events) || events.length > maxSequenceEvents) return { error: 'Expected a bounded sequence of source events.' };
  const stack = [], messages = [];
  for (const [index, event] of events.entries()) {
    if (!record(event)) return { error: 'Expected a sequence event.' };
    if (event.type === 'message') {
      if (!only(event, ['type', 'from', 'to', 'label', 'arrow', 'number', 'edge'])
        || !text(event.label) || !event.label.trim() || !['->', '-->', '->>', '-->>'].includes(event.arrow)
        || (event.number !== undefined && !Number.isSafeInteger(event.number))) return { error: 'Invalid sequence message.' };
      messages.push({ event, index, within: stack.map(entry => entry.label) });
    } else if (event.type === 'end') {
      if (!only(event, ['type']) || !stack.pop()) return { error: 'A fragment end needs an open fragment.' };
    } else {
      if (!only(event, ['type', 'label']) || !text(event.label)) return { error: 'Expected a fragment label.' };
      if (event.type === 'else') {
        const parent = stack.at(-1);
        if (!parent || !['alt', 'par'].includes(parent.type)) return { error: 'Only alternatives or parallel fragments have branches.' };
        parent.label = event.label;
      } else {
        if (!fragmentTypes.includes(event.type) || stack.length >= 32) return { error: 'Unsupported or excessively nested sequence fragment.' };
        stack.push({ type: event.type, label: event.label });
      }
    }
  }
  if (!messages.length || messages.length > LIMITS.edges || stack.length) {
    return { error: 'Close all fragments and provide 1–2,000 sequence messages.' };
  }
  return { messages };
}

export function validatePlantuml(model, report) {
  const spec = model.plantuml;
  const fail = message => report('INVALID_PLANTUML_MODEL', '/plantuml', message);
  if (!record(spec) || !isDrawSceneProfile(model.presentationProfile) || model.schemaVersion !== 2
    || model.layout?.family !== 'semantic') return fail('Native PlantUML requires a semantic Draw scene.');
  if (!Array.isArray(model.nodes) || !Array.isArray(model.edges)) return;
  const nodes = new Map(model.nodes.map(node => [node?.id, node]));
  const edges = new Map(model.edges.map(edge => [edge?.id, edge]));
  if (spec.kind === 'entities') {
    if (!only(spec, ['kind', 'objects']) || !record(spec.objects) || edges.size
      || Object.keys(spec.objects).length !== nodes.size) return fail('Expected one entry per bound entity.');
    for (const [id, object] of Object.entries(spec.objects)) {
      if (!record(object) || !only(object, ['fields', 'marks'])) return fail('Expected entity fields and marks.');
      const { fields, marks } = object;
      if (!nodes.has(id) || !Array.isArray(fields) || !fields.length || fields.length > 500
        || !fields.every(text) || !fields.includes(nodes.get(id)?.label)) return fail('Entity text must include its model label.');
      if (!Array.isArray(marks) || marks.length > 500 || marks.filter(m => m === 'outline').length > 1
        || !marks.every(m => ['line', 'rectangle', 'diamond', 'ellipse', 'outline'].includes(m))) return fail('Invalid entity marks.');
    }
    return;
  }
  if (spec.kind !== 'sequence' || !only(spec, ['kind', 'footbox', 'events', 'actors', 'legend'])
    || typeof spec.footbox !== 'boolean') return fail('Expected a native sequence with a footbox setting.');
  if (spec.actors !== undefined && (!Array.isArray(spec.actors) || spec.actors.length > nodes.size
    || new Set(spec.actors).size !== spec.actors.length || !spec.actors.every(id => nodes.has(id)))) {
    return fail('Each actor must identify one distinct participant.');
  }
  if (spec.legend !== undefined && (!Array.isArray(spec.legend) || !spec.legend.length
    || spec.legend.length > 128 || !spec.legend.every(line => text(line) && line.trim()))) {
    return fail('Use at most 128 plain legend lines.');
  }
  const { error, messages } = sequenceStructure(spec.events);
  if (error) return fail(error);
  for (const { event } of messages) {
    if (!nodes.has(event.from) || !nodes.has(event.to)) return fail('Each message needs two known participant aliases.');
    if (event.edge === undefined) continue;
    const edge = edges.get(event.edge);
    if (!edge || edge.from !== event.from || edge.to !== event.to || edge.label !== event.label
      || edge.kind !== 'flow') return fail('A named message must match one distinct directed relation.');
    edges.delete(event.edge);
  }
  if (edges.size) fail('Include every named relation exactly once in the sequence.');
}
