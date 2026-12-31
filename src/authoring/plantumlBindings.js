import { copyJson } from '../bundle/safety.js';
import { LIMITS } from '../contract/safety.js';
import { actorStrokes, objectGroup } from '../adapter/plantuml.js';
import { MapAuthoringError } from './mapAuthoring.js';
import { bindFragments, bindLegend, bindMessages, readSequence } from './plantumlSequence.js';

const address = element => element?.customData?.plantuml;
const record = value => value && typeof value === 'object' && !Array.isArray(value);
function fail(message, code = 'PLANTUML_BINDING') {
  throw new MapAuthoringError([{ code, path: '/plantuml', message }]);
}

function checkFields(value, keys, where) {
  if (!record(value)) fail('Expected an object for ' + where + '.');
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) fail('Unsupported ' + where + ' field "' + key + '".');
  }
}

function one(parts, name) {
  if (parts.length === 1) return parts[0];
  if (!parts.length) fail('Missing ' + name + '. Use the exact transfer alias, including its enclosing namespace.', 'PLANTUML_MISSING');
  fail('Ambiguous ' + name + '. Choose a distinct, fully qualified name.', 'PLANTUML_AMBIGUOUS');
}

function indexScene(elements) {
  const groups = new Map(), names = new Map(), ids = new Map();
  for (const [index, element] of elements.entries()) {
    if (!element?.id || typeof element.id !== 'string' || ids.has(element.id) || element.isDeleted
      || !Array.isArray(element.groupIds) || !element.groupIds.every(id => typeof id === 'string' && id)
      || element.boundElements != null && (!Array.isArray(element.boundElements) || element.boundElements.some(ref => !ref?.id))
      || [element.startBinding, element.endBinding].some(ref => ref != null && !ref.elementId)
      || element.customData?.locusMap || element.customData?.locusSemanticId) {
      fail('The transfer must provide live elements with distinct IDs and native PlantUML metadata.', 'PLANTUML_TRANSFER_INVALID');
    }
    ids.set(element.id, 'part:' + index);
    for (const group of element.groupIds) {
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push(element);
    }
    const owner = address(element);
    if (['participant', 'entity'].includes(owner?.kind)) {
      if (!owner.name || typeof owner.name !== 'string') fail('An entity or participant has no transfer alias.');
      if (!names.has(owner.name)) names.set(owner.name, []);
      names.get(owner.name).push(element);
    }
  }
  const rename = (element, name) => {
    if (!ids.get(element.id).startsWith('part:')) fail('A transferred part has more than one owner.', 'PLANTUML_AMBIGUOUS');
    ids.set(element.id, name);
    return name;
  };
  const lookup = id => ids.get(id) ?? fail('The transfer contains a dangling reference.', 'PLANTUML_TRANSFER_INVALID');
  // Transfer IDs may contain "->". Rewrite the full reference graph, including
  // native Excalidraw back-references, before the normal portable scene checks.
  function normalize() {
    const groupIds = new Map([...groups.keys()].map((id, i) => [id, 'group:' + i]));
    for (const element of elements) {
      const id = lookup(element.id);
      element.id = id;
      element.groupIds = element.groupIds.map(group => groupIds.get(group));
      if (id.startsWith('event:') && address(element)?.kind === 'message') {
        element.groupIds = [id.split('/')[0]];
      }
      if (id.startsWith('object:')) element.groupIds = [id.split('/')[0]];
      for (const ref of element.boundElements ?? []) ref.id = lookup(ref.id);
      for (const binding of [element.startBinding, element.endBinding]) if (binding) binding.elementId = lookup(binding.elementId);
      if (element.containerId) element.containerId = lookup(element.containerId);
      delete element.customData;
    }
  }
  return { groups, names, rename, normalize };
}

