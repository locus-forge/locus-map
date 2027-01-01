import { copyJson, isReservedKey } from '../contract/safety.js';
import { MapAuthoringError } from './mapAuthoring.js';

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u;
const SUPPORTED_SOURCE_FAMILIES = new Set(['semantic', 'component']);

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const validId = value => typeof value === 'string' && ID_PATTERN.test(value) && !isReservedKey(value);

function readPlainProperty(container, key, path, diagnostics) {
  const descriptor = Object.getOwnPropertyDescriptor(container, key);
  if (!descriptor || !descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) {
    diagnostics.push({
      code: 'JSON_VALUE_REQUIRED',
      path,
      message: `${key} must be a plain enumerable data property.`,
    });
    return { ok: false };
  }
  return { ok: true, value: descriptor.value };
}

function copySafeField(container, key, path, diagnostics) {
  const prop = readPlainProperty(container, key, path, diagnostics);
  if (!prop.ok) return prop;
  const copyDiagnostics = [];
  const copied = copyJson(prop.value, (code, subPath, message) => {
    copyDiagnostics.push({ code, path: subPath ? `${path}${subPath}` : path, message });
  });
  if (copyDiagnostics.length) {
    diagnostics.push(...copyDiagnostics);
    return { ok: false };
  }
  return { ok: true, value: copied };
}

function cloneArrayPreservingDescriptors(rawArray, mapEntry) {
  const out = new Array(rawArray.length);
  for (let index = 0; index < rawArray.length; index += 1) {
    if (!Object.hasOwn(rawArray, index)) continue;
    const itemDesc = Object.getOwnPropertyDescriptor(rawArray, index);
    if (!itemDesc || !itemDesc.enumerable || !Object.hasOwn(itemDesc, 'value')) {
      Object.defineProperty(out, index, itemDesc);
      continue;
    }
    out[index] = mapEntry(itemDesc.value, index);
  }
  for (const key of Reflect.ownKeys(rawArray)) {
    if (key === 'length') continue;
    if (typeof key === 'string') {
      const num = Number(key);
      if (Number.isInteger(num) && num >= 0 && num < rawArray.length && String(num) === key) continue;
    }
    Object.defineProperty(out, key, Object.getOwnPropertyDescriptor(rawArray, key));
  }
  return out;
}

/**
 * Strip Map-owned `schema-v1` component containment declarations
 * (`layout.family`, `nodes[].parent`, `relations[].kind === "contains"`)
 * without invoking getters, before passing the source to `@locus-forge/locus-draw/source`.
 */
