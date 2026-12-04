import { canonicalJson } from '../bundle/safety.js';

const equal = (a, b) => canonicalJson(a) === canonicalJson(b);
const omit = (value, keys) =>
  Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));
const sorted = (values) => [...values].sort();

function fields(previous, candidate) {
  return sorted(new Set([...Object.keys(previous), ...Object.keys(candidate)]))
    .filter(
      (key) =>
        !Object.hasOwn(previous, key) ||
        !Object.hasOwn(candidate, key) ||
        !equal(previous[key], candidate[key]),
    )
    .map((key) => ({
      field: key,
      ...(Object.hasOwn(previous, key) ? { previous: previous[key] } : {}),
      ...(Object.hasOwn(candidate, key) ? { candidate: candidate[key] } : {}),
    }));
}

function collection(previous, candidate, key = (value) => value.id) {
  const before = new Map(previous.map((value) => [key(value), value]));
  const after = new Map(candidate.map((value) => [key(value), value]));
  return {
    added: sorted([...after.keys()].filter((id) => !before.has(id))),
    removed: sorted([...before.keys()].filter((id) => !after.has(id))),
    changed: sorted([...before.keys()].filter((id) => after.has(id))).flatMap((id) => {
      const changes = fields(before.get(id), after.get(id));
      return changes.length ? [{ id, fields: changes }] : [];
    }),
  };
}

const unchanged = (changes) => !changes.added.length && !changes.removed.length && !changes.changed.length;
const viewSemantics = (view) => ({
  ...omit(view, ['layout']),
  nodeIds: sorted(view.nodeIds),
  edgeIds: sorted(view.edgeIds),
});
const elementKey = (element) =>
  element.customData?.locusMap
    ? 'mapped:' + canonicalJson(element.customData.locusMap)
    : 'unmapped:' + element.id;
// seed sets the RoughJS strokes, index is the saved order; these are not revision counters.
const elementPresentation = (element) => omit(element, ['version', 'versionNonce', 'updated']);

function compareScene(previous, candidate) {
  const elements = collection(
    previous.elements.map(elementPresentation),
    candidate.elements.map(elementPresentation),
    elementKey,
  );
  const sceneFields = fields(omit(previous, ['elements']), omit(candidate, ['elements']));
  const previousOrder = previous.elements.filter((element) => !element.isDeleted).map(elementKey);
  const candidateOrder = candidate.elements.filter((element) => !element.isDeleted).map(elementKey);
  const order = equal(previousOrder, candidateOrder)
    ? null
    : { previous: previousOrder, candidate: candidateOrder };
  return {
    equal: unchanged(elements) && !sceneFields.length && !order,
    elements,
    fields: sceneFields,
    order,
  };
}

function compareAssets(previous, candidate) {
  const before = new Map(previous),
    after = new Map(candidate);
  return {
    added: sorted([...after.keys()].filter((id) => !before.has(id))),
    removed: sorted([...before.keys()].filter((id) => !after.has(id))),
    changed: sorted([...before.keys()].filter((id) => after.has(id))).flatMap((id) => {
      const a = before.get(id),
        b = after.get(id);
      const metadata = fields({ mimeType: a.mimeType, path: a.path }, { mimeType: b.mimeType, path: b.path });
      const bytesChanged =
        a.bytes.length !== b.bytes.length || a.bytes.some((value, index) => value !== b.bytes[index]);
      return metadata.length || bytesChanged ? [{ id, fields: metadata, bytesChanged }] : [];
    }),
  };
}

/** Comparison of two admitted documents without conclusions about authorship, carry-over, IO, or acceptance. */
export function compareMapDocuments({ previous, candidate }) {
  const modelFields = fields(
    omit(previous.model, ['nodes', 'edges']),
    omit(candidate.model, ['nodes', 'edges']),
  );
  const nodes = collection(previous.model.nodes, candidate.model.nodes);
  const edges = collection(previous.model.edges, candidate.model.edges);
  const catalogueOrder = fields(
    {
      nodes: previous.model.nodes.map((value) => value.id),
      edges: previous.model.edges.map((value) => value.id),
    },
    {
      nodes: candidate.model.nodes.map((value) => value.id),
      edges: candidate.model.edges.map((value) => value.id),
    },
  );
  const chainFields = fields(
    omit(previous.chain, ['views', 'links']),
    omit(candidate.chain, ['views', 'links']),
  );
  const views = collection(previous.chain.views.map(viewSemantics), candidate.chain.views.map(viewSemantics));
  const links = collection(previous.chain.links, candidate.chain.links, (value) =>
    canonicalJson([value.fromViewId, value.trigger]),
  );
  const assets = compareAssets(previous.assets, candidate.assets);
  const semantic = {
    equal:
      !modelFields.length &&
      unchanged(nodes) &&
      unchanged(edges) &&
      !catalogueOrder.length &&
      !chainFields.length &&
      unchanged(views) &&
      unchanged(links) &&
      unchanged(assets),
    model: { fields: modelFields, nodes, edges, catalogueOrder },
    chain: { fields: chainFields, views, links },
    assets,
  };
  const sameModel = previous.model.id === candidate.model.id;
  let presentation;
  if (!previous.scenes || !candidate.scenes || !sameModel) {
    presentation = {
      status: 'unverified',
      reason: !sameModel ? 'different-model-identity' : 'unsupported-semantic-mapping',
    };
  } else {
    const before = new Map(previous.chain.views.map((view) => [view.id, view]));
    const after = new Map(candidate.chain.views.map((view) => [view.id, view]));
    const added = sorted([...after.keys()].filter((id) => !before.has(id)));
    const removed = sorted([...before.keys()].filter((id) => !after.has(id)));
    const changed = sorted([...before.keys()].filter((id) => after.has(id))).flatMap((id) => {
      const scene = compareScene(previous.scenes[id], candidate.scenes[id]);
      const layout = fields(
        { layout: before.get(id).layout ?? null },
        { layout: after.get(id).layout ?? null },
      );
      return !scene.equal || layout.length ? [{ id, ...scene, layout }] : [];
    });
    const viewOrder = equal([...before.keys()], [...after.keys()])
      ? null
      : { previous: [...before.keys()], candidate: [...after.keys()] };
    presentation = {
      status: 'compared',
      equal: !added.length && !removed.length && !changed.length && !viewOrder,
      views: { added, removed, changed },
      viewOrder,
    };
  }
  return {
    schemaVersion: 1,
    kind: 'map-regeneration-comparison',
    scope: 'saved-documents',
    origin: 'unknown',
    automaticTransfer: false,
    previous: { modelId: previous.model.id, mappingVersion: previous.semanticMappingVersion },
    candidate: { modelId: candidate.model.id, mappingVersion: candidate.semanticMappingVersion },
    semantic,
    presentation,
    untransferred: {
      viewIds: previous.chain.views.map((view) => view.id),
      elements: previous.scenes
        ? previous.chain.views.map((view) => ({
            viewId: view.id,
            elementIds: previous.scenes[view.id].elements
              .filter((element) => !element.isDeleted)
              .map((element) => element.id),
            unmappedElementIds: previous.scenes[view.id].elements
              .filter((element) => !element.isDeleted && !element.customData?.locusMap)
              .map((element) => element.id),
          }))
        : null,
    },
  };
}
