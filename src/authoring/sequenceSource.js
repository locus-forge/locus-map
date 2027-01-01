import { EXCALIFONT, SCENE_EPOCH, Scene } from '@locus-forge/locus-draw';
import { presentation as drawPresentation } from '@locus-forge/locus-draw/scene';
import {
  ACTIVITY_SPAN_OVERHANG,
  ACTIVITY_SPAN_WIDTH,
  CONTACT_DOT_SIZE,
  SEQUENCE_CALL_COLOR,
  SEQUENCE_RETURN_COLOR,
  compactSequenceArrowPoints,
  computeSequenceActivitySpans,
} from '../adapter/sequenceNotation.js';
import { validateNodeCoverage } from '../contract/adrs.js';
import { citationDiagnostics } from '../contract/citations.js';
import { isValidDiagramType } from '../contract/diagramType.js';
import { DRAW_SCENE_PROFILE } from '../contract/presentationProfile.js';
import { deepFreeze, isPlainText, isReservedKey, isSafeUrl } from '../contract/safety.js';
import { SEQUENCE_MESSAGE_KINDS, STATUSES } from '../contract/validation.js';
import { isMarkdownText } from '@locus-forge/locus-draw/source';
import { copyJson as copyBundleJson } from '../bundle/safety.js';
import { compileDrawSceneSource } from './drawSceneSource.js';
import { MapAuthoringError } from './mapAuthoring.js';
import { validateAuthorNodeAdrs } from './nodeAdrs.js';

export const SEQUENCE_SOURCE_PROFILE = 'sequence-v1';

const MIN_PARTICIPANTS = 2;
const MAX_PARTICIPANTS = 12;
const MIN_MESSAGES = 1;
const MAX_MESSAGES = 48;
const MAX_FRAMES = 16;
const MAX_TOTAL_FRAMES = 32;
const MAX_FRAME_DEPTH = 2;
const MAX_BRANCHES_PER_ALT = 6;
const MAX_NOTES = 16;
const MAX_ORDER = 1000;

const ROOT_KEYS = new Set([
  'schemaVersion',
  'profile',
  'diagramType',
  'overview',
  'id',
  'title',
  'question',
  'style',
  'participants',
  'messages',
  'frames',
  'notes',
]);

const PARTICIPANT_KEYS = new Set([
  'id',
  'label',
  'kind',
  'status',
  'technology',
  'details',
  'body',
  'detailsFormat',
  'bodyFormat',
  'sources',
  'links',
  'coverage',
  'adrs',
]);

const MESSAGE_KEYS = new Set([
  'id',
  'from',
  'to',
  'label',
  'kind',
  'order',
  'condition',
  'technology',
  'status',
  'details',
  'body',
  'detailsFormat',
  'bodyFormat',
  'sources',
]);

const FRAME_KEYS = new Set(['id', 'kind', 'label', 'guard', 'messages', 'branches', 'frames']);
const BRANCH_KEYS = new Set(['guard', 'messages', 'frames']);
const NOTE_KEYS = new Set(['id', 'message', 'side', 'text']);

const FRAME_KINDS = Object.freeze(['alt', 'opt', 'break']);
const NOTE_SIDES = Object.freeze(['left', 'right']);
const STYLES = Object.freeze(['default', 'handwritten']);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;

const PALETTE = Object.freeze({
  title: '#0f172a',
  subtitle: '#475569',
  headerFill: '#f8fafc',
  headerStroke: '#1e3a8a',
  headerText: '#0f172a',
  headerTech: '#475569',
  lifeline: '#94a3b8',
  call: SEQUENCE_CALL_COLOR,
  async: '#0369a1',
  return: SEQUENCE_RETURN_COLOR,
  messageText: '#1e293b',
  maskFill: '#ffffff',
  noteFill: '#fffbeb',
  noteStroke: '#d97706',
  noteText: '#334155',
  keyText: '#475569',
  frame: Object.freeze({
    alt: Object.freeze({ stroke: '#64748b', tabFill: '#f1f5f9', tabText: '#0f172a' }),
    opt: Object.freeze({ stroke: '#0369a1', tabFill: '#e0f2fe', tabText: '#0c4a6e' }),
    break: Object.freeze({ stroke: '#b45309', tabFill: '#fef3c7', tabText: '#78350f' }),
  }),
});

const TITLE_SIZE = 22;
const QUESTION_SIZE = 13;
const HEADER_LABEL_SIZE = 15;
const HEADER_TECH_SIZE = 11.5;
const MESSAGE_LABEL_SIZE = 13;
const FRAME_BADGE_SIZE = 11.5;
const FRAME_GUARD_SIZE = 12;
const NOTE_TEXT_SIZE = 11.5;
const KEY_TEXT_SIZE = 11.5;
const LINE_HEIGHT = 1.25;

const CANVAS_MARGIN = 48;
const HEADER_PAD_X = 16;
const HEADER_PAD_Y = 12;
const HEADER_MIN_WIDTH = 148;
const HEADER_MAX_WIDTH = 256;
const HEADER_MIN_GAP = 48;
const MIN_COLUMN_STEP = 220;
const LABEL_MAX_WIDTH = 256;
const LABEL_SIDE_MARGIN = 36;
const LABEL_MASK_PAD_X = 6;
const LABEL_MASK_PAD_Y = 3;
const LABEL_ARROW_GAP = 10;
const SELF_LOOP_WIDTH = 48;
const SELF_LOOP_HEIGHT = 30;
const FRAME_HEADER_HEIGHT = 32;
const FRAME_HEADER_GAP = 14;
const BRANCH_HEADER_HEIGHT = 28;
const BRANCH_HEADER_GAP = 14;
const FRAME_BOTTOM_PAD = 12;
const FRAME_AFTER_GAP = 16;
const FRAME_PAD_X_DEPTH_1 = 56;
const FRAME_PAD_X_DEPTH_2 = 34;
const FRAME_NEST_INSET_X = 16;
const NOTE_WIDTH = 236;
const NOTE_PAD_X = 12;
const NOTE_PAD_Y = 10;
const NOTE_RAIL_GAP = 40;
const NOTE_STACK_GAP = 14;

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const validId = value => typeof value === 'string' && ID_PATTERN.test(value) && !isReservedKey(value);
const fail = (code, path, message) => {
  throw new MapAuthoringError([{ code, path, message }]);
};

/** Identify a declarative `profile: "sequence-v1"` authoring source. */
export function isSequenceSource(input) {
  return isRecord(input) && input.profile === SEQUENCE_SOURCE_PROFILE;
}

function checkPlainText(value, path, max, report, { allowEmpty = false } = {}) {
  if (typeof value !== 'string') {
    report('INVALID_TYPE', path, 'Expected a string.');
    return false;
  }
  if ((!allowEmpty && !value.trim()) || value.length > max) {
    report('OUT_OF_RANGE', path, `Text must contain ${allowEmpty ? '0' : '1'}–${max} characters.`);
    return false;
  }
  if (!isPlainText(value)) {
    report('INVALID_TEXT', path, 'Use plain text without HTML markup or control characters.');
    return false;
  }
  return true;
}

function checkDetailsFields(entry, path, report) {
  if (Object.hasOwn(entry, 'details') && Object.hasOwn(entry, 'body') && entry.details !== entry.body) {
    report('CONFLICTING_FIELDS', path, 'Provide either details or body, not two different values.');
  }
  if (Object.hasOwn(entry, 'detailsFormat') && Object.hasOwn(entry, 'bodyFormat') && entry.detailsFormat !== entry.bodyFormat) {
    report('CONFLICTING_FIELDS', path, 'Provide either detailsFormat or bodyFormat, not two different values.');
  }
  const format = entry.detailsFormat ?? entry.bodyFormat;
  if (format !== undefined && format !== 'commonmark-v1') {
    report('INVALID_VALUE', `${path}/detailsFormat`, 'Expected commonmark-v1.');
  }
  const text = entry.details ?? entry.body;
  if (format !== undefined && text === undefined) {
    report('REQUIRED_FIELD', `${path}/details`, 'detailsFormat requires details or body.');
  }
  if (text !== undefined) {
    if (typeof text !== 'string') {
      report('INVALID_TYPE', `${path}/details`, 'Expected details text to be a string.');
    } else if (text.length > 16_384) {
      report('OUT_OF_RANGE', `${path}/details`, 'Details text exceeds 16384 characters.');
    } else if (format === 'commonmark-v1') {
      if (!isMarkdownText(text)) report('INVALID_TEXT', `${path}/details`, 'Use text without control characters.');
    } else if (!isPlainText(text)) {
      report('INVALID_TEXT', `${path}/details`, 'Use plain text without HTML markup or control characters.');
    }
  }
}

function checkSources(value, path, report) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 16) {
    report('OUT_OF_RANGE', path, 'Expected 1–16 source citations.');
    return;
  }
  value.forEach((citation, index) => {
    for (const item of citationDiagnostics(citation)) {
      report(item.code, `${path}/${index}`, item.message);
    }
  });
}