export function stripDiagramSourceContainment(input) {
  if (!isRecord(input)) return { stripped: input, containment: null };

  const diagnostics = [];
  let declaredFamily;
  let strippedLayout;
  let hasStrippedLayout = false;

  if (Object.hasOwn(input, 'layout')) {
    const layoutProp = readPlainProperty(input, 'layout', '/layout', diagnostics);
    if (layoutProp.ok && isRecord(layoutProp.value) && Object.hasOwn(layoutProp.value, 'family')) {
      const familyCopied = copySafeField(layoutProp.value, 'family', '/layout/family', diagnostics);
      if (familyCopied.ok) {
        if (!SUPPORTED_SOURCE_FAMILIES.has(familyCopied.value)) {
          diagnostics.push({
            code: 'INVALID_LAYOUT_FAMILY',
            path: '/layout/family',
            message: 'Expected layout.family to be "semantic" or "component" (use profile "sequence-v1" for sequence diagrams).',
          });
        } else {
          declaredFamily = familyCopied.value;
        }
      }
      const layoutDescriptors = Object.getOwnPropertyDescriptors(layoutProp.value);
      delete layoutDescriptors.family;
      strippedLayout = Object.create(Object.getPrototypeOf(layoutProp.value), layoutDescriptors);
      hasStrippedLayout = true;
    }
  }

  let nodeParents = null;
  let strippedNodes = null;
  if (Object.hasOwn(input, 'nodes')) {
    const nodesProp = readPlainProperty(input, 'nodes', '/nodes', diagnostics);
    if (nodesProp.ok && Array.isArray(nodesProp.value)) {
      const rawNodes = nodesProp.value;
      const parents = new Array(rawNodes.length);
      let anyParent = false;
      const nextNodes = cloneArrayPreservingDescriptors(rawNodes, (rawNode, index) => {
        if (!isRecord(rawNode) || !Object.hasOwn(rawNode, 'parent')) return rawNode;
        anyParent = true;
        const copied = copySafeField(rawNode, 'parent', `/nodes/${index}/parent`, diagnostics);
        if (copied.ok) {
          if (!validId(copied.value)) {
            diagnostics.push({
              code: 'INVALID_ID',
              path: `/nodes/${index}/parent`,
              message: 'Expected a valid parent node ID.',
            });
          } else {
            parents[index] = copied.value;
          }
        }
        const descriptors = Object.getOwnPropertyDescriptors(rawNode);
        delete descriptors.parent;
        return Object.create(Object.getPrototypeOf(rawNode), descriptors);
      });
      if (anyParent) {
        nodeParents = parents;
        strippedNodes = nextNodes;
      }
    }
  }

  let containsRelations = null;
  let strippedRelations = null;
  if (Object.hasOwn(input, 'relations')) {
    const relsProp = readPlainProperty(input, 'relations', '/relations', diagnostics);
    if (relsProp.ok && Array.isArray(relsProp.value)) {
      const rawRelations = relsProp.value;
      const records = new Map();
      const nextRelations = cloneArrayPreservingDescriptors(rawRelations, (rawRel, index) => {
        if (!isRecord(rawRel) || !Object.hasOwn(rawRel, 'kind')) return rawRel;
        const kindProp = readPlainProperty(rawRel, 'kind', `/relations/${index}/kind`, diagnostics);
        if (!kindProp.ok || kindProp.value !== 'contains') return rawRel;

        let explicitDisplay;
        if (Object.hasOwn(rawRel, 'display')) {
          const displayProp = readPlainProperty(rawRel, 'display', `/relations/${index}/display`, diagnostics);
          if (displayProp.ok && typeof displayProp.value === 'boolean') {
            explicitDisplay = displayProp.value;
          }
        }
        const hadLabel = Object.hasOwn(rawRel, 'label');
        records.set(index, { explicitDisplay, hadLabel });

        const descriptors = Object.getOwnPropertyDescriptors(rawRel);
        descriptors.kind = { value: 'dependency', writable: true, enumerable: true, configurable: true };
        if (!hadLabel) {
          descriptors.label = { value: 'contains', writable: true, enumerable: true, configurable: true };
        }
        return Object.create(Object.getPrototypeOf(rawRel), descriptors);
      });
      if (records.size > 0) {
        containsRelations = records;
        strippedRelations = nextRelations;
      }
    }
  }

  if (diagnostics.length) throw new MapAuthoringError(diagnostics);

  if (!hasStrippedLayout && !nodeParents && !containsRelations) {
    return { stripped: input, containment: null };
  }

  const rootDescriptors = Object.getOwnPropertyDescriptors(input);
  if (hasStrippedLayout) {
    rootDescriptors.layout = { value: strippedLayout, writable: true, enumerable: true, configurable: true };
  }
  if (strippedNodes) {
    rootDescriptors.nodes = { value: strippedNodes, writable: true, enumerable: true, configurable: true };
  }
  if (strippedRelations) {
    rootDescriptors.relations = { value: strippedRelations, writable: true, enumerable: true, configurable: true };
  }

  const effectiveFamily = declaredFamily
    ?? ((nodeParents || containsRelations) ? 'component' : 'semantic');

  return {
    stripped: Object.create(Object.getPrototypeOf(input), rootDescriptors),
    containment: {
      declaredFamily,
      effectiveFamily,
      nodeParents,
      containsRelations,
    },
  };
}

/**
 * Validate cross-item containment invariants against an already schema-validated
 * `schema-v1` diagram source.
 */
