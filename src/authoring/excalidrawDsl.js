import { isDiagramPresentationProfile, C4_REFERENCE_PROFILE } from '../contract/diagramPresentation.js';
import { RETIRED_RESEARCH_PROFILES, STRUCTURE_PROFILE } from '../contract/presentationProfile.js';
import { modelCardTemplate } from '../adapter/cards/template.js';
import { Bounds, PlacedBlock, column, group, row } from '@locus-forge/locus-draw/layout';
import { parseAndValidate } from '../contract/index.js';
import { ineffectiveLayoutDiagnostics } from '../contract/layoutHints.js';
import { nodeSize } from '../adapter/layout.js';
import { presentationDiagnostics } from '../adapter/presentation.js';
import { areaGeometry } from '../adapter/areas.js';

export class DslCompositionError extends Error {
  constructor(diagnostics) {
    super(`DSL composition failed: ${diagnostics[0].message}`);
    this.name = 'DslCompositionError';
    this.code = 'DSL_COMPOSITION_FAILED';
    this.diagnostics = diagnostics;
  }
}

/** The family owns placement: only general graphs accept DSL composition. */
export function dslArrangeDiagnostics(family, arrange, path = '/arrange') {
  if (['component', 'sequence'].includes(family)) return arrange === undefined ? [] : [{
    code: 'DSL_ARRANGE_UNSUPPORTED', path,
    message: 'Omit arrange for component and sequence views; their existing family layout owns nesting, participant placement and message order.',
  }];
  return typeof arrange === 'function' ? [] : [{ code: 'DSL_CALLBACK_REQUIRED', path, message: 'Pass a synchronous composition function that returns a DSL group.' }];
}

/** Compose general graphs; preserve family-owned component/sequence placement. */
export function composeDslModel(input, arrange, { allowRetiredProfile = false } = {}) {
  const model = parseAndValidate(input);
  if (!allowRetiredProfile && RETIRED_RESEARCH_PROFILES.includes(model.presentationProfile)) {
    throw new DslCompositionError([{
      code: 'PROFILE_RETIRED',
      path: '/presentationProfile',
      message: `${STRUCTURE_PROFILE} is retired for new authoring. Use ${C4_REFERENCE_PROFILE} for standard C4 or select a Draw composition through the Locus Draw workflow.`,
    }]);
  }
  const diagnostics = [...presentationDiagnostics(model), ...dslArrangeDiagnostics(model.layout.family, arrange),
    ...ineffectiveLayoutDiagnostics(model.layout)];
  if (diagnostics.length) throw new DslCompositionError(diagnostics);
  if (['component', 'sequence'].includes(model.layout.family)) return model;

  const frames = new Map(model.nodes.map(node => [node.id, { type: 'rectangle', x: 0, y: 0, ...nodeSize(node, model.layout.family, false, modelCardTemplate(model)) }]));
  const sizes = new Map([...frames].map(([id, frame]) => [id, { width: frame.width, height: frame.height }]));
  const nodes = Object.freeze(Object.fromEntries([...frames].map(([id, frame]) => [id, new PlacedBlock([frame], new Bounds(0, 0, frame.width, frame.height))])));
  // The installed package's own composition operations.
  const areas = [], areaFrames = new Map();
  const area = ({ id, title }, children) => {
    if (typeof id !== 'string' || typeof title !== 'string' || !title.trim()) throw new DslCompositionError([{ code: 'DSL_AREA_FIELDS', path: '/arrange', message: 'An area needs a stable ID and nonempty title.' }]);
    if (!(children instanceof PlacedBlock) || !children.elements.length) throw new DslCompositionError([{ code: 'DSL_AREA_CHILDREN', path: '/arrange', message: 'An area needs a nonempty DSL block.' }]);
    const nested = areas.filter(candidate => children.elements.includes(areaFrames.get(candidate)));
    const nestedMembers = new Set(nested.flatMap(candidate => candidate.allNodeIds));
    const allNodeIds = [...frames].filter(([, frame]) => children.elements.includes(frame)).map(([nodeId]) => nodeId);
    const record = { id, title, nodeIds: allNodeIds.filter(nodeId => !nestedMembers.has(nodeId)), allNodeIds };
    for (const child of nested.filter(candidate => candidate.parentId === undefined)) child.parentId = id;
    const { text, headerHeight, ...box } = areaGeometry(title, [children.bounds]);
    const frame = { type: 'rectangle', ...box };
    areas.push(record); areaFrames.set(record, frame);
    return new PlacedBlock([frame, ...children.elements], new Bounds(box.x, box.y, box.width, box.height));
  };
  const composition = arrange({ nodes, layout: Object.freeze({ row, column, group, area }) });
  if (!(composition instanceof PlacedBlock)) {
    throw new DslCompositionError([{ code: 'DSL_GROUP_REQUIRED', path: '/arrange', message: 'Return a DSL row, column or group that contains every supplied node exactly once. Scenes and async functions are not supported.' }]);
  }

  const positions = {};
  const known = new Set([...frames.values(), ...areaFrames.values()]);
  const elements = composition.elements;
  if (!Array.isArray(elements) || elements.some(element => !known.has(element))) {
    diagnostics.push({ code: 'UNSUPPORTED_DSL_ELEMENT', path: '/arrange', message: 'The composition may contain only the supplied Map node blocks. Author labels, arrows, icons, conditions and evidence in the canonical model.' });
  }
  for (const record of areas) if (elements.filter(element => element === areaFrames.get(record)).length !== 1) diagnostics.push({ code: 'DSL_AREA_COVERAGE', path: '/arrange', message: `Include area ${record.id} exactly once.` });
  for (const [id, frame] of frames) {
    const path = `/layout/positions/${id}`;
    if (!Array.isArray(elements) || elements.filter(element => element === frame).length !== 1) {
      diagnostics.push({ code: 'DSL_NODE_COVERAGE', path, message: `Include node ${id} in the returned composition exactly once.` });
    }
    const size = sizes.get(id);
    if (frame.type !== 'rectangle' || frame.width !== size.width || frame.height !== size.height
      || Object.keys(frame).some(key => !['type', 'x', 'y', 'width', 'height'].includes(key))) {
      diagnostics.push({ code: 'DSL_NODE_CHANGED', path, message: `Node ${id} may move, but Map owns its card size and parts; keep them unchanged.` });
    }
    positions[id] = { x: frame.x, y: frame.y };
  }
  if (diagnostics.length) throw new DslCompositionError(diagnostics);
  // The existing contract checks the coordinates and every semantic field.
  // Explicit routes and other authored layout fields are kept.
  const diagramCard = isDiagramPresentationProfile(model.presentationProfile);
  const { direction: _direction, hints: _hints, ...baseLayout } = model.layout;
  const nextLayout = diagramCard
    ? {
      ...baseLayout,
      mode: 'explicit',
      positions,
      ...(areas.length ? {
        areas: areas.map(({ allNodeIds, ...record }) => (
          model.presentationProfile === C4_REFERENCE_PROFILE ? { ...record, style: 'dashed' } : record
        )),
      } : {}),
    }
    : { ...model.layout, positions, ...(areas.length ? { areas: areas.map(({ allNodeIds, ...record }) => record) } : {}) };
  return parseAndValidate({ ...model, layout: nextLayout });
}