function checkLinks(value, path, report) {
  if (!Array.isArray(value) || value.length > 20) {
    report('OUT_OF_RANGE', path, 'Expected at most 20 links.');
    return;
  }
  value.forEach((link, index) => {
    const linkPath = `${path}/${index}`;
    if (!isRecord(link)) {
      report('INVALID_TYPE', linkPath, 'Expected a link object with label and href.');
      return;
    }
    for (const key of Object.keys(link)) {
      if (key !== 'label' && key !== 'href') report('UNKNOWN_FIELD', `${linkPath}/${key}`, `Unknown link field "${key}".`);
    }
    checkPlainText(link.label, `${linkPath}/label`, 256, report);
    if (!isSafeUrl(link.href)) report('UNSAFE_URL', `${linkPath}/href`, 'Links must use HTTPS without credentials.');
  });
}

function checkBranchMessages(list, path, messageIndexById, report) {
  if (!Array.isArray(list) || !list.length) {
    report('SEQUENCE_FRAME_INVALID', path, 'Each frame branch must reference at least one message ID.');
    return null;
  }
  const seen = new Set();
  const indices = [];
  let ok = true;
  for (const [index, msgId] of list.entries()) {
    const itemPath = `${path}/${index}`;
    if (typeof msgId !== 'string' || !messageIndexById.has(msgId)) {
      report('SEQUENCE_FRAME_INVALID', itemPath, `Frame message "${String(msgId)}" does not match any declared message ID.`);
      ok = false;
      continue;
    }
    if (seen.has(msgId)) {
      report('SEQUENCE_FRAME_INVALID', itemPath, `Frame message "${msgId}" is listed more than once in the same branch.`);
      ok = false;
      continue;
    }
    seen.add(msgId);
    indices.push(messageIndexById.get(msgId));
  }
  if (!ok) return null;
  indices.sort((a, b) => a - b);
  const start = indices[0], end = indices.at(-1);
  if (end - start + 1 !== indices.length) {
    report('SEQUENCE_FRAME_INVALID', path, 'Frame branch messages must form a contiguous slice in message order.');
    return null;
  }
  return { start, end };
}

function validateFramesList(frames, path, depth, enclosingSpan, messageIndexById, seenFrameIds, counter, report) {
  if (!Array.isArray(frames)) {
    report('INVALID_TYPE', path, 'Expected an array of decision frames.');
    return [];
  }
  if (depth > MAX_FRAME_DEPTH) {
    if (frames.length > 0) {
      report('SEQUENCE_FRAME_DEPTH_EXCEEDED', path, `Sequence decision frames support at most depth ${MAX_FRAME_DEPTH}.`);
    }
    return [];
  }
  if (frames.length > MAX_FRAMES) {
    report('OUT_OF_RANGE', path, `Expected at most ${MAX_FRAMES} sibling frames.`);
  }
  const validatedSpans = [];
  for (const [index, frame] of frames.slice(0, MAX_FRAMES).entries()) {
    const framePath = `${path}/${index}`;
    counter.total += 1;
    if (counter.total > MAX_TOTAL_FRAMES) {
      report('OUT_OF_RANGE', framePath, `Sequence source allows at most ${MAX_TOTAL_FRAMES} total frames.`);
      break;
    }
    if (!isRecord(frame)) {
      report('INVALID_TYPE', framePath, 'Expected a frame declaration object.');
      continue;
    }
    for (const key of Object.keys(frame)) {
      if (!FRAME_KEYS.has(key)) report('UNKNOWN_FIELD', `${framePath}/${key}`, `Unknown frame field "${key}".`);
    }
    if (!validId(frame.id)) report('INVALID_ID', `${framePath}/id`, 'Expected a valid frame ID.');
    else if (seenFrameIds.has(frame.id)) report('DUPLICATE_ID', `${framePath}/id`, `Duplicate frame ID "${frame.id}".`);
    else seenFrameIds.add(frame.id);

    if (!FRAME_KINDS.includes(frame.kind)) {
      report('SEQUENCE_FRAME_INVALID', `${framePath}/kind`, `Frame kind must be one of: ${FRAME_KINDS.join(', ')}.`);
    }
    if (Object.hasOwn(frame, 'label')) checkPlainText(frame.label, `${framePath}/label`, 256, report);
    if (Object.hasOwn(frame, 'guard')) checkPlainText(frame.guard, `${framePath}/guard`, 256, report);

    const hasBranches = Object.hasOwn(frame, 'branches');
    const hasMessages = Object.hasOwn(frame, 'messages');
    const hasDirectFrames = Object.hasOwn(frame, 'frames');

    if (hasBranches && (hasMessages || hasDirectFrames)) {
      report('SEQUENCE_FRAME_INVALID', framePath, 'Provide either branches or shorthand messages/frames, not both.');
      continue;
    }
    if (!hasBranches && !hasMessages) {
      report('SEQUENCE_FRAME_INVALID', framePath, 'A frame must declare either messages or branches.');
      continue;
    }

    let frameSpan = null;
    if (hasBranches) {
      if (!Array.isArray(frame.branches) || frame.branches.length < 1 || frame.branches.length > MAX_BRANCHES_PER_ALT) {
        report('SEQUENCE_FRAME_INVALID', `${framePath}/branches`, `Expected 1–${MAX_BRANCHES_PER_ALT} branches.`);
        continue;
      }
      if (FRAME_KINDS.includes(frame.kind) && frame.kind !== 'alt' && frame.branches.length > 1) {
        report('SEQUENCE_FRAME_INVALID', `${framePath}/branches`, `Only "alt" frames support multiple branches; "${frame.kind}" allows a single branch.`);
      }
      const branchSpans = [];
      let branchesValid = true;
      for (const [branchIndex, branch] of frame.branches.entries()) {
        const branchPath = `${framePath}/branches/${branchIndex}`;
        if (!isRecord(branch)) {
          report('INVALID_TYPE', branchPath, 'Expected a frame branch object.');
          branchesValid = false;
          continue;
        }
        for (const key of Object.keys(branch)) {
          if (!BRANCH_KEYS.has(key)) report('UNKNOWN_FIELD', `${branchPath}/${key}`, `Unknown branch field "${key}".`);
        }
        if (Object.hasOwn(branch, 'guard')) checkPlainText(branch.guard, `${branchPath}/guard`, 256, report);
        const span = checkBranchMessages(branch.messages, `${branchPath}/messages`, messageIndexById, report);
        if (!span) {
          branchesValid = false;
          continue;
        }
        branchSpans.push({ span, branchPath });
        if (Object.hasOwn(branch, 'frames')) {
          if (!Array.isArray(branch.frames)) {
            report('INVALID_TYPE', `${branchPath}/frames`, 'Expected an array of nested frames.');
          } else if (depth >= MAX_FRAME_DEPTH) {
            if (branch.frames.length > 0) {
              report('SEQUENCE_FRAME_DEPTH_EXCEEDED', `${branchPath}/frames`, `Sequence decision frames support at most depth ${MAX_FRAME_DEPTH}.`);
            }
          } else {
            validateFramesList(branch.frames, `${branchPath}/frames`, depth + 1, span, messageIndexById, seenFrameIds, counter, report);
          }
        }
      }
      if (branchesValid && branchSpans.length) {
        let contiguous = true;
        for (let k = 1; k < branchSpans.length; k += 1) {
          if (branchSpans[k].span.start !== branchSpans[k - 1].span.end + 1) {
            report('SEQUENCE_FRAME_INVALID', branchSpans[k].branchPath, 'Branches in an alt frame must be contiguous and non-overlapping in message order.');
            contiguous = false;
          }
        }
        if (contiguous) {
          frameSpan = { start: branchSpans[0].span.start, end: branchSpans.at(-1).span.end, framePath };
        }
      }
    } else {
      const span = checkBranchMessages(frame.messages, `${framePath}/messages`, messageIndexById, report);
      if (span) {
        frameSpan = { ...span, framePath };
        if (hasDirectFrames) {
          if (!Array.isArray(frame.frames)) {
            report('INVALID_TYPE', `${framePath}/frames`, 'Expected an array of nested frames.');
          } else if (depth >= MAX_FRAME_DEPTH) {
            if (frame.frames.length > 0) {
              report('SEQUENCE_FRAME_DEPTH_EXCEEDED', `${framePath}/frames`, `Sequence decision frames support at most depth ${MAX_FRAME_DEPTH}.`);
            }
          } else {
            validateFramesList(frame.frames, `${framePath}/frames`, depth + 1, span, messageIndexById, seenFrameIds, counter, report);
          }
        }
      }
    }

    if (frameSpan) {
      if (enclosingSpan && (frameSpan.start < enclosingSpan.start || frameSpan.end > enclosingSpan.end)) {
        report('SEQUENCE_FRAME_INVALID', framePath, 'Nested frame messages must stay within the enclosing branch messages.');
      }
      validatedSpans.push(frameSpan);
    }
  }

  validatedSpans.sort((a, b) => a.start - b.start || a.end - b.end);
  for (let i = 1; i < validatedSpans.length; i += 1) {
    if (validatedSpans[i].start <= validatedSpans[i - 1].end) {
      report('SEQUENCE_FRAME_INVALID', validatedSpans[i].framePath, 'Sibling sequence frames cannot overlap or share messages.');
    }
  }
  return validatedSpans;
}

