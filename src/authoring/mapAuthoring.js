import { toDrawing } from '@locus-forge/locus-draw/source';
import { ModelValidationError, parseAndValidate } from '../contract/index.js';
import { copyJson } from '../contract/safety.js';
import { parseAndValidateChain } from '../chain/index.js';
import { projectedModel } from '../chain/projection.js';
import { canonicalJson } from '../bundle/safety.js';
import { composeDslModel, DslCompositionError, dslArrangeDiagnostics } from './excalidrawDsl.js';
import { automaticLayoutOptions, automaticLayoutSeed } from './automaticLayout.js';
import { C4_REFERENCE_PROFILE, RETIRED_RESEARCH_PROFILES, STRUCTURE_PROFILE } from '../contract/presentationProfile.js';
import { isDiagramPresentationProfile } from '../contract/diagramPresentation.js';
import { hasVisualContractRequirement, mergeVisualContracts } from '../contract/c4VisualContract.js';
import { validateAcceptedResearchPacket } from '../research/contract.js';
import { evaluateVisualContractEligibility } from '../research/visualContract.js';

const DRAW_C4_KIND_BY_TYPE = {
  Person: 'person',
  'Software System': 'system',
  Container: 'container',
  Component: 'component',
  'Data Store': 'store',
  Artifact: 'artifact',
};
const C4_TAG_CACHE = new Map();

function defaultC4ReferenceTag(node) {
  const type = node?.technical?.type;
  if (!type) return undefined;
  const external = Boolean(node?.technical?.external);
  const language = node?.technical?.language ?? 'en';
  const cacheKey = `${type}\0${external}\0${language}`;
  if (C4_TAG_CACHE.has(cacheKey)) return C4_TAG_CACHE.get(cacheKey);
  const mappedKind = type === 'Software System' && external ? 'external' : DRAW_C4_KIND_BY_TYPE[type];
  const tag = mappedKind
    ? toDrawing({
      schemaVersion: 1,
      profile: C4_REFERENCE_PROFILE,
      id: 'tag',
      title: 'Tag',
      language,
      layout: { mode: 'auto' },
      nodes: [{ id: 'n', label: 'N', kind: mappedKind, ...(external && mappedKind !== 'external' ? { external: true } : {}) }],
      relations: [],
    }).nodes[0].technical.tag
    : `«${type.toLocaleLowerCase('en-US')}»`;
  C4_TAG_CACHE.set(cacheKey, tag);
  return tag;
}
const isPlainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function buildDiagramViewLayout(rawView, nodeIds, edgeList, requestContract) {
  const existing = rawView.layout;
  if (existing !== undefined && !isPlainObject(existing)) return existing;
  const existingPres = existing?.presentation;
  if (existingPres !== undefined && !isPlainObject(existingPres)) return { ...existing };
  const effective = mergeVisualContracts(requestContract, rawView.visualContract);
  const declaredRouting = rawView.routing ?? effective?.connectorRouting;
  const declaredCorners = rawView.boundaryCorners ?? effective?.boundaryCorners;
  const routing = declaredRouting ?? 'orthogonal';
  const boundaryCorners = declaredCorners;
  const defaultNodeSizes = Object.fromEntries(nodeIds.map(id => [id, 'normal']));
  const defaultRelations = Object.fromEntries(edgeList.map(edge => [edge.id, {
    display: edge.kind === 'contains' ? false : Boolean(edge.label || edge.technology),
    line: (edge.kind === 'sequence' && edge.messageKind === 'return') || edge.status === 'proposed' ? 'dashed' : 'solid',
    colour: 'default',
  }]));
  const nodeSizes = existingPres?.nodeSizes !== undefined && !isPlainObject(existingPres.nodeSizes)
    ? existingPres.nodeSizes
    : { ...defaultNodeSizes, ...(existingPres?.nodeSizes ?? {}) };
  const relations = existingPres?.relations !== undefined && !isPlainObject(existingPres.relations)
    ? existingPres.relations
    : { ...defaultRelations, ...(existingPres?.relations ?? {}) };
  return {
    ...(existing ?? {}),
    mode: existing && Object.hasOwn(existing, 'mode') ? existing.mode : 'auto',
    presentation: {
      version: 1,
      routing,
      ...(boundaryCorners !== undefined ? { boundaryCorners } : {}),
      ...(existingPres ?? {}),
      nodeSizes,
      relations,
    },
  };
}
function stripResearchViewFields(view) {
  const { routing: _routing, boundaryCorners: _boundaryCorners, visualContract: _visualContract, diagramType: _diagramType, ...chainView } = view;
  return chainView;
}

