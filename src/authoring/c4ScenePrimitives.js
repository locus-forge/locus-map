import { Bounds, PlacedBlock, boundsFor, fitText, measureText } from '@locus-forge/locus-draw';
import { anchorPointForTarget, routeEntersBoxInterior, routeOrthogonalBetweenBoxes } from '../adapter/orthogonalRoute.js';

const freezeColor = (fill, stroke, text) => Object.freeze({ fill, stroke, text });

/** Color roles aligned with @locus-forge/locus-draw's c4-reference-v1 specification. */
export const C4_REFERENCE_PALETTE = Object.freeze({
  system: freezeColor('#D9E8FA', '#4B6F99', '#17375B'),
  container: freezeColor('#DBEAFE', '#5B8DB8', '#17375B'),
  component: freezeColor('#E9F1FC', '#6C8EB6', '#17375B'),
  store: freezeColor('#FFF7E6', '#C4A45F', '#5E491C'),
  external: freezeColor('#EFF1F4', '#97A4B2', '#35455B'),
  boundary: freezeColor('transparent', '#7A8797', '#35455B'),
  arrow: Object.freeze({
    default: '#52647A',
    api: '#2E5AA8',
    accent: '#BF4520',
    muted: '#97A4B2',
  }),
});

const DEFAULT_TAGS = Object.freeze({
  person: '«person»',
  system: '«software system»',
  container: '«container»',
  component: '«component»',
  store: '«data store»',
  external: '«external system»',
});

const CARD_DEFAULTS = Object.freeze({
  width: 264,
  minHeight: 112,
  paddingX: 16,
  paddingY: 14,
  tagSize: 12,
  nameSize: 19,
  technologySize: 13,
  responsibilitySize: 14,
  lineHeight: 1.25,
  slotGap: 6,
  strokeWidth: 1.5,
  cornerRadius: 8,
  fontFamily: 2,
});

function formatTechnology(technology) {
  if (typeof technology !== 'string' || !technology.trim()) return '';
  const trimmed = technology.trim();
  return /^\[.*\]$/u.test(trimmed) ? trimmed : `[${trimmed}]`;
}

function wrapSlot(text, maxWidth, size, maxLines = 4) {
  if (typeof text !== 'string' || !text.trim()) return null;
  const cleaned = text.trim();
  const fitted = fitText(cleaned, {
    width: maxWidth,
    size,
    family: CARD_DEFAULTS.fontFamily,
    lineHeight: CARD_DEFAULTS.lineHeight,
    maxLines,
  });
  const rendered = fitted.lines.join('\n');
  const measured = measureText(rendered, {
    size,
    family: CARD_DEFAULTS.fontFamily,
    lineHeight: CARD_DEFAULTS.lineHeight,
  });
  return {
    text: rendered,
    size,
    height: Math.max(Math.ceil(size * CARD_DEFAULTS.lineHeight), measured.height),
  };
}

function layoutCardSlots({
  tag,
  name,
  technology,
  responsibility,
  maxWidth,
}) {
  const slots = [];
  const tagSlot = wrapSlot(tag, maxWidth, CARD_DEFAULTS.tagSize, 1);
  if (tagSlot) slots.push({ role: 'tag', ...tagSlot });
  const nameSlot = wrapSlot(name, maxWidth, CARD_DEFAULTS.nameSize, 2);
  if (!nameSlot) throw new RangeError('C4 card requires a non-empty name.');
  slots.push({ role: 'name', ...nameSlot });
  const techSlot = wrapSlot(formatTechnology(technology), maxWidth, CARD_DEFAULTS.technologySize, 2);
  if (techSlot) slots.push({ role: 'technology', ...techSlot });
  const bodySlot = wrapSlot(responsibility, maxWidth, CARD_DEFAULTS.responsibilitySize, 4);
  if (bodySlot) slots.push({ role: 'responsibility', ...bodySlot });
  const textHeight = slots.reduce((sum, slot, index) => sum + slot.height + (index > 0 ? CARD_DEFAULTS.slotGap : 0), 0);
  return { slots, textHeight };
}