export function validateDiagramSourceContainment(source, containment) {
  if (!containment) return;
  const diagnostics = [];
  const report = (code, path, message) => diagnostics.push({ code, path, message });
  const hasContainmentEdges = Boolean(containment.nodeParents || containment.containsRelations?.size);

  if (containment.declaredFamily === 'semantic' && hasContainmentEdges) {
    report(
      'LAYOUT_FAMILY_CONFLICT',
      '/layout/family',
      'Node parent nesting and contains relations require layout.family "component" (or omit layout.family). Use areas for semantic reading zones.',
    );
  }

  if (containment.effectiveFamily === 'component') {
    if (source.areas !== undefined) {
      report('AREA_FAMILY', '/areas', 'Areas require a semantic view; use nodes[].parent for nested containers in component views.');
    }
    if (source.readingTree !== undefined) {
      report('INVALID_READING_TREE', '/readingTree', 'A reading tree requires a semantic view.');
    }
    if (source.mainPath !== undefined) {
      report('LAYOUT_FAMILY_CONFLICT', '/mainPath', 'mainPath applies to semantic views, not component container views.');
    }
    if (source.page !== undefined) {
      report('LAYOUT_FAMILY_CONFLICT', '/page', 'Protected page headers and legends apply to semantic views, not component container views.');
    }
    if (source.layout?.mode !== undefined && source.layout.mode !== 'auto') {
      report('LAYOUT_MODE_CONFLICT', '/layout/mode', 'Component container views require layout.mode "auto".');
    }
    if (source.layout?.hints !== undefined) {
      report('LAYOUT_FAMILY_CONFLICT', '/layout/hints', 'Semantic layout hints apply to semantic views; use layout.direction and layout.nodeHints on component views.');
    }
    if (['straight', 'curved'].includes(source.layout?.routing)) {
      report('UNSUPPORTED_ROUTE_STYLE', '/layout/routing', 'Component container views support "orthogonal" or "rounded" routing.');
    }
    for (const [index, rel] of (source.relations ?? []).entries()) {
      if (['straight', 'curved'].includes(rel?.shape)) {
        report('UNSUPPORTED_ROUTE_STYLE', `/relations/${index}/shape`, 'Component container relations support "orthogonal" or "rounded" shape.');
      }
    }
  }

  const nodes = Array.isArray(source.nodes) ? source.nodes : [];
  const nodeIds = new Set(nodes.map(node => node.id));
  const parentByChild = new Map();

  if (containment.nodeParents) {
    nodes.forEach((node, index) => {
      const parentId = containment.nodeParents[index];
      if (parentId === undefined) return;
      const path = `/nodes/${index}/parent`;
      if (!nodeIds.has(parentId)) {
        report('BROKEN_REFERENCE', path, `Parent node "${parentId}" is not declared in nodes.`);
        return;
      }
      if (parentId === node.id) {
        report('INVALID_CONTAINMENT', path, `Node "${node.id}" cannot contain itself.`);
        return;
      }
      parentByChild.set(node.id, { parentId, path });
    });
  }

  if (containment.containsRelations?.size) {
    const relations = Array.isArray(source.relations) ? source.relations : [];
    for (const index of containment.containsRelations.keys()) {
      const rel = relations[index];
      if (!rel) continue;
      const path = `/relations/${index}`;
      if (rel.from === rel.to) {
        report('INVALID_CONTAINMENT', `${path}/to`, `Node "${rel.to}" cannot contain itself.`);
        continue;
      }
      const existing = parentByChild.get(rel.to);
      if (existing && existing.parentId !== rel.from) {
        report('INVALID_CONTAINMENT', `${path}/to`, `Component "${rel.to}" already has declared parent "${existing.parentId}".`);
        continue;
      }
      parentByChild.set(rel.to, { parentId: rel.from, path: `${path}/to` });
    }
  }

  for (const [childId, { parentId, path }] of parentByChild.entries()) {
    const visited = new Set([childId]);
    let cursor = parentId;
    while (cursor !== undefined) {
      if (visited.has(cursor)) {
        report('INVALID_CONTAINMENT', path, 'Component containment must be acyclic.');
        break;
      }
      visited.add(cursor);
      cursor = parentByChild.get(cursor)?.parentId;
    }
  }

  if (diagnostics.length) throw new MapAuthoringError(diagnostics);
}

/** Re-attach validated containment fields onto the normalized source record. */
export function attachDiagramSourceContainment(source, containment) {
  if (!containment) return source;
  const next = { ...source };
  if (containment.declaredFamily !== undefined) {
    next.layout = { ...(source.layout ?? {}), family: containment.declaredFamily };
  }
  if (containment.nodeParents && Array.isArray(source.nodes)) {
    next.nodes = source.nodes.map((node, index) => {
      const parent = containment.nodeParents[index];
      return parent === undefined ? node : { ...node, parent };
    });
  }
  if (containment.containsRelations?.size && Array.isArray(source.relations)) {
    next.relations = source.relations.map((rel, index) => {
      const meta = containment.containsRelations.get(index);
      if (!meta) return rel;
      const restored = { ...rel, kind: 'contains' };
      if (!meta.hadLabel && restored.label === 'contains') {
        delete restored.label;
      }
      return restored;
    });
  }
  return next;
}

export function allocateContainsEdgeId(parentId, childId, usedIds) {
  const baseRaw = `contains:${parentId}:${childId}`;
  const base = baseRaw.length <= 120 ? baseRaw : `contains:${parentId.slice(0, 48)}:${childId.slice(0, 48)}`;
  if (!usedIds.has(base)) {
    usedIds.add(base);
    return base;
  }
  let suffix = 2;
  while (usedIds.has(`${base}:${suffix}`)) suffix += 1;
  const candidate = `${base}:${suffix}`;
  usedIds.add(candidate);
  return candidate;
}
