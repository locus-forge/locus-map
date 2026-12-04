/** Closed application subset. Pure shared Node/Pi policy; no rendering or inferred C4 meaning. */
export const ARCHIMATE_PROFILE = 'archimate-application-v1';

export function notationDiagnostics(item, kind, nodes) {
  const value = item?.notation;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [{ code: 'ARCHIMATE_NOTATION', path: '/notation', message: 'An explicit notation object is required.' }];
  const fields = kind === 'edge' && value.type === 'access' ? ['type', 'mode', 'owner'] : ['type'];
  const shape = Object.keys(value).length !== fields.length || fields.some(field => !Object.hasOwn(value, field))
    ? [{ code: 'ARCHIMATE_NOTATION', path: '/notation', message: `Notation requires exactly: ${fields.join(', ')}.` }] : [];
  if (kind === 'node') return shape.concat(['application-process', 'application-component', 'data-object'].includes(value.type) ? []
    : [{ code: 'ARCHIMATE_NOTATION', path: '/notation', message: 'Choose Application Process, Application Component or Data Object explicitly.' }]);
  // Research v2 separates R2 entity descriptions from R6 presentation types.
  // R5 checks the closed relation record; R6/model admission checks endpoints.
  if (nodes === undefined) {
    const valid = value.type === 'flow'
      || value.type === 'association' && item.kind === 'call'
      || value.type === 'access' && (value.mode === 'read' && value.owner === item.to || value.mode === 'write' && value.owner === item.from);
    return shape.concat(valid ? [] : [{ code: 'ARCHIMATE_NOTATION', path: '/notation', message: 'Use Flow, directed call Association, or Access with explicit read/write owner matching its active endpoint.' }]);
  }
  const endpoints = Array.isArray(nodes) ? nodes : [];
  const from = endpoints.find(node => node?.id === item.from)?.notation?.type;
  const to = endpoints.find(node => node?.id === item.to)?.notation?.type;
  const message = archimateRelationshipError(value, item, from, to);
  return shape.concat(message ? [{ code: 'ARCHIMATE_NOTATION', path: '/notation', message }] : []);
}

function archimateActiveEndpoint(type) { return ['application-process', 'application-component'].includes(type); }

function archimateRelationshipError(value, item, from, to) {
  if (value.type === 'flow') return !archimateActiveEndpoint(from) || !archimateActiveEndpoint(to) ? 'Flow connects active application endpoints only.' : '';
  if (value.type === 'association') return from !== 'application-component' || to !== 'application-component' || item.kind !== 'call' ? 'Directed Association requires two Application Components and the retained call kind.' : '';
  if (value.type !== 'access') return 'Only Flow, Access and directed Association are supported.';
  if (value.mode === 'read') return from !== 'data-object' || !archimateActiveEndpoint(to) || value.owner !== item.to ? 'Read runs from Data Object to its owning active application endpoint.' : '';
  if (value.mode === 'write') return !archimateActiveEndpoint(from) || to !== 'data-object' || value.owner !== item.from ? 'Write runs from owning active application endpoint to Data Object.' : '';
  return 'Access mode must be read or write.';
}

export function archimateModelDiagnostics(model) {
  const enabled = model.presentationProfile === ARCHIMATE_PROFILE;
  const profile = enabled && (model.schemaVersion !== 2 || model.layout?.family !== 'semantic')
    ? [{ code: 'ARCHIMATE_PROFILE', path: '/presentationProfile', message: 'The application subset requires model v2 and semantic layout.' }] : [];
  const mappings = ['nodes', 'edges'].flatMap(field => (Array.isArray(model[field]) ? model[field] : []).flatMap((item, index) => {
    if (enabled) return notationDiagnostics(item, field === 'nodes' ? 'node' : 'edge', model.nodes).map(error => ({ ...error, path: `/${field}/${index}${error.path}` }));
    return Object.hasOwn(item ?? {}, 'notation') ? [{ code: 'ARCHIMATE_PROFILE', path: `/${field}/${index}/notation`, message: 'Notation is only supported by the application subset profile.' }] : [];
  }));
  return profile.concat(mappings);
}
