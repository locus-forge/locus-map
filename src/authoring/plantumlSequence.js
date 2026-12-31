import { fragmentTypes, maxSequenceEvents, sequenceStructure } from '../contract/plantuml.js';
import { LIMITS } from '../contract/safety.js';
import { eventGroup, guardText } from '../adapter/plantuml.js';
import { MapAuthoringError } from './mapAuthoring.js';

function reject(message, code = 'PLANTUML_SEQUENCE_UNSUPPORTED') {
  throw new MapAuthoringError([{ code, path: '/plantuml', message }]);
}

// Read only the statements we can check against the transfer. PlantUML still
// owns syntax, layout and rendering. Never recover missing calls by sorting y.
export function readSequence(lines) {
  const participants = new Map();
  const actors = [];
  const events = [];
  let blockEnd, legend, number, footbox = true;
  for (const line of lines) {
    if (events.length >= maxSequenceEvents || participants.size > LIMITS.nodes) reject('Sequence exceeds the model size limits.');
    if (blockEnd) {
      if (line === blockEnd || blockEnd === 'endlegend' && line === 'end legend') blockEnd = undefined;
      else if (blockEnd === 'endlegend') legend.push(line);
      continue;
    }
    if (/^legend(?:\s+(?:top|bottom|left|right|center)){0,2}$/u.test(line)) {
      if (legend) reject('Use one plain-text legend per sequence.');
      blockEnd = 'endlegend';
      legend = [];
      continue;
    }
    if (/^skinparam\s+/iu.test(line)) {
      if (line.endsWith('{')) blockEnd = '}';
      continue;
    }
    if (/^note\s+(?:over|left|right)\b/iu.test(line)) {
      if (!line.includes(':')) blockEnd = 'end note';
      continue;
    }
    if (/^title\s+/iu.test(line)) continue;
    if (line === 'hide footbox') { footbox = false; continue; }
    const numbering = /^autonumber(?:\s+(\d+))?$/u.exec(line);
    if (numbering) { number = Number(numbering[1] ?? 1); continue; }
    const participant = /^(actor|participant)\s+(?:"([^"]+)"\s+as\s+)?([\w.]+)$/u.exec(line);
    if (participant) {
      const [, kind, label, alias] = participant;
      if (participants.has(alias)) reject('Repeated participant alias "' + alias + '". Use distinct aliases.', 'PLANTUML_AMBIGUOUS');
      if (kind === 'actor') actors.push(alias);
      participants.set(alias, label ?? alias);
      continue;
    }
    const call = /^([\w.]+)\s*(-{1,2}>{1,2}|<{1,2}-{1,2})\s*([\w.]+)\s*:\s*(.+)$/u.exec(line);
    if (call) {
      const [, left, token, right, label] = call;
      const reverse = token.startsWith('<');
      const [from, to] = reverse ? [right, left] : [left, right];
      const arrow = reverse ? token.replaceAll('<', '>').split('').reverse().join('') : token;
      events.push({ type: 'message', from, to, arrow, label, ...(number !== undefined && { number: number++ }) });
      continue;
    }
    if (line === 'end') { events.push({ type: 'end' }); continue; }
    const fragment = /^(\w+)(?:\s+(.+))?$/u.exec(line);
    if (fragment && (fragmentTypes.includes(fragment[1]) || fragment[1] === 'else')) {
      events.push({ type: fragment[1], label: fragment[2] ?? '' });
      continue;
    }
    reject('Cannot verify this sequence statement: ' + line.slice(0, 100) + '. Use plain participant aliases, labeled messages and supported fragments.');
  }
  if (blockEnd) reject('Unclosed sequence block. Expected ' + blockEnd + '.');
  for (const event of events) {
    if (event.type !== 'message') continue;
    for (const name of [event.from, event.to]) if (!participants.has(name)) participants.set(name, name);
  }
  return { participants, spec: { kind: 'sequence', events, footbox, ...(actors.length && { actors }), ...(legend && { legend }) } };
}

export function bindLegend(legend, elements, rename) {
  const parts = elements.filter(e => e.customData?.plantuml?.kind === 'legend');
  if (!legend && !parts.length) return;
  const boxes = parts.filter(e => e.type === 'rectangle');
  const texts = parts.filter(e => e.type === 'text');
  if (!legend?.length || boxes.length !== 1 || parts.length !== texts.length + 1
    || texts.length !== legend.length || texts.some((e, i) => e.text !== legend[i])) {
    reject('The transfer must preserve each plain legend line and its frame.');
  }
  rename(boxes[0], 'legend/frame');
  texts.forEach((e, i) => rename(e, 'legend/line:' + i));
}

