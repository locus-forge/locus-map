import { SCENE_EPOCH, Scene, measureText } from '@locus-forge/locus-draw';
import { DRAW_SCENE_PROFILE } from '../contract/presentationProfile.js';
import { isReservedKey } from '../contract/safety.js';
import { TREE_PORT_OFFSET, treePortRoute } from '../viewer/readingTree.js';
import { MapAuthoringError } from './mapAuthoring.js';

const HEX_COLOR = /^#(?:[\da-f]{3}|[\da-f]{6})$/iu;
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;
const validId = value => typeof value === 'string' && ID_PATTERN.test(value) && !isReservedKey(value);

function hashPair(fromId, toId) {
  const input = `${fromId.length}:${fromId}->${toId}`;
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36).padStart(7, '0');
}

function assignRelationIds(root, nodeIds) {
  const reservedIds = new Set(nodeIds);
  const assigned = new Map();
  const autoPairs = [];

  function collect(parent) {
    for (const child of parent.children) {
      const explicitRaw = child.raw.relationId;
      if (explicitRaw !== undefined) {
        const explicit = typeof explicitRaw === 'string' ? explicitRaw.trim() : '';
        const path = `/nodes/${child.id}/relationId`;
        if (!validId(explicit)) {
          fail(path, `Mind-map relationId '${String(explicitRaw)}' must match ${ID_PATTERN} (max 128 chars, non-reserved).`);
        }
        if (reservedIds.has(explicit)) {
          fail(path, `Duplicate mind-map relationId '${explicit}' collides with an existing node or relation ID.`);
        }
        reservedIds.add(explicit);
        assigned.set(child.id, explicit);
      } else {
        autoPairs.push({ fromId: parent.id, toId: child.id, key: `${parent.id.length}:${parent.id}->${child.id}` });
      }
      collect(child);
    }
  }
  collect(root);

  const readableCounts = new Map();
  for (const pair of autoPairs) {
    const readable = `${pair.fromId}-${pair.toId}`;
    readableCounts.set(readable, (readableCounts.get(readable) ?? 0) + 1);
  }

  // Canonical sort makes every auto-allocated relation ID invariant to branch order.
  autoPairs.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  for (const { fromId, toId } of autoPairs) {
    const readable = `${fromId}-${toId}`;
    if (readable.length <= 120 && validId(readable) && !reservedIds.has(readable) && readableCounts.get(readable) === 1) {
      reservedIds.add(readable);
      assigned.set(toId, readable);
      continue;
    }
    const prefix = `${fromId.slice(0, 44)}-${toId.slice(0, 44)}`.replace(/[^A-Za-z0-9._:-]+/gu, '-').replace(/^[^A-Za-z0-9]+/u, 'r');
    const stem = `${prefix || 'rel'}:${hashPair(fromId, toId)}`;
    let candidate = stem;
    let suffix = 2;
    while (!validId(candidate) || reservedIds.has(candidate)) {
      candidate = `${stem}:${suffix++}`;
    }
    reservedIds.add(candidate);
    assigned.set(toId, candidate);
  }

  return assigned;
}

export const MIND_MAP_TONES = Object.freeze({
  changed: Object.freeze({ stroke: '#6d5ce7', fill: '#f3f0ff', text: '#231955' }),
  accent: Object.freeze({ stroke: '#6d5ce7', fill: '#f3f0ff', text: '#231955' }),
  unchanged: Object.freeze({ stroke: '#3b82f6', fill: '#eff6ff', text: '#172554' }),
  info: Object.freeze({ stroke: '#3b82f6', fill: '#eff6ff', text: '#172554' }),
  added: Object.freeze({ stroke: '#16a34a', fill: '#ecfdf5', text: '#14532d' }),
  positive: Object.freeze({ stroke: '#16a34a', fill: '#ecfdf5', text: '#14532d' }),
  done: Object.freeze({ stroke: '#16a34a', fill: '#ecfdf5', text: '#14532d' }),
  warning: Object.freeze({ stroke: '#d97706', fill: '#fffbeb', text: '#78350f' }),
  caution: Object.freeze({ stroke: '#d97706', fill: '#fffbeb', text: '#78350f' }),
  risk: Object.freeze({ stroke: '#d97706', fill: '#fffbeb', text: '#78350f' }),
  danger: Object.freeze({ stroke: '#dc2626', fill: '#fef2f2', text: '#7f1d1d' }),
  negative: Object.freeze({ stroke: '#dc2626', fill: '#fef2f2', text: '#7f1d1d' }),
  blocked: Object.freeze({ stroke: '#dc2626', fill: '#fef2f2', text: '#7f1d1d' }),
  neutral: Object.freeze({ stroke: '#94a3b8', fill: '#f8fafc', text: '#1e293b' }),
  default: Object.freeze({ stroke: '#94a3b8', fill: '#f8fafc', text: '#1e293b' }),
});

