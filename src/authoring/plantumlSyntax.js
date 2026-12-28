import { withMapSourceErrors } from './diagramSource.js';
import { MapAuthoringError } from './mapAuthoring.js';

// Only the text adapter uses the last public Draw with PlantUML support.
// A missing or incomplete adapter must not prevent opening maps or building JS/JSON.
const { source: legacy, loadError } = await import('@locus-forge/locus-draw-legacy/source').then(
  source => ({ source }),
  error => ({ loadError: error?.message ?? String(error) }),
);
export const plantumlAvailable = ['DrawSourceError', 'parsePlantumlSource', 'printPlantumlSource', 'locatePlantumlDiagnostics']
  .every(name => typeof legacy?.[name] === 'function');
export const plantumlError = plantumlAvailable ? null : loadError ?? 'Incomplete PlantUML converter API.';
export const plantumlUnavailableMessage = 'PlantUML is unavailable in this Map installation. Open a saved .locus-map.json or use a Map installation with PlantUML support to rebuild .puml files or convert them to .map.json.';

export function withPlantumlSource(operation) {
  if (!plantumlAvailable) {
    throw new MapAuthoringError([{ code: 'PLANTUML_UNAVAILABLE', path: '/source', message: plantumlUnavailableMessage }]);
  }
  return withMapSourceErrors(() => operation(legacy), legacy.DrawSourceError);
}

export function locatePlantumlDiagnostics(diagnostics, locations, sourcePath) {
  return withPlantumlSource(api => api.locatePlantumlDiagnostics(diagnostics, locations, sourcePath));
}

// Draw supplies code, path and message. Translate only the JSON edits it
// actually suggests: a label budget failure need not involve any curves.
export function plantumlRouteDiagnostic(row) {
  if (!['CURVE_UNREADABLE', 'DECLARED_ROUTE_OBSTRUCTED', 'LAYOUT_RESOURCE_LIMIT'].includes(row.code)) return row;
  if (row.code === 'CURVE_UNREADABLE' && row.message?.includes('delete its "route"')) {
    return { ...row, message: `${row.message} To remove waypoints in .puml, delete that relation's LM_Route.` };
  }
  if (!row.message?.includes('"routing":"rounded"')) return row;
  const id = /^\/(?:relations|layout\/labels)\/([^/]+)$/u.exec(row.path)?.[1];
  const single = id && row.message.includes('"shape":"rounded"')
    ? ` For that relation alone, use LM_Shape(${JSON.stringify(id)}, rounded).` : '';
  const hint = 'For rounded routing in .puml, replace linetype, LM_LineShape and LM_Shape overrides with LM_LineShape(rounded).';
  return { ...row, message: `${row.message} ${hint}${single}` };
}
