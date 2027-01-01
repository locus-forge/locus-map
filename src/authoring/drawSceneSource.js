import { boundTextBox } from '@locus-forge/locus-draw/geometry';
import { drawArrowPoint, reversedDrawArrow } from '../adapter/drawArrow.js';
import { parseAndValidate } from '../contract/index.js';
import { parseAndValidateChain } from '../chain/index.js';
import { DRAW_SCENE_PROFILE } from '../contract/presentationProfile.js';
import { SEMANTIC_MAPPING_VERSION } from '../contract/documentVersions.js';
import { isValidDiagramType } from '../contract/diagramType.js';
import { deepFreeze, isReservedKey } from '../contract/safety.js';
import { validateNodeCoverage } from '../contract/adrs.js';
import { copyJson as copyBundleJson } from '../bundle/safety.js';
import { MapAuthoringError } from './mapAuthoring.js';
import { compileAuthorNodeAdrs, validateAuthorNodeAdrs } from './nodeAdrs.js';
import { allocateContainsEdgeId } from './sourceContainment.js';

const ROOT_KEYS = new Set([
  'schemaVersion',
  'profile',
  'diagramType',
  'overview',
  'id',
  'title',
  'question',
  'scene',
  'nodes',
  'relations',
  'areas',
  'bindings',
  'readingTree',
]);

const NODE_KEYS = new Set([
  'id',
  'label',
  'title',
  'parent',
  'details',
  'body',
  'detailsFormat',
  'bodyFormat',
  'kind',
  'status',
  'sources',
  'links',
  'technical',
  'coverage',
  'adrs',
  'elementIds',
  'anchorId',
]);

const AREA_KEYS = new Set([
  'id',
  'title',
  'label',
  'subtitle',
  'notes',
  'nodes',
  'nodeIds',
  'parent',
  'parentId',
  'style',
  'elementIds',
  'anchorId',
]);

const RELATION_KEYS = new Set([
  'id',
  'from',
  'to',
  'label',
  'title',
  'kind',
  'order',
  'messageKind',
  'status',
  'condition',
  'technology',
  'details',
  'body',
  'detailsFormat',
  'bodyFormat',
  'sources',
  'elementIds',
  'anchorId',
]);

const CONTAINER_SHAPES = new Set(['rectangle', 'diamond', 'ellipse']);
const LINEAR_SHAPES = new Set(['arrow', 'line']);
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;
const CYRILLIC_PATTERN = /\p{Script=Cyrillic}/u;

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const validId = value => typeof value === 'string' && ID_PATTERN.test(value) && !isReservedKey(value);
const fail = (code, path, message) => {
  throw new MapAuthoringError([{ code, path, message }]);
};

/** Strip `undefined`-valued own keys (and `customData: null`) so Excalidraw runtime/snapshot elements serialize cleanly. */
export function stripUndefinedFields(value) {
  if (!isRecord(value)) return value;
  const output = {};
  for (const [key, entry] of Object.entries(value)) {
    if (entry === undefined) continue;
    if (key === 'customData' && entry === null) continue;
    output[key] = entry;
  }
  return output;
}

/** Identify a Draw `Scene`-backed `.mjs` or JSON source (as opposed to a declarative schema-v1 card source). */
export function isDrawSceneSource(input) {
  return isRecord(input) && (Object.hasOwn(input, 'scene') || input.profile === DRAW_SCENE_PROFILE);
}

function extractElementIdsFromLiveTarget(value, path) {
  const ids = [];
  let anchorId;
  const collect = (item, itemPath) => {
    if (typeof item === 'string' && item.length > 0) {
      ids.push(item);
      return;
    }
    if (Array.isArray(item)) {
      if (!item.length) {
        fail('DRAW_SCENE_INVALID_BINDING', itemPath, 'Expected a non-empty array of elements, PlacedBlocks, or element IDs.');
      }
      item.forEach((entry, index) => collect(entry, `${itemPath}/${index}`));
      return;
    }
    if (isRecord(item) && Array.isArray(item.elements)) {
      if (!item.elements.length) {
        fail('DRAW_SCENE_INVALID_BINDING', itemPath, 'PlacedBlock must contain at least one element.');
      }
      for (const el of item.elements) {
        if (!isRecord(el) || typeof el.id !== 'string' || !el.id) {
          fail('DRAW_SCENE_INVALID_BINDING', itemPath, 'PlacedBlock elements must carry non-empty string element IDs.');
        }
        ids.push(el.id);
      }
      if (isRecord(item.bindingTarget) && typeof item.bindingTarget.id === 'string' && anchorId === undefined) {
        anchorId = item.bindingTarget.id;
      }
      return;
    }
    if (isRecord(item) && typeof item.id === 'string' && item.id) {
      ids.push(item.id);
      return;
    }
    fail('DRAW_SCENE_INVALID_BINDING', itemPath, 'Expected an element ID, Excalidraw element, PlacedBlock, or array of them.');
  };
  collect(value, path);
  return { elementIds: [...new Set(ids)], anchorId };
}

function extractAnchorId(value, path) {
  if (typeof value === 'string' && value.length > 0) return value;
  if (isRecord(value) && typeof value.id === 'string' && value.id) return value.id;
  if (isRecord(value) && isRecord(value.bindingTarget) && typeof value.bindingTarget.id === 'string' && value.bindingTarget.id) {
    return value.bindingTarget.id;
  }
  fail('DRAW_SCENE_INVALID_BINDING', path, 'Expected anchorId to be a non-empty element ID or Excalidraw element.');
}

