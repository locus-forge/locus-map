import { isModernProfile } from '@locus-forge/locus-draw/source';
import { ARCHIMATE_PROFILE } from '../contract/archimateNotation.js';
import { isDiagramPresentationProfile } from '../contract/diagramPresentation.js';
import { compareIds, semanticElementId, stableSeed } from './identity.js';

export const CONTACT_DOT_SIZE = 9;
export const ACTIVITY_SPAN_WIDTH = 6;
export const ACTIVITY_SPAN_OVERHANG = 4;
export const COMPACT_ARROW_INSET = 32;
export const SELF_LOOP_WIDTH = 48;
export const SELF_LOOP_DEFAULT_HEIGHT = 28;
export const SEQUENCE_CALL_COLOR = '#1e3a8a';
export const SEQUENCE_RETURN_COLOR = '#64748b';
export const SEQUENCE_CONTACT_DOT_ROLES = Object.freeze(['contact-dot-start', 'contact-dot-end']);
const ACTIVITY_SPAN_ROLE_PATTERN = /^activity-span-\d+$/u;

export const isContactDotRole = role => role === 'contact-dot-start' || role === 'contact-dot-end';
export const isActivitySpanRole = role => typeof role === 'string' && ACTIVITY_SPAN_ROLE_PATTERN.test(role);
export const isSequenceMarkerRole = role => isContactDotRole(role) || isActivitySpanRole(role);
export const sequenceNodeMarkerGroupId = nodeId => `lm-seq-node:${nodeId}`;
export const sequenceEdgeMarkerGroupId = edgeId => `lm-seq-edge:${edgeId}`;

const validPoint = point => Array.isArray(point) && point.length === 2
  && Number.isFinite(point[0]) && Number.isFinite(point[1]);

export function isCollinearHorizontalPoints(points) {
  if (!Array.isArray(points) || points.length < 2 || !points.every(validPoint)) return false;
  const y0 = points[0][1];
  return points.every(point => Math.abs(point[1] - y0) <= 0.5);
}

/** Validate a 2-point legacy or 4/5-point T-38 horizontal sequence arrow path. */
export function isValidHorizontalSequencePoints(points) {
  if (!isCollinearHorizontalPoints(points) || points.length > 5) return false;
  const dx = points.at(-1)[0] - points[0][0];
  if (Math.abs(dx) < 1) return false;
  const sign = Math.sign(dx);
  for (let i = 1; i < points.length; i += 1) {
    if (sign * (points[i][0] - points[i - 1][0]) <= 0) return false;
  }
  return true;
}

/** Validate an unrotated right-hand self-message loop on a single participant lifeline. */
export function isValidSelfSequencePoints(points) {
  if (!Array.isArray(points) || points.length < 4 || points.length > 6 || !points.every(validPoint)) return false;
  const first = points[0], last = points.at(-1);
  if (Math.abs(last[0] - first[0]) > 0.5 || last[1] - first[1] < 8) return false;
  return points.slice(1, -1).some(point => point[0] - first[0] >= 12);
}

export function sequenceArrowLastSegmentLength(points) {
  if (!Array.isArray(points) || points.length < 2) return Infinity;
  const prev = points.at(-2), last = points.at(-1);
  if (!validPoint(prev) || !validPoint(last)) return Infinity;
  return Math.hypot(last[0] - prev[0], last[1] - prev[1]);
}

/**
 * Apply T-38 compact open-arrowhead insets (<= 32 scene units on the final leg)
 * while preserving corridor-centered label anchor vertices on 3-point Draw paths.
 */
export function compactSequenceArrowPoints(points, isSelf = false) {
  if (!Array.isArray(points) || points.length < 2 || !points.every(validPoint)) return points;
  const first = points[0], last = points.at(-1);
  if (isSelf) {
    const x0 = first[0], y0 = first[1];
    const loopHeight = last[1] - y0 >= 12 ? last[1] - y0 : SELF_LOOP_DEFAULT_HEIGHT;
    const returnInset = Math.min(COMPACT_ARROW_INSET, Math.floor(SELF_LOOP_WIDTH / 2));
    return [
      [x0, y0],
      [x0 + SELF_LOOP_WIDTH, y0],
      [x0 + SELF_LOOP_WIDTH, y0 + loopHeight],
      [x0 + returnInset, y0 + loopHeight],
      [x0, y0 + loopHeight],
    ];
  }
  if (!isCollinearHorizontalPoints(points)) return points;
  const dx = last[0] - first[0], y0 = first[1];
  if (Math.abs(dx) <= 8) return points;
  const sign = Math.sign(dx);
  const inset = Math.min(COMPACT_ARROW_INSET, Math.max(4, Math.floor(Math.abs(dx) / 3)));
  const startInsetX = first[0] + sign * inset;
  const endInsetX = last[0] - sign * inset;
  if (points.length === 3) {
    const midX = points[1][0];
    const center = first[0] + dx / 2;
    if (Math.abs(midX - center) > 1
      && sign * (midX - startInsetX) > 1
      && sign * (endInsetX - midX) > 1) {
      return [
        [first[0], y0],
        [startInsetX, y0],
        [midX, y0],
        [endInsetX, y0],
        [last[0], y0],
      ];
    }
  }
  return [
    [first[0], y0],
    [startInsetX, y0],
    [endInsetX, y0],
    [last[0], y0],
  ];
}

