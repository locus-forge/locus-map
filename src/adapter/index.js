import { hydrateScene } from '../bundle/catalogFiles.js';
import { buildDrawScene, SceneAdapterError } from './skeleton.js';
import { attachDrawMetadata } from './drawProjection.js';
import { inspectSavedSemanticScene } from './semanticAdmission.js';
import { admitCueModel } from './edgeCues.js';
import { initLayoutEngines } from './autoLayout/engines.js';
import { needsLayoutEngines } from './layout.js';

export { createSceneSkeleton, SceneAdapterError } from './skeleton.js';
export { initLayoutEngines, LayoutEngineError } from './autoLayout/engines.js';
export { inspectSemanticDrift, resolveSemanticSelection } from './drift.js';
export { inspectSavedSemanticScene, resolveSavedSemanticSelection, SEMANTIC_MAPPING_VERSION } from './semanticAdmission.js';
export { semanticElementId, findSemanticElement } from './identity.js';
export { projectView, ViewProjectionError } from './chain.js';

export { diagramGuide, isGuideElement, isGuideKeyElement } from './presentation.js';
export { isPageLegendElement } from './page.js';

export const RENDERER_VERSION = '0.18.1';

/** Official browser conversion is deliberately isolated from pure Node imports. */
export async function createScene(input, { onLayoutDiagnostics, onTextSlots, sourceDescription, style, handwrittenCardFill, includePageLegend = false } = {}) {
  const model = await admitCueModel(input);
  const layoutEngines = needsLayoutEngines(model) ? await initLayoutEngines() : undefined;
  const {build}=buildDrawScene(model,layoutEngines,{onLayoutDiagnostics,onTextSlots,sourceDescription,style,handwrittenCardFill,includePageLegend});
  const {convertScene}=await import('@locus-forge/locus-draw/scene/browser');
  let scene;
  try {scene=await convertScene(build);} catch(error) {if(error.diagnostics)throw new SceneAdapterError(error.message,error.diagnostics.map(item=>({...item,path:item.path==='/'?'$':item.path})));throw error;}
  const elements=attachDrawMetadata(model,scene.elements,build.geometry);
  const result = inspectSavedSemanticScene(model, elements, { sourceDescription });
  if (!result.valid) throw new SceneAdapterError('Official scene conversion failed semantic or presentation admission.', result.diagnostics);
  return hydrateScene({...scene,source:'locus-map',elements});
}

export { inspectLayout, inspectCueLayout, boundTextBox } from './layoutDiagnostics.js';
export { inspectC4Layout } from './autoLayout/metrics.js';
export { admitCueModel, cueApprovalHash, resolveEdgeDisplay, CueAdmissionError } from './edgeCues.js';