function normalizeLiveItemBindings(list, listPath) {
  if (!Array.isArray(list)) return list;
  return list.map((entry, index) => {
    if (!isRecord(entry)) return entry;
    const itemPath = `${listPath}/${index}`;
    const hasBlock = Object.hasOwn(entry, 'block');
    const hasElements = Object.hasOwn(entry, 'elements');
    const hasAnchor = Object.hasOwn(entry, 'anchor');
    const hasLiveAnchorId = Object.hasOwn(entry, 'anchorId') && typeof entry.anchorId !== 'string';
    if (!hasBlock && !hasElements && !hasAnchor && !hasLiveAnchorId) return entry;

    const { block, elements, anchor, elementIds: existingIds, anchorId: existingAnchor, ...rest } = entry;
    if (hasAnchor && Object.hasOwn(entry, 'anchorId')) {
      fail('CONFLICTING_FIELDS', itemPath, 'Provide either anchor or anchorId, not both.');
    }
    const mergedIds = [];
    if (existingIds !== undefined) {
      mergedIds.push(...extractElementIdsFromLiveTarget(existingIds, `${itemPath}/elementIds`).elementIds);
    }
    let blockAnchor;
    if (hasBlock) {
      const extracted = extractElementIdsFromLiveTarget(block, `${itemPath}/block`);
      mergedIds.push(...extracted.elementIds);
      blockAnchor = extracted.anchorId;
    }
    let elementsAnchor;
    if (hasElements) {
      const extracted = extractElementIdsFromLiveTarget(elements, `${itemPath}/elements`);
      mergedIds.push(...extracted.elementIds);
      elementsAnchor = extracted.anchorId;
    }
    const resolvedAnchor = Object.hasOwn(entry, 'anchorId')
      ? extractAnchorId(existingAnchor, `${itemPath}/anchorId`)
      : hasAnchor
        ? extractAnchorId(anchor, `${itemPath}/anchor`)
        : blockAnchor ?? elementsAnchor;
    return {
      ...rest,
      ...(mergedIds.length ? { elementIds: [...new Set(mergedIds)] } : {}),
      ...(resolvedAnchor !== undefined ? { anchorId: resolvedAnchor } : {}),
    };
  });
}

function serializeSceneBinding(binding, path, { strict = true } = {}) {
  if (!isRecord(binding)) {
    if (!strict) return null;
    fail('DRAW_SCENE_INVALID_BINDING', path, 'Expected a SceneBinding object.');
  }
  const target = binding.target;
  if (!isRecord(target) || !['node', 'edge', 'area'].includes(target.kind) || typeof target.id !== 'string' || !target.id) {
    if (!strict) return null;
    fail('DRAW_SCENE_INVALID_BINDING', `${path}/target`, 'Binding target must specify kind ("node" | "edge" | "area") and id.');
  }
  let elementIds;
  if (Array.isArray(binding.elementIds) && binding.elementIds.length) {
    elementIds = strict
      ? extractElementIdsFromLiveTarget(binding.elementIds, `${path}/elementIds`).elementIds
      : [...new Set(binding.elementIds.map(item => (isRecord(item) ? String(item.id ?? '') : String(item))).filter(Boolean))];
  } else {
    if (!strict) return null;
    fail('DRAW_SCENE_INVALID_BINDING', `${path}/elementIds`, 'Binding requires a non-empty elementIds list.');
  }
  const anchorId = binding.anchorId !== undefined
    ? (strict ? extractAnchorId(binding.anchorId, `${path}/anchorId`) : (isRecord(binding.anchorId) ? String(binding.anchorId.id ?? '') : String(binding.anchorId)))
    : undefined;
  return {
    target: { kind: target.kind, id: target.id },
    ...(typeof binding.title === 'string' && binding.title.trim() ? { title: binding.title } : {}),
    elementIds,
    ...(anchorId ? { anchorId } : {}),
  };
}

/**
 * Convert a live Draw `Scene` export (with live `Scene`, `PlacedBlock`, and element
 * references) into a plain JSON-serializable source + extracted Draw bindings.
 * Runs inside the `.mjs` worker subprocess (or directly when testing in Node).
 */
export function prepareDrawSceneExport(rawSource, { blockMetaOf, blocksForElement } = {}) {
  if (!isDrawSceneSource(rawSource)) {
    return { source: rawSource, drawBindings: null };
  }
  const liveScene = rawSource.scene;
  let sceneObject;
  const autoBindings = [];
  const blockBindings = [];

  if (isRecord(liveScene) && (typeof liveScene.toSnapshot === 'function' || typeof liveScene.toObject === 'function')) {
    sceneObject = typeof liveScene.toSnapshot === 'function'
      ? liveScene.toSnapshot()
      : structuredClone(liveScene.toObject());
    if (typeof liveScene.getBindings === 'function') {
      for (const [index, binding] of (liveScene.getBindings() ?? []).entries()) {
        const serialized = serializeSceneBinding(binding, `/scene/bindings/${index}`, { strict: false });
        if (serialized) autoBindings.push(serialized);
      }
    }
    if (typeof blocksForElement === 'function' && typeof blockMetaOf === 'function' && Array.isArray(liveScene.elements)) {
      const seenBlocks = new Set();
      for (const element of liveScene.elements) {
        for (const block of blocksForElement(element) ?? []) {
          if (seenBlocks.has(block)) continue;
          seenBlocks.add(block);
          const meta = blockMetaOf(block);
          if (!isRecord(meta) || !['node', 'edge', 'area'].includes(meta.kind) || typeof meta.id !== 'string' || !meta.id) {
            fail(
              'DRAW_SCENE_INVALID_BINDING',
              '/scene/blockBindings',
              'PlacedBlock.withSemanticId requires { kind: "node" | "edge" | "area", id: string, title?: string }.',
            );
          }
          const elementIds = Array.isArray(block.elements)
            ? block.elements.filter(el => isRecord(el) && typeof el.id === 'string' && el.id).map(el => el.id)
            : [];
          if (!elementIds.length) continue;
          blockBindings.push({
            target: { kind: meta.kind, id: meta.id },
            ...(typeof meta.title === 'string' && meta.title.trim() ? { title: meta.title } : {}),
            elementIds: [...new Set(elementIds)],
            ...(isRecord(block.bindingTarget) && typeof block.bindingTarget.id === 'string'
              ? { anchorId: block.bindingTarget.id } : {}),
          });
        }
      }
    }
  } else {
    sceneObject = liveScene;
  }

  const normalized = {
    ...rawSource,
    scene: sceneObject,
    ...(rawSource.nodes !== undefined ? { nodes: normalizeLiveItemBindings(rawSource.nodes, '/nodes') } : {}),
    ...(rawSource.relations !== undefined ? { relations: normalizeLiveItemBindings(rawSource.relations, '/relations') } : {}),
    ...(rawSource.areas !== undefined ? { areas: normalizeLiveItemBindings(rawSource.areas, '/areas') } : {}),
    ...(Array.isArray(rawSource.bindings)
      ? { bindings: rawSource.bindings.map((binding, index) => serializeSceneBinding(binding, `/bindings/${index}`, { strict: true })) }
      : {}),
  };

  return {
    source: normalized,
    drawBindings: { autoBindings, blockBindings },
  };
}