/**
 * Compute per-participant T-38 activity span intervals by pairing each `return`
 * with the most recent unanswered opposite-direction `call` (plus self-calls),
 * matching `@locus-forge/locus-draw`'s `sequenceMarkers.activitySpans`.
 */
export function computeSequenceActivitySpans(entries) {
  const rawSpans = new Map();
  const pending = [];
  const add = (participantId, top, bottom, color) => {
    const intervals = rawSpans.get(participantId) ?? [];
    intervals.push({ top: Math.min(top, bottom), bottom: Math.max(top, bottom), color });
    rawSpans.set(participantId, intervals);
  };
  for (const entry of entries) {
    const { from, to, messageKind, startY, endY, color } = entry;
    if (from === to) {
      const top = startY === endY ? startY - 8 : startY;
      const bottom = startY === endY ? endY + 8 : endY;
      add(from, top, bottom, color);
    } else if (messageKind === 'call') {
      pending.push(entry);
    } else if (messageKind === 'return') {
      for (let j = pending.length - 1; j >= 0; j -= 1) {
        const call = pending[j];
        if (call.from === to && call.to === from) {
          pending.splice(j, 1);
          add(from, call.startY, endY, call.color);
          add(to, call.startY, endY, call.color);
          break;
        }
      }
    }
  }
  const mergedSpans = new Map();
  for (const [id, intervals] of rawSpans) {
    const merged = [];
    for (const interval of intervals.sort((a, b) => a.top - b.top || a.bottom - b.bottom)) {
      const previous = merged.at(-1);
      if (previous && previous.bottom >= interval.top) {
        previous.bottom = Math.max(previous.bottom, interval.bottom);
      } else {
        merged.push({ ...interval });
      }
    }
    mergedSpans.set(id, merged);
  }
  return mergedSpans;
}

/**
 * Post-process a canonical `family: "sequence"` Draw skeleton build in place to
 * emit T-38 sequence notation: 6px activity spans, 9px contact dots, dashed
 * return strokes, and <=32px compact open arrowheads.
 */