export class MapAuthoringError extends Error {
  constructor(diagnostics) {
    super(`Map authoring failed: ${diagnostics[0]?.message ?? 'Invalid declaration.'}`);
    this.name = 'MapAuthoringError';
    this.code = 'MAP_AUTHORING_FAILED';
    this.diagnostics = diagnostics;
  }
}

/** Ordinary authoring answers one question on one scene; saved chains keep their broader contract. */
export function assertSingleDiagram(projection) {
  const code = 'SINGLE_DIAGRAM_REQUIRED';
  if (projection.views.length !== 1 || projection.links.length !== 0) throw Object.assign(new MapAuthoringError([{
    code, path: '/projection/views',
    message: 'An ordinary run requires exactly one view and empty links. Fix R6; do not split the question into additional diagrams.',
  }]), { code });
}

const copy = value => JSON.parse(JSON.stringify(value));
const canonical = value => canonicalJson(value);
const diagnostic = (code, path, message) => ({ code, path, message });

function dataRecord(value, path) {
  const diagnostics = [];
  const record = copyJson(value, (_code, childPath, message) => diagnostics.push(diagnostic('NON_JSON_DECLARATION', `${path}${childPath}`, message)));
  if (diagnostics.length) throw new MapAuthoringError(diagnostics);
  return record;
}

function uniqueIds(rows, path) {
  const ids = rows.map(row => row.id);
  if (ids.some((id, index) => typeof id !== 'string' || !id || ids.indexOf(id) !== index)) throw new MapAuthoringError([diagnostic('DUPLICATE_DECLARATION', path, 'Declaration IDs must be unique nonempty strings.')]);
}

