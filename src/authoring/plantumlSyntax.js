import * as drawSource from '@locus-forge/locus-draw/source';
import { MapAuthoringError } from './mapAuthoring.js';

// Keep the synchronous legacy API together. A partial installation must not
// accept input and then lose source locations or fail to print it back.
export const plantumlAvailable = ['parsePlantumlSource', 'printPlantumlSource', 'locatePlantumlDiagnostics']
  .every(name => typeof drawSource[name] === 'function');
export const plantumlUnavailableMessage = 'PlantUML is unavailable in this Map installation. Open a saved .locus-map.json or use a Map installation with PlantUML support to rebuild .puml files or convert them to .map.json.';

export function requirePlantumlSource() {
  if (!plantumlAvailable) {
    throw new MapAuthoringError([{ code: 'PLANTUML_UNAVAILABLE', path: '/source', message: plantumlUnavailableMessage }]);
  }
  return drawSource;
}

export function locatePlantumlDiagnostics(diagnostics, locations, sourcePath) {
  return requirePlantumlSource().locatePlantumlDiagnostics(diagnostics, locations, sourcePath);
}