/** Validate a closed `profile: "sequence-v1"` declarative authoring object. */
export function validateSequenceSource(input) {
  if (!isRecord(input)) fail('INVALID_TYPE', '/', 'Expected a sequence-v1 source object.');
  if (Object.hasOwn(input, 'diagramType')) {
    const descriptor = Object.getOwnPropertyDescriptor(input, 'diagramType');
    if (!descriptor || !descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) {
      fail('INVALID_DIAGRAM_TYPE', '/diagramType', 'Expected a plain enumerable diagramType property.');
    }
    if (descriptor.value === undefined) {
      const descriptors = Object.getOwnPropertyDescriptors(input);
      delete descriptors.diagramType;
      input = Object.create(Object.getPrototypeOf(input), descriptors);
    }
  }
  if (Object.hasOwn(input, 'overview')) {
    const descriptor = Object.getOwnPropertyDescriptor(input, 'overview');
    if (!descriptor || !descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) {
      fail('INVALID_OVERVIEW_MODE', '/overview', 'Expected a plain enumerable overview property.');
    }
    if (descriptor.value === undefined) {
      const descriptors = Object.getOwnPropertyDescriptors(input);
      delete descriptors.overview;
      input = Object.create(Object.getPrototypeOf(input), descriptors);
    }
  }
  let copy;
  try {
    copy = copyBundleJson(input);
  } catch (error) {
    fail(error.code ?? 'INVALID_JSON', '/', error.message);
  }
  const diagnostics = [];
  const report = (code, path, message) => diagnostics.push({ code, path, message });

  for (const key of Object.keys(copy)) {
    if (!ROOT_KEYS.has(key)) report('UNKNOWN_FIELD', `/${key}`, `Field "${key}" is not supported by ${SEQUENCE_SOURCE_PROFILE}.`);
  }
  if (Object.hasOwn(copy, 'schemaVersion') && copy.schemaVersion !== 1) {
    report('UNSUPPORTED_VERSION', '/schemaVersion', 'Only schemaVersion 1 is supported.');
  }
  if (copy.profile !== SEQUENCE_SOURCE_PROFILE) {
    report('INVALID_VALUE', '/profile', `Expected profile "${SEQUENCE_SOURCE_PROFILE}".`);
  }
  if (Object.hasOwn(copy, 'diagramType') && !isValidDiagramType(copy.diagramType)) {
    report('INVALID_DIAGRAM_TYPE', '/diagramType', 'Expected a valid diagramType identifier (1-64 ASCII characters).');
  }
  if (Object.hasOwn(copy, 'overview') && typeof copy.overview !== 'boolean') {
    report('INVALID_OVERVIEW_MODE', '/overview', 'Expected overview to be a boolean when provided.');
  }
  if (!validId(copy.id)) {
    report('INVALID_ID', '/id', 'Expected a stable identifier of 1–128 letters, digits, dots, underscores, colons or hyphens.');
  }
  checkPlainText(copy.title, '/title', 256, report);
  if (Object.hasOwn(copy, 'question')) checkPlainText(copy.question, '/question', 1_024, report);
  if (Object.hasOwn(copy, 'style') && !STYLES.includes(copy.style)) {
    report('INVALID_VALUE', '/style', `Expected one of: ${STYLES.join(', ')}.`);
  }

  const semanticIds = new Set(validId(copy.id) ? [copy.id] : []);
  const participantIds = new Set();
  if (!Array.isArray(copy.participants)) {
    report('INVALID_TYPE', '/participants', 'Expected an array of 2–12 participant declarations.');
  } else {
    if (copy.participants.length < MIN_PARTICIPANTS || copy.participants.length > MAX_PARTICIPANTS) {
      report('OUT_OF_RANGE', '/participants', `Expected ${MIN_PARTICIPANTS}–${MAX_PARTICIPANTS} participants.`);
    }
    copy.participants.slice(0, MAX_PARTICIPANTS).forEach((participant, index) => {
      const path = `/participants/${index}`;
      if (!isRecord(participant)) {
        report('INVALID_TYPE', path, 'Expected a participant declaration object.');
        return;
      }
      for (const key of Object.keys(participant)) {
        if (!PARTICIPANT_KEYS.has(key)) report('UNKNOWN_FIELD', `${path}/${key}`, `Unknown participant field "${key}".`);
      }
      if (!validId(participant.id)) report('INVALID_ID', `${path}/id`, 'Expected a valid participant ID.');
      else if (semanticIds.has(participant.id)) report('DUPLICATE_ID', `${path}/id`, `Duplicate identifier "${participant.id}".`);
      else {
        semanticIds.add(participant.id);
        participantIds.add(participant.id);
      }
      checkPlainText(participant.label, `${path}/label`, 256, report);
      if (Object.hasOwn(participant, 'kind') && !validId(participant.kind)) {
        report('INVALID_ID', `${path}/kind`, 'Expected a valid participant kind identifier.');
      }
      if (Object.hasOwn(participant, 'status') && !STATUSES.includes(participant.status)) {
        report('INVALID_VALUE', `${path}/status`, `Expected one of: ${STATUSES.join(', ')}.`);
      }
      if (Object.hasOwn(participant, 'technology')) {
        checkPlainText(participant.technology, `${path}/technology`, 120, report, { allowEmpty: true });
      }
      checkDetailsFields(participant, path, report);
      if (Object.hasOwn(participant, 'sources')) checkSources(participant.sources, `${path}/sources`, report);
      if (Object.hasOwn(participant, 'links')) checkLinks(participant.links, `${path}/links`, report);
      if (Object.hasOwn(participant, 'coverage')) {
        for (const item of validateNodeCoverage(participant.coverage, `${path}/coverage`)) {
          report(item.code, item.path, item.message);
        }
      }
      if (Object.hasOwn(participant, 'adrs')) {
        for (const item of validateAuthorNodeAdrs(participant.adrs, `${path}/adrs`)) {
          report(item.code, item.path, item.message);
        }
      }
    });
  }

  const messageIndexById = new Map();
  if (!Array.isArray(copy.messages)) {
    report('INVALID_TYPE', '/messages', 'Expected an array of 1–48 message declarations.');
  } else {
    if (copy.messages.length < MIN_MESSAGES || copy.messages.length > MAX_MESSAGES) {
      report('OUT_OF_RANGE', '/messages', `Expected ${MIN_MESSAGES}–${MAX_MESSAGES} messages.`);
    }
    let previousOrder = 0;
    const seenOrders = new Set();
    copy.messages.slice(0, MAX_MESSAGES).forEach((message, index) => {
      const path = `/messages/${index}`;
      if (!isRecord(message)) {
        report('INVALID_TYPE', path, 'Expected a message declaration object.');
        return;
      }
      for (const key of Object.keys(message)) {
        if (!MESSAGE_KEYS.has(key)) report('UNKNOWN_FIELD', `${path}/${key}`, `Unknown message field "${key}".`);
      }
      if (!validId(message.id)) report('INVALID_ID', `${path}/id`, 'Expected a valid message ID.');
      else if (semanticIds.has(message.id)) report('DUPLICATE_ID', `${path}/id`, `Duplicate identifier "${message.id}".`);
      else {
        semanticIds.add(message.id);
        messageIndexById.set(message.id, index);
      }
      for (const endpoint of ['from', 'to']) {
        if (!validId(message[endpoint])) {
          report('INVALID_ID', `${path}/${endpoint}`, `Expected a valid participant ID for ${endpoint}.`);
        } else if (!participantIds.has(message[endpoint])) {
          report('BROKEN_REFERENCE', `${path}/${endpoint}`, `Message ${endpoint} "${message[endpoint]}" does not reference a declared participant.`);
        }
      }
      checkPlainText(message.label, `${path}/label`, 256, report);
      if (Object.hasOwn(message, 'kind') && !SEQUENCE_MESSAGE_KINDS.includes(message.kind)) {
        report('INVALID_VALUE', `${path}/kind`, `Expected one of: ${SEQUENCE_MESSAGE_KINDS.join(', ')}.`);
      }
      if (Object.hasOwn(message, 'order')) {
        if (!Number.isInteger(message.order) || message.order < 1 || message.order > MAX_ORDER) {
          report('INVALID_SEQUENCE', `${path}/order`, `Message order must be an integer from 1 to ${MAX_ORDER}.`);
        } else if (seenOrders.has(message.order) || message.order <= previousOrder) {
          report('INVALID_SEQUENCE', `${path}/order`, 'Sequence message order values must be strictly increasing unique positive integers.');
        } else {
          seenOrders.add(message.order);
          previousOrder = message.order;
        }
      } else {
        const implicitOrder = previousOrder + 1;
        if (implicitOrder > MAX_ORDER) {
          report('INVALID_SEQUENCE', `${path}/order`, `Message order must not exceed ${MAX_ORDER}.`);
        } else {
          seenOrders.add(implicitOrder);
          previousOrder = implicitOrder;
        }
      }
      if (Object.hasOwn(message, 'condition')) checkPlainText(message.condition, `${path}/condition`, 2_048, report);
      if (Object.hasOwn(message, 'technology')) {
        checkPlainText(message.technology, `${path}/technology`, 120, report, { allowEmpty: true });
      }
      if (Object.hasOwn(message, 'status') && !STATUSES.includes(message.status)) {
        report('INVALID_VALUE', `${path}/status`, `Expected one of: ${STATUSES.join(', ')}.`);
      }
      checkDetailsFields(message, path, report);
      if (Object.hasOwn(message, 'sources')) checkSources(message.sources, `${path}/sources`, report);
    });
  }

  if (Object.hasOwn(copy, 'frames')) {
    validateFramesList(copy.frames, '/frames', 1, null, messageIndexById, new Set(), { total: 0 }, report);
  }

  if (Object.hasOwn(copy, 'notes')) {
    if (!Array.isArray(copy.notes)) {
      report('INVALID_TYPE', '/notes', 'Expected an array of 0–16 note declarations.');
    } else {
      if (copy.notes.length > MAX_NOTES) {
        report('OUT_OF_RANGE', '/notes', `Expected at most ${MAX_NOTES} notes.`);
      }
      const noteIds = new Set();
      copy.notes.slice(0, MAX_NOTES).forEach((note, index) => {
        const path = `/notes/${index}`;
        if (!isRecord(note)) {
          report('INVALID_TYPE', path, 'Expected a note declaration object.');
          return;
        }
        for (const key of Object.keys(note)) {
          if (!NOTE_KEYS.has(key)) report('UNKNOWN_FIELD', `${path}/${key}`, `Unknown note field "${key}".`);
        }
        if (!validId(note.id)) report('INVALID_ID', `${path}/id`, 'Expected a valid note ID.');
        else if (noteIds.has(note.id)) report('DUPLICATE_ID', `${path}/id`, `Duplicate note ID "${note.id}".`);
        else noteIds.add(note.id);
        if (typeof note.message !== 'string' || !messageIndexById.has(note.message)) {
          report('BROKEN_REFERENCE', `${path}/message`, `Note message "${String(note.message)}" does not match any declared message ID.`);
        }
        if (Object.hasOwn(note, 'side') && !NOTE_SIDES.includes(note.side)) {
          report('INVALID_VALUE', `${path}/side`, `Expected one of: ${NOTE_SIDES.join(', ')}.`);
        }
        checkPlainText(note.text, `${path}/text`, 512, report);
      });
    }
  }

  if (diagnostics.length) throw new MapAuthoringError(diagnostics);
  return deepFreeze(copy);
}