function messageGroups(elements, groups) {
  const arrows = elements.filter(e => e.type === 'arrow');
  const used = new Set();
  const result = arrows.map(arrow => {
    const a = address(arrow);
    const parts = groups.get(arrow.groupIds[0]);
    if (a?.kind !== 'message' || !parts || !arrow.startBinding || !arrow.endBinding
      || parts.some(part => used.has(part) || address(part)?.kind !== 'message'
        || address(part).from !== a.from || address(part).to !== a.to
        || (part !== arrow && (part.type !== 'text' || address(part).part !== 'label')))) {
      fail('Expected one bound arrow and a plain caption per sequence message.', 'PLANTUML_SEQUENCE_UNSUPPORTED');
    }
    for (const part of parts) used.add(part);
    return { arrow, labels: parts.filter(part => part !== arrow) };
  });
  if (elements.some(e => address(e)?.kind === 'message' && !used.has(e))) fail('The transfer has an incomplete sequence message.');
  return result;
}

function participantNode(id, label, metadata, parts, spec, rename) {
  const actor = spec.actors?.includes(id);
  const own = (type, role, slot) => {
    const part = one(parts.filter(e => e.type === type && address(e).part === role), id + ' ' + role + ' ' + type);
    if (type === 'text' && part.text !== label) fail('The displayed participant name differs from its source declaration: ' + id);
    return rename(part, objectGroup(id) + '/' + slot);
  };
  const anchorId = own('rectangle', 'lifeline', 'anchor');
  const elementIds = [anchorId, own('line', 'lifeline', 'line')];
  for (const role of spec.footbox ? ['head', 'tail'] : ['head']) {
    elementIds.push(own('text', role, role === 'head' ? 'name' : 'footer'), own(actor ? 'ellipse' : 'rectangle', role, role));
    if (!actor) continue;
    const lines = parts.filter(e => e.type === 'line' && address(e).part === role);
    if (lines.length !== actorStrokes.length) fail('Use a standard vector actor for "' + id + '".', 'PLANTUML_SEQUENCE_UNSUPPORTED');
    lines.forEach((line, i) => elementIds.push(rename(line, objectGroup(id) + '/' + role + ':' + actorStrokes[i])));
  }
  if (parts.length !== elementIds.length) fail('Use simple participant headers and lifelines for "' + id + '".', 'PLANTUML_SEQUENCE_UNSUPPORTED');
  return { id, kind: actor ? 'actor' : 'participant', label, ...metadata, anchorId, elementIds };
}

function entityNode(id, metadata, parts, objects, rename) {
  const proxies = parts.filter(e => address(e).part === 'bindingFrame');
  const anchor = one(proxies.length ? proxies : parts.filter(e => e.type === 'rectangle' && address(e).part === 'shape'), id + ' shape');
  if (parts.some(e => !e.groupIds.includes(anchor.groupIds[0]))) fail('Multiple groups for "' + id + '".', 'PLANTUML_AMBIGUOUS');
  const texts = parts.filter(e => e.type === 'text');
  const label = texts.find(e => !e.text.startsWith('«'))?.text;
  if (!label) fail('Missing the entity name for "' + id + '".');
  const marks = parts.filter(e => e !== anchor && e.type !== 'text');
  const outline = proxies.length ? one(marks.filter(e => address(e).part === 'shape' && e.type === 'line'), id + ' outline') : null;
  objects[id] = { fields: texts.map(e => e.text), marks: marks.map(e => e === outline ? 'outline' : e.type) };
  const prefix = objectGroup(id) + '/';
  const anchorId = rename(anchor, prefix + 'anchor');
  const elementIds = [
    anchorId,
    ...texts.map((e, i) => rename(e, prefix + 'text:' + i)),
    ...marks.map((e, i) => rename(e, prefix + 'part:' + i)),
  ];
  return { id, label, kind: 'entity', ...metadata, anchorId, elementIds };
}

