import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createOutputStage } from '../../src/authoring/buildDelivery.mjs';
import author from '../../skills/locus-map/assets/task-map.mjs';
import { compileSourceView, sourcePrimitives } from '../../src/authoring/sourceView.js';
import { compileDiagramSource, parseDiagramSourceText } from '../../src/authoring/diagramSource.js';
import { projectView } from '../../src/adapter/chain.js';
import { saveChainBundle } from '../../src/bundle/chain.js';
import { bindTaskIndex } from '../../src/tasks/taskIndex.js';
import { sceneFor } from '../adapter/helpers.js';

export function buildExample(snapshot, primitives = sourcePrimitives) {
  return bindTaskIndex(compileSourceView(author(snapshot, primitives)), snapshot);
}

// Supply an admitted bundle to exercise atomic publication without claiming a Chromium render.
export async function fixtureBuild({ sourceText, outputDir }, { validateView, publishVerified }) {
  const { model, chain } = compileDiagramSource(parseDiagramSourceText(sourceText));
  const view = projectView(model, chain, chain.rootViewId);
  validateView(view);
  const bundleName = model.id + '.locus-map.json';
  const stage = await createOutputStage(outputDir);
  try {
    await writeFile(join(stage, bundleName), await saveChainBundle({ model, chain, scenes: { [chain.rootViewId]: sceneFor(view) } }));
    await publishVerified(stage, outputDir, { bundleName });
  } finally { await rm(stage, { recursive: true, force: true }); }
  return { bundlePath: join(outputDir, bundleName) };
}