function measureLineWidth(text, fontSize, fontFamily) {
  return Math.max(
    drawPresentation.renderedTextWidth(text, fontSize, fontFamily),
    drawPresentation.renderedTextWidth(text, fontSize, 2),
  );
}

function splitLongToken(token, maxWidth, fontSize, fontFamily) {
  if (measureLineWidth(token, fontSize, fontFamily) <= maxWidth) return [token];
  const chunks = [];
  let chunk = '';
  for (const ch of token) {
    const next = chunk + ch;
    if (chunk && measureLineWidth(next, fontSize, fontFamily) > maxWidth) {
      chunks.push(chunk);
      chunk = ch;
    } else {
      chunk = next;
    }
  }
  if (chunk) chunks.push(chunk);
  return chunks;
}

function wrapMeasuredText(rawText, maxWidth, fontSize, fontFamily) {
  const paragraphs = String(rawText).replace(/\r\n?/gu, '\n').split('\n');
  const lines = [];
  for (const paragraph of paragraphs) {
    const words = paragraph
      .trim()
      .split(/\s+/u)
      .filter(Boolean)
      .flatMap(word => splitLongToken(word, maxWidth, fontSize, fontFamily));
    if (!words.length) continue;
    let current = words[0];
    for (let i = 1; i < words.length; i += 1) {
      const candidate = `${current} ${words[i]}`;
      if (measureLineWidth(candidate, fontSize, fontFamily) <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i];
      }
    }
    lines.push(current);
  }
  const safeLines = lines.length ? lines : [''];
  const width = Math.ceil(Math.max(1, ...safeLines.map(line => measureLineWidth(line, fontSize, fontFamily)))) + 4;
  const height = Math.ceil(safeLines.length * fontSize * LINE_HEIGHT);
  return { text: safeLines.join('\n'), lines: safeLines, width, height };
}

function normalizeFramesTree(frames, depth, messageIndexById) {
  if (!Array.isArray(frames) || !frames.length) return [];
  const normalized = frames.map(frame => {
    const rawBranches = Array.isArray(frame.branches)
      ? frame.branches
      : [{ guard: frame.guard ?? frame.label, messages: frame.messages, frames: frame.frames ?? [] }];
    const branches = rawBranches.map((branch, branchIndex) => {
      const indices = branch.messages.map(id => messageIndexById.get(id)).sort((a, b) => a - b);
      const start = indices[0], end = indices.at(-1);
      const rawGuard = branch.guard ?? (branchIndex === 0 ? (frame.guard ?? frame.label) : undefined);
      const guardText = rawGuard
        ? (branchIndex > 0 && !/^else\b/iu.test(rawGuard.trim()) ? `[else: ${rawGuard.trim()}]` : `[${rawGuard.trim()}]`)
        : (branchIndex > 0 ? '[else]' : '');
      return {
        branchIndex,
        start,
        end,
        guardText,
        children: normalizeFramesTree(branch.frames ?? [], depth + 1, messageIndexById),
      };
    });
    return {
      id: frame.id,
      kind: frame.kind,
      depth,
      start: branches[0].start,
      end: branches.at(-1).end,
      branches,
    };
  });
  return normalized.sort((a, b) => a.start - b.start || a.end - b.end);
}

function flattenFrames(frames, result = []) {
  for (const frame of frames) {
    result.push(frame);
    for (const branch of frame.branches) {
      flattenFrames(branch.children, result);
    }
  }
  return result;
}

function boxesOverlap(a, b, tolerance = 0.5) {
  return a.x + a.width > b.x + tolerance
    && b.x + b.width > a.x + tolerance
    && a.y + a.height > b.y + tolerance
    && b.y + b.height > a.y + tolerance;
}

/**
 * Deterministic geometry & collision verifier for compiled `sequence-v1` scenes.
 * Rejects header overlaps, label/frame text overlaps, unmasked lifeline crossings,
 * note-lifeline intersections, note-note overlaps, or non-monotonic arrows.
 */