function entityDeclaration(line) {
  const c4 = /^(Boundary|\w+_Boundary|(?:System|Container|Component|Person)(?:Db|Queue)?(?:_Ext)?)\s*\(\s*("[^"]+"|[\w.:-]+)\s*,/u.exec(line);
  if (c4) return { alias: c4[2].replace(/^"|"$/gu, ''), boundary: c4[1].endsWith('Boundary') };
  const uml = /^(?:abstract\s+)?(abstract|class|interface|enum|entity|annotation|object|record|struct|protocol|exception|metaclass|stereotype|package|namespace)\s+/iu.exec(line);
  if (!uml) return {};
  const tokens = /^("(?:[^"\\]|\\.)+"|[\w.:-]+)(?:\s+as\s+("[^"]+"|[\w.:-]+))?/iu.exec(line.slice(uml[0].length));
  if (!tokens) return {};
  // Both 'class "Display" as Alias' and 'class Alias as "Display"' name Alias.
  const [, left, right] = tokens;
  const alias = right && !right.startsWith('"') ? right : left.replace(/^"|"$/gu, '');
  return { alias, boundary: /^(?:package|namespace)$/iu.test(uml[1]) };
}

// PlantUML can merge two declarations into one SVG group. Check the selected
// full names, not counts of leaf names: a relationship can introduce another
// class with the same short name in a completely different package.
function checkEntityNames(lines, names, objects) {
  const selected = new Set(Object.keys(objects));
  const shortNames = new Set([...selected].map(name => name.split('.').at(-1)));
  const seen = new Set(), scopes = [''];
  let textEnd;
  for (const [i, line] of lines.entries()) {
    // Text blocks and class members can quote declarations verbatim.
    if (textEnd) {
      if (line.toLowerCase().replace(/^end\s+/u, 'end') === textEnd) textEnd = undefined;
      continue;
    }
    if (line === '}') {
      if (scopes.length === 1) fail('Unrecognized declaration block. Use a named package or C4 boundary.', 'PLANTUML_UNSUPPORTED');
      scopes.pop();
      continue;
    }
    const scope = scopes.at(-1);
    if (scope === null || line === '{') continue;
    if (/^<style>$/iu.test(line)) { textEnd = '</style>'; continue; }
    const prose = /^(?:(?:left|right|center)\s+)?(title|header|footer|caption)$/iu.exec(line)
      ?? /^(legend)(?:\s+(?:left|right|center|top|bottom)){0,2}$/iu.exec(line);
    if (prose) {
      textEnd = 'end' + prose[1].toLowerCase();
      continue;
    }
    const note = /^(?:floating\s+)?([hr]?note)\b(.*)$/iu.exec(line);
    if (note) {
      // A single colon introduces note text. Quoted names and member
      // selectors such as Invoice::total can contain colons of their own.
      const target = note[2].trim().replace(/"(?:[^"\\]|\\.)*"/gu, '""').replaceAll('::', '');
      if (!target.startsWith('""') && !target.includes(':')) textEnd = 'end' + note[1].toLowerCase();
      continue;
    }
    const { alias, boundary } = entityDeclaration(line);
    const skin = /^skinparam\b/iu.test(line);
    if ((alias || skin || /^together\b/iu.test(line)) && (line.endsWith('{') || lines[i + 1] === '{')) {
      if (scopes.length > 32) fail('Use at most 32 nested declaration blocks.');
      // A class body contains members. Packages and C4 boundaries contain
      // new declarations. Layout blocks such as "together" keep the scope.
      if (skin || (alias && !boundary)) scopes.push(null);
      else scopes.push(boundary ? scope + alias + '.' : scope);
    }
    if (boundary || !alias) continue;
    const literal = scope + alias;
    // PlantUML can expose a colon in a quoted name as a dot in the SVG.
    const name = names.has(literal) ? literal : literal.replaceAll(':', '.');
    if (!shortNames.has(name.split('.').at(-1))) continue;
    if (!names.has(name)) fail('Cannot confirm the scope of "' + name + '". Use explicit package or C4 boundary aliases.', 'PLANTUML_AMBIGUOUS');
    if (!selected.has(name)) continue;
    if (seen.has(name)) fail('Ambiguous declaration "' + name + '". Use distinct aliases in the source.', 'PLANTUML_AMBIGUOUS');
    seen.add(name);
  }
  if (textEnd || scopes.length !== 1) {
    fail('Cannot verify declarations after an unclosed block. Expected ' + (textEnd ?? '}') + '.', 'PLANTUML_UNSUPPORTED');
  }
  for (const name of selected) {
    if (!seen.has(name)) fail('No explicit declaration for "' + name + '". Select a declared class or C4 entity. '
      + 'A relationship alone cannot identify it.', 'PLANTUML_MISSING');
  }
}