export function applyCanonicalSequenceNotation(model, build) {
  if (model?.layout?.family !== 'sequence' || !build?.elements?.length) return build;
  const byId = new Map(build.elements.map(element => [element.id, element]));
  const partByElementId = new Map((build.geometry?.parts ?? []).map(item => [item.elementId, item]));
  const lifelines = new Map();
  const lifelineOrder = [];
  for (const element of build.elements) {
    const part = partByElementId.get(element.id);
    if (part?.kind === 'node' && part.role === 'lifeline') {
      lifelines.set(part.subjectId, element);
      lifelineOrder.push(part.subjectId);
    }
  }
  const modelEdgesById = new Map((model.edges ?? []).map(edge => [edge.id, edge]));
  const orderedEdges = Array.isArray(build.layout?.orderedEdges) && build.layout.orderedEdges.length
    ? build.layout.orderedEdges.map(edge => modelEdgesById.get(edge.id) ?? edge)
    : [...model.edges].sort((a, b) => a.order - b.order || compareIds(a, b));
  const diagramProfile = isDiagramPresentationProfile(model.presentationProfile);
  const modernProfile = isModernProfile(model.presentationProfile);
  const archimate = model.presentationProfile === ARCHIMATE_PROFILE;

  const entries = [];
  for (const edge of orderedEdges) {
    const arrow = byId.get(semanticElementId('edge', edge.id, 'arrow'));
    if (!arrow || !Array.isArray(arrow.points) || arrow.points.length < 2) continue;
    const messageKind = edge.messageKind ?? 'call';
    if (!archimate) {
      if (messageKind === 'return') arrow.strokeStyle = 'dashed';
      if (!diagramProfile) {
        arrow.strokeColor = messageKind === 'return' ? SEQUENCE_RETURN_COLOR : SEQUENCE_CALL_COLOR;
        arrow.endArrowhead = 'arrow';
      } else if (!modernProfile) {
        arrow.endArrowhead = 'arrow';
      }
    }
    const compactPoints = compactSequenceArrowPoints(arrow.points, edge.from === edge.to);
    arrow.points = compactPoints;
    const xs = compactPoints.map(point => point[0]);
    const ys = compactPoints.map(point => point[1]);
    if (Object.hasOwn(arrow, 'width')) arrow.width = Math.max(...xs) - Math.min(...xs);
    if (Object.hasOwn(arrow, 'height')) arrow.height = Math.max(...ys) - Math.min(...ys);
    if (build.geometry?.autoRoutes && Object.hasOwn(build.geometry.autoRoutes, arrow.id) && edge.from !== edge.to) {
      build.geometry.autoRoutes[arrow.id] = [];
    }
    entries.push({
      edge,
      arrow,
      from: edge.from,
      to: edge.to,
      messageKind,
      color: arrow.strokeColor ?? SEQUENCE_CALL_COLOR,
      startY: arrow.y + compactPoints[0][1],
      endY: arrow.y + compactPoints.at(-1)[1],
    });
  }

  const spansByNode = computeSequenceActivitySpans(entries);
  const markerElements = [];
  const markerParts = [];

  for (const nodeId of lifelineOrder) {
    const lifeline = lifelines.get(nodeId);
    const intervals = spansByNode.get(nodeId);
    if (!lifeline || !intervals?.length) continue;
    const centerX = lifeline.x + lifeline.width / 2;
    const groupId = sequenceNodeMarkerGroupId(nodeId);
    intervals.forEach((interval, index) => {
      const role = `activity-span-${index}`;
      const id = semanticElementId('node', nodeId, role);
      markerParts.push({ elementId: id, kind: 'node', subjectId: nodeId, role, groupId });
      markerElements.push({
        id,
        seed: stableSeed(id),
        type: 'rectangle',
        x: centerX - ACTIVITY_SPAN_WIDTH / 2,
        y: interval.top - ACTIVITY_SPAN_OVERHANG,
        width: ACTIVITY_SPAN_WIDTH,
        height: Math.max(12, interval.bottom - interval.top + ACTIVITY_SPAN_OVERHANG * 2),
        strokeColor: interval.color,
        backgroundColor: interval.color,
        fillStyle: 'solid',
        strokeWidth: 1,
        strokeStyle: 'solid',
        roughness: 0,
        opacity: 100,
        roundness: null,
        groupIds: [groupId],
      });
    });
  }

  for (const entry of entries) {
    const { edge, from, to, color, startY, endY } = entry;
    const groupId = sequenceEdgeMarkerGroupId(edge.id);
    const endpoints = [
      ['contact-dot-start', from, startY],
      ['contact-dot-end', to, endY],
    ];
    for (const [role, nodeId, rowY] of endpoints) {
      const lifeline = lifelines.get(nodeId);
      if (!lifeline) continue;
      const nodeSpans = spansByNode.get(nodeId);
      if (nodeSpans?.some(interval => interval.top <= rowY && rowY <= interval.bottom)) continue;
      const centerX = lifeline.x + lifeline.width / 2;
      const id = semanticElementId('edge', edge.id, role);
      markerParts.push({ elementId: id, kind: 'edge', subjectId: edge.id, role, groupId });
      markerElements.push({
        id,
        seed: stableSeed(id),
        type: 'ellipse',
        x: centerX - CONTACT_DOT_SIZE / 2,
        y: rowY - CONTACT_DOT_SIZE / 2,
        width: CONTACT_DOT_SIZE,
        height: CONTACT_DOT_SIZE,
        strokeColor: color,
        backgroundColor: color,
        fillStyle: 'solid',
        strokeWidth: 1,
        strokeStyle: 'solid',
        roughness: 0,
        opacity: 100,
        roundness: null,
        groupIds: [groupId],
      });
    }
  }

  if (markerElements.length) {
    let insertAt = -1;
    for (let i = 0; i < build.elements.length; i += 1) {
      const part = partByElementId.get(build.elements[i].id);
      if (part?.kind === 'node' && part.role === 'lifeline') insertAt = i + 1;
    }
    if (insertAt >= 0) build.elements.splice(insertAt, 0, ...markerElements);
    else build.elements.push(...markerElements);
    build.geometry?.parts?.push(...markerParts);
  }
  return build;
}