function validateBindingsList(list, path, report) {
  if (!Array.isArray(list)) {
    report('INVALID_TYPE', path, 'Expected an array of scene bindings.');
    return;
  }
  for (const [index, entry] of list.entries()) {
    const itemPath = `${path}/${index}`;
    if (!isRecord(entry)) {
      report('INVALID_TYPE', itemPath, 'Expected a SceneBinding object.');
      continue;
    }
    if (!isRecord(entry.target) || !['node', 'edge', 'area'].includes(entry.target.kind) || !validId(entry.target.id)) {
      report('DRAW_SCENE_INVALID_BINDING', `${itemPath}/target`, 'Binding target requires kind ("node" | "edge" | "area") and a valid ID.');
    }
    if (!Array.isArray(entry.elementIds) || !entry.elementIds.length || entry.elementIds.some(id => typeof id !== 'string' || !id)) {
      report('DRAW_SCENE_INVALID_BINDING', `${itemPath}/elementIds`, 'Binding requires a non-empty array of string element IDs.');
    }
    if (entry.anchorId !== undefined && (typeof entry.anchorId !== 'string' || !entry.anchorId)) {
      report('DRAW_SCENE_INVALID_BINDING', `${itemPath}/anchorId`, 'Binding anchorId must be a non-empty string.');
    }
  }
}

function checkTextAliasConflicts(entry, path, report) {
  if (Object.hasOwn(entry, 'label') && Object.hasOwn(entry, 'title') && entry.label !== entry.title) {
    report('CONFLICTING_FIELDS', path, 'Provide either label or title, not two different values.');
  }
  if (Object.hasOwn(entry, 'details') && Object.hasOwn(entry, 'body') && entry.details !== entry.body) {
    report('CONFLICTING_FIELDS', path, 'Provide either details or body, not two different values.');
  }
  if (Object.hasOwn(entry, 'detailsFormat') && Object.hasOwn(entry, 'bodyFormat') && entry.detailsFormat !== entry.bodyFormat) {
    report('CONFLICTING_FIELDS', path, 'Provide either detailsFormat or bodyFormat, not two different values.');
  }
}

export function validateDrawSceneSource(input, drawBindings = null) {
  if (!isRecord(input)) fail('INVALID_TYPE', '/', 'Expected a Draw Scene source object.');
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
    if (!ROOT_KEYS.has(key)) report('UNKNOWN_FIELD', `/${key}`, `Field "${key}" is not supported by draw-scene-v1.`);
  }
  if (Object.hasOwn(copy, 'schemaVersion') && copy.schemaVersion !== 1) {
    report('UNSUPPORTED_VERSION', '/schemaVersion', 'Only schemaVersion 1 is supported.');
  }
  if (Object.hasOwn(copy, 'profile') && copy.profile !== DRAW_SCENE_PROFILE) {
    report('INVALID_VALUE', '/profile', `Draw Scene sources use profile "${DRAW_SCENE_PROFILE}".`);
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
  if (typeof copy.title !== 'string' || !copy.title.trim() || copy.title.length > 256) {
    report('INVALID_TEXT', '/title', 'Expected a non-empty diagram title of at most 256 characters.');
  }
  if (Object.hasOwn(copy, 'question') && (typeof copy.question !== 'string' || !copy.question.trim())) {
    report('INVALID_TEXT', '/question', 'Expected a non-empty question string.');
  }
  if (!isRecord(copy.scene) || copy.scene.type !== 'excalidraw' || copy.scene.version !== 2 || !Array.isArray(copy.scene.elements)) {
    report('INVALID_SCENE', '/scene', 'Expected a Draw Scene instance or an Excalidraw version 2 scene object with elements.');
  }
  if (Object.hasOwn(copy, 'nodes')) {
    if (!Array.isArray(copy.nodes)) report('INVALID_TYPE', '/nodes', 'Expected an array of semantic node declarations.');
    else {
      for (const [index, node] of copy.nodes.entries()) {
        const path = `/nodes/${index}`;
        if (!isRecord(node)) { report('INVALID_TYPE', path, 'Expected a node declaration object.'); continue; }
        for (const key of Object.keys(node)) {
          if (!NODE_KEYS.has(key)) report('UNKNOWN_FIELD', `${path}/${key}`, `Unknown node field "${key}".`);
        }
        if (!validId(node.id)) report('INVALID_ID', `${path}/id`, 'Expected a valid semantic node ID.');
        if (Object.hasOwn(node, 'parent') && !validId(node.parent)) {
          report('INVALID_ID', `${path}/parent`, 'Expected a valid parent node or area ID.');
        }
        checkTextAliasConflicts(node, path, report);
        if (Object.hasOwn(node, 'elementIds')) {
          if (!Array.isArray(node.elementIds) || !node.elementIds.length || node.elementIds.some(id => typeof id !== 'string' || !id)) {
            report('DRAW_SCENE_INVALID_BINDING', `${path}/elementIds`, 'elementIds must be a non-empty array of scene element IDs.');
          }
        }
        if (Object.hasOwn(node, 'anchorId') && (typeof node.anchorId !== 'string' || !node.anchorId)) {
          report('DRAW_SCENE_INVALID_BINDING', `${path}/anchorId`, 'anchorId must be a non-empty scene element ID.');
        }
        if (Object.hasOwn(node, 'coverage')) {
          for (const diagnostic of validateNodeCoverage(node.coverage, `${path}/coverage`)) {
            report(diagnostic.code, diagnostic.path, diagnostic.message);
          }
        }
        if (Object.hasOwn(node, 'adrs')) {
          for (const diagnostic of validateAuthorNodeAdrs(node.adrs, `${path}/adrs`)) {
            report(diagnostic.code, diagnostic.path, diagnostic.message);
          }
        }
      }
    }
  }
  if (Object.hasOwn(copy, 'relations')) {
    if (!Array.isArray(copy.relations)) report('INVALID_TYPE', '/relations', 'Expected an array of relation declarations.');
    else {
      for (const [index, rel] of copy.relations.entries()) {
        const path = `/relations/${index}`;
        if (!isRecord(rel)) { report('INVALID_TYPE', path, 'Expected a relation declaration object.'); continue; }
        for (const key of Object.keys(rel)) {
          if (!RELATION_KEYS.has(key)) report('UNKNOWN_FIELD', `${path}/${key}`, `Unknown relation field "${key}".`);
        }
        if (!validId(rel.id)) report('INVALID_ID', `${path}/id`, 'Expected a valid relation ID.');
        if (!validId(rel.from)) report('INVALID_ID', `${path}/from`, 'Expected a valid source node ID.');
        if (!validId(rel.to)) report('INVALID_ID', `${path}/to`, 'Expected a valid target node ID.');
        checkTextAliasConflicts(rel, path, report);
        if (Object.hasOwn(rel, 'elementIds')) {
          if (!Array.isArray(rel.elementIds) || !rel.elementIds.length || rel.elementIds.some(id => typeof id !== 'string' || !id)) {
            report('DRAW_SCENE_INVALID_BINDING', `${path}/elementIds`, 'elementIds must be a non-empty array of scene element IDs.');
          }
        }
        if (Object.hasOwn(rel, 'anchorId') && (typeof rel.anchorId !== 'string' || !rel.anchorId)) {
          report('DRAW_SCENE_INVALID_BINDING', `${path}/anchorId`, 'anchorId must be a non-empty scene element ID.');
        }
      }
    }
  }
  if (Object.hasOwn(copy, 'areas')) {
    if (!Array.isArray(copy.areas) || copy.areas.length < 1 || copy.areas.length > 64) {
      report('INVALID_AREAS', '/areas', 'Declare 1–64 container areas.');
    } else {
      for (const [index, area] of copy.areas.entries()) {
        const path = `/areas/${index}`;
        if (!isRecord(area)) { report('INVALID_TYPE', path, 'Expected an area declaration object.'); continue; }
        for (const key of Object.keys(area)) {
          if (!AREA_KEYS.has(key)) report('UNKNOWN_FIELD', `${path}/${key}`, `Unknown area field "${key}".`);
        }
        if (!validId(area.id)) report('INVALID_ID', `${path}/id`, 'Expected a valid area ID.');
        checkTextAliasConflicts(area, path, report);
        if (Object.hasOwn(area, 'parent') && Object.hasOwn(area, 'parentId') && area.parent !== area.parentId) {
          report('CONFLICTING_FIELDS', path, 'Provide either parent or parentId, not two different values.');
        }
        const parentRef = Object.hasOwn(area, 'parent') ? area.parent : area.parentId;
        if (parentRef !== undefined && !validId(parentRef)) {
          report('INVALID_ID', `${path}/${Object.hasOwn(area, 'parent') ? 'parent' : 'parentId'}`, 'Expected a valid parent area ID.');
        }
        if (Object.hasOwn(area, 'nodes') && Object.hasOwn(area, 'nodeIds')) {
          const same = Array.isArray(area.nodes) && Array.isArray(area.nodeIds)
            && area.nodes.length === area.nodeIds.length
            && area.nodes.every((id, idx) => id === area.nodeIds[idx]);
          if (!same) report('CONFLICTING_FIELDS', path, 'Provide either nodes or nodeIds, not two different lists.');
        }
        const members = Object.hasOwn(area, 'nodes') ? area.nodes : area.nodeIds;
        const membersField = Object.hasOwn(area, 'nodes') ? 'nodes' : 'nodeIds';
        if (members !== undefined) {
          if (!Array.isArray(members) || members.some(id => !validId(id))) {
            report('INVALID_AREA_MEMBERS', `${path}/${membersField}`, 'Area members must be an array of valid node IDs.');
          }
        }
        if (Object.hasOwn(area, 'elementIds')) {
          if (!Array.isArray(area.elementIds) || !area.elementIds.length || area.elementIds.some(id => typeof id !== 'string' || !id)) {
            report('DRAW_SCENE_INVALID_BINDING', `${path}/elementIds`, 'elementIds must be a non-empty array of scene element IDs.');
          }
        }
        if (Object.hasOwn(area, 'anchorId') && (typeof area.anchorId !== 'string' || !area.anchorId)) {
          report('DRAW_SCENE_INVALID_BINDING', `${path}/anchorId`, 'anchorId must be a non-empty scene element ID.');
        }
      }
    }
  }
  if (Object.hasOwn(copy, 'bindings')) validateBindingsList(copy.bindings, '/bindings', report);
  if (Object.hasOwn(copy, 'readingTree')) {
    if (!isRecord(copy.readingTree)
      || Object.keys(copy.readingTree).some(key => key !== 'rootId' && key !== 'edgeIds')
      || typeof copy.readingTree.rootId !== 'string'
      || !copy.readingTree.rootId.trim()
      || !Array.isArray(copy.readingTree.edgeIds)
      || copy.readingTree.edgeIds.some(id => typeof id !== 'string' || !id)) {
      report('INVALID_READING_TREE', '/readingTree', 'Expected readingTree with only non-empty string rootId and string array edgeIds.');
    }
  }
  // Note: passive `drawBindings.autoBindings` (from Draw layout helpers like `indentedTree`
  // whose automatic IDs may contain `/`) are filtered safely during compilation rather than
  // rejected up front; explicit `blockBindings` from `withSemanticId` are strictly validated.
  if (drawBindings?.blockBindings?.length) validateBindingsList(drawBindings.blockBindings, '/scene/blockBindings', report);

  if (diagnostics.length) throw new MapAuthoringError(diagnostics);
  return deepFreeze(copy);
}