/** Run one trusted author synchronously without invoking any arrange callback. */
export function collectMapAuthoring(author, { packet, contract } = {}) {
  if (typeof author !== 'function') throw new MapAuthoringError([diagnostic('AUTHOR_EXPORT_REQUIRED', '/default', 'The .mjs file must default-export one synchronous function that receives the Map API.')]);
  const state = { diagram: null, nodes: [], edges: [], views: [], links: [], claims: [] };
  let collecting = true, mode = null;
  const requireCollection = () => {
    if (!collecting) throw new MapAuthoringError([diagnostic('AUTHOR_DECLARATIONS_CLOSED', '/', 'Semantic declarations are closed before layout begins.')]);
  };
  const manual = () => {
    requireCollection();
    if (mode === 'packet') throw new MapAuthoringError([diagnostic('MIXED_PACKET_AUTHORING', '/', 'Packet authors control metadata and placement only; do not add manual semantic declarations.')]);
    mode = 'manual';
  };
  const once = (field, value) => {
    if (state[field] !== null) throw new MapAuthoringError([diagnostic('DUPLICATE_DIAGRAM', '/diagram', 'Declare diagram metadata exactly once.')]);
    state[field] = dataRecord(value, '/diagram');
  };
  const add = (field, value, path) => state[field].push(dataRecord(value, path));
  const view = value => {
    const path = `/views/${state.views.length}`;
    if (value === null || typeof value !== 'object') throw new MapAuthoringError([diagnostic('NON_JSON_DECLARATION', path, 'Declare a view as a plain data record.')]);
    // Preserve descriptors until JSON admission so neither spread nor serialization
    // can execute a getter or silently remove an unsupported declaration.
    const { arrange: arrangeProperty, ...properties } = Object.getOwnPropertyDescriptors(value);
    if (arrangeProperty && (!Object.hasOwn(arrangeProperty, 'value') || !arrangeProperty.enumerable)) throw new MapAuthoringError([
      diagnostic('NON_JSON_DECLARATION', `${path}/arrange`, 'arrange must be an enumerable data property, not an accessor.'),
    ]);
    const record = dataRecord(Object.create(Object.getPrototypeOf(value), properties), path);
    const arrange = arrangeProperty?.value;
    if (automaticLayoutOptions(arrange) && !['semantic', 'decision'].includes(record.family)) throw new MapAuthoringError([
      diagnostic('AUTOMATIC_LAYOUT_FAMILY', `${path}/arrange`, 'Fresh selection supports semantic and decision only.'),
    ]);
    const diagnostics = dslArrangeDiagnostics(record.family, arrange, `${path}/arrange`);
    if (diagnostics.length) throw new MapAuthoringError(diagnostics.map(item => ({ ...item,
      code: item.code === 'DSL_CALLBACK_REQUIRED' ? 'ARRANGE_REQUIRED' : item.code })));
    if (RETIRED_RESEARCH_PROFILES.includes(record.presentationProfile)) {
      throw new MapAuthoringError([diagnostic('PROFILE_RETIRED', `${path}/presentationProfile`,
        `${STRUCTURE_PROFILE} is retired for new authoring. Use ${C4_REFERENCE_PROFILE} for standard C4 or select a Draw composition through the Locus Draw workflow.`)]);
    }
    state.views.push({ ...record, arrange });
  };
  const api = Object.freeze({
    diagram: value => { manual(); once('diagram', value); },
    node: value => { manual(); add('nodes', value, '/nodes'); },
    edge: value => { manual(); add('edges', value, '/edges'); },
    link: value => { manual(); add('links', value, '/links'); },
    claim: value => { manual(); add('claims', value, '/claims'); },
    view: value => { manual(); view(value); },
    fromPacket: value => {
      requireCollection();
      if (mode !== null) throw new MapAuthoringError([diagnostic('MIXED_PACKET_AUTHORING', '/', 'Choose packet projection once, without manual semantic declarations.')]);
      if (!packet || !contract) throw new MapAuthoringError([diagnostic('ACCEPTED_PACKET_REQUIRED', '/research', 'Packet projection requires the builder-supplied accepted research packet and contract.')]);
      const accepted = dataRecord(packet, '/research');
      const admission = validateAcceptedResearchPacket(contract, accepted);
      if (!admission.valid) throw new MapAuthoringError(admission.diagnostics);
      if (!value || Object.getPrototypeOf(value) !== Object.prototype) throw new MapAuthoringError([diagnostic('PACKET_AUTHOR_FIELDS', '/', 'Pass diagram metadata and optional deferred placement only.')]);
      const { arrange: property, views: viewsProperty, ...properties } = Object.getOwnPropertyDescriptors(value);
      if (property && (!Object.hasOwn(property, 'value') || !property.enumerable)) throw new MapAuthoringError([diagnostic('NON_JSON_DECLARATION', '/arrange', 'arrange must be an enumerable data property.')]);
      if (viewsProperty && (!Object.hasOwn(viewsProperty, 'value') || !viewsProperty.enumerable)) throw new MapAuthoringError([diagnostic('NON_JSON_DECLARATION', '/views', 'views must be an enumerable data property.')]);
      const options = dataRecord(Object.create(Object.getPrototypeOf(value), properties), '/');
      const hasTopLayout = Object.hasOwn(options, 'layout');
      const metadata = options.diagram;
      if (Object.keys(options).some(field => !['diagram', 'layout'].includes(field)) || !metadata || typeof metadata !== 'object' || Array.isArray(metadata)
          || !['id', 'title'].every(field => typeof metadata[field] === 'string' && metadata[field].trim())
          || Object.keys(metadata).some(field => !['id', 'title', 'description'].includes(field))) throw new MapAuthoringError([diagnostic('PACKET_AUTHOR_FIELDS', '/', 'Pass only diagram {id,title,description?} and deferred placement (arrange/layout or views); packet semantics cannot be overridden.')]);
      const projection = accepted.projection;
      let perView = null;
      if (viewsProperty !== undefined) {
        if (property !== undefined || hasTopLayout) throw new MapAuthoringError([diagnostic('PACKET_AUTHOR_FIELDS', '/views', 'Use either top-level arrange/layout or per-view entries in views, not both.')]);
        const rawViews = viewsProperty.value;
        if (!rawViews || Object.getPrototypeOf(rawViews) !== Object.prototype) throw new MapAuthoringError([diagnostic('PACKET_AUTHOR_FIELDS', '/views', 'views must map accepted projection view IDs to {arrange?, layout?}.')]);
        const acceptedViewIds = new Set(projection.views.map(item => item.id));
        perView = new Map();
        for (const key of Reflect.ownKeys(rawViews)) {
          const viewPath = `/views/${typeof key === 'symbol' ? String(key) : key}`;
          if (typeof key === 'symbol') throw new MapAuthoringError([diagnostic('NON_JSON_DECLARATION', viewPath, 'JSON declarations cannot contain Symbol keys.')]);
          const viewId = key;
          const entryDescriptor = Object.getOwnPropertyDescriptor(rawViews, viewId);
          if (!Object.hasOwn(entryDescriptor, 'value') || !entryDescriptor.enumerable) throw new MapAuthoringError([diagnostic('NON_JSON_DECLARATION', viewPath, 'Each view placement entry must be an enumerable data property.')]);
          if (!acceptedViewIds.has(viewId)) throw new MapAuthoringError([diagnostic('PACKET_AUTHOR_FIELDS', viewPath, 'Per-view placement must target an accepted projection view ID.')]);
          const entry = entryDescriptor.value;
          if (!entry || Object.getPrototypeOf(entry) !== Object.prototype) throw new MapAuthoringError([diagnostic('PACKET_AUTHOR_FIELDS', viewPath, 'Each view placement entry must be a plain object with optional arrange and layout.')]);
          const { arrange: entryArrange, ...entryProperties } = Object.getOwnPropertyDescriptors(entry);
          if (entryArrange && (!Object.hasOwn(entryArrange, 'value') || !entryArrange.enumerable)) throw new MapAuthoringError([diagnostic('NON_JSON_DECLARATION', `${viewPath}/arrange`, 'arrange must be an enumerable data property.')]);
          const entryData = dataRecord(Object.create(Object.getPrototypeOf(entry), entryProperties), viewPath);
          if (Object.keys(entryData).some(field => field !== 'layout')) throw new MapAuthoringError([diagnostic('PACKET_AUTHOR_FIELDS', viewPath, 'Per-view packet options accept only arrange and layout; packet semantics cannot be overridden.')]);
          if (Object.hasOwn(entryData, 'layout') && !isPlainObject(entryData.layout)) throw new MapAuthoringError([diagnostic('PACKET_AUTHOR_FIELDS', `${viewPath}/layout`, 'layout must be a plain JSON object.')]);
          perView.set(viewId, { hasArrange: Boolean(entryArrange), arrange: entryArrange?.value, hasLayout: Object.hasOwn(entryData, 'layout'), layout: entryData.layout });
        }
      } else if (hasTopLayout) {
        if (!isPlainObject(options.layout)) throw new MapAuthoringError([diagnostic('PACKET_AUTHOR_FIELDS', '/layout', 'layout must be a plain JSON object.')]);
        if (projection.views.length > 1) throw new MapAuthoringError([diagnostic('PACKET_AUTHOR_FIELDS', '/layout', 'Pass per-view layout under views.<viewId>.layout when projecting multiple views.')]);
      }
      mode = 'packet';
      once('diagram', { ...metadata, rootViewId: projection.views[0].id });
      for (const node of projection.components.map(expectedNode)) add('nodes', node, '/nodes');
      for (const edge of projection.relations.map(expectedEdge)) add('edges', edge, '/edges');
      for (const claim of projection.claims) add('claims', claim, '/claims');
      for (const declaration of projection.views) {
        const placement = perView?.get(declaration.id);
        const hasArrange = perView ? Boolean(placement?.hasArrange) : Boolean(property);
        const arrangeValue = perView ? placement?.arrange : property?.value;
        const hasLayout = perView ? Boolean(placement?.hasLayout) : hasTopLayout;
        const layoutValue = perView ? placement?.layout : options.layout;
        view({
          ...comparableView(declaration),
          ...(hasLayout ? { layout: layoutValue } : {}),
          ...(hasArrange ? { arrange: arrangeValue } : {}),
        });
      }
      state.links = dataRecord(projection.links, '/links');
    },
  });
  let returned;
  try { returned = author(api); }
  finally { collecting = false; }
  if (returned && typeof returned.then === 'function') throw new MapAuthoringError([diagnostic('ASYNC_AUTHOR_UNSUPPORTED', '/default', 'The author function must finish synchronously; build runs it in a bounded child process.')]);
  if (returned !== undefined) throw new MapAuthoringError([diagnostic('AUTHOR_RETURN_UNSUPPORTED', '/default', 'Declare through the Map API and return undefined.')]);
  if (!state.diagram) throw new MapAuthoringError([diagnostic('DIAGRAM_REQUIRED', '/diagram', 'Declare diagram metadata exactly once.')]);
  for (const field of ['nodes', 'edges', 'views', 'claims']) uniqueIds(state[field], `/${field}`);
  return state;
}