const BLOCK_KEYWORD_RE = /^(alt|else|group|opt|loop|par|critical|break)(?:\s+(.*))?$/iu;
const collapseSpace = value => value.trim().replace(/\s+/gu, ' ');

function stripBrackets(value) {
  const cleaned = collapseSpace(value);
  const guarded = /^\[([^\]]+)\]$/u.exec(cleaned);
  return guarded ? collapseSpace(guarded[1]) : cleaned;
}

function normalizeSegment(value) {
  const cleaned = collapseSpace(value);
  const keyword = BLOCK_KEYWORD_RE.exec(cleaned);
  if (keyword) {
    const head = keyword[1].toLowerCase();
    const body = keyword[2] ? stripBrackets(keyword[2]) : '';
    return body ? `${head} ${body}` : head;
  }
  return stripBrackets(cleaned);
}

function messageFrames(events) {
  const stack = [];
  const framesByMessage = [];
  for (const event of events) {
    if (event.type === 'message') {
      framesByMessage.push(stack.map(frame => ({ ...frame })));
    } else if (event.type === 'end') {
      stack.pop();
    } else if (event.type === 'else') {
      const top = stack.at(-1);
      if (top) top.branchLabel = event.label;
    } else {
      stack.push({ type: event.type, openerLabel: event.label });
    }
  }
  return framesByMessage;
}

function matchesWithin(path, frames, within) {
  if (within === undefined) return true;
  if (Array.isArray(within) && within.length === path.length
    && within.every((seg, i) => stripBrackets(seg) === stripBrackets(path[i]))) {
    return true;
  }
  const segments = (typeof within === 'string' ? [within] : within).map(normalizeSegment);
  function matchFrom(frameIdx, segIdx) {
    if (segIdx === segments.length) return true;
    if (frameIdx === frames.length) return false;
    const frame = frames[frameIdx];
    const seg = segments[segIdx];
    const openerFull = normalizeSegment(frame.openerLabel ? `${frame.type} ${frame.openerLabel}` : frame.type);
    const openerBare = frame.openerLabel ? stripBrackets(frame.openerLabel) : '';
    if (frame.branchLabel !== undefined) {
      const branchFull = normalizeSegment(frame.branchLabel ? `else ${frame.branchLabel}` : 'else');
      const branchBare = frame.branchLabel ? stripBrackets(frame.branchLabel) : '';
      const matchesBranch = candidate => candidate === branchFull || (branchBare !== '' && candidate === branchBare);
      if (seg === openerFull && segIdx + 1 < segments.length && matchesBranch(segments[segIdx + 1])) {
        if (matchFrom(frameIdx + 1, segIdx + 2)) return true;
      }
      if (matchesBranch(seg)) {
        if (matchFrom(frameIdx + 1, segIdx + 1)) return true;
      }
    } else if (seg === openerFull || (openerBare !== '' && seg === openerBare)) {
      if (matchFrom(frameIdx + 1, segIdx + 1)) return true;
    }
    return matchFrom(frameIdx + 1, segIdx);
  }
  return matchFrom(0, 0);
}