const ROOT_DEFAULT_STYLE = Object.freeze({ stroke: '#4f46e5', fill: '#eef2ff', text: '#1e1b4b' });
const BRANCH_DEFAULT_STYLE = Object.freeze({ stroke: '#3b82f6', fill: '#eff6ff', text: '#172554' });
const LEAF_DEFAULT_STYLE = MIND_MAP_TONES.neutral;
const CONNECTOR_COLOR = '#6f7fd6';

function fail(path, message) {
  throw new MapAuthoringError([{ code: 'MIND_MAP_INVALID_SPEC', path, message }]);
}

function softTintFromHex(hex) {
  const raw = hex.length === 4 ? hex.slice(1).split('').map(c => c + c).join('') : hex.slice(1);
  const r = parseInt(raw.slice(0, 2), 16);
  const g = parseInt(raw.slice(2, 4), 16);
  const b = parseInt(raw.slice(4, 6), 16);
  const mix = channel => Math.round(255 * 0.9 + channel * 0.1).toString(16).padStart(2, '0');
  return `#${mix(r)}${mix(g)}${mix(b)}`;
}

function resolveNodeStyle(spec, depth, hasChildren) {
  if (typeof spec.color === 'string' && spec.color.trim()) {
    const color = spec.color.trim();
    if (!HEX_COLOR.test(color)) fail(`/nodes/${spec.id}/color`, `Mind-map node '${spec.id}' color must be a #rgb or #rrggbb hex string.`);
    return {
      stroke: color,
      fill: typeof spec.fill === 'string' && HEX_COLOR.test(spec.fill.trim()) ? spec.fill.trim() : softTintFromHex(color),
      text: '#1e293b',
    };
  }
  const key = typeof (spec.tone ?? spec.status) === 'string' ? (spec.tone ?? spec.status).trim().toLowerCase() : '';
  if (key) {
    const preset = Object.hasOwn(MIND_MAP_TONES, key) ? MIND_MAP_TONES[key] : null;
    if (!preset) {
      fail(`/nodes/${spec.id}/tone`, `Unknown mind-map tone '${spec.tone ?? spec.status}'. Expected one of: ${Object.keys(MIND_MAP_TONES).join(', ')}.`);
    }
    return preset;
  }
  if (depth === 0) return ROOT_DEFAULT_STYLE;
  return hasChildren ? BRANCH_DEFAULT_STYLE : LEAF_DEFAULT_STYLE;
}

function normalizeDirection(raw) {
  if (raw === undefined || raw === 'horizontal' || raw === 'LR') return 'horizontal';
  if (raw === 'vertical' || raw === 'TB') return 'vertical';
  fail('/direction', `Mind-map direction must be 'horizontal' ('LR') or 'vertical' ('TB'), got '${String(raw)}'.`);
}

/**
 * Build a complete foldable `draw-scene-v1` Locus Map source from a declarative
 * hierarchy (`direction: 'horizontal' | 'vertical'`). Agents supply only the
 * semantic tree (`id`, `title`, optional `details`, `sources`, `links`, `tone`,
 * `children`) and never style ports, stems, curves, or `readingTree` by hand.
 */