export function authoringSnapshot(definition) {
  return {
    diagram: copy(definition.diagram), nodes: copy(definition.nodes), edges: copy(definition.edges),
    views: definition.views.map(({ arrange, ...view }) => ({ ...copy(view), hasArrange: typeof arrange === 'function',
      ...(automaticLayoutOptions(arrange) === null ? {} : { automaticLayout: automaticLayoutOptions(arrange) }) })),
    links: copy(definition.links), claims: copy(definition.claims),
  };
}

function expectedNode(component) {
  const { sourceIds, ...fields } = component;
  return { ...fields, evidence: sourceIds };
}

function expectedEdge(relation) {
  const { action, sourceIds, ...fields } = relation;
  return { ...fields, label: action, evidence: sourceIds };
}

function comparableView(view) {
  const { level, readingOrder, placementIntent, diagramType: _diagramType, ...fields } = view;
  return fields;
}

function requireSame(actual, expected, code, path, message, diagnostics) {
  if (canonical(actual) !== canonical(expected)) diagnostics.push(diagnostic(code, path, message));
}

/** Compile only semantics and chain selection. This function never reads arrange. */
export function compileMapSemantics(definition, packet, contract, evidence) {
  const diagnostics = [];
  const research = validateAcceptedResearchPacket(contract, packet);
  if (!research.valid) throw new MapAuthoringError(research.diagnostics.map(item => diagnostic(item.code, `/research${item.path}`, item.message)));
  const projection = packet.projection;
  const diagram = definition.diagram;
  if (!diagram || typeof diagram.id !== 'string' || typeof diagram.title !== 'string' || typeof diagram.rootViewId !== 'string') diagnostics.push(diagnostic('INVALID_DIAGRAM', '/diagram', 'Diagram needs id, title, and rootViewId.'));
  for (const relation of projection.relations) {
    const unsupported = ['alternative', 'owner', 'data'].filter(field => Object.hasOwn(relation, field));
    if (unsupported.length) diagnostics.push(diagnostic('UNSUPPORTED_RELATION_SEMANTICS', `/research/relations/${relation.id}`, `The current persisted Map edge cannot preserve ${unsupported.join(', ')}; represent that meaning with supported nodes/edges/conditions or return to R5/R6.`));
  }
  requireSame(definition.nodes, projection.components.map(expectedNode), 'NODE_PACKET_DRIFT', '/nodes', 'Author nodes must preserve every accepted component field, ID, status, and source ID in packet order.', diagnostics);
  requireSame(definition.edges, projection.relations.map(expectedEdge), 'EDGE_PACKET_DRIFT', '/edges', 'Author edges must preserve every accepted relation, direction, guard, status, and source ID in packet order.', diagnostics);
  requireSame(definition.claims, projection.claims, 'CLAIM_PACKET_DRIFT', '/claims', 'Author claims must match the accepted claim ledger exactly.', diagnostics);
  requireSame(definition.views.map(({ arrange, layout, ...view }) => view), projection.views.map(comparableView), 'VIEW_PACKET_DRIFT', '/views', 'Author views must preserve accepted IDs, questions, families, coverage, and budgets.', diagnostics);
  requireSame(definition.links, projection.links, 'LINK_PACKET_DRIFT', '/links', 'Author links must preserve accepted transitions and triggers exactly.', diagnostics);
  if (diagram?.rootViewId !== projection.views[0]?.id) diagnostics.push(diagnostic('ROOT_VIEW_DRIFT', '/diagram/rootViewId', 'The first accepted R6 view is the root view.'));
  const referencedSources = new Set([...definition.nodes, ...definition.edges].flatMap(item => item.evidence ?? []));
  if ([...referencedSources].some(id => !Object.hasOwn(evidence, id))) diagnostics.push(diagnostic('MISSING_MATERIALIZED_SOURCE', '/evidence', 'Every author source ID must have a builder-materialized source identity.'));
  const requestContract = packet.request?.visualContract;
  for (const [index, view] of definition.views.entries()) {
    const effective = mergeVisualContracts(requestContract, view.visualContract);
    if (hasVisualContractRequirement(effective) && !view.presentationProfile) {
      diagnostics.push(diagnostic('VISUAL_CONTRACT_MISMATCH', `/views/${index}/presentationProfile`,
        'An explicit compatible presentationProfile is required whenever a visualContract is declared.'));
    }
    const eligibility = evaluateVisualContractEligibility({
      route: 'research',
      requestedNotation: effective?.notation,
      referenceProfile: effective?.referenceProfile,
      roleShapes: effective?.roleShapes,
      cardFieldOrder: effective?.cardFieldOrder,
      boundaryCorners: effective?.boundaryCorners,
      connectorRouting: effective?.connectorRouting,
      viewBoundaryCorners: view.boundaryCorners,
      viewRouting: view.routing,
      candidateProfile: view.presentationProfile,
    });
    for (const issue of eligibility.diagnostics) {
      diagnostics.push(diagnostic(issue.code, `/views/${index}${issue.path}`, issue.message));
    }
    const layoutPres = isPlainObject(view.layout?.presentation) ? view.layout.presentation : null;
    const expectedRouting = view.routing ?? effective?.connectorRouting;
    if (layoutPres && Object.hasOwn(layoutPres, 'routing') && expectedRouting !== undefined && layoutPres.routing !== expectedRouting) {
      diagnostics.push(diagnostic('VISUAL_CONTRACT_MISMATCH', `/views/${index}/layout/presentation/routing`,
        `Authored layout routing "${String(layoutPres.routing)}" contradicts visual contract routing "${expectedRouting}".`));
    }
    if (layoutPres && isPlainObject(layoutPres.relations) && expectedRouting !== undefined) {
      for (const [edgeId, relChoice] of Object.entries(layoutPres.relations)) {
        if (isPlainObject(relChoice) && Object.hasOwn(relChoice, 'shape') && relChoice.shape !== expectedRouting) {
          diagnostics.push(diagnostic('VISUAL_CONTRACT_MISMATCH', `/views/${index}/layout/presentation/relations/${edgeId}/shape`,
            `Authored relation shape "${String(relChoice.shape)}" contradicts visual contract routing "${expectedRouting}".`));
        }
      }
    }
    const expectedCorners = view.boundaryCorners ?? effective?.boundaryCorners;
    if (layoutPres && Object.hasOwn(layoutPres, 'boundaryCorners') && expectedCorners !== undefined && layoutPres.boundaryCorners !== expectedCorners) {
      diagnostics.push(diagnostic('VISUAL_CONTRACT_MISMATCH', `/views/${index}/layout/presentation/boundaryCorners`,
        `Authored layout boundaryCorners "${String(layoutPres.boundaryCorners)}" contradicts visual contract boundaryCorners "${expectedCorners}".`));
    }
  }
  if (diagnostics.length) throw new MapAuthoringError(diagnostics);
  const profiled = projection.views.some(view => Object.hasOwn(view, 'presentationProfile'));
  const rootProfile = projection.views[0].presentationProfile;
  const rootIsDiagramCard = profiled && isDiagramPresentationProfile(rootProfile);
  const modelNodes = rootIsDiagramCard
    ? definition.nodes.map(node => {
      if (node.technical?.tag !== undefined) return node;
      const tag = defaultC4ReferenceTag(node);
      return tag ? { ...node, technical: { ...node.technical, tag } } : node;
    })
    : definition.nodes;
  const rootModelView = definition.views.length > 1
    ? {
        routing: definition.views[0].routing,
        boundaryCorners: definition.views[0].boundaryCorners,
        visualContract: definition.views[0].visualContract,
      }
    : definition.views[0];
  const rootDiagramLayout = rootIsDiagramCard
    ? buildDiagramViewLayout(rootModelView, modelNodes.map(node => node.id), definition.edges, requestContract)
    : null;
  const modelLayout = rootIsDiagramCard
    ? (isPlainObject(rootDiagramLayout) ? { family: projection.views[0].family, ...rootDiagramLayout } : rootDiagramLayout)
    : { family: projection.views[0].family };
  let model;
  try {
    model = parseAndValidate({
      schemaVersion: profiled ? 2 : 1,
      ...(profiled ? { presentationProfile: rootProfile } : {}), id: diagram.id, title: diagram.title,
      ...(diagram.description ? { description: diagram.description } : {}),
      nodes: modelNodes, edges: definition.edges,
      layout: modelLayout, assets: {}, evidence,
    });
  } catch (error) {
    throw new MapAuthoringError((error.diagnostics ?? [diagnostic('INVALID_MODEL', '/model', error.message)]).map(item => diagnostic(item.code, `/model${item.path ?? ''}`, item.message)));
  }
  const edgesById = new Map(definition.edges.map(edge => [edge.id, edge]));
  let chain;
  try {
    chain = parseAndValidateChain({
      schemaVersion: profiled ? 3 : 2, question: packet.request.verbatim, rootViewId: diagram.rootViewId,
      views: definition.views.map(({ arrange, claimIds, readerTaskIds, ...rawView }) => {
        const view = stripResearchViewFields(rawView);
        if (!profiled || !isDiagramPresentationProfile(view.presentationProfile)) return view;
        const viewEdges = view.edgeIds.map(id => edgesById.get(id)).filter(Boolean);
        return { ...view, layout: buildDiagramViewLayout(rawView, view.nodeIds, viewEdges, requestContract) };
      }),
      links: definition.links,
    }, model);
  } catch (error) {
    throw new MapAuthoringError((error.diagnostics ?? [diagnostic('INVALID_CHAIN', '/chain', error.message)]).map(item => diagnostic(item.code, `/chain${item.path ?? ''}`, item.message)));
  }
  return { model, chain };
}