export function bindMessages(declarations, events, groups, rename) {
  const { error, messages } = sequenceStructure(events);
  if (error) reject(error);
  if (messages.length !== groups.length) reject('The transferred message count differs from the source.');
  const framesList = messageFrames(events);
  const indexedMessages = messages.map((entry, i) => ({ ...entry, frames: framesList[i] }));
  for (const [i, { event, index }] of indexedMessages.entries()) {
    const { arrow, labels } = groups[i];
    const address = arrow.customData.plantuml;
    const expected = [...(event.number === undefined ? [] : [String(event.number)]), event.label];
    if (address.from !== event.from || address.to !== event.to
      || expected.length !== labels.length || labels.some((part, j) => part.text !== expected[j])) {
      reject('Cannot confirm sender, receiver or plain caption for "' + event.label + '". Check the transfer and remove inline markup.');
    }
    const prefix = eventGroup(index) + '/';
    rename(arrow, prefix + 'arrow');
    rename(labels.at(-1), prefix + 'caption');
    if (labels.length === 2) rename(labels[0], prefix + 'number');
  }

  return declarations.map(({ id, from, to, label, within, occurrence, ...metadata }) => {
    if (label !== undefined && (typeof label !== 'string' || !label.trim())) {
      reject('Use a non-empty string for message label when provided.', 'PLANTUML_BINDING');
    }
    if (occurrence !== undefined && (typeof occurrence !== 'number' || !Number.isInteger(occurrence) || occurrence < 1)) {
      reject('Use a positive integer (>= 1) for message occurrence.', 'PLANTUML_BINDING');
    }
    if (within !== undefined) {
      const validString = typeof within === 'string' && within.trim().length > 0;
      const validArray = Array.isArray(within) && within.length > 0
        && within.every(name => typeof name === 'string' && name.trim().length > 0);
      if (!validString && !validArray) {
        reject('Use a non-empty string or array of enclosing group or branch labels for within.', 'PLANTUML_BINDING');
      }
    }
    const expectedLabel = label === undefined ? undefined : label.trim();
    const hits = indexedMessages.filter(({ event, within: path, frames }) =>
      event.from === from && event.to === to
      && (expectedLabel === undefined || event.label === expectedLabel)
      && matchesWithin(path, frames, within));
    const target = from + ' → ' + to + (expectedLabel !== undefined ? ' "' + expectedLabel + '"' : '');
    let hit;
    if (occurrence !== undefined) {
      hit = hits[occurrence - 1];
      if (!hit) reject('No message matches ' + target + ' at occurrence ' + occurrence + '. Check aliases, caption, branch and occurrence.', 'PLANTUML_MISSING');
      if (hit.event.edge !== undefined) {
        reject('Ambiguous or already bound message ' + target + ' at occurrence ' + occurrence + '.', 'PLANTUML_AMBIGUOUS');
      }
    } else {
      if (!hits.length) reject('No message matches ' + target + '. Check aliases, caption and branch.', 'PLANTUML_MISSING');
      if (hits.length !== 1 || hits[0].event.edge !== undefined) {
        reject('Ambiguous or already bound message ' + target + '. Qualify it with within, occurrence or give each call a distinct caption.', 'PLANTUML_AMBIGUOUS');
      }
      hit = hits[0];
    }
    const { event, index } = hit;
    event.edge = id;
    const prefix = eventGroup(index) + '/';
    return { id, from, to, label: expectedLabel ?? event.label, ...metadata, anchorId: prefix + 'arrow',
      elementIds: [prefix + 'arrow', prefix + 'caption', ...(event.number === undefined ? [] : [prefix + 'number'])] };
  });
}

// The native transfer exports an outline twice (background and foreground),
// a tab and a caption. Guards and separators have no semantic name of their own.
export function bindFragments(events, elements, rename) {
  const shapes = elements.filter(e => e.customData?.plantuml?.kind === 'shape');
  const boxes = shapes.filter(e => e.type === 'rectangle');
  const captions = shapes.filter(e => e.type === 'text');
  const dividers = elements.filter(e => e.type === 'line' && e.customData?.plantuml?.kind === 'line');
  const same = (a, b) => Math.abs(a - b) < 0.01;
  let captionIndex = 0;
  const textPart = (label, prefix) => {
    const position = captions.findIndex((e, i) => i >= captionIndex && e.text === label);
    if (position < 0) reject('Missing fragment caption "' + label + '". Use plain group and branch labels.');
    captionIndex = position + 1;
    const caption = captions[position];
    rename(caption, prefix);
    return caption;
  };
  for (const [index, event] of events.entries()) {
    if (event.type === 'message' || event.type === 'end') continue;
    const prefix = eventGroup(index) + '/';
    if (event.type === 'else') {
      if (!dividers.length) reject('Missing branch separator in the transferred scene.');
      rename(dividers.shift(), prefix + 'divider');
    } else {
      const caption = textPart(event.type === 'group' ? event.label : event.type, prefix + 'title');
      const tabs = boxes.filter(box => box.groupIds.includes(caption.groupIds[0]));
      if (tabs.length !== 1) reject('Cannot identify the fragment tab. Check the PlantUML style.');
      const [tab] = tabs;
      const frames = boxes.filter(box => box !== tab && same(box.x, tab.x) && same(box.y, tab.y));
      if (frames.length !== 2) reject('Cannot identify the fragment outline. Check the PlantUML style.');
      rename(tab, prefix + 'tab');
      rename(frames[0], prefix + 'frame');
      rename(frames[1], prefix + 'outline');
    }
    if (event.type !== 'group' && event.label) {
      textPart(guardText(event.label), prefix + 'guard');
    }
  }
  if (dividers.length) reject('Unrecognized branch separators. Use a single standard sequence page.');
}