function chooseAnchorId(kind, elementIds, explicitAnchorId, elementsById) {
  if (explicitAnchorId && elementIds.includes(explicitAnchorId)) return explicitAnchorId;
  if (kind === 'edge') {
    const linear = elementIds.find(id => LINEAR_SHAPES.has(elementsById.get(id)?.type));
    return linear ?? elementIds[0];
  }
  let bestShapeId = null;
  let bestArea = -1;
  for (const id of elementIds) {
    const element = elementsById.get(id);
    if (!element || !CONTAINER_SHAPES.has(element.type)) continue;
    const area = Math.max(0, Number(element.width) || 0) * Math.max(0, Number(element.height) || 0);
    if (area > bestArea) {
      bestArea = area;
      bestShapeId = id;
    }
  }
  return bestShapeId ?? elementIds[0];
}

function chooseEdgeLabelId(elementIds, anchorId, elementsById) {
  const texts = elementIds.filter(id => id !== anchorId && elementsById.get(id)?.type === 'text');
  return texts.length === 1 ? texts[0] : null;
}

// Materialize native Excalidraw links only on the new scene. The author owns
// the route, text and semantic direction, including any existing port choices.
function bindDrawArrows(edges, bindings, elementsById) {
  const nodes = new Map(), relations = new Map();
  for (const binding of bindings) {
    if (binding.kind === 'node') nodes.set(binding.id, binding);
    else if (binding.kind === 'edge') relations.set(binding.id, binding);
  }
  for (const [index, edge] of edges.entries()) {
    const binding = relations.get(edge.id);
    if (!binding) continue;
    const arrow = elementsById.get(binding.anchorId);
    if (!arrow || arrow.type !== 'arrow') continue;
    const reject = message => fail('DRAW_SCENE_INVALID_BINDING', `/relations/${index}`, message);
    const start = elementsById.get(nodes.get(edge.from).anchorId);
    const end = elementsById.get(nodes.get(edge.to).anchorId);
    if (CONTAINER_SHAPES.has(start.type) && CONTAINER_SHAPES.has(end.type)
      && reversedDrawArrow(arrow, start, end)) reject('The drawn arrow points against the declared relation.');
    for (const [field, id] of [['startBinding', edge.from], ['endBinding', edge.to]]) {
      const card = elementsById.get(nodes.get(id).anchorId);
      if (!CONTAINER_SHAPES.has(card.type)) continue;
      if (arrow[field] != null && (!isRecord(arrow[field]) || arrow[field].elementId !== card.id)) {
        reject(`${field} must point to the card for "${id}".`);
      }
      if (arrow[field] == null) {
        const fixedPoint = drawArrowPoint(arrow, field, card);
        if (!fixedPoint) reject(`Cannot compute native ${field} for "${id}".`);
        arrow[field] = { elementId: card.id, fixedPoint, mode: 'inside' };
      }
      card.boundElements ??= [];
      if (!Array.isArray(card.boundElements)) reject('Invalid card bindings.');
      if (!card.boundElements.some(item => item?.type === 'arrow' && item.id === arrow.id)) {
        card.boundElements.push({ type: 'arrow', id: arrow.id });
      }
    }
    const label = elementsById.get(binding.labelId);
    if (!label) continue;
    if (label.containerId != null && label.containerId !== arrow.id) reject('The caption already belongs to another element.');
    arrow.boundElements ??= [];
    if (!Array.isArray(arrow.boundElements) || arrow.boundElements.some(item => item?.type !== 'text' || item.id !== label.id)) {
      reject('The arrow already has a different binding.');
    }
    arrow.boundElements = [{ type: 'text', id: label.id }];
    label.containerId = arrow.id;
    label.autoResize = true;
    label.textAlign = 'center';
    label.verticalAlign = 'middle';
    const box = boundTextBox(label, arrow);
    if (box) Object.assign(label, box);
  }
}