/** Apply composition after begin-build; other families keep declarative layout. */
export function applyMapLayouts(definition, model, chain, { automaticSelector, onSelection } = {}) {
  const layoutSnapshot = () => authoringSnapshot({ diagram: definition.diagram ?? null, nodes: definition.nodes ?? [], edges: definition.edges ?? [],
    views: definition.views, links: definition.links ?? [], claims: definition.claims ?? [] });
  const snapshot = layoutSnapshot();
  const views = chain.views.map((view, index) => {
    const declaration = definition.views.find(candidate => candidate.id === view.id);
    if (!declaration) throw new MapAuthoringError([diagnostic('VIEW_DECLARATION_MISSING', `/views/${view.id}`, 'The admitted chain view has no author declaration.')]);
    let composed;
    try {
      const options = automaticLayoutOptions(declaration.arrange), projected = projectedModel(model, view);
      if (options === null) composed = composeDslModel(projected, declaration.arrange);
      else {
        if (typeof automaticSelector !== 'function') throw new MapAuthoringError([diagnostic('AUTOMATIC_LAYOUT_PHASE', '/layout', 'Fresh selection requires the explicit layout-worker selector.')]);
        if (['positions', 'routes'].some(key => Object.hasOwn(projected.layout, key))) throw new MapAuthoringError([diagnostic('AUTOMATIC_LAYOUT_PINNED', '/layout', 'Fresh selection refuses inherited positions and routes; saved geometry is never made movable.')]);
        if (options.movableIds.some(id => !projected.nodes.some(node => node.id === id))) throw new MapAuthoringError([diagnostic('AUTOMATIC_LAYOUT_MOVABLE', '/layout', 'Every movable ID must belong to the diagram.')]);
        const seed = composeDslModel(projected, automaticLayoutSeed(declaration.arrange));
        const selected = automaticSelector(seed, options, view.id);
        composed = selected.model;
        onSelection?.({ ...selected.report, viewId: view.id });
      }
    }
    catch (error) {
      if (!(error instanceof DslCompositionError || error instanceof ModelValidationError)) throw error;
      throw new MapAuthoringError(error.diagnostics.map(item => ({ ...item, path: `/views/${index}${item.path}` })));
    }
    const { family, ...layout } = composed.layout;
    return { ...view, layout };
  });
  assertSameAuthoringSnapshot(layoutSnapshot(), snapshot);
  try { return parseAndValidateChain({ ...chain, views }, model); }
  catch (error) { throw new MapAuthoringError((error.diagnostics ?? []).map(item => diagnostic(item.code, `/chain${item.path}`, item.message))); }
}

export function assertSameAuthoringSnapshot(actual, expected) {
  if (canonical(actual) !== canonical(expected)) throw new MapAuthoringError([diagnostic('AUTHOR_CHANGED_BETWEEN_PHASES', '/', 'The trusted author module changed its semantic declarations between semantic and layout phases.')]);
}