function renderCenteredSlots(scene, slots, x, startY, width, color) {
  const created = [];
  let y = startY;
  for (const [index, slot] of slots.entries()) {
    if (index > 0) y += CARD_DEFAULTS.slotGap;
    created.push(scene.text(x, y, slot.text, {
      size: slot.size,
      w: width,
      family: CARD_DEFAULTS.fontFamily,
      lineHeight: CARD_DEFAULTS.lineHeight,
      align: 'center',
      color,
    }));
    y += slot.height;
  }
  return created;
}

function resolvePalette(kind, external) {
  if (external) return C4_REFERENCE_PALETTE.external;
  return C4_REFERENCE_PALETTE[kind] ?? C4_REFERENCE_PALETTE.component;
}

function makeCardBlock(scene, {
  x = 0,
  y = 0,
  width = CARD_DEFAULTS.width,
  minHeight = CARD_DEFAULTS.minHeight,
  kind = 'component',
  external = false,
  tag,
  name,
  technology,
  responsibility = '',
  dashed = external,
  cornerRadius = CARD_DEFAULTS.cornerRadius,
  semanticId,
} = {}) {
  if (!Number.isFinite(width) || width < 120) throw new RangeError('C4 card width must be at least 120.');
  const palette = resolvePalette(kind, external);
  const resolvedTag = tag === undefined ? (external && kind === 'system' ? DEFAULT_TAGS.external : DEFAULT_TAGS[kind] ?? DEFAULT_TAGS.component) : tag;
  const innerWidth = width - CARD_DEFAULTS.paddingX * 2;
  const { slots, textHeight } = layoutCardSlots({
    tag: resolvedTag,
    name,
    technology,
    responsibility,
    maxWidth: innerWidth,
  });
  const height = Math.max(minHeight, textHeight + CARD_DEFAULTS.paddingY * 2);
  const card = scene.rect(x, y, width, height, {
    backgroundColor: palette.fill,
    color: palette.stroke,
    strokeWidth: CARD_DEFAULTS.strokeWidth,
    dashed,
    cornerRadius,
    fillStyle: 'solid',
    roughness: 0,
  });
  const textStartY = y + Math.max(CARD_DEFAULTS.paddingY, (height - textHeight) / 2);
  const textElements = renderCenteredSlots(scene, slots, x + CARD_DEFAULTS.paddingX, textStartY, innerWidth, palette.text);
  const block = new PlacedBlock([card, ...textElements], new Bounds(x, y, width, height)).withBindingTarget(card);
  if (semanticId) block.withSemanticId({ kind: 'node', id: semanticId, title: name });
  return block;
}

/** Build a standard 4-slot C4 component, container, or software-system card. */
export function c4Component(scene, options = {}) {
  const kind = ['system', 'container', 'component'].includes(options.kind) ? options.kind : 'component';
  return makeCardBlock(scene, { ...options, kind });
}

/** Build a standard dashed external system card. */
export function c4External(scene, options = {}) {
  const kind = options.kind ?? 'system';
  return makeCardBlock(scene, { ...options, kind, external: true, dashed: true });
}

/**
 * Build a centered C4 Person actor silhouette (head ellipse strictly aligned
 * to the card's horizontal center, overlapping a rounded shoulder/body card).
 */