function parseElementSemanticTag(rawTag, elementPath, report) {
  if (typeof rawTag === 'string') {
    if (!validId(rawTag)) {
      report('DRAW_SCENE_INVALID_BINDING', elementPath, `Invalid customData.locusSemanticId "${rawTag}".`);
      return null;
    }
    return { kind: 'node', id: rawTag, anchor: false };
  }
  if (!isRecord(rawTag)) {
    report('DRAW_SCENE_INVALID_BINDING', elementPath, 'customData.locusSemanticId must be a string ID or { kind?, id, anchor?, title? }.');
    return null;
  }
  const kind = rawTag.kind ?? 'node';
  if (!['node', 'edge', 'area'].includes(kind) || !validId(rawTag.id)) {
    report('DRAW_SCENE_INVALID_BINDING', elementPath, 'customData.locusSemanticId requires kind ("node" | "edge" | "area") and a valid ID.');
    return null;
  }
  return {
    kind,
    id: rawTag.id,
    anchor: rawTag.anchor === true,
    ...(typeof rawTag.title === 'string' && rawTag.title.trim() ? { title: rawTag.title.trim() } : {}),
  };
}

function detectRussianText(source, nodes) {
  if (CYRILLIC_PATTERN.test(source.title) || (source.question && CYRILLIC_PATTERN.test(source.question))) {
    return true;
  }
  return nodes.some(node => CYRILLIC_PATTERN.test(node.label));
}

/**
 * Compile a Draw `Scene` source + semantic inventory into a canonical `locus-map`
 * model (v2), view chain (v3), and metadata-stamped Excalidraw scene ready for
 * official browser restore, PNG rendering, and `.locus-map.json` publication.
 */