export function mindMap(spec) {
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
    fail('/', 'mindMap(spec) expects a specification object.');
  }
  if (typeof spec.id !== 'string' || !spec.id.trim()) fail('/id', 'mindMap requires a non-empty string id.');
  if (typeof spec.title !== 'string' || !spec.title.trim()) fail('/title', 'mindMap requires a non-empty string title.');
  if (!spec.root || typeof spec.root !== 'object' || Array.isArray(spec.root)) {
    fail('/root', 'mindMap requires a root node object.');
  }

  const direction = normalizeDirection(spec.direction);
  const isVertical = direction === 'vertical';
  const levelGap = spec.levelGap ?? 64;
  const siblingGap = spec.siblingGap ?? (isVertical ? 22 : 16);
  const leafGap = spec.leafGap ?? (isVertical ? 14 : 10);
  if (!Number.isFinite(levelGap) || levelGap < TREE_PORT_OFFSET + 16) {
    fail('/levelGap', `mindMap levelGap must be at least ${TREE_PORT_OFFSET + 16} scene units to clear the fold port.`);
  }
  if (!Number.isFinite(siblingGap) || siblingGap < 4 || !Number.isFinite(leafGap) || leafGap < 4) {
    fail('/siblingGap', 'mindMap siblingGap and leafGap must be finite numbers >= 4.');
  }

  const seen = new Set();
  const fontSizeForDepth = depth => (depth === 0 ? 18 : depth === 1 ? 16 : 15);
  const gapBetween = (a, b) => (a.children.length > 0 || b.children.length > 0 ? siblingGap : leafGap);

  function measureNode(raw, depth, path) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail(path, 'Each mind-map node must be an object.');
    const id = typeof raw.id === 'string' ? raw.id.trim() : '';
    if (!validId(id)) {
      fail(`${path}/id`, `Mind-map node id '${String(raw.id ?? '')}' must be 1–128 ASCII identifier chars and non-reserved.`);
    }
    if (seen.has(id)) fail(`${path}/id`, `Duplicate mind-map node id '${id}'.`);
    seen.add(id);

    const rawTitle = typeof raw.title === 'string' ? raw.title : (typeof raw.label === 'string' ? raw.label : '');
    const title = rawTitle.trim();
    if (!title || /[\r\n]/u.test(title)) {
      fail(`${path}/title`, `Mind-map node '${id}' requires a single-line non-empty title (put longer prose in details).`);
    }
    if (raw.children !== undefined && !Array.isArray(raw.children)) {
      fail(`${path}/children`, `Mind-map node '${id}' children must be an array.`);
    }

    const fontSize = fontSizeForDepth(depth);
    const measured = measureText(title, { size: fontSize, metrics: 'helvetica' });
    const padX = depth === 0 ? 18 : 14;
    const padY = depth === 0 ? 10 : 9;
    const width = Math.max(depth === 0 ? 140 : 108, Math.ceil(measured.width) + padX * 2);
    const height = Math.ceil(measured.height) + padY * 2;
    const children = (raw.children ?? []).map((child, idx) => measureNode(child, depth + 1, `${path}/children/${idx}`));

    let childrenSpan = 0;
    for (let i = 0; i < children.length; i++) {
      if (i > 0) childrenSpan += gapBetween(children[i - 1], children[i]);
      childrenSpan += children[i].bandSpan;
    }
    const ownSpan = isVertical ? width : height;
    return {
      raw,
      id,
      title,
      depth,
      fontSize,
      textHeight: measured.height,
      width,
      height,
      children,
      childrenSpan,
      bandSpan: children.length > 0 ? Math.max(ownSpan, childrenSpan) : ownSpan,
      style: resolveNodeStyle(raw, depth, children.length > 0),
    };
  }

  const root = measureNode(spec.root, 0, '/root');
  const relationIdByChild = assignRelationIds(root, seen);
  const scene = new Scene({
    seed: Number.isInteger(spec.seed) ? spec.seed : 714,
    now: SCENE_EPOCH,
    background: '#ffffff',
  });

  const nodes = [];
  const relations = [];
  const side = isVertical ? 'bottom' : 'right';

  function placeNode(item, primaryPos, bandStart) {
    const ownSpan = isVertical ? item.width : item.height;
    const crossPos = bandStart + (item.bandSpan - ownSpan) / 2;
    item.x = isVertical ? crossPos : primaryPos;
    item.y = isVertical ? primaryPos : crossPos;

    const rect = scene.rect(item.x, item.y, item.width, item.height, {
      color: item.style.stroke,
      backgroundColor: item.style.fill,
      strokeWidth: item.depth === 0 ? 1.8 : 1.4,
      roughness: 0,
      cornerRadius: 10,
    });
    const text = scene.text(
      item.x + 10,
      item.y + (item.height - item.textHeight) / 2,
      item.title,
      {
        size: item.fontSize,
        family: 2,
        width: item.width - 20,
        align: 'center',
        color: item.style.text,
      },
    );
    const block = scene.group([rect, text]).withBindingTarget(rect);

    const details = item.raw.details ?? item.raw.body;
    const nodeEntry = {
      id: item.id,
      label: item.title,
      block,
      ...(details !== undefined ? {
        details,
        detailsFormat: item.raw.detailsFormat ?? item.raw.bodyFormat ?? 'commonmark-v1',
      } : {}),
      ...(item.raw.sources !== undefined ? { sources: item.raw.sources } : {}),
      ...(item.raw.links !== undefined ? { links: item.raw.links } : {}),
      ...(item.raw.kind !== undefined ? { kind: item.raw.kind } : {}),
    };
    nodes.push(nodeEntry);

    if (item.children.length === 0) return;
    const nextPrimary = primaryPos + (isVertical ? item.height : item.width) + levelGap;
    let cursor = bandStart + (item.bandSpan - item.childrenSpan) / 2;
    const parentBox = { x: item.x, y: item.y, width: item.width, height: item.height };

    for (let i = 0; i < item.children.length; i++) {
      const child = item.children[i];
      if (i > 0) cursor += gapBetween(item.children[i - 1], child);
      placeNode(child, nextPrimary, cursor);
      cursor += child.bandSpan;

      const childBox = { x: child.x, y: child.y, width: child.width, height: child.height };
      const points = treePortRoute(parentBox, childBox, { side });
      const connector = scene.arrow(points, {
        color: CONNECTOR_COLOR,
        strokeWidth: item.depth === 0 ? 1.75 : 1.5,
        roughness: 0,
        roundness: null,
        startArrowhead: null,
        endArrowhead: null,
      });
      const relationId = relationIdByChild.get(child.id);
      const childDetails = child.raw.details ?? child.raw.body;
      const relationDetails = child.raw.relationDetails
        ?? (childDetails !== undefined || details !== undefined ? `${child.title} under ${item.title}.` : undefined);
      relations.push({
        id: relationId,
        from: item.id,
        to: child.id,
        label: child.raw.relationLabel ?? child.raw.via ?? `${item.title} → ${child.title}`,
        ...(relationDetails !== undefined ? { details: relationDetails, detailsFormat: 'commonmark-v1' } : {}),
        ...(child.raw.relationSources !== undefined
          ? { sources: child.raw.relationSources }
          : (child.raw.sources !== undefined ? { sources: child.raw.sources } : {})),
        elementIds: [connector.id],
      });
    }
  }

  placeNode(root, 80, 60);

  return {
    schemaVersion: 1,
    profile: DRAW_SCENE_PROFILE,
    id: spec.id.trim(),
    title: spec.title.trim(),
    ...(typeof spec.question === 'string' && spec.question.trim() ? { question: spec.question.trim() } : {}),
    ...(spec.diagramType !== undefined ? { diagramType: spec.diagramType } : {}),
    ...(spec.overview !== undefined ? { overview: spec.overview } : {}),
    scene,
    nodes,
    relations,
    ...(relations.length > 0 ? {
      readingTree: {
        rootId: root.id,
        edgeIds: relations.map(rel => rel.id),
      },
    } : {}),
    ...(spec.materials !== undefined ? { materials: spec.materials } : {}),
  };
}