export function c4Person(scene, options = {}) {
  const {
    x = 0,
    y = 0,
    width = CARD_DEFAULTS.width,
    minHeight = 118,
    external = false,
    tag,
    name,
    technology,
    responsibility = '',
    headSize = 44,
    semanticId,
  } = options;
  if (!Number.isFinite(width) || width < 120) throw new RangeError('C4 person width must be at least 120.');
  const palette = resolvePalette('system', external);
  const resolvedTag = tag === undefined ? DEFAULT_TAGS.person : tag;
  const innerWidth = width - CARD_DEFAULTS.paddingX * 2;
  const { slots, textHeight } = layoutCardSlots({
    tag: resolvedTag,
    name,
    technology,
    responsibility,
    maxWidth: innerWidth,
  });
  const headOverlap = Math.round(headSize * 0.25);
  const bodyY = y + headSize - headOverlap;
  const bodyHeight = Math.max(minHeight, textHeight + CARD_DEFAULTS.paddingY * 2 + headOverlap);
  const headX = x + (width - headSize) / 2;

  const body = scene.rect(x, bodyY, width, bodyHeight, {
    backgroundColor: palette.fill,
    color: palette.stroke,
    strokeWidth: CARD_DEFAULTS.strokeWidth,
    dashed: external,
    cornerRadius: 20,
    fillStyle: 'solid',
    roughness: 0,
  });
  const head = scene.ellipse(headX, y, headSize, headSize, {
    backgroundColor: palette.fill,
    color: palette.stroke,
    strokeWidth: CARD_DEFAULTS.strokeWidth,
    dashed: external,
    fillStyle: 'solid',
    roughness: 0,
  });
  const textStartY = bodyY + headOverlap + Math.max(CARD_DEFAULTS.paddingY - 4, (bodyHeight - headOverlap - textHeight) / 2);
  const textElements = renderCenteredSlots(scene, slots, x + CARD_DEFAULTS.paddingX, textStartY, innerWidth, palette.text);
  const totalHeight = bodyY + bodyHeight - y;
  const block = new PlacedBlock([body, head, ...textElements], new Bounds(x, y, width, totalHeight)).withBindingTarget(body);
  if (semanticId) block.withSemanticId({ kind: 'node', id: semanticId, title: name });
  return block;
}

/**
 * Build a C4 Data Store cylinder with aligned top ellipse cap, vertical body,
 * and rounded bottom ellipse strictly matching the card width.
 */
export function c4Store(scene, options = {}) {
  const {
    x = 0,
    y = 0,
    width = CARD_DEFAULTS.width,
    minHeight = 124,
    external = false,
    tag,
    name,
    technology,
    responsibility = '',
    capHeight = 22,
    semanticId,
  } = options;
  if (!Number.isFinite(width) || width < 120) throw new RangeError('C4 store width must be at least 120.');
  const palette = resolvePalette('store', external);
  const resolvedTag = tag === undefined ? DEFAULT_TAGS.store : tag;
  const innerWidth = width - CARD_DEFAULTS.paddingX * 2;
  const { slots, textHeight } = layoutCardSlots({
    tag: resolvedTag,
    name,
    technology,
    responsibility,
    maxWidth: innerWidth,
  });
  const halfCap = capHeight / 2;
  const bodyHeight = Math.max(minHeight - capHeight, textHeight + CARD_DEFAULTS.paddingY * 2 + 6);
  const totalHeight = bodyHeight + capHeight;
  const bodyY = y + halfCap;

  // Bindable rectangular body keeps arrow/hit-testing geometry exact, while
  // borderless fill + vertical side strokes + bottom/top ellipses form a crisp cylinder.
  const body = scene.rect(x, bodyY, width, bodyHeight, {
    backgroundColor: palette.fill,
    color: 'transparent',
    strokeWidth: 0,
    roundness: null,
    fillStyle: 'solid',
    roughness: 0,
  });
  const bottomCap = scene.ellipse(x, y + totalHeight - capHeight, width, capHeight, {
    backgroundColor: palette.fill,
    color: palette.stroke,
    strokeWidth: CARD_DEFAULTS.strokeWidth,
    dashed: external,
    fillStyle: 'solid',
    roughness: 0,
  });
  const bodyCover = scene.rect(x + 1, bodyY, width - 2, bodyHeight - 1, {
    backgroundColor: palette.fill,
    color: 'transparent',
    strokeWidth: 0,
    roundness: null,
    fillStyle: 'solid',
    roughness: 0,
  });
  const leftEdge = scene.line([[x, bodyY], [x, bodyY + bodyHeight]], {
    color: palette.stroke,
    strokeWidth: CARD_DEFAULTS.strokeWidth,
    dashed: external,
    roundness: null,
    roughness: 0,
  });
  const rightEdge = scene.line([[x + width, bodyY], [x + width, bodyY + bodyHeight]], {
    color: palette.stroke,
    strokeWidth: CARD_DEFAULTS.strokeWidth,
    dashed: external,
    roundness: null,
    roughness: 0,
  });
  const topCap = scene.ellipse(x, y, width, capHeight, {
    backgroundColor: palette.fill,
    color: palette.stroke,
    strokeWidth: CARD_DEFAULTS.strokeWidth,
    dashed: external,
    fillStyle: 'solid',
    roughness: 0,
  });
  const textStartY = y + capHeight + Math.max(8, (bodyHeight - halfCap - textHeight) / 2);
  const textElements = renderCenteredSlots(scene, slots, x + CARD_DEFAULTS.paddingX, textStartY, innerWidth, palette.text);
  const block = new PlacedBlock(
    [body, bottomCap, bodyCover, leftEdge, rightEdge, topCap, ...textElements],
    new Bounds(x, y, width, totalHeight),
  ).withBindingTarget(body);
  if (semanticId) block.withSemanticId({ kind: 'node', id: semanticId, title: name });
  return block;
}