export function compileDrawSceneSource(input, drawBindings = null, { validated = false, bindArrows = true } = {}) {
  const source = validated ? input : validateDrawSceneSource(input, drawBindings);
  const diagnostics = [];
  const report = (code, path, message) => diagnostics.push({ code, path, message });

  const sceneElements = source.scene.elements.map(raw => {
    const cleaned = stripUndefinedFields(structuredClone(raw));
    if (cleaned?.type === 'arrow' && !Object.hasOwn(cleaned, 'elbowed')) {
      cleaned.elbowed = false;
    }
    return cleaned;
  });
  const elementsById = new Map();
  const customTagBindings = new Map();

  for (const [index, element] of sceneElements.entries()) {
    const path = `/scene/elements/${index}`;
    if (!isRecord(element) || typeof element.id !== 'string' || !element.id) {
      report('INVALID_ELEMENT', path, 'Every scene element must be an object with a string id.');
      continue;
    }
    if (elementsById.has(element.id)) {
      report('DUPLICATE_ELEMENT_ID', path, `Duplicate scene element id "${element.id}".`);
      continue;
    }
    elementsById.set(element.id, element);
    if (element.type === 'frame' || (element.frameId !== undefined && element.frameId !== null)) {
      report('FRAME_CHANGED', path, 'Saved Locus Map scenes cannot contain Excalidraw frames or frame membership.');
    }
    if (element.link !== undefined && element.link !== null) {
      report('UNSAFE_NAVIGATION', path, 'Scene links are unsupported; use validated evidence links in the inspector.');
    }
    if (element.type === 'image') {
      report('UNSUPPORTED_SCENE_ASSETS', path, 'Embedded scene images are not supported in portable .locus-map.json scenes; attach figures via inline materials instead.');
    }
    if (isRecord(element.customData) && Object.hasOwn(element.customData, 'locusMap')) {
      report('DRAW_SCENE_INVALID_BINDING', `${path}/customData/locusMap`, 'Pre-existing customData.locusMap is reserved for compiled bundles; use withSemanticId, customData.locusSemanticId, or node bindings.');
    }
    if (element.isDeleted) continue;
    if (isRecord(element.customData) && Object.hasOwn(element.customData, 'locusSemanticId')) {
      const parsed = parseElementSemanticTag(element.customData.locusSemanticId, `${path}/customData/locusSemanticId`, report);
      if (parsed) {
        const key = `${parsed.kind}:${parsed.id}`;
        const existing = customTagBindings.get(key) ?? {
          target: { kind: parsed.kind, id: parsed.id },
          elementIds: [],
          anchorId: undefined,
          title: undefined,
        };
        existing.elementIds.push(element.id);
        if (parsed.anchor) {
          if (existing.anchorId !== undefined && existing.anchorId !== element.id) {
            report('DRAW_SCENE_INVALID_BINDING', `${path}/customData/locusSemanticId`, `Conflicting anchor elements for "${key}".`);
          } else {
            existing.anchorId = element.id;
          }
        }
        if (parsed.title && existing.title === undefined) existing.title = parsed.title;
        customTagBindings.set(key, existing);
      }
      const { locusSemanticId: _removed, ...restCustomData } = element.customData;
      if (Object.keys(restCustomData).length) element.customData = restCustomData;
      else delete element.customData;
    }
  }

  if (diagnostics.length) throw new MapAuthoringError(diagnostics);

  const hasExplicitNodes = Object.hasOwn(source, 'nodes');
  const hasExplicitAreas = Object.hasOwn(source, 'areas');
  const declaredNodesRaw = hasExplicitNodes ? source.nodes : null;
  const declaredRelationsRaw = source.relations ?? [];
  const declaredAreasRaw = hasExplicitAreas ? source.areas : [];
  const declaredAreaIds = new Set(declaredAreasRaw.map(area => area.id));

  // Passive bindings (from Draw helpers & undeclared area bindings) never trigger unknown-binding
  // errors when unused; explicit bindings are strictly checked against declared inventories.
  const passiveMap = new Map();
  const explicitMap = new Map();

  const addPassive = (kind, id, binding) => {
    if (!validId(id)) return;
    const validIds = [...new Set(binding.elementIds)].filter(elId => elementsById.has(elId) && !elementsById.get(elId).isDeleted);
    if (!validIds.length) return;
    const key = `${kind}:${id}`;
    if (!passiveMap.has(key)) {
      passiveMap.set(key, {
        target: { kind, id },
        title: binding.title,
        elementIds: validIds,
        anchorId: binding.anchorId,
      });
    }
  };

  const recordExplicit = (binding, location) => {
    const validIds = [...new Set(binding.elementIds)].filter(id => {
      const el = elementsById.get(id);
      return el && !el.isDeleted;
    });
    if (!validIds.length || binding.elementIds.some(id => !elementsById.has(id) || elementsById.get(id).isDeleted)) {
      report('DRAW_SCENE_STALE_BINDING', location, `Binding "${binding.target.kind}:${binding.target.id}" references missing or deleted scene elements.`);
      return;
    }
    if (binding.target.kind === 'area' && !hasExplicitAreas) {
      // Visual area bindings (e.g. from bindingsFromC4 or calloutRail) stay passive when
      // no areas[] list is declared so they can satisfy a declared node ID without failing.
      addPassive('node', binding.target.id, binding);
      return;
    }
    const kind = binding.target.kind;
    const key = `${kind}:${binding.target.id}`;
    const prior = explicitMap.get(key);
    if (prior?.anchorId && binding.anchorId && prior.anchorId !== binding.anchorId) {
      report('DRAW_SCENE_INVALID_BINDING', location, `Conflicting anchor elements for "${key}".`);
      return;
    }
    explicitMap.set(key, {
      target: { kind, id: binding.target.id },
      title: binding.title ?? prior?.title,
      elementIds: prior ? [...new Set([...prior.elementIds, ...validIds])] : validIds,
      anchorId: binding.anchorId ?? prior?.anchorId,
    });
  };

  for (const binding of drawBindings?.autoBindings ?? []) {
    if (binding.target.kind === 'area') {
      addPassive('area', binding.target.id, binding);
      if (!declaredAreaIds.has(binding.target.id)) {
        addPassive('node', binding.target.id, binding);
      }
    } else {
      addPassive(binding.target.kind, binding.target.id, binding);
    }
  }
  for (const [index, binding] of (drawBindings?.blockBindings ?? []).entries()) {
    recordExplicit(binding, `/scene/blockBindings/${index}`);
  }
  for (const binding of customTagBindings.values()) {
    recordExplicit(binding, '/scene/elements/customData/locusSemanticId');
  }
  for (const [index, binding] of (source.bindings ?? []).entries()) {
    recordExplicit(binding, `/bindings/${index}`);
  }

  if (diagnostics.length) throw new MapAuthoringError(diagnostics);

  // Build effective node inventory. When `nodes` is omitted, combine explicit node
  // bindings with passive node bindings per `(kind, id)` so an explicit edge never
  // hides passive nodes.
  const declaredNodes = declaredNodesRaw ?? (() => {
    const inferred = [];
    const seen = new Set();
    const explicitNodes = [...explicitMap.values()].filter(item => item.target.kind === 'node');
    const passiveNodes = [...passiveMap.values()].filter(item => item.target.kind === 'node');
    const candidates = explicitNodes.length
      ? [...explicitNodes, ...passiveNodes.filter(item => !explicitMap.has(`node:${item.target.id}`))]
      : passiveNodes;
    for (const item of candidates) {
      if (seen.has(item.target.id)) continue;
      seen.add(item.target.id);
      inferred.push({ id: item.target.id, label: item.title || item.target.id });
    }
    return inferred;
  })();

  if (!declaredNodes.length) {
    fail('DRAW_SCENE_NO_NODES', '/nodes', 'A Draw Scene map requires at least one bound semantic node (declare nodes or tag blocks with withSemanticId / customData.locusSemanticId).');
  }

  const declaredNodeIds = new Set(declaredNodes.map(node => node.id));
  const declaredRelationIds = new Set(declaredRelationsRaw.map(rel => rel.id));

  // Catch typos in explicit bindings against the effective inventory.
  for (const [key, binding] of explicitMap) {
    if (binding.target.kind === 'node' && hasExplicitNodes && !declaredNodeIds.has(binding.target.id)) {
      report('DRAW_SCENE_UNKNOWN_BINDING', '/bindings', `Explicit scene binding "${key}" does not match any declared node.`);
    }
    if (binding.target.kind === 'edge' && !declaredRelationIds.has(binding.target.id)) {
      report('DRAW_SCENE_UNKNOWN_BINDING', '/bindings', `Explicit scene binding "${key}" does not match any declared relation.`);
    }
    if (binding.target.kind === 'area' && !declaredAreaIds.has(binding.target.id)) {
      report('DRAW_SCENE_UNKNOWN_BINDING', '/bindings', `Explicit scene binding "${key}" does not match any declared area.`);
    }
  }

  const resolvedBindings = [];
  const elementOwner = new Map();

  const resolveItemBinding = (kind, item, itemPath) => {
    const key = `${kind}:${item.id}`;
    const explicit = explicitMap.get(key);
    const passive = passiveMap.get(key);
    let elementIds;
    let anchorId;
    let title;
    if (Array.isArray(item.elementIds) && item.elementIds.length) {
      const missing = item.elementIds.filter(id => !elementsById.has(id) || elementsById.get(id).isDeleted);
      if (missing.length) {
        report('DRAW_SCENE_STALE_BINDING', `${itemPath}/elementIds`, `Missing or deleted scene element(s): ${missing.join(', ')}.`);
        return null;
      }
      const inlineIds = [...new Set(item.elementIds)];
      if (explicit && !inlineIds.some(id => explicit.elementIds.includes(id))) {
        report('DRAW_SCENE_INVALID_BINDING', itemPath, `Conflicting bindings for "${key}": inline elementIds/block do not overlap with explicit scene binding.`);
        return null;
      }
      elementIds = explicit ? [...new Set([...explicit.elementIds, ...inlineIds])] : inlineIds;
      if (item.anchorId && explicit?.anchorId && item.anchorId !== explicit.anchorId) {
        report('DRAW_SCENE_INVALID_BINDING', `${itemPath}/anchorId`, `Conflicting anchor elements for "${key}".`);
        return null;
      }
      anchorId = item.anchorId ?? explicit?.anchorId;
      title = explicit?.title ?? passive?.title;
    } else {
      const matched = explicit ?? passive;
      if (!matched) {
        const unboundCode = kind === 'node'
          ? 'DRAW_SCENE_UNBOUND_NODE'
          : kind === 'area'
            ? 'DRAW_SCENE_UNBOUND_AREA'
            : 'DRAW_SCENE_UNBOUND_RELATION';
        const noun = kind === 'node' ? 'Node' : kind === 'area' ? 'Area' : 'Relation';
        report(
          unboundCode,
          itemPath,
          `${noun} "${item.id}" is not bound to any scene element. Bind it with PlacedBlock.withSemanticId, customData.locusSemanticId, bindings, or block/elements/elementIds.`,
        );
        return null;
      }
      elementIds = matched.elementIds;
      anchorId = item.anchorId ?? matched.anchorId;
      title = matched.title;
    }
    if (anchorId !== undefined && !elementIds.includes(anchorId)) {
      report('DRAW_SCENE_INVALID_BINDING', `${itemPath}/anchorId`, `Anchor element "${anchorId}" must be one of the bound elements for "${item.id}".`);
      return null;
    }
    for (const elementId of elementIds) {
      const previous = elementOwner.get(elementId);
      if (previous && previous !== key) {
        report(
          'DRAW_SCENE_OVERLAPPING_BINDING',
          itemPath,
          `Scene element "${elementId}" is bound to both "${previous}" and "${key}".`,
        );
      } else {
        elementOwner.set(elementId, key);
      }
    }
    const chosenAnchor = chooseAnchorId(kind, elementIds, anchorId, elementsById);
    if (kind === 'area' && !CONTAINER_SHAPES.has(elementsById.get(chosenAnchor)?.type)) {
      report('DRAW_SCENE_INVALID_BINDING', itemPath, `Area "${item.id}" requires a container shape (rectangle, diamond, or ellipse) as its boundary anchor.`);
      return null;
    }
    const labelId = kind !== 'edge' ? null : drawBindings?.plantuml
      ? elementIds.find(id => id.endsWith('/caption'))
      : chooseEdgeLabelId(elementIds, chosenAnchor, elementsById);
    const resolved = { kind, id: item.id, elementIds, anchorId: chosenAnchor, labelId, title };
    resolvedBindings.push(resolved);
    return resolved;
  };

  const rawModelNodes = declaredNodes.map((node, index) => {
    const path = `/nodes/${index}`;
    const binding = resolveItemBinding('node', node, path);
    const label = node.label ?? node.title ?? binding?.title;
    if (typeof label !== 'string' || !label.trim()) {
      report('REQUIRED_FIELD', `${path}/label`, `Node "${node.id}" requires a non-empty label or title.`);
    }
    const body = node.details ?? node.body ?? '';
    const bodyFormat = node.detailsFormat ?? node.bodyFormat;
    return {
      id: node.id,
      label: typeof label === 'string' ? label : node.id,
      body,
      ...(bodyFormat !== undefined ? { bodyFormat } : {}),
      kind: node.kind ?? 'component',
      status: node.status ?? 'current',
      evidence: [],
      ...(node.sources !== undefined ? { sources: node.sources } : {}),
      ...(node.links !== undefined ? { links: node.links } : {}),
      ...(node.technical !== undefined ? { technical: node.technical } : {}),
      ...(node.coverage !== undefined ? { coverage: node.coverage } : {}),
      ...(node.adrs !== undefined ? { adrs: compileAuthorNodeAdrs(node.adrs, `${path}/adrs`) } : {}),
    };
  });

  const parentAddedAreaMembers = new Map();
  const nodeParentEdges = [];
  declaredNodes.forEach((node, index) => {
    if (!Object.hasOwn(node, 'parent')) return;
    const path = `/nodes/${index}/parent`;
    if (declaredAreaIds.has(node.parent)) {
      const list = parentAddedAreaMembers.get(node.parent) ?? [];
      list.push(node.id);
      parentAddedAreaMembers.set(node.parent, list);
      return;
    }
    if (declaredNodeIds.has(node.parent)) {
      if (node.parent === node.id) {
        report('INVALID_CONTAINMENT', path, `Node "${node.id}" cannot contain itself.`);
        return;
      }
      nodeParentEdges.push({
        childId: node.id,
        parentId: node.parent,
        status: node.status ?? 'current',
      });
      return;
    }
    report('BROKEN_REFERENCE', path, `Parent "${node.parent}" must reference a declared node or area.`);
  });

  const compiledAreas = declaredAreasRaw.map((area, index) => {
    const path = `/areas/${index}`;
    if (area.id === source.id || declaredNodeIds.has(area.id) || declaredRelationIds.has(area.id)) {
      report('DUPLICATE_ID', `${path}/id`, `Area ID "${area.id}" collides with the diagram, a node, or a relation ID.`);
    }
    const binding = resolveItemBinding('area', area, path);
    const title = area.title ?? area.label ?? binding?.title;
    if (typeof title !== 'string' || !title.trim()) {
      report('REQUIRED_FIELD', `${path}/title`, `Area "${area.id}" requires a non-empty title or label.`);
    }
    const declaredMembers = Object.hasOwn(area, 'nodes') ? area.nodes : (area.nodeIds ?? []);
    const extraMembers = parentAddedAreaMembers.get(area.id) ?? [];
    const mergedMembers = [...declaredMembers];
    for (const memberId of extraMembers) {
      if (!mergedMembers.includes(memberId)) mergedMembers.push(memberId);
    }
    const parentId = Object.hasOwn(area, 'parent') ? area.parent : area.parentId;
    return {
      id: area.id,
      title: typeof title === 'string' ? title : area.id,
      ...(area.subtitle !== undefined ? { subtitle: area.subtitle } : {}),
      ...(area.notes !== undefined ? { notes: area.notes } : {}),
      nodeIds: mergedMembers,
      ...(parentId !== undefined ? { parentId } : {}),
      ...(area.style !== undefined ? { style: area.style } : {}),
    };
  });

  const isRussian = detectRussianText(source, rawModelNodes);
  const modelNodes = isRussian
    ? rawModelNodes.map(node => (
      node.technical?.language !== undefined
        ? node
        : { ...node, technical: { ...(node.technical ?? {}), language: 'ru' } }
    ))
    : rawModelNodes;

  const explicitContainsPairs = new Set();
  const modelEdges = declaredRelationsRaw.map((rel, index) => {
    const path = `/relations/${index}`;
    const hasRelationBinding = (Array.isArray(rel.elementIds) && rel.elementIds.length > 0)
      || explicitMap.has(`edge:${rel.id}`)
      || passiveMap.has(`edge:${rel.id}`);
    const binding = (rel.kind === 'contains' && !hasRelationBinding)
      ? null
      : resolveItemBinding('edge', rel, path);
    if (rel.kind === 'contains') {
      if (rel.from === rel.to) {
        report('INVALID_CONTAINMENT', `${path}/to`, `Node "${rel.to}" cannot contain itself.`);
      }
      explicitContainsPairs.add(`${rel.from}\u0000${rel.to}`);
    }
    const label = rel.label ?? rel.title ?? binding?.title ?? (rel.kind === 'contains' ? 'contains' : `${rel.from} → ${rel.to}`);
    const body = rel.details ?? rel.body;
    const bodyFormat = rel.detailsFormat ?? rel.bodyFormat;
    return {
      id: rel.id,
      from: rel.from,
      to: rel.to,
      label,
      kind: rel.kind ?? 'flow',
      ...(rel.order !== undefined ? { order: rel.order } : {}),
      ...(rel.messageKind !== undefined ? { messageKind: rel.messageKind } : {}),
      status: rel.status ?? 'current',
      evidence: [],
      ...(rel.condition !== undefined ? { condition: rel.condition } : {}),
      ...(rel.technology !== undefined ? { technology: rel.technology } : {}),
      ...(body !== undefined ? { body } : {}),
      ...(bodyFormat !== undefined ? { bodyFormat } : {}),
      ...(rel.sources !== undefined ? { sources: rel.sources } : {}),
    };
  });

  if (nodeParentEdges.length) {
    const usedIds = new Set([
      source.id,
      ...modelNodes.map(node => node.id),
      ...modelEdges.map(edge => edge.id),
      ...compiledAreas.map(area => area.id),
    ]);
    for (const item of nodeParentEdges) {
      if (explicitContainsPairs.has(`${item.parentId}\u0000${item.childId}`)) continue;
      const edgeId = allocateContainsEdgeId(item.parentId, item.childId, usedIds);
      modelEdges.push({
        id: edgeId,
        from: item.parentId,
        to: item.childId,
        label: 'contains',
        kind: 'contains',
        status: item.status,
        evidence: [],
      });
    }
  }

  if (diagnostics.length) throw new MapAuthoringError(diagnostics);

  // Stamp canonical customData.locusMap on every bound element.
  for (const binding of resolvedBindings) {
    const isArea = binding.kind === 'area';
    const anchorRole = binding.kind === 'edge' ? 'arrow' : isArea ? 'area-shape' : 'shape';
    for (const elementId of binding.elementIds) {
      const element = elementsById.get(elementId);
      const role = elementId === binding.anchorId
        ? anchorRole
        : isArea
          ? 'area-part'
          : (binding.labelId && elementId === binding.labelId ? 'label' : 'part');
      element.customData = {
        ...(isRecord(element.customData) ? element.customData : {}),
        locusMap: {
          version: SEMANTIC_MAPPING_VERSION,
          modelId: source.id,
          kind: isArea ? 'page' : binding.kind,
          semanticId: isArea ? `area:${binding.id}` : binding.id,
          role,
        },
      };
    }
  }

  let model;
  try {
    model = parseAndValidate({
      schemaVersion: 2,
      presentationProfile: DRAW_SCENE_PROFILE,
      id: source.id,
      title: source.title,
      ...(source.question !== undefined ? { description: source.question } : {}),
      nodes: modelNodes,
      edges: modelEdges,
      ...(drawBindings?.plantuml && { plantuml: drawBindings.plantuml }),
      layout: {
        family: 'semantic',
        ...(compiledAreas.length ? { areas: compiledAreas } : {}),
      },
      assets: {},
      evidence: {},
    });
  } catch (error) {
    if (error.diagnostics) throw new MapAuthoringError(error.diagnostics);
    throw error;
  }

  let chain;
  try {
    chain = parseAndValidateChain(
      {
        schemaVersion: 3,
        ...(source.question !== undefined ? { question: source.question } : {}),
        rootViewId: source.id,
        views: [
          {
            id: source.id,
            title: source.title,
            ...(source.question !== undefined ? { question: source.question } : {}),
            family: 'semantic',
            presentationProfile: DRAW_SCENE_PROFILE,
            maxNodes: modelNodes.length,
            nodeIds: modelNodes.map(node => node.id),
            edgeIds: modelEdges.map(edge => edge.id),
            ...(source.readingTree !== undefined ? { readingTree: source.readingTree } : {}),
            ...(compiledAreas.length ? { layout: { areas: compiledAreas } } : {}),
          },
        ],
        links: [],
      },
      model,
    );
  } catch (error) {
    if (error.diagnostics) throw new MapAuthoringError(error.diagnostics);
    throw error;
  }

  // Transferred captions sit above their arrows and share a native group with
  // the optional number. Binding a lone text would move it to the midpoint.
  if (bindArrows && !drawBindings?.plantuml) bindDrawArrows(model.edges, resolvedBindings, elementsById);
  const scene = {
    type: 'excalidraw',
    version: 2,
    source: 'locus-map',
    elements: sceneElements,
    appState: {
      viewBackgroundColor: source.scene.appState?.viewBackgroundColor ?? '#ffffff',
      gridSize: source.scene.appState?.gridSize ?? null,
      ...(source.scene.appState?.gridStep !== undefined ? { gridStep: source.scene.appState.gridStep } : {}),
      ...(source.scene.appState?.gridModeEnabled !== undefined ? { gridModeEnabled: source.scene.appState.gridModeEnabled } : {}),
    },
    files: {},
  };

  return {
    model,
    chain,
    scene,
    ...(source.diagramType !== undefined ? { diagramType: source.diagramType } : {}),
  };
}
