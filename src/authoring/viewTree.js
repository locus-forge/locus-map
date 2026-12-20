import { ModelValidationError, parseAndValidate } from '../contract/index.js';
import { C4_REFERENCE_PROFILE, RETIRED_RESEARCH_PROFILES, STRUCTURE_PROFILE } from '../contract/presentationProfile.js';
import { parseAndValidateChain, STRUCTURED_CHAIN_LIMITS } from '../chain/index.js';
import { projectedModel } from '../chain/projection.js';
import { composeDslModel, DslCompositionError } from './excalidrawDsl.js';

const retiredProfileMessage = `${STRUCTURE_PROFILE} is retired for new authoring. Use ${C4_REFERENCE_PROFILE} for standard C4 or select a Draw composition through the Locus Draw workflow.`;

/** Author declarations as a tree, with explicit links to already declared views. */
export function composeDslChain(input, { question, root }) {
  const model = parseAndValidate(input), views = [], links = [], seen = new Set(), arrangements = new Map();
  if (RETIRED_RESEARCH_PROFILES.includes(model.presentationProfile)) {
    throw new DslCompositionError([{ code: 'PROFILE_RETIRED', path: '/presentationProfile', message: retiredProfileMessage }]);
  }
  const visit = definition => {
    if (!definition || seen.has(definition.id) || views.length >= STRUCTURED_CHAIN_LIMITS.views) throw new DslCompositionError([{ code: 'DSL_VIEW_TREE', path: '/root', message: `Declare each view once, with at most ${STRUCTURED_CHAIN_LIMITS.views} views; use viewId for additional links.` }]);
    seen.add(definition.id);
    const { id, title, question: readerQuestion, family = 'decision', nodeIds, maxNodes = Array.isArray(nodeIds) ? nodeIds.length : 0, arrange, children = [] } = definition;
    if (!Array.isArray(nodeIds) || !nodeIds.length) throw new DslCompositionError([{ code: 'DSL_VIEW_NODES', path: `/views/${id}/nodeIds`, message: 'Select a non-empty array of canonical model nodes.' }]);
    if (!Number.isInteger(maxNodes) || maxNodes < 1 || maxNodes > STRUCTURED_CHAIN_LIMITS.nodes) throw new DslCompositionError([{ code: 'VIEW_BUDGET', path: `/views/${id}/maxNodes`, message: `Declare an integer budget from 1 to ${STRUCTURED_CHAIN_LIMITS.nodes}.` }]);
    if (nodeIds.length > maxNodes) throw new DslCompositionError([{ code: 'VIEW_BUDGET_EXCEEDED', path: `/views/${id}/nodeIds`, message: `The number of selected nodes exceeds the declared maxNodes=${maxNodes}.` }]);
    if (model.schemaVersion !== 2 && definition.presentationProfile !== undefined) throw new DslCompositionError([{ code: 'MODEL_CHAIN_VERSION', path: `/views/${id}/presentationProfile`, message: 'An explicit view profile requires model v2.' }]);
    if (RETIRED_RESEARCH_PROFILES.includes(definition.presentationProfile)) {
      throw new DslCompositionError([{ code: 'PROFILE_RETIRED', path: `/views/${id}/presentationProfile`, message: retiredProfileMessage }]);
    }
    const ids = new Set(nodeIds), edgeIds = definition.edgeIds ?? model.edges.filter(edge => ids.has(edge.from) && ids.has(edge.to)).map(edge => edge.id);
    const view = { id, title, question: readerQuestion, family, nodeIds, edgeIds, maxNodes,
      ...(model.schemaVersion === 2 ? { presentationProfile: definition.presentationProfile ?? model.presentationProfile } : {}),
      ...(definition.layout === undefined ? {} : { layout: definition.layout }) };
    // Fail at the author's boundary before expensive composition.
    if (ids.size !== nodeIds.length || nodeIds.some(nodeId => !model.nodes.some(node => node.id === nodeId))) throw new DslCompositionError([{ code: 'DSL_VIEW_NODES', path: `/views/${id}/nodeIds`, message: 'Select unique node IDs from the canonical model.' }]);
    if (!Array.isArray(edgeIds) || edgeIds.some(edgeId => !model.edges.some(edge => edge.id === edgeId && ids.has(edge.from) && ids.has(edge.to)))) throw new DslCompositionError([{ code: 'DSL_VIEW_EDGES', path: `/views/${id}/edgeIds`, message: 'Select canonical edges whose endpoints are both in this view.' }]);
    views.push(view); arrangements.set(id, arrange);
    for (const child of children) {
      if (!child || Boolean(child.view) === Boolean(child.viewId)) throw new DslCompositionError([{ code: 'DSL_VIEW_LINK', path: `/views/${id}`, message: 'A child declares either view or viewId, plus its trigger.' }]);
      links.push({ fromViewId: id, trigger: child.trigger, toViewId: child.view?.id ?? child.viewId });
      if (child.view) visit(child.view);
    }
  };
  visit(root);
  // Admit the authored layout before projection can override family or composition
  // can replace positions. This also prevents callbacks on an invalid chain.
  const chain = parseAndValidateChain({ schemaVersion: model.schemaVersion === 2 ? 3 : 2, question, rootViewId: root.id, views, links }, model);
  const composedViews = chain.views.map(view => {
    let composed;
    try { composed = composeDslModel(projectedModel(model, view), arrangements.get(view.id)); }
    catch (error) {
      if (!(error instanceof DslCompositionError || error instanceof ModelValidationError)) throw error;
      throw new DslCompositionError(error.diagnostics.map(item => ({ ...item, path: `/views/${view.id}${item.path}` })));
    }
    const { family, ...layout } = composed.layout;
    return { ...view, layout };
  });
  return parseAndValidateChain({ ...chain, views: composedViews }, model);
}