function resolveBounds(target) {
  if (target instanceof Bounds) return target;
  if (target instanceof PlacedBlock) return target.bounds;
  if (target && Number.isFinite(target.x) && Number.isFinite(target.y) && Number.isFinite(target.width) && Number.isFinite(target.height)) {
    return new Bounds(target.x, target.y, target.width, target.height);
  }
  return null;
}

/**
 * Draw a dashed C4 container/system boundary behind its member elements.
 * Corners are square by default (`rounded: false`) to match standard c4-reference-v1;
 * pass `rounded: true` when a project explicitly requests rounded boundaries.
 */
export function c4Boundary(scene, options = {}) {
  const {
    members,
    x,
    y,
    width,
    height,
    padding = 28,
    headerHeight = 44,
    title = '',
    subtitle = '',
    rounded = false,
    cornerRadius = 12,
    semanticId,
  } = options;
  let box;
  if (Array.isArray(members) && members.length) {
    const boxes = members.map(member => (member instanceof PlacedBlock ? member.elements : resolveBounds(member)));
    const flatElements = [];
    const boundsList = [];
    for (const item of boxes) {
      if (item instanceof Bounds) boundsList.push(item);
      else if (Array.isArray(item)) flatElements.push(...item);
    }
    const unionParts = [];
    if (flatElements.length) unionParts.push(boundsFor(flatElements));
    for (const item of boundsList) unionParts.push(item);
    if (!unionParts.length) throw new RangeError('c4Boundary members must be PlacedBlocks or Bounds.');
    const minX = Math.min(...unionParts.map(item => item.left));
    const minY = Math.min(...unionParts.map(item => item.top));
    const maxX = Math.max(...unionParts.map(item => item.right));
    const maxY = Math.max(...unionParts.map(item => item.bottom));
    const extraTop = title ? headerHeight : padding;
    box = new Bounds(
      minX - padding,
      minY - extraTop,
      (maxX - minX) + padding * 2,
      (maxY - minY) + extraTop + padding,
    );
  } else if ([x, y, width, height].every(Number.isFinite) && width > 0 && height > 0) {
    box = new Bounds(x, y, width, height);
  } else {
    throw new RangeError('c4Boundary requires non-empty members or positive x, y, width, height.');
  }

  const created = [];
  const frame = scene.rect(box.x, box.y, box.width, box.height, {
    backgroundColor: C4_REFERENCE_PALETTE.boundary.fill,
    color: C4_REFERENCE_PALETTE.boundary.stroke,
    strokeWidth: 1.25,
    dashed: true,
    roundness: rounded ? { type: 3, value: cornerRadius } : null,
    fillStyle: 'solid',
    roughness: 0,
  });
  created.push(frame);
  if (title) {
    created.push(scene.text(box.x + 16, box.y + 10, title, {
      size: 16,
      w: Math.max(80, box.width - 32),
      family: CARD_DEFAULTS.fontFamily,
      lineHeight: 1.25,
      align: 'left',
      color: C4_REFERENCE_PALETTE.boundary.text,
    }));
  }
  if (subtitle) {
    created.push(scene.text(box.x + 16, box.y + (title ? 30 : 12), subtitle, {
      size: 12,
      w: Math.max(80, box.width - 32),
      family: CARD_DEFAULTS.fontFamily,
      lineHeight: 1.25,
      align: 'left',
      color: C4_REFERENCE_PALETTE.boundary.stroke,
    }));
  }

  // Move boundary behind already-added member cards so clicking cards always hits the card first.
  const createdSet = new Set(created);
  scene.elements = [...created, ...scene.elements.filter(element => !createdSet.has(element))];
  const block = new PlacedBlock(created, box).withBindingTarget(frame);
  if (semanticId) block.withSemanticId({ kind: 'area', id: semanticId, title });
  return block;
}