export function bindPlantumlScene(declaration, rawScene, lines) {
  const { id, title, question, objects = {}, messages = [], materials } = declaration;
  checkFields(declaration, ['plantuml', 'id', 'title', 'question', 'objects', 'messages', 'materials'], 'PlantUML');
  if (!record(objects) || !Array.isArray(messages) || !(Object.keys(objects).length + messages.length)) {
    fail('Provide named objects or messages for the Inspector.');
  }
  if (Object.keys(objects).length > LIMITS.nodes || messages.length > LIMITS.edges) fail('Too many named objects or messages.');
  const metadata = ['details', 'detailsFormat', 'sources', 'status', 'materials'];
  for (const [key, item] of Object.entries(objects)) checkFields(item, [...metadata, 'kind', 'links', 'technical'], key);
  for (const item of messages) {
    checkFields(item, [...metadata, 'id', 'from', 'to', 'label', 'within', 'technology'], 'message');
    if (![item.id, item.from, item.to, item.label].every(value => typeof value === 'string' && value.trim())) {
      fail('Each message needs a stable id, from, to and a plain label.');
    }
  }
  const scene = copyJson(rawScene);
  const { elements } = scene;
  if (elements.some(e => e?.type === 'image') || Object.keys(scene.files ?? {}).length) {
    fail('Embedded images cannot be transferred into a portable Map scene. Use vector shapes or attach an image as a material.', 'UNSUPPORTED_SCENE_ASSETS');
  }
  const { names, groups, rename, normalize } = indexScene(elements);
  for (const name of Object.keys(objects)) {
    if (names.has(name)) continue;
    const qualified = [...names.keys()].filter(key => key.endsWith('.' + name));
    if (qualified.length > 1) fail('Ambiguous alias "' + name + '". Use a fully qualified name.', 'PLANTUML_AMBIGUOUS');
    fail('Missing alias "' + name + '". Use the exact transfer name, including its enclosing namespace.', 'PLANTUML_MISSING');
  }
  let plantuml, nodes, relations;
  if (elements.some(e => ['participant', 'message'].includes(address(e)?.kind))) {
    const { spec, participants } = readSequence(lines);
    plantuml = spec;
    nodes = [...participants].map(([name, label]) =>
      participantNode(name, label, objects[name], names.get(name) ?? [], spec, rename));
    if ([...names.keys()].some(name => !participants.has(name))) fail('The transfer contains a participant absent from the source.');
    relations = bindMessages(messages, spec.events, messageGroups(elements, groups), rename);
    bindFragments(spec.events, elements, rename);
    bindLegend(spec.legend, elements, rename);
  } else {
    if (messages.length) fail('Message selectors require a sequence. Bind C4 containers or classes by their full names.');
    checkEntityNames(lines, names, objects);
    plantuml = { kind: 'entities', objects: Object.create(null) };
    nodes = Object.entries(objects).map(([name, item]) => entityNode(name, item, names.get(name), plantuml.objects, rename));
    relations = [];
  }
  normalize();
  return {
    source: { profile: 'draw-scene-v1', id, title, scene, nodes, relations,
      ...(question !== undefined && { question }), ...(materials !== undefined && { materials }) },
    drawBindings: { plantuml },
  };
}