export function verifySequenceSceneGeometry({
  elements,
  headerBoxes,
  lifelineXs,
  lifelineIds,
  activitySpanIds = [],
  textBoxes,
  messageLabels,
  frameGuards = [],
  frames = [],
  noteBoxes,
  arrowYs,
}) {
  const diagnostics = [];
  const report = (path, message) => diagnostics.push({ code: 'SEQUENCE_LAYOUT_COLLISION', path, message });
  const paintOrder = new Map(elements.map((element, index) => [element.id, index]));
  const maxVerticalBarPaint = Math.max(
    -1,
    ...lifelineIds.map(id => paintOrder.get(id) ?? -1),
    ...activitySpanIds.map(id => paintOrder.get(id) ?? -1),
  );
  const hasValidOpaqueMask = (box, mask, labelEl) => {
    const maskPaint = mask ? (paintOrder.get(mask.id) ?? -1) : -1;
    const labelPaint = labelEl ? (paintOrder.get(labelEl.id) ?? -1) : -1;
    return Boolean(
      mask
      && mask.type === 'rectangle'
      && mask.backgroundColor === '#ffffff'
      && mask.fillStyle === 'solid'
      && (mask.opacity ?? 100) === 100
      && mask.x <= box.x
      && mask.y <= box.y
      && mask.x + mask.width >= box.x + box.width
      && mask.y + mask.height >= box.y + box.height
      && maskPaint > maxVerticalBarPaint
      && maskPaint < labelPaint,
    );
  };

  // (a) Zero participant header overlaps
  for (let i = 0; i < headerBoxes.length; i += 1) {
    for (let j = i + 1; j < headerBoxes.length; j += 1) {
      if (boxesOverlap(headerBoxes[i], headerBoxes[j], -1)) {
        report(`/participants/${headerBoxes[i].id}`, `Participant headers "${headerBoxes[i].id}" and "${headerBoxes[j].id}" overlap.`);
      }
    }
  }

  // (b) Zero message-label / frame-header / branch-guard text box overlaps
  for (let i = 0; i < textBoxes.length; i += 1) {
    for (let j = i + 1; j < textBoxes.length; j += 1) {
      if (boxesOverlap(textBoxes[i], textBoxes[j], 0)) {
        report(textBoxes[j].path, `Text box "${textBoxes[i].id}" overlaps "${textBoxes[j].id}".`);
      }
    }
  }

  // (c) Every message label or frame guard crossing a lifeline / activity span X is covered by an opaque
  //     #ffffff mask painted after lifelines + activity spans and before text.
  const barHalfSpan = ACTIVITY_SPAN_WIDTH / 2 + 1;
  for (const item of messageLabels) {
    const crossedIntermediate = item.intermediateLifelineXs.some(
      lx => lx >= item.labelBox.x - barHalfSpan && lx <= item.labelBox.x + item.labelBox.width + barHalfSpan,
    );
    const crossedAny = lifelineXs.some(
      lx => lx >= item.labelBox.x - barHalfSpan && lx <= item.labelBox.x + item.labelBox.width + barHalfSpan,
    );
    if (!crossedIntermediate && !crossedAny) continue;
    if (!hasValidOpaqueMask(item.labelBox, item.mask, item.label)) {
      report(`/messages/${item.messageId}`, `Message "${item.messageId}" label crosses a vertical lifeline or activity span without an opaque #ffffff mask painted above bars and below text.`);
    }
  }
  for (const guard of frameGuards) {
    const crossedLifeline = lifelineXs.some(
      lx => lx >= guard.guardBox.x - barHalfSpan && lx <= guard.guardBox.x + guard.guardBox.width + barHalfSpan,
    );
    if (!crossedLifeline) continue;
    if (!hasValidOpaqueMask(guard.guardBox, guard.mask, guard.label)) {
      report(guard.path, `Frame guard "${guard.id}" crosses a vertical lifeline or activity span without an opaque #ffffff mask painted above bars and below text.`);
    }
  }

  // (d) Zero note-box intersections with any vertical participant lifeline X coordinate (and zero note overlaps)
  for (let i = 0; i < noteBoxes.length; i += 1) {
    const note = noteBoxes[i];
    for (const lx of lifelineXs) {
      if (lx >= note.x - 2 && lx <= note.x + note.width + 2) {
        report(`/notes/${note.id}`, `Note "${note.id}" intersects vertical lifeline at x=${lx}.`);
      }
    }
    for (let j = i + 1; j < noteBoxes.length; j += 1) {
      if (boxesOverlap(note, noteBoxes[j], -1)) {
        report(`/notes/${noteBoxes[j].id}`, `Notes "${note.id}" and "${noteBoxes[j].id}" overlap.`);
      }
    }
  }

  // (e) Strictly increasing message arrow Y coordinates
  for (let i = 1; i < arrowYs.length; i += 1) {
    if (!(arrowYs[i].y > arrowYs[i - 1].y)) {
      report(`/messages/${arrowYs[i].id}`, `Message "${arrowYs[i].id}" arrow Y (${arrowYs[i].y}) does not strictly follow "${arrowYs[i - 1].id}" (${arrowYs[i - 1].y}).`);
    }
  }

  // (f) Nested decision frame containment within parent frame and enclosing branch
  const frameById = new Map(frames.map(frame => [frame.id, frame]));
  for (const frame of frames) {
    if (!(frame.top < frame.bottom && frame.left < frame.right)) {
      report(`/frames/${frame.id}`, `Frame "${frame.id}" has invalid bounds.`);
      continue;
    }
    const branches = frame.branches ?? [];
    for (let b = 0; b < branches.length; b += 1) {
      const branch = branches[b];
      const headerClearY = b === 0 ? frame.top + 24 : branch.dividerY + 24;
      const branchBottom = b + 1 < branches.length ? branches[b + 1].dividerY : frame.bottom;
      if (b > 0 && !(branch.dividerY > frame.top + 24 && branch.dividerY < frame.bottom)) {
        report(`/frames/${frame.id}/branches/${b}`, `Frame "${frame.id}" branch ${b} divider Y (${branch.dividerY}) is outside parent frame bounds.`);
      }
      if (!(headerClearY < branchBottom)) {
        report(`/frames/${frame.id}/branches/${b}`, `Frame "${frame.id}" branch ${b} has collapsed vertical bounds.`);
      }
      for (const childId of branch.childIds ?? []) {
        const child = frameById.get(childId);
        if (!child) continue;
        if (!(child.top >= headerClearY && child.bottom <= branchBottom && child.left > frame.left && child.right < frame.right)) {
          report(
            `/frames/${child.id}`,
            `Nested frame "${child.id}" ([${child.top}..${child.bottom}]) is not contained inside parent "${frame.id}" branch ${b} ([${headerClearY}..${branchBottom}]).`,
          );
        }
      }
    }
  }

  if (diagnostics.length) throw new MapAuthoringError(diagnostics);
}

/**
 * Compile a bounded declarative `profile: "sequence-v1"` specification into a
 * Draw Scene-backed Locus Map model, chain, and collision-verified Excalidraw scene.
 */