/**
 * Draw a C4 relation arrow between two PlacedBlocks/Bounds (or explicit points).
 * Supports rounded or square orthogonal bends, dashed lines, palette colors,
 * and an optional label/technology caption bound cleanly to the arrow.
 */
export function c4Arrow(scene, options = {}) {
  const {
    from,
    to,
    points: explicitPoints,
    waypoints = [],
    label = '',
    technology = '',
    dashed = false,
    colour = 'default',
    rounded = false,
    cornerRadius = 16,
    endArrowhead = 'triangle',
    semanticId,
  } = options;
  const fromBounds = resolveBounds(from);
  const toBounds = resolveBounds(to);
  let routePoints;
  if (Array.isArray(explicitPoints) && explicitPoints.length >= 2) {
    routePoints = explicitPoints;
  } else {
    if (!fromBounds || !toBounds) throw new RangeError('c4Arrow requires explicit points or valid from/to blocks.');
    if (waypoints.length) {
      const start = anchorPointForTarget(fromBounds, waypoints[0]);
      const end = anchorPointForTarget(toBounds, waypoints.at(-1));
      routePoints = [start, ...waypoints, end];
    } else {
      routePoints = routeOrthogonalBetweenBoxes(fromBounds, toBounds).points;
    }
  }
  const strokeColor = C4_REFERENCE_PALETTE.arrow[colour] ?? colour;
  const arrowOptions = {
    color: strokeColor,
    strokeWidth: 1.5,
    dashed,
    endArrowhead,
    roughness: 0,
    ...(rounded && routePoints.length > 2 ? { cornerRadius } : { roundness: null }),
  };
  const arrow = scene.arrow(routePoints, arrowOptions);
  const elements = [arrow];
  const caption = [label.trim(), formatTechnology(technology)].filter(Boolean).join('\n');
  if (caption) {
    const measured = measureText(caption, { size: 12, family: CARD_DEFAULTS.fontFamily, lineHeight: 1.2 });
    const textWidth = Math.max(80, Math.min(240, measured.width + 16));
    const textHeight = Math.max(16, (measured.height ?? 16) + 4);
    let bestSegIndex = 0;
    let bestLen = -1;
    for (let index = 0; index < routePoints.length - 1; index++) {
      const len = Math.hypot(routePoints[index + 1][0] - routePoints[index][0], routePoints[index + 1][1] - routePoints[index][1]);
      if (len > bestLen) { bestLen = len; bestSegIndex = index; }
    }
    const p1 = routePoints[bestSegIndex];
    const p2 = routePoints[bestSegIndex + 1];
    const midX = (p1[0] + p2[0]) / 2;
    const midY = (p1[1] + p2[1]) / 2;
    const obstacles = [fromBounds, toBounds].filter(Boolean);
    const pad = 4;
    const overlapsObstacle = (cx, cy) => obstacles.some(rect => (
      cx < rect.x + rect.width + pad
      && cx + textWidth > rect.x - pad
      && cy < rect.y + rect.height + pad
      && cy + textHeight > rect.y - pad
    ));
    const overlapsRoute = (cx, cy) => routeEntersBoxInterior(
      routePoints,
      { x: cx - 2, y: cy - 2, width: textWidth + 4, height: textHeight + 4 },
      0,
    );
    const horizontalSeg = Math.abs(p2[0] - p1[0]) >= Math.abs(p2[1] - p1[1]);
    const preferredOffsets = horizontalSeg
      ? [
        [midX - textWidth / 2, midY - textHeight - 6],
        [midX - textWidth / 2, midY + 6],
        [midX + 8, midY - textHeight / 2],
        [midX - textWidth - 8, midY - textHeight / 2],
      ]
      : [
        [midX + 8, midY - textHeight / 2],
        [midX - textWidth - 8, midY - textHeight / 2],
        [midX - textWidth / 2, midY - textHeight - 6],
        [midX - textWidth / 2, midY + 6],
      ];
    const outerMinTop = fromBounds && toBounds ? Math.min(fromBounds.top, toBounds.top) : midY;
    const outerMaxBottom = fromBounds && toBounds ? Math.max(fromBounds.bottom, toBounds.bottom) : midY;
    const candidates = [
      ...preferredOffsets,
      ...(fromBounds && toBounds ? [
        [fromBounds.right + 8, midY - textHeight - 6],
        [fromBounds.right + 8, midY + 6],
        [toBounds.left - textWidth - 8, midY - textHeight - 6],
        [toBounds.left - textWidth - 8, midY + 6],
        [Math.max(fromBounds.right, toBounds.right) + 8, midY - textHeight / 2],
        [Math.min(fromBounds.left, toBounds.left) - textWidth - 8, midY - textHeight / 2],
        [midX - textWidth / 2, outerMinTop - textHeight - 32],
        [midX - textWidth / 2, outerMaxBottom + 32],
      ] : []),
      [midX - textWidth / 2, midY - textHeight / 2],
    ];
    const [textX, textY] = candidates.find(([cx, cy]) => !overlapsObstacle(cx, cy) && !overlapsRoute(cx, cy))
      ?? candidates.find(([cx, cy]) => !overlapsObstacle(cx, cy))
      ?? candidates[0];
    elements.push(scene.text(textX, textY, caption, {
      size: 12,
      w: textWidth,
      family: CARD_DEFAULTS.fontFamily,
      lineHeight: 1.2,
      align: 'center',
      color: strokeColor,
    }));
  }
  const block = new PlacedBlock(elements, boundsFor(elements)).withBindingTarget(arrow);
  if (semanticId) block.withSemanticId({ kind: 'edge', id: semanticId, ...(label ? { title: label } : {}) });
  return block;
}

/** Bind all high-level C4 Scene helpers to one Draw Scene instance. */
export function createC4SceneHelpers(scene) {
  return Object.freeze({
    palette: C4_REFERENCE_PALETTE,
    person: options => c4Person(scene, options),
    store: options => c4Store(scene, options),
    component: options => c4Component(scene, options),
    external: options => c4External(scene, options),
    boundary: options => c4Boundary(scene, options),
    arrow: options => c4Arrow(scene, options),
  });
}
