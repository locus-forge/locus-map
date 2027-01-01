import {
  ADR_MAX_PER_NODE,
  isAdrDenseArray,
  isAdrPortablePath,
  validateNodeAdrs,
  validateNodeCoverage,
} from '../contract/adrs.js';
import { isReadingFragment } from '../contract/readingMaterials.js';
import { copyJson } from '../contract/safety.js';
import { MapAuthoringError } from './mapAuthoring.js';

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export function isAdrMarkdownPath(value) {
  if (typeof value !== 'string' || !isAdrPortablePath(value)) return false;
  const leaf = value.split('/').at(-1) ?? '';
  return leaf.length > 3 && leaf.toLowerCase().endsWith('.md');
}

/**
 * Split an author-facing ADR `sourcePath` (optional `#heading-id` fragment) into
 * a canonical portable `.md` `sourcePath` and optional decoded `fragment`.
 */
export function splitAuthorAdrSourcePath(value, path) {
  if (typeof value !== 'string') {
    return {
      diagnostics: [{ code: 'INVALID_TYPE', path, message: 'Expected a portable .md path string.' }],
    };
  }
  const separator = value.indexOf('#');
  const filePath = separator < 0 ? value : value.slice(0, separator);
  if (!isAdrPortablePath(filePath)) {
    return {
      diagnostics: [{
        code: 'UNSAFE_PATH',
        path,
        message: 'ADR sourcePath must be a portable relative .md path without traversal or query.',
      }],
    };
  }
  if (!isAdrMarkdownPath(filePath)) {
    return {
      diagnostics: [{
        code: 'INVALID_VALUE',
        path,
        message: 'ADR sourcePath must reference a .md file.',
      }],
    };
  }
  if (separator < 0) return { sourcePath: filePath, diagnostics: [] };
  let fragment;
  try {
    fragment = decodeURIComponent(value.slice(separator + 1));
  } catch {
    return {
      diagnostics: [{ code: 'INVALID_VALUE', path, message: 'Invalid Markdown heading encoding after #.' }],
    };
  }
  if (!isReadingFragment(fragment)) {
    return {
      diagnostics: [{ code: 'INVALID_VALUE', path, message: 'Expected a valid Markdown heading ID after #.' }],
    };
  }
  return { sourcePath: filePath, fragment, diagnostics: [] };
}

/**
 * Validate author-facing `node.adrs` (rejecting compiled `fileId`/`fragment`,
 * enforcing `.md` extension on `sourcePath`, and validating optional `#fragment`).
 */
export function validateAuthorNodeAdrs(value, path) {
  if (!isAdrDenseArray(value) || Reflect.ownKeys(value).length !== value.length + 1) {
    return [{ code: 'INVALID_TYPE', path, message: 'Expected a dense array of ADR entries.' }];
  }
  const sourcePathDiagnostics = [];
  const sanitized = value.map((entry, index) => {
    if (index >= ADR_MAX_PER_NODE || !isRecord(entry) || !Object.hasOwn(entry, 'sourcePath')) return entry;
    const itemPath = `${path}/${index}/sourcePath`;
    const split = splitAuthorAdrSourcePath(entry.sourcePath, itemPath);
    if (split.diagnostics.length) {
      sourcePathDiagnostics.push(...split.diagnostics);
      const { sourcePath: _omitted, ...rest } = entry;
      return rest;
    }
    return { ...entry, sourcePath: split.sourcePath };
  });
  return [...validateNodeAdrs(sanitized, path, { allowCompiledFileBinding: false }), ...sourcePathDiagnostics];
}

/** Convert already-validated author-facing `node.adrs` into canonical model `adrs`. */
export function compileAuthorNodeAdrs(adrs, path) {
  if (!Array.isArray(adrs)) return undefined;
  return adrs.map((entry, index) => {
    if (!Object.hasOwn(entry, 'sourcePath')) return entry;
    const split = splitAuthorAdrSourcePath(entry.sourcePath, `${path}/${index}/sourcePath`);
    if (split.diagnostics.length) throw new MapAuthoringError(split.diagnostics);
    return {
      ...entry,
      sourcePath: split.sourcePath,
      ...(split.fragment !== undefined ? { fragment: split.fragment } : {}),
    };
  });
}

export function readPlainProperty(container, key, path, diagnostics) {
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

export function copySafeField(container, key, path, diagnostics) {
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

export function cloneArrayPreservingDescriptors(rawArray, mapEntry) {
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
 * Strip `coverage` and `adrs` from `nodes[]` without invoking getters on any
 * node or root property, validating both fields before calling Draw's closed
 * schema-v1 validator.
 */
export function stripDiagramSourceNodeGovernance(input) {
  if (!isRecord(input)) return { stripped: input, nodeGovernance: null };
  const nodesDesc = Object.getOwnPropertyDescriptor(input, 'nodes');
  if (!nodesDesc || !nodesDesc.enumerable || !Object.hasOwn(nodesDesc, 'value') || !Array.isArray(nodesDesc.value)) {
    return { stripped: input, nodeGovernance: null };
  }
  const rawNodes = nodesDesc.value;
  let hasAny = false;
  const diagnostics = [];
  const nodeGovernance = new Array(rawNodes.length);
  const strippedNodes = cloneArrayPreservingDescriptors(rawNodes, (rawNode, index) => {
    if (!isRecord(rawNode)) return rawNode;
    const hasCoverage = Object.hasOwn(rawNode, 'coverage');
    const hasAdrs = Object.hasOwn(rawNode, 'adrs');
    if (!hasCoverage && !hasAdrs) return rawNode;
    hasAny = true;
    const entry = {};
    if (hasCoverage) {
      const copied = copySafeField(rawNode, 'coverage', `/nodes/${index}/coverage`, diagnostics);
      if (copied.ok) {
        diagnostics.push(...validateNodeCoverage(copied.value, `/nodes/${index}/coverage`));
        entry.coverage = copied.value;
      }
    }
    if (hasAdrs) {
      const copied = copySafeField(rawNode, 'adrs', `/nodes/${index}/adrs`, diagnostics);
      if (copied.ok) {
        diagnostics.push(...validateAuthorNodeAdrs(copied.value, `/nodes/${index}/adrs`));
        entry.adrs = copied.value;
      }
    }
    nodeGovernance[index] = entry;
    const descriptors = Object.getOwnPropertyDescriptors(rawNode);
    delete descriptors.coverage;
    delete descriptors.adrs;
    return Object.create(Object.getPrototypeOf(rawNode), descriptors);
  });

  if (diagnostics.length) throw new MapAuthoringError(diagnostics);
  if (!hasAny) return { stripped: input, nodeGovernance: null };

  const rootDescriptors = Object.getOwnPropertyDescriptors(input);
  rootDescriptors.nodes = { value: strippedNodes, writable: true, enumerable: true, configurable: true };
  return {
    stripped: Object.create(Object.getPrototypeOf(input), rootDescriptors),
    nodeGovernance,
  };
}

export function attachDiagramSourceNodeGovernance(source, nodeGovernance) {
  if (!nodeGovernance || !Array.isArray(source?.nodes)) return source;
  const nodes = source.nodes.map((node, index) => {
    const governance = nodeGovernance[index];
    if (!governance) return node;
    return {
      ...node,
      ...(Object.hasOwn(governance, 'coverage') ? { coverage: governance.coverage } : {}),
      ...(Object.hasOwn(governance, 'adrs') ? { adrs: governance.adrs } : {}),
    };
  });
  return { ...source, nodes };
}