export function compileSequenceSource(input, { validated = false, style } = {}) {
  const source = validated ? input : validateSequenceSource(input);
  const effectiveStyle = style ?? source.style ?? 'default';
  const fontFamily = effectiveStyle === 'handwritten' ? EXCALIFONT : 2;

  const participantIndexById = new Map(source.participants.map((p, index) => [p.id, index]));
  let previousOrder = 0;
  const resolvedMessages = source.messages.map((message, index) => {
    const order = Object.hasOwn(message, 'order') ? message.order : previousOrder + 1;
    previousOrder = order;
    const kind = message.kind ?? 'call';
    const guardSuffix = message.condition ? ` [${message.condition}]` : '';
    const asyncPrefix = kind === 'async' ? '⚡ ' : '';
    const caption = `${order}. ${asyncPrefix}${message.label}${guardSuffix}`;
    return {
      ...message,
      index,
      order,
      messageKind: kind,
      fromIndex: participantIndexById.get(message.from),
      toIndex: participantIndexById.get(message.to),
      caption,
      measured: wrapMeasuredText(caption, LABEL_MAX_WIDTH, MESSAGE_LABEL_SIZE, fontFamily),
    };
  });
  const messageIndexById = new Map(resolvedMessages.map(message => [message.id, message.index]));
  const normalizedFrames = normalizeFramesTree(source.frames ?? [], 1, messageIndexById);
  const allFrames = flattenFrames(normalizedFrames);

  // 1. Measure participant header cards
  const headerSpecs = source.participants.map(participant => {
    const labelMeasured = wrapMeasuredText(participant.label, HEADER_MAX_WIDTH - HEADER_PAD_X * 2, HEADER_LABEL_SIZE, fontFamily);
    const techText = participant.technology?.trim() ? `[${participant.technology.trim()}]` : '';
    const techMeasured = techText
      ? wrapMeasuredText(techText, HEADER_MAX_WIDTH - HEADER_PAD_X * 2, HEADER_TECH_SIZE, fontFamily)
      : null;
    const contentWidth = Math.max(labelMeasured.width, techMeasured?.width ?? 0);
    const width = Math.min(HEADER_MAX_WIDTH, Math.max(HEADER_MIN_WIDTH, contentWidth + HEADER_PAD_X * 2));
    const height = HEADER_PAD_Y * 2 + labelMeasured.height + (techMeasured ? 4 + techMeasured.height : 0);
    return { participant, labelMeasured, techMeasured, width, height };
  });
  const headerHeight = Math.max(...headerSpecs.map(spec => spec.height), 52);

  // 2. Compute column spacing dynamically so adjacent headers & message captions never collide
  const colCount = source.participants.length;
  const gaps = Array.from({ length: colCount - 1 }, (_, i) => Math.max(
    MIN_COLUMN_STEP,
    Math.ceil(headerSpecs[i].width / 2 + headerSpecs[i + 1].width / 2 + HEADER_MIN_GAP),
  ));

  for (const msg of resolvedMessages) {
    if (msg.fromIndex === msg.toIndex) {
      if (msg.fromIndex < colCount - 1) {
        const needed = Math.ceil(SELF_LOOP_WIDTH + 16 + msg.measured.width + 28);
        gaps[msg.fromIndex] = Math.max(gaps[msg.fromIndex], needed);
      }
      continue;
    }
    const leftIdx = Math.min(msg.fromIndex, msg.toIndex);
    const rightIdx = Math.max(msg.fromIndex, msg.toIndex);
    const requiredSpan = msg.measured.width + LABEL_SIDE_MARGIN * 2;
    let currentSpan = 0;
    for (let k = leftIdx; k < rightIdx; k += 1) currentSpan += gaps[k];
    if (currentSpan < requiredSpan) {
      const deficit = Math.ceil((requiredSpan - currentSpan) / (rightIdx - leftIdx));
      for (let k = leftIdx; k < rightIdx; k += 1) gaps[k] += deficit;
    }
  }

  const rawCenters = [0];
  for (let i = 0; i < gaps.length; i += 1) rawCenters.push(rawCenters[i] + gaps[i]);

  // Measure rightmost self-message overhang on the last column
  let lastSelfExtraRight = 0;
  for (const msg of resolvedMessages) {
    if (msg.fromIndex === colCount - 1 && msg.toIndex === colCount - 1) {
      lastSelfExtraRight = Math.max(lastSelfExtraRight, SELF_LOOP_WIDTH + 16 + msg.measured.width + 16);
    }
  }

  // 3. Compute frame horizontal bounds (inner first so outer always encloses inner!)
  const frameBounds = new Map();
  const computeFrameHorizontal = frame => {
    let minCol = colCount - 1;
    let maxCol = 0;
    let extraRight = 0;
    for (let idx = frame.start; idx <= frame.end; idx += 1) {
      const msg = resolvedMessages[idx];
      minCol = Math.min(minCol, msg.fromIndex, msg.toIndex);
      maxCol = Math.max(maxCol, msg.fromIndex, msg.toIndex);
      if (msg.fromIndex === msg.toIndex && msg.fromIndex === maxCol) {
        extraRight = Math.max(extraRight, SELF_LOOP_WIDTH + 16 + msg.measured.width + 12);
      }
    }
    const padX = frame.depth === 1 ? FRAME_PAD_X_DEPTH_1 : FRAME_PAD_X_DEPTH_2;
    let left = rawCenters[minCol] - padX;
    let right = rawCenters[maxCol] + Math.max(padX, extraRight);

    for (const branch of frame.branches) {
      for (const child of branch.children) {
        const childBox = computeFrameHorizontal(child);
        left = Math.min(left, childBox.left - FRAME_NEST_INSET_X);
        right = Math.max(right, childBox.right + FRAME_NEST_INSET_X);
      }
    }

    const badgeWidth = Math.ceil(measureLineWidth(frame.kind, FRAME_BADGE_SIZE, fontFamily)) + 20;
    const firstGuardWidth = frame.branches[0].guardText
      ? Math.ceil(measureLineWidth(frame.branches[0].guardText, FRAME_GUARD_SIZE, fontFamily)) + 16
      : 0;
    let maxHeaderWidth = badgeWidth + (firstGuardWidth ? 10 + firstGuardWidth : 0) + 24;
    for (let b = 1; b < frame.branches.length; b += 1) {
      const gWidth = frame.branches[b].guardText
        ? Math.ceil(measureLineWidth(frame.branches[b].guardText, FRAME_GUARD_SIZE, fontFamily)) + 28
        : 0;
      maxHeaderWidth = Math.max(maxHeaderWidth, gWidth + 24);
    }
    if (right - left < maxHeaderWidth) right = left + maxHeaderWidth;

    const box = { left, right, badgeWidth };
    frameBounds.set(frame.id, box);
    return box;
  };
  for (const frame of normalizedFrames) computeFrameHorizontal(frame);

  // 4. Compute outer band & dedicated outer-margin note rails
  const rawBandLeft = Math.min(
    rawCenters[0] - headerSpecs[0].width / 2,
    ...[...frameBounds.values()].map(box => box.left),
  );
  const rawBandRight = Math.max(
    rawCenters[colCount - 1] + Math.max(headerSpecs[colCount - 1].width / 2, lastSelfExtraRight),
    ...[...frameBounds.values()].map(box => box.right),
  );

  const resolvedNotes = (source.notes ?? []).map(note => {
    const msg = resolvedMessages[messageIndexById.get(note.message)];
    const avgCol = (msg.fromIndex + msg.toIndex) / 2;
    const side = note.side ?? (avgCol < (colCount - 1) / 2 ? 'left' : 'right');
    const measured = wrapMeasuredText(note.text, NOTE_WIDTH - NOTE_PAD_X * 2, NOTE_TEXT_SIZE, fontFamily);
    const height = Math.max(36, measured.height + NOTE_PAD_Y * 2);
    return { ...note, side, msg, measured, width: NOTE_WIDTH, height };
  });

  const hasLeftNotes = resolvedNotes.some(note => note.side === 'left');
  const rawLeftNoteX = rawBandLeft - NOTE_RAIL_GAP - NOTE_WIDTH;
  const rawRightNoteX = rawBandRight + NOTE_RAIL_GAP;
  const rawMinX = hasLeftNotes ? rawLeftNoteX : rawBandLeft;
  const shiftX = CANVAS_MARGIN - rawMinX;

  const centers = rawCenters.map(x => x + shiftX);
  const bandLeft = rawBandLeft + shiftX;
  const bandRight = rawBandRight + shiftX;
  const leftNoteX = rawLeftNoteX + shiftX;
  const rightNoteX = rawRightNoteX + shiftX;
  for (const box of frameBounds.values()) {
    box.left += shiftX;
    box.right += shiftX;
  }
  const hasRightNotes = resolvedNotes.some(note => note.side === 'right');
  const canvasWidth = Math.max(
    (hasRightNotes ? rightNoteX + NOTE_WIDTH : bandRight) - CANVAS_MARGIN,
    400,
  );

  // 5. Dynamic vertical progression: title -> headers -> frame openings / dividers / messages / closings
  let cursorY = 32;
  const titleMeasured = wrapMeasuredText(source.title, canvasWidth, TITLE_SIZE, fontFamily);
  const titleY = cursorY;
  cursorY += titleMeasured.height + 8;

  let questionMeasured = null;
  let questionY = null;
  if (source.question) {
    questionMeasured = wrapMeasuredText(source.question, canvasWidth, QUESTION_SIZE, fontFamily);
    questionY = cursorY;
    cursorY += questionMeasured.height + 14;
  } else {
    cursorY += 10;
  }

  const headerTop = cursorY;
  const headerBottom = headerTop + headerHeight;
  const lifelineStart = headerBottom;
  cursorY = lifelineStart + 28;

  // Index frame openings, else dividers, and closings by message index in depth order
  const headersStartingAt = Array.from({ length: resolvedMessages.length }, () => []);
  const framesEndingAt = Array.from({ length: resolvedMessages.length }, () => []);

  for (const frame of allFrames) {
    headersStartingAt[frame.start].push({ depth: frame.depth, kind: 'frame', frame });
    for (let b = 1; b < frame.branches.length; b += 1) {
      const branch = frame.branches[b];
      headersStartingAt[branch.start].push({ depth: frame.depth, kind: 'branch', frame, branch });
    }
    framesEndingAt[frame.end].push(frame);
  }
  for (const list of headersStartingAt) {
    list.sort((a, b) => a.depth - b.depth || (a.kind === 'branch' ? 0 : 1) - (b.kind === 'branch' ? 0 : 1));
  }
  for (const list of framesEndingAt) list.sort((a, b) => b.depth - a.depth);

  const messageLayouts = [];
  for (const msg of resolvedMessages) {
    for (const header of headersStartingAt[msg.index]) {
      if (header.kind === 'frame') {
        const box = frameBounds.get(header.frame.id);
        box.top = cursorY;
        cursorY += FRAME_HEADER_HEIGHT + FRAME_HEADER_GAP;
      } else {
        header.branch.dividerY = cursorY;
        cursorY += BRANCH_HEADER_HEIGHT + BRANCH_HEADER_GAP;
      }
    }

    const isSelf = msg.fromIndex === msg.toIndex;
    const fromX = centers[msg.fromIndex];
    const toX = centers[msg.toIndex];
    const labelY = cursorY;
    const arrowY = labelY + msg.measured.height + LABEL_ARROW_GAP;
    const labelX = isSelf
      ? fromX + 12
      : Math.round((fromX + toX) / 2 - msg.measured.width / 2);
    const rowEndY = isSelf ? arrowY + SELF_LOOP_HEIGHT : arrowY;

    messageLayouts.push({
      msg,
      isSelf,
      fromX,
      toX,
      labelX,
      labelY,
      labelWidth: msg.measured.width,
      labelHeight: msg.measured.height,
      arrowY,
      endY: rowEndY,
    });
    cursorY = rowEndY + 26;

    for (const frame of framesEndingAt[msg.index]) {
      cursorY += FRAME_BOTTOM_PAD;
      frameBounds.get(frame.id).bottom = cursorY;
      cursorY += FRAME_AFTER_GAP;
    }
  }

  // Place outer-margin notes without overlapping each other or any lifeline
  const messageLayoutById = new Map(messageLayouts.map(item => [item.msg.id, item]));
  const noteLayouts = [];
  for (const side of NOTE_SIDES) {
    const sideNotes = resolvedNotes
      .filter(note => note.side === side)
      .sort((a, b) => messageLayoutById.get(a.message).arrowY - messageLayoutById.get(b.message).arrowY);
    let prevBottom = -Infinity;
    for (const note of sideNotes) {
      const target = messageLayoutById.get(note.message);
      const x = side === 'left' ? leftNoteX : rightNoteX;
      let y = Math.max(headerBottom + 16, Math.round(target.arrowY - note.height / 2));
      if (y < prevBottom + NOTE_STACK_GAP) y = prevBottom + NOTE_STACK_GAP;
      prevBottom = y + note.height;
      noteLayouts.push({ note, target, x, y, width: note.width, height: note.height });
    }
  }

  const maxNoteBottom = noteLayouts.length ? Math.max(...noteLayouts.map(item => item.y + item.height)) : 0;
  const lifelineEnd = Math.max(cursorY + 16, maxNoteBottom + 16);

  // 6. Emit Excalidraw Scene in exact paint order
  const scene = new Scene({
    style: effectiveStyle,
    seed: 17,
    now: SCENE_EPOCH,
    assetRegistry: null,
  });

  const textBoxesForVerify = [];
  const headerBoxesForVerify = [];
  const messageLabelsForVerify = [];
  const frameGuardsForVerify = [];
  const noteBoxesForVerify = [];

  // Layer 1: Decision frame outer boxes (transparent fill behind lifelines)
  const sortedFramesForPaint = [...allFrames].sort((a, b) => a.depth - b.depth || a.start - b.start);
  for (const frame of sortedFramesForPaint) {
    const box = frameBounds.get(frame.id);
    const frameStyle = PALETTE.frame[frame.kind];
    scene.rect(box.left, box.top, box.right - box.left, box.bottom - box.top, {
      color: frameStyle.stroke,
      backgroundColor: 'transparent',
      fillStyle: 'solid',
      strokeWidth: frame.kind === 'break' ? 1.5 : 1.25,
      roughness: 0,
      roundness: { type: 3, value: 6 },
    });
  }

  // Layer 2: Vertical dashed lifelines + T-38 6px activity spans (painted behind frame tabs, guard masks, and message masks)
  const lifelineElements = centers.map(cx => scene.line([[cx, lifelineStart], [cx, lifelineEnd]], {
    color: PALETTE.lifeline,
    strokeWidth: 1.25,
    dashed: true,
    roughness: 0,
    roundness: null,
  }));

  const spanEntries = messageLayouts.map(item => ({
    from: item.msg.from,
    to: item.msg.to,
    messageKind: item.msg.messageKind,
    startY: item.arrowY,
    endY: item.endY,
    color: item.msg.messageKind === 'return'
      ? PALETTE.return
      : item.msg.messageKind === 'async' ? PALETTE.async : PALETTE.call,
  }));
  const spansByParticipant = computeSequenceActivitySpans(spanEntries);
  const activitySpanIds = [];
  const activitySpanIdsByParticipant = new Map();

  for (const [index, participant] of source.participants.entries()) {
    const intervals = spansByParticipant.get(participant.id);
    if (!intervals?.length) continue;
    const cx = centers[index];
    const spanIds = [];
    for (const interval of intervals) {
      const spanEl = scene.rect(
        cx - ACTIVITY_SPAN_WIDTH / 2,
        interval.top - ACTIVITY_SPAN_OVERHANG,
        ACTIVITY_SPAN_WIDTH,
        Math.max(12, interval.bottom - interval.top + ACTIVITY_SPAN_OVERHANG * 2),
        {
          color: interval.color,
          backgroundColor: interval.color,
          fillStyle: 'solid',
          strokeWidth: 1,
          roughness: 0,
          roundness: null,
        },
      );
      activitySpanIds.push(spanEl.id);
      spanIds.push(spanEl.id);
    }
    activitySpanIdsByParticipant.set(participant.id, spanIds);
  }

  // Layer 3: Alt branch dashed horizontal dividers
  for (const frame of sortedFramesForPaint) {
    const box = frameBounds.get(frame.id);
    const frameStyle = PALETTE.frame[frame.kind];
    for (let b = 1; b < frame.branches.length; b += 1) {
      const branch = frame.branches[b];
      scene.line([[box.left, branch.dividerY], [box.right, branch.dividerY]], {
        color: frameStyle.stroke,
        strokeWidth: 1.15,
        dashed: true,
        roughness: 0,
        roundness: null,
      });
    }
  }

  // Layer 4: Frame operator tabs + opaque masked guard labels (above lifelines and activity spans)
  const emitFrameGuard = (guardText, guardX, guardY, verifyId, verifyPath) => {
    const guardWidth = Math.ceil(measureLineWidth(guardText, FRAME_GUARD_SIZE, fontFamily)) + 8;
    const guardHeight = Math.ceil(FRAME_GUARD_SIZE * LINE_HEIGHT);
    const mask = scene.rect(guardX - 4, guardY - 2, guardWidth + 8, guardHeight + 4, {
      color: 'transparent',
      backgroundColor: PALETTE.maskFill,
      fillStyle: 'solid',
      strokeWidth: 0,
      roughness: 0,
      roundness: null,
    });
    const label = scene.text(guardX, guardY, guardText, {
      size: FRAME_GUARD_SIZE,
      color: PALETTE.subtitle,
      width: guardWidth,
      align: 'left',
      family: fontFamily,
      lineHeight: LINE_HEIGHT,
    });
    const guardBox = { x: guardX, y: guardY, width: guardWidth, height: guardHeight };
    textBoxesForVerify.push({ id: verifyId, path: verifyPath, ...guardBox });
    frameGuardsForVerify.push({ id: verifyId, path: verifyPath, guardBox, mask, label });
  };

  for (const frame of sortedFramesForPaint) {
    const box = frameBounds.get(frame.id);
    const frameStyle = PALETTE.frame[frame.kind];
    const tabHeight = 24;
    const tabRect = scene.rect(box.left, box.top, box.badgeWidth, tabHeight, {
      color: frameStyle.stroke,
      backgroundColor: frameStyle.tabFill,
      fillStyle: 'solid',
      strokeWidth: 1.25,
      roughness: 0,
      roundness: null,
    });
    const tabTextY = box.top + Math.round((tabHeight - FRAME_BADGE_SIZE * LINE_HEIGHT) / 2);
    const tabText = scene.text(box.left + 8, tabTextY, frame.kind, {
      size: FRAME_BADGE_SIZE,
      color: frameStyle.tabText,
      width: box.badgeWidth - 16,
      align: 'center',
      family: fontFamily,
      lineHeight: LINE_HEIGHT,
    });
    scene.group([tabRect, tabText]);
    textBoxesForVerify.push({
      id: `frame-tab:${frame.id}`,
      path: `/frames/${frame.id}`,
      x: box.left,
      y: box.top,
      width: box.badgeWidth,
      height: tabHeight,
    });

    const firstGuard = frame.branches[0].guardText;
    if (firstGuard) {
      emitFrameGuard(
        firstGuard,
        box.left + box.badgeWidth + 10,
        box.top + 5,
        `frame-guard:${frame.id}:0`,
        `/frames/${frame.id}`,
      );
    }

    for (let b = 1; b < frame.branches.length; b += 1) {
      const branch = frame.branches[b];
      if (!branch.guardText) continue;
      emitFrameGuard(
        branch.guardText,
        box.left + 12,
        branch.dividerY + 5,
        `frame-guard:${frame.id}:${b}`,
        `/frames/${frame.id}/branches/${b}`,
      );
    }
  }

  // Layer 5: Participant header cards
  const participantElementIds = new Map();
  const participantAnchorIds = new Map();
  for (const [index, spec] of headerSpecs.entries()) {
    const x = Math.round(centers[index] - spec.width / 2);
    const y = headerTop;
    const headerRect = scene.rect(x, y, spec.width, headerHeight, {
      color: PALETTE.headerStroke,
      backgroundColor: PALETTE.headerFill,
      fillStyle: 'solid',
      strokeWidth: 1.5,
      roughness: 0,
      roundness: { type: 3, value: 8 },
    });
    const totalContentHeight = spec.labelMeasured.height + (spec.techMeasured ? 4 + spec.techMeasured.height : 0);
    const textTop = y + Math.round((headerHeight - totalContentHeight) / 2);
    const labelText = scene.text(x + HEADER_PAD_X, textTop, spec.labelMeasured.text, {
      size: HEADER_LABEL_SIZE,
      color: PALETTE.headerText,
      width: spec.width - HEADER_PAD_X * 2,
      align: 'center',
      family: fontFamily,
      lineHeight: LINE_HEIGHT,
    });
    const cardEls = [headerRect, labelText];
    if (spec.techMeasured) {
      const techText = scene.text(x + HEADER_PAD_X, textTop + spec.labelMeasured.height + 4, spec.techMeasured.text, {
        size: HEADER_TECH_SIZE,
        color: PALETTE.headerTech,
        width: spec.width - HEADER_PAD_X * 2,
        align: 'center',
        family: fontFamily,
        lineHeight: LINE_HEIGHT,
      });
      cardEls.push(techText);
    }
    scene.group(cardEls);
    headerBoxesForVerify.push({ id: spec.participant.id, x, y, width: spec.width, height: headerHeight });
    participantAnchorIds.set(spec.participant.id, headerRect.id);
    participantElementIds.set(spec.participant.id, [
      ...cardEls.map(el => el.id),
      lifelineElements[index].id,
      ...(activitySpanIdsByParticipant.get(spec.participant.id) ?? []),
    ]);
  }

  // Layer 7 + 8 + 9 + 10: Contact dots, compact arrows, opaque #ffffff label masks, and captions
  const messageBindings = [];
  for (const item of messageLayouts) {
    const { msg, isSelf, fromX, toX, labelX, labelY, labelWidth, labelHeight, arrowY, endY } = item;
    const color = msg.messageKind === 'return'
      ? PALETTE.return
      : msg.messageKind === 'async' ? PALETTE.async : PALETTE.call;

    const dotElements = [];
    const dotEndpoints = [
      [msg.from, fromX, arrowY],
      [msg.to, toX, endY],
    ];
    for (const [nodeId, cx, rowY] of dotEndpoints) {
      const nodeSpans = spansByParticipant.get(nodeId);
      if (nodeSpans?.some(interval => interval.top <= rowY && rowY <= interval.bottom)) continue;
      const dot = scene.ellipse(cx - CONTACT_DOT_SIZE / 2, rowY - CONTACT_DOT_SIZE / 2, CONTACT_DOT_SIZE, CONTACT_DOT_SIZE, {
        color,
        backgroundColor: color,
        fillStyle: 'solid',
        strokeWidth: 1,
        roughness: 0,
        roundness: null,
      });
      dotElements.push(dot);
    }

    const rawPoints = isSelf
      ? [[fromX, arrowY], [fromX + SELF_LOOP_WIDTH, arrowY], [fromX + SELF_LOOP_WIDTH, endY], [fromX, endY]]
      : [[fromX, arrowY], [toX, arrowY]];
    const compactPoints = compactSequenceArrowPoints(rawPoints, isSelf);
    const arrow = scene.arrow(compactPoints, {
      color,
      strokeWidth: msg.messageKind === 'return' ? 1.75 : 2,
      dashed: msg.messageKind === 'return',
      startArrowhead: null,
      endArrowhead: 'arrow',
      roughness: 0,
      roundness: null,
    });

    const mask = scene.rect(
      labelX - LABEL_MASK_PAD_X,
      labelY - LABEL_MASK_PAD_Y,
      labelWidth + LABEL_MASK_PAD_X * 2,
      labelHeight + LABEL_MASK_PAD_Y * 2,
      {
        color: 'transparent',
        backgroundColor: PALETTE.maskFill,
        fillStyle: 'solid',
        strokeWidth: 0,
        roughness: 0,
        roundness: null,
      },
    );
    const captionEl = scene.text(labelX, labelY, msg.measured.text, {
      size: MESSAGE_LABEL_SIZE,
      color: PALETTE.messageText,
      width: labelWidth,
      align: isSelf ? 'left' : 'center',
      family: fontFamily,
      lineHeight: LINE_HEIGHT,
    });

    const msgElements = [arrow, mask, captionEl, ...dotElements];
    scene.group(msgElements);
    messageBindings.push({
      msg,
      anchorId: arrow.id,
      elementIds: msgElements.map(el => el.id),
    });

    const leftIdx = Math.min(msg.fromIndex, msg.toIndex);
    const rightIdx = Math.max(msg.fromIndex, msg.toIndex);
    const intermediateLifelineXs = [];
    for (let k = leftIdx + 1; k < rightIdx; k += 1) intermediateLifelineXs.push(centers[k]);

    const labelBox = { x: labelX, y: labelY, width: labelWidth, height: labelHeight };
    textBoxesForVerify.push({
      id: `message:${msg.id}`,
      path: `/messages/${msg.id}`,
      ...labelBox,
    });
    messageLabelsForVerify.push({
      messageId: msg.id,
      labelBox,
      mask,
      label: captionEl,
      intermediateLifelineXs,
    });
  }

  // Layer 11: Outer-margin notes & leader lines
  for (const layout of noteLayouts) {
    const { note, target, x, y, width, height } = layout;
    const noteEdgeX = note.side === 'left' ? x + width : x;
    const noteMidY = Math.round(y + height / 2);
    const railTargetX = note.side === 'left' ? bandLeft - 6 : bandRight + 6;
    scene.line([[noteEdgeX, noteMidY], [railTargetX, target.arrowY]], {
      color: PALETTE.noteStroke,
      strokeWidth: 1,
      dashed: true,
      roughness: 0,
      roundness: null,
    });
    const noteRect = scene.rect(x, y, width, height, {
      color: PALETTE.noteStroke,
      backgroundColor: PALETTE.noteFill,
      fillStyle: 'solid',
      strokeWidth: 1.2,
      roughness: 0,
      roundness: { type: 3, value: 6 },
    });
    const noteText = scene.text(x + NOTE_PAD_X, y + NOTE_PAD_Y, note.measured.text, {
      size: NOTE_TEXT_SIZE,
      color: PALETTE.noteText,
      width: width - NOTE_PAD_X * 2,
      align: 'left',
      family: fontFamily,
      lineHeight: LINE_HEIGHT,
    });
    scene.group([noteRect, noteText]);
    noteBoxesForVerify.push({ id: note.id, x, y, width, height });
    textBoxesForVerify.push({ id: `note:${note.id}`, path: `/notes/${note.id}`, x, y, width, height });
  }

  // Layer 12: Title, question subtitle, and compact scene key
  scene.text(CANVAS_MARGIN, titleY, titleMeasured.text, {
    size: TITLE_SIZE,
    color: PALETTE.title,
    width: canvasWidth,
    align: 'left',
    family: fontFamily,
    lineHeight: LINE_HEIGHT,
  });
  if (questionMeasured) {
    scene.text(CANVAS_MARGIN, questionY, questionMeasured.text, {
      size: QUESTION_SIZE,
      color: PALETTE.subtitle,
      width: canvasWidth,
      align: 'left',
      family: fontFamily,
      lineHeight: LINE_HEIGHT,
    });
  }
  const hasAsync = resolvedMessages.some(msg => msg.messageKind === 'async');
  const keyParts = [
    'Solid arrow = call',
    'Dashed arrow = return',
    ...(hasAsync ? ['⚡ Solid arrow = async'] : []),
    'Dot / bar = lifeline activity',
  ];
  scene.text(CANVAS_MARGIN, lifelineEnd + 16, keyParts.join('  ·  '), {
    size: KEY_TEXT_SIZE,
    color: PALETTE.keyText,
    width: canvasWidth,
    align: 'left',
    family: fontFamily,
    lineHeight: LINE_HEIGHT,
  });

  const framesForVerify = allFrames.map(frame => {
    const box = frameBounds.get(frame.id);
    return {
      id: frame.id,
      kind: frame.kind,
      depth: frame.depth,
      left: box.left,
      right: box.right,
      top: box.top,
      bottom: box.bottom,
      branches: frame.branches.map((branch, b) => ({
        branchIndex: b,
        dividerY: b === 0 ? box.top : branch.dividerY,
        childIds: branch.children.map(child => child.id),
      })),
    };
  });

  // Run built-in collision verifier before compiling into draw-scene-v1
  verifySequenceSceneGeometry({
    elements: scene.elements,
    headerBoxes: headerBoxesForVerify,
    lifelineXs: centers,
    lifelineIds: lifelineElements.map(el => el.id),
    activitySpanIds,
    textBoxes: textBoxesForVerify,
    messageLabels: messageLabelsForVerify,
    frameGuards: frameGuardsForVerify,
    frames: framesForVerify,
    noteBoxes: noteBoxesForVerify,
    arrowYs: messageLayouts.map(item => ({ id: item.msg.id, y: item.arrowY })),
  });

  // Compile via draw-scene-v1 preserving exact sequence geometry & per-message Inspector bindings
  const drawSceneInput = {
    schemaVersion: 1,
    profile: DRAW_SCENE_PROFILE,
    diagramType: source.diagramType ?? 'sequence',
    id: source.id,
    title: source.title,
    ...(source.question !== undefined ? { question: source.question } : {}),
    scene: scene.toSnapshot(),
    nodes: source.participants.map(participant => ({
      id: participant.id,
      label: participant.label,
      ...(participant.kind !== undefined ? { kind: participant.kind } : {}),
      ...(participant.status !== undefined ? { status: participant.status } : {}),
      ...(participant.details !== undefined ? { details: participant.details } : {}),
      ...(participant.body !== undefined ? { body: participant.body } : {}),
      ...(participant.detailsFormat !== undefined ? { detailsFormat: participant.detailsFormat } : {}),
      ...(participant.bodyFormat !== undefined ? { bodyFormat: participant.bodyFormat } : {}),
      ...(participant.sources !== undefined ? { sources: participant.sources } : {}),
      ...(participant.links !== undefined ? { links: participant.links } : {}),
      ...(participant.technology !== undefined ? { technical: { technology: participant.technology } } : {}),
      ...(participant.coverage !== undefined ? { coverage: participant.coverage } : {}),
      ...(participant.adrs !== undefined ? { adrs: participant.adrs } : {}),
      anchorId: participantAnchorIds.get(participant.id),
      elementIds: participantElementIds.get(participant.id),
    })),
    relations: messageBindings.map(({ msg, anchorId, elementIds }) => ({
      id: msg.id,
      from: msg.from,
      to: msg.to,
      label: msg.label,
      kind: 'sequence',
      order: msg.order,
      messageKind: msg.messageKind,
      ...(msg.status !== undefined ? { status: msg.status } : {}),
      ...(msg.condition !== undefined ? { condition: msg.condition } : {}),
      ...(msg.technology !== undefined ? { technology: msg.technology } : {}),
      ...(msg.details !== undefined ? { details: msg.details } : {}),
      ...(msg.body !== undefined ? { body: msg.body } : {}),
      ...(msg.detailsFormat !== undefined ? { detailsFormat: msg.detailsFormat } : {}),
      ...(msg.bodyFormat !== undefined ? { bodyFormat: msg.bodyFormat } : {}),
      ...(msg.sources !== undefined ? { sources: msg.sources } : {}),
      anchorId,
      elementIds,
    })),
  };

  const compiled = compileDrawSceneSource(drawSceneInput, null, { bindArrows: false });
  return {
    ...compiled,
    diagramType: source.diagramType ?? 'sequence',
    requestedProfile: SEQUENCE_SOURCE_PROFILE,
  };
}
